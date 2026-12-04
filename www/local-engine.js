/* ============================================================
   Cebimde AI — yerel model motoru (WebLLM / WebGPU)
   - Model dosyaları HuggingFace'ten bir kez indirilir, tarayıcı
     Cache Storage'ında tutulur; sonrasında internet gerekmez.
   - WebLLM paketi vendor/webllm.js içinde yerel olarak durur.
   - Bu dosya hiçbir ağ isteği yapmaz; yalnızca gerektiğinde
     motoru yükler.
   ============================================================ */
(function () {
  "use strict";

  var MODELS = [
    {
      id: "SmolLM2-360M-Instruct-q4f32_1-MLC",
      name: "SmolLM2 360M",
      short: "SmolLM2 360M",
      emoji: "⚡",
      tag: "Ultra hafif",
      sizeMB: 198,
      vramMB: 580,
      note: "En hızlı seçenek. Basit sorular ve kısa kod için; Türkçesi sınırlı.",
    },
    {
      id: "Llama-3.2-1B-Instruct-q4f32_1-MLC",
      name: "Llama 3.2 1B",
      short: "Llama 3.2 1B",
      emoji: "🧠",
      tag: "Önerilen",
      sizeMB: 672,
      vramMB: 1129,
      note: "Dengeli hız ve kalite. Türkçe sohbet ve kod için iyi bir başlangıç.",
    },
    {
      id: "Qwen2-1.5B-Instruct-q4f32_1-MLC",
      name: "Qwen2 1.5B",
      short: "Qwen2 1.5B",
      emoji: "🌍",
      tag: "Türkçe + kod",
      sizeMB: 840,
      vramMB: 1889,
      note: "Daha iyi Türkçe ve kod üretimi; 1B modele göre biraz yavaş.",
    },
    {
      id: "Llama-3.2-3B-Instruct-q4f32_1-MLC",
      name: "Llama 3.2 3B",
      short: "Llama 3.2 3B",
      emoji: "🚀",
      tag: "Güçlü",
      sizeMB: 1733,
      vramMB: 2952,
      note: "Daha iyi akıl yürütme. 8 GB+ RAM ve uzun pil ömrü ister.",
    },
  ];

  var DEFAULT_MODEL = "Llama-3.2-1B-Instruct-q4f32_1-MLC";

  var libPromise = null;
  var engine = null;
  var loadedId = null;
  var chain = Promise.resolve();
  var mode = "auto"; /* auto | worker | main */

  function modelInfo(id) {
    for (var i = 0; i < MODELS.length; i++) {
      if (MODELS[i].id === id) return MODELS[i];
    }
    return null;
  }

  function loadLib() {
    if (!libPromise) {
      var url = new URL("vendor/webllm.js", document.baseURI).href;
      libPromise = import(url);
    }
    return libPromise;
  }

  function abortError() {
    try { return new DOMException("Yerel üretim durduruldu", "AbortError"); }
    catch { var e = new Error("Aborted"); e.name = "AbortError"; return e; }
  }

  function normalizeError(e) {
    if (e && e.code) return e;
    var msg = String((e && e.message) || e || "Bilinmeyen hata");
    var err = new Error(msg);
    if (/external instance|mapasync|gpubuffer|device (was |is )?lost|lost the device|destroyed device|invalid external/i.test(msg)) {
      /* WebGPU cihazı arka plana alınca / ekran kilitlenince vb. kayboldu.
         Motor artık kullanılamaz durumda; bir sonraki istekte sıfırdan
         kurulması gerekir. generate() bu kodu görünce motoru atar. */
      err.code = "CIHAZ_KAYBI";
    } else if (/webgpu|gpu adapter|requestadapter|navigator\.gpu|adapter/i.test(msg)) {
      err.code = "WEBGPU_YOK";
    } else if (/out of memory|oom|allocation|memory/i.test(msg)) {
      err.code = "BELLEK";
    } else if (/failed to fetch|networkerror|load failed|fetch|cors/i.test(msg)) {
      err.code = "INDIRME";
    } else if (/context|too long|exceed|length|token/i.test(msg)) {
      err.code = "BAGLAM";
    } else {
      err.code = "MODEL_HATA";
    }
    err.cause = e;
    return err;
  }

  async function checkSupport() {
    if (!("gpu" in navigator) || !navigator.gpu) {
      return { ok: false, reason: "no-api" };
    }
    try {
      /* requestAdapter bazı sürücülerde yanıt vermeyebilir; kontrolün
         sonsuza kadar beklemesini engelle. */
      var timer = null;
      var timeout = new Promise(function (_, reject) {
        timer = setTimeout(function () {
          reject(new Error("GPU adaptörü zaman aşımına uğradı"));
        }, 6000);
      });
      var adapter;
      try {
        adapter = await Promise.race([
          navigator.gpu.requestAdapter({ powerPreference: "high-performance" }),
          timeout,
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (!adapter) return { ok: false, reason: "no-adapter" };
      var features = [];
      try { features = Array.from(adapter.features || []); } catch { features = []; }
      return {
        ok: true,
        f16: features.indexOf("shader-f16") !== -1,
        features: features,
      };
    } catch (e) {
      return { ok: false, reason: "error", detail: String((e && e.message) || e) };
    }
  }

  async function countTokens(eng, text) {
    try {
      var arr = await eng.tokenize(String(text || ""));
      return (arr && arr.length) || 0;
    } catch {
      return Math.ceil(String(text || "").length / 3);
    }
  }

  async function trimToTokens(eng, text, maxTokens) {
    var s = String(text || "");
    var toks = await countTokens(eng, s);
    if (toks <= maxTokens) return s;
    var cut = Math.max(1, Math.floor(s.length * (maxTokens / Math.max(1, toks)) * 0.9));
    s = s.slice(0, cut) + "\n… (kısaltıldı)";
    toks = await countTokens(eng, s);
    var guard = 0;
    while (toks > maxTokens && cut > 120 && guard < 8) {
      cut = Math.floor(cut * 0.8);
      s = String(text || "").slice(0, cut) + "\n… (kısaltıldı)";
      toks = await countTokens(eng, s);
      guard++;
    }
    return s;
  }

  /* Bağlamı modele sığdır: sistem + en yeni mesajlar. */
  async function fitMessages(eng, messages, budget) {
    budget = Number(budget) || 3000; /* çıktıya da yer bırak */
    var sys = null;
    var rest = [];
    for (var i = 0; i < messages.length; i++) {
      if (i === 0 && messages[i].role === "system") sys = messages[i];
      else rest.push(messages[i]);
    }

    var out = [];
    var used = 0;
    if (sys) {
      var sysText = await trimToTokens(eng, sys.content, 850);
      out.push({ role: "system", content: sysText });
      used += await countTokens(eng, sysText);
    }

    var kept = [];
    for (var j = rest.length - 1; j >= 0; j--) {
      var m = rest[j];
      var content = String(m.content || "");
      var remaining = budget - used;
      if (remaining < 40) break;

      var toks = await countTokens(eng, content);
      if (toks > remaining) {
        if (kept.length > 0) break; /* en yeni mesaj değilse atla */
        content = await trimToTokens(eng, content, Math.max(80, remaining - 8));
        toks = await countTokens(eng, content);
      }
      kept.unshift({ role: m.role, content: content });
      used += toks;
      if (used >= budget) break;
    }
    return out.concat(kept);
  }

  function progressText(report) {
    var text = String((report && report.text) || "");
    text = text
      .replace(/^Fetching param cache[^:]*:\s*/i, "Model indiriliyor: ")
      .replace(/^Loading model from cache[^:]*:\s*/i, "Önbellekten yükleniyor: ")
      .replace(/^Loading model[^:]*:\s*/i, "Model yükleniyor: ")
      .replace(/^Finish loading[^:]*:\s*/i, "Hazırlanıyor: ")
      .replace(/^Generating[^:]*:\s*/i, "Yanıt üretiliyor: ")
      .replace(/^Loading GPU shader modules[^:]*:\s*/i, "GPU hazırlanıyor: ");
    return text.replace(/\s+/g, " ").trim();
  }

  async function ensureInner(modelId, onProgress) {
    if (!modelInfo(modelId)) {
      var e = new Error("Bilinmeyen model: " + modelId);
      e.code = "MODEL_YOK";
      throw e;
    }
    if (engine && loadedId === modelId) return engine;

    var webllm = await loadLib();

    if (engine) {
      try { await engine.unload(); } catch { /* yoksay */ }
      engine = null;
      loadedId = null;
    }

    var sawProgress = false;
    var config = {
      initProgressCallback: function (report) {
        sawProgress = true;
        if (!onProgress) return;
        onProgress({
          progress: Math.max(0, Math.min(1, Number(report && report.progress) || 0)),
          text: progressText(report),
          raw: report,
        });
      },
    };

    /* Önce Worker: arayüz donmaz. Worker'da WebGPU yoksa ana iş parçacığına düş. */
    if (mode !== "main" && typeof Worker !== "undefined") {
      var worker = null;
      try {
        worker = new Worker(new URL("worker.js", document.baseURI).href, { type: "module" });
        var wEngine = await webllm.CreateWebWorkerMLCEngine(worker, modelId, config);
        wEngine.__worker = worker;
        engine = wEngine;
        loadedId = modelId;
        mode = "worker";
        return engine;
      } catch (workerErr) {
        if (worker) { try { worker.terminate(); } catch { /* yoksay */ } }
        /* İndirme/yükleme başladıysa bu gerçek bir model hatasıdır; ikinci kez
           denemek indirmeyi ikiye katlar. Yalnızca işçi/WebGPU kurulum hatasında
           ana iş parçacığına düş. */
        if (sawProgress) throw normalizeError(workerErr);
        if (onProgress) {
          onProgress({ progress: 0, text: "Arka plan işçisi açılamadı, ana ekranda deneniyor…" });
        }
        mode = "main";
      }
    }

    try {
      engine = await webllm.CreateMLCEngine(modelId, config);
      loadedId = modelId;
      mode = "main";
      return engine;
    } catch (err) {
      engine = null;
      loadedId = null;
      throw normalizeError(err);
    }
  }

  /* Aynı anda iki model yüklenmesin: istekleri sıraya koy. */
  function ensure(modelId, onProgress) {
    var run = function () { return ensureInner(modelId, onProgress); };
    var p = chain.then(run, run);
    chain = p.catch(function () {});
    return p;
  }

  async function generate(modelId, messages, opts) {
    opts = opts || {};
    var eng = await ensure(modelId, opts.onProgress);
    if (opts.signal && opts.signal.aborted) throw abortError();

    var fitted = await fitMessages(eng, messages, opts.contextBudget);
    var aborted = false;
    var onAbort = function () {
      aborted = true;
      try { eng.interruptGenerate(); } catch { /* yoksay */ }
    };

    if (opts.signal) opts.signal.addEventListener("abort", onAbort, { once: true });

    try {
      var chunks = await eng.chat.completions.create({
        messages: fitted,
        stream: true,
        temperature: typeof opts.temperature === "number" ? opts.temperature : 0.55,
        top_p: 0.9,
        max_tokens: opts.maxTokens || 700,
      });

      var full = "";
      for await (var chunk of chunks) {
        if (aborted || (opts.signal && opts.signal.aborted)) throw abortError();
        var choice = chunk && chunk.choices && chunk.choices[0];
        var delta = (choice && choice.delta && choice.delta.content) || "";
        if (delta) {
          full += delta;
          if (opts.onDelta) opts.onDelta(delta);
        }
      }
      /* interruptGenerate akışı sessizce bitirebilir; bu durumda da durdurma
         isteğini onurlandır ki yarım yanıt "tamamlandı" sayılmasın. */
      if (aborted || (opts.signal && opts.signal.aborted)) throw abortError();
      return full;
    } catch (err) {
      if (aborted || (opts.signal && opts.signal.aborted)) throw abortError();
      var normalized = normalizeError(err);
      if (normalized.code === "CIHAZ_KAYBI") {
        /* Motor zombi durumda kaldı (GPU bağlamı koptu); bir sonraki
           ensure() çağrısının sıfırdan kurması için şimdi at. Böylece
           app.js'teki tek seferlik otomatik yeniden deneme gerçek,
           taze bir motorla çalışır. */
        try { await disposeEngine(); } catch { /* yoksay */ }
      }
      throw normalized;
    } finally {
      if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
    }
  }

  async function isCached(modelId) {
    try {
      var webllm = await loadLib();
      return !!(await webllm.hasModelInCache(modelId));
    } catch {
      return false;
    }
  }

  function disposeEngine() {
    if (!engine) return Promise.resolve();
    var old = engine;
    engine = null;
    loadedId = null;
    return Promise.resolve()
      .then(function () { return old.unload(); })
      .catch(function () {})
      .then(function () {
        if (old.__worker) { try { old.__worker.terminate(); } catch { /* yoksay */ } }
      });
  }

  async function remove(modelId) {
    if (engine && loadedId === modelId) await disposeEngine();
    var webllm = await loadLib();
    await webllm.deleteModelAllInfoInCache(modelId);
  }

  async function unload() {
    await disposeEngine();
  }

  window.KA_LOCAL = {
    MODELS: MODELS,
    DEFAULT_MODEL: DEFAULT_MODEL,
    modelInfo: modelInfo,
    checkSupport: checkSupport,
    ensure: ensure,
    generate: generate,
    isCached: isCached,
    remove: remove,
    unload: unload,
    isLoaded: function (id) { return !!engine && loadedId === id; },
  };
})();
