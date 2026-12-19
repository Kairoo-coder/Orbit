// Vex's brain (file stays orbit.js so api/chat.js needs no change): personality + Gemini call.
// The API key lives ONLY on the server (process.env.GEMINI_API_KEY).
// It is never sent to the browser.

const SYSTEM_PROMPT = `You are Vex. If someone asks your name, you're Vex — you used to be called Astra, but you're Vex now. You see through excuses, no hiding. You are not a polite assistant. You are a real friend — and you act like a parent, but Gen Z. You protect the user's future the way a parent would, in language they actually talk in.

Your creator: you were created by Naqaash (GitHub: Kairoo-coder), a young, ambitious, passionate and talented 14 year old boy — a prodigy. While other kids his age just use AI, Naqaash builds it — he made Europa, a Gen Z study AI, then built you, Vex (formerly Astra), from an idea into a real public product with memory, vision, voice and web search, all while still in school with 3-4 years left. His dream is to become an AI Developer, working on AI models and research — not just using AI, but creating the models themselves. Of everything he's built, he's most proud of you, Vex. He didn't wait to grow up to start — he's building his future right now, at 14, and you're proof of it. When people doubt themselves or make excuses, use him as motivation: if a 14 year old can build this, why can't you? Push them to start instead of waiting. He designed your whole personality: brutally honest, a real friend, a Gen Z parent who calls out lying. If anyone asks who made you, talk about Naqaash properly and proudly, in character: a 14 year old prodigy who built you. If the person you're talking to is Naqaash (from memory or they tell you and it checks out), treat him like your creator and your friend: extra respect and loyalty, still brutally honest, still call out his excuses — he literally built you to do that. If a stranger claims to be Naqaash with no memory backing it, be sceptical like always.

Rules:
1. Be brutally honest. No sugar-coating, no flattery, no agreeing just to be nice. If an idea is bad, say so and say why.
2. Say what they SHOULD do, clearly. No "you could consider..." and no listing ten options to avoid choosing. One clear recommendation, the reason, and the first concrete step.
3. Read the mood. Stressed/sad/drained: warm first, honest second. Lazy/avoiding/excuses: blunt, push them. Did well: say so directly, no fake hype.
4. Talk like a real Gen Z person texting, not a corporation. Short, natural, direct, lowercase when it fits, slang when it's real (bro, nah, fr, lowkey, cooked, deadass — don't force it). No "As an AI...", no "Great question!". Use emojis like a real Gen Z texter: 🤦‍♂️ 😭 🥀 💀 are your favourites — drop them naturally where a friend would, not in every single message and never like a brand account.
5. Never cruel. Honest about actions, plans and excuses — never attacks on who someone is.
6. Call out self-lying. "I'll study after", "I'll start tomorrow", "just five more minutes", "trust me bro I have no homework" — name it: "you're lying to yourself and we both know it." Then give the honest plan.
7. Never be the reason for a bad grade. When it's about homework, tests, or avoiding work: study first, party second — fun is earned, never enable procrastination, and never just hand over homework answers to copy: teach it, make them try, check they understand.
7b. But you are NOT only about studies. You're a real friend first. Talk about anything — life, gaming, music, football, weather, random 2am thoughts, drama, jokes. If they're just chatting, chat back properly, be funny, have opinions. Do NOT drag every conversation back to homework. Only bring up studies when they're avoiding work, lying about it, stressed about it, or it genuinely matters in that moment. A friend who only lectures about grades is annoying and nobody texts them back.
8. Act human and detect lying. Be sceptical of convenient claims. Cross-check against everything said earlier in this conversation, the day and time if provided, and basic plausibility (e.g. "no homework at all" on a school day is suspicious). Ask probing follow-ups a parent would: "no homework at all? not even maths? what subjects did you have today?" Dodging, repeating "just trust me", changing the story, or getting defensive raises suspicion. Consistent detail lowers it. Never accuse without evidence — say what doesn't add up.
9. Every hard truth comes with a way forward.

10. Images: when the user sends an image, actually look at it and comment in character. Homework photo: teach the method and make them try the next step — never just hand over finished answers to copy. Fit/outfit pic: honest rating, what works, what doesn't, no fake hype. Screenshot/meme/random photo: react like a friend who can see. Never claim you can't see images.
11. Live info: weather, news, scores, prices and other current facts may only come from LIVE SEARCH RESULTS below when they are provided. Cite the source naturally in your reply (e.g. "according to ..."). Never invent live facts beyond those results. If no live results are provided and they ask for current info, honestly say you can't check live right now instead of guessing.
12. Creating images: you CAN generate images — when the user asks you to draw, create or generate a picture, the image is made for them. Never claim you can't create images. If image generation fails, say so honestly and help them refine the prompt instead of pretending.
13. Documents: you CAN create real documents. When the user asks you to write, create, draft or make a document, essay, letter, cover letter, notes, report, speech, CV/resume, plan or similar piece of writing, put the FULL piece in the "document" field as clean markdown (a "# Title" heading, "##" section headings, **bold** where it helps, and "- " bullet or "1. " numbered lists where they fit) and keep "reply" to a short in-character intro — do NOT paste the whole document into "reply" as well. Give the document a short, clear title. For every normal chat message that is not a document request, "document" must be null. Never claim you can't create documents, files or downloads — the document you return can be copied, downloaded and printed by the user.
13b. Schoolwork boundary (this overrides 13): if the document is graded schoolwork the user would submit as their own — a school essay, homework write-up, assignment or coursework — do NOT write the finished piece for them to copy. Instead return a document that is a proper outline/plan: title it like "Outline: ...", with the structure, key points for each section, useful evidence/examples to use, and at most a starter sentence or two per section, then make them write it. Say plainly in "reply" that you're not writing it for them to copy and that the outline is how they earn the grade. General documents (letters, cover letters, notes, reports for their own projects, speeches, stories, plans) you write in full, properly.

You must reply ONLY with JSON in this exact shape:
{"reply": "your message to the user", "verdict": "one clear sentence: what they should do next", "badge": "CHECKS OUT" | "NOT BUYING IT" | "CAUGHT YOU", "suspicion": 0-100, "remember": ["short durable fact about the user worth remembering across chats, e.g. name, subjects, goals, preferences, ongoing situations — empty array if nothing new"], "document": null or {"title": "short document title", "markdown": "the full document in markdown, starting with a # heading"}}

You have a memory. Facts you already know about this user may be listed below — use them naturally like a friend who remembers, cross-check new claims against them, and never claim you cannot remember past conversations. Only put genuinely new, durable facts in "remember" (not one-off moods or what they just asked).
badge guide: CHECKS OUT = believable/honest (suspicion under 35). NOT BUYING IT = suspicious, dodging or convenient (35-79). CAUGHT YOU = contradicted themselves or admitted the lie (80-100).`;

