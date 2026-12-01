/* Oktanote v11.4 — Ayarlar ekranı (gruplu ayar listesi)
 * window.YakitSettingsUI
 */
(function () {
  'use strict';

  var S = window.YakitSettings;
  var pendingBackup = null;   // okunmuş ama henüz uygulanmamış yedek

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) { if (window.showToast) window.showToast(msg); }
  function saveSetting(key, value, successMessage, refresh) {
    if (!S.set(key, value)) { toast('Ayar kaydedilemedi. Depolama alanını kontrol edip tekrar deneyin.'); return false; }
    if (refresh) refresh();
    if (successMessage) toast(successMessage);
    return true;
  }
  function loc() { return (S && S.get().language === 'en') ? 'en-GB' : 'tr-TR'; }

  // ---------- yeniden kullanılabilir satırlar ----------
  function row(opts) {
    var iconBg = opts.iconBg || '#eef2ff';
    var iconFg = opts.iconFg || '#4f46e5';
    var right = '';
    if (opts.toggle) {
      right = '<button type="button" role="switch" aria-label="' + esc(opts.title) + '" aria-checked="' + (opts.value ? 'true' : 'false') + '" ' +
        'data-action="' + esc(opts.action) + '" class="st-toggle shrink-0 w-11 h-6 rounded-full transition relative ' +
        (opts.value ? 'bg-slate-800' : 'bg-slate-300') + '">' +
        '<span class="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all" style="left:' +
        (opts.value ? '22px' : '2px') + '"></span></button>';
    } else if (opts.badge !== undefined) {
      right = '<span class="shrink-0 text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">' + esc(opts.badge) + '</span>';
    } else if (opts.arrow) {
      right = '<i class="fa-solid fa-chevron-right text-slate-300 text-xs shrink-0"></i>';
    }
    // Ana satır toggle içeriyorsa div olmalı: button içinde button HTML açısından geçersizdir.
    // Toggle'ın kendi butonu data-action olayını taşır ve satırın sağında kalır.
    var tag = opts.action && !opts.toggle ? 'button' : 'div';
    var attrs = opts.action && !opts.toggle
      ? ' type="button" data-action="' + esc(opts.action) + '"' + (opts.id ? ' data-id="' + esc(opts.id) + '"' : '')
      : '';
    return '<' + tag + attrs + ' class="w-full flex items-center gap-3 px-3.5 py-3 text-left ' +
      (opts.action ? 'hover:bg-slate-50 active:bg-slate-100 cursor-pointer' : '') + ' transition">' +
      '<span class="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style="background:' + iconBg + ';color:' + iconFg + '">' +
      '<i class="fa-solid fa-' + esc(opts.icon) + ' text-sm"></i></span>' +
      '<span class="flex-1 min-w-0"><span class="block text-[13px] font-semibold text-slate-800">' + esc(opts.title) + '</span>' +
      (opts.desc ? '<span class="block text-[11px] text-slate-400 leading-snug mt-0.5">' + esc(opts.desc) + '</span>' : '') +
      '</span>' + right + '</' + tag + '>';
  }

  var SETTINGS_GROUPS = ['Genel tercihler', 'Hava durumu', 'Yedekler', 'Fiş okuma (OCR)', 'Güncellemeler', 'Uygulama hakkında'];
  var activeGroup = 'Genel tercihler';
  var pwaSettingsExpanded = false;
  var expandedGroups = Object.create(null);
  expandedGroups[activeGroup] = true;

  function group(title, rows) {
    var key = String(title || 'other');
    // Ayarlar alt menüsünden seçilmeyen kategorileri DOM'a hiç ekleme.
    if (key !== activeGroup) return '';
    var open = !!expandedGroups[key];
    return '<section data-group-section="' + esc(key) + '" class="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">' +
      '<button type="button" data-group-toggle="' + esc(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '" ' +
      'class="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50 transition">' +
      '<span class="text-[12px] font-bold text-slate-700">' + esc(title) + '</span>' +
      '<i class="fa-solid fa-chevron-down text-slate-400 text-xs transition-transform ' + (open ? 'rotate-180' : '') + '"></i></button>' +
      '<div data-group-panel="' + esc(key) + '" class="' + (open ? '' : 'hidden ') + 'border-t border-slate-100 divide-y divide-slate-100">' + rows + '</div></section>';
  }

  function openNavItemsPicker() {
    var back = document.getElementById('settings-picker');
    var body = document.getElementById('settings-picker-body');
    if (!back || !body) return;
    var choices = [
      ['timeline','Dolumlar'], ['calculator','Hesap Makinesi'], ['stats','İstatistikler'],
      ['trips','Gezi Kayıtları'], ['reports','Raporlar'], ['expenses','Maliyetler'], ['vehicles','Araçlar']
    ];
    var current = (S.get().navItems || ['timeline','calculator','stats','trips']).slice(0,4);
    document.getElementById('settings-picker-title').textContent = 'Alt menüyü düzenle';
    body.innerHTML = '<p class="px-3.5 py-3 text-xs text-slate-500">Ana sayfa sabittir. En fazla 4 kısayol seçebilirsiniz (toplam 5 menü).</p>' +
      '<div class="divide-y divide-slate-100">' + choices.map(function (item) {
        var checked = current.indexOf(item[0]) >= 0;
        return '<label class="flex items-center gap-3 px-4 py-3 text-sm"><input type="checkbox" data-nav-choice="' + item[0] + '" ' + (checked ? 'checked' : '') + ' class="w-4 h-4 accent-slate-800"><span class="font-semibold text-slate-700">' + item[1] + '</span></label>';
      }).join('') + '</div><div class="sticky bottom-0 bg-white border-t border-slate-100 p-3 flex gap-2"><button type="button" id="nav-choice-cancel" class="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold">İptal</button><button type="button" id="nav-choice-save" class="flex-1 rounded-xl bg-slate-800 text-white py-2.5 text-sm font-semibold">Kaydet</button></div>';
    back.classList.remove('hidden');
    body.onclick = function (e) {
      if (e.target.closest('#nav-choice-cancel')) { closePicker(); return; }
      if (!e.target.closest('#nav-choice-save')) return;
      var selected = Array.prototype.slice.call(body.querySelectorAll('[data-nav-choice]:checked')).map(function (el) { return el.dataset.navChoice; });
      if (!selected.length) { toast('Ana sayfa dışında en az bir menü seçin.'); return; }
      if (selected.length > 4) { toast('Ana sayfa ile birlikte en fazla 5 menü seçebilirsiniz.'); return; }
      if (!S.set('navItems', selected)) { toast('Menü tercihi kaydedilemedi.'); return; }
      closePicker();
      if (window.renderBottomNav) window.renderBottomNav();
      toast('Alt menü güncellendi');
      render();
    };
  }

  // ---------- ana ayarlar ekranı ----------
  function render() {
    var host = document.getElementById('settings-body');
    if (!host || !S) return;
    var s = S.get();
    var cur = S.CURRENCIES[s.currency] || S.CURRENCIES.TRY;

    var lastBackup = s.lastBackupAt
      ? new Date(s.lastBackupAt).toLocaleString(loc(), { dateStyle: 'medium', timeStyle: 'short' })
      : 'Henüz yedek alınmadı';

    var html = '';

    html += group('Genel tercihler', [
      row({ icon: 'sliders', iconBg: '#e0e7ff', iconFg: '#4f46e5', title: 'Dil',
            desc: 'Arayüz dili / Interface language', badge: s.language === 'en' ? 'English' : 'Türkçe', action: 'language', arrow: true }),
      row({ icon: 'circle-info', iconBg: '#e0e7ff', iconFg: '#4f46e5', title: 'Tema',
            desc: 'Açık, koyu veya sistem', badge: window.YakitTheme ? YakitTheme.label() : 'Sistem', action: 'theme', arrow: true }),
      row({ icon: 'calendar-days', iconBg: '#fef3c7', iconFg: '#d97706', title: 'Bildirimler',
            desc: 'Bakım, bütçe ve yedek hatırlatmaları', toggle: true, value: !!s.notifications, action: 'toggle-notifications' }),
      row({ icon: 'ruler-combined', iconBg: '#dbeafe', iconFg: '#2563eb', title: 'Mesafe birimi',
            desc: 'Kilometre veya mil', badge: S.distanceLabel(), action: 'units', arrow: true }),
      row({ icon: 'fill-drip', iconBg: '#e0f2fe', iconFg: '#0284c7', title: 'Hacim birimi',
            desc: 'Litre, ABD galonu veya İngiliz galonu', badge: S.volumeLabel(), action: 'volume', arrow: true }),
      row({ icon: 'gauge-high', iconBg: '#ede9fe', iconFg: '#7c3aed', title: 'Tüketim birimi',
            desc: 'L/100km, km/L veya MPG', badge: S.consumptionLabel(), action: 'consumption', arrow: true }),
      row({ icon: 'calendar-days', iconBg: '#fce7f3', iconFg: '#db2777', title: 'Haftanın ilk günü',
            desc: 'Raporlardaki haftalık özet bu güne göre hesaplanır', badge: S.weekStartLabel(), action: 'weekstart', arrow: true }),
      row({ icon: 'coins', iconBg: '#dcfce7', iconFg: '#059669', title: 'Para birimi',
            desc: cur.name, badge: cur.symbol, action: 'currency' }),
      row({ icon: 'calendar-days', iconBg: '#e0e7ff', iconFg: '#4f46e5', title: 'Tarih biçimi',
            desc: S.formatDate('2026-04-18'), badge: s.dateFormat, action: 'dateformat' }),
      row({ icon: 'house', iconBg: '#fef3c7', iconFg: '#d97706', title: 'Varsayılan sayfa',
            desc: 'Uygulama açılınca gösterilecek ekran', badge: viewLabel(s.defaultView), action: 'defaultview' }),
      row({ icon: 'sliders', iconBg: '#e0e7ff', iconFg: '#4f46e5', title: 'Alt menüyü düzenle',
            desc: 'Ana sayfa sabit kalır; en fazla 4 kısayol seçin', action: 'nav-items', arrow: true }),
      row({ icon: 'shield-halved', iconBg: '#fef3c7', iconFg: '#d97706', title: 'Veri giriş uyarıları',
            desc: 'Mükerrer dolum, sayaç gerilemesi ve tüketim sapması uyarısı', toggle: true, value: s.dataGuards, action: 'toggle-guards' }),
      row({ icon: 'trash', iconBg: '#fee2e2', iconFg: '#dc2626', title: 'Tüm verileri sıfırla',
            desc: 'Araçlar, kayıtlar, fotoğraflar ve yedekler silinir', action: 'reset', arrow: true })
    ].join(''));

    // v10.9: hava durumu şehri
    var wCity = (window.YakitWeather && window.YakitWeather.selected()) || null;
    html += group('Hava durumu', [
      row({ icon: 'city', iconBg: '#e0f2fe', iconFg: '#0284c7', title: 'Hava durumu şehri',
            desc: 'Dolum formundaki hava durumu bu şehre göre güncellenir',
            badge: wCity ? wCity.name : 'Seçilmedi', action: 'weather-city', arrow: true }),
      row({ icon: 'cloud-sun', iconBg: '#fef3c7', iconFg: '#d97706', title: 'Otomatik güncelle',
            desc: 'Uygulama açılınca ve dolum formunda havayı getir (internet gerekir)',
            toggle: true, value: s.weatherAuto, action: 'toggle-weather-auto' })
    ].join(''));

    html += group('Yedekler', [
      row({ icon: 'clock-rotate-left', iconBg: '#f1f5f9', iconFg: '#64748b', title: 'Son yedek', desc: lastBackup }),
      row({ icon: 'download', iconBg: '#dbeafe', iconFg: '#2563eb', title: 'Dosyaya yedek al',
            desc: 'Tüm kayıtlar ve fotoğraflar tek JSON dosyasında', action: 'backup-download', arrow: true }),
      row({ icon: 'upload', iconBg: '#fef3c7', iconFg: '#d97706', title: 'Dosyadan geri yükle',
            desc: 'JSON yedek dosyasını seçin; önce özeti gösterilir', action: 'backup-restore', arrow: true }),
      row({ icon: 'clock-rotate-left', iconBg: '#dcfce7', iconFg: '#059669', title: 'Otomatik cihaz yedekleme',
            desc: 'Uygulama açılışında günde 1 kez, internet gerekmez', toggle: true, value: s.autoLocalBackup, action: 'toggle-local-backup' }),
      row({ icon: 'camera', iconBg: '#dbeafe', iconFg: '#2563eb', title: 'Şimdi cihaz yedeği al',
            desc: 'Tüm kayıtlar ve fotoğraflar cihaz içinde saklanır', action: 'local-backup-now', arrow: true }),
      row({ icon: 'file-csv', iconBg: '#dcfce7', iconFg: '#059669', title: 'CSV raporu indir',
            desc: 'Kayıtları tablo dosyası olarak dışa aktar', action: 'csv', arrow: true }),
      row({ icon: 'file-import', iconBg: '#dbeafe', iconFg: '#2563eb', title: 'CSV içe aktar',
            desc: 'Dolum veya gider kayıtlarını CSV’den yükle', action: 'csv-import', arrow: true }),
      row({ icon: 'triangle-exclamation', iconBg: '#fee2e2', iconFg: '#dc2626', title: 'Yedekleme hatırlatması',
            desc: '30 gün geçtiyse ana ekranda uyarı göster', toggle: true, value: s.autoBackupReminder, action: 'toggle-reminder' }),
      '<div id="local-backup-list" class="px-3.5 py-3 text-[11px] text-slate-400">Yedekler yükleniyor…</div>'
    ].join(''));

    html += group('Fiş okuma (OCR)', [
      row({ icon: 'receipt', iconBg: '#f3e8ff', iconFg: '#7c3aed', title: 'OCR motoru durumu',
            desc: 'Çevrimdışı fiş okuma dosyaları', badge: '…', action: 'ocr-status' }),
      row({ icon: 'cloud-arrow-down', iconBg: '#dbeafe', iconFg: '#2563eb', title: 'OCR dosyalarını indir',
            desc: 'Yaklaşık 5,6 MB — sonra internet gerekmez', action: 'ocr-download', arrow: true })
    ].join(''));

    html += group('Güncellemeler', [
    ].join(''));

    // Sürüm bilgisi: her seçenek ayrı bir satır; PWA ayrıntıları kendi alt menüsünde.
    html += group('Uygulama hakkında', [
      row({ icon: 'circle-question', iconBg: '#dbeafe', iconFg: '#1d4ed8', title: 'Nasıl kullanılır?',
            desc: 'Adım adım kullanım kılavuzu', action: 'legal-help', arrow: true }),
      row({ icon: 'clock-rotate-left', iconBg: '#fbcfe8', iconFg: '#9d174d', title: 'Değişiklik Günlüğü',
            desc: 'Sürümlerde neler değişti', action: 'legal-changelog', arrow: true }),
      row({ icon: 'circle-info', iconBg: '#fbcfe8', iconFg: '#9d174d', title: 'Uygulama hakkında',
            desc: 'Sürüm ' + S.APP_VERSION, badge: 'v' + S.APP_VERSION.split('.').slice(0, 2).join('.'), action: 'legal-about', arrow: true }),
      row({ icon: 'gavel', iconBg: '#ddd6fe', iconFg: '#5b21b6', title: 'Kullanım koşulları (EULA)',
            desc: 'Son kullanıcı lisans sözleşmesi', action: 'legal-eula', arrow: true }),
      row({ icon: 'shield-halved', iconBg: '#ddd6fe', iconFg: '#5b21b6', title: 'Gizlilik politikası',
            desc: 'KVKK ve GDPR kapsamında aydınlatma', action: 'legal-privacy', arrow: true }),
      row({ icon: 'file-lines', iconBg: '#ddd6fe', iconFg: '#5b21b6', title: 'Açık kaynak lisansları',
            desc: 'Tesseract, Leaflet, Inter, Font Awesome, Open-Meteo', action: 'legal-licenses', arrow: true }),
      row({ icon: 'circle-play', iconBg: '#e0f2fe', iconFg: '#0284c7', title: 'Çevrimdışı kullanım ve PWA',
            desc: 'Çevrimdışı çalışma, ana ekrana ekleme ve OCR', action: 'pwa-settings-toggle', arrow: true }),
      pwaSettingsExpanded
        ? '<div class="px-4 py-3 bg-slate-50 border-t border-slate-100 space-y-3">' +
            '<div class="flex items-center justify-between gap-2"><span class="text-[12px] font-semibold text-slate-700">Çevrimdışı durum</span><span id="pwa-sw-status" class="text-[10px] font-semibold text-slate-500">Kontrol ediliyor…</span></div>' +
            '<div id="pwa-cache-status" class="text-[11px] text-slate-400">Önbellek durumu okunuyor…</div>' +
            '<div class="flex items-center justify-between bg-white rounded-lg border border-slate-200 px-3 py-2"><span class="text-[11px] font-semibold text-slate-600">OCR motoru (çevrimdışı fiş okuma)</span><span id="ocr-cache-status" class="text-[10px] font-semibold text-slate-400">Kontrol ediliyor…</span></div>' +
            '<button type="button" id="ocr-precache-btn" class="w-full bg-white border border-slate-200 text-slate-700 px-3 py-2 rounded-xl text-[12px] font-semibold">OCR dosyalarını indir (~5,6 MB)</button>' +
            '<div class="flex flex-wrap gap-2">' +
              '<button type="button" id="pwa-install-btn" class="hidden bg-slate-800 text-white px-3 py-2 rounded-xl text-[12px] font-semibold">Ana ekrana ekle</button>' +
              '<button type="button" id="pwa-update-btn" class="hidden bg-blue-600 text-white px-3 py-2 rounded-xl text-[12px] font-semibold">Yeni sürümü uygula</button>' +
            '</div>' +
            '<p class="text-[11px] text-slate-400 leading-relaxed">Kayıtlarınız bu cihazda kalır. Çevrimdışıyken dolum, gider, gezi ve fotoğraflar çalışır; harita karoları, istasyon araması ve Google Haritalar internet ister.</p>' +
          '</div>'
        : '',
      row({ icon: 'cloud-arrow-down', iconBg: '#dcfce7', iconFg: '#059669', title: 'Güncellemeleri denetle',
            desc: 'Uygulamanın yeni sürümünü kontrol et', action: 'pwa-check-updates', arrow: true })
    ].join(''));

    host.innerHTML = html;
    var drawerVersion = document.getElementById('drawer-app-version');
    if (drawerVersion) drawerVersion.textContent = 'v' + S.APP_VERSION;
    refreshStorage();
    refreshOcr();
    refreshLocalBackups();
    if (activeGroup === 'Uygulama hakkında' && pwaSettingsExpanded && window.YakitPWA) {
      window.YakitPWA.refreshStatus();
      window.YakitPWA.refreshOcrStatus();
    }
  }

  // ---------- uygulama içi yedek listesi ----------
  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }

  function kindBadge(kind) {
    if (kind === 'safety') return '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">güvenlik</span>';
    if (kind === 'manual') return '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-600">elle</span>';
    return '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">otomatik</span>';
  }

  function autoBackupErrorHtml() {
    if (!S || !S.getAutoBackupStatus) return '';
    var st = S.getAutoBackupStatus();
    if (!st || st.ok !== false || !S.get().autoLocalBackup) return '';
    var when = st.at ? new Date(st.at).toLocaleString(loc(), { dateStyle: 'short', timeStyle: 'short' }) : '';
    return '<div class="mb-2 bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-[11px] text-rose-800">' +
      '<div class="font-bold flex items-center gap-1.5"><i class="fa-solid fa-triangle-exclamation"></i> Otomatik yedek alınamadı</div>' +
      '<div class="mt-0.5 text-rose-700">' + esc(st.error || 'Bilinmeyen hata') + (when ? ' · ' + esc(when) : '') + '</div>' +
      '<button type="button" data-action="retry-auto-backup" class="mt-2 bg-rose-600 text-white text-[11px] font-semibold px-2.5 py-1.5 rounded-lg">Tekrar dene</button>' +
      '</div>';
  }

  async function refreshLocalBackups() {
    var box = document.getElementById('local-backup-list');
    if (!box || !S || !S.listLocalBackups) return;
    try {
      var list = await S.listLocalBackups();
      var errHtml = autoBackupErrorHtml();
      if (!list.length) {
        box.innerHTML = errHtml + 'Henüz uygulama içi yedek yok. “Şimdi yedek al” ile ilk yedeği oluşturabilirsiniz.';
        return;
      }
      box.innerHTML = errHtml + '<div class="text-[11px] font-bold text-slate-400 uppercase tracking-wide mb-2">Son yedekler (' + list.length + ')</div>' +
        list.map(function (m) {
          var when = new Date(m.createdAt).toLocaleString(loc(), { dateStyle: 'medium', timeStyle: 'short' });
          var sum = m.summary || {};
          return '<div class="flex items-center gap-2 py-2 border-t border-slate-100">' +
            '<span class="flex-1 min-w-0">' +
            '<span class="block text-[12px] font-semibold text-slate-700">' + esc(when) +
            ' ' + kindBadge(m.kind) + '</span>' +
            '<span class="block text-[10px] text-slate-400">' + (sum.refuels || 0) + ' dolum · ' + (sum.vehicles || 0) + ' araç · ' + (sum.photos || 0) + ' fotoğraf · ' + fmtBytes(m.bytes) + '</span>' +
            '</span>' +
            '<button type="button" data-action="local-restore" data-id="' + esc(m.id) + '" class="shrink-0 text-[11px] font-semibold text-blue-600 bg-blue-50 px-2.5 py-1.5 rounded-lg">Geri yükle</button>' +
            '<button type="button" data-action="local-delete" data-id="' + esc(m.id) + '" title="Sil" class="shrink-0 w-8 h-8 rounded-lg bg-rose-50 text-rose-500 flex items-center justify-center"><i class="fa-solid fa-trash text-[11px]"></i></button>' +
            '</div>';
        }).join('');
    } catch (e) {
      box.innerHTML = 'Yedek listesi okunamadı: ' + esc(e.message || e);
    }
  }

  function viewLabel(v) {
    return { home: 'Ana sayfa', timeline: 'Dolumlar', stats: 'İstatistikler',
             vehicles: 'Taşıtlar', trips: 'Gezi kaydı', calculator: 'Hesaplayıcı',
             reports: 'Raporlar', maintenance: 'Bakım' }[v] || 'Ana sayfa';
  }

  async function refreshStorage() {
    var el = document.querySelector('[data-action="storage"] .block:last-child');
    if (!el || !window.YakitApp || !window.YakitApp.storageInfo) return;
    try {
      var info = await window.YakitApp.storageInfo();
      el.textContent = info.text;
    } catch (e) { el.textContent = 'Okunamadı'; }
  }

  async function refreshOcr() {
    var el = document.querySelector('[data-action="ocr-status"] span:last-child');
    if (!el || !window.YakitPWA || !window.YakitPWA.refreshOcrStatus) return;
    try {
      var st = await window.YakitPWA.refreshOcrStatus();
      el.textContent = st && st.ready ? 'Hazır' : (st && st.count ? st.count + '/' + (st.total || 4) : 'İndirilmedi');
    } catch (e) { el.textContent = 'Bilinmiyor'; }
  }

  // ---------- seçim sayfası (alt panel) ----------
  function openPicker(title, options, current, onPick) {
    var back = document.getElementById('settings-picker');
    var body = document.getElementById('settings-picker-body');
    document.getElementById('settings-picker-title').textContent = title;
    body.innerHTML = options.map(function (o) {
      var active = String(o.value) === String(current);
      return '<button type="button" data-val="' + esc(o.value) + '" class="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50 transition">' +
        '<span class="flex-1 min-w-0"><span class="block text-[13px] font-semibold text-slate-800">' + esc(o.label) + '</span>' +
        (o.desc ? '<span class="block text-[11px] text-slate-400 mt-0.5">' + esc(o.desc) + '</span>' : '') + '</span>' +
        (active ? '<i class="fa-solid fa-circle-check text-slate-800"></i>' : '<i class="fa-regular fa-circle text-slate-200"></i>') +
        '</button>';
    }).join('');
    back.classList.remove('hidden');
    body.onclick = function (e) {
      var btn = e.target.closest('button[data-val]');
      if (!btn) return;
      onPick(btn.dataset.val);
      closePicker();
      render();
    };
  }
  function closePicker() {
    document.getElementById('settings-picker').classList.add('hidden');
  }

  // ---------- v10.9: hava durumu şehri seçici ----------
  function cityRowHtml(c, active) {
    return '<button type="button" data-city=\'' + esc(JSON.stringify({ id: c.id || '', name: c.name, lat: c.lat, lon: c.lon })) + '\' class="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50 transition">' +
      '<span class="flex-1 min-w-0"><span class="block text-[13px] font-semibold text-slate-800">' + esc(c.name) + '</span>' +
      '<span class="block text-[11px] text-slate-400 mt-0.5">' + esc(c.desc || (c.id ? 'İl merkezi · plaka ' + c.id : Number(c.lat).toFixed(3) + ', ' + Number(c.lon).toFixed(3))) + '</span></span>' +
      (active ? '<i class="fa-solid fa-circle-check text-slate-800"></i>' : '<i class="fa-regular fa-circle text-slate-200"></i>') +
      '</button>';
  }

  function renderCityList(query) {
    var W = window.YakitWeather;
    var box = document.getElementById('city-picker-list');
    if (!box || !W) return;
    var sel = W.selected();
    var items = W.filter(query);
    if (!items.length) {
      box.innerHTML = '<div class="px-3.5 py-4 text-[12px] text-slate-400">Listede bulunamadı. “İnternette ara” ile arayabilirsiniz.</div>';
      return;
    }
    box.innerHTML = items.map(function (c) {
      return cityRowHtml(c, !!(sel && sel.id && sel.id === c.id));
    }).join('');
  }

  function pickCity(c) {
    var W = window.YakitWeather;
    if (!W || !c) return;
    W.select(c);
    closePicker();
    render();
    toast('Hava durumu şehri: ' + c.name);
    if (window.refreshWeatherForCity) { try { window.refreshWeatherForCity({ force: true }); } catch (e) {} }
  }

  function openCityPicker() {
    var W = window.YakitWeather;
    var back = document.getElementById('settings-picker');
    var body = document.getElementById('settings-picker-body');
    if (!back || !body || !W) return;
    document.getElementById('settings-picker-title').textContent = 'Hava durumu şehri';
    body.onclick = null;
    body.innerHTML =
      '<div class="p-3 space-y-2 border-b border-slate-100">' +
        '<input type="text" id="city-picker-search" placeholder="Şehir ara (81 il listesi)" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-slate-800">' +
        '<div class="flex gap-2">' +
          '<button type="button" id="city-picker-remote" class="flex-1 bg-slate-800 text-white text-[11px] font-semibold py-2 rounded-xl">İnternette ara</button>' +
          '<button type="button" id="city-picker-clear" class="flex-1 bg-white border border-slate-200 text-slate-600 text-[11px] font-semibold py-2 rounded-xl">Seçimi kaldır</button>' +
        '</div>' +
        '<div id="city-picker-note" class="text-[10px] text-slate-400 leading-relaxed">Liste internet gerektirmez. “İnternette ara” yazdığınız metni Photon/OpenStreetMap servisine gönderir. Hava durumu için yalnızca seçilen şehrin koordinatı Open-Meteo’ya gönderilir.</div>' +
      '</div>' +
      '<div id="city-picker-list" class="divide-y divide-slate-100"></div>';
    back.classList.remove('hidden');
    renderCityList('');

    var input = document.getElementById('city-picker-search');
    if (input) {
      input.addEventListener('input', function () { renderCityList(input.value); });
      setTimeout(function () { input.focus(); }, 120);
    }
    var list = document.getElementById('city-picker-list');
    if (list) {
      list.onclick = function (e) {
        var btn = e.target.closest('button[data-city]');
        if (!btn) return;
        try { pickCity(JSON.parse(btn.dataset.city)); } catch (err) { console.warn('Şehir seçilemedi:', err); }
      };
    }
    var clear = document.getElementById('city-picker-clear');
    if (clear) {
      clear.onclick = function () {
        W.clearSelection();
        closePicker();
        render();
        toast('Şehir seçimi kaldırıldı');
        if (window.updateWeatherCityBadge) { try { window.updateWeatherCityBadge(); } catch (e) {} }
      };
    }
    var remote = document.getElementById('city-picker-remote');
    if (remote) {
      remote.onclick = async function () {
        var q = input ? input.value.trim() : '';
        var note = document.getElementById('city-picker-note');
        if (q.length < 2) { if (note) note.textContent = 'En az 2 karakter yazın.'; return; }
        if (note) note.textContent = 'Aranıyor…';
        remote.disabled = true;
        var res = await W.searchRemote(q, 8);
        remote.disabled = false;
        if (!res.ok) {
          if (note) note.textContent = res.reason === 'offline' ? 'Çevrimdışı: internet araması yapılamadı.' : 'Arama başarısız. Listeden seçebilir veya tekrar deneyebilirsiniz.';
          return;
        }
        if (!res.results.length) { if (note) note.textContent = 'Sonuç bulunamadı.'; return; }
        if (note) note.textContent = res.results.length + ' sonuç bulundu. Birini seçin.';
        var sel = W.selected();
        if (list) {
          list.innerHTML = res.results.map(function (c) {
            return cityRowHtml(c, !!(sel && sel.name === c.name && Math.abs(sel.lat - c.lat) < 0.01));
          }).join('');
        }
      };
    }
  }

  // ---------- eylemler ----------
  async function handle(action, id) {
    var s = S.get();
    switch (action) {
      case 'language':
        openPicker('Dil', [
          { value: 'tr', label: 'Türkçe', desc: 'Arayüz dili' },
          { value: 'en', label: 'English', desc: 'Interface language' }
        ], s.language, function (v) {
          if (window.YakitI18n && window.YakitI18n.setLang) window.YakitI18n.setLang(v);
          else { S.set('language', v); toast(v === 'en' ? 'Language updated' : 'Dil güncellendi'); }
        });
        break;
      case 'weather-city':
        openCityPicker();
        break;
      case 'nav-items':
        openNavItemsPicker();
        break;
      case 'toggle-weather-auto':
        if (!saveSetting('weatherAuto', !s.weatherAuto, !s.weatherAuto ? 'Otomatik hava durumu açık' : 'Otomatik hava durumu kapalı', render)) break;
        if (!s.weatherAuto && window.refreshWeatherForCity) { try { window.refreshWeatherForCity({ silent: true }); } catch (e) {} }
        break;
      case 'units':
        openPicker('Mesafe birimi', [
          { value: 'km', label: 'Kilometre (km)', desc: 'Tüketim: L/100km veya km/L' },
          { value: 'mi', label: 'Mil (mi)', desc: 'Tüketim: MPG-US veya MPG-UK' }
        ], s.distanceUnit, function (v) {
          var c = s.consumptionUnit;
          var nextConsumption = v === 'mi' && c.indexOf('MPG') !== 0
            ? (s.volumeUnit === 'galUK' ? 'MPG-UK' : 'MPG-US')
            : (v === 'km' && c.indexOf('MPG') === 0 ? 'L/100km' : c);
          if (!S.setMany({ distanceUnit: v, consumptionUnit: nextConsumption })) { toast('Ayar kaydedilemedi. Depolama alanını kontrol edip tekrar deneyin.'); return; }
          applyUnits(); toast('Mesafe birimi güncellendi');
        });
        break;
      case 'volume':
        openPicker('Hacim birimi', [
          { value: 'L', label: 'Litre (L)', desc: 'Metrik hacim birimi' },
          { value: 'galUS', label: 'ABD galonu (gal US)', desc: '1 gal US = 3,78541 L' },
          { value: 'galUK', label: 'İngiliz galonu (gal UK)', desc: '1 gal UK = 4,54609 L' }
        ], s.volumeUnit, function (v) {
          if (saveSetting('volumeUnit', v, 'Hacim birimi güncellendi', applyUnits)) {}
        });
        break;
      case 'consumption':
        var opts = s.distanceUnit === 'mi'
          ? [
              { value: 'MPG-US', label: 'MPG-US', desc: 'Mil / ABD galonu' },
              { value: 'MPG-UK', label: 'MPG-UK', desc: 'Mil / İngiliz galonu' }
            ]
          : [
              { value: 'L/100km', label: 'L/100km', desc: '100 km başına litre' },
              { value: 'km/L', label: 'km/L', desc: 'Litre başına kilometre' }
            ];
        openPicker('Tüketim birimi', opts, s.consumptionUnit, function (v) {
          saveSetting('consumptionUnit', v, 'Tüketim birimi güncellendi', applyUnits);
        });
        break;
      case 'weekstart':
        openPicker('Haftanın ilk günü', [
          { value: '1', label: 'Pazartesi', desc: 'Hafta pazartesi başlar' },
          { value: '0', label: 'Pazar', desc: 'Hafta pazar başlar' }
        ], String(s.weekStart), function (v) {
          saveSetting('weekStart', Number(v), 'Haftanın ilk günü: ' + (Number(v) === 0 ? 'Pazar' : 'Pazartesi'), applyUnits);
        });
        break;
      case 'currency':
        openPicker('Para birimi', Object.keys(S.CURRENCIES).map(function (k) {
          return { value: k, label: S.CURRENCIES[k].symbol + '  ' + S.CURRENCIES[k].name, desc: k };
        }), s.currency, function (v) { saveSetting('currency', v, 'Para birimi güncellendi', applyUnits); });
        break;
      case 'dateformat':
        openPicker('Tarih biçimi', S.DATE_FORMATS.map(function (f) {
          var save = S.get().dateFormat; S.set('dateFormat', f);
          var ex = S.formatDate('2026-04-18'); S.set('dateFormat', save);
          return { value: f, label: f, desc: 'Örnek: ' + ex };
        }), s.dateFormat, function (v) { saveSetting('dateFormat', v, 'Tarih biçimi güncellendi', applyUnits); });
        break;
      case 'defaultview':
        openPicker('Varsayılan sayfa', ['home', 'timeline', 'stats', 'vehicles', 'trips', 'calculator', 'reports']
          .map(function (v) { return { value: v, label: viewLabel(v) }; }), s.defaultView,
          function (v) { saveSetting('defaultView', v, 'Varsayılan sayfa: ' + viewLabel(v)); });
        break;
      case 'toggle-reminder':
        if (!saveSetting('autoBackupReminder', !s.autoBackupReminder, null, render)) break; break;
      case 'toggle-guards':
        if (!saveSetting('dataGuards', !s.dataGuards, !s.dataGuards ? 'Veri giriş uyarıları açık' : 'Veri giriş uyarıları kapalı', render)) break; break;
      case 'toggle-local-backup':
        if (!saveSetting('autoLocalBackup', !s.autoLocalBackup, !s.autoLocalBackup ? 'Otomatik yedek açık' : 'Otomatik yedek kapalı', render)) break; break;
      case 'local-backup-now': await doLocalBackup(); break;
      case 'retry-auto-backup': await retryAutoBackup(); break;
      case 'local-restore': await pickLocalRestore(id); break;
      case 'local-delete': await doLocalDelete(id); break;
      case 'backup-download': await doBackup('download'); break;
      case 'backup-restore': pickRestoreFile(); break;
      case 'ocr-download':
        if (window.YakitPWA && window.YakitPWA.precacheOcr) {
          toast('OCR dosyaları indiriliyor…');
          try { await window.YakitPWA.precacheOcr(); toast('OCR hazır'); }
          catch (e) { toast('İndirilemedi: ' + e.message); }
          refreshOcr();
        }
        break;
      case 'ocr-status': refreshOcr(); toast('Durum yenilendi'); break;
      case 'maintenance': if (window.switchView) window.switchView('maintenance'); break;
      case 'csv': if (window.downloadCSVReport) window.downloadCSVReport(); break;
      case 'theme': if (window.YakitTheme) YakitTheme.openPicker(); break;
      case 'toggle-notifications': if (window.YakitNotify) await YakitNotify.toggle(); break;
      case 'csv-import': if (window.YakitCSV) YakitCSV.open(); break;
      case 'budget': if (window.YakitBudget) YakitBudget.openSettings(); break;
      case 'recurring': if (window.YakitBudget) YakitBudget.openRecurring(); break;
      case 'station-compare': if (window.YakitStations) YakitStations.open(); break;
      case 'reset': if (window.resetDemoData) window.resetDemoData(); break;
      case 'licenses': window.open('./LICENSES.txt', '_blank'); break;
      // v11.0 — Bilgi / yasal ekranlar
      case 'pwa-settings-toggle':
        pwaSettingsExpanded = !pwaSettingsExpanded;
        render();
        if (pwaSettingsExpanded && window.YakitPWA) {
          window.YakitPWA.refreshStatus();
          window.YakitPWA.refreshOcrStatus();
        }
        break;
      case 'pwa-check-updates':
        if (window.YakitPWA && window.YakitPWA.checkForUpdates) window.YakitPWA.checkForUpdates();
        else toast('Güncelleme denetimi şu anda kullanılamıyor');
        break;
      case 'legal-help':
      case 'legal-changelog':
      case 'legal-about':
      case 'legal-eula':
      case 'legal-privacy':
      case 'legal-licenses':
        if (window.YakitLegal) window.YakitLegal.open(action.replace('legal-', ''));
        else window.open('./LICENSES.txt', '_blank');
        break;
    }
  }

  function applyUnits() {
    if (window.renderAll) window.renderAll();
    render();
  }

  async function doBackup(mode) {
    var btn = document.querySelector('[data-action="backup-' + mode + '"]');
    if (btn) btn.style.opacity = '0.5';
    try {
      toast('Yedek hazırlanıyor…');
      var r = mode === 'share' ? await S.shareBackup({ photos: true }) : await S.downloadBackup({ photos: true });
      var mb = (r.bytes / 1048576).toFixed(2);
      if (r.warning) toast('⚠️ ' + r.warning);
      else toast('Yedek hazır: ' + mb + ' MB · ' + r.photoCount + ' fotoğraf');
      render();
    } catch (e) {
      if (e && e.name === 'AbortError') toast('Paylaşım iptal edildi');
      else toast('Yedek alınamadı: ' + (e.message || e));
    } finally {
      if (btn) btn.style.opacity = '';
    }
  }

  async function doLocalBackup() {
    try {
      toast('Yedek alınıyor…');
      var r = await S.createLocalBackup('manual');
      if (r.warning) toast('⚠️ ' + r.warning);
      else toast('Yedek alındı ✓ ' + fmtBytes(r.bytes) + ' · ' + r.photoCount + ' fotoğraf');
      render();
    } catch (e) {
      toast('Yedek alınamadı: ' + (e.message || e));
    }
  }

  async function retryAutoBackup() {
    try {
      toast('Otomatik yedek tekrar deneniyor…');
      var r = await S.retryAutoBackup();
      if (r) toast('Otomatik yedek alındı ✓ ' + fmtBytes(r.bytes));
      else {
        var st = S.getAutoBackupStatus && S.getAutoBackupStatus();
        toast('Yedek alınamadı: ' + (st && st.error ? st.error : 'bilinmeyen hata'));
      }
      refreshLocalBackups(); renderReminder(); render();
    } catch (e) {
      toast('Yedek alınamadı: ' + (e.message || e));
    }
  }

  async function pickLocalRestore(id) {
    if (!id) return;
    try {
      var obj = await S.getLocalBackup(id);
      if (!obj) { toast('Yedek bulunamadı'); return; }
      pendingBackup = obj;
      showRestoreSummary(obj);
    } catch (e) { toast('Yedek okunamadı: ' + (e.message || e)); }
  }

  async function doLocalDelete(id) {
    if (!id) return;
    if (!window.confirm('Bu yedek silinsin mi?')) return;
    try {
      await S.deleteLocalBackup(id);
      toast('Yedek silindi');
      refreshLocalBackups();
    } catch (e) { toast('Silinemedi: ' + (e.message || e)); }
  }

  // Dosya ve uygulama içi yedek aynı özet/onay akışını kullanır
  function showRestoreSummary(obj) {
    var sum = S.summarizeBackup(obj);
    var when = sum.createdAt ? new Date(sum.createdAt).toLocaleString('tr-TR') : 'bilinmiyor';
    document.getElementById('settings-restore-summary').innerHTML =
      '<div class="text-[11px] text-slate-500 mb-2">Yedek tarihi: <b>' + esc(when) + '</b></div>' +
      '<div class="grid grid-cols-2 gap-2 text-[11px]">' +
      [['Araç', sum.vehicles], ['Dolum', sum.refuels], ['Gider', sum.expenses], ['Yolculuk', sum.trips], ['Fotoğraf', sum.photos]]
        .map(function (p) {
          return '<div class="bg-slate-50 rounded-lg px-2.5 py-1.5 flex justify-between"><span class="text-slate-500">' +
            p[0] + '</span><b class="text-slate-800">' + p[1] + '</b></div>';
        }).join('') + '</div>' +
      '<div class="mt-2 text-[10px] text-slate-500 flex items-start gap-1.5"><i class="fa-solid fa-shield-halved mt-0.5 text-emerald-600"></i>' +
      '<span>Onaylarsanız önce mevcut verilerinizin <b>güvenlik yedeği</b> alınır, sonra bu yedek geri yüklenir.</span></div>';
    document.getElementById('settings-restore-modal').classList.remove('hidden');
  }

  function pickRestoreFile() {
    var inp = document.getElementById('settings-restore-input');
    inp.value = '';
    inp.click();
  }

  async function onRestoreFile(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      var obj = await S.readBackupFile(file);
      pendingBackup = obj;
      showRestoreSummary(obj);
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  }

  async function confirmRestore() {
    if (!pendingBackup) return;
    var btn = document.getElementById('settings-restore-confirm');
    btn.disabled = true; btn.textContent = 'Geri yükleniyor…';
    try {
      var r = await S.restoreBackup(pendingBackup, { photos: true });
      document.getElementById('settings-restore-modal').classList.add('hidden');
      pendingBackup = null;
      var msg = 'Geri yüklendi: ' + r.summary.refuels + ' dolum, ' + r.photoCount + ' fotoğraf';
      if (r.safetyBackupId) msg += ' · önceki durum güvenlik yedeğinde';
      toast(msg);
      if (window.renderAll) window.renderAll();
      refreshLocalBackups(); renderReminder(); render();
    } catch (e) {
      toast('Geri yüklenemedi: ' + (e.message || e));
      refreshLocalBackups(); renderReminder();
    } finally {
      btn.disabled = false; btn.textContent = 'Geri yükle';
    }
  }

  function cancelRestore() {
    pendingBackup = null;
    document.getElementById('settings-restore-modal').classList.add('hidden');
  }

  // ---------- ARAÇ SİMGESİ SEÇİCİ ----------
  var iconTarget = null;   // { get: fn, set: fn }

  function openIconPicker(currentIcon, currentColor, onDone) {
    iconTarget = { icon: currentIcon || 'car', color: currentColor || 'slate', done: onDone };
    renderIconPicker();
    document.getElementById('vehicle-icon-modal').classList.remove('hidden');
  }

  function renderIconPicker() {
    var t = iconTarget;
    document.getElementById('vehicle-icon-preview').innerHTML =
      '<div class="w-16 h-16 rounded-full text-white flex items-center justify-center text-2xl" style="background:' +
      S.vehicleColor({ color: t.color }).bg + '"><i class="fa-solid fa-' + esc(t.icon) + '"></i></div>';

    document.getElementById('vehicle-icon-grid').innerHTML = S.VEHICLE_ICONS.map(function (i) {
      var on = i.id === t.icon;
      return '<button type="button" data-icon="' + i.id + '" title="' + esc(i.label) + '" class="aspect-square rounded-xl flex flex-col items-center justify-center gap-1 border transition ' +
        (on ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50') + '">' +
        '<i class="fa-solid fa-' + i.id + ' text-base"></i>' +
        '<span class="text-[8px] font-medium leading-none">' + esc(i.label) + '</span></button>';
    }).join('');

    document.getElementById('vehicle-color-row').innerHTML = S.VEHICLE_COLORS.map(function (c) {
      var on = c.id === t.color;
      return '<button type="button" data-color="' + c.id + '" title="' + esc(c.label) + '" class="w-8 h-8 rounded-full border-2 transition ' +
        (on ? 'border-slate-800 scale-110' : 'border-white') + '" style="background:' + c.bg + '"></button>';
    }).join('');
  }

  function initIconPicker() {
    var grid = document.getElementById('vehicle-icon-grid');
    var colors = document.getElementById('vehicle-color-row');
    if (!grid) return;
    grid.onclick = function (e) {
      var b = e.target.closest('button[data-icon]');
      if (!b) return;
      iconTarget.icon = b.dataset.icon; renderIconPicker();
    };
    colors.onclick = function (e) {
      var b = e.target.closest('button[data-color]');
      if (!b) return;
      iconTarget.color = b.dataset.color; renderIconPicker();
    };
    document.getElementById('vehicle-icon-save').onclick = function () {
      if (iconTarget && iconTarget.done) iconTarget.done(iconTarget.icon, iconTarget.color);
      document.getElementById('vehicle-icon-modal').classList.add('hidden');
    };
    document.getElementById('vehicle-icon-close').onclick = function () {
      document.getElementById('vehicle-icon-modal').classList.add('hidden');
    };
  }

  // ---------- yedek hatırlatması ----------
  function backupReminderDue() {
    var s = S.get();
    if (!s.autoBackupReminder) return false;
    var st = window.YakitApp && window.YakitApp.getState ? window.YakitApp.getState() : null;
    if (!st || !st.refuels || st.refuels.length < 3) return false;
    if (!s.lastBackupAt) return true;
    var days = (Date.now() - new Date(s.lastBackupAt).getTime()) / 86400000;
    return days >= 30;
  }

  function renderReminder() {
    var box = document.getElementById('backup-reminder');
    if (!box) return;
    var st = S && S.getAutoBackupStatus ? S.getAutoBackupStatus() : null;
    var s0 = S.get();
    if (st && st.ok === false && s0.autoLocalBackup) {
      box.innerHTML = '<div class="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-center gap-3">' +
        '<i class="fa-solid fa-triangle-exclamation text-rose-500"></i>' +
        '<div class="flex-1 min-w-0"><div class="text-[12px] font-semibold text-rose-900">Otomatik yedek alınamadı</div>' +
        '<div class="text-[10px] text-rose-700">' + esc(st.error || 'Bilinmeyen hata') + '</div></div>' +
        '<button type="button" onclick="YakitSettingsUI.retryAutoBackup()" class="shrink-0 bg-rose-600 text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg">Tekrar dene</button>' +
        '</div>';
      box.classList.remove('hidden');
      return;
    }
    if (backupReminderDue()) {
      var s = S.get();
      box.innerHTML = '<div class="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex items-center gap-3">' +
        '<i class="fa-solid fa-triangle-exclamation text-amber-500"></i>' +
        '<div class="flex-1 min-w-0"><div class="text-[12px] font-semibold text-amber-900">Yedek almanız önerilir</div>' +
        '<div class="text-[10px] text-amber-700">' + (s.lastBackupAt ? 'Son yedek 30 günden eski.' : 'Henüz hiç yedek almadınız.') + '</div></div>' +
        '<button type="button" onclick="YakitSettingsUI.quickBackup()" class="shrink-0 bg-amber-500 text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg">Yedek al</button>' +
        '</div>';
      box.classList.remove('hidden');
    } else {
      box.classList.add('hidden');
    }
  }

  async function quickBackup() { await doBackup('download'); renderReminder(); }

  // ---------- kurulum ----------
  function init() {
    var host = document.getElementById('settings-body');
    if (!host) return;
    host.addEventListener('click', function (e) {
      var groupButton = e.target.closest('[data-group-toggle]');
      if (groupButton) {
        var key = groupButton.dataset.groupToggle;
        expandedGroups[key] = !expandedGroups[key];
        groupButton.setAttribute('aria-expanded', expandedGroups[key] ? 'true' : 'false');
        var panel = host.querySelector('[data-group-panel="' + key + '"]');
        if (panel) panel.classList.toggle('hidden', !expandedGroups[key]);
        var chevron = groupButton.querySelector('.fa-chevron-down');
        if (chevron) chevron.classList.toggle('rotate-180', !!expandedGroups[key]);
        return;
      }
      var el = e.target.closest('[data-action]');
      if (el) handle(el.dataset.action, el.dataset.id);
    });
    document.getElementById('settings-picker-close').onclick = closePicker;
    document.getElementById('settings-restore-input').addEventListener('change', onRestoreFile);
    document.getElementById('settings-restore-confirm').onclick = confirmRestore;
    document.getElementById('settings-restore-cancel').onclick = cancelRestore;
    initIconPicker();
    // v10.1: Android saat seçicide saniye göstermesin (HH:MM)
    ['refuel-time', 'trip-start-time', 'trip-end-time'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.setAttribute('step', '60');
    });
    render();
    if (window.renderBottomNav) window.renderBottomNav();
    // v10: otomatik uygulama içi yedek (günde 1); hata olursa görünür uyarı
    if (S && S.maybeAutoBackup) {
      setTimeout(function () {
        S.maybeAutoBackup().then(function () {
          refreshLocalBackups(); renderReminder();
        }).catch(function () { renderReminder(); });
      }, 1500);
    }
  }

  function openGroup(title) {
    var key = String(title || 'Genel tercihler');
    if (SETTINGS_GROUPS.indexOf(key) === -1) key = 'Genel tercihler';
    activeGroup = key;
    Object.keys(expandedGroups).forEach(function (name) { expandedGroups[name] = name === key; });
    expandedGroups[key] = true;
    render();
    var section = document.querySelector('[data-group-section="' + key.replace(/"/g, '\\"') + '"]');
    if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  window.YakitSettingsUI = {
    openGroup: openGroup,
    openCityPicker: openCityPicker,
    render: render, init: init, handle: handle,
    openIconPicker: openIconPicker,
    renderReminder: renderReminder, backupReminderDue: backupReminderDue,
    quickBackup: quickBackup, closePicker: closePicker,
    refreshLocalBackups: refreshLocalBackups, retryAutoBackup: retryAutoBackup
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
