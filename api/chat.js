// Vercel serverless version of the chat endpoint, with a small shield:
// - per-visitor rate limit, so one spammer can't burn the whole free quota
// - caps on how much history/text each request can send to Gemini
// - generic error messages (no raw Gemini errors shown to visitors)
// Set GEMINI_API_KEY (and optionally TAVILY_API_KEY, GEMINI_IMAGE_MODEL) in Vercel > Project > Settings > Environment Variables.
// Image generation rides the same rate limit; askOrbit's result (including
// a generated image, when present) passes through unchanged below.
// Documents: askOrbit may return document {title, markdown}; it passes
// through unchanged too. Stored documents in history are sanitised and
// capped below so follow-up edits keep context without huge payloads.
const { askOrbit } = require("../lib/orbit");

// Best-effort in-memory limiter. Serverless instances reset, so this stops
// bursts and casual spam rather than being a perfect wall — that's fine here.
const hits = new Map(); // ip -> [timestamps]
const LIMIT = 30; // messages
const WINDOW_MS = 10 * 60 * 1000; // per 10 minutes

function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // don't grow forever
  return recent.length > LIMIT;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const ip =
    String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "unknown";
  if (rateLimited(ip)) {
    return res.status(429).json({
      error: "slow down. you've sent a lot of messages — give it a few minutes.",
    });
  }

  try {
    const { messages, now, memory, image } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "No messages sent." });
    }
    // Only the last 20 messages, each capped — enough for Orbit to
    // cross-check your story, not enough to waste quota on huge payloads.
    const trimmed = messages.slice(-20).map((m) => {
      const out = {
        role: m.role === "orbit" ? "orbit" : "user",
        text: String(m.text || "").slice(0, 2000),
      };
      const doc = m.document;
      if (out.role === "orbit" && doc && typeof doc === "object"
          && typeof doc.markdown === "string" && doc.markdown.trim()) {
        out.document = {
          title: String(doc.title || "").slice(0, 120),
          markdown: doc.markdown.slice(0, 12000),
        };
      }
      return out;
    });
    const safeMemory = Array.isArray(memory) ? memory.filter((x) => typeof x === 'string').map((x) => x.slice(0, 200)).slice(0, 40) : [];
    // Phase 2 image: validate type + size before it reaches Gemini/quota.
    let safeImage = null;
    if (image != null) {
      const okTypes = ["image/jpeg", "image/png", "image/webp"];
      if (!okTypes.includes(image.mimeType) || typeof image.data !== "string" || !image.data) {
        return res.status(400).json({ error: "That image type isn't supported — send a JPG, PNG or WebP." });
      }
      if (image.data.length > 2 * 1024 * 1024) { // ~2MB base64 cap
        return res.status(413).json({ error: "That image is too big — try a smaller one." });
      }
      safeImage = { mimeType: image.mimeType, data: image.data };
    }
    const result = await askOrbit(trimmed, { now, memory: safeMemory, image: safeImage });
    return res.status(200).json(result);
  } catch (e) {
    console.error(e);
    const quota =
      e?.code === "QUOTA" ||
      e?.upstreamStatus === 429 ||
      /quota|RESOURCE_EXHAUSTED/i.test(String(e?.message || ""));
    if (quota) {
      return res.status(429).json({
        error:
          "Astra is recharging — too many people talking at once 🤦‍♂️ give him a bit and try again.",
      });
    }
    return res.status(502).json({
      error: "Astra's brain hiccuped. Try again in a minute.",
    });
  }
};
