// Vercel serverless version of the chat endpoint, with a small shield:
// - per-visitor rate limit, so one spammer can't burn the whole free quota
// - caps on how much history/text each request can send to Gemini
// - generic error messages (no raw Gemini errors shown to visitors)
// Set GEMINI_API_KEY (and optionally TAVILY_API_KEY, GEMINI_IMAGE_MODEL) in Vercel > Project > Settings > Environment Variables.
// Image generation rides the same rate limit; askOrbit's result (including
// a generated image, when present) passes through unchanged below.
// Gmail + Calendar + YouTube + Spotify: the browser sends small summaries it fetched
// Roblox: public profile summary by username (no login).
// with the user's own read-only Google token (the token itself never
// reaches this server). Sanitised/capped below, then injected by orbit.js.
// Documents: askOrbit may return document {title, markdown}; it passes
// through unchanged too. Stored documents in history are sanitised and
// capped below so follow-up edits keep context without huge payloads.
const { askOrbit, cleanCharacter, cleanWidget, cleanVoiceTone, cleanExtraMessages, cleanFileContext, cleanFollowUps, cleanAgentActions, cleanAgentContext, cleanUniqueMode, cleanUnique, cleanToneMode, cleanReplyText } = require("../lib/orbit");
let pushLib = null;
try { pushLib = require("../lib/push"); } catch (e) { /* push is optional; chat must never break */ }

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

function sanitizeSpotifyContext(raw) {
  if (!raw || typeof raw !== "object") return null;
  const tracks = (list) => (Array.isArray(list) ? list : []).slice(0, 10).map((t) => {
    if (!t || typeof t !== "object") return null;
    const out = { title: cleanText(t.title, 160), artists: cleanText(t.artists, 200),
      album: cleanText(t.album, 160), playedAt: cleanText(t.playedAt, 40) };
    return out.title ? out : null;
  }).filter(Boolean);
  const out = {
    topTracks: tracks(raw.topTracks),
    topArtists: (Array.isArray(raw.topArtists) ? raw.topArtists : []).slice(0, 10).map((a) => {
      if (!a || typeof a !== "object") return null;
      return { name: cleanText(a.name, 120),
        genres: (Array.isArray(a.genres) ? a.genres : []).slice(0, 4).map((g) => cleanText(g, 60)).filter(Boolean) };
    }).filter((a) => a && a.name),
    recent: tracks(raw.recent),
    nowPlaying: tracks(raw.nowPlaying ? [raw.nowPlaying] : [])[0] || null,
    isPlaying: raw.isPlaying === true,
  };
  return (out.topTracks.length || out.topArtists.length || out.recent.length || out.nowPlaying) ? out : null;
}
function sanitizeYouTubeContext(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {
    channelTitle: cleanText(raw.channelTitle, 120),
    subscriberCount: cleanText(raw.subscriberCount, 30),
    videoCount: cleanText(raw.videoCount, 30),
    subscriptions: (Array.isArray(raw.subscriptions) ? raw.subscriptions : []).slice(0, 15).map((s) => {
      if (!s || typeof s !== "object") return null;
      return { title: cleanText(s.title, 160), channelId: cleanText(s.channelId, 60) };
    }).filter((s) => s && s.title),
    likedVideos: (Array.isArray(raw.likedVideos) ? raw.likedVideos : []).slice(0, 10).map((v) => {
      if (!v || typeof v !== "object") return null;
      return { title: cleanText(v.title, 200), channelTitle: cleanText(v.channelTitle, 120),
        publishedAt: cleanText(v.publishedAt, 40) };
    }).filter((v) => v && v.title),
  };
  return (out.channelTitle || out.subscriptions.length || out.likedVideos.length) ? out : null;
}
function sanitizeRobloxContext(raw) {
  if (!raw || typeof raw !== "object") return null;
  const username = cleanText(raw.username, 40);
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return null;
  const avatarUrl = cleanText(raw.avatarUrl, 500);
  return {
    username,
    displayName: cleanText(raw.displayName, 60),
    userId: Math.max(0, Math.min(1e13, Number(raw.userId) || 0)),
    description: cleanText(raw.description, 300),
    created: cleanText(raw.created, 40),
    isBanned: raw.isBanned === true,
    avatarUrl: /^https:\/\/[A-Za-z0-9.-]+\.roblox\.com\//.test(avatarUrl) ? avatarUrl : "",
    friendsCount: raw.friendsCount === null || raw.friendsCount === undefined ? null
      : Math.max(0, Number(raw.friendsCount) || 0),
    followersCount: raw.followersCount === null || raw.followersCount === undefined ? null
      : Math.max(0, Number(raw.followersCount) || 0),
    games: (Array.isArray(raw.games) ? raw.games : []).slice(0, 10).map((g) => {
      if (!g || typeof g !== "object") return null;
      return { name: cleanText(g.name, 160), description: cleanText(g.description, 200),
        placeVisits: g.placeVisits === null || g.placeVisits === undefined ? null
          : Math.max(0, Number(g.placeVisits) || 0),
        created: cleanText(g.created, 40), updated: cleanText(g.updated, 40) };
    }).filter((g) => g && g.name),
  };
}

