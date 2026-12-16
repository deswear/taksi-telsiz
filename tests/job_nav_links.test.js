'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DispatchEngine } = require('../src/dispatchEngine');
const { createServer } = require('../src/server');

test('job snapshots expose safe navigation URLs only for parsed coordinates', () => {
  const engine = new DispatchEngine({ offerTimeoutMs: 500 });
  try {
    const located = engine.createJob({ customerText: '41.0370, 28.9852' });
    assert.match(located.navUrls.google, /^https:\/\/www\.google\.com/);
    assert.match(located.navUrls.yandex, /pt=28\.9852,41\.037/);
    assert.match(located.navUrls.apple, /^https:\/\/maps\.apple\.com/);

    const textOnly = engine.createJob({ customerText: 'Taksim Meydanı' });
    assert.equal(textOnly.navUrls, null);
  } finally {
    engine.destroy();
  }
});

test('POST /api/jobs returns navigation URLs with Yandex longitude-latitude order', async () => {
  const { server } = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ customerText: '41.0370, 28.9852' }),
    });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.job.navUrls.yandex.includes('pt=28.9852,41.037'), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('job navigation UI uses DOM-safe external links and strict CSP-compatible markup', () => {
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.match(app, /data-nav-provider/);
  assert.match(app, /safeMapHref\(navUrls\[provider\[0\]\]\)/);
  assert.match(app, /noopener noreferrer/);
  assert.doesNotMatch(app, /\.innerHTML\b/);
});
