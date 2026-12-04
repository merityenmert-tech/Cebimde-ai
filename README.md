# Cebimde AI

Telefonda tamamen çevrimdışı çalışan, cihaz üzerinde (WebLLM) yapay zekâ asistanı. Web uygulamasının kaynak kodu `www/` klasöründedir (daha önce `cebimde-ai-web.zip` içindeydi, derleme sistemine dahil edilmek üzere açıldı).

## Android APK nasıl üretilir

Proje [Capacitor](https://capacitorjs.com/) ile Android'e paketlenir. İki yol var:

### 1) GitHub Actions ile otomatik (önerilen)

`main` dalına her push'ta `.github/workflows/android.yml` çalışır ve **debug APK**'yı derler.
Derleme bitince: GitHub reposunda **Actions** sekmesi → ilgili çalıştırma → **Artifacts** bölümünden `cebimde-ai-debug-apk` dosyasını indirebilirsin. Dosyayı telefona atıp kurman yeterli (bilinmeyen kaynaklardan yükleme izni gerekebilir).

Elle tetiklemek için: Actions → "Android APK build" → **Run workflow**.

### 2) Kendi bilgisayarında

```bash
npm install
npx cap add android       # android/ klasörünü oluşturur (git'e dahil değil)
npx capacitor-assets generate --android   # uygulama ikonu + açılış ekranı
npx cap sync android
npx cap open android      # Android Studio'da açar
```

Android Studio üzerinden **Build > Build Bundle(s) / APK(s) > Build APK(s)** diyerek de üretebilirsin.
Play Store'a yüklemek için `release` (imzalı) APK/AAB gerekir — bunun için bir keystore oluşturup `android/app/build.gradle` içinde imzalama bilgilerini tanımlaman gerekir.

## Notlar ve bilinen kısıtlar

- Uygulama ikonu ve açılış ekranı `resources/icon.png` ve `resources/splash.png` dosyalarından üretilir (`capacitor-assets`).
- Model dosyaları ilk kurulumda internetten (HuggingFace) indirilir; sonrasında sohbetler ve çıkarım tamamen cihazda, internetsiz çalışır.
- WebLLM, WebGPU'ya dayanır. Android WebView'da WebGPU desteği cihaza ve Android/Chrome WebView sürümüne göre değişir; WebGPU olmayan eski cihazlarda model yüklenemeyebilir, bu durumda uygulama "kütüphane modu"na (çevrimdışı hazır yanıtlar) düşer. En güncel Android sürümü ve güncel bir WebView/Chrome ile test etmen önerilir.
- APK içinde yerel bir sunucu (`server.js`) çalışmaz; tüm işlev doğrudan WebView içinde (`local-engine.js`, `vendor/webllm.js`, `worker.js`) yürütülür.
