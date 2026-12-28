'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { openApp } = require('./helpers/openApp');
const { DispatchEngine } = require('../src/dispatchEngine');

const DEMO = { location: { search: '?demo=1' } };

async function openDemo(t, options = {}) {
  const app = await openApp({ ...DEMO, ...options });
  t.after(() => app.close());
  return app;
}

/** Opens the app against a fake server that is backed by a real dispatch engine. */
async function openLive(t, options = {}) {
  const engine = new DispatchEngine();
  const server = { failNext: null, engine };
  const app = await openApp({
    ...options,
    api: async (url, method, body) => {
      if (server.failNext && url.includes(server.failNext)) {
        server.failNext = null;
        return { status: 409, body: { error: 'Sunucu reddetti' } };
      }
      if (url === '/api/state') return { body: JSON.parse(JSON.stringify(engine.getState())) };
      if (url === '/api/stats') return options.noStats ? { status: 500, body: {} } : { body: { stats: engine.getStats() } };
      const job = url.match(/^\/api\/jobs\/([^/]+)\/(\w+)$/);
      if (job && job[2] === 'accept') return { body: { job: engine.acceptJob(job[1], body.driverId) } };
      if (job && job[2] === 'cancel') return { body: { job: engine.cancelJob(job[1]) } };
      if (url === '/api/sos') return { body: { alert: engine.triggerSos(body) } };
      if (url === '/api/ptt') return { body: { message: engine.postPtt(body) } };
      return { status: 404, body: { error: 'yok' } };
    },
  });
  t.after(() => engine.destroy());
  return { app, server, engine };
}

const buttons = (el) => el.descendants().filter((n) => n.tagName === 'BUTTON');
const byClass = (el, cls) => el.querySelectorAll('.' + cls);

async function dispatch(app, text, { phone = '', mode = 'fifo' } = {}) {
  app.$('customerTextInput').value = text;
  app.$('customerPhoneInput').value = phone;
  app.$('selectionModeSelect').value = mode;
  const event = await app.$('dispatchForm').fire('submit');
  await app.settle();
  return event;
}

// --- Start-up --------------------------------------------------------------------------------------------------

test('the app starts its simulator only where there is no server', async (t) => {
  const cases = [
    [{ search: '?demo=1' }, true],
    [{ protocol: 'file:' }, true],
    [{ hostname: 'someone.github.io' }, true],
    [{ hostname: 'github.io.example.com' }, false],
    [{ hostname: 'someone.github.io', search: '?server=1' }, false],
    [{}, false],
  ];
  for (const [location, simulated] of cases) {
    const { app } = await openLive(t, { location });
    t.after(() => app.close());
    assert.equal(Boolean(app.simulator), simulated, JSON.stringify(location));
    assert.equal(app.eventSources.length, simulated ? 0 : 1);
    assert.equal(app.hidden('autoSimBtn'), !simulated);
    assert.equal(app.hidden('simResetBtn'), !simulated);
    assert.equal(app.registeredWorkers.length, simulated ? 0 : 1);
  }
});

test('an unreachable server falls back to the simulator', async (t) => {
  const app = await openApp();
  t.after(() => app.close());
  assert.ok(app.simulator);
  assert.equal(app.text('connBadge'), 'Sunucusuz Canlı Simülatör');
  assert.match(app.text('stationSubtitle'), /Simülatörü$/);
  assert.equal(app.$('activeDriverSelect').childNodes.length, 6);
});

test('live events refresh the screen and the badge follows the connection', async (t) => {
  const { app, engine } = await openLive(t);
  const [source] = app.eventSources;
  assert.equal(source.url, '/api/events');
  assert.match(app.text('stationSubtitle'), /Canlı Telsiz & Sıra$/);
  await source.fire('error');
  assert.equal(app.$('connBadge').className, 'pill pill-warn');
  await source.fire('open');
  assert.equal(app.text('connBadge'), 'Canlı SSE');
  assert.equal(app.$('connBadge').className, 'pill pill-ok');

  engine.createJob({ customerText: 'Karaköy İskelesi' });
  await source.fire('job_offered');
  await app.settle();
  assert.equal(app.text('jobsCountLabel'), '1 iş');
  assert.deepEqual(app.sounds, ['playOfferChime']);
  await source.fire('snapshot');
  assert.deepEqual(app.sounds, ['playOfferChime'], 'only an offer rings');
});

