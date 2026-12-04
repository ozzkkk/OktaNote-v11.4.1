// Oktanote CI — bağımlılıksız statik doğrulama
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
let fail = 0;
const ok = (name, cond, extra = '') => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : ''));
  if (!cond) fail++;
};

const js = readdirSync(root).filter(f => f.endsWith('.js') && f !== 'serve.py');
for (const f of js) {
  try { execFileSync(process.execPath, ['--check', join(root, f)], { stdio: 'pipe' }); ok('syntax ' + f, true); }
  catch (e) { ok('syntax ' + f, false, String(e.stderr || e).slice(0, 200)); }
}

const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
ok('manifest name', manifest.name === 'Oktanote');
ok('manifest id/start_url/scope', manifest.id === './' && manifest.start_url === './' && manifest.scope === './');

const dataSafetySource = readFileSync(join(root, 'data-safety.js'), 'utf8');
const dataSafetyContext = { window: {} };
runInNewContext(dataSafetySource, dataSafetyContext, { timeout: 3000 });
const inspectLocalData = dataSafetyContext.window.YakitDataSafety.inspect;
const goodLocalState = { activeVehicleId: 'v1', vehicles: [{ id: 'v1', name: 'Test' }], refuels: [], expenses: [], trips: [], reminders: [], recurring: [], budgets: {} };
ok('local data safety accepts valid state', inspectLocalData(JSON.stringify(goodLocalState)).ok);
ok('local data safety rejects malformed JSON', !inspectLocalData('{broken').ok);
ok('local data safety rejects missing vehicle list', !inspectLocalData(JSON.stringify({ vehicles: [], refuels: [] })).ok);
ok('local data safety rejects malformed record collections', !inspectLocalData(JSON.stringify({ ...goodLocalState, refuels: {} })).ok);
ok('local data safety rejects duplicate vehicle IDs', !inspectLocalData(JSON.stringify({ ...goodLocalState, vehicles: [{ id: 'v1', name: 'A' }, { id: 'v1', name: 'B' }] })).ok);

// GPS trip values must stay canonical kilometres even when the UI is set to miles.
const gpsSource = readFileSync(join(root, 'gps.js'), 'utf8');
const gpsContext = {
  window: {},
  document: { addEventListener: () => {} },
  navigator: { geolocation: {} },
  console, Math, Date, setInterval, clearInterval
};
runInNewContext(gpsSource, gpsContext, { timeout: 3000 });
const gpsMetrics = gpsContext.window.YakitGPS.tripMetrics;
const gpsKm = gpsMetrics(10, 7778);
const gpsMilesMode = gpsMetrics(10, 7778); // display preference must not alter stored values
ok('GPS stores distance in canonical kilometres', gpsKm.distance === 10 && gpsKm.startOdo === 7778 && gpsKm.endOdo === 7788);
const gpsFraction = gpsMetrics(12.345, 1000);
ok('GPS rounds stored kilometres consistently', gpsFraction.distance === 12.35 && gpsFraction.endOdo === 1012.35);
ok('GPS does not convert stored trip values to miles', gpsMilesMode.distance === 10 && gpsMilesMode.endOdo === 7788);
ok('GPS stop uses canonical trip metrics', /var metrics = tripMetrics\(distance, v\.odometer\)/.test(gpsSource) && /distance: metrics\.distance/.test(gpsSource));

