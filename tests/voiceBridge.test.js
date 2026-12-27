'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const net = require('node:net');

const { createServer } = require('../src/server');
const {
  isValidE164,
  verifyTwilioSignature,
  extractDispatchIntent,
  parseWsFrames,
} = require('../src/voiceBridge');

function computeTwilioSig(authToken, fullUrl, params) {
  let data = fullUrl;
  const keys = Object.keys(params || {}).sort();
  for (const key of keys) {
    data += key + String(params[key]);
  }
  return crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

function encodeMaskedClientTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const maskKey = crypto.randomBytes(4);
  const masked = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i += 1) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), maskKey, masked]);
  }
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 0x80 | 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, maskKey, masked]);
}

// Opens a relay socket, sends the frames in order and resolves once `expected` replies arrived.
function relayExchange({ port, frames, expected, headers = {} }) {
  return new Promise((resolve, reject) => {
    const replies = [];
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`relayExchange timed out with ${replies.length} replies`));
    }, 4000);
    let upgraded = false;
    let rx = Buffer.alloc(0);
    socket.on('connect', () => {
      const extra = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('');
      socket.write(
        `GET /ws/conversation-relay HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\n` +
          `Connection: Upgrade\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\n` +
          `Sec-WebSocket-Version: 13\r\n${extra}\r\n`
      );
    });
    socket.on('data', (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      if (!upgraded) {
        const end = rx.indexOf('\r\n\r\n');
        if (end === -1) return;
        upgraded = true;
        rx = rx.subarray(end + 4);
        for (const frame of frames) socket.write(encodeMaskedClientTextFrame(JSON.stringify(frame)));
      }
      const parsed = parseWsFrames(rx);
      rx = parsed.remaining;
      for (const frame of parsed.frames) {
        if (frame.opcode === 0x1) replies.push(JSON.parse(frame.payload.toString('utf8')));
      }
      if (replies.length >= expected) {
        clearTimeout(timer);
        socket.destroy();
        resolve(replies);
      }
    });
    socket.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function startTestServer(options = {}) {
  const { server, engine } = createServer({
    engineOptions: { offerTimeoutMs: 5000 },
    ...options,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, engine, port: addr.port, baseUrl };
}

test('verifyTwilioSignature accepts valid HMAC-SHA1 and rejects tampered or missing headers', () => {
  const token = 'test-auth-token-12345';
  const url = 'https://example.com/api/voice/twiml';
  const params = { CallSid: 'CA12345', From: '+905551112233', Body: 'Taksim' };
  const validSig = computeTwilioSig(token, url, params);

  assert.equal(verifyTwilioSignature(token, url, params, validSig), true);
  assert.equal(verifyTwilioSignature(token, url, params, validSig + 'x'), false);
  assert.equal(verifyTwilioSignature(token, url, { ...params, From: '+905559999999' }, validSig), false);
  assert.equal(verifyTwilioSignature(token, url, params, ''), false);
  assert.equal(verifyTwilioSignature('', url, params, validSig), false);
});

test('verifyTwilioSignature accepts default port variants (:443/:80) and trimmed auth tokens', () => {
  const token = 'test-auth-token-12345';
  const httpsUrl = 'https://example.com/api/voice/twiml';
  const httpsPortUrl = 'https://example.com:443/api/voice/twiml';
  const httpUrl = 'http://example.com/api/voice/twiml';
  const httpPortUrl = 'http://example.com:80/api/voice/twiml';
  const params = { CallSid: 'CA12345', From: '+905551112233' };

  const sigHttps = computeTwilioSig(token, httpsUrl, params);
  const sigHttpsPort = computeTwilioSig(token, httpsPortUrl, params);
  const sigHttp = computeTwilioSig(token, httpUrl, params);
  const sigHttpPort = computeTwilioSig(token, httpPortUrl, params);

  assert.equal(verifyTwilioSignature(`  ${token}\n`, httpsUrl, params, sigHttpsPort), true);
  assert.equal(verifyTwilioSignature(token, httpsPortUrl, params, sigHttps), true);
  assert.equal(verifyTwilioSignature(token, httpUrl, params, sigHttpPort), true);
  assert.equal(verifyTwilioSignature(token, httpPortUrl, params, sigHttp), true);
  assert.equal(verifyTwilioSignature(token, 'https://example.com:8443/api/voice/twiml', params, sigHttps), false);
  assert.equal(verifyTwilioSignature(token, httpsUrl, params, sigHttps + 'z'), false);
});

test('POST /api/voice/twiml accepts duplicate form keys and :443 default-port signatures', async () => {
  const authToken = 'twilio-secret-test-key';
  const prevPublicBase = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = 'https://public.taksi.test';
  const { server, baseUrl } = await startTestServer({ twilioAuthToken: ` ${authToken} ` });
  try {
    const endpoint = `${baseUrl}/api/voice/twiml`;
    const sp = new URLSearchParams();
    sp.append('CallSid', 'CA_DUP');
    sp.append('Tag', 'zeta');
    sp.append('Tag', 'alpha');
    const formBody = sp.toString();

    const sigData = 'https://public.taksi.test:443/api/voice/twimlCallSidCA_DUPTagalphaTagzeta';
    const validSig = crypto.createHmac('sha1', authToken).update(sigData, 'utf8').digest('base64');

    const okRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSig,
      },
      body: formBody,
    });
    assert.equal(okRes.status, 200);

    // Tampered duplicate value must still be rejected
    const badRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSig,
      },
      body: 'CallSid=CA_DUP&Tag=zeta&Tag=beta',
    });
    assert.equal(badRes.status, 403);
  } finally {
    if (prevPublicBase === undefined) {
      delete process.env.PUBLIC_BASE_URL;
    } else {
      process.env.PUBLIC_BASE_URL = prevPublicBase;
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/voice/twiml validates against proxy forwarded host candidate while rejecting invalid sigs', async () => {
  const authToken = 'twilio-proxy-test-key';
  const prevPublicBase = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = 'https://primary.run.app';
  const { server, baseUrl } = await startTestServer({ twilioAuthToken: authToken });
  try {
    const endpoint = `${baseUrl}/api/voice/twiml`;
    const params = { CallSid: 'CA_PROXY', From: '+905551112233' };
    const formBody = new URLSearchParams(params).toString();

    const altUrl = 'https://alt.run.app/api/voice/twiml';
    const altSig = computeTwilioSig(authToken, altUrl, params);

    const okRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'alt.run.app',
        'X-Twilio-Signature': altSig,
      },
      body: formBody,
    });
    assert.equal(okRes.status, 200);

    const primarySig = computeTwilioSig(authToken, 'https://primary.run.app/api/voice/twiml', params);
    const primaryRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'alt.run.app',
        'X-Twilio-Signature': primarySig,
      },
      body: formBody,
    });
    assert.equal(primaryRes.status, 200);

    const evilSig = computeTwilioSig(authToken, 'https://evil.example/api/voice/twiml', params);
    const badRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'alt.run.app',
        'X-Twilio-Signature': evilSig,
      },
      body: formBody,
    });
    assert.equal(badRes.status, 403);
  } finally {
    if (prevPublicBase === undefined) {
      delete process.env.PUBLIC_BASE_URL;
    } else {
      process.env.PUBLIC_BASE_URL = prevPublicBase;
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/voice/twiml returns valid ConversationRelay XML and enforces Twilio signature', async () => {
  const authToken = 'twilio-secret-test-key';
  const { server, baseUrl } = await startTestServer({ twilioAuthToken: authToken });
  try {
    const endpoint = `${baseUrl}/api/voice/twiml`;
    const params = { CallSid: 'CA987', From: '+905550001122' };
    const formBody = new URLSearchParams(params).toString();

    // Missing/invalid signature -> 403
    const badRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': 'invalid-signature',
      },
      body: formBody,
    });
    assert.equal(badRes.status, 403);

    // Valid signature -> 200 TwiML
    const sig = computeTwilioSig(authToken, endpoint, params);
    const okRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': sig,
      },
      body: formBody,
    });
    assert.equal(okRes.status, 200);
    assert.match(okRes.headers.get('content-type') || '', /text\/xml/);
    const xml = await okRes.text();
    assert.match(xml, /<Response>/);
    assert.match(xml, /<ConversationRelay [^>]*interruptible="true">/);
    assert.match(xml, /\/ws\/conversation-relay/);
    assert.match(xml, /language="tr-TR"/);
    assert.match(xml, /<Language code="tr-TR" ttsProvider="Google" transcriptionProvider="Deepgram" \/>/);
    assert.match(xml, /<Language code="en-US" ttsProvider="Google" transcriptionProvider="Deepgram" \/>/);
    assert.match(xml, /<\/ConversationRelay>/);
    // Strict XML check: opening ConversationRelay tag must close with '>' before child <Language
    assert.doesNotMatch(xml, /interruptible="true"\s+<Language/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/voice/simulate handles TR FIFO dispatch and EN pickup replies', async () => {
  const { server, baseUrl } = await startTestServer({
    voiceOptions: { apiKey: '' },
  });
  try {
    const trRes = await fetch(`${baseUrl}/api/voice/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utterance: 'Taksim İstiklal Caddesi No 42 önünden taksi lazım',
        callerPhone: '+905551112233',
      }),
    });
    assert.equal(trRes.status, 200);
    const trData = await trRes.json();
    assert.equal(trData.intent, 'dispatch');
    assert.equal(trData.language, 'tr');
    assert.equal(trData.engineSource, 'deterministic-fallback');
    assert.equal(trData.job.selectionMode, 'fifo');
    assert.ok(trData.job.offeredDriverName);
    assert.ok(trData.replyText.includes(trData.job.offeredDriverName));

    const enRes = await fetch(`${baseUrl}/api/voice/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utterance: 'Please send a taxi to Galata Tower entrance',
        callerPhone: '+14155550199',
      }),
    });
    assert.equal(enRes.status, 200);
    const enData = await enRes.json();
    assert.equal(enData.intent, 'dispatch');
    assert.equal(enData.language, 'en');
    assert.match(enData.replyText, /Taxi /);
    assert.match(enData.replyText, /10 seconds/);

    const logsRes = await fetch(`${baseUrl}/api/voice/logs`);
    assert.equal(logsRes.status, 200);
    const logsData = await logsRes.json();
    assert.equal(logsData.logs.length, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/voice/simulate triggers nearest dispatch and active SOS alert on emergency', async () => {
  const { server, baseUrl } = await startTestServer({
    voiceOptions: { apiKey: '' },
  });
  try {
    const res = await fetch(`${baseUrl}/api/voice/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utterance: 'Kadıköy İskele önünde trafik kazası oldu acil yardım gönderin',
        callerPhone: '+905559990011',
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.intent, 'sos');
    assert.equal(data.urgency, 'emergency');
    assert.equal(data.job.selectionMode, 'nearest');
    assert.equal(data.job.source, 'twilio-voice-sos');
    assert.ok(data.sosAlert && data.sosAlert.status === 'ACTIVE');

    const health = await (await fetch(`${baseUrl}/health`)).json();
    assert.equal(health.voiceBridge, true);
    assert.ok(health.activeSos >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('extractDispatchIntent uses Gemini JSON response and falls back cleanly on HTTP 500 or bad JSON', async () => {
  const okMock = async () => ({
    ok: true,
    async json() {
      return {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    intent: 'dispatch',
                    language: 'tr',
                    address: 'Beşiktaş Meydanı',
                    urgency: 'normal',
                    landmark: 'Beşiktaş Meydanı',
                    passengerNote: 'Hızlı çıkış',
                    replyText: 'Beşiktaş Meydanı için araç yönlendiriliyor.',
                  }),
                },
              ],
            },
          },
        ],
      };
    },
  });

  const geminiOut = await extractDispatchIntent('Beşiktaş Meydanı taksi', {
    apiKey: 'fake-key-for-mock',
    fetchFn: okMock,
  });
  assert.equal(geminiOut.engineSource, 'gemini');
  assert.equal(geminiOut.address, 'Beşiktaş Meydanı');
  assert.equal(geminiOut.intent, 'dispatch');

  const http500Mock = async () => ({ ok: false, status: 500 });
  const fallback500 = await extractDispatchIntent('Taksim Caddesi No 10 taksi lazım', {
    apiKey: 'fake-key-for-mock',
    fetchFn: http500Mock,
  });
  assert.equal(fallback500.engineSource, 'deterministic-fallback');
  assert.equal(fallback500.intent, 'dispatch');

  const badJsonMock = async () => ({
    ok: true,
    async json() {
      return {
        candidates: [{ content: { parts: [{ text: 'not valid json {{{' }] } }],
      };
    },
  });
  const fallbackBadJson = await extractDispatchIntent('Kadıköy kaza acil yardım', {
    apiKey: 'fake-key-for-mock',
    fetchFn: badJsonMock,
  });
  assert.equal(fallbackBadJson.engineSource, 'deterministic-fallback');
  assert.equal(fallbackBadJson.intent, 'sos');
});

test('WebSocket /ws/conversation-relay completes RFC 6455 handshake and handles setup, prompt, and DTMF 9', async () => {
  const { server, engine, port } = await startTestServer({
    voiceOptions: { apiKey: '' },
  });

  try {
    const wsKey = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto
      .createHash('sha1')
      .update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', 'utf8')
      .digest('base64');

    const messages = [];
    await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
        socket.write(
          'GET /ws/conversation-relay HTTP/1.1\r\n' +
            `Host: 127.0.0.1:${port}\r\n` +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n' +
            `Sec-WebSocket-Key: ${wsKey}\r\n` +
            'Sec-WebSocket-Version: 13\r\n\r\n'
        );
      });

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error('WebSocket test timed out'));
      }, 4000);

      let handshakeDone = false;
      let rx = Buffer.alloc(0);

      socket.on('data', (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        if (!handshakeDone) {
          const headerEnd = rx.indexOf('\r\n\r\n');
          if (headerEnd === -1) return;
          const headerText = rx.subarray(0, headerEnd).toString('utf8');
          assert.match(headerText, /HTTP\/1\.1 101 Switching Protocols/);
          assert.ok(headerText.includes(`Sec-WebSocket-Accept: ${expectedAccept}`));
          handshakeDone = true;
          rx = rx.subarray(headerEnd + 4);

          socket.write(
            encodeMaskedClientTextFrame(
              JSON.stringify({ type: 'setup', callSid: 'CA-WS-01', from: '+905553334455', to: '+15551234567' })
            )
          );
          socket.write(
            encodeMaskedClientTextFrame(
              JSON.stringify({
                type: 'prompt',
                voicePrompt: 'Taksim İstiklal Caddesi No 15 önünden taksi istiyorum',
              })
            )
          );
          socket.write(encodeMaskedClientTextFrame(JSON.stringify({ type: 'dtmf', digit: '9' })));
        }

        const parsed = parseWsFrames(rx);
        rx = parsed.remaining;
        for (const frame of parsed.frames) {
          if (frame.opcode === 0x1) {
            messages.push(JSON.parse(frame.payload.toString('utf8')));
          }
        }
        if (messages.length >= 2) {
          clearTimeout(timer);
          socket.end();
          resolve();
        }
      });

      socket.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.equal(messages.length, 2);
    assert.equal(messages[0].type, 'text');
    assert.equal(messages[0].last, true);
    assert.ok(messages[0].token.length > 10);
    assert.equal(messages[1].type, 'text');
    assert.equal(messages[1].last, true);

    const state = engine.getState();
    assert.ok(state.jobs.length >= 2);
    assert.ok(state.activeSosCount >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Multi-turn clarification flow links callSid across turns and live status check returns active driver', async () => {
  const { server, baseUrl } = await startTestServer({
    voiceOptions: { apiKey: '' },
  });
  try {
    const callSid = 'CA-MULTI-TEST-1';
    const callerPhone = '+905554443322';

    // Turn 1: incomplete request -> clarify & pendingIntent = 'dispatch'
    const t1 = await (
      await fetch(`${baseUrl}/api/voice/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ utterance: 'Taksi lazım', callerPhone, callSid }),
      })
    ).json();
    assert.equal(t1.intent, 'clarify');
    assert.equal(t1.pendingIntent, 'dispatch');
    assert.equal(t1.job, null);
    assert.ok(t1.metrics && t1.metrics.totalMs >= 0);

    // Turn 2: address only on same callSid -> dispatch created
    const t2 = await (
      await fetch(`${baseUrl}/api/voice/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ utterance: 'İstiklal Caddesi No 42', callerPhone, callSid }),
      })
    ).json();
    assert.equal(t2.intent, 'dispatch');
    assert.equal(t2.pendingIntent, null);
    assert.ok(t2.job && t2.job.offeredDriverName);
    assert.equal(t2.turnCount, 2);
    assert.ok(t2.metrics && t2.metrics.totalMs >= 0);

    // Turn 3: live status check on same callSid
    const t3 = await (
      await fetch(`${baseUrl}/api/voice/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ utterance: 'Taksime ne oldu?', callerPhone, callSid }),
      })
    ).json();
    assert.equal(t3.intent, 'status');
    assert.ok(t3.job && t3.job.id === t2.job.id);
    assert.ok(t3.replyText.includes(t2.job.offeredDriverName));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('WebSocket interrupt (barge-in) acknowledges cleanly and subsequent prompt succeeds with latency metrics', async () => {
  const { server, port } = await startTestServer({
    voiceOptions: { apiKey: '' },
  });
  try {
    const wsKey = crypto.randomBytes(16).toString('base64');
    const messages = [];

    await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
        socket.write(
          'GET /ws/conversation-relay HTTP/1.1\r\n' +
            `Host: 127.0.0.1:${port}\r\n` +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n' +
            `Sec-WebSocket-Key: ${wsKey}\r\n` +
            'Sec-WebSocket-Version: 13\r\n\r\n'
        );
      });

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error('WS barge-in test timed out'));
      }, 4000);

      let handshakeDone = false;
      let rx = Buffer.alloc(0);

      socket.on('data', (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        if (!handshakeDone) {
          const headerEnd = rx.indexOf('\r\n\r\n');
          if (headerEnd === -1) return;
          handshakeDone = true;
          rx = rx.subarray(headerEnd + 4);

          socket.write(
            encodeMaskedClientTextFrame(
              JSON.stringify({ type: 'setup', callSid: 'CA-BARGE-01', from: '+905558887766' })
            )
          );
          socket.write(
            encodeMaskedClientTextFrame(
              JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'Anlaşıldı...' })
            )
          );
          socket.write(
            encodeMaskedClientTextFrame(
              JSON.stringify({ type: 'prompt', voicePrompt: 'Galata Kulesi önünden taksi istiyorum' })
            )
          );
        }

        const parsed = parseWsFrames(rx);
        rx = parsed.remaining;
        for (const frame of parsed.frames) {
          if (frame.opcode === 0x1) {
            messages.push(JSON.parse(frame.payload.toString('utf8')));
          }
        }
        if (messages.length >= 2) {
          clearTimeout(timer);
          socket.end();
          resolve();
        }
      });

      socket.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.equal(messages[0].type, 'info');
    assert.equal(messages[0].event, 'barge_in_acked');
    assert.equal(messages[0].bargeInCount, 1);
    assert.equal(messages[1].type, 'text');
    assert.equal(messages[1].last, true);
    assert.ok(messages[1].token.length > 10);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('isValidE164 and POST /api/voice/outbound-call enforce validation, dry-run, mock live call, and 429 rate limit', async () => {
  assert.equal(isValidE164('+905551112233'), true);
  assert.equal(isValidE164('+14155550199'), true);
  assert.equal(isValidE164('05551112233'), false);
  assert.equal(isValidE164('invalid'), false);

  // Dry-run + 400 + 429
  const { server: dryServer, baseUrl: dryUrl } = await startTestServer({
    outboundRateLimit: { windowMs: 60_000, maxRequests: 2 },
    voiceOptions: { twilioAccountSid: '', twilioAuthToken: '', twilioSmsFrom: '' },
  });
  try {
    const badRes = await fetch(`${dryUrl}/api/voice/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '05551112233' }),
    });
    assert.equal(badRes.status, 400);

    const dryRes = await fetch(`${dryUrl}/api/voice/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '+905551112233' }),
    });
    assert.equal(dryRes.status, 200);
    const dryData = await dryRes.json();
    assert.equal(dryData.initiated, false);
    assert.equal(dryData.mode, 'dry-run');
    assert.match(dryData.twimlUrl, /\/api\/voice\/twiml$/);

    // 3rd call hits 429 (maxRequests=2 already consumed by bad+dry)
    const rateRes = await fetch(`${dryUrl}/api/voice/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '+905551112233' }),
    });
    assert.equal(rateRes.status, 429);
  } finally {
    await new Promise((resolve) => dryServer.close(resolve));
  }

  // Mock live Twilio Calls API
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      async json() {
        return { sid: 'CA-MOCK-LIVE-1' };
      },
    };
  };
  const { server: liveServer, baseUrl: liveUrl } = await startTestServer({
    voiceOptions: {
      twilioAccountSid: 'AC00000000000000000000000000000000',
      twilioAuthToken: 'mock-auth-token',
      twilioSmsFrom: '+15550009999',
      fetchFn: mockFetch,
    },
  });
  try {
    const res = await fetch(`${liveUrl}/api/voice/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '+905551112233' }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.initiated, true);
    assert.equal(data.mode, 'live');
    assert.equal(data.callSid, 'CA-MOCK-LIVE-1');
    assert.equal(data.deliveryMode, 'inline-twiml');
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/Calls\.json$/);
    assert.match(calls[0].init.headers.Authorization, /^Basic /);
    const postedParams = new URLSearchParams(calls[0].init.body);
    assert.equal(postedParams.has('Url'), false);
    assert.match(postedParams.get('Twiml') || '', /<ConversationRelay/);
    assert.match(postedParams.get('Twiml') || '', /\/ws\/conversation-relay/);
  } finally {
    await new Promise((resolve) => liveServer.close(resolve));
  }
});

