'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DispatchEngine } = require('../src/dispatchEngine');

function makeTestDrivers() {
  return [
    { id: 'd1', plate: '34 TKS 01', name: 'Driver 1', status: 'DURAKTAYIM', lat: 41.0369, lng: 28.9850, queueSeq: 1 },
    { id: 'd2', plate: '34 TKS 02', name: 'Driver 2', status: 'DURAKTAYIM', lat: 41.0370, lng: 28.9851, queueSeq: 2 },
    { id: 'd3', plate: '34 TKS 03', name: 'Driver 3', status: 'BOS', lat: 41.0450, lng: 28.9950, queueSeq: 3 },
    { id: 'd4', plate: '34 TKS 04', name: 'Driver 4', status: 'BOS', lat: 41.0380, lng: 28.9860, queueSeq: 4 },
    { id: 'd5', plate: '34 TKS 05', name: 'Driver 5', status: 'DOLU', lat: 41.0350, lng: 28.9850, queueSeq: null },
    { id: 'd6', plate: '34 TKS 06', name: 'Driver 6', status: 'MOLA', lat: 41.0360, lng: 28.9860, queueSeq: null },
  ];
}

test('Queue ordering: DURAKTAYIM sorted by queueSeq, BOS sorted by distance then queueSeq', () => {
  const engine = new DispatchEngine({ drivers: makeTestDrivers(), offerTimeoutMs: 1000 });
  try {
    const candidates = engine.getCandidateDrivers({ lat: 41.0369, lng: 28.9850 }, 'fifo');
    assert.deepEqual(candidates.map((d) => d.id), ['d1', 'd2', 'd4', 'd3']);
  } finally {
    engine.destroy();
  }
});

test('Driver status transitions preserve or reset queue sequence properly', () => {
  const engine = new DispatchEngine({ drivers: makeTestDrivers(), offerTimeoutMs: 1000 });
  try {
    const d1Original = engine.getDriver('d1');
    assert.equal(d1Original.queueSeq, 1);
    engine.setDriverStatus('d1', 'BOS');
    const d1AfterBos = engine.getDriver('d1');
    assert.equal(d1AfterBos.status, 'BOS');
    assert.equal(d1AfterBos.queueSeq, 1);

    engine.setDriverStatus('d2', 'MOLA');
    assert.equal(engine.getDriver('d2').queueSeq, null);
    assert.equal(engine.getDriver('d2').status, 'MOLA');

    engine.setDriverStatus('d2', 'DURAKTAYIM');
    const d2Rejoined = engine.getDriver('d2');
    assert.equal(d2Rejoined.status, 'DURAKTAYIM');
    assert.ok(d2Rejoined.queueSeq > 4);

    const queue = engine.getCandidateDrivers(null, 'fifo');
    assert.equal(queue[0].id, 'd2');
    assert.deepEqual(queue.map((d) => d.id), ['d2', 'd1', 'd3', 'd4']);
  } finally {
    engine.destroy();
  }
});

test('Rejection edge cases: invalid job, wrong driver rejection, sequential rejection until UNASSIGNED', () => {
  const engine = new DispatchEngine({ drivers: makeTestDrivers(), offerTimeoutMs: 1000 });
  try {
    assert.throws(() => engine.rejectJob('nonexistent-job', 'd1'), /İş bulunamadı/);

    const job = engine.createJob({ customerText: 'Taksim Meydanı', selectionMode: 'fifo' });
    assert.equal(job.offeredDriverId, 'd1');

    assert.throws(() => engine.rejectJob(job.id, 'd2'), /Reddedilecek aktif iş teklifi yok/);

    const j1 = engine.rejectJob(job.id, 'd1', 'not_interested');
    assert.equal(j1.offeredDriverId, 'd2');
    assert.deepEqual(j1.declinedDriverIds, ['d1']);
    assert.equal(j1.attemptHistory[0].outcome, 'not_interested');

    const j2 = engine.rejectJob(job.id, 'd2');
    assert.equal(j2.offeredDriverId, 'd4');
    assert.deepEqual(j2.declinedDriverIds, ['d1', 'd2']);

    const j3 = engine.rejectJob(job.id, 'd4');
    assert.equal(j3.offeredDriverId, 'd3');

    const j4 = engine.rejectJob(job.id, 'd3');
    assert.equal(j4.status, 'UNASSIGNED');
    assert.equal(j4.offeredDriverId, null);
    assert.equal(j4.offerExpiresAt, null);

    assert.throws(() => engine.rejectJob(job.id, 'd3'), /Reddedilecek aktif iş teklifi yok/);
  } finally {
    engine.destroy();
  }
});