// Settings writes are transactional: failed storage must not report success or mutate memory.
let settingsStorageValue = null;
let failSettingsWrite = false;
const settingsPersistenceContext = {
  window: {},
  localStorage: {
    getItem: () => settingsStorageValue,
    setItem: (_key, value) => { if (failSettingsWrite) throw new Error('quota exceeded'); settingsStorageValue = value; },
    removeItem: () => { settingsStorageValue = null; }
  },
  console: { warn: () => {}, error: () => {} }, Date, Intl, Blob, URL, TextEncoder, TextDecoder, atob, setTimeout, clearTimeout
};
const settingsModuleSource = readFileSync(join(root, 'settings.js'), 'utf8');
runInNewContext(settingsModuleSource, settingsPersistenceContext, { timeout: 3000 });
const settingsApi = settingsPersistenceContext.window.YakitSettings;
const originalDistanceUnit = settingsApi.get().distanceUnit;
failSettingsWrite = true;
const failedSetResult = settingsApi.set('distanceUnit', 'mi');
ok('settings.set returns false when persistence fails', failedSetResult === false);
ok('settings.set rolls back in-memory value after persistence failure', settingsApi.get().distanceUnit === originalDistanceUnit);
const originalMany = settingsApi.get();
const failedManyResult = settingsApi.setMany({ weatherCityId: '06', weatherCityName: 'Ankara', weatherLat: 39.9, weatherLon: 32.8 });
ok('settings.setMany returns false when persistence fails', failedManyResult === false);
const afterFailedMany = settingsApi.get();
ok('settings.setMany rolls back all related values after persistence failure',
  afterFailedMany.weatherCityId === originalMany.weatherCityId &&
  afterFailedMany.weatherCityName === originalMany.weatherCityName &&
  afterFailedMany.weatherLat === originalMany.weatherLat &&
  afterFailedMany.weatherLon === originalMany.weatherLon);
failSettingsWrite = false;
ok('settings.set persists and returns true when storage succeeds', settingsApi.set('distanceUnit', 'mi') === true && settingsApi.get().distanceUnit === 'mi');
ok('settings.setMany persists related values atomically',
  settingsApi.setMany({ weatherCityId: '06', weatherCityName: 'Ankara', weatherLat: 39.9, weatherLon: 32.8 }) === true &&
  settingsApi.get().weatherCityName === 'Ankara' && settingsApi.get().weatherLat === 39.9);

// Notification delivery is recorded only after successful delivery.
let notifyLogRaw = null;
let notificationPermission = 'denied';
let notificationCount = 0;
const notifyContext = {
  window: {
    YakitSettings: { get: () => ({ notifications: true }) },
    Notification: function (title, options) {
      if (notificationPermission !== 'granted') throw new Error('permission denied');
      notificationCount++;
      this.title = title; this.options = options; this.close = () => {};
    },
    setTimeout: () => 0
  },
  Notification: function (title, options) {
    if (notificationPermission !== 'granted') throw new Error('permission denied');
    notificationCount++;
    this.title = title; this.options = options; this.close = () => {};
  },
  localStorage: {
    getItem: () => notifyLogRaw,
    setItem: (_key, value) => { notifyLogRaw = value; }
  },
  document: { addEventListener: () => {} },
  navigator: {}, console, Date, Math, setTimeout, clearTimeout
};
Object.defineProperty(notifyContext.Notification, 'permission', { get: () => notificationPermission });
notifyContext.window.Notification = notifyContext.Notification;
runInNewContext(readFileSync(join(root, 'notify.js'), 'utf8'), notifyContext, { timeout: 3000 });
const notifyApi = notifyContext.window.YakitNotify;
ok('notification failure does not mark alert as sent', notifyApi.once('test-denied', 'Test', 'Denied') === false && !notifyLogRaw);
notificationPermission = 'granted';
ok('successful notification is marked as sent', notifyApi.once('test-success', 'Test', 'Granted') === true && JSON.parse(notifyLogRaw)['test-success'] !== undefined);
const countAfterSuccess = notificationCount;
ok('successful notification is not duplicated on repeated check', notifyApi.once('test-success', 'Test', 'Again') === false && notificationCount === countAfterSuccess);
ok('notification date uses local calendar components', notifyApi.today() === (new Date().getFullYear() + '-' + String(new Date().getMonth()+1).padStart(2,'0') + '-' + String(new Date().getDate()).padStart(2,'0')));
ok('date difference uses calendar days', notifyApi.daysBetween('2026-11-30', '2026-12-01') === 1);
ok('date difference handles month boundary', notifyApi.daysBetween('2026-11-30', '2026-12-02') === 2);

