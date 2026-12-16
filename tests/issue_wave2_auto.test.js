'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('../src/server');

async function startServer() {
  const { server, engine } = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, engine, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

test('Server serves vendor JS endpoints correctly', async () => {
  const { server, baseUrl } = await startServer();
  try {
    for (const vendorPath of ['/vendor/address-parser.js', '/vendor/dispatch-engine.js']) {
      const res = await fetch(`${baseUrl}${vendorPath}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /javascript/);
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('SSE endpoint streams initial snapshot and broadcasts engine events', async () => {
  const { server, engine, baseUrl } = await startServer();
  try {
    const chunks = [];
    const req = http.get(`${baseUrl}/api/events`, (res) => {
      assert.equal(res.statusCode, 200);
      assert.match(res.headers['content-type'] || '', /text\/event-stream/);
      res.on('data', (chunk) => chunks.push(chunk.toString('utf8')));
    });

    await new Promise((r) => setTimeout(r, 50));
    assert.ok(chunks.some((c) => c.includes('event: snapshot')));

    engine.setDriverStatus('drv-1', 'BOŞ');
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(chunks.some((c) => c.includes('event: driver_updated') && c.includes('drv-1')));
    req.destroy();
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('HTTP driver location endpoint updates location', async () => {
  const { server, baseUrl } = await startServer();
  try {
    const res = await fetch(`${baseUrl}/api/drivers/drv-1/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 41.01, lng: 28.97 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.driver.lat, 41.01);
    assert.equal(body.driver.lng, 28.97);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
