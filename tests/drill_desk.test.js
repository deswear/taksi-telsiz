'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DrillDesk } = require('../src/drillDesk');
const { createServer } = require('../src/server');

const AFET_ORIGIN = 'https://afet-telsiz-adk-382722681382.europe-west1.run.app';
const RESCUE = { priority: 'P1_LIFE_THREAT', people_count: 2, accessible: false, lat: 41.026, lng: 29.0155, shelter_id: 'SH-IST-006' };
const EVACUATION = { ...RESCUE, priority: 'P2_VULNERABLE_EVAC', accessible: true };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withDesk(options, fn) {
  const desk = new DrillDesk(options);
  try {
    await fn(desk);
  } finally {
    desk.destroy();
  }
}

async function withServer(options, fn) {
  const { server, engine } = createServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  try {
    await fn({ base, post, engine });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('a life threat is offered to rescue teams only, others to evacuation vehicles only', async () => {
  await withDesk({}, (desk) => {
    const rescue = desk.open(RESCUE);
    assert.equal(rescue.status, 'offered');
    assert.equal(rescue.unit.kind, 'rescue');
    assert.equal(desk.open(EVACUATION).unit.kind, 'vehicle');
    assert.equal(desk.open({ ...EVACUATION, priority: 'P3_GENERAL_EVAC' }).unit.kind, 'vehicle');
  });
});

test('the nearest unit is asked first', async () => {
  await withDesk({}, (desk) => {
    assert.equal(desk.open(RESCUE).unit.district, 'Üsküdar');
    assert.equal(desk.open({ ...RESCUE, lat: 41.074, lng: 28.246 }).unit.district, 'Silivri');
  });
});

test('accepting on the team side changes what the reporting side reads, with a time for each step', async () => {
  let now = 1000;
  await withDesk({ nowFn: () => now }, (desk) => {
    const { id, unit } = desk.open(RESCUE);
    now = 4000;
    desk.act(id, 'accept', unit.id);
    assert.equal(desk.read(id).status, 'accepted');
    now = 9000;
    desk.act(id, 'arrived', unit.id);
    const drill = desk.read(id);
    assert.equal(drill.status, 'arrived');
    assert.deepEqual(
      drill.log.map((step) => [step.at, step.event]),
      [[1000, 'received'], [1000, 'offered'], [4000, 'accepted'], [9000, 'arrived']]
    );
  });
});

test('an offer nobody takes moves to the next unit, and the late unit can no longer accept', async () => {
  await withDesk({ offerTimeoutMs: 40 }, async (desk) => {
    const { id, unit } = desk.open(RESCUE);
    await wait(60);
    const drill = desk.read(id);
    assert.equal(drill.status, 'offered');
    assert.notEqual(drill.unit.id, unit.id);
    assert.deepEqual(drill.log.map((step) => step.event), ['received', 'offered', 'timeout', 'offered']);
    assert.throws(() => desk.act(id, 'accept', unit.id), { statusCode: 409 });
  });
});

test('when every unit declines the request says so and can be offered again', async () => {
  await withDesk({}, (desk) => {
    let drill = desk.open(EVACUATION);
    while (drill.status === 'offered') drill = desk.act(drill.id, 'decline', drill.unit.id);
    assert.equal(drill.status, 'no_answer');
    assert.equal(drill.unit, null);
    assert.equal(drill.log.at(-1).event, 'no_answer');
    drill = desk.act(drill.id, 'retry');
    assert.equal(drill.status, 'offered');
    assert.equal(drill.log.filter((step) => step.event === 'received').length, 1);
  });
});

test('only checked fields are kept, so report text can never be stored', async () => {
  await withDesk({}, (desk) => {
    const drill = desk.open({ ...RESCUE, raw_report: 'Ayşe is trapped', customerPhone: '+905551112233' });
    assert.doesNotMatch(JSON.stringify(drill), /Ayşe|90555/);
    for (const bad of [
      { priority: 'P9' }, { people_count: 0 }, { people_count: 501 }, { people_count: '2' },
      { accessible: 'yes' }, { lat: 52.5, lng: 13.4 }, { lat: null }, { shelter_id: '<img src=x>' },
    ]) {
      assert.throws(() => desk.open({ ...RESCUE, ...bad }), { statusCode: 400 }, JSON.stringify(bad));
    }
  });
});

test('a drill disappears after its lifetime', async () => {
  await withDesk({ lifetimeMs: 30 }, async (desk) => {
    const { id } = desk.open(RESCUE);
    await wait(60);
    assert.throws(() => desk.read(id), { statusCode: 404 });
  });
});

test('the drill API works from the AfetTelsiz site and leaves the real dispatch board alone', async () => {
  await withServer({}, async ({ base, post, engine }) => {
    const preflight = await fetch(`${base}/api/drill/requests`, { method: 'OPTIONS', headers: { Origin: AFET_ORIGIN } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), AFET_ORIGIN);

    const created = await post('/api/drill/requests', RESCUE, { Origin: AFET_ORIGIN });
    assert.equal(created.status, 201);
    assert.equal(created.headers.get('access-control-allow-origin'), AFET_ORIGIN);
    const { drill } = await created.json();
    assert.equal(drill.simulated, true);
    assert.match(drill.id, /^[0-9a-f]{32}$/);

    // The team screen is on this site, the reporting screen on the other one.
    const accepted = await post(`/api/drill/requests/${drill.id}/accept`, { unit_id: drill.unit.id });
    assert.equal(accepted.status, 200);
    const seen = await fetch(`${base}/api/drill/requests/${drill.id}`, { headers: { Origin: AFET_ORIGIN } });
    assert.equal(seen.headers.get('access-control-allow-origin'), AFET_ORIGIN);
    assert.equal((await seen.json()).drill.status, 'accepted');

    assert.equal(engine.getState().jobs.length, 0);
    assert.equal(engine.getState().sosAlerts.length, 0);
    const confirmations = await (await fetch(`${base}/api/voice/confirmations`)).json();
    assert.equal(confirmations.confirmations.length, 0);
  });
});

test('other sites and form posts cannot open a drill', async () => {
  await withServer({}, async ({ base, post }) => {
    const other = await post('/api/drill/requests', RESCUE, { Origin: 'https://evil.example' });
    assert.equal(other.status, 403);
    assert.equal(other.headers.get('access-control-allow-origin'), null);
    const form = await fetch(`${base}/api/drill/requests`, { method: 'POST', body: JSON.stringify(RESCUE) });
    assert.equal(form.status, 415);
    assert.equal((await fetch(`${base}/api/drill/requests/${'0'.repeat(32)}`)).status, 404);
  });
});

test('opening drills is limited per visitor', async () => {
  await withServer({ drillRateLimit: { windowMs: 60_000, maxRequests: 2 } }, async ({ post }) => {
    assert.equal((await post('/api/drill/requests', RESCUE)).status, 201);
    assert.equal((await post('/api/drill/requests', RESCUE)).status, 201);
    const third = await post('/api/drill/requests', RESCUE);
    assert.equal(third.status, 429);
    assert.ok((await third.json()).retryAfterSec > 0);
  });
});

test('the partner bridge shares the drill request only with AfetTelsiz, and the visitor confirms it', async () => {
  const { requestDrillUnit } = await import('../public/bridge/write-window.js');
  assert.deepEqual(requestDrillUnit.callerOrigins, [AFET_ORIGIN]);
  assert.equal(requestDrillUnit.effect, 'irreversible');
  assert.equal(requestDrillUnit.confirmsInWindow, true);
  assert.equal(requestDrillUnit.inputSchema.additionalProperties, false);

  const manifest = require('../public/agent-manifest.json');
  const network = require('../public/taksi_fleet.network.json');
  assert.ok(manifest.actions.agentTools.includes(requestDrillUnit.name));
  assert.ok(network.tools[0].tools.includes(`website_${requestDrillUnit.name}`));
});

test('the drill page says it is a drill and names 112 in both languages, with no missing words', async () => {
  const { TEXT } = await import('../public/drill-text.js');
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/drill.html'), 'utf8');
  for (const lang of ['en', 'tr']) {
    assert.match(TEXT[lang].notice, /112/);
    for (const [, key] of page.matchAll(/data-i18n="(\w+)"/g)) assert.equal(typeof TEXT[lang][key], 'string', key);
  }
  assert.deepEqual(Object.keys(TEXT.tr), Object.keys(TEXT.en));
});
