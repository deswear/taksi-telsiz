'use strict';

const crypto = require('crypto');
const { URL } = require('url');
const { parseAddressInput, isValidLatLng } = require('./addressParser');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_FRAME_BYTES = 65_536;
const MAX_VOICE_LOGS = 50;
const MAX_CONFIRMATION_LOGS = 50;
const MAX_CALL_SESSIONS = 200;
const MAX_HISTORY_TURNS = 12;
const E164_RE = /^\+[1-9]\d{7,14}$/;

function isValidE164(phone) {
  return typeof phone === 'string' && E164_RE.test(phone.trim());
}

function createRateLimiter({ windowMs = 10 * 60 * 1000, maxRequests = 3 } = {}) {
  const hits = new Map();
  return function checkLimit(key, now = Date.now()) {
    const id = String(key || 'unknown');
    const cutoff = now - windowMs;
    const prev = (hits.get(id) || []).filter((ts) => ts > cutoff);
    if (prev.length >= maxRequests) {
      hits.set(id, prev);
      const retryAfterSec = Math.max(1, Math.ceil((prev[0] + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    prev.push(now);
    hits.set(id, prev);
    if (hits.size > 500) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey !== undefined) hits.delete(oldestKey);
    }
    return { allowed: true, remaining: Math.max(0, maxRequests - prev.length), retryAfterSec: 0 };
  };
}

const DEFAULT_OUTBOUND_PREFIXES = ['+1', '+44', '+90'];
const MAX_RELAY_SESSION_MS = 5 * 60 * 1000;

// Turkish numbers get a Turkish line, everyone else an English one. Callers can switch with 1 / 2.
function languageForPhone(phone) {
  return String(phone || '').trim().startsWith('+90') ? 'tr' : 'en';
}

function maskPhone(phone) {
  const clean = String(phone || '').trim();
  if (clean.length < 7) return clean;
  return `${clean.slice(0, 3)}${'*'.repeat(clean.length - 5)}${clean.slice(-2)}`;
}

function parseOutboundPrefixes(raw) {
  const list = String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => /^\+\d{1,14}$/.test(item));
  return list.length > 0 ? list : DEFAULT_OUTBOUND_PREFIXES;
}

function recordConfirmationLog(confirmationLogs, entry) {
  if (!Array.isArray(confirmationLogs)) return;
  confirmationLogs.unshift(entry);
  if (confirmationLogs.length > MAX_CONFIRMATION_LOGS) {
    confirmationLogs.length = MAX_CONFIRMATION_LOGS;
  }
}

function buildConfirmationMessage(job, eventKind = 'offered', language = 'tr') {
  const driver =
    eventKind === 'accepted'
      ? (job.assignedDriverName || job.offeredDriverName || 'Taksi')
      : (job.offeredDriverName || 'Sıradaki araç');
  const mapUrl =
    (job.parsedAddress && job.parsedAddress.maps && job.parsedAddress.maps.googleUrl) ||
    `https://maps.google.com/?q=${encodeURIComponent(job.customerText || '')}`;

  if (language === 'en') {
    if (eventKind === 'accepted') {
      return `TaksiTelsiz Confirmed: ${driver} accepted your pickup at ${job.customerText}. Map: ${mapUrl}`;
    }
    return `TaksiTelsiz Request (${job.id}): ${driver} was offered your pickup at ${job.customerText}. Map: ${mapUrl}`;
  }

  if (eventKind === 'accepted') {
    return `TaksiTelsiz Onayı: ${driver} ${job.customerText} talebinizi kabul etti ve yola çıktı. Harita: ${mapUrl}`;
  }
  return `TaksiTelsiz Çağrısı (${job.id}): ${job.customerText} için ${driver} aracına iş iletildi. Harita: ${mapUrl}`;
}

async function sendTwilioConfirmation({ to, body, channel = 'sms', options = {}, confirmationLogs = null }) {
  const normalizedTo = String(to || '').trim();
  const normalizedChannel = channel === 'whatsapp' ? 'whatsapp' : 'sms';
  const safeBody = String(body || '').trim().slice(0, 1000);

  if (!isValidE164(normalizedTo)) {
    const errRes = {
      sent: false,
      mode: 'skipped',
      channel: normalizedChannel,
      to: normalizedTo,
      body: safeBody,
      error: 'Geçersiz E.164 telefon numarası',
      createdAt: Date.now(),
    };
    recordConfirmationLog(confirmationLogs, errRes);
    return errRes;
  }

  const accountSid = options.twilioAccountSid !== undefined ? options.twilioAccountSid : process.env.TWILIO_ACCOUNT_SID;
  const authToken = options.twilioAuthToken !== undefined ? options.twilioAuthToken : process.env.TWILIO_AUTH_TOKEN;
  const fromRaw =
    normalizedChannel === 'whatsapp'
      ? (options.twilioWhatsappFrom !== undefined ? options.twilioWhatsappFrom : process.env.TWILIO_WHATSAPP_FROM)
      : (options.twilioSmsFrom !== undefined ? options.twilioSmsFrom : process.env.TWILIO_PHONE_NUMBER);
  const fetchFn = options.fetchFn || globalThis.fetch;

  if (!accountSid || !authToken || !fromRaw || typeof fetchFn !== 'function') {
    const dryRes = {
      sent: false,
      mode: 'dry-run',
      channel: normalizedChannel,
      to: normalizedTo,
      body: safeBody,
      createdAt: Date.now(),
    };
    recordConfirmationLog(confirmationLogs, dryRes);
    return dryRes;
  }

  const formatAddr = (addr) => {
    const clean = String(addr).trim();
    if (normalizedChannel === 'whatsapp') {
      return clean.startsWith('whatsapp:') ? clean : `whatsapp:${clean}`;
    }
    return clean;
  };

  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const basicAuth = Buffer.from(`${accountSid}:${authToken}`, 'utf8').toString('base64');
  const form = new URLSearchParams({
    To: formatAddr(normalizedTo),
    From: formatAddr(fromRaw),
    Body: safeBody,
  }).toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const resp = await fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
      signal: controller.signal,
    });
    const data = resp && typeof resp.json === 'function' ? await resp.json() : {};
    if (!resp || !resp.ok) {
      const failRes = {
        sent: false,
        mode: 'error',
        channel: normalizedChannel,
        to: normalizedTo,
        body: safeBody,
        error: (data && data.message) || `Twilio HTTP ${resp ? resp.status : 'error'}`,
        createdAt: Date.now(),
      };
      recordConfirmationLog(confirmationLogs, failRes);
      return failRes;
    }
    const okRes = {
      sent: true,
      mode: 'live',
      sid: data.sid || '',
      channel: normalizedChannel,
      to: normalizedTo,
      body: safeBody,
      createdAt: Date.now(),
    };
    recordConfirmationLog(confirmationLogs, okRes);
    return okRes;
  } catch (err) {
    const errRes = {
      sent: false,
      mode: 'error',
      channel: normalizedChannel,
      to: normalizedTo,
      body: safeBody,
      error: err && err.message ? err.message : 'Twilio mesaj hatası',
      createdAt: Date.now(),
    };
    recordConfirmationLog(confirmationLogs, errRes);
    return errRes;
  } finally {
    clearTimeout(timer);
  }
}