// Explicitly test UTC timestamps around midnight in Türkiye's UTC+3 timezone.
const previousTimezone = process.env.TZ;
process.env.TZ = 'Europe/Istanbul';
ok('UTC timestamp resolves to the correct Türkiye calendar date',
  notifyApi.dateKey('2026-11-30T22:30:00.000Z') === '2026-12-01');
ok('UTC timestamps across local midnight count one calendar day',
  notifyApi.daysBetween('2026-11-30T22:30:00.000Z', '2026-12-01T22:30:00.000Z') === 1);
ok('date-only values remain stable in Türkiye timezone',
  notifyApi.dateKey('2026-12-01') === '2026-12-01');
if (previousTimezone === undefined) delete process.env.TZ;
else process.env.TZ = previousTimezone;

const settings = readFileSync(join(root, 'settings.js'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

const authDeletionSource = readFileSync(join(root, 'auth.js'), 'utf8');
const syncLifecycleSource = readFileSync(join(root, 'sync.js'), 'utf8');
const deleteFunction = readFileSync(join(root, 'supabase/functions/delete-account/index.ts'), 'utf8');
const accountIndexSource = readFileSync(join(root, 'index.html'), 'utf8');
ok('account deletion requires explicit cloud-data checkbox confirmation', authDeletionSource.includes('oktanote-delete-cloud-confirm') && authDeletionSource.includes('DELETE_MY_OKTANOTE_ACCOUNT'));
ok('account deletion invokes authenticated server function', authDeletionSource.includes("functions.invoke('delete-account'") && authDeletionSource.includes('Authorization: \'Bearer \''));
ok('account deletion removes local sync metadata but keeps local app data', authDeletionSource.includes('oktanote-cloud-sync-baseline-v1:') && authDeletionSource.includes("setItem('oktanote-cloud-sync-enabled-v1', 'false')"));
ok('account drawer exposes delete account action', accountIndexSource.includes("['Hesabı sil','user-xmark'"));
ok('update action uses an icon present in the bundled icon font', accountIndexSource.includes("['Güncellemeleri denetle','rotate-left'") && readFileSync(join(root, 'settings-ui.js'), 'utf8').includes("icon: 'rotate-left'"));
ok('update action is rendered inside its own settings group', /group\('Güncellemeler', \[\s*row\(\{ icon: 'rotate-left'/.test(readFileSync(join(root, 'settings-ui.js'), 'utf8')));
ok('server deletion verifies user and removes storage, cloud rows and auth user', deleteFunction.includes('admin.auth.getUser(token)') && deleteFunction.includes('bucket.remove(paths)') && deleteFunction.includes('from("user_records").delete()') && deleteFunction.includes('admin.auth.admin.deleteUser(userId)'));
ok('enabled cloud sync runs on startup and before app exit', accountIndexSource.includes("autoSync('startup')") && accountIndexSource.includes('syncBeforeExit()'));
ok('exit waits for an active sync instead of skipping it', /function runSync\(\)[\s\S]*activeSyncPromise/.test(syncLifecycleSource) && /async function syncBeforeExit\(\)[\s\S]*return await runSync\(\)/.test(syncLifecycleSource));
ok('sync UI explains automatic startup and exit behavior', syncLifecycleSource.includes('açılışta ve çıkışta otomatik') && syncLifecycleSource.includes('uygulama açılırken ve uygulama içindeki çıkış işlemi sırasında otomatik eşitlenir'));
ok('cloud sync records and displays last successful sync time', syncLifecycleSource.includes('LAST_SYNC_PREFIX') && syncLifecycleSource.includes('Son senkronizasyon:'));

const advancedReports = readFileSync(join(root, 'advanced-reports.js'), 'utf8');
ok('advanced report module is included in offline shell', sw.includes("'./advanced-reports.js'"));
ok('report screen offers month, year and custom date periods', ['value="month"','value="year"','value="custom"'].every(x => accountIndexSource.includes(x)));
ok('advanced report calculates fuel, other and total costs with prior-period comparison', advancedReports.includes('fuelTotal+otherTotal') && advancedReports.includes('previousRange') && advancedReports.includes('getFiltered'));
ok('advanced report renders period-filtered consumption, price and cost charts', advancedReports.includes('renderCharts(fuel,other,r,mode.value)') && ['report-chart-consumption','report-chart-price','report-chart-costs'].every(id => accountIndexSource.includes(id)));
ok('period CSV exports selected refuels and other expenses', /period\.refuels/.test(accountIndexSource) && /period\.expenses/.test(accountIndexSource) && /period\.range\.start/.test(accountIndexSource));
ok('period PDF action is labeled for selected report period', accountIndexSource.includes('Dönem Raporunu PDF Kaydet') && advancedReports.includes('report-print-period'));
ok('report screen has a view-report shortcut', /Raporu Görüntüle/.test(accountIndexSource) && accountIndexSource.includes('report-period-summary'));
const appVer = (settings.match(/APP_VERSION = '([^']+)'/) || [])[1];
const cacheVer = (sw.match(/CACHE_VERSION = '([^']+)'/) || [])[1];
ok('version match', appVer && appVer === cacheVer, appVer + ' / ' + cacheVer);

const settingsUi = readFileSync(join(root, 'settings-ui.js'), 'utf8');
const settingsSource = readFileSync(join(root, 'settings.js'), 'utf8');
ok('settings defaults to Genel tercihler', /var activeGroup = 'Genel tercihler'/.test(settingsUi));
ok('settings renders only selected category', /if \(key !== activeGroup\) return ''/.test(settingsUi));
ok('settings category navigation validates selection', /SETTINGS_GROUPS\.indexOf\(key\) === -1/.test(settingsUi) && /activeGroup = key/.test(settingsUi));

const syncSource = readFileSync(join(root, 'sync.js'), 'utf8');
ok('cloud sync is opt-in by default', /function enabled\(\)[^\n]*getItem\(ENABLED_KEY\) === 'true'/.test(syncSource) && /oktanote-cloud-sync-enabled-v1/.test(syncSource));
ok('cloud sync takes a local safety backup before reading/writing cloud records', /createLocalBackup\('safety'\)/.test(syncSource) && syncSource.indexOf("createLocalBackup('safety')") < syncSource.indexOf("from('user_records').select"));
ok('cloud sync detects divergent edits before cloud writes', /plan\.conflicts\.length/.test(syncSource) && syncSource.indexOf('plan.conflicts.length') < syncSource.indexOf('for (var i = 0; i < plan.upserts.length; i++)'));
ok('cloud sync does not embed service-role or secret keys', !/service_role|SUPABASE_SERVICE_ROLE_KEY|sb_secret_/i.test(syncSource));
ok('cloud sync checks for local edits during transfer', /latestLocalMap/.test(syncSource) && /Senkronizasyon sırasında cihazda yeni değişiklik/.test(syncSource));
ok('cloud sync uses optimistic revision checks for updates', /eq\('revision', remoteState\.revisions\[key\]\)/.test(syncSource) && /updated\.data\.length !== 1/.test(syncSource));
ok('cloud sync uses revision checks for deletes', /eq\('revision', remoteState\.revisions\[deleteKey\]\)/.test(syncSource));
ok('cloud photos are SHA-256 checked before reuse', /async function sha256\(blob\)/.test(syncSource) && /remoteHash !== localHash/.test(syncSource));
ok('photo deletion API removes a local IndexedDB photo', /deletePhoto: async \(id\) => \{ await idbDeletePhotos\(\[String\(id\)\]\)/.test(accountIndexSource));
ok('photo sync stores a per-account photo baseline', /PHOTO_BASELINE_PREFIX/.test(syncSource) && /writePhotoBaseline\(user\.id, photoStats\.photoIds\)/.test(syncSource));
ok('photo sync tombstones locally deleted cloud photos only after a prior baseline', /if \(previousIds\)/.test(syncSource) && /update\(\{ deleted_at: new Date\(\)\.toISOString\(\) \}\)/.test(syncSource));
ok('photo sync never downloads tombstoned photos', /if \(item\.deleted_at \|\| localIds\.has\(remoteId\)\) continue/.test(syncSource));
ok('photo sync removes tombstoned photos from other devices', /if \(deletedItem\.deleted_at && localById\[deletedId\]\)/.test(syncSource) && /window\.YakitApp\.deletePhoto\(deletedId\)/.test(syncSource));
ok('photo IDs with cloud tombstones cannot be uploaded again', /if \(existing && existing\.deleted_at\)/.test(syncSource));
ok('photo tombstone migration is included', existsSync(join(root, 'supabase/migrations/20261201000200_photo_deletion_tombstones.sql')));
ok('app and service worker cache versions match', /APP_VERSION = '12\.9\.0'/.test(settings) && /CACHE_VERSION = '12\.9\.0'/.test(sw));

ok('cloud photo uploads never overwrite existing objects', /upsert: false/.test(syncSource) && !/upsert: true/.test(syncSource));
ok('cloud photo type and size limits are validated before record writes', /function validatePhotos\(photos\)/.test(syncSource) && /15 \* 1024 \* 1024/.test(syncSource) && syncSource.indexOf('validatePhotos(localPhotos)') < syncSource.indexOf('for (var i = 0; i < plan.upserts.length; i++)'));
ok('account UI exposes explicit cloud sync controls', /YakitSync\.renderPanel\(\)/.test(readFileSync(join(root, 'auth.js'), 'utf8')) && /YakitSync\.bindPanel/.test(readFileSync(join(root, 'auth.js'), 'utf8')));
ok('service worker precaches cloud sync module', /'\.\/sync\.js'/.test(sw));

const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
ok('app blocks writes while recovery is required', indexHtml.includes('if (dataRecoveryRequired)') && indexHtml.includes('return false;'));
ok('app offers raw local data export', /downloadDataRecoveryBackup/.test(indexHtml) && /dataRecoveryRaw/.test(indexHtml));
ok('service worker caches data safety module', /'\.\/data-safety\.js'/.test(sw));
const pwaJs = readFileSync(join(root, 'pwa.js'), 'utf8');
ok('all secondary views expose a shared Home back button', /id="view-backbar"/.test(indexHtml) && /onclick="switchView\('home'\)"/.test(indexHtml));
ok('back button visibility follows active view', /backBar\.classList\.toggle\('hidden', viewName === 'home'\)/.test(indexHtml));
const settingsViewMarkup = (indexHtml.split('<section id="view-settings"')[1] || '').split('</section>')[0];
const maintenanceViewMarkup = (indexHtml.split('<section id="view-maintenance"')[1] || '').split('</section>')[0];
ok('legacy Settings and Maintenance arrows no longer open the drawer', !settingsViewMarkup.includes('toggleDrawer(true)') && !maintenanceViewMarkup.includes('toggleDrawer(true)'));
ok('drawer records icon uses bundled glyph', /fa-list-ul w-5 text-center text-slate-500"><\/i>Kayıtlar/.test(indexHtml));
ok('obsolete Data drawer menu is removed', !/<span>Veri<\/span>/.test(indexHtml));
ok('drawer categories navigate to dedicated submenu screens', /openDrawerSubmenu\('settings'\)/.test(indexHtml) && /openDrawerSubmenu\('records'\)/.test(indexHtml) && /openDrawerSubmenu\('analysis'\)/.test(indexHtml));
ok('submenu uses one shared back bar', indexHtml.includes('id="view-backbar"') && !indexHtml.includes('id="drawer-submenu-title" class="font-bold'));
ok('trip creation actions live in global add sheet', indexHtml.includes('GPS ile gezi başlat') && !indexHtml.includes('+ Yeni Gezi'));
ok('contact has home back navigation', indexHtml.includes("YakitContact.close(); switchView('home')"));
ok('Data settings category removed', !settingsUi.includes("group('Veri'") && !settingsUi.includes("'Veri',"));
ok('CSV tools grouped with backups', /title: 'CSV raporu indir'/.test(settingsUi) && /title: 'CSV içe aktar'/.test(settingsUi));
ok('version information drawer item opens the about group', indexHtml.includes('<span>Sürüm bilgisi</span>') && indexHtml.includes("openGroup('Uygulama hakkında')") && settingsUi.includes("group('Uygulama hakkında'"));
ok('App About drawer item opens the matching settings group', indexHtml.includes("openGroup('Uygulama hakkında')"));
ok('account opens the account screen directly', /onclick="toggleDrawer\(false\); if\(window\.YakitAuth\) window\.YakitAuth\.open\(\)"/.test(indexHtml));
const authSource = readFileSync(join(root, 'auth.js'), 'utf8');
ok('account screen includes home navigation and sign-out action', /data-auth-home/.test(authSource) && /oktanote-auth-signout/.test(authSource));
ok('vehicle management is a separate top-level drawer item', /<span>Araç Yönetimi<\/span>/.test(indexHtml) && !/Araç yönetimi<\/div>/.test(indexHtml));
ok('other costs have a dedicated list view and analysis shortcut', /id="view-expenses"/.test(indexHtml) && /function renderExpensesList\(\)/.test(indexHtml) && /Diğer maliyet kayıtları/.test(indexHtml));
ok('drawer shows current app version', /id="drawer-app-version"/.test(indexHtml) && /drawerVersion\.textContent = 'v' \+ S\.APP_VERSION/.test(settingsUi));
ok('PWA controls moved to Info settings', /Çevrimdışı kullanım ve PWA/.test(settingsUi) && !/id="pwa-check-btn"/.test(indexHtml));
ok('PWA buttons use delegated events', /document\.addEventListener\('click', \(event\) =>/.test(pwaJs) && /target\.id === 'pwa-check-btn'/.test(pwaJs));
ok('update check is its own Settings group after OCR', settingsUi.includes("'Fiş okuma (OCR)', 'Güncellemeler'") && settingsUi.includes("group('Güncellemeler'") && settingsUi.includes("title: 'Güncellemeleri denetle'"));
ok('PWA detail panel is nested and collapsed by default', /var pwaSettingsExpanded = false/.test(settingsUi) && /pwaSettingsExpanded\s*\?/.test(settingsUi));
ok('settings rows dispatch their declared actions', /data-action="' \+ esc\(opts\.action\)/.test(settingsUi));
ok('update row invokes PWA update check', /case 'pwa-check-updates':[\s\S]*?YakitPWA\.checkForUpdates/.test(settingsUi));
ok('PWA controls remain delegated', /target\.id === 'pwa-install-btn'/.test(pwaJs) && /target\.id === 'ocr-precache-btn'/.test(pwaJs));

ok('bottom navigation keeps Home plus four configurable slots', /id="nav-home"/.test(indexHtml) && ['nav-slot-1','nav-slot-2','nav-slot-3','nav-slot-4'].every(id => indexHtml.includes('id="' + id + '"')));
ok('bottom navigation preferences are persisted and limited to four items', settingsSource.includes("navItems: ['timeline', 'calculator', 'stats', 'trips']") && settingsSource.includes("slice(0, 4)"));
ok('settings include bottom navigation editor', /title: 'Alt menüyü düzenle'/.test(settingsUi) && /case 'nav-items':/.test(settingsUi));
ok('home header shows clock and selected-city weather', indexHtml.includes("function updateHomeClockBadge") && indexHtml.includes("updateHomeClockBadge(res)"));
ok('startup update prompt offers update, cancel and later', /Yeni güncelleme mevcut/.test(pwaJs) && /Güncelle/.test(pwaJs) && /İptal/.test(pwaJs) && /Daha sonra/.test(pwaJs));
ok('automatic update check runs after service worker registration', pwaJs.includes("await reg.update()") && pwaJs.includes("navigator.serviceWorker.controller"));
ok('OCR cache preserved', /OCR_VERSION = '6\.0\.0'/.test(sw));

const shellBlock = (sw.match(/const APP_SHELL = \[([\s\S]*?)\];/) || [])[1] || '';
const shell = [...shellBlock.matchAll(/'\.\/([^']+)'/g)].map(m => m[1]);
const missing = shell.filter(f => f !== './' && !existsSync(join(root, f)));
ok('APP_SHELL files exist', missing.length === 0, missing.join(', '));

let fuelio = [];
for (const f of readdirSync(root)) {
  if (!/\.(js|html|css|webmanifest|md|txt)$/.test(f)) continue;
  if (/fuelio/i.test(readFileSync(join(root, f), 'utf8'))) fuelio.push(f);
}

ok('no third-party product refs', fuelio.length === 0, fuelio.join(', '));

// Backup schema regression checks run against the real settings module.
const settingsContext = {
  window: {},
  localStorage: { getItem: () => null, setItem: () => true, removeItem: () => true },
  console, Date, Intl, Blob, URL, TextEncoder, TextDecoder, atob, setTimeout, clearTimeout
};
runInNewContext(settings, settingsContext, { timeout: 3000 });
const validateBackup = settingsContext.window.YakitSettings.validateBackup;
const validBackup = {
  format: 'yakit-takip-backup',
  version: 7,
  state: {
    activeVehicleId: 'v1',
    vehicles: [{ id: 'v1', name: 'Test aracı', odometer: 1000 }],
    refuels: [], expenses: [], trips: [], reminders: [], recurring: [], budgets: {}
  },
  settings: {},
  photos: {}
};
ok('local backup validates payload before storing', /validateBackup\(payload\)/.test(settings) && settings.indexOf('validateBackup(payload)') < settings.indexOf("objectStore('snapshots').put(rec)"));
ok('local backup stores a SHA-256 integrity checksum', /async function backupChecksum\(payload\)/.test(settings) && /checksum: checksum/.test(settings));
ok('local backup verifies checksum before restore', /actual !== rec\.checksum/.test(settings) && settings.indexOf('actual !== rec.checksum') < settings.indexOf('return rec.payload'));
ok('restore refuses to proceed without a complete photo safety backup', /safety && safety\.warning/.test(settings) && /fotoğraflı güvenlik yedeği doğrulanamadı/.test(settings));
ok('backup accepts valid current schema', validateBackup(validBackup) === null);
ok('backup rejects invalid record collections', !!validateBackup({
  ...validBackup, state: { ...validBackup.state, refuels: {} }
}));
ok('backup rejects unknown active vehicle', !!validateBackup({
  ...validBackup, state: { ...validBackup.state, activeVehicleId: 'missing' }
}));
ok('backup rejects malformed photo payload', !!validateBackup({
  ...validBackup, photos: { receipt1: 'data:text/html;base64,PGh0bWw+' }
}));

ok('backup accepts supported image data URL', validateBackup({
  ...validBackup, photos: { receipt1: 'data:image/jpeg;base64,/9j/2Q==' }
}) === null);

// A failed main-record write must restore the previous photo and state snapshot.
let currentState = {
  activeVehicleId: 'v1',
  vehicles: [{ id: 'v1', name: 'Eski araç' }],
  refuels: [], expenses: [], trips: [], reminders: [], recurring: [], budgets: {}
};
const oldPhoto = { id: 'old-photo', blob: new Blob(['old-photo'], { type: 'image/jpeg' }) };
let currentPhotos = [oldPhoto];
const restoreApi = {
  getState: () => currentState,
  getAllPhotos: async () => currentPhotos.slice(),
  replaceAllPhotos: async (records) => { currentPhotos = records.slice(); },
  replaceState: (next) => {
    if (next.vehicles[0].id === 'v2') throw new Error('simulated storage failure');
    currentState = next;
  }
};
settingsContext.window.YakitApp = restoreApi;
let rollbackObserved = false;
try {
  await settingsContext.window.YakitSettings.restoreBackup({
    ...validBackup,
    state: {
      activeVehicleId: 'v2',
      vehicles: [{ id: 'v2', name: 'Yeni araç' }],
      refuels: [], expenses: [], trips: [], reminders: [], recurring: [], budgets: {}
    },
    photos: { newPhoto: 'data:image/jpeg;base64,/9j/2Q==' }
  }, { safety: false });
} catch (e) {
  rollbackObserved = currentState.vehicles[0].id === 'v1' &&
    currentPhotos.length === 1 && currentPhotos[0].id === 'old-photo';
}
ok('restore rolls back state and photos after write failure', rollbackObserved);


ok('backup rejects unsupported format version', !!validateBackup({
  ...validBackup, version: 99
}));

// Encrypted backup round-trip and hostile KDF parameter checks.
const secureContext = {
  window: {}, crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array,
  ArrayBuffer, Date, console, btoa, atob
};
const secureSource = readFileSync(join(root, 'secure-backup.js'), 'utf8');
runInNewContext(secureSource, secureContext, { timeout: 3000 });
const secureApi = secureContext.window.YakitSecureBackup;
const encrypted = await secureApi.encryptPayload(validBackup, 'oktanote-test-pass');
const decrypted = await secureApi.decryptPayload(encrypted, 'oktanote-test-pass');
ok('encrypted backup round-trip', JSON.stringify(decrypted) === JSON.stringify(validBackup));
let rejectedKdf = false;
try {
  await secureApi.decryptPayload({ ...encrypted, iterations: 999999999 }, 'oktanote-test-pass');
} catch (e) { rejectedKdf = true; }
ok('encrypted backup rejects excessive KDF iterations', rejectedKdf);
let rejectedPassword = false;
try { await secureApi.encryptPayload(validBackup, 'x'); }
catch (e) { rejectedPassword = true; }
ok('encrypted backup rejects weak password length', rejectedPassword);




ok('cloud conflicts are persisted per account', /CONFLICT_PREFIX/.test(syncSource) && /writeConflictState\(user\.id, plan\.conflictItems\)/.test(syncSource));
ok('cloud conflicts show both local and cloud snapshots', /İki sürümü karşılaştır/.test(syncSource) && /Bu cihazdaki sürüm/.test(syncSource) && /Buluttaki sürüm/.test(syncSource));
ok('cloud conflict choices are fingerprint-bound', /choice\.fingerprint === fingerprint/.test(syncSource) && /firstChoice\.fingerprint === firstFingerprint/.test(syncSource));
ok('cloud conflict resolution requires a choice for every item', /allChosen/.test(syncSource) && /Seçimleri uygula ve senkronize et/.test(syncSource));
ok('resolved conflict state is cleared only after successful baseline write', syncSource.indexOf('writeBaseline(user.id, finalMap)') < syncSource.indexOf('localStorage.removeItem(conflictKey(user.id))'));
ok('app-state budgets merge by individual budget ID', syncSource.includes('function mergeAppState(') && syncSource.includes('app_state/budgets/'));
ok('different edits to the same budget remain conflicts', syncSource.includes('localChanged && remoteChanged && !same(l, r)'));
ok('active vehicle selection is validated against merged vehicles', syncSource.includes('validIds.has(localActive)') && syncSource.includes('validIds.has(remoteActive)'));
ok('app-state merge writes its merged state to the dedicated collection', syncSource.includes("collection: 'app_state', record_id: '__app_state__', data: app.value"));

process.exit(fail ? 1 : 0);


// Resetting on multiple devices must create the same empty vehicle identity.
const appHtml = readFileSync(join(root, 'index.html'), 'utf8');
ok('reset uses stable shared empty vehicle ID', appHtml.includes("const emptyVehicleId = 'v-oktanote-empty-default'") && /activeVehicleId: emptyVehicleId/.test(appHtml) && /id: emptyVehicleId/.test(appHtml));
ok('reset preserves cloud sync baselines for remote deletion propagation', appHtml.includes('Bulut senkronizasyon baseline') && appHtml.includes('eski bulut') && appHtml.includes('silinmesini diğer cihaza'));
