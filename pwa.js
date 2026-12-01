/* Oktanote v11.3 — PWA / çevrimdışı durum katmanı
 * Service worker kaydı, güncelleme bildirimi, çevrimdışı rozeti ve kurulum istemi.
 * Uygulama verilerine dokunmaz; yalnızca kabuk önbelleği ve ağ durumuyla ilgilenir.
 */
(function () {
  'use strict';

  const state = {
    registration: null,
    waitingWorker: null,
    deferredPrompt: null,
    refreshing: false,
    dismissedOffline: false,
    updatePromptDismissed: false,
    installed: window.matchMedia && window.matchMedia('(display-mode: standalone)').matches
  };

  const $ = (id) => document.getElementById(id);

  // Menüdeki sürüm metnini tek kaynak olan settings.js üzerinden üret.
  // Böylece HTML içinde eski sürüm numarası kalıp kullanıcıyı yanıltmaz.
  function syncDisplayedVersion() {
    const el = $('drawer-app-version');
    const version = window.YakitSettings && window.YakitSettings.APP_VERSION;
    if (el && version) el.textContent = 'v' + version;
  }

  function appShell() {
    return document.querySelector('.app-shell') || document.body;
  }

  function ensureBanner() {
    let el = $('pwa-banner');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'pwa-banner';
    el.className = 'hidden absolute left-3 right-3 bottom-[86px] z-[45] rounded-2xl border border-slate-200 bg-white/95 backdrop-blur px-3 py-2.5 shadow-lg flex items-center gap-2.5';
    el.setAttribute('role', 'status');
    el.innerHTML = `
      <i id="pwa-banner-icon" class="fa-solid fa-circle-check text-emerald-600 text-sm shrink-0"></i>
      <span id="pwa-banner-text" class="flex-1 text-[11px] font-semibold text-slate-700 leading-snug"></span>
      <button type="button" id="pwa-banner-action" aria-hidden="true" class="hidden shrink-0 bg-slate-800 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-xl"></button>
      <button type="button" id="pwa-banner-dismiss" aria-label="Kapat" class="shrink-0 w-6 h-6 rounded-full hover:bg-slate-100 text-slate-400 flex items-center justify-center">
        <i class="fa-solid fa-xmark text-xs"></i>
      </button>`;
    appShell().appendChild(el);
    $('pwa-banner-dismiss').addEventListener('click', () => {
      el.classList.add('hidden');
      if (!navigator.onLine) state.dismissedOffline = true;
    });
    return el;
  }

  function showBanner({ icon, iconClass, text, actionLabel, onAction }) {
    const el = ensureBanner();
    const iconEl = $('pwa-banner-icon');
    iconEl.className = `fa-solid ${icon} ${iconClass} text-sm shrink-0`;
    $('pwa-banner-text').textContent = text;
    const action = $('pwa-banner-action');
    if (actionLabel && onAction) {
      action.textContent = actionLabel;
      action.setAttribute('aria-label', actionLabel);
      action.removeAttribute('aria-hidden');
      action.classList.remove('hidden');
      action.onclick = onAction;
    } else {
      action.setAttribute('aria-hidden', 'true');
      action.classList.add('hidden');
      action.onclick = null;
    }
    el.classList.remove('hidden');
  }

  function hideBanner() {
    const el = $('pwa-banner');
    if (el) el.classList.add('hidden');
  }

  function toast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
  }

  function refreshStatus() {
    const online = navigator.onLine !== false;
    const swStatus = $('pwa-sw-status');
    const cacheStatus = $('pwa-cache-status');
    const installBtn = $('pwa-install-btn');
    const updateBtn = $('pwa-update-btn');

    if (swStatus) {
      if (location.protocol === 'file:') swStatus.textContent = 'HTTPS veya localhost gerekli (file:// desteklenmez)';
      else if (!('serviceWorker' in navigator)) swStatus.textContent = 'Bu tarayıcı service worker desteklemiyor';
      else if (state.registration) swStatus.textContent = state.waitingWorker ? 'Yeni sürüm hazır' : 'Etkin';
      else swStatus.textContent = 'Kaydediliyor…';
    }
    if (installBtn) installBtn.classList.toggle('hidden', !state.deferredPrompt || state.installed);
    if (updateBtn) updateBtn.classList.toggle('hidden', !state.waitingWorker);

    if (cacheStatus && typeof caches !== 'undefined') {
      caches.keys().then((keys) => {
        const ready = keys.some((k) => k.startsWith('yakit-takip-shell-'));
        cacheStatus.textContent = ready ? 'Çevrimdışı kabuk hazır' : 'Henüz önbelleğe alınmadı';
      }).catch(() => { cacheStatus.textContent = 'Önbellek durumu okunamadı'; });
    } else if (cacheStatus) {
      cacheStatus.textContent = 'Önbellek API yok';
    }

    // Bildirim önceliği: güncelleme > kurulum > çevrimdışı
    if (state.waitingWorker) {
      showBanner({
        icon: 'fa-arrow-up-right-from-square', iconClass: 'text-blue-600',
        text: 'Yeni sürüm hazır. Kayıtlarınız korunur.',
        actionLabel: 'Yenile', onAction: applyUpdate
      });
    } else if (state.deferredPrompt && !state.installed) {
      showBanner({
        icon: 'fa-circle-play', iconClass: 'text-slate-700',
        text: 'Uygulamayı ana ekrana ekleyebilirsiniz.',
        actionLabel: 'Yükle', onAction: promptInstall
      });
    } else if (!online && !state.dismissedOffline) {
      showBanner({
        icon: 'fa-database', iconClass: 'text-amber-600',
        text: 'Çevrimdışı: kayıtlar ve fotoğraflar çalışır; harita/arama internet ister.',
        actionLabel: null, onAction: null
      });
    } else {
      hideBanner();
    }
  }

  function updatePromptSuppressed() {
    try { return Number(localStorage.getItem('oktanoteUpdateLaterUntil') || 0) > Date.now(); } catch (e) { return false; }
  }
  function closeUpdatePrompt() {
    const el = $('update-available-modal');
    if (el) el.classList.add('hidden');
  }
  function showUpdatePrompt() {
    if (!state.waitingWorker || state.updatePromptDismissed || updatePromptSuppressed()) return;
    let el = $('update-available-modal');
    if (!el) {
      el = document.createElement('div');
      el.id = 'update-available-modal';
      el.className = 'hidden fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4';
      el.innerHTML = '<div class="w-full max-w-sm rounded-2xl bg-white shadow-2xl p-5 space-y-3" role="dialog" aria-modal="true" aria-labelledby="update-available-title">' +
        '<div class="flex items-center gap-3"><span class="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center"><i class="fa-solid fa-arrow-down"></i></span><div><h2 id="update-available-title" class="font-bold text-slate-800">Yeni güncelleme mevcut</h2><p class="text-[11px] text-slate-400">Oktanote için yeni sürüm hazır.</p></div></div>' +
        '<p class="text-sm text-slate-600">Güncellemeyi şimdi yükleyebilir veya daha sonra uygulayabilirsiniz. Yerel kayıtlarınız korunur.</p>' +
        '<div class="grid grid-cols-1 gap-2"><button type="button" id="update-now-btn" class="w-full rounded-xl bg-slate-800 text-white py-3 text-sm font-bold">Güncelle</button>' +
        '<button type="button" id="update-later-btn" class="w-full rounded-xl border border-slate-200 py-3 text-sm font-semibold text-slate-700">Daha sonra</button>' +
        '<button type="button" id="update-cancel-btn" class="w-full py-2 text-sm font-semibold text-slate-400">İptal</button></div></div>';
      appShell().appendChild(el);
      $('update-now-btn').addEventListener('click', applyUpdate);
      $('update-later-btn').addEventListener('click', function () {
        try { localStorage.setItem('oktanoteUpdateLaterUntil', String(Date.now() + 24 * 60 * 60 * 1000)); } catch (e) {}
        closeUpdatePrompt();
      });
      $('update-cancel-btn').addEventListener('click', function () {
        state.updatePromptDismissed = true;
        closeUpdatePrompt();
      });
    }
    el.classList.remove('hidden');
  }

  function trackInstalling(worker) {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          state.waitingWorker = worker;
          refreshStatus();
          showUpdatePrompt();
        } else {
          toast('Çevrimdışı kullanım hazır ✓');
          refreshStatus();
        }
      }
    });
  }

  async function registerSW() {
    if (location.protocol === 'file:') { refreshStatus(); return; }
    if (!('serviceWorker' in navigator)) { refreshStatus(); return; }
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      refreshStatus(); return;
    }
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      state.registration = reg;
      if (reg.waiting && navigator.serviceWorker.controller) {
        state.waitingWorker = reg.waiting;
        showUpdatePrompt();
      }
      trackInstalling(reg.installing);
      reg.addEventListener('updatefound', () => trackInstalling(reg.installing));
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (state.refreshing) return;
        state.refreshing = true;
        window.location.reload();
      });
      refreshStatus();
      // Her açılışta sessiz güncelleme denetimi; yeni sürüm hazırsa kullanıcıya sor.
      if (navigator.serviceWorker.controller) {
        try { await reg.update(); } catch (e) { console.warn('Otomatik güncelleme denetimi başarısız:', e); }
        if (reg.waiting) { state.waitingWorker = reg.waiting; showUpdatePrompt(); }
      }
    } catch (err) {
      console.warn('Service worker kaydedilemedi:', err);
      const swStatus = $('pwa-sw-status');
      // v10.8: ham JS hata metni kullanıcıya gösterilmez; ayrıntı konsola yazılır.
      if (swStatus) swStatus.textContent = 'Service worker kaydı başarısız';
    }
  }

  async function checkForUpdates() {
    if (!state.registration) { toast('Service worker henüz hazır değil'); return; }
    try {
      await state.registration.update();
      if (state.registration.waiting && navigator.serviceWorker.controller) {
        state.waitingWorker = state.registration.waiting;
        showUpdatePrompt();
      }
      toast(state.waitingWorker ? 'Yeni sürüm hazır' : 'Güncelleme kontrol edildi');
      refreshStatus();
    } catch (err) {
      toast('Güncelleme kontrol edilemedi');
    }
  }

  function applyUpdate() {
    closeUpdatePrompt();
    if (state.waitingWorker) {
      state.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else if (state.registration) {
      state.registration.update();
    }
  }

  async function promptInstall() {
    if (!state.deferredPrompt) { toast('Kurulum istemi şu anda kullanılamıyor'); return; }
    const promptEvent = state.deferredPrompt;
    promptEvent.prompt();
    try {
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') toast('Uygulama yükleniyor…');
    } catch (e) {}
    state.deferredPrompt = null;
    refreshStatus();
  }

  // ---- OCR çevrimdışı hazırlığı ----
  function swMessage(payload) {
    return new Promise((resolve, reject) => {
      if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
        reject(new Error('Service worker henüz etkin değil. Sayfayı bir kez yenileyin.'));
        return;
      }
      const ch = new MessageChannel();
      const timer = setTimeout(() => reject(new Error('Zaman aşımı')), 180000);
      ch.port1.onmessage = (ev) => { clearTimeout(timer); resolve(ev.data); };
      navigator.serviceWorker.controller.postMessage(payload, [ch.port2]);
    });
  }

  async function refreshOcrStatus() {
    const el = $('ocr-cache-status');
    const btn = $('ocr-precache-btn');
    try {
      const st = await swMessage({ type: 'OCR_STATUS' });
      if (!el) return st;
      if (st.ready) {
        el.textContent = 'Hazır — çevrimdışı çalışır';
        el.className = 'text-[10px] font-semibold text-emerald-700';
        if (btn) btn.classList.add('hidden');
      } else {
        el.textContent = `${st.cached}/${st.total} dosya`;
        el.className = 'text-[10px] font-semibold text-amber-600';
        if (btn) btn.classList.remove('hidden');
      }
      return st;
    } catch (e) {
      if (el) {
        el.textContent = 'Henüz indirilmedi';
        el.className = 'text-[10px] font-semibold text-slate-400';
      }
      if (btn) btn.classList.remove('hidden');
      return { ready: false, count: 0, cached: 0, total: 5, error: String(e && e.message || e) };
    }
  }

  async function precacheOcr() {
    const btn = $('ocr-precache-btn');
    const el = $('ocr-cache-status');
    if (btn) { btn.disabled = true; btn.textContent = 'İndiriliyor… lütfen bekleyin'; btn.classList.add('opacity-60'); }
    try {
      const res = await swMessage({ type: 'PRECACHE_OCR' });
      if (res && res.ok) { toast('OCR dosyaları indirildi ✓'); }
      else throw new Error((res && res.error) || 'İndirme başarısız');
    } catch (err) {
      toast('OCR indirilemedi: ' + (err && err.message ? err.message : err));
      if (el) { el.textContent = 'İndirme başarısız'; el.className = 'text-[10px] font-semibold text-rose-600'; }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'OCR dosyalarını indir (~5,6 MB)'; btn.classList.remove('opacity-60'); }
      refreshOcrStatus();
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    refreshStatus();
  });
  window.addEventListener('appinstalled', () => {
    state.installed = true;
    state.deferredPrompt = null;
    toast('Uygulama ana ekrana eklendi ✓');
    refreshStatus();
  });
  window.addEventListener('online', () => { state.dismissedOffline = false; refreshStatus(); });
  window.addEventListener('offline', () => { state.dismissedOffline = false; refreshStatus(); });

  // PWA controls live in the dynamically rendered Settings → Bilgi section.
  // Delegate events so the controls work even when created after DOMContentLoaded.
  document.addEventListener('click', (event) => {
    const target = event.target && event.target.closest
      ? event.target.closest('#pwa-install-btn, #pwa-update-btn, #pwa-check-btn, #ocr-precache-btn')
      : null;
    if (!target) return;
    if (target.id === 'pwa-install-btn') promptInstall();
    else if (target.id === 'pwa-update-btn') applyUpdate();
    else if (target.id === 'pwa-check-btn') checkForUpdates();
    else if (target.id === 'ocr-precache-btn') precacheOcr();
  });

  document.addEventListener('DOMContentLoaded', () => {
    syncDisplayedVersion();
    ensureBanner();
    refreshStatus();
    registerSW();
    setTimeout(refreshOcrStatus, 1200);
  });

  window.YakitPWA = { state, registerSW, checkForUpdates, applyUpdate, promptInstall, refreshStatus, refreshOcrStatus, precacheOcr, showUpdatePrompt };
})();