async function triggerOutboundJudgeCall({ to, twimlUrl, twiml, options = {} }) {
  const normalizedTo = String(to || '').trim();
  if (!isValidE164(normalizedTo)) {
    const err = new Error('Geçerli bir uluslararası telefon numarası girin (ör. +905551112233)');
    err.statusCode = 400;
    throw err;
  }

  const accountSid = options.twilioAccountSid !== undefined ? options.twilioAccountSid : process.env.TWILIO_ACCOUNT_SID;
  const authToken = options.twilioAuthToken !== undefined ? options.twilioAuthToken : process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = options.twilioSmsFrom !== undefined ? options.twilioSmsFrom : process.env.TWILIO_PHONE_NUMBER;
  const fetchFn = options.fetchFn || globalThis.fetch;

  if (!accountSid || !authToken || !fromNumber || typeof fetchFn !== 'function') {
    return {
      initiated: false,
      mode: 'dry-run',
      to: normalizedTo,
      twimlUrl,
      message:
        'Twilio outbound kimlik bilgileri tanımlı değil; dry-run modunda arama isteği doğrulandı. Canlı arama için TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN ve TWILIO_PHONE_NUMBER ekleyin.',
    };
  }

  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Calls.json`;
  const basicAuth = Buffer.from(`${accountSid}:${authToken}`, 'utf8').toString('base64');
  const formFields = {
    To: normalizedTo,
    From: fromNumber,
    TimeLimit: String(Math.round(MAX_RELAY_SESSION_MS / 1000)),
  };
  const inlineTwiml = typeof twiml === 'string' ? twiml.trim() : '';
  if (inlineTwiml) {
    formFields.Twiml = inlineTwiml;
  } else {
    formFields.Url = twimlUrl;
  }
  const form = new URLSearchParams(formFields).toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const resp = await fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
      signal: controller.signal,
    });
    const data = resp && typeof resp.json === 'function' ? await resp.json() : {};
    if (!resp || !resp.ok) {
      const err = new Error((data && data.message) || `Twilio HTTP ${resp ? resp.status : 'error'}`);
      err.statusCode = 502;
      throw err;
    }
    return {
      initiated: true,
      mode: 'live',
      callSid: data.sid || '',
      to: normalizedTo,
      twimlUrl,
      deliveryMode: inlineTwiml ? 'inline-twiml' : 'webhook-url',
    };
  } finally {
    clearTimeout(timer);
  }
}

function attachDriverAcceptNotifications(engine, options = {}) {
  const confirmationLogs = Array.isArray(options.confirmationLogs) ? options.confirmationLogs : [];
  const messagingJobs = options.messagingJobs || new Set();
  const notifiedJobs = new Set();

  return engine.subscribe((event) => {
    if (!event || (event.type !== 'job_accepted' && event.type !== 'job_updated') || !event.payload) return;
    const job = event.payload;
    if (job.status !== 'ACCEPTED') return;
    // Only jobs opened by a verified phone call may text the caller; job.source is client-supplied.
    if (!messagingJobs.has(job.id)) return;
    if (!isValidE164(job.customerPhone)) return;
    if (notifiedJobs.has(job.id)) return;
    notifiedJobs.add(job.id);
    if (notifiedJobs.size > 500) {
      const oldest = notifiedJobs.values().next().value;
      if (oldest !== undefined) notifiedJobs.delete(oldest);
    }

    const channel = options.twilioWhatsappFrom || process.env.TWILIO_WHATSAPP_FROM ? 'whatsapp' : 'sms';
    const body = buildConfirmationMessage(job, 'accepted', 'tr');
    sendTwilioConfirmation({
      to: job.customerPhone,
      body,
      channel,
      options,
      confirmationLogs,
    }).catch(() => {});
  });
}

const EMERGENCY_RE =
  /\b(acil|ambulans|kaza|deprem|yaral[ıi]|yard[ıi]m|yang[ıi]n|bay[ıi]ld[ıi]|sald[ıi]r[ıi]|sos|imdat|emergency|accident|earthquake|injured|help|ambulance|fire|urgent|crash|danger)\b/i;
const STATUS_RE =
  /\b(taksime ne oldu|taksi nerede|nerede kald[ıi]|durumu?m? ne|durum sorgu|ara[çc] nerede|şoför nerede|sofor nerede|where is my taxi|where's my (?:taxi|cab)|ride status|status check|any update)\b/i;
const CANCEL_RE = /\b(iptal|vazge[çc]tim|gerek yok|cancel|never ?mind|stop)\b/i;
const ENGLISH_HINT_RE =
  /\b(please|taxi|cab|pick ?up|send|need|airport|tower|street|square|station|help|emergency|accident|here|from|to the|near|front of|where is|status|update)\b/i;
const TURKISH_HINT_RE =
  /[çğıöşüÇĞİÖŞÜ]|\b(taksi|taksime|laz[ıi]m|g[öo]nder|g[öo]nderin|cadde|caddesi|sokak|soka[ğg][ıi]|mahalle|mahallesi|iskele|meydan|önü|önünden|lütfen|abi|durak|kaza|yaral[ıi]|yard[ıi]m|hastane|bulvar|nerede|durum|oldu)\b/i;

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function createSessionStore() {
  return new Map();
}

function getOrCreateSession(sessionStore, callSid, callerPhone = '') {
  if (!sessionStore) {
    return {
      callSid,
      callerPhone,
      history: [],
      pendingIntent: null,
      activeJobId: null,
      lastAddress: '',
      bargeInCount: 0,
      updatedAt: Date.now(),
    };
  }

  let session = sessionStore.get(callSid);
  if (session) {
    if (callerPhone && !session.callerPhone) session.callerPhone = callerPhone;
    session.updatedAt = Date.now();
    // Refresh insertion order for simple LRU eviction
    sessionStore.delete(callSid);
    sessionStore.set(callSid, session);
    return session;
  }

  if (sessionStore.size >= MAX_CALL_SESSIONS) {
    const oldestKey = sessionStore.keys().next().value;
    if (oldestKey !== undefined) sessionStore.delete(oldestKey);
  }

  session = {
    callSid,
    callerPhone,
    history: [],
    pendingIntent: null,
    activeJobId: null,
    lastAddress: '',
    bargeInCount: 0,
    updatedAt: Date.now(),
  };
  sessionStore.set(callSid, session);
  return session;
}

function pushSessionHistory(session, role, text) {
  const clean = String(text || '').trim().slice(0, 320);
  if (!clean) return;
  session.history.push({ role, text: clean, ts: Date.now() });
  if (session.history.length > MAX_HISTORY_TURNS) {
    session.history = session.history.slice(-MAX_HISTORY_TURNS);
  }
  session.updatedAt = Date.now();
}

function buildTwilioUrlVariants(fullUrl) {
  const variants = new Set();
  const base = typeof fullUrl === 'string' ? fullUrl.trim() : '';
  if (!base) return [];
  variants.add(base);
  try {
    const parsed = new URL(base);
    const defaultPort = parsed.protocol === 'https:' ? '443' : parsed.protocol === 'http:' ? '80' : '';
    if (defaultPort) {
      const originWithPort = `${parsed.protocol}//${parsed.hostname}:${defaultPort}`;
      const originWithoutPort = `${parsed.protocol}//${parsed.hostname}`;
      const suffix = `${parsed.pathname}${parsed.search}`;
      if (!parsed.port || parsed.port === defaultPort) {
        variants.add(`${originWithPort}${suffix}`);
        variants.add(`${originWithoutPort}${suffix}`);
      }
    }
  } catch (_) {
    // Keep original URL only when parsing fails.
  }
  return Array.from(variants);
}

