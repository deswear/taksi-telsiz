'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { haversineKm, DispatchEngine } = require('../src/dispatchEngine');
const { parseAddressInput } = require('../src/addressParser');

test('haversineKm is zero for identical points and symmetric for distant points', () => {
  assert.equal(haversineKm(41.0, 29.0, 41.0, 29.0), 0);
  assert.equal(haversineKm(0, 0, 0, 1), 111.19);
  assert.equal(haversineKm(0, 1, 0, 0), 111.19);
});

test('updateDriverLocation accepts numeric strings and rounds coordinates', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    const driver = engine.updateDriverLocation('drv-1', '41.01234567', '28.98765432');
    assert.equal(driver.lat, 41.012346);
    assert.equal(driver.lng, 28.987654);
    assert.deepEqual(
      [engine.getDriver('drv-1').lat, engine.getDriver('drv-1').lng],
      [41.012346, 28.987654]
    );
  } finally {
    engine.destroy();
  }
});

test('SOS falls back to driver coordinates when explicit coordinates are invalid', () => {
  const engine = new DispatchEngine({
    drivers: [{ id: 'd1', plate: '1', name: 'A', status: 'BOS', lat: 41.03, lng: 28.98 }],
  });
  try {
    const alert = engine.triggerSos({ driverId: 'd1', lat: 999, lng: 28.98 });
    assert.equal(alert.lat, 41.03);
    assert.equal(alert.lng, 28.98);
    assert.equal(alert.nearestPeers.length, 0);
    assert.equal(typeof alert.maps.googleUrl, 'string');
    assert.ok(alert.maps.googleUrl.length > 0);
  } finally {
    engine.destroy();
  }
});

test('parseAddressInput keeps malformed coordinate text as a regular address', () => {
  const result = parseAddressInput('41.000, nope');
  assert.equal(result.coords, null);
  assert.equal(result.sourceType, 'voice_text');
  assert.equal(result.hasNavigableTarget, true);
  assert.equal(result.maps.googleUrl, 'https://www.google.com/maps/dir/?api=1&destination=41.000%2C%20nope&travelmode=driving');
});
