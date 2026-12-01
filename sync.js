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
      if (!raw) return null;
      var baseline = JSON.parse(raw);
      // Migrate the previous app-state key without losing its data.
      if (baseline && Object.prototype.hasOwnProperty.call(baseline, 'budgets/__app_state__')) {
        var legacy = baseline['budgets/__app_state__'];
        if (legacy && typeof legacy === 'object' &&
            (Object.prototype.hasOwnProperty.call(legacy, 'budgets') ||
             Object.prototype.hasOwnProperty.call(legacy, 'activeVehicleId'))) {
          if (!Object.prototype.hasOwnProperty.call(baseline, 'app_state/__app_state__')) {
            baseline['app_state/__app_state__'] = legacy;
          }
          delete baseline['budgets/__app_state__'];
        }
      }
      return baseline;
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
    // App-level state lives separately from actual budget records.
    map['app_state/__app_state__'] = {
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
    var app = map['app_state/__app_state__'] || map['budgets/__app_state__'];
    next.budgets = app && app.budgets && typeof app.budgets === 'object' ? app.budgets : {};
    if (app && app.activeVehicleId) next.activeVehicleId = app.activeVehicleId;
    if (!next.vehicles.some(function (v) { return v.id === next.activeVehicleId; })) {
      next.activeVehicleId = next.vehicles[0] ? next.vehicles[0].id : null;
    }
    return next;
  }
  function remoteToMap(rows) {
    var map = {}, revisions = {}, physical = {};
    (rows || []).forEach(function (row) {
      var physicalKey = row.collection + '/' + row.record_id;
      var isLegacyAppState = row.collection === 'budgets' &&
        row.record_id === '__app_state__' && row.data &&
        typeof row.data === 'object' &&
        (Object.prototype.hasOwnProperty.call(row.data, 'budgets') ||
         Object.prototype.hasOwnProperty.call(row.data, 'activeVehicleId'));
      var key = isLegacyAppState ? 'app_state/__app_state__' : physicalKey;
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        throw new Error('Bulutta aynı mantıksal kimliğe karşılık gelen birden fazla kayıt bulundu (' + key + '). Hiçbir kayıt değiştirilmedi.');
      }
      map[key] = row.data;
      revisions[key] = Number(row.revision);
      physical[key] = { collection: row.collection, record_id: row.record_id };
    });
    return { map: map, revisions: revisions, physical: physical };
  }
  function mergeAppState(local, remote, base, mergedVehicles) {
    local = local && typeof local === 'object' ? local : {};
    remote = remote && typeof remote === 'object' ? remote : {};
    base = base && typeof base === 'object' ? base : null;
    var localBudgets = local.budgets && typeof local.budgets === 'object' && !Array.isArray(local.budgets) ? local.budgets : {};
    var remoteBudgets = remote.budgets && typeof remote.budgets === 'object' && !Array.isArray(remote.budgets) ? remote.budgets : {};
    var baseBudgets = base && base.budgets && typeof base.budgets === 'object' && !Array.isArray(base.budgets) ? base.budgets : {};
    var budgets = {}, conflicts = [];
    var ids = new Set(Object.keys(localBudgets).concat(Object.keys(remoteBudgets), Object.keys(baseBudgets)));
    ids.forEach(function (id) {
      var hasLocal = Object.prototype.hasOwnProperty.call(localBudgets, id);
      var hasRemote = Object.prototype.hasOwnProperty.call(remoteBudgets, id);
      var hasBase = !!base && Object.prototype.hasOwnProperty.call(baseBudgets, id);
      var l = hasLocal ? localBudgets[id] : undefined;
      var r = hasRemote ? remoteBudgets[id] : undefined;
      var b = hasBase ? baseBudgets[id] : undefined;
      var localChanged = !same(l, b), remoteChanged = !same(r, b), chosen;
      if (!hasBase) {
        if (hasLocal && hasRemote && !same(l, r)) conflicts.push('app_state/budgets/' + id);
        else chosen = hasLocal ? l : r;
      } else if (localChanged && remoteChanged && !same(l, r)) {
        conflicts.push('app_state/budgets/' + id);
      } else {
        chosen = localChanged ? l : r;
      }
      if (chosen !== undefined) budgets[id] = chosen;
    });
    var validIds = new Set((mergedVehicles || []).map(function (vehicle) { return vehicle && vehicle.id; }).filter(Boolean));
    var localActive = local.activeVehicleId || null;
    var remoteActive = remote.activeVehicleId || null;
    var activeVehicleId = validIds.has(localActive) ? localActive :
      (validIds.has(remoteActive) ? remoteActive : ((mergedVehicles || [])[0] || {}).id || null);
    return { value: { budgets: budgets, activeVehicleId: activeVehicleId }, conflicts: conflicts };
  }
  function planMerge(local, remote, base) {
    var merged = {};
    var upserts = [], deletes = [], conflicts = [];
    var appKey = 'app_state/__app_state__';
    var keys = new Set(Object.keys(local).concat(Object.keys(remote), Object.keys(base || {})));
    keys.delete(appKey);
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
    var vehicles = Object.keys(merged).filter(function (key) { return key.indexOf('vehicles/') === 0; }).map(function (key) { return merged[key]; });
    var app = mergeAppState(local[appKey], remote[appKey], base && base[appKey], vehicles);
    conflicts = conflicts.concat(app.conflicts);
    merged[appKey] = app.value;
    if (!Object.prototype.hasOwnProperty.call(remote, appKey) || !same(app.value, remote[appKey])) {
      upserts.push({ collection: 'app_state', record_id: '__app_state__', data: app.value });
    }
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
  async function sha256(blob) {
    if (!window.crypto || !window.crypto.subtle) throw new Error('Fotoğraf güvenlik özeti hesaplanamıyor; HTTPS bağlantısını kontrol edin.');
    var digest = await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function validatePhotos(photos) {
    var allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
    (photos || []).forEach(function (photo) {
      if (!photo || photo.id == null || !(photo.blob instanceof Blob)) throw new Error('Yerel fotoğraf kaydı geçersiz.');
      var id = String(photo.id), type = photo.blob.type || 'image/jpeg';
      if (!id || id.length > 200 || /[\\/]/.test(id) || id === '.' || id === '..') throw new Error('Fotoğraf kimliği güvenli değil; aktarım durduruldu.');
      if (!allowed.includes(type) || photo.blob.size < 1 || photo.blob.size > 15 * 1024 * 1024) {
        throw new Error('Bir fotoğrafın türü veya boyutu bulut sınırlarını aşıyor (' + id + '). Hiçbir kayıt aktarılmadı.');
      }
    });
  }
  async function syncPhotos(client, user, localPhotos) {
    var remote = await client.from('user_photos').select('photo_id,storage_path,mime_type,metadata').eq('user_id', user.id);
    if (remote.error) throw remote.error;
    var remoteById = {};
    (remote.data || []).forEach(function (item) { remoteById[String(item.photo_id)] = item; });
    var localIds = new Set(), uploaded = 0, downloaded = 0;
    for (var i = 0; i < localPhotos.length; i++) {
      var photo = localPhotos[i], id = String(photo.id), path = user.id + '/' + id;
      localIds.add(id);
      var localHash = await sha256(photo.blob);
      var existing = remoteById[id];
      if (existing) {
        var remoteHash = existing.metadata && existing.metadata.sha256;
        if (!remoteHash) {
          var oldFile = await client.storage.from(BUCKET).download(existing.storage_path);
          if (oldFile.error) throw oldFile.error;
          remoteHash = await sha256(oldFile.data);
        }
        if (remoteHash !== localHash) {
          throw new Error('Bulutta ve cihazda aynı kimliğe sahip farklı bir fotoğraf var (' + id + '). Fotoğrafın üzerine yazılmadı.');
        }
        if (!(existing.metadata && existing.metadata.sha256)) {
          var stamped = await client.from('user_photos').update({ metadata: { sha256: localHash } })
            .eq('user_id', user.id).eq('photo_id', id);
          if (stamped.error) throw stamped.error;
        }
        continue;
      }
      var upload = await client.storage.from(BUCKET).upload(path, photo.blob, {
        upsert: false, contentType: photo.blob.type || 'image/jpeg'
      });
      if (upload.error) {
        // Önceki yarım kalmış aktarımda nesne yüklenmiş, metadata yazılamamış olabilir.
        var orphan = await client.storage.from(BUCKET).download(path);
        if (orphan.error) throw upload.error;
        if (await sha256(orphan.data) !== localHash) {
          throw new Error('Bulutta aynı kimliğe sahip farklı bir fotoğraf bulundu (' + id + '). Üzerine yazılmadı.');
        }
      }
      var meta = await client.from('user_photos').insert({
        user_id: user.id, photo_id: id, storage_path: path,
        mime_type: photo.blob.type || 'image/jpeg', byte_size: photo.blob.size,
        metadata: { sha256: localHash }
      });
      if (meta.error) {
        // Metadata daha önce başka bir cihaz tarafından eklenmişse güvenli biçimde tekrar oku.
        var check = await client.from('user_photos').select('metadata,storage_path').eq('user_id', user.id).eq('photo_id', id).maybeSingle();
        if (check.error || !check.data || !(check.data.metadata && check.data.metadata.sha256 === localHash)) throw meta.error;
      }
      uploaded++;
    }
    for (var j = 0; j < (remote.data || []).length; j++) {
      var item = remote.data[j], remoteId = String(item.photo_id);
      if (localIds.has(remoteId)) continue;
      var file = await client.storage.from(BUCKET).download(item.storage_path);
      if (file.error) throw file.error;
      var expectedHash = item.metadata && item.metadata.sha256;
      if (expectedHash && await sha256(file.data) !== expectedHash) {
        throw new Error('Buluttaki fotoğrafın bütünlük kontrolü başarısız (' + remoteId + ').');
      }
      await window.YakitApp.putPhoto(remoteId, file.data);
      localIds.add(remoteId);
      downloaded++;
    }
    return { uploaded: uploaded, downloaded: downloaded };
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
      var remoteState = remoteToMap(remoteResult.data || []);
      var remoteMap = remoteState.map;
      var plan = planMerge(localMap, remoteMap, base);
      // Move the legacy row in-place to the new collection after merge planning.
      Object.keys(remoteState.physical).forEach(function (key) {
        var physical = remoteState.physical[key];
        if (key === 'app_state/__app_state__' &&
            (physical.collection !== 'app_state' || physical.record_id !== '__app_state__') &&
            !plan.upserts.some(function (item) { return item.collection + '/' + item.record_id === key; })) {
          plan.upserts.push({ collection: 'app_state', record_id: '__app_state__', data: remoteMap[key] });
        }
      });
      if (plan.conflicts.length) {
        var names = plan.conflicts.slice(0, 6).join(', ');
        throw new Error('Çakışan kayıtlar bulundu (' + names + (plan.conflicts.length > 6 ? '…' : '') + '). Güvenlik için hiçbir bulut kaydı değiştirilmedi. Çakışma çözüm ekranı sonraki adımda eklenecek.');
      }
      // Fotoğrafları kayıt değişikliklerinden önce doğrula/aktar; mevcut nesneler asla körlemesine ezilmez.
      var localPhotos = await window.YakitApp.getAllPhotos();
      validatePhotos(localPhotos);
      var photoStats = await syncPhotos(client, user, localPhotos);
      // Fotoğraf aktarımı sırasında yerel kayıt değiştiyse kayıt yazımına başlamadan dur.
      var preWriteLocalMap = stateToMap(JSON.parse(JSON.stringify(window.YakitApp.getState())));
      if (!same(preWriteLocalMap, localMap)) throw new Error('Senkronizasyon sırasında cihaz kayıtları değişti. Bulut kayıtlarına dokunulmadı; tekrar deneyin.');
      // Optimistic concurrency: yalnızca okuduğumuz revision hâlâ güncelse kayıt yazılır.
      for (var i = 0; i < plan.upserts.length; i++) {
        var row = plan.upserts[i], key = row.collection + '/' + row.record_id;
        var payload = { user_id: user.id, collection: row.collection, record_id: row.record_id, data: row.data };
        if (Object.prototype.hasOwnProperty.call(remoteState.revisions, key)) {
          var existingKey = remoteState.physical[key] || { collection: row.collection, record_id: row.record_id };
          var updated = await client.from('user_records').update({
              collection: row.collection, record_id: row.record_id, data: row.data
            })
            .eq('user_id', user.id).eq('collection', existingKey.collection)
            .eq('record_id', existingKey.record_id).eq('revision', remoteState.revisions[key])
            .select('revision');
          if (updated.error) throw updated.error;
          if (!updated.data || updated.data.length !== 1) throw new Error('Bulut kaydı başka bir cihazda eşzamanlı değiştirildi (' + key + '). Hiçbir yeni sürümün üzerine yazılmadı; tekrar senkronize edin.');
        } else {
          var inserted = await client.from('user_records').insert(payload).select('revision');
          if (inserted.error) throw new Error('Buluta yeni kayıt eklenemedi (' + key + '): ' + inserted.error.message);
          if (!inserted.data || inserted.data.length !== 1) throw new Error('Bulut kaydı ekleme doğrulaması başarısız (' + key + ').');
        }
      }
      for (var d = 0; d < plan.deletes.length; d++) {
        var deleteKey = plan.deletes[d], parts = deleteKey.split('/');
        var deleted = await client.from('user_records').delete()
          .eq('user_id', user.id).eq('collection', parts[0])
          .eq('record_id', parts.slice(1).join('/')).eq('revision', remoteState.revisions[deleteKey])
          .select('record_id');
        if (deleted.error) throw deleted.error;
        if (!deleted.data || deleted.data.length !== 1) throw new Error('Silinmek üzere olan bulut kaydı başka bir cihazda değiştirildi (' + deleteKey + '). Kayıt korunarak işlem durduruldu.');
      }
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
