/* ============================================================
   Cebimde AI — Service Worker
   - Yalnızca uygu kabuğunu (shell) önbelleğe alır.
   - WebLLM'in model/config/wasm önbelleklerine DOKUNMAZ.
   - Güncellemede yalnızca kendi "cebimde-" önbelleklerini siler.
   ============================================================ */
const VERSION = "cebimde-shell-v1.0.0";
const CACHE = VERSION;
const PREFIX = "cebimde-";

const CORE = [
  "./",
  "index.html",
  "styles.css",
  "app.js",
  "local-engine.js",
  "library.js",
  "worker.js",
  "vendor/webllm.js",
  "manifest.webmanifest",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "icon-180.png",
  "favicon-32.png",
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.allSettled(
        CORE.map(function (url) {
          return cache.add(new Request(url, { cache: "reload" }));
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          /* Kendi eski sürümlerimizi sil; webllm/* ve başka uygulamaların
             önbelleklerini koru. */
          if (key.indexOf(PREFIX) === 0 && key !== CACHE) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

function isPrecached(url) {
  return CORE.some(function (p) {
    return url.pathname.endsWith("/" + p.replace(/^\.\//, "")) || url.pathname.endsWith("/");
  });
}

self.addEventListener("fetch", function (event) {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch { return; }

  /* Model dosyaları ve diğer çapraz kaynak istekler WebLLM'in kendi
     önbelleğine aittir; karışmayalım. */
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/api/") !== -1) return;

  /* Sayfa açılışı: önce ağ, çevrimdışıysa kabuk. */
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put("index.html", copy); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return caches.match("index.html").then(function (hit) {
          return hit || caches.match("./") || new Response(
            "<!doctype html><meta charset='utf-8'><title>Cebimde AI</title><p style='font-family:system-ui;padding:24px'>Uygulama kabuğu bulunamadı. İnternete bağlanıp sayfayı bir kez yenile.</p>",
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        });
      })
    );
    return;
  }

  /* Kabuk dosyaları: önce önbellek, arkada güncelle. */
  event.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) {
        fetch(req).then(function (res) {
          if (res && res.ok) caches.open(CACHE).then(function (c) { c.put(req, res.clone()); }).catch(function () {});
        }).catch(function () {});
        return hit;
      }
      return fetch(req).then(function (res) {
        if (res && res.ok && isPrecached(url)) {
          const copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      });
    })
  );
});
