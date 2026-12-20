// Luna & Ezra Web Push endpoint. Deploy to api/push.js (needs lib/push.js).
//   GET  /api/push                 -> {configured, publicKey, storeConfigured}
//   POST {action:"subscribe", subscription}   store (if Supabase set up)
//   POST {action:"unsubscribe", endpoint}
//   POST {action:"test", subscription, delaySeconds}  test push to YOUR sub
//   POST {action:"schedule-idle", subscription, jobId, delaySeconds, tag, category}
//        Holds this function open for the delay, then pushes a server-chosen
//        idle line. If the app is killed meanwhile, the function keeps
//        running and the push still lands. Client abort / cancel job stops it.
//   POST {action:"cancel", jobId}
//   GET|POST ?action=cron  (Authorization: Bearer $CRON_SECRET)
//        Sends due stored jobs — backup path for an external 1-min cron.
// Fail safe: unconfigured VAPID returns configured:false, never an error
// that breaks the client. No arbitrary text to arbitrary subscriptions:
// test/idle bodies are fixed server-side lines.
const push = require("../lib/push");

const hits = new Map();
function rateLimited(key, limit, windowMs) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > limit;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Idle lines are chosen server-side from the category only, so this
// endpoint can't be used to spam custom text at a stolen subscription.
const IDLE_LINES = {
  generic: ["hello?? did my honesty knock you offline 😭",
            "six seconds of silence is crazy, say something",
            "nah don't go quiet on me, we were getting somewhere"],
  caught: ["silence? yeah, that's what I thought 😭",
           "going quiet won't un-catch you btw 🤦‍♂️"],
  glaze: ["still the goat btw. don't let the silence humble you"],
  homework: ["staring at the step won't solve it. try it, I'll check your work",
             "pencil. paper. one step. go."],
  document: ["the card isn't gonna read itself btw"],
  image: ["rate it, don't just stare at it"],
  code: ["run it. staring won't compile it"],
  question: ["that question wasn't rhetorical btw"],
};
function idleLine(category) {
  const pool = IDLE_LINES[category] || IDLE_LINES.generic;
  return pool[Math.floor(Math.random() * pool.length)];
}
const cleanTag = (v) => String(v || "vex").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || "vex";
const cleanJobId = (v) => {
  const s = String(v || "");
  return /^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : null;
};

