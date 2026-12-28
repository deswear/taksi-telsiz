'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { DispatchEngine } = require('../src/dispatchEngine');
const voice = require('../src/voiceBridge');

const NO_KEYS = { apiKey: '', twilioAccountSid: '', twilioAuthToken: '', twilioSmsFrom: '', twilioWhatsappFrom: '' };
const TWILIO = { twilioAccountSid: 'AC-test', twilioAuthToken: 'test-token', twilioSmsFrom: '+15550001111', twilioWhatsappFrom: '+15550002222' };
const CALLER = '+905551112233';

function startCall(t, engineOptions = {}) {
  const engine = new DispatchEngine({ offerTimeoutMs: 60_000, ...engineOptions });
  t.after(() => engine.destroy());
  const sessionStore = voice.createSessionStore();
  const say = (utterance, extra = {}) =>
    voice.handleVoiceUtterance({ engine, utterance, callerPhone: CALLER, callSid: 'CA1', options: NO_KEYS, sessionStore, ...extra });
  return { engine, sessionStore, say };
}
const reply = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });
const gemini = (answer) => reply(200, { candidates: [{ content: { parts: [{ text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] } }] });

// --- Understanding the caller without an AI key ----------------------------------------------------------------

test('rule engine sorts sentences into intents in both languages', () => {
  const cases = [
    ['', 'clarify', 'tr'],
    ['Galata Kulesi girişine taksi lütfen', 'dispatch', 'tr'],
    ['Please send a taxi to Galata Tower entrance', 'dispatch', 'en'],
    ['Taksi lazım', 'clarify', 'tr'],
    ['I need a taxi please', 'clarify', 'en'],
    ['Taksime ne oldu?', 'status', 'tr'],
    ['Where is my taxi?', 'status', 'en'],
    ['Vazgeçtim gerek yok', 'cancel', 'tr'],
    ['Never mind, cancel my taxi', 'cancel', 'en'],
    ['Kaza oldu, yardım edin', 'sos', 'tr'],
    ['There was an accident here', 'sos', 'en'],
  ];
  for (const [text, intent, language] of cases) {
    const got = voice.fallbackExtractIntent(text);
    assert.deepEqual([got.intent, got.language], [intent, language], text);
    assert.equal(got.urgency, intent === 'sos' ? 'emergency' : 'normal', text);
    assert.equal(got.engineSource, 'deterministic-fallback');
    assert.ok(got.replyText.length > 10, text);
  }
});

test('emergency words count with Turkish endings and capitals, similar words do not', () => {
  const emergencies = [
    'yaralı var', 'Taksim meydanında yaralı var', 'yaralılar var', 'arkadaşım yaralandı', 'adam bayıldı', 'annem bayılmış',
    'saldırı var', 'bize saldırdılar', 'trafik kazası oldu', 'yardıma ihtiyacım var', 'yangında kaldık', 'İmdat', 'YARALI VAR', 'SALDIRI',
    'Yaralı var, nerede kaldı ambulans',
  ];
  for (const text of emergencies) assert.equal(voice.fallbackExtractIntent(text).intent, 'sos', text);
  for (const text of ['Kazasker durağı önü', 'Kazan Caddesi No 5', 'Sosyal tesisler önü', 'Moda İskelesi']) {
    assert.equal(voice.fallbackExtractIntent(text).intent, 'dispatch', text);
  }
});

test('asking where the taxi is never orders another one', () => {
  for (const text of ['Nerede kaldı', 'nerede kaldınız', 'Şoför nerede']) assert.equal(voice.fallbackExtractIntent(text).intent, 'status', text);
});

test('rule engine replies in the language the caller chose', () => {
  const english = /pickup|taxi|Emergency|ride|repeat|Got it|Thanks/;
  const waiting = { pendingIntent: 'dispatch', lastAddress: '' };
  for (const text of ['', 'Taksime ne oldu', 'iptal', 'acil yardım', 'Taksi lazım', 'Galata Kulesi girişi']) {
    for (const session of [null, waiting]) {
      assert.match(voice.fallbackExtractIntent(text, session, 'en').replyText, english, `en: ${text}`);
      assert.doesNotMatch(voice.fallbackExtractIntent(text, session, 'tr').replyText, english, `tr: ${text}`);
    }
  }
});

test('an address given after a question is taken as the pickup', () => {
  const waiting = { pendingIntent: 'dispatch' };
  const got = voice.fallbackExtractIntent('İstiklal Caddesi No 42', waiting);
  assert.equal(got.intent, 'dispatch');
  assert.match(got.address, /İstiklal Caddesi/);
  assert.match(got.replyText, /^Teşekkürler/);
  assert.match(voice.fallbackExtractIntent('İstiklal Caddesi No 42').replyText, /^Anlaşıldı/);
  assert.equal(voice.fallbackExtractIntent('hemen lütfen', waiting).intent, 'clarify');
  assert.equal(voice.fallbackExtractIntent('Taksime ne oldu', { lastAddress: 'Moda' }).address, 'Moda');
});

// --- Gemini ----------------------------------------------------------------------------------------------------

test('Gemini answers are used, trimmed and limited to known values', async () => {
  const extract = (answer, text = 'Galata Kulesi girişi') => voice.extractDispatchIntent(text, { apiKey: 'test', fetchFn: gemini(answer) });
  const good = { intent: 'status', language: 'en', address: ' A ', urgency: 'normal', landmark: ' L ', passengerNote: ' N ', replyText: ' R ' };
  assert.deepEqual(await extract(good), { ...good, address: 'A', landmark: 'L', passengerNote: 'N', replyText: 'R', engineSource: 'gemini' });
  assert.deepEqual(await extract('```json\n' + JSON.stringify(good) + '\n```'), await extract(good));

  const fallback = voice.fallbackExtractIntent('Galata Kulesi girişi');
  const odd = await extract({ intent: 'hack', language: 'de', address: 5, landmark: 5, passengerNote: 5, replyText: '  ' });
  assert.deepEqual(odd, { ...fallback, engineSource: 'gemini' });
  assert.equal((await extract({ intent: 'sos' })).urgency, 'emergency');
  assert.equal((await extract({ intent: 'dispatch', urgency: 'emergency' })).urgency, 'emergency');
  assert.equal((await extract({ ...good, address: 'x'.repeat(500) })).address.length, 240);
  for (const bad of ['null', '5', 'not json', '']) assert.deepEqual(await extract(bad), fallback, bad);
});

test('Gemini is not called without a key or without words, and any failure uses the rules', async () => {
  let calls = 0;
  const count = async () => { calls++; throw new Error('down'); };
  const fallback = voice.fallbackExtractIntent('Galata Kulesi');
  assert.deepEqual(await voice.extractDispatchIntent('Galata Kulesi', { apiKey: '', fetchFn: count }), fallback);
  assert.equal((await voice.extractDispatchIntent('  ', { apiKey: 'test', fetchFn: count })).intent, 'clarify');
  assert.equal(calls, 0);
  assert.deepEqual(await voice.extractDispatchIntent('Galata Kulesi', { apiKey: 'test', fetchFn: count }), fallback);
  assert.equal(calls, 1);
  for (const fetchFn of [reply(500, {}), reply(200, {}), reply(200, { candidates: [] }), reply(200, { candidates: [{ content: {} }] }), async () => null]) {
    assert.deepEqual(await voice.extractDispatchIntent('Galata Kulesi', { apiKey: 'test', fetchFn }), fallback);
  }
});

test('Gemini gets the last turns, the language hint and the key in a header', async () => {
  let sent;
  const fetchFn = async (url, options) => {
    sent = { url, headers: options.headers, body: JSON.parse(options.body) };
    return gemini({ intent: 'clarify' })();
  };
  const history = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `t${i}` }));
  const ask = (hint) => voice.extractDispatchIntent('merhaba', { apiKey: 'test-key', model: 'm/1', fetchFn }, { history }, hint);
  await ask('en');
  assert.match(sent.url, /models\/m%2F1:generateContent$/);
  assert.ok(!sent.url.includes('test-key'));
  assert.equal(sent.headers['x-goog-api-key'], 'test-key');
  assert.deepEqual(sent.body.contents.map((c) => [c.role, c.parts[0].text]),
    [['user', 't2'], ['model', 't3'], ['user', 't4'], ['model', 't5'], ['user', 't6'], ['model', 't7'], ['user', 'merhaba']]);
  const prompt = () => sent.body.systemInstruction.parts[0].text;
  assert.match(prompt(), /replyText in English\.$/);
  await ask('tr');
  assert.match(prompt(), /replyText in Turkish\.$/);
  await ask('');
  assert.doesNotMatch(prompt(), /The caller speaks/);
});

