'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('../src/server');

const KEY = 'test-deepgram-key';

// Stands in for Deepgram: records each request and answers in the documented shape.
function fakeDeepgram({ status = 200, transcript = 'Taksim Meydanı\'na taksi istiyorum' } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: new URL(url), init });
    if (status !== 200) return new Response(JSON.stringify({ err_msg: `bad key ${KEY}` }), { status });
    if (String(url).includes('/v2/speak')) return new Response(Buffer.from('mp3-bytes'), { status: 200 });
    return Response.json({ results: { channels: [{ alternatives: [{ transcript, confidence: 0.97 }] }] } });
  };
  return { calls, fetchImpl };
}

async function withServer(speechTrial, run, host = '127.0.0.1') {
  const { server } = createServer({ speechTrial });
  await new Promise((resolve) => server.listen(0, host, resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const listen = (base, { body = Buffer.from('webm-audio'), lang = 'tr', headers = {} } = {}) =>
  fetch(`${base}/api/speech-trial/listen?lang=${lang}`, {
    method: 'POST',
    headers: { 'Content-Type': 'audio/webm;codecs=opus', ...headers },
    body,
  });

const speak = (base, payload) =>
  fetch(`${base}/api/speech-trial/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

const health = async (base) => (await fetch(`${base}/health`)).json();

test('speech trial turns a Turkish recording into text', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl }, async (base) => {
    assert.equal((await health(base)).speechTrial, true);
    const res = await listen(base);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { transcript: 'Taksim Meydanı\'na taksi istiyorum', confidence: 0.97 });

    const { url, init } = dg.calls[0];
    assert.equal(url.origin + url.pathname, 'https://api.deepgram.com/v1/listen');
    assert.equal(url.searchParams.get('model'), 'nova-3');
    assert.equal(url.searchParams.get('language'), 'tr');
    assert.equal(init.headers.Authorization, `Token ${KEY}`);
    assert.equal(init.headers['Content-Type'], 'audio/webm;codecs=opus');
    assert.equal(Buffer.from(init.body).toString(), 'webm-audio');
  });
});

test('speech trial asks for English when the page is in English', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl }, async (base) => {
    await listen(base, { lang: 'en' });
    assert.equal(dg.calls[0].url.searchParams.get('language'), 'en');
  });
});

test('speech trial reads the answer aloud with a Turkish voice', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl }, async (base) => {
    const res = await speak(base, { text: 'Taksiniz yolda.', language: 'tr' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    assert.equal(await res.text(), 'mp3-bytes');
    const { url, init } = dg.calls[0];
    assert.equal(url.origin + url.pathname, 'https://api.deepgram.com/v2/speak');
    assert.match(url.searchParams.get('model'), /^flux-[a-z]+-tr$/);
    assert.deepEqual(JSON.parse(init.body), { text: 'Taksiniz yolda.' });
  });
});

test('speech trial is off without a key', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: '', fetchImpl: dg.fetchImpl }, async (base) => {
    assert.equal((await health(base)).speechTrial, false);
    assert.equal((await listen(base)).status, 404);
    assert.equal((await speak(base, { text: 'a' })).status, 404);
    assert.equal(dg.calls.length, 0);
  });
});

test('speech trial stays off on a server that listens to the network, even with a key', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl }, async (base) => {
    assert.equal((await health(base)).speechTrial, false);
    assert.equal((await listen(base)).status, 404);
    assert.equal((await speak(base, { text: 'a' })).status, 404);
    assert.equal(dg.calls.length, 0);
  }, '0.0.0.0');
});

test('speech trial refuses proxied requests, other sites and foreign host names', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl }, async (base) => {
    assert.equal((await listen(base, { headers: { 'X-Forwarded-For': '203.0.113.9' } })).status, 404);
    assert.equal((await listen(base, { headers: { Origin: 'https://evil.example' } })).status, 404);
    const rebound = await new Promise((resolve, reject) => {
      const req = http.request(`${base}/api/speech-trial/listen`, {
        method: 'POST',
        headers: { Host: 'evil.example', 'Content-Type': 'audio/webm' },
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end('x');
    });
    assert.equal(rebound, 404);
    assert.equal(dg.calls.length, 0);
  });
});

test('speech trial refuses empty, oversized and non-audio input before spending credit', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl }, async (base) => {
    assert.equal((await listen(base, { body: Buffer.alloc(0) })).status, 400);
    assert.equal((await listen(base, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await listen(base, { body: Buffer.alloc(1024 * 1024 + 1) })).status, 413);
    assert.equal((await speak(base, { text: ' ' })).status, 400);
    assert.equal((await speak(base, { text: 'a'.repeat(601) })).status, 413);
    assert.equal(dg.calls.length, 0);
  });
});

test('speech trial stops after its request limit', async () => {
  const dg = fakeDeepgram();
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl, maxRequests: 2 }, async (base) => {
    assert.equal((await listen(base)).status, 200);
    assert.equal((await speak(base, { text: 'a' })).status, 200);
    assert.equal((await listen(base)).status, 429);
    assert.equal(dg.calls.length, 2);
  });
});

test('speech trial explains a refused key without repeating it', async () => {
  const dg = fakeDeepgram({ status: 401 });
  await withServer({ apiKey: KEY, fetchImpl: dg.fetchImpl }, async (base) => {
    const res = await listen(base);
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.match(text, /anahtar/i);
    assert.ok(!text.includes(KEY));
  });
});
