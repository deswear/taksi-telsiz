'use strict';

const { execFile } = require('child_process');

const SERVICES = {
  deepgram: { name: 'Deepgram', looksLike: (key) => /^[0-9a-f]{40}$/i.test(key) },
  deepseek: { name: 'DeepSeek', looksLike: (key) => /^sk-/.test(key) },
};

// Returns the key, or '' when the person skips the service. Never repeats what was entered.
async function askForKey({ service, preset, readLine, readClipboard, say }) {
  const { name } = SERVICES[service];
  const other = Object.values(SERVICES).find((item) => item.name !== name);
  let candidate = String(preset || '').trim();

  for (;;) {
    if (candidate && !other.looksLike(candidate)) return candidate;
    if (candidate) say(`Bu, ${other.name} anahtarına benziyor. Burada ${name} anahtarı gerekiyor.`);

    say(`${name} anahtarını kopyalayıp Enter'a basın. Yoksa g yazıp Enter'a basın.`);
    const line = await readLine();
    if (line === undefined) return '';
    // Windows PowerShell 5.1 can deliver Ctrl+V as a control character instead of the copied text.
    const typed = line.replace(/[\x00-\x1f\x7f]/g, '').trim();
    if (typed.toLowerCase() === 'g') return '';

    candidate = typed || String(await readClipboard()).trim();
    if (!/^[\w-]{20,200}$/.test(candidate)) {
      say(typed ? 'Bu bir anahtara benzemiyor.' : 'Panoda anahtar yok.');
      candidate = '';
    }
  }
}

function readClipboard() {
  const [command, args] =
    process.platform === 'win32'
      ? ['powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw']]
      : ['pbpaste', []];
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 10_000, windowsHide: true }, (err, stdout) => resolve(err ? '' : stdout));
  });
}

module.exports = { askForKey, readClipboard };
