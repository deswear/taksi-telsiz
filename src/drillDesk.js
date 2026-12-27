'use strict';

const crypto = require('crypto');
const { DispatchEngine, haversineKm } = require('./dispatchEngine');

const PRIORITIES = ['P1_LIFE_THREAT', 'P2_VULNERABLE_EVAC', 'P3_GENERAL_EVAC'];
const UNITS_PER_DRILL = 4;
const MAX_ROUNDS = 10;

// Where the simulated units wait. No real team or vehicle stands behind any of them.
const BASES = [
  { slug: 'fatih', district: 'Fatih', lat: 41.0186, lng: 28.9497 },
  { slug: 'besiktas', district: 'Beşiktaş', lat: 41.0438, lng: 29.0083 },
  { slug: 'uskudar', district: 'Üsküdar', lat: 41.0252, lng: 29.0157 },
  { slug: 'kadikoy', district: 'Kadıköy', lat: 40.9909, lng: 29.0275 },
  { slug: 'umraniye', district: 'Ümraniye', lat: 41.0256, lng: 29.0963 },
  { slug: 'kartal', district: 'Kartal', lat: 40.8886, lng: 29.1856 },
  { slug: 'pendik', district: 'Pendik', lat: 40.8775, lng: 29.2333 },
  { slug: 'sile', district: 'Şile', lat: 41.1754, lng: 29.6133 },
  { slug: 'sariyer', district: 'Sarıyer', lat: 41.1688, lng: 29.0572 },
  { slug: 'bakirkoy', district: 'Bakırköy', lat: 40.9819, lng: 28.8772 },
  { slug: 'basaksehir', district: 'Başakşehir', lat: 41.0931, lng: 28.8022 },
  { slug: 'beylikduzu', district: 'Beylikdüzü', lat: 40.9823, lng: 28.6401 },
  { slug: 'silivri', district: 'Silivri', lat: 41.0736, lng: 28.2464 },
];

const STATUS_BY_JOB = { OFFERED: 'offered', ACCEPTED: 'accepted', COMPLETED: 'arrived', UNASSIGNED: 'no_answer' };
const EVENT_BY_OUTCOME = { timeout: 'timeout', rejected: 'declined', accepted: 'accepted' };

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function isBetween(value, min, max) {
  return typeof value === 'number' && value >= min && value <= max;
}

/** Keeps only the fields a unit needs. Free text is refused by design: a report can name people. */
function checkRequest(input) {
  const { priority, people_count, accessible, lat, lng, shelter_id } = input || {};
  if (!PRIORITIES.includes(priority)) throw httpError(400, 'priority is not valid');
  if (!Number.isInteger(people_count) || !isBetween(people_count, 1, 500)) {
    throw httpError(400, 'people_count must be a whole number from 1 to 500');
  }
  if (typeof accessible !== 'boolean') throw httpError(400, 'accessible must be true or false');
  if (!isBetween(lat, 40.7, 41.7) || !isBetween(lng, 27.9, 30.0)) {
    throw httpError(400, 'lat and lng must be in Istanbul');
  }
  if (!/^[A-Z0-9-]{3,40}$/.test(shelter_id)) throw httpError(400, 'shelter_id is not valid');
  return { priority, people_count, accessible, lat, lng, shelter_id };
}

/**
 * Drill requests from AfetTelsiz, offered to simulated units by the same engine that offers taxi jobs.
 *
 * Each drill has its own engine, so visitors never see each other, the taxi board is untouched and
 * nothing here can reach the call or message code. Whoever holds a drill's random id can act on it.
 */
class DrillDesk {
  constructor({ offerTimeoutMs = 10_000, lifetimeMs = 15 * 60_000, nowFn = Date.now } = {}) {
    this.offerTimeoutMs = offerTimeoutMs;
    this.lifetimeMs = lifetimeMs;
    this.nowFn = nowFn;
    this.drills = new Map();
  }

