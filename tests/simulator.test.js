'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BrowserSimulator, createRadioAudio } = require('../public/simulator');

const ROOT_DIR = path.resolve(__dirname, '..');

test('BrowserSimulator seeds 6 virtual taxis across DURAKTAYIM, BOS, DOLU, and MOLA with fair FIFO & nearest GPS', async () => {
  const sim = new BrowserSimulator({ offerTimeoutMs: 250 });
  try {
    const state = await sim.api('/api/state');
    assert.equal(state.drivers.length, 6);

    const statuses = new Set(state.drivers.map((d) => d.status));
    assert.ok(statuses.has('DURAKTAYIM'));
    assert.ok(statuses.has('BOS'));
    assert.ok(statuses.has('DOLU'));
    assert.ok(statuses.has('MOLA'));

    // FIFO queue includes DURAKTAYIM (drv-1, drv-2) then BOS (drv-3, drv-4), excluding DOLU and MOLA
    assert.deepEqual(
      state.fairQueue.map((d) => d.id),
      ['drv-1', 'drv-2', 'drv-3', 'drv-4']
    );

    // Nearest GPS call right next to drv-4 (41.0316, 28.9784) picks drv-4 first
    const { job } = await sim.api('/api/jobs', 'POST', {
      customerText: '41.0315, 28.9783 Şişhane Meydanı',
      selectionMode: 'nearest',
    });
    assert.equal(job.status, 'OFFERED');
    assert.equal(job.offeredDriverId, 'drv-4');

    // If drv-4 switches to MOLADA while holding an offer, call immediately transfers to next nearest
    await sim.api('/api/drivers/drv-4/status', 'POST', { status: 'MOLADA' });
    const afterBreak = await sim.api('/api/state');
    const updatedDriver = afterBreak.drivers.find((d) => d.id === 'drv-4');
    assert.equal(updatedDriver.status, 'MOLA');
    const updatedJob = afterBreak.jobs.find((j) => j.id === job.id);
    assert.equal(updatedJob.status, 'OFFERED');
    assert.notEqual(updatedJob.offeredDriverId, 'drv-4');
    assert.equal(updatedJob.attemptHistory[0].outcome, 'driver_break');
  } finally {
    sim.destroy();
  }
});

test('BrowserSimulator enforces automatic offer timeout handover, rejection, acceptance, and FIFO stand return', async () => {
  const sim = new BrowserSimulator({ offerTimeoutMs: 90 });
  try {
    const { job } = await sim.api('/api/jobs', 'POST', {
      customerText: 'https://maps.google.com/?q=41.0385,28.9862 Taksim Meydanı',
      selectionMode: 'fifo',
    });
    assert.equal(job.status, 'OFFERED');
    assert.equal(job.offeredDriverId, 'drv-1');

    // Wait past 90ms timeout -> automatically transfers to drv-2
    await new Promise((r) => setTimeout(r, 130));
    let snap = await sim.api('/api/state');
    let liveJob = snap.jobs.find((j) => j.id === job.id);
    assert.equal(liveJob.status, 'OFFERED');
    assert.equal(liveJob.offeredDriverId, 'drv-2');
    assert.equal(liveJob.attemptHistory[0].outcome, 'timeout');

    // drv-2 rejects -> transfers immediately to drv-3
    const rejected = await sim.api(`/api/jobs/${job.id}/reject`, 'POST', { driverId: 'drv-2' });
    assert.equal(rejected.job.offeredDriverId, 'drv-3');

    // drv-3 accepts -> becomes DOLU
    const accepted = await sim.api(`/api/jobs/${job.id}/accept`, 'POST', { driverId: 'drv-3' });
    assert.equal(accepted.job.status, 'ACCEPTED');
    assert.equal(accepted.job.assignedDriverId, 'drv-3');

    // drv-3 completes ride and returns to stand (DURAKTAYIM) -> placed at back of stand FIFO
    const completed = await sim.api(`/api/jobs/${job.id}/complete`, 'POST', {
      driverId: 'drv-3',
      nextStatus: 'DURAKTAYIM',
    });
    assert.equal(completed.job.status, 'COMPLETED');

    snap = await sim.api('/api/state');
    const standOrder = snap.fairQueue.filter((d) => d.status === 'DURAKTAYIM').map((d) => d.id);
    assert.deepEqual(standOrder, ['drv-1', 'drv-2', 'drv-3']);
  } finally {
    sim.destroy();
  }
});

