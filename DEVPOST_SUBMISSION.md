# Twilio Voice AI Hackathon — Devpost Submission Packet

**Track:** Track 1 — Voice AI Agent / Utility Hotline  
**Project Name:** TaksiTelsiz Voice Dispatch  
**Tagline:** Real-time Turkish/English taxi dispatch and silent-SOS hotline built on Twilio ConversationRelay, Google Gemini, and zero-dependency Node.js SSE.  
**Deadline:** January 25, 2027 (5:00 PM PT)  
**Live Deployment (Google Cloud Run):**
- Cockpit / PWA: https://taksi-telsiz-382722681382.europe-west1.run.app/
- Interactive Voice AI Judge Simulator: https://taksi-telsiz-382722681382.europe-west1.run.app/voice-demo.html
- Twilio Voice Webhook: `POST https://taksi-telsiz-382722681382.europe-west1.run.app/api/voice/twiml`

---

## Copy-Paste Devpost Fields (EN)

### Inspiration
Small taxi stands and neighborhood dispatch offices still rely on manual radio calls (such as Zello) and WhatsApp location drops. Drivers write down street names while moving, unfair queue jumping happens, and late-night drivers lack a one-step emergency SOS alert connected to nearby peers. When a passenger calls by phone, someone has to stay glued to a desk repeating addresses onto the radio.

### What It Does
**TaksiTelsiz Voice Dispatch** adds a real-time phone agent on top of our live zero-dependency Node.js SSE + PWA taxi dispatch engine:
- **Caller phones in (Turkish or English):** Twilio ConversationRelay handles live speech recognition and voice synthesis over a single native RFC 6455 WebSocket (`/ws/conversation-relay`).
- **Structured intent extraction with Gemini:** `gemini-3.8-flash` extracts `intent` (`dispatch`, `sos`, `clarify`, `cancel`), `address`, `urgency`, `landmark`, and a short spoken reply in JSON mode — with an automatic deterministic fallback parser if the LLM times out or returns malformed output.
- **Fair FIFO or Nearest-Vehicle Dispatch:** Normal pickups go through `DURAKTAYIM -> BOS` FIFO station order with a 10-second auto-offer timeout and automatic handoff to the next driver.
- **Instant Emergency SOS:** Pressing DTMF `9` or speaking an emergency phrase (accident, earthquake, injury, help) switches dispatch mode to `nearest`, opens a live SOS alert with nearest-peer distances, and pushes it over SSE to all active driver and dispatcher screens.
- **Automated SMS / WhatsApp Confirmations (Twilio Messaging):** On call dispatch and again when a driver accepts (`job_updated: ACCEPTED`), the passenger receives a confirmation containing the driver's plate and a live Google Maps link (clean dry-run preview when Twilio messaging env vars are unset).
- **One-Click Judge Outbound Call ("Call My Phone"):** `/voice-demo.html` includes a rate-limited (`3 / 10 min per IP`) outbound trigger (`POST /api/voice/outbound-call`) so judges can dial themselves from the browser and test the full ConversationRelay flow.
- **No-Phone Judge Simulator:** `/voice-demo.html` lets judges test Turkish, English, and SOS call flows live against the same engine and watch the SSE event stream update in real time.

### How We Built It
- **Backend:** Zero-dependency Node.js 20+ HTTP server (`src/server.js`), dispatch state machine (`src/dispatchEngine.js`), Turkish/Yandex/Google coordinate parser (`src/addressParser.js`), and native RFC 6455 WebSocket + Twilio bridge (`src/voiceBridge.js`).
- **Voice & Security:** `POST /api/voice/twiml` returns XML-escaped `<ConversationRelay>` TwiML and validates `X-Twilio-Signature` (HMAC-SHA1) with `crypto.timingSafeEqual` whenever `TWILIO_AUTH_TOKEN` is configured.
- **AI Extraction:** REST call to `gemini-3.8-flash` with `responseMimeType: "application/json"`, 6-second abort timeout, strict field validation, and zero-crash deterministic fallback.
- **Live Client:** SSE (`/api/events`) driving the driver/dispatcher PWA (`/`) and the frameless Voice AI simulator (`/voice-demo.html`).

