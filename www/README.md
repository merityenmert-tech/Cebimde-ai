# Cebimde AI — tamamen cihazda çalışan yapay zekâ

Cebimde AI, **telefonunun içinde** çalışan ayrı bir yapay zekâ uygulamasıdır. Model bir kez indirilir; sonrasında **internet, sunucu, API anahtarı veya abonelik gerekmez**. Sohbetler ve kodlar cihazdan çıkmaz.

> Bu uygulama, mevcut **Kod Asistanı** uygulamasından ayrıdır. İkisi aynı klasörde değildir, birbirine bağlanmaz. Kod Asistanı bulut/API modelleriyle çalışır; Cebimde AI ise yerel modelle.

## Ne yapar?

- 💬 **Yazılı ve sesli sohbet** — mikrofonla konuş, yanıtı sesli dinle.
- ⌨️ **Kod yazma** — Python, Unity/C#, web, mobil ve daha fazlası.
- 🔍 **Kod denetleme** — güvenlik, hata, performans taraması ve **/100 puan**. Yerel model varken derin analiz; yokken cihaz üstü kural tabanlı ön denetim.
- 📚 **53 hazır şablon** — 16 kategoride çalışan kod iskeletleri. Model indirilmeden de kullanılabilir.
- 🌍 **Çok dilli yanıt** — varsayılan Türkçe; yazdığın dili otomatik algılar.
- 🔒 **Gizlilik** — mesajlar hiçbir sunucuya gönderilmez. Model dosyaları HuggingFace/MLC CDN'inden yalnızca ilk indirmede gelir.
- 📴 **Çevrimdışı PWA** — ana ekrana eklenir, uçak modunda açılır.

## Gereksinimler

| Gereksinim | Ayrıntı |
|---|---|
| Tarayıcı | **Chrome/Edge 121+** (Android dahil) veya **Safari 18+** (WebGPU deneysel) — WebGPU gerekir |
| WebGPU | Açık olmalı. Desteklenmiyorsa uygulama **kütüphane moduna** düşer, boş ekran göstermez |
| Depolama | Seçilen modele göre **200 MB – 1,8 GB** |
| RAM | SmolLM2 ~0,6 GB · Llama 1B ~1,1 GB · Qwen2 1.5B ~1,9 GB · Llama 3B ~3 GB |
| İlk kurulum | Modeli indirmek için internet; sonrasında gerekmez |

> Not: Konuşma tanıma (mikrofon) bazı tarayıcılarda internet isteyebilir. Yazılı sohbet ve yerel model yanıtı tamamen çevrimdışıdır.

## Modeller

| Model | İndirme | RAM | Kimin için? |
|---|---:|---:|---|
| **SmolLM2 360M** | ~198 MB | ~0,6 GB | En hızlı; basit sorular, düşük RAM'li telefonlar |
| **Llama 3.2 1B** *(önerilen)* | ~672 MB | ~1,1 GB | Dengeli hız/kalite; Türkçe sohbet ve kod |
| **Qwen2 1.5B** | ~840 MB | ~1,9 GB | Daha iyi Türkçe ve kod; biraz yavaş |
| **Llama 3.2 3B** | ~1,7 GB | ~3 GB | Daha iyi akıl yürütme; 8 GB+ RAM |

Model, **Model kur** düğmesinden indirilir. İndirme sırasında uygulamayı kapatma; Wi-Fi ve şarj önerilir. İndirilen model tarayıcının Cache Storage alanında tutulur, `Modeli sil` ile kaldırılabilir. Tarayıcı depolamayı temizlerse yeniden indirmen gerekebilir; uygulama indirme sonrası kalıcı depolama izni ister.

## Çalıştırma

```bash
cd /root/workspace/cebimde-ai
PORT=4174 node server.js
# http://localhost:4174
```

Telefonda denemek için bilgisayarın aynı ağdaki IP'sini kullan. **Mikrofon** için HTTPS veya localhost gerekir; WebGPU ve model indirme HTTP'de de çalışır, ancak üretimde HTTPS kullan.

`PORT=4174` ile başlatmak, ortamda tanımlı başka bir `PORT` değişkeniyle çakışmayı önler. 4174 doluysa `PORT=8080 node server.js` gibi başka bir port seç.

