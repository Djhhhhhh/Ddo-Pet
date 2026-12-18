'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PetStateStore } = require('./state');
const { getPrimaryLanIp, getLanAddresses } = require('./network');

const PORT = Number(process.env.DDO_PET_PORT || process.env.DDO_ORB_PORT || 27182);
const HOST = process.env.DDO_PET_HOST || process.env.DDO_ORB_HOST || '0.0.0.0';
const ROOT_DIR = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT_DIR, 'client');
const DIST_APK = path.join(ROOT_DIR, 'dist', 'ddo-pet.apk');

function computeClientHash() {
  const hash = crypto.createHash('sha1');
  for (const name of ['index.html', 'engine.js']) {
    try {
      hash.update(fs.readFileSync(path.join(CLIENT_DIR, name)));
    } catch (_) {}
  }
  return hash.digest('hex').slice(0, 12);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.apk': 'application/vnd.android.package-archive'
};

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, data) {
  setCors(res);
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 65536) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, filePath, extraHeaders = {}) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    setCors(res);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.apk' ? 'no-store' : 'no-cache',
      ...extraHeaders
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function createServer(port = PORT, host = HOST) {
  const store = new PetStateStore();
  const sseClients = new Set();
  let currentClientHash = computeClientHash();
  let watchDebounce = null;
  let clientWatcher = null;

  function broadcastSse(eventName, data) {
    const line = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(line);
      } catch (_) {
        sseClients.delete(res);
      }
    }
  }

  function pushClientUpdate(force = false) {
    const nextHash = computeClientHash();
    const changed = nextHash !== currentClientHash;
    currentClientHash = nextHash;
    if (force || changed) {
      console.log(`[ddo-pet] ↻ pushing OTA client update (hash=${nextHash}, force=${force}) | clients=${sseClients.size}`);
      broadcastSse('client_update', { type: 'client_update', clientHash: nextHash, force: Boolean(force) });
    }
    return { clientHash: nextHash, changed };
  }

  // Watch client/index.html & engine.js on Mac -> auto-push OTA hot update to phone!
  try {
    clientWatcher = fs.watch(CLIENT_DIR, (_evt, filename) => {
      if (filename && filename !== 'index.html' && filename !== 'engine.js') return;
      clearTimeout(watchDebounce);
      watchDebounce = setTimeout(() => pushClientUpdate(false), 400);
    });
  } catch (_) {}

  store.subscribe((payload) => {
    broadcastSse(payload.type, payload);
  });

  // Gentle 20s heartbeat to keep Wi-Fi / old Android WebView SSE alive
  const heartbeatTimer = setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(`: hb ${Date.now()}\n\n`);
      } catch (_) {
        sseClients.delete(res);
      }
    }
  }, 20000);
  heartbeatTimer.unref();

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    if (req.method === 'OPTIONS') {
      setCors(res);
      res.writeHead(204);
      res.end();
      return;
    }

    // --- SSE One-Way Stream for Mate 10 Pro ---
    if (req.method === 'GET' && pathname === '/events') {
      setCors(res);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write('retry: 3000\n');
      currentClientHash = computeClientHash();
      res.write(`event: init\ndata: ${JSON.stringify({ type: 'init', clientHash: currentClientHash, snapshot: store.getSnapshot() })}\n\n`);
      sseClients.add(res);
      console.log(`[ddo-pet] + client connected (${req.socket.remoteAddress}) | total=${sseClients.size}`);

      req.on('close', () => {
        sseClients.delete(res);
        console.log(`[ddo-pet] - client disconnected (${req.socket.remoteAddress}) | total=${sseClients.size}`);
      });
      return;
    }

    // --- REST API ---
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'ddo-pet',
        port,
        lanIp: getPrimaryLanIp(),
        clients: sseClients.size,
        clientHash: computeClientHash(),
        hasApk: fs.existsSync(DIST_APK)
      });
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        ok: true,
        clients: sseClients.size,
        lanIp: getPrimaryLanIp(),
        port,
        clientHash: computeClientHash(),
        hasApk: fs.existsSync(DIST_APK),
        snapshot: store.getSnapshot()
      });
    }

    if (req.method === 'POST' && pathname === '/api/reload') {
      const info = pushClientUpdate(true);
      return sendJson(res, 200, { ok: true, clients: sseClients.size, ...info });
    }

    if (req.method === 'POST' && pathname === '/api/state') {
      try {
        const body = await readJsonBody(req);
        const result = store.applyPatch(body);
        return sendJson(res, 200, { ok: true, clients: sseClients.size, ...result });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/action') {
      try {
        const body = await readJsonBody(req);
        const result = store.triggerAction(body);
        return sendJson(res, 200, { ok: true, clients: sseClients.size, ...result });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/reset') {
      const result = store.reset();
      return sendJson(res, 200, { ok: true, clients: sseClients.size, ...result });
    }

    // --- Direct APK Download for Mate 10 Pro ---
    if (req.method === 'GET' && (pathname === '/ddo-pet.apk' || pathname === '/ddo-orb.apk')) {
      return serveStatic(res, DIST_APK, {
        'Content-Disposition': 'attachment; filename="ddo-pet.apk"'
      });
    }

    // --- Static Display & Admin Pages ---
    if (req.method === 'GET') {
      if (pathname === '/' || pathname === '/index.html') {
        return serveStatic(res, path.join(CLIENT_DIR, 'index.html'));
      }
      if (pathname === '/admin' || pathname === '/admin.html') {
        return serveStatic(res, path.join(CLIENT_DIR, 'admin.html'));
      }
      const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      const target = path.join(CLIENT_DIR, safeRel);
      if (target.startsWith(CLIENT_DIR)) {
        return serveStatic(res, target);
      }
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  server.on('close', () => {
    clearInterval(heartbeatTimer);
    clearTimeout(watchDebounce);
    if (clientWatcher) { try { clientWatcher.close(); } catch (_) {} }
    for (const res of sseClients) {
      try { res.end(); } catch (_) {}
    }
    sseClients.clear();
  });

  return { server, store, port, host };
}

if (require.main === module) {
  const { server, port, host } = createServer();
  server.listen(port, host, () => {
    const ip = getPrimaryLanIp();
    const all = getLanAddresses();
    console.log('');
    console.log('  ◈  DDO-PET SERVER ONLINE');
    console.log('  ──────────────────────────────────────────');
    console.log(`  Port      : ${port} (bind ${host})`);
    console.log(`  Display   : http://${ip}:${port}/`);
    console.log(`  Admin UI  : http://localhost:${port}/admin`);
    if (fs.existsSync(DIST_APK)) {
      console.log(`  APK DL    : http://${ip}:${port}/ddo-pet.apk`);
    }
    if (all.length > 1) {
      console.log(`  All IPs   : ${all.map((a) => `${a.name}:${a.address}`).join(', ')}`);
    }
    console.log('  ──────────────────────────────────────────');
    console.log('');
  });
}

module.exports = { createServer };
