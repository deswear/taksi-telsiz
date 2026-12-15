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

test('parseAddressInput handles leading/trailing whitespace, newlines, and null/undefined', () => {
  const nullRes = parseAddressInput(null);
  assert.equal(nullRes.hasNavigableTarget, false);
  assert.equal(nullRes.sourceType, 'empty');
  assert.equal(nullRes.raw, '');

  const undefRes = parseAddressInput(undefined);
  assert.equal(undefRes.hasNavigableTarget, false);
  assert.equal(undefRes.sourceType, 'empty');

  const paddedRes = parseAddressInput('\n\t   Abi  Kadıköy Caferağa Mahallesi   Moda Caddesi No 42  yolcu bekliyor \n\n');
  assert.equal(paddedRes.hasNavigableTarget, true);
  assert.equal(paddedRes.confidence, 'high');
  assert.ok(paddedRes.components.neighborhood.includes('Caferağa Mahallesi'));
  assert.ok(paddedRes.components.street.includes('Moda Caddesi'));
  assert.equal(paddedRes.components.buildingNo, '42');
  assert.equal(paddedRes.raw, 'Abi  Kadıköy Caferağa Mahallesi   Moda Caddesi No 42  yolcu bekliyor');
});

test('parseAddressInput rejects malformed and out-of-range coordinates', () => {
  const latRangeRes = parseAddressInput('91.0082, 28.9784');
  assert.equal(latRangeRes.coords, null);
  assert.notEqual(latRangeRes.sourceType, 'coordinates');

  const lngRangeRes = parseAddressInput('41.0082, 181.9784');
  assert.equal(lngRangeRes.coords, null);

  const negLatRes = parseAddressInput('-91.0082, 28.9784');
  assert.equal(negLatRes.coords, null);

  const zeroCoordsRes = parseAddressInput('0.0000, 0.0000');
  assert.equal(zeroCoordsRes.coords, null);

  const badUrlRes = parseAddressInput('https://maps.google.com/?q=invalid,coords Taksim Meydanı');
  assert.equal(badUrlRes.coords, null);
  assert.equal(badUrlRes.sourceType, 'whatsapp_link');
  assert.equal(badUrlRes.components.landmark, 'Taksim Meydanı');

  const badYandexRes = parseAddressInput('https://yandex.com.tr/maps/?ll=999.0,999.0&z=16');
  assert.equal(badYandexRes.coords, null);
});

test('parseAddressInput extracts various Turkish landmarks correctly', () => {
  const landmarks = [
    { input: 'Sabiha Gökçen Havalimanı dış hatlar', expected: 'Sabiha Gökçen Havalimanı' },
    { input: 'Esenler Otogarı peron 12', expected: 'Esenler Otogarı' },
    { input: 'Bostancı Tren İstasyonu önü', expected: 'Bostancı Tren İstasyonu' },
    { input: 'Cevahir AVM ana giriş kapısı', expected: 'Cevahir AVM' },
    { input: 'Kabataş İskelesi vapur durağı', expected: 'Kabataş İskelesi' },
    { input: 'Boğaziçi Üniversitesi Kuzey Kampüsü', expected: 'Boğaziçi Üniversitesi' },
    { input: 'Marmara Tıp Fakültesi poliklinikler', expected: 'Marmara Tıp Fakültesi' },
    { input: 'Atatürk Kültür Merkezi önü', expected: 'Atatürk Kültür Merkezi' },
    { input: 'Levent Metrosu çıkışı', expected: 'Levent Metrosu' },
    { input: 'Zincirlikuyu Metrobüs durağı', expected: 'Zincirlikuyu Metrobüs' },
    { input: 'Kızılay Meydanı otobüs durağı', expected: 'Kızılay Meydanı' },
  ];

  for (const item of landmarks) {
    const res = parseAddressInput(item.input);
    assert.equal(res.hasNavigableTarget, true, `Failed navigable target check for: ${item.input}`);
    assert.equal(res.confidence, 'high', `Failed high confidence check for: ${item.input}`);
    assert.ok(
      res.components.landmark.includes(item.expected),
      `Expected landmark "${item.expected}" in "${res.components.landmark}" for input "${item.input}"`
    );
  }
});