function verifyTwilioSignature(authToken, fullUrl, params, signatureHeader) {
  const cleanToken = typeof authToken === 'string' ? authToken.trim() : '';
  if (
    !cleanToken ||
    typeof fullUrl !== 'string' ||
    !fullUrl ||
    typeof signatureHeader !== 'string' ||
    !signatureHeader.trim()
  ) {
    return false;
  }

  let paramSuffix = '';
  if (params && typeof params === 'object') {
    const keys = Object.keys(params).sort();
    for (const key of keys) {
      const value = params[key];
      if (Array.isArray(value)) {
        const sortedValues = [...value].sort();
        for (const item of sortedValues) {
          paramSuffix += key + String(item ?? '');
        }
      } else if (value !== undefined && value !== null) {
        paramSuffix += key + String(value);
      }
    }
  }

  const actualBuf = Buffer.from(signatureHeader.trim(), 'utf8');
  const candidates = buildTwilioUrlVariants(fullUrl);
  for (const candidateUrl of candidates) {
    const data = candidateUrl + paramSuffix;
    const expected = crypto.createHmac('sha1', cleanToken).update(data, 'utf8').digest('base64');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      return true;
    }
  }
  return false;
}

const WELCOME_GREETINGS = {
  'tr-TR':
    'TaksiTelsiz sesli sevk hattına hoş geldiniz. Konumunuzu veya acil durumunuzu söyleyebilirsiniz. For English, press 2.',
  'en-US':
    'Welcome to TaksiTelsiz taxi dispatch. Tell me your pickup address, or press 9 for an emergency. Türkçe için 1 tuşuna basın.',
};

function buildConversationRelayTwiml({
  wsUrl,
  language = 'tr-TR',
  secondaryLanguage = language === 'en-US' ? 'tr-TR' : 'en-US',
  welcomeGreeting = WELCOME_GREETINGS[language] || WELCOME_GREETINGS['en-US'],
} = {}) {
  const safeUrl = escapeXml(wsUrl || '');
  const safeGreeting = escapeXml(welcomeGreeting);
  const safeLang = escapeXml(language);
  const safeSecondary = secondaryLanguage ? escapeXml(secondaryLanguage) : '';
  const langChildren = safeSecondary && safeSecondary !== safeLang
    ? `>\n      <Language code="${safeLang}" ttsProvider="Google" transcriptionProvider="Deepgram" />\n` +
      `      <Language code="${safeSecondary}" ttsProvider="Google" transcriptionProvider="Deepgram" />\n    </ConversationRelay>`
    : '></ConversationRelay>';

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    '  <Connect>\n' +
    `    <ConversationRelay url="${safeUrl}" welcomeGreeting="${safeGreeting}" language="${safeLang}" ttsProvider="Google" transcriptionProvider="Deepgram" dtmfDetection="true" interruptible="true"${langChildren}\n` +
    '  </Connect>\n' +
    '</Response>'
  );
}

function detectLanguage(utterance) {
  const text = String(utterance || '');
  if (TURKISH_HINT_RE.test(text)) return 'tr';
  if (ENGLISH_HINT_RE.test(text)) return 'en';
  return 'tr';
}

