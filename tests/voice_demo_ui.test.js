'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createDocument, EventTargetLite } = require('./helpers/miniDom');

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const FILE = path.join(PUBLIC_DIR, 'voice-demo.js');
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

const REPLY = {
  sessionCallSid: 'SIM-1', intent: 'dispatch', urgency: 'normal', language: 'en', replyText: 'On the way',
  metrics: { totalMs: 9, extractMs: 4, dispatchMs: 5 }, job: { id: 'job-1', status: 'OFFERED', offeredDriverName: 'Ahmet' },
  confirmation: { body: 'Taxi coming', channel: 'sms', mode: 'dry-run', to: '+1***99' },
};

/** Opens voice-demo.html with a fake server. options.answer(url, body) => [status, json] */
async function open(options = {}) {
  const document = createDocument(fs.readFileSync(path.join(PUBLIC_DIR, 'voice-demo.html'), 'utf8'));
  const requests = [];
  const sockets = [];
  const timers = [];
  const spoken = [];
  let events;
  class EventSource extends EventTargetLite {
    constructor() { super(); events = this; }
  }
  class WebSocket {
    static OPEN = 1;
    constructor(url) { Object.assign(this, { url, sent: [], readyState: 0 }); sockets.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() { this.readyState = 3; this.onclose(); }
    accept() { this.readyState = 1; this.onopen(); }
  }
  const globals = {
    document,
    window: {
      location: { protocol: 'https:', host: 'x.test' },
      speechSynthesis: { cancel: () => spoken.push('cancel'), speak: (u) => spoken.push([u.text, u.lang]) },
      SpeechRecognition: options.SpeechRecognition,
    },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    EventSource,
    WebSocket,
    setTimeout: (fn) => timers.push(fn),
    fetch: async (url, init = {}) => {
      const body = init.body && JSON.parse(init.body);
      requests.push({ url, body });
      const [status, answer] = url === '/health' ? [200, options.health || { drivers: 8 }] : options.answer ? options.answer(url, body) : [200, REPLY];
      return { ok: status < 400, status, json: async () => answer };
    },
  };
  const names = Object.keys(globals);
  vm.runInThisContext(`(function (${names.join(',')}) {${fs.readFileSync(FILE, 'utf8')}\n})`, { filename: FILE })(...names.map((n) => globals[n]));
  await settle();
  const $ = (id) => document.getElementById(id);
  const click = async (el) => { await (typeof el === 'string' ? $(el) : el).fire('click'); await settle(); };
  return {
    $, document, requests, sockets, timers, spoken, click,
    text: (id) => $(id).textContent,
    calls: () => requests.filter((r) => r.url === '/api/voice/simulate').map((r) => r.body),
    say: async (utterance, phone = '+14155550199') => {
      $('utteranceInput').value = utterance;
      $('callerPhone').value = phone;
      await $('voiceForm').fire('submit');
      await settle();
    },
    byAttr: (name, value) => document.querySelectorAll(`[${name}]`).filter((el) => el.getAttribute(name) === value),
    event: (type, payload) => events.fire(type, payload && { data: JSON.stringify({ payload }) }),
    switchTo: async (id, on) => { $(id).checked = on; await $(id).fire('change'); await settle(); },
  };
}

test('sending a call shows the reply, steps, confirmation and keeps the session', async () => {
  const page = await open();
  assert.equal(page.$('replySection').hidden, true);
  await page.say('  ');
  assert.equal(page.calls().length, 0);
  await page.say(' Galata Tower ');
  assert.deepEqual(page.calls(), [{ utterance: 'Galata Tower', callerPhone: '+14155550199' }]);
  assert.equal(page.$('replySection').hidden, false);
  assert.deepEqual(['replyText', 'stepIntentLabel', 'stepMatchedLabel', 'stepConfirmLabel', 'metaIntent', 'metaLatency', 'confirmBody', 'formStatus', 'sessionLabel'].map(page.text),
    ['On the way', 'dispatch', 'Ahmet', 'SMS', 'intent: dispatch (normal)', '9 ms (extract 4 · dispatch 5)', 'Taxi coming', '9 ms', 'Session: SIM-1']);
  assert.equal(page.$('stepMatched').className, 'pipeline-step done');
  assert.equal(JSON.parse(page.text('resultJson')).jobId, 'job-1');
  assert.equal(page.$('sendBtn').disabled, false);
  await page.say('Where is it');
  assert.equal(page.calls()[1].callSid, 'SIM-1');
  await page.click('newSessionBtn');
  await page.say('Again');
  assert.equal(page.calls()[2].callSid, undefined);
});

test('a reply without taxi or confirmation clears the earlier ones', async () => {
  let reply = REPLY;
  const page = await open({ answer: () => [200, reply] });
  await page.say('Galata Tower');
  assert.equal(page.$('confirmBox').hidden, false);
  reply = { intent: 'clarify', replyText: 'Where?' };
  await page.say('Taxi');
  assert.equal(page.$('confirmBox').hidden, true);
  assert.deepEqual([page.$('stepMatched').className, page.$('stepConfirm').className], ['pipeline-step', 'pipeline-step']);
  assert.deepEqual([page.text('stepMatchedLabel'), page.text('metaLatency')], ['Vehicle', 'ws-live']);
});

test('emergencies turn red and errors are shown', async () => {
  let answer = [200, { ...REPLY, urgency: 'emergency' }];
  const page = await open({ answer: () => answer });
  await page.click('dtmf9Btn');
  assert.match(page.calls()[0].utterance, /Emergency SOS/);
  assert.deepEqual(['replySection', 'stepIntent', 'stepMatched', 'formStatus'].map((id) => page.$(id).className),
    ['reply-block sos', 'pipeline-step sos', 'pipeline-step sos', 'status-line sos']);
  answer = [500, { error: 'Bozuldu' }];
  await page.say('x');
  assert.equal(page.text('formStatus'), 'Bozuldu');
  answer = [500, {}];
  await page.say('x');
  assert.equal(page.text('formStatus'), 'HTTP 500');
  assert.equal(page.$('sendBtn').disabled, false);
});

test('presets send their own text, the multi-turn one in two steps', async () => {
  const page = await open();
  for (const button of page.byAttr('data-action', 'single')) {
    await page.click(button);
    assert.deepEqual([page.calls().at(-1).utterance, page.calls().at(-1).callerPhone], [button.getAttribute('data-utterance'), button.getAttribute('data-phone')]);
  }
  await page.click(page.byAttr('data-action', 'status')[0]);
  assert.equal(page.calls().at(-1).utterance, 'Where is my taxi?');
  await page.click(page.byAttr('data-action', 'multiturn')[0]);
  assert.deepEqual([page.calls().at(-1).utterance, page.calls().at(-1).callSid], ['Taksi lazım', undefined]);
  page.timers.forEach((fn) => fn());
  await settle();
  assert.deepEqual([page.calls().at(-1).utterance, page.calls().at(-1).callSid], ['İstiklal Caddesi No 42', 'SIM-1']);
});

test('language buttons translate the page', async () => {
  const page = await open();
  assert.equal(page.document.documentElement.lang, 'en');
  assert.equal(page.text('sendBtn'), 'Send Call');
  await page.click(page.byAttr('data-lang', 'tr')[0]);
  assert.equal(page.document.documentElement.lang, 'tr');
  assert.equal(page.text('sendBtn'), 'Çağrıyı Gönder');
  assert.match(page.$('utteranceInput').placeholder, /^Örn/);
  assert.match(page.text('engineSubtitle'), /Kural motoru aktif/);
  assert.match(page.text('radarSummary'), /0 araç/);
  await page.click(page.byAttr('data-action', 'status')[0]);
  assert.equal(page.calls().at(-1).utterance, 'Taksime ne oldu?');
});

test('tabs show one panel at a time', async () => {
  const page = await open();
  for (const tab of ['feed', 'trace', 'radar']) {
    await page.click(page.byAttr('data-tab', tab)[0]);
    assert.deepEqual(['Radar', 'Feed', 'Trace'].filter((p) => !page.$('panel' + p).hidden).map((p) => p.toLowerCase()), [tab]);
    assert.deepEqual(page.document.querySelectorAll('.tab-btn').filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.getAttribute('data-tab')), [tab]);
  }
});