// --- The call itself -------------------------------------------------------------------------------------------

test('a call goes from question to dispatch, status, acceptance and cancellation', async (t) => {
  const { engine, sessionStore, say } = startCall(t);
  const asked = await say('Taksi lazım');
  assert.deepEqual([asked.intent, asked.job, asked.pendingIntent, asked.turnCount], ['clarify', null, 'dispatch', 1]);
  assert.match((await say('Taksime ne oldu?')).replyText, /aktif bir taksi talebi bulamadım/);

  const sent = await say('İstiklal Caddesi No 42');
  assert.deepEqual([sent.intent, sent.job.status, sent.job.source, sent.job.selectionMode, sent.pendingIntent], ['dispatch', 'OFFERED', 'twilio-voice', 'fifo', null]);
  assert.match(sent.replyText, /34 TKS 101 \(Ahmet Kaya\) aracına iş iletildi/);
  assert.equal(sessionStore.get('CA1').activeJobId, sent.job.id);

  const offered = await say('Taksime ne oldu?');
  assert.equal(offered.job.id, sent.job.id);
  assert.match(offered.replyText, /34 TKS 101.* aracına iletildi, onay için \d+ saniye kaldı/);
  assert.match((await say('Where is my taxi?', { languageHint: 'en' })).replyText, /currently offered to 34 TKS 101 .*\(\d+s left to confirm\)/);

  engine.acceptJob(sent.job.id, 'drv-1');
  assert.match((await say('Taksime ne oldu?')).replyText, /34 TKS 101 \(Ahmet Kaya\) çağrınızı kabul etti/);
  assert.match((await say('Where is my taxi?', { languageHint: 'en' })).replyText, /34 TKS 101 .* has accepted/);

  assert.equal((await say('iptal')).replyText, 'Taksi talebiniz iptal edildi.');
  assert.equal(engine.getDriver('drv-1').status, 'BOS');
  assert.match((await say('iptal')).replyText, /aktif bir taksi talebiniz yok/);
  assert.match((await say('cancel', { languageHint: 'en' })).replyText, /no active taxi request/);
});

