// Luna safety endpoint -> deploy as api/safety.js
// Actions: analytics (aggregate counts only), report, account_deletion.
// No analytics identifiers, chat content, IPs or fingerprints are stored.
// Reports/deletion requests are logged server-side (Vercel logs) with only
// the fields the user explicitly submitted; move to a durable table +
// monitored inbox before Play Store launch (see PLAY-PREP.md).
const counts = Object.create(null);
const hits = new Map();
const EVENTS = new Set([
  "app_opened", "onboarding_character", "onboarding_question",
  "tone_toggled", "report_opened", "report_sent",
  "delete_opened", "delete_completed",
  "lie_share_shown", "lie_share_clicked",
]);
const CATEGORIES = new Set(["offensive", "unsafe", "sexual", "hate", "inaccurate", "other"]);

function clean(v, cap) {
  return typeof v === "string"
    ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, cap)
    : "";
}
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 60;
}

module.exports = async (req, res) => {
  if (req.method === "GET") {
    return res.status(200).json({ ok: true, counts });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()
    || req.socket?.remoteAddress || "unknown";
  if (rateLimited(ip)) return res.status(429).json({ error: "slow down" });

  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  const action = clean(body.action, 40);

  if (action === "analytics") {
    const event = clean(body.event, 40);
    if (!EVENTS.has(event)) return res.status(400).json({ error: "unknown event" });
    counts[event] = (counts[event] || 0) + 1;
    return res.status(200).json({ ok: true });
  }
  if (action === "report") {
    const category = CATEGORIES.has(body.category) ? body.category : "other";
    const details = clean(body.details, 600);
    const reply = clean(body.reply, 500);
    // Explicit user submission only. Review in Vercel logs until durable store lands.
    console.log("[luna-report]", JSON.stringify({ at: new Date().toISOString(), category, details, reply }));
    counts.report_sent = (counts.report_sent || 0) + 1;
    return res.status(200).json({ ok: true });
  }
  if (action === "account_deletion") {
    const email = clean(body.email, 160);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "invalid email" });
    }
    console.log("[luna-account-deletion]", JSON.stringify({ at: new Date().toISOString(), email: email || null }));
    counts.delete_completed = (counts.delete_completed || 0) + 1;
    return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ error: "unknown action" });
};
module.exports._counts = counts;
module.exports._events = EVENTS;