function fallbackExtractIntent(utterance, session = null, languageHint = '') {
  const text = String(utterance || '').trim();
  const language = languageHint === 'en' || languageHint === 'tr' ? languageHint : detectLanguage(text);

  if (!text) {
    return {
      intent: 'clarify',
      language,
      address: '',
      urgency: 'normal',
      landmark: '',
      passengerNote: '',
      replyText:
        language === 'en'
          ? 'Please share your pickup street, landmark, or emergency details.'
          : 'Lütfen bulunduğunuz adresi, bilinen bir noktayı veya acil durum bilgisini söyleyin.',
      engineSource: 'deterministic-fallback',
    };
  }

  if (STATUS_RE.test(text)) {
    return {
      intent: 'status',
      language,
      address: session && session.lastAddress ? session.lastAddress : '',
      urgency: 'normal',
      landmark: '',
      passengerNote: text.slice(0, 200),
      replyText:
        language === 'en'
          ? 'Checking your active taxi request status now.'
          : 'Aktif taksi çağrınızın güncel durumunu kontrol ediyorum.',
      engineSource: 'deterministic-fallback',
    };
  }

  if (CANCEL_RE.test(text)) {
    return {
      intent: 'cancel',
      language,
      address: '',
      urgency: 'normal',
      landmark: '',
      passengerNote: text.slice(0, 200),
      replyText:
        language === 'en'
          ? 'Understood, no ride request was dispatched.'
          : 'Anlaşıldı, herhangi bir araç yönlendirmesi yapılmadı.',
      engineSource: 'deterministic-fallback',
    };
  }

  const parsed = parseAddressInput(text);
  const isEmergency = EMERGENCY_RE.test(text);
  const hasAddress = Boolean(
    parsed.coords ||
      (parsed.components &&
        (parsed.components.street || parsed.components.neighborhood || parsed.components.landmark)) ||
      (parsed.cleanAddress && parsed.cleanAddress.trim().length >= 5)
  );

  // Strip emergency/request-only phrasing when checking if caller gave an actual place
  const strippedCheck = text
    .replace(
      /\b(acil|taksi|laz[ıi]m|g[öo]nder|g[öo]nderin|yard[ıi]m|imdat|lütfen|please|send|a|need|taxi|help|emergency|sos|now|hemen|bir|ara[çc]|istiyorum|çağır|call|hello|hi|hey|i|me|my|to|the|can|could|you|get|want|would|like|order|book|cab|ride|merhaba|selam)\b/gi,
      ''
    )
    .replace(/[.,!?;:\s-]+/g, '');

  if (isEmergency) {
    return {
      intent: 'sos',
      language,
      address: parsed.cleanAddress || text.slice(0, 180),
      urgency: 'emergency',
      landmark: parsed.components && parsed.components.landmark ? parsed.components.landmark : '',
      passengerNote: text.slice(0, 240),
      replyText:
        language === 'en'
          ? 'Emergency alert received. Dispatching the nearest available vehicle and notifying station dispatch immediately.'
          : 'Acil durum çağrınız alındı. En yakın araç yönlendiriliyor ve durak merkezine anlık alarm gönderildi.',
      engineSource: 'deterministic-fallback',
    };
  }

  // Multi-turn clarification follow-up: caller previously asked for a taxi without an address.
  if (session && session.pendingIntent === 'dispatch' && hasAddress && strippedCheck.length >= 3) {
    return {
      intent: 'dispatch',
      language,
      address: parsed.cleanAddress || text.slice(0, 180),
      urgency: 'normal',
      landmark: parsed.components && parsed.components.landmark ? parsed.components.landmark : '',
      passengerNote: text.slice(0, 240),
      replyText:
        language === 'en'
          ? `Thanks, requesting a taxi at ${parsed.cleanAddress || text}.`
          : `Teşekkürler, ${parsed.cleanAddress || text} konumu için en uygun taksi yönlendiriliyor.`,
      engineSource: 'deterministic-fallback',
    };
  }

  if (!hasAddress || strippedCheck.length < 3) {
    return {
      intent: 'clarify',
      language,
      address: '',
      urgency: 'normal',
      landmark: '',
      passengerNote: text.slice(0, 200),
      replyText:
        language === 'en'
          ? 'Could you repeat your exact pickup street, building number, or landmark?'
          : 'Aracın geleceği cadde, bina numarası veya yakın bir noktayı tekrar söyleyebilir misiniz?',
      engineSource: 'deterministic-fallback',
    };
  }

  return {
    intent: 'dispatch',
    language,
    address: parsed.cleanAddress || text.slice(0, 180),
    urgency: 'normal',
    landmark: parsed.components && parsed.components.landmark ? parsed.components.landmark : '',
    passengerNote: text.slice(0, 240),
    replyText:
      language === 'en'
        ? `Got it, requesting a taxi near ${parsed.cleanAddress || text}.`
        : `Anlaşıldı, ${parsed.cleanAddress || text} konumu için en uygun taksi aranıyor.`,
    engineSource: 'deterministic-fallback',
  };
}

function normalizeGeminiPayload(rawObj, fallback) {
  if (!rawObj || typeof rawObj !== 'object') return null;

  const allowedIntents = new Set(['dispatch', 'sos', 'status', 'clarify', 'cancel']);
  const intent = allowedIntents.has(rawObj.intent) ? rawObj.intent : fallback.intent;
  const language = rawObj.language === 'en' || rawObj.language === 'tr' ? rawObj.language : fallback.language;
  const urgency = rawObj.urgency === 'emergency' || intent === 'sos' ? 'emergency' : 'normal';
  const address = typeof rawObj.address === 'string' ? rawObj.address.trim().slice(0, 240) : fallback.address;
  const landmark = typeof rawObj.landmark === 'string' ? rawObj.landmark.trim().slice(0, 120) : fallback.landmark;
  const passengerNote =
    typeof rawObj.passengerNote === 'string' ? rawObj.passengerNote.trim().slice(0, 240) : fallback.passengerNote;
  const replyText =
    typeof rawObj.replyText === 'string' && rawObj.replyText.trim()
      ? rawObj.replyText.trim().slice(0, 320)
      : fallback.replyText;

  return {
    intent,
    language,
    address,
    urgency,
    landmark,
    passengerNote,
    replyText,
    engineSource: 'gemini',
  };
}

