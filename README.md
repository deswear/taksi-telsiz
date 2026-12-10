# TaksiTelsiz — Zello-Üstü Akıllı Taksi Telsizi & Durak Yönetimi (Çalışan MVP)

Taksi durakları için canlı telsiz paneli: bas-konuş ve adres metninden harita kartı üretir, boş araçlara adil sırayla iş dağıtır ve tek dokunuşla sessiz SOS yayınlar.

**Durum:** Çalışan sıfır-bağımlılıklı Node.js SSE + PWA MVP (**12/12 test yeşil**, yerel & Render deploy hazır)

## 1. Çözülen Sorunlar (Zello'nun Taksicideki Boşlukları)
- Bas-konuşta söylenen adres unutuluyor veya sürüş sırasında haritaya elle yazılıyor.
- Kimin boş/dolu/nerede olduğu görünmediği için herkes aynı anda konuşuyor; adil sıra yok.
- Müşterinin WhatsApp'tan attığı konum şoföre manuel aktarılıyor.
- Gece çalışması için sessiz acil durum (SOS) ve yakın meslektaş uyarısı yok.

## 2. Mevcut Çalışan Özellikler (`src/` + `public/`)
- **Göz Yolda Bas-Konuş (PTT) & Otomatik Adres Kartı:** Ses/metin girişinden Türkçe adres, Google Maps ve Yandex Maps koordinatlarını ayrıştırır (`ll=lng,lat` düzeltmesi dahil) ve tek dokunuşlu *"Yol Tarifi Başlat"* kartı üretir.
- **Adil Durak Sırası (FIFO) + En Yakın Araç Modu:** `DURAKTAYIM` → `BOS` öncelikli FIFO sıra ve koordinata göre en yakın boş araç seçimi.
- **10 Saniyelik Otomatik İş Teklifi & Fallback:** Sıradaki şoför 10 sn içinde kabul etmezse veya reddederse iş otomatik sonraki adaya geçer; kimse almazsa `UNASSIGNED` olarak dispeçere döner.
- **Tek Tık Sessiz SOS:** Canlı konum ile en yakın meslektaşlara ve durak dispeçerine anlık alarm yayınlar.
- **Gerçek Zamanlı SSE + Mobil PWA:** Sıfır dış bağımlılıkla canlı akış, yol geçişi (path traversal) koruması ve `/health` uç noktası.

## 3. Hızlı Çalıştırma (Lokal)
```powershell
git clone https://github.com/deswear/taksi-telsiz.git
cd taksi-telsiz
npm start
```
Veya çift tıkla: `Baslat-TaksiTelsiz.bat`
- Panel / PWA: `http://127.0.0.1:3456/`
- Sağlık kontrolü: `http://127.0.0.1:3456/health`

## 4. Testler
```powershell
git clone https://github.com/deswear/taksi-telsiz.git
cd taksi-telsiz
npm test
```
*(12/12 birim & HTTP/SSE entegrasyon testi)*

## 5. Canlıya Alma & Durak Pilotu
- **Render Deploy:** [render.yaml](render.yaml) ile tek tık HTTPS canlı URL (telefondan PWA kurulumu için).
- **Sahada Pilot Kılavuzu:** [DURAK_PILOT_KILAVUZU.md](DURAK_PILOT_KILAVUZU.md)