test('a call that finds no free taxi appears on the open screen at once', async (t) => {
  const { app, engine } = await openLive(t);
  for (const d of engine.getState().drivers) engine.setDriverStatus(d.id, 'MOLA');
  const sent = [];
  engine.subscribe((event) => sent.push(event.type));
  engine.createJob({ customerText: 'Karaköy İskelesi' });
  for (const type of sent) await app.eventSources[0].fire(type);
  await app.settle();
  assert.match(app.text('jobsList'), /Karaköy İskelesi.*NO_DRIVER/);
});

test('a statistics outage does not blank the main screen', async (t) => {
  const { app } = await openLive(t, { noStats: true });
  assert.equal(app.$('driverQueueList').childNodes.length, 8);
  assert.equal(app.text('statTotalJobs'), '0');
});

// --- Language, mode, sound -------------------------------------------------------------------------------------

test('language comes from the link, then the saved choice, then the browser', async (t) => {
  const cases = [
    [{ location: { search: '?demo=1&lang=EN' }, storage: { taksi_lang: 'tr' } }, 'en'],
    [{ location: { search: '?demo=1&lang=de' }, storage: { taksi_lang: 'en' } }, 'en'],
    [{ storage: { taksi_lang: 'tr' }, navigator: { language: 'en-US' } }, 'tr'],
    [{ navigator: { language: 'en-US' } }, 'en'],
    [{ navigator: { language: 'tr' } }, 'tr'],
  ];
  for (const [options, expected] of cases) {
    const app = await openDemo(t, options);
    assert.equal(app.document.documentElement.lang, expected, JSON.stringify(options));
    assert.equal(app.text('sosTriggerBtn'), expected === 'en' ? 'SEND SILENT SOS' : 'SESSİZ SOS GÖNDER');
  }
});

test('switching language translates texts, placeholders and labels, and is remembered', async (t) => {
  const app = await openDemo(t);
  await app.click('langEnBtn');
  assert.equal(app.storage.get('taksi_lang'), 'en');
  assert.match(app.document.title, /Smart Taxi Radio/);
  assert.match(app.$('sosNoteInput').getAttribute('placeholder'), /^Optional/);
  assert.equal(app.$('shiftStatsBar').getAttribute('aria-label'), 'Shift statistics');
  assert.deepEqual(app.document.querySelectorAll('[data-i18n]').filter((el) => /^stats/.test(el.getAttribute('data-i18n'))).map((el) => el.textContent),
    ['Total Jobs', 'Completed', 'Cancelled', 'Completion Rate', 'Active Drivers']);
  assert.equal(app.text('fleetSummaryLabel'), 'At Stand: 2 • Available: 2 • Occupied: 1 • Break: 1');
  assert.ok(app.$('langEnBtn').classList.contains('active'));
  assert.ok(!app.$('langTrBtn').classList.contains('active'));
  await app.click('langTrBtn');
  assert.equal(app.text('fleetSummaryLabel'), 'Durakta: 2 • Boş: 2 • Dolu: 1 • Molada: 1');
  assert.equal(app.storage.get('taksi_lang'), 'tr');
});

test('each screen mode shows the right panels', async (t) => {
  const app = await openDemo(t, { storage: { taksi_ui_mode: 'bogus' } });
  const shown = () => ['driverView', 'dispatcherView'].map((id) => app.$(id).classList.contains('active'));
  const tabs = () => ['tabCockpitBtn', 'tabDriverBtn', 'tabDispatcherBtn'].map((id) => app.$(id).classList.contains('active'));
  assert.deepEqual([shown(), tabs()], [[true, true], [true, false, false]], 'unknown saved mode falls back to the cockpit');
  await app.click('tabDriverBtn');
  assert.deepEqual([shown(), tabs()], [[true, false], [false, true, false]]);
  assert.equal(app.$('workspaceGrid').className, 'workspace-grid mode-driver');
  await app.click('tabDispatcherBtn');
  assert.deepEqual([shown(), tabs()], [[false, true], [false, false, true]]);
  assert.equal(app.storage.get('taksi_ui_mode'), 'dispatcher');
  await app.click('tabCockpitBtn');
  assert.deepEqual([shown(), tabs()], [[true, true], [true, false, false]]);

  const reopened = await openDemo(t, { storage: { taksi_ui_mode: 'driver' } });
  assert.equal(reopened.$('workspaceGrid').className, 'workspace-grid mode-driver');
});