// DeepSeek stores what it receives in China, so having its key is not enough: VOICE_LLM must ask for it.
function resolveLlm(options = {}) {
  const provider = (options.provider || process.env.VOICE_LLM) === 'deepseek' ? 'deepseek' : 'gemini';
  const [envKey, envModel, defaultModel] =
    provider === 'deepseek'
      ? [process.env.DEEPSEEK_API_KEY, process.env.DEEPSEEK_MODEL, 'deepseek-flash']
      : [process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL, 'gemini-3.8-flash'];
  return {
    provider,
    apiKey: options.apiKey !== undefined ? options.apiKey : envKey,
    model: options.model || envModel || defaultModel,
  };
}

async function askDeepSeek({ apiKey, model, systemPrompt, contents, fetchFn, signal }) {
  const response = await fetchFn('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    signal,
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...contents.map((turn) => ({
          role: turn.role === 'model' ? 'assistant' : 'user',
          content: turn.parts[0].text,
        })),
      ],
      // Thinking is on by default and would keep a caller waiting.
      thinking: { type: 'disabled' },
      response_format: { type: 'json_object' },
      temperature: 0.1,
      max_tokens: 600,
    }),
  });
  if (!response || !response.ok) return null;
  return JSON.parse((await response.json()).choices[0].message.content);
}