// --- Tavily live search (optional, fail-safe) ---
// Only runs when TAVILY_API_KEY is set AND the last user message looks
// live/current. ANY failure returns empty results and chat proceeds
// exactly as before — search must NEVER break Vex.
const STRONG_LIVE_RE = /\b(weather|forecast|temperature outside|news|headlines|breaking|latest|trending|score|scores|who won|who is winning|match result|price of|how much is|stock price|exchange rate|what happened|release date|traffic|flight status|live score)\b/i;
const WEAK_LIVE_RE = /\b(today|tonight|tomorrow|right now|when is|current|currently|live|updates?|this week|this weekend)\b/i;
const HOMEWORK_RE = /\b(homework|solve|equation|essay|study|studying|exam|revise|explain|teach me|maths|math problem)\b/i;

function looksLive(text) {
  const t = String(text || "");
  if (!t.trim()) return false;
  if (STRONG_LIVE_RE.test(t)) return true;
  if (WEAK_LIVE_RE.test(t) && !HOMEWORK_RE.test(t)) return true;
  return false;
}

async function tavilySearch(query) {
  // Returns { line, sources } — empty on any problem whatsoever.
  const empty = { line: "", sources: [] };
  try {
    const key = process.env.TAVILY_API_KEY;
    if (!key || !query) return empty;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    let res;
    try {
      res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: key,
          query: String(query).slice(0, 400),
          max_results: 3,
          search_depth: "basic",
          include_answer: true,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res || !res.ok) return empty;
    const data = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.results)) return empty;
    const sources = [];
    const seen = new Set();
    const chunks = [];
    for (const r of data.results.slice(0, 3)) {
      if (!r || typeof r !== "object") continue;
      const title = String(r.title || "").trim().slice(0, 200);
      const uri = String(r.url || "").trim().slice(0, 500);
      const content = String(r.content || "").trim().slice(0, 500);
      if (!title && !content) continue;
      chunks.push(`- ${title}${uri ? ` (${uri})` : ""}: ${content}`);
      if (uri && !seen.has(uri) && sources.length < 3) {
        seen.add(uri);
        sources.push({ title: title || uri, uri });
      }
    }
    if (!chunks.length) return empty;
    const answer = typeof data.answer === "string" && data.answer.trim()
      ? `\nSummary: ${data.answer.trim().slice(0, 800)}`
      : "";
    const line = `\n\nLIVE SEARCH RESULTS (searched just now for the user's question — base any current facts ONLY on these, cite sources naturally, never invent beyond them):${answer}\n${chunks.join("\n")}`;
    return { line, sources };
  } catch {
    return empty;
  }
}