test('radio sound can be muted and the choice is remembered', async (t) => {
  const app = await openDemo(t);
  assert.equal(app.$('audioToggleBtn').getAttribute('aria-pressed'), 'true');
  await app.click('audioToggleBtn');
  assert.equal(app.text('audioToggleBtn'), 'Sessiz');
  assert.equal(app.$('audioToggleBtn').getAttribute('aria-pressed'), 'false');
  assert.equal(app.storage.get('taksi_audio_muted'), '1');
  assert.deepEqual(app.sounds, []);
  await app.click('audioToggleBtn');
  assert.deepEqual(app.sounds, ['playPttChirp']);
  assert.equal(app.storage.get('taksi_audio_muted'), '0');
  assert.equal((await openDemo(t, { storage: { taksi_audio_muted: '1' } })).text('audioToggleBtn'), 'Sessiz');
});

test('the app works when the browser blocks storage', async (t) => {
  const app = await openDemo(t, { brokenStorage: true });
  await app.click('langEnBtn');
  assert.equal(app.document.documentElement.lang, 'en');
});

// --- Fleet and radar -------------------------------------------------------------------------------------------

test('the queue lists stand, available, then busy taxis with their rank', async (t) => {
  const app = await openDemo(t);
  const rows = app.$('driverQueueList').childNodes;
  assert.deepEqual(rows.map((r) => byClass(r, 'queue-item-top')[0].textContent), [
    '#1 • 34 TKS 101 (Ahmet Kaya)Duraktayım',
    '#2 • 34 TKS 102 (Mehmet Demir)Duraktayım',
    '#3 • 34 TKS 103 (Hasan Yılmaz)Boş',
    '#4 • 34 TKS 104 (Ali Şahin)Boş',
    'Meşgul • 34 TKS 105 (Osman Aydın)Dolu',
    'Molada • 34 TKS 106 (Emre Arslan)Molada',
  ]);
  assert.deepEqual(rows.map((r) => byClass(r, 'pill')[0].className),
    ['pill pill-info', 'pill pill-info', 'pill pill-ok', 'pill pill-ok', 'pill pill-warn', 'pill pill-purple']);
  assert.deepEqual(rows.map((r) => r.classList.contains('queue-item-active')), [true, false, false, false, false, false]);
  assert.match(rows[0].textContent, /Durağa mesafe: 0 km • GPS: 41\.0369, 28\.9850$/);
});

test('choosing a taxi updates the driver panel and is remembered', async (t) => {
  const app = await openDemo(t);
  assert.equal(app.text('driverQueueBadge'), 'Sıra #1 (Duraktayım)');
  assert.equal(app.text('driverCoordsLabel'), 'Konum: 41.0369, 28.9850');
  app.$('activeDriverSelect').value = 'drv-5';
  await app.$('activeDriverSelect').fire('change');
  assert.equal(app.text('driverQueueBadge'), 'Dolu');
  assert.equal(app.$('driverQueueBadge').className, 'pill pill-warn');
  assert.equal(app.storage.get('taksi_driver_id'), 'drv-5');
  const activeStatus = app.document.querySelectorAll('.status-btn').filter((b) => b.classList.contains('active'));
  assert.deepEqual(activeStatus.map((b) => b.dataset.status), ['DOLU']);

  const unknown = await openDemo(t, { storage: { taksi_driver_id: 'drv-99' } });
  assert.equal(unknown.$('activeDriverSelect').value, 'drv-1');
});

test('status buttons change the selected taxi only', async (t) => {
  const app = await openDemo(t);
  await app.click(app.document.querySelectorAll('.status-btn').find((b) => b.dataset.status === 'MOLA'));
  const { drivers } = app.simulator.engine.getState();
  assert.deepEqual(drivers.filter((d) => d.status === 'MOLA').map((d) => d.id), ['drv-1', 'drv-6']);
  assert.equal(app.text('driverQueueBadge'), 'Molada');
  assert.equal(app.text('statActiveDrivers'), '3');
});

