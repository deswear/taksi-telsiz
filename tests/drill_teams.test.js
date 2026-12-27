'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DrillDesk } = require('../src/drillDesk');
const { createServer } = require('../src/server');

const EXERCISE = 'a'.repeat(32);
const RESCUE = { priority: 'P1_LIFE_THREAT', people_count: 2, accessible: false, lat: 41.026, lng: 29.0155, shelter_id: 'SH-IST-006', exercise_id: EXERCISE };
const EVACUATION = { ...RESCUE, priority: 'P2_VULNERABLE_EVAC' };
const TEAMS = 13;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withDesk(options, fn) {
  const desk = new DrillDesk(options);
  try {
    await fn(desk);
  } finally {
    desk.destroy();
  }
}

/** Opens a drill and lets the asked team accept it. */
function openAccepted(desk, input = RESCUE) {
  const drill = desk.open(input);
  return desk.act(drill.id, 'accept', drill.unit.id);
}

test('a team that is being asked or is on a case is not offered another one', async () => {
  await withDesk({}, (desk) => {
    const first = desk.open(RESCUE);
    const second = desk.open(RESCUE);
    assert.notEqual(second.unit.id, first.unit.id);
    desk.act(first.id, 'accept', first.unit.id);
    assert.notEqual(desk.open(RESCUE).unit.id, first.unit.id);
  });
});

test('visitors with another exercise, or none, are not affected', async () => {
  await withDesk({}, (desk) => {
    const { unit } = openAccepted(desk);
    assert.equal(desk.open({ ...RESCUE, exercise_id: 'b'.repeat(32) }).unit.id, unit.id);
    assert.equal(desk.open({ ...RESCUE, exercise_id: undefined }).unit.id, unit.id);
    assert.throws(() => desk.open({ ...RESCUE, exercise_id: 'mine' }), { statusCode: 400 });
  });
});

test('when every team is busy a request waits, and a team that is free again gets it', async () => {
  await withDesk({}, (desk) => {
    const taken = Array.from({ length: TEAMS }, () => openAccepted(desk));
    assert.equal(new Set(taken.map((drill) => drill.unit.id)).size, TEAMS);
    const late = desk.open(RESCUE);
    assert.equal(late.status, 'waiting');
    assert.equal(late.unit, null);
    assert.equal(late.queue_position, 1);

    const { id, unit } = taken[5];
    desk.act(id, 'arrived', unit.id);
    assert.equal(desk.read(late.id).status, 'waiting', 'a team that has arrived is still working');
    desk.act(id, 'finished', unit.id);
    assert.equal(desk.read(id).status, 'finished');
    assert.equal(desk.read(late.id).status, 'offered');
    assert.equal(desk.read(late.id).unit.id, unit.id);
    assert.deepEqual(desk.read(late.id).log.map((step) => step.event), ['received', 'waiting', 'offered']);
  });
});

test('people who need help to leave wait ahead of a general evacuation, then the oldest first', async () => {
  let now = 1000;
  await withDesk({ nowFn: () => (now += 1) }, (desk) => {
    const taken = Array.from({ length: TEAMS }, () => openAccepted(desk, EVACUATION));
    const general = desk.open({ ...EVACUATION, priority: 'P3_GENERAL_EVAC' });
    const help1 = desk.open(EVACUATION);
    const help2 = desk.open(EVACUATION);
    assert.deepEqual([help1, help2, general].map(({ id }) => desk.read(id).queue_position), [1, 2, 3]);
    assert.equal(desk.open(RESCUE).status, 'offered', 'rescue teams are not evacuation vehicles');
    desk.act(taken[0].id, 'arrived', taken[0].unit.id);
    desk.act(taken[0].id, 'finished', taken[0].unit.id);
    assert.deepEqual([help1, help2, general].map(({ id }) => desk.read(id).status), ['offered', 'waiting', 'waiting']);
  });
});

