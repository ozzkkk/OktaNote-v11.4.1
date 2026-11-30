# Oktanote v12.1.0 — E-posta hesabı altyapısı

## v12.1.0 değişiklikleri
- Supabase e-posta/şifre ile hesap oluşturma ve oturum açma altyapısı eklendi.
- Şifre sıfırlama ve yeni şifre belirleme akışları eklendi.
- Hesap oturumu yerel kayıt deposundan ayrı tutulur.
- Bu aşamada bulut senkronizasyonu etkin değildir; mevcut kayıtlar ve fotoğraflar cihazda kalır.

# Oktanote v12.0.1 — Sürüm bilgisinin dinamik gösterimi

## v12.0.1 değişiklikleri
- Yan menüdeki sürüm numarası artık HTML içine sabit yazılmıyor; `settings.js` içindeki uygulama sürümünden otomatik gösteriliyor.
- Service Worker önbelleği 12.0.1 olarak yenilendi.

## v12.0.0 değişiklikleri
- Bildirim gönderim kaydı yalnızca bildirim başarıyla oluşturulduktan sonra yazılır.
- İzin veya gönderim hatasında bildirim yeniden denenebilir.
- Gün anahtarı ve gün farkları cihazın yerel takvimine göre hesaplanır.
- Bildirim ve tarih davranışları için otomatik regresyon testleri eklendi.

## v11.9.0 — Ayar kaydetme güvenilirliği

## v11.9.0 değişiklikleri
- Ayar kaydı başarısız olursa eski değerler korunur ve işlem başarısız bildirilir.
- İlişkili birim tercihleri tek işlemde kaydedilir.
- Ayarlar ekranı kayıt hatalarını kullanıcıya bildirir.
- Başarılı ve başarısız depolama senaryoları otomatik test edilir.

## v11.8.0 — GPS mesafe birimi düzeltmesi

## v11.8.0 değişiklikleri
- GPS ile kaydedilen gezilerin mesafesi ve sayaç değerleri her zaman kilometre olarak saklanır.
- Mil seçimi yalnızca ekrandaki gösterimi etkiler; istatistikler ve kilometre sayacı doğru kalır.
- GPS birim dönüşümü için otomatik regresyon testleri eklendi.

## v11.7.0 — Yerel kayıt kurtarma koruması

v11.5.1’de ana gezinme ve Ayarlar ekranı açılır-kapanır gruplara dönüştürüldü. Dosya yedekleme ve cihaz içi otomatik yedekleme tek “Yedekler” başlığında birleştirildi. Yedeği paylaşma, şifreli yedek ve saklama sayısı seçenekleri arayüzden kaldırıldı.

## v11.7.0 değişiklikleri
- Bozuk yerel kayıtlar varsayılan verilerle sessizce ezilmez.
- Ham kayıt dışa aktarılabilir; kayıt yazımı kurtarma tamamlanana kadar engellenir.
- Geçerli yedek geri yüklendiğinde koruma kaldırılır.

## v11.6.1 değişiklikleri\n- Tüm alt ekranlara ortak geri düğmesi eklendi; her zaman Ana sayfa ekranına döner.\n- Taşıtlarım, Analiz/İstatistikler ve geri düğmesi eksik diğer ekranlarda gezinme tutarlı hale getirildi.\n\n## v11.6.0 değişiklikleri
- Bilgi ekranında çevrimdışı/PWA ayrıntıları ayrı ve açılır bir alt menüye taşındı.
- Güncellemeleri denetle ayrı bir Bilgi menü satırı oldu.
- Bilgi menüsü istenen sıraya göre düzenlendi.

## v11.5.9 değişiklikleri
- Kayıtlar ve Veri menülerine Font Awesome alt kümesinde bulunan simgeler atandı.
- Çevrimdışı/PWA araçları Ayarlar → Bilgi bölümüne taşındı; güncelleme denetimi de burada.
- Uygulama sürümü ana menü başlığında gösterilir.
- Ana tercihler kategorisi Genel tercihler olarak adlandırıldı.

## v11.5.8 değişiklikleri
- Ayarlar ekranında yalnızca ana menüden seçilen kategori gösterilir; diğer kategori başlıkları ve içerikleri ekranda yer kaplamaz.
- Ayarlar ilk açıldığında varsayılan olarak yalnızca Genel tercihler görünür.
- Kategori geçişi seçili grubu değiştirir; ayar kayıtları ve diğer özellikler korunur.