test('the radar draws every taxi with its state and selects one on click', async (t) => {
  const app = await openDemo(t);
  const group = (id) => byClass(app.$('stationRadarSvg'), 'radar-taxi-group').find((g) => g.dataset.driverId === id);
  const has = (id, cls) => byClass(group(id), cls).length;
  assert.equal(byClass(app.$('stationRadarSvg'), 'radar-taxi-group').length, 6);
  assert.deepEqual(['drv-1', 'drv-3', 'drv-5', 'drv-6'].map((id) => group(id).childNodes.map((c) => c.getAttribute('class')).find((c) => /^radar-taxi-(?!selected|label)/.test(c))),
    ['radar-taxi-duraktayim', 'radar-taxi-bos', 'radar-taxi-dolu', 'radar-taxi-mola']);
  assert.equal(group('drv-1').textContent, '#1101', 'queue badge and short plate');
  assert.equal(group('drv-5').textContent, '105', 'no badge outside the queue');
  assert.equal(has('drv-1', 'radar-taxi-selected'), 1);
  await app.click(group('drv-3'));
  assert.equal(has('drv-1', 'radar-taxi-selected'), 0);
  assert.equal(has('drv-3', 'radar-taxi-selected'), 1);
  assert.equal(app.storage.get('taksi_driver_id'), 'drv-3');

  // North is up, east is right, and far away taxis stay inside the frame.
  const at = (id) => { const c = byClass(group(id), 'radar-taxi-label')[0]; return [Number(c.getAttribute('x')) - 12, Number(c.getAttribute('y')) - 4]; };
  assert.deepEqual(at('drv-3'), [380, 100]);
  app.simulator.engine.updateDriverLocation('drv-3', 40, 30);
  await app.settle();
  assert.deepEqual(at('drv-3'), [614, 282]);
  app.simulator.engine.updateDriverLocation('drv-3', 42, 28);
  await app.settle();
  assert.deepEqual(at('drv-3'), [36, 30]);
  assert.notDeepEqual(at('drv-1'), at('drv-2'), 'taxis at the stand do not overlap');
});

// --- Jobs ------------------------------------------------------------------------------------------------------

test('dispatch form offers the job, clears itself and shows the offer card', async (t) => {
  const app = await openDemo(t);
  const event = await dispatch(app, 'https://maps.google.com/?q=41.0385,28.9862 Taksim Meydanı', { phone: '0532 111 22 33' });
  assert.ok(event.defaultPrevented);
  assert.equal(app.$('customerTextInput').value, '');
  assert.equal(app.$('customerPhoneInput').value, '');
  assert.match(app.text('dispatchPreview'), /^Çağrı sıradaki taksiye iletildi/);
  assert.deepEqual(app.sounds, ['playOfferChime']);

  assert.ok(!app.hidden('jobOfferCard'));
  const card = app.text('jobOfferCard');
  assert.match(card, /Teklif Edilen Taksi: 34 TKS 101 \(Ahmet Kaya\)/);
  assert.match(card, /Tel: 0532 111 22 33/);
  assert.match(card, /Taksim Meydanı/);
  assert.equal(app.links(app.$('jobOfferCard')).length, 2);
  assert.equal(byClass(app.$('stationRadarSvg'), 'radar-call-ring').length, 1);
  assert.equal(byClass(app.$('stationRadarSvg'), 'radar-dispatch-beam').length, 1);
  assert.equal(app.text('jobsCountLabel'), '1 iş');
  assert.equal(byClass(app.$('jobsList'), 'pill')[0].className, 'pill pill-warn');
  assert.match(app.text('jobsList'), /OFFEREDTeklif: 34 TKS 101 \(Ahmet Kaya\)Akış: 34 TKS 101:pending/);
});

test('an empty dispatch form sends nothing', async (t) => {
  const app = await openDemo(t);
  await dispatch(app, '   ');
  assert.equal(app.simulator.engine.getState().jobs.length, 0);
  assert.equal(app.text('jobsList'), 'Henüz iş dağıtımı yapılmadı.');
  assert.ok(app.hidden('jobOfferCard'));
  assert.ok(app.hidden('activeJobCard'));
});

