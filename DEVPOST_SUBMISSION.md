# Twilio Voice AI Hackathon — Devpost Submission Packet

**Track:** Track 1 — Voice AI Agent / Utility Hotline  
**Project Name:** TaksiTelsiz Voice Dispatch  
**Tagline:** A phone line that takes taxi requests in Turkish or English and puts them on the drivers' screens, built on Twilio ConversationRelay and Gemini.  
**Deadline:** January 25, 2027 (5:00 PM PT)  
**Live Deployment (Google Cloud Run):**
- Cockpit / PWA: https://taksi-telsiz-382722681382.europe-west1.run.app/
- Interactive Voice AI Judge Simulator: https://taksi-telsiz-382722681382.europe-west1.run.app/voice-demo.html
- Twilio Voice Webhook: `POST https://taksi-telsiz-382722681382.europe-west1.run.app/api/voice/twiml`

---

## Copy-Paste Devpost Fields (EN)

### Inspiration
Small taxi stands and neighborhood dispatch offices still rely on manual radio calls (such as Zello) and WhatsApp location drops. Drivers write down street names while moving, unfair queue jumping happens, and late-night drivers lack a one-step emergency SOS alert connected to nearby peers. When a passenger calls by phone, someone has to stay glued to a desk repeating addresses onto the radio.

### What Is New in the Submission Period
TaksiTelsiz started in November 2026 as a browser-only taxi radio and dispatch board. Everything about the phone was added after the submission period opened on December 1, 2026: the Twilio ConversationRelay bridge, Gemini intent extraction, the emergency key, message confirmations, the outbound "Call My Phone" trigger, and the voice console.

### What It Does
**TaksiTelsiz Voice Dispatch** adds a real-time phone agent on top of our live zero-dependency Node.js SSE + PWA taxi dispatch engine:
- **Caller phones in (Turkish or English):** callers from Turkish numbers are greeted in Turkish and everyone else in English; pressing `1` or `2` switches the language mid-call. Twilio ConversationRelay handles live speech recognition and voice synthesis over a single native RFC 6455 WebSocket (`/ws/conversation-relay`).
- **Structured intent extraction with Gemini:** a Gemini Flash model extracts `intent` (`dispatch`, `sos`, `status`, `clarify`, `cancel`), `address`, `urgency`, `landmark`, and a short spoken reply in JSON mode — with an automatic deterministic fallback parser if the LLM times out or returns malformed output.
- **Fair FIFO or Nearest-Vehicle Dispatch:** Normal pickups go through `DURAKTAYIM -> BOS` FIFO station order with a 10-second auto-offer timeout and automatic handoff to the next driver.
- **Instant Emergency SOS:** Pressing DTMF `9` or speaking an emergency phrase (accident, earthquake, injury, help) switches dispatch mode to `nearest`, opens a live SOS alert with nearest-peer distances, and pushes it over SSE to all active driver and dispatcher screens.
- **Automated SMS / WhatsApp Confirmations (Twilio Messaging):** On call dispatch and again when a driver accepts (`job_updated: ACCEPTED`), the server sends the caller a confirmation with the driver's plate and a Google Maps link. Only calls signed by Twilio can trigger a message; the browser simulator shows a preview. Delivery to US numbers depends on carrier registration (A2P 10DLC) of the sending number.
- **One-Click Judge Outbound Call ("Call My Phone"):** `/voice-demo.html` lets judges have the agent call them. To keep it from being abused it is limited to 3 calls per 10 minutes per IP, 3 per day per phone number, 30 per day in total, +1 / +44 / +90 numbers, and 5 minutes per call.
- **No-Phone Judge Simulator:** `/voice-demo.html` lets judges test Turkish, English, and SOS call flows live against the same engine and watch the SSE event stream update in real time.

### How We Built It
- **Backend:** Zero-dependency Node.js 20+ HTTP server (`src/server.js`), dispatch state machine (`src/dispatchEngine.js`), Turkish/Yandex/Google coordinate parser (`src/addressParser.js`), and native RFC 6455 WebSocket + Twilio bridge (`src/voiceBridge.js`).
- **Voice & Security:** `POST /api/voice/twiml` returns XML-escaped `<ConversationRelay>` TwiML and validates `X-Twilio-Signature` (HMAC-SHA1) with `crypto.timingSafeEqual` whenever `TWILIO_AUTH_TOKEN` is configured.
- **AI Extraction:** REST call to a Gemini Flash model (set by `GEMINI_MODEL`) with `responseMimeType: "application/json"`, 6-second abort timeout, strict field validation, and zero-crash deterministic fallback.
- **Live Client:** SSE (`/api/events`) driving the driver/dispatcher PWA (`/`) and the frameless Voice AI simulator (`/voice-demo.html`).

