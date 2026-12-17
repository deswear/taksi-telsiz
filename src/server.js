'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { DispatchEngine } = require('./dispatchEngine');

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const ADDRESS_PARSER_FILE = path.resolve(__dirname, 'addressParser.js');
const DISPATCH_ENGINE_FILE = path.resolve(__dirname, 'dispatchEngine.js');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('İstek gövdesi çok büyük');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        const err = new Error('Geçersiz JSON gövdesi');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendStaticFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'Dosya bulunamadı' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self';",
    });
    res.end(data);
  });
}

function createServer(options = {}) {
  const engine = options.engine || new DispatchEngine(options.engineOptions || {});
  const sseClients = new Set();

  const unsubscribe = engine.subscribe((event) => {
    const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch (_) {
        sseClients.delete(client);
      }
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': ping\n\n');
      } catch (_) {
        sseClients.delete(client);
      }
    }
  }, 15_000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(reqUrl.pathname);
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (method === 'GET' && pathname === '/health') {
        const snap = engine.getState();
        return sendJson(res, 200, {
          ok: true,
          service: 'taksi-telsiz',
          uiLocales: ['tr', 'en'],
          drivers: Array.isArray(snap.drivers) ? snap.drivers.length : 0,
          activeJobs: Array.isArray(snap.jobs)
            ? snap.jobs.filter((j) => j.status === 'OFFERED' || j.status === 'ACCEPTED').length
            : 0,
          activeSos: Number(snap.activeSosCount || 0),
        });
      }

      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, serverTime: Date.now(), uiLocales: ['tr', 'en'] });
      }

      if (method === 'GET' && pathname === '/api/state') {
        return sendJson(res, 200, engine.getState());
      }

      if (method === 'GET' && pathname === '/api/stats') {
        return sendJson(res, 200, { ok: true, stats: engine.getStats() });
      }

      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Content-Type-Options': 'nosniff',
        });
        res.write(`event: snapshot\ndata: ${JSON.stringify({ type: 'snapshot', payload: engine.getState() })}\n\n`);
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      const driverStatusMatch = pathname.match(/^\/api\/drivers\/([^/]+)\/status$/);
      if (method === 'POST' && driverStatusMatch) {
        const body = await readJsonBody(req);
        const driver = engine.setDriverStatus(driverStatusMatch[1], body.status);
        return sendJson(res, 200, { driver });
      }

      const driverLocationMatch = pathname.match(/^\/api\/drivers\/([^/]+)\/location$/);
      if (method === 'POST' && driverLocationMatch) {
        const body = await readJsonBody(req);
        const driver = engine.updateDriverLocation(driverLocationMatch[1], body.lat, body.lng);
        return sendJson(res, 200, { driver });
      }

      if (method === 'POST' && pathname === '/api/jobs') {
        const body = await readJsonBody(req);
        const job = engine.createJob(body);
        return sendJson(res, 201, { job });
      }

      const jobAcceptMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/accept$/);
      if (method === 'POST' && jobAcceptMatch) {
        const body = await readJsonBody(req);
        const job = engine.acceptJob(jobAcceptMatch[1], body.driverId);
        return sendJson(res, 200, { job });
      }

      const jobRejectMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/reject$/);
      if (method === 'POST' && jobRejectMatch) {
        const body = await readJsonBody(req);
        const job = engine.rejectJob(jobRejectMatch[1], body.driverId, body.reason || 'rejected');
        return sendJson(res, 200, { job });
      }

      const jobCompleteMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/complete$/);
      if (method === 'POST' && jobCompleteMatch) {
        const body = await readJsonBody(req);
        const job = engine.completeJob(jobCompleteMatch[1], body.driverId, body.nextStatus);
        return sendJson(res, 200, { job });
      }

      const jobCancelMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/cancel$/);
      if (method === 'POST' && jobCancelMatch) {
        const body = await readJsonBody(req);
        const job = engine.cancelJob(jobCancelMatch[1], body.reason);
        return sendJson(res, 200, { ok: true, job, snapshot: engine.getState() });
      }

      if (method === 'POST' && pathname === '/api/ptt') {
        const body = await readJsonBody(req);
        const message = engine.postPtt(body);
        return sendJson(res, 201, { message });
      }

      if (method === 'POST' && pathname === '/api/sos') {
        const body = await readJsonBody(req);
        const alert = engine.triggerSos(body);
        return sendJson(res, 201, { alert });
      }

      const sosResolveMatch = pathname.match(/^\/api\/sos\/([^/]+)\/resolve$/);
      if (method === 'POST' && sosResolveMatch) {
        const body = await readJsonBody(req);
        const alert = engine.resolveSos(sosResolveMatch[1], body.resolvedBy);
        return sendJson(res, 200, { alert });
      }

      if (method === 'GET' && pathname === '/vendor/address-parser.js') {
        return sendStaticFile(res, ADDRESS_PARSER_FILE);
      }

      if (method === 'GET' && pathname === '/vendor/dispatch-engine.js') {
        return sendStaticFile(res, DISPATCH_ENGINE_FILE);
      }

      if (method === 'GET' && !pathname.startsWith('/api/')) {
        const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const resolved = path.resolve(PUBLIC_DIR, rel);
        if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
          return sendJson(res, 403, { error: 'Erişim reddedildi' });
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          return sendStaticFile(res, resolved);
        }
        return sendStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
      }

      return sendJson(res, 404, { error: 'Uç nokta bulunamadı' });
    } catch (err) {
      const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 400;
      return sendJson(res, status, { error: err && err.message ? err.message : 'Sunucu hatası' });
    }
  });

  server.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    for (const client of sseClients) {
      try {
        client.end();
      } catch (_) {}
    }
    sseClients.clear();
    if (!options.keepEngineAlive) {
      engine.destroy();
    }
  });

  return { server, engine };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3456);
  const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  const { server } = createServer();
  server.listen(port, host, () => {
    console.log(`TaksiTelsiz MVP dinlemede: http://${host}:${port}`);
  });
}

module.exports = { createServer };
