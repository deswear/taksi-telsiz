// Every simulated unit of one exercise and the requests that wait: /teams.html#<exercise id>
import { TEXT } from './drill-text.js';

const POLL_MS = 1000;
// What the team can do next, by what it is doing now.
const ACTIONS = { asked: ['accept', 'decline'], on_the_way: ['arrived'], on_site: ['finished'] };

const byId = (id) => document.getElementById(id);
const exerciseId = () => location.hash.slice(1);
let lang = (navigator.language || '').startsWith('tr') ? 'tr' : 'en';
let exercise = null;
let drawn = '';

function element(tag, text, className = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

async function refresh() {
  const id = exerciseId();
  try {
    const res = await fetch(`/api/drill/exercises/${id}`);
    if (id !== exerciseId()) return;
    if (!res.ok && res.status !== 404) throw new Error();
    const next = res.ok ? (await res.json()).exercise : null;
    // A slow answer must not bring back a state that a newer one has replaced.
    if (next && exercise?.id === next.id && next.server_time < exercise.server_time) return;
    exercise = next;
    byId('drillError').hidden = true;
  } catch (_) {
    byId('drillError').textContent = TEXT[lang].offline;
    byId('drillError').hidden = false;
  }
  render();
}

async function act(drillId, action, unitId) {
  await fetch(`/api/drill/requests/${drillId}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ unit_id: unitId }),
  }).catch(() => {});
  await refresh();
}

function caseLine({ priority, people_count }) {
  return TEXT[lang].caseLine(priority.slice(0, 2), people_count);
}

function unitRow({ id, district, state, drill }) {
  const row = document.createElement('li');
  const buttons = element('div', '', 'actions');
  for (const action of ACTIONS[state] || []) {
    const button = element('button', TEXT[lang][action], action === 'decline' ? 'btn-secondary' : 'btn-primary');
    button.type = 'button';
    button.id = `${id}-${action}`;
    button.setAttribute('aria-label', `${district}: ${TEXT[lang][action]}`);
    button.addEventListener('click', () => act(drill.id, action, id));
    buttons.append(button);
  }
  row.append(element('span', district), element('span', TEXT[lang].states[state], `unit-state ${state}`), element('span', drill ? caseLine(drill) : ''), buttons);
  return row;
}

function render() {
  // Drawn again only after a change, so a button does not vanish under the pointer every second.
  const shown = JSON.stringify([lang, exercise?.units.map(({ state, drill }) => [state, drill?.id]), exercise?.waiting.map(({ id }) => id)]);
  if (shown === drawn) return;
  drawn = shown;

  const text = TEXT[lang];
  const focused = document.activeElement?.id;
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = text[el.dataset.i18n]; });
  document.querySelectorAll('.lang-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.lang === lang));
  byId('ended').hidden = Boolean(exercise);
  byId('teams').hidden = !exercise;
  if (!exercise) return;

  byId('queueEmpty').hidden = exercise.waiting.length > 0;
  byId('queue').replaceChildren(...exercise.waiting.map((drill) => element('li', caseLine(drill))));
  for (const kind of ['rescue', 'vehicle']) {
    const units = exercise.units.filter((unit) => unit.kind === kind);
    byId(`${kind}Free`).textContent = text.freeCount(units.filter(({ state }) => state === 'free').length, units.length);
    byId(`${kind}Units`).replaceChildren(...units.map(unitRow));
  }
  if (focused) byId(focused)?.focus();
}

document.querySelectorAll('.lang-btn').forEach((btn) =>
  btn.addEventListener('click', () => {
    lang = btn.dataset.lang;
    render();
  })
);
window.addEventListener('hashchange', refresh);
refresh();
setInterval(refresh, POLL_MS);
