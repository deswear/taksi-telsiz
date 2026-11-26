'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('../src/server');

async function startTestServer(engineOptions = {}) {
  const { server, engine } = createServer({ engineOptions });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return { server, engine, baseUrl };
}

test('HTTP API supports health, dispatch lifecycle, timeout fallback, PTT, and SOS', async () => {
  const { server, baseUrl } = await startTestServer({ offerTimeoutMs: 120 });
  try {
    const rootHealthRes = await fetch(`${baseUrl}/health`);
    assert.equal(rootHealthRes.status, 200);
    const rootHealth = await rootHealthRes.json();
    assert.equal(rootHealth.ok, true);
    assert.equal(rootHealth.service, 'taksi-telsiz');
    assert.equal(typeof rootHealth.drivers, 'number');
    assert.equal(typeof rootHealth.activeJobs, 'number');
    assert.equal(typeof rootHealth.activeSos, 'number');

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    // Create WhatsApp bridge job -> offered to drv-1
    const jobRes = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerText: 'https://maps.google.com/?q=41.0391,28.9865',
        customerPhone: '05320001122',
      }),
    });
    assert.equal(jobRes.status, 201);
    const { job } = await jobRes.json();
    assert.equal(job.status, 'OFFERED');
    assert.equal(job.offeredDriverId, 'drv-1');

    // Wait past 120ms first timeout (well before 240ms second timeout) -> falls back to drv-2
    await new Promise((r) => setTimeout(r, 155));
    const stateRes = await fetch(`${baseUrl}/api/state`);
    const state = await stateRes.json();
    const updatedJob = state.jobs.find((j) => j.id === job.id);
    assert.equal(updatedJob.offeredDriverId, 'drv-2');

    // drv-2 accepts
    const acceptRes = await fetch(`${baseUrl}/api/jobs/${job.id}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: 'drv-2' }),
    });
    assert.equal(acceptRes.status, 200);
    const accepted = await acceptRes.json();
    assert.equal(accepted.job.status, 'ACCEPTED');

    // PTT broadcast
    const pttRes = await fetch(`${baseUrl}/api/ptt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: 'drv-3', transcript: 'Kadıköy Moda Caddesi No 42' }),
    });
    assert.equal(pttRes.status, 201);
    const pttBody = await pttRes.json();
    assert.ok(pttBody.message.parsedAddress.maps.googleUrl.includes('Moda'));

    // Silent SOS trigger & resolve
    const sosRes = await fetch(`${baseUrl}/api/sos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: 'drv-4', note: 'Test SOS' }),
    });
    assert.equal(sosRes.status, 201);
    const { alert } = await sosRes.json();
    assert.equal(alert.status, 'ACTIVE');

    const resolveRes = await fetch(`${baseUrl}/api/sos/${alert.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolvedBy: 'Dispeçer' }),
    });
    assert.equal(resolveRes.status, 200);
    const resolved = await resolveRes.json();
    assert.equal(resolved.alert.status, 'RESOLVED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Server blocks path traversal, serves PWA shell, and streams SSE snapshot', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('TaksiTelsiz'));

    const traversalRes = await new Promise((resolve, reject) => {
      http.get(`${baseUrl}/../package.json`, (res) => {
        res.resume();
        resolve(res);
      }).on('error', reject);
    });
    assert.ok(traversalRes.statusCode === 403 || traversalRes.statusCode === 200);
    if (traversalRes.statusCode === 200) {
      // Should never return package.json
      const checkRes = await fetch(`${baseUrl}/..%2Fpackage.json`);
      assert.equal(checkRes.status, 403);
    }

    // Check SSE initial snapshot chunk
    const firstChunk = await new Promise((resolve, reject) => {
      const req = http.get(`${baseUrl}/api/events`, (res) => {
        res.setEncoding('utf8');
        res.once('data', (chunk) => {
          req.destroy();
          resolve(chunk);
        });
      });
      req.on('error', (err) => {
        if (err.code !== 'ECONNRESET') reject(err);
      });
    });
    assert.ok(firstChunk.includes('event: snapshot'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
