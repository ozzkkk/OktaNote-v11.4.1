/* Oktanote — isteğe bağlı, kayıt bazlı Supabase senkronizasyonu.
 * İlk aktarım öncesinde yerel güvenlik yedeği alır. Çakışmada hiçbir kayıt yazmaz.
 * Yerel veriler yalnızca kullanıcı açıkça etkinleştirip "Şimdi senkronize et" dediğinde aktarılır.
 */
(function () {
  'use strict';

  var ENABLED_KEY = 'oktanote-cloud-sync-enabled-v1';
  var BASELINE_PREFIX = 'oktanote-cloud-sync-baseline-v1:';
  var BUCKET = 'oktanote-private';
  var COLLECTIONS = ['vehicles', 'refuels', 'expenses', 'trips', 'reminders', 'recurring'];
  var busy = false;

  function enabled() { try { return localStorage.getItem(ENABLED_KEY) === 'true'; } catch (_) { return false; } }
  function setEnabled(value) { localStorage.setItem(ENABLED_KEY, value ? 'true' : 'false'); }
  function stable(value) {
    if (value === undefined) return '__undefined__';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    return '{' + Object.keys(value).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(value[k]); }).join(',') + '}';
  }
  function same(a, b) { return stable(a) === stable(b); }
  function baselineKey(uid) { return BASELINE_PREFIX + uid; }
  function readBaseline(uid) {
    try {
      var raw = localStorage.getItem(baselineKey(uid));
      return raw ? JSON.parse(raw) : null;
    } catch (_) { throw new Error('Bu cihazdaki senkronizasyon geçmişi okunamadı. Yerel veriler korunuyor.'); }
  }
  function writeBaseline(uid, value) {
    try { localStorage.setItem(baselineKey(uid), JSON.stringify(value)); }
    catch (_) { throw new Error('Senkronizasyon tamamlandı ancak cihaz geçmişi kaydedilemedi. Yeniden senkronize etmeden önce destek alın.'); }
  }
  function stateToMap(state) {
    var map = {};
    COLLECTIONS.forEach(function (collection) {
      (Array.isArray(state[collection]) ? state[collection] : []).forEach(function (record) {
        if (record && record.id != null) map[collection + '/' + String(record.id)] = record;
      });
    });
    map['budgets/__app_state__'] = {
      budgets: state.budgets && typeof state.budgets === 'object' ? state.budgets : {},
      activeVehicleId: state.activeVehicleId || null
    };
    return map;
  }
  function mapToState(map, original) {
    var next = Object.assign({}, original);
    COLLECTIONS.forEach(function (collection) {
      next[collection] = Object.keys(map).filter(function (key) { return key.indexOf(collection + '/') === 0; })
        .map(function (key) { return map[key]; });
    });
    var app = map['budgets/__app_state__'];
    next.budgets = app && app.budgets && typeof app.budgets === 'object' ? app.budgets : {};
    if (app && app.activeVehicleId) next.activeVehicleId = app.activeVehicleId;
    if (!next.vehicles.some(function (v) { return v.id === next.activeVehicleId; })) {
      next.activeVehicleId = next.vehicles[0] ? next.vehicles[0].id : null;
    }
    return next;
  }
  function remoteToMap(rows) {
    var map = {};
    (rows || []).forEach(function (row) { map[row.collection + '/' + row.record_id] = row.data; });
    return map;
  }
  function planMerge(local, remote, base) {
    var merged = {};
    var upserts = [], deletes = [], conflicts = [];
    var keys = new Set(Object.keys(local).concat(Object.keys(remote), Object.keys(base || {})));
    keys.forEach(function (key) {
      var l = Object.prototype.hasOwnProperty.call(local, key) ? local[key] : undefined;
      var r = Object.prototype.hasOwnProperty.call(remote, key) ? remote[key] : undefined;
      var hasBase = !!base && Object.prototype.hasOwnProperty.call(base, key);
      var b = hasBase ? base[key] : undefined;
      var lc = !same(l, b), rc = !same(r, b);
      var chosen;
      if (!hasBase) {
        if (l !== undefined && r !== undefined && !same(l, r)) conflicts.push(key);
        else chosen = l !== undefined ? l : r;
      } else if (lc && rc && !same(l, r)) {
        conflicts.push(key);
      } else if (lc) {
        chosen = l;
      } else {
        chosen = r;
      }
      if (chosen !== undefined) merged[key] = chosen;
      if (chosen !== undefined && (r === undefined || !same(chosen, r))) {
        var parts = key.split('/');
        upserts.push({ collection: parts[0], record_id: parts.slice(1).join('/'), data: chosen });
      } else if (chosen === undefined && r !== undefined && hasBase && lc && !rc) {
        deletes.push(key);
      }
    });
    return { merged: merged, upserts: upserts, deletes: deletes, conflicts: conflicts };
  }
  async function getClientAndUser() {
    if (!window.YakitAuth || !window.YakitAuth.getClient) throw new Error('Hesap bağlantısı henüz hazır değil.');
    var client = await window.YakitAuth.getClient();
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    var user = sessionResult.data.session && sessionResult.data.session.user;
    if (!user) throw new Error('Bulut senkronizasyonu için önce hesabınıza giriş yapın.');
    return { client: client, user: user };
  }
  async function syncPhotos(client, user) {
    if (!window.YakitApp || !window.YakitApp.getAllPhotos || !window.YakitApp.putPhoto) {
      throw new Error('Yerel fotoğraf deposuna erişilemiyor.');
    }
    var localPhotos = await window.YakitApp.getAllPhotos();
    var localIds = new Set();
    for (var i = 0; i < localPhotos.length; i++) {
      var photo = localPhotos[i];
      if (!photo || !photo.id || !(photo.blob instanceof Blob)) continue;
      var id = String(photo.id);
      localIds.add(id);
      var path = user.id + '/' + id;
      var upload = await client.storage.from(BUCKET).upload(path, photo.blob, {
        upsert: true, contentType: photo.blob.type || 'image/jpeg'
      });
      if (upload.error) throw upload.error;
      var meta = await client.from('user_photos').upsert({
        user_id: user.id, photo_id: id, storage_path: path,
        mime_type: photo.blob.type || 'image/jpeg', byte_size: photo.blob.size,
        metadata: {}
      }, { onConflict: 'user_id,photo_id' });
      if (meta.error) throw meta.error;
    }
    var remote = await client.from('user_photos').select('photo_id,storage_path,mime_type').eq('user_id', user.id);
    if (remote.error) throw remote.error;
    var downloaded = 0;
    for (var j = 0; j < (remote.data || []).length; j++) {
      var item = remote.data[j];
      if (localIds.has(String(item.photo_id))) continue;
      var file = await client.storage.from(BUCKET).download(item.storage_path);
      if (file.error) throw file.error;
      await window.YakitApp.putPhoto(String(item.photo_id), file.data);
      localIds.add(String(item.photo_id));
      downloaded++;
    }
    return { uploaded: localPhotos.length, downloaded: downloaded };
  }
  async function runSync() {
    if (busy) throw new Error('Senkronizasyon zaten çalışıyor.');
    if (!enabled()) throw new Error('Önce bulut senkronizasyonunu etkinleştirin.');
    busy = true;
    try {
      var auth = await getClientAndUser();
      var client = auth.client, user = auth.user;
      if (!window.YakitApp || !window.YakitApp.getState || !window.YakitApp.replaceState) {
        throw new Error('Oktanote yerel veri arayüzü hazır değil.');
      }
      if (!window.YakitSettings || !window.YakitSettings.createLocalBackup) {
        throw new Error('Güvenlik yedeği oluşturulamıyor; senkronizasyon durduruldu.');
      }
      var backup = await window.YakitSettings.createLocalBackup('safety');
      if (backup && backup.warning) throw new Error('Fotoğraflı güvenlik yedeği eksik: ' + backup.warning + ' Bulut aktarımı yapılmadı.');
      var originalState = window.YakitApp.getState();
      var localMap = stateToMap(JSON.parse(JSON.stringify(originalState)));
      var base = readBaseline(user.id);
      var remoteResult = await client.from('user_records').select('collection,record_id,data,revision').eq('user_id', user.id);
      if (remoteResult.error) throw remoteResult.error;
      var remoteMap = remoteToMap(remoteResult.data || []);
      var plan = planMerge(localMap, remoteMap, base);
      if (plan.conflicts.length) {
        var names = plan.conflicts.slice(0, 6).join(', ');
        throw new Error('Çakışan kayıtlar bulundu (' + names + (plan.conflicts.length > 6 ? '…' : '') + '). Güvenlik için hiçbir bulut kaydı değiştirilmedi. Çakışma çözüm ekranı sonraki adımda eklenecek.');
      }
      // Önce bulut yazımları. Çakışma kontrolü tamamlanmadan hiçbir kayıt değiştirilmez.
      for (var i = 0; i < plan.upserts.length; i++) {
        var row = plan.upserts[i];
        var result = await client.from('user_records').upsert({
          user_id: user.id, collection: row.collection, record_id: row.record_id, data: row.data
        }, { onConflict: 'user_id,collection,record_id' });
        if (result.error) throw result.error;
      }
      for (var d = 0; d < plan.deletes.length; d++) {
        var parts = plan.deletes[d].split('/');
        var del = await client.from('user_records').delete().eq('user_id', user.id).eq('collection', parts[0]).eq('record_id', parts.slice(1).join('/'));
        if (del.error) throw del.error;
      }
      var photoStats = await syncPhotos(client, user);
      // Kullanıcı aktarım sırasında yeni bir kayıt girdiyse eski anlık görüntüyle
      // state'i değiştirme; sonraki turda güvenli biçimde yeniden uzlaştırılabilir.
      var latestLocalMap = stateToMap(JSON.parse(JSON.stringify(window.YakitApp.getState())));
      if (!same(latestLocalMap, localMap)) {
        throw new Error('Senkronizasyon sırasında cihazda yeni değişiklik yapıldı. Yerel kayıtlar korundu; tekrar senkronize edin.');
      }
      var mergedState = mapToState(plan.merged, originalState);
      if (!same(stateToMap(mergedState), stateToMap(originalState))) {
        window.YakitApp.replaceState(mergedState);
      }
      var finalMap = stateToMap(window.YakitApp.getState());
      writeBaseline(user.id, finalMap);
      return { backup: backup, uploaded: plan.upserts.length, downloaded: Object.keys(plan.merged).filter(function (k) { return !Object.prototype.hasOwnProperty.call(localMap, k); }).length, photos: photoStats };
    } finally { busy = false; }
  }
  function renderPanel() {
    var isOn = enabled();
    return '<section class="rounded-xl border border-slate-200 p-3 space-y-3">' +
      '<div class="flex items-center justify-between gap-3"><div><div class="text-sm font-semibold text-slate-800">Bulut senkronizasyonu</div>' +
      '<div class="text-xs text-slate-500 mt-1">' + (isOn ? 'Etkin · yalnızca siz başlattığınızda çalışır' : 'Kapalı · kayıtlar yalnızca bu cihazda') + '</div></div>' +
      '<span class="text-[10px] font-semibold rounded-full px-2 py-1 ' + (isOn ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500') + '">' + (isOn ? 'ETKİN' : 'KAPALI') + '</span></div>' +
      '<p class="text-xs leading-relaxed text-slate-500">Senkronizasyonu açtığınızda önce fotoğraflar dahil yerel güvenlik yedeği alınır. Kayıtlar kullanıcı hesabınıza özel alana aktarılır. Çakışma görülürse işlem durur; mevcut kayıtlar otomatik ezilmez.</p>' +
      '<button type="button" id="oktanote-cloud-sync-toggle" class="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-700">' + (isOn ? 'Senkronizasyonu kapat' : 'Bulut senkronizasyonunu etkinleştir') + '</button>' +
      (isOn ? '<button type="button" id="oktanote-cloud-sync-now" class="w-full rounded-xl bg-slate-800 px-3 py-2.5 text-sm font-semibold text-white">Şimdi senkronize et</button>' : '') +
      '<div id="oktanote-cloud-sync-status" role="status" aria-live="polite" class="text-xs text-slate-500"></div></section>';
  }
  function bindPanel(root) {
    var scope = root || document;
    var toggle = scope.querySelector('#oktanote-cloud-sync-toggle');
    var now = scope.querySelector('#oktanote-cloud-sync-now');
    var status = scope.querySelector('#oktanote-cloud-sync-status');
    function report(message, error) {
      if (!status) return;
      status.textContent = message;
      status.className = 'text-xs ' + (error ? 'text-rose-600' : 'text-slate-500');
    }
    if (toggle) toggle.addEventListener('click', async function () {
      if (enabled()) {
        if (!confirm('Bulut senkronizasyonu kapatılsın mı? Buluttaki kayıtlar ve bu cihazdaki veriler silinmez.')) return;
        setEnabled(false);
        if (window.YakitAuth) window.YakitAuth.open();
        return;
      }
      if (!confirm('Bulut senkronizasyonu etkinleştirilsin mi? Önce fotoğraflar dahil yerel güvenlik yedeği alınacak. Mevcut yerel kayıtlarınız silinmeyecek.')) return;
      try {
        setEnabled(true);
        report('Güvenli ilk senkronizasyon başlatılıyor…', false);
        var result = await runSync();
        if (window.showToast) window.showToast('Bulut senkronizasyonu etkinleştirildi.');
        if (window.YakitAuth) window.YakitAuth.open();
      } catch (e) {
        report(e.message || 'Senkronizasyon tamamlanamadı.', true);
      }
    });
    if (now) now.addEventListener('click', async function () {
      now.disabled = true; now.textContent = 'Senkronize ediliyor…';
      try {
        var result = await runSync();
        report('Tamamlandı. ' + result.uploaded + ' kayıt buluta gönderildi, ' + result.downloaded + ' kayıt alındı; ' + result.photos.uploaded + ' fotoğraf gönderildi, ' + result.photos.downloaded + ' fotoğraf alındı.', false);
      } catch (e) { report(e.message || 'Senkronizasyon tamamlanamadı.', true); }
      finally { now.disabled = false; now.textContent = 'Şimdi senkronize et'; }
    });
  }
  window.YakitSync = { isEnabled: enabled, renderPanel: renderPanel, bindPanel: bindPanel, syncNow: runSync };
})();
