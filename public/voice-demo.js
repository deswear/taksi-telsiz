(function () {
  'use strict';

  const form = document.getElementById('voiceForm');
  const utteranceInput = document.getElementById('utteranceInput');
  const callerPhoneInput = document.getElementById('callerPhone');
  const callSidInput = document.getElementById('callSidInput');
  const wsModeToggle = document.getElementById('wsModeToggle');
  const ttsToggle = document.getElementById('ttsToggle');
  const wsStatus = document.getElementById('wsStatus');
  const sendBtn = document.getElementById('sendBtn');
  const micBtn = document.getElementById('micBtn');
  const dtmf9Btn = document.getElementById('dtmf9Btn');
  const interruptBtn = document.getElementById('interruptBtn');
  const formStatus = document.getElementById('formStatus');
  const replySection = document.getElementById('replySection');
  const metaIntent = document.getElementById('metaIntent');
  const metaSource = document.getElementById('metaSource');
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
  const eventFeed = document.getElementById('eventFeed');
  const wsLog = document.getElementById('wsLog');

  let hasRealEvent = false;
  let relaySocket = null;
  let wsLines = [];

  function setStatus(el, text, cls) {
    el.textContent = text;
    el.className = cls ? `status-line ${cls}` : 'status-line';
  }

  function logWs(direction, obj) {
    const line = `${new Date().toLocaleTimeString('tr-TR')} ${direction} ${JSON.stringify(obj)}`;
    wsLines.unshift(line);
    if (wsLines.length > 20) wsLines.length = 20;
    wsLog.textContent = wsLines.join('\n');
  }

  function speakIfEnabled(text, lang) {
    if (!ttsToggle.checked || !window.speechSynthesis || !text) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === 'en' ? 'en-US' : 'tr-TR';
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  function prependFeedItem(title, detail, isSos) {
    if (!hasRealEvent) {
      eventFeed.innerHTML = '';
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
    timeSpan.textContent = new Date().toLocaleTimeString('tr-TR');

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
    replySection.hidden = false;
    replySection.className = data.urgency === 'emergency' ? 'reply-block sos' : 'reply-block';
    metaIntent.textContent = `intent: ${data.intent || '-'} (${data.urgency || 'normal'})`;
    metaSource.textContent = `source: ${data.engineSource || 'websocket'}`;
    metaLang.textContent = `lang: ${data.language || '-'}`;
    if (data.metrics) {
      metaLatency.textContent = `extract=${data.metrics.extractMs}ms dispatch=${data.metrics.dispatchMs}ms total=${data.metrics.totalMs}ms`;
    } else {
      metaLatency.textContent = 'latency: ws-live';
    }
    replyText.textContent = data.replyText || '';
    speakIfEnabled(data.replyText || '', data.language || 'tr');
    if (data.confirmation && data.confirmation.body) {
      confirmBox.hidden = false;
      confirmTitle.textContent =
        `${data.confirmation.channel.toUpperCase()} Onay · ${data.confirmation.mode} (${data.confirmation.to})`;
      confirmBody.textContent = data.confirmation.body;
    } else {
      confirmBox.hidden = true;
    }
    resultJson.textContent = JSON.stringify(
      {
        callSid: data.callSid,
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
      setStatus(wsStatus, 'WS bağlanıyor...', '');

      ws.onopen = () => {
        setStatus(wsStatus, 'WS açık (/ws/conversation-relay)', 'ok');
        const setupMsg = {
          type: 'setup',
          callSid: callSidInput.value.trim() || 'CA-DEMO-01',
          from: callerPhoneInput.value.trim() || '+905551112233',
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
            callSid: callSidInput.value.trim() || 'CA-DEMO-01',
            intent: 'ws-reply',
            urgency: /acil|emergency/i.test(msg.token || '') ? 'emergency' : 'normal',
            engineSource: 'ws-conversation-relay',
            language: /taxi|emergency/i.test(msg.token || '') ? 'en' : 'tr',
            replyText: msg.token || '',
          });
          setStatus(formStatus, 'WebSocket yanıtı alındı.', 'ok');
        } else if (msg.type === 'info' && msg.event === 'barge_in_acked') {
          setStatus(formStatus, `Barge-in onaylandı (toplam: ${msg.bargeInCount}).`, '');
        }
      };

      ws.onerror = () => {
        setStatus(wsStatus, 'WS bağlantı hatası', 'sos');
        reject(new Error('WebSocket bağlantısı kurulamadı'));
      };

      ws.onclose = () => {
        if (relaySocket === ws) relaySocket = null;
        if (wsModeToggle.checked) {
          setStatus(wsStatus, 'WS kapandı', '');
        } else {
          setStatus(wsStatus, 'HTTP Simulate modu', '');
        }
      };
    });
  }

  wsModeToggle.addEventListener('change', () => {
    if (wsModeToggle.checked) {
      ensureRelayWs().catch((err) => setStatus(formStatus, err.message, 'sos'));
    } else {
      closeRelayWs();
      setStatus(wsStatus, 'HTTP Simulate modu', '');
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
        setStatus(formStatus, 'WS çerçevesi gönderildi...', '');
      } catch (err) {
        setStatus(formStatus, `WS Hatası: ${err.message}`, 'sos');
      }
      return;
    }

    sendBtn.disabled = true;
    setStatus(formStatus, 'İşleniyor...', '');

    try {
      const resp = await fetch('/api/voice/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          utterance: text,
          callerPhone: String(callerPhone || '').trim(),
          callSid: callSidInput.value.trim() || 'CA-DEMO-01',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      renderResult(data);
      if (data.urgency === 'emergency') {
        setStatus(formStatus, 'Acil SOS alarmı ve en yakın araç sevk edildi.', 'sos');
      } else {
        setStatus(formStatus, `Tamamlandı (${data.metrics ? data.metrics.totalMs : '-'} ms).`, 'ok');
      }
    } catch (err) {
      setStatus(formStatus, `Hata: ${err.message}`, 'sos');
    } finally {
      sendBtn.disabled = false;
    }
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    submitUtterance(utteranceInput.value, callerPhoneInput.value);
  });

  if (outboundForm) {
    outboundForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const phone = outboundPhone.value.trim();
      outboundBtn.disabled = true;
      setStatus(outboundStatus, 'Arama başlatılıyor...', '');
      try {
        const resp = await fetch('/api/voice/outbound-call', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: phone }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        if (data.mode === 'live') {
          setStatus(outboundStatus, `Canlı arama başlatıldı (CallSid: ${data.callSid})`, 'ok');
        } else {
          setStatus(outboundStatus, `Dry-run onaylandı (${data.to} → ${data.twimlUrl})`, 'ok');
        }
      } catch (err) {
        setStatus(outboundStatus, `Hata: ${err.message}`, 'sos');
      } finally {
        outboundBtn.disabled = false;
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
        setStatus(formStatus, 'DTMF 9 SOS gönderildi.', 'sos');
      } catch (err) {
        setStatus(formStatus, err.message, 'sos');
      }
      return;
    }
    utteranceInput.value = 'Acil yardım SOS çağrısı tuşlandı';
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
      setStatus(formStatus, 'Ses kesildi (interrupt için WS modunu açın).', '');
    }
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.getAttribute('data-action');
      if (action === 'multiturn') {
        const sid = callSidInput.value.trim() || 'CA-MULTI-01';
        callSidInput.value = sid;
        utteranceInput.value = 'Taksi lazım';
        await submitUtterance('Taksi lazım', callerPhoneInput.value);
        setTimeout(() => {
          utteranceInput.value = 'İstiklal Caddesi No 42';
          submitUtterance('İstiklal Caddesi No 42', callerPhoneInput.value);
        }, 600);
        return;
      }
      if (action === 'status') {
        utteranceInput.value = 'Taksime ne oldu?';
        await submitUtterance('Taksime ne oldu?', callerPhoneInput.value);
        return;
      }
      const text = btn.getAttribute('data-utterance') || '';
      const phone = btn.getAttribute('data-phone') || '';
      utteranceInput.value = text;
      callerPhoneInput.value = phone;
      submitUtterance(text, phone);
    });
  });

  // Optional Web Speech API microphone support
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    micBtn.disabled = true;
    micBtn.textContent = 'Mikrofon yok';
  } else {
    let activeRec = null;
    micBtn.addEventListener('click', () => {
      if (activeRec) {
        activeRec.stop();
        return;
      }
      const rec = new SpeechRecognition();
      rec.lang = 'tr-TR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      activeRec = rec;
      micBtn.textContent = 'Dinleniyor...';
      setStatus(formStatus, 'Konuşun...', '');

      rec.onresult = (event) => {
        const transcript = event.results && event.results[0] && event.results[0][0]
          ? event.results[0][0].transcript
          : '';
        if (transcript) {
          utteranceInput.value = transcript;
          submitUtterance(transcript, callerPhoneInput.value);
        }
      };
      rec.onerror = (event) => {
        setStatus(formStatus, `Mikrofon hatası: ${event.error}`, 'sos');
      };
      rec.onend = () => {
        activeRec = null;
        micBtn.textContent = 'Mikrofon';
      };
      rec.start();
    });
  }

  function connectSse() {
    if (typeof EventSource !== 'function') {
      setStatus(sseStatus, 'Tarayıcı SSE desteklemiyor.', 'sos');
      return;
    }
    const es = new EventSource('/api/events');
    es.addEventListener('open', () => setStatus(sseStatus, 'Canlı bağlantı açık.', 'ok'));
    es.addEventListener('error', () => setStatus(sseStatus, 'Bağlantı koptu, yeniden bağlanılıyor...', 'sos'));
    es.addEventListener('job_created', (ev) => {
      const job = (JSON.parse(ev.data) || {}).payload || {};
      const label = job.source === 'twilio-voice-sos' ? `SOS İŞ · ${job.id}` : `YENİ İŞ · ${job.id}`;
      prependFeedItem(
        label,
        `${job.customerText} | mod=${job.selectionMode} | aday=${job.offeredDriverName || 'Dispeçer'}`,
        job.source === 'twilio-voice-sos'
      );
    });
    es.addEventListener('job_updated', (ev) => {
      const job = (JSON.parse(ev.data) || {}).payload || {};
      prependFeedItem(
        `İŞ GÜNCELLENDİ · ${job.id} (${job.status})`,
        `Önerilen: ${job.offeredDriverName || '-'} | Atanan: ${job.assignedDriverName || '-'}`,
        false
      );
    });
    es.addEventListener('sos_triggered', (ev) => {
      const alert = (JSON.parse(ev.data) || {}).payload || {};
      prependFeedItem(`ACİL SOS · ${alert.id}`, `${alert.note} (${alert.lat}, ${alert.lng})`, true);
    });
    es.addEventListener('sos_resolved', (ev) => {
      const alert = (JSON.parse(ev.data) || {}).payload || {};
      prependFeedItem(`SOS KAPANDI · ${alert.id}`, `Kapatan: ${alert.resolvedBy || 'Dispeçer'}`, false);
    });
  }

  connectSse();
}());
