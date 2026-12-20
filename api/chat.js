// Vercel serverless version of the chat endpoint, with a small shield:
// - per-visitor rate limit, so one spammer can't burn the whole free quota
// - caps on how much history/text each request can send to Gemini
// - generic error messages (no raw Gemini errors shown to visitors)
// Set GEMINI_API_KEY (and optionally TAVILY_API_KEY, GEMINI_IMAGE_MODEL) in Vercel > Project > Settings > Environment Variables.
// Image generation rides the same rate limit; askOrbit's result (including
// a generated image, when present) passes through unchanged below.
// Gmail + Calendar: the browser sends small metadata summaries it fetched
// with the user's own read-only Google token (the token itself never
// reaches this server). Sanitised/capped below, then injected by orbit.js.
// Documents: askOrbit may return document {title, markdown}; it passes
// through unchanged too. Stored documents in history are sanitised and
// capped below so follow-up edits keep context without huge payloads.
const { askOrbit } = require("../lib/orbit");

// Best-effort in-memory limiter. Serverless instances reset, so this stops
// bursts and casual spam rather than being a perfect wall — that's fine here.
const hits = new Map(); // ip -> [timestamps]
const LIMIT = 30; // messages
const WINDOW_MS = 10 * 60 * 1000; // per 10 minutes

function cleanText(v, cap) {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, cap) : "";
}
// null = not requested / not provided; [] = checked, nothing found.
function sanitizeGmailContext(list) {
  if (!Array.isArray(list)) return null;
  return list.slice(0, 10).map((e) => {
    if (!e || typeof e !== "object") return null;
    const out = {
      from: cleanText(e.from, 200),
      subject: cleanText(e.subject, 200),
      date: cleanText(e.date, 80),
      snippet: cleanText(e.snippet, 300),
      unread: e.unread === true,
    };
    return (out.from || out.subject || out.snippet) ? out : null;
  }).filter(Boolean);
}
function sanitizeCalendarContext(list) {
  if (!Array.isArray(list)) return null;
  return list.slice(0, 20).map((e) => {
    if (!e || typeof e !== "object") return null;
    const out = {
      summary: cleanText(e.summary, 200),
      start: cleanText(e.start, 80),
      end: cleanText(e.end, 80),
      location: cleanText(e.location, 200),
      description: cleanText(e.description, 300),
      allDay: e.allDay === true,
    };
    return (out.summary || out.start) ? out : null;
  }).filter(Boolean);
}

function sanitizePersona(v) {
  const p = String(v || "").trim().toLowerCase();
  return ["build", "study", "chill"].includes(p) ? p : "chill";
}
// Past-chat recall snippets retrieved on-device; capped hard here too.
function sanitizeRecallContext(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list.slice(0, 20)) {
    if (out.length >= 5) break;
    if (!r || typeof r !== "object") continue;
    const text = cleanText(r.text, 500);
    if (text.length < 12) continue;
    out.push({
      title: cleanText(r.title, 80) || "Past chat",
      role: r.role === "orbit" ? "orbit" : "user",
      when: cleanText(r.when, 40),
      text,
    });
  }
  return out;
}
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
    const { messages, now, memory, image, pdfContext, videoContext, live, persona, recallContext, gmailContext, calendarContext, gmailError, calendarError } = req.body || {};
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
    // PDF excerpt + video frames + Live flag: capped again in orbit.js.
    const safePdf = pdfContext && typeof pdfContext === "object" ? {
      name: cleanText(pdfContext.name, 120),
      pages: Math.max(0, Math.min(10000, Number(pdfContext.pages) || 0)),
      text: typeof pdfContext.text === "string" ? pdfContext.text.slice(0, 30000) : "",
      truncated: pdfContext.truncated === true,
    } : null;
    let safeVideo = null;
    if (videoContext && typeof videoContext === "object" && Array.isArray(videoContext.frames)) {
      const frames = [];
      let total = 0;
      for (const f of videoContext.frames.slice(0, 24)) {
        if (frames.length >= 6) break;
        if (!f || !["image/jpeg", "image/png", "image/webp"].includes(f.mimeType)
            || typeof f.data !== "string" || !f.data || f.data.length > 900000) continue;
        total += f.data.length;
        if (total > 3600000) break;
        frames.push({ mimeType: f.mimeType, data: f.data, at: Math.max(0, Math.min(3600, Number(f.at) || 0)) });
      }
      if (frames.length) safeVideo = {
        name: cleanText(videoContext.name, 120),
        duration: Math.max(0, Math.min(3600, Number(videoContext.duration) || 0)),
        frames,
      };
    }
    const result = await askOrbit(trimmed, {
      now, memory: safeMemory, image: safeImage,
      pdfContext: safePdf && safePdf.text ? safePdf : null,
      videoContext: safeVideo,
      live: live === true,
      persona: sanitizePersona(persona),
      recallContext: sanitizeRecallContext(recallContext),
      gmailContext: sanitizeGmailContext(gmailContext),
      calendarContext: sanitizeCalendarContext(calendarContext),
      gmailError: gmailError === true,
      calendarError: calendarError === true,
    });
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
          "Vex is recharging — too many people talking at once 🤦‍♂️ give him a bit and try again.",
      });
    }
    return res.status(502).json({
      error: "Vex's brain hiccuped. Try again in a minute.",
    });
  }
};

module.exports.sanitizeGmailContext = sanitizeGmailContext;
module.exports.sanitizeCalendarContext = sanitizeCalendarContext;
module.exports.sanitizePersona = sanitizePersona;
module.exports.sanitizeRecallContext = sanitizeRecallContext;
