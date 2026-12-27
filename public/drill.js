// One drill, seen from the reporting side and the team side. The address holds the drill:
//   /drill.html#<id>        both sides next to each other
//   /drill.html#<id>/team   the team side alone, for a second tab or a phone
import { TEXT, factLines, unitName } from './drill-text.js';

const POLL_MS = 1000;
const EXAMPLES = {
  rescue: { priority: 'P1_LIFE_THREAT', people_count: 2, accessible: false, lat: 41.0256, lng: 29.0155, shelter_id: 'SH-IST-006' },
  vehicle: { priority: 'P2_VULNERABLE_EVAC', people_count: 2, accessible: true, lat: 40.9903, lng: 29.0236, shelter_id: 'SH-IST-002' },
};

const byId = (id) => document.getElementById(id);
let lang = (navigator.language || '').startsWith('tr') ? 'tr' : 'en';
let drill = null;
let clockOffset = 0;
let ended = false;

function address() {
  const [id, view] = location.hash.slice(1).split('/');
  return { id: /^[0-9a-f]{32}$/.test(id) ? id : '', teamOnly: view === 'team' };
}

async function call(path, body) {
  const res = await fetch(`/api/drill/requests${path}`, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data.drill;
}

function show(next) {
  // A slow answer must not bring back a state that a newer one has replaced.
  if (next.id !== address().id || (drill && drill.id === next.id && next.server_time < drill.server_time)) return;
  drill = next;
  clockOffset = next.server_time - Date.now();
  render();
}

async function refresh() {
  const { id } = address();
  if (!id || ended) return;
  try {
    show(await call(`/${id}`));
    showError('');
  } catch (err) {
    ended = err.status === 404;
    if (ended) render();
    else showError(TEXT[lang].offline);
  }
}

async function act(action) {
  try {
    show(await call(`/${drill.id}/${action}`, { unit_id: drill.unit?.id }));
  } catch (_) {
    await refresh();
  }
}

async function startExample(kind) {
  try {
    const { id } = await call('', EXAMPLES[kind]);
    location.hash = id;
  } catch (err) {
    showError(TEXT[lang][err.status === 429 ? 'tooMany' : 'offline']);
  }
}

function showError(message) {
  byId('drillError').textContent = message;
  byId('drillError').hidden = !message;
}

function setStatus(el, text, status) {
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('done', ['accepted', 'arrived', 'finished'].includes(status));
  el.classList.toggle('stuck', status === 'no_answer');
}

function renderLog(text) {
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  byId('drillLog').replaceChildren(
    ...drill.log.map((step) => {
      const row = document.createElement('li');
      const when = document.createElement('time');
      when.textContent = time.format(step.at);
      const what = document.createElement('span');
      what.textContent = text.events[step.event](unitName(step.unit, lang));
      row.append(when, what);
      return row;
    })
  );
}

function renderCountdown() {
  if (drill?.status !== 'offered') return;
  const seconds = Math.max(0, Math.ceil((drill.offer_expires_at - Date.now() - clockOffset) / 1000));
  setStatus(byId('teamStatus'), TEXT[lang].teamOffered(seconds), 'offered');
}

function renderTeamLink() {
  const link = `${location.origin}/drill.html#${drill.id}/team`;
  if (byId('teamLink').href === link) return;
  byId('teamLink').href = link;
  const qr = window.qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  byId('teamQr').src = qr.createDataURL(4, 8);
}

function render() {
  const text = TEXT[lang];
  const { id, teamOnly } = address();
  document.documentElement.lang = lang;
  document.body.classList.toggle('team-only', teamOnly);
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = text[el.dataset.i18n]; });
  document.querySelectorAll('.lang-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.lang === lang));
  byId('start').hidden = Boolean(id) && !ended;
  byId('startMessage').textContent = ended ? text.ended : '';
  byId('drill').hidden = !id || ended || !drill;
  if (byId('drill').hidden) return;

  const { status, unit } = drill;
  setStatus(byId('reportStatus'), text.report[status](unitName(unit, lang), drill.queue_position), status);
  byId('retryBtn').hidden = status !== 'no_answer';
  byId('requestFacts').replaceChildren(
    ...factLines(drill, lang).flatMap(([label, value]) => {
      const term = document.createElement('dt');
      term.textContent = label;
      const detail = document.createElement('dd');
      detail.textContent = value;
      return [term, detail];
    })
  );
  renderLog(text);

  byId('teamUnit').textContent = unit ? `${unitName(unit, lang)}, ${unit.distance_km} km` : '';
  if (status === 'offered') renderCountdown();
  else setStatus(byId('teamStatus'), text.team[status], status);
  byId('acceptBtn').hidden = status !== 'offered';
  byId('declineBtn').hidden = status !== 'offered';
  byId('arrivedBtn').hidden = status !== 'accepted';
  byId('finishedBtn').hidden = status !== 'arrived';
  byId('teamListRow').hidden = !drill.exercise_id;
  byId('teamList').href = `/teams.html#${drill.exercise_id}`;
  byId('teamQr').alt = text.qrAlt;
  renderTeamLink();
}

document.querySelectorAll('.lang-btn').forEach((btn) =>
  btn.addEventListener('click', () => {
    lang = btn.dataset.lang;
    render();
  })
);
document.querySelectorAll('[data-example]').forEach((btn) =>
  btn.addEventListener('click', () => startExample(btn.dataset.example))
);
byId('acceptBtn').addEventListener('click', () => act('accept'));
byId('declineBtn').addEventListener('click', () => act('decline'));
byId('arrivedBtn').addEventListener('click', () => act('arrived'));
byId('finishedBtn').addEventListener('click', () => act('finished'));
byId('retryBtn').addEventListener('click', () => act('retry'));
window.addEventListener('hashchange', () => {
  drill = null;
  ended = false;
  showError('');
  render();
  refresh();
});

render();
refresh();
setInterval(refresh, POLL_MS);
setInterval(renderCountdown, 250);
