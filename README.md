# Cebimde AI

Telefonda tamamen çevrimdışı çalışan, cihaz üzerinde (WebLLM) yapay zekâ asistanı. Web uygulamasının kaynak kodu `www/` klasöründedir (daha önce `cebimde-ai-web.zip` içindeydi, derleme sistemine dahil edilmek üzere açıldı).

## Android APK nasıl üretilir

Proje [Capacitor](https://capacitorjs.com/) ile Android'e paketlenir. İki yol var:

### 1) GitHub Actions ile otomatik (önerilen)

`main` dalına her push'ta `.github/workflows/android.yml` çalışır ve **debug APK**'yı derler.
Derleme bitince: GitHub reposunda **Actions** sekmesi → ilgili çalıştırma → **Artifacts** bölümünden `cebimde-ai-debug-apk` dosyasını indirebilirsin. Dosyayı telefona atıp kurman yeterli (bilinmeyen kaynaklardan yükleme izni gerekebilir).

Elle tetiklemek için: Actions → "Android APK build" → **Run workflow**.

**Güncelleme (üzerine kurulum):** CI, her derlemede aynı sabit debug imzalama anahtarını (`android-debug.keystore`, repoda) kullanır. Bu sayede yeni bir debug APK indirip üzerine kurduğunda Android bunu "güncelleme" sayar; eski indirilmiş model dosyaların ve sohbetlerin **silinmez**. Tek istisna: Eğer daha önce (bu düzeltmeden önceki bir derlemeyi) kurduysan, o sürüm farklı/rastgele bir anahtarla imzalanmıştı — bu yeni sürümü kurarken Android "İmza uyuşmuyor" diyip kurulumu reddedebilir; o durumda **bir kereliğine** eski uygulamayı kaldırıp yeni APK'yı kur, ondan sonraki tüm güncellemeler üzerine kurulacak.

### 2) Kendi bilgisayarında

```bash
npm install
npx cap add android       # android/ klasörünü oluşturur (git'e dahil değil)
npx capacitor-assets generate --android   # uygulama ikonu + açılış ekranı
npx cap sync android
npx cap open android      # Android Studio'da açar
```

Android Studio üzerinden **Build > Build Bundle(s) / APK(s) > Build APK(s)** diyerek de üretebilirsin.

### 3) İmzalı (release) APK / AAB — Play Store için

Senin için bir release keystore üretildi ve ayrıca sohbette dosya olarak gönderildi (`cebimde-ai-release.keystore`). **Bu dosyayı ve şifreleri güvenli bir yere yedekle — kaybedersen Play Store'da uygulamayı bir daha güncelleyemezsin.**

GitHub Actions'ın imzalı derleme yapabilmesi için repo ayarlarına şu 4 **secret**'ı eklemen gerekiyor (**Settings → Secrets and variables → Actions → New repository secret**):

| Secret adı | Değer |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | keystore dosyasının base64 hali (aşağıda) |
| `ANDROID_KEYSTORE_PASSWORD` | sohbette verilen şifre |
| `ANDROID_KEY_ALIAS` | `cebimdeai` |
| `ANDROID_KEY_PASSWORD` | sohbette verilen şifre (store şifresiyle aynı) |

`ANDROID_KEYSTORE_BASE64` değerini kendi bilgisayarında şu komutla üretebilirsin:

```bash
base64 -w0 cebimde-ai-release.keystore   # macOS'ta: base64 -i cebimde-ai-release.keystore
```

Bu 4 secret eklendikten sonra her workflow çalıştırmasında imzalı `app-release.apk` ve Play Store'a yüklenecek `app-release.aab` otomatik üretilip Actions → Artifacts altında `cebimde-ai-release-apk` / `cebimde-ai-release-aab` olarak görünür. Secret'lar eklenmeden önce workflow sadece imzasız debug APK üretir, hata vermez.

## Notlar ve bilinen kısıtlar

- Uygulama ikonu ve açılış ekranı `resources/icon.png` ve `resources/splash.png` dosyalarından üretilir (`capacitor-assets`).
- Model dosyaları ilk kurulumda internetten (HuggingFace) indirilir; sonrasında sohbetler ve çıkarım tamamen cihazda, internetsiz çalışır.
- WebLLM, WebGPU'ya dayanır. Android WebView'da WebGPU desteği cihaza ve Android/Chrome WebView sürümüne göre değişir; WebGPU olmayan eski cihazlarda model yüklenemeyebilir, bu durumda uygulama "kütüphane modu"na (çevrimdışı hazır yanıtlar) düşer. En güncel Android sürümü ve güncel bir WebView/Chrome ile test etmen önerilir.
- APK içinde yerel bir sunucu (`server.js`) çalışmaz; tüm işlev doğrudan WebView içinde (`local-engine.js`, `vendor/webllm.js`, `worker.js`) yürütülür.
- **Mikrofon:** Android sistem WebView'in tarayıcı tabanlı konuşma tanıması (`webkitSpeechRecognition`) genelde çalışmaz, mikrofon izni verilse bile. Bu yüzden APK içinde `@capacitor-community/speech-recognition` eklentisi kullanılır: telefonun kendi (cihaz üstü) konuşma tanıma servisiyle çalışır ve izni ilk mikrofon dokunuşunda kendisi ister. Tarayıcıda (APK dışında) açarsan eskisi gibi `webkitSpeechRecognition` kullanılmaya devam eder. Kullanıcı telefon ayarlarından izni reddederse, uygulama içinde **Ayarlar > Uygulamalar > Cebimde AI > İzinler** yolundan mikrofon izni elle açılabilir.
