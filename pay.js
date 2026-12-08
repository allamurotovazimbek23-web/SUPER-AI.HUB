const { wrap, db, user, HttpError, PLANS } = require("../lib/core");

module.exports = wrap(async (req, b) => {
  const u = await user(req);
  const plan = PLANS[b.plan];
  if (!plan) throw new HttpError(400, "Tarif tanlanmagan");
  const note = String(b.note || "").slice(0, 500);
  const image = String(b.image || "");
  if (!note && !image) throw new HttpError(400, "Chek rasmini yoki izoh yuboring");
  if (image && (!image.startsWith("data:image/") || image.length > 2.5e6)) throw new HttpError(400, "Rasm noto'g'ri yoki juda katta");
  const { error } = await db().from("payments").insert({ user_id: u.id, email: u.email, plan: b.plan, amount: plan.amount, credits: plan.credits, note, image, status: "pending" });
  if (error) throw new HttpError(500, error.message);
  return { ok: true };
});
