'use strict';

const crypto = require('crypto');
const { DispatchEngine, haversineKm } = require('./dispatchEngine');

const PRIORITIES = ['P1_LIFE_THREAT', 'P2_VULNERABLE_EVAC', 'P3_GENERAL_EVAC'];
const UNITS_PER_ROUND = 4;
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

const EVENT_BY_OUTCOME = { timeout: 'timeout', rejected: 'declined' };
const STATE_BY_STATUS = { offered: 'asked', accepted: 'on_the_way', arrived: 'on_site' };

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function isBetween(value, min, max) {
  return typeof value === 'number' && value >= min && value <= max;
}

/** Keeps only the fields a unit needs. Free text is refused by design: a report can name people. */
function checkRequest(input) {
  const { priority, people_count, accessible, lat, lng, shelter_id, exercise_id } = input || {};
  if (!PRIORITIES.includes(priority)) throw httpError(400, 'priority is not valid');
  if (!Number.isInteger(people_count) || !isBetween(people_count, 1, 500)) {
    throw httpError(400, 'people_count must be a whole number from 1 to 500');
  }
  if (typeof accessible !== 'boolean') throw httpError(400, 'accessible must be true or false');
  if (!isBetween(lat, 40.7, 41.7) || !isBetween(lng, 27.9, 30.0)) {
    throw httpError(400, 'lat and lng must be in Istanbul');
  }
  if (!/^[A-Z0-9-]{3,40}$/.test(shelter_id)) throw httpError(400, 'shelter_id is not valid');
  if (exercise_id !== undefined && !/^[0-9a-f]{32}$/.test(exercise_id)) throw httpError(400, 'exercise_id is not valid');
  return { priority, people_count, accessible, lat, lng, shelter_id };
}

function unitKind(request) {
  return request.priority === 'P1_LIFE_THREAT' ? 'rescue' : 'vehicle';
}

const UNITS = ['rescue', 'vehicle'].flatMap((kind) =>
  BASES.map(({ slug, district, lat, lng }) => ({ id: `${kind}-${slug}`, kind, district, lat, lng }))
);

/** Life threats first, then people who need help to leave. Within one priority the oldest is first. */
function byUrgency(a, b) {
  return a.request.priority.localeCompare(b.request.priority) || a.openedAt - b.openedAt;
}

/**
 * Drill requests from AfetTelsiz, offered to simulated units by the same engine that offers taxi jobs.
 *
 * Drills with the same exercise id share one list of units: a unit that is being asked or is on a case
 * is not offered another one, and a request waits when nobody is free. A drill without an exercise id
 * has the units to itself, so visitors never affect each other. The taxi board is untouched and nothing
 * here can reach the call or message code. Whoever holds a random id can act on it.
 */
class DrillDesk {
  constructor({ offerTimeoutMs = 10_000, lifetimeMs = 15 * 60_000, nowFn = Date.now } = {}) {
    this.offerTimeoutMs = offerTimeoutMs;
    this.lifetimeMs = lifetimeMs;
    this.nowFn = nowFn;
    this.drills = new Map();
    this.exercises = new Map();
  }

  open(input) {
    const request = checkRequest(input);
    const exercise = this._joinExercise(input.exercise_id);
    const id = crypto.randomBytes(16).toString('hex');
    const cleanup = setTimeout(() => this._remove(id), this.lifetimeMs);
    cleanup.unref();
    const now = this.nowFn();
    const drill = {
      id,
      request,
      exercise,
      cleanup,
      status: 'waiting',
      unit: null, // the unit that is asked or on the case, and nobody else can have
      engine: null, // offers one round, to the units that were free when it began
      jobId: null,
      asked: new Map(),
      rounds: 0,
      openedAt: now,
      expiresAt: now + this.lifetimeMs,
      log: [{ at: now, event: 'received', unit: null }],
    };
    this.drills.set(id, drill);
    exercise.drills.add(drill);
    this._queue(drill);
    return this.read(id);
  }

  read(id) {
    return this._describe(this._get(id));
  }

  /** Every unit of an exercise with what it is doing, and the requests that wait for one. */
  readExercise(id) {
    const exercise = this.exercises.get(id);
    if (!exercise) throw httpError(404, 'This exercise has ended');
    return {
      id,
      simulated: true,
      units: UNITS.map(({ lat, lng, ...unit }) => {
        const drill = exercise.taken.get(unit.id);
        return { ...unit, state: drill ? STATE_BY_STATUS[drill.status] : 'free', drill: drill ? this._describe(drill) : null };
      }),
      waiting: this._waiting(exercise).map((drill) => this._describe(drill)),
      server_time: this.nowFn(),
    };
  }

  act(id, action, unitId) {
    const drill = this._get(id);
    if (action === 'retry') {
      if (drill.status !== 'no_answer') throw httpError(409, 'The request is still open');
      if (drill.rounds >= MAX_ROUNDS) throw httpError(409, 'Start a new drill');
      this._queue(drill);
      return this.read(id);
    }
    const closed = () => httpError(409, 'This offer is no longer open for this unit');
    if (!drill.unit || drill.unit.id !== unitId) throw closed();
    if (action === 'finished') {
      if (drill.status !== 'arrived') throw closed();
      this._note(drill, 'finished', drill.unit);
      drill.status = 'finished';
      this._release(drill);
      this._fill(drill.exercise);
      return this.read(id);
    }
    try {
      if (action === 'accept') drill.engine.acceptJob(drill.jobId, unitId);
      else if (action === 'decline') drill.engine.rejectJob(drill.jobId, unitId);
      else drill.engine.completeJob(drill.jobId, unitId);
    } catch (_) {
      throw closed();
    }
    return this.read(id);
  }

