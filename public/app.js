(function () {
  'use strict';

  const { parseAddressInput } = window.TaksiAddressParser;

  const state = {
    data: null,
    activeDriverId: localStorage.getItem('taksi_driver_id') || 'drv-1',
    mode: localStorage.getItem('taksi_ui_mode') || 'driver',
    isRecording: false,
    mediaRecorder: null,
    audioChunks: [],
    recordStartAt: 0,
    recognition: null,
    liveTranscript: '',
    countdownHandle: null,
  };

  const els = {
    stationSubtitle: document.getElementById('stationSubtitle'),
    connBadge: document.getElementById('connBadge'),
    tabDriverBtn: document.getElementById('tabDriverBtn'),
    tabDispatcherBtn: document.getElementById('tabDispatcherBtn'),
    driverView: document.getElementById('driverView'),
    dispatcherView: document.getElementById('dispatcherView'),
    sosBanner: document.getElementById('sosBanner'),
    activeDriverSelect: document.getElementById('activeDriverSelect'),
    driverQueueBadge: document.getElementById('driverQueueBadge'),
    driverCoordsLabel: document.getElementById('driverCoordsLabel'),
    statusBtns: Array.from(document.querySelectorAll('.status-btn')),
    jobOfferCard: document.getElementById('jobOfferCard'),
    activeJobCard: document.getElementById('activeJobCard'),
    pttButton: document.getElementById('pttButton'),
    pttButtonLabel: document.getElementById('pttButtonLabel'),
    pttTimerLabel: document.getElementById('pttTimerLabel'),
    pttTextInput: document.getElementById('pttTextInput'),
    pttSendTextBtn: document.getElementById('pttSendTextBtn'),
    liveNavCard: document.getElementById('liveNavCard'),
    sosNoteInput: document.getElementById('sosNoteInput'),
    sosTriggerBtn: document.getElementById('sosTriggerBtn'),
    sosFeedback: document.getElementById('sosFeedback'),
    pttCountLabel: document.getElementById('pttCountLabel'),
    pttFeed: document.getElementById('pttFeed'),
    dispatchForm: document.getElementById('dispatchForm'),
    customerTextInput: document.getElementById('customerTextInput'),
    customerPhoneInput: document.getElementById('customerPhoneInput'),
    selectionModeSelect: document.getElementById('selectionModeSelect'),
    dispatchPreview: document.getElementById('dispatchPreview'),
    jobsCountLabel: document.getElementById('jobsCountLabel'),
    jobsList: document.getElementById('jobsList'),
    stationMapCanvas: document.getElementById('stationMapCanvas'),
    fleetSummaryLabel: document.getElementById('fleetSummaryLabel'),
    driverQueueList: document.getElementById('driverQueueList'),
    presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  };

  function safeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeMapHref(url) {
    const raw = String(url || '').trim();
    if (/^(https:\/\/|yandexnavi:\/\/)/i.test(raw)) return raw;
    return '#';
  }

  function formatStatusLabel(status) {
    if (status === 'DURAKTAYIM') return 'Duraktayım';
    if (status === 'BOS') return 'Boş';
    if (status === 'DOLU') return 'Dolu';
    return status || '-';
  }

  function statusPillClass(status) {
    if (status === 'DURAKTAYIM') return 'pill-info';
    if (status === 'BOS') return 'pill-ok';
    return 'pill-warn';
  }

  function formatTime(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  async function api(url, method = 'GET', body = null) {
    const opts = { method, headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function switchMode(mode) {
    state.mode = mode === 'dispatcher' ? 'dispatcher' : 'driver';
    localStorage.setItem('taksi_ui_mode', state.mode);
    els.tabDriverBtn.classList.toggle('active', state.mode === 'driver');
    els.tabDispatcherBtn.classList.toggle('active', state.mode === 'dispatcher');
    els.driverView.classList.toggle('active', state.mode === 'driver');
    els.dispatcherView.classList.toggle('active', state.mode === 'dispatcher');
    renderStationMap();
  }

  function renderDriverSelector() {
    const drivers = state.data?.drivers || [];
    if (!drivers.some((d) => d.id === state.activeDriverId) && drivers.length > 0) {
      state.activeDriverId = drivers[0].id;
    }
    const currentVal = state.activeDriverId;
    els.activeDriverSelect.innerHTML = drivers
      .map(
        (d) =>
          `<option value="${safeHtml(d.id)}">${safeHtml(d.plate)} — ${safeHtml(d.name)} (${safeHtml(formatStatusLabel(d.status))})</option>`
      )
      .join('');
    els.activeDriverSelect.value = currentVal;

    const active = drivers.find((d) => d.id === state.activeDriverId);
    const fairQueue = state.data?.fairQueue || [];
    const rank = fairQueue.findIndex((d) => d.id === state.activeDriverId);

    if (active) {
      els.driverCoordsLabel.textContent = `Konum: ${active.lat.toFixed(4)}, ${active.lng.toFixed(4)}`;
      els.driverQueueBadge.textContent =
        rank >= 0 ? `Sıra #${rank + 1} (${formatStatusLabel(active.status)})` : formatStatusLabel(active.status);
      els.driverQueueBadge.className = `pill ${statusPillClass(active.status)}`;
      els.statusBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.status === active.status);
      });
    }
  }

  function renderJobCards() {
    const jobs = state.data?.jobs || [];
    const activeDriverId = state.activeDriverId;
    const offer = jobs.find((j) => j.status === 'OFFERED' && j.offeredDriverId === activeDriverId);
    const activeJob = jobs.find((j) => j.status === 'ACCEPTED' && j.assignedDriverId === activeDriverId);

    if (state.countdownHandle) {
      clearInterval(state.countdownHandle);
      state.countdownHandle = null;
    }

    if (offer) {
      const addr = offer.parsedAddress || {};
      const maps = addr.maps || {};
      const totalMs = offer.offerTimeoutMs || 10000;
      const updateOfferCountdown = () => {
        const leftMs = Math.max(0, (offer.offerExpiresAt || Date.now()) - Date.now());
        const sec = Math.ceil(leftMs / 1000);
        const pct = Math.max(0, Math.min(100, (leftMs / totalMs) * 100));
        const secEl = document.getElementById('offerSecLeft');
        const fillEl = document.getElementById('offerBarFill');
        if (secEl) secEl.textContent = `${sec} sn`;
        if (fillEl) fillEl.style.width = `${pct}%`;
      };

      els.jobOfferCard.classList.remove('hidden');
      els.jobOfferCard.innerHTML = `
        <div class="section-head">
          <h2>Yeni İş Teklifi</h2>
          <span id="offerSecLeft" class="pill pill-warn">10 sn</span>
        </div>
        <div class="countdown-track"><div id="offerBarFill" class="countdown-fill" style="width:100%"></div></div>
        <div><strong>Alış Adresi:</strong> ${safeHtml(addr.cleanAddress || offer.customerText)}</div>
        ${offer.customerPhone ? `<div class="muted">Tel: ${safeHtml(offer.customerPhone)}</div>` : ''}
        <div class="nav-actions">
          ${maps.googleUrl ? `<a class="btn btn-map-google" href="${safeHtml(safeMapHref(maps.googleUrl))}" target="_blank" rel="noopener">Google Harita</a>` : ''}
          ${maps.yandexUrl ? `<a class="btn btn-map-yandex" href="${safeHtml(safeMapHref(maps.yandexUrl))}" target="_blank" rel="noopener">Yandex Yol Tarifi</a>` : ''}
        </div>
        <div class="offer-actions">
          <button id="btnAcceptOffer" class="btn btn-accept" type="button">İşi Al</button>
          <button id="btnRejectOffer" class="btn btn-reject" type="button">Pas Geç</button>
        </div>
      `;
      updateOfferCountdown();
      state.countdownHandle = setInterval(updateOfferCountdown, 150);

      document.getElementById('btnAcceptOffer').onclick = async () => {
        try {
          await api(`/api/jobs/${encodeURIComponent(offer.id)}/accept`, 'POST', { driverId: activeDriverId });
          await refreshState();
        } catch (err) {
          alert(err.message);
        }
      };
      document.getElementById('btnRejectOffer').onclick = async () => {
        try {
          await api(`/api/jobs/${encodeURIComponent(offer.id)}/reject`, 'POST', { driverId: activeDriverId });
          await refreshState();
        } catch (err) {
          alert(err.message);
        }
      };
    } else {
      els.jobOfferCard.classList.add('hidden');
      els.jobOfferCard.innerHTML = '';
    }

    if (activeJob) {
      const addr = activeJob.parsedAddress || {};
      const maps = addr.maps || {};
      els.activeJobCard.classList.remove('hidden');
      els.activeJobCard.innerHTML = `
        <div class="section-head">
          <h2>Aktif Yolculuk</h2>
          <span class="pill pill-ok">Onaylandı</span>
        </div>
        <div><strong>Hedef:</strong> ${safeHtml(addr.cleanAddress || activeJob.customerText)}</div>
        <div class="nav-actions">
          ${maps.googleUrl ? `<a class="btn btn-map-google" href="${safeHtml(safeMapHref(maps.googleUrl))}" target="_blank" rel="noopener">Google Yol Tarifi</a>` : ''}
          ${maps.yandexUrl ? `<a class="btn btn-map-yandex" href="${safeHtml(safeMapHref(maps.yandexUrl))}" target="_blank" rel="noopener">Yandex Yol Tarifi</a>` : ''}
        </div>
        <div class="offer-actions">
          <button id="btnCompleteBos" class="btn btn-primary" type="button">Yolculuğu Bitir (Boş)</button>
          <button id="btnCompleteDurak" class="btn btn-secondary" type="button">Durağa Dön (Sıraya Gir)</button>
        </div>
      `;
      document.getElementById('btnCompleteBos').onclick = async () => {
        await api(`/api/jobs/${encodeURIComponent(activeJob.id)}/complete`, 'POST', {
          driverId: activeDriverId,
          nextStatus: 'BOS',
        });
        await refreshState();
      };
      document.getElementById('btnCompleteDurak').onclick = async () => {
        await api(`/api/jobs/${encodeURIComponent(activeJob.id)}/complete`, 'POST', {
          driverId: activeDriverId,
          nextStatus: 'DURAKTAYIM',
        });
        await refreshState();
      };
    } else {
      els.activeJobCard.classList.add('hidden');
      els.activeJobCard.innerHTML = '';
    }
  }

  function renderNavCard(parsed) {
    if (!parsed || !parsed.hasNavigableTarget) {
      els.liveNavCard.classList.add('hidden');
      els.liveNavCard.innerHTML = '';
      return;
    }
    const maps = parsed.maps || {};
    els.liveNavCard.classList.remove('hidden');
    els.liveNavCard.innerHTML = `
      <div class="section-head">
        <strong>Algılanan Adres: ${safeHtml(parsed.cleanAddress)}</strong>
        <span class="pill pill-info">${safeHtml(parsed.confidence)}</span>
      </div>
      <div class="nav-actions">
        <a class="btn btn-map-google" href="${safeHtml(safeMapHref(maps.googleUrl))}" target="_blank" rel="noopener">Google Harita Başlat</a>
        <a class="btn btn-map-yandex" href="${safeHtml(safeMapHref(maps.yandexUrl))}" target="_blank" rel="noopener">Yandex Yol Tarifi Başlat</a>
      </div>
    `;
  }

  function renderPttFeed() {
    const log = state.data?.pttLog || [];
    els.pttCountLabel.textContent = `${log.length} anons`;
    if (log.length === 0) {
      els.pttFeed.innerHTML = '<div class="muted">Henüz telsiz anonsu yok. Bas-konuş ile anons yap.</div>';
      return;
    }
    els.pttFeed.innerHTML = log
      .slice(0, 12)
      .map((item) => {
        const nav = item.parsedAddress;
        const navHtml = nav
          ? `<div class="nav-actions">
              <a class="btn btn-map-google" href="${safeHtml(safeMapHref(nav.maps?.googleUrl))}" target="_blank" rel="noopener">Google: ${safeHtml(nav.cleanAddress)}</a>
              <a class="btn btn-map-yandex" href="${safeHtml(safeMapHref(nav.maps?.yandexUrl))}" target="_blank" rel="noopener">Yandex</a>
            </div>`
          : '';
        const audioHtml = item.audioDataUrl
          ? `<audio controls preload="none" src="${safeHtml(item.audioDataUrl)}"></audio>`
          : '';
        return `
          <div class="feed-item">
            <div class="feed-item-top">
              <strong>${safeHtml(item.driverPlate)} • ${safeHtml(item.driverName)}</strong>
              <small class="muted">${safeHtml(formatTime(item.createdAt))}</small>
            </div>
            ${item.transcript ? `<div>${safeHtml(item.transcript)}</div>` : '<div class="muted">[Sesli anons]</div>'}
            ${audioHtml}
            ${navHtml}
          </div>
        `;
      })
      .join('');
  }

  function renderSosBanner() {
    const active = (state.data?.sosAlerts || []).filter((a) => a.status === 'ACTIVE');
    if (active.length === 0) {
      els.sosBanner.classList.add('hidden');
      els.sosBanner.innerHTML = '';
      return;
    }
    els.sosBanner.classList.remove('hidden');
    els.sosBanner.innerHTML = active
      .map((a) => {
        const peers = (a.nearestPeers || [])
          .map((p) => `${safeHtml(p.plate)} (${p.distanceKm} km)`)
          .join(', ');
        return `
          <div class="feed-item-top">
            <strong>🚨 AKTİF SESSİZ SOS — ${safeHtml(a.driverPlate)} (${safeHtml(a.driverName)})</strong>
            <small>${safeHtml(formatTime(a.createdAt))}</small>
          </div>
          <div>Konum: <strong>${a.lat.toFixed(5)}, ${a.lng.toFixed(5)}</strong> • Not: ${safeHtml(a.note)}</div>
          <div class="muted">En Yakın Meslektaşlar: ${peers || '-'}</div>
          <div class="nav-actions">
            <a class="btn btn-map-google" href="${safeHtml(safeMapHref(a.maps?.googleUrl))}" target="_blank" rel="noopener">Konuma Git (Google)</a>
            <a class="btn btn-map-yandex" href="${safeHtml(safeMapHref(a.maps?.yandexUrl))}" target="_blank" rel="noopener">Konuma Git (Yandex)</a>
            <button class="btn btn-secondary" data-resolve-sos="${safeHtml(a.id)}" type="button">Müdahale Edildi / Kapat</button>
          </div>
        `;
      })
      .join('<hr style="border-color:rgba(239,68,68,0.35);width:100%">');

    Array.from(els.sosBanner.querySelectorAll('[data-resolve-sos]')).forEach((btn) => {
      btn.onclick = async () => {
        await api(`/api/sos/${encodeURIComponent(btn.dataset.resolveSos)}/resolve`, 'POST', {
          resolvedBy: 'Durak Dispeçeri',
        });
        await refreshState();
      };
    });
  }

  function renderDispatcherQueueAndJobs() {
    const drivers = state.data?.drivers || [];
    const fairQueue = state.data?.fairQueue || [];
    const counts = {
      DURAKTAYIM: drivers.filter((d) => d.status === 'DURAKTAYIM').length,
      BOS: drivers.filter((d) => d.status === 'BOS').length,
      DOLU: drivers.filter((d) => d.status === 'DOLU').length,
    };
    els.fleetSummaryLabel.textContent = `Durakta: ${counts.DURAKTAYIM} • Boş: ${counts.BOS} • Dolu: ${counts.DOLU}`;

    const ordered = [
      ...fairQueue,
      ...drivers.filter((d) => d.status === 'DOLU'),
    ];
    els.driverQueueList.innerHTML = ordered
      .map((d) => {
        const rankIdx = fairQueue.findIndex((q) => q.id === d.id);
        const rankLabel = rankIdx >= 0 ? `#${rankIdx + 1}` : 'Meşgul';
        return `
          <div class="queue-item">
            <div class="queue-item-top">
              <strong>${safeHtml(rankLabel)} • ${safeHtml(d.plate)} (${safeHtml(d.name)})</strong>
              <span class="pill ${statusPillClass(d.status)}">${safeHtml(formatStatusLabel(d.status))}</span>
            </div>
            <div class="muted">Durağa mesafe: ${d.distanceKm} km • GPS: ${d.lat.toFixed(4)}, ${d.lng.toFixed(4)}</div>
          </div>
        `;
      })
      .join('');

    const jobs = state.data?.jobs || [];
    els.jobsCountLabel.textContent = `${jobs.length} iş`;
    if (jobs.length === 0) {
      els.jobsList.innerHTML = '<div class="muted">Henüz iş dağıtımı yapılmadı.</div>';
    } else {
      els.jobsList.innerHTML = jobs
        .slice(0, 12)
        .map((j) => {
          const attempts = (j.attemptHistory || [])
            .map((a) => `${safeHtml(a.driverPlate)}:${safeHtml(a.outcome)}`)
            .join(' → ');
          const pillCls =
            j.status === 'ACCEPTED' || j.status === 'COMPLETED'
              ? 'pill-ok'
              : j.status === 'OFFERED'
                ? 'pill-warn'
                : 'pill-danger';
          return `
            <div class="feed-item">
              <div class="feed-item-top">
                <strong>${safeHtml(j.parsedAddress?.cleanAddress || j.customerText)}</strong>
                <span class="pill ${pillCls}">${safeHtml(j.status)}</span>
              </div>
              <div class="muted">
                ${j.offeredDriverName ? `Teklif: ${safeHtml(j.offeredDriverName)}` : ''}
                ${j.assignedDriverName ? `Atanan: ${safeHtml(j.assignedDriverName)}` : ''}
              </div>
              <div class="muted">Akış: ${attempts || '-'}</div>
            </div>
          `;
        })
        .join('');
    }
  }

  function renderStationMap() {
    const canvas = els.stationMapCanvas;
    if (!canvas || !state.data) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const station = state.data.station;
    const drivers = state.data.drivers || [];
    const activeSos = new Set((state.data.sosAlerts || []).filter((s) => s.status === 'ACTIVE').map((s) => s.driverId));

    ctx.clearRect(0, 0, w, h);

    // Subtle radar grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let r = 45; r <= 180; r += 45) {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const project = (lat, lng) => {
      const dx = (lng - station.lng) * 5200;
      const dy = (station.lat - lat) * 6800;
      return {
        x: Math.max(24, Math.min(w - 24, w / 2 + dx)),
        y: Math.max(24, Math.min(h - 24, h / 2 + dy)),
      };
    };

    // Station marker
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(w / 2 - 7, h / 2 - 7, 14, 14);
    ctx.fillStyle = '#FACC15';
    ctx.font = 'bold 11px system-ui';
    ctx.fillText('DURAK', w / 2 + 10, h / 2 + 4);

    // Active offered/accepted pickup markers
    (state.data.jobs || [])
      .filter((j) => j.status === 'OFFERED' || j.status === 'ACCEPTED')
      .slice(0, 4)
      .forEach((j) => {
        if (!j.pickupCoords) return;
        const p = project(j.pickupCoords.lat, j.pickupCoords.lng);
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#FDE047';
        ctx.font = '10px system-ui';
        ctx.fillText('Müşteri', p.x + 11, p.y + 3);
      });

    // Drivers
    drivers.forEach((d) => {
      const p = project(d.lat, d.lng);
      const isSos = activeSos.has(d.id);
      const color = isSos
        ? '#EF4444'
        : d.status === 'DURAKTAYIM'
          ? '#38BDF8'
          : d.status === 'BOS'
            ? '#22C55E'
            : '#F59E0B';
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSos ? 10 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '11px system-ui';
      ctx.fillText(d.plate.replace('34 TKS ', ''), p.x + 10, p.y + 4);
    });
  }

  function renderAll() {
    if (!state.data) return;
    els.stationSubtitle.textContent = `${state.data.station.name} • Canlı Telsiz & Sıra`;
    renderDriverSelector();
    renderJobCards();
    renderPttFeed();
    renderSosBanner();
    renderDispatcherQueueAndJobs();
    renderStationMap();
  }

  async function refreshState() {
    state.data = await api('/api/state');
    renderAll();
  }

  function connectSse() {
    const es = new EventSource('/api/events');
    es.onopen = () => {
      els.connBadge.textContent = 'Canlı SSE';
      els.connBadge.className = 'pill pill-ok';
    };
    es.onerror = () => {
      els.connBadge.textContent = 'Yeniden Bağlanıyor';
      els.connBadge.className = 'pill pill-warn';
    };
    const onAny = () => {
      refreshState().catch(() => {});
    };
    [
      'snapshot',
      'driver_updated',
      'job_offered',
      'job_accepted',
      'job_unassigned',
      'job_completed',
      'ptt_message',
      'sos_triggered',
      'sos_resolved',
    ].forEach((ev) => es.addEventListener(ev, onAny));
  }

  async function startPttRecording() {
    if (state.isRecording) return;
    state.isRecording = true;
    state.liveTranscript = '';
    state.audioChunks = [];
    state.recordStartAt = Date.now();
    els.pttButton.classList.add('recording');
    els.pttButton.setAttribute('aria-pressed', 'true');
    els.pttButtonLabel.textContent = 'KONUŞUYOR...';
    els.pttTimerLabel.textContent = 'Bırakınca gönderilir';

    // Optional browser SpeechRecognition (tr-TR)
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'tr-TR';
        rec.interimResults = true;
        rec.continuous = true;
        rec.onresult = (event) => {
          let txt = '';
          for (let i = 0; i < event.results.length; i++) {
            txt += event.results[i][0].transcript + ' ';
          }
          state.liveTranscript = txt.trim();
          els.pttTextInput.value = state.liveTranscript;
          renderNavCard(parseAddressInput(state.liveTranscript));
        };
        rec.onerror = () => {};
        rec.start();
        state.recognition = rec;
      } catch (_) {}
    }

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) state.audioChunks.push(e.data);
        };
        recorder.start();
        state.mediaRecorder = { recorder, stream };
      } catch (_) {
        state.mediaRecorder = null;
      }
    }
  }

  async function stopPttRecording() {
    if (!state.isRecording) return;
    state.isRecording = false;
    els.pttButton.classList.remove('recording');
    els.pttButton.setAttribute('aria-pressed', 'false');
    els.pttButtonLabel.textContent = 'BAS-KONUŞ';
    els.pttTimerLabel.textContent = 'Ses + Otomatik Adres';

    const durationMs = Date.now() - state.recordStartAt;
    if (state.recognition) {
      try { state.recognition.stop(); } catch (_) {}
      state.recognition = null;
    }

    let audioDataUrl = '';
    if (state.mediaRecorder) {
      const { recorder, stream } = state.mediaRecorder;
      state.mediaRecorder = null;
      audioDataUrl = await new Promise((resolve) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          if (state.audioChunks.length === 0) return resolve('');
          const blob = new Blob(state.audioChunks, { type: recorder.mimeType || 'audio/webm' });
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        };
        try { recorder.stop(); } catch (_) { resolve(''); }
      });
    }

    const transcript = (state.liveTranscript || els.pttTextInput.value).trim();
    if (!transcript && !audioDataUrl) return;

    try {
      const res = await api('/api/ptt', 'POST', {
        driverId: state.activeDriverId,
        transcript,
        audioDataUrl,
        durationMs,
      });
      if (res.message?.parsedAddress) {
        renderNavCard(res.message.parsedAddress);
      }
      await refreshState();
    } catch (err) {
      els.pttHint.textContent = err.message;
    }
  }

  function wireEvents() {
    els.tabDriverBtn.onclick = () => switchMode('driver');
    els.tabDispatcherBtn.onclick = () => switchMode('dispatcher');

    els.activeDriverSelect.onchange = () => {
      state.activeDriverId = els.activeDriverSelect.value;
      localStorage.setItem('taksi_driver_id', state.activeDriverId);
      renderAll();
    };

    els.statusBtns.forEach((btn) => {
      btn.onclick = async () => {
        await api(`/api/drivers/${encodeURIComponent(state.activeDriverId)}/status`, 'POST', {
          status: btn.dataset.status,
        });
        await refreshState();
      };
    });

    // Pointer + touch hold-to-talk
    els.pttButton.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      startPttRecording();
    });
    window.addEventListener('pointerup', () => {
      if (state.isRecording) stopPttRecording();
    });
    window.addEventListener('pointercancel', () => {
      if (state.isRecording) stopPttRecording();
    });

    // Bluetooth steering-wheel / hardware PTT key support
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' || e.code === 'MediaPlayPause' || e.key === 'AudioVolumeUp') {
        if (!e.repeat) {
          e.preventDefault();
          startPttRecording();
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.code === 'MediaPlayPause' || e.key === 'AudioVolumeUp') {
        if (state.isRecording) {
          e.preventDefault();
          stopPttRecording();
        }
      }
    });

    els.pttSendTextBtn.onclick = async () => {
      const text = els.pttTextInput.value.trim();
      if (!text) return;
      const parsed = parseAddressInput(text);
      renderNavCard(parsed);
      await api('/api/ptt', 'POST', { driverId: state.activeDriverId, transcript: text });
      els.pttTextInput.value = '';
      await refreshState();
    };

    els.pttTextInput.addEventListener('input', () => {
      const parsed = parseAddressInput(els.pttTextInput.value);
      renderNavCard(parsed);
    });

    els.sosTriggerBtn.onclick = async () => {
      const note = els.sosNoteInput.value.trim();
      const sendSos = async (lat, lng) => {
        await api('/api/sos', 'POST', {
          driverId: state.activeDriverId,
          lat,
          lng,
          note: note || 'Sessiz SOS Acil Yardım',
          silent: true,
        });
        els.sosNoteInput.value = '';
        els.sosFeedback.textContent = 'Sessiz SOS durağa ve en yakın meslektaşlara iletildi.';
        await refreshState();
      };

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => sendSos(pos.coords.latitude, pos.coords.longitude).catch(() => {}),
          () => sendSos(undefined, undefined).catch(() => {}),
          { timeout: 1500 }
        );
      } else {
        await sendSos(undefined, undefined);
      }
    };

    els.customerTextInput.addEventListener('input', () => {
      const parsed = parseAddressInput(els.customerTextInput.value);
      if (!parsed.hasNavigableTarget) {
        els.dispatchPreview.textContent = 'Adres ayrıştırma önizlemesi burada görünür.';
      } else {
        const coordsTxt = parsed.coords ? ` (${parsed.coords.lat}, ${parsed.coords.lng})` : '';
        els.dispatchPreview.textContent = `Algılanan: ${parsed.cleanAddress}${coordsTxt} • Güven: ${parsed.confidence}`;
      }
    });

    els.presetBtns.forEach((btn) => {
      btn.onclick = () => {
        els.customerTextInput.value = btn.dataset.preset;
        els.customerTextInput.dispatchEvent(new Event('input'));
      };
    });

    els.dispatchForm.onsubmit = async (e) => {
      e.preventDefault();
      const customerText = els.customerTextInput.value.trim();
      if (!customerText) return;
      await api('/api/jobs', 'POST', {
        customerText,
        customerPhone: els.customerPhoneInput.value.trim(),
        selectionMode: els.selectionModeSelect.value,
        source: 'whatsapp',
      });
      els.customerTextInput.value = '';
      els.customerPhoneInput.value = '';
      els.dispatchPreview.textContent = 'İş teklifi sıradaki şoföre iletildi (10 sn sayaç aktif).';
      await refreshState();
    };
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  switchMode(state.mode);
  wireEvents();
  refreshState().then(connectSse).catch((err) => {
    els.connBadge.textContent = err.message;
    els.connBadge.className = 'pill pill-danger';
  });
})();