function messagingMock() {
  const sent = [];
  return {
    sent,
    async fetchFn(url, init) {
      sent.push({ url: String(url), body: String(init.body) });
      return { ok: true, async json() { return { sid: `SM-MOCK-${sent.length}` }; } };
    },
  };
}

test('A signed Twilio call sends WhatsApp confirmations on offer and on driver acceptance', async () => {
  const token = 'relay-secret';
  const mock = messagingMock();
  const { server, engine, baseUrl, port } = await startTestServer({
    twilioAuthToken: token,
    voiceOptions: {
      apiKey: '',
      twilioAccountSid: 'AC00000000000000000000000000000000',
      twilioAuthToken: 'mock-auth-token',
      twilioWhatsappFrom: '+14155238886',
      fetchFn: mock.fetchFn,
    },
  });
  try {
    const wsUrl = `ws://127.0.0.1:${port}/ws/conversation-relay`;
    await relayExchange({
      port,
      expected: 1,
      headers: { 'X-Twilio-Signature': computeTwilioSig(token, wsUrl, {}) },
      frames: [
        { type: 'setup', accountSid: 'AC1', callSid: 'CA-CONFIRM-1', from: '+905551112233', to: '+15550001111' },
        { type: 'prompt', voicePrompt: 'Taksim İstiklal Caddesi No 42 önünden taksi lazım', lang: 'tr-TR' },
      ],
    });
    const job = engine.getState().jobs[0];
    engine.acceptJob(job.id, job.offeredDriverId);
    await new Promise((resolve) => setTimeout(resolve, 40));

    assert.equal(mock.sent.length, 2);
    assert.match(mock.sent[0].url, /\/Messages\.json$/);
    assert.match(mock.sent[0].body, /whatsapp%3A%2B905551112233/);

    const confData = await (await fetch(`${baseUrl}/api/voice/confirmations`)).json();
    assert.equal(confData.confirmations.length, 2);
    assert.match(confData.confirmations[0].body, /kabul etti/);
    assert.match(confData.confirmations[1].body, /https:\/\/www\.google\.com\/maps|https:\/\/maps\.google\.com/);
    assert.ok(confData.confirmations[1].body.includes(job.offeredDriverName));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Simulator, unsigned sockets and forged job sources never send a real message', async () => {
  const mock = messagingMock();
  const { server, engine, baseUrl, port } = await startTestServer({
    twilioAuthToken: 'relay-secret',
    voiceOptions: {
      apiKey: '',
      twilioAccountSid: 'AC00000000000000000000000000000000',
      twilioAuthToken: 'mock-auth-token',
      twilioSmsFrom: '+14155550100',
      fetchFn: mock.fetchFn,
    },
  });
  const post = (path, body) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((res) => res.json());
  try {
    const sim = await post('/api/voice/simulate', {
      utterance: 'Taksim İstiklal Caddesi No 42 önünden taksi lazım',
      callerPhone: '+905551112233',
    });
    assert.equal(sim.confirmation.mode, 'dry-run');
    assert.ok(sim.confirmation.body.includes(sim.job.offeredDriverName));

    await relayExchange({
      port,
      expected: 1,
      frames: [
        { type: 'setup', accountSid: 'AC1', callSid: 'CA-FAKE', from: '+905551112244' },
        { type: 'prompt', voicePrompt: 'Kadıköy İskele Meydanı önünden taksi lazım' },
      ],
    });
    await post('/api/jobs', {
      customerText: 'Galata Kulesi',
      customerPhone: '+905551112255',
      source: 'twilio-voice',
    });

    for (const job of engine.getState().jobs) {
      if (job.status === 'OFFERED') engine.acceptJob(job.id, job.offeredDriverId);
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(mock.sent.length, 0);

    // Public endpoints must not reveal the numbers either.
    for (const path of ['/api/state', '/api/voice/logs', '/api/voice/confirmations']) {
      assert.doesNotMatch(await (await fetch(`${baseUrl}${path}`)).text(), /9055511122\d\d/, path);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Outbound demo calls: forged IPs, daily cap, per-number cap, country list, language and time limit', async () => {
  const calls = [];
  const { server, baseUrl } = await startTestServer({
    outboundRateLimit: { windowMs: 60_000, maxRequests: 20 },
    outboundDailyLimit: 5,
    voiceOptions: {
      twilioAccountSid: 'AC00000000000000000000000000000000',
      twilioAuthToken: 'mock-auth-token',
      twilioSmsFrom: '+15550009999',
      async fetchFn(_url, init) {
        calls.push(new URLSearchParams(init.body));
        return { ok: true, async json() { return { sid: 'CA-1' }; } };
      },
    },
  });
  const dial = (to, extra = {}, xff = '9.9.9.9') =>
    fetch(`${baseUrl}/api/voice/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': xff },
      body: JSON.stringify({ to, ...extra }),
    }).then((res) => res.status);
  try {
    assert.equal(await dial('+88213000000'), 403);
    assert.equal(calls.length, 0);

    assert.equal(await dial('+14155550101'), 200);
    assert.equal(calls[0].get('TimeLimit'), '300');
    assert.match(calls[0].get('Twiml'), /<ConversationRelay [^>]*language="en-US"[^>]*dtmfDetection="true"/);
    assert.equal(await dial('+905551112233'), 200);
    assert.match(calls[1].get('Twiml'), /<ConversationRelay [^>]*language="tr-TR"/);
    assert.equal(await dial('+905551112233', { language: 'en' }), 200);
    assert.match(calls[2].get('Twiml'), /<ConversationRelay [^>]*language="en-US"/);
    assert.equal(await dial('+905551112233'), 200);
    assert.equal(await dial('+905551112233'), 429, 'fourth call to one number');
    assert.equal(await dial('+14155550102'), 200);
    assert.equal(await dial('+14155550103'), 429, 'daily cap');
    assert.equal(calls.length, 5);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const { server: ipServer, baseUrl: ipUrl } = await startTestServer({
    outboundRateLimit: { windowMs: 60_000, maxRequests: 1 },
    voiceOptions: { twilioAccountSid: '', twilioAuthToken: '', twilioSmsFrom: '' },
  });
  try {
    const statuses = [];
    for (const forged of ['1.1.1.1', '2.2.2.2']) {
      const res = await fetch(`${ipUrl}/api/voice/outbound-call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `${forged}, 9.9.9.9` },
        body: JSON.stringify({ to: '+14155550101' }),
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, [200, 429]);
  } finally {
    await new Promise((resolve) => ipServer.close(resolve));
  }
});

test('Relay: key 1 / 2 switches the language, replies carry lang, Twilio never gets the info frame', async () => {
  const { server, port } = await startTestServer({ voiceOptions: { apiKey: '' } });
  try {
    const replies = await relayExchange({
      port,
      expected: 5,
      frames: [
        { type: 'setup', accountSid: 'AC1', callSid: 'CA-LANG', from: '+14155550199', to: '+15550001111' },
        { type: 'prompt', voicePrompt: '42 Main Avenue', lang: 'en-US' },
        { type: 'interrupt', utteranceUntilInterrupt: 'Taxi' },
        { type: 'dtmf', digit: '1' },
        { type: 'prompt', voicePrompt: 'Merhaba, bir taksi istiyorum', lang: 'tr-TR' },
        { type: 'dtmf', digit: '9' },
      ],
    });
    assert.ok(replies.every((msg) => msg.type !== 'info'));
    assert.deepEqual(replies.find((msg) => msg.type === 'language'), {
      type: 'language',
      ttsLanguage: 'tr-TR',
      transcriptionLanguage: 'tr-TR',
    });
    const texts = replies.filter((msg) => msg.type === 'text');
    assert.equal(texts.find((msg) => /42 Main Avenue/.test(msg.token)).lang, 'en-US');
    assert.ok(texts.some((msg) => /Türkçe devam/.test(msg.token)));
    assert.equal(texts.find((msg) => /Acil durum/.test(msg.token)).lang, 'tr-TR');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Relay ends a session that runs past the maximum length', async () => {
  const { server, port } = await startTestServer({ voiceOptions: { apiKey: '', maxSessionMs: 50 } });
  try {
    const replies = await relayExchange({ port, expected: 1, frames: [{ type: 'setup', callSid: 'CA-LONG' }] });
    assert.deepEqual(replies, [{ type: 'end' }]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('No taxi is sent when Gemini says dispatch without an address, and cancel cancels the real job', async () => {
  const llm = [
    { intent: 'dispatch', language: 'en', address: '', urgency: 'normal', replyText: 'On the way!' },
    { intent: 'dispatch', language: 'en', address: 'Galata Tower', urgency: 'normal', replyText: 'ok' },
    { intent: 'cancel', language: 'en', address: '', urgency: 'normal', replyText: 'No ride was sent.' },
  ];
  const { server, engine, baseUrl } = await startTestServer({
    voiceOptions: {
      apiKey: 'mock-gemini-key',
      async fetchFn() {
        const text = JSON.stringify(llm.shift());
        return { ok: true, async json() { return { candidates: [{ content: { parts: [{ text }] } }] }; } };
      },
    },
  });
  const say = (utterance) =>
    fetch(`${baseUrl}/api/voice/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ utterance, callSid: 'CA-NOADDR' }),
    }).then((res) => res.json());
  try {
    const first = await say('Hello, I need a taxi');
    assert.equal(first.intent, 'clarify');
    assert.equal(first.job, null);
    assert.match(first.replyText, /pickup street/);

    const second = await say('Galata Tower');
    assert.equal(second.intent, 'dispatch');
    const third = await say('Never mind, cancel it');
    assert.match(third.replyText, /has been cancelled/);
    assert.equal(engine.getState().jobs.find((j) => j.id === second.job.id).status, 'CANCELLED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /api/voice/simulate auto-generates SIM- sessionCallSid when omitted and exposes engineMode on /health', async () => {
  const { server, baseUrl } = await startTestServer({
    voiceOptions: { apiKey: '' },
  });
  try {
    const health = await (await fetch(`${baseUrl}/health`)).json();
    assert.equal(health.engineMode, 'deterministic-rules');
    assert.equal(health.geminiModel, 'gemini-3.8-flash');

    const res = await fetch(`${baseUrl}/api/voice/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utterance: 'Please send a taxi to Galata Tower entrance',
        callerPhone: '+14155550199',
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.match(String(data.sessionCallSid || ''), /^SIM-[a-f0-9]{12}$/);

    const pageHtml = await (await fetch(`${baseUrl}/voice-demo.html`)).text();
    assert.ok(pageHtml.includes('id="taxiRadar"'));
    assert.ok(!pageHtml.includes('id="callSidInput"'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('extractDispatchIntent defaults to gemini-3.8-flash when GEMINI_MODEL is unset', async () => {
  const prevModel = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  let capturedUrl = '';
  const mockFetch = async (url) => {
    capturedUrl = String(url);
    return {
      ok: true,
      async json() {
        return {
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  intent: 'dispatch',
                  language: 'tr',
                  address: 'Kadıköy İskele Meydanı',
                  urgency: 'normal',
                  replyText: 'Kadıköy İskele Meydanı için araç yönlendiriyorum.',
                }),
              }],
            },
          }],
        };
      },
    };
  };
  try {
    const res = await extractDispatchIntent(
      'Kadıköy iskelesine taksi lazım',
      { apiKey: 'mock-gemini-key', fetchFn: mockFetch }
    );
    assert.equal(res.engineSource, 'gemini');
    assert.match(capturedUrl, /\/models\/gemini-3\.8-flash:generateContent/);
    assert.doesNotMatch(capturedUrl, /gemini-2\.5-flash/);
  } finally {
    if (prevModel !== undefined) process.env.GEMINI_MODEL = prevModel;
  }
});

test('ConversationRelay WS multi-turn Gemini mock E2E: clarify -> barge-in -> TR dispatch -> EN status -> driver accept SMS', async () => {
  const llmReplies = [
    {
      intent: 'clarify',
      language: 'tr',
      address: '',
      urgency: 'normal',
      replyText: 'Hangi sokak veya meydan önündesiniz?',
    },
    {
      intent: 'dispatch',
      language: 'tr',
      address: 'Beşiktaş Çarşı Meydanı',
      urgency: 'normal',
      replyText: 'Beşiktaş Çarşı Meydanı için araç yönlendiriliyor.',
    },
    {
      intent: 'status',
      language: 'en',
      address: '',
      urgency: 'normal',
      replyText: 'Checking your taxi status.',
    },
  ];
  let llmIdx = 0;
  const twilioMessages = [];
  const mockFetch = async (url, init) => {
    const u = String(url);
    if (u.includes('generativelanguage.googleapis.com')) {
      assert.ok(!u.includes('key='), 'API anahtarı URL içinde olmamalı');
      assert.equal(init.headers['x-goog-api-key'], 'mock-gemini-key');
      const payload = llmReplies[Math.min(llmIdx, llmReplies.length - 1)];
      llmIdx += 1;
      return {
        ok: true,
        async json() {
          return {
            candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
          };
        },
      };
    }
    if (u.includes('/Messages.json')) {
      twilioMessages.push(String(init.body || ''));
      return {
        ok: true,
        async json() {
          return { sid: `SM-E2E-${twilioMessages.length}` };
        },
      };
    }
    throw new Error(`Unexpected fetch URL in mock E2E: ${u}`);
  };

  const { server, engine, port } = await startTestServer({
    voiceOptions: {
      apiKey: 'mock-gemini-key',
      model: 'gemini-3.8-flash',
      twilioAccountSid: 'AC00000000000000000000000000000000',
      twilioAuthToken: 'mock-auth-token',
      twilioSmsFrom: '+14155550100',
      fetchFn: mockFetch,
    },
  });

  try {
    const wsKey = crypto.randomBytes(16).toString('base64');
    const messages = [];
    await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: '127.0.0.1', port });
      let upgraded = false;
      let recvBuf = Buffer.alloc(0);
      const sendObj = (obj) => sock.write(encodeMaskedClientTextFrame(JSON.stringify(obj)));
      const timeout = setTimeout(() => {
        sock.destroy();
        reject(new Error(`WS E2E timed out; got ${messages.length} msgs`));
      }, 6000);

      sock.on('connect', () => {
        sock.write(
          'GET /ws/conversation-relay HTTP/1.1\r\n' +
          `Host: 127.0.0.1:${port}\r\n` +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Key: ${wsKey}\r\n` +
          'Sec-WebSocket-Version: 13\r\n\r\n'
        );
      });

      sock.on('data', (chunk) => {
        recvBuf = Buffer.concat([recvBuf, chunk]);
        if (!upgraded) {
          const endIdx = recvBuf.indexOf('\r\n\r\n');
          if (endIdx === -1) return;
          upgraded = true;
          recvBuf = recvBuf.subarray(endIdx + 4);
          sendObj({ type: 'setup', callSid: 'CA-E2E-1', from: '+905550001122', to: '+14155550100' });
          sendObj({ type: 'prompt', voicePrompt: 'Bana hemen bir taksi lazım' });
        }
        const parsed = parseWsFrames(recvBuf);
        recvBuf = parsed.remaining;
        for (const frame of parsed.frames) {
          if (frame.opcode !== 0x01) continue;
          const msg = JSON.parse(frame.payload.toString('utf8'));
          messages.push(msg);
          if (messages.length === 1) {
            sendObj({ type: 'interrupt', utteranceUntilInterrupt: 'Hangi sokak...' });
          } else if (messages.length === 2) {
            sendObj({ type: 'prompt', voicePrompt: 'Beşiktaş Çarşı Meydanı önündeyim' });
          } else if (messages.length === 3) {
            sendObj({ type: 'prompt', voicePrompt: 'Where is my taxi?' });
          } else if (messages.length === 4) {
            clearTimeout(timeout);
            sock.end();
            resolve();
          }
        }
      });
      sock.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });

    assert.equal(messages.length, 4);
    assert.match(messages[0].token, /Hangi sokak/);
    assert.equal(messages[1].event, 'barge_in_acked');
    assert.equal(messages[1].bargeInCount, 1);
    assert.match(messages[2].token, /Beşiktaş Çarşı Meydanı/);
    assert.match(messages[3].token, /taxi|offered|accepted|assigned/i);

    const logs = await (await fetch(`http://127.0.0.1:${port}/api/voice/logs`)).json();
    assert.equal(logs.logs.length, 3);
    assert.ok(logs.logs.every((l) => l.engineSource === 'gemini'));
    assert.ok(logs.logs.every((l) => l.metrics && l.metrics.totalMs >= 0));

    const dispatchEntry = logs.logs.find((l) => l.intent === 'dispatch');
    assert.ok(dispatchEntry && dispatchEntry.job && dispatchEntry.job.id);
    engine.acceptJob(dispatchEntry.job.id, dispatchEntry.job.offeredDriverId);
    await new Promise((resolve) => setTimeout(resolve, 40));

    assert.equal(twilioMessages.length, 2);
    const confs = await (await fetch(`http://127.0.0.1:${port}/api/voice/confirmations`)).json();
    assert.equal(confs.confirmations.length, 2);
    assert.match(confs.confirmations[0].body, /kabul etti/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
