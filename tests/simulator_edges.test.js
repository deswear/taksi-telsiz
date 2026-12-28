'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { BrowserSimulator, createRadioAudio, AUTO_CALL_SCENARIOS } = require('../public/simulator');

function startSim(t, options) {
  const sim = new BrowserSimulator({ offerTimeoutMs: 60_000, ...options });
  t.after(() => sim.destroy());
  return sim;
}
const driver = (id, status, extra = {}) => ({ id, plate: id, name: id, status, lat: 41.0369, lng: 28.985, ...extra });

/** Steps the simulation and returns the state after every tick (index 1 = first tick). */
function run(sim, ticks) {
  const states = [null];
  for (let i = 0; i < ticks; i++) states.push(sim.stepAutoSim());
  return states;
}

test('auto simulation follows its schedule: call, answer, finish, pass', (t) => {
  const sim = startSim(t);
  const events = [];
  let tick = 0;
  sim.subscribe((ev) => {
    if (ev.type.startsWith('job_')) events.push([tick, ev.type]);
  });
  for (tick = 1; tick <= 8; tick++) sim.stepAutoSim();
  assert.deepEqual(events, [
    [1, 'job_offered'], // first call
    [2, 'job_offered'], // the first taxi passes, the next one is asked
    [4, 'job_accepted'],
    [7, 'job_offered'], // second call
    [8, 'job_accepted'],
    [8, 'job_completed'], // the first ride ends
  ]);
  const { jobs } = sim.engine.getState();
  assert.deepEqual(jobs.map((j) => [j.customerText, j.customerPhone, j.selectionMode, j.source]),
    [1, 0].map((i) => [AUTO_CALL_SCENARIOS[i].customerText, AUTO_CALL_SCENARIOS[i].customerPhone, AUTO_CALL_SCENARIOS[i].selectionMode, 'simulator']));
  assert.deepEqual(jobs[1].attemptHistory.map((a) => a.outcome), ['auto_pass', 'accepted']);
});

test('finished rides return to the stand on every 8th tick and cruise otherwise', (t) => {
  for (const [startTick, expected] of [[7, 'DURAKTAYIM'], [3, 'BOS']]) {
    const sim = startSim(t, { drivers: [driver('a', 'DURAKTAYIM')] });
    const job = sim.engine.createJob({ customerText: 'Karaköy İskelesi' });
    sim.engine.acceptJob(job.id, 'a');
    sim.tickCount = startTick;
    sim.stepAutoSim();
    assert.equal(sim.engine.getDriver('a').status, expected);
    assert.equal(sim.engine.getState().jobs.find((j) => j.id === job.id).status, 'COMPLETED');
  }
});

test('drivers on break come back on the 7th tick, not earlier', (t) => {
  const states = run(startSim(t), 7);
  assert.equal(states[6].drivers.find((d) => d.id === 'drv-6').status, 'MOLA');
  assert.equal(states[7].drivers.find((d) => d.id === 'drv-6').status, 'BOS');
});

test('radio check-ins come from moving taxis on every 5th tick', (t) => {
  const states = run(startSim(t), 10);
  assert.deepEqual([4, 5, 9, 10].map((i) => states[i].pttLog.length), [0, 1, 1, 2]);
  const [second, first] = states[10].pttLog;
  assert.notEqual(first.transcript, second.transcript);
  const speaker = states[4].drivers.find((d) => d.id === first.driverId);
  assert.ok(['BOS', 'DOLU'].includes(speaker.status));

  const standOnly = run(startSim(t, { drivers: [driver('a', 'DURAKTAYIM')] }), 5);
  assert.equal(standOnly[5].pttLog[0].driverId, 'a', 'falls back to the first taxi');
});

test('only moving taxis move, occupied ones faster', (t) => {
  const sim = startSim(t, { drivers: ['DURAKTAYIM', 'BOS', 'DOLU', 'MOLA'].map((s) => driver(s, s)) });
  const before = sim.engine.getState().drivers;
  const after = sim.stepAutoSim().drivers;
  const moved = Object.fromEntries(before.map((d, i) => [d.id, Math.round(Math.hypot(after[i].lat - d.lat, after[i].lng - d.lng) * 1e4) / 1e4]));
  assert.deepEqual(moved, { DURAKTAYIM: 0, BOS: 0.001, DOLU: 0.0014, MOLA: 0 });
});

