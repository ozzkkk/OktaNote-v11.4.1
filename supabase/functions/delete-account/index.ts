// Oktanote account deletion endpoint.
// Deploy with: supabase functions deploy delete-account
// Required secrets: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase runtime).
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) return json({ error: "Oturum doğrulanamadı." }, 401);

    const body = await req.json().catch(() => ({}));
    if (body.confirmation !== "DELETE_MY_OKTANOTE_ACCOUNT") {
      return json({ error: "Hesap silme onayı eksik." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Sunucu hesap silme ayarları eksik." }, 500);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const verified = await admin.auth.getUser(token);
    if (verified.error || !verified.data.user) return json({ error: "Oturum geçersiz veya süresi dolmuş." }, 401);
    const userId = verified.data.user.id;

    // Remove every object in this user's private storage folder, including orphaned uploads.
    const bucket = admin.storage.from("oktanote-private");
    for (;;) {
      // Always fetch from offset zero because removing a page shifts the remaining rows.
      const listed = await bucket.list(userId, { limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" } });
      if (listed.error) throw listed.error;
      const entries = listed.data || [];
      if (!entries.length) break;
      const paths = entries.filter((entry) => entry.name && entry.id).map((entry) => userId + "/" + entry.name);
      if (!paths.length) throw new Error("Kullanıcı fotoğraf klasöründeki bazı nesneler temizlenemedi.");
      const removed = await bucket.remove(paths);
      if (removed.error) throw removed.error;
    }

    // Explicitly delete account-owned rows before removing the Auth user.
    const photos = await admin.from("user_photos").delete().eq("user_id", userId);
    if (photos.error) throw photos.error;
    const records = await admin.from("user_records").delete().eq("user_id", userId);
    if (records.error) throw records.error;

    const deleted = await admin.auth.admin.deleteUser(userId);
    if (deleted.error) throw deleted.error;

    return json({ success: true, message: "Hesap ve bulut verileri silindi." }, 200);
  } catch (error) {
    console.error("Oktanote account deletion failed:", error);
    return json({ error: error instanceof Error ? error.message : "Hesap silme işlemi tamamlanamadı." }, 500);
  }
});

function json(payload: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
