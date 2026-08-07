/**
 * Winziger statischer Server fuer die lokale Entwicklung.
 *
 * ES-Module und Service Worker funktionieren nicht ueber `file://` -- deshalb
 * braucht es fuer den Blick in die App einen HTTP-Server. Node bringt alles
 * Noetige mit, eine Abhaengigkeit waere unnoetig.
 *
 * Aufruf:  node tools/serve.mjs [port]
 */

import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
const PORT = Number(process.argv[2]) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};

const server = createServer((request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';

  // Ausbruch aus dem Projektverzeichnis verhindern.
  const filePath = join(ROOT, normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(ROOT)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  let stats;
  try {
    stats = statSync(filePath);
  } catch (error) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nicht gefunden');
    return;
  }
  if (stats.isDirectory()) {
    response.writeHead(301, { Location: `${pathname}/` }).end();
    return;
  }

  response.writeHead(200, {
    'Content-Type': MIME[extname(filePath).toLowerCase()] || 'application/octet-stream',
    // Waehrend der Entwicklung soll nichts im Browsercache haengen bleiben.
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Service-Worker-Allowed': '/',
  });
  createReadStream(filePath).pipe(response);
});

server.listen(PORT, () => {
  console.log(`Typing Fritze laeuft auf http://localhost:${PORT}/`);
  console.log('Beenden mit Strg+C.');
});
