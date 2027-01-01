'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { askForKey } = require('../scripts/keyPrompt');

const DEEPGRAM = '0123456789abcdef'.repeat(3).slice(0, 40);
const DEEPSEEK = `sk-${'a1b2c3d4'.repeat(4)}`;

// Plays back what the person types and what sits on their clipboard at each Enter.
async function play(service, { typed, clipboard = [], preset } = {}) {
  const said = [];
  const key = await askForKey({
    service,
    preset,
    readLine: async () => typed.shift(),
    readClipboard: async () => clipboard.shift() || '',
    say: (line) => said.push(line),
  });
  const output = said.join('\n');
  assert.ok(!output.includes(DEEPGRAM) && !output.includes(DEEPSEEK), 'a key was printed');
  return { key, output };
}

test('pressing Enter takes the copied key from the clipboard', async () => {
  const { key } = await play('deepgram', { typed: [''], clipboard: [`  ${DEEPGRAM}\r\n`] });
  assert.equal(key, DEEPGRAM);
});

test('Ctrl+V arriving as a bare control character also reads the clipboard', async () => {
  const { key } = await play('deepseek', { typed: ['\x16'], clipboard: [DEEPSEEK] });
  assert.equal(key, DEEPSEEK);
});

test('a key that was really pasted or typed is used as it is', async () => {
  const { key } = await play('deepseek', { typed: [DEEPSEEK] });
  assert.equal(key, DEEPSEEK);
});

test('a Deepgram key given for DeepSeek is named and asked again', async () => {
  const { key, output } = await play('deepseek', { typed: ['', ''], clipboard: [DEEPGRAM, DEEPSEEK] });
  assert.equal(key, DEEPSEEK);
  assert.match(output, /Deepgram anahtarına benziyor/);
});

test('a DeepSeek key given for Deepgram is named, also when it comes from the environment', async () => {
  const { key, output } = await play('deepgram', { typed: ['g'], preset: DEEPSEEK });
  assert.equal(key, '');
  assert.match(output, /DeepSeek anahtarına benziyor/);
});

test('a correct key from the environment asks nothing', async () => {
  const { key, output } = await play('deepgram', { typed: [], preset: DEEPGRAM });
  assert.equal(key, DEEPGRAM);
  assert.equal(output, '');
});

test('clipboard text that is not a key is refused without repeating it', async () => {
  const { key, output } = await play('deepgram', { typed: ['', 'G'], clipboard: ['özel bir not, kimse görmesin'] });
  assert.equal(key, '');
  assert.match(output, /Panoda anahtar yok/);
  assert.ok(!output.includes('özel'));
});

test('a closed window ends the question instead of looping', async () => {
  const { key } = await play('deepgram', { typed: [undefined] });
  assert.equal(key, '');
});