test('BrowserSimulator parses Turkish PTT announcements, Yandex ll= links, SOS 3 nearest peers, and auto-sim steps', async () => {
  const sim = new BrowserSimulator({ offerTimeoutMs: 400, autoStepMs: 200 });
  try {
    const ptt1 = await sim.api('/api/ptt', 'POST', {
      driverId: 'drv-1',
      transcript: 'Kadıköy Moda İskelesi önü acil taksi',
    });
    assert.ok(ptt1.message.parsedAddress);
    assert.equal(ptt1.message.parsedAddress.hasNavigableTarget, true);
    assert.ok(ptt1.message.parsedAddress.maps.googleUrl.includes('Moda'));

    const ptt2 = await sim.api('/api/ptt', 'POST', {
      driverId: 'drv-2',
      transcript: 'https://yandex.com.tr/maps/?ll=29.0265,40.9875 Kadıköy Moda Caddesi No 42',
    });
    assert.deepEqual(ptt2.message.parsedAddress.coords, { lat: 40.9875, lng: 29.0265 });

    // Trigger Silent SOS -> alerts 3 nearest colleagues sorted by distance
    const { alert } = await sim.api('/api/sos', 'POST', {
      driverId: 'drv-1',
      note: 'Gece sessiz acil durum',
    });
    assert.equal(alert.status, 'ACTIVE');
    assert.equal(alert.nearestPeers.length, 3);
    assert.ok(alert.nearestPeers[0].distanceKm <= alert.nearestPeers[1].distanceKm);
    assert.ok(alert.nearestPeers[1].distanceKm <= alert.nearestPeers[2].distanceKm);

    const resolved = await sim.api(`/api/sos/${alert.id}/resolve`, 'POST', { resolvedBy: 'Merkez' });
    assert.equal(resolved.alert.status, 'RESOLVED');

    // Auto-driver simulation step moves cruising drivers and generates station activity
    const before = await sim.api('/api/state');
    const bosBefore = before.drivers.find((d) => d.id === 'drv-3');
    sim.stepAutoSim();
    const after = await sim.api('/api/state');
    const bosAfter = after.drivers.find((d) => d.id === 'drv-3');
    assert.ok(bosBefore.lat !== bosAfter.lat || bosBefore.lng !== bosAfter.lng);
    assert.ok(after.jobs.length >= 1);
  } finally {
    sim.destroy();
  }
});