test('Driver status change to MOLA or DOLU while holding active offer advances offer to next driver', () => {
  const engine = new DispatchEngine({ drivers: makeTestDrivers(), offerTimeoutMs: 1000 });
  try {
    const job = engine.createJob({ customerText: 'Beşiktaş Meydanı', selectionMode: 'fifo' });
    assert.equal(job.offeredDriverId, 'd1');

    engine.setDriverStatus('d1', 'MOLADA');

    const updatedJob = engine.getState().jobs.find((j) => j.id === job.id);
    assert.equal(updatedJob.status, 'OFFERED');
    assert.equal(updatedJob.offeredDriverId, 'd2');
    assert.equal(updatedJob.attemptHistory[0].driverId, 'd1');
    assert.equal(updatedJob.attemptHistory[0].outcome, 'driver_break');
  } finally {
    engine.destroy();
  }
});

test('Job creation when all drivers are unavailable results in immediate NO_DRIVER status', () => {
  const unavailableDrivers = [
    { id: 'u1', plate: '34 TKS 91', name: 'U1', status: 'DOLU', lat: 41.03, lng: 28.98 },
    { id: 'u2', plate: '34 TKS 92', name: 'U2', status: 'MOLA', lat: 41.03, lng: 28.98 },
  ];
  const engine = new DispatchEngine({ drivers: unavailableDrivers, offerTimeoutMs: 1000 });
  try {
    const job = engine.createJob({ customerText: 'Kadıköy Rıhtım' });
    assert.equal(job.status, 'NO_DRIVER');
    assert.equal(job.offeredDriverId, null);
    assert.equal(job.assignedDriverId, null);
    assert.equal(job.candidateDriverIds.length, 0);
  } finally {
    engine.destroy();
  }
});

test('Acceptance and completion edge cases', () => {
  const engine = new DispatchEngine({ drivers: makeTestDrivers(), offerTimeoutMs: 1000 });
  try {
    const job = engine.createJob({ customerText: 'Nişantaşı Abdi İpekçi Cad' });
    assert.equal(job.offeredDriverId, 'd1');

    assert.throws(() => engine.acceptJob(job.id, 'd2'), /atanmış değil/);
    assert.throws(() => engine.acceptJob('fake-id', 'd1'), /İş bulunamadı/);

    const accepted = engine.acceptJob(job.id, 'd1');
    assert.equal(accepted.status, 'ACCEPTED');
    assert.equal(accepted.assignedDriverId, 'd1');
    assert.equal(engine.getDriver('d1').status, 'DOLU');

    assert.throws(() => engine.acceptJob(job.id, 'd1'), /atanmış değil/);

    assert.throws(() => engine.completeJob(job.id, 'd2'), /Tamamlanacak aktif iş yok/);
    assert.throws(() => engine.completeJob('fake-id', 'd1'), /İş bulunamadı/);

    const completed = engine.completeJob(job.id, 'd1', 'MOLA');
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(engine.getDriver('d1').status, 'MOLA');
    assert.equal(engine.getDriver('d1').queueSeq, null);
  } finally {
    engine.destroy();
  }
});
