// Local preview server. Test mode rewrites served bytes only; production files stay unchanged.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('.');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let release = { tag: '', legacy: false, failAsset: '' };
http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (process.env.COUNT_EMULATORS === '1' && pathname === '/__test/release' && req.method === 'POST') {
      let body = ''; for await (const chunk of req) body += chunk;
      const next = JSON.parse(body);
      if (!/^[a-z0-9-]{0,60}$/.test(next.tag || '')) throw new Error('Invalid test release');
      release = { tag: next.tag || '', legacy: !!next.legacy, failAsset: next.failAsset || '' };
      res.writeHead(200); res.end('OK'); return;
    }
    if (!pathname.startsWith('/count/')) { res.writeHead(302, { Location: '/count/' }); res.end(); return; }
    if (release.failAsset && pathname === '/count/' + release.failAsset) { res.writeHead(503); res.end('Test download failure'); return; }
    const file = path.resolve(root, pathname.slice(7) || 'index.html');
    if (!file.startsWith(root + path.sep)) throw new Error('Invalid path');
    let bytes = await readFile(file);
    if (release.tag && file.endsWith(path.sep + 'sw.js')) {
      if (release.legacy) bytes = await readFile(path.join(root, 'tests/fixtures/sw-v7.js'));
      bytes = Buffer.from(bytes.toString().replace(/count-shell-v\d+/, `count-shell-test-${release.tag}`));
    }
    if (process.env.COUNT_EMULATORS === '1' && file.endsWith(path.sep + 'config.js')) {
      bytes = Buffer.from("window.firebaseConfig = { apiKey: 'demo-key', projectId: 'demo-count', authDomain: 'demo-count.firebaseapp.com' };");
    }
    if (process.env.COUNT_EMULATORS === '1' && file.endsWith(path.sep + 'app.js')) {
      bytes = Buffer.from(bytes.toString()
        .replace("import { initializeApp }", "import { connectAuthEmulator, signInAnonymously } from './vendor/firebase-auth.js'; import { connectFirestoreEmulator, disableNetwork, enableNetwork, getDoc } from './vendor/firebase-firestore.js'; import { initializeApp }")
        .replace('await enableMultiTabIndexedDbPersistence(db);', "connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); window.countTest = { uid: () => auth.currentUser.uid, disableNetwork: () => disableNetwork(db), enableNetwork: () => enableNetwork(db), category: async id => (await getDoc(doc(db, 'users', auth.currentUser.uid, 'categories', id))).data() }; await enableMultiTabIndexedDbPersistence(db);")
        .replace('onAuthStateChanged(auth, current => {', "await new Promise(resolve => { const off = onAuthStateChanged(auth, () => { off(); resolve(); }); }); if (!auth.currentUser) await signInAnonymously(auth); onAuthStateChanged(auth, current => {"));
      if (release.legacy) {
        bytes = Buffer.from(bytes.toString().replace("import { startAppUpdates } from './updates.mjs';", '').replace(/startAppUpdates\(\{[\s\S]*$/, "navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'}).then(() => navigator.serviceWorker.ready).then(() => { document.documentElement.dataset.offlineReady = 'true'; });"));
      }
      if (release.tag) bytes = Buffer.from(`document.documentElement.dataset.testRelease = '${release.tag}';\n${bytes.toString()}`);
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(bytes);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(4173, '127.0.0.1', () => console.log('Count preview: http://127.0.0.1:4173/count/'));
