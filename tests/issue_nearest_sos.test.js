'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DispatchEngine } = require('../src/dispatchEngine');

function makeDrivers() {
  return [
    { id: 'd1', plate: '34 TKS 01', name: 'D1', status: 'DURAKTAYIM', lat: 41.0300, lng: 28.9800, queueSeq: 1 },
    { id: 'd2', plate: '34 TKS 02', name: 'D2', status: 'BOS', lat: 41.0500, lng: 28.9900, queueSeq: 2 },
    { id: 'd3', plate: '34 TKS 03', name: 'D3', status: 'DOLU', lat: 41.0501, lng: 28.9901, queueSeq: null },
    { id: 'd4', plate: '34 TKS 04', name: 'D4', status: 'BOS', lat: 41.0400, lng: 28.9850, queueSeq: 3 },
  ];
}

test('Nearest selection mode sorts available drivers by distance to pickup and excludes unavailable drivers', () => {
  const engine = new DispatchEngine({ drivers: makeDrivers(), offerTimeoutMs: 500 });
  try {
    const queue = engine.getCandidateDrivers({ lat: 41.0500, lng: 28.9901 }, 'nearest');
    assert.deepEqual(queue.map((d) => d.id), ['d2', 'd4', 'd1']);
  } finally {
    engine.destroy();
  }
});

test('SOS trigger with explicit coords overrides driver position, excludes self from nearestPeers, and resolves cleanly', () => {
  const engine = new DispatchEngine({ drivers: makeDrivers(), offerTimeoutMs: 500 });
  try {
    assert.throws(() => engine.triggerSos({ driverId: 'invalid-id' }), /SOS için geçerli şoför/);

    const sos = engine.triggerSos({ driverId: 'd1', lat: 41.0490, lng: 28.9890, note: 'Panik butonu' });
    assert.equal(sos.status, 'ACTIVE');
    assert.equal(sos.lat, 41.049);
    assert.equal(sos.lng, 28.989);
    assert.equal(sos.nearestPeers.some((p) => p.id === 'd1'), false);
    assert.equal(sos.nearestPeers[0].id, 'd2');

    const resolved = engine.resolveSos(sos.id, 'Dispeçer Ali');
    assert.equal(resolved.status, 'RESOLVED');
    assert.equal(resolved.resolvedBy, 'Dispeçer Ali');
    assert.ok(resolved.resolvedAt);
  } finally {
    engine.destroy();
  }
});