test('phone calling is enabled only when the server supports it', async () => {
  const off = await open();
  assert.equal(off.$('outboundBtn').disabled, true);
  let answer = [200, { mode: 'live', callSid: 'CA1' }];
  const on = await open({ health: { twilioOutboundConfigured: true, geminiConfigured: true }, answer: () => answer });
  assert.equal(on.$('outboundBtn').disabled, false);
  assert.match(on.text('engineSubtitle'), /Live Gemini/);
  assert.match(on.text('traceHealthLine'), /engine=gemini · voiceBridge=false · twilioOutbound=true/);
  const call = async () => { await on.$('outboundForm').fire('submit'); await settle(); return on.text('outboundStatus'); };
  on.$('outboundPhone').value = ' +905551112233 ';
  assert.equal(await call(), 'Live call started (CallSid: CA1)');
  assert.deepEqual(on.requests.at(-1).body, { to: '+905551112233', language: 'en' });
  answer = [200, { mode: 'dry-run', to: '+90' }];
  assert.equal(await call(), 'Dry-run validated (+90)');
  answer = [429, { error: 'Limit' }];
  assert.equal(await call(), 'Limit');
  assert.equal(on.$('outboundBtn').disabled, false);
});

test('WebSocket mode talks over one socket', async () => {
  const page = await open();
  await page.switchTo('wsModeToggle', true);
  const [ws] = page.sockets;
  assert.equal(ws.url, 'wss://x.test/ws/conversation-relay');
  ws.accept();
  await settle();
  assert.equal(ws.sent[0].type, 'setup');
  await page.say('Galata Tower');
  await page.click('dtmf9Btn');
  await page.click('interruptBtn');
  assert.deepEqual(ws.sent.slice(1), [{ type: 'prompt', voicePrompt: 'Galata Tower' }, { type: 'dtmf', digit: '9' }, { type: 'interrupt', utteranceUntilInterrupt: '' }]);
  assert.equal(page.calls().length, 0);
  assert.equal(page.sockets.length, 1);
  ws.onmessage({ data: 'not json' });
  ws.onmessage({ data: JSON.stringify({ type: 'text', token: 'Acil durum', lang: 'tr-TR' }) });
  assert.deepEqual([page.text('replyText'), page.text('metaLang'), page.$('replySection').className], ['Acil durum', 'lang: tr', 'reply-block sos']);
  ws.onmessage({ data: JSON.stringify({ type: 'text', token: 'Hello', lang: 'en-US' }) });
  assert.deepEqual([page.text('metaLang'), page.$('replySection').className], ['lang: en', 'reply-block']);
  ws.onmessage({ data: JSON.stringify({ type: 'info', event: 'barge_in_acked', bargeInCount: 2 }) });
  assert.equal(page.text('formStatus'), 'Barge-in acked (2).');
  await page.switchTo('wsModeToggle', false);
  assert.equal(ws.readyState, 3);
  assert.equal(page.text('wsStatus'), 'HTTP simulate mode');
});

