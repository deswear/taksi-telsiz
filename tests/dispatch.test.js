'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DispatchEngine } = require('../src/dispatchEngine');

function makeDrivers() {
  return [
    { id: 'd1', plate: '34 TKS 01', name: 'Bir', status: 'DURAKTAYIM', lat: 41.0369, lng: 28.9850, queueSeq: 1 },
    { id: 'd2', plate: '34 TKS 02', name: 'İki', status: 'DURAKTAYIM', lat: 41.0370, lng: 28.9851, queueSeq: 2 },
    { id: 'd3', plate: '34 TKS 03', name: 'Üç', status: 'BOS', lat: 41.0450, lng: 28.9950, queueSeq: 3 },
    { id: 'd4', plate: '34 TKS 04', name: 'Dört', status: 'DOLU', lat: 41.0400, lng: 28.9900, queueSeq: null },
  ];
}

test('FIFO queue prioritizes DURAKTAYIM in queueSeq order, then BOS, and moves returning driver to back', () => {
  const engine = new DispatchEngine({ drivers: makeDrivers(), offerTimeoutMs: 500 });
  try {
    let queue = engine.getCandidateDrivers(null, 'fifo');
    assert.deepEqual(queue.map((d) => d.id), ['d1', 'd2', 'd3']);

    // d1 goes DOLU then back to DURAKTAYIM -> moves behind d2 in station FIFO
    engine.setDriverStatus('d1', 'DOLU');
    engine.setDriverStatus('d1', 'DURAKTAYIM');

    queue = engine.getCandidateDrivers(null, 'fifo');
    assert.deepEqual(queue.map((d) => d.id), ['d2', 'd1', 'd3']);
  } finally {
    engine.destroy();
  }
});

test('nearest selection mode picks closest available driver to pickup coordinates', () => {
  const engine = new DispatchEngine({ drivers: makeDrivers(), offerTimeoutMs: 500 });
  try {
    // Pickup right next to d3
    const queue = engine.getCandidateDrivers({ lat: 41.0451, lng: 28.9951 }, 'nearest');
    assert.equal(queue[0].id, 'd3');
  } finally {
    engine.destroy();
  }
});

test('10s offer timeout automatically falls back to next driver and accepts cleanly', async () => {
  const engine = new DispatchEngine({ drivers: makeDrivers(), offerTimeoutMs: 100 });
  try {
    const job = engine.createJob({ customerText: 'Taksim Meydanı 41.0370, 28.9852', selectionMode: 'fifo' });
    assert.equal(job.status, 'OFFERED');
    assert.equal(job.offeredDriverId, 'd1');

    // Wait past 100ms timeout (well before 200ms second timeout) -> automatically moves to d2
    await new Promise((r) => setTimeout(r, 135));

    const updated = engine.getState().jobs.find((j) => j.id === job.id);
    assert.equal(updated.status, 'OFFERED');
    assert.equal(updated.offeredDriverId, 'd2');
    assert.deepEqual(updated.declinedDriverIds, ['d1']);
    assert.equal(updated.attemptHistory[0].outcome, 'timeout');

    const accepted = engine.acceptJob(job.id, 'd2');
    assert.equal(accepted.status, 'ACCEPTED');
    assert.equal(accepted.assignedDriverId, 'd2');
    assert.equal(engine.getDriver('d2').status, 'DOLU');

    const completed = engine.completeJob(job.id, 'd2', 'DURAKTAYIM');
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(engine.getDriver('d2').status, 'DURAKTAYIM');
  } finally {
    engine.destroy();
  }
});

test('rejecting offer passes immediately to next candidate and marks UNASSIGNED if all decline', () => {
  const engine = new DispatchEngine({ drivers: makeDrivers(), offerTimeoutMs: 500 });
  try {
    const job = engine.createJob({ customerText: 'Moda Caddesi No 10' });
    assert.equal(job.offeredDriverId, 'd1');

    const j2 = engine.rejectJob(job.id, 'd1');
    assert.equal(j2.offeredDriverId, 'd2');

    const j3 = engine.rejectJob(job.id, 'd2');
    assert.equal(j3.offeredDriverId, 'd3');

    const j4 = engine.rejectJob(job.id, 'd3');
    assert.equal(j4.status, 'UNASSIGNED');
    assert.equal(j4.offeredDriverId, null);
  } finally {
    engine.destroy();
  }
});

test('PTT broadcast extracts address navigation card and SOS alerts nearest peers', () => {
  const engine = new DispatchEngine({ drivers: makeDrivers(), offerTimeoutMs: 500 });
  try {
    const ptt = engine.postPtt({
      driverId: 'd1',
      transcript: 'Beşiktaş Barbaros Bulvarı No 18 önünde yolcu var',
    });
    assert.ok(ptt.parsedAddress);
    assert.ok(ptt.parsedAddress.maps.yandexUrl.includes('Barbaros'));

    const sos = engine.triggerSos({ driverId: 'd2', note: 'Sessiz yardım' });
    assert.equal(sos.status, 'ACTIVE');
    assert.equal(sos.nearestPeers.length, 3);
    assert.ok(sos.maps.googleUrl.includes('41.037'));

    const resolved = engine.resolveSos(sos.id, 'Merkez');
    assert.equal(resolved.status, 'RESOLVED');
    assert.equal(engine.getState().activeSosCount, 0);
  } finally {
    engine.destroy();
  }
});
