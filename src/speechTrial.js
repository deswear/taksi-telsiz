'use strict';

const { createRateLimiter } = require('./voiceBridge');

const MAX_AUDIO_BYTES = 1024 * 1024;
const MAX_SPOKEN_CHARS = 600;
const UPSTREAM_TIMEOUT_MS = 15_000;
const VOICES = { tr: 'flux-zeynep-tr', en: 'flux-sienna-en' };
const LOOPBACK_ADDRESSES = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

// An oversized body is drained rather than cut off, so the page still gets the reason.
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total <= maxBytes) chunks.push(chunk);
      else if (total > maxBytes * 4) req.destroy();
    });
    req.on('end', () => {
      if (total > maxBytes) reject(httpError(413, 'Kayıt çok uzun'));
      else resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

// Lets someone on their own computer speak to the dispatcher through Deepgram, without a phone line.
// Every request spends the key owner's credit, so it exists only on a server bound to loopback.
function createSpeechTrial(options = {}) {
  const apiKey = String(options.apiKey !== undefined ? options.apiKey : process.env.DEEPGRAM_API_KEY || '').trim();
  const fetchImpl = options.fetchImpl || fetch;
  const limiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxRequests: options.maxRequests || 120 });

  function isAvailable(req, server) {
    const bound = server.address();
    if (!apiKey || !bound || !LOOPBACK_ADDRESSES.includes(bound.address)) return false;
    if (req.headers['x-forwarded-for'] || req.headers.forwarded) return false;
    const host = String(req.headers.host || '');
    const origin = req.headers.origin;
    return LOOPBACK_HOST.test(host) && (!origin || origin === `http://${host}`);
  }

  async function callDeepgram(path, params, contentType, body) {
    if (!limiter('all').allowed) throw httpError(429, 'Deneme sınırı doldu, 10 dakika sonra tekrar deneyin');
    const query = new URLSearchParams({ ...params, mip_opt_out: 'true' });
    let response;
    try {
      response = await fetchImpl(`https://api.deepgram.com${path}?${query}`, {
        method: 'POST',
        headers: { Authorization: `Token ${apiKey}`, 'Content-Type': contentType },
        body,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (_) {
      throw httpError(502, 'Deepgram yanıt vermedi, internet bağlantısını kontrol edin');
    }
    if (response.ok) return response;
    if (response.status === 401 || response.status === 403) throw httpError(502, 'Deepgram anahtarı kabul etmedi');
    if (response.status === 402) throw httpError(502, 'Deepgram kredisi bitmiş');
    throw httpError(502, `Deepgram isteği geri çevirdi (HTTP ${response.status})`);
  }

  async function listen(req, language) {
    const contentType = String(req.headers['content-type'] || '');
    if (!contentType.startsWith('audio/')) throw httpError(415, 'Ses kaydı gönderin');
    const audio = await readBody(req, MAX_AUDIO_BYTES);
    if (audio.length === 0) throw httpError(400, 'Kayıt boş');
    const response = await callDeepgram(
      '/v1/listen',
      { model: 'nova-3', language: language === 'en' ? 'en' : 'tr', smart_format: 'true' },
      contentType,
      audio
    );
    const best = (await response.json())?.results?.channels?.[0]?.alternatives?.[0] || {};
    return { transcript: String(best.transcript || '').trim(), confidence: Number(best.confidence) || 0 };
  }

  async function speak({ text, language }) {
    const spoken = String(text || '').trim();
    if (!spoken) throw httpError(400, 'Okunacak metin yok');
    if (spoken.length > MAX_SPOKEN_CHARS) throw httpError(413, 'Metin çok uzun');
    const response = await callDeepgram(
      '/v2/speak',
      { model: VOICES[language === 'en' ? 'en' : 'tr'], encoding: 'mp3' },
      'application/json',
      JSON.stringify({ text: spoken })
    );
    return Buffer.from(await response.arrayBuffer());
  }

  return { isAvailable, listen, speak };
}

module.exports = { createSpeechTrial };
