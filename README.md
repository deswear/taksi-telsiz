# TaksiTelsiz (Zello-Üstü Akıllı Taksi Telsizi & Durak Yönetimi)

**Durum:** Fikir / Planlama aşaması (devam edilmeye hazır)

## 1. Problem (Zello'nun Taksicideki Boşlukları)
- Bas-konuşta söylenen adres unutuluyor veya sürüş sırasında haritaya elle yazılıyor.
- Kimin boş/dolu/nerede olduğu görünmediği için herkes aynı anda konuşuyor; adil sıra yok.
- Müşterinin WhatsApp'tan attığı konum şoföre manuel aktarılıyor.
- Gece çalışması için sessiz acil durum (SOS) ve yakın meslektaş ağı yok.

## 2. Çözüm & MVP Özellikleri (1 Taksi Durağı / 15–30 Araç)
- **Göz Yolda Bas-Konuş (PTT):** Dev tek başparmak butonu + Bluetooth direksiyon tuşu desteği.
- **Ses → Otomatik Adres & Navigasyon:** Anlık ses-metin ayrıştırma ile şoför ekranına tek dokunuşlu *"Yol Tarifi Başlat"* (Yandex/Google Maps) kartı.
- **Canlı Harita + Adil Durak Sırası:** Boş / Dolu / Duraktayım durumu, FIFO sıra + en yakın boş araç görünümü.
- **WhatsApp / Telefon Konum Köprüsü:** Gelen müşteri konumu sıradaki/en yakın şoföre *"İşi Al (10 sn)"* kartı olarak düşer; reddedilirse sıradakine geçer.
- **Tek Tık Sessiz SOS:** Canlı konum + anlık ses, durak ekranına ve en yakın meslektaşlara alarm olarak gider.

## 3. İş Modeli
- Komisyonsuz model: şoföre temel telsiz ücretsiz (freemium), duraklara düşük sabit aylık abonelik (akıllı dispeçer paneli + konum/sıra yönetimi).

## 4. Önerilen Teknik Yığın (MVP)
- **İstemci:** Mobil uyumlu PWA (HTML/CSS/JS, WebRTC veya düşük gecikmeli WebSocket ses, Leaflet/OpenStreetMap).
- **Sunucu:** Node.js veya Python FastAPI + WebSocket gerçek zamanlı durum/oda yönetimi.

## 5. Kaldığımız Yer / Sonraki Adım
- Şoför ekranı (Bas-Konuş + İş Kartı + Tek Tık Navigasyon + SOS) ve Durak Dispeçer Paneli için çalışan yerel web/PWA MVP prototipini kurmak.
