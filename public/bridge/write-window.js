// The one write this site shares: a drill request from AfetTelsiz's assistant.
//
// It runs in a window on this site. The visitor sees what will be sent and confirms or cancels
// there, so the calling assistant can never open a drill on its own.
import { TEXT, factLines } from '../drill-text.js';

const CALLERS = ['https://afet-telsiz-adk-382722681382.europe-west1.run.app'];

export const requestDrillUnit = {
  name: 'request_drill_unit',
  description:
    'Open one drill request at the TaksiTelsiz drill desk. P1 goes to a simulated rescue team, P2 and P3 to a simulated evacuation vehicle. Nobody is really sent. A window opens on this site, where the visitor checks the request and confirms or cancels. Send only these fields, never the report text or a name. Returns ok true with drill_url and team_url, or ok false with the reason.',
  effect: 'irreversible',
  availability: 'bridge',
  callerOrigins: CALLERS,
  confirmsInWindow: true,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['priority', 'people_count', 'accessible', 'lat', 'lng', 'shelter_id'],
    properties: {
      priority: { type: 'string', enum: ['P1_LIFE_THREAT', 'P2_VULNERABLE_EVAC', 'P3_GENERAL_EVAC'], description: 'Triage priority from AfetTelsiz.' },
      people_count: { type: 'integer', minimum: 1, maximum: 500, description: 'Number of people.' },
      accessible: { type: 'boolean', description: 'True when wheelchair access is needed.' },
      lat: { type: 'number', minimum: 40.7, maximum: 41.7, description: 'Latitude in Istanbul from the triage result.' },
      lng: { type: 'number', minimum: 27.9, maximum: 30, description: 'Longitude in Istanbul from the triage result.' },
      shelter_id: { type: 'string', minLength: 3, maxLength: 40, description: 'Assembly area id from the triage result.' },
    },
  },
  execute: (args, context) => new Promise((resolve) => showWindow(args, context, resolve)),
};

function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showWindow(args, context, resolve) {
  document.title = 'TaksiTelsiz drill desk';
  for (const file of ['voice-demo.css', 'drill.css']) {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = new URL(`../${file}`, import.meta.url).href;
    document.head.append(sheet);
  }
  const box = element('main', '', 'drill-window');
  const facts = element('dl', '', 'drill-facts');
  for (const [label, value] of factLines(args, 'en')) facts.append(element('dt', label), element('dd', value));
  const problem = element('p', '', 'status-line sos');
  problem.setAttribute('role', 'alert');
  const confirm = element('button', 'Send to the drill desk', 'btn-primary');
  const cancel = element('button', 'Cancel', 'btn-secondary');
  const actions = element('div', '', 'actions');
  actions.append(confirm, cancel);
  box.append(
    element('h1', 'TaksiTelsiz drill desk'),
    element('p', TEXT.en.notice, 'drill-notice'),
    element('p', `The assistant on ${new URL(context.callerOrigin).host} asks to send this request:`),
    facts,
    problem,
    actions
  );
  document.body.append(box);
  confirm.focus();

  cancel.addEventListener('click', () => {
    resolve({ ok: false, reason: 'The visitor cancelled in the TaksiTelsiz window. Nothing was sent.' });
  });
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    cancel.disabled = true;
    try {
      const res = await fetch('/api/drill/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const drillUrl = new URL(`../drill.html#${data.drill.id}`, import.meta.url).href;
      resolve({
        ok: true,
        simulated: true,
        offered_to: `${data.drill.unit.kind} unit in ${data.drill.unit.district}`,
        drill_url: drillUrl,
        team_url: `${drillUrl}/team`,
        note: 'Drill only. Nobody was sent. Each unit has 10 seconds to accept before the next one is asked. In a real emergency call 112.',
      });
    } catch (err) {
      problem.textContent = `Not sent: ${err.message}`;
      confirm.disabled = false;
      cancel.disabled = false;
    }
  });
}
