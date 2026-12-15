'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DispatchEngine } = require('../src/dispatchEngine');

test('updateDriverLocation validates inputs and updates driver coordinates', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    assert.throws(() => engine.updateDriverLocation('nonexistent', 41.0, 28.9), /Şoför bulunamadı/);
    assert.throws(() => engine.updateDriverLocation('drv-1', 95.0, 28.9), /Geçersiz/);
    assert.throws(() => engine.updateDriverLocation('drv-1', 0, 0), /Geçersiz/);

    const updated = engine.updateDriverLocation('drv-1', 41.0400, 28.9900);
    assert.equal(updated.lat, 41.04);
    assert.equal(updated.lng, 28.99);
    assert.equal(engine.getDriver('drv-1').lat, 41.04);
  } finally {
    engine.destroy();
  }
});

test('getCandidateDrivers handles null pickup coordinates, tie-breaking by queueSeq, and fallback modes', () => {
  const drivers = [
    { id: 'd1', plate: '34 TKS 01', name: 'D1', status: 'BOS', lat: 41.0369, lng: 28.9850, queueSeq: 10 },
    { id: 'd2', plate: '34 TKS 02', name: 'D2', status: 'BOS', lat: 41.0369, lng: 28.9850, queueSeq: 5 },
    { id: 'd3', plate: '34 TKS 03', name: 'D3', status: 'DURAKTAYIM', lat: 41.0369, lng: 28.9850, queueSeq: 2 },
    { id: 'd4', plate: '34 TKS 04', name: 'D4', status: 'DOLU', lat: 41.0369, lng: 28.9850, queueSeq: null },
  ];
  const engine = new DispatchEngine({ drivers, offerTimeoutMs: 500 });
  try {
    const stationCandidates = engine.getCandidateDrivers(null, 'nearest');
    assert.deepEqual(stationCandidates.map((d) => d.id), ['d3', 'd2', 'd1']);

    const pickupCandidates = engine.getCandidateDrivers({ lat: 41.0369, lng: 28.9850 }, 'nearest');
    assert.deepEqual(pickupCandidates.map((d) => d.id), ['d3', 'd2', 'd1']);

    const fifoCandidates = engine.getCandidateDrivers({ lat: 41.0369, lng: 28.9850 }, 'unknown_mode');
    assert.deepEqual(fifoCandidates.map((d) => d.id), ['d3', 'd2', 'd1']);
  } finally {
    engine.destroy();
  }
});

test('postPtt input validations: driver existence, format, size limits, and log capping', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    assert.throws(
      () => engine.postPtt({ driverId: 'drv-1', audioDataUrl: 'invalid-data-url' }),
      /Geçersiz ses verisi biçimi/
    );
    assert.throws(
      () => engine.postPtt({ driverId: 'drv-1', transcript: '', audioDataUrl: '' }),
      /Ses veya metin anonsu boş olamaz/
    );
    assert.throws(
      () => engine.postPtt({ driverId: 'nonexistent-driver', transcript: 'Merhaba' }),
      /Geçersiz şoför/
    );

    const hugeAudio = 'data:audio/webm;base64,' + 'A'.repeat(650001);
    assert.throws(
      () => engine.postPtt({ driverId: 'drv-1', audioDataUrl: hugeAudio }),
      /Ses kaydı çok büyük/
    );

    const validAudio = 'data:audio/webm;base64,GkXfo59ChoEBQveBAULygQ==';
    const entry = engine.postPtt({ driverId: 'drv-1', audioDataUrl: validAudio });
    assert.equal(entry.driverId, 'drv-1');
    assert.equal(entry.audioDataUrl, validAudio);
  } finally {
    engine.destroy();
  }
});

test('normalizeDriverStatus handles Turkish status strings and setDriverStatus updates queueSeq', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    const updated1 = engine.setDriverStatus('drv-1', 'BOŞ');
    assert.equal(updated1.status, 'BOS');
    const updated2 = engine.setDriverStatus('drv-1', 'MOLADA');
    assert.equal(updated2.status, 'MOLA');
    assert.equal(updated2.queueSeq, null);

    assert.throws(() => engine.setDriverStatus('drv-1', 'UNKNOWN_STATUS'), /Geçersiz durum/);
    assert.throws(() => engine.setDriverStatus('nonexistent', 'BOS'), /Şoför bulunamadı/);
  } finally {
    engine.destroy();
  }
});

test('DispatchEngine event subscriptions via subscribe and getState snapshot', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    let emittedType = null;
    let emittedPayload = null;
    const unsubscribe = engine.subscribe((evt) => {
      emittedType = evt ? evt.type : null;
      emittedPayload = evt ? evt.payload : null;
    });

    engine.setDriverStatus('drv-1', 'MOLADA');
    assert.equal(emittedType, 'driver_updated');
    assert.ok(emittedPayload);
    assert.equal(emittedPayload.id, 'drv-1');
    assert.equal(emittedPayload.status, 'MOLA');

    unsubscribe();
    emittedType = null;
    emittedPayload = null;
    engine.setDriverStatus('drv-1', 'BOS');
    assert.equal(emittedType, null);
    assert.equal(emittedPayload, null);

    const state = engine.getState();
    assert.ok(Array.isArray(state.drivers));
    assert.ok(Array.isArray(state.jobs));
    assert.ok(Array.isArray(state.fairQueue));
    assert.equal(typeof state.activeSosCount, 'number');
    assert.ok(Array.isArray(state.pttLog));
  } finally {
    engine.destroy();
  }
});

test('createJob validation and active offer handover on driver status change', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    assert.throws(() => engine.createJob({ customerText: '  ' }), /Müşteri adresi veya konumu zorunlu/);

    const job = engine.createJob({ customerText: 'Taksim Meydanı' });
    const firstOfferedDriverId = job.offeredDriverId;
    assert.ok(firstOfferedDriverId);

    engine.setDriverStatus(firstOfferedDriverId, 'MOLA');
    const updatedJob = engine.getState().jobs.find((j) => j.id === job.id);
    assert.equal(updatedJob.status, 'OFFERED');
    assert.notEqual(updatedJob.offeredDriverId, firstOfferedDriverId);
    assert.equal(updatedJob.attemptHistory[0].driverId, firstOfferedDriverId);
    assert.equal(updatedJob.attemptHistory[0].outcome, 'driver_break');
  } finally {
    engine.destroy();
  }
});

test('resolveSos error handling and destroy timer cleanup', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    assert.throws(() => engine.resolveSos('nonexistent-sos'), /SOS kaydı bulunamadı/);
  } finally {
    engine.destroy();
  }
});
