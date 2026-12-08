const { wrap, db, user, profile, HttpError, COSTS } = require("../lib/core");

const SYS = {
  chat: "Sen Super AI Hub yordamchisisan. Aniq, foydali va tushunarli javob ber.",
  dm: "Mijozga yuboriladigan qisqa, muloyim, sotuvga yo'naltirilgan DM javobini yoz. Faqat xabar matnini ber.",
  post: "Ijtimoiy tarmoq uchun jozibali post yoz: ilgak, asosiy matn, chaqiriq va hashtaglar.",
  plan: "Batafsil reja/strategiya tuz: maqsad, bosqichlar, muddatlar, resurslar, KPI va xavflar.",
  slide: "Professional taqdimot tayyorla: har slayd uchun sarlavha va 3-5 ta qisqa punkt, oxirida xulosa.",
  book: "Katta hajmli, boblarga bo'lingan, ravon va sifatli matn yoz.",
};
const MAXTOK = { chat: 1500, dm: 600, post: 900, plan: 3000, slide: 3500, book: 4000 };
const OAI = (url, model) => ({ url: () => url, model });
const DEF = {
  vercel: { url: () => "", model: "openai/gpt-4.1-mini" },
  claude: { url: () => "https://api.anthropic.com/v1/messages", model: "claude-sonnet-5-5" },
  gemini: { url: (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, model: "gemini-2.5-flash" },
  openai: OAI("https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
  openrouter: OAI("https://openrouter.ai/api/v1/chat/completions", "openai/gpt-4o-mini"),
  groq: OAI("https://api.groq.com/openai/v1/chat/completions", "llama-3.3-70b-versatile"),
  custom: OAI("", ""),
};

async function call(p, system, msgs, max, ms) {
  const kind = String(p.kind || "").toLowerCase();
  const D = DEF[kind] || DEF.custom;
  const model = p.model || D.model;
  if (kind === "vercel") {
    if (!model) throw new Error("model kiritilmagan");
    const { generateText, gateway } = await import("ai");
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms);
    try {
      const { text } = await generateText({ model: gateway(model), system, messages: msgs, maxOutputTokens: max, abortSignal: ac.signal });
      if (!text.trim()) throw new Error("bo'sh javob");
      return text.trim();
    } finally { clearTimeout(timer); }
  }
  const url = p.endpoint || D.url(model);
  if (!url || !model) throw new Error("endpoint/model kiritilmagan");
  const h = { "Content-Type": "application/json" };
  let body, pick;
  if (kind === "claude") {
    h["x-api-key"] = p.api_key; h["anthropic-version"] = "2023-06-01";
    body = { model, max_tokens: max, system, messages: msgs };
    pick = (d) => (d.content || []).map((x) => x.text || "").join("");
  } else if (kind === "gemini") {
    h["x-goog-api-key"] = p.api_key;
    body = { systemInstruction: { parts: [{ text: system }] }, contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })), generationConfig: { maxOutputTokens: max } };
    pick = (d) => ((d.candidates || [])[0]?.content?.parts || []).map((x) => x.text || "").join("");
  } else {
    h.Authorization = "Bearer " + p.api_key;
    body = { model, max_tokens: max, messages: [{ role: "system", content: system }, ...msgs] };
    pick = (d) => d.choices?.[0]?.message?.content || "";
  }
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { method: "POST", headers: h, body: JSON.stringify(body), signal: ac.signal });
    const raw = await r.text();
    let d = {}; try { d = JSON.parse(raw); } catch {}
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(d.error?.message || d.error || raw).toString().slice(0, 160)}`);
    const text = pick(d).trim();
    if (!text) throw new Error("bo'sh javob");
    return text;
  } finally { clearTimeout(t); }
}

module.exports = wrap(async (req, b) => {
  const started = Date.now();
  const u = await user(req);
  const task = String(b.task || "");
  const cost = COSTS[task];
  if (!cost) throw new HttpError(400, "Noma'lum amal turi");
  const prompt = String(b.prompt || "").trim().slice(0, 8000);
  if (!prompt) throw new HttpError(400, "Matn kiriting");

  const prof = await profile(u);
  if (!prof || prof.credits < cost) throw new HttpError(402, "Kredit yetarli emas. Balansni to'ldiring.");

  const { data: all } = await db().from("providers").select("*").eq("enabled", true).order("priority", { ascending: true });
  const list = (all || []).filter((p) => {
    if (String(p.kind || "").toLowerCase() !== "vercel" && !p.api_key) return false;
    const t = Array.isArray(p.tasks) ? p.tasks : String(p.tasks || "").split(",").map((s) => s.trim()).filter(Boolean);
    return !t.length || t.includes("all") || t.includes(task);
  });
  if (!list.length) throw new HttpError(503, "AI provayder sozlanmagan. Admin paneldan API kalit qo'shilishi kerak.");

  const hist = (Array.isArray(b.history) ? b.history : []).slice(-8)
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  const msgs = [...hist, { role: "user", content: prompt }];

  let text = "", used = "", last = "";
  for (const p of list) {
    const left = 55000 - (Date.now() - started);
    if (left < 4000) break;
    try { text = await call(p, SYS[task], msgs, MAXTOK[task], Math.min(left, 45000)); used = p.name; break; }
    catch (e) { last = `${p.name}: ${e.name === "AbortError" ? "vaqt tugadi" : e.message}`; }
  }
  if (!text) throw new HttpError(502, "AI javob bermadi. " + last);

  const { data: bal, error } = await db().rpc("spend_credits", { uid: u.id, amt: cost });
  if (error) throw new HttpError(500, error.message);
  if (bal === -1) throw new HttpError(402, "Kredit yetarli emas");
  return { text, credits: bal, cost, provider: used };
});