Herhangi bir statik sunucu da olur (nginx, GitHub Pages, Netlify). Uygulama derleme adımı istemez; dosyalar olduğu gibi servis edilir.

> `vendor/webllm.js` (~6,6 MB) yerel olarak paketlenmiştir. CDN'e bağımlılık yoktur. Model ağırlıkları ilk indirmede MLC/HuggingFace CDN'inden gelir.

## Telefona kurulum (PWA)

1. Uygulamayı HTTPS üzerinden aç (GitHub Pages, Netlify, Cloudflare Pages veya kendi sunucun).
2. Chrome'da **⋮ → Uygulamayı yükle** / **Ana ekrana ekle**. Safari'de **Paylaş → Ana Ekrana Ekle**.
3. Uygulamayı aç, **Model kur** düğmesine dokun ve modeli indir.
4. İnterneti kapatıp uygulamayı yeniden aç: sohbet ve kod denetimi çalışmaya devam eder.

### APK

Bu ortamda Java/Android SDK olmadığı için doğrudan APK üretilemedi. PWA hazır olduğundan:

- [PWABuilder](https://www.pwabuilder.com/) ile URL'yi taratıp **Android APK** üretebilirsin.
- veya uygulamayı PWA olarak ana ekrana ekleyebilirsin.

## Dosyalar

```
cebimde-ai/
├── index.html              # arayüz
├── styles.css              # mobil öncelikli tema
├── app.js                  # sohbet, model yöneticisi, ses, oturumlar
├── local-engine.js         # WebLLM sarmalayıcı (Worker + ana iş parçacığı yedeği)
├── worker.js               # modelin çalıştığı arka plan işçisi
├── library.js              # 16 kategori / 53 kod şablonu
├── vendor/webllm.js        # yerel WebLLM paketi (CDN yok)
├── sw.js                   # yalnızca uygulama kabuğunu önbelleğe alır
├── manifest.webmanifest
├── icon*.png / icon.svg
└── server.js               # yerel önizleme sunucusu
```

## Çevrimdışı davranış ve hata dayanıklılığı

- **Model yokken:** kütüphane modu. 53 şablon, arama, kod denetimi ve dil algılama çalışır.
- **WebGPU yokken:** aynı kütüphane modu; durum çubuğu ve model penceresi nedeni açıkça söyler.
- **Model indirilemezse:** hata mesajı gösterilir, kısmi indirme önbellekte kalır; tekrar denenebilir.
- **Bellek yetmezse:** daha küçük model önerilir; uygulama kapanmaz.
- **Yanıt yarıda kalırsa:** o ana kadarki metin korunur, üstüne uyarı eklenir.
- **Durdur:** yanıtı anında keser; model arka planda yükleniyorsa yükleme tamamlanınca kullanıma hazır olur.
- **Bağlam taşarsa:** eski mesajlar kırpılır, en yeni mesaj korunur.
- **Service worker:** yalnızca `cebimde-*` önbelleklerini yönetir; WebLLM'in `webllm/model`, `webllm/config`, `webllm/wasm` önbelleklerine dokunmaz.

## Sınırlar (dürüst notlar)

- 1B–3B modeller, bulut modelleri kadar güçlü değildir. Uzun ve karmaşık projelerde hata yapabilir; ürettiği kodu çalıştırıp test et.
- Türkçe kalitesi modelden modele değişir. En iyi denge genelde **Qwen2 1.5B** ve **Llama 3.2 3B**'dedir; ancak ikisi de daha fazla RAM ister.
- Telefonda uzun yanıtlar ısınmaya ve pil tüketimine yol açabilir. Model yüklenirken cihazı serin tut.
- WebGPU desteği tarayıcı/cihaz sürümüne bağlıdır. Desteklenmiyorsa gerçek yerel model çalışmaz; kütüphane modu devreye girer.
- Konuşma tanıma tarayıcıya bağlıdır ve bazı tarayıcılarda çevrimiçi çalışır.

## Lisanslar

Uygulama kodu bu proje için yazılmıştır. WebLLM MIT lisanslıdır. İndirilen modeller kendi lisanslarına tabidir (Llama 3.2 topluluk lisansı, Apache-2.0 vb.); ticari kullanım öncesi model kartını oku.
