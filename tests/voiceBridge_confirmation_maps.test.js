'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAddressInput } = require('../src/addressParser');
const { buildConfirmationMessage } = require('../src/voiceBridge');

test('voice SMS/WhatsApp confirmations use parsedAddress.maps.googleUrl', () => {
  const customerText = 'Taksim İstiklal Caddesi No 42 önünden taksi lazım';
  const parsedAddress = parseAddressInput(customerText);

  assert.ok(parsedAddress.maps.googleUrl);
  assert.equal(parsedAddress.maps.google, undefined);

  const body = buildConfirmationMessage(
    {
      id: 'JOB-MAP-1',
      customerText,
      parsedAddress,
      offeredDriverName: '34 T 1234',
    },
    'offered',
    'tr'
  );

  assert.ok(body.includes(parsedAddress.maps.googleUrl));
  assert.equal(body.includes('https://maps.google.com/?q='), false);
});