test('nearest mode reaches the closest taxi', async (t) => {
  const app = await openDemo(t);
  await dispatch(app, '41.0315, 28.9783 Şişhane', { mode: 'nearest' });
  assert.match(app.text('jobOfferCard'), /34 TKS 104/);
});

test('offer countdown runs down to zero and stops with the offer', async (t) => {
  const app = await openDemo(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await dispatch(app, 'Karaköy İskelesi');
  const width = () => Number(app.$('offerBarFill').getAttribute('width'));
  assert.equal(app.text('offerSecLeft'), '10 sn');
  assert.equal(width(), 100);
  t.mock.timers.tick(7_500);
  app.tick();
  assert.equal(app.text('offerSecLeft'), '3 sn');
  assert.equal(width(), 25);
  t.mock.timers.tick(5_000);
  app.tick();
  assert.equal(app.text('offerSecLeft'), '0 sn');
  assert.equal(width(), 0);
  assert.equal(app.intervalCount(), 1, 'redrawing does not pile up timers');
  await app.click('btnAcceptOffer');
  assert.equal(app.intervalCount(), 0);
});

test('accept, then finish: ride card, stats and driver status follow', async (t) => {
  const app = await openDemo(t);
  await dispatch(app, '41.0385, 28.9862 Taksim');
  await app.click('btnAcceptOffer');
  assert.ok(app.hidden('jobOfferCard'));
  assert.ok(!app.hidden('activeJobCard'));
  assert.match(app.text('activeJobCard'), /Aktif Yolculuk34 TKS 101 \(Ahmet Kaya\)/);
  assert.match(app.text('jobsList'), /ACCEPTEDAtanan: 34 TKS 101/);
  assert.equal(byClass(app.$('stationRadarSvg'), 'radar-route-beam').length, 1);
  assert.deepEqual(byClass(app.$('activeJobCard'), 'nav-link-chip').map((a) => a.textContent), ['Google', 'Yandex', 'Apple']);
  for (const href of app.links(app.$('activeJobCard'))) assert.match(href, /^https:\/\//);

  await app.click('btnCompleteBos');
  assert.ok(app.hidden('activeJobCard'));
  assert.equal(app.simulator.engine.getDriver('drv-1').status, 'BOS');
  assert.deepEqual(['statTotalJobs', 'statCompletedJobs', 'statCancelledJobs', 'statCompletionRate', 'statActiveDrivers'].map(app.text), ['1', '1', '0', '100%', '4']);

  await dispatch(app, 'Karaköy İskelesi');
  await app.click('btnAcceptOffer');
  await app.click('btnCompleteDurak');
  assert.equal(app.simulator.engine.getDriver('drv-2').status, 'DURAKTAYIM');
});

test('passing an offer hands it to the next taxi', async (t) => {
  const app = await openDemo(t);
  await dispatch(app, 'Karaköy İskelesi');
  await app.click('btnRejectOffer');
  assert.match(app.text('jobOfferCard'), /34 TKS 102/);
  assert.match(app.text('jobsList'), /Akış: 34 TKS 101:rejected → 34 TKS 102:pending/);
});

test('job filters show only matching jobs', async (t) => {
  const app = await openDemo(t);
  for (const place of ['Karaköy İskelesi', 'Galata Kulesi', 'Moda İskelesi']) await dispatch(app, place);
  const { jobs } = app.simulator.engine.getState();
  const find = (place) => jobs.find((j) => j.customerText === place);
  app.simulator.engine.acceptJob(find('Karaköy İskelesi').id, 'drv-1');
  app.simulator.engine.completeJob(find('Karaköy İskelesi').id, 'drv-1');
  await app.settle();
  const cancel = app.$('jobsList').querySelectorAll('[data-cancel-job]');
  assert.equal(cancel.length, 2, 'a completed job cannot be cancelled');
  await app.click(cancel.find((b) => b.getAttribute('data-cancel-job') === find('Galata Kulesi').id));

  const chips = app.document.querySelectorAll('[data-job-filter]');
  const seen = {};
  for (const chip of chips) {
    await app.click(chip);
    seen[chip.getAttribute('data-job-filter')] = app.$('jobsList').childNodes.map((c) => byClass(c, 'pill')[0].textContent);
    assert.deepEqual(chips.filter((c) => c.classList.contains('active')), [chip]);
  }
  assert.deepEqual(seen, { all: ['OFFERED', 'CANCELLED', 'COMPLETED'], active: ['OFFERED'], completed: ['COMPLETED'], cancelled: ['CANCELLED'] });
  assert.equal(app.text('jobsCountLabel'), '1 iş');
});

test('on a real server a driver sees only offers made to them, and errors are shown', async (t) => {
  const { app, server, engine } = await openLive(t);
  await app.eventSources[0].fire('open');
  engine.createJob({ customerText: 'Karaköy İskelesi' });
  await app.eventSources[0].fire('job_offered');
  await app.settle();
  assert.ok(!app.hidden('jobOfferCard'));

  server.failNext = '/accept';
  await app.click('btnAcceptOffer');
  assert.equal(app.text('pttHint'), 'Sunucu reddetti');
  const accept = app.requests.find((r) => r.url.endsWith('/accept'));
  assert.equal(accept.method, 'POST');
  assert.equal(accept.headers['Content-Type'], 'application/json');
  assert.deepEqual(accept.body, { driverId: 'drv-1' });

  server.failNext = '/cancel';
  const [cancel] = app.$('jobsList').querySelectorAll('[data-cancel-job]');
  await app.click(cancel);
  assert.equal(cancel.disabled, false, 'can be retried');
  assert.equal(cancel.getAttribute('aria-label'), 'Sunucu reddetti');

  app.$('activeDriverSelect').value = 'drv-2';
  await app.$('activeDriverSelect').fire('change');
  assert.ok(app.hidden('jobOfferCard'), 'another driver does not see the offer');
  app.$('activeDriverSelect').value = 'drv-1';
  await app.$('activeDriverSelect').fire('change');
  await app.click('btnAcceptOffer');
  assert.ok(!app.hidden('activeJobCard'));
  app.$('activeDriverSelect').value = 'drv-2';
  await app.$('activeDriverSelect').fire('change');
  assert.ok(app.hidden('activeJobCard'), 'nor the ride');
});

test('address preview follows typing and presets', async (t) => {
  const app = await openDemo(t);
  assert.match(app.text('dispatchPreview'), /önizlemesi burada görünür/);
  app.$('customerTextInput').value = '41.0385, 28.9862 Taksim';
  await app.$('customerTextInput').fire('input');
  assert.match(app.text('dispatchPreview'), /^Algılanan: .*\(41\.0385, 28\.9862\) • Güven: \S+/);
  const preset = app.document.querySelectorAll('[data-preset]').find((b) => b.dataset.preset.startsWith('Beşiktaş'));
  await app.click(preset);
  assert.equal(app.$('customerTextInput').value, 'Beşiktaş Barbaros Bulvarı No 18');
  assert.match(app.text('dispatchPreview'), /Barbaros/);
  assert.doesNotMatch(app.text('dispatchPreview'), /\(4/);
});

// --- Radio -----------------------------------------------------------------------------------------------------

test('typed announcements reach the feed with map links', async (t) => {
  const app = await openDemo(t);
  assert.match(app.text('pttFeed'), /^Henüz telsiz anonsu yok/);
  await app.click('pttSendTextBtn');
  assert.equal(app.text('pttCountLabel'), '0 anons', 'empty text is not sent');

  app.$('pttTextInput').value = 'Kadıköy Moda İskelesi önü acil taksi';
  await app.$('pttTextInput').fire('input');
  assert.ok(!app.hidden('liveNavCard'));
  assert.match(app.text('liveNavCard'), /Algılanan Adres: .*Moda/);
  await app.click('pttSendTextBtn');
  assert.equal(app.$('pttTextInput').value, '');
  assert.equal(app.text('pttCountLabel'), '1 anons');
  assert.match(app.text('pttFeed'), /34 TKS 101 • Ahmet Kaya/);
  assert.equal(app.links(app.$('pttFeed')).length, 2);
  assert.deepEqual(app.sounds, ['playRogerBeep']);

  app.$('pttTextInput').value = '';
  await app.$('pttTextInput').fire('input');
  assert.ok(app.hidden('liveNavCard'));
});

test('holding push-to-talk records, releasing sends', async (t) => {
  const recognizers = [];
  class SpeechRecognition {
    constructor() { this.handlers = {}; recognizers.push(this); }
    addEventListener(type, fn) { this.handlers[type] = fn; }
    start() { this.started = true; }
    stop() { this.stopped = true; }
  }
  const app = await openDemo(t, { window: { SpeechRecognition } });
  const button = app.$('pttButton');
  await button.fire('pointerdown');
  assert.ok(button.classList.contains('recording'));
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal(app.text('pttButtonLabel'), 'KONUŞUYOR...');
  assert.equal(recognizers[0].lang, 'tr-TR');
  await button.fire('pointerdown');
  assert.equal(recognizers.length, 1, 'already recording');
  recognizers[0].handlers.result({ results: [[{ transcript: 'Karaköy İskelesi' }], [{ transcript: 'önü' }]] });
  assert.equal(app.$('pttTextInput').value, 'Karaköy İskelesi önü');

  await app.window.fire('pointerup');
  await app.settle();
  assert.ok(recognizers[0].stopped);
  assert.ok(!button.classList.contains('recording'));
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(app.simulator.engine.getState().pttLog[0].transcript, 'Karaköy İskelesi önü');
  assert.deepEqual(app.sounds, ['playPttChirp', 'playRogerBeep']);
  await app.window.fire('pointerup');
  assert.equal(app.sounds.length, 2, 'a second release does nothing');

  await app.click('langEnBtn');
  await button.fire('pointerdown');
  assert.equal(recognizers[1].lang, 'en-US');
  await app.window.fire('pointercancel');
  await app.settle();
  assert.equal(app.text('pttHint'), 'Radio chirp played — pick a template or enter an address to broadcast.');
  assert.equal(app.text('pttCountLabel'), '1 transmissions');
});

test('Space works as push-to-talk except while typing', async (t) => {
  const app = await openDemo(t);
  const recording = () => app.$('pttButton').classList.contains('recording');
  const key = (type, init) => app.window.fire(type, { code: 'Space', target: { tagName: 'BODY' }, ...init });
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    const event = await key('keydown', { target: { tagName } });
    assert.ok(!recording() && !event.defaultPrevented, tagName);
  }
  await key('keydown', { code: 'KeyA' });
  await key('keydown', { repeat: true });
  assert.ok(!recording());
  assert.ok((await key('keydown')).defaultPrevented);
  assert.ok(recording());
  await key('keyup', { code: 'KeyA' });
  assert.ok(recording());
  await key('keyup');
  assert.ok(!recording());
  await key('keydown', { code: 'MediaPlayPause' });
  assert.ok(recording());
  await key('keyup', { code: '', key: 'AudioVolumeUp' });
  assert.ok(!recording());
});

test('on a real server the voice recording is sent and the microphone released', async (t) => {
  let stoppedTracks = 0;
  const stream = { getTracks: () => [{ stop: () => stoppedTracks++ }] };
  class MediaRecorder {
    constructor() { this.handlers = {}; this.mimeType = 'audio/webm'; }
    addEventListener(type, fn) { this.handlers[type] = fn; }
    start() {}
    stop() {
      this.handlers.dataavailable({ data: { size: 0 } });
      this.handlers.dataavailable({ data: { size: 3 } });
      this.handlers.stop();
    }
  }
  class Blob { constructor(parts, { type }) { Object.assign(this, { parts, type }); } }
  class FileReader {
    constructor() { this.handlers = {}; }
    addEventListener(type, fn) { this.handlers[type] = fn; }
    readAsDataURL(blob) { this.result = `data:${blob.type};base64,${'QUJD'.repeat(blob.parts.length)}`; this.handlers.loadend(); }
  }
  const { app } = await openLive(t, {
    navigator: { mediaDevices: { getUserMedia: async ({ audio }) => { assert.equal(audio, true); return stream; } } },
    globals: { MediaRecorder, Blob, FileReader },
  });
  await app.$('pttButton').fire('pointerdown');
  await app.settle();
  await app.window.fire('pointerup');
  await app.settle();
  assert.deepEqual(app.requests.find((r) => r.url === '/api/ptt').body,
    { driverId: 'drv-1', transcript: '', audioDataUrl: 'data:audio/webm;base64,QUJD' });
  assert.equal(stoppedTracks, 1);
  const [audio] = app.$('pttFeed').descendants().filter((n) => n.tagName === 'AUDIO');
  assert.equal(audio.getAttribute('src'), 'data:audio/webm;base64,QUJD');
  assert.match(app.text('pttFeed'), /\[Sesli anons\]/);
});

// --- SOS -------------------------------------------------------------------------------------------------------

test('SOS is silent, shows the three nearest colleagues and can be closed', async (t) => {
  const app = await openDemo(t);
  assert.ok(app.hidden('sosBanner'));
  app.$('sosNoteInput').value = ' Yolcu saldırgan ';
  await app.click('sosTriggerBtn');
  assert.deepEqual(app.sounds, [], 'no sound may give the driver away');
  assert.equal(app.$('sosNoteInput').value, '');
  assert.match(app.text('sosFeedback'), /en yakın 3 meslektaşa iletildi/);
  assert.ok(!app.hidden('sosBanner'));
  assert.match(app.text('sosBanner'), /AKTİF SESSİZ SOS — 34 TKS 101 \(Ahmet Kaya\).*Konum: 41\.03690, 28\.98500 • Not: Yolcu saldırgan/);
  assert.equal(app.text('sosBanner').match(/ km\)/g).length, 3);
  assert.equal(app.links(app.$('sosBanner')).length, 2);
  const radar = app.$('stationRadarSvg');
  assert.deepEqual(['radar-sos-ring', 'radar-sos-beam', 'radar-taxi-sos'].map((c) => byClass(radar, c).length), [1, 3, 1]);

  await app.click('sosTriggerBtn');
  assert.match(app.text('sosBanner'), /Not: Sessiz SOS Acil Yardım/);
  assert.equal(byClass(app.$('sosBanner'), 'sos-alert-item').length, 2);
  assert.equal(byClass(app.$('sosBanner'), 'sos-divider').length, 1);
  for (let i = 0; i < 2; i++) await app.click(buttons(app.$('sosBanner'))[0]);
  assert.ok(app.hidden('sosBanner'));
  assert.ok(app.simulator.engine.getState().sosAlerts.every((a) => a.resolvedBy === 'Durak Dispeçeri'));
});

test('on a real server SOS sends the phone position, or none when it is refused', async (t) => {
  let allow = true;
  const geolocation = {
    getCurrentPosition: (ok, fail) => (allow ? ok({ coords: { latitude: 41.01, longitude: 28.97 } }) : fail()),
  };
  const { app } = await openLive(t, { navigator: { geolocation } });
  await app.click('sosTriggerBtn');
  allow = false;
  await app.click('sosTriggerBtn');
  const sent = app.requests.filter((r) => r.url === '/api/sos').map((r) => [r.body.lat, r.body.lng]);
  assert.deepEqual(sent, [[41.01, 28.97], [undefined, undefined]]);
  assert.match(app.text('sosBanner'), /41\.01000, 28\.97000/);
});

// --- Simulator controls ----------------------------------------------------------------------------------------

test('auto-driver button starts and stops the simulation, reset clears it', async (t) => {
  const app = await openDemo(t);
  await app.click('autoSimBtn');
  assert.equal(app.text('autoSimBtn'), 'Oto-Sürücü: AÇIK');
  assert.equal(app.$('autoSimBtn').getAttribute('aria-pressed'), 'true');
  assert.equal(app.text('jobsCountLabel'), '1 iş');
  await app.click('autoSimBtn');
  assert.equal(app.simulator.isAutoSimRunning(), false);
  assert.equal(app.text('autoSimBtn'), 'Oto-Sürücü Simülasyonu');
  await app.click('sosTriggerBtn');
  await app.click('simResetBtn');
  assert.equal(app.text('jobsCountLabel'), '0 iş');
  assert.equal(app.text('sosFeedback'), '');
  assert.ok(app.hidden('sosBanner'));
});