test('taxis that strayed turn back to the stand and never leave the map area', (t) => {
  const sim = startSim(t, { drivers: [driver('n', 'BOS', { lat: 41.0505 }), driver('s', 'BOS', { lat: 41.0235 }), driver('e', 'BOS', { lng: 29.0025 }), driver('w', 'BOS', { lng: 28.9685 })] });
  const start = Object.fromEntries(sim.engine.getState().drivers.map((d) => [d.id, d.distanceKm]));
  for (const d of sim.stepAutoSim().drivers) assert.ok(d.distanceKm < start[d.id], d.id);
  for (const state of run(sim, 80).slice(1)) {
    for (const d of state.drivers) assert.ok(d.lat >= 41.023 && d.lat <= 41.051 && d.lng >= 28.968 && d.lng <= 29.003, d.id);
  }
});

test('auto simulation starts once, repeats, stops and survives a reset', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const sim = startSim(t, { autoStepMs: 100 });
  const running = [];
  sim.subscribe((ev) => ev.type === 'autosim_changed' && running.push(ev.payload.running));
  assert.equal(sim.isAutoSimRunning(), false);
  assert.equal(sim.toggleAutoSim(), true);
  assert.equal(sim.startAutoSim(), true);
  assert.equal(sim.tickCount, 1, 'first step runs at once, second start is ignored');
  t.mock.timers.tick(200);
  assert.equal(sim.tickCount, 3);
  assert.equal(sim.reset().jobs.length, 1, 'keeps running after reset');
  assert.equal(sim.isAutoSimRunning(), true);
  assert.equal(sim.toggleAutoSim(), false);
  assert.equal(sim.stopAutoSim(), false);
  t.mock.timers.tick(500);
  assert.equal(sim.tickCount, 1);
  assert.deepEqual(running, [true, false, true, false]);
  assert.equal(sim.reset().jobs.length, 0);
  assert.equal(sim.isAutoSimRunning(), false, 'reset does not start a stopped simulation');
});

test('options fall back to safe defaults', (t) => {
  const sim = startSim(t, { offerTimeoutMs: 'x', autoStepMs: 1 });
  assert.equal(sim.offerTimeoutMs, 10_000);
  assert.equal(sim.autoStepMs, 80);
  assert.equal(startSim(t).autoStepMs, 1600);
});

test('a failing listener does not stop the others, and unsubscribing works', (t) => {
  const sim = startSim(t);
  const seen = [];
  sim.subscribe(() => { throw new Error('ui bug'); });
  const off = sim.subscribe((ev) => seen.push(ev.type));
  sim.engine.setDriverStatus('drv-1', 'MOLA');
  assert.deepEqual(seen, ['driver_updated']);
  off();
  sim.engine.setDriverStatus('drv-1', 'BOS');
  assert.equal(seen.length, 1);
});

test('simulator API answers like the server', async (t) => {
  const sim = startSim(t);
  const { job } = await sim.api('/api/jobs', 'post', { customerText: 'Karaköy İskelesi' });
  await sim.api('/api/sos', 'POST', { driverId: 'drv-2' });
  for (const path of ['/health', '/api/health?x=1']) {
    const health = await sim.api(path);
    assert.deepEqual([health.ok, health.mode, health.drivers, health.activeJobs, health.activeSos], [true, 'serverless-simulator', 6, 1, 1]);
  }
  await sim.api(`/api/jobs/${job.id}/accept`, 'POST', { driverId: 'drv-1' });
  assert.equal((await sim.api('/health')).activeJobs, 1);
  await sim.api(`/api/jobs/${job.id}/complete`, 'POST', { driverId: 'drv-1' });
  assert.equal((await sim.api('/health')).activeJobs, 0);
  const moved = await sim.api('/api/drivers/drv-3/location', 'POST', { lat: 41.04, lng: 28.99 });
  assert.deepEqual([moved.driver.id, moved.driver.lat, moved.driver.lng], ['drv-3', 41.04, 28.99]);
  assert.equal((await sim.api('/api/stats')).stats.completedJobs, 1);
  await sim.api('/api/jobs', 'POST', { customerText: 'Galata Kulesi' });
  const open = (await sim.api('/api/state')).jobs[0];
  assert.equal((await sim.api(`/api/jobs/${open.id}/reject`, 'POST', { driverId: open.offeredDriverId, reason: 'trafik' })).job.attemptHistory[0].outcome, 'trafik');
  const cancelled = await sim.api(`/api/jobs/${open.id}/cancel`, 'POST', { reason: 'vazgeçti' });
  assert.deepEqual([cancelled.ok, cancelled.job.status, cancelled.job.cancelReason], [true, 'CANCELLED', 'vazgeçti']);
});