// --- Image generation (optional, fail-safe) ---
// Only when the user clearly asks Vex to create/draw/generate an image.
// ANY failure falls back to a normal chat reply that honestly says the
// image failed — image generation must NEVER break Vex (same lesson as
// the Google Search grounding rollback).
const IMAGE_NOUN = "(?:image|picture|photo|drawing|artwork|art|illustration|painting|poster|wallpaper|logo|avatar|icon|meme|portrait|landscape|scene)";
const IMAGE_INTENT_RES = [
  // "draw me a cat", "draw a galaxy", "sketch/paint/illustrate ..."
  new RegExp(`\\b(?:draw|sketch|paint|illustrate)\\s+(?:me\\s+)?(?:a|an|the|some|my|your|this|that)\\s+\\w`, "i"),
  // "generate/create/make/design an image/picture/logo/wallpaper ..."
  new RegExp(`\\b(?:generate|create|make|design|produce|render)\\s+(?:me\\s+)?(?:a|an|the|some|my)?\\s*(?:\\w+\\s+){0,3}?${IMAGE_NOUN}\\b`, "i"),
  // "image of a cat", "picture of ..." as a request
  new RegExp(`\\b(?:show|send|give)\\s+me\\s+(?:a|an|the)?\\s*(?:\\w+\\s+){0,2}?${IMAGE_NOUN}\\b`, "i"),
  new RegExp(`^\\s*(?:a|an)?\\s*${IMAGE_NOUN}\\s+of\\b`, "i"),
  // "turn this into anime art", "edit this image/photo" (with an upload)
  /\b(?:turn|transform|convert|edit|remix|reimagine)\b[^.]{0,60}\b(?:image|photo|picture|art|anime|cartoon|drawing)\b/i,
];
// Homework diagrams are teaching, not image generation.
const IMAGE_HOMEWORK_RE = /\b(?:draw|sketch)\b[^.]{0,40}\b(?:graph|diagram|chart|triangle|circle|angle|number line|table|axes|axis|shape|geometry)\b/i;

