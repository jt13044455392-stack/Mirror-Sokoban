import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , port, prefix] = process.argv;
const repository = fileURLToPath(new URL('../dist', import.meta.url));
const root = resolve(process.env.SOKOBAN_TEST_ROOT ?? repository);
const MIME = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (prefix !== '/' && pathname === prefix.slice(0, -1)) {
      response.writeHead(301, { location: prefix }).end();
      return;
    }
    // The Pages origin deliberately has no chapter resources at its root.
    if (!pathname.startsWith(prefix)) {
      response.writeHead(404).end();
      return;
    }
    const relative = pathname.slice(prefix.length) || 'index.html';
    const filename = resolve(root, relative);
    const contentType = MIME[extname(filename)];
    if (!filename.startsWith(`${root}${sep}`) || !contentType || relative.split('/').some((part) => part.startsWith('.') || part === 'node_modules')) {
      response.writeHead(404).end();
      return;
    }
    const body = await readFile(filename);
    response.writeHead(200, { 'content-type': `${contentType}; charset=utf-8` });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(Number(port), '127.0.0.1');