async function extractDispatchIntent(utterance, options = {}, session = null, languageHint = '') {
  const fallback = fallbackExtractIntent(utterance, session, languageHint);
  const { provider, apiKey, model } = resolveLlm(options);
  const fetchFn = options.fetchFn || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(200, options.timeoutMs) : 6_000;

  if (!apiKey || typeof fetchFn !== 'function' || !String(utterance || '').trim()) {
    return fallback;
  }

  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent` +
    `?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt =
    'You are the multi-turn dispatch intent extractor for TaksiTelsiz (a taxi radio and emergency dispatch hotline). ' +
    'Return strict JSON with keys: intent ("dispatch"|"sos"|"status"|"clarify"|"cancel"), language ("tr"|"en"), ' +
    'address (string), urgency ("normal"|"emergency"), landmark (string), passengerNote (string), replyText (short spoken reply in caller language). ' +
    'Mark accidents, injuries, earthquakes, medical emergencies, or danger as intent="sos" and urgency="emergency". ' +
    'If the caller asks about an existing ride ("where is my taxi", "taksime ne oldu"), use intent="status". ' +
    'Never invent a pickup location: if the caller has not given one, use intent="clarify", leave address empty and ask for it in replyText.' +
    (languageHint === 'en' ? ' The caller speaks English; write replyText in English.' : '') +
    (languageHint === 'tr' ? ' The caller speaks Turkish; write replyText in Turkish.' : '');

  const recentHistory = session && Array.isArray(session.history) ? session.history.slice(-6) : [];
  const contents = [];
  for (const turn of recentHistory) {
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: String(utterance).slice(0, 500) }] });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    if (provider === 'deepseek') {
      const answer = await askDeepSeek({ apiKey, model, systemPrompt, contents, fetchFn, signal: controller.signal });
      const extracted = normalizeGeminiPayload(answer, fallback);
      return extracted ? { ...extracted, engineSource: 'deepseek' } : fallback;
    }

    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response || !response.ok) {
      return fallback;
    }

    const payload = await response.json();
    const rawText =
      payload &&
      Array.isArray(payload.candidates) &&
      payload.candidates[0] &&
      payload.candidates[0].content &&
      Array.isArray(payload.candidates[0].content.parts) &&
      payload.candidates[0].content.parts[0] &&
      payload.candidates[0].content.parts[0].text;

    if (typeof rawText !== 'string' || !rawText.trim()) {
      return fallback;
    }

    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    const parsedJson = JSON.parse(cleaned);
    return normalizeGeminiPayload(parsedJson, fallback) || fallback;
  } catch (_) {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

function recordVoiceLog(voiceLogs, entry) {
  if (!Array.isArray(voiceLogs)) return;
  voiceLogs.unshift(entry);
  if (voiceLogs.length > MAX_VOICE_LOGS) {
    voiceLogs.length = MAX_VOICE_LOGS;
  }
}

function resolveSosDriverId(engine, job) {
  if (job && job.offeredDriverId) return job.offeredDriverId;
  if (job && Array.isArray(job.candidateDriverIds) && job.candidateDriverIds.length > 0) {
    return job.candidateDriverIds[0];
  }
  const snap = engine.getState();
  if (Array.isArray(snap.drivers) && snap.drivers.length > 0) {
    return snap.drivers[0].id;
  }
  return null;
}

function findJobForStatus(engine, session, callerPhone) {
  const snap = engine.getState();
  const jobs = Array.isArray(snap.jobs) ? snap.jobs : [];
  if (session && session.activeJobId) {
    const exact = jobs.find((j) => j.id === session.activeJobId);
    if (exact) return exact;
  }
  if (callerPhone) {
    const byPhone = jobs.find((j) => j.customerPhone === callerPhone);
    if (byPhone) return byPhone;
  }
  return jobs.find((j) => j.source === 'twilio-voice' || j.source === 'twilio-voice-sos') || null;
}

function buildStatusReply(job, language) {
  if (!job) {
    return language === 'en'
      ? 'I could not find an active taxi request for this call. Share your address to request one.'
      : 'Bu aramaya ait aktif bir taksi talebi bulamadım. Araç çağırmak için adresinizi söyleyebilirsiniz.';
  }

  if (job.status === 'ACCEPTED') {
    const driver = job.assignedDriverName || job.offeredDriverName || 'Taksi';
    return language === 'en'
      ? `Your taxi ${driver} has accepted the trip to ${job.customerText} and is on the way.`
      : `${job.customerText} konumu için ${driver} çağrınızı kabul etti ve yola çıktı.`;
  }

  if (job.status === 'OFFERED') {
    const driver = job.offeredDriverName || 'sıradaki araç';
    const remSec = job.offerExpiresAt
      ? Math.max(0, Math.ceil((job.offerExpiresAt - Date.now()) / 1000))
      : 0;
    return language === 'en'
      ? `Your pickup at ${job.customerText} is currently offered to ${driver}${remSec > 0 ? ` (${remSec}s left to confirm)` : ''}.`
      : `${job.customerText} talebiniz şu an ${driver} aracına iletildi${remSec > 0 ? `, onay için ${remSec} saniye kaldı` : ''}.`;
  }

  if (job.status === 'UNASSIGNED' || job.status === 'NO_DRIVER') {
    return language === 'en'
      ? 'No driver accepted yet. Your request has been escalated to the station dispatcher.'
      : 'Henüz onay veren araç olmadı. Talebiniz durak dispeçer ekranına aktarıldı.';
  }

  return language === 'en'
    ? `Your last request (${job.id}) status is ${job.status}.`
    : `Son talebinizin (${job.id}) durumu: ${job.status}.`;
}

async function handleVoiceUtterance({
  engine,
  utterance,
  callerPhone = '',
  callSid = '',
  languageHint = '',
  options = {},
  voiceLogs = null,
  sessionStore = null,
  confirmationLogs = null,
  allowMessaging = false,
}) {
  const tStart = performance.now();
  const safeUtterance = String(utterance || '').trim().slice(0, 500);
  const safeCallSid = String(callSid || `sim-${crypto.randomUUID().slice(0, 8)}`).trim().slice(0, 64);
  const safeCallerPhone = String(callerPhone || '').trim().slice(0, 32);
  const session = getOrCreateSession(sessionStore, safeCallSid, safeCallerPhone);

  const tExtractStart = performance.now();
  const extracted = await extractDispatchIntent(safeUtterance, options, session, languageHint);
  const extractMs = Math.round((performance.now() - tExtractStart) * 100) / 100;

  const language = languageHint === 'en' || languageHint === 'tr' ? languageHint : extracted.language;
  const isEmergency = extracted.intent === 'sos' || extracted.urgency === 'emergency';

  let job = null;
  let sosAlert = null;
  let replyText = extracted.replyText;
  let resolvedIntent = isEmergency ? 'sos' : extracted.intent;
  if (resolvedIntent === 'dispatch' && !extracted.address) {
    // The model wants to dispatch but heard no pickup point: ask instead of sending a taxi nowhere.
    resolvedIntent = 'clarify';
    replyText =
      language === 'en'
        ? 'Sure. What is your pickup street, building number, or landmark?'
        : 'Tabii. Aracın geleceği cadde, bina numarası veya yakın bir noktayı söyler misiniz?';
  }

  const tDispatchStart = performance.now();
  if (isEmergency) {
    const emergencyText = extracted.address || safeUtterance || `${engine.station.lat}, ${engine.station.lng}`;
    job = engine.createJob({
      customerText: emergencyText,
      customerPhone: safeCallerPhone,
      source: 'twilio-voice-sos',
      selectionMode: 'nearest',
    });
    session.activeJobId = job.id;
    session.lastAddress = emergencyText;
    session.pendingIntent = null;

    const driverId = resolveSosDriverId(engine, job);
    if (driverId) {
      const parsed = parseAddressInput(emergencyText);
      const lat =
        parsed.coords && isValidLatLng(parsed.coords.lat, parsed.coords.lng)
          ? parsed.coords.lat
          : engine.station.lat;
      const lng =
        parsed.coords && isValidLatLng(parsed.coords.lat, parsed.coords.lng)
          ? parsed.coords.lng
          : engine.station.lng;

      sosAlert = engine.triggerSos({
        driverId,
        lat,
        lng,
        note: `Sesli SOS (${maskPhone(safeCallerPhone) || safeCallSid}): ${safeUtterance || emergencyText}`.slice(0, 240),
        silent: false,
      });
    }

    if (job && job.offeredDriverName) {
      replyText =
        language === 'en'
          ? `Emergency alert triggered. Nearest vehicle ${job.offeredDriverName} is being dispatched now and station dispatch is alerted.`
          : `Acil durum alarmı açıldı. En yakın araç ${job.offeredDriverName} şu an yönlendiriliyor ve durak merkezine bildirim gitti.`;
    } else if (!replyText) {
      replyText =
        language === 'en'
          ? 'Emergency alert triggered and escalated to station dispatch.'
          : 'Acil durum alarmı açıldı ve durak dispeçerine aktarıldı.';
    }
  } else if (resolvedIntent === 'status') {
    job = findJobForStatus(engine, session, safeCallerPhone);
    replyText = buildStatusReply(job, language);
  } else if (resolvedIntent === 'dispatch') {
    const customerText = extracted.address || safeUtterance;
    job = engine.createJob({
      customerText,
      customerPhone: safeCallerPhone,
      source: 'twilio-voice',
      selectionMode: 'fifo',
    });
    session.activeJobId = job.id;
    session.lastAddress = customerText;
    session.pendingIntent = null;

    if (job && job.offeredDriverName) {
      replyText =
        language === 'en'
          ? `Taxi ${job.offeredDriverName} has been offered your pickup at ${customerText}. Confirmation takes up to 10 seconds.`
          : `${customerText} konumu için ${job.offeredDriverName} aracına iş iletildi. En fazla 10 saniye içinde onaylanacaktır.`;
    } else {
      replyText =
        language === 'en'
          ? 'All taxis are currently busy. Your request has been queued for the station dispatcher.'
          : 'Şu an tüm araçlar dolu. Talebiniz durak dispeçer ekranına aktarıldı.';
    }
  } else if (resolvedIntent === 'clarify') {
    session.pendingIntent = 'dispatch';
  } else if (resolvedIntent === 'cancel') {
    session.pendingIntent = null;
    const active = session.activeJobId
      ? engine.getState().jobs.find((j) => j.id === session.activeJobId)
      : null;
    if (active && active.status !== 'COMPLETED' && active.status !== 'CANCELLED') {
      job = engine.cancelJob(active.id, 'Arayan iptal etti');
      session.activeJobId = null;
      replyText = language === 'en' ? 'Your taxi request has been cancelled.' : 'Taksi talebiniz iptal edildi.';
    } else {
      replyText =
        language === 'en'
          ? 'Understood. There is no active taxi request to cancel.'
          : 'Anlaşıldı. İptal edilecek aktif bir taksi talebiniz yok.';
    }
  }
  const dispatchMs = Math.round((performance.now() - tDispatchStart) * 100) / 100;

  pushSessionHistory(session, 'user', safeUtterance);
  pushSessionHistory(session, 'assistant', replyText);

  let confirmation = null;
  if (job && (resolvedIntent === 'dispatch' || resolvedIntent === 'sos') && isValidE164(safeCallerPhone)) {
    const channel = options.twilioWhatsappFrom || process.env.TWILIO_WHATSAPP_FROM ? 'whatsapp' : 'sms';
    const body = buildConfirmationMessage(job, 'offered', language);
    if (allowMessaging && options.messagingJobs) options.messagingJobs.add(job.id);
    confirmation = await sendTwilioConfirmation({
      to: safeCallerPhone,
      body,
      channel,
      // Without a verified call the number is just form input, so only a preview is produced.
      options: allowMessaging ? options : { ...options, twilioAccountSid: '' },
      confirmationLogs,
    });
  }

  const totalMs = Math.round((performance.now() - tStart) * 100) / 100;
  const result = {
    callSid: safeCallSid,
    callerPhone: safeCallerPhone,
    utterance: safeUtterance,
    intent: resolvedIntent,
    urgency: isEmergency ? 'emergency' : extracted.urgency,
    language,
    engineSource: extracted.engineSource,
    address: extracted.address,
    landmark: extracted.landmark,
    passengerNote: extracted.passengerNote,
    pendingIntent: session.pendingIntent,
    bargeInCount: session.bargeInCount,
    turnCount: Math.ceil(session.history.length / 2),
    metrics: {
      extractMs,
      dispatchMs,
      totalMs,
    },
    replyText,
    confirmation,
    job,
    sosAlert,
    createdAt: Date.now(),
  };

  recordVoiceLog(voiceLogs, result);
  return result;
}

function encodeWsTextFrame(text) {
  const payload = Buffer.from(String(text ?? ''), 'utf8');
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text opcode
    header[1] = len;
  } else if (len < 65_536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

function encodeWsControlFrame(opcode, payloadBuf = Buffer.alloc(0)) {
  const payload = payloadBuf.length > 125 ? payloadBuf.subarray(0, 125) : payloadBuf;
  const header = Buffer.from([0x80 | (opcode & 0x0f), payload.length]);
  return Buffer.concat([header, payload]);
}

function parseWsFrames(buffer, maxFrameBytes = MAX_WS_FRAME_BYTES) {
  const frames = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset];
    const secondByte = buffer[offset + 1];
    const fin = (firstByte & 0x80) !== 0;
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(offset + 2);
      if (bigLen > BigInt(maxFrameBytes)) {
        const err = new Error('WebSocket çerçevesi izin verilen boyutu aşıyor');
        err.code = 'WS_FRAME_TOO_LARGE';
        throw err;
      }
      payloadLen = Number(bigLen);
      headerLen = 10;
    }

    if (payloadLen > maxFrameBytes) {
      const err = new Error('WebSocket çerçevesi izin verilen boyutu aşıyor');
      err.code = 'WS_FRAME_TOO_LARGE';
      throw err;
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    let payload = buffer.subarray(offset + headerLen + maskLen, offset + totalLen);
    if (masked) {
      const maskKey = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      const unmasked = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i += 1) {
        unmasked[i] = payload[i] ^ maskKey[i & 3];
      }
      payload = unmasked;
    } else {
      payload = Buffer.from(payload);
    }

    frames.push({ fin, opcode, payload });
    offset += totalLen;
  }

  return { frames, remaining: buffer.subarray(offset) };
}

