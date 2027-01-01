'use strict';

// Mikrofonla deneme: DeepSeek ve Deepgram anahtarlarını bu pencerede sorar, hiçbir yere yazmaz,
// sunucuyu yalnız bu bilgisayara açar. Kullanım: node scripts/mikrofon-denemesi.js

const readline = require('readline');
const { spawn } = require('child_process');
const { Writable } = require('stream');
const { createServer } = require('../src/server');
const { extractDispatchIntent } = require('../src/voiceBridge');

const PORT = Number(process.env.DENEME_PORT || 3457);

// Both questions share one reader, and nothing typed is echoed.
function createKeyPrompt() {
  const silent = new Writable({ write: (chunk, encoding, done) => done() });
  const rl = readline.createInterface({ input: process.stdin, output: silent, terminal: Boolean(process.stdin.isTTY) });
  const lines = rl[Symbol.asyncIterator]();
  return {
    async ask(label) {
      process.stdout.write(`${label}: `);
      const { value } = await lines.next();
      process.stdout.write('\n');
      return String(value || '').trim();
    },
    close: () => rl.close(),
  };
}

// One short request at start, so a wrong key shows up here instead of as odd answers on the page.
async function checkDeepSeek(voiceOptions) {
  let status = 0;
  const started = Date.now();
  const result = await extractDispatchIntent("Taksim Meydanı'na bir taksi istiyorum.", {
    ...voiceOptions,
    fetchFn: async (...args) => {
      const response = await fetch(...args);
      status = response.status;
      return response;
    },
  });
  if (result.engineSource === 'deepseek') {
    return `DeepSeek çalışıyor (${((Date.now() - started) / 1000).toFixed(1)} sn), anladığı adres: ${result.address}`;
  }
  const reasons = { 0: 'bağlantı kurulamadı ya da süre doldu', 401: 'anahtar kabul edilmedi', 402: 'bakiye yetersiz' };
  return `DeepSeek yanıt vermedi: ${reasons[status] || `HTTP ${status}`}. Basit kural motoruyla devam ediliyor.`;
}

function openBrowser(url) {
  const [command, args] = {
    win32: ['cmd', ['/c', 'start', '', url]],
    darwin: ['open', [url]],
  }[process.platform] || ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function main() {
  console.log('Anahtarları yapıştırıp Enter\'a basın. Ekranda görünmezler, kaydedilmezler. Olmayanı boş geçin.');
  const prompt = createKeyPrompt();
  const deepseekKey = process.env.DEEPSEEK_API_KEY || (await prompt.ask('DeepSeek anahtarı (söyleneni anlar)'));
  const deepgramKey = process.env.DEEPGRAM_API_KEY || (await prompt.ask('Deepgram anahtarı (sesi yazıya çevirir)'));
  prompt.close();
  if (!deepseekKey && !deepgramKey) {
    console.error('Anahtar girilmedi, deneme başlatılmadı.');
    process.exitCode = 1;
    return;
  }

  const voiceOptions = deepseekKey ? { provider: 'deepseek', apiKey: deepseekKey } : {};
  if (deepseekKey) console.log(await checkDeepSeek(voiceOptions));
  if (!deepgramKey) console.log('Deepgram yok: sayfada TR\'yi seçin, tarayıcının kendi mikrofonu kullanılır (Chrome ya da Edge).');
  const { server } = createServer({ voiceOptions, speechTrial: { apiKey: deepgramKey } });
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `${PORT} numaralı kapı dolu.` : err.message);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${PORT}/voice-demo.html`;
    console.log(`Deneme hazır: ${url}\nKapatmak için Ctrl+C.`);
    openBrowser(url);
  });
}

main();
