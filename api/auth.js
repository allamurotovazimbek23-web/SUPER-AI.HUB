const { wrap, db, fresh, HttpError } = require("../lib/core");

module.exports = wrap(async (req, b) => {
  if (b.action === "refresh") {
    const { data, error } = await fresh().auth.refreshSession({ refresh_token: String(b.refresh || "") });
    if (error || !data.session) throw new HttpError(401, "Sessiya tugagan");
    return { token: data.session.access_token, refresh: data.session.refresh_token };
  }
  const email = String(b.email || "").trim().toLowerCase();
  const pw = String(b.password || "");
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, "Email noto'g'ri kiritilgan");
  if (pw.length < 6) throw new HttpError(400, "Parol kamida 6 ta belgidan iborat bo'lsin");

  if (b.action === "signup") {
    const { data, error } = await db().auth.admin.createUser({ email, password: pw, email_confirm: true });
    if (error) throw new HttpError(400, /registered|exists/i.test(error.message) ? "Bu email allaqachon ro'yxatdan o'tgan" : error.message);
    await db().from("profiles").upsert({ id: data.user.id, email, credits: 50 }, { onConflict: "id", ignoreDuplicates: true });
  }
  const { data, error } = await fresh().auth.signInWithPassword({ email, password: pw });
  if (error || !data.session) throw new HttpError(401, "Email yoki parol noto'g'ri");
  return { token: data.session.access_token, refresh: data.session.refresh_token };
});
