'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatNavigationUrls } = require('../src/addressParser');

test('formatNavigationUrls returns rounded Google, Yandex, and Apple deep links', () => {
  assert.deepEqual(formatNavigationUrls(41.0385123456, 28.9862987654), {
    google: 'https://www.google.com/maps/search/?api=1&query=41.038512,28.986299',
    yandex: 'https://yandex.com.tr/maps/?pt=28.986299,41.038512&z=16&l=map',
    apple: 'https://maps.apple.com/?ll=41.038512,28.986299',
  });
});

test('formatNavigationUrls preserves valid coordinate boundaries after rounding', () => {
  assert.deepEqual(formatNavigationUrls(-90, 180), {
    google: 'https://www.google.com/maps/search/?api=1&query=-90,180',
    yandex: 'https://yandex.com.tr/maps/?pt=180,-90&z=16&l=map',
    apple: 'https://maps.apple.com/?ll=-90,180',
  });
  assert.deepEqual(formatNavigationUrls(90, -180), {
    google: 'https://www.google.com/maps/search/?api=1&query=90,-180',
    yandex: 'https://yandex.com.tr/maps/?pt=-180,90&z=16&l=map',
    apple: 'https://maps.apple.com/?ll=90,-180',
  });
});

test('formatNavigationUrls returns null for invalid coordinates', () => {
  const invalidInputs = [
    [0, 0],
    [NaN, 28.9],
    [41.0, NaN],
    [Infinity, 28.9],
    [41.0, -Infinity],
    ['41.0', 28.9],
    [41.0, '28.9'],
    [null, 28.9],
    [41.0, undefined],
    [90.000001, 28.9],
    [-90.000001, 28.9],
    [41.0, 180.000001],
    [41.0, -180.000001],
  ];

  for (const [lat, lng] of invalidInputs) {
    assert.equal(formatNavigationUrls(lat, lng), null, `Expected null for (${String(lat)}, ${String(lng)})`);
  }
});
