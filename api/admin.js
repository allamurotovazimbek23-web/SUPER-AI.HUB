const { wrap, db, HttpError, safeEq, signAdmin, checkAdmin } = require("../lib/core");

const ok = (r) => { if (r.error) throw new HttpError(500, r.error.message); return r.data; };

module.exports = wrap(async (req, b) => {
  const a = b.action, D = db();
  if (a === "login") {
    const good = process.env.ADMIN_PASSWORD && safeEq(b.login || "", process.env.ADMIN_LOGIN || "admin") && safeEq(b.password || "", process.env.ADMIN_PASSWORD);
    if (!good) throw new HttpError(401, "Login yoki parol noto'g'ri");
    return { token: signAdmin() };
  }
  checkAdmin(req);

  if (a === "stats") {
    const [u, p, r] = await Promise.all([
      D.from("profiles").select("id", { count: "exact", head: true }),
      D.from("payments").select("id", { count: "exact", head: true }).eq("status", "pending"),
      D.from("payments").select("amount").eq("status", "approved"),
    ]);
    if (u.error) throw new HttpError(500, u.error.message);
    return { users: u.count || 0, pending: p.count || 0, revenue: (r.data || []).reduce((s, x) => s + (+x.amount || 0), 0) };
  }

  if (a === "payments")
    return { rows: ok(await D.from("payments").select("*").eq("status", b.status || "pending").order("created_at", { ascending: false }).limit(200)) };

  if (a === "pay_approve") {
    const p = ok(await D.from("payments").select("*").eq("id", b.id).single());
    const upd = ok(await D.from("payments").update({ status: "approved" }).eq("id", b.id).eq("status", "pending").select());
    if (!upd.length) throw new HttpError(409, "Bu to'lov allaqachon ko'rib chiqilgan");
    const { data: bal, error } = await D.rpc("add_credits", { uid: p.user_id, amt: p.credits });
    if (error || bal === -1) {
      await D.from("payments").update({ status: "pending" }).eq("id", b.id);
      throw new HttpError(500, "Kredit qo'shilmadi: " + (error ? error.message : "foydalanuvchi topilmadi"));
    }
    return { ok: true, balance: bal };
  }
  if (a === "pay_reject") {
    const upd = ok(await D.from("payments").update({ status: "rejected" }).eq("id", b.id).eq("status", "pending").select());
    if (!upd.length) throw new HttpError(409, "Bu to'lov allaqachon ko'rib chiqilgan");
    return { ok: true };
  }

  if (a === "users") {
    let q = D.from("profiles").select("id,email,credits,created_at").order("created_at", { ascending: false }).limit(100);
    if (b.q) q = q.ilike("email", `%${String(b.q).replace(/[%,]/g, "")}%`);
    return { rows: ok(await q) };
  }
  if (a === "credits") {
    const n = parseInt(b.amount, 10);
    if (!n) throw new HttpError(400, "Son kiriting");
    const { data, error } = n > 0 ? await D.rpc("add_credits", { uid: b.id, amt: n }) : await D.rpc("spend_credits", { uid: b.id, amt: -n });
    if (error) throw new HttpError(500, error.message);
    if (data === -1) throw new HttpError(400, "Balans yetarli emas yoki foydalanuvchi topilmadi");
    return { balance: data };
  }

  if (a === "providers") {
    const rows = ok(await D.from("providers").select("*").order("priority", { ascending: true }));
    return { rows: rows.map(({ api_key, ...r }) => ({ ...r, key_hint: api_key ? "••••" + api_key.slice(-4) : "" })) };
  }
  if (a === "provider_save") {
    const kind = String(b.kind || "openai").toLowerCase();
    const f = { name: String(b.name || "").trim(), kind, endpoint: String(b.endpoint || "").trim(), model: String(b.model || "").trim(), tasks: String(b.tasks || "").trim(), enabled: b.enabled !== false };
    if (!f.name) throw new HttpError(400, "Nom kiriting");
    if (!["claude", "gemini", "openai", "openrouter", "groq", "custom", "vercel"].includes(kind)) throw new HttpError(400, "Noma'lum provayder turi");
    if (kind === "vercel") { f.api_key = ""; f.endpoint = ""; }
    else if (b.api_key) f.api_key = String(b.api_key).trim();
    if (b.id) { ok(await D.from("providers").update(f).eq("id", b.id).select()); return { ok: true }; }
    if (!f.api_key) throw new HttpError(400, "API kalit kiriting");
    const last = ok(await D.from("providers").select("priority").order("priority", { ascending: false }).limit(1));
    f.priority = (last[0]?.priority || 0) + 1;
    ok(await D.from("providers").insert(f).select());
    return { ok: true };
  }
  if (a === "provider_toggle") { ok(await D.from("providers").update({ enabled: !!b.enabled }).eq("id", b.id).select()); return { ok: true }; }
  if (a === "provider_delete") { ok(await D.from("providers").delete().eq("id", b.id).select()); return { ok: true }; }
  if (a === "provider_move") {
    const rows = ok(await D.from("providers").select("id").order("priority", { ascending: true }).order("id", { ascending: true }));
    const i = rows.findIndex((r) => String(r.id) === String(b.id)), j = i + (b.dir === "up" ? -1 : 1);
    if (i < 0 || j < 0 || j >= rows.length) return { ok: true };
    [rows[i], rows[j]] = [rows[j], rows[i]];
    await Promise.all(rows.map((r, n) => D.from("providers").update({ priority: n + 1 }).eq("id", r.id)));
    return { ok: true };
  }

  if (a === "settings") {
    const rows = ok(await D.from("settings").select("key,value"));
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
  if (a === "settings_save") {
    ok(await D.from("settings").upsert([{ key: "card", value: String(b.card || "") }, { key: "owner", value: String(b.owner || "") }], { onConflict: "key" }).select());
    return { ok: true };
  }
  throw new HttpError(400, "Noma'lum amal");
});
