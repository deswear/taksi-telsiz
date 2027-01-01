# TaksiTelsiz — Zello-Üstü Akıllı Taksi Telsizi & Canlı Durak Simülatörü

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **Twilio Voice AI Hackathon (Track 1: Voice AI Agent / Utility Hotline):** Added zero-dependency **Twilio ConversationRelay** phone integration (`src/voiceBridge.js`), native RFC 6455 WebSocket (`/ws/conversation-relay`), multi-turn **Gemini Flash** JSON intent extraction with deterministic fallback, `crypto.timingSafeEqual` HMAC-SHA1 signature verification (`GET/POST /api/voice/twiml`), interactive judge simulator (`/voice-demo.html`), Render env blueprint ([render.yaml](render.yaml)), and Devpost copy ([DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md)).

![TaksiTelsiz — Dispatch & PTT Radar (Swiss Transit Map)](docs/swiss-hero.png)

Taksi durakları için canlı telsiz ve durak yönetim paneli: bas-konuş (PTT) ve Türkçe adres/konum metninden tek dokunuşlu Google/Yandex navigasyon kartı üretir, adil FIFO sıra ve en yakın GPS kuralıyla 10 saniyelik iş teklifi dağıtır ve sessiz SOS yayınlar.

- **🌐 Canlı Sunucusuz Web Simülatörü (GitHub Pages):** [https://deswear.github.io/taksi-telsiz/](https://deswear.github.io/taksi-telsiz/)
- **Durum:** Çift modlu mimari — **Tarayıcı İçi Sunucusuz Canlı Simülatör** (GitHub Pages / `file://` / `?demo=1`) + **Sıfır-Bağımlılıklı Node.js SSE Sunucusu** (136 birim, entegrasyon ve güvenlik testi, katı CSP korumalı)

## 1. Çözülen Sorunlar (Zello'nun Taksicideki Boşlukları)
- Bas-konuşta söylenen adres unutuluyor veya sürüş sırasında haritaya elle yazılıyor.
- Kimin durakta, seyirde boş, müşteride veya molada olduğu görünmediği için herkes aynı anda konuşuyor; adil sıra yok.
- Müşterinin WhatsApp'tan attığı Google/Yandex konum linki şoföre manuel aktarılıyor (`ll=lng,lat` koordinat sırası karışıyor).
- Gece çalışması için ses çıkarmayan acil durum (Sessiz SOS) ve en yakın 3 meslektaş uyarısı yok.

## 2. Çalışan Özellikler (`index.html` + `src/` + `public/`)
- **Canlı Durak Radarı (`SVG` Harita Görünümü) & 6 Sanal Taksi:** `DURAKTAYIM`, `BOŞ`, `DOLU` ve `MOLADA` durumlarındaki araçların canlı GPS konumları, sıra rozetleri (`#1`, `#2`...), 10 sn aktif çağrı halkaları ve kırmızı acil SOS halkalarıyla görselleştirilir.
- **Adil Durak Sırası (FIFO) + En Yakın GPS Atama + 10 Sn Otomatik Çağrı Devri:** `DURAKTAYIM` (FIFO) → `BOŞ` önceliği ve `En Yakın Taksi (GPS)` modu hem Node sunucusunda hem tarayıcı içinde birebir aynı `DispatchEngine` çekirdeğiyle çalışır; 10 sn geri sayım dolduğunda veya pas geçildiğinde çağrı otomatik sıradaki taksiye devreder.
- **🤖 Oto-Sürücü Simülasyonu:** Tek tıkla durak filosunun canlı hareketini, çağrı kabul/devir döngüsünü ve telsiz anons trafiğini tarayıcı içinde sunucusuz simüle eder.
- **Bas-Konuş (PTT) Web Audio Roger Beep & Türkçe Adres Ayrıştırıcı:** Harici ses dosyası olmadan Web Audio API ile gerçekçi telsiz mandal sesi (*PTT Chirp & Roger Beep*), hazır Türkçe telsiz şablonları (*Moda İskelesi*, *WhatsApp/Google Maps*, *Yandex `ll=` linki*) ve otomatik Google Harita / Yandex Yol Tarifi kartı üretir.
- **Tek Tık Sessiz SOS & `TR | EN` Dil Geçişi:** Ses çıkarmadan en yakın 3 meslektaşa ve durağa canlı koordinat alarmı gönderir; arayüz anlık Türkçe / İngilizce (`TR | EN`) dil geçişini destekler.
- **Katı Web Güvenliği & CSP Kalkanı:** Sıfır dış CDN, sıfır `unsafe-eval` / `unsafe-inline`, sıfır `innerHTML` / satır içi `style=` / `on*=`, yol geçişi (path traversal) koruması ve `try/catch` korumalı `localStorage`.

### Tatbikat masası (`/drill.html`)

AfetTelsiz'den gelen isteği temsili birimlere sırayla teklif eder. P1 kurtarma ekibine, P2 ve P3 tahliye aracına gider. Birim 10 saniyede kabul etmezse istek sıradakine geçer, her adım saatiyle görünür. Aynı tatbikattan (`exercise_id`) gelen istekler ekipleri paylaşır: meşgul ekibe yeniden sorulmaz, herkes meşgulse istek sırada bekler, hayati tehlike kimse kabul etmese de yeniden sorulur. `/teams.html` bütün ekipleri ve sırayı gösterir. Ekip tarafı telefonda ya da ikinci sekmede açılabilir (QR kod). Taksi panosundan ayrıdır, arama ya da mesaj göndermez, kayıtlar 15 dakikada silinir. Başka bir siteden yalnız AfetTelsiz istek açabilir (`DRILL_EXTRA_ORIGINS` ile yerel deneme için site eklenebilir).

## 3. Hızlı Kullanım

### A) Kurulumsuz Tarayıcı İçi Canlı Simülatör (GitHub Pages)
Doğrudan tarayıcıda açın: **[https://deswear.github.io/taksi-telsiz/](https://deswear.github.io/taksi-telsiz/)**
*(Ayrıca yerel sunucu modunda bile `?demo=1` parametresiyle sunucusuz simülatör zorlanabilir.)*

### B) Gerçek Zamanlı Node.js SSE Sunucusu (Lokal / Durak Pilotu)
```powershell
git clone https://github.com/deswear/taksi-telsiz.git
cd taksi-telsiz
npm start
```
Veya çift tıkla: `Baslat-TaksiTelsiz.bat`
- Panel / PWA: `http://127.0.0.1:3456/`
- Sağlık kontrolü: `http://127.0.0.1:3456/health`

### C) Mikrofonla deneme (telefon hattı olmadan)
```powershell
node scripts\mikrofon-denemesi.js
```
Deepgram ve DeepSeek anahtarlarını bu pencerede sorar (anahtarı kopyalayıp Enter'a basın, panodan okur), dosyaya yazmaz ve `http://127.0.0.1:3457/voice-demo.html` sayfasını açar. Deepgram (`nova-3`) konuşmayı yazıya çevirir ve yanıtı Türkçe okur, DeepSeek söyleneni anlar. Birini `g` ile geçebilirsiniz: Deepgram yoksa tarayıcının kendi mikrofonu, DeepSeek yoksa Gemini (`GEMINI_API_KEY` tanımlıysa) ya da kural motoru kullanılır. Deepgram denemesi ağa açık sunucuda (canlı site dahil) anahtar tanımlı olsa bile kapalı kalır. Telefon hattı Twilio ConversationRelay ile çalışmaya devam eder.

### D) Dil modelini seçme
Varsayılan model Gemini'dir. `VOICE_LLM=deepseek` ve `DEEPSEEK_API_KEY` birlikte tanımlanırsa DeepSeek kullanılır (`DEEPSEEK_MODEL`, varsayılan `deepseek-flash`). Model yanıt vermezse iki durumda da kural motoru devreye girer. Arayanın sözleri modele gider, telefon numarası gönderilmez. DeepSeek verileri Çin'de saklar ([gizlilik politikası](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html)), bu yüzden anahtarın tanımlı olması tek başına modeli değiştirmez.

## 4. Testler
```powershell
npm test
```
*(136 test: mikrofon denemesi, tatbikat masası, adres ayrıştırıcı, FIFO/10sn devir, HTTP/SSE sunucu, tarayıcı simülatörü, Web Audio Roger Beep ve katı CSP/DOM-XSS güvenlik testi)*

## 5. Canlıya Alma & Durak Pilotu
- **GitHub Pages (Sunucusuz Simülatör):** Depo kökündeki [index.html](index.html) ve [.nojekyll](.nojekyll) ile `https://deswear.github.io/taksi-telsiz/` üzerinde doğrudan çalışır.
- **Render Deploy (Çok Kullanıcılı SSE Sunucu):** [render.yaml](render.yaml) ile tek tık HTTPS canlı URL.
- **Sahada Pilot Kılavuzu:** [DURAK_PILOT_KILAVUZU.md](DURAK_PILOT_KILAVUZU.md)
