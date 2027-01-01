'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { DispatchEngine } = require('./dispatchEngine');
const { DrillDesk } = require('./drillDesk');
const { createSpeechTrial } = require('./speechTrial');
const {
  createSessionStore,
  createRateLimiter,
  isValidE164,
  languageForPhone,
  maskPhone,
  parseOutboundPrefixes,
  triggerOutboundJudgeCall,
  attachDriverAcceptNotifications,
  verifyTwilioSignature,
  buildConversationRelayTwiml,
  handleVoiceUtterance,
  attachConversationRelayWs,
} = require('./voiceBridge');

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

function readRawBody(req, maxBytes = 65_536) {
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
      resolve(chunks.length === 0 ? '' : Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function sendXml(res, statusCode, xml) {
  const body = String(xml || '');
  res.writeHead(statusCode, {
    'Content-Type': 'text/xml; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

// Judges and visitors share one public instance, so nobody's phone number is shown to the others.
function maskVoicePhones(value) {
  return JSON.parse(
    JSON.stringify(value, (key, val) => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
      const out = { ...val };
      if (out.customerPhone && String(out.source || '').startsWith('twilio-voice')) {
        out.customerPhone = maskPhone(out.customerPhone);
      }
      if (out.callerPhone) out.callerPhone = maskPhone(out.callerPhone);
      if (out.channel && out.to) out.to = maskPhone(out.to);
      return out;
    })
  );
}

// The last X-Forwarded-For entry is added by the platform proxy; earlier ones can be forged.
function resolveClientIp(req) {
  const chain = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return chain[chain.length - 1] || req.socket.remoteAddress || 'local';
}

function parseFormEncoded(raw) {
  const params = {};
  const sp = new URLSearchParams(raw || '');
  for (const [key, value] of sp.entries()) {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      if (Array.isArray(params[key])) {
        params[key].push(value);
      } else {
        params[key] = [params[key], value];
      }
    } else {
      params[key] = value;
    }
  }
  return params;
}

function resolvePublicBaseUrl(req) {
  const envBase = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (envBase) return envBase;
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = protoHeader === 'https' || protoHeader === 'http' ? protoHeader : 'http';
  const host = String(req.headers.host || '127.0.0.1').trim();
  return `${proto}://${host}`;
}

function resolveTwilioCandidateUrls(req, reqUrl) {
  const candidates = new Set();
  const suffix = `${reqUrl.pathname}${reqUrl.search}`;
  const publicBase = resolvePublicBaseUrl(req);
  if (publicBase) {
    candidates.add(`${publicBase}${suffix}`);
  }

  let envProto = '';
  const envBase = String(process.env.PUBLIC_BASE_URL || '').trim();
  if (envBase) {
    try {
      const parsedEnv = new URL(envBase);
      if (parsedEnv.protocol === 'https:' || parsedEnv.protocol === 'http:') {
        envProto = parsedEnv.protocol.slice(0, -1);
      }
    } catch (_) {}
  }

  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : (envProto || 'http');
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const rawHost = String(req.headers.host || '').trim();

  for (const h of [forwardedHost, rawHost]) {
    if (!h) continue;
    candidates.add(`${proto}://${h}${suffix}`);
    const cleanHost = h.replace(/:(443|80)$/, '');
    if (cleanHost !== h) {
      candidates.add(`${proto}://${cleanHost}${suffix}`);
    }
  }

  return Array.from(candidates);
}

function canonicalStaticPath(pathname) {
  const effectivePath = pathname === '/.well-known/agent-manifest.json' ? '/agent-manifest.json' : pathname;
  const rel = effectivePath === '/' ? 'index.html' : effectivePath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, rel);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    return { resolved: null, canonicalPath: null };
  }
  const canonicalRel = path.relative(PUBLIC_DIR, resolved).split(path.sep).join('/');
  return { resolved, canonicalPath: `/${canonicalRel}` };
}

function isOpenAgenticCorsPath(canonicalPath) {
  if (!canonicalPath) return false;
  return (
    canonicalPath === '/agent-manifest.json' ||
    canonicalPath === '/links.json' ||
    canonicalPath.endsWith('.network.json') ||
    canonicalPath.startsWith('/bridge/') ||
    canonicalPath.startsWith('/runtime/')
  );
}

function sendStaticFile(res, filePath, options = {}) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'Dosya bulunamadı' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; form-action 'self';",
    };
    if (!options.allowCrossOriginFrame) {
      headers['X-Frame-Options'] = 'SAMEORIGIN';
    }
    if (options.corsOpen) {
      headers['Access-Control-Allow-Origin'] = '*';
      headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
}

