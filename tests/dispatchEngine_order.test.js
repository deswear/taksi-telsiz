'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DispatchEngine } = require('../src/dispatchEngine');
const { parseAddressInput } = require('../src/addressParser');

function engineWith(t, drivers) {
  const engine = new DispatchEngine({ offerTimeoutMs: 60_000, drivers });
  t.after(() => engine.destroy());
  return engine;
}
const at = (id, status, queueSeq, lat = 41.0369, lng = 28.985) => ({ id, plate: id, name: id, status, queueSeq, lat, lng });

test('equally near taxis are asked in queue order', (t) => {
  const engine = engineWith(t, [at('late', 'BOS', 9), at('first', 'BOS', 2), at('middle', 'DURAKTAYIM', 5)]);
  const ids = engine.getCandidateDrivers({ lat: 41.03, lng: 28.98 }, 'nearest').map((d) => d.id);
  assert.deepEqual(ids, ['first', 'middle', 'late']);
});

test('an offer walks through every taxi once and then goes to the dispatcher', (t) => {
  const engine = engineWith(t, [at('a', 'DURAKTAYIM', 1), at('b', 'DURAKTAYIM', 2), at('c', 'BOS', 3)]);
  let job = engine.createJob({ customerText: 'Karaköy İskelesi' });
  const asked = [];
  while (job.status === 'OFFERED') {
    asked.push(job.offeredDriverId);
    job = engine.rejectJob(job.id, job.offeredDriverId);
  }
  assert.deepEqual(asked, ['a', 'b', 'c']);
  assert.equal(job.status, 'UNASSIGNED');
  assert.deepEqual(job.attemptHistory.map((a) => a.outcome), ['rejected', 'rejected', 'rejected']);
});

test('radio messages get distinct readable ids', (t) => {
  const engine = engineWith(t, [at('a', 'BOS', 1)]);
  const ids = [1, 2].map(() => engine.postPtt({ driverId: 'a', transcript: 'merhaba' }).id);
  for (const id of ids) assert.match(id, /^ptt-[0-9a-f]{8}$/);
  assert.notEqual(ids[0], ids[1]);
});

test('a street alone is less certain than a street with a number', () => {
  assert.equal(parseAddressInput('Barbaros Bulvarı').confidence, 'medium');
  assert.equal(parseAddressInput('Barbaros Bulvarı No 18').confidence, 'high');
});
