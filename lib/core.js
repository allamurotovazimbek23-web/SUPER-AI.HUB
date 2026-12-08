const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const COSTS = { chat: 1, dm: 2, post: 2, plan: 5, slide: 10, book: 20 };
const PLANS = { Start: { amount: 25000, credits: 150 }, Pro: { amount: 65000, credits: 500 }, Business: { amount: 150000, credits: 1500 } };

function mk() {
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!url || !key) throw new HttpError(500, "Vercel'da SUPABASE_URL va SUPABASE_SERVICE_KEY sozlanmagan");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
let _db;
const db = () => (_db = _db || mk());
const fresh = mk; // login uchun alohida klient (service sessiyasini buzmaslik uchun)

const wrap = (fn) => async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    let b = req.body;
    if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
    res.status(200).json(await fn(req, b || {}));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "Server xatosi" });
  }
};

const bearer = (req) => (req.headers.authorization || "").replace(/^Bearer\s+/i, "");

async function user(req) {
  const t = bearer(req);
  if (!t) throw new HttpError(401, "Kirish talab qilinadi");
  const { data, error } = await db().auth.getUser(t);
  if (error || !data.user) throw new HttpError(401, "Sessiya tugagan, qayta kiring");
  return data.user;
}

async function profile(u) {
  await db().from("profiles").upsert({ id: u.id, email: u.email, credits: 50 }, { onConflict: "id", ignoreDuplicates: true });
  const { data } = await db().from("profiles").select("*").eq("id", u.id).single();
  return data;
}

async function settings() {
  const { data } = await db().from("settings").select("key,value");
  return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const hmac = (p) => crypto.createHmac("sha256", sha((process.env.ADMIN_PASSWORD || "") + (process.env.SUPABASE_SERVICE_KEY || ""))).update(p).digest("base64url");

function signAdmin() {
  const p = Buffer.from(JSON.stringify({ role: "admin", exp: Date.now() + 12 * 3600e3 })).toString("base64url");
  return p + "." + hmac(p);
}
function checkAdmin(req) {
  const parts = bearer(req).split(".");
  const [p, s] = parts;
  const bad = new HttpError(401, "Admin sessiyasi tugagan");
  if (!process.env.ADMIN_PASSWORD || parts.length !== 2 || !p || !s) throw bad;
  if (!safeEq(s, hmac(p))) throw bad;
  let claims;
  try { claims = JSON.parse(Buffer.from(p, "base64url").toString()); } catch { throw bad; }
  if (!claims || claims.role !== "admin" || !Number.isSafeInteger(claims.exp) || claims.exp <= Date.now()) throw bad;
  return claims;
}

module.exports = { HttpError, COSTS, PLANS, db, fresh, wrap, user, profile, settings, bearer, safeEq, signAdmin, checkAdmin };