const AFET_TELSIZ_ORIGIN = 'https://afet-telsiz-adk-382722681382.europe-west1.run.app';

// The drill desk is the only API another site may call, and only the sites listed here.
function drillCaller(req) {
  const origin = String(req.headers.origin || '');
  const partners = [AFET_TELSIZ_ORIGIN, ...String(process.env.DRILL_EXTRA_ORIGINS || '').split(',')];
  if (partners.includes(origin)) return { allowed: true, partner: origin };
  let sameSite = !origin;
  try {
    sameSite = sameSite || new URL(origin).host === req.headers.host;
  } catch (_) {}
  return { allowed: sameSite, partner: '' };
}

function createServer(options = {}) {
  const engine = options.engine || new DispatchEngine(options.engineOptions || {});
  const sseClients = new Set();
  const voiceLogs = [];
  const confirmationLogs = [];
  const sessionStore = createSessionStore();
  const simulateSessionStore = createSessionStore();
  const twilioAuthToken = String(
    options.twilioAuthToken !== undefined ? options.twilioAuthToken : (process.env.TWILIO_AUTH_TOKEN || '')
  ).trim();
  const messagingJobs = new Set();
  const voiceOptions = { ...(options.voiceOptions || {}), messagingJobs };
  const outboundLimiter = createRateLimiter(
    options.outboundRateLimit || { windowMs: 10 * 60 * 1000, maxRequests: 3 }
  );
  const dayMs = 24 * 60 * 60 * 1000;
  const outboundDailyLimiter = createRateLimiter({
    windowMs: dayMs,
    maxRequests: options.outboundDailyLimit || Number(process.env.OUTBOUND_DAILY_LIMIT) || 30,
  });
  const outboundNumberLimiter = createRateLimiter({ windowMs: dayMs, maxRequests: 3 });
  const outboundPrefixes = parseOutboundPrefixes(
    options.outboundAllowedPrefixes || process.env.OUTBOUND_ALLOWED_PREFIXES
  );
  const speechTrial = createSpeechTrial(options.speechTrial);
  const drillDesk = new DrillDesk(options.drillOptions);
  const drillLimiter = createRateLimiter(options.drillRateLimit || { windowMs: 10 * 60 * 1000, maxRequests: 60 });
  const drillHourlyLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, maxRequests: 600 });
  const unsubscribeConfirmations = attachDriverAcceptNotifications(engine, {
    ...voiceOptions,
    confirmationLogs,
  });

  const unsubscribe = engine.subscribe((event) => {
    const payload = `event: ${event.type}\ndata: ${JSON.stringify(maskVoicePhones(event))}\n\n`;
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
      if (pathname.startsWith('/api/drill/')) {
        const caller = drillCaller(req);
        res.setHeader('Vary', 'Origin');
        if (!caller.allowed) return sendJson(res, 403, { error: 'This site may not use the drill desk' });
        if (caller.partner) {
          res.setHeader('Access-Control-Allow-Origin', caller.partner);
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        }
        if (method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }
        if (method === 'POST' && !String(req.headers['content-type'] || '').startsWith('application/json')) {
          return sendJson(res, 415, { error: 'Send JSON' });
        }
        if (method === 'POST' && pathname === '/api/drill/requests') {
          const visitorRate = drillLimiter(resolveClientIp(req));
          const rate = visitorRate.allowed ? drillHourlyLimiter('all') : visitorRate;
          if (!rate.allowed) {
            return sendJson(res, 429, { error: 'Too many drills', retryAfterSec: rate.retryAfterSec });
          }
          return sendJson(res, 201, { drill: drillDesk.open(await readJsonBody(req, 4096)) });
        }
        const exerciseMatch = pathname.match(/^\/api\/drill\/exercises\/([0-9a-f]{32})$/);
        if (exerciseMatch && method === 'GET') {
          return sendJson(res, 200, { exercise: drillDesk.readExercise(exerciseMatch[1]) });
        }
        const drillMatch = pathname.match(/^\/api\/drill\/requests\/([0-9a-f]{32})(?:\/(accept|decline|arrived|finished|retry))?$/);
        if (drillMatch && method === 'GET' && !drillMatch[2]) {
          return sendJson(res, 200, { drill: drillDesk.read(drillMatch[1]) });
        }
        if (drillMatch && method === 'POST' && drillMatch[2]) {
          const body = await readJsonBody(req, 4096);
          return sendJson(res, 200, { drill: drillDesk.act(drillMatch[1], drillMatch[2], body.unit_id) });
        }
        return sendJson(res, 404, { error: 'Not found' });
      }

      if (method === 'OPTIONS') {
        const { canonicalPath } = canonicalStaticPath(pathname);
        if (isOpenAgenticCorsPath(canonicalPath) && !pathname.includes('..')) {
          res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end();
          return;
        }
      }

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
          voiceBridge: true,
          speechTrial: speechTrial.isAvailable(req, server),
          engineMode: (voiceOptions.apiKey !== undefined ? voiceOptions.apiKey : process.env.GEMINI_API_KEY)
            ? 'gemini'
            : 'deterministic-rules',
          geminiConfigured: Boolean(
            voiceOptions.apiKey !== undefined ? voiceOptions.apiKey : process.env.GEMINI_API_KEY
          ),
          geminiModel: voiceOptions.model || process.env.GEMINI_MODEL || 'gemini-3.8-flash',
          twilioOutboundConfigured: Boolean(
            process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER
          ),
        });
      }

      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, serverTime: Date.now(), uiLocales: ['tr', 'en'] });
      }

      if (method === 'GET' && pathname === '/api/state') {
        return sendJson(res, 200, maskVoicePhones(engine.getState()));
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
        res.write(`event: snapshot\ndata: ${JSON.stringify({ type: 'snapshot', payload: maskVoicePhones(engine.getState()) })}\n\n`);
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

      if ((method === 'GET' || method === 'POST') && pathname === '/api/voice/twiml') {
        let params = {};
        if (method === 'POST') {
          const rawBody = await readRawBody(req);
          const contentType = String(req.headers['content-type'] || '').toLowerCase();
          if (contentType.includes('application/x-www-form-urlencoded')) {
            params = parseFormEncoded(rawBody);
          } else if (rawBody.trim() && contentType.includes('application/json')) {
            try {
              params = JSON.parse(rawBody);
            } catch (_) {
              params = {};
            }
          }
        }

        const baseUrl = resolvePublicBaseUrl(req);
        if (twilioAuthToken) {
          const sig = String(req.headers['x-twilio-signature'] || '');
          const candidateUrls = resolveTwilioCandidateUrls(req, reqUrl);
          const valid = candidateUrls.some((candidateUrl) =>
            verifyTwilioSignature(twilioAuthToken, candidateUrl, params, sig)
          );
          if (!valid) {
            console.warn(
              '[twilio-twiml-403]',
              JSON.stringify({
                method,
                contentType: String(req.headers['content-type'] || ''),
                hasSignature: Boolean(sig),
                signatureLen: sig.length,
                host: String(req.headers.host || ''),
                xForwardedHost: String(req.headers['x-forwarded-host'] || ''),
                xForwardedProto: String(req.headers['x-forwarded-proto'] || ''),
                candidateUrls,
                paramCount: Object.keys(params).length,
                paramKeys: Object.keys(params).sort(),
              })
            );
            return sendJson(res, 403, { error: 'Geçersiz Twilio imzası' });
          }
        }

        const wsUrl = baseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:') + '/ws/conversation-relay';
        const caller = String(params.Direction || '').startsWith('outbound') ? params.To : params.From;
        const language = languageForPhone(caller) === 'tr' ? 'tr-TR' : 'en-US';
        const twiml = buildConversationRelayTwiml({ wsUrl, language });
        return sendXml(res, 200, twiml);
      }

      if (method === 'POST' && pathname === '/api/voice/simulate') {
        const body = await readJsonBody(req);
        const rawCallSid = typeof body.callSid === 'string' ? body.callSid.trim() : '';
        const callSid = /^[A-Za-z0-9_-]{3,48}$/.test(rawCallSid)
          ? rawCallSid
          : `SIM-${crypto.randomBytes(6).toString('hex')}`;
        const result = await handleVoiceUtterance({
          engine,
          utterance: body.utterance || '',
          callerPhone: body.callerPhone || '',
          callSid,
          languageHint: body.language || '',
          options: voiceOptions,
          voiceLogs,
          sessionStore: simulateSessionStore,
          confirmationLogs,
        });
        return sendJson(res, 200, maskVoicePhones({ ...result, sessionCallSid: result.callSid || callSid }));
      }

      if (method === 'POST' && pathname.startsWith('/api/speech-trial/') && speechTrial.isAvailable(req, server)) {
        if (pathname === '/api/speech-trial/listen') {
          return sendJson(res, 200, await speechTrial.listen(req, reqUrl.searchParams.get('lang')));
        }
        if (pathname === '/api/speech-trial/speak') {
          const audio = await speechTrial.speak(await readJsonBody(req));
          res.writeHead(200, {
            'Content-Type': 'audio/mpeg',
            'Content-Length': audio.length,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          return res.end(audio);
        }
      }

      if (method === 'GET' && pathname === '/api/voice/logs') {
        return sendJson(res, 200, maskVoicePhones({ logs: voiceLogs.slice(0, 50) }));
      }

      if (method === 'GET' && pathname === '/api/voice/confirmations') {
        return sendJson(res, 200, maskVoicePhones({ confirmations: confirmationLogs.slice(0, 50) }));
      }

      if (method === 'POST' && pathname === '/api/voice/outbound-call') {
        const rate = outboundLimiter(resolveClientIp(req));
        if (!rate.allowed) {
          return sendJson(res, 429, {
            error: `Çok fazla arama denemesi. ${rate.retryAfterSec} sn sonra tekrar deneyin.`,
            retryAfterSec: rate.retryAfterSec,
          });
        }
        const body = await readJsonBody(req);
        const to = String(body.to || '').trim();
        if (isValidE164(to)) {
          if (!outboundPrefixes.some((prefix) => to.startsWith(prefix))) {
            return sendJson(res, 403, {
              error: `Outbound demo calls are limited to ${outboundPrefixes.join(', ')} numbers.`,
            });
          }
          const numberRate = outboundNumberLimiter(to);
          const dailyRate = numberRate.allowed ? outboundDailyLimiter('all') : numberRate;
          if (!dailyRate.allowed) {
            return sendJson(res, 429, {
              error: 'Daily demo call limit reached. Please call the hotline number instead.',
              retryAfterSec: dailyRate.retryAfterSec,
            });
          }
        }
        const baseUrl = resolvePublicBaseUrl(req);
        const twimlUrl = `${baseUrl}/api/voice/twiml`;
        const wsUrl = baseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:') + '/ws/conversation-relay';
        const wantsTurkish = body.language ? body.language === 'tr' : languageForPhone(to) === 'tr';
        const twiml = buildConversationRelayTwiml({ wsUrl, language: wantsTurkish ? 'tr-TR' : 'en-US' });
        const callResult = await triggerOutboundJudgeCall({
          to,
          twimlUrl,
          twiml,
          options: voiceOptions,
        });
        return sendJson(res, 200, callResult);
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
        const { resolved, canonicalPath } = canonicalStaticPath(pathname);
        if (!resolved) {
          return sendJson(res, 403, { error: 'Erişim reddedildi' });
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          return sendStaticFile(res, resolved, {
            corsOpen: isOpenAgenticCorsPath(canonicalPath),
            allowCrossOriginFrame: canonicalPath.startsWith('/bridge/'),
          });
        }
        return sendStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
      }

      return sendJson(res, 404, { error: 'Uç nokta bulunamadı' });
    } catch (err) {
      const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 400;
      return sendJson(res, status, { error: err && err.message ? err.message : 'Sunucu hatası' });
    }
  });

  const wsRelay = attachConversationRelayWs(server, engine, {
    ...voiceOptions,
    voiceLogs,
    confirmationLogs,
    sessionStore,
    // Unsigned sockets (the browser simulator) still work, but can never trigger a text message.
    verifyUpgrade(req) {
      if (!twilioAuthToken) return true;
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const signature = String(req.headers['x-twilio-signature'] || '');
      return resolveTwilioCandidateUrls(req, reqUrl).some((url) =>
        verifyTwilioSignature(twilioAuthToken, url.replace(/^http/, 'ws'), {}, signature)
      );
    },
  });

  const originalClose = server.close.bind(server);
  server.close = (cb) => {
    clearInterval(heartbeat);
    wsRelay.closeAll();
    for (const client of sseClients) {
      try {
        client.end();
      } catch (_) {}
    }
    sseClients.clear();
    return originalClose(cb);
  };

  server.on('close', () => {
    clearInterval(heartbeat);
    drillDesk.destroy();
    unsubscribe();
    unsubscribeConfirmations();
    wsRelay.closeAll();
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