test('a life threat is never dropped: after four teams it goes on to the others', async () => {
  await withDesk({}, (desk) => {
    let drill = desk.open(RESCUE);
    const asked = [];
    for (let i = 0; i < TEAMS + 2; i++) {
      assert.equal(drill.status, 'offered');
      asked.push(drill.unit.id);
      drill = desk.act(drill.id, 'decline', drill.unit.id);
    }
    assert.equal(new Set(asked.slice(0, TEAMS)).size, TEAMS, 'every team is asked before one is asked again');
  });
});

test('a team is free again when the offer it did not answer has moved on', async () => {
  await withDesk({ offerTimeoutMs: 40 }, async (desk) => {
    const first = desk.open(RESCUE);
    await wait(60);
    assert.notEqual(desk.read(first.id).unit.id, first.unit.id);
    assert.equal(desk.open(RESCUE).unit.id, first.unit.id);
  });
});

test('an offer that times out never goes to a team that another request has taken since', async () => {
  await withDesk({ offerTimeoutMs: 60 }, async (desk) => {
    const first = desk.open(RESCUE);
    const second = openAccepted(desk);
    await wait(80);
    assert.equal(desk.read(first.id).status, 'offered');
    assert.notEqual(desk.read(first.id).unit.id, second.unit.id);
  });
});

test('a drill that is deleted gives its team back', async () => {
  await withDesk({ lifetimeMs: 50 }, async (desk) => {
    const first = openAccepted(desk);
    await wait(30);
    const second = desk.open(RESCUE);
    assert.notEqual(second.unit.id, first.unit.id);
    await wait(35);
    assert.equal(desk.open(RESCUE).unit.id, first.unit.id);
  });
});

test('the team list shows every team, what it is doing and who is waiting', async () => {
  await withDesk({}, (desk) => {
    const taken = Array.from({ length: TEAMS }, () => openAccepted(desk));
    const waiting = desk.open({ ...RESCUE, people_count: 7 });
    desk.open(EVACUATION);
    desk.act(taken[0].id, 'arrived', taken[0].unit.id);
    const list = desk.readExercise(EXERCISE);
    assert.equal(list.units.length, 2 * TEAMS);
    const states = Object.groupBy(list.units, (unit) => unit.state);
    assert.deepEqual([states.on_the_way.length, states.on_site.length, states.asked.length, states.free.length], [TEAMS - 1, 1, 1, TEAMS - 1]);
    assert.equal(states.on_site[0].drill.id, taken[0].id);
    assert.deepEqual(list.waiting.map((drill) => [drill.id, drill.people_count, drill.queue_position]), [[waiting.id, 7, 1]]);
    assert.throws(() => desk.readExercise('c'.repeat(32)), { statusCode: 404 });
  });
});

test('the team list is served, and one visitor can send a storm of reports', async () => {
  const { server } = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/drill`;
  try {
    for (let i = 0; i < 40; i++) {
      const res = await fetch(`${base}/requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(RESCUE) });
      assert.equal(res.status, 201, `request ${i + 1}`);
    }
    const { exercise } = await (await fetch(`${base}/exercises/${EXERCISE}`)).json();
    assert.equal(exercise.waiting.length, 40 - TEAMS);
    assert.equal(exercise.simulated, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('the team list page has every word in both languages', async () => {
  const { TEXT } = await import('../public/drill-text.js');
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/teams.html'), 'utf8');
  for (const lang of ['en', 'tr']) {
    for (const [, key] of page.matchAll(/data-i18n="(\w+)"/g)) assert.equal(typeof TEXT[lang][key], 'string', key);
    for (const state of ['free', 'asked', 'on_the_way', 'on_site']) assert.equal(typeof TEXT[lang].states[state], 'string');
    for (const status of ['offered', 'waiting', 'accepted', 'arrived', 'finished', 'no_answer']) {
      assert.equal(typeof TEXT[lang].report[status], 'function', status);
    }
    for (const event of ['waiting', 'finished']) assert.equal(typeof TEXT[lang].events[event], 'function', event);
  }
});
