'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createDocument, EventTargetLite } = require('./miniDom');
const addressParser = require('../../src/addressParser');
const simulatorModule = require('../../public/simulator');

const PUBLIC_DIR = path.resolve(__dirname, '..', '..', 'public');
const APP_FILE = path.join(PUBLIC_DIR, 'app.js');

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};

/**
 * Runs public/app.js on public/index.html.
 * options.api: async (url, method, body) => ({ status, body }) — the fake server; without it the app uses its simulator.
 */
async function openApp(options = {}) {
  const document = createDocument(fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8'));
  const storage = new Map(Object.entries(options.storage || {}));
  const sounds = [];
  const simulators = [];
  const intervals = new Set();
  const eventSources = [];
  const requests = [];
  const registeredWorkers = [];

  class TrackedSimulator extends simulatorModule.BrowserSimulator {
    constructor(...args) {
      super(...args);
      simulators.push(this);
    }
  }
  class FakeEventSource extends EventTargetLite {
    constructor(url) {
      super();
      this.url = url;
      eventSources.push(this);
    }
  }

  const window = new EventTargetLite();
  Object.assign(window, {
    TaksiAddressParser: addressParser,
    TaksiSimulator: {
      BrowserSimulator: TrackedSimulator,
      createRadioAudio(opts) {
        const audio = simulatorModule.createRadioAudio(opts);
        for (const name of ['playPttChirp', 'playRogerBeep', 'playOfferChime']) {
          audio[name] = () => {
            if (!audio.isMuted()) sounds.push(name);
          };
        }
        return audio;
      },
    },
    localStorage: options.brokenStorage
      ? { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } }
      : { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, v) },
    location: { search: '', protocol: 'http:', hostname: 'localhost', ...(options.location || {}) },
    ...(options.window || {}),
  });
  const navigator = {
    language: 'tr-TR',
    serviceWorker: { register: async (url) => registeredWorkers.push(url) },
    ...(options.navigator || {}),
  };
  const fetchFake = async (url, opts = {}) => {
    const body = opts.body === undefined ? undefined : JSON.parse(opts.body);
    requests.push({ url, method: opts.method, headers: opts.headers, body });
    if (!options.api) throw new Error('offline');
    const { status = 200, body: answer } = await options.api(url, opts.method, body);
    return { ok: status < 400, status, json: async () => answer };
  };

  const globals = {
    window,
    document,
    navigator,
    fetch: fetchFake,
    EventSource: FakeEventSource,
    setInterval: (fn) => {
      const handle = { fn };
      intervals.add(handle);
      return handle;
    },
    clearInterval: (handle) => intervals.delete(handle),
    ...(options.globals || {}),
  };
  const names = Object.keys(globals);
  vm.runInThisContext(`(function (${names.join(',')}) {${fs.readFileSync(APP_FILE, 'utf8')}\n})`, { filename: APP_FILE })(
    ...names.map((n) => globals[n])
  );
  await settle();

  const $ = (id) => document.getElementById(id);
  return {
    $,
    document,
    window,
    storage,
    sounds,
    requests,
    eventSources,
    registeredWorkers,
    settle,
    get simulator() {
      return simulators[0];
    },
    text: (id) => $(id).textContent,
    hidden: (id) => $(id).classList.contains('hidden'),
    async click(target) {
      const el = typeof target === 'string' ? $(target) : target;
      const event = await el.fire('click');
      await settle();
      return event;
    },
    tick: () => intervals.forEach(({ fn }) => fn()),
    intervalCount: () => intervals.size,
    links: (el) => el.descendants().filter((n) => n.tagName === 'A').map((a) => a.getAttribute('href')),
    close: () => simulators.forEach((s) => s.destroy()),
  };
}

module.exports = { openApp };
