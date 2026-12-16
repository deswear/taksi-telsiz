(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./addressParser'), require('crypto'));
  } else {
    root.TaksiDispatchEngine = factory(root.TaksiAddressParser, null);
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (addressParser, nodeCrypto) {
  'use strict';

  const { parseAddressInput, isValidLatLng, formatNavigationUrls } = addressParser;

  const DRIVER_STATUSES = Object.freeze({
    DURAKTAYIM: 'DURAKTAYIM',
    BOS: 'BOS',
    DOLU: 'DOLU',
    MOLA: 'MOLA',
  });

  const JOB_STATUSES = Object.freeze({
    CANCELLED: 'CANCELLED',
  });

  const DEFAULT_STATION = Object.freeze({
    name: 'Taksim Merkez Taksi Durağı',
    lat: 41.0369,
    lng: 28.9850,
  });

  function randomShortId() {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID().slice(0, 8);
    }
    if (nodeCrypto && typeof nodeCrypto.randomUUID === 'function') {
      return nodeCrypto.randomUUID().slice(0, 8);
    }
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(4);
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return Math.random().toString(16).slice(2, 10).padEnd(8, '0');
  }

  function normalizeDriverStatus(rawStatus) {
    const upper = String(rawStatus || '').trim().toUpperCase();
    if (upper === 'MOLADA') return DRIVER_STATUSES.MOLA;
    if (upper === 'BOŞ') return DRIVER_STATUSES.BOS;
    return DRIVER_STATUSES[upper] || null;
  }

  function createDefaultDrivers() {
    return [
      { id: 'drv-1', plate: '34 TKS 101', name: 'Ahmet Kaya', status: 'DURAKTAYIM', lat: 41.0369, lng: 28.9850, queueSeq: 1 },
      { id: 'drv-2', plate: '34 TKS 102', name: 'Mehmet Demir', status: 'DURAKTAYIM', lat: 41.0371, lng: 28.9853, queueSeq: 2 },
      { id: 'drv-3', plate: '34 TKS 103', name: 'Hasan Yılmaz', status: 'DURAKTAYIM', lat: 41.0367, lng: 28.9847, queueSeq: 3 },
      { id: 'drv-4', plate: '34 TKS 104', name: 'Ali Şahin', status: 'BOS', lat: 41.0422, lng: 28.9875, queueSeq: 4 },
      { id: 'drv-5', plate: '34 TKS 105', name: 'Mustafa Çelik', status: 'BOS', lat: 41.0285, lng: 28.9742, queueSeq: 5 },
      { id: 'drv-6', plate: '34 TKS 106', name: 'Osman Aydın', status: 'DOLU', lat: 41.0481, lng: 29.0012, queueSeq: null },
      { id: 'drv-7', plate: '34 TKS 107', name: 'İbrahim Öztürk', status: 'BOS', lat: 41.0330, lng: 28.9920, queueSeq: 6 },
      { id: 'drv-8', plate: '34 TKS 108', name: 'Emre Arslan', status: 'DOLU', lat: 41.0211, lng: 28.9690, queueSeq: null },
    ];
  }

  function createSimulatorDrivers() {
    return [
      { id: 'drv-1', plate: '34 TKS 101', name: 'Ahmet Kaya', status: 'DURAKTAYIM', lat: 41.0369, lng: 28.9850, queueSeq: 1 },
      { id: 'drv-2', plate: '34 TKS 102', name: 'Mehmet Demir', status: 'DURAKTAYIM', lat: 41.0372, lng: 28.9855, queueSeq: 2 },
      { id: 'drv-3', plate: '34 TKS 103', name: 'Hasan Yılmaz', status: 'BOS', lat: 41.0418, lng: 28.9892, queueSeq: 3 },
      { id: 'drv-4', plate: '34 TKS 104', name: 'Ali Şahin', status: 'BOS', lat: 41.0316, lng: 28.9784, queueSeq: 4 },
      { id: 'drv-5', plate: '34 TKS 105', name: 'Osman Aydın', status: 'DOLU', lat: 41.0442, lng: 28.9958, queueSeq: null },
      { id: 'drv-6', plate: '34 TKS 106', name: 'Emre Arslan', status: 'MOLA', lat: 41.0334, lng: 28.9924, queueSeq: null },
    ];
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 100) / 100;
  }

  class DispatchEngine {
    constructor(options = {}) {
      this.station = options.station ? { ...options.station } : { ...DEFAULT_STATION };
      this.offerTimeoutMs = Number.isFinite(options.offerTimeoutMs) ? Math.max(20, options.offerTimeoutMs) : 10_000;
      this.nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
      this.listeners = new Set();
      this.timers = new Map();

      this._nextQueueSeq = 1;
      this.drivers = new Map();

      const seed = Array.isArray(options.drivers) ? options.drivers : createDefaultDrivers();
      for (const d of seed) {
        const normalizedStatus = normalizeDriverStatus(d.status) || DRIVER_STATUSES.BOS;
        const isUnavailable = normalizedStatus === DRIVER_STATUSES.DOLU || normalizedStatus === DRIVER_STATUSES.MOLA;
        const seq = Number.isFinite(d.queueSeq) ? d.queueSeq : null;
        if (seq && seq >= this._nextQueueSeq) this._nextQueueSeq = seq + 1;
        this.drivers.set(d.id, {
          id: String(d.id),
          plate: String(d.plate || d.id),
          name: String(d.name || d.id),
          status: normalizedStatus,
          lat: Number.isFinite(d.lat) ? d.lat : this.station.lat,
          lng: Number.isFinite(d.lng) ? d.lng : this.station.lng,
          queueSeq: isUnavailable ? null : (seq || this._nextQueueSeq++),
          activeJobId: null,
          completedTrips: Number.isFinite(d.completedTrips) ? Math.max(0, d.completedTrips) : 0,
          updatedAt: this.nowFn(),
        });
      }

      this.jobs = new Map();
      this.jobOrder = [];
      this.pttLog = [];
      this.sosAlerts = [];
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit(type, payload) {
      const event = { type, payload, ts: this.nowFn() };
      for (const fn of this.listeners) {
        try {
          fn(event);
        } catch (_) {
          // Ignore subscriber errors so dispatch state remains consistent
        }
      }
    }

    destroy() {
      for (const t of this.timers.values()) {
        clearTimeout(t);
      }
      this.timers.clear();
      this.listeners.clear();
    }

    _clearJobTimer(jobId) {
      const t = this.timers.get(jobId);
      if (t) {
        clearTimeout(t);
        this.timers.delete(jobId);
      }
    }

    getDriver(driverId) {
      const d = this.drivers.get(driverId);
      if (!d) return null;
      return { ...d };
    }

    getDrivers(pickupCoords = null) {
      const ref = pickupCoords && isValidLatLng(pickupCoords.lat, pickupCoords.lng)
        ? pickupCoords
        : { lat: this.station.lat, lng: this.station.lng };

      return Array.from(this.drivers.values()).map((d) => ({
        ...d,
        distanceKm: haversineKm(d.lat, d.lng, ref.lat, ref.lng),
      }));
    }

    /**
     * Fair station queue:
     * - 'fifo' (default): DURAKTAYIM drivers ordered by queueSeq (FIFO), followed by BOS drivers ordered by distance (then queueSeq).
     * - 'nearest': Any available (DURAKTAYIM or BOS) ordered strictly by distance to pickup, tie-broken by queueSeq.
     */
    getCandidateDrivers(pickupCoords = null, selectionMode = 'fifo') {
      const available = this.getDrivers(pickupCoords).filter(
        (d) => d.status === DRIVER_STATUSES.DURAKTAYIM || d.status === DRIVER_STATUSES.BOS
      );

      if (selectionMode === 'nearest') {
        return available.sort((a, b) => {
          if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
          return (a.queueSeq || Number.MAX_SAFE_INTEGER) - (b.queueSeq || Number.MAX_SAFE_INTEGER);
        });
      }

      return available.sort((a, b) => {
        const aAtStand = a.status === DRIVER_STATUSES.DURAKTAYIM ? 0 : 1;
        const bAtStand = b.status === DRIVER_STATUSES.DURAKTAYIM ? 0 : 1;
        if (aAtStand !== bAtStand) return aAtStand - bAtStand;

        if (aAtStand === 0) {
          return (a.queueSeq || Number.MAX_SAFE_INTEGER) - (b.queueSeq || Number.MAX_SAFE_INTEGER);
        }
        if (pickupCoords && a.distanceKm !== b.distanceKm) {
          return a.distanceKm - b.distanceKm;
        }
        return (a.queueSeq || Number.MAX_SAFE_INTEGER) - (b.queueSeq || Number.MAX_SAFE_INTEGER);
      });
    }

    updateDriverLocation(driverId, lat, lng) {
      const driver = this.drivers.get(driverId);
      if (!driver) {
        throw new Error(`Şoför bulunamadı: ${driverId}`);
      }
      const nLat = Number(lat);
      const nLng = Number(lng);
      if (!isValidLatLng(nLat, nLng)) {
        throw new Error('Geçersiz GPS koordinatı');
      }
      driver.lat = Math.round(nLat * 1e6) / 1e6;
      driver.lng = Math.round(nLng * 1e6) / 1e6;
      driver.updatedAt = this.nowFn();
      const snap = { ...driver };
      this.emit('driver_updated', snap);
      return snap;
    }

    setDriverStatus(driverId, nextStatus) {
      const driver = this.drivers.get(driverId);
      if (!driver) {
        throw new Error(`Şoför bulunamadı: ${driverId}`);
      }
      const normalized = normalizeDriverStatus(nextStatus);
      if (!normalized) {
        throw new Error(`Geçersiz durum: ${nextStatus}`);
      }

      const prevStatus = driver.status;
      driver.status = normalized;
      driver.updatedAt = this.nowFn();

      if (normalized === DRIVER_STATUSES.DOLU || normalized === DRIVER_STATUSES.MOLA) {
        driver.queueSeq = null;
        const reason = normalized === DRIVER_STATUSES.MOLA ? 'driver_break' : 'driver_busy';
        for (const job of this.jobs.values()) {
          if (job.status === 'OFFERED' && job.offeredDriverId === driverId) {
            this._advanceJobOffer(job.id, driverId, reason);
          }
        }
      } else if (normalized === DRIVER_STATUSES.DURAKTAYIM) {
        if (prevStatus !== DRIVER_STATUSES.DURAKTAYIM) {
          driver.queueSeq = this._nextQueueSeq++;
          driver.lat = Math.round((this.station.lat + ((driver.queueSeq % 5) - 2) * 0.00025) * 1e6) / 1e6;
          driver.lng = Math.round((this.station.lng + ((driver.queueSeq % 5) - 2) * 0.0003) * 1e6) / 1e6;
        }
      } else if (normalized === DRIVER_STATUSES.BOS) {
        if (!driver.queueSeq) {
          driver.queueSeq = this._nextQueueSeq++;
        }
      }

      const snap = { ...driver };
      this.emit('driver_updated', snap);
      return snap;
    }

    createJob(input = {}) {
      const customerText = String(input.customerText || '').trim();
      if (!customerText) {
        throw new Error('Müşteri adresi veya konumu zorunlu');
      }

      const parsed = parseAddressInput(customerText);
      const pickupCoords = parsed.coords || { lat: this.station.lat, lng: this.station.lng };
      const selectionMode = input.selectionMode === 'nearest' ? 'nearest' : 'fifo';
      const offerTimeoutMs = Number.isFinite(input.offerTimeoutMs)
        ? Math.max(20, Number(input.offerTimeoutMs))
        : this.offerTimeoutMs;

      const candidates = this.getCandidateDrivers(pickupCoords, selectionMode);
      const id = 'job-' + randomShortId();
      const createdAt = this.nowFn();

      const job = {
        id,
        customerPhone: String(input.customerPhone || '').trim().slice(0, 32),
        source: String(input.source || 'whatsapp').trim().slice(0, 32),
        selectionMode,
        offerTimeoutMs,
        customerText,
        parsedAddress: parsed,
        pickupCoords,
        candidateDriverIds: candidates.map((c) => c.id),
        candidateIndex: 0,
        declinedDriverIds: [],
        attemptHistory: [],
        offeredDriverId: null,
        assignedDriverId: null,
        offerExpiresAt: null,
        status: 'NO_DRIVER',
        createdAt,
        updatedAt: createdAt,
      };

      this.jobs.set(id, job);
      this.jobOrder.unshift(id);
      if (this.jobOrder.length > 40) {
        const oldestId = this.jobOrder.pop();
        if (oldestId) {
          this._clearJobTimer(oldestId);
          this.jobs.delete(oldestId);
        }
      }

      if (candidates.length > 0) {
        this._offerToIndex(job, 0);
      } else {
        this.emit('job_updated', this._snapshotJob(job));
      }

      return this._snapshotJob(job);
    }

    _offerToIndex(job, startIdx) {
      this._clearJobTimer(job.id);

      for (let i = startIdx; i < job.candidateDriverIds.length; i++) {
        const candId = job.candidateDriverIds[i];
        const drv = this.drivers.get(candId);
        if (
          drv &&
          (drv.status === DRIVER_STATUSES.DURAKTAYIM || drv.status === DRIVER_STATUSES.BOS) &&
          !job.declinedDriverIds.includes(candId)
        ) {
          const now = this.nowFn();
          job.candidateIndex = i;
          job.offeredDriverId = candId;
          job.status = 'OFFERED';
          job.offerExpiresAt = now + job.offerTimeoutMs;
          job.updatedAt = now;
          job.attemptHistory.push({ driverId: candId, driverPlate: drv.plate, offeredAt: now, outcome: 'pending' });

          const timer = setTimeout(() => {
            this._handleOfferTimeout(job.id, candId);
          }, job.offerTimeoutMs);
          if (timer && typeof timer.unref === 'function') timer.unref();
          this.timers.set(job.id, timer);

          const snap = this._snapshotJob(job);
          this.emit('job_offered', snap);
          return snap;
        }
      }

      job.offeredDriverId = null;
      job.offerExpiresAt = null;
      job.status = 'UNASSIGNED';
      job.updatedAt = this.nowFn();
      const snap = this._snapshotJob(job);
      this.emit('job_unassigned', snap);
      return snap;
    }

    _handleOfferTimeout(jobId, driverId) {
      const job = this.jobs.get(jobId);
      if (!job || job.status !== 'OFFERED' || job.offeredDriverId !== driverId) return;
      this._advanceJobOffer(jobId, driverId, 'timeout');
    }

    _advanceJobOffer(jobId, driverId, reason) {
      const job = this.jobs.get(jobId);
      if (!job || job.status !== 'OFFERED' || job.offeredDriverId !== driverId) {
        throw new Error('Aktif iş teklifi bulunamadı');
      }
      this._clearJobTimer(jobId);
      if (!job.declinedDriverIds.includes(driverId)) {
        job.declinedDriverIds.push(driverId);
      }
      const lastAttempt = [...job.attemptHistory].reverse().find((a) => a.driverId === driverId && a.outcome === 'pending');
      if (lastAttempt) {
        lastAttempt.outcome = reason;
        lastAttempt.closedAt = this.nowFn();
      }
      return this._offerToIndex(job, job.candidateIndex + 1);
    }

    acceptJob(jobId, driverId) {
      const job = this.jobs.get(jobId);
      if (!job) throw new Error('İş bulunamadı');
      if (job.status !== 'OFFERED' || job.offeredDriverId !== driverId) {
        throw new Error('Bu iş teklifi artık size atanmış değil');
      }
      const driver = this.drivers.get(driverId);
      if (!driver) throw new Error('Şoför bulunamadı');

      this._clearJobTimer(jobId);
      const now = this.nowFn();
      job.status = 'ACCEPTED';
      job.assignedDriverId = driverId;
      job.offeredDriverId = null;
      job.offerExpiresAt = null;
      job.updatedAt = now;

      const lastAttempt = [...job.attemptHistory].reverse().find((a) => a.driverId === driverId && a.outcome === 'pending');
      if (lastAttempt) {
        lastAttempt.outcome = 'accepted';
        lastAttempt.closedAt = now;
      }

      driver.status = DRIVER_STATUSES.DOLU;
      driver.queueSeq = null;
      driver.activeJobId = jobId;
      driver.updatedAt = now;

      this.emit('driver_updated', { ...driver });
      const snap = this._snapshotJob(job);
      this.emit('job_accepted', snap);
      return snap;
    }

    rejectJob(jobId, driverId, reason = 'rejected') {
      const job = this.jobs.get(jobId);
      if (!job) throw new Error('İş bulunamadı');
      if (job.status !== 'OFFERED' || job.offeredDriverId !== driverId) {
        throw new Error('Reddedilecek aktif iş teklifi yok');
      }
      return this._advanceJobOffer(jobId, driverId, reason);
    }

    completeJob(jobId, driverId, nextStatus = DRIVER_STATUSES.BOS) {
      const job = this.jobs.get(jobId);
      if (!job) throw new Error('İş bulunamadı');
      if (job.status !== 'ACCEPTED' || job.assignedDriverId !== driverId) {
        throw new Error('Tamamlanacak aktif iş yok');
      }
      const driver = this.drivers.get(driverId);
      if (!driver) throw new Error('Şoför bulunamadı');

      const now = this.nowFn();
      job.status = 'COMPLETED';
      job.updatedAt = now;
      driver.completedTrips += 1;

      driver.activeJobId = null;
      const normalized = normalizeDriverStatus(nextStatus);
      const targetStatus =
        normalized === DRIVER_STATUSES.DURAKTAYIM || normalized === DRIVER_STATUSES.MOLA
          ? normalized
          : DRIVER_STATUSES.BOS;
      this.setDriverStatus(driverId, targetStatus);

      const snap = this._snapshotJob(job);
      this.emit('job_completed', snap);
      return snap;
    }

    cancelJob(jobId, reason = 'Dispeçer iptali') {
      const job = this.jobs.get(jobId);
      if (!job) {
        const error = new Error('İş bulunamadı');
        error.statusCode = 404;
        throw error;
      }
      if (job.status === 'COMPLETED' || job.status === JOB_STATUSES.CANCELLED) {
        const error = new Error('Bu iş artık iptal edilemez');
        error.statusCode = 400;
        throw error;
      }

      this._clearJobTimer(jobId);
      const now = this.nowFn();
      const assignedDriver = job.assignedDriverId ? this.drivers.get(job.assignedDriverId) : null;
      job.status = JOB_STATUSES.CANCELLED;
      job.cancelReason = String(reason || 'Dispeçer iptali').trim().slice(0, 240);
      job.cancelledAt = new Date(now).toISOString();
      job.offeredDriverId = null;
      job.offerExpiresAt = null;
      job.updatedAt = now;

      if (assignedDriver && assignedDriver.activeJobId === jobId) {
        assignedDriver.activeJobId = null;
        assignedDriver.status = DRIVER_STATUSES.BOS;
        assignedDriver.queueSeq = this._nextQueueSeq++;
        assignedDriver.updatedAt = now;
        this.emit('driver_updated', { ...assignedDriver });
      }

      const snap = this._snapshotJob(job);
      this.emit('job_cancelled', snap);
      this.emit('snapshot', this.getState());
      return snap;
    }

    postPtt(input = {}) {
      const driverId = String(input.driverId || '').trim();
      const driver = this.drivers.get(driverId);
      if (!driver) {
        throw new Error('Geçersiz şoför');
      }

      const transcript = String(input.transcript || '').trim().slice(0, 500);
      const audioDataUrl = String(input.audioDataUrl || '').trim();
      if (audioDataUrl) {
        if (!/^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(audioDataUrl)) {
          throw new Error('Geçersiz ses verisi biçimi');
        }
        if (audioDataUrl.length > 650_000) {
          throw new Error('Ses kaydı çok büyük');
        }
      }

      if (!transcript && !audioDataUrl) {
        throw new Error('Ses veya metin anonsu boş olamaz');
      }

      const parsedAddress = transcript ? parseAddressInput(transcript) : null;
      const entry = {
        id: 'ptt-' + randomShortId(),
        driverId: driver.id,
        driverName: driver.name,
        driverPlate: driver.plate,
        transcript,
        audioDataUrl,
        parsedAddress: parsedAddress && parsedAddress.hasNavigableTarget ? parsedAddress : null,
        createdAt: this.nowFn(),
      };

      this.pttLog.unshift(entry);
      if (this.pttLog.length > 50) this.pttLog.length = 50;

      this.emit('ptt_message', { ...entry });
      return { ...entry };
    }

    triggerSos(input = {}) {
      const driverId = String(input.driverId || '').trim();
      const driver = this.drivers.get(driverId);
      if (!driver) {
        throw new Error('SOS için geçerli şoför seçilmeli');
      }

      const hasExplicitCoords = isValidLatLng(Number(input.lat), Number(input.lng));
      const lat = hasExplicitCoords ? Math.round(Number(input.lat) * 1e6) / 1e6 : driver.lat;
      const lng = hasExplicitCoords ? Math.round(Number(input.lng) * 1e6) / 1e6 : driver.lng;

      const nearestPeers = Array.from(this.drivers.values())
        .filter((d) => d.id !== driver.id)
        .map((d) => ({
          id: d.id,
          name: d.name,
          plate: d.plate,
          status: d.status,
          distanceKm: haversineKm(lat, lng, d.lat, d.lng),
        }))
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 3);

      const parsed = parseAddressInput(`${lat}, ${lng}`);
      const alert = {
        id: 'sos-' + randomShortId(),
        driverId: driver.id,
        driverName: driver.name,
        driverPlate: driver.plate,
        lat,
        lng,
        note: String(input.note || 'Sessiz SOS Acil Yardım Çağrısı').trim().slice(0, 240),
        status: 'ACTIVE',
        nearestPeers,
        maps: parsed.maps,
        createdAt: this.nowFn(),
        resolvedAt: null,
        resolvedBy: null,
      };

      this.sosAlerts.unshift(alert);
      if (this.sosAlerts.length > 30) this.sosAlerts.length = 30;

      this.emit('sos_triggered', { ...alert });
      return { ...alert };
    }

    resolveSos(sosId, resolvedBy = 'Dispeçer') {
      const alert = this.sosAlerts.find((a) => a.id === sosId);
      if (!alert) throw new Error('SOS kaydı bulunamadı');
      alert.status = 'RESOLVED';
      alert.resolvedAt = this.nowFn();
      alert.resolvedBy = String(resolvedBy || 'Dispeçer').trim().slice(0, 48);

      this.emit('sos_resolved', { ...alert });
      return { ...alert };
    }

    _snapshotJob(job) {
      const offeredDriver = job.offeredDriverId ? this.drivers.get(job.offeredDriverId) : null;
      const assignedDriver = job.assignedDriverId ? this.drivers.get(job.assignedDriverId) : null;
      return {
        ...job,
        navUrls: job.parsedAddress && job.parsedAddress.coords
          ? formatNavigationUrls(job.parsedAddress.coords.lat, job.parsedAddress.coords.lng)
          : null,
        offeredDriverName: offeredDriver ? `${offeredDriver.plate} (${offeredDriver.name})` : null,
        assignedDriverName: assignedDriver ? `${assignedDriver.plate} (${assignedDriver.name})` : null,
        attemptHistory: job.attemptHistory.map((a) => ({ ...a })),
        declinedDriverIds: [...job.declinedDriverIds],
        candidateDriverIds: [...job.candidateDriverIds],
      };
    }

    getStats() {
      const jobs = Array.from(this.jobs.values());
      const completedJobs = jobs.filter((j) => j.status === 'COMPLETED').length;
      const cancelledJobs = jobs.filter((j) => j.status === JOB_STATUSES.CANCELLED).length;
      const denominator = completedJobs + cancelledJobs;
      const driversByStatus = Object.fromEntries(Object.values(DRIVER_STATUSES).map((status) => [status, Array.from(this.drivers.values()).filter((d) => d.status === status).length]));
      return {
        totalJobs: jobs.length,
        activeJobs: jobs.filter((j) => ['OFFERED', 'ACCEPTED', 'UNASSIGNED'].includes(j.status)).length,
        completedJobs, cancelledJobs,
        completionRate: denominator ? Math.round((completedJobs / denominator) * 100) : 0,
        activeSos: this.sosAlerts.filter((a) => a.status === 'ACTIVE').length,
        driversTotal: this.drivers.size, driversByStatus,
        topDrivers: Array.from(this.drivers.values()).sort((a, b) => b.completedTrips - a.completedTrips || a.id.localeCompare(b.id)).slice(0, 3).map((d) => ({ id: d.id, plate: d.plate, name: d.name, completedTrips: d.completedTrips })),
      };
    }

    getState() {
      const drivers = this.getDrivers();
      const fairQueue = this.getCandidateDrivers(null, 'fifo');
      const jobs = this.jobOrder.map((id) => this._snapshotJob(this.jobs.get(id))).filter(Boolean);
      const activeSos = this.sosAlerts.filter((a) => a.status === 'ACTIVE');

      return {
        serverTime: this.nowFn(),
        station: this.station,
        offerTimeoutMs: this.offerTimeoutMs,
        drivers,
        fairQueue,
        jobs,
        pttLog: this.pttLog.map((p) => ({ ...p })),
        sosAlerts: this.sosAlerts.map((s) => ({ ...s })),
        activeSosCount: activeSos.length,
      };
    }
  }

  return {
    DispatchEngine,
    DRIVER_STATUSES,
    JOB_STATUSES,
    DEFAULT_STATION,
    createDefaultDrivers,
    createSimulatorDrivers,
    haversineKm,
  };
}));