test('simulator API rejects the wrong method and unknown paths', async (t) => {
  const sim = startSim(t);
  const calls = [
    ['POST', '/health'], ['POST', '/api/state'], ['POST', '/api/stats'], ['GET', '/api/jobs'], ['GET', '/api/ptt'], ['GET', '/api/sos'],
    ['GET', '/api/drivers/drv-1/status'], ['GET', '/api/drivers/drv-1/location'], ['GET', '/api/jobs/x/accept'], ['GET', '/api/jobs/x/reject'],
    ['GET', '/api/jobs/x/complete'], ['GET', '/api/jobs/x/cancel'], ['GET', '/api/sos/x/resolve'], ['GET', '/nope'], ['POST', '/nope'],
  ];
  for (const [method, path] of calls) await assert.rejects(sim.api(path, method, {}), /Bilinmeyen simülatör uç noktası/, `${method} ${path}`);
});

// --- Radio sounds ----------------------------------------------------------------------------------------------

/** AudioContext double that writes down when each tone and noise burst starts and stops. */
function installAudio(t, overrides = {}) {
  const log = { tones: [], noises: [], ramps: [], contexts: 0, resumed: 0 };
  const round = (n) => Math.round(n * 1e4) / 1e4;
  class AudioContext {
    constructor() {
      log.contexts++;
      Object.assign(this, { currentTime: 100, sampleRate: 8000, state: 'running', destination: {} });
      if (overrides.noBuffer) this.createBuffer = undefined;
      Object.assign(this, overrides.props);
    }
    async resume() { log.resumed++; }
    source(list) {
      const entry = {};
      list.push(entry);
      return {
        frequency: { setValueAtTime: (f, at) => Object.assign(entry, { f, at: round(at) }) },
        connect() {},
        start: (at) => { entry.start = round(at); },
        stop: (at) => { entry.stop = round(at); },
      };
    }
    createOscillator() {
      if (overrides.broken) throw new Error('audio device lost');
      return this.source(log.tones);
    }
    createBufferSource() { return this.source(log.noises); }
    createGain() {
      const ramp = [];
      log.ramps.push(ramp);
      const add = (v, at) => ramp.push([v, round(at)]);
      return { gain: { setValueAtTime: add, exponentialRampToValueAtTime: add }, connect() {} };
    }
    createBuffer(_c, length) { return { getChannelData: () => new Float32Array(length) }; }
    createBiquadFilter() {
      return { frequency: { setValueAtTime: (_, at) => { log.filterAt = round(at); } }, Q: { setValueAtTime() {} }, connect() {} };
    }
  }
  const original = globalThis.AudioContext;
  globalThis.AudioContext = AudioContext;
  t.after(() => { globalThis.AudioContext = original; });
  return log;
}

test('radio tones play one after the other, followed by the squelch tail', (t) => {
  const log = installAudio(t);
  assert.equal(createRadioAudio().playRogerBeep(), true);
  assert.deepEqual(log.tones, [
    { f: 1560, at: 100, start: 100, stop: 100.053 },
    { f: 1975, at: 100.066, start: 100.066, stop: 100.139 },
  ]);
  assert.deepEqual(log.noises, [{ start: 100.142, stop: 100.185 }]);
  assert.equal(log.filterAt, 100.142);
  assert.deepEqual(log.ramps, [
    [[0.0001, 100], [0.07, 100.006], [0.07, 100.038], [0.0001, 100.048]],
    [[0.0001, 100.066], [0.075, 100.072], [0.075, 100.124], [0.0001, 100.134]],
    [[0.028, 100.142], [0.0001, 100.18]],
  ]);
});

test('offer chime has no squelch tail and one audio context is reused', (t) => {
  const log = installAudio(t);
  const audio = createRadioAudio();
  assert.equal(audio.playOfferChime(), true);
  assert.equal(log.noises.length, 0);
  audio.playPttChirp();
  assert.equal(log.tones.length, 5);
  assert.equal(log.contexts, 1);
  assert.equal(log.resumed, 0);
});

test('sound resumes a suspended context and tolerates missing or broken audio', (t) => {
  const suspended = installAudio(t, { props: { state: 'suspended' } });
  assert.equal(createRadioAudio().playPttChirp(), true);
  assert.equal(suspended.resumed, 1);
  const noBuffer = installAudio(t, { noBuffer: true });
  assert.equal(createRadioAudio().playPttChirp(), true);
  assert.equal(noBuffer.noises.length, 0);
  installAudio(t, { broken: true });
  assert.equal(createRadioAudio().playPttChirp(), false);
  globalThis.AudioContext = undefined;
  assert.equal(createRadioAudio().playPttChirp(), false);
});

test('mute switch', () => {
  const audio = createRadioAudio({ muted: true });
  assert.deepEqual([audio.isMuted(), audio.toggleMuted(), audio.isMuted(), audio.setMuted(1)], [true, false, false, true]);
});
