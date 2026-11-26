'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAddressInput } = require('../src/addressParser');

test('parseAddressInput parses Turkish street address and builds Google/Yandex links', () => {
  const res = parseAddressInput('Abi Kadıköy Caferağa Mahallesi Moda Caddesi No 42 yolcu bekliyor');
  assert.equal(res.hasNavigableTarget, true);
  assert.equal(res.sourceType, 'voice_text');
  assert.equal(res.confidence, 'high');
  assert.ok(res.components.neighborhood.includes('Caferağa Mahallesi'));
  assert.ok(res.components.street.includes('Moda Caddesi'));
  assert.equal(res.components.buildingNo, '42');
  assert.ok(!res.cleanAddress.toLowerCase().startsWith('abi '));
  assert.ok(res.maps.googleUrl.includes('google.com/maps/dir/'));
  assert.ok(res.maps.yandexUrl.includes('yandex.com.tr/maps/?text='));
  assert.ok(res.maps.yandexNaviUrl.startsWith('yandexnavi://'));
});

test('parseAddressInput handles Google Maps WhatsApp URL coordinates', () => {
  const res = parseAddressInput('https://maps.google.com/?q=41.0385,28.9862 Taksim Meydanı');
  assert.equal(res.sourceType, 'whatsapp_link');
  assert.equal(res.confidence, 'high');
  assert.deepEqual(res.coords, { lat: 41.0385, lng: 28.9862 });
  assert.equal(res.maps.googleUrl, 'https://www.google.com/maps/dir/?api=1&destination=41.0385,28.9862&travelmode=driving');
  assert.equal(res.maps.yandexUrl, 'https://yandex.com.tr/maps/?rtext=~41.0385,28.9862&rtt=auto');
});

test('parseAddressInput swaps Yandex ll=lng,lat to lat,lng correctly', () => {
  const res = parseAddressInput('https://yandex.com.tr/maps/?ll=29.0265,40.9875&z=16');
  assert.equal(res.sourceType, 'whatsapp_link');
  assert.deepEqual(res.coords, { lat: 40.9875, lng: 29.0265 });
  assert.ok(res.maps.googleUrl.includes('destination=40.9875,29.0265'));
});

test('parseAddressInput extracts plain coordinates and landmarks', () => {
  const coordRes = parseAddressInput('41.0082, 28.9784');
  assert.equal(coordRes.sourceType, 'coordinates');
  assert.deepEqual(coordRes.coords, { lat: 41.0082, lng: 28.9784 });

  const landmarkRes = parseAddressInput('Bakırköy Devlet Hastanesi acil girişi');
  assert.equal(landmarkRes.hasNavigableTarget, true);
  assert.equal(landmarkRes.confidence, 'high');
  assert.ok(landmarkRes.components.landmark.includes('Hastanesi'));
});

test('parseAddressInput returns empty result for blank input', () => {
  const res = parseAddressInput('   ');
  assert.equal(res.hasNavigableTarget, false);
  assert.equal(res.sourceType, 'empty');
  assert.equal(res.maps.googleUrl, '');
});
