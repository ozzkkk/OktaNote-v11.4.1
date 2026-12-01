# Oktanote hesap silme işlevini bir kez dağıtma

Oktanote'un statik web uygulaması GitHub Pages üzerinde çalışır. Hesabın gerçekten silinmesi için yönetici anahtarını tarayıcıya koymadan çalışan Supabase Edge Function gerekir.

Supabase projesi: `rhlfazkfadenjyvlpika`

## Dağıtım

Bu depoyu yerel bilgisayarınıza alın, Supabase CLI kurulu olsun ve proje klasörünün kökünde çalıştırın:

```sh
supabase login
supabase link --project-ref rhlfazkfadenjyvlpika
supabase functions deploy delete-account
```

Supabase Edge Functions çalışma ortamında `SUPABASE_URL` ve `SUPABASE_SERVICE_ROLE_KEY` varsayılan olarak sağlanır. Bu anahtarı GitHub'a, uygulama dosyalarına veya kullanıcı arayüzüne eklemeyin.

Dağıtım tamamlanınca Oktanote içindeki Hesap > Hesabı sil akışı `delete-account` işlevini çağırabilir.

## Silme davranışı

- İşlev, gelen erişim belirtecini Supabase Auth üzerinden doğrular.
- Yalnızca doğrulanan kullanıcının `oktanote-private/<user-id>/` klasöründeki fotoğrafları silinir.
- Yalnızca o kullanıcıya ait `user_photos` ve `user_records` satırları silinir.
- Son olarak Supabase Auth kullanıcısı silinir.
- İşlem hata verirse istemci başarı mesajı göstermez; kullanıcı hesabı ve cihazdaki yerel kayıtlar korunur.
