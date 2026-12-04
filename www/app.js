/* ============================================================
   Cebimde AI — uygulama mantığı
   - Tamamen cihazda çalışan yerel model (WebLLM + WebGPU)
   - Model yokken / WebGPU yokken: 53 şablonlu kütüphane + kural
     tabanlı kod denetimi devreye girer, uygulama asla boş kalmaz.
   - Yazılı + sesli sohbet, çok dilli yanıt, oturumlar, PWA.
   ============================================================ */
(function () {
  "use strict";

  const LOCAL = window.KA_LOCAL;
  const FENCE = "```";

  const LS = {
    settings: "cai.settings.v1",
    sessions: "cai.sessions.v1",
    current: "cai.current.v1",
  };

  const DEFAULT_SETTINGS = {
    modelId: LOCAL ? LOCAL.DEFAULT_MODEL : "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    replyLang: "auto",
    sttLang: "tr-TR",
    tts: true,
    autoSpeak: true,
    autoSend: false,
    rate: 1,
    pitch: 1,
    voiceURI: "",
    theme: "dark",
    compact: false,
    systemExtra: "",
  };

  const LANG_NAMES = {
    tr: "Türkçe", en: "English", de: "Deutsch", fr: "Français", es: "Español",
    it: "Italiano", pt: "Português", ru: "Русский", ar: "العربية", zh: "中文",
    ja: "日本語", ko: "한국어", hi: "हिन्दी", nl: "Nederlands", pl: "Polski",
    uk: "Українська", el: "Ελληνικά", he: "עברית", th: "ไทย",
  };

  const TTS_LANG = {
    tr: "tr-TR", en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT",
    pt: "pt-BR", ru: "ru-RU", ar: "ar-SA", zh: "zh-CN", ja: "ja-JP", ko: "ko-KR",
    hi: "hi-IN", nl: "nl-NL", pl: "pl-PL", uk: "uk-UA", el: "el-GR", he: "he-IL", th: "th-TH",
  };

  const LANG_NOTES = {
    de: "Hinweis: Das lokale Modell antwortet am besten auf Türkisch/Englisch. Für längere deutsche Antworten ein größeres Modell wählen.",
    fr: "Remarque : le modèle local répond mieux en turc/anglais. Choisissez un modèle plus grand pour des réponses françaises plus complètes.",
    es: "Nota: el modelo local responde mejor en turco/inglés. Elige un modelo más grande para respuestas más completas en español.",
    it: "Nota: il modello locale risponde meglio in turco/inglese. Scegli un modello più grande per risposte italiane più complete.",
    pt: "Nota: o modelo local responde melhor em turco/inglês. Escolha um modelo maior para respostas mais completas em português.",
    ru: "Примечание: локальная модель лучше отвечает на турецком/английском. Выберите модель крупнее для полных ответов на русском.",
    ar: "ملاحظة: النموذج المحلي يجيب بشكل أفضل بالتركية/الإنجليزية. اختر نموذجًا أكبر للحصول على إجابات عربية أكمل.",
    zh: "提示：本地模型最擅长土耳其语/英语。想要更完整的中文回答，请选择更大的模型。",
    ja: "ヒント：ローカルモデルはトルコ語/英語が最も得意です。日本語の回答を充実させるには大きめのモデルを選んでください。",
    ko: "안내: 로컬 모델은 터키어/영어에 가장 강합니다. 한국어 답변을 더 완성하려면 더 큰 모델을 선택하세요.",
    hi: "नोट: लोकल मॉडल तुर्की/अंग्रेज़ी में सबसे अच्छा है। पूरे हिंदी उत्तर के लिए बड़ा मॉडल चुनें।",
  };

  const SUGGESTION_MODES = { chat: "chat", code: "code", review: "review" };

  /* ------------------------------------------------------------
     Yardımcılar
     ------------------------------------------------------------ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/`/g, "&#096;"); }

  let toastTimer = null;
  function toast(msg, isErr) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("err", !!isErr);
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch { return false; }
    }
  }

  const debounce = (fn, ms) => {
    let t = null;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  };

  function formatDate(ts) {
    try {
      return new Date(ts).toLocaleString("tr-TR", {
        day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
      });
    } catch { return ""; }
  }

  function modelInfo(id) {
    return (LOCAL && LOCAL.modelInfo(id)) || null;
  }
  function modelShort(id) {
    const m = modelInfo(id);
    return m ? m.short : "Yerel model";
  }

  /* ------------------------------------------------------------
     Durum
     ------------------------------------------------------------ */
  let settings = loadSettings();
  let sessions = loadSessions();
  let currentId = null;
  try { currentId = localStorage.getItem(LS.current) || null; } catch { /* yoksay */ }
  let mode = "chat";
  let busy = false;
  let abortCtrl = null;
  let stopRequested = false;
  let voices = [];
  let libCat = "all";
  let libQuery = "";
  let speaking = false;

  let support = { ok: false, reason: "unknown", checked: false };
  let cachedModels = {};
  let modelState = "unknown"; /* unknown | unsupported | missing | cached | downloading | ready | error */
  let preparing = false;
  let pendingModel = settings.modelId;
  let downloadProgress = 0;
  let supportPromise = null;

  const messagesEl = $("#messages");
  const promptEl = $("#prompt");
  const chatEl = $("#chat");
  const welcomeEl = $("#welcome");

  /* ------------------------------------------------------------
     Ayarlar
     ------------------------------------------------------------ */
  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS.settings) || "{}");
      const merged = Object.assign({}, DEFAULT_SETTINGS, raw);
      if (!LANG_NAMES[merged.replyLang] && merged.replyLang !== "auto") merged.replyLang = "auto";
      if (!modelInfo(merged.modelId)) merged.modelId = DEFAULT_SETTINGS.modelId;
      return merged;
    } catch {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function persistSettings() {
    try { localStorage.setItem(LS.settings, JSON.stringify(settings)); } catch { /* dolu */ }
  }

  function applyTheme() {
    document.documentElement.dataset.theme = settings.theme === "light" ? "light" : "dark";
    document.body.classList.toggle("compact", !!settings.compact);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", settings.theme === "light" ? "#f3f5fc" : "#080b18");
  }

  function updateStatus(text, cls) {
    const pill = $("#modelBtn");
    const label = $("#statusText");
    if (!pill || !label) return;
    pill.className = "status-pill model-pill" + (cls ? " " + cls : "");
    label.textContent = text;
    pill.title = text + " — dokunup modeli yönet";
  }

  function refreshStatus() {
    if (preparing) return updateStatus("Model %" + Math.round(downloadProgress * 100), "busy");
    if (busy) return updateStatus("Yanıtlıyor…", "busy");
    if (!support.checked) return updateStatus("Donanım kontrol…", "");
    if (!support.ok) return updateStatus("Kütüphane modu", "warn");
    if (LOCAL && LOCAL.isLoaded(settings.modelId)) return updateStatus("Model hazır", "ok");
    if (cachedModels[settings.modelId]) return updateStatus("Model hazır", "ok");
    updateStatus("Model kur", "warn");
  }

  /* ------------------------------------------------------------
     Yerel model durumu
     ------------------------------------------------------------ */
  function isCached(id) { return !!cachedModels[id]; }
  function isModelUsable() {
    return !!(support.ok && LOCAL && (LOCAL.isLoaded(settings.modelId) || isCached(settings.modelId)));
  }

  async function checkSupportOnce() {
    if (support.checked) return support;
    if (supportPromise) return supportPromise;
    supportPromise = (async function () {
      if (!LOCAL) {
        support = { ok: false, reason: "no-engine", checked: true };
        return support;
      }
      try {
        const res = await LOCAL.checkSupport();
        support = Object.assign({ checked: true }, res);
      } catch (e) {
        support = { ok: false, reason: "error", detail: String((e && e.message) || e), checked: true };
      }
      return support;
    })();
    try { return await supportPromise; } finally { supportPromise = null; }
  }

  let cachePromise = null;
  async function refreshCacheMap() {
    if (!support.ok || !LOCAL) return;
    if (cachePromise) return cachePromise;
    cachePromise = (async function () {
      const results = await Promise.allSettled(
        LOCAL.MODELS.map(function (m) { return LOCAL.isCached(m.id); })
      );
      LOCAL.MODELS.forEach(function (m, i) {
        cachedModels[m.id] = results[i].status === "fulfilled" ? !!results[i].value : false;
      });
    })();
    try { await cachePromise; } finally { cachePromise = null; }
  }

  async function refreshModelState() {
    await checkSupportOnce();
    if (support.ok) await refreshCacheMap();
    if (!support.ok) modelState = "unsupported";
    else if (preparing) modelState = "downloading";
    else if (LOCAL.isLoaded(settings.modelId)) modelState = "ready";
    else if (cachedModels[settings.modelId]) modelState = "cached";
    else modelState = "missing";
    renderModelUI();
  }

  function gpuStatusHtml() {
    if (!support.checked) return { cls: "", text: "Donanım kontrol ediliyor…" };
    if (support.ok) {
      const f16 = support.f16 ? " · shader-f16 var" : " · shader-f16 yok";
      return { cls: "ok", text: "✅ WebGPU hazır" + f16 + " · Model doğrudan bu cihazda çalışacak." };
    }
    if (support.reason === "no-api") {
      return {
        cls: "err",
        text: "❌ Bu tarayıcı WebGPU'yu desteklemiyor. Chrome/Edge 121+ (Android) veya Safari 18+ dene. Kütüphane modu çalışmaya devam eder.",
      };
    }
    if (support.reason === "no-adapter") {
      return {
        cls: "warn",
        text: "⚠️ WebGPU var ama GPU bağdaştırıcısı alınamadı. Donanım hızlandırmayı açıp tarayıcıyı yeniden başlat. Kütüphane modu kullanılabilir.",
      };
    }
    if (support.reason === "no-engine") {
      return { cls: "err", text: "❌ Yerel motor yüklenemedi. Dosyaların eksiksiz olduğundan emin ol." };
    }
    return { cls: "err", text: "❌ WebGPU başlatılamadı: " + escapeHtml(support.detail || "bilinmeyen hata") + ". Kütüphane modu çalışmaya devam eder." };
  }

  function renderModelOptions() {
    const wrap = $("#modelOptions");
    if (!wrap || !LOCAL) return;
    wrap.innerHTML = LOCAL.MODELS.map(function (m) {
      const selected = (pendingModel || settings.modelId) === m.id;
      const cached = !!cachedModels[m.id];
      const rec = m.tag === "Önerilen" ? '<span class="tag">ÖNERİLEN</span>' : "";
      const cacheTag = cached ? '<span class="tag cached">İNDİRİLDİ</span>' : "";
      return (
        '<label class="model-opt' + (selected ? " selected" : "") + '">' +
        '<input type="radio" name="localModel" value="' + escapeAttr(m.id) + '"' + (selected ? " checked" : "") + (preparing ? " disabled" : "") + ' />' +
        '<span class="mo-emoji" aria-hidden="true">' + m.emoji + "</span>" +
        '<span class="mo-body">' +
        "<strong>" + escapeHtml(m.name) + rec + cacheTag + "</strong>" +
        '<small>' + escapeHtml(m.note) + "</small>" +
        '<span class="mo-meta">İndirme ~' + m.sizeMB + " MB · RAM ~" + Math.round(m.vramMB / 1024 * 10) / 10 + " GB</span>" +
        "</span></label>"
      );
    }).join("");
  }

  function renderModelActions() {
    const btn = $("#downloadBtn");
    const del = $("#deleteModelBtn");
    if (!btn || !del) return;
    const id = pendingModel || settings.modelId;
    const cached = isCached(id);
    const loaded = LOCAL && LOCAL.isLoaded(id);

    btn.disabled = preparing || !support.ok;
    if (preparing) btn.textContent = "⏳ Hazırlanıyor… %" + Math.round(downloadProgress * 100);
    else if (loaded) btn.textContent = "✅ Kullanılıyor";
    else if (cached) btn.textContent = "⚡ Modeli başlat";
    else if (!support.ok && support.checked) btn.textContent = "WebGPU gerekli";
    else btn.textContent = "⬇️ İndir ve hazırla";

    del.classList.toggle("hidden", !(cached || loaded));
    del.disabled = preparing;
  }

  function renderGpuStatus() {
    const el = $("#gpuStatus");
    if (!el) return;
    const s = gpuStatusHtml();
    el.className = "status-card" + (s.cls ? " " + s.cls : "");
    el.innerHTML = s.text;
  }

  function renderWelcomeModel() {
    const card = $("#welcomeModel");
    const icon = $("#wmIcon");
    const title = $("#wmTitle");
    const text = $("#wmText");
    const btn = $("#wmBtn");
    if (!card) return;
    card.classList.remove("ready", "warn");

    if (preparing) {
      icon.textContent = "⏳";
      title.textContent = "Model indiriliyor — %" + Math.round(downloadProgress * 100);
      text.textContent = "İndirme bitince ilk yanıt cihazında üretilecek. Bu sırada kütüphane modunu kullanabilirsin.";
      btn.textContent = "İlerlemeyi gör";
    } else if (!support.checked) {
      icon.textContent = "🔎";
      title.textContent = "Donanım kontrol ediliyor…";
      text.textContent = "WebGPU desteği ve model durumu denetleniyor.";
      btn.textContent = "Model yöneticisi";
    } else if (!support.ok) {
      card.classList.add("warn");
      icon.textContent = "📚";
      title.textContent = "Kütüphane modu etkin";
      text.textContent = "Bu tarayıcıda WebGPU yok. 53 hazır şablon ve kural tabanlı kod denetimi çalışmaya devam eder.";
      btn.textContent = "Neden?";
    } else if (isCached(settings.modelId) || (LOCAL && LOCAL.isLoaded(settings.modelId))) {
      card.classList.add("ready");
      icon.textContent = "✅";
      title.textContent = "Yerel model hazır";
      text.textContent = modelShort(settings.modelId) + " cihazında. İnternet olmadan kod yaz, soru sor, kodunu denetle.";
      btn.textContent = "Modeli yönet";
    } else {
      card.classList.add("warn");
      icon.textContent = "🧠";
      title.textContent = "Yerel model kurulmadı";
      text.textContent = "Şimdilik kütüphane modu hazır. Modeli bir kez indirince gerçek yapay zekâ cihazında çalışır.";
      btn.textContent = "Modeli indir";
    }
  }

  function renderSettingsModelInfo() {
    const el = $("#settingsModelInfo");
    if (!el) return;
    const id = settings.modelId;
    const m = modelInfo(id);
    let state = "İndirilmedi";
    if (!support.ok && support.checked) state = "WebGPU yok — kütüphane modu";
    else if (preparing) state = "İndiriliyor… %" + Math.round(downloadProgress * 100);
    else if (LOCAL && LOCAL.isLoaded(id)) state = "Yüklü ve kullanımda";
    else if (isCached(id)) state = "İndirildi, ilk mesajda yüklenecek";
    el.innerHTML =
      "<strong>" + escapeHtml(m ? m.name : id) + "</strong><br />" +
      escapeHtml(state) +
      (m ? ' · ~' + m.sizeMB + " MB indirme · ~" + Math.round(m.vramMB / 1024 * 10) / 10 + " GB RAM" : "");
  }

  function renderModelUI() {
    renderWelcomeModel();
    renderGpuStatus();
    renderModelOptions();
    renderModelActions();
    renderSettingsModelInfo();
    updateInstallBanner();
    refreshStatus();
  }

  async function updateStorageInfo() {
    const el = $("#storageInfo");
    if (!el) return;
    if (!navigator.storage || !navigator.storage.estimate) {
      el.textContent = "Tarayıcı depolama bilgisini paylaşmıyor.";
      return;
    }
    try {
      const est = await navigator.storage.estimate();
      const used = est.usage ? (est.usage / 1048576).toFixed(0) : "?";
      const quota = est.quota ? (est.quota / 1073741824).toFixed(1) : "?";
      let persisted = "";
      try {
        if (navigator.storage.persisted && await navigator.storage.persisted()) persisted = " · kalıcı depolama açık";
      } catch { /* yoksay */ }
      el.textContent = "Cihaz deposu: ~" + used + " MB kullanılıyor / ~" + quota + " GB kullanılabilir" + persisted + ".";
    } catch {
      el.textContent = "";
    }
  }

  function openModelModal() {
    pendingModel = settings.modelId;
    renderModelUI();
    const modal = $("#modelModal");
    if (modal) {
      modal.classList.add("open");
      modal.setAttribute("aria-hidden", "false");
    }
    closeDrawer();
    updateStorageInfo();
    if (!support.checked) {
      checkSupportOnce().then(function () { return refreshModelState(); });
    }
  }

  function closeModelModal() {
    const modal = $("#modelModal");
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }

  function showModelError(msg) {
    const el = $("#modelError");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    el.classList.remove("hidden");
    el.textContent = msg;
  }

  function modelErrorText(err) {
    const code = err && err.code;
    if ((err && err.message) === "EMPTY") {
      return "Model boş yanıt döndürdü. Aynı soruyu yeniden gönder; sürerse daha küçük bir model seç.";
    }
    if (code === "CIHAZ_KAYBI") {
      return "Telefonun GPU bağlantısı kesildi (uygulama arka plana alındığında bazı cihazlarda olur). Model yeniden başlatılıp tekrar denendi.";
    }
    if (code === "WEBGPU_YOK") {
      return "WebGPU başlatılamadı. Chrome/Edge 121+ veya Safari 18+ kullan; donanım hızlandırma açık olsun. Kütüphane modu çalışmaya devam ediyor.";
    }
    if (code === "BELLEK") {
      return "Cihaz belleği yetmedi. Daha küçük bir model (SmolLM2 360M) seç veya diğer uygulamaları kapat.";
    }
    if (code === "INDIRME") {
      return "Model indirilemedi. İnternet bağlantısını kontrol edip tekrar dene. İndirilen kısım önbellekte kalır.";
    }
    if (code === "BAGLAM") {
      return "Metin modelin bağlam penceresine sığmadı. Kodu veya sohbeti kısaltıp tekrar dene.";
    }
    if (code === "MODEL_YOK") return "Seçili model tanınmadı. Listeden bir model seç.";
    const m = String((err && err.message) || err || "Bilinmeyen hata").replace(/\s+/g, " ").slice(0, 240);
    return "Yerel model hatası: " + m;
  }

  function setDownloadUI(p) {
    const pct = Math.round((p || 0) * 100);
    const wrap = $("#dlProgressWrap");
    if (wrap) wrap.classList.remove("hidden");
    const bar = $("#dlBar");
    const label = $("#dlPct");
    if (bar) bar.style.width = pct + "%";
    if (label) label.textContent = "%" + pct;

    const loadText = $("#loadText");
    const loadPct = $("#loadPct");
    const loadBar = $("#loadBar");
    if (loadText) loadText.textContent = "Yerel model hazırlanıyor… ilk seferde model indirilir.";
    if (loadPct) loadPct.textContent = "%" + pct;
    if (loadBar) loadBar.style.width = pct + "%";

    refreshStatus();
    const btn = $("#downloadBtn");
    if (btn && preparing) btn.textContent = "⏳ Hazırlanıyor… %" + pct;
    renderWelcomeModel();
  }

  function showLoadBanner(show) {
    const el = $("#loadBanner");
    if (el) el.classList.toggle("hidden", !show);
    if (!show) {
      const bar = $("#loadBar");
      if (bar) bar.style.width = "0%";
    }
  }

  async function startModel() {
    if (preparing || !LOCAL) return;
    if (busy) {
      toast("Önce süren yanıtı durdur, sonra modeli değiştir.", true);
      return;
    }
    const id = pendingModel || settings.modelId;

    if (!support.ok) {
      toast(support.checked
        ? "Bu tarayıcıda WebGPU yok; kütüphane modu kullanılıyor."
        : "Donanım kontrolü sürüyor, bir saniye sonra dene.", true);
      return;
    }
    if (LOCAL.isLoaded(id)) {
      settings.modelId = id;
      persistSettings();
      toast("Bu model zaten kullanımda ✓");
      return;
    }

    const wasCached = isCached(id);
    preparing = true;
    downloadProgress = 0;
    modelState = "downloading";
    showModelError("");
    renderModelUI();
    showLoadBanner(true);
    setDownloadUI(0);

    const progressHandler = function (p) {
      downloadProgress = clamp(Number(p && p.progress) || 0, 0, 1);
      setDownloadUI(downloadProgress);
      const dl = $("#dlStatus");
      if (dl) {
        const text = String((p && p.text) || "Model hazırlanıyor…");
        dl.textContent = text.length > 90 ? text.slice(0, 90) + "…" : text;
      }
    };

    try {
      await LOCAL.ensure(id, progressHandler);
      cachedModels[id] = true;
      settings.modelId = id;
      persistSettings();
      modelState = "ready";
      downloadProgress = 1;
      setDownloadUI(1);
      if (navigator.storage && navigator.storage.persist) {
        try { await navigator.storage.persist(); } catch { /* yoksay */ }
      }
      renderWelcomeModel();
      refreshStatus();
      toast(wasCached ? "Model yüklendi — artık çevrimdışı çalışıyor ✓" : "Model indirildi ve hazır — artık çevrimdışı ✓");
      showModelError("");
      updateStorageInfo();
      setTimeout(function () { if (!preparing) showLoadBanner(false); }, 1400);
    } catch (err) {
      modelState = "error";
      const msg = modelErrorText(err);
      showModelError(msg);
      toast(msg, true);
      showLoadBanner(false);
    } finally {
      preparing = false;
      downloadProgress = 0;
      renderModelUI();
      const wrap = $("#dlProgressWrap");
      if (modelState !== "ready" && wrap) wrap.classList.add("hidden");
    }
  }

  async function deleteSelectedModel() {
    if (preparing || !LOCAL) return;
    if (busy) {
      toast("Önce süren yanıtı durdur, sonra modeli sil.", true);
      return;
    }
    const id = pendingModel || settings.modelId;
    if (!isCached(id) && !LOCAL.isLoaded(id)) return;
    if (!confirm("“" + modelShort(id) + "” model dosyaları cihazdan silinsin mi?\n\nSilmek, indirilen modelin tamamının kaldırılması demektir. Tekrar kullanmak için yeniden indirmen gerekir. Sohbetlerin silinmez.")) return;

    const btn = $("#deleteModelBtn");
    if (btn) btn.disabled = true;
    try {
      await LOCAL.remove(id);
      cachedModels[id] = false;
      if (settings.modelId === id) {
        modelState = support.ok ? "missing" : "unsupported";
      }
      toast("Model silindi. Yer açıldı.");
      updateStorageInfo();
    } catch (e) {
      toast("Model silinemedi: " + String((e && e.message) || e).slice(0, 120), true);
    } finally {
      if (btn) btn.disabled = false;
      renderModelUI();
    }
  }

  /* ------------------------------------------------------------
     Oturumlar
     ------------------------------------------------------------ */
  function loadSessions() {
    try {
      const arr = JSON.parse(localStorage.getItem(LS.sessions) || "[]");
      if (!Array.isArray(arr)) return [];
      return arr
        .filter((s) => s && s.id && Array.isArray(s.messages))
        .map((s) => {
          s.messages = s.messages
            .filter((m) => m && m.role && !(m.pending && !m.content))
            .map((m) => {
              /* Sayfa akış sırasında kapandıysa yarım yanıtı normal mesaja çevir. */
              if (m.pending) m.pending = false;
              return m;
            });
          return s;
        })
        .filter((s) => s.messages.length > 0);
    } catch { return []; }
  }

  function persistSessions() {
    function pack(list, maxMessages, maxChars) {
      return list.map(function (s) {
        return {
          id: s.id,
          title: s.title,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          messages: s.messages.slice(-maxMessages).map(function (m) {
            var copy = {
              id: m.id,
              role: m.role,
              content: m.content,
              meta: m.meta,
              at: m.at,
              pending: m.pending,
            };
            if (copy.content && copy.content.length > maxChars) {
              copy.content = copy.content.slice(0, maxChars) + "\n… (kayıt için kısaltıldı)";
            }
            return copy;
          }),
        };
      });
    }

    try {
      localStorage.setItem(LS.sessions, JSON.stringify(pack(sessions.slice(-40), 160, 12000)));
    } catch {
      try {
        /* Depo dolduysa daha az sohbet ve daha kısa mesajla sakla. */
        var small = pack(sessions.slice(-10), 60, 6000);
        localStorage.setItem(LS.sessions, JSON.stringify(small));
        sessions = small;
      } catch { /* yoksay */ }
    }
  }

  function currentSession() {
    if (!currentId) return null;
    return sessions.find((s) => s.id === currentId) || null;
  }

  function ensureSession() {
    let s = currentSession();
    if (s) return s;
    s = {
      id: uid(),
      title: "Yeni sohbet",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    sessions.push(s);
    currentId = s.id;
    try { localStorage.setItem(LS.current, currentId); } catch { /* yoksay */ }
    renderSessions();
    return s;
  }

  function saveCurrent() {
    const s = currentSession();
    if (!s) return;
    s.updatedAt = Date.now();
    persistSessions();
  }

  function titleFrom(text) {
    const clean = String(text).replace(/\s+/g, " ").trim();
    return clean.length > 48 ? clean.slice(0, 48) + "…" : clean || "Yeni sohbet";
  }

  function newChat() {
    if (busy && abortCtrl) { stopRequested = true; abortCtrl.abort(); }
    currentId = null;
    try { localStorage.removeItem(LS.current); } catch { /* yoksay */ }
    messagesEl.innerHTML = "";
    showWelcome(true);
    renderSessions();
    speechStop();
    closeDrawer();
    if (promptEl) promptEl.focus();
  }

  function loadSession(id) {
    const s = sessions.find((x) => x.id === id);
    if (!s) return;
    currentId = id;
    try { localStorage.setItem(LS.current, currentId); } catch { /* yoksay */ }
    renderMessages();
    renderSessions();
    closeDrawer();
    speechStop();
  }

  function deleteSession(id) {
    sessions = sessions.filter((s) => s.id !== id);
    persistSessions();
    if (currentId === id) {
      currentId = null;
      try { localStorage.removeItem(LS.current); } catch { /* yoksay */ }
      messagesEl.innerHTML = "";
      showWelcome(true);
    }
    renderSessions();
  }

  /* ------------------------------------------------------------
     Markdown
     ------------------------------------------------------------ */
  function highlight(code, lang) {
    if (!code) return "";
    if (String(lang).toLowerCase() === "text") return escapeHtml(code);

    const re = new RegExp(
      [
        "(\\/\\/[^\\n]*|#[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)",
        "(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|`(?:\\\\.|[^`\\\\])*`)",
        "\\b(\\d+(?:\\.\\d+)?)\\b",
        "\\b(if|else|elif|for|while|return|function|def|class|import|from|using|namespace|public|private|protected|internal|static|void|int|float|double|string|bool|boolean|var|let|const|async|await|try|catch|finally|throw|new|this|self|super|extends|implements|interface|struct|enum|switch|case|break|continue|true|false|null|None|True|False|and|or|not|in|is|with|as|yield|lambda|package|end|func|match|when|SELECT|FROM|WHERE|JOIN|GROUP|ORDER|BY|INSERT|UPDATE|DELETE|CREATE|TABLE|CONSTRAINT|NOT|NULL|PRIMARY|KEY|FOREIGN|REFERENCES|INDEX)\\b",
      ].join("|"),
      "g"
    );

    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(code)) !== null) {
      if (m.index > last) out += escapeHtml(code.slice(last, m.index));
      const cls = m[1] ? "c" : m[2] ? "s" : m[3] ? "n" : "k";
      out += '<span class="tok-' + cls + '">' + escapeHtml(m[0]) + "</span>";
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    out += escapeHtml(code.slice(last));
    return out;
  }

  function codeBlockHtml(block) {
    const lang = (block.lang || "kod").toLowerCase();
    return (
      '<div class="code-block"><div class="code-head">' +
      '<span class="lang">' + escapeHtml(lang) + "</span>" +
      '<button class="copy-code" type="button">Kopyala</button>' +
      "</div><pre><code>" + highlight(block.code, lang) + "</code></pre></div>"
    );
  }

  function inlineMd(s) {
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    return s;
  }

  function splitTableRow(line) {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
    return s.split("|").map((c) => c.trim());
  }

  function renderMarkdown(src) {
    if (!src) return "";
    const blocks = [];
    const inlines = [];

    let text = String(src).replace(/```([\w+#.\-]*)[ \t]*\r?\n([\s\S]*?)```/g,
      function (m, lang, code) {
        const i = blocks.length;
        blocks.push({ lang: lang || "", code: code.replace(/\n+$/, "") });
        return "\u0000B" + i + "\u0000";
      });

    text = text.replace(/`([^`\n]+)`/g, function (m, code) {
      const i = inlines.length;
      inlines.push(code);
      return "\u0000I" + i + "\u0000";
    });

    text = escapeHtml(text);
    const lines = text.split(/\r?\n/);
    const out = [];
    let i = 0;

    const isBlockStart = (ln) => {
      const t = ln.trim();
      return (
        /^#{1,6}\s+/.test(ln) ||
        /^>/.test(t) ||
        /^([-*+]|\d+\.)\s+/.test(t) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(t) ||
        /^\u0000B\d+\u0000$/.test(t)
      );
    };

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      if (/^\u0000B\d+\u0000$/.test(line.trim())) { out.push(line.trim()); i++; continue; }

      let m = line.match(/^\s*(#{1,6})\s+(.*)$/);
      if (m) {
        const lv = Math.min(6, m[1].length);
        out.push("<h" + lv + ">" + inlineMd(m[2]) + "</h" + lv + ">");
        i++; continue;
      }

      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push("<hr>"); i++; continue; }

      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        out.push("<blockquote>" + inlineMd(buf.join(" ")) + "</blockquote>");
        continue;
      }

      if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
        const ordered = /^\s*\d+\./.test(line);
        const items = [];
        while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
          items.push("<li>" + inlineMd(lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, "")) + "</li>");
          i++;
        }
        out.push(ordered ? "<ol>" + items.join("") + "</ol>" : "<ul>" + items.join("") + "</ul>");
        continue;
      }

      if (line.includes("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?/.test(lines[i + 1])) {
        const head = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        out.push(
          "<table><thead><tr>" +
          head.map((h) => "<th>" + inlineMd(h) + "</th>").join("") +
          "</tr></thead><tbody>" +
          rows.map((r) => "<tr>" + r.map((c) => "<td>" + inlineMd(c) + "</td>").join("") + "</tr>").join("") +
          "</tbody></table>"
        );
        continue;
      }

      const para = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
        para.push(lines[i]);
        i++;
      }
      out.push("<p>" + inlineMd(para.join(" ")) + "</p>");
    }

    let html = out.join("\n");
    html = html.replace(/\u0000B(\d+)\u0000/g, function (m, n) {
      return codeBlockHtml(blocks[Number(n)] || { code: "" });
    });
    html = html.replace(/\u0000I(\d+)\u0000/g, function (m, n) {
      return "<code>" + escapeHtml(inlines[Number(n)] || "") + "</code>";
    });
    return html;
  }

  /* ------------------------------------------------------------
     Dil algılama
     ------------------------------------------------------------ */
  const LATIN_WORDS = {
    tr: ["bir", "ve", "bu", "için", "ile", "nasıl", "neden", "niye", "çok", "ama", "veya", "kod", "yaz", "oyun", "hata", "nerede", "olarak", "ben", "sen", "bana", "lütfen", "merhaba", "selam", "selamlar", "günaydın", "akşamlar", "teşekkür", "teşekkürler", "sağol", "nasılsın", "naber", "değil", "var", "yok", "daha", "şu", "şey", "yap", "yapmak", "olsun", "isterim", "kullan", "göster", "denetle", "incele", "açıkla", "anlat", "düzelt", "çalışmıyor", "yardım", "örnek", "fonksiyon", "değişken", "sınıf", "dosya", "proje", "uygulama", "tamam", "evet", "hayır"],
    en: ["the", "and", "this", "that", "for", "with", "how", "why", "what", "code", "write", "game", "error", "where", "please", "hello", "hi", "hey", "thanks", "thank", "not", "have", "want", "make", "use", "show", "fix", "need", "review", "explain", "help", "example", "function", "variable", "class", "file", "project", "app", "okay"],
    de: ["und", "der", "die", "das", "für", "mit", "wie", "warum", "was", "code", "schreiben", "spiel", "fehler", "bitte", "hallo", "danke", "nicht", "haben", "will", "machen", "prüfen", "erklären"],
    fr: ["et", "le", "la", "les", "pour", "avec", "comment", "pourquoi", "quoi", "code", "écrire", "jeu", "erreur", "bonjour", "merci", "pas", "avoir", "vouloir", "faire", "vérifier", "expliquer"],
    es: ["y", "el", "la", "los", "para", "con", "cómo", "por", "qué", "código", "escribir", "juego", "error", "hola", "gracias", "no", "tener", "querer", "hacer", "revisar", "explicar"],
    it: ["e", "il", "la", "per", "con", "come", "perché", "cosa", "codice", "scrivere", "gioco", "errore", "ciao", "grazie", "non", "avere", "volere", "fare", "controllare", "spiegare"],
    pt: ["e", "o", "a", "para", "com", "como", "por", "que", "código", "escrever", "jogo", "erro", "olá", "obrigado", "não", "ter", "querer", "fazer", "revisar", "explicar"],
  };

  function detectLang(text) {
    const t = String(text || "");
    if (!t.trim()) return "tr";

    const scripts = [
      ["ru", (t.match(/[\u0400-\u04FF]/g) || []).length],
      ["ar", (t.match(/[\u0600-\u06FF]/g) || []).length],
      ["he", (t.match(/[\u0590-\u05FF]/g) || []).length],
      ["el", (t.match(/[\u0370-\u03FF]/g) || []).length],
      ["th", (t.match(/[\u0E00-\u0E7F]/g) || []).length],
      ["hi", (t.match(/[\u0900-\u097F]/g) || []).length],
      ["ko", (t.match(/[\uAC00-\uD7AF]/g) || []).length],
      ["ja", (t.match(/[\u3040-\u30FF]/g) || []).length],
      ["zh", (t.match(/[\u4E00-\u9FFF]/g) || []).length],
    ];
    scripts.sort((a, b) => b[1] - a[1]);
    if (scripts[0][1] >= 2) return scripts[0][0];

    const lower = t.toLowerCase();
    const words = lower.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    let best = "tr";
    let bestScore = 0;
    Object.keys(LATIN_WORDS).forEach((lang) => {
      let score = 0;
      const list = LATIN_WORDS[lang];
      words.forEach((w) => { if (list.indexOf(w) !== -1) score += 1; });
      if (score > bestScore) { bestScore = score; best = lang; }
    });
    if (bestScore >= 1) return best;

    const trChars = (lower.match(/[ğış]/g) || []).length;
    if (trChars >= 1) return "tr";
    /* Belirsiz kısa mesajlarda varsayılan dil Türkçe. */
    return "tr";
  }

  function resolveLang(text) {
    if (settings.replyLang && settings.replyLang !== "auto") return settings.replyLang;
    return detectLang(text);
  }

  function langTitle(code) { return LANG_NAMES[code] || code || "Türkçe"; }

  /* ------------------------------------------------------------
     Kütüphane
     ------------------------------------------------------------ */
  const LIB = (window.KA_LIBRARY && Array.isArray(window.KA_LIBRARY.entries))
    ? window.KA_LIBRARY
    : { entries: [], categories: [{ id: "all", label: "Tümü", icon: "✨" }] };

  function libEntry(id) { return LIB.entries.find((e) => e.id === id) || null; }

  function searchLibrary(text, limit) {
    const t = String(text || "").toLocaleLowerCase("tr");
    if (!t.trim()) return [];
    const tokens = t.split(/[^\p{L}\p{N}+#.]+/u).filter((w) => w.length > 2);

    const scored = LIB.entries.map((entry) => {
      let score = 0;
      const hay = (entry.title + " " + entry.desc + " " + entry.tags.join(" ")).toLocaleLowerCase("tr");
      entry.tags.forEach((tag) => {
        if (t.indexOf(tag) !== -1) score += tag.length > 4 ? 3 : 2;
      });
      tokens.forEach((tok) => {
        if (hay.indexOf(tok) !== -1) score += 1;
      });
      return { entry: entry, score: score };
    }).filter((x) => x.score > 0);

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit || 3).map((x) => x.entry);
  }

  function detectTech(text) {
    const t = String(text || "");
    const list = [
      ["unity", /unity|monobehaviour|rigidbody|gameobject|c#|csharp/i],
      ["godot", /godot|gdscript/i],
      ["python", /python|pygame|django|flask|fastapi|pandas|\.py\b/i],
      ["web", /html|css|javascript|typescript|\bjs\b|canvas|tarayıcı|web sitesi|web app/i],
      ["react", /react native|react|next\.?js|flutter|dart|mobil uygulama/i],
      ["dotnet", /\.net|dotnet|asp\.net/i],
      ["cpp", /c\+\+|cpp/i],
      ["java", /\bjava\b/i],
      ["sql", /sql|veritaban|database|sorgu|sqlite/i],
      ["git", /\bgit\b|commit|branch|merge/i],
    ];
    for (let i = 0; i < list.length; i++) {
      if (list[i][1].test(t)) return list[i][0];
    }
    return null;
  }

  /* ------------------------------------------------------------
     Ses (TTS)
     ------------------------------------------------------------ */
  const speech = {
    supported: typeof window.speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined",
    loadVoices: function () {
      if (!this.supported) return;
      try { voices = window.speechSynthesis.getVoices() || []; } catch { voices = []; }
      populateVoiceSelect();
    },
    pickVoice: function (tag) {
      if (!voices.length) return null;
      if (settings.voiceURI) {
        const exact = voices.find((v) => v.voiceURI === settings.voiceURI);
        if (exact) return exact;
      }
      const full = tag.toLowerCase();
      const prefix = full.split("-")[0];
      let v = voices.find((x) => x.lang && x.lang.toLowerCase() === full);
      if (!v) v = voices.find((x) => x.lang && x.lang.toLowerCase().split("-")[0] === prefix);
      if (!v) v = voices.find((x) => x.default);
      return v || null;
    },
    speak: function (text, langCode, force) {
      if (!this.supported) { toast("Bu tarayıcı sesli okumayı desteklemiyor.", true); return; }
      if (!force && !settings.tts) return;
      const clean = stripForSpeech(text);
      if (!clean) return;

      this.stop();
      const tag = TTS_LANG[langCode] || TTS_LANG[detectLang(text)] || "tr-TR";
      const voice = this.pickVoice(tag);
      const chunks = chunkText(clean, 220);
      if (!chunks.length) return;

      speaking = true;
      setSpeakingBar(true);

      chunks.forEach(function (part, idx) {
        const u = new SpeechSynthesisUtterance(part);
        u.lang = tag;
        if (voice) u.voice = voice;
        u.rate = clamp(Number(settings.rate) || 1, 0.5, 2);
        u.pitch = clamp(Number(settings.pitch) || 1, 0.5, 2);
        if (idx === chunks.length - 1) {
          u.onend = function () { speaking = false; setSpeakingBar(false); };
          u.onerror = function () { speaking = false; setSpeakingBar(false); };
        }
        try { window.speechSynthesis.speak(u); } catch { /* yoksay */ }
      });
    },
    stop: function () {
      if (!this.supported) return;
      try { window.speechSynthesis.cancel(); } catch { /* yoksay */ }
      speaking = false;
      setSpeakingBar(false);
    },
  };

  function speechStop() { speech.stop(); }

  function chunkText(text, maxLen) {
    const parts = String(text).split(/(?<=[.!?…])\s+/);
    const out = [];
    let buf = "";
    parts.forEach(function (p) {
      if ((buf + " " + p).trim().length > maxLen && buf) {
        out.push(buf.trim());
        buf = p;
      } else {
        buf = (buf ? buf + " " : "") + p;
      }
    });
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function stripForSpeech(text) {
    return String(text || "")
      .replace(/```[\s\S]*?```/g, " Kod bloğu ekranda. ")
      .replace(/`[^`]*`/g, " ")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, " bağlantı ")
      .replace(/^[>\-#*\s]+/gm, " ")
      .replace(/[*_~|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 6000);
  }

  let speakBar = null;
  function setSpeakingBar(on) {
    if (!speakBar) {
      speakBar = document.createElement("button");
      speakBar.className = "speak-bar";
      speakBar.type = "button";
      speakBar.textContent = "⏹ Sesli yanıtı durdur";
      speakBar.addEventListener("click", function () { speechStop(); });
      document.body.appendChild(speakBar);
    }
    speakBar.classList.toggle("show", !!on);
  }

  /* ------------------------------------------------------------
     Ses (STT)
     ------------------------------------------------------------ */
  function initMic() {
    const micBtn = $("#micBtn");
    if (!micBtn) return;

    const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    const NativeSR = isNative && window.Capacitor.Plugins && window.Capacitor.Plugins.SpeechRecognition;
    if (NativeSR) {
      initNativeMic(micBtn, NativeSR);
      return;
    }

    initWebMic(micBtn);
  }

  /* Telefon uygulaması (Capacitor/Android) içindeyken: cihazın kendi konuşma
     tanıma servisini kullan. Android WebView'in kendi webkitSpeechRecognition'ı
     mikrofon izni verilse bile genelde çalışmaz; bu yüzden native eklentiye
     geçiyoruz. İzin isteği de burada, ilk dokunuşta yapılır. */
  function initNativeMic(micBtn, NativeSR) {
    let listening = false;
    let listenerHandle = null;
    let baseText = "";

    async function ensurePermission() {
      try {
        let res = await NativeSR.checkPermissions();
        if (res && res.speechRecognition === "granted") return true;
        res = await NativeSR.requestPermissions();
        return !!(res && res.speechRecognition === "granted");
      } catch {
        return false;
      }
    }

    async function start() {
      const ok = await ensurePermission();
      if (!ok) {
        toast("Mikrofon izni verilmedi. Telefon Ayarlar > Uygulamalar > Cebimde AI > İzinler bölümünden mikrofon iznini aç.", true);
        return;
      }
      baseText = promptEl.value.trim();
      try {
        listenerHandle = await NativeSR.addListener("partialResults", function (data) {
          const text = (data && data.matches && data.matches[0]) || "";
          promptEl.value = (baseText ? baseText + " " : "") + text;
          autoGrow();
          updateCharHint();
        });
        await NativeSR.start({
          language: settings.sttLang || "tr-TR",
          partialResults: true,
          maxResults: 1,
          popup: false,
        });
        listening = true;
        micBtn.classList.add("recording");
        micBtn.setAttribute("aria-pressed", "true");
        toast("Dinliyorum… konuşmayı bitirince dokun.");
      } catch {
        listening = false;
        toast("Mikrofon başlatılamadı.", true);
      }
    }

    async function stop() {
      try { await NativeSR.stop(); } catch { /* yoksay */ }
      if (listenerHandle && listenerHandle.remove) { try { listenerHandle.remove(); } catch { /* yoksay */ } }
      listenerHandle = null;
      listening = false;
      micBtn.classList.remove("recording");
      micBtn.setAttribute("aria-pressed", "false");
      const finalText = promptEl.value.trim();
      if (settings.autoSend && finalText && !busy) {
        setTimeout(function () { if (!busy) sendMessage(); }, 280);
      } else if (finalText) {
        toast("Yazıya döküldü ✓");
      }
    }

    micBtn.addEventListener("click", function () {
      if (listening) stop();
      else start();
    });
  }

  /* Tarayıcıda (ve APK dışı PWA kullanımında) Web Speech API ile mikrofon. */
  function initWebMic(micBtn) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SR) {
      micBtn.addEventListener("click", function () {
        toast("Bu tarayıcıda mikrofon desteği yok. Chrome/Edge kullan veya yaz.", true);
      });
      return;
    }

    let rec = null;
    micBtn.addEventListener("click", function () {
      if (rec) {
        try { rec.stop(); } catch { /* yoksay */ }
        return;
      }
      if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
        toast("Mikrofon için HTTPS veya localhost gerekir.", true);
      }

      const base = promptEl.value.trim();
      let finalText = "";

      try {
        rec = new SR();
      } catch {
        toast("Mikrofon başlatılamadı.", true);
        rec = null;
        return;
      }

      rec.lang = settings.sttLang || "tr-TR";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = function () {
        micBtn.classList.add("recording");
        micBtn.setAttribute("aria-pressed", "true");
        toast("Dinliyorum… konuşmayı bitirince dokun.");
      };

      rec.onresult = function (ev) {
        let interim = "";
        let done = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) done += r[0].transcript;
          else interim += r[0].transcript;
        }
        if (done) finalText += done;
        promptEl.value = (base ? base + " " : "") + finalText + interim;
        autoGrow();
        updateCharHint();
      };

      rec.onerror = function (e) {
        const code = e && e.error;
        if (code === "not-allowed" || code === "service-not-allowed") {
          toast("Mikrofon izni verilmedi. Tarayıcı ayarlarından izin ver.", true);
        } else if (code === "no-speech") {
          toast("Ses duyulmadı; tekrar dene.");
        } else if (code === "network") {
          toast("Konuşma tanıma için internet gerekebilir. Yerel model yazılı sohbeti etkilemez.", true);
        } else if (code !== "aborted") {
          toast("Mikrofon hatası: " + code, true);
        }
      };

      rec.onend = function () {
        micBtn.classList.remove("recording");
        micBtn.setAttribute("aria-pressed", "false");
        rec = null;
        if (settings.autoSend && finalText.trim() && !busy) {
          setTimeout(function () { if (!busy) sendMessage(); }, 280);
        } else if (finalText.trim()) {
          toast("Yazıya döküldü ✓");
        }
      };

      try { rec.start(); } catch {
        rec = null;
        toast("Mikrofon zaten meşgul olabilir; bir saniye sonra dene.", true);
      }
    });
  }

  function populateVoiceSelect() {
    const sel = $("#voiceSelect");
    if (!sel) return;
    const current = settings.voiceURI;
    sel.innerHTML = '<option value="">Otomatik seç</option>';
    voices
      .slice()
      .sort(function (a, b) { return (a.lang || "").localeCompare(b.lang || ""); })
      .forEach(function (v) {
        const opt = document.createElement("option");
        opt.value = v.voiceURI;
        opt.textContent = v.name + " (" + v.lang + ")";
        if (v.voiceURI === current) opt.selected = true;
        sel.appendChild(opt);
      });
  }

  /* ------------------------------------------------------------
     Sistem istemi
     ------------------------------------------------------------ */
  function modeInstruction(tr) {
    if (mode === "code") {
      return tr
        ? "Şu an KOD YAZMA modundasın. Tam, çalışır ve kopyalanabilir kod üret. Dosya adlarını belirt, kurulum komutlarını yaz, kodu kısa bir açıklamayla sun. Gereksiz teori yerine doğrudan işe yarar kod ver."
        : "You are in CODE WRITING mode. Produce complete, runnable, copy-pasteable code. Name the files, include install commands, and add a short explanation. Prefer working code over long theory.";
    }
    if (mode === "review") {
      return tr
        ? "Şu an KOD DENETLEME modundasın. Kodu güvenlik, hatalar, performans ve okunabilirlik açısından incele. Şu başlıkları kullan: Özet, Kritik, Orta, Düşük, Puan /100, Düzeltilmiş kod. Mümkünse satır numarası ver."
        : "You are in CODE REVIEW mode. Review the code for security, bugs, performance and readability. Use these sections: Summary, Critical, Medium, Low, Score /100, Fixed code. Include line numbers when possible.";
    }
    return tr
      ? "Şu an sohbet modundasın. Kullanıcının sorusuna doğrudan, doğru ve faydalı cevap ver. Gerektiğinde kod örneği ekle."
      : "You are in chat mode. Answer directly, accurately and helpfully. Include a code example when useful.";
  }

  function relevantLibraryContext(text) {
    const found = searchLibrary(text, 1);
    if (!found.length) return "";
    const e = found[0];
    return "Yerleşik kütüphaneden ilgili tek referans (gerçekten gerekiyorsa kullan; körü körüne kopyalama):\n" +
      e.title + " (" + e.lang + ") — " + e.desc + "\n" +
      FENCE + e.lang + "\n" + e.code.slice(0, 800) + "\n" + FENCE;
  }

  function systemPrompt(text, lang) {
    const tr = lang === "tr";
    const parts = [
      'Sen "Cebimde AI" adlı, tamamen kullanıcının cihazında çalışan bir yapay zekâ asistanısın. Python, Unity/C#, web, mobil ve genel programlama konularında bilgin var.',
      "DİL KURALI: Kullanıcı hangi dilde yazarsa o dilde yanıt ver. Şu anki yanıt dili: " + langTitle(lang) + " (" + lang + "). Yalnızca bu dilde yaz; kod içindeki tanımlayıcılar doğal olabilir.",
      "BİÇİM: Markdown kullan. Kod bloklarını dil etiketiyle ver (" + FENCE + "python gibi). Kısa başlıklar ve maddeler kullan. Yanıt ekranda gösterilecek ve sesli okunabilecek; bu yüzden çok uzun girişlerden kaçın.",
      modeInstruction(tr),
      "Küçük bir yerel modelsin: emin olmadığın API, sürüm veya kütüphane uydurma. Çalışmayan kodu çalışıyormuş gibi sunma; varsayımlarını açıkça yaz.",
    ];
    const lib = relevantLibraryContext(text);
    if (lib) parts.push(lib);
    if (settings.systemExtra && settings.systemExtra.trim()) {
      parts.push("Kullanıcının ek talimatı: " + settings.systemExtra.trim().slice(0, 600));
    }
    return parts.join("\n\n");
  }

  function buildLocalMessages(text, lang) {
    const s = currentSession();
    const history = (s ? s.messages : [])
      .filter(function (m) { return m && m.role && m.content && !m.pending; })
      .slice(-12)
      .map(function (m) {
        let c = m.content;
        if (c.length > 6000) c = c.slice(0, 6000) + "\n… (kısaltıldı)";
        return { role: m.role, content: c };
      });

    if (!history.length || history[history.length - 1].content !== text) {
      history.push({ role: "user", content: text });
    }
    return [{ role: "system", content: systemPrompt(text, lang) }].concat(history);
  }

  /* ------------------------------------------------------------
     Çevrimdışı beyin (kütüphane + kural tabanlı denetim)
     ------------------------------------------------------------ */
  function extractCode(text) {
    const blocks = [];
    const re = /```[\w+#.\-]*[ \t]*\r?\n([\s\S]*?)```/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[1] && m[1].trim()) blocks.push(m[1].trim());
    }
    if (blocks.length) return blocks.join("\n\n");

    const after = String(text).replace(/^[\s\S]*?(denetle|incele|review|audit|kontrol et|check|analiz et|analyze)[^:\n]*[:\n]/i, "");
    const cand = (after.trim() || String(text).trim());
    const symbols = (cand.match(/[{}();=<>\[\]]/g) || []).length;
    const words = cand.split(/\s+/).filter(Boolean).length;
    const looksLikeCode =
      (symbols >= 4 && symbols / Math.max(1, words) > 0.1) ||
      /\n\s{2,}\S/.test(cand) ||
      /(^|\n)\s*(def |class |function |import |from |using |namespace |#include|public |private |static |const |let |var )/.test(cand);
    if (looksLikeCode) return cand;
    return "";
  }

  function lineOf(code, index) {
    return String(code).slice(0, index).split("\n").length;
  }

  function staticReview(code, lang) {
    const tr = lang !== "en" && !LANG_NOTES[lang] ? true : lang === "tr";
    const findings = [];
    const add = function (sev, title, detail, index) {
      findings.push({ sev: sev, title: title, detail: detail, line: index == null ? null : lineOf(code, index) });
    };

    let m;
    if (/^[\s]*$/.test(code) || code.length < 8) {
      return tr
        ? "Kod çok kısa görünüyor. Lütfen denetlenecek kodu tam olarak yapıştır."
        : "The code looks too short. Please paste the full code you want reviewed.";
    }

    if ((m = /(api[_-]?key|secret|token|password|sifre|şifre)\s*[:=]\s*['"][^'"]{8,}['"]/i.exec(code))) {
      add("kritik",
        tr ? "Koda gömülü gizli bilgi" : "Hardcoded secret",
        tr ? "API anahtarı/şifre doğrudan kodda. Bunu ortam değişkenine taşı ve anahtarı iptal edip yenile." :
          "An API key/password is embedded in code. Move it to an environment variable and rotate the key.",
        m.index);
    }

    const texts = code.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""')
      .replace(/\/\/[^\n]*/g, "").replace(/#[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

    if ((m = /\b(eval|exec)\s*\(/.exec(texts))) {
      add("kritik", tr ? "eval/exec kullanımı" : "Use of eval/exec",
        tr ? "Kullanıcı girdisiyle birleşirse uzaktan kod çalıştırma riski doğurur. Mümkünse kaldır; zorunluysa girdiyi katı biçimde doğrula." :
          "Combined with user input this can allow remote code execution. Remove it if possible, or strictly validate input.", m.index);
    }

    if ((m = /\b(SELECT|INSERT|UPDATE|DELETE)\b[^\n;]{0,160}(\+|\$\{|\.format\(|%\s*\()/i.exec(code))) {
      add("kritik", tr ? "SQL enjeksiyonu riski" : "SQL injection risk",
        tr ? "Sorgu string birleştirmeyle kuruluyor. Parametreli sorgu (placeholder) kullan." :
          "The query is built by string concatenation. Use parameterized queries (placeholders).", m.index);
    }

    if ((m = /innerHTML\s*=/.exec(code))) {
      add("orta", tr ? "innerHTML ile HTML basma" : "Assigning HTML with innerHTML",
        tr ? "Değişken içerik basılıyorsa XSS oluşabilir. textContent kullan veya içeriği temizle." :
          "Dynamic content can cause XSS. Use textContent or sanitize the content.", m.index);
    }

    if ((m = /catch\s*(\([^)]*\))?\s*\{\s*\}/.exec(code))) {
      add("orta", tr ? "Boş catch bloğu" : "Empty catch block",
        tr ? "Hata sessizce yutuluyor. En azından logla ve kullanıcıya durumu bildir." :
          "The error is silently swallowed. At least log it and inform the user.", m.index);
    }

    if ((m = /except\s*:/.exec(code))) {
      add("orta", tr ? "Çıplak except" : "Bare except",
        tr ? "Tüm hataları yakalar; KeyboardInterrupt gibi kritik durumları da yutar. Belirli istisnaları yakala." :
          "Catches everything, including critical signals. Catch specific exceptions.", m.index);
    }

    if ((m = /def\s+\w+\([^)]*=\s*(\[\]|\{\})/.exec(code))) {
      add("orta", tr ? "Değiştirilebilir varsayılan argüman" : "Mutable default argument",
        tr ? "Liste/sözlük varsayılanı çağrılar arasında paylaşılır. None kullanıp içeride oluştur." :
          "A list/dict default is shared between calls. Use None and create it inside.", m.index);
    }

    if ((m = /==(?!=)/.exec(code)) && /(function|=>|const |let |console\.)/.test(code)) {
      add("orta", tr ? "== yerine === kullan" : "Prefer === over ==",
        tr ? "JavaScript'te == tür dönüşümü yapar. Katı eşitlik (===) beklenmeyen hataları önler." :
          "== coerces types in JavaScript. Strict equality (===) prevents surprises.", m.index);
    }

    if ((m = /void\s+Update\s*\([^)]*\)\s*\{[\s\S]{0,800}?GetComponent/.exec(code))) {
      add("orta", tr ? "Update içinde GetComponent" : "GetComponent inside Update",
        tr ? "Her karede arama yapar. Sonucu Awake/Start'ta bir alana cache'le." :
          "Searches every frame. Cache the result in a field during Awake/Start.", m.index);
    }

    if ((m = /FindObjectOfType\s*</.exec(code)) || (m = /FindObjectOfType\s*\(/.exec(code))) {
      add("dusuk", tr ? "FindObjectOfType kullanımı" : "FindObjectOfType usage",
        tr ? "Sahne genelinde arama pahalıdır ve Unity'de artık önerilmez. Referansı Inspector'dan veya FindFirstObjectByType ile bir kez al." :
          "Scene-wide search is expensive and deprecated. Get a reference once via the Inspector or FindFirstObjectByType.", m.index);
    }

    if ((m = /\b(TODO|FIXME)\b/.exec(code))) {
      add("dusuk", tr ? "Tamamlanmamış iş notu" : "Unfinished task note",
        tr ? "TODO/FIXME kalmış. Yayına çıkmadan önce çöz veya bir göreve dönüştür." :
          "TODO/FIXME left in code. Resolve it before release or turn it into a task.", m.index);
    }

    if ((m = /\b(console\.log|Debug\.Log|print\s*\()/.exec(code))) {
      add("dusuk", tr ? "Hata ayıklama çıktısı" : "Debug output",
        tr ? "Geliştirme çıktısı üretimde kalabilir. Log seviyesi kullan veya kaldır." :
          "Debug output may ship to production. Use a log level or remove it.", m.index);
    }

    if ((m = /\bvar\s+\w+/.exec(code)) && /(function|=>|const |let )/.test(code)) {
      add("dusuk", tr ? "var kullanımı" : "var usage",
        tr ? "Modern JavaScript'te let/const tercih edilir; var fonksiyon kapsamına taşar." :
          "Prefer let/const in modern JavaScript; var leaks to function scope.", m.index);
    }

    const lines = code.split("\n");
    for (let li = 0; li < lines.length; li++) {
      if (lines[li].length > 140) {
        add("dusuk", tr ? "Çok uzun satır" : "Very long line",
          tr ? "Satır " + (li + 1) + " çok uzun (" + lines[li].length + " karakter). Okunabilirlik için böl." :
            "Line " + (li + 1) + " is very long (" + lines[li].length + " chars). Split it for readability.");
        break;
      }
    }

    const pairs = [["{", "}"], ["(", ")"], ["[", "]"]];
    for (let pi = 0; pi < pairs.length; pi++) {
      const open = (texts.split(pairs[pi][0]).length - 1);
      const close = (texts.split(pairs[pi][1]).length - 1);
      if (open !== close) {
        add("kritik", tr ? "Dengesiz parantez/süslü parantez" : "Unbalanced brackets",
          tr ? (open + " adet '" + pairs[pi][0] + "' ve " + close + " adet '" + pairs[pi][1] + "' var. Kod büyük olasılıkla sözdizimi hatası verecek.") :
            (open + " '" + pairs[pi][0] + "' vs " + close + " '" + pairs[pi][1] + "'. The code will likely fail to parse."));
      }
    }

    const counts = { kritik: 0, orta: 0, dusuk: 0 };
    findings.forEach(function (f) { counts[f.sev] = (counts[f.sev] || 0) + 1; });
    const score = Math.max(5, 100 - counts.kritik * 20 - counts.orta * 8 - counts.dusuk * 2);

    const sevLabel = {
      kritik: tr ? "🔴 Kritik" : "🔴 Critical",
      orta: tr ? "🟠 Orta" : "🟠 Medium",
      dusuk: tr ? "🟡 Düşük" : "🟡 Low",
    };
    const sevTitle = {
      kritik: tr ? "Kritik" : "Critical",
      orta: tr ? "Orta" : "Medium",
      dusuk: tr ? "Düşük" : "Low",
    };

    const out = [];
    out.push("## 🔍 " + (tr ? "Kod Denetim Raporu" : "Code Review Report"));
    out.push(
      "**" + (tr ? "Puan" : "Score") + ": " + score + "/100** · " +
      counts.kritik + " " + sevTitle.kritik.toLocaleLowerCase("tr") + ", " +
      counts.orta + " " + sevTitle.orta.toLocaleLowerCase("tr") + ", " +
      counts.dusuk + " " + sevTitle.dusuk.toLocaleLowerCase("tr") + " " +
      (tr ? "bulgu" : "findings")
    );

    if (!findings.length) {
      out.push(tr
        ? "Kodda bilinen yaygın hatalara rastlamadım. Yine de birim testleri, sınır durumları (boş/0/çok büyük değer) ve hata yollarını elle dene."
        : "I did not find common issues. Still add unit tests and check edge cases (empty/zero/huge values) and error paths manually.");
      return out.join("\n\n");
    }

    ["kritik", "orta", "dusuk"].forEach(function (sev) {
      const list = findings.filter(function (f) { return f.sev === sev; });
      if (!list.length) return;
      out.push("### " + sevLabel[sev] + " (" + list.length + ")");
      out.push(list.map(function (f, idx) {
        return (idx + 1) + ". **" + f.title + "**" +
          (f.line ? " — " + (tr ? "satır" : "line") + " " + f.line : "") +
          "\n   " + f.detail;
      }).join("\n"));
    });

    out.push("### ✅ " + (tr ? "Sonraki adım" : "Next step"));
    out.push(tr
      ? "Önce kritik bulguları düzelt, sonra test ekle. Düzeltilmiş kodun tamamını isteyebilirsin: “bunu düzelt” yazman yeterli."
      : "Fix critical issues first, then add tests. You can ask for the corrected code: just say “fix this”.");

    out.push(tr
      ? "> Not: Bu, cihaz üzerindeki kural tabanlı ön denetimdir. Daha derin ve dile özel analiz için yerel modeli indir."
      : "> Note: This is a rule-based preliminary check on your device. Install the local model for deeper, language-aware analysis.");

    return out.join("\n\n");
  }

  function howToRun(tech, tr) {
    const map = {
      python: tr
        ? ["Python 3.10+ kur.", "Gerekli paketler: `pip install -r requirements.txt` (yoksa dosyada belirtilen paketleri kur).", "Çalıştır: `python dosya.py`."]
        : ["Install Python 3.10+.", "Install dependencies: `pip install -r requirements.txt`.", "Run: `python file.py`."],
      unity: tr
        ? ["Unity Hub'den bir 3D proje aç.", "`Assets/Scripts` klasörüne .cs dosyalarını ekle.", "Script'i uygun GameObject'e ekle ve Inspector'dan referansları bağla.", "Play'e bas."]
        : ["Open a 3D project in Unity Hub.", "Add the .cs files under `Assets/Scripts`.", "Attach the script and wire references in the Inspector.", "Press Play."],
      web: tr
        ? ["Kodu `index.html` olarak kaydet.", "Dosyayı tarayıcıda aç veya `python -m http.server` ile servis et.", "Telefonda test için aynı ağdaki bilgisayarın IP'sinden aç."]
        : ["Save as `index.html`.", "Open it in a browser or serve with `python -m http.server`.", "To test on a phone, open your computer's LAN IP."],
      godot: tr
        ? ["Godot 4'te yeni proje aç.", "Sahne oluştur ve script'i kök düğüme bağla.", "F5 ile çalıştır."]
        : ["Create a project in Godot 4.", "Create a scene and attach the script to the root node.", "Run with F5."],
      react: tr
        ? ["Node.js 18+ kur.", "`npx create-expo-app` (mobil) veya `npm create vite@latest` (web) ile proje oluştur.", "Kodu ilgili dosyaya koy, `npm start` / `npm run dev` çalıştır."]
        : ["Install Node.js 18+.", "Create a project with `npx create-expo-app` or `npm create vite@latest`.", "Paste the code and run `npm start` / `npm run dev`."],
      dotnet: tr
        ? ["`.NET SDK` kur.", "`dotnet new console` veya `dotnet new web` ile proje oluştur.", "`dotnet run` ile çalıştır."]
        : ["Install the .NET SDK.", "Create a project with `dotnet new console` or `dotnet new web`.", "Run with `dotnet run`."],
      cpp: tr
        ? ["Bir C++ derleyicisi kur (g++/clang++).", "`g++ -std=c++17 dosya.cpp -o uygulama` ile derle.", "`./uygulama` çalıştır."]
        : ["Install a C++ compiler.", "Compile: `g++ -std=c++17 file.cpp -o app`.", "Run `./app`."],
      java: tr
        ? ["JDK 17+ kur.", "`javac Main.java` ile derle.", "`java Main` ile çalıştır."]
        : ["Install JDK 17+.", "Compile with `javac Main.java`.", "Run with `java Main`."],
      sql: tr
        ? ["SQLite/PostgreSQL/MySQL'den birini seç.", "Tabloları oluştur, sonra sorguyu çalıştır.", "Büyük tablolarda indeks eklemeyi unutma."]
        : ["Pick SQLite/PostgreSQL/MySQL.", "Create the tables, then run the query.", "Add indexes for large tables."],
      git: tr
        ? ["Komutları proje klasöründe çalıştır.", "Önce `git status` ile durumu gör.", "Geri dönüşü olmayan komutlardan önce yedek al."]
        : ["Run the commands in your project folder.", "Check `git status` first.", "Back up before irreversible commands."],
    };
    const steps = map[tech] || (tr
      ? ["Kodu projenin uygun klasörüne koy.", "Gerekli bağımlılıkları kur.", "Küçük bir örnekle çalıştırıp sonucu doğrula."]
      : ["Put the code in the right project folder.", "Install dependencies.", "Run a small example and verify the result."]);
    return "### ▶️ " + (tr ? "Nasıl çalıştırılır" : "How to run") + "\n" +
      steps.map(function (s, i) { return (i + 1) + ". " + s; }).join("\n");
  }

  function offlineCapabilities(tr) {
    const cats = LIB.categories.filter(function (c) { return c.id !== "all"; })
      .map(function (c) { return c.icon + " " + c.label; }).join(" · ");
    return [
      "## 🧰 " + (tr ? "Şu an neler yapabilirim?" : "What can I do right now?"),
      tr
        ? "**Kütüphane modundayım.** 53 hazır şablon ve kural tabanlı kod denetimi cihazında çalışıyor:"
        : "I am in **library mode**. 53 ready templates and rule-based code review run on your device:",
      (tr ? "- **Kod yazmak:** " : "- **Write code:** ") + cats,
      tr ? "- **Kod denetlemek:** güvenlik, hata, performans taraması + puan." : "- **Review code:** security, bugs, performance scan + score.",
      tr ? "- **Anlatmak:** kavram, komut ve hata çözümleri." : "- **Explain:** concepts, commands and bug fixes.",
      "",
      tr ? "### Deneyebileceğin örnekler" : "### Examples to try",
      "- “Python ile yılan oyunu yaz.”",
      "- “Unity'de düşman yapay zekâsı kur.”",
      "- “Bu kodu denetle: …”",
      "- “React Native'de liste ekranı yaz.”",
      "",
      tr
        ? "> 💡 Gerçek yapay zekâ için üstteki **Model kur** düğmesinden yerel modeli bir kez indir. Sonrası tamamen çevrimdışı."
        : "> 💡 Tap **Install model** above to download the on-device AI once. After that it works fully offline.",
    ].join("\n");
  }

  /* Mesaj gerçekten bir kod/yazılım isteği mi, yoksa genel kültür/bilgi
     sorusu mu? (Kütüphane modu yalnızca birincisini anlamlı şekilde
     yanıtlayabilir — ikincisinde dürüstçe "bilmiyorum" demek gerekir.) */
  function looksLikeCodeRequest(text) {
    const verbs = "(yaz|yazar mısın|yazabilir misin|oluştur|üret|geliştir|kodla|düzenle|ekle|kur|yap|yapar mısın|yapabilir misin|write|create|build|generate|code|develop)";
    const nouns = "(oyun|program|script|kod|uygulama|site\\b|web sitesi|fonksiyon|sınıf|class\\b|api\\b|bot\\b|algoritma|araç\\b|game|app|script|function|website|code)";
    const re1 = new RegExp(verbs + "[^\\n]{0,40}" + nouns, "i");
    const re2 = new RegExp(nouns + "[^\\n]{0,40}" + verbs, "i");
    return re1.test(text) || re2.test(text);
  }

  function honestNoAnswer(tr) {
    return [
      "## 🤷 " + (tr ? "Bunu kütüphane modunda yanıtlayamam" : "I can't answer this in library mode"),
      tr
        ? "Bu genel kültür/bilgi sorusuna benziyor. Kütüphane modu internete bağlanmaz; yalnızca 53 hazır kod şablonu ve kural tabanlı kod denetiminden oluşur — gerçek bir dil modeli değildir. Uydurma bir cevap vermektense dürüstçe söylüyorum: bunu bilemem."
        : "This looks like a general-knowledge question. Library mode has no internet access — it's just 53 ready code templates plus rule-based code review, not a real language model. Rather than guess, I'll say plainly: I can't know this.",
      tr
        ? "> 💡 Gerçek yanıtlar için üstteki **Model kur** düğmesinden yerel modeli bir kez indir; sonrası tamamen çevrimdışı çalışır."
        : "> 💡 For real answers, tap **Install model** above to download the on-device model once; everything after that runs fully offline.",
      tr
        ? "Kodlamayla ilgili bir isteğin varsa (ör. “Python ile oyun yaz”, “bu kodu denetle”) kütüphane modu onu hemen karşılayabilir."
        : "If you have a coding request instead (e.g. “write a game in Python”, “review this code”), library mode can help with that right away.",
    ].join("\n\n");
  }

  function genericOffline(prompt, tech, tr) {
    const e = libEntry("py-basics");
    const out = [];
    out.push("## 🧩 " + (tr ? "Başlangıç planı" : "Starter plan"));
    out.push(tr
      ? "İsteğini tam eşleştiren hazır bir şablon bulamadım; ama şu planla hızlıca başlayabilirsin:"
      : "I could not match an exact template, but this plan gets you started fast:");
    out.push([
      tr ? "1. **Girdi/çıktıyı netleştir:** program ne alacak, ne üretecek?" : "1. **Clarify input/output:** what goes in, what comes out?",
      tr ? "2. **En küçük çalışan sürümü yaz:** tek dosya, tek ekran." : "2. **Write the smallest working version:** one file, one screen.",
      tr ? "3. **Hata yolunu ekle:** boş/yanlış girdi, ağ hatası, izin hatası." : "3. **Add the error path:** empty/invalid input, network error, permission error.",
      tr ? "4. **Test et ve büyüt:** yeni özelliği tek tek ekle." : "4. **Test and grow:** add one feature at a time.",
    ].join("\n"));
    if (e) {
      out.push("### " + (tr ? "Python ile iskelet" : "Python skeleton"));
      out.push(FENCE + "python\n" + e.code + "\n" + FENCE);
    }
    out.push(tr
      ? "Daha isabetli kod için şunu belirt: **hangi dil/teknoloji**, **hangi ekran/özellik**, **girdi ve çıktı**. Örnek: “Python'da CSV okuyup aylık ciro özeti çıkaran bir script yaz.”"
      : "For more precise code, say: **which language/tech**, **which screen/feature**, **input and output**. Example: “Write a Python script that reads a CSV and outputs monthly revenue.”");
    return out.join("\n\n");
  }

  function offlineAnswer(prompt, answerMode, lang, reason, detail) {
    const tr = lang === "tr";
    const parts = [];

    if (reason === "no-model") {
      parts.push(tr
        ? "> 🧠 **Yerel model kurulmadı.** Bu yanıt cihazındaki hazır kütüphaneden geldi. Gerçek yapay zekâ için **Model kur** düğmesine dokun."
        : "> 🧠 **Local model is not installed.** This answer came from the built-in library. Tap **Install model** for real on-device AI.");
    } else if (reason === "webgpu") {
      parts.push(tr
        ? "> 📚 **Kütüphane modu.** Bu tarayıcı WebGPU sunmuyor; yerel model çalışamaz. Yazılı giriş, 53 şablon ve kod denetimi çalışmaya devam eder."
        : "> 📚 **Library mode.** This browser does not expose WebGPU, so the local model cannot run. Text input, 53 templates and code review still work.");
    } else if (reason === "loading") {
      parts.push(tr
        ? "> ⏳ **Model hazırlanıyor.** İndirme bitene kadar kütüphaneden yanıtlıyorum; sonra aynı soruyu yeniden gönder."
        : "> ⏳ **Model is preparing.** Answering from the library until the download finishes; ask again afterwards.");
    } else if (reason === "error") {
      parts.push(tr
        ? "> ⚠️ **Yerel model çalıştıramadı.** " + (detail ? detail + " " : "") + "Bu yanıt kütüphaneden geldi."
        : "> ⚠️ **The local model failed.** " + (detail ? detail + " " : "") + "This answer came from the library.");
    } else if (reason === "offline") {
      parts.push(tr ? "> 📚 **Yerleşik kütüphane modu.**" : "> 📚 **Built-in library mode.**");
    }

    const code = extractCode(prompt);
    const wantsReview = answerMode === "review" ||
      /denetle|incele|review|audit|güvenlik|security|puanla|score|hata var|bug\b/i.test(prompt);

    if (wantsReview) {
      if (code) {
        parts.push(staticReview(code, lang));
      } else {
        const chk = libEntry("debug-checklist");
        parts.push(tr
          ? "## 🔍 Kod denetimi için kodu paylaş\n\nKodu mesajına yapıştır (``` ile çevrelemen en iyisi). İstersen hatanın ne olduğunu da yaz; birlikte inceleyelim."
          : "## 🔍 Share the code to review\n\nPaste the code in your message (wrapping it in ``` is best). Mention the error too if you have one.");
        if (chk) parts.push("### " + (tr ? "Bu arada hata ayıklama listesi" : "Meanwhile, a debugging checklist") + "\n" + FENCE + "text\n" + chk.code + "\n" + FENCE);
      }
      return parts.join("\n\n");
    }

    const isGreeting = /^(merhaba|selam|hey|hello|hi|günaydın|iyi akşamlar)\b/i.test(prompt.trim());
    const isExplain = /nedir|nasıl|ne demek|ne işe|açıkla|anlat|explain|what is|how (do|to)|difference|farkı|örnek ver/i.test(prompt);
    const tech = detectTech(prompt);
    const entries = searchLibrary(prompt, isExplain ? 1 : 2);
    const isCodeIntent = answerMode === "code" || answerMode === "review" || !!tech || looksLikeCodeRequest(prompt);

    if (isGreeting && !entries.length) {
      parts.push(offlineCapabilities(tr));
    } else if (entries.length) {
      parts.push("## " + (isExplain ? (tr ? "Açıklama" : "Explanation") : (tr ? "Hazır başlangıç" : "Starter code")));
      entries.forEach(function (e) {
        parts.push("### " + e.title + "\n" + e.desc);
        parts.push(FENCE + e.lang + "\n" + e.code + "\n" + FENCE);
      });
      if (!isExplain) parts.push(howToRun(tech, tr));
      parts.push(tr
        ? "### 💡 Sıradaki adımlar\n- Kodu kendi projene göre uyarla (isimler, yollar, değerler).\n- Kenar durumları test et: boş girdi, 0, çok büyük değer.\n- İstersen “bunu geliştir” veya “hatasını bul” yaz."
        : "### 💡 Next steps\n- Adapt the code to your project (names, paths, values).\n- Test edge cases: empty input, 0, very large values.\n- Say “improve this” or “find the bug” when ready.");
    } else if (isCodeIntent) {
      parts.push(genericOffline(prompt, tech, tr));
    } else {
      /* Kod yazma/denetleme isteği değil; bu, kütüphanenin yanıtlayamayacağı
         genel bir soru (ör. "Türkiye'nin başkenti"). Uydurma bir "başlangıç
         planı" göstermek yerine dürüstçe bilmediğimizi söyle. */
      parts.push(honestNoAnswer(tr));
    }

    if (LANG_NOTES[lang]) parts.push("> " + LANG_NOTES[lang]);
    return parts.join("\n\n");
  }

  /* ------------------------------------------------------------
     Mesaj arayüzü
     ------------------------------------------------------------ */
  function showWelcome(show) {
    if (!welcomeEl) return;
    welcomeEl.classList.toggle("hidden", !show);
    updateInstallBanner();
  }

  function updateInstallBanner() {
    const el = $("#installBanner");
    if (!el) return;
    const hasChat = !!(currentSession() && currentSession().messages.length);
    const missing = support.checked && (!support.ok || !isModelUsable());
    const show = hasChat && missing && welcomeEl && welcomeEl.classList.contains("hidden");
    el.classList.toggle("hidden", !show);
    const text = $("#installBannerText");
    if (text) {
      text.textContent = !support.ok
        ? "Bu tarayıcıda WebGPU yok — kütüphane modunda yanıtlıyorum."
        : "Kütüphane modu — gerçek yapay zekâ için yerel modeli indir.";
    }
  }

  function scheduleScroll(force) {
    requestAnimationFrame(function () {
      if (!chatEl) return;
      const nearBottom = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 180;
      if (force || nearBottom) chatEl.scrollTop = chatEl.scrollHeight;
    });
  }

  function badge(text, cls) {
    return '<span class="badge ' + (cls || "") + '">' + escapeHtml(text) + "</span>";
  }

  function msgHtml(msg) {
    const isUser = msg.role === "user";
    const meta = msg.meta || {};
    const pending = !!msg.pending;
    const content = pending && !msg.content
      ? '<span class="typing"><i></i><i></i><i></i></span>'
      : '<div class="md">' + renderMarkdown(msg.content) + "</div>";

    let badges = "";
    if (!isUser) {
      if (meta.offline) badges += badge("kütüphane", "offline");
      else if (meta.model) badges += badge(meta.model, "model");
      if (meta.stopped) badges += badge("durduruldu");
    }

    let actions = "";
    if (!pending) {
      actions += '<button class="mini-btn" type="button" data-act="copy" data-id="' + escapeAttr(msg.id) + '">📋 Kopyala</button>';
      if (!isUser) {
        actions += '<button class="mini-btn" type="button" data-act="speak" data-id="' + escapeAttr(msg.id) + '">🔊 Dinle</button>';
      }
    }

    return (
      '<div class="msg ' + msg.role + '" data-id="' + escapeAttr(msg.id) + '">' +
      '<div class="avatar">' + (isUser ? "🧑" : "✦") + "</div>" +
      '<div class="bubble">' + content +
      '<div class="meta">' + badges +
      (actions ? '<div class="msg-actions">' + actions + "</div>" : "") +
      "</div></div></div>"
    );
  }

  function appendMessageEl(msg) {
    const holder = document.createElement("div");
    holder.innerHTML = msgHtml(msg);
    const el = holder.firstElementChild;
    messagesEl.appendChild(el);
    scheduleScroll(true);
    return el;
  }

  function addMessage(role, content, meta) {
    const sess = ensureSession();
    const msg = {
      id: uid(),
      role: role,
      content: content,
      meta: meta || {},
      at: Date.now(),
    };
    sess.messages.push(msg);
    showWelcome(false);
    appendMessageEl(msg);
    saveCurrent();
    return msg;
  }

  function renderMessages() {
    const s = currentSession();
    messagesEl.innerHTML = "";
    if (!s || !s.messages.length) {
      showWelcome(true);
      return;
    }
    showWelcome(false);
    s.messages.forEach(function (m) { appendMessageEl(m); });
    scheduleScroll(true);
  }

  function findMsg(id) {
    const s = currentSession();
    if (!s) return null;
    return s.messages.find(function (m) { return m.id === id; }) || null;
  }

  let liveRaf = null;
  let liveMsg = null;
  function scheduleLive(msg) {
    liveMsg = msg;
    if (liveRaf) return;
    liveRaf = requestAnimationFrame(function () {
      liveRaf = null;
      if (!liveMsg) return;
      const el = messagesEl.querySelector('.msg[data-id="' + liveMsg.id + '"]');
      if (el) {
        const md = el.querySelector(".md");
        if (md) md.innerHTML = renderMarkdown(liveMsg.content);
        const typing = el.querySelector(".typing");
        if (typing) typing.outerHTML = '<div class="md">' + renderMarkdown(liveMsg.content) + "</div>";
      }
      scheduleScroll(false);
    });
  }

  function replaceMessageEl(msg) {
    const el = messagesEl.querySelector('.msg[data-id="' + msg.id + '"]');
    if (!el) return;
    const holder = document.createElement("div");
    holder.innerHTML = msgHtml(msg);
    el.replaceWith(holder.firstElementChild);
  }

  /* ------------------------------------------------------------
     Üretim akışı
     ------------------------------------------------------------ */
  async function generate(userText) {
    const lang = resolveLang(userText);
    const assistant = addMessage("assistant", "", { pending: true });

    busy = true;
    stopRequested = false;
    setBusy(true);

    const ctrl = new AbortController();
    abortCtrl = ctrl;

    try {
      if (!support.checked) await refreshModelState();

      if (!support.ok) {
        await sleep(180);
        finishAssistant(assistant, offlineAnswer(userText, mode, lang, "webgpu"), { offline: true }, lang);
        return;
      }

      if (preparing) {
        await sleep(180);
        finishAssistant(assistant, offlineAnswer(userText, mode, lang, "loading"), { offline: true }, lang);
        return;
      }

      if (!isModelUsable()) {
        await sleep(180);
        finishAssistant(assistant, offlineAnswer(userText, mode, lang, "no-model"), { offline: true }, lang);
        return;
      }

      const messages = buildLocalMessages(userText, lang);
      let full = "";
      let text = "";
      let attemptsLeft = 2; /* ilk deneme + cihaz kaybında 1 otomatik yeniden deneme */

      for (;;) {
        attemptsLeft--;
        full = "";
        try {
          text = await LOCAL.generate(settings.modelId, messages, {
            signal: ctrl.signal,
            maxTokens: mode === "chat" ? 700 : 1000,
            contextBudget: mode === "chat" ? 3000 : 2900,
            temperature: mode === "review" ? 0.35 : 0.55,
            onProgress: function (p) {
              if (!assistant.content) {
                showLoadBanner(true);
                setDownloadUI(clamp(Number(p.progress) || 0, 0, 1));
              }
            },
            onDelta: function (d) {
              if (!full) showLoadBanner(false);
              full += d;
              assistant.content = full;
              scheduleLive(assistant);
            },
          });
          break;
        } catch (genErr) {
          const isDeviceLoss = genErr && genErr.code === "CIHAZ_KAYBI";
          const canRetry = isDeviceLoss && attemptsLeft > 0 && !(ctrl.signal && ctrl.signal.aborted) && !stopRequested;
          if (!canRetry) throw genErr;
          /* Motor local-engine.js tarafında zaten atıldı; burada kullanıcıya
             kısa bilgi verip temiz bir motorla tek sefer daha deneriz. */
          assistant.content = "";
          scheduleLive(assistant);
          toast(lang === "tr" ? "Model yeniden başlatılıyor, tekrar deneniyor…" : "Restarting the model, retrying…");
          await sleep(300);
        }
      }

      if (!full && text) full = text;
      if (!full || !full.trim()) throw new Error("EMPTY");

      showLoadBanner(false);
      finishAssistant(assistant, full, { model: modelShort(settings.modelId) }, lang);
    } catch (err) {
      showLoadBanner(false);
      if (stopRequested || (err && err.name === "AbortError")) {
        const stoppedText = assistant.content ||
          (lang === "tr" ? "_Yanıt durduruldu._" : "_Response stopped._");
        finishAssistant(assistant, stoppedText, { stopped: true, model: modelShort(settings.modelId) }, null);
        return;
      }

      const reason = modelErrorText(err);

      if (assistant.content && assistant.content.trim()) {
        const note = lang === "tr"
          ? "\n\n> ⚠️ " + reason + " — Yanıt tamamlanamadı; yukarıdaki kısım korundu."
          : "\n\n> ⚠️ " + reason + " — The response could not be completed; the partial answer above was kept.";
        finishAssistant(assistant, assistant.content + note, { model: modelShort(settings.modelId) }, lang);
        toast(reason, true);
        return;
      }

      const content = offlineAnswer(userText, mode, lang, "error", reason);
      finishAssistant(assistant, content, { offline: true }, lang);
      toast(reason, true);
    } finally {
      busy = false;
      abortCtrl = null;
      setBusy(false);
      refreshStatus();
      saveCurrent();
    }
  }

  function finishAssistant(msg, content, meta, speakLang) {
    msg.content = content;
    msg.pending = false;
    msg.meta = Object.assign({}, msg.meta || {}, meta || {});
    replaceMessageEl(msg);
    saveCurrent();
    if (settings.tts && settings.autoSpeak && speakLang && content) {
      const spoken = content.replace(/^>\s*[^\n]*\n+/, "");
      setTimeout(function () { speech.speak(spoken, speakLang, true); }, 120);
    }
  }

  /* Kullanıcı elle bir sekme seçmese de, ne istediğini mesajdan anlayıp
     doğru çalışma biçimine kendiliğinden geç: "oyun yaz / program yaz /
     şunu yap" gibi istekler KOD YAZMA, "denetle / incele" gibi istekler
     KOD DENETLEME modunu açar. Hiçbiri eşleşmezse mevcut sekme korunur. */
  function autoDetectMode(text) {
    if (/denetle|incele|review|audit|güvenlik açığı|security|puanla|kod puanı|hata var mı|bug\b/i.test(text)) return "review";
    if (looksLikeCodeRequest(text) || detectTech(text)) return "code";
    return null;
  }

  async function sendMessage(rawText) {
    const text = String(rawText == null ? promptEl.value : rawText).trim();
    if (!text || busy) return;

    const autoMode = autoDetectMode(text);
    if (autoMode && autoMode !== mode) setMode(autoMode, true);

    speechStop();
    const sess = ensureSession();
    if (sess.messages.length === 0 || sess.title === "Yeni sohbet") {
      sess.title = titleFrom(text);
    }

    addMessage("user", text);
    renderSessions();

    promptEl.value = "";
    autoGrow();
    updateCharHint();
    closeDrawer();

    await generate(text);
  }

  async function regenerateLast() {
    if (busy) return;
    const s = currentSession();
    if (!s) return;

    let idx = -1;
    for (let i = s.messages.length - 1; i >= 0; i--) {
      if (s.messages[i].role === "assistant") { idx = i; break; }
    }
    if (idx === -1) return;

    s.messages.splice(idx);
    persistSessions();
    renderMessages();

    let userText = "";
    for (let i = s.messages.length - 1; i >= 0; i--) {
      if (s.messages[i].role === "user") { userText = s.messages[i].content; break; }
    }
    if (userText) await generate(userText);
  }

  function setBusy(on) {
    const send = $("#sendBtn");
    const stop = $("#stopBtn");
    const mic = $("#micBtn");
    if (send) send.classList.toggle("hidden", on);
    if (stop) stop.classList.toggle("hidden", !on);
    if (mic) mic.disabled = on;
    if (promptEl) promptEl.disabled = false;
    if (on) updateStatus("Yanıtlıyor…", "busy");
    else refreshStatus();
  }

  /* ------------------------------------------------------------
     Giriş alanı
     ------------------------------------------------------------ */
  function autoGrow() {
    if (!promptEl) return;
    promptEl.style.height = "auto";
    promptEl.style.height = Math.min(180, promptEl.scrollHeight) + "px";
  }

  function updateCharHint() {
    const h = $("#charHint");
    if (!h) return;
    const n = promptEl.value.length;
    h.textContent = n ? n + " karakter" : "";
    h.style.color = n > 8000 ? "var(--warn)" : "";
  }

  function setMode(next, silent) {
    mode = next;
    $$(".mode").forEach(function (b) {
      const on = b.dataset.mode === mode;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    const ph = {
      chat: "Bir şey yaz veya mikrofona dokunup söyle…",
      code: "Ne kodlayalım? Örn: Unity'de envanter sistemi, Python'da CSV analizi…",
      review: "Kodunu buraya yapıştır; güvenlik, hata ve performans açısından denetleyeyim…",
    };
    if (promptEl) promptEl.placeholder = ph[mode] || ph.chat;
    if (!silent && promptEl) promptEl.focus();
  }

  function updateReplyLangSelect() {
    const sel = $("#replyLang");
    if (sel) sel.value = settings.replyLang || "auto";
    const setLang = $("#setLang");
    if (setLang) setLang.value = settings.replyLang || "auto";
  }

  /* ------------------------------------------------------------
     Ayarlar arayüzü
     ------------------------------------------------------------ */
  function fillSettingsForm() {
    updateReplyLangSelect();
    const stt = $("#sttLang");
    if (stt) stt.value = settings.sttLang || "tr-TR";
    const rate = $("#rate");
    if (rate) rate.value = settings.rate || 1;
    const pitch = $("#pitch");
    if (pitch) pitch.value = settings.pitch || 1;
    const autoSpeak = $("#autoSpeak");
    if (autoSpeak) autoSpeak.checked = !!settings.autoSpeak;
    const autoSend = $("#autoSend");
    if (autoSend) autoSend.checked = !!settings.autoSend;
    const extra = $("#systemExtra");
    if (extra) extra.value = settings.systemExtra || "";
    const compact = $("#compactMode");
    if (compact) compact.checked = !!settings.compact;
    const theme = $("#theme");
    if (theme) theme.value = settings.theme === "light" ? "light" : "dark";
    const vs = $("#voiceSelect");
    if (vs) vs.value = settings.voiceURI || "";
    const st = $("#speakToggle");
    if (st) st.checked = !!settings.tts;
    renderSettingsModelInfo();
  }

  function readSettingsForm() {
    return {
      replyLang: ($("#setLang") || {}).value || "auto",
      sttLang: ($("#sttLang") || {}).value || "tr-TR",
      rate: Number((($("#rate") || {}).value) || 1),
      pitch: Number((($("#pitch") || {}).value) || 1),
      autoSpeak: !!(($("#autoSpeak") || {}).checked),
      autoSend: !!(($("#autoSend") || {}).checked),
      systemExtra: (($("#systemExtra") || {}).value || "").trim(),
      compact: !!(($("#compactMode") || {}).checked),
      theme: ($("#theme") || {}).value || "dark",
      voiceURI: ($("#voiceSelect") || {}).value || "",
      tts: !!(($("#speakToggle") || {}).checked),
    };
  }

  function openSettings() {
    fillSettingsForm();
    const modal = $("#settings");
    if (!modal) return;
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    closeDrawer();
  }

  function closeSettings() {
    const modal = $("#settings");
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }

  function saveSettingsFromForm() {
    const form = readSettingsForm();
    Object.assign(settings, form);
    persistSettings();
    applyTheme();
    updateReplyLangSelect();
    const note = $("#saveNote");
    if (note) {
      note.textContent = "Kaydedildi ✓";
      setTimeout(function () { note.textContent = ""; }, 1600);
    }
    toast("Ayarlar kaydedildi ✓");
  }

  /* ------------------------------------------------------------
     Kütüphane arayüzü
     ------------------------------------------------------------ */
  function renderCats() {
    const wrap = $("#libCats");
    if (!wrap) return;
    wrap.innerHTML = "";
    LIB.categories.forEach(function (c) {
      const b = document.createElement("button");
      b.className = "cat" + (libCat === c.id ? " active" : "");
      b.type = "button";
      b.dataset.cat = c.id;
      b.textContent = (c.icon ? c.icon + " " : "") + c.label;
      wrap.appendChild(b);
    });
  }

  function renderLibList() {
    const wrap = $("#libList");
    if (!wrap) return;
    const q = libQuery.toLocaleLowerCase("tr").trim();
    const list = LIB.entries.filter(function (e) {
      if (libCat !== "all" && e.cat !== libCat) return false;
      if (!q) return true;
      const hay = (e.title + " " + e.desc + " " + e.lang + " " + e.tags.join(" ")).toLocaleLowerCase("tr");
      return hay.indexOf(q) !== -1;
    });

    if (!list.length) {
      wrap.innerHTML = '<div class="lib-empty">Sonuç yok. Farklı bir kelime dene.</div>';
      return;
    }

    wrap.innerHTML = list.map(function (e) {
      return (
        '<div class="lib-item" data-lib-id="' + escapeAttr(e.id) + '">' +
        "<strong>" + escapeHtml(e.title) + "</strong>" +
        "<small>" + escapeHtml(e.desc) + "</small>" +
        '<span class="lang-tag">' + escapeHtml(e.lang) + "</span>" +
        "</div>"
      );
    }).join("");
  }

  function showLibDetail(id) {
    const e = libEntry(id);
    const wrap = $("#libList");
    if (!e || !wrap) return;
    wrap.innerHTML =
      '<button class="mini-btn" type="button" data-lib-back style="margin-bottom:12px">← Geri</button>' +
      '<div class="lib-detail"><h3>' + escapeHtml(e.title) + "</h3>" +
      "<p>" + escapeHtml(e.desc) + "</p>" +
      codeBlockHtml(e) +
      '<div class="row-actions"><button class="ghost-btn" type="button" data-lib-insert="' + escapeAttr(e.id) + '">➕ Sohbete ekle</button></div></div>';
    wrap.scrollTop = 0;
  }

  function renderSessions() {
    const wrap = $("#sessionList");
    if (!wrap) return;
    if (!sessions.length) {
      wrap.innerHTML = '<div class="lib-empty">Henüz sohbet yok. Yeni bir sohbet başlat.</div>';
      return;
    }
    wrap.innerHTML = sessions.slice().reverse().map(function (s) {
      return (
        '<div class="session-item' + (s.id === currentId ? " active" : "") + '">' +
        '<div class="s-main" data-session-open="' + escapeAttr(s.id) + '">' +
        "<strong>" + escapeHtml(s.title || "Sohbet") + "</strong>" +
        "<small>" + formatDate(s.updatedAt || s.createdAt) + " · " + s.messages.length + " mesaj</small>" +
        "</div>" +
        '<button class="session-del" type="button" data-session-del="' + escapeAttr(s.id) + '" aria-label="Sil">🗑</button>' +
        "</div>"
      );
    }).join("");
  }

  /* ------------------------------------------------------------
     Çekmece
     ------------------------------------------------------------ */
  function openDrawer(panel) {
    const drawer = $("#library");
    const scrim = $("#scrim");
    if (!drawer) return;
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    if (scrim) scrim.classList.add("show");
    switchPanel(panel || "libraryPanel");
    if (panel === "sessionsPanel") renderSessions();
  }

  function closeDrawer() {
    const drawer = $("#library");
    const scrim = $("#scrim");
    if (!drawer) return;
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    if (scrim) scrim.classList.remove("show");
  }

  function switchPanel(panelId) {
    $$(".drawer-panel").forEach(function (p) {
      p.classList.toggle("hidden", p.id !== panelId);
    });
    $$(".tab").forEach(function (t) {
      const on = t.dataset.panel === panelId;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  /* ------------------------------------------------------------
     Olaylar
     ------------------------------------------------------------ */
  function bindEvents() {
    const send = $("#sendBtn");
    if (send) send.addEventListener("click", function () { sendMessage(); });

    const stop = $("#stopBtn");
    if (stop) stop.addEventListener("click", function () {
      stopRequested = true;
      if (abortCtrl) { try { abortCtrl.abort(); } catch { /* yoksay */ } }
      speechStop();
      toast("Durduruluyor…");
    });

    if (promptEl) {
      promptEl.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          if (!busy) sendMessage();
        }
      });
      promptEl.addEventListener("input", function () { autoGrow(); updateCharHint(); });
    }

    $$(".mode").forEach(function (b) {
      b.addEventListener("click", function () { setMode(b.dataset.mode); });
    });

    const ideasToggle = $("#ideasToggle");
    const ideasBox = $("#suggestions");
    if (ideasToggle && ideasBox) {
      ideasToggle.addEventListener("click", function () {
        const show = ideasBox.classList.contains("hidden");
        ideasBox.classList.toggle("hidden", !show);
        ideasToggle.setAttribute("aria-expanded", show ? "true" : "false");
        ideasToggle.innerHTML = show
          ? '<span class="ideas-ico">✖</span> Fikirleri gizle'
          : '<span class="ideas-ico">💡</span> Örnek fikirlere göz at';
      });
    }

    const sug = $("#suggestions");
    if (sug) sug.addEventListener("click", function (e) {
      const b = e.target.closest(".suggestion");
      if (!b) return;
      setMode(b.dataset.mode || "chat", true);
      promptEl.value = b.dataset.fill || "";
      autoGrow();
      updateCharHint();
      sendMessage();
    });

    const rl = $("#replyLang");
    if (rl) rl.addEventListener("change", function () {
      settings.replyLang = rl.value;
      persistSettings();
      const sl = $("#setLang");
      if (sl) sl.value = rl.value;
      toast("Yanıt dili: " + (rl.value === "auto" ? "Otomatik" : langTitle(rl.value)));
    });

    const st = $("#speakToggle");
    if (st) st.addEventListener("change", function () {
      settings.tts = st.checked;
      persistSettings();
      if (!settings.tts) speechStop();
    });

    initMic();

    const setBtn = $("#settingsBtn");
    if (setBtn) setBtn.addEventListener("click", openSettings);
    const setupHint = $("#setupHint");
    if (setupHint) setupHint.addEventListener("click", openModelModal);
    const wmBtn = $("#wmBtn");
    if (wmBtn) wmBtn.addEventListener("click", openModelModal);

    const modelBtn = $("#modelBtn");
    if (modelBtn) modelBtn.addEventListener("click", openModelModal);
    const manageModelBtn = $("#manageModelBtn");
    if (manageModelBtn) manageModelBtn.addEventListener("click", function () { closeSettings(); openModelModal(); });

    $$("[data-close-model]").forEach(function (b) { b.addEventListener("click", closeModelModal); });
    const modelModal = $("#modelModal");
    if (modelModal) modelModal.addEventListener("click", function (e) { if (e.target === modelModal) closeModelModal(); });

    const modelOptions = $("#modelOptions");
    if (modelOptions) modelOptions.addEventListener("change", function (e) {
      const input = e.target.closest('input[name="localModel"]');
      if (!input) return;
      pendingModel = input.value;
      showModelError("");
      renderModelUI();
      updateStorageInfo();
    });

    const downloadBtn = $("#downloadBtn");
    if (downloadBtn) downloadBtn.addEventListener("click", startModel);
    const deleteBtn = $("#deleteModelBtn");
    if (deleteBtn) deleteBtn.addEventListener("click", deleteSelectedModel);

    const installBtn = $("#installBannerBtn");
    if (installBtn) installBtn.addEventListener("click", openModelModal);

    $$("[data-close-modal]").forEach(function (b) { b.addEventListener("click", closeSettings); });
    const settingsModal = $("#settings");
    if (settingsModal) settingsModal.addEventListener("click", function (e) { if (e.target === settingsModal) closeSettings(); });

    const saveBtn = $("#saveSettings");
    if (saveBtn) saveBtn.addEventListener("click", saveSettingsFromForm);

    const voiceTest = $("#voiceTest");
    if (voiceTest) voiceTest.addEventListener("click", function () {
      const sample = "Merhaba! Ben Cebimde AI. Tamamen cihazında çalışıyorum. İstediğin dilde konuşabilirim.";
      const lang = ($("#setLang") || {}).value || "tr";
      settings.rate = Number(($("#rate") || {}).value || 1);
      settings.pitch = Number(($("#pitch") || {}).value || 1);
      settings.voiceURI = ($("#voiceSelect") || {}).value || "";
      speech.speak(sample, lang === "auto" ? "tr" : lang, true);
    });

    const themeSel = $("#theme");
    if (themeSel) themeSel.addEventListener("change", function () {
      document.documentElement.dataset.theme = themeSel.value === "light" ? "light" : "dark";
    });

    const clearBtn = $("#clearData");
    if (clearBtn) clearBtn.addEventListener("click", function () {
      if (!confirm("Tüm sohbetler ve ayarlar silinecek. İndirilen model dosyalarına dokunulmaz. Emin misin?")) return;
      try {
        localStorage.removeItem(LS.settings);
        localStorage.removeItem(LS.sessions);
        localStorage.removeItem(LS.current);
      } catch { /* yoksay */ }
      location.reload();
    });

    const libBtn = $("#libraryBtn");
    if (libBtn) libBtn.addEventListener("click", function () { openDrawer("libraryPanel"); });
    const sesBtn = $("#sessionsBtn");
    if (sesBtn) sesBtn.addEventListener("click", function () { openDrawer("sessionsPanel"); });
    const scrim = $("#scrim");
    if (scrim) scrim.addEventListener("click", closeDrawer);
    $$("[data-close-drawer]").forEach(function (b) { b.addEventListener("click", closeDrawer); });

    $$(".tab").forEach(function (t) {
      t.addEventListener("click", function () { switchPanel(t.dataset.panel); });
    });

    const newBtn = $("#newChatBtn");
    if (newBtn) newBtn.addEventListener("click", newChat);

    const libCats = $("#libCats");
    if (libCats) libCats.addEventListener("click", function (e) {
      const b = e.target.closest(".cat");
      if (!b) return;
      libCat = b.dataset.cat;
      renderCats();
      renderLibList();
    });

    const libSearch = $("#libSearch");
    if (libSearch) libSearch.addEventListener("input", debounce(function () {
      libQuery = libSearch.value;
      renderLibList();
    }, 140));

    const libList = $("#libList");
    if (libList) libList.addEventListener("click", function (e) {
      if (e.target.closest("[data-lib-back]")) { renderLibList(); return; }

      const ins = e.target.closest("[data-lib-insert]");
      if (ins) {
        const entry = libEntry(ins.dataset.libInsert);
        if (!entry) return;
        promptEl.value = "Şu kodu açıkla ve projeme uyarlanabilir hale getir:\n" + FENCE + entry.lang + "\n" + entry.code + "\n" + FENCE;
        autoGrow();
        updateCharHint();
        closeDrawer();
        promptEl.focus();
        toast("Kod giriş alanına eklendi");
        return;
      }

      const item = e.target.closest("[data-lib-id]");
      if (item) showLibDetail(item.dataset.libId);
    });

    const sessionList = $("#sessionList");
    if (sessionList) sessionList.addEventListener("click", function (e) {
      const del = e.target.closest("[data-session-del]");
      if (del) { deleteSession(del.dataset.sessionDel); return; }
      const open = e.target.closest("[data-session-open]");
      if (open) loadSession(open.dataset.sessionOpen);
    });

    messagesEl.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const msg = findMsg(btn.dataset.id);
      if (!msg) return;
      const act = btn.dataset.act;

      if (act === "copy") {
        copyText(msg.content).then(function (ok) {
          toast(ok ? "Kopyalandı ✓" : "Kopyalanamadı", !ok);
        });
      } else if (act === "speak") {
        const lang = resolveLang(msg.content);
        speech.speak(msg.content, lang, true);
      }
    });

    document.addEventListener("click", function (e) {
      const btn = e.target.closest(".copy-code");
      if (!btn) return;
      const block = btn.closest(".code-block");
      const code = block ? block.querySelector("code") : null;
      if (!code) return;
      copyText(code.textContent).then(function (ok) {
        if (!ok) { toast("Kopyalanamadı", true); return; }
        const old = btn.textContent;
        btn.textContent = "Kopyalandı ✓";
        setTimeout(function () { btn.textContent = old || "Kopyala"; }, 1400);
      });
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        closeDrawer();
        closeSettings();
        closeModelModal();
        speechStop();
      }
    });

    if (speech.supported) {
      speech.loadVoices();
      if (typeof window.speechSynthesis.onvoiceschanged !== "undefined") {
        window.speechSynthesis.onvoiceschanged = function () { speech.loadVoices(); };
      }
    }

    window.addEventListener("beforeunload", function () { speechStop(); });
    window.addEventListener("online", function () { updateInstallBanner(); });
    window.addEventListener("offline", function () { updateInstallBanner(); });
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").then(function (reg) {
        if (reg && reg.waiting) toast("Yeni sürüm hazır — uygulamayı kapatıp aç.");
      }).catch(function () { /* yoksay */ });
    });
  }

  /* ------------------------------------------------------------
     Başlangıç
     ------------------------------------------------------------ */
  function init() {
    applyTheme();
    renderCats();
    renderLibList();
    renderSessions();
    setMode("chat", true);
    try {
      const m = new URLSearchParams(location.search).get("mode");
      if (m && SUGGESTION_MODES[m]) setMode(m, true);
    } catch { /* yoksay */ }
    updateReplyLangSelect();
    updateCharHint();
    fillSettingsForm();

    if (currentId) {
      const s = currentSession();
      if (s) renderMessages();
      else {
        currentId = null;
        try { localStorage.removeItem(LS.current); } catch { /* yoksay */ }
        renderMessages();
      }
    } else {
      renderMessages();
    }

    bindEvents();
    refreshStatus();
    registerSW();
    refreshModelState();

    setTimeout(function () {
      if (!support.checked) refreshStatus();
    }, 1600);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
