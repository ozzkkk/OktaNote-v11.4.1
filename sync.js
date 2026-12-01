/* Oktanote — isteğe bağlı, kayıt bazlı Supabase senkronizasyonu.
 * Kullanıcı etkinleştirdiğinde açılışta ve uygulama çıkışında otomatik çalışır;
 * "Şimdi senkronize et" düğmesi elle eşitlemeyi de korur. İlk aktarım öncesinde
 * yerel güvenlik yedeği alır; çakışmada hiçbir kayıt üzerine yazılmaz.
 */
(function () {
  'use strict';

  var ENABLED_KEY = 'oktanote-cloud-sync-enabled-v1';
  var BASELINE_PREFIX = 'oktanote-cloud-sync-baseline-v1:';
  var PHOTO_BASELINE_PREFIX = 'oktanote-cloud-sync-photo-baseline-v1:';
  var CONFLICT_PREFIX = 'oktanote-cloud-sync-conflicts-v1:';
  var LAST_SYNC_PREFIX = 'oktanote-cloud-sync-last-success-v1:';
  var BUCKET = 'oktanote-private';
  var COLLECTIONS = ['vehicles', 'refuels', 'expenses', 'trips', 'reminders', 'recurring'];
  var busy = false;
  var activeSyncPromise = null;

  function enabled() { try { return localStorage.getItem(ENABLED_KEY) === 'true'; } catch (_) { return false; } }
  function setEnabled(value) { localStorage.setItem(ENABLED_KEY, value ? 'true' : 'false'); }
  function stable(value) {
    if (value === undefined) return '__undefined__';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    return '{' + Object.keys(value).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(value[k]); }).join(',') + '}';
  }
  function same(a, b) { return stable(a) === stable(b); }
  function conflictKey(uid) { return CONFLICT_PREFIX + uid; }
  function readConflictState(uid) {
    try { var raw = localStorage.getItem(conflictKey(uid)); return raw ? JSON.parse(raw) : null; }
    catch (_) { throw new Error('Bekleyen çakışma bilgisi okunamadı; hiçbir kayıt değiştirilmedi.'); }
  }
  function writeConflictState(uid, items) {
    var previous = readConflictState(uid), choices = {};
    (items || []).forEach(function (item) {
      var old = previous && previous.choices && previous.choices[item.key];
      if (old && old.fingerprint === item.fingerprint) choices[item.key] = old;
    });
    try { localStorage.setItem(conflictKey(uid), JSON.stringify({ createdAt: new Date().toISOString(), items: items || [], choices: choices })); }
    catch (_) { throw new Error('Çakışma bilgisi bu cihazda saklanamadı; kayıtlar korunuyor. Yerel depolama alanını kontrol edin.'); }
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function conflictValue(value) {
    return value === undefined ? 'Bu sürümde kayıt silinmiş.' : JSON.stringify(value, null, 2);
  }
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
  function photoBaselineKey(uid) { return PHOTO_BASELINE_PREFIX + uid; }
  function readPhotoBaseline(uid) {
    try {
      var raw = localStorage.getItem(photoBaselineKey(uid));
      if (!raw) return null;
      var ids = JSON.parse(raw);
      if (!Array.isArray(ids) || ids.some(function (id) { return typeof id !== 'string'; })) {
        throw new Error('invalid photo baseline');
      }
      return ids;
    } catch (_) { throw new Error('Fotoğraf senkronizasyon geçmişi okunamadı; fotoğraflar değiştirilmedi.'); }
  }
  function writePhotoBaseline(uid, ids) {
    try { localStorage.setItem(photoBaselineKey(uid), JSON.stringify(Array.from(new Set(ids || [])).sort())); }
    catch (_) { throw new Error('Fotoğraf senkronizasyon geçmişi kaydedilemedi; tekrar senkronize etmeden önce depolama alanını kontrol edin.'); }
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
  function mergeAppState(local, remote, base, mergedVehicles, resolutions) {
    local = local && typeof local === 'object' ? local : {};
    remote = remote && typeof remote === 'object' ? remote : {};
    base = base && typeof base === 'object' ? base : null;
    resolutions = resolutions || {};
    var localBudgets = local.budgets && typeof local.budgets === 'object' && !Array.isArray(local.budgets) ? local.budgets : {};
    var remoteBudgets = remote.budgets && typeof remote.budgets === 'object' && !Array.isArray(remote.budgets) ? remote.budgets : {};
    var baseBudgets = base && base.budgets && typeof base.budgets === 'object' && !Array.isArray(base.budgets) ? base.budgets : {};
    var budgets = {}, conflicts = [], conflictItems = [];
    var ids = new Set(Object.keys(localBudgets).concat(Object.keys(remoteBudgets), Object.keys(baseBudgets)));
    ids.forEach(function (id) {
      var hasLocal = Object.prototype.hasOwnProperty.call(localBudgets, id);
      var hasRemote = Object.prototype.hasOwnProperty.call(remoteBudgets, id);
      var hasBase = !!base && Object.prototype.hasOwnProperty.call(baseBudgets, id);
      var l = hasLocal ? localBudgets[id] : undefined;
      var r = hasRemote ? remoteBudgets[id] : undefined;
      var b = hasBase ? baseBudgets[id] : undefined;
      var localChanged = !same(l, b), remoteChanged = !same(r, b), chosen;
      var budgetKey = 'app_state/budgets/' + id;
      if (!hasBase) {
        if (hasLocal && hasRemote && !same(l, r)) {
          var firstFingerprint = stable({ local: l, remote: r, base: b });
          var firstChoice = resolutions[budgetKey];
          if (firstChoice && firstChoice.fingerprint === firstFingerprint) chosen = firstChoice.side === 'local' ? l : r;
          else { conflicts.push(budgetKey); conflictItems.push({ key: budgetKey, local: l, remote: r, base: b, fingerprint: firstFingerprint }); }
        } else chosen = hasLocal ? l : r;
      } else if (localChanged && remoteChanged && !same(l, r)) {
        var fingerprint = stable({ local: l, remote: r, base: b });
        var choice = resolutions[budgetKey];
        if (choice && choice.fingerprint === fingerprint) chosen = choice.side === 'local' ? l : r;
        else { conflicts.push(budgetKey); conflictItems.push({ key: budgetKey, local: l, remote: r, base: b, fingerprint: fingerprint }); }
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
    return { value: { budgets: budgets, activeVehicleId: activeVehicleId }, conflicts: conflicts, conflictItems: conflictItems };
  }
  function planMerge(local, remote, base, resolutions) {
    var merged = {};
    var upserts = [], deletes = [], conflicts = [], conflictItems = [];
    resolutions = resolutions || {};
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
        if (l !== undefined && r !== undefined && !same(l, r)) {
          var firstFingerprint = stable({ local: l, remote: r, base: b });
          var firstChoice = resolutions[key];
          if (firstChoice && firstChoice.fingerprint === firstFingerprint) chosen = firstChoice.side === 'local' ? l : r;
          else { conflicts.push(key); conflictItems.push({ key: key, local: l, remote: r, base: b, fingerprint: firstFingerprint }); }
        } else chosen = l !== undefined ? l : r;
      } else if (lc && rc && !same(l, r)) {
        var fingerprint = stable({ local: l, remote: r, base: b });
        var choice = resolutions[key];
        if (choice && choice.fingerprint === fingerprint) chosen = choice.side === 'local' ? l : r;
        else { conflicts.push(key); conflictItems.push({ key: key, local: l, remote: r, base: b, fingerprint: fingerprint }); }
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
    var app = mergeAppState(local[appKey], remote[appKey], base && base[appKey], vehicles, resolutions);
    conflicts = conflicts.concat(app.conflicts);
    conflictItems = conflictItems.concat(app.conflictItems);
    merged[appKey] = app.value;
    if (!Object.prototype.hasOwnProperty.call(remote, appKey) || !same(app.value, remote[appKey])) {
      upserts.push({ collection: 'app_state', record_id: '__app_state__', data: app.value });
    }
    return { merged: merged, upserts: upserts, deletes: deletes, conflicts: conflicts, conflictItems: conflictItems };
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
    var remote = await client.from('user_photos')
      .select('photo_id,storage_path,mime_type,metadata,deleted_at').eq('user_id', user.id);
    if (remote.error) throw remote.error;
    var remoteById = {};
    (remote.data || []).forEach(function (item) { remoteById[String(item.photo_id)] = item; });
    var previousIds = readPhotoBaseline(user.id);
    var localById = {};
    (localPhotos || []).forEach(function (photo) { localById[String(photo.id)] = photo; });

    // Only IDs known to have synced before can be interpreted as intentional local deletions.
    // A first-time device has no baseline, so its empty photo store never deletes cloud photos.
    if (previousIds) {
      for (var b = 0; b < previousIds.length; b++) {
        var missingId = previousIds[b], missingRemote = remoteById[missingId];
        if (!localById[missingId] && missingRemote && !missingRemote.deleted_at) {
          var tombstone = await client.from('user_photos')
            .update({ deleted_at: new Date().toISOString() })
            .eq('user_id', user.id).eq('photo_id', missingId).is('deleted_at', null);
          if (tombstone.error) throw tombstone.error;
          missingRemote.deleted_at = new Date().toISOString();
        }
      }
    }

    var localIds = new Set(), uploaded = 0, downloaded = 0;
    // A cloud tombstone is authoritative on every device, including a device that
    // still has the photo locally. Keep the metadata row so the ID cannot be re-uploaded.
    for (var r = 0; r < (remote.data || []).length; r++) {
      var deletedItem = remote.data[r], deletedId = String(deletedItem.photo_id);
      if (deletedItem.deleted_at && localById[deletedId]) {
        if (!window.YakitApp.deletePhoto) throw new Error('Bu uygulama sürümü fotoğraf silme eşitlemesini desteklemiyor.');
        await window.YakitApp.deletePhoto(deletedId);
        delete localById[deletedId];
      }
    }

    var activeLocal = Object.keys(localById).map(function (id) { return localById[id]; });
    for (var i = 0; i < activeLocal.length; i++) {
      var photo = activeLocal[i], id = String(photo.id), path = user.id + '/' + id;
      var existing = remoteById[id];
      if (existing && existing.deleted_at) {
        if (window.YakitApp.deletePhoto) await window.YakitApp.deletePhoto(id);
        delete localById[id];
        continue;
      }
      localIds.add(id);
      var localHash = await sha256(photo.blob);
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
        var check = await client.from('user_photos').select('metadata,storage_path,deleted_at')
          .eq('user_id', user.id).eq('photo_id', id).maybeSingle();
        if (check.error || !check.data || check.data.deleted_at ||
            !(check.data.metadata && check.data.metadata.sha256 === localHash)) throw meta.error;
      }
      uploaded++;
    }
    for (var j = 0; j < (remote.data || []).length; j++) {
      var item = remote.data[j], remoteId = String(item.photo_id);
      if (item.deleted_at || localIds.has(remoteId)) continue;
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
    return { uploaded: uploaded, downloaded: downloaded, photoIds: Array.from(localIds) };
  }
  async function runSyncInternal() {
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
      var pendingConflictState = readConflictState(user.id);
      var resolutions = pendingConflictState && pendingConflictState.choices ? pendingConflictState.choices : {};
      var plan = planMerge(localMap, remoteMap, base, resolutions);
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
        writeConflictState(user.id, plan.conflictItems);
        var names = plan.conflicts.slice(0, 6).join(', ');
        throw new Error('Çakışan kayıtlar bulundu (' + names + (plan.conflicts.length > 6 ? '…' : '') + '). Aşağıdan her kayıt için korunacak sürümü seçin. Hiçbir kayıt üzerine yazılmadı.');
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
      writePhotoBaseline(user.id, photoStats.photoIds);
      try { localStorage.setItem(LAST_SYNC_PREFIX + user.id, new Date().toISOString()); } catch (_) {}
      try { localStorage.removeItem(conflictKey(user.id)); } catch (_) {}
      return { backup: backup, uploaded: plan.upserts.length, downloaded: Object.keys(plan.merged).filter(function (k) { return !Object.prototype.hasOwnProperty.call(localMap, k); }).length, photos: photoStats };
    } finally { busy = false; }
  }
  // Aynı anda manuel, açılış ve çıkış tetiklenirse tek aktarım yürütülür.
  // Çıkış akışı devam eden aktarımın sonucunu bekler; ikinci bir eşitleme başlatmaz.
  function runSync() {
    if (activeSyncPromise) return activeSyncPromise;
    var task = runSyncInternal();
    activeSyncPromise = task;
    task.then(function () {
      if (activeSyncPromise === task) activeSyncPromise = null;
    }, function () {
      if (activeSyncPromise === task) activeSyncPromise = null;
    });
    return task;
  }

  function lastSyncLabel() {
    try {
      var c = window.YakitAuth && window.YakitAuth.getSession;
      if (!c) return 'Son senkronizasyon bilgisi alınamadı.';
      return '';
    } catch (_) { return ''; }
  }
  async function readLastSyncLabel() {
    try {
      var auth = await getClientAndUser();
      var value = localStorage.getItem(LAST_SYNC_PREFIX + auth.user.id);
      if (!value) return 'Henüz senkronizasyon yapılmadı.';
      var date = new Date(value);
      if (!isFinite(date.getTime())) return 'Son senkronizasyon zamanı bilinmiyor.';
      return 'Son senkronizasyon: ' + date.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
    } catch (_) { return 'Son senkronizasyon bilgisi alınamadı.'; }
  }
  async function autoSync(reason) {
    if (!enabled() || busy) return { skipped: true };
    try {
      // A device may keep the sync preference after sign-out; do not show an error
      // or attempt account-scoped transfers until a user signs in again.
      await getClientAndUser();
      var result = await runSync();
      if (window.showToast && reason === 'startup') window.showToast('Otomatik senkronizasyon tamamlandı.');
      return result;
    } catch (error) {
      if (window.showToast && reason === 'startup') window.showToast('Otomatik senkronizasyon tamamlanamadı: ' + (error.message || 'Bağlantıyı kontrol edin.'));
      throw error;
    }
  }
  async function syncBeforeExit() {
    if (!enabled()) return { skipped: true };
    // Çıkış menüsünde devam eden bir aktarım varsa onun bitmesini bekle.
    pageHideSyncStarted = true;
    try { return await runSync(); }
    catch (error) { pageHideSyncStarted = false; throw error; }
  }
  var pageHideSyncStarted = false;
  function bestEffortPageHideSync() {
    if (pageHideSyncStarted || !enabled() || busy) return;
    pageHideSyncStarted = true;
    runSync().catch(function (error) { console.warn('Kapanış senkronizasyonu tamamlanamadı:', error); });
  }

  function renderPanel() {
    var isOn = enabled();
    return '<section class="rounded-xl border border-slate-200 p-3 space-y-3">' +
      '<div class="flex items-center justify-between gap-3"><div><div class="text-sm font-semibold text-slate-800">Bulut senkronizasyonu</div>' +
      '<div class="text-xs text-slate-500 mt-1">' + (isOn ? 'Etkin · açılışta ve çıkışta otomatik' : 'Kapalı · kayıtlar yalnızca bu cihazda') + '</div></div>' +
      '<span class="text-[10px] font-semibold rounded-full px-2 py-1 ' + (isOn ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500') + '">' + (isOn ? 'ETKİN' : 'KAPALI') + '</span></div>' +
      '<p class="text-xs leading-relaxed text-slate-500">Etkinleştirildiğinde uygulama açılırken ve uygulama içindeki çıkış işlemi sırasında otomatik eşitlenir. İsterseniz aşağıdaki düğmeyle elle de başlatabilirsiniz. Her aktarım öncesinde fotoğraflar dahil yerel güvenlik yedeği alınır; çakışmada mevcut kayıtlar otomatik ezilmez.</p>' +
      '<button type="button" id="oktanote-cloud-sync-toggle" class="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-700">' + (isOn ? 'Senkronizasyonu kapat' : 'Bulut senkronizasyonunu etkinleştir') + '</button>' +
      (isOn ? '<button type="button" id="oktanote-cloud-sync-now" class="w-full rounded-xl bg-slate-800 px-3 py-2.5 text-sm font-semibold text-white">Şimdi senkronize et</button>' : '') +
      (isOn ? '<div id="oktanote-cloud-sync-last" class="text-[11px] text-slate-500 text-center">Son senkronizasyon bilgisi yükleniyor…</div>' : '') +
      '<div id="oktanote-cloud-sync-status" role="status" aria-live="polite" class="text-xs text-slate-500"></div>' +
      '<div id="oktanote-cloud-conflicts" class="space-y-3"></div></section>';
  }
  function bindPanel(root) {
    var scope = root || document;
    var toggle = scope.querySelector('#oktanote-cloud-sync-toggle');
    var now = scope.querySelector('#oktanote-cloud-sync-now');
    var status = scope.querySelector('#oktanote-cloud-sync-status');
    var lastSync = scope.querySelector('#oktanote-cloud-sync-last');
    if (lastSync) readLastSyncLabel().then(function (label) { lastSync.textContent = label; });
    function report(message, error) {
      if (!status) return;
      status.textContent = message;
      status.className = 'text-xs ' + (error ? 'text-rose-600' : 'text-slate-500');
    }
    var conflictBox = scope.querySelector('#oktanote-cloud-conflicts');
    async function refreshConflicts() {
      if (!conflictBox) return;
      try {
        var authInfo = await getClientAndUser();
        var pending = readConflictState(authInfo.user.id);
        if (!pending || !pending.items || !pending.items.length) { conflictBox.innerHTML = ''; return; }
        var selected = pending.choices || {};
        var allChosen = pending.items.every(function (item) { return selected[item.key] && selected[item.key].fingerprint === item.fingerprint; });
        conflictBox.innerHTML = '<div class="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-3">' +
          '<div class="text-sm font-bold text-amber-900">Çakışan kayıtlar · kararınız gerekiyor</div>' +
          '<p class="text-xs text-amber-800">Her kayıt için iki sürümü karşılaştırın. Seçiminiz yalnızca bu kayıt için uygulanır; diğer kayıtlar korunur.</p>' +
          pending.items.map(function (item) {
            var choice = selected[item.key] && selected[item.key].fingerprint === item.fingerprint ? selected[item.key].side : '';
            return '<article class="rounded-lg border border-amber-100 bg-white p-2.5 space-y-2">' +
              '<div class="text-xs font-bold text-slate-800">' + escapeHtml(item.key) + '</div>' +
              '<details class="text-[11px] text-slate-600"><summary class="cursor-pointer font-semibold">İki sürümü karşılaştır</summary>' +
              '<div class="grid grid-cols-1 gap-2 mt-2"><div><div class="font-bold text-blue-700">Bu cihazdaki sürüm</div><pre class="whitespace-pre-wrap break-all rounded bg-slate-50 p-2">' + escapeHtml(conflictValue(item.local)) + '</pre></div>' +
              '<div><div class="font-bold text-violet-700">Buluttaki sürüm</div><pre class="whitespace-pre-wrap break-all rounded bg-slate-50 p-2">' + escapeHtml(conflictValue(item.remote)) + '</pre></div></div></details>' +
              '<div class="grid grid-cols-2 gap-2"><button type="button" data-conflict-key="' + escapeHtml(item.key) + '" data-conflict-side="local" class="rounded-lg px-2 py-2 text-xs font-semibold ' + (choice === 'local' ? 'bg-blue-700 text-white' : 'bg-blue-50 text-blue-800') + '">Bu cihazdakini koru</button>' +
              '<button type="button" data-conflict-key="' + escapeHtml(item.key) + '" data-conflict-side="remote" class="rounded-lg px-2 py-2 text-xs font-semibold ' + (choice === 'remote' ? 'bg-violet-700 text-white' : 'bg-violet-50 text-violet-800') + '">Buluttakini koru</button></div></article>';
          }).join('') +
          '<button type="button" id="oktanote-cloud-conflicts-apply" ' + (allChosen ? '' : 'disabled') + ' class="w-full rounded-xl px-3 py-2.5 text-sm font-semibold ' + (allChosen ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-400') + '">Seçimleri uygula ve senkronize et</button>' +
          '<p class="text-[11px] text-amber-800">Seçim yapmadan bu panelden çıkabilirsiniz. Çakışma kararları bu cihazda saklanır; uygulamayı kapatıp açsanız da kaybolmaz.</p></div>';
      } catch (e) { if (conflictBox) conflictBox.textContent = e.message || 'Çakışma bilgisi okunamadı.'; }
    }
    if (conflictBox) {
      conflictBox.addEventListener('click', async function (event) {
        var button = event.target.closest('button');
        if (!button) return;
        if (button.id === 'oktanote-cloud-conflicts-apply') {
          button.disabled = true; button.textContent = 'Seçimler uygulanıyor…';
          try {
            var result = await runSync();
            report('Çakışmalar çözüldü. ' + result.uploaded + ' kayıt buluta gönderildi, ' + result.downloaded + ' kayıt alındı; ' + result.photos.uploaded + ' fotoğraf gönderildi, ' + result.photos.downloaded + ' fotoğraf alındı.', false);
            await refreshConflicts();
          } catch (e) { report(e.message || 'Çakışma çözülemedi.', true); await refreshConflicts(); }
          return;
        }
        var key = button.getAttribute('data-conflict-key'), side = button.getAttribute('data-conflict-side');
        if (!key || (side !== 'local' && side !== 'remote')) return;
        try {
          var info = await getClientAndUser(), pending = readConflictState(info.user.id);
          var item = pending && pending.items.find(function (entry) { return entry.key === key; });
          if (!item) throw new Error('Çakışma artık güncel değil. Yeniden senkronize edin.');
          pending.choices = pending.choices || {};
          pending.choices[key] = { side: side, fingerprint: item.fingerprint };
          localStorage.setItem(conflictKey(info.user.id), JSON.stringify(pending));
          await refreshConflicts();
        } catch (e) { report(e.message || 'Seçim kaydedilemedi.', true); }
      });
      refreshConflicts();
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
        await refreshConflicts();
      }
    });
    if (now) now.addEventListener('click', async function () {
      now.disabled = true; now.textContent = 'Senkronize ediliyor…';
      try {
        var result = await runSync();
        report('Tamamlandı. ' + result.uploaded + ' kayıt buluta gönderildi, ' + result.downloaded + ' kayıt alındı; ' + result.photos.uploaded + ' fotoğraf gönderildi, ' + result.photos.downloaded + ' fotoğraf alındı.', false);
        if (lastSync) readLastSyncLabel().then(function (label) { lastSync.textContent = label; });
      } catch (e) { report(e.message || 'Senkronizasyon tamamlanamadı.', true); await refreshConflicts(); }
      finally { now.disabled = false; now.textContent = 'Şimdi senkronize et'; }
    });
  }
  window.addEventListener('pagehide', bestEffortPageHideSync);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') bestEffortPageHideSync();
    else pageHideSyncStarted = false;
  });
  window.YakitSync = { isEnabled: enabled, renderPanel: renderPanel, bindPanel: bindPanel, syncNow: runSync, autoSync: autoSync, syncBeforeExit: syncBeforeExit };
})();