test('a failed WebSocket is reported', async () => {
  const page = await open();
  await page.switchTo('wsModeToggle', true);
  page.sockets[0].onerror();
  await settle();
  assert.equal(page.text('formStatus'), 'WS connection error');
});

test('replies are read aloud only when asked', async () => {
  const page = await open();
  await page.say('x');
  assert.deepEqual(page.spoken, []);
  page.$('ttsToggle').checked = true;
  await page.say('x');
  assert.deepEqual(page.spoken, ['cancel', ['On the way', 'en-US']]);
});

test('microphone fills in and sends what was said', async () => {
  const recognizers = [];
  class SpeechRecognition { constructor() { recognizers.push(this); } start() { this.started = true; } stop() { this.onend(); } }
  const page = await open({ SpeechRecognition });
  await page.click('micBtn');
  assert.deepEqual([recognizers[0].started, recognizers[0].lang, page.text('micBtn')], [true, 'en-US', 'Listening...']);
  recognizers[0].onresult({ results: [[{ transcript: 'Galata' }]] });
  await settle();
  assert.equal(page.calls()[0].utterance, 'Galata');
  await page.click('micBtn');
  assert.equal(page.text('micBtn'), 'Mic');
  const without = await open();
  assert.deepEqual([without.$('micBtn').disabled, without.text('micBtn')], [true, 'Mic unavailable']);
  await without.click(without.byAttr('data-lang', 'tr')[0]);
  assert.equal(without.text('micBtn'), 'Mikrofon yok');
});

test('live events update radar and feed', async () => {
  const page = await open();
  const circles = (fill) => page.$('taxiRadar').descendants().filter((n) => n.tagName === 'CIRCLE' && n.getAttribute('fill') === fill).length;
  const driver = (id, status) => ({ id, status, plate: `34 TKS ${id}`, lat: 41.037, lng: 28.985 });
  await page.event('snapshot', { drivers: [driver('1', 'DURAKTAYIM'), driver('2', 'BOS'), driver('3', 'DOLU')], jobs: [], sosAlerts: [] });
  assert.equal(page.text('radarSummary'), '3 vehicles · 2 available · 0 active · 0 SOS');
  assert.deepEqual(['#111827', '#15803d', '#9ca3af', '#2563eb'].map(circles), [1, 1, 1, 0]);
  await page.event('driver_updated', driver('3', 'BOS'));
  assert.match(page.text('radarSummary'), /^3 vehicles · 3 available/);
  const job = { id: 'job-1', status: 'OFFERED', offeredDriverId: '1', offeredDriverName: 'Ahmet', customerText: 'Galata', selectionMode: 'fifo', pickupCoords: { lat: 41.03, lng: 28.98 } };
  await page.event('job_offered', job);
  assert.equal(circles('#2563eb'), 1);
  assert.match(page.text('eventFeed'), /^OFFERED · job-1.*Galata \| mode=fifo \| driver=Ahmet$/);
  await page.event('job_completed', { ...job, status: 'COMPLETED' });
  assert.match(page.text('radarSummary'), /0 active/);
  await page.event('sos_triggered', { id: 'sos-1', status: 'ACTIVE', note: 'Kaza', lat: 41.03, lng: 28.98 });
  assert.match(page.text('radarSummary'), /1 SOS/);
  assert.equal(page.$('eventFeed').children[0].children[0].className, 'feed-head sos');
  await page.event('sos_resolved', { id: 'sos-1', status: 'RESOLVED' });
  assert.match(page.text('radarSummary'), /0 SOS/);
  for (let i = 0; i < 30; i++) await page.event('job_updated', { ...job, id: `j${i}` });
  assert.equal(page.$('eventFeed').children.length, 25);
  await page.event('error');
  assert.equal(page.text('sseStatus'), 'Reconnecting...');
});
