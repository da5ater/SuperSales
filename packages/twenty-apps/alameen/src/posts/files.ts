import { streamed, streamingForm } from 'src/posts/multipart';

// Moving a stored file's bytes without holding them: read it from Twenty as a stream, and upload a stream as a
// FILES field's file. Both run on the workspace the function runs in (TWENTY_APP_ACCESS_TOKEN).

// The file's response from its signed url. The url is built from Twenty's public SERVER_URL; the function
// reaches the server at TWENTY_API_URL, so only the path and the token are kept.
export const openFile = async (signedUrl: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number | null }> => {
  const { pathname, search } = new URL(signedUrl);
  const response = await fetch(`${process.env.TWENTY_API_URL}${pathname}${search}`);
  if (!response.ok || !response.body) throw new Error(`download ${response.status}: ${pathname}`);
  const length = Number(response.headers.get('content-length'));
  return { stream: response.body, size: Number.isFinite(length) && length > 0 ? length : null };
};

// Uploads a stream as a temporary file for one FILES field (by its universalIdentifier), the way Twenty's own
// upload does (api.uploadFile, streamed); a record then links it with { fileId, label }. Needs UPLOAD_FILE.
export const uploadStream = async (stream: ReadableStream<Uint8Array>, filename: string, contentType: string, fieldUniversalIdentifier: string) => {
  const { body, contentType: formType } = streamingForm(
    [
      [
        'operations',
        JSON.stringify({
          query: `mutation($file: Upload!, $field: String!) {
            uploadFilesFieldFileByUniversalIdentifier(file: $file, fieldMetadataUniversalIdentifier: $field) { id } }`,
          variables: { file: null, field: fieldUniversalIdentifier },
        }),
      ],
      ['map', JSON.stringify({ 0: ['variables.file'] })],
    ],
    { field: '0', filename, contentType, stream },
  );
  const response = await fetch(`${process.env.TWENTY_API_URL}/metadata`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.TWENTY_APP_ACCESS_TOKEN}`, 'x-apollo-operation-name': 'upload', 'Content-Type': formType },
    ...streamed(body),
  });
  const answer = await response.json();
  if (!response.ok || answer.errors?.length) throw new Error(`upload ${response.status}: ${JSON.stringify(answer.errors ?? answer)}`);
  return answer.data.uploadFilesFieldFileByUniversalIdentifier.id as string;
};

// A file's kind and type from its extension: the browser's type is not stored with a FILES value.
const TYPES: Partial<Record<string, { kind: 'PHOTO' | 'VIDEO'; contentType: string }>> = {
  jpg: { kind: 'PHOTO', contentType: 'image/jpeg' },
  jpeg: { kind: 'PHOTO', contentType: 'image/jpeg' },
  png: { kind: 'PHOTO', contentType: 'image/png' },
  webp: { kind: 'PHOTO', contentType: 'image/webp' },
  gif: { kind: 'PHOTO', contentType: 'image/gif' },
  heic: { kind: 'PHOTO', contentType: 'image/heic' },
  heif: { kind: 'PHOTO', contentType: 'image/heif' },
  mp4: { kind: 'VIDEO', contentType: 'video/mp4' },
  m4v: { kind: 'VIDEO', contentType: 'video/mp4' },
  mov: { kind: 'VIDEO', contentType: 'video/quicktime' },
  mkv: { kind: 'VIDEO', contentType: 'video/x-matroska' },
  avi: { kind: 'VIDEO', contentType: 'video/x-msvideo' },
  webm: { kind: 'VIDEO', contentType: 'video/webm' },
};

export const extensionOf = (label: string, extension?: string | null) =>
  (extension ?? label.split('.').pop() ?? '').replace(/^\./, '').toLowerCase();

export const fileType = (label: string, extension?: string | null) =>
  TYPES[extensionOf(label, extension)] ?? { kind: 'DOCUMENT' as const, contentType: 'application/octet-stream' };

// The name a media gets from its file: the label without its extension.
export const mediaName = (label: string) => label.replace(/\.[^.]+$/, '').trim() || label;
