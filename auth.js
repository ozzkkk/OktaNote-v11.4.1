/* Oktanote — Supabase e-posta hesabı (v12.1)
 * Yalnızca kimlik doğrulama sağlar; bu modül yerel kayıtları/fotoğrafları
 * okumaz, değiştirmez veya buluta yüklemez. Senkronizasyon ayrı ve isteğe bağlıdır.
 */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://rhlfazkfadenjyvlpika.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_NP8-bKAtVctcOuHlXDN-MA_q-1icwHC';
  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/dist/umd/supabase.js';
  var STORAGE_KEY = 'oktanote-supabase-auth-v1';
  var MODAL_ID = 'oktanote-auth-modal';
  var clientPromise = null;
  var client = null;
  var subscription = null;
  var recoveryMode = false;
  var busy = false;

  function ui() { return window.OktanoteUI; }
  function esc(value) { return ui() ? ui().esc(value) : String(value || '').replace(/[&<>"']/g, ''); }
  function status(message, isError) {
    var el = document.getElementById('oktanote-auth-status');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'text-xs mt-3 ' + (isError ? 'text-rose-600' : 'text-slate-600');
  }
  function setBusy(value) {
    busy = !!value;
    var buttons = document.querySelectorAll('#' + MODAL_ID + ' button[data-auth-submit]');
    buttons.forEach(function (button) {
      button.disabled = busy;
      button.classList.toggle('opacity-50', busy);
    });
  }
  function loadSdk() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    if (clientPromise) return clientPromise;
    clientPromise = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-oktanote-supabase-sdk]');
      var script = existing || document.createElement('script');
      script.src = SDK_URL;
      script.async = true;
      script.setAttribute('data-oktanote-supabase-sdk', 'true');
      script.onload = function () {
        if (window.supabase && window.supabase.createClient) resolve(window.supabase);
        else reject(new Error('Supabase kütüphanesi yüklenemedi.'));
      };
      script.onerror = function () {
        clientPromise = null;
        reject(new Error('Supabase bağlantısı kurulamadı. İnternet bağlantınızı kontrol edin.'));
      };
      if (!existing) document.head.appendChild(script);
      else if (window.supabase && window.supabase.createClient) resolve(window.supabase);
    });
    return clientPromise;
  }
  async function getClient() {
    if (client) return client;
    var sdk = await loadSdk();
    client = sdk.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: STORAGE_KEY
      }
    });
    if (!subscription) {
      var result = client.auth.onAuthStateChange(function (event, session) {
        if (event === 'PASSWORD_RECOVERY') recoveryMode = true;
        if (event === 'SIGNED_OUT') recoveryMode = false;
        renderDrawerMenu(session);
        if (!document.getElementById(MODAL_ID) || document.getElementById(MODAL_ID).classList.contains('hidden')) return;
        if (recoveryMode) renderPasswordUpdate();
        else renderAccount(session);
      });
      subscription = result.data && result.data.subscription;
    }
    return client;
  }
  function openModalShell(title, body) {
    if (!ui()) throw new Error('Uygulama arayüzü henüz hazır değil.');
    ui().open(MODAL_ID, title, body);
  }
  function baseNotice() {
    var syncOn = window.YakitSync && window.YakitSync.isEnabled();
    var note = syncOn
      ? 'Bulut senkronizasyonu açık; yalnızca siz elle başlattığınızda çalışır.'
      : 'Kayıtlarınız ve fotoğraflarınız cihazınızda kalır. Bulut senkronizasyonu varsayılan olarak kapalıdır.';
    return '<p class="text-xs leading-relaxed text-slate-500">' + note + '</p>' +
      '<div id="oktanote-auth-status" role="status" aria-live="polite" class="text-xs mt-3"></div>';
  }
  function renderLoading() {
    openModalShell('Oktanote hesabı', '<div class="py-8 text-center text-sm text-slate-500">Bağlantı hazırlanıyor…</div>' + baseNotice());
  }
  function renderDeleteAccountConfirm() {
    var body = '<div class="space-y-4">' +
      '<div class="rounded-xl border border-rose-200 bg-rose-50 p-3"><div class="font-bold text-rose-800 text-sm">Bu işlem geri alınamaz</div>' +
      '<p class="mt-1 text-xs leading-relaxed text-rose-700">Hesabınızı silmek istediğinize emin misiniz? Supabase bulutundaki tüm Oktanote kayıtlarınız ve fotoğraflarınız kalıcı olarak silinir. Bu cihazdaki yerel kayıtlarınız silinmez.</p></div>' +
      '<label class="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-xs text-slate-700"><input id="oktanote-delete-cloud-confirm" type="checkbox" class="mt-0.5 h-4 w-4 accent-rose-600"><span>Buluttaki tüm verilerimin ve fotoğraflarımın da silineceğini anladım ve onaylıyorum.</span></label>' +
      '<div class="grid grid-cols-2 gap-2"><button type="button" id="oktanote-delete-account-cancel" class="rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-700">İptal</button>' +
      '<button type="button" id="oktanote-delete-account-confirm" disabled class="rounded-xl bg-rose-600 px-3 py-3 text-sm font-bold text-white opacity-40">Hesabı sil</button></div>' +
      '<div id="oktanote-delete-account-status" role="status" aria-live="polite" class="text-xs text-slate-500"></div></div>';
    openModalShell('Hesabı sil', body);
    var check = document.getElementById('oktanote-delete-cloud-confirm');
    var confirmButton = document.getElementById('oktanote-delete-account-confirm');
    var cancelButton = document.getElementById('oktanote-delete-account-cancel');
    var statusEl = document.getElementById('oktanote-delete-account-status');
    check.addEventListener('change', function () {
      confirmButton.disabled = !check.checked || busy;
      confirmButton.classList.toggle('opacity-40', confirmButton.disabled);
    });
    cancelButton.addEventListener('click', function () { renderAccountFromCurrentSession(); });
    confirmButton.addEventListener('click', async function () {
      if (!check.checked || busy) return;
      try {
        setBusy(true);
        confirmButton.textContent = 'Bulut verileri siliniyor…';
        statusEl.textContent = 'Hesap ve bulut verileri güvenli biçimde siliniyor. Lütfen pencereyi kapatmayın.';
        var c = await getClient();
        var sessionResult = await c.auth.getSession();
        if (sessionResult.error) throw sessionResult.error;
        var session = sessionResult.data.session;
        if (!session || !session.access_token) throw new Error('Oturum bulunamadı. Yeniden giriş yapın.');
        var deletion = await c.functions.invoke('delete-account', {
          headers: { Authorization: 'Bearer ' + session.access_token },
          body: { confirmation: 'DELETE_MY_OKTANOTE_ACCOUNT' }
        });
        if (deletion.error) throw deletion.error;
        try { localStorage.removeItem('oktanote-cloud-sync-baseline-v1:' + session.user.id); } catch (_) {}
        try { localStorage.removeItem('oktanote-cloud-sync-conflicts-v1:' + session.user.id); } catch (_) {}
        try { localStorage.setItem('oktanote-cloud-sync-enabled-v1', 'false'); } catch (_) {}
        await c.auth.signOut({ scope: 'local' });
        if (window.OktanoteUI) window.OktanoteUI.close(MODAL_ID);
        renderDrawerMenu(null);
        if (window.showToast) window.showToast('Hesabınız ve buluttaki tüm Oktanote verileriniz silindi. Bu cihazdaki yerel kayıtlar korundu.');
      } catch (e) {
        statusEl.textContent = e.message || 'Hesap silinemedi. Bulut verileriniz korunuyor.';
        statusEl.className = 'text-xs text-rose-600';
        confirmButton.textContent = 'Tekrar dene';
      } finally { setBusy(false); }
    });
  }
  async function renderAccountFromCurrentSession() {
    var c = await getClient();
    var result = await c.auth.getSession();
    if (result.error) throw result.error;
    renderAccount(result.data.session);
  }

  function renderAccount(session) {
    if (!session || !session.user) { renderForm('signin'); return; }
    openModalShell('Oktanote hesabı',
      '<div class="space-y-4">' +
        '<div class="rounded-xl border border-emerald-100 bg-emerald-50 p-3">' +
          '<div class="text-sm font-semibold text-emerald-800">Oturum açık</div>' +
          '<div class="mt-1 text-xs text-emerald-700 break-all">' + esc(session.user.email || 'E-posta bilgisi yok') + '</div>' +
        '</div>' +
        '<p class="text-xs text-slate-500">Yerel kayıtlarınız bu cihazda korunur. Bulut senkronizasyonu yalnızca etkinleştirdiğinizde çalışır; etkinleştirildiğinde uygulama açılışında ve çıkışında otomatik eşitlenir.</p>' +
        (window.YakitSync ? window.YakitSync.renderPanel() : '') +
        '<button type="button" id="oktanote-auth-signout" class="w-full rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-600"><i class="fa-solid fa-right-from-bracket mr-2"></i>Oturumu kapat</button>' +
        '<button type="button" id="oktanote-auth-delete-account" class="w-full rounded-xl border border-rose-200 px-4 py-3 text-sm font-semibold text-rose-700"><i class="fa-solid fa-user-xmark mr-2"></i>Hesabı sil</button>' +
        baseNotice() +
      '</div>');
    var modal = document.getElementById(MODAL_ID);
    var header = modal && modal.querySelector('[data-modal-title]') && modal.querySelector('[data-modal-title]').parentElement;
    if (header && !header.querySelector('[data-auth-home]')) {
      var back = document.createElement('button');
      back.type = 'button'; back.setAttribute('data-auth-home','true');
      back.className = 'mr-2 inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100';
      back.innerHTML = '<i class="fa-solid fa-arrow-left"></i><span>Ana sayfa</span>';
      back.addEventListener('click', function () {
        if (window.OktanoteUI) window.OktanoteUI.close(MODAL_ID);
        if (typeof window.switchView === 'function') window.switchView('home');
      });
      header.insertBefore(back, header.firstChild);
    }
    var signout = document.getElementById('oktanote-auth-signout');
    if (signout) signout.addEventListener('click', function () { signOut(false); });
    var deleteAccount = document.getElementById('oktanote-auth-delete-account');
    if (deleteAccount) deleteAccount.addEventListener('click', renderDeleteAccountConfirm);
    if (window.YakitSync) window.YakitSync.bindPanel(modal);
  }
  function renderForm(mode, message) {
    recoveryMode = false;
    var signup = mode === 'signup';
    openModalShell(signup ? 'Oktanote hesabı oluştur' : 'Oktanote hesabına giriş',
      '<div class="space-y-3">' +
        '<div class="grid grid-cols-2 gap-2">' +
          '<button type="button" data-auth-mode="signin" class="rounded-xl border px-3 py-2 text-xs font-semibold ' + (!signup ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 text-slate-600') + '">Giriş yap</button>' +
          '<button type="button" data-auth-mode="signup" class="rounded-xl border px-3 py-2 text-xs font-semibold ' + (signup ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 text-slate-600') + '">Hesap oluştur</button>' +
        '</div>' +
        '<form id="oktanote-auth-form" class="space-y-3" novalidate>' +
          '<label class="block text-xs font-semibold text-slate-600" for="oktanote-auth-email">E-posta</label>' +
          '<input id="oktanote-auth-email" type="email" autocomplete="email" required maxlength="254" class="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm" placeholder="ornek@eposta.com">' +
          '<label class="block text-xs font-semibold text-slate-600" for="oktanote-auth-password">Şifre</label>' +
          '<div class="relative">' +
            '<input id="oktanote-auth-password" type="password" autocomplete="' + (signup ? 'new-password' : 'current-password') + '" required minlength="8" maxlength="72" class="w-full rounded-xl border border-slate-200 px-3 py-3 pr-20 text-sm" placeholder="En az 8 karakter">' +
            '<button type="button" id="oktanote-auth-password-toggle" aria-controls="oktanote-auth-password" aria-pressed="false" class="absolute inset-y-0 right-3 my-auto h-8 px-2 text-xs font-semibold text-blue-700">Göster</button>' +
          '</div>' +
          '<button type="submit" data-auth-submit class="w-full rounded-xl bg-slate-800 px-4 py-3 text-sm font-semibold text-white">' + (signup ? 'Hesap oluştur' : 'Giriş yap') + '</button>' +
        '</form>' +
        (!signup ? '<button type="button" id="oktanote-auth-forgot" class="text-xs font-semibold text-blue-700">Şifremi unuttum</button>' : '') +
        baseNotice() +
      '</div>');
    var form = document.getElementById('oktanote-auth-form');
    form.addEventListener('submit', function (event) { event.preventDefault(); submitForm(signup); });
    bindPasswordToggle('oktanote-auth-password', 'oktanote-auth-password-toggle');
    document.querySelectorAll('#' + MODAL_ID + ' [data-auth-mode]').forEach(function (button) {
      button.addEventListener('click', function () { renderForm(button.getAttribute('data-auth-mode')); });
    });
    var forgot = document.getElementById('oktanote-auth-forgot');
    if (forgot) forgot.addEventListener('click', sendPasswordReset);
    if (message) status(message, false);
  }
  function bindPasswordToggle(inputId, buttonId) {
    var input = document.getElementById(inputId);
    var button = document.getElementById(buttonId);
    if (!input || !button) return;
    button.addEventListener('click', function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.textContent = show ? 'Gizle' : 'Göster';
      button.setAttribute('aria-pressed', show ? 'true' : 'false');
      button.setAttribute('aria-label', show ? 'Şifreyi gizle' : 'Şifreyi göster');
      input.focus();
    });
  }
  function renderPasswordUpdate() {
    openModalShell('Yeni şifre belirle',
      '<form id="oktanote-auth-password-update" class="space-y-3">' +
        '<label class="block text-xs font-semibold text-slate-600" for="oktanote-auth-new-password">Yeni şifre</label>' +
        '<div class="relative">' +
          '<input id="oktanote-auth-new-password" type="password" minlength="8" maxlength="72" autocomplete="new-password" required class="w-full rounded-xl border border-slate-200 px-3 py-3 pr-20 text-sm" placeholder="En az 8 karakter">' +
          '<button type="button" id="oktanote-auth-new-password-toggle" aria-controls="oktanote-auth-new-password" aria-pressed="false" class="absolute inset-y-0 right-3 my-auto h-8 px-2 text-xs font-semibold text-blue-700">Göster</button>' +
        '</div>' +
        '<button type="submit" data-auth-submit class="w-full rounded-xl bg-slate-800 px-4 py-3 text-sm font-semibold text-white">Şifreyi güncelle</button>' +
        baseNotice() +
      '</form>');
    bindPasswordToggle('oktanote-auth-new-password', 'oktanote-auth-new-password-toggle');
    document.getElementById('oktanote-auth-password-update').addEventListener('submit', async function (event) {
      event.preventDefault();
      var password = document.getElementById('oktanote-auth-new-password').value;
      if (password.length < 8) { status('Şifre en az 8 karakter olmalıdır.', true); return; }
      try {
        setBusy(true);
        var c = await getClient();
        var result = await c.auth.updateUser({ password: password });
        if (result.error) throw result.error;
        recoveryMode = false;
        renderAccount(result.data.user ? { user: result.data.user } : (await c.auth.getSession()).data.session);
        status('Şifreniz güncellendi.', false);
      } catch (e) { status(e.message || 'Şifre güncellenemedi.', true); }
      finally { setBusy(false); }
    });
  }
  async function submitForm(signup) {
    if (busy) return;
    var email = (document.getElementById('oktanote-auth-email').value || '').trim();
    var password = document.getElementById('oktanote-auth-password').value || '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status('Geçerli bir e-posta adresi girin.', true); return; }
    if (password.length < 8 || password.length > 72) { status('Şifre 8–72 karakter arasında olmalıdır.', true); return; }
    try {
      setBusy(true);
      status(signup ? 'Hesap oluşturuluyor…' : 'Giriş yapılıyor…', false);
      var c = await getClient();
      var result = signup
        ? await c.auth.signUp({ email: email, password: password, options: { emailRedirectTo: window.location.origin + window.location.pathname } })
        : await c.auth.signInWithPassword({ email: email, password: password });
      if (result.error) throw result.error;
      if (signup && result.data.user && !result.data.session) {
        renderForm('signin', 'Kayıt oluşturuldu. E-posta adresinize gelen doğrulama bağlantısına tıklayın; ardından giriş yapabilirsiniz.');
      } else {
        renderAccount(result.data.session || (await c.auth.getSession()).data.session);
        status(signup ? 'Hesabınız oluşturuldu ve giriş yapıldı.' : 'Giriş başarılı.', false);
      }
    } catch (e) {
      status(e.message || 'İşlem tamamlanamadı. Bilgilerinizi kontrol edin.', true);
    } finally { setBusy(false); }
  }
  async function sendPasswordReset() {
    if (busy) return;
    var email = (document.getElementById('oktanote-auth-email').value || '').trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status('Şifre sıfırlama bağlantısı için e-posta adresinizi girin.', true); return; }
    try {
      setBusy(true);
      status('Şifre sıfırlama e-postası gönderiliyor…', false);
      var c = await getClient();
      var result = await c.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
      if (result.error) throw result.error;
      status('Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.', false);
    } catch (e) { status(e.message || 'Şifre sıfırlama e-postası gönderilemedi.', true); }
    finally { setBusy(false); }
  }
  function renderDrawerMenu(session) {
    var statusEl = document.getElementById('drawer-account-status');
    var emailEl = document.getElementById('drawer-account-email');
    var loginBtn = document.getElementById('drawer-account-open');
    var logoutBtn = document.getElementById('drawer-account-signout');
    if (!statusEl || !emailEl || !loginBtn || !logoutBtn) return;
    var user = session && session.user;
    statusEl.textContent = user ? 'Oturum açık' : 'Oturum kapalı';
    statusEl.className = 'text-[11px] font-semibold ' + (user ? 'text-emerald-700' : 'text-slate-500');
    emailEl.textContent = user ? (user.email || 'E-posta bilgisi yok') : 'Henüz giriş yapılmadı';
    loginBtn.classList.remove('hidden');
    var actionLabel = loginBtn.querySelector('#drawer-account-action-label');
    var actionIcon = loginBtn.querySelector('#drawer-account-action-icon');
    if (actionLabel) actionLabel.textContent = user ? 'Hesap ve bulut ayarları' : 'Giriş yap';
    if (actionIcon) actionIcon.className = user
      ? 'fa-solid fa-cloud-arrow-up w-5 mr-1 text-center'
      : 'fa-solid fa-right-to-bracket w-5 mr-1 text-center text-slate-500';
    logoutBtn.classList.toggle('hidden', !user);
  }
  async function refreshDrawerMenu() {
    try {
      var c = await getClient();
      var result = await c.auth.getSession();
      if (result.error) throw result.error;
      renderDrawerMenu(result.data.session);
    } catch (e) {
      var statusEl = document.getElementById('drawer-account-status');
      if (statusEl) { statusEl.textContent = 'Hesap bilgisi alınamadı'; statusEl.className = 'text-[11px] font-semibold text-rose-600'; }
    }
  }
  async function signOut(fromDrawer) {
    if (busy) return;
    try {
      setBusy(true);
      var c = await getClient();
      var result = await c.auth.signOut();
      if (result.error) throw result.error;
      if (fromDrawer) {
        renderDrawerMenu(null);
        if (window.showToast) window.showToast('Oturum kapatıldı. Cihazınızdaki kayıtlarınız korunuyor.');
      } else {
        renderForm('signin', 'Oturum kapatıldı. Cihazınızdaki kayıtlarınız korunuyor.');
      }
    } catch (e) {
      if (fromDrawer) { if (window.showToast) window.showToast(e.message || 'Oturum kapatılamadı.'); }
      else status(e.message || 'Oturum kapatılamadı.', true);
    } finally { setBusy(false); }
  }
  async function signOutFromMenu() { return signOut(true); }
  async function open() {
    try {
      renderLoading();
      var c = await getClient();
      var result = await c.auth.getSession();
      if (result.error) throw result.error;
      if (recoveryMode) renderPasswordUpdate();
      else renderAccount(result.data.session);
    } catch (e) {
      renderForm('signin', e.message || 'Hesap hizmetine bağlanılamadı.');
    }
  }

  async function openDeleteAccount() {
    var c = await getClient();
    var result = await c.auth.getSession();
    if (result.error) throw result.error;
    if (!result.data.session) { await open(); return; }
    renderDeleteAccountConfirm();
  }
  window.YakitAuth = { open: open, openDeleteAccount: openDeleteAccount, refreshDrawerMenu: refreshDrawerMenu, signOutFromMenu: signOutFromMenu, getClient: getClient, getSession: async function () {
    var c = await getClient();
    var result = await c.auth.getSession();
    if (result.error) throw result.error;
    return result.data.session;
  } };
})();