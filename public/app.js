(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const { parseAddressInput } = window.TaksiAddressParser;
  const { BrowserSimulator, createRadioAudio } = window.TaksiSimulator;

  function safeStorageGet(key, fallback) {
    try {
      const val = window.localStorage.getItem(key);
      return val !== null ? val : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch (_) {
      // Sandboxed iframe or file:// mode without storage access
    }
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function domEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      const keys = Object.keys(attrs);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (attrs[k] !== undefined && attrs[k] !== null) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function safeMapHref(url) {
    const raw = String(url || '').trim();
    if (/^(https:\/\/|yandexnavi:\/\/)/i.test(raw)) return raw;
    return '#';
  }

  const I18N = {
    tr: {
      pageTitle: 'TaksiTelsiz — Akıllı Taksi Telsizi & Durak Yönetimi',
      brandName: 'TaksiTelsiz',
      stationSubtitle: 'Taksim Merkez Taksi Durağı • Canlı Bağlantı',
      languageLabel: 'Dil / Language',
      modeLabel: 'Ekran Modu',
      mapLegendLabel: 'Harita Göstergeleri',
      radarAriaLabel: 'Canlı Durak Taksi Radarı',
      shiftStatsLabel: 'Vardiya istatistikleri',
      driverFlowLabel: 'Şoför Akışı',
      driverStatusLabel: 'Şoför Durumu',
      radioPresetsLabel: 'Hazır Telsiz Anons Şablonları',
      dispatcherFlowLabel: 'Dispeçer Akışı',
      jobFiltersLabel: 'İş filtreleri',
      brandBadge: 'TAKSİ',
      subtitleSuffixSim: 'Canlı Durak & Telsiz Simülatörü',
      subtitleSuffixLive: 'Canlı Telsiz & Sıra',
      connSim: 'Sunucusuz Canlı Simülatör',
      connSse: 'Canlı SSE',
      connReconnecting: 'Yeniden Bağlanıyor',
      autoSimOff: 'Oto-Sürücü Simülasyonu',
      autoSimOn: 'Oto-Sürücü: AÇIK',
      simReset: 'Sıfırla',
      audioOn: 'Telsiz Sesi',
      audioOff: 'Sessiz',
      tabCockpit: 'Canlı Kokpit',
      tabDriver: 'Şoför Ekranı',
      tabDispatcher: 'Durak Dispeçer',
      radarTitle: 'Canlı Durak Radarı (6 Sanal Taksi & GPS)',
      radarSubtitle: 'Taksi ikonuna tıklayarak aktif şoför seçebilirsiniz • Çağrı ve SOS halkaları canlıdır',
      radarStandLabel: 'DURAK',
      radarCustomerLabel: 'Müşteri',
      statusDuraktayim: 'Duraktayım',
      statusBos: 'Boş',
      statusDolu: 'Dolu',
      statusMola: 'Molada',
      legendOffer: '10 sn Çağrı Halkası',
      legendSos: 'SOS Halkası',
      driverStep1: 'Durumunu Seç',
      driverStep2: '10 sn İş Kartını Al',
      driverStep3: 'Tek Tık Yol Tarifi & PTT',
      activeVehicleLabel: 'Aktif Araç',
      queueRankFmt: 'Sıra #{rank} ({status})',
      coordsFmt: 'Konum: {lat}, {lng}',
      myStatusTitle: 'Durumum',
      pttTitle: 'Göz Yolda Bas-Konuş (PTT)',
      pttHintDefault: 'Basılı tut veya Boşluk tuşu • Roger Beep aktif',
      pttHintEmpty: 'Telsiz mandal sesi çaldı — anons için şablon seçin veya adres yazın.',
      pttIdleLabel: 'BAS-KONUŞ',
      pttIdleSub: 'Telsiz Mandal + Otomatik Adres',
      pttTalkingLabel: 'KONUŞUYOR...',
      pttTalkingSub: 'Bırakınca Roger Beep ile gönderilir',
      pttPresetModa: 'Moda İskelesi Anons',
      pttPresetWhatsapp: 'WhatsApp/Google Konum',
      pttPresetYandex: 'Yandex ll= Link',
      pttPlaceholder: 'Sesli anons veya adres söyle/yaz (örn: Kadıköy Moda İskelesi önü acil taksi)',
      pttBroadcastBtn: 'Anons Et',
      detectedAddrPrefix: 'Algılanan Adres: ',
      googleStartBtn: 'Google Harita Başlat',
      yandexStartBtn: 'Yandex Yol Tarifi Başlat',
      yandexNaviBtn: 'Yandex Navi',
      sosTitle: 'Tek Tık Sessiz SOS',
      sosDesc: 'Ses çıkarmadan canlı konumunu durağa ve en yakın 3 meslektaşına gönderir.',
      sosNotePlaceholder: 'Opsiyonel kısa not (örn: Acil durum)',
      sosSendBtn: 'SESSİZ SOS GÖNDER',
      sosDefaultNote: 'Sessiz SOS Acil Yardım',
      sosSentFeedback: 'Sessiz SOS durağa ve en yakın 3 meslektaşa iletildi.',
      sosBannerTitle: 'AKTİF SESSİZ SOS — ',
      sosLocPrefix: 'Konum: ',
      sosNotePrefix: ' • Not: ',
      sosNearestPrefix: 'En Yakın 3 Meslektaş: ',
      sosGoGoogle: 'Konuma Git (Google)',
      sosGoYandex: 'Konuma Git (Yandex)',
      sosResolveBtn: 'Müdahale Edildi / Kapat',
      sosResolvedBy: 'Durak Dispeçeri',
      radioFeedTitle: 'Telsiz Akışı',
      pttCountFmt: '{count} anons',
      pttEmpty: 'Henüz telsiz anonsu yok. Hazır şablonla veya Bas-Konuş ile anons yapın.',
      voiceOnlyTag: '[Sesli anons]',
      dispStep1: 'Adres / WhatsApp Linki Yapıştır',
      dispStep2: 'FIFO veya En Yakın GPS Seç',
      dispStep3: '10 sn Otomatik Çağrı Devri',
      bridgeTitle: 'WhatsApp / Konum Çağrı Köprüsü',
      bridgeSub: '10 sn Otomatik Sıra Dağıtımı',
      customerAddrLabel: 'Müşteri Adresi veya WhatsApp Harita Linki',
      customerAddrPlaceholder: 'Örn: https://maps.google.com/?q=41.0392,28.9881 veya Kadıköy Moda İskelesi önü acil taksi',
      presetWhatsapp: 'WhatsApp Konum',
      presetModa: 'Moda İskelesi',
      presetBarbaros: 'Barbaros Blv',
      presetYandex: 'Yandex ll= Link',
      customerPhoneLabel: 'Müşteri Tel (Opsiyonel)',
      dispatchRuleLabel: 'Dağıtım Kuralı',
      ruleFifo: 'Adil Durak Sırası (FIFO)',
      ruleNearest: 'En Yakın Taksi (GPS)',
      dispatchPreviewIdle: 'Adres ayrıştırma önizlemesi burada görünür.',
      dispatchPreviewDetected: 'Algılanan: {addr}{coords} • Güven: {conf}',
      dispatchPreviewSent: 'Çağrı sıradaki taksiye iletildi (10 sn geri sayım aktif).',
      dispatchSubmitBtn: 'Sıradaki Şoföre Gönder (10 sn)',
      jobsQueueTitle: 'İş Dağıtım Kuyruğu',
      jobsCountFmt: '{count} iş',
      jobsEmpty: 'Henüz iş dağıtımı yapılmadı.',
      jobsFilterAll: 'Tümü',
      jobsFilterActive: 'Aktif',
      jobsFilterCompleted: 'Tamamlanan',
      jobsFilterCancelled: 'İptal',
      cancelJobBtn: 'İptal Et',
      fairQueueTitle: 'Adil Durak Sırası (FIFO) & Filo',
      fairQueueSub: 'DURAKTAYIM → BOŞ → DOLU/MOLADA',
      fleetSummaryFmt: 'Durakta: {stand} • Boş: {bos} • Dolu: {dolu} • Molada: {mola}',
      busyRank: 'Meşgul',
      breakRank: 'Molada',
      distToStandFmt: 'Durağa mesafe: {km} km • GPS: {lat}, {lng}',
      offerTitle: 'Yeni İş Teklifi',
      offerTargetPrefix: 'Teklif Edilen Taksi: ',
      pickupAddrLabel: 'Alış Adresi: ',
      phonePrefix: 'Tel: ',
      secSuffix: 'sn',
      googleMapBtn: 'Google Harita',
      yandexRouteBtn: 'Yandex Yol Tarifi',
      acceptJobBtn: 'İşi Al',
      rejectJobBtn: 'Pas Geç',
      activeRideTitle: 'Aktif Yolculuk',
      confirmedBadge: 'Onaylandı',
      destinationLabel: 'Hedef: ',
      completeBosBtn: 'Yolculuğu Bitir (Boş)',
      completeDurakBtn: 'Durağa Dön (Sıraya Gir)',
      jobOfferedPrefix: 'Teklif: ',
      jobAssignedPrefix: 'Atanan: ',
      jobFlowPrefix: 'Akış: ',
    },
    en: {
      pageTitle: 'TaksiTelsiz — Smart Taxi Radio & Stand Management',
      brandName: 'TaksiTelsiz',
      stationSubtitle: 'Taksim Central Taxi Stand • Live Connection',
      languageLabel: 'Language / Dil',
      modeLabel: 'Screen Mode',
      mapLegendLabel: 'Map legend',
      radarAriaLabel: 'Live taxi stand radar',
      shiftStatsLabel: 'Shift statistics',
      driverFlowLabel: 'Driver workflow',
      driverStatusLabel: 'Driver status',
      radioPresetsLabel: 'Radio announcement presets',
      dispatcherFlowLabel: 'Dispatcher workflow',
      jobFiltersLabel: 'Job filters',
      brandBadge: 'TAXI',
      subtitleSuffixSim: 'Live Stand & Radio Web Simulator',
      subtitleSuffixLive: 'Live Radio & Fair Queue',
      connSim: 'Serverless Live Simulator',
      connSse: 'Live SSE',
      connReconnecting: 'Reconnecting...',
      autoSimOff: 'Auto-Driver Simulation',
      autoSimOn: 'Auto-Driver: ON',
      simReset: 'Reset',
      audioOn: 'Radio Audio',
      audioOff: 'Muted',
      tabCockpit: 'Live Cockpit',
      tabDriver: 'Driver View',
      tabDispatcher: 'Dispatcher',
      radarTitle: 'Live Station Radar (6 Virtual Taxis & GPS)',
      radarSubtitle: 'Click any taxi marker to select driver • Offer & SOS rings update live',
      radarStandLabel: 'STAND',
      radarCustomerLabel: 'Pickup',
      statusDuraktayim: 'At Stand',
      statusBos: 'Available',
      statusDolu: 'Occupied',
      statusMola: 'On Break',
      legendOffer: '10s Offer Ring',
      legendSos: 'SOS Ring',
      driverStep1: 'Set Status',
      driverStep2: 'Accept 10s Offer',
      driverStep3: '1-Tap Navigation & PTT',
      activeVehicleLabel: 'Active Taxi',
      queueRankFmt: 'Queue #{rank} ({status})',
      coordsFmt: 'GPS: {lat}, {lng}',
      myStatusTitle: 'My Status',
      pttTitle: 'Eyes-on-Road Push-to-Talk (PTT)',
      pttHintDefault: 'Hold button or Space key • Roger Beep enabled',
      pttHintEmpty: 'Radio chirp played — pick a template or enter an address to broadcast.',
      pttIdleLabel: 'PUSH-TO-TALK',
      pttIdleSub: 'Radio Chirp + Auto Address',
      pttTalkingLabel: 'TRANSMITTING...',
      pttTalkingSub: 'Release to send with Roger Beep',
      pttPresetModa: 'Moda Pier Call',
      pttPresetWhatsapp: 'WhatsApp/Google Pin',
      pttPresetYandex: 'Yandex ll= Link',
      pttPlaceholder: 'Speak or type radio address (e.g. Kadıköy Moda İskelesi önü acil taksi)',
      pttBroadcastBtn: 'Broadcast',
      detectedAddrPrefix: 'Detected Address: ',
      googleStartBtn: 'Open Google Maps',
      yandexStartBtn: 'Open Yandex Route',
      yandexNaviBtn: 'Yandex Navi',
      sosTitle: '1-Tap Silent SOS',
      sosDesc: 'Silently transmits live GPS alert to the dispatcher and 3 nearest colleagues.',
      sosNotePlaceholder: 'Optional short note (e.g. Emergency assistance)',
      sosSendBtn: 'SEND SILENT SOS',
      sosDefaultNote: 'Silent SOS Emergency Alert',
      sosSentFeedback: 'Silent SOS delivered to station and 3 nearest colleagues.',
      sosBannerTitle: 'ACTIVE SILENT SOS — ',
      sosLocPrefix: 'Location: ',
      sosNotePrefix: ' • Note: ',
      sosNearestPrefix: '3 Nearest Colleagues: ',
      sosGoGoogle: 'Navigate (Google)',
      sosGoYandex: 'Navigate (Yandex)',
      sosResolveBtn: 'Resolved / Dismiss',
      sosResolvedBy: 'Station Dispatcher',
      radioFeedTitle: 'Radio Feed',
      pttCountFmt: '{count} transmissions',
      pttEmpty: 'No radio transmissions yet. Use a preset chip or Push-to-Talk.',
      voiceOnlyTag: '[Voice transmission]',
      dispStep1: 'Paste Address / WhatsApp Link',
      dispStep2: 'Choose FIFO or Nearest GPS',
      dispStep3: '10s Auto Call Handover',
      bridgeTitle: 'WhatsApp / Location Call Bridge',
      bridgeSub: '10s Auto Queue Handover',
      customerAddrLabel: 'Customer Address or WhatsApp Map Link',
      customerAddrPlaceholder: 'e.g. https://maps.google.com/?q=41.0392,28.9881 or Kadıköy Moda İskelesi',
      presetWhatsapp: 'WhatsApp Pin',
      presetModa: 'Moda Pier',
      presetBarbaros: 'Barbaros Blvd',
      presetYandex: 'Yandex ll= Link',
      customerPhoneLabel: 'Customer Phone (Optional)',
      dispatchRuleLabel: 'Dispatch Rule',
      ruleFifo: 'Fair Stand Queue (FIFO)',
      ruleNearest: 'Nearest Taxi (GPS)',
      dispatchPreviewIdle: 'Parsed address & coordinates preview will appear here.',
      dispatchPreviewDetected: 'Detected: {addr}{coords} • Confidence: {conf}',
      dispatchPreviewSent: 'Call offered to next taxi (10s countdown active).',
      dispatchSubmitBtn: 'Dispatch to Next Taxi (10s)',
      jobsQueueTitle: 'Dispatch Jobs Queue',
      jobsCountFmt: '{count} jobs',
      jobsEmpty: 'No calls dispatched yet.',
      jobsFilterAll: 'All',
      jobsFilterActive: 'Active',
      jobsFilterCompleted: 'Completed',
      jobsFilterCancelled: 'Cancelled',
      cancelJobBtn: 'Cancel',
      fairQueueTitle: 'Fair Stand Queue (FIFO) & Fleet',
      fairQueueSub: 'AT STAND → AVAILABLE → OCCUPIED/BREAK',
      fleetSummaryFmt: 'At Stand: {stand} • Available: {bos} • Occupied: {dolu} • Break: {mola}',
      busyRank: 'Occupied',
      breakRank: 'On Break',
      distToStandFmt: 'Distance to stand: {km} km • GPS: {lat}, {lng}',
      offerTitle: 'Incoming Ride Offer',
      offerTargetPrefix: 'Offered Taxi: ',
      pickupAddrLabel: 'Pickup: ',
      phonePrefix: 'Phone: ',
      secSuffix: 's',
      googleMapBtn: 'Google Maps',
      yandexRouteBtn: 'Yandex Route',
      acceptJobBtn: 'Accept Ride',
      rejectJobBtn: 'Pass',
      activeRideTitle: 'Active Ride',
      confirmedBadge: 'Confirmed',
      destinationLabel: 'Destination: ',
      completeBosBtn: 'Complete Ride (Available)',
      completeDurakBtn: 'Return to Stand (Join FIFO)',
      jobOfferedPrefix: 'Offered: ',
      jobAssignedPrefix: 'Assigned: ',
      jobFlowPrefix: 'Handover: ',
    },
  };

  const radioAudio = createRadioAudio({
    muted: safeStorageGet('taksi_audio_muted', '0') === '1',
  });

  const state = {
    data: null,
    lang: safeStorageGet('taksi_lang', 'tr') === 'en' ? 'en' : 'tr',
    activeDriverId: safeStorageGet('taksi_driver_id', 'drv-1'),
    mode: safeStorageGet('taksi_ui_mode', 'cockpit'),
    isSimulator: false,
    simulator: null,
    isRecording: false,
    mediaRecorder: null,
    audioChunks: [],
    recognition: null,
    liveTranscript: '',
    countdownHandle: null,
    lastNavParsed: null,
    jobsFilter: 'all',
    stats: null,
  };

  if (state.mode !== 'cockpit' && state.mode !== 'driver' && state.mode !== 'dispatcher') {
    state.mode = 'cockpit';
  }

  (function initPreferredLang() {
    try {
      const q = new URLSearchParams(window.location.search).get('lang');
      if (q && (q.toLowerCase() === 'en' || q.toLowerCase() === 'tr')) {
        state.lang = q.toLowerCase();
        return;
      }
      const saved = safeStorageGet('taksi_lang', '');
      if (!saved && typeof navigator !== 'undefined' && navigator.language && !navigator.language.toLowerCase().startsWith('tr')) {
        state.lang = 'en';
      }
    } catch (_) {}
  })();

  function t(key, vars) {
    const statsLabels = { statsTotal: state.lang === 'en' ? 'Total Jobs' : 'Toplam İş', statsCompleted: state.lang === 'en' ? 'Completed' : 'Tamamlanan', statsCancelled: state.lang === 'en' ? 'Cancelled' : 'İptal', statsRate: state.lang === 'en' ? 'Completion Rate' : 'Tamamlanma', statsDrivers: state.lang === 'en' ? 'Active Drivers' : 'Aktif Şoför' };
    if (statsLabels[key]) return statsLabels[key];
    const dict = I18N[state.lang] || I18N.tr;
    let str = dict[key] !== undefined ? dict[key] : (I18N.tr[key] || key);
    if (vars) {
      const names = Object.keys(vars);
      for (let i = 0; i < names.length; i++) {
        const k = names[i];
        str = str.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
      }
    }
    return str;
  }

  const els = {
    stationSubtitle: document.getElementById('stationSubtitle'),
    connBadge: document.getElementById('connBadge'),
    autoSimBtn: document.getElementById('autoSimBtn'),
    simResetBtn: document.getElementById('simResetBtn'),
    audioToggleBtn: document.getElementById('audioToggleBtn'),
    langTrBtn: document.getElementById('langTrBtn'),
    langEnBtn: document.getElementById('langEnBtn'),
    tabCockpitBtn: document.getElementById('tabCockpitBtn'),
    tabDriverBtn: document.getElementById('tabDriverBtn'),
    tabDispatcherBtn: document.getElementById('tabDispatcherBtn'),
    workspaceGrid: document.getElementById('workspaceGrid'),
    driverView: document.getElementById('driverView'),
    dispatcherView: document.getElementById('dispatcherView'),
    sosBanner: document.getElementById('sosBanner'),
    stationRadarSvg: document.getElementById('stationRadarSvg'),
    fleetSummaryLabel: document.getElementById('fleetSummaryLabel'),
    statTotalJobs: document.getElementById('statTotalJobs'),
    statCompletedJobs: document.getElementById('statCompletedJobs'),
    statCancelledJobs: document.getElementById('statCancelledJobs'),
    statCompletionRate: document.getElementById('statCompletionRate'),
    statActiveDrivers: document.getElementById('statActiveDrivers'),
    activeDriverSelect: document.getElementById('activeDriverSelect'),
    driverQueueBadge: document.getElementById('driverQueueBadge'),
    driverCoordsLabel: document.getElementById('driverCoordsLabel'),
    statusBtns: Array.from(document.querySelectorAll('.status-btn')),
    jobOfferCard: document.getElementById('jobOfferCard'),
    activeJobCard: document.getElementById('activeJobCard'),
    pttButton: document.getElementById('pttButton'),
    pttButtonLabel: document.getElementById('pttButtonLabel'),
    pttTimerLabel: document.getElementById('pttTimerLabel'),
    pttHint: document.getElementById('pttHint'),
    pttTextInput: document.getElementById('pttTextInput'),
    pttSendTextBtn: document.getElementById('pttSendTextBtn'),
    pttPresetBtns: Array.from(document.querySelectorAll('[data-ptt-preset]')),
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
    jobsFilterBar: document.getElementById('jobsFilterBar'),
    driverQueueList: document.getElementById('driverQueueList'),
    presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  };

  function formatStatusLabel(status) {
    if (status === 'DURAKTAYIM') return t('statusDuraktayim');
    if (status === 'BOS') return t('statusBos');
    if (status === 'DOLU') return t('statusDolu');
    if (status === 'MOLA') return t('statusMola');
    return status || '-';
  }

  function statusPillClass(status) {
    if (status === 'DURAKTAYIM') return 'pill-info';
    if (status === 'BOS') return 'pill-ok';
    if (status === 'MOLA') return 'pill-purple';
    return 'pill-warn';
  }

  function formatTime(ts) {
    if (!ts) return '';
    const locale = state.lang === 'en' ? 'en-GB' : 'tr-TR';
    return new Date(ts).toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  async function api(url, method = 'GET', body = null) {
    if (state.isSimulator && state.simulator) {
      return state.simulator.api(url, method, body);
    }
    const opts = { method, headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || ('HTTP ' + res.status));
    }
    return data;
  }

  function applyStaticTranslations() {
    document.documentElement.lang = state.lang;
    document.title = t('pageTitle');
    els.langTrBtn.classList.toggle('active', state.lang === 'tr');
    els.langEnBtn.classList.toggle('active', state.lang === 'en');

    const textNodes = document.querySelectorAll('[data-i18n]');
    for (let i = 0; i < textNodes.length; i++) {
      const node = textNodes[i];
      const key = node.getAttribute('data-i18n');
      if (key) node.textContent = t(key);
    }

    const phNodes = document.querySelectorAll('[data-i18n-placeholder]');
    for (let i = 0; i < phNodes.length; i++) {
      const node = phNodes[i];
      const key = node.getAttribute('data-i18n-placeholder');
      if (key) node.setAttribute('placeholder', t(key));
    }

    const ariaNodes = document.querySelectorAll('[data-i18n-aria-label]');
    for (let i = 0; i < ariaNodes.length; i++) {
      const node = ariaNodes[i];
      const key = node.getAttribute('data-i18n-aria-label');
      if (key) node.setAttribute('aria-label', t(key));
    }

    updateToolbarButtons();
    updateDispatchPreviewText();
    if (state.lastNavParsed) {
      renderNavCard(state.lastNavParsed);
    }
  }

  function updateToolbarButtons() {
    const muted = radioAudio.isMuted();
    els.audioToggleBtn.textContent = muted ? t('audioOff') : t('audioOn');
    els.audioToggleBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');

    if (state.isSimulator && state.simulator) {
      const running = state.simulator.isAutoSimRunning();
      els.autoSimBtn.classList.remove('hidden');
      els.simResetBtn.classList.remove('hidden');
      els.autoSimBtn.classList.toggle('active', running);
      els.autoSimBtn.setAttribute('aria-pressed', running ? 'true' : 'false');
      els.autoSimBtn.textContent = running ? t('autoSimOn') : t('autoSimOff');
      els.connBadge.textContent = t('connSim');
      els.connBadge.className = 'pill pill-info';
    } else {
      els.autoSimBtn.classList.add('hidden');
      els.simResetBtn.classList.add('hidden');
    }
  }

  function setLanguage(lang) {
    state.lang = lang === 'en' ? 'en' : 'tr';
    safeStorageSet('taksi_lang', state.lang);
    applyStaticTranslations();
    renderAll();
  }

  function switchMode(mode) {
    const next = mode === 'driver' || mode === 'dispatcher' ? mode : 'cockpit';
    state.mode = next;
    safeStorageSet('taksi_ui_mode', state.mode);

    if (els.tabCockpitBtn) {
      els.tabCockpitBtn.classList.toggle('active', state.mode === 'cockpit');
    }
    els.tabDriverBtn.classList.toggle('active', state.mode === 'driver');
    els.tabDispatcherBtn.classList.toggle('active', state.mode === 'dispatcher');

    if (els.workspaceGrid) {
      els.workspaceGrid.className = 'workspace-grid mode-' + state.mode;
    }

    const showDriver = state.mode === 'cockpit' || state.mode === 'driver';
    const showDispatcher = state.mode === 'cockpit' || state.mode === 'dispatcher';
    els.driverView.classList.toggle('active', showDriver);
    els.dispatcherView.classList.toggle('active', showDispatcher);

    renderStationRadar();
  }

  function buildMapLinkButton(url, label, btnClass) {
    const a = domEl('a', 'btn ' + btnClass, label);
    a.setAttribute('href', safeMapHref(url));
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
    return a;
  }

  function buildJobNavLinks(navUrls) {
    if (!navUrls) return null;
    const row = domEl('div', 'nav-links-row');
    const providers = [['google', 'Google'], ['yandex', 'Yandex'], ['apple', 'Apple']];
    for (let i = 0; i < providers.length; i++) {
      const provider = providers[i];
      const href = safeMapHref(navUrls[provider[0]]);
      if (!/^https:\/\//i.test(href)) continue;
      const link = domEl('a', 'nav-link-chip', provider[1]);
      link.setAttribute('data-nav-provider', provider[0]);
      link.setAttribute('href', href);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
      row.appendChild(link);
    }
    return row.childNodes.length ? row : null;
  }

  function renderDriverSelector() {
    const drivers = (state.data && state.data.drivers) || [];
    if (!drivers.some((d) => d.id === state.activeDriverId) && drivers.length > 0) {
      state.activeDriverId = drivers[0].id;
    }
    const currentVal = state.activeDriverId;
    clearNode(els.activeDriverSelect);

    for (let i = 0; i < drivers.length; i++) {
      const d = drivers[i];
      const opt = domEl(
        'option',
        '',
        d.plate + ' — ' + d.name + ' (' + formatStatusLabel(d.status) + ')'
      );
      opt.value = d.id;
      els.activeDriverSelect.appendChild(opt);
    }
    els.activeDriverSelect.value = currentVal;

    const active = drivers.find((d) => d.id === state.activeDriverId);
    const fairQueue = (state.data && state.data.fairQueue) || [];
    const rank = fairQueue.findIndex((d) => d.id === state.activeDriverId);

    if (active) {
      els.driverCoordsLabel.textContent = t('coordsFmt', {
        lat: active.lat.toFixed(4),
        lng: active.lng.toFixed(4),
      });
      els.driverQueueBadge.textContent =
        rank >= 0
          ? t('queueRankFmt', { rank: rank + 1, status: formatStatusLabel(active.status) })
          : formatStatusLabel(active.status);
      els.driverQueueBadge.className = 'pill ' + statusPillClass(active.status);

      for (let i = 0; i < els.statusBtns.length; i++) {
        const btn = els.statusBtns[i];
        btn.classList.toggle('active', btn.dataset.status === active.status);
      }
    }
  }

  function renderJobCards() {
    const jobs = (state.data && state.data.jobs) || [];
    const activeDriverId = state.activeDriverId;

    let offer = jobs.find((j) => j.status === 'OFFERED' && j.offeredDriverId === activeDriverId);
    if (!offer && state.isSimulator) {
      offer = jobs.find((j) => j.status === 'OFFERED');
    }

    let activeJob = jobs.find((j) => j.status === 'ACCEPTED' && j.assignedDriverId === activeDriverId);
    if (!activeJob && state.isSimulator) {
      activeJob = jobs.find((j) => j.status === 'ACCEPTED');
    }

    if (state.countdownHandle) {
      clearInterval(state.countdownHandle);
      state.countdownHandle = null;
    }

    clearNode(els.jobOfferCard);
    if (offer) {
      const offerDriverId = offer.offeredDriverId;
      const addr = offer.parsedAddress || {};
      const maps = addr.maps || {};
      const totalMs = offer.offerTimeoutMs || 10000;

      const head = domEl('div', 'section-head');
      head.appendChild(domEl('h2', '', t('offerTitle')));
      const secBadge = domEl('span', 'pill pill-warn', '10 ' + t('secSuffix'));
      secBadge.id = 'offerSecLeft';
      head.appendChild(secBadge);

      const barSvg = svgEl('svg', {
        class: 'countdown-svg',
        viewBox: '0 0 100 8',
        preserveAspectRatio: 'none',
      });
      barSvg.appendChild(svgEl('rect', { class: 'countdown-bg', x: 0, y: 0, width: 100, height: 8, rx: 4 }));
      const fillRect = svgEl('rect', {
        id: 'offerBarFill',
        class: 'countdown-fill',
        x: 0,
        y: 0,
        width: 100,
        height: 8,
        rx: 4,
      });
      barSvg.appendChild(fillRect);

      const targetLine = domEl('div', 'muted');
      const targetStrong = domEl('strong', '', offer.offeredDriverName || offerDriverId);
      targetLine.appendChild(document.createTextNode(t('offerTargetPrefix')));
      targetLine.appendChild(targetStrong);

      const addrLine = domEl('div', '');
      addrLine.appendChild(domEl('strong', '', t('pickupAddrLabel')));
      addrLine.appendChild(document.createTextNode(addr.cleanAddress || offer.customerText));

      els.jobOfferCard.appendChild(head);
      els.jobOfferCard.appendChild(barSvg);
      els.jobOfferCard.appendChild(targetLine);
      els.jobOfferCard.appendChild(addrLine);

      if (offer.customerPhone) {
        els.jobOfferCard.appendChild(domEl('div', 'muted', t('phonePrefix') + offer.customerPhone));
      }

      if (maps.googleUrl || maps.yandexUrl) {
        const navRow = domEl('div', 'nav-actions');
        if (maps.googleUrl) {
          navRow.appendChild(buildMapLinkButton(maps.googleUrl, t('googleMapBtn'), 'btn-map-google'));
        }
        if (maps.yandexUrl) {
          navRow.appendChild(buildMapLinkButton(maps.yandexUrl, t('yandexRouteBtn'), 'btn-map-yandex'));
        }
        els.jobOfferCard.appendChild(navRow);
      }

      const actions = domEl('div', 'offer-actions');
      const acceptBtn = domEl('button', 'btn btn-accept', t('acceptJobBtn'));
      acceptBtn.id = 'btnAcceptOffer';
      acceptBtn.type = 'button';
      acceptBtn.addEventListener('click', async () => {
        try {
          await api('/api/jobs/' + encodeURIComponent(offer.id) + '/accept', 'POST', {
            driverId: offerDriverId,
          });
          await refreshState();
        } catch (err) {
          els.pttHint.textContent = err.message;
        }
      });

      const rejectBtn = domEl('button', 'btn btn-reject', t('rejectJobBtn'));
      rejectBtn.id = 'btnRejectOffer';
      rejectBtn.type = 'button';
      rejectBtn.addEventListener('click', async () => {
        try {
          await api('/api/jobs/' + encodeURIComponent(offer.id) + '/reject', 'POST', {
            driverId: offerDriverId,
          });
          await refreshState();
        } catch (err) {
          els.pttHint.textContent = err.message;
        }
      });

      actions.appendChild(acceptBtn);
      actions.appendChild(rejectBtn);
      els.jobOfferCard.appendChild(actions);
      els.jobOfferCard.classList.remove('hidden');

      const updateOfferCountdown = () => {
        const leftMs = Math.max(0, (offer.offerExpiresAt || Date.now()) - Date.now());
        const sec = Math.ceil(leftMs / 1000);
        const pct = Math.max(0, Math.min(100, (leftMs / totalMs) * 100));
        secBadge.textContent = sec + ' ' + t('secSuffix');
        fillRect.setAttribute('width', pct.toFixed(2));
      };

      updateOfferCountdown();
      state.countdownHandle = setInterval(updateOfferCountdown, 150);
    } else {
      els.jobOfferCard.classList.add('hidden');
    }

    clearNode(els.activeJobCard);
    if (activeJob) {
      const assignedId = activeJob.assignedDriverId;
      const addr = activeJob.parsedAddress || {};
      const maps = addr.maps || {};

      const head = domEl('div', 'section-head');
      head.appendChild(domEl('h2', '', t('activeRideTitle')));
      head.appendChild(domEl('span', 'pill pill-ok', activeJob.assignedDriverName || t('confirmedBadge')));
      els.activeJobCard.appendChild(head);

      const destLine = domEl('div', '');
      destLine.appendChild(domEl('strong', '', t('destinationLabel')));
      destLine.appendChild(document.createTextNode(addr.cleanAddress || activeJob.customerText));
      els.activeJobCard.appendChild(destLine);

      if (maps.googleUrl || maps.yandexUrl) {
        const navRow = domEl('div', 'nav-actions');
        if (maps.googleUrl) {
          navRow.appendChild(buildMapLinkButton(maps.googleUrl, t('googleMapBtn'), 'btn-map-google'));
        }
        if (maps.yandexUrl) {
          navRow.appendChild(buildMapLinkButton(maps.yandexUrl, t('yandexRouteBtn'), 'btn-map-yandex'));
        }
        els.activeJobCard.appendChild(navRow);
      }
      const activeNavLinks = buildJobNavLinks(activeJob.navUrls);
      if (activeNavLinks) els.activeJobCard.appendChild(activeNavLinks);

      const actions = domEl('div', 'offer-actions');
      const btnBos = domEl('button', 'btn btn-primary', t('completeBosBtn'));
      btnBos.id = 'btnCompleteBos';
      btnBos.type = 'button';
      btnBos.addEventListener('click', async () => {
        await api('/api/jobs/' + encodeURIComponent(activeJob.id) + '/complete', 'POST', {
          driverId: assignedId,
          nextStatus: 'BOS',
        });
        await refreshState();
      });

      const btnDurak = domEl('button', 'btn btn-secondary', t('completeDurakBtn'));
      btnDurak.id = 'btnCompleteDurak';
      btnDurak.type = 'button';
      btnDurak.addEventListener('click', async () => {
        await api('/api/jobs/' + encodeURIComponent(activeJob.id) + '/complete', 'POST', {
          driverId: assignedId,
          nextStatus: 'DURAKTAYIM',
        });
        await refreshState();
      });

      actions.appendChild(btnBos);
      actions.appendChild(btnDurak);
      els.activeJobCard.appendChild(actions);
      els.activeJobCard.classList.remove('hidden');
    } else {
      els.activeJobCard.classList.add('hidden');
    }
  }

  function renderNavCard(parsed) {
    state.lastNavParsed = parsed;
    clearNode(els.liveNavCard);
    if (!parsed || !parsed.hasNavigableTarget) {
      els.liveNavCard.classList.add('hidden');
      return;
    }

    const maps = parsed.maps || {};
    const head = domEl('div', 'section-head');
    const titleText = parsed.coords
      ? t('detectedAddrPrefix') + parsed.cleanAddress + ' (' + parsed.coords.lat + ', ' + parsed.coords.lng + ')'
      : t('detectedAddrPrefix') + parsed.cleanAddress;
    head.appendChild(domEl('strong', '', titleText));
    head.appendChild(domEl('span', 'pill pill-info', parsed.confidence));

    const navActions = domEl('div', 'nav-actions');
    if (maps.googleUrl) {
      navActions.appendChild(buildMapLinkButton(maps.googleUrl, t('googleStartBtn'), 'btn-map-google'));
    }
    if (maps.yandexUrl) {
      navActions.appendChild(buildMapLinkButton(maps.yandexUrl, t('yandexStartBtn'), 'btn-map-yandex'));
    }

    els.liveNavCard.appendChild(head);
    els.liveNavCard.appendChild(navActions);
    els.liveNavCard.classList.remove('hidden');
  }

  function renderPttFeed() {
    const log = (state.data && state.data.pttLog) || [];
    els.pttCountLabel.textContent = t('pttCountFmt', { count: log.length });
    clearNode(els.pttFeed);

    if (log.length === 0) {
      els.pttFeed.appendChild(domEl('div', 'muted', t('pttEmpty')));
      return;
    }

    const items = log.slice(0, 12);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const card = domEl('div', 'feed-item');

      const top = domEl('div', 'feed-item-top');
      top.appendChild(domEl('strong', '', item.driverPlate + ' • ' + item.driverName));
      top.appendChild(domEl('small', 'muted', formatTime(item.createdAt)));
      card.appendChild(top);

      if (item.transcript) {
        card.appendChild(domEl('div', '', item.transcript));
      } else {
        card.appendChild(domEl('div', 'muted', t('voiceOnlyTag')));
      }

      if (item.audioDataUrl && /^data:audio\//i.test(item.audioDataUrl)) {
        const audio = domEl('audio', '');
        audio.setAttribute('controls', '');
        audio.setAttribute('preload', 'none');
        audio.setAttribute('src', item.audioDataUrl);
        card.appendChild(audio);
      }

      if (item.parsedAddress && item.parsedAddress.maps) {
        const nav = item.parsedAddress;
        const navRow = domEl('div', 'nav-actions');
        if (nav.maps.googleUrl) {
          navRow.appendChild(
            buildMapLinkButton(nav.maps.googleUrl, 'Google: ' + nav.cleanAddress, 'btn-map-google')
          );
        }
        if (nav.maps.yandexUrl) {
          navRow.appendChild(buildMapLinkButton(nav.maps.yandexUrl, 'Yandex', 'btn-map-yandex'));
        }
        card.appendChild(navRow);
      }

      els.pttFeed.appendChild(card);
    }
  }

  function renderSosBanner() {
    const active = ((state.data && state.data.sosAlerts) || []).filter((a) => a.status === 'ACTIVE');
    clearNode(els.sosBanner);

    if (active.length === 0) {
      els.sosBanner.classList.add('hidden');
      return;
    }

    els.sosBanner.classList.remove('hidden');
    for (let i = 0; i < active.length; i++) {
      const a = active[i];
      if (i > 0) {
        els.sosBanner.appendChild(domEl('hr', 'sos-divider'));
      }

      const wrap = domEl('div', 'sos-alert-item');
      const top = domEl('div', 'feed-item-top');
      top.appendChild(
        domEl('strong', '', t('sosBannerTitle') + a.driverPlate + ' (' + a.driverName + ')')
      );
      top.appendChild(domEl('small', '', formatTime(a.createdAt)));
      wrap.appendChild(top);

      const locLine = domEl('div', '');
      locLine.appendChild(document.createTextNode(t('sosLocPrefix')));
      locLine.appendChild(domEl('strong', '', a.lat.toFixed(5) + ', ' + a.lng.toFixed(5)));
      locLine.appendChild(document.createTextNode(t('sosNotePrefix') + a.note));
      wrap.appendChild(locLine);

      const peersText = (a.nearestPeers || [])
        .map((p) => p.plate + ' (' + p.distanceKm + ' km)')
        .join(', ');
      wrap.appendChild(domEl('div', 'muted', t('sosNearestPrefix') + (peersText || '-')));

      const actions = domEl('div', 'nav-actions');
      if (a.maps && a.maps.googleUrl) {
        actions.appendChild(buildMapLinkButton(a.maps.googleUrl, t('sosGoGoogle'), 'btn-map-google'));
      }
      if (a.maps && a.maps.yandexUrl) {
        actions.appendChild(buildMapLinkButton(a.maps.yandexUrl, t('sosGoYandex'), 'btn-map-yandex'));
      }

      const resolveBtn = domEl('button', 'btn btn-secondary', t('sosResolveBtn'));
      resolveBtn.type = 'button';
      resolveBtn.setAttribute('data-resolve-sos', a.id);
      resolveBtn.addEventListener('click', async () => {
        await api('/api/sos/' + encodeURIComponent(a.id) + '/resolve', 'POST', {
          resolvedBy: t('sosResolvedBy'),
        });
        await refreshState();
      });
      actions.appendChild(resolveBtn);
      wrap.appendChild(actions);

      els.sosBanner.appendChild(wrap);
    }
  }

  function renderDispatcherQueueAndJobs() {
    const drivers = (state.data && state.data.drivers) || [];
    const fairQueue = (state.data && state.data.fairQueue) || [];
    const counts = {
      DURAKTAYIM: drivers.filter((d) => d.status === 'DURAKTAYIM').length,
      BOS: drivers.filter((d) => d.status === 'BOS').length,
      DOLU: drivers.filter((d) => d.status === 'DOLU').length,
      MOLA: drivers.filter((d) => d.status === 'MOLA').length,
    };

    els.fleetSummaryLabel.textContent = t('fleetSummaryFmt', {
      stand: counts.DURAKTAYIM,
      bos: counts.BOS,
      dolu: counts.DOLU,
      mola: counts.MOLA,
    });

    const nonQueued = drivers.filter((d) => d.status === 'DOLU' || d.status === 'MOLA');
    const ordered = fairQueue.concat(nonQueued);

    clearNode(els.driverQueueList);
    for (let i = 0; i < ordered.length; i++) {
      const d = ordered[i];
      const rankIdx = fairQueue.findIndex((q) => q.id === d.id);
      const rankLabel =
        rankIdx >= 0
          ? '#' + (rankIdx + 1)
          : d.status === 'MOLA'
            ? t('breakRank')
            : t('busyRank');

      const itemCls = d.id === state.activeDriverId ? 'queue-item queue-item-active' : 'queue-item';
      const item = domEl('div', itemCls);
      const top = domEl('div', 'queue-item-top');
      top.appendChild(domEl('strong', '', rankLabel + ' • ' + d.plate + ' (' + d.name + ')'));
      top.appendChild(domEl('span', 'pill ' + statusPillClass(d.status), formatStatusLabel(d.status)));
      item.appendChild(top);

      item.appendChild(
        domEl(
          'div',
          'muted',
          t('distToStandFmt', {
            km: d.distanceKm,
            lat: d.lat.toFixed(4),
            lng: d.lng.toFixed(4),
          })
        )
      );
      els.driverQueueList.appendChild(item);
    }

    const jobs = (state.data && state.data.jobs) || [];
    const isActiveJob = (job) => ['OFFERED', 'ACCEPTED', 'UNASSIGNED', 'OFFERING', 'ASSIGNED'].includes(job.status);
    const filteredJobs = jobs.filter((job) =>
      state.jobsFilter === 'all' ||
      (state.jobsFilter === 'active' && isActiveJob(job)) ||
      (state.jobsFilter === 'completed' && job.status === 'COMPLETED') ||
      (state.jobsFilter === 'cancelled' && job.status === 'CANCELLED')
    );
    els.jobsCountLabel.textContent = t('jobsCountFmt', { count: filteredJobs.length });
    clearNode(els.jobsList);

    if (filteredJobs.length === 0) {
      els.jobsList.appendChild(domEl('div', 'muted', t('jobsEmpty')));
      return;
    }

    const slice = filteredJobs.slice(0, 12);
    for (let i = 0; i < slice.length; i++) {
      const j = slice[i];
      const pillCls =
        j.status === 'ACCEPTED' || j.status === 'COMPLETED'
          ? 'pill-ok'
          : j.status === 'CANCELLED'
            ? 'pill-danger cancelled-badge'
          : j.status === 'OFFERED'
            ? 'pill-warn'
            : 'pill-danger';

      const card = domEl('div', 'feed-item');
      const top = domEl('div', 'feed-item-top');
      const cleanAddr = (j.parsedAddress && j.parsedAddress.cleanAddress) || j.customerText;
      top.appendChild(domEl('strong', '', cleanAddr));
      top.appendChild(domEl('span', 'pill ' + pillCls, j.status));
      card.appendChild(top);

      if (j.offeredDriverName || j.assignedDriverName) {
        const whoText = j.offeredDriverName
          ? t('jobOfferedPrefix') + j.offeredDriverName
          : t('jobAssignedPrefix') + j.assignedDriverName;
        card.appendChild(domEl('div', 'muted', whoText));
      }

      const attempts = (j.attemptHistory || [])
        .map((a) => a.driverPlate + ':' + a.outcome)
        .join(' → ');
      card.appendChild(domEl('div', 'muted', t('jobFlowPrefix') + (attempts || '-')));
      const navLinks = buildJobNavLinks(j.navUrls);
      if (navLinks) card.appendChild(navLinks);
      if (isActiveJob(j)) {
        const cancelBtn = domEl('button', 'btn btn-danger btn-xs', t('cancelJobBtn'));
        cancelBtn.type = 'button';
        cancelBtn.setAttribute('data-cancel-job', j.id);
        cancelBtn.addEventListener('click', async () => {
          cancelBtn.disabled = true;
          try {
            await api('/api/jobs/' + encodeURIComponent(j.id) + '/cancel', 'POST', {});
            await refreshState();
          } catch (err) {
            cancelBtn.disabled = false;
            cancelBtn.setAttribute('aria-label', err.message);
          }
        });
        card.appendChild(cancelBtn);
      }
      els.jobsList.appendChild(card);
    }
  }

  function renderStationRadar() {
    const svg = els.stationRadarSvg;
    if (!svg || !state.data) return;

    clearNode(svg);

    const w = 680;
    const h = 310;
    const cx = w / 2;
    const cy = h / 2;
    const station = state.data.station;
    const drivers = state.data.drivers || [];
    const fairQueue = state.data.fairQueue || [];
    const jobs = state.data.jobs || [];
    const activeSosList = (state.data.sosAlerts || []).filter((s) => s.status === 'ACTIVE');
    const activeSosIds = new Set(activeSosList.map((s) => s.driverId));
    const offeredDriverIds = new Set(
      jobs.filter((j) => j.status === 'OFFERED' && j.offeredDriverId).map((j) => j.offeredDriverId)
    );

    const rankById = new Map();
    for (let i = 0; i < fairQueue.length; i++) {
      rankById.set(fairQueue[i].id, i + 1);
    }

    const standDrivers = drivers.filter((d) => d.status === 'DURAKTAYIM');
    const standIndexById = new Map();
    for (let i = 0; i < standDrivers.length; i++) {
      standIndexById.set(standDrivers[i].id, i);
    }

    function project(lat, lng) {
      const dx = (lng - station.lng) * 9600;
      const dy = (station.lat - lat) * 11200;
      return {
        x: Math.max(36, Math.min(w - 66, Math.round(cx + dx))),
        y: Math.max(30, Math.min(h - 28, Math.round(cy + dy))),
      };
    }

    function driverCoordsOnRadar(d) {
      const base = project(d.lat, d.lng);
      if (standIndexById.has(d.id) && Math.hypot(base.x - cx, base.y - cy) < 28) {
        const idx = standIndexById.get(d.id);
        const standAngles = [-2.35, -0.82, 2.55, -1.57, 3.14, 0.72];
        const angle = standAngles[idx % standAngles.length];
        return {
          x: Math.round(cx + Math.cos(angle) * 46),
          y: Math.round(cy + Math.sin(angle) * 40),
        };
      }
      return base;
    }

    // 1. Radar concentric rings & crosshairs
    svg.appendChild(svgEl('line', { class: 'radar-grid-line', x1: 20, y1: cy, x2: w - 20, y2: cy }));
    svg.appendChild(svgEl('line', { class: 'radar-grid-line', x1: cx, y1: 16, x2: cx, y2: h - 16 }));

    const rings = [
      { r: 52, label: '0.5 km' },
      { r: 102, label: '1.0 km' },
      { r: 146, label: '1.5 km' },
    ];
    for (let i = 0; i < rings.length; i++) {
      svg.appendChild(svgEl('circle', { class: 'radar-grid-circle', cx, cy, r: rings[i].r }));
      svg.appendChild(
        svgEl('text', { class: 'radar-range-text', x: cx + rings[i].r + 5, y: cy - 5, 'text-anchor': 'start' }, rings[i].label)
      );
    }

    const posByDriverId = new Map();
    for (let i = 0; i < drivers.length; i++) {
      posByDriverId.set(drivers[i].id, driverCoordsOnRadar(drivers[i]));
    }

    // 2. Active SOS alert beams to 3 nearest colleagues
    for (let i = 0; i < activeSosList.length; i++) {
      const sos = activeSosList[i];
      const origin = posByDriverId.get(sos.driverId) || project(sos.lat, sos.lng);
      const peers = sos.nearestPeers || [];
      for (let p = 0; p < peers.length; p++) {
        const target = posByDriverId.get(peers[p].id);
        if (target) {
          svg.appendChild(
            svgEl('line', {
              class: 'radar-sos-beam',
              x1: origin.x,
              y1: origin.y,
              x2: target.x,
              y2: target.y,
            })
          );
        }
      }
    }

    // 3. Active offered / accepted job pickup markers & beams
    const visibleJobs = jobs
      .filter((j) => j.status === 'OFFERED' || j.status === 'ACCEPTED')
      .slice(0, 4);
    for (let i = 0; i < visibleJobs.length; i++) {
      const j = visibleJobs[i];
      if (!j.pickupCoords) continue;
      const p = project(j.pickupCoords.lat, j.pickupCoords.lng);
      const targetDriverId = j.status === 'OFFERED' ? j.offeredDriverId : j.assignedDriverId;
      const targetPos = targetDriverId ? posByDriverId.get(targetDriverId) : null;

      if (targetPos) {
        svg.appendChild(
          svgEl('line', {
            class: j.status === 'OFFERED' ? 'radar-dispatch-beam' : 'radar-route-beam',
            x1: p.x,
            y1: p.y,
            x2: targetPos.x,
            y2: targetPos.y,
          })
        );
      }

      svg.appendChild(svgEl('circle', { class: 'radar-pickup-ring', cx: p.x, cy: p.y, r: 9 }));
      svg.appendChild(
        svgEl('text', { class: 'radar-pickup-label', x: p.x + 12, y: p.y + 4 }, t('radarCustomerLabel'))
      );
    }

    // 4. Center Taxi Stand Hub
    svg.appendChild(svgEl('circle', { class: 'radar-station-halo', cx, cy, r: 16 }));
    svg.appendChild(svgEl('rect', { class: 'radar-station-hub', x: cx - 7, y: cy - 7, width: 14, height: 14, rx: 3 }));
    svg.appendChild(svgEl('text', { class: 'radar-station-label', x: cx - 18, y: cy + 24 }, t('radarStandLabel')));

    // 5. Virtual Taxis with Queue Badges, Call Rings, and SOS Rings
    for (let i = 0; i < drivers.length; i++) {
      const d = drivers[i];
      const pos = posByDriverId.get(d.id);
      const isSos = activeSosIds.has(d.id);
      const isOffered = offeredDriverIds.has(d.id);
      const isSelected = d.id === state.activeDriverId;
      const rank = rankById.get(d.id);

      const g = svgEl('g', {
        class: 'radar-taxi-group',
        'data-driver-id': d.id,
      });

      if (isSos) {
        g.appendChild(svgEl('circle', { class: 'radar-sos-ring-outer', cx: pos.x, cy: pos.y, r: 26 }));
        g.appendChild(svgEl('circle', { class: 'radar-sos-ring', cx: pos.x, cy: pos.y, r: 18 }));
      } else if (isOffered) {
        g.appendChild(svgEl('circle', { class: 'radar-call-ring', cx: pos.x, cy: pos.y, r: 18 }));
      }

      if (isSelected) {
        g.appendChild(svgEl('circle', { class: 'radar-taxi-selected', cx: pos.x, cy: pos.y, r: 13 }));
      }

      const statusCls = isSos
        ? 'radar-taxi-sos'
        : d.status === 'DURAKTAYIM'
          ? 'radar-taxi-duraktayim'
          : d.status === 'BOS'
            ? 'radar-taxi-bos'
            : d.status === 'MOLA'
              ? 'radar-taxi-mola'
              : 'radar-taxi-dolu';

      g.appendChild(svgEl('circle', { class: statusCls, cx: pos.x, cy: pos.y, r: isSos ? 10 : 8.5 }));

      if (rank) {
        g.appendChild(
          svgEl('rect', {
            class: 'radar-queue-badge',
            x: pos.x - 11,
            y: pos.y - 24,
            width: 22,
            height: 13,
            rx: 6,
          })
        );
        g.appendChild(svgEl('text', { class: 'radar-queue-text', x: pos.x, y: pos.y - 14.5 }, '#' + rank));
      }

      const shortPlate = d.plate.replace(/^34\s+TKS\s+/i, '');
      g.appendChild(svgEl('text', { class: 'radar-taxi-label', x: pos.x + 12, y: pos.y + 4 }, shortPlate));

      g.addEventListener('click', () => {
        state.activeDriverId = d.id;
        safeStorageSet('taksi_driver_id', state.activeDriverId);
        renderAll();
      });

      svg.appendChild(g);
    }
  }

  function updateDispatchPreviewText() {
    const raw = els.customerTextInput ? els.customerTextInput.value : '';
    const parsed = parseAddressInput(raw);
    if (!parsed.hasNavigableTarget) {
      els.dispatchPreview.textContent = t('dispatchPreviewIdle');
    } else {
      const coordsTxt = parsed.coords ? ' (' + parsed.coords.lat + ', ' + parsed.coords.lng + ')' : '';
      els.dispatchPreview.textContent = t('dispatchPreviewDetected', {
        addr: parsed.cleanAddress,
        coords: coordsTxt,
        conf: parsed.confidence,
      });
    }
  }

  function renderAll() {
    if (!state.data) return;
    const suffix = state.isSimulator ? t('subtitleSuffixSim') : t('subtitleSuffixLive');
    els.stationSubtitle.textContent = state.data.station.name + ' • ' + suffix;
    updateToolbarButtons();
    renderShiftStats();
    renderDriverSelector();
    renderJobCards();
    renderPttFeed();
    renderSosBanner();
    renderDispatcherQueueAndJobs();
    renderStationRadar();
  }

  function renderShiftStats() {
    const s = state.stats;
    if (!s) return;
    if (els.statTotalJobs) els.statTotalJobs.textContent = s.totalJobs;
    if (els.statCompletedJobs) els.statCompletedJobs.textContent = s.completedJobs;
    if (els.statCancelledJobs) els.statCancelledJobs.textContent = s.cancelledJobs;
    if (els.statCompletionRate) els.statCompletionRate.textContent = s.completionRate + '%';
    if (els.statActiveDrivers) els.statActiveDrivers.textContent = s.driversTotal - ((s.driversByStatus && s.driversByStatus.DOLU) || 0) - ((s.driversByStatus && s.driversByStatus.MOLA) || 0);
  }

  async function refreshState() {
    state.data = await api('/api/state');
    try {
      const statsResponse = await api('/api/stats');
      state.stats = statsResponse.stats;
    } catch (_) {
      // A statistics outage must not prevent the main state from rendering.
    }
    renderAll();
  }

  function startServerlessSimulator() {
    if (!state.simulator) {
      state.simulator = new BrowserSimulator();
      state.simulator.subscribe((ev) => {
        if (ev && ev.type === 'job_offered') {
          radioAudio.playOfferChime();
        }
        refreshState().catch(() => {});
      });
    }
    state.isSimulator = true;
    updateToolbarButtons();
    return refreshState();
  }

  function connectSse() {
    const es = new EventSource('/api/events');
    es.addEventListener('open', () => {
      els.connBadge.textContent = t('connSse');
      els.connBadge.className = 'pill pill-ok';
    });
    es.addEventListener('error', () => {
      els.connBadge.textContent = t('connReconnecting');
      els.connBadge.className = 'pill pill-warn';
    });
    const onAny = (ev) => {
      if (ev && ev.type === 'job_offered') {
        radioAudio.playOfferChime();
      }
      refreshState().catch(() => {});
    };
    const eventNames = [
      'snapshot',
      'driver_updated',
      'job_offered',
      'job_updated',
      'job_accepted',
      'job_unassigned',
      'job_completed',
      'ptt_message',
      'sos_triggered',
      'sos_resolved',
    ];
    for (let i = 0; i < eventNames.length; i++) {
      es.addEventListener(eventNames[i], onAny);
    }
  }

  async function startPttRecording() {
    if (state.isRecording) return;
    state.isRecording = true;
    state.liveTranscript = '';
    state.audioChunks = [];

    radioAudio.playPttChirp();

    els.pttButton.classList.add('recording');
    els.pttButton.setAttribute('aria-pressed', 'true');
    els.pttButtonLabel.textContent = t('pttTalkingLabel');
    els.pttTimerLabel.textContent = t('pttTalkingSub');

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = state.lang === 'en' ? 'en-US' : 'tr-TR';
        rec.interimResults = true;
        rec.continuous = true;
        rec.addEventListener('result', (event) => {
          let txt = '';
          for (let i = 0; i < event.results.length; i++) {
            txt += event.results[i][0].transcript + ' ';
          }
          state.liveTranscript = txt.trim();
          els.pttTextInput.value = state.liveTranscript;
          renderNavCard(parseAddressInput(state.liveTranscript));
        });
        rec.addEventListener('error', () => {});
        rec.start();
        state.recognition = rec;
      } catch (_) {}
    }

    if (!state.isSimulator && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        recorder.addEventListener('dataavailable', (e) => {
          if (e.data && e.data.size > 0) state.audioChunks.push(e.data);
        });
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

    radioAudio.playRogerBeep();

    els.pttButton.classList.remove('recording');
    els.pttButton.setAttribute('aria-pressed', 'false');
    els.pttButtonLabel.textContent = t('pttIdleLabel');
    els.pttTimerLabel.textContent = t('pttIdleSub');

    if (state.recognition) {
      try {
        state.recognition.stop();
      } catch (_) {}
      state.recognition = null;
    }

    let audioDataUrl = '';
    if (state.mediaRecorder) {
      const { recorder, stream } = state.mediaRecorder;
      state.mediaRecorder = null;
      audioDataUrl = await new Promise((resolve) => {
        recorder.addEventListener('stop', () => {
          stream.getTracks().forEach((track) => track.stop());
          if (state.audioChunks.length === 0) {
            resolve('');
            return;
          }
          const blob = new Blob(state.audioChunks, { type: recorder.mimeType || 'audio/webm' });
          const reader = new FileReader();
          reader.addEventListener('loadend', () => {
            resolve(typeof reader.result === 'string' ? reader.result : '');
          });
          reader.addEventListener('error', () => resolve(''));
          reader.readAsDataURL(blob);
        });
        try {
          recorder.stop();
        } catch (_) {
          resolve('');
        }
      });
    }

    const transcript = (state.liveTranscript || els.pttTextInput.value).trim();
    if (!transcript && !audioDataUrl) {
      els.pttHint.textContent = t('pttHintEmpty');
      return;
    }

    try {
      const res = await api('/api/ptt', 'POST', {
        driverId: state.activeDriverId,
        transcript,
        audioDataUrl,
      });
      els.pttTextInput.value = '';
      if (res.message && res.message.parsedAddress) {
        renderNavCard(res.message.parsedAddress);
      }
      await refreshState();
    } catch (err) {
      els.pttHint.textContent = err.message;
    }
  }

  function wireEvents() {
    if (els.tabCockpitBtn) {
      els.tabCockpitBtn.addEventListener('click', () => switchMode('cockpit'));
    }
    els.tabDriverBtn.addEventListener('click', () => switchMode('driver'));
    els.tabDispatcherBtn.addEventListener('click', () => switchMode('dispatcher'));

    els.langTrBtn.addEventListener('click', () => setLanguage('tr'));
    els.langEnBtn.addEventListener('click', () => setLanguage('en'));

    if (els.jobsFilterBar) {
      els.jobsFilterBar.addEventListener('click', (event) => {
        const button = event.target.closest('[data-job-filter]');
        if (!button) return;
        state.jobsFilter = button.getAttribute('data-job-filter') || 'all';
        els.jobsFilterBar.querySelectorAll('[data-job-filter]').forEach((chip) => {
          chip.classList.toggle('active', chip === button);
        });
        renderDispatcherQueueAndJobs();
      });
    }

    els.audioToggleBtn.addEventListener('click', () => {
      const nowMuted = radioAudio.toggleMuted();
      safeStorageSet('taksi_audio_muted', nowMuted ? '1' : '0');
      updateToolbarButtons();
      if (!nowMuted) {
        radioAudio.playPttChirp();
      }
    });

    els.autoSimBtn.addEventListener('click', () => {
      if (!state.simulator) return;
      state.simulator.toggleAutoSim();
      updateToolbarButtons();
      refreshState().catch(() => {});
    });

    els.simResetBtn.addEventListener('click', () => {
      if (!state.simulator) return;
      state.simulator.reset();
      els.sosFeedback.textContent = '';
      refreshState().catch(() => {});
    });

    els.activeDriverSelect.addEventListener('change', () => {
      state.activeDriverId = els.activeDriverSelect.value;
      safeStorageSet('taksi_driver_id', state.activeDriverId);
      renderAll();
    });

    for (let i = 0; i < els.statusBtns.length; i++) {
      const btn = els.statusBtns[i];
      btn.addEventListener('click', async () => {
        await api('/api/drivers/' + encodeURIComponent(state.activeDriverId) + '/status', 'POST', {
          status: btn.dataset.status,
        });
        await refreshState();
      });
    }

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

    for (let i = 0; i < els.pttPresetBtns.length; i++) {
      const btn = els.pttPresetBtns[i];
      btn.addEventListener('click', () => {
        const text = btn.getAttribute('data-ptt-preset') || '';
        els.pttTextInput.value = text;
        const parsed = parseAddressInput(text);
        renderNavCard(parsed);
        radioAudio.playPttChirp();
      });
    }

    els.pttSendTextBtn.addEventListener('click', async () => {
      const text = els.pttTextInput.value.trim();
      if (!text) return;
      radioAudio.playRogerBeep();
      const parsed = parseAddressInput(text);
      renderNavCard(parsed);
      await api('/api/ptt', 'POST', { driverId: state.activeDriverId, transcript: text });
      els.pttTextInput.value = '';
      await refreshState();
    });

    els.pttTextInput.addEventListener('input', () => {
      const parsed = parseAddressInput(els.pttTextInput.value);
      renderNavCard(parsed);
    });

    // Silent SOS: 100% silent (no Web Audio), alerts dispatcher + 3 nearest colleagues
    els.sosTriggerBtn.addEventListener('click', async () => {
      const note = els.sosNoteInput.value.trim();
      const sendSos = async (lat, lng) => {
        await api('/api/sos', 'POST', {
          driverId: state.activeDriverId,
          lat,
          lng,
          note: note || t('sosDefaultNote'),
        });
        els.sosNoteInput.value = '';
        els.sosFeedback.textContent = t('sosSentFeedback');
        await refreshState();
      };

      if (!state.isSimulator && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => sendSos(pos.coords.latitude, pos.coords.longitude).catch(() => {}),
          () => sendSos(undefined, undefined).catch(() => {}),
          { timeout: 1200 }
        );
      } else {
        await sendSos(undefined, undefined);
      }
    });

    els.customerTextInput.addEventListener('input', () => {
      updateDispatchPreviewText();
    });

    for (let i = 0; i < els.presetBtns.length; i++) {
      const btn = els.presetBtns[i];
      btn.addEventListener('click', () => {
        els.customerTextInput.value = btn.dataset.preset || '';
        updateDispatchPreviewText();
      });
    }

    els.dispatchForm.addEventListener('submit', async (e) => {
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
      els.dispatchPreview.textContent = t('dispatchPreviewSent');
      await refreshState();
    });
  }

  function shouldBootServerless() {
    const params = new URLSearchParams(window.location.search || '');
    if (params.get('server') === '1') return false;
    if (params.get('demo') === '1') return true;
    if (window.location.protocol === 'file:') return true;
    if (/\.github\.io$/i.test(window.location.hostname || '')) return true;
    if (document.documentElement.getAttribute('data-runtime') === 'serverless') return true;
    return false;
  }

  applyStaticTranslations();
  switchMode(state.mode);
  wireEvents();

  if (shouldBootServerless()) {
    startServerlessSimulator().catch((err) => {
      els.connBadge.textContent = err.message;
      els.connBadge.className = 'pill pill-danger';
    });
  } else {
    refreshState()
      .then(() => {
        if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
          navigator.serviceWorker.register('./sw.js').catch(() => {});
        }
        connectSse();
      })
      .catch(() => {
        startServerlessSimulator().catch((err) => {
          els.connBadge.textContent = err.message;
          els.connBadge.className = 'pill pill-danger';
        });
      });
  }
})();
