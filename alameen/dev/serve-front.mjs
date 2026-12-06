// Static server for the built Twenty front: node serve-front.mjs <buildDir> <port> <serverUrl>
// Serves files, falls back to index.html (SPA), and points the front at the API through window._env_.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const [, , dir, port, serverUrl] = process.argv;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.map': 'application/json', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json',
};
const env = `window._env_ = ${JSON.stringify({ REACT_APP_SERVER_BASE_URL: serverUrl })};`;

const indexHtml = async () =>
  (await readFile(join(dir, 'index.html'), 'utf8')).replace(
    /(<script id="twenty-env-config">)[\s\S]*?(<\/script>)/,
    `$1${env}$2`,
  );

createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(dir, path);
    if (!file.startsWith(dir)) throw new Error('outside root');
    const info = await stat(file).catch(() => null);
    if (info?.isFile() && !file.endsWith('index.html')) {
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
      return res.end(await readFile(file));
    }
    res.writeHead(200, { 'content-type': types['.html'] });
    res.end(await indexHtml());
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
}).listen(Number(port), '127.0.0.1', () => console.log(`front on ${port}`));
