(function () {
  'use strict';

  const I18N = {
    en: {
      title: 'TaksiTelsiz — Voice AI Dispatch',
      navDispatch: 'Driver & Dispatcher',
      navVoice: 'Voice AI Console',
      toggleWs: 'Live WebSocket (/ws/conversation-relay)',
      toggleTts: 'Speak Reply',
      secScenarios: '1. Judge Test Scenarios',
      presetEn: 'EN Pickup',
      presetTr: 'TR Taxi Call',
      presetMulti: 'Multi-Turn Flow',
      presetStatus: 'Live Status Check',
      presetStatusSample: 'Follow-up on same session: "Where is my taxi?"',
      presetSos: 'Emergency SOS',
      secInput: '2. Caller Utterance, Mic & DTMF',
      btnNewSession: 'New session',
      labelPhone: 'Caller Phone (E.164)',
      labelUtterance: 'Spoken Utterance',
      btnSend: 'Send Call',
      btnMic: 'Mic',
      btnDtmf9: 'DTMF 9 (SOS)',
      btnBargeIn: 'Barge-in',
      stepCall: 'Call received',
      stepIntent: 'Intent',
      stepVehicle: 'Vehicle',
      stepConfirm: 'Confirmation',
      summaryPayload: 'Technical Payload (JSON)',
      secOutbound: '3. Live Outbound Judge Call',
      btnCallMe: 'Call My Phone',
      tabRadar: 'Radar',
      tabFeed: 'Live Feed',
      tabTrace: 'Trace',
      legStand: 'At stand',
      legFree: 'Available',
      legBusy: 'Occupied / Break',
      legMatched: 'Matched',
      legSos: 'SOS',
      feedEmpty: 'No events yet. Trigger a scenario on the left.',
      wsLogTitle: 'WebSocket Frame Log',
      ready: 'Ready',
      processing: 'Processing...',
      httpMode: 'HTTP simulate mode',
      wsConnecting: 'WS connecting...',
      wsOpen: 'WS open (/ws/conversation-relay)',
      wsClosed: 'WS closed',
      wsError: 'WS connection error',
      sseOpen: 'Live stream connected',
      sseLost: 'Reconnecting...',
      micUnsupported: 'Mic unavailable',
      micListening: 'Listening...',
      speakNow: 'Speak now...',
      trialReady: 'Trial mode: press Mic, speak, press again.',
      micStop: 'Done',
      trialListening: 'Speak, then press Done.',
      trialEmpty: 'Nothing was understood. Try again.',
      trialHeard: 'Recognition confidence',
      sessionAuto: 'Session: auto',
      outboundDisabled: 'Live phone calling activates once Twilio credentials are set on Cloud Run. Above simulator runs the identical ConversationRelay engine.',
      outboundReady: 'Twilio outbound ready (rate limit: 3 calls / 10 min).',
      engineRules: 'Simulation mode · Rule engine active · Same ConversationRelay pipeline',
      engineDeepseek: 'Live DeepSeek extraction active · Same ConversationRelay pipeline',
      engineGemini: 'Live Gemini extraction active · Same ConversationRelay pipeline',
      confirmPreview: 'Confirmation Preview',
      utterancePlaceholder: 'e.g. Please send a taxi to Galata Tower entrance',
    },
    tr: {
      title: 'TaksiTelsiz — Sesli AI Sevk Hattı',
      navDispatch: 'Şoför & Dispeçer',
      navVoice: 'Sesli AI Konsol',
      toggleWs: 'Gerçek WebSocket (/ws/conversation-relay)',
      toggleTts: 'Yanıtı Sesli Oku',
      secScenarios: '1. Jüri Test Senaryoları',
      presetEn: 'EN Çağrı',
      presetTr: 'TR Taksi Çağrısı',
      presetMulti: 'Çok Turlu Akış',
      presetStatus: 'Canlı Durum Sorgusu',
      presetStatusSample: 'Aynı oturumla: "Taksime ne oldu?"',
      presetSos: 'Acil SOS',
      secInput: '2. Çağrı Metni, Mikrofon & DTMF',
      btnNewSession: 'Yeni oturum',
      labelPhone: 'Arayan Numara (E.164)',
      labelUtterance: 'Konuşma Metni',
      btnSend: 'Çağrıyı Gönder',
      btnMic: 'Mikrofon',
      btnDtmf9: 'DTMF 9 (SOS)',
      btnBargeIn: 'Barge-in',
      stepCall: 'Çağrı alındı',
      stepIntent: 'Niyet',
      stepVehicle: 'Araç',
      stepConfirm: 'Onay',
      summaryPayload: 'Teknik Veri (JSON)',
      secOutbound: '3. Canlı Jüri Arama Testi',
      btnCallMe: 'Beni Ara',
      tabRadar: 'Radar',
      tabFeed: 'Canlı Akış',
      tabTrace: 'İz',
      legStand: 'Durakta',
      legFree: 'Boş',
      legBusy: 'Dolu / Mola',
      legMatched: 'Atanan',
      legSos: 'SOS',
      feedEmpty: 'Henüz olay yok. Soldan bir senaryo çalıştırın.',
      wsLogTitle: 'WebSocket Çerçeve Günlüğü',
      ready: 'Hazır',
      processing: 'İşleniyor...',
      httpMode: 'HTTP simülasyon modu',
      wsConnecting: 'WS bağlanıyor...',
      wsOpen: 'WS açık (/ws/conversation-relay)',
      wsClosed: 'WS kapandı',
      wsError: 'WS bağlantı hatası',
      sseOpen: 'Canlı akış açık',
      sseLost: 'Yeniden bağlanılıyor...',
      micUnsupported: 'Mikrofon yok',
      micListening: 'Dinleniyor...',
      speakNow: 'Konuşun...',
      trialReady: 'Deneme modu: Mikrofon düğmesine basın, konuşun, yeniden basın.',
      micStop: 'Bitti',
      trialListening: 'Konuşun, bitince Bitti düğmesine basın.',
      trialEmpty: 'Ses anlaşılamadı, yeniden deneyin.',
      trialHeard: 'Anlaşılma güveni',
      sessionAuto: 'Oturum: otomatik',
      outboundDisabled: 'Canlı arama, Twilio kimlik bilgileri Cloud Run üzerinde tanımlandığında açılır. Yukarıdaki simülatör aynı ConversationRelay motorunu çalıştırır.',
      outboundReady: 'Twilio dış arama hazır (limit: 10 dk\'da 3 çağrı).',
      engineRules: 'Simülasyon modu · Kural motoru aktif · Aynı ConversationRelay hattı',
      engineDeepseek: 'DeepSeek çıkarıcı aktif · Aynı ConversationRelay hattı',
      engineGemini: 'Gemini çıkarıcı aktif · Aynı ConversationRelay hattı',
      confirmPreview: 'Onay Önizlemesi',
      utterancePlaceholder: 'Örn: Taksim İstiklal Caddesi No 42 önünden taksi lazım',
    },
  };

  let currentLang = 'en';
  let activeCallSid = null;
  let lastHealth = null;
  let hasRealEvent = false;
  let relaySocket = null;
  let wsLines = [];
  let fleetState = {
    station: { name: 'Taksim', lat: 41.0369, lng: 28.9850 },
    drivers: [],
    jobs: [],
    sosAlerts: [],
  };

  const form = document.getElementById('voiceForm');
  const engineSubtitle = document.getElementById('engineSubtitle');
  const utteranceInput = document.getElementById('utteranceInput');
  const callerPhoneInput = document.getElementById('callerPhone');
  const sessionLabel = document.getElementById('sessionLabel');
  const newSessionBtn = document.getElementById('newSessionBtn');
  const wsModeToggle = document.getElementById('wsModeToggle');
  const ttsToggle = document.getElementById('ttsToggle');
  const wsStatus = document.getElementById('wsStatus');
  const sendBtn = document.getElementById('sendBtn');
  const micBtn = document.getElementById('micBtn');
  const dtmf9Btn = document.getElementById('dtmf9Btn');
  const interruptBtn = document.getElementById('interruptBtn');
  const formStatus = document.getElementById('formStatus');
  const replySection = document.getElementById('replySection');
  const stepReceived = document.getElementById('stepReceived');
  const stepIntent = document.getElementById('stepIntent');
  const stepIntentLabel = document.getElementById('stepIntentLabel');
  const stepMatched = document.getElementById('stepMatched');
  const stepMatchedLabel = document.getElementById('stepMatchedLabel');
  const stepConfirm = document.getElementById('stepConfirm');
  const stepConfirmLabel = document.getElementById('stepConfirmLabel');
  const metaIntent = document.getElementById('metaIntent');
  const metaLang = document.getElementById('metaLang');
  const metaLatency = document.getElementById('metaLatency');
  const replyText = document.getElementById('replyText');
  const resultJson = document.getElementById('resultJson');
  const confirmBox = document.getElementById('confirmBox');
  const confirmTitle = document.getElementById('confirmTitle');
  const confirmBody = document.getElementById('confirmBody');
  const outboundForm = document.getElementById('outboundForm');
  const outboundPhone = document.getElementById('outboundPhone');
  const outboundBtn = document.getElementById('outboundBtn');
  const outboundStatus = document.getElementById('outboundStatus');
  const sseStatus = document.getElementById('sseStatus');
  const radarSummary = document.getElementById('radarSummary');
  const taxiRadar = document.getElementById('taxiRadar');
  const eventFeed = document.getElementById('eventFeed');
  const traceHealthLine = document.getElementById('traceHealthLine');
  const wsLog = document.getElementById('wsLog');

  function t(key) {
    return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
  }

  function applyHealthUi() {
    if (!lastHealth) return;
    const engineLabels = { gemini: 'engineGemini', deepseek: 'engineDeepseek' };
    engineSubtitle.textContent = t(engineLabels[lastHealth.engineMode] || 'engineRules');
    if (lastHealth.twilioOutboundConfigured) {
      outboundBtn.disabled = false;
      setStatus(outboundStatus, t('outboundReady'), 'ok');
    } else {
      outboundBtn.disabled = true;
      setStatus(outboundStatus, t('outboundDisabled'), '');
    }
    traceHealthLine.textContent =
      `engine=${lastHealth.engineMode || (lastHealth.geminiConfigured ? 'gemini' : 'deterministic-rules')} · ` +
      `voiceBridge=${Boolean(lastHealth.voiceBridge)} · ` +
      `twilioOutbound=${Boolean(lastHealth.twilioOutboundConfigured)} · ` +
      `drivers=${lastHealth.drivers || 0} · activeSos=${lastHealth.activeSos || 0}`;
  }

  function updateSessionLabel() {
    sessionLabel.textContent = activeCallSid ? `Session: ${activeCallSid}` : t('sessionAuto');
  }

  function applyLanguage(lang) {
    currentLang = lang === 'tr' ? 'tr' : 'en';
    document.documentElement.lang = currentLang;
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-lang') === currentLang);
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key && I18N[currentLang][key]) {
        el.textContent = I18N[currentLang][key];
      }
    });
    utteranceInput.placeholder = t('utterancePlaceholder');
    updateSessionLabel();
    if (!wsModeToggle.checked) {
      setStatus(wsStatus, t('httpMode'), '');
    }
    if (lastHealth) applyHealthUi();
    renderRadar();
  }

  function setStatus(el, text, cls) {
    el.textContent = text;
    el.className = cls ? `status-line ${cls}` : 'status-line';
  }

  function logWs(direction, obj) {
    const line = `${new Date().toLocaleTimeString()} ${direction} ${JSON.stringify(obj)}`;
    wsLines.unshift(line);
    if (wsLines.length > 20) wsLines.length = 20;
    wsLog.textContent = wsLines.join('\n');
  }

  function speakIfEnabled(text, lang) {
    if (!ttsToggle.checked || !text) return;
    if (lastHealth && lastHealth.speechTrial) {
      speakWithTrial(text, lang);
      return;
    }
    if (!window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === 'en' ? 'en-US' : 'tr-TR';
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, String(attrs[k])));
    return node;
  }

  function renderRadar() {
    if (!taxiRadar) return;
    while (taxiRadar.firstChild) taxiRadar.removeChild(taxiRadar.firstChild);

    const drivers = Array.isArray(fleetState.drivers) ? fleetState.drivers : [];
    const jobs = Array.isArray(fleetState.jobs) ? fleetState.jobs : [];
    const activeAlerts = (Array.isArray(fleetState.sosAlerts) ? fleetState.sosAlerts : [])
      .filter((a) => a && a.status === 'ACTIVE');
    const station = fleetState.station || { name: 'Taksim', lat: 41.0369, lng: 28.9850 };

    const activeJobs = jobs.filter((j) => j && (j.status === 'OFFERED' || j.status === 'ACCEPTED'));
    const highlightedDriverIds = new Set();
    activeJobs.forEach((j) => {
      if (j.assignedDriverId) highlightedDriverIds.add(j.assignedDriverId);
      else if (j.offeredDriverId) highlightedDriverIds.add(j.offeredDriverId);
    });

    const points = [{ lat: station.lat, lng: station.lng }];
    drivers.forEach((d) => {
      if (Number.isFinite(d.lat) && Number.isFinite(d.lng)) points.push({ lat: d.lat, lng: d.lng });
    });
    activeJobs.forEach((j) => {
      const pc = j.pickupCoords && Number.isFinite(j.pickupCoords.lat) && Number.isFinite(j.pickupCoords.lng)
        ? j.pickupCoords
        : (Number.isFinite(j.lat) && Number.isFinite(j.lng) ? { lat: j.lat, lng: j.lng } : null);
      if (pc) points.push({ lat: pc.lat, lng: pc.lng });
    });
    activeAlerts.forEach((a) => {
      if (Number.isFinite(a.lat) && Number.isFinite(a.lng)) points.push({ lat: a.lat, lng: a.lng });
    });

    let minLat = 41.018;
    let maxLat = 41.052;
    let minLng = 28.965;
    let maxLng = 29.006;
    points.forEach((p) => {
      if (p.lat < minLat) minLat = p.lat - 0.004;
      if (p.lat > maxLat) maxLat = p.lat + 0.004;
      if (p.lng < minLng) minLng = p.lng - 0.005;
      if (p.lng > maxLng) maxLng = p.lng + 0.005;
    });

    const W = 360;
    const H = 240;
    const padX = 28;
    const padY = 24;
    const project = (lat, lng) => {
      const x = padX + ((lng - minLng) / Math.max(0.001, maxLng - minLng)) * (W - padX * 2);
      const y = H - padY - ((lat - minLat) / Math.max(0.001, maxLat - minLat)) * (H - padY * 2);
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    };

    // Subtle hairline coordinate grid
    for (let i = 1; i <= 3; i += 1) {
      const gx = (W / 4) * i;
      const gy = (H / 4) * i;
      taxiRadar.appendChild(svgEl('line', { x1: gx, y1: 0, x2: gx, y2: H, stroke: '#eef0f3', 'stroke-width': 1 }));
      taxiRadar.appendChild(svgEl('line', { x1: 0, y1: gy, x2: W, y2: gy, stroke: '#eef0f3', 'stroke-width': 1 }));
    }

    // Station crosshair
    const st = project(station.lat, station.lng);
    taxiRadar.appendChild(svgEl('circle', { cx: st.x, cy: st.y, r: 16, fill: 'none', stroke: '#d7dce2', 'stroke-dasharray': '3 3' }));
    const stTxt = svgEl('text', { x: st.x + 8, y: st.y - 8, fill: '#5b6472', 'font-size': 9, 'font-family': 'ui-monospace, monospace' });
    stTxt.textContent = 'HQ';
    taxiRadar.appendChild(stTxt);

    // Active job pickup pins & route lines to matched driver
    activeJobs.slice(0, 6).forEach((job) => {
      const pc = job.pickupCoords && Number.isFinite(job.pickupCoords.lat) && Number.isFinite(job.pickupCoords.lng)
        ? job.pickupCoords
        : (Number.isFinite(job.lat) && Number.isFinite(job.lng) ? { lat: job.lat, lng: job.lng } : null);
      if (!pc) return;
      const pPos = project(pc.lat, pc.lng);
      const targetDriverId = job.assignedDriverId || job.offeredDriverId;
      const drv = drivers.find((d) => d.id === targetDriverId);
      const isSos = job.source === 'twilio-voice-sos';
      if (drv && Number.isFinite(drv.lat) && Number.isFinite(drv.lng)) {
        const dPos = project(drv.lat, drv.lng);
        taxiRadar.appendChild(svgEl('line', {
          x1: dPos.x,
          y1: dPos.y,
          x2: pPos.x,
          y2: pPos.y,
          stroke: isSos ? '#b91c1c' : '#2563eb',
          'stroke-width': 1.6,
          'stroke-dasharray': job.status === 'ACCEPTED' ? '' : '4 3',
        }));
      }
      taxiRadar.appendChild(svgEl('rect', {
        x: pPos.x - 4,
        y: pPos.y - 4,
        width: 8,
        height: 8,
        fill: isSos ? '#b91c1c' : '#2563eb',
      }));
    });

    // Active SOS rings
    activeAlerts.forEach((alert) => {
      if (!Number.isFinite(alert.lat) || !Number.isFinite(alert.lng)) return;
      const aPos = project(alert.lat, alert.lng);
      taxiRadar.appendChild(svgEl('circle', {
        cx: aPos.x,
        cy: aPos.y,
        r: 12,
        fill: 'rgba(185,28,28,0.12)',
        stroke: '#b91c1c',
        'stroke-width': 1.5,
      }));
      const sTxt = svgEl('text', { x: aPos.x + 14, y: aPos.y + 3, fill: '#b91c1c', 'font-size': 9, 'font-weight': 700, 'font-family': 'ui-monospace, monospace' });
      sTxt.textContent = 'SOS';
      taxiRadar.appendChild(sTxt);
    });

    // Driver markers
    drivers.forEach((d) => {
      if (!Number.isFinite(d.lat) || !Number.isFinite(d.lng)) return;
      const pos = project(d.lat, d.lng);
      const isMatched = highlightedDriverIds.has(d.id);
      let fill = '#9ca3af';
      if (d.status === 'DURAKTAYIM') fill = '#111827';
      else if (d.status === 'BOS') fill = '#15803d';
      if (isMatched) {
        taxiRadar.appendChild(svgEl('circle', { cx: pos.x, cy: pos.y, r: 9, fill: 'rgba(37,99,235,0.15)', stroke: '#2563eb', 'stroke-width': 1.4 }));
        fill = '#2563eb';
      }
      taxiRadar.appendChild(svgEl('circle', { cx: pos.x, cy: pos.y, r: isMatched ? 4.5 : 3.8, fill }));
      const lbl = svgEl('text', {
        x: pos.x + 6,
        y: pos.y + 3,
        fill: isMatched ? '#111827' : '#5b6472',
        'font-size': 8.5,
        'font-family': 'ui-monospace, monospace',
      });
      lbl.textContent = (d.plate || d.id).replace(/^34\s+TKS\s+/i, '#');
      taxiRadar.appendChild(lbl);
    });

    const freeCount = drivers.filter((d) => d.status === 'BOS' || d.status === 'DURAKTAYIM').length;
    radarSummary.textContent = currentLang === 'tr'
      ? `${drivers.length} araç · ${freeCount} uygun · ${activeJobs.length} aktif iş · ${activeAlerts.length} SOS`
      : `${drivers.length} vehicles · ${freeCount} available · ${activeJobs.length} active · ${activeAlerts.length} SOS`;
  }

  function prependFeedItem(title, detail, isSos) {
    if (!hasRealEvent) {
      eventFeed.replaceChildren();
      hasRealEvent = true;
    }

    const li = document.createElement('li');
    li.className = 'feed-item';

    const head = document.createElement('div');
    head.className = isSos ? 'feed-head sos' : 'feed-head';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'feed-meta';
    timeSpan.textContent = new Date().toLocaleTimeString();

    head.appendChild(titleSpan);
    head.appendChild(timeSpan);

    const body = document.createElement('div');
    body.className = 'muted';
    body.textContent = detail;

    li.appendChild(head);
    li.appendChild(body);
    eventFeed.insertBefore(li, eventFeed.firstChild);

    while (eventFeed.children.length > 25) {
      eventFeed.removeChild(eventFeed.lastChild);
    }
  }

  function renderResult(data) {
    if (data.sessionCallSid || data.callSid) {
      activeCallSid = data.sessionCallSid || data.callSid;
      updateSessionLabel();
    }

    replySection.hidden = false;
    const isSos = data.urgency === 'emergency';
    replySection.className = isSos ? 'reply-block sos' : 'reply-block';

    stepReceived.className = 'pipeline-step done';
    stepIntent.className = isSos ? 'pipeline-step sos' : 'pipeline-step done';
    stepIntentLabel.textContent = data.intent ? `${data.intent}` : t('stepIntent');
    if (data.job && data.job.offeredDriverName) {
      stepMatched.className = isSos ? 'pipeline-step sos' : 'pipeline-step done';
      stepMatchedLabel.textContent = data.job.offeredDriverName;
    } else {
      stepMatched.className = 'pipeline-step';
      stepMatchedLabel.textContent = t('stepVehicle');
    }
    if (data.confirmation && data.confirmation.body) {
      stepConfirm.className = 'pipeline-step done';
      stepConfirmLabel.textContent = data.confirmation.channel.toUpperCase();
    } else {
      stepConfirm.className = 'pipeline-step';
      stepConfirmLabel.textContent = t('stepConfirm');
    }

    metaIntent.textContent = `intent: ${data.intent || '-'} (${data.urgency || 'normal'})`;
    metaLang.textContent = `lang: ${data.language || '-'}`;
    if (data.metrics) {
      metaLatency.textContent = `${data.metrics.totalMs} ms (extract ${data.metrics.extractMs} · dispatch ${data.metrics.dispatchMs})`;
    } else {
      metaLatency.textContent = 'ws-live';
    }
    replyText.textContent = data.replyText || '';
    speakIfEnabled(data.replyText || '', data.language || currentLang);

    if (data.confirmation && data.confirmation.body) {
      confirmBox.hidden = false;
      confirmTitle.textContent =
        `${data.confirmation.channel.toUpperCase()} ${t('confirmPreview')} · ${data.confirmation.mode} (${data.confirmation.to})`;
      confirmBody.textContent = data.confirmation.body;
    } else {
      confirmBox.hidden = true;
    }

    resultJson.textContent = JSON.stringify(
      {
        sessionCallSid: data.sessionCallSid || data.callSid,
        intent: data.intent,
        urgency: data.urgency,
        engineSource: data.engineSource,
        turnCount: data.turnCount,
        pendingIntent: data.pendingIntent,
        bargeInCount: data.bargeInCount,
        metrics: data.metrics,
        address: data.address,
        jobId: data.job ? data.job.id : null,
        jobStatus: data.job ? data.job.status : null,
        offeredDriver: data.job ? data.job.offeredDriverName : null,
        selectionMode: data.job ? data.job.selectionMode : null,
        sosId: data.sosAlert ? data.sosAlert.id : null,
      },
      null,
      2
    );
  }

  function closeRelayWs() {
    if (relaySocket) {
      try {
        relaySocket.close();
      } catch (_) {}
      relaySocket = null;
    }
  }

  function ensureRelayWs() {
    return new Promise((resolve, reject) => {
      if (relaySocket && relaySocket.readyState === WebSocket.OPEN) {
        return resolve(relaySocket);
      }
      closeRelayWs();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/conversation-relay`;
      const ws = new WebSocket(url);
      relaySocket = ws;
      setStatus(wsStatus, t('wsConnecting'), '');

      ws.onopen = () => {
        setStatus(wsStatus, t('wsOpen'), 'ok');
        const setupMsg = {
          type: 'setup',
          callSid: activeCallSid || `WS-${Date.now().toString(36)}`,
          from: callerPhoneInput.value.trim() || '+14155550199',
          to: '+15551234567',
        };
        ws.send(JSON.stringify(setupMsg));
        logWs('->', setupMsg);
        resolve(ws);
      };

      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch (_) {
          return;
        }
        logWs('<-', msg);
        if (msg.type === 'text') {
          renderResult({
            callSid: activeCallSid,
            intent: 'ws-reply',
            urgency: /acil|emergency/i.test(msg.token || '') ? 'emergency' : 'normal',
            engineSource: 'ws-conversation-relay',
            language: String(msg.lang || '').startsWith('en') ? 'en' : 'tr',
            replyText: msg.token || '',
          });
          setStatus(formStatus, 'WS reply received.', 'ok');
        } else if (msg.type === 'info' && msg.event === 'barge_in_acked') {
          setStatus(formStatus, `Barge-in acked (${msg.bargeInCount}).`, '');
        }
      };

      ws.onerror = () => {
        setStatus(wsStatus, t('wsError'), 'sos');
        reject(new Error(t('wsError')));
      };

      ws.onclose = () => {
        if (relaySocket === ws) relaySocket = null;
        setStatus(wsStatus, wsModeToggle.checked ? t('wsClosed') : t('httpMode'), '');
      };
    });
  }

  wsModeToggle.addEventListener('change', () => {
    if (wsModeToggle.checked) {
      ensureRelayWs().catch((err) => setStatus(formStatus, err.message, 'sos'));
    } else {
      closeRelayWs();
      setStatus(wsStatus, t('httpMode'), '');
    }
  });

  async function submitUtterance(utterance, callerPhone) {
    const text = String(utterance || '').trim();
    if (!text) return;

    if (wsModeToggle.checked) {
      try {
        const ws = await ensureRelayWs();
        const frame = { type: 'prompt', voicePrompt: text };
        ws.send(JSON.stringify(frame));
        logWs('->', frame);
        setStatus(formStatus, 'WS frame sent...', '');
      } catch (err) {
        setStatus(formStatus, err.message, 'sos');
      }
      return;
    }

    sendBtn.disabled = true;
    setStatus(formStatus, t('processing'), '');

    try {
      const payload = {
        utterance: text,
        callerPhone: String(callerPhone || '').trim(),
      };
      if (activeCallSid) payload.callSid = activeCallSid;

      const resp = await fetch('/api/voice/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      renderResult(data);
      if (data.urgency === 'emergency') {
        setStatus(formStatus, currentLang === 'tr' ? 'Acil SOS alarmı ve en yakın araç sevk edildi.' : 'SOS alert triggered and nearest vehicle dispatched.', 'sos');
      } else {
        setStatus(formStatus, `${data.metrics ? data.metrics.totalMs : '-'} ms`, 'ok');
      }
    } catch (err) {
      setStatus(formStatus, err.message, 'sos');
    } finally {
      sendBtn.disabled = false;
    }
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    submitUtterance(utteranceInput.value, callerPhoneInput.value);
  });

  newSessionBtn.addEventListener('click', () => {
    activeCallSid = null;
    updateSessionLabel();
    setStatus(formStatus, t('ready'), '');
  });

  if (outboundForm) {
    outboundForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const phone = outboundPhone.value.trim();
      outboundBtn.disabled = true;
      setStatus(outboundStatus, t('processing'), '');
      try {
        const resp = await fetch('/api/voice/outbound-call', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: phone, language: currentLang }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        if (data.mode === 'live') {
          setStatus(outboundStatus, `Live call started (CallSid: ${data.callSid})`, 'ok');
        } else {
          setStatus(outboundStatus, `Dry-run validated (${data.to})`, 'ok');
        }
      } catch (err) {
        setStatus(outboundStatus, err.message, 'sos');
      } finally {
        outboundBtn.disabled = !(lastHealth && lastHealth.twilioOutboundConfigured);
      }
    });
  }

  dtmf9Btn.addEventListener('click', async () => {
    if (wsModeToggle.checked) {
      try {
        const ws = await ensureRelayWs();
        const frame = { type: 'dtmf', digit: '9' };
        ws.send(JSON.stringify(frame));
        logWs('->', frame);
        setStatus(formStatus, 'DTMF 9 SOS sent.', 'sos');
      } catch (err) {
        setStatus(formStatus, err.message, 'sos');
      }
      return;
    }
    utteranceInput.value = 'Emergency SOS alert pressed via DTMF 9';
    submitUtterance(utteranceInput.value, callerPhoneInput.value);
  });

  interruptBtn.addEventListener('click', async () => {
    if (window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    if (wsModeToggle.checked) {
      try {
        const ws = await ensureRelayWs();
        const frame = { type: 'interrupt', utteranceUntilInterrupt: replyText.textContent.slice(0, 60) };
        ws.send(JSON.stringify(frame));
        logWs('->', frame);
      } catch (err) {
        setStatus(formStatus, err.message, 'sos');
      }
    } else {
      setStatus(formStatus, currentLang === 'tr' ? 'Ses kesildi (interrupt için WS modunu açın).' : 'Audio stopped (enable WS mode for interrupt frame).', '');
    }
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.getAttribute('data-action');
      if (action === 'multiturn') {
        activeCallSid = null;
        utteranceInput.value = 'Taksi lazım';
        await submitUtterance('Taksi lazım', callerPhoneInput.value);
        setTimeout(() => {
          utteranceInput.value = 'İstiklal Caddesi No 42';
          submitUtterance('İstiklal Caddesi No 42', callerPhoneInput.value);
        }, 600);
        return;
      }
      if (action === 'status') {
        const q = currentLang === 'tr' ? 'Taksime ne oldu?' : 'Where is my taxi?';
        utteranceInput.value = q;
        await submitUtterance(q, callerPhoneInput.value);
        return;
      }
      const text = btn.getAttribute('data-utterance') || '';
      const phone = btn.getAttribute('data-phone') || '';
      utteranceInput.value = text;
      callerPhoneInput.value = phone;
      submitUtterance(text, phone);
    });
  });

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyLanguage(btn.getAttribute('data-lang')));
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      document.querySelectorAll('.tab-btn').forEach((b) => {
        const isActive = b.getAttribute('data-tab') === tab;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      document.getElementById('panelRadar').hidden = tab !== 'radar';
      document.getElementById('panelFeed').hidden = tab !== 'feed';
      document.getElementById('panelTrace').hidden = tab !== 'trace';
    });
  });

  // Trial mode: only a server running on this computer with its own Deepgram key offers it.
  const TRIAL_MAX_MS = 20000;
  let trialRecorder = null;
  let trialAudio = null;

  function silenceTrial() {
    if (trialAudio) trialAudio.pause();
    trialAudio = null;
  }

  async function trialRequest(path, contentType, body) {
    const res = await fetch(`/api/speech-trial/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    });
    if (!res.ok) throw new Error((await res.json()).error || `HTTP ${res.status}`);
    return res;
  }

  async function speakWithTrial(text, lang) {
    try {
      const res = await trialRequest('speak', 'application/json', JSON.stringify({ text, language: lang }));
      const url = URL.createObjectURL(await res.blob());
      silenceTrial();
      trialAudio = new Audio(url);
      trialAudio.addEventListener('ended', () => URL.revokeObjectURL(url));
      await trialAudio.play();
    } catch (err) {
      setStatus(formStatus, err.message, 'sos');
    }
  }

  async function transcribeTrial(blob) {
    setStatus(formStatus, t('processing'), '');
    try {
      const res = await trialRequest(`listen?lang=${currentLang}`, blob.type, blob);
      const heard = await res.json();
      if (!heard.transcript) {
        setStatus(formStatus, t('trialEmpty'), 'sos');
        return;
      }
      utteranceInput.value = heard.transcript;
      await submitUtterance(heard.transcript, callerPhoneInput.value);
      if (formStatus.classList.contains('sos')) return;
      setStatus(formStatus, `${t('trialHeard')}: %${Math.round(heard.confidence * 100)}`, 'ok');
    } catch (err) {
      setStatus(formStatus, err.message, 'sos');
    }
  }

  async function toggleTrialRecording() {
    if (trialRecorder) {
      if (trialRecorder.state === 'recording') trialRecorder.stop();
      return;
    }
    silenceTrial();
    micBtn.disabled = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      const chunks = [];
      const timer = setTimeout(() => recorder.stop(), TRIAL_MAX_MS);
      recorder.addEventListener('dataavailable', (ev) => chunks.push(ev.data));
      recorder.addEventListener('stop', () => {
        clearTimeout(timer);
        stream.getTracks().forEach((track) => track.stop());
        trialRecorder = null;
        micBtn.textContent = t('btnMic');
        transcribeTrial(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
      });
      recorder.start();
      trialRecorder = recorder;
      micBtn.textContent = t('micStop');
      setStatus(formStatus, t('trialListening'), '');
    } catch (err) {
      setStatus(formStatus, `Mic error: ${err.name}`, 'sos');
    } finally {
      micBtn.disabled = false;
    }
  }

  function startTrialMode() {
    applyLanguage('tr');
    ttsToggle.checked = true;
    micBtn.disabled = false;
    micBtn.textContent = t('btnMic');
    setStatus(formStatus, t('trialReady'), 'ok');
  }

  micBtn.addEventListener('click', () => {
    if (lastHealth && lastHealth.speechTrial) toggleTrialRecording();
  });

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    micBtn.disabled = true;
    micBtn.textContent = t('micUnsupported');
  } else {
    let activeRec = null;
    micBtn.addEventListener('click', () => {
      if (lastHealth && lastHealth.speechTrial) return;
      if (activeRec) {
        activeRec.stop();
        return;
      }
      const rec = new SpeechRecognition();
      rec.lang = currentLang === 'en' ? 'en-US' : 'tr-TR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      activeRec = rec;
      micBtn.textContent = t('micListening');
      setStatus(formStatus, t('speakNow'), '');
      rec.onresult = (event) => {
        const transcript = event.results && event.results[0] && event.results[0][0]
          ? event.results[0][0].transcript
          : '';
        if (transcript) {
          utteranceInput.value = transcript;
          submitUtterance(transcript, callerPhoneInput.value);
        }
      };
      rec.onerror = (event) => setStatus(formStatus, `Mic error: ${event.error}`, 'sos');
      rec.onend = () => {
        activeRec = null;
        micBtn.textContent = t('btnMic');
      };
      rec.start();
    });
  }

  function upsertById(arr, item) {
    if (!item || !item.id) return arr;
    const idx = arr.findIndex((x) => x && x.id === item.id);
    if (idx >= 0) arr[idx] = item;
    else arr.unshift(item);
    return arr;
  }

  function connectSse() {
    if (typeof EventSource !== 'function') {
      setStatus(sseStatus, 'SSE unsupported', 'sos');
      return;
    }
    const es = new EventSource('/api/events');
    es.addEventListener('open', () => setStatus(sseStatus, t('sseOpen'), 'ok'));
    es.addEventListener('error', () => setStatus(sseStatus, t('sseLost'), 'sos'));
    es.addEventListener('snapshot', (ev) => {
      const snap = (JSON.parse(ev.data) || {}).payload || {};
      if (snap.station) fleetState.station = snap.station;
      if (Array.isArray(snap.drivers)) fleetState.drivers = snap.drivers;
      if (Array.isArray(snap.jobs)) fleetState.jobs = snap.jobs;
      if (Array.isArray(snap.sosAlerts)) fleetState.sosAlerts = snap.sosAlerts;
      renderRadar();
    });
    es.addEventListener('driver_updated', (ev) => {
      const driver = (JSON.parse(ev.data) || {}).payload || {};
      fleetState.drivers = upsertById(fleetState.drivers, driver);
      renderRadar();
    });
    const handleJobOffered = (ev) => {
      const job = (JSON.parse(ev.data) || {}).payload || {};
      fleetState.jobs = upsertById(fleetState.jobs, job);
      renderRadar();
      const label = job.source === 'twilio-voice-sos' ? `SOS OFFERED · ${job.id}` : `OFFERED · ${job.id}`;
      prependFeedItem(
        label,
        `${job.customerText} | mode=${job.selectionMode} | driver=${job.offeredDriverName || 'Dispatcher'}`,
        job.source === 'twilio-voice-sos'
      );
    };
    const handleJobStateChange = (prefix) => (ev) => {
      const job = (JSON.parse(ev.data) || {}).payload || {};
      fleetState.jobs = upsertById(fleetState.jobs, job);
      renderRadar();
      prependFeedItem(
        `${prefix} · ${job.id} (${job.status || '-'})`,
        `Offered: ${job.offeredDriverName || '-'} | Assigned: ${job.assignedDriverName || '-'}`,
        false
      );
    };
    es.addEventListener('job_offered', handleJobOffered);
    es.addEventListener('job_created', handleJobOffered);
    es.addEventListener('job_accepted', (ev) => {
      const job = (JSON.parse(ev.data) || {}).payload || {};
      fleetState.jobs = upsertById(fleetState.jobs, job);
      renderRadar();
      prependFeedItem(`ACCEPTED · ${job.id}`, `Driver: ${job.assignedDriverName || job.offeredDriverName || '-'}`, false);
    });
    es.addEventListener('job_updated', handleJobStateChange('UPDATED'));
    es.addEventListener('job_unassigned', handleJobStateChange('UNASSIGNED'));
    es.addEventListener('job_completed', handleJobStateChange('COMPLETED'));
    es.addEventListener('job_cancelled', handleJobStateChange('CANCELLED'));
    es.addEventListener('sos_triggered', (ev) => {
      const alert = (JSON.parse(ev.data) || {}).payload || {};
      fleetState.sosAlerts = upsertById(fleetState.sosAlerts, alert);
      renderRadar();
      prependFeedItem(`EMERGENCY SOS · ${alert.id}`, `${alert.note} (${alert.lat}, ${alert.lng})`, true);
    });
    es.addEventListener('sos_resolved', (ev) => {
      const alert = (JSON.parse(ev.data) || {}).payload || {};
      fleetState.sosAlerts = upsertById(fleetState.sosAlerts, alert);
      renderRadar();
      prependFeedItem(`SOS RESOLVED · ${alert.id}`, `By: ${alert.resolvedBy || 'Dispatcher'}`, false);
    });
  }

  async function loadHealth() {
    try {
      const res = await fetch('/health');
      if (!res.ok) return;
      lastHealth = await res.json();
      applyHealthUi();
      if (lastHealth.speechTrial) startTrialMode();
    } catch (_) {}
  }

  applyLanguage('en');
  loadHealth();
  connectSse();
}());
