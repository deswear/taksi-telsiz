'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('../src/server');
const { verifyTwilioSignature } = require('../src/voiceBridge');

const NO_KEYS = { apiKey: '', twilioAccountSid: '', twilioAuthToken: '', twilioSmsFrom: '', twilioWhatsappFrom: '' };

async function start(t, options = {}) {
  const instance = createServer({ engineOptions: { offerTimeoutMs: 60_000 }, twilioAuthToken: '', voiceOptions: NO_KEYS, ...options });
  const { server } = instance;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (url, init) => fetch(base + url, { signal: AbortSignal.timeout(5_000), ...init });
  const post = async (url, body, headers = {}) => {
    const res = await get(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { ...instance, base, get, post };
}

test('job endpoints answer with the job in its new state', async (t) => {
  const { post, get } = await start(t);
  const created = await post('/api/jobs', { customerText: 'Karaköy İskelesi' });
  assert.deepEqual([created.status, created.body.job.status, created.body.job.offeredDriverId], [201, 'OFFERED', 'drv-1']);
  const url = `/api/jobs/${created.body.job.id}`;
  const rejected = await post(`${url}/reject`, { driverId: 'drv-1' });
  assert.deepEqual([rejected.status, rejected.body.job.offeredDriverId, rejected.body.job.attemptHistory[0].outcome], [200, 'drv-2', 'rejected']);
  const accepted = await post(`${url}/accept`, { driverId: 'drv-2' });
  assert.deepEqual([accepted.status, accepted.body.job.status, accepted.body.job.assignedDriverId], [200, 'ACCEPTED', 'drv-2']);
  const completed = await post(`${url}/complete`, { driverId: 'drv-2', nextStatus: 'DURAKTAYIM' });
  assert.deepEqual([completed.status, completed.body.job.status], [200, 'COMPLETED']);
  const state = await (await get('/api/state')).json();
  assert.equal(state.drivers.find((d) => d.id === 'drv-2').status, 'DURAKTAYIM');
});

test('health endpoints and vendor scripts are served', async (t) => {
  const { get } = await start(t);
  const health = await (await get('/api/health')).json();
  assert.deepEqual([health.ok, health.uiLocales], [true, ['tr', 'en']]);
  for (const [url, file] of [['/vendor/address-parser.js', 'addressParser.js'], ['/vendor/dispatch-engine.js', 'dispatchEngine.js']]) {
    const res = await get(url);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /javascript/);
    assert.equal(await res.text(), fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8'));
  }
});

test('live stream sends later events with the caller number masked', async (t) => {
  const { get, post } = await start(t);
  const stream = (await get('/api/events')).body.getReader();
  const decoder = new TextDecoder();
  let seen = '';
  const readUntil = async (text) => {
    while (!seen.includes(text)) {
      const { value, done } = await stream.read();
      assert.ok(!done, `stream ended before ${text}`);
      seen += decoder.decode(value, { stream: true });
    }
  };
  await readUntil('event: snapshot');
  await post('/api/voice/simulate', { utterance: 'Galata Kulesi girişi', callerPhone: '+905551112233', callSid: 'CALL-1' });
  await readUntil('event: job_offered');
  await readUntil('+90********33');
  assert.ok(!seen.includes('+905551112233'));
  await stream.cancel();
});

test('voice pages never show a full caller number', async (t) => {
  const { get, post } = await start(t);
  const simulated = await post('/api/voice/simulate', { utterance: 'Galata Kulesi girişi', callerPhone: '+905551112233', callSid: 'CALL-1' });
  assert.equal(simulated.body.sessionCallSid, 'CALL-1');
  assert.equal(simulated.body.job.customerPhone, '+90********33');
  for (const url of ['/api/state', '/api/voice/logs', '/api/voice/confirmations']) {
    assert.ok(!(await (await get(url)).text()).includes('+905551112233'), url);
  }
  const logs = await (await get('/api/voice/logs')).json();
  assert.equal(logs.logs.length, 1);
  const badSid = await post('/api/voice/simulate', { utterance: 'Taksi lazım', callSid: '../x' });
  assert.match(badSid.body.sessionCallSid, /^SIM-[0-9a-f]{12}$/);
});

test('job actions do not reveal the number of a voice caller', async (t) => {
  const { post } = await start(t);
  const order = async (callSid) =>
    (await post('/api/voice/simulate', { utterance: 'Galata Kulesi girişi', callerPhone: '+905551112233', callSid })).body.job;
  const first = await order('CALL-1');
  const second = await order('CALL-2');
  const answers = [
    await post(`/api/jobs/${first.id}/reject`, { driverId: first.offeredDriverId }),
  ];
  const next = answers[0].body.job.offeredDriverId;
  answers.push(await post(`/api/jobs/${first.id}/accept`, { driverId: next }));
  answers.push(await post(`/api/jobs/${first.id}/complete`, { driverId: next }));
  answers.push(await post(`/api/jobs/${second.id}/cancel`, {}));
  for (const { status, body } of answers) {
    assert.equal(status, 200);
    assert.equal(body.job.customerPhone, '+90********33');
    assert.ok(!JSON.stringify(body).includes('+905551112233'));
  }
});

test('phone numbers typed by the dispatcher stay readable', async (t) => {
  const { get, post } = await start(t);
  await post('/api/jobs', { customerText: 'Karaköy İskelesi', customerPhone: '+905551112233' });
  assert.equal((await (await get('/api/state')).json()).jobs[0].customerPhone, '+905551112233');
});

test('call instructions follow the caller, also for outbound and JSON requests', async (t) => {
  const { get, base } = await start(t);
  const language = async (init, query = '') => (await (await get('/api/voice/twiml' + query, init)).text()).match(/ language="([^"]+)"/)[1];
  const form = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.equal(await language(), 'en-US');
  assert.equal(await language(form({ From: '+905551112233', To: '+14155550199' })), 'tr-TR');
  assert.equal(await language(form({ From: '+14155550199', To: '+905551112233', Direction: 'outbound-api' })), 'tr-TR');
  assert.equal(await language(json('{"From":"+905551112233"}')), 'tr-TR');
  assert.equal(await language(json('{broken')), 'en-US');
  assert.equal(await language({ method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"From":"+905551112233"}' }), 'en-US');
  const xml = await (await get('/api/voice/twiml', { headers: { 'x-forwarded-proto': 'https' } })).text();
  assert.ok(xml.includes(`url="wss://${base.slice('http://'.length)}/ws/conversation-relay"`));
});

test('Twilio signature is checked against the forwarded protocol', async (t) => {
  const { get, base } = await start(t, { twilioAuthToken: 'test-token' });
  t.mock.method(console, 'warn', () => {});
  const sign = (url) => require('node:crypto').createHmac('sha1', 'test-token').update(url).digest('base64');
  const host = base.slice('http://'.length);
  const status = async (signedUrl, headers = {}) => (await get('/api/voice/twiml', { headers: { 'x-twilio-signature': sign(signedUrl), ...headers } })).status;
  const forwarded = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'taxi.example.com' };
  assert.ok(verifyTwilioSignature('test-token', 'https://taxi.example.com/api/voice/twiml', {}, sign('https://taxi.example.com/api/voice/twiml')));
  assert.equal(await status(`http://${host}/api/voice/twiml`), 200);
  assert.equal(await status('https://taxi.example.com/api/voice/twiml', forwarded), 200);
  assert.equal(await status('http://taxi.example.com/api/voice/twiml', forwarded), 403);
  assert.equal(await status('https://evil.example.com/api/voice/twiml', forwarded), 403);
});

test('outbound demo calls answer 403 and 429 with a reason', async (t) => {
  const { post } = await start(t, { outboundRateLimit: { windowMs: 60_000, maxRequests: 6 } });
  const call = (to) => post('/api/voice/outbound-call', { to });
  const foreign = await call('+33123456789');
  assert.equal(foreign.status, 403);
  assert.match(foreign.body.error, /\+1, \+44, \+90/);
  for (let i = 0; i < 3; i++) assert.deepEqual([(await call('+905551112233')).body.mode], ['dry-run']);
  const perNumber = await call('+905551112233');
  assert.equal(perNumber.status, 429);
  assert.match(perNumber.body.error, /Daily demo call limit/);
  assert.equal((await call('5')).status, 400);
  const perCaller = await call('+905551112244');
  assert.equal(perCaller.status, 429);
  assert.ok(perCaller.body.retryAfterSec > 0 && perCaller.body.retryAfterSec <= 60);
});

test('files outside the public folder are refused, unknown pages open the app', async (t) => {
  const { get } = await start(t);
  const outside = await get('/..%2fpackage.json');
  assert.equal(outside.status, 403);
  assert.deepEqual(await outside.json(), { error: 'Erişim reddedildi' });
  assert.match(await (await get('/some/page')).text(), /id="workspaceGrid"/);
});