// Widget specs in history + Live pacing hint: validated by the same
// strict cleaners orbit.js uses, so nothing extra reaches the model.
function sanitizeWidget(raw) { return cleanWidget(raw); }
function sanitizeVoiceTone(raw) { return cleanVoiceTone(raw); }
function sanitizeCharacter(v) { return cleanCharacter(v); }
function sanitizePersona(v) {
  const p = String(v || "").trim().toLowerCase();
  return ["build", "study", "chill", "savage", "friendly", "genius", "professional", "custom"].includes(p) ? p : "chill";
}
function sanitizeToneMode(v) { return cleanToneMode(v); }
function sanitizePersonalityCustom(v) {
  return String(v || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}
function sanitizeHomeworkAnswers(raw) { return raw === true; }
// Past-chat recall snippets retrieved on-device; capped hard here too.
function sanitizeRecallContext(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list.slice(0, 20)) {
    if (out.length >= 3) break;
    if (!r || typeof r !== "object") continue;
    const text = cleanText(r.text, 280);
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
function sanitizeFileContext(raw){ return cleanFileContext(raw); }
function sanitizeAgentContext(raw){ return cleanAgentContext(raw); }
function sanitizeUniqueMode(v){ return cleanUniqueMode(v); }
function sanitizeUniqueFields(m){
  if(!m || typeof m !== "object") return {};
  const mode = cleanUniqueMode(m.uniqueMode) ||
    (m.duo ? "duo" : "");
  const u = cleanUnique(m, mode);
  return { duo: u.duo, game: u.game, court: u.court, roast: u.roast, uniqueMode: mode };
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
    const { messages, now, memory, image, pdfContext, videoContext, live, persona, character, recallContext, gmailContext, calendarContext, gmailError, calendarError, spotifyContext, youtubeContext, robloxContext, spotifyError, youtubeError, robloxError, voiceTone, deepResearch, imageEdit, fileContext, memoryPaused, agentContext, dailyBrief, uniqueMode, toneMode, homeworkAnswers, personalityCustom, pushSubscription, pushNotifyReply, pushReplyTag } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "No messages sent." });
    }
    // Only the last 20 messages, each capped — enough for Orbit to
    // cross-check your story, not enough to waste quota on huge payloads.
    const trimmed = messages.slice(-20).map((m) => {
      const out = {
        role: m.role === "orbit" ? "orbit" : "user",
        text: String(m.text || "").slice(0, 1600),
      };
      const doc = m.document;
      if (out.role === "orbit" && doc && typeof doc === "object"
          && typeof doc.markdown === "string" && doc.markdown.trim()) {
        out.document = {
          title: String(doc.title || "").slice(0, 120),
          markdown: doc.markdown.slice(0, 4000),
        };
      }
      if (out.role === "orbit" && m.widget) {
        out.widget = null; // Explode: widgets removed
      }
      out.extraMessages = [];
      if (out.role === "orbit") Object.assign(out, sanitizeUniqueFields(m));
      return out;
    });
    const safeMemory = Array.isArray(memory) ? memory.filter((x) => typeof x === 'string').map((x) => x.slice(0, 160)).slice(-24) : [];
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
      text: typeof pdfContext.text === "string" ? pdfContext.text.slice(0, 12000) : "",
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
      now, memory: memoryPaused === true ? [] : safeMemory, image: safeImage,
      pdfContext: safePdf && safePdf.text ? safePdf : null,
      videoContext: safeVideo,
      live: live === true,
      persona: sanitizePersona(persona),
      toneMode: sanitizeToneMode(toneMode),
      homeworkAnswers: sanitizeHomeworkAnswers(homeworkAnswers),
      personalityCustom: sanitizePersonalityCustom(personalityCustom),
      character: sanitizeCharacter(character),
      recallContext: sanitizeRecallContext(recallContext),
      gmailContext: null, // Explode: connections removed
      calendarContext: null,
      gmailError: false,
      calendarError: false,
      spotifyContext: null,
      youtubeContext: null,
      robloxContext: null,
      spotifyError: false,
      youtubeError: false,
      robloxError: false,
      voiceTone: live === true ? sanitizeVoiceTone(voiceTone) : null,
      deepResearch: deepResearch === true,
      imageEdit: imageEdit === true,
      fileContext: sanitizeFileContext(fileContext),
      memoryPaused: memoryPaused === true,
      agentContext: sanitizeAgentContext(agentContext),
      uniqueMode: sanitizeUniqueMode(uniqueMode),
      dailyBrief: dailyBrief === true,
    });
    // True Web Push for the reply: if the client passed its push
    // subscription, notify even if the app was killed while Luna was
    // thinking. The service worker suppresses it when Luna is on screen.
    // Fail safe + time-capped so push can never delay/break the reply.
    if (pushLib && pushNotifyReply === true && live !== true && pushLib.pushConfigured()) {
      try {
        const sub = pushLib.cleanSubscription(pushSubscription);
        if (sub) {
          const text = String(result.reply || "").replace(/\s+/g, " ").trim();
          const body = text ? text.slice(0, 160)
            : (result.document ? "Your document is ready."
            : result.image ? "Your image is ready." : (sanitizeCharacter(character)==="group" ? "Luna + Ezra replied." : sanitizeCharacter(character)==="ezra" ? "Ezra replied." : "Luna replied."));
          const tag = String(pushReplyTag || "vex-reply").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || "vex-reply";
          await Promise.race([
            pushLib.sendPush(sub, { title: (sanitizeCharacter(character)==="group" ? "Luna + Ezra replied" : sanitizeCharacter(character)==="ezra" ? "Ezra replied" : "Luna replied"), body, tag, url: "/" },
              { ttlSeconds: 3600, timeoutMs: 2500 }),
            new Promise((r) => setTimeout(r, 2500)),
          ]);
        }
      } catch (e) { /* push failure never breaks chat */ }
    }
    // Final raw-JSON guard: no wrapper (response{"..."}, {"response":...})
    // ever reaches the client, whatever path produced the reply.
    result.reply = cleanReplyText(result.reply);
    if (result.duo) result.duo = { luna: cleanReplyText(result.duo.luna), ezra: cleanReplyText(result.duo.ezra) };
    if (result.verdict) result.verdict = cleanReplyText(result.verdict);
    if (result.title) result.title = cleanReplyText(result.title);
    result.extraMessages = [];
    result.widget = null; // Explode: widgets removed
    result.followUps = live === true ? [] : cleanFollowUps(result.followUps);
    { const u = cleanUnique(result, result.uniqueMode || sanitizeUniqueMode(uniqueMode) ||
        (sanitizeCharacter(character) === "group" ? "duo" : ""));
      result.duo = u.duo; result.game = u.game; result.court = u.court;
      result.roast = u.roast; delete result['au'+'ra']; result.uniqueMode = u.mode; }
    result.agentActions = cleanAgentActions(result.agentActions);
    if (memoryPaused === true) result.remember = [];
    return res.status(200).json(result);
  } catch (e) {
    console.error(e);
    const quota =
      e?.code === "QUOTA" ||
      e?.upstreamStatus === 429 ||
      /quota|RESOURCE_EXHAUSTED/i.test(String(e?.message || ""));
    const code = String(e?.code || (e?.upstreamStatus ? "UPSTREAM_" + e.upstreamStatus : "UNKNOWN")).replace(/[^A-Z0-9_]/gi, "").slice(0, 40) || "UNKNOWN";
    if (quota) {
      return res.status(429).json({
        error:
          "Luna is recharging — too many people talking at once 🤦‍♂️ give her a bit and try again.",
        code: "QUOTA",
      });
    }
    return res.status(502).json({
      error: "Luna's brain hiccuped (" + code + "). Try again in a minute.",
      code,
    });
  }
};

