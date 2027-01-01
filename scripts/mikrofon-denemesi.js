'use strict';

// Mikrofonla deneme: Deepgram anahtarını bu pencerede sorar, hiçbir yere yazmaz,
// sunucuyu yalnız bu bilgisayara açar. Kullanım: node scripts/mikrofon-denemesi.js

const readline = require('readline');
const { spawn } = require('child_process');
const { Writable } = require('stream');
const { createServer } = require('../src/server');

const PORT = Number(process.env.DENEME_PORT || 3457);

function askKey() {
  process.stdout.write('Deepgram anahtarını yapıştırıp Enter\'a basın (ekranda görünmez): ');
  const silent = new Writable({ write: (chunk, encoding, done) => done() });
  const rl = readline.createInterface({ input: process.stdin, output: silent, terminal: Boolean(process.stdin.isTTY) });
  return new Promise((resolve) => {
    let answer = '';
    rl.once('line', (line) => {
      answer = line.trim();
      rl.close();
    });
    rl.once('close', () => {
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

function openBrowser(url) {
  const [command, args] = {
    win32: ['cmd', ['/c', 'start', '', url]],
    darwin: ['open', [url]],
  }[process.platform] || ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function main() {
  const apiKey = process.env.DEEPGRAM_API_KEY || (await askKey());
  if (!apiKey) {
    console.error('Anahtar girilmedi, deneme başlatılmadı.');
    process.exitCode = 1;
    return;
  }
  const { server } = createServer({ speechTrial: { apiKey } });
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
