// Local preview server. Test mode rewrites served bytes only; production files stay unchanged.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('.');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!pathname.startsWith('/count/')) { res.writeHead(302, { Location: '/count/' }); res.end(); return; }
    const file = path.resolve(root, pathname.slice(7) || 'index.html');
    if (!file.startsWith(root + path.sep)) throw new Error('Invalid path');
    let bytes = await readFile(file);
    if (process.env.COUNT_EMULATORS === '1' && file.endsWith(path.sep + 'config.js')) {
      bytes = Buffer.from("window.firebaseConfig = { apiKey: 'demo-key', projectId: 'demo-count', authDomain: 'demo-count.firebaseapp.com' };");
    }
    if (process.env.COUNT_EMULATORS === '1' && file.endsWith(path.sep + 'app.js')) {
      bytes = Buffer.from(bytes.toString()
        .replace('auth = firebase.auth(); db = firebase.firestore();', "auth = firebase.auth(); db = firebase.firestore(); auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true });")
        .replace('await db.enablePersistence', "db.useEmulator('127.0.0.1', 8080); await db.enablePersistence")
        .replace('auth.onAuthStateChanged(current => {', "await new Promise(resolve => { const off = auth.onAuthStateChanged(() => { off(); resolve(); }); }); if (!auth.currentUser) await auth.signInAnonymously(); auth.onAuthStateChanged(current => {"));
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(bytes);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(4173, '127.0.0.1', () => console.log('Count preview: http://127.0.0.1:4173/count/'));
