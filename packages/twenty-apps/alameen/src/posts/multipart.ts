// A multipart/form-data body whose file part streams from another response, so a 300 MB video passes through
// the worker without ever being held in memory (FormData with a Blob would buffer all of it).

export type FilePart = { field: string; filename: string; contentType: string; stream: ReadableStream<Uint8Array>; size?: number | null };

const encoder = new TextEncoder();
// Quotes and line breaks would end the header early; a filename keeps its Arabic letters.
const quoted = (value: string) => value.replace(/["\r\n]/g, '_');

export const streamingForm = (fields: readonly (readonly [string, string])[], file: FilePart) => {
  const boundary = `----alameen${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
  const head =
    fields.map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${quoted(name)}"\r\n\r\n${value}\r\n`).join('') +
    `--${boundary}\r\nContent-Disposition: form-data; name="${quoted(file.field)}"; filename="${quoted(file.filename)}"\r\n` +
    `Content-Type: ${file.contentType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;

  const reader = file.stream.getReader();
  let stage: 'head' | 'file' | 'done' = 'head';
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (stage === 'head') {
        stage = 'file';
        controller.enqueue(encoder.encode(head));
        return;
      }
      if (stage === 'file') {
        const { done, value } = await reader.read();
        if (!done) {
          controller.enqueue(value);
          return;
        }
        stage = 'done';
        controller.enqueue(encoder.encode(tail));
        return;
      }
      controller.close();
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
  // The whole body's length when the file's is known: Facebook's upload hosts want a Content-Length, not chunks.
  const length = file.size ? encoder.encode(head).length + file.size + encoder.encode(tail).length : null;
  return { body, contentType: `multipart/form-data; boundary=${boundary}`, length };
};

// fetch() options for a streamed body: Node needs duplex 'half' to send a ReadableStream.
export const streamed = (body: ReadableStream<Uint8Array>) => ({ body, duplex: 'half' }) as RequestInit;
