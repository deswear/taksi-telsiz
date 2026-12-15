'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAddressInput, isValidLatLng } = require('../src/addressParser');

test('isValidLatLng tests boundaries and invalid inputs correctly', () => {
  assert.equal(isValidLatLng(90, 180), true);
  assert.equal(isValidLatLng(-90, -180), true);
  assert.equal(isValidLatLng(0, 45), true);
  assert.equal(isValidLatLng(45, 0), true);

  assert.equal(isValidLatLng(0, 0), false);
  assert.equal(isValidLatLng(90.0001, 180), false);
  assert.equal(isValidLatLng(-90.0001, -180), false);
  assert.equal(isValidLatLng(90, 180.0001), false);
  assert.equal(isValidLatLng(-90, -180.0001), false);

  assert.equal(isValidLatLng('41.0', 28.9), false);
  assert.equal(isValidLatLng(41.0, '28.9'), false);
  assert.equal(isValidLatLng(NaN, 28.9), false);
  assert.equal(isValidLatLng(41.0, Infinity), false);
  assert.equal(isValidLatLng(null, undefined), false);
});

test('parseAddressInput normalizes Turkish address abbreviations and extracts components', () => {
  const res = parseAddressInput('acilen Göztepe Mah. Bağdat Cad. No: 12B yolcu bekliyor');
  assert.equal(res.hasNavigableTarget, true);
  assert.equal(res.confidence, 'high');
  assert.equal(res.components.neighborhood, 'Göztepe Mah.');
  assert.equal(res.components.street, 'Bağdat Cad.');
  assert.equal(res.components.buildingNo, '12B');
  assert.equal(res.cleanAddress, 'Göztepe Mah. Bağdat Cad. No: 12B');
  assert.ok(res.maps.googleUrl.includes('G%C3%B6ztepe'));

  const res2 = parseAddressInput('merkez Atatürk Blv. Numara 5A müşteri bekliyor');
  assert.equal(res2.components.street, 'Atatürk Blv.');
  assert.equal(res2.components.buildingNo, '5A');
  assert.equal(res2.cleanAddress, 'Atatürk Blv. Numara 5A');

  const res3 = parseAddressInput('lütfen Gül Sok. No 10');
  assert.equal(res3.components.street, 'Gül Sok.');
  assert.equal(res3.components.buildingNo, '10');
  assert.equal(res3.cleanAddress, 'Gül Sok. No 10');
});

test('parseAddressInput handles Yandex pt/whatshere and Google place/destination/query URL patterns', () => {
  const yandexPt = parseAddressInput('https://yandex.com.tr/maps/?pt=29.012345,41.045678&z=15');
  assert.equal(yandexPt.sourceType, 'whatsapp_link');
  assert.deepEqual(yandexPt.coords, { lat: 41.045678, lng: 29.012345 });

  const yandexWhatshere = parseAddressInput('https://yandex.com.tr/maps/?whatshere[point]=29.012345,41.045678&z=15');
  assert.equal(yandexWhatshere.sourceType, 'whatsapp_link');
  assert.deepEqual(yandexWhatshere.coords, { lat: 41.045678, lng: 29.012345 });

  const yandexRtext = parseAddressInput('https://yandex.com.tr/maps/?rtext=~41.045678,29.012345&rtt=auto');
  assert.equal(yandexRtext.sourceType, 'whatsapp_link');
  assert.deepEqual(yandexRtext.coords, { lat: 41.045678, lng: 29.012345 });

  const googlePlace = parseAddressInput('https://www.google.com/maps/place/41.005012,28.976034');
  assert.equal(googlePlace.sourceType, 'whatsapp_link');
  assert.deepEqual(googlePlace.coords, { lat: 41.005012, lng: 28.976034 });

  const googleDest = parseAddressInput('https://maps.google.com/?destination=41.005012,28.976034');
  assert.equal(googleDest.sourceType, 'whatsapp_link');
  assert.deepEqual(googleDest.coords, { lat: 41.005012, lng: 28.976034 });

  const googleAt = parseAddressInput('https://www.google.com/maps/@41.005012,28.976034,15z');
  assert.equal(googleAt.sourceType, 'whatsapp_link');
  assert.deepEqual(googleAt.coords, { lat: 41.005012, lng: 28.976034 });
});

test('parseAddressInput handles empty, filler-only, zero coords, and landmark edge cases', () => {
  const fillerOnly = parseAddressInput('sağ ol');
  assert.equal(fillerOnly.cleanAddress, '');
  assert.equal(fillerOnly.hasNavigableTarget, false);
  assert.equal(fillerOnly.sourceType, 'voice_text');
  assert.equal(fillerOnly.confidence, 'low');
  assert.equal(fillerOnly.maps.googleUrl, '');

  const zeroCoords = parseAddressInput('0.000000, 0.000000');
  assert.equal(zeroCoords.coords, null);
  assert.equal(zeroCoords.hasNavigableTarget, false);

  const landmarkRes = parseAddressInput('durak Kadıköy İskelesi önü');
  assert.equal(landmarkRes.hasNavigableTarget, true);
  assert.equal(landmarkRes.confidence, 'high');
  assert.equal(landmarkRes.components.landmark, 'Kadıköy İskelesi');
  assert.ok(landmarkRes.maps.googleUrl.includes('destination=Kad%C4%B1k%C3%B6y%20%C4%B0skelesi'));

  const malformedUrl = parseAddressInput('https://maps.google.com/?q=999.0,999.0');
  assert.equal(malformedUrl.coords, null);
  assert.equal(malformedUrl.sourceType, 'whatsapp_link');
  assert.equal(malformedUrl.hasNavigableTarget, false);
});
