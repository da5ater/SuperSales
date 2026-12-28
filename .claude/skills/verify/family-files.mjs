import { execFileSync } from 'node:child_process';

export const transcript = 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه';

export async function familyFiles(seed) {
  const { default: sharp } = await import('sharp');
  const bytes = execFileSync('espeak-ng', ['-v', 'ar', '-s', String(145 + seed % 30), '--stdout', 'شقة مية وعشرين متر بسعر مليون ونص جنيه']);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  const files = [{ bytes, label: 'flat.wav', mimeType: 'audio/wav' }];
  const walls = ['#d3e4ee', '#f2ceb1', '#bdd9cc', '#cac0dd', '#efdcac', '#cdd5b7'];
  for (const [index, color] of walls.entries()) {
    const room = `<svg width="320" height="200" xmlns="http://www.w3.org/2000/svg">
      <rect width="320" height="200" fill="${color}"/>
      <path d="M0 180 L60 144 H260 L320 180 V200 H0Z" fill="#94775a"/>
      <path d="M0 0 L60 24 V144 L0 180Z" fill="#000" opacity=".12"/>
      <path d="M260 24 L320 0 V180 L260 144Z" fill="#fff" opacity=".3"/>
      <rect x="${72 + index * 19}" y="42" width="76" height="65" fill="#92c6e5" stroke="white" stroke-width="6"/>
      <rect x="${140 - index * 18}" y="114" rx="6" width="110" height="40" fill="#425465"/>
      <rect x="0" y="199" width="320" height="1" fill="#${(seed % 16777216).toString(16).padStart(6, '0')}"/>
    </svg>`;
    files.push({ bytes: await sharp(Buffer.from(room)).png().toBuffer(), label: `room-${index + 1}.png`, mimeType: 'image/png' });
  }
  return files;
}