module.exports.sanitizeGmailContext = sanitizeGmailContext;
module.exports.sanitizeCalendarContext = sanitizeCalendarContext;
module.exports.sanitizePersona = sanitizePersona;
module.exports.sanitizeToneMode = sanitizeToneMode;
module.exports.sanitizeHomeworkAnswers = sanitizeHomeworkAnswers;
module.exports.sanitizePersonalityCustom = sanitizePersonalityCustom;
module.exports.sanitizeCharacter = sanitizeCharacter;
module.exports.sanitizeRecallContext = sanitizeRecallContext;
module.exports.sanitizeSpotifyContext = sanitizeSpotifyContext;
module.exports.sanitizeYouTubeContext = sanitizeYouTubeContext;
module.exports.sanitizeRobloxContext = sanitizeRobloxContext;
module.exports.sanitizeWidget = sanitizeWidget;
module.exports.sanitizeVoiceTone = sanitizeVoiceTone;
module.exports.sanitizeExtraMessages = () => [];
module.exports.sanitizeFileContext = sanitizeFileContext;
module.exports.sanitizeAgentContext = sanitizeAgentContext;
module.exports.sanitizeUniqueMode = sanitizeUniqueMode;
module.exports.sanitizeUniqueFields = sanitizeUniqueFields;