  open(input) {
    const request = checkRequest(input);
    const kind = request.priority === 'P1_LIFE_THREAT' ? 'rescue' : 'vehicle';
    const units = BASES.map((base) => ({
      id: `${kind}-${base.slug}`,
      kind,
      district: base.district,
      lat: base.lat,
      lng: base.lng,
      distance_km: haversineKm(request.lat, request.lng, base.lat, base.lng),
    }))
      .sort((a, b) => a.distance_km - b.distance_km)
      .slice(0, UNITS_PER_DRILL);
    const engine = new DispatchEngine({
      offerTimeoutMs: this.offerTimeoutMs,
      nowFn: this.nowFn,
      drivers: units.map((unit) => ({ id: unit.id, status: 'BOS', lat: unit.lat, lng: unit.lng })),
    });
    const id = crypto.randomBytes(16).toString('hex');
    const cleanup = setTimeout(() => this._remove(id), this.lifetimeMs);
    cleanup.unref();
    const drill = { id, request, units, engine, cleanup, jobIds: [], expiresAt: this.nowFn() + this.lifetimeMs };
    this.drills.set(id, drill);
    this._offer(drill);
    return this.read(id);
  }

  read(id) {
    const { request, units, engine, jobIds, expiresAt } = this._get(id);
    const jobs = jobIds.map((jobId) => engine._snapshotJob(engine.jobs.get(jobId)));
    const job = jobs.at(-1);
    const unitById = (unitId) => units.find((unit) => unit.id === unitId) || null;
    const log = [{ at: jobs[0].createdAt, event: 'received', unit: null }];
    for (const { attemptHistory, status, updatedAt } of jobs) {
      for (const attempt of attemptHistory) {
        const unit = unitById(attempt.driverId);
        log.push({ at: attempt.offeredAt, event: 'offered', unit });
        if (attempt.closedAt) log.push({ at: attempt.closedAt, event: EVENT_BY_OUTCOME[attempt.outcome], unit });
      }
      if (status === 'UNASSIGNED') log.push({ at: updatedAt, event: 'no_answer', unit: null });
      if (status === 'COMPLETED') log.push({ at: updatedAt, event: 'arrived', unit: unitById(job.assignedDriverId) });
    }
    return {
      id,
      simulated: true,
      ...request,
      status: STATUS_BY_JOB[job.status],
      unit: unitById(job.offeredDriverId || job.assignedDriverId),
      offer_expires_at: job.offerExpiresAt,
      server_time: this.nowFn(),
      expires_at: expiresAt,
      log,
    };
  }

  act(id, action, unitId) {
    const drill = this._get(id);
    const jobId = drill.jobIds.at(-1);
    if (action === 'retry') {
      if (this.read(id).status !== 'no_answer') throw httpError(409, 'The request is still open');
      if (drill.jobIds.length >= MAX_ROUNDS) throw httpError(409, 'Start a new drill');
      this._offer(drill);
      return this.read(id);
    }
    try {
      if (action === 'accept') drill.engine.acceptJob(jobId, unitId);
      else if (action === 'decline') drill.engine.rejectJob(jobId, unitId);
      else drill.engine.completeJob(jobId, unitId);
    } catch (_) {
      throw httpError(409, 'This offer is no longer open for this unit');
    }
    return this.read(id);
  }

  destroy() {
    for (const id of [...this.drills.keys()]) this._remove(id);
  }

  _offer(drill) {
    const { lat, lng } = drill.request;
    const job = drill.engine.createJob({ customerText: `${lat}, ${lng}`, source: 'drill', selectionMode: 'nearest' });
    drill.jobIds.push(job.id);
  }

  _get(id) {
    const drill = this.drills.get(id);
    if (!drill) throw httpError(404, 'This drill has ended');
    return drill;
  }

  _remove(id) {
    const drill = this.drills.get(id);
    if (!drill) return;
    clearTimeout(drill.cleanup);
    drill.engine.destroy();
    this.drills.delete(id);
  }
}

module.exports = { DrillDesk };
