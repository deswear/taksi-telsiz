'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DispatchEngine } = require('../src/dispatchEngine');
const { BrowserSimulator } = require('../public/simulator');
const { createServer } = require('../src/server');

test('getStats tracks jobs, statuses, completion rate, SOS, and driver trips', () => {
  const engine = new DispatchEngine({ drivers: [{ id: 'd1', plate: '1', name: 'A', status: 'BOS' }] });
  const job = engine.createJob({ customerText: '41.03, 28.98' });
  engine.acceptJob(job.id, 'd1');
  engine.completeJob(job.id, 'd1');
  const cancelled = engine.createJob({ customerText: '41.03, 28.98' });
  engine.cancelJob(cancelled.id);
  const stats = engine.getStats();
  assert.equal(stats.completedJobs, 1);
  assert.equal(stats.cancelledJobs, 1);
  assert.equal(stats.completionRate, 50);
  assert.equal(stats.topDrivers[0].completedTrips, 1);
  assert.equal(stats.driversByStatus.BOS, 1);
  engine.destroy();
});

test('HTTP and BrowserSimulator expose /api/stats', async () => {
  const sim = new BrowserSimulator();
  const simulated = await sim.api('/api/stats');
  assert.equal(simulated.ok, true);
  assert.equal(simulated.stats.driversTotal, 6);
  sim.destroy();
  const { server } = createServer({ keepEngineAlive: false });
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/stats`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(typeof body.stats.completionRate, 'number');
  } finally { server.close(); }
});

test('shift stats markup and CSP-safe DOM rendering are present', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.match(html, /id="shiftStatsBar"/);
  assert.match(html, /id="statCompletionRate"/);
  assert.match(app, /function renderShiftStats/);
  assert.doesNotMatch(app, /\.innerHTML\s*=/);
  assert.doesNotMatch(html, /\sstyle\s*=|\son[a-z]+\s*=/i);
});