const LANGUAGE_CODES = { tr: 'tr-TR', en: 'en-US' };

function attachConversationRelayWs(server, engine, options = {}) {
  const activeSockets = new Set();
  const voiceLogs = Array.isArray(options.voiceLogs) ? options.voiceLogs : [];
  const confirmationLogs = Array.isArray(options.confirmationLogs) ? options.confirmationLogs : [];
  const sessionStore = options.sessionStore || createSessionStore();

  function sendJsonFrame(socket, obj) {
    if (!socket.destroyed && socket.writable) {
      socket.write(encodeWsTextFrame(JSON.stringify(obj)));
    }
  }

  function sendReply(socket, result) {
    sendJsonFrame(socket, {
      type: 'text',
      token: result.replyText,
      lang: LANGUAGE_CODES[result.language] || LANGUAGE_CODES.tr,
      last: true,
    });
  }

  async function handleRelayMessage(socket, sessionMeta, msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'setup') {
      sessionMeta.callSid = String(msg.callSid || sessionMeta.callSid).slice(0, 64);
      sessionMeta.from = String(msg.from || '').slice(0, 32);
      sessionMeta.to = String(msg.to || '').slice(0, 32);
      sessionMeta.isTwilio = Boolean(msg.accountSid);
      // On outbound calls the person on the line is `to`, not `from`.
      sessionMeta.customer = String(msg.direction || '').startsWith('outbound') ? sessionMeta.to : sessionMeta.from;
      getOrCreateSession(sessionStore, sessionMeta.callSid, sessionMeta.customer);
      return;
    }

    if (msg.type === 'interrupt') {
      const session = getOrCreateSession(sessionStore, sessionMeta.callSid, sessionMeta.customer);
      session.bargeInCount += 1;
      if (typeof msg.utteranceUntilInterrupt === 'string' && msg.utteranceUntilInterrupt.trim()) {
        pushSessionHistory(session, 'assistant', `[interrupted] ${msg.utteranceUntilInterrupt}`);
      }
      // Browser simulator only: Twilio rejects message types it does not know.
      if (!sessionMeta.isTwilio) {
        sendJsonFrame(socket, {
          type: 'info',
          event: 'barge_in_acked',
          bargeInCount: session.bargeInCount,
        });
      }
      return;
    }

    if (msg.type === 'prompt') {
      const utterance = String(msg.voicePrompt || '').trim();
      const result = await handleVoiceUtterance({
        engine,
        utterance,
        callerPhone: sessionMeta.customer,
        callSid: sessionMeta.callSid,
        languageHint: sessionMeta.language || String(msg.lang || '').slice(0, 2).toLowerCase(),
        allowMessaging: sessionMeta.verified,
        options,
        voiceLogs,
        confirmationLogs,
        sessionStore,
      });
      sendReply(socket, result);
      return;
    }

    if (msg.type === 'dtmf') {
      const digit = String(msg.digit || '').trim();
      if (digit === '1' || digit === '2') {
        sessionMeta.language = digit === '1' ? 'tr' : 'en';
        const code = LANGUAGE_CODES[sessionMeta.language];
        sendJsonFrame(socket, { type: 'language', ttsLanguage: code, transcriptionLanguage: code });
        sendJsonFrame(socket, {
          type: 'text',
          token:
            sessionMeta.language === 'tr'
              ? 'Türkçe devam ediyoruz. Adresinizi söyleyebilirsiniz.'
              : 'Continuing in English. Please tell me your pickup address.',
          lang: code,
          last: true,
        });
        return;
      }
      if (digit === '9' || digit === '0') {
        const phrase =
          digit === '9'
            ? 'Acil yardım SOS çağrısı tuşlandı'
            : 'Durak dispeçerine bağlanmak istiyorum';
        const result = await handleVoiceUtterance({
          engine,
          utterance: digit === '9' ? `${phrase} ${engine.station.name}` : phrase,
          callerPhone: sessionMeta.customer,
          callSid: sessionMeta.callSid,
          languageHint: sessionMeta.language || (sessionMeta.isTwilio ? languageForPhone(sessionMeta.customer) : ''),
          allowMessaging: sessionMeta.verified,
          options: digit === '9' ? { ...options, apiKey: '' } : options,
          voiceLogs,
          confirmationLogs,
          sessionStore,
        });
        sendReply(socket, result);
      }
    }
  }

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = decodeURIComponent(reqUrl.pathname);
    } catch (_) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (pathname !== '/ws/conversation-relay') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const wsKey = req.headers['sec-websocket-key'];
    if (typeof wsKey !== 'string' || !wsKey.trim()) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto.createHash('sha1').update(wsKey.trim() + WS_GUID, 'utf8').digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${acceptKey}\r\n\r\n`
    );
    console.info('[ws-relay-upgrade]', JSON.stringify({ path: pathname }));

    activeSockets.add(socket);
    const sessionMeta = {
      callSid: `ws-${crypto.randomUUID().slice(0, 8)}`,
      from: '',
      to: '',
      customer: '',
      language: '',
      isTwilio: false,
      verified: typeof options.verifyUpgrade === 'function' ? options.verifyUpgrade(req) : true,
    };
    // Caps the per-minute bill of a call that nobody hangs up.
    const sessionTimer = setTimeout(() => {
      sendJsonFrame(socket, { type: 'end' });
      if (!socket.destroyed) socket.end();
    }, options.maxSessionMs || MAX_RELAY_SESSION_MS);
    if (typeof sessionTimer.unref === 'function') sessionTimer.unref();
    let rxBuffer = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);

    const processBuffer = () => {
      let parsed;
      try {
        parsed = parseWsFrames(rxBuffer, MAX_WS_FRAME_BYTES);
      } catch (_) {
        if (!socket.destroyed && socket.writable) {
          socket.write(encodeWsControlFrame(0x8));
        }
        socket.end();
        return;
      }

      rxBuffer = parsed.remaining;
      for (const frame of parsed.frames) {
        if (frame.opcode === 0x8) {
          if (!socket.destroyed && socket.writable) {
            socket.write(encodeWsControlFrame(0x8));
          }
          socket.end();
          return;
        }
        if (frame.opcode === 0x9) {
          if (!socket.destroyed && socket.writable) {
            socket.write(encodeWsControlFrame(0xa, frame.payload));
          }
          continue;
        }
        if (frame.opcode === 0x1) {
          let msg;
          try {
            msg = JSON.parse(frame.payload.toString('utf8'));
          } catch (_) {
            continue;
          }
          handleRelayMessage(socket, sessionMeta, msg).catch(() => {
            sendJsonFrame(socket, {
              type: 'text',
              token: 'Çağrı işlenirken geçici bir hata oluştu, lütfen tekrar deneyin.',
              last: true,
            });
          });
        }
      }
    };

    if (rxBuffer.length > 0) {
      processBuffer();
    }

    socket.on('data', (chunk) => {
      if (rxBuffer.length + chunk.length > MAX_WS_FRAME_BYTES * 2) {
        socket.destroy();
        return;
      }
      rxBuffer = Buffer.concat([rxBuffer, chunk]);
      processBuffer();
    });

    const cleanup = () => {
      clearTimeout(sessionTimer);
      activeSockets.delete(socket);
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  return {
    activeSockets,
    sessionStore,
    closeAll() {
      for (const sock of activeSockets) {
        try {
          if (!sock.destroyed && sock.writable) {
            sock.write(encodeWsControlFrame(0x8));
          }
          sock.destroy();
        } catch (_) {}
      }
      activeSockets.clear();
    },
  };
}

module.exports = {
  escapeXml,
  languageForPhone,
  maskPhone,
  parseOutboundPrefixes,
  isValidE164,
  createRateLimiter,
  buildConfirmationMessage,
  sendTwilioConfirmation,
  triggerOutboundJudgeCall,
  attachDriverAcceptNotifications,
  createSessionStore,
  buildTwilioUrlVariants,
  verifyTwilioSignature,
  buildConversationRelayTwiml,
  fallbackExtractIntent,
  extractDispatchIntent,
  resolveLlm,
  handleVoiceUtterance,
  encodeWsTextFrame,
  parseWsFrames,
  attachConversationRelayWs,
};
