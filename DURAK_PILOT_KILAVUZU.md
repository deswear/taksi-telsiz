# TaksiTelsiz — 1 Taksi Durağı Canlı Pilot Kılavuzu

> **Amaç:** Tek bir taksi durağında (10–30 araç) 5 dakikalık canlı demo ile 14 günlük ücretsiz pilotu başlatmak ve ilk aylık durak aboneliğini doğrulamak.

---

## 1. Pilot Öncesi 3 Dakikalık Hazırlık
1. **Canlı HTTPS URL (Önerilen):** `render.yaml` ile Render'a deploy et (şoförler kendi 4G/5G bağlantısından doğrudan linke tıklayıp ana ekrana ekler).
2. **Yerel Wi-Fi Demo (Alternatif):** Laptop'ta `Baslat-TaksiTelsiz.bat` çalıştır; telefon ve laptop aynı Wi-Fi'de iken `http://<LAN-IP>:3456/` adresini aç.
3. **Demo Testi:** Gitmeden önce `npm test` çalıştır (**12/12 yeşil**) ve `/health` yanıtını doğrula.

---

## 2. Durak Başkanına 60 Saniyelik Sahada Anlatım
> *"Başkanım, Zello'da şoför adresi dinlerken unutuyor, elde haritaya yazmaya çalışıyor; WhatsApp'tan gelen konumu kime atacağınız karışıyor, sırada kavga çıkıyor. Biz komisyonsuz, sadece duraklara özel bir akıllı telsiz yaptık: WhatsApp konumunu ya da adresi buraya yapıştırıyorsunuz, sistem sıradaki şoföre 10 saniyelik iş kartı atıyor; şoför tek dokunuşla işi alıp Yandex/Google Harita'yı açıyor. Almazsa 10 saniyede otomatik sıradaki araca geçiyor. Şoförlere tamamen ücretsiz, durağa 14 gün ücretsiz deneme — işinizi kolaylaştırırsa aylık sabit cüzi bir durak ücreti."*

---

## 3. 5 Dakikalık Canlı Demo Akışı (2 Telefonla)
1. **Telefon A (Durak Dispeçer)** ve **Telefon B (Şoför 1)** üzerinde uygulamayı aç.
2. **Adil Sıra (FIFO):** Şoför 1'i `DURAKTAYIM` moduna al; sırada 1. göründüğünü göster.
3. **WhatsApp Konum → Otomatik İş Kartı:** Dispeçerde örnek bir Google Maps / Yandex linki veya Türkçe sokak adresi girip işi gönder.
4. **10 Saniye Teklif & Fallback:** Şoför ekranına düşen kartı göster; *"İşi Al"* deyince tek dokunuşta Google/Yandex yol tarifi açıldığını kanıtla. İkinci denemede 10 sn bekleyip işin otomatik sıradaki araca aktığını göster.
5. **Sessiz SOS:** Şoför ekranından tek tık SOS'a bas; dispeçer ekranına anında kırmızı konum uyarısı düştüğünü göster.

---

## 4. Fiyatlandırma & İş Modeli (Sıfır Komisyon)
- **Şoför Uygulaması:** Ücretsiz (komisyon yok, yolcu başı kesinti yok).
- **Durak Pilotu (İlk 14 Gün):** Ücretsiz, taahhütsüz.
- **Durak Aylık Paketi (Pilot Sonrası Öneri):**
  - 1–15 araçlık durak: **1.500 TL / ay** (sabit)
  - 16–35 araçlık durak: **2.500 TL / ay** (sabit)
  - *(Tek bir boşa giden/kaçan yolcu zaten bu maliyeti çıkarır.)*

---

## 5. WhatsApp İlk Temas Taslağı (Berkehan Onayı Öncesi Taslak)
> Merhaba [Durak Adı / Başkanım],
>
> Taksi durakları için Zello + WhatsApp konum karmaşasını bitiren, **komisyonsuz** akıllı durak telsizi (TaksiTelsiz) geliştirdim. Gelen adresi/konumu sıradaki şoföre 10 sn içinde tek dokunuşlu harita kartıyla gönderiyor, şoför almazsa otomatik sıradakine aktarıyor ve gece için tek tık sessiz SOS içeriyor.
>
> Müsait olduğunuz bir 5 dakikada uğrayıp telefonunuzdan canlı gösterebilir miyim? İlk 14 gün durağınız için tamamen ücretsiz.

---

## 6. 14 Günlük Pilot Başarı Ölçütleri
- [ ] En az 5 şoför + 1 dispeçer telefonuna PWA olarak kuruldu
- [ ] İlk 3 günde en az 20 gerçek durak işi sistem üzerinden dağıtıldı
- [ ] Şoförlerin en çok zorlandığı 1 ekran detayı not edilip 24 saatte düzeltildi
- [ ] 14. gün sonunda durak başkanından yazılı onay / ilk aylık ödeme alındı