### Challenges We Ran Into
- Keeping zero external npm dependencies meant writing a compliant RFC 6455 WebSocket frame parser/encoder (masked client frames, ping/pong, close, frame size cap) from Node's built-in `crypto` and `http` upgrade hooks.
- Yandex Maps links encode longitude before latitude (`ll=lng,lat`) while Google Maps uses `lat,lng`; handling both reliably prevents dispatching cabs into the wrong district.
- Preventing double-assignment or silent hangs during emergency calls required pairing `nearest` routing with the 10-second offer expiry timer and automatic fallback.

### Accomplishments We're Proud Of
- Dispatch, address parsing, Twilio signature checks, the Gemini fallback and the WebSocket call flow run on Node's standard library alone and are covered by 91 automated tests. The tests replace Twilio and Gemini with mocks.
- If Gemini times out or is unreachable, a rule-based parser takes over, so the caller still gets an answer.

### What's Next
- Persist dispatch state and call audit records to PostgreSQL/BigQuery for multi-stand deployments.
- Connect the emergency intake layer directly to **AfetTelsiz ADK** (Google ADK + BigQuery shelter lookup) for regional evacuation scenarios.

---

### Testing Instructions (paste into Devpost)
1. **Call the hotline:** `[TWILIO NUMBER - ADD BEFORE SUBMITTING]`. You will be greeted in English. Say "I need a taxi at Galata Tower". Interrupt the agent if you like. Then ask "Where is my taxi?" or say "cancel it".
2. **Press 9** during the call to raise the emergency alert.
3. **Prefer to be called?** Open https://taksi-telsiz-382722681382.europe-west1.run.app/voice-demo.html, enter your number under "Live Outbound Judge Call" and press "Call My Phone".
4. Keep the same page open during the call to watch the request reach the taxis on the radar. No login is needed.

This is a demo fleet: no real taxi or emergency service is contacted.

---

## Demo Video Script (under 3 minutes)

The contest page asks for a live call in the first 10 to 15 seconds. The rules require an English translation of anything that is not in English, so Turkish speech needs English subtitles.


| Time | Screen | Narration / Action |
|---|---|---|
| `0:00–0:15` | Phone on speaker next to `/voice-demo.html` | Dial the hotline. Say *"I need a taxi at Galata Tower."* The agent answers and the request appears on the radar. |
| `0:15–0:40` | Same call | Interrupt the agent mid-sentence and ask *"Where is my taxi?"* |
| `0:40–1:00` | `/` dispatcher view | Say who this is for: small taxi stands where one person repeats addresses onto the radio. Show the driver's 10-second offer. |
| `1:00–1:35` | Second call, press `1` | Turkish pickup: *"Taksim İstiklal Caddesi 42 numaraya taksi istiyorum."* English subtitles on screen. |
| `1:35–2:05` | Same call, press `9` | Emergency alert opens and the nearest vehicle is picked. |
| `2:05–2:35` | `src/voiceBridge.js` | ConversationRelay, Gemini, the rule-based fallback, Twilio signature check. |
| `2:35–2:50` | Hotline number on screen | Close with the number. |

---

## Connecting a Real Twilio Phone Number (3 Steps)

1. Live instance is already deployed on Google Cloud Run (`https://taksi-telsiz-382722681382.europe-west1.run.app`) with `PUBLIC_BASE_URL` and `GEMINI_MODEL` configured. Add secrets (`GEMINI_API_KEY`, `TWILIO_AUTH_TOKEN`, `TWILIO_ACCOUNT_SID`, `TWILIO_PHONE_NUMBER`, optional `TWILIO_WHATSAPP_FROM`, `OUTBOUND_DAILY_LIMIT` and `OUTBOUND_ALLOWED_PREFIXES`) in Cloud Run or deploy your own via [render.yaml](render.yaml).
2. In the Twilio Console, open your voice-enabled phone number and set **A Call Comes In (Webhook)** to `POST https://taksi-telsiz-382722681382.europe-west1.run.app/api/voice/twiml`.
3. Call the Twilio number (or use `/voice-demo.html` **Call My Phone**). Run a single Cloud Run instance (`--max-instances 1`), because calls, jobs and call limits are kept in memory. Twilio opens `wss://taksi-telsiz-382722681382.europe-west1.run.app/ws/conversation-relay`, streams transcripts to Gemini, and pushes live jobs and SOS alerts to `/` and `/voice-demo.html`.