test('Web Audio API PTT Chirp & Roger Beep synthesizer operates cleanly with zero external audio files', () => {
  let oscCount = 0;
  let noiseCount = 0;
  const prevAudioCtx = globalThis.AudioContext;

  class MockAudioContext {
    constructor() {
      this.currentTime = 0;
      this.sampleRate = 8000;
      this.state = 'running';
      this.destination = {};
    }
    createOscillator() {
      oscCount += 1;
      return {
        type: 'sine',
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
    createBuffer(_channels, length) {
      return {
        getChannelData() {
          return new Float32Array(length);
        },
      };
    }
    createBufferSource() {
      noiseCount += 1;
      return {
        buffer: null,
        connect() {},
        start() {},
        stop() {},
      };
    }
    createBiquadFilter() {
      return {
        type: 'bandpass',
        frequency: { setValueAtTime() {} },
        Q: { setValueAtTime() {} },
        connect() {},
      };
    }
  }

  globalThis.AudioContext = MockAudioContext;
  try {
    const audio = createRadioAudio({ muted: false });
    assert.equal(audio.playPttChirp(), true);
    assert.equal(audio.playRogerBeep(), true);
    assert.ok(oscCount >= 5);
    assert.ok(noiseCount >= 2);

    audio.setMuted(true);
    const prevOsc = oscCount;
    assert.equal(audio.playRogerBeep(), false);
    assert.equal(oscCount, prevOsc);
  } finally {
    globalThis.AudioContext = prevAudioCtx;
  }
});

test('Strict CSP, DOM XSS ban (zero innerHTML / inline style= / on*=), and GitHub Pages asset integrity', () => {
  const htmlFiles = ['index.html', 'public/index.html'];
  for (const rel of htmlFiles) {
    const fullPath = path.join(ROOT_DIR, rel);
    assert.ok(fs.existsSync(fullPath), `${rel} must exist`);
    const html = fs.readFileSync(fullPath, 'utf8');

    assert.match(html, /http-equiv="Content-Security-Policy"/i, `${rel} must include CSP meta tag`);
    assert.match(html, /object-src\s+'none'/i, `${rel} CSP must block object-src`);
    assert.match(html, /base-uri\s+'self'/i, `${rel} CSP must lock base-uri`);
    assert.doesNotMatch(html, /unsafe-eval/i, `${rel} CSP must not allow unsafe-eval`);
    assert.doesNotMatch(html, /unsafe-inline/i, `${rel} CSP must not allow unsafe-inline`);
    assert.doesNotMatch(html, /<(?:script|link)\b[^>]*(?:src|href)=["']https?:\/\//i, `${rel} must not load external CDNs`);
    assert.doesNotMatch(html, /\sstyle\s*=/i, `${rel} must not contain inline style= attributes`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${rel} must not contain inline on*= event attributes`);
  }

  // Verify all relative asset links in root index.html resolve on static hosting (GitHub Pages)
  const rootHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const assetRefs = Array.from(rootHtml.matchAll(/\b(?:src|href)="([^"]+)"/g)).map((m) => m[1]);
  assert.ok(assetRefs.length >= 6);
  for (const ref of assetRefs) {
    const resolved = path.resolve(ROOT_DIR, ref);
    assert.ok(fs.existsSync(resolved), `Root index.html asset missing on disk: ${ref}`);
  }

  const codeFiles = [
    'public/app.js',
    'public/simulator.js',
    'public/sw.js',
    'public/icon.svg',
    'src/addressParser.js',
    'src/dispatchEngine.js',
    'src/server.js',
  ];
  const forbiddenPatterns = [
    { re: /\binnerHTML\b/, label: 'innerHTML' },
    { re: /\bouterHTML\b/, label: 'outerHTML' },
    { re: /\binsertAdjacentHTML\b/, label: 'insertAdjacentHTML' },
    { re: /\bdocument\.write\b/, label: 'document.write' },
    { re: /\beval\s*\(/, label: 'eval()' },
    { re: /\bnew\s+Function\b/, label: 'new Function' },
    { re: /\sstyle\s*=/, label: 'inline style=' },
    { re: /\.style\.[a-zA-Z]/, label: '.style mutation' },
    { re: /\.on(?:click|change|submit|input|keydown|keyup|pointerdown|pointerup|open|error|load|loadend|stop|result|dataavailable)\s*=/, label: '.on*= property handler' },
  ];

  for (const rel of codeFiles) {
    const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    for (const rule of forbiddenPatterns) {
      assert.doesNotMatch(src, rule.re, `${rel} must not use ${rule.label}`);
    }
  }

  // Verify localStorage calls in public/app.js are guarded by try/catch helpers
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public/app.js'), 'utf8');
  assert.match(appJs, /try\s*\{\s*const val = window\.localStorage\.getItem/);
  assert.match(appJs, /try\s*\{\s*window\.localStorage\.setItem/);
  const rawStorageRefs = appJs.match(/localStorage\./g) || [];
  assert.equal(rawStorageRefs.length, 2, 'localStorage must only be accessed inside safeStorageGet/safeStorageSet');
});