module.exports = async (req, res) => {
  const action = (req.query && req.query.action) || (req.body && req.body.action) || "";
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    (req.socket && req.socket.remoteAddress) || "unknown";

  if (req.method === "GET" && action !== "cron") {
    return res.status(200).json({
      configured: push.pushConfigured(),
      publicKey: push.vapidPublicKey(),
      storeConfigured: push.storeConfigured(),
    });
  }

  if (action === "cron") {
    const secret = String(process.env.CRON_SECRET || "");
    const given = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "") ||
      String(req.headers["x-cron-secret"] || "");
    if (!secret || given !== secret) return res.status(401).json({ error: "nope" });
    if (!push.pushConfigured() || !push.storeConfigured())
      return res.status(200).json({ sent: 0, note: "push/store not configured" });
    const jobs = await push.dueJobs(20);
    let sent = 0;
    for (const job of jobs) {
      const r = await push.sendPush(job.subscription, job.payload, { ttlSeconds: 3600 });
      await push.markJob(job.id, { sent_at: new Date().toISOString() });
      if (r.ok) sent++;
      if (r.gone && job.subscription) await push.deleteSubscription(job.subscription.endpoint);
    }
    return res.status(200).json({ sent, due: jobs.length });
  }

  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const body = req.body || {};

  if (!push.pushConfigured()) {
    return res.status(200).json({ ok: false, configured: false,
      note: "Web Push not set up yet — local notifications still work." });
  }
  if (rateLimited("push:" + ip, 60, 10 * 60 * 1000))
    return res.status(429).json({ error: "slow down" });

  try {
    if (action === "subscribe") {
      const sub = push.cleanSubscription(body.subscription);
      if (!sub) return res.status(400).json({ error: "bad subscription" });
      let userId = null;
      const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (token) userId = await push.userIdFromToken(token);
      const stored = push.storeConfigured() ? await push.storeSubscription(sub, userId) : false;
      return res.status(200).json({ ok: true, configured: true, stored });
    }

    if (action === "unsubscribe") {
      const endpoint = typeof body.endpoint === "string" ? body.endpoint.slice(0, 1024) : "";
      if (!push.isPushEndpoint(endpoint)) return res.status(400).json({ error: "bad endpoint" });
      const deleted = push.storeConfigured() ? await push.deleteSubscription(endpoint) : false;
      return res.status(200).json({ ok: true, deleted });
    }

    if (action === "cancel") {
      const jobId = cleanJobId(body.jobId);
      if (!jobId) return res.status(400).json({ error: "bad jobId" });
      const cancelled = push.storeConfigured()
        ? await push.markJob(jobId, { cancelled: true }) : false;
      return res.status(200).json({ ok: true, cancelled });
    }

    if (action === "test" || action === "schedule-idle") {
      const sub = push.cleanSubscription(body.subscription);
      if (!sub) return res.status(400).json({ error: "bad subscription" });
      if (rateLimited("pushsend:" + push.endpointHash(sub.endpoint), 20, 10 * 60 * 1000))
        return res.status(429).json({ error: "slow down" });
      const delaySeconds = Math.max(0, Math.min(25, Number(body.delaySeconds) || 0));
      const payload = action === "test"
        ? { title: "Luna & Ezra", body: "push works. now I can find you anywhere 😭",
            tag: "vex-push-test", url: "/" }
        : { title: "Luna & Ezra", body: idleLine(String(body.category || "generic")),
            tag: cleanTag(body.tag), url: "/" };
      const jobId = action === "schedule-idle" ? cleanJobId(body.jobId) : null;
      if (jobId && push.storeConfigured()) {
        await push.createJob({
          id: jobId, endpoint: sub.endpoint, subscription: sub, payload,
          send_at: new Date(Date.now() + delaySeconds * 1000).toISOString(),
        });
      }
      // Wait out the delay in this function. Client abort (typing again /
      // coming back to the app) or a cancelled stored job stops the push.
      let aborted = false;
      if (req.on) req.on("close", () => { aborted = true; });
      const deadline = Date.now() + delaySeconds * 1000;
      while (Date.now() < deadline) {
        await sleep(Math.min(1000, deadline - Date.now()));
        if (aborted && !res.writableEnded) {
          // Only treat close as cancel if the socket really went away
          // before we responded; stored-job cancel is the reliable path.
          if (req.socket && req.socket.destroyed) {
            if (jobId && push.storeConfigured())
              await push.markJob(jobId, { cancelled: true });
            return; // client gone; nothing to respond to
          }
          aborted = false;
        }
        if (jobId && push.storeConfigured()) {
          const state = await push.jobState(jobId);
          if (state && (state.cancelled || state.sent_at))
            return res.status(200).json({ ok: true, sent: false, cancelled: true });
        }
      }
      const r = await push.sendPush(sub, payload, { ttlSeconds: 3600 });
      if (jobId && push.storeConfigured())
        await push.markJob(jobId, { sent_at: new Date().toISOString() });
      if (r.gone && push.storeConfigured()) await push.deleteSubscription(sub.endpoint);
      if (!res.writableEnded)
        return res.status(200).json({ ok: r.ok, sent: r.ok, status: r.status, gone: !!r.gone });
      return;
    }

    return res.status(400).json({ error: "unknown action" });
  } catch (e) {
    console.error(e);
    if (!res.writableEnded) return res.status(502).json({ error: "push hiccuped" });
  }
};

// Give the held schedule-idle/test requests room (delay is capped at 25s).
module.exports.config = { maxDuration: 30 };
module.exports.idleLine = idleLine;
module.exports.cleanJobId = cleanJobId;