  destroy() {
    for (const drill of this.drills.values()) {
      clearTimeout(drill.cleanup);
      drill.engine?.destroy();
    }
    this.drills.clear();
    this.exercises.clear();
  }

  _describe(drill) {
    const { id, request, exercise, status, unit, lastUnit, engine, jobId, log, expiresAt } = drill;
    return {
      id,
      simulated: true,
      ...request,
      exercise_id: exercise.id,
      status,
      unit: unit || (status === 'finished' ? lastUnit : null),
      queue_position: status === 'waiting' ? this._waiting(exercise, request).indexOf(drill) + 1 : null,
      offer_expires_at: status === 'offered' ? engine.jobs.get(jobId).offerExpiresAt : null,
      server_time: this.nowFn(),
      expires_at: expiresAt,
      log: [...log],
    };
  }

  _joinExercise(id) {
    const exercise = this.exercises.get(id) || { id: id || null, drills: new Set(), taken: new Map() };
    if (id) this.exercises.set(id, exercise);
    return exercise;
  }

  /** The waiting line, or only the part of it that waits for the same kind of unit as `request`. */
  _waiting(exercise, request = null) {
    return [...exercise.drills]
      .filter((drill) => drill.status === 'waiting' && (!request || unitKind(drill.request) === unitKind(request)))
      .sort(byUrgency);
  }

  _queue(drill) {
    drill.status = 'waiting';
    this._fill(drill.exercise);
    if (drill.status === 'waiting') this._note(drill, 'waiting', null);
  }

  /** Start a round for every waiting request that a free unit can take, the most urgent first. */
  _fill(exercise) {
    for (const drill of this._waiting(exercise)) {
      const free = this._freeUnits(drill);
      if (drill.status === 'waiting' && free.length) this._offerRound(drill, free);
    }
  }

  /** Free units of the right kind: those asked least often first, then the nearest. */
  _freeUnits({ request, exercise, asked }) {
    return UNITS.filter((unit) => unit.kind === unitKind(request) && !exercise.taken.has(unit.id))
      .map((unit) => ({ ...unit, distance_km: haversineKm(request.lat, request.lng, unit.lat, unit.lng) }))
      .sort((a, b) => (asked.get(a.id) || 0) - (asked.get(b.id) || 0) || a.distance_km - b.distance_km)
      .slice(0, UNITS_PER_ROUND);
  }

  _offerRound(drill, units) {
    drill.engine?.destroy();
    const engine = new DispatchEngine({
      offerTimeoutMs: this.offerTimeoutMs,
      nowFn: this.nowFn,
      // The engine asks in this order. A unit it has not asked yet leaves the round if another request takes it.
      drivers: units.map((unit, i) => ({ id: unit.id, status: 'DURAKTAYIM', lat: unit.lat, lng: unit.lng, queueSeq: i + 1 })),
    });
    drill.engine = engine;
    drill.rounds += 1;
    engine.subscribe(({ type, payload }) => this._onEngine(drill, units, type, payload));
    const { lat, lng } = drill.request;
    engine.createJob({ customerText: `${lat}, ${lng}`, source: 'drill', selectionMode: 'fifo' });
  }

  _onEngine(drill, units, type, job) {
    const last = job.attemptHistory?.findLast((attempt) => attempt.closedAt);
    if (type === 'job_offered' || type === 'job_unassigned') {
      drill.jobId = job.id;
      if (last) this._note(drill, EVENT_BY_OUTCOME[last.outcome], drill.unit);
      this._release(drill);
    }
    if (type === 'job_offered') {
      const unit = units.find(({ id }) => id === job.offeredDriverId);
      this._take(drill, unit);
      drill.status = 'offered';
      drill.asked.set(unit.id, (drill.asked.get(unit.id) || 0) + 1);
      this._note(drill, 'offered', unit);
      this._fill(drill.exercise);
    } else if (type === 'job_unassigned') {
      if (drill.request.priority === 'P1_LIFE_THREAT') return this._queue(drill);
      drill.status = 'no_answer';
      this._note(drill, 'no_answer', null);
      this._fill(drill.exercise);
    } else if (type === 'job_accepted' || type === 'job_completed') {
      drill.status = type === 'job_accepted' ? 'accepted' : 'arrived';
      this._note(drill, drill.status, drill.unit);
    }
  }

  _take(drill, unit) {
    drill.unit = unit;
    drill.exercise.taken.set(unit.id, drill);
    this._tellOthers(drill, unit.id, 'MOLA');
  }

  _release(drill) {
    const { unit, exercise } = drill;
    if (!unit) return;
    drill.lastUnit = unit;
    drill.unit = null;
    exercise.taken.delete(unit.id);
    this._tellOthers(drill, unit.id, 'BOS');
  }

  /** Other rounds may still have this unit further down their list. */
  _tellOthers(drill, unitId, status) {
    for (const other of drill.exercise.drills) {
      if (other !== drill && other.status === 'offered' && other.engine.drivers.has(unitId)) {
        other.engine.setDriverStatus(unitId, status);
      }
    }
  }

  _note(drill, event, unit) {
    drill.log.push({ at: this.nowFn(), event, unit });
  }

  _get(id) {
    const drill = this.drills.get(id);
    if (!drill) throw httpError(404, 'This drill has ended');
    return drill;
  }

  _remove(id) {
    const drill = this.drills.get(id);
    if (!drill) return;
    const { exercise } = drill;
    clearTimeout(drill.cleanup);
    drill.engine?.destroy();
    this.drills.delete(id);
    exercise.drills.delete(drill);
    this._release(drill);
    if (exercise.drills.size) this._fill(exercise);
    else this.exercises.delete(exercise.id);
  }
}

module.exports = { DrillDesk };
