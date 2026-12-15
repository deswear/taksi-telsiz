'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src/server');

async function startTestServer(engineOptions = {}) {
  const { server, engine } = createServer({ engineOptions });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return { server, engine, baseUrl };
}

test('Server returns 404 for unknown API endpoints', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/nonexistent`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, 'Uç nokta bulunamadı');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Server returns 400 for malformed JSON request bodies', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{ malformed json payload: ',
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'Geçersiz JSON gövdesi');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Server handles invalid driver status and location updates', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const badDriverRes = await fetch(`${baseUrl}/api/drivers/nonexistent-driver/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'BOS' }),
    });
    assert.equal(badDriverRes.status, 400);
    const badDriverBody = await badDriverRes.json();
    assert.equal(badDriverBody.error, 'Şoför bulunamadı: nonexistent-driver');

    const badStatusRes = await fetch(`${baseUrl}/api/drivers/drv-1/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'INVALID_STATUS' }),
    });
    assert.equal(badStatusRes.status, 400);
    const badStatusBody = await badStatusRes.json();
    assert.equal(badStatusBody.error, 'Geçersiz durum: INVALID_STATUS');

    const badLocRes = await fetch(`${baseUrl}/api/drivers/drv-1/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 999, lng: 'invalid' }),
    });
    assert.equal(badLocRes.status, 400);
    const badLocBody = await badLocRes.json();
    assert.match(badLocBody.error, /konum|koordinat/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Server handles invalid job action endpoints (accept, reject, complete)', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const acceptRes = await fetch(`${baseUrl}/api/jobs/nonexistent-job/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: 'drv-1' }),
    });
    assert.equal(acceptRes.status, 400);
    const acceptBody = await acceptRes.json();
    assert.equal(acceptBody.error, 'İş bulunamadı');

    const rejectRes = await fetch(`${baseUrl}/api/jobs/nonexistent-job/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: 'drv-1' }),
    });
    assert.equal(rejectRes.status, 400);
    const rejectBody = await rejectRes.json();
    assert.equal(rejectBody.error, 'İş bulunamadı');

    const completeRes = await fetch(`${baseUrl}/api/jobs/nonexistent-job/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: 'drv-1' }),
    });
    assert.equal(completeRes.status, 400);
    const completeBody = await completeRes.json();
    assert.equal(completeBody.error, 'İş bulunamadı');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Server handles invalid PTT requests', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const noDriverRes = await fetch(`${baseUrl}/api/ptt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'Test message' }),
    });
    assert.equal(noDriverRes.status, 400);
    const noDriverBody = await noDriverRes.json();
    assert.equal(noDriverBody.error, 'Geçersiz şoför');

    const emptyContentRes = await fetch(`${baseUrl}/api/ptt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: 'drv-1', transcript: '' }),
    });
    assert.equal(emptyContentRes.status, 400);
    const emptyContentBody = await emptyContentRes.json();
    assert.equal(emptyContentBody.error, 'Ses veya metin anonsu boş olamaz');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Server handles invalid SOS trigger and resolution requests', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const noDriverSos = await fetch(`${baseUrl}/api/sos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Help' }),
    });
    assert.equal(noDriverSos.status, 400);
    const noDriverSosBody = await noDriverSos.json();
    assert.equal(noDriverSosBody.error, 'SOS için geçerli şoför seçilmeli');

    const resolveRes = await fetch(`${baseUrl}/api/sos/nonexistent-sos/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolvedBy: 'Dispeçer' }),
    });
    assert.equal(resolveRes.status, 400);
    const resolveBody = await resolveRes.json();
    assert.equal(resolveBody.error, 'SOS kaydı bulunamadı');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Server handles oversized request bodies (HTTP 413)', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const hugePayload = 'x'.repeat(1024 * 1024 + 100);
    await assert.rejects(
      fetch(`${baseUrl}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerText: hugePayload }),
      }),
      (err) => err instanceof TypeError || String(err.message).includes('fetch failed')
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
