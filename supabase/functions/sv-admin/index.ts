import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-pin",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedPin = Deno.env.get("SV_ADMIN_PIN");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!expectedPin || !url || !serviceKey) return json({ error: "Server configuration is incomplete" }, 500);

  const suppliedPin = req.headers.get("x-admin-pin") || "";
  if (suppliedPin.length !== expectedPin.length || suppliedPin !== expectedPin) {
    return json({ error: "Incorrect admin PIN" }, 401);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const action = String(body.action || "");

  try {
    if (action === "verify") return json({ ok: true });

    if (action === "list_products") {
      const { data, error } = await supabase.from("products").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ products: data });
    }

    if (action === "add_product") {
      const name = String(body.name || "").trim();
      const price = Number(body.price);
      const category = String(body.category || "");
      const mime = String(body.mime_type || "");
      const filename = String(body.file_name || "ring.jpg").replace(/[^a-zA-Z0-9._-]/g, "_");
      const base64 = String(body.file_base64 || "");
      if (!name || name.length > 120 || !Number.isFinite(price) || price <= 0 ||
          !["Men's Ring", "Women's Ring"].includes(category) ||
          !mime.startsWith("image/") || !base64) return json({ error: "Invalid product details or image" }, 400);
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      if (bytes.length > 6 * 1024 * 1024) return json({ error: "Image must be smaller than 6 MB" }, 400);
      const path = `${crypto.randomUUID()}-${filename}`;
      const { error: uploadError } = await supabase.storage.from("ring-photos").upload(path, bytes, { contentType: mime });
      if (uploadError) throw uploadError;
      const { data: publicUrl } = supabase.storage.from("ring-photos").getPublicUrl(path);
      const { data, error } = await supabase.from("products").insert({
        name, price, category, image_url: publicUrl.publicUrl, storage_path: path, active: true
      }).select().single();
      if (error) {
        await supabase.storage.from("ring-photos").remove([path]);
        throw error;
      }
      return json({ product: data });
    }

    if (action === "toggle_product") {
      const id = String(body.id || "");
      const active = Boolean(body.active);
      const { error } = await supabase.from("products").update({ active }).eq("id", id);
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "delete_product") {
      const id = String(body.id || "");
      const { data: product, error: readError } = await supabase.from("products").select("storage_path").eq("id", id).maybeSingle();
      if (readError) throw readError;
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) throw error;
      if (product?.storage_path) await supabase.storage.from("ring-photos").remove([product.storage_path]);
      return json({ ok: true });
    }

    if (action === "list_orders") {
      const { data, error } = await supabase.from("orders").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ orders: data });
    }

    if (action === "update_order") {
      const id = String(body.id || "");
      const status = String(body.status || "");
      if (!["New", "Confirmed", "Shipped", "Delivered", "Cancelled"].includes(status)) {
        return json({ error: "Invalid order status" }, 400);
      }
      const { error } = await supabase.from("orders").update({ status }).eq("id", id);
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error(error);
    return json({ error: "Admin action failed. Check Supabase tables, bucket and policies." }, 500);
  }
});
