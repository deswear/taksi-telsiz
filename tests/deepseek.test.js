'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractDispatchIntent, resolveLlm } = require('../src/voiceBridge');
const { createServer } = require('../src/server');

const SPOKEN = "Taksim Meydanı'na bir taksi istiyorum.";
const ANSWER = {
  intent: 'dispatch',
  language: 'tr',
  address: 'Taksim Meydanı',
  urgency: 'normal',
  landmark: 'Taksim Meydanı',
  passengerNote: '',
  replyText: 'Taksim Meydanı için taksi aranıyor.',
};
const LLM_ENV = ['VOICE_LLM', 'DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'GEMINI_API_KEY', 'GEMINI_MODEL'];

// Answers in the shape DeepSeek documents for a non-streaming chat completion.
function fakeDeepSeek({ status = 200, content = JSON.stringify(ANSWER) } = {}) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return Response.json({ choices: [{ message: { role: 'assistant', content } }] }, { status });
  };
  return { calls, fetchFn };
}

async function withEnv(values, run) {
  const before = Object.fromEntries(LLM_ENV.map((name) => [name, process.env[name]]));
  LLM_ENV.forEach((name) => delete process.env[name]);
  Object.assign(process.env, values);
  try {
    await run();
  } finally {
    LLM_ENV.forEach((name) => {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    });
  }
}

test('DeepSeek pulls the address out of a Turkish sentence', async () => {
  const ds = fakeDeepSeek();
  const session = { history: [{ role: 'user', text: 'Merhaba' }, { role: 'assistant', text: 'Adresiniz?' }] };
  const out = await extractDispatchIntent(SPOKEN, { provider: 'deepseek', apiKey: 'ds-key', fetchFn: ds.fetchFn }, session);
  assert.equal(out.address, 'Taksim Meydanı');
  assert.equal(out.engineSource, 'deepseek');

  const { url, init, body } = ds.calls[0];
  assert.equal(url, 'https://api.deepseek.com/chat/completions');
  assert.equal(init.headers.Authorization, 'Bearer ds-key');
  assert.equal(body.model, 'deepseek-flash');
  assert.deepEqual(body.thinking, { type: 'disabled' });
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.match(body.messages[0].content, /JSON/);
  assert.deepEqual(body.messages.slice(1), [
    { role: 'user', content: 'Merhaba' },
    { role: 'assistant', content: 'Adresiniz?' },
    { role: 'user', content: SPOKEN },
  ]);
});

test('a refused key, an empty answer or a lost connection falls back to the rules', async () => {
  const broken = [
    fakeDeepSeek({ status: 401 }).fetchFn,
    fakeDeepSeek({ content: '   ' }).fetchFn,
    async () => { throw new Error('offline'); },
  ];
  for (const fetchFn of broken) {
    const out = await extractDispatchIntent(SPOKEN, { provider: 'deepseek', apiKey: 'ds-key', fetchFn });
    assert.equal(out.engineSource, 'deterministic-fallback');
    assert.equal(out.intent, 'dispatch');
  }
});

test('DeepSeek that does not answer in time falls back to the rules', async () => {
  const fetchFn = (url, init) =>
    new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const keepAlive = setTimeout(() => {}, 2000);
  const out = await extractDispatchIntent(SPOKEN, { provider: 'deepseek', apiKey: 'k', fetchFn, timeoutMs: 200 });
  clearTimeout(keepAlive);
  assert.equal(out.engineSource, 'deterministic-fallback');
});

test('a DeepSeek key alone does not switch the model: it has to be chosen', async () => {
  await withEnv({ DEEPSEEK_API_KEY: 'ds-key', GEMINI_API_KEY: 'gm-key' }, () => {
    assert.deepEqual(resolveLlm(), { provider: 'gemini', apiKey: 'gm-key', model: 'gemini-3.8-flash' });
    process.env.VOICE_LLM = 'deepseek';
    assert.deepEqual(resolveLlm(), { provider: 'deepseek', apiKey: 'ds-key', model: 'deepseek-flash' });
  });
});

test('health names the model in use and never shows the key', async () => {
  await withEnv({}, async () => {
    const { server } = createServer({ voiceOptions: { provider: 'deepseek', apiKey: 'ds-secret' } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const text = await (await fetch(`http://127.0.0.1:${server.address().port}/health`)).text();
      const health = JSON.parse(text);
      assert.equal(health.engineMode, 'deepseek');
      assert.equal(health.geminiConfigured, false);
      assert.ok(!text.includes('ds-secret'));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
