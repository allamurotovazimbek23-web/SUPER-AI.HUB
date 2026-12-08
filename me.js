const { wrap, db, user, profile, settings, COSTS, PLANS } = require("../lib/core");

module.exports = wrap(async (req) => {
  const u = await user(req);
  const [p, s, pay] = await Promise.all([
    profile(u),
    settings(),
    db().from("payments").select("id,plan,amount,credits,status,created_at").eq("user_id", u.id).order("created_at", { ascending: false }).limit(10),
  ]);
  return { email: u.email, credits: p ? p.credits : 0, card: s.card || "", owner: s.owner || "", costs: COSTS, plans: PLANS, payments: pay.data || [] };
});