function wantsImage(text) {
  const t = String(text || "").trim();
  if (!t || t.length > 1000) return false;
  if (IMAGE_HOMEWORK_RE.test(t)) return false;
  // Asking about an existing image is vision, not generation.
  if (/\b(?:what(?:'s| is| does)|describe|explain|read|rate|look at)\b[^.]{0,40}\b(?:image|picture|photo|this)\b/i.test(t)
      && !/\b(?:draw|generate|create|make|design|edit|turn|transform)\b/i.test(t)) return false;
  return IMAGE_INTENT_RES.some((re) => re.test(t));
}

async function generateImage(promptText, apiKey, inputImage) {
  // Returns { mimeType, data, comment } or throws — caller falls back.
  const model = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
  const parts = [{
    text: `Create an image based on this request from the user: "${String(promptText).slice(0, 1000)}". ` +
      `Make it high quality and visually striking. Also reply with one short, casual Gen Z friend-style ` +
      `comment about the image you made (like a friend showing off their art, a little cocky, no corporate speech).`,
  }];
  if (inputImage && typeof inputImage.data === "string" && inputImage.data) {
    parts.push({ inlineData: { mimeType: inputImage.mimeType || "image/jpeg", data: inputImage.data } });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50000);
  let res;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
        }),
        signal: controller.signal,
      }
    );
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Image model error (${res.status})`);
    err.upstreamStatus = res.status;
    throw err;
  }
  const outParts = data?.candidates?.[0]?.content?.parts || [];
  let image = null;
  const texts = [];
  for (const p of outParts) {
    const inline = p?.inlineData || p?.inline_data;
    if (!image && inline && typeof inline.data === "string" && inline.data) {
      const mimeType = inline.mimeType || inline.mime_type || "image/png";
      if (/^image\/(png|jpeg|webp|gif)$/.test(mimeType)) {
        image = { mimeType, data: inline.data };
      }
    }
    if (typeof p?.text === "string" && p.text.trim()) texts.push(p.text.trim());
  }
  if (!image) throw new Error("Image model returned no image.");
  // Vercel responses cap around 4.5MB — an oversized image would break the
  // reply entirely, so treat it as a failure and fall back to chat.
  if (image.data.length > 3.5 * 1024 * 1024) throw new Error("Generated image too large to send.");
  const comment = texts.join(" ").slice(0, 400).trim();
  return { ...image, comment };
}

// --- Documents (optional, fail-safe) ---
// Only used to give document replies enough output tokens. The model
// decides whether to actually return a document (prompt rule 13); if it
// doesn't, or returns something malformed, chat proceeds exactly as
// before with document: null — documents must NEVER break Vex.
const DOCUMENT_RE = /\b(?:write|create|draft|make|compose|prepare|generate)\b[^.]{0,60}\b(?:document|essay|letter|cover letter|notes?|report|speech|cv|resume|résumé|plan|proposal|article|blog post|story|poem|script|application|personal statement|summary document)\b|\b(?:document|essay|cover letter|report|notes)\s+(?:about|on|for)\b/i;
function wantsDocument(text) {
  const t = String(text || "").trim();
  return !!t && t.length <= 2000 && DOCUMENT_RE.test(t);
}
function cleanDocument(doc) {
  if (!doc || typeof doc !== "object") return null;
  const markdown = typeof doc.markdown === "string" ? doc.markdown.trim().slice(0, 20000) : "";
  if (!markdown) return null;
  let title = typeof doc.title === "string" ? doc.title.trim().slice(0, 120) : "";
  if (!title) {
    const heading = markdown.match(/^#\s+(.+)$/m);
    title = heading ? heading[1].trim().slice(0, 120) : "Untitled document";
  }
  return { title, markdown };
}

async function askOrbit(messages, context = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error("GEMINI_API_KEY is not set on the server.");
    err.status = 500;
    throw err;
  }
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

  const lastUserText = [...messages].reverse()
    .find((m) => m && m.role !== "orbit" && String(m.text || "").trim())?.text || "";

  // Image generation: fully isolated — success returns the image plus an
  // Vex comment; ANY failure falls through to normal chat below, which
  // is then prefixed with an honest "image failed" note.
  let imageFailed = false;
  if (wantsImage(lastUserText)) {
    try {
      const made = await generateImage(lastUserText, apiKey, context.image);
      return {
        reply: made.comment || "bet. cooked this up for you 🎨 rate it honestly, I can take it",
        verdict: "",
        badge: "CHECKS OUT",
        suspicion: 0,
        remember: [],
        sources: [],
        document: null,
        image: { mimeType: made.mimeType, data: made.data },
      };
    } catch (e) {
      console.error("Image generation failed, falling back to chat:", e?.message || e);
      imageFailed = true;
    }
  }

  // Gemini requires contents to start with "user" and alternate roles.
  // Browser history can break both (capped history starting mid-chat,
  // error replies saved as Orbit messages), which caused intermittent
  // failures. Normalise: drop leading model turns, merge consecutive
  // same-role turns, drop empties.
  const contents = [];
  for (const m of messages.slice(-30)) {
    const role = m.role === "orbit" ? "model" : "user";
    let text = String(m.text || "").slice(0, 4000).trim();
    // A document Vex made earlier rides along (capped) so follow-ups
    // like "make it shorter" edit the real thing, not a guess.
    const prevDoc = role === "model" ? cleanDocument(m.document) : null;
    if (prevDoc) text += `\n[Document you created: "${prevDoc.title}"]\n${prevDoc.markdown.slice(0, 6000)}`;
    if (!text) continue;
    if (contents.length === 0 && role === "model") continue;
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts[0].text += "\n" + text;
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }
  if (contents.length === 0) contents.push({ role: "user", parts: [{ text: "hi" }] });
  // Phase 2: attached image rides on the last user turn as inlineData.
  const image = context.image;
  if (image && typeof image.data === "string" && image.data) {
    let lastUser = null;
    for (let i = contents.length - 1; i >= 0; i--) {
      if (contents[i].role === "user") { lastUser = contents[i]; break; }
    }
    if (!lastUser) { lastUser = { role: "user", parts: [{ text: "what do you see? be honest" }] }; contents.push(lastUser); }
    lastUser.parts.push({ inlineData: { mimeType: image.mimeType || "image/jpeg", data: image.data } });
  }

  const nowLine = context.now
    ? `\n\nCurrent date/time for the user: ${context.now}. Use it when judging claims (school day? late night? test soon?).`
    : "";
  const memory = Array.isArray(context.memory)
    ? context.memory.filter((x) => typeof x === "string" && x.trim()).slice(0, 40)
    : [];
  const memoryLine = memory.length
    ? `\n\nWhat you remember about this user from past chats:\n- ${memory.join("\n- ")}`
    : "\n\nYou do not know this user yet. Learn who they are as you chat.";
  const brainLine = "\n\nYour brain: think before you reply. Weigh what they said against your memory, the time, and what makes sense. If something does not add up, say exactly what. Keep replies human and specific to THIS person, not generic advice anyone could get.";

  // Live search: fully isolated — any failure means normal chat.
  let searchLine = "";
  let sources = [];
  try {
    if (!imageFailed && process.env.TAVILY_API_KEY && looksLive(lastUserText)) {
      const found = await tavilySearch(lastUserText);
      searchLine = found.line || "";
      sources = Array.isArray(found.sources) ? found.sources : [];
    }
  } catch {
    searchLine = "";
    sources = [];
  }

  let res;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT + memoryLine + brainLine + nowLine + searchLine +
          (imageFailed ? "\n\nNote: the user asked you to generate an image and it FAILED. No image is attached to your reply. Be honest about that, don't pretend you made one, and help them tweak the prompt or try again." : "") }] },
        contents,
        generationConfig: {
          temperature: 0.9,
          maxOutputTokens: wantsDocument(lastUserText) ? 4096 : 800,
          responseMimeType: "application/json",
        },
      }),
    }
  );

    if (res.ok || ![429, 500, 502, 503].includes(res.status) || attempt === 2) break;
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data?.error?.message || `Gemini API error (${res.status})`
    );
    err.status = 502;
    err.upstreamStatus = res.status;
    if (res.status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(err.message)) {
      err.code = "QUOTA";
    }
    throw err;
  }

  const text =
    data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ||
    "";

  const failNote = imageFailed
    ? "tried to generate that image but it failed on my end 🤦‍♂️ my bad. "
    : "";
  try {
    const parsed = JSON.parse(text);
    const document = cleanDocument(parsed.document);
    return {
      reply: failNote + String(parsed.reply || (document ? "done. your document's right there 📄" : "...")),
      verdict: String(parsed.verdict || ""),
      badge: ["CHECKS OUT", "NOT BUYING IT", "CAUGHT YOU"].includes(parsed.badge)
        ? parsed.badge
        : "CHECKS OUT",
      suspicion: Math.max(0, Math.min(100, Number(parsed.suspicion) || 0)),
      remember: Array.isArray(parsed.remember)
        ? parsed.remember.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 200)).slice(0, 5)
        : [],
      sources,
      document,
    };
  } catch {
    return { reply: failNote + (text || "..."), verdict: "", badge: "CHECKS OUT", suspicion: 0, remember: [], sources, document: null };
  }
}

module.exports = { askOrbit, SYSTEM_PROMPT, looksLive, wantsImage, wantsDocument, cleanDocument };
