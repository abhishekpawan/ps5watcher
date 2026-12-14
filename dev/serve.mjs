// Tiny static server for local testing. No dependencies. Binds to 127.0.0.1 only.
// Usage: node dev/serve.mjs [--port 8080] [--data dev/fixtures] [--root build]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
function opt(name, fallback) {
  const i = args.indexOf('--' + name);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
}
const port = Number(opt('port', '8080'));
// --root build serves the output of tools/build-pages.mjs (game and project pages included)
const siteDir = path.resolve(root, opt('root', 'site'));
const dataArg = opt('data', null);
const dataDir = dataArg ? path.resolve(process.cwd(), dataArg) : null;

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function send(res, code, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

function serveFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const type = types[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).pipe(res);
  });
}

// Resolve a URL path inside a base folder; null if it escapes.
function inside(base, rel) {
  const target = path.resolve(base, '.' + path.sep + rel);
  return target === base || target.startsWith(base + path.sep) ? target : null;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (pathname.includes('\0') || pathname.split(/[\\/]/).includes('..')) return send(res, 403, 'Forbidden');
  if (pathname.endsWith('/')) pathname += 'index.html';

  const m = pathname.match(/^\/data\/([A-Za-z0-9_.-]+\.json)$/);
  if (m && dataDir && m[1] !== 'site.json') {
    const f = inside(dataDir, m[1]);
    return f ? serveFile(res, f) : send(res, 403, 'Forbidden');
  }
  const f = inside(siteDir, pathname.slice(1));
  if (!f) return send(res, 403, 'Forbidden');
  serveFile(res, f);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`PS5 Watcher dev server: http://127.0.0.1:${port}/`);
  console.log(dataDir ? `Data (except site.json) from: ${dataDir}` : 'Data from: site/data/');
});