### Challenges We Ran Into
- Keeping zero external npm dependencies meant writing a compliant RFC 6455 WebSocket frame parser/encoder (masked client frames, ping/pong, close, frame size cap) from Node's built-in `crypto` and `http` upgrade hooks.
- Yandex Maps links encode longitude before latitude (`ll=lng,lat`) while Google Maps uses `lat,lng`; handling both reliably prevents dispatching cabs into the wrong district.
- Preventing double-assignment or silent hangs during emergency calls required pairing `nearest` routing with the 10-second offer expiry timer and automatic fallback.

### Accomplishments We're Proud Of
- All dispatch, address parsing, Twilio signature verification, Gemini fallback, and raw TCP WebSocket handshake/prompt/DTMF flows run with Node's standard library alone and pass automated `node --test` checks.
- Clean fail-safe design: even if Gemini is unavailable or unconfigured, callers still receive structured dispatch and SOS handling.

### What's Next
- Persist dispatch state and call audit records to PostgreSQL/BigQuery for multi-stand deployments.
- Connect the emergency intake layer directly to **AfetTelsiz ADK** (Google ADK + BigQuery shelter lookup) for regional evacuation scenarios.

---

## 3-Minute Demo Video Script

| Time | Screen | Narration / Action |
|---|---|---|
| `0:00–0:25` | `/` Driver & Dispatcher PWA | Show the fair FIFO queue (`DURAKTAYIM -> BOS`), live SSE status, and the problem of manual radio/WhatsApp dispatch. |
| `0:25–1:10` | Live phone call (or `/voice-demo.html`) | Trigger the Turkish pickup scenario (*"Taksim İstiklal Caddesi No 42 önünden acil taksi lazım"*). Show Gemini JSON extraction, driver plate assignment, and the 10-second offer card appearing immediately on the driver screen. |
| `1:10–1:45` | English call flow | Trigger *"Please send a taxi to Galata Tower entrance"*. Show bilingual response and automatic map links. |
| `1:45–2:25` | Emergency SOS & DTMF `9` | Trigger *"Kadıköy İskele önünde trafik kazası oldu acil yardım gönderin"* (or DTMF `9` over Twilio). Show `nearest` dispatch + red SOS banner with nearest peer vehicles. |
| `2:25–3:00` | Architecture & tests | Briefly show `src/voiceBridge.js` (`timingSafeEqual` signature check, RFC 6455 WebSocket, Gemini fallback) and run `npm test`. |

---

## Connecting a Real Twilio Phone Number (3 Steps)

1. Live instance is already deployed on Google Cloud Run (`https://taksi-telsiz-382722681382.europe-west1.run.app`) with `PUBLIC_BASE_URL` and `GEMINI_MODEL=gemini-3.8-flash` configured. Add secrets (`GEMINI_API_KEY`, `TWILIO_AUTH_TOKEN`, `TWILIO_ACCOUNT_SID`, `TWILIO_PHONE_NUMBER`, and optional `TWILIO_WHATSAPP_FROM`) in Cloud Run or deploy your own via [render.yaml](render.yaml).
2. In the Twilio Console, open your voice-enabled phone number and set **A Call Comes In (Webhook)** to `POST https://taksi-telsiz-382722681382.europe-west1.run.app/api/voice/twiml`.
3. Call the Twilio number (or use `/voice-demo.html` **Call My Phone**). Twilio opens `wss://taksi-telsiz-382722681382.europe-west1.run.app/ws/conversation-relay`, streams transcripts to Gemini, and pushes live jobs and SOS alerts to `/` and `/voice-demo.html`.
