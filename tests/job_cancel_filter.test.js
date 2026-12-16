'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DispatchEngine } = require('../src/dispatchEngine');
const { createServer } = require('../src/server');
const { BrowserSimulator } = require('../public/simulator');

function driverOptions() {
  return { drivers: [{ id: 'd1', plate: '34 TEST 1', name: 'Test', status: 'BOS', lat: 41, lng: 29 }] };
}

test('cancelJob clears offer timer and rejects unknown/completed jobs', async () => {
  const engine = new DispatchEngine({ ...driverOptions(), offerTimeoutMs: 40 });
  const events = [];
  engine.subscribe((event) => events.push(event.type));
  try {
    const job = engine.createJob({ customerText: '41,29' });
    const cancelled = engine.cancelJob(job.id, 'Müşteri vazgeçti');
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.cancelReason, 'Müşteri vazgeçti');
    assert.equal(engine.timers.size, 0);
    assert.ok(events.includes('job_cancelled'));
    assert.ok(events.includes('snapshot'));
    await new Promise((resolve) => setTimeout(resolve, 70));
    assert.equal(engine.getState().jobs[0].status, 'CANCELLED');
    assert.throws(() => engine.cancelJob('missing'), (error) => error.statusCode === 404);
  } finally {
    engine.destroy();
  }

  const completedEngine = new DispatchEngine({ ...driverOptions(), offerTimeoutMs: 1000 });
  try {
    const job = completedEngine.createJob({ customerText: '41,29' });
    completedEngine.acceptJob(job.id, 'd1');
    completedEngine.completeJob(job.id, 'd1');
    assert.throws(() => completedEngine.cancelJob(job.id), (error) => error.statusCode === 400);
  } finally {
    completedEngine.destroy();
  }
});

test('cancelled assigned job frees its driver and HTTP endpoint returns snapshot/errors', async () => {
  const { server, baseUrl } = await new Promise((resolve) => {
    const result = createServer({ engineOptions: { ...driverOptions(), offerTimeoutMs: 1000 } });
    serverListen(result.server, (port) => resolve({ ...result, baseUrl: `http://127.0.0.1:${port}` }));
  });
  try {
    const created = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customerText: '41,29' }) });
    const job = (await created.json()).job;
    await fetch(`${baseUrl}/api/jobs/${job.id}/accept`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ driverId: 'd1' }) });
    const sseController = new AbortController();
    const sse = await fetch(`${baseUrl}/api/events`, { signal: sseController.signal });
    const reader = sse.body.getReader();
    await reader.read();
    const response = await fetch(`${baseUrl}/api/jobs/${job.id}/cancel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'test' }) });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.job.status, 'CANCELLED');
    assert.equal(body.snapshot.drivers.find((d) => d.id === 'd1').activeJobId, null);
    assert.equal(body.snapshot.drivers.find((d) => d.id === 'd1').status, 'BOS');
    const update = await reader.read();
    assert.match(new TextDecoder().decode(update.value), /event: snapshot/);
    sseController.abort();
    const missing = await fetch(`${baseUrl}/api/jobs/nope/cancel`, { method: 'POST' });
    assert.equal(missing.status, 404);
    const repeated = await fetch(`${baseUrl}/api/jobs/${job.id}/cancel`, { method: 'POST' });
    assert.equal(repeated.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('simulator cancel route and queue filter markup are present', async () => {
  const sim = new BrowserSimulator({ offerTimeoutMs: 1000, drivers: driverOptions().drivers });
  try {
    const created = await sim.api('/api/jobs', 'POST', { customerText: '41,29' });
    const cancelled = await sim.api(`/api/jobs/${created.job.id}/cancel`, 'POST', { reason: 'sim test' });
    assert.equal(cancelled.ok, true);
    assert.equal(cancelled.job.status, 'CANCELLED');
  } finally {
    sim.destroy();
  }
  const html = fs.readFileSync('public/index.html', 'utf8');
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.match(html, /id="jobsFilterBar"/);
  assert.match(html, /data-job-filter="cancelled"/);
  assert.match(app, /data-cancel-job/);
  assert.doesNotMatch(app, /\binnerHTML\b/);
});

function serverListen(server, callback) {
  server.listen(0, '127.0.0.1', () => callback(server.address().port));
}
