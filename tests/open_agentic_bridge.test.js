'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src/server');

async function withServer(fn) {
  const { server } = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Open Agentic Web partner manifest, network, and bridge headers', async () => {
  await withServer(async (baseUrl) => {
    const manifestRes = await fetch(`${baseUrl}/agent-manifest.json`);
    assert.equal(manifestRes.status, 200);
    assert.equal(manifestRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(manifestRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    const manifest = await manifestRes.json();
    assert.equal(manifest.networks[0].name, 'taksi_fleet');
    assert.equal(manifest.networks[0].front_man, 'fleet_coordinator');

    const netRes = await fetch(`${baseUrl}/taksi_fleet.network.json`);
    assert.equal(netRes.status, 200);
    assert.equal(netRes.headers.get('access-control-allow-origin'), '*');
    const net = await netRes.json();
    assert.equal(net.tools[0].name, 'fleet_coordinator');

    const bridgeRes = await fetch(`${baseUrl}/bridge/action-bridge.html`);
    assert.equal(bridgeRes.status, 200);
    assert.equal(bridgeRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(bridgeRes.headers.get('x-frame-options'), null);

    // Non-bridge pages keep SAMEORIGIN framing lock intact
    const voiceRes = await fetch(`${baseUrl}/voice-demo.html`);
    assert.equal(voiceRes.status, 200);
    assert.equal(voiceRes.headers.get('x-frame-options'), 'SAMEORIGIN');

    const optRes = await fetch(`${baseUrl}/agent-manifest.json`, { method: 'OPTIONS' });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

    // Regression: %2e%2e traversal must NOT strip X-Frame-Options or grant CORS on non-bridge files
    const http = require('node:http');
    const rawGet = (reqPath, method = 'GET') =>
      new Promise((resolve, reject) => {
        const u = new URL(baseUrl);
        const req = http.request({ host: u.hostname, port: u.port, path: reqPath, method }, (res) => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
        });
        req.on('error', reject);
        req.end();
      });

    const travRes = await rawGet('/bridge/%2e%2e/voice-demo.html');
    assert.equal(travRes.status, 200);
    assert.equal(travRes.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(travRes.headers['access-control-allow-origin'], undefined);

    const optTrav = await rawGet('/bridge/%2e%2e/voice-demo.html', 'OPTIONS');
    assert.notEqual(optTrav.status, 204);
    assert.equal(optTrav.headers['access-control-allow-origin'], undefined);

    const optApi = await rawGet('/api/state', 'OPTIONS');
    assert.notEqual(optApi.status, 204);
    assert.equal(optApi.headers['access-control-allow-origin'], undefined);

    const wellKnown = await fetch(`${baseUrl}/.well-known/agent-manifest.json`);
    assert.equal(wellKnown.status, 200);
    assert.equal(wellKnown.headers.get('access-control-allow-origin'), '*');

    const linksRes = await fetch(`${baseUrl}/links.json`);
    assert.equal(linksRes.status, 200);
    assert.equal(linksRes.headers.get('access-control-allow-origin'), '*');
  });
});
