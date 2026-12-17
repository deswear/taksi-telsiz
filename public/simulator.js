(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../src/dispatchEngine'));
  } else {
    root.TaksiSimulator = factory(root.TaksiDispatchEngine);
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (dispatchMod) {
  'use strict';

  const { DispatchEngine, DRIVER_STATUSES, createSimulatorDrivers } = dispatchMod;

  const AUTO_CALL_SCENARIOS = Object.freeze([
    {
      customerText: 'https://maps.google.com/?q=41.0385,28.9862 Taksim Meydanı AKM önü',
      customerPhone: '0532 410 11 22',
      selectionMode: 'fifo',
    },
    {
      customerText: 'Beşiktaş Barbaros Bulvarı No 18 yolcu bekliyor',
      customerPhone: '0533 618 44 90',
      selectionMode: 'nearest',
    },
    {
      customerText: 'https://yandex.com.tr/maps/?ll=28.9946,41.0468 Nişantaşı Teşvikiye Caddesi No 32',
      customerPhone: '0542 309 77 15',
      selectionMode: 'nearest',
    },
    {
      customerText: 'Karaköy İskelesi önü acil taksi 41.0226, 28.9768',
      customerPhone: '0535 882 19 04',
      selectionMode: 'fifo',
    },
    {
      customerText: 'Cihangir Mahallesi Sıraselviler Caddesi No 54',
      customerPhone: '0530 771 60 83',
      selectionMode: 'fifo',
    },
  ]);

  const AUTO_PTT_TEMPLATES = Object.freeze([
    'Karaköy İskelesi yönü trafik açık, boş dönüyorum merkez.',
    'Taksim İlk Yardım Hastanesi acil girişi önünde müşteri bıraktım.',
    'Beşiktaş Meydanı yoğun, Barbaros Bulvarı üstünden durağa geçiyorum.',
    'Galataport girişi yolcu alındı, Havalimanı istikameti dolu.',
  ]);

  class BrowserSimulator {
    constructor(options = {}) {
      this.offerTimeoutMs = Number.isFinite(options.offerTimeoutMs) ? options.offerTimeoutMs : 10_000;
      this.autoStepMs = Number.isFinite(options.autoStepMs) ? Math.max(80, options.autoStepMs) : 1600;
      this.seedDriversFactory =
        typeof options.driversFactory === 'function' ? options.driversFactory : createSimulatorDrivers;

      this.listeners = new Set();
      this.autoTimer = null;
      this.tickCount = 0;
      this.scenarioIdx = 0;
      this.pttIdx = 0;
      this.headings = new Map();

      this._initEngine(options.drivers);
    }

    _initEngine(customDrivers) {
      if (this.engine) {
        this.engine.destroy();
      }
      const drivers = Array.isArray(customDrivers) ? customDrivers : this.seedDriversFactory();
      this.engine = new DispatchEngine({
        drivers,
        offerTimeoutMs: this.offerTimeoutMs,
      });

      drivers.forEach((d, idx) => {
        this.headings.set(d.id, (idx * Math.PI) / 3 + 0.35);
      });

      this.engine.subscribe((ev) => {
        this._notify(ev);
      });
    }

    _notify(event) {
      for (const fn of this.listeners) {
        try {
          fn(event);
        } catch (_) {
          // Keep simulator resilient if a UI subscriber throws
        }
      }
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    reset() {
      const wasRunning = this.isAutoSimRunning();
      this.stopAutoSim();
      this.tickCount = 0;
      this._initEngine();
      this._notify({ type: 'snapshot', payload: this.engine.getState(), ts: Date.now() });
      if (wasRunning) {
        this.startAutoSim();
      }
      return this.engine.getState();
    }

    destroy() {
      this.stopAutoSim();
      if (this.engine) {
        this.engine.destroy();
      }
      this.listeners.clear();
    }

    isAutoSimRunning() {
      return this.autoTimer !== null;
    }

    startAutoSim() {
      if (this.autoTimer !== null) return true;
      this.stepAutoSim();
      this.autoTimer = setInterval(() => {
        this.stepAutoSim();
      }, this.autoStepMs);
      if (this.autoTimer && typeof this.autoTimer.unref === 'function') {
        this.autoTimer.unref();
      }
      this._notify({ type: 'autosim_changed', payload: { running: true }, ts: Date.now() });
      return true;
    }

    stopAutoSim() {
      if (this.autoTimer !== null) {
        clearInterval(this.autoTimer);
        this.autoTimer = null;
        this._notify({ type: 'autosim_changed', payload: { running: false }, ts: Date.now() });
      }
      return false;
    }

    toggleAutoSim() {
      if (this.isAutoSimRunning()) {
        return this.stopAutoSim();
      }
      return this.startAutoSim();
    }

    stepAutoSim() {
      this.tickCount += 1;
      const snap = this.engine.getState();
      const station = snap.station;

      // 1. Move cruising (BOS) and occupied (DOLU) taxis on radar
      for (const d of snap.drivers) {
        if (d.status === DRIVER_STATUSES.BOS || d.status === DRIVER_STATUSES.DOLU) {
          let angle = this.headings.get(d.id) || 0.5;
          const distFromStation = Math.hypot(d.lat - station.lat, d.lng - station.lng);
          if (distFromStation > 0.013) {
            angle = Math.atan2(station.lat - d.lat, station.lng - d.lng);
          } else {
            angle += ((this.tickCount % 3) - 1) * 0.28;
          }
          this.headings.set(d.id, angle);
          const speed = d.status === DRIVER_STATUSES.DOLU ? 0.0014 : 0.001;
          const nextLat = Math.max(41.023, Math.min(41.051, d.lat + Math.sin(angle) * speed));
          const nextLng = Math.max(28.968, Math.min(29.003, d.lng + Math.cos(angle) * speed));
          this.engine.updateDriverLocation(d.id, nextLat, nextLng);
        }
      }

      // 2. Handle active offered jobs or dispatch new simulated calls
      const offeredJobs = snap.jobs.filter((j) => j.status === 'OFFERED');
      const acceptedJobs = snap.jobs.filter((j) => j.status === 'ACCEPTED');

      if (offeredJobs.length > 0 && this.tickCount % 2 === 0) {
        const currentOffer = offeredJobs[0];
        if (currentOffer.offeredDriverId) {
          // Every 3rd scenario, first candidate passes to demonstrate instant handover
          if (currentOffer.attemptHistory.length === 1 && this.scenarioIdx % 3 === 1) {
            try {
              this.engine.rejectJob(currentOffer.id, currentOffer.offeredDriverId, 'auto_pass');
            } catch (_) {}
          } else {
            try {
              this.engine.acceptJob(currentOffer.id, currentOffer.offeredDriverId);
            } catch (_) {}
          }
        }
      } else if (offeredJobs.length === 0 && this.tickCount % 3 === 1) {
        const scenario = AUTO_CALL_SCENARIOS[this.scenarioIdx % AUTO_CALL_SCENARIOS.length];
        this.scenarioIdx += 1;
        try {
          this.engine.createJob({
            customerText: scenario.customerText,
            customerPhone: scenario.customerPhone,
            selectionMode: scenario.selectionMode,
            source: 'simulator',
          });
        } catch (_) {}
      }

      // 3. Periodically complete an accepted ride so drivers rejoin FIFO stand queue or cruise BOS
      if (acceptedJobs.length > 0 && this.tickCount % 4 === 0) {
        const finishing = acceptedJobs[acceptedJobs.length - 1];
        if (finishing && finishing.assignedDriverId) {
          const returnToStand = this.tickCount % 8 === 0 ? DRIVER_STATUSES.DURAKTAYIM : DRIVER_STATUSES.BOS;
          try {
            this.engine.completeJob(finishing.id, finishing.assignedDriverId, returnToStand);
          } catch (_) {}
        }
      }

      // 4. Rotate break (MOLA) status occasionally so fleet stays balanced
      if (this.tickCount % 7 === 0) {
        const onBreak = snap.drivers.find((d) => d.status === DRIVER_STATUSES.MOLA);
        if (onBreak) {
          try {
            this.engine.setDriverStatus(onBreak.id, DRIVER_STATUSES.BOS);
          } catch (_) {}
        }
      }

      // 5. Periodic realistic PTT radio check-in
      if (this.tickCount % 5 === 0) {
        const bosOrDolu = snap.drivers.filter(
          (d) => d.status === DRIVER_STATUSES.BOS || d.status === DRIVER_STATUSES.DOLU
        );
        const speaker = bosOrDolu[this.pttIdx % Math.max(1, bosOrDolu.length)] || snap.drivers[0];
        if (speaker) {
          const msg = AUTO_PTT_TEMPLATES[this.pttIdx % AUTO_PTT_TEMPLATES.length];
          this.pttIdx += 1;
          try {
            this.engine.postPtt({
              driverId: speaker.id,
              transcript: msg,
            });
          } catch (_) {}
        }
      }

      return this.engine.getState();
    }

    async api(rawUrl, method = 'GET', body = null) {
      const cleanMethod = String(method || 'GET').toUpperCase();
      const pathname = decodeURIComponent(String(rawUrl || '/').split('?')[0]);
      const payload = body && typeof body === 'object' ? body : {};

      if (cleanMethod === 'GET' && (pathname === '/health' || pathname === '/api/health')) {
        const snap = this.engine.getState();
        return {
          ok: true,
          mode: 'serverless-simulator',
          uiLocales: ['tr', 'en'],
          serverTime: snap.serverTime,
          drivers: snap.drivers.length,
          activeJobs: snap.jobs.filter((j) => j.status === 'OFFERED' || j.status === 'ACCEPTED').length,
          activeSos: snap.activeSosCount,
        };
      }

      if (cleanMethod === 'GET' && pathname === '/api/state') {
        return this.engine.getState();
      }

      if (cleanMethod === 'GET' && pathname === '/api/stats') {
        return { ok: true, stats: this.engine.getStats() };
      }

      const driverStatusMatch = pathname.match(/^\/api\/drivers\/([^/]+)\/status$/);
      if (cleanMethod === 'POST' && driverStatusMatch) {
        return { driver: this.engine.setDriverStatus(driverStatusMatch[1], payload.status) };
      }

      const driverLocMatch = pathname.match(/^\/api\/drivers\/([^/]+)\/location$/);
      if (cleanMethod === 'POST' && driverLocMatch) {
        return { driver: this.engine.updateDriverLocation(driverLocMatch[1], payload.lat, payload.lng) };
      }

      if (cleanMethod === 'POST' && pathname === '/api/jobs') {
        return { job: this.engine.createJob(payload) };
      }

      const acceptMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/accept$/);
      if (cleanMethod === 'POST' && acceptMatch) {
        return { job: this.engine.acceptJob(acceptMatch[1], payload.driverId) };
      }

      const rejectMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/reject$/);
      if (cleanMethod === 'POST' && rejectMatch) {
        return { job: this.engine.rejectJob(rejectMatch[1], payload.driverId, payload.reason || 'rejected') };
      }

      const completeMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/complete$/);
      if (cleanMethod === 'POST' && completeMatch) {
        return { job: this.engine.completeJob(completeMatch[1], payload.driverId, payload.nextStatus) };
      }

      const cancelMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/cancel$/);
      if (cleanMethod === 'POST' && cancelMatch) {
        return { ok: true, job: this.engine.cancelJob(cancelMatch[1], payload.reason), snapshot: this.engine.getState() };
      }

      if (cleanMethod === 'POST' && pathname === '/api/ptt') {
        return { message: this.engine.postPtt(payload) };
      }

      if (cleanMethod === 'POST' && pathname === '/api/sos') {
        return { alert: this.engine.triggerSos(payload) };
      }

      const sosResolveMatch = pathname.match(/^\/api\/sos\/([^/]+)\/resolve$/);
      if (cleanMethod === 'POST' && sosResolveMatch) {
        return { alert: this.engine.resolveSos(sosResolveMatch[1], payload.resolvedBy) };
      }

      throw new Error(`Bilinmeyen simülatör uç noktası: ${cleanMethod} ${pathname}`);
    }
  }

  /**
   * Zero-dependency Web Audio API synthesizer for authentic taxi radio
   * PTT Key-Down Chirp, Squelch Tail & Roger Beep.
   */
  function createRadioAudio(options = {}) {
    let ctx = null;
    let muted = Boolean(options.muted);

    function ensureContext() {
      if (muted) return null;
      if (typeof globalThis === 'undefined') return null;
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        if (!ctx) {
          ctx = new AudioCtx();
        }
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          ctx.resume().catch(() => {});
        }
        return ctx;
      } catch (_) {
        return null;
      }
    }

    function playToneSequence(notes, squelchTailMs = 0) {
      const audioCtx = ensureContext();
      if (!audioCtx) return false;
      try {
        const now = audioCtx.currentTime;
        let offset = 0;

        for (const note of notes) {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = note.type || 'sine';
          osc.frequency.setValueAtTime(note.freq, now + offset);

          const dur = note.durationMs / 1000;
          const vol = note.gain || 0.07;
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(vol, now + offset + 0.006);
          gain.gain.setValueAtTime(vol, now + offset + Math.max(0.008, dur - 0.01));
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);

          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + dur + 0.005);

          offset += dur + ((note.gapMs || 0) / 1000);
        }

        if (squelchTailMs > 0 && typeof audioCtx.createBuffer === 'function') {
          const tailDur = squelchTailMs / 1000;
          const sampleCount = Math.max(64, Math.floor(audioCtx.sampleRate * tailDur));
          const buffer = audioCtx.createBuffer(1, sampleCount, audioCtx.sampleRate);
          const channel = buffer.getChannelData(0);
          for (let i = 0; i < sampleCount; i++) {
            channel[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
          }

          const noise = audioCtx.createBufferSource();
          noise.buffer = buffer;

          const bandpass = audioCtx.createBiquadFilter();
          bandpass.type = 'bandpass';
          bandpass.frequency.setValueAtTime(1450, now + offset);
          bandpass.Q.setValueAtTime(1.8, now + offset);

          const noiseGain = audioCtx.createGain();
          noiseGain.gain.setValueAtTime(0.028, now + offset);
          noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + offset + tailDur);

          noise.connect(bandpass);
          bandpass.connect(noiseGain);
          noiseGain.connect(audioCtx.destination);
          noise.start(now + offset);
          noise.stop(now + offset + tailDur + 0.005);
        }

        return true;
      } catch (_) {
        return false;
      }
    }

    return {
      isMuted() {
        return muted;
      },
      setMuted(nextMuted) {
        muted = Boolean(nextMuted);
        return muted;
      },
      toggleMuted() {
        muted = !muted;
        return muted;
      },
      // Trunked-radio PTT Talk Permit Chirp (3 short ascending pips)
      playPttChirp() {
        return playToneSequence([
          { freq: 1568, durationMs: 26, gapMs: 12, type: 'triangle', gain: 0.065 },
          { freq: 1760, durationMs: 26, gapMs: 12, type: 'triangle', gain: 0.065 },
          { freq: 2093, durationMs: 42, gapMs: 0, type: 'triangle', gain: 0.075 },
        ], 18);
      },
      // Classic Taxi Radio Roger Beep + Squelch Tail
      playRogerBeep() {
        return playToneSequence([
          { freq: 1560, durationMs: 48, gapMs: 18, type: 'sine', gain: 0.07 },
          { freq: 1975, durationMs: 68, gapMs: 8, type: 'sine', gain: 0.075 },
        ], 38);
      },
      // Soft dispatch offer chime
      playOfferChime() {
        return playToneSequence([
          { freq: 880, durationMs: 70, gapMs: 25, type: 'sine', gain: 0.055 },
          { freq: 1174.66, durationMs: 95, gapMs: 0, type: 'sine', gain: 0.06 },
        ], 0);
      },
    };
  }

  return {
    BrowserSimulator,
    createRadioAudio,
    AUTO_CALL_SCENARIOS,
    AUTO_PTT_TEMPLATES,
  };
}));