test('a finished ride cannot be cancelled by phone', async (t) => {
  const { engine, say } = startCall(t);
  const { job } = await say('Galata Kulesi girişi');
  engine.acceptJob(job.id, 'drv-1');
  engine.completeJob(job.id, 'drv-1');
  assert.match((await say('iptal')).replyText, /aktif bir taksi talebiniz yok/);
  assert.match((await say('Taksime ne oldu?')).replyText, /durumu: COMPLETED/);
  assert.match((await say('Where is my taxi?', { languageHint: 'en' })).replyText, /^Your last request \(job-.*status is COMPLETED/);
});

test('a new call from the same number finds that caller\'s own ride', async (t) => {
  const { say } = startCall(t);
  const mine = await say('Galata Kulesi girişi');
  await say('Moda İskelesi', { callSid: 'CA2', callerPhone: '+905559998877' });
  const again = await say('Taksime ne oldu?', { callSid: 'CA3' });
  assert.equal(again.job.id, mine.job.id);
});

test('a stranger never hears about another caller\'s ride', async (t) => {
  const { say } = startCall(t);
  await say('Galata Kulesi girişi');
  for (const callerPhone of ['+905559998877', '']) {
    const answer = await say('Taksime ne oldu?', { callSid: `CA-${callerPhone}`, callerPhone });
    assert.equal(answer.job, null);
    assert.match(answer.replyText, /aktif bir taksi talebi bulamadım/);
    assert.doesNotMatch(answer.replyText, /Galata|34 TKS/);
  }
});

test('spoken coordinates decide the taxi and the alarm, with or without Gemini', async (t) => {
  const dropped = { intent: 'sos', language: 'tr', address: 'Kaza yeri', replyText: 'Geliyoruz' };
  for (const options of [NO_KEYS, { ...NO_KEYS, apiKey: 'test', fetchFn: gemini(dropped) }]) {
    const { say } = startCall(t);
    const sos = await say('Kaza oldu yardım 41.0285, 28.9742', { options });
    assert.equal(sos.job.offeredDriverId, 'drv-5');
    assert.deepEqual([sos.sosAlert.lat, sos.sosAlert.lng], [41.0285, 28.9742]);
  }
  const { say } = startCall(t);
  const ride = await say('41.0285, 28.9742 Karaköy İskelesi');
  assert.deepEqual([ride.intent, ride.job.pickupCoords], ['dispatch', { lat: 41.0285, lng: 28.9742 }]);
});

test('without a free taxi the caller is told and the dispatcher keeps the job', async (t) => {
  const { say } = startCall(t, { drivers: [{ id: 'a', status: 'DOLU' }] });
  const sent = await say('Galata Kulesi girişi');
  assert.equal(sent.job.status, 'NO_DRIVER');
  assert.match(sent.replyText, /tüm araçlar dolu/);
  assert.match((await say('Taksime ne oldu?')).replyText, /durak dispeçer ekranına aktarıldı/);
  assert.match((await say('Where is my taxi?', { languageHint: 'en' })).replyText, /escalated to the station dispatcher/);
  const other = { callSid: 'CA9', callerPhone: '', languageHint: 'en' };
  assert.match((await say('Galata Tower entrance', other)).replyText, /All taxis are currently busy/);
});

test('an emergency sends the nearest taxi and raises an alarm at the spoken place', async (t) => {
  const { engine, say } = startCall(t);
  const heard = { intent: 'sos', language: 'tr', address: '41.0285, 28.9742 Karaköy', replyText: 'Geliyoruz' };
  const sos = await say('Kaza oldu yardım', { options: { ...NO_KEYS, apiKey: 'test', fetchFn: gemini(heard) } });
  assert.deepEqual([sos.intent, sos.urgency, sos.job.source, sos.job.selectionMode, sos.job.offeredDriverId], ['sos', 'emergency', 'twilio-voice-sos', 'nearest', 'drv-5']);
  assert.deepEqual([sos.sosAlert.driverId, sos.sosAlert.lat, sos.sosAlert.lng], ['drv-5', 41.0285, 28.9742]);
  assert.match(sos.replyText, /En yakın araç 34 TKS 105/);
  assert.ok(!sos.sosAlert.note.includes(CALLER), 'the note must not show the full number');
  assert.equal(engine.getState().activeSosCount, 1);
  const noPlace = await say('Emergency, help!', { languageHint: 'en', callSid: 'CA2' });
  assert.deepEqual([noPlace.sosAlert.lat, noPlace.sosAlert.lng], [engine.station.lat, engine.station.lng]);
  assert.match(noPlace.replyText, /^Emergency alert triggered\. Nearest vehicle/);
});

test('an emergency still raises the alarm when every taxi is busy', async (t) => {
  const { engine, say } = startCall(t, { drivers: [{ id: 'a', status: 'DOLU' }, { id: 'b', status: 'MOLA' }] });
  const sos = await say('Kaza oldu yardım edin');
  assert.equal(sos.job.status, 'NO_DRIVER');
  assert.equal(sos.sosAlert.driverId, 'a');
  assert.equal(engine.getState().activeSosCount, 1);
  const empty = startCall(t, { drivers: [] });
  assert.equal((await empty.say('Kaza oldu yardım edin')).sosAlert, null);
});

test('call memory is bounded and voice logs keep the newest 50', async (t) => {
  const { sessionStore, say } = startCall(t);
  const voiceLogs = [];
  for (let i = 0; i < 52; i++) await say(`Taksi lazım`, { voiceLogs });
  assert.equal(voiceLogs.length, 50);
  assert.equal(sessionStore.get('CA1').history.length, 12);
  for (let i = 0; i < 199; i++) sessionStore.set(`old${i}`, {});
  await say('Taksi lazım'); // CA1 becomes the most recent
  await say('Taksi lazım', { callSid: 'NEW' });
  assert.equal(sessionStore.size, 200);
  assert.ok(sessionStore.has('CA1') && sessionStore.has('NEW') && !sessionStore.has('old0') && sessionStore.has('old1'));
});

// --- Messages and outbound calls -------------------------------------------------------------------------------

test('confirmation texts name the taxi, the place and the map in both languages', () => {
  const job = { id: 'job-1', customerText: 'Moda & Co', offeredDriverName: 'Teklif', assignedDriverName: 'Atanan', parsedAddress: null };
  const map = 'https://maps.google.com/?q=Moda%20%26%20Co';
  assert.equal(voice.buildConfirmationMessage(job, 'offered', 'en'), `TaksiTelsiz Request (job-1): Teklif was offered your pickup at Moda & Co. Map: ${map}`);
  assert.equal(voice.buildConfirmationMessage(job, 'accepted', 'en'), `TaksiTelsiz Confirmed: Atanan accepted your pickup at Moda & Co. Map: ${map}`);
  assert.equal(voice.buildConfirmationMessage(job), `TaksiTelsiz Çağrısı (job-1): Moda & Co için Teklif aracına iş iletildi. Harita: ${map}`);
  assert.equal(voice.buildConfirmationMessage(job, 'accepted'), `TaksiTelsiz Onayı: Atanan Moda & Co talebinizi kabul etti ve yola çıktı. Harita: ${map}`);
});

test('confirmation sending reports success, dry run, refusal and network errors', async () => {
  const sent = [];
  const send = (options, extra = {}) => voice.sendTwilioConfirmation({ to: CALLER, body: 'Merhaba', options, ...extra });
  const ok = async (url, init) => { sent.push([url, new URLSearchParams(init.body), init.headers.Authorization]); return reply(201, { sid: 'SM1' })(); };

  const live = await send({ ...TWILIO, fetchFn: ok });
  assert.deepEqual([live.sent, live.mode, live.sid, live.channel, live.to], [true, 'live', 'SM1', 'sms', CALLER]);
  assert.deepEqual([sent[0][1].get('To'), sent[0][1].get('From'), sent[0][1].get('Body')], [CALLER, TWILIO.twilioSmsFrom, 'Merhaba']);
  assert.equal(sent[0][2], `Basic ${Buffer.from('AC-test:test-token').toString('base64')}`);
  await send({ ...TWILIO, fetchFn: ok }, { channel: 'whatsapp' });
  assert.deepEqual([sent[1][1].get('To'), sent[1][1].get('From')], [`whatsapp:${CALLER}`, `whatsapp:${TWILIO.twilioWhatsappFrom}`]);

  const outcome = async (options, extra) => { const r = await send(options, extra); return [r.sent, r.mode, r.error]; };
  for (const missing of ['twilioAccountSid', 'twilioAuthToken', 'twilioSmsFrom']) {
    assert.deepEqual(await outcome({ ...TWILIO, fetchFn: ok, [missing]: '' }), [false, 'dry-run', undefined], missing);
  }
  assert.deepEqual(await outcome({ ...TWILIO, fetchFn: ok }, { to: '0555' }), [false, 'skipped', 'Geçersiz E.164 telefon numarası']);
  assert.equal(sent.length, 2, 'none of these reached Twilio');
  assert.deepEqual(await outcome({ ...TWILIO, fetchFn: reply(400, { message: 'kötü numara' }) }), [false, 'error', 'kötü numara']);
  assert.deepEqual(await outcome({ ...TWILIO, fetchFn: reply(500, {}) }), [false, 'error', 'Twilio HTTP 500']);
  assert.deepEqual(await outcome({ ...TWILIO, fetchFn: async () => { throw new Error('ağ yok'); } }), [false, 'error', 'ağ yok']);
});

test('outbound call sends inline TwiML or the webhook and passes Twilio errors on', async () => {
  const forms = [];
  const fetchFn = async (_url, init) => { forms.push(new URLSearchParams(init.body)); return reply(201, { sid: 'CA9' })(); };
  const call = (extra, options = { ...TWILIO, fetchFn }) => voice.triggerOutboundJudgeCall({ to: CALLER, twimlUrl: 'https://x.test/twiml', options, ...extra });
  assert.deepEqual(await call({ twiml: ' <Response/> ' }), { initiated: true, mode: 'live', callSid: 'CA9', to: CALLER, twimlUrl: 'https://x.test/twiml', deliveryMode: 'inline-twiml' });
  assert.deepEqual([forms[0].get('Twiml'), forms[0].get('Url'), forms[0].get('TimeLimit')], ['<Response/>', null, '300']);
  assert.equal((await call({})).deliveryMode, 'webhook-url');
  assert.deepEqual([forms[1].get('Twiml'), forms[1].get('Url')], [null, 'https://x.test/twiml']);
  assert.equal((await call({}, { ...TWILIO, twilioAuthToken: '', fetchFn })).mode, 'dry-run');
  await assert.rejects(call({ to: '555' }), { statusCode: 400 });
  await assert.rejects(call({}, { ...TWILIO, fetchFn: reply(401, { message: 'yetki yok' }) }), { statusCode: 502, message: 'yetki yok' });
  await assert.rejects(call({}, { ...TWILIO, fetchFn: reply(503, {}) }), { message: 'Twilio HTTP 503' });
});

test('an accepted job is confirmed once, only for verified calls', async (t) => {
  const { engine } = startCall(t);
  const messagingJobs = new Set();
  const confirmationLogs = [];
  voice.attachDriverAcceptNotifications(engine, { ...NO_KEYS, messagingJobs, confirmationLogs });
  const accept = (phone, verified) => {
    const job = engine.createJob({ customerText: 'Moda İskelesi', customerPhone: phone });
    if (verified) messagingJobs.add(job.id);
    return engine.acceptJob(job.id, job.offeredDriverId);
  };
  accept(CALLER, false);
  accept('0555', true);
  assert.equal(confirmationLogs.length, 0);
  const job = accept(CALLER, true);
  engine.emit('job_updated', job);
  await new Promise(setImmediate);
  assert.deepEqual(confirmationLogs.map((c) => [c.to, c.mode]), [[CALLER, 'dry-run']]);
});

// --- Small helpers ---------------------------------------------------------------------------------------------

test('phone helpers', () => {
  assert.deepEqual([CALLER, '+441234567', '123456', '', null].map(voice.maskPhone), ['+90********33', '+44*****67', '123456', '', '']);
  assert.deepEqual(['+905551112233', ' +90', '+4490', '', undefined].map(voice.languageForPhone), ['tr', 'tr', 'en', 'en', 'en']);
  assert.deepEqual(voice.parseOutboundPrefixes(' +49, 90, +x, +33 '), ['+49', '+33']);
  assert.deepEqual(voice.parseOutboundPrefixes('90'), ['+1', '+44', '+90']);
  assert.deepEqual(['+12345678', '+1234567', '+0123456789', '905551112233', '+1234567890123456', 5].map(voice.isValidE164), [true, false, false, false, false, false]);
});

test('rate limiter counts inside a sliding window and says when to retry', () => {
  const limit = voice.createRateLimiter({ windowMs: 10_000, maxRequests: 2 });
  assert.deepEqual(limit('a', 0), { allowed: true, remaining: 1, retryAfterSec: 0 });
  assert.equal(limit('a', 4_000).remaining, 0);
  assert.deepEqual(limit('a', 5_000), { allowed: false, remaining: 0, retryAfterSec: 5 });
  assert.equal(limit('b', 5_000).allowed, true);
  assert.equal(limit('a', 10_000).allowed, true);
  assert.equal(limit('a', 10_001).allowed, false);
});

test('TwiML escapes its values and offers the second language once', () => {
  assert.equal(voice.escapeXml(`<a b="c">'&`), '&lt;a b=&quot;c&quot;&gt;&apos;&amp;');
  assert.equal(voice.escapeXml(null), '');
  const languages = (xml) => [...xml.matchAll(/<Language code="([^"]+)"/g)].map((m) => m[1]);
  const build = (o) => voice.buildConversationRelayTwiml({ wsUrl: 'wss://x.test/ws?a=1&b=2', ...o });
  assert.match(build(), /url="wss:\/\/x\.test\/ws\?a=1&amp;b=2".* language="tr-TR"/);
  assert.match(build(), /hoş geldiniz/);
  assert.match(build({ language: 'en-US' }), /Welcome to TaksiTelsiz/);
  assert.deepEqual(languages(build()), ['tr-TR', 'en-US']);
  assert.deepEqual(languages(build({ language: 'en-US' })), ['en-US', 'tr-TR']);
  assert.deepEqual(languages(build({ secondaryLanguage: 'tr-TR' })), []);
  assert.deepEqual(languages(build({ secondaryLanguage: '' })), []);
});

test('Twilio signature covers sorted and repeated parameters', () => {
  const url = 'https://x.test/api/voice/twiml?a=1';
  const sign = (data) => crypto.createHmac('sha1', 'test-token').update(data).digest('base64');
  const params = { b: ['2', '1'], a: 'x', skip: null, zero: 0 };
  const verify = (signature, u = url, p = params, token = 'test-token') => voice.verifyTwilioSignature(token, u, p, signature);
  assert.equal(verify(sign(`${url}axb1b2zero0`)), true);
  assert.equal(verify(sign(`${url}b2b1axzero0`)), false);
  assert.equal(verify(sign(url), url, null), true);
  assert.equal(verify(sign('https://x.test:443/api/voice/twiml?a=1'), url, {}), true);
  assert.equal(verify(sign('https://x.test:8443/'), 'https://x.test/', {}), false);
  assert.deepEqual([verify(''), verify(undefined), verify(sign(url), ''), verify(sign(url), url, {}, '')], [false, false, false, false]);
});

test('WebSocket frames of every size survive a round trip, even in pieces', () => {
  for (const length of [0, 1, 125, 126, 65_535]) {
    const text = 'x'.repeat(length);
    const frame = voice.encodeWsTextFrame(text);
    const { frames, remaining } = voice.parseWsFrames(Buffer.concat([frame, frame]));
    assert.deepEqual(frames.map((f) => [f.fin, f.opcode, f.payload.toString()]), [[true, 1, text], [true, 1, text]], `${length} bytes`);
    assert.equal(remaining.length, 0);
    for (const cut of [1, 3, frame.length - 1].filter((n) => n < frame.length)) {
      const part = voice.parseWsFrames(frame.subarray(0, cut));
      assert.deepEqual([part.frames.length, part.remaining.length], [0, cut], `${length} bytes cut at ${cut}`);
    }
  }
});

test('WebSocket parser unmasks client data and refuses oversized frames', () => {
  const mask = [1, 2, 3, 4];
  const masked = Buffer.from([0x81, 0x85, ...mask, ...Buffer.from('salam').map((b, i) => b ^ mask[i % 4])]);
  assert.equal(voice.parseWsFrames(masked).frames[0].payload.toString(), 'salam');
  assert.throws(() => voice.parseWsFrames(voice.encodeWsTextFrame('x'.repeat(11)), 10), { code: 'WS_FRAME_TOO_LARGE' });
  assert.equal(voice.parseWsFrames(voice.encodeWsTextFrame('x'.repeat(10)), 10).frames.length, 1);
  const big = voice.encodeWsTextFrame('x'.repeat(65_536));
  assert.throws(() => voice.parseWsFrames(big, 65_535), { code: 'WS_FRAME_TOO_LARGE' });
  assert.equal(voice.parseWsFrames(big, 65_536).frames[0].payload.length, 65_536);
  assert.equal(voice.parseWsFrames(big.subarray(0, 9), 100).frames.length, 0, 'waits for the whole header');
});