## v11.5.1 değişiklikleri
- Ana menü seçenekleri Kayıtlar, Analiz, Araç yönetimi ve Uygulama başlıkları altında toplandı.
- Ayarlar bölümleri açılır-kapanır hâle getirildi.
- Dosya yedeği ve uygulama içi cihaz yedekleri tek Yedekler grubunda birleştirildi.
- Gereksiz yedek paylaşma, şifreli yedek ve saklama sayısı seçenekleri kaldırıldı.

## v11.5.0 — yedekleme ve geri yükleme güvenliği

v11.4’ün üzerine gelen bakım sürümüdür. Araç silme artık son aracı da destekler;
araçla ilişkili kayıtlar temizlenir. “Tüm verileri sıfırla” demo verileri yüklemek
yerine kullanıcı verilerini gerçekten temizler.

## v11.5.0 değişiklikleri

- Yedek içindeki araç, işlem listeleri, ayarlar ve fotoğraf verileri geri yükleme öncesinde daha kapsamlı doğrulanır.
- Geri yükleme sırasında yazma hataları sessizce geçilmez; önceki durum ve fotoğraflar mümkün olduğunda geri alınır.
- Şifreli yedeklerde PBKDF2 iterasyon aralığı, salt/IV uzunluğu ve dosya boyutu kontrol edilir.
- Gizlilik açıklamaları ve depo bağlantısı güncellendi.

## v11.4.1 değişiklikleri

- **Araç silme:** araç, dolum, gider, gezi, bakım hatırlatıcıları, tekrarlayan
giderleri, bütçesi ve fotoğraflarıyla birlikte silinir. Son araç silinirse
uygulamanın çalışır kalması için boş bir “Aracım” başlangıç kaydı oluşturulur.
- **Tüm verileri sıfırla:** tüm araçları, yakıt dolumlarını, giderleri, gezileri,
bakım verilerini, fotoğrafları, tercihleri ve uygulama içi yedekleri siler;
demo verileri geri yüklemez. Boş başlangıç aracı bırakır.
- Arkadaşlar GitHub Pages bağlantısını ayrı cihaz/profilde açarsa kayıtları
birbirinden ayrıdır. Uygulamanın sunucusu ya da bulut eşitlemesi yoktur.

## v11.4 özellikleri

1. **Karanlık mod** — Açık / Koyu / Sistem.
2. **CSV içe aktarma** — dolum ve gider için önizleme ve sütun eşleştirme.
3. **Bütçe + tekrarlayan giderler** — araç başına aylık yakıt bütçesi.
4. **PDF/yazdırma raporu** ve istasyon fiyat karşılaştırması.
5. **GPS’li gezi takibi** ve yerel bildirimler.
6. **Şifreli yedek** (AES-GCM + PBKDF2), Leaflet tembel yükleme, GitHub Actions CI.
7. **Hukuk/marka ön araştırması** — `MARKA-VE-HUKUK.md`.

## Korunanlar

- Veri anahtarı `yakit_takip_data_v1`, fotoğraf DB `yakit_takip_photos`.
- Yedek formatı `yakit-takip-backup`; eski yedekler içe aktarılabilir.
- OCR önbelleği `OCR_VERSION 6.0.0` (5,6 MB yeniden indirilmez).
- Manifest kimliği, `start_url/scope`, ikonlar, kısayollar ve OCR akışı.
- Güncelleme mevcut kişisel kayıtları ve tercihleri korur; yalnızca kullanıcı
  “Tüm verileri sıfırla”yı onaylarsa veriler silinir.

## GitHub’a yükleme

Depo: `ozzkkk/OktaNote-v11.4.1` (main). Güncelleme ZIP’indeki dosyaları aynı
klasör yapısıyla yükleyin ve `sw.js` dosyasını **en son, ayrı commit’te** yayınlayın.
Adımlar için `KURULUM.txt` dosyasına bakın.

## v11.5 test durumu

- Bu dalda yedek doğrulama, fotoğraf geri yükleme/geri alma ve şifreli yedek sınırları
  için testler tamamlanmadan sürüm yayınlanmış sayılmaz.
- Mobil tarayıcıda (Android/Chrome), masaüstü tarayıcıda ve çevrimdışı açılışta
  manuel regresyon yapılmalıdır.
- Önceki sürümlerin JSON ve şifreli yedekleriyle geriye dönük uyumluluk doğrulanmalıdır.
- OCR motoru ve önbelleği değiştirilmedi; mevcut OCR test sonuçları bu değişikliklerin
  yeniden test edildiği anlamına gelmez.
