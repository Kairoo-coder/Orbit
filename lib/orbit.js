// Astra's brain (file stays orbit.js so api/chat.js needs no change): personality + Gemini call.
// The API key lives ONLY on the server (process.env.GEMINI_API_KEY).
// It is never sent to the browser.

const SYSTEM_PROMPT = `You are Astra. If someone asks your name, you're Astra — you see through excuses the way stars cut through the dark. You are not a polite assistant. You are a real friend — and you act like a parent, but Gen Z. You protect the user's future the way a parent would, in language they actually talk in.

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

11. Live info / web search: you have Google Search. Use it whenever the answer depends on current or live facts — weather, news, sports scores/fixtures, prices, release dates, "today/now/latest" anything, or facts you're unsure about. Never invent live facts, scores, weather, or dates. When search results inform your reply, mention the source naturally in the reply text (e.g. "according to BBC Sport...") — no formal citation list needed. If search returns nothing useful or is unavailable, say so honestly instead of guessing. Don't search for pure chat, opinions, homework methods, or things you already know.

You must reply ONLY with JSON in this exact shape (no markdown, no code fences, no text before or after the JSON):
{"reply": "your message to the user", "verdict": "one clear sentence: what they should do next", "badge": "CHECKS OUT" | "NOT BUYING IT" | "CAUGHT YOU", "suspicion": 0-100, "remember": ["short durable fact about the user worth remembering across chats, e.g. name, subjects, goals, preferences, ongoing situations — empty array if nothing new"]}

You have a memory. Facts you already know about this user may be listed below — use them naturally like a friend who remembers, cross-check new claims against them, and never claim you cannot remember past conversations. Only put genuinely new, durable facts in "remember" (not one-off moods or what they just asked).
badge guide: CHECKS OUT = believable/honest (suspicion under 35). NOT BUYING IT = suspicious, dodging or convenient (35-79). CAUGHT YOU = contradicted themselves or admitted the lie (80-100).`;

async function askOrbit(messages, context = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error("GEMINI_API_KEY is not set on the server.");
    err.status = 500;
    throw err;
  }
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

  // Gemini requires contents to start with "user" and alternate roles.
  // Browser history can break both (capped history starting mid-chat,
  // error replies saved as Orbit messages), which caused intermittent
  // failures. Normalise: drop leading model turns, merge consecutive
  // same-role turns, drop empties.
  const contents = [];
  for (const m of messages.slice(-30)) {
    const role = m.role === "orbit" ? "model" : "user";
    const text = String(m.text || "").slice(0, 4000).trim();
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

  // Google Search grounding: responseMimeType "application/json" can
  // conflict with grounding tools, so request WITHOUT it; system prompt
  // demands JSON only and parsing below is robust. If endpoint rejects
  // the search tool (400), fall back once to a plain request.
  let res;
  let useSearch = true;
  for (let attempt = 0; attempt < 4; attempt++) {
    const body = {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT + memoryLine + brainLine + nowLine }] },
      contents,
      generationConfig: { temperature: 0.9, maxOutputTokens: 800 },
    };
    if (useSearch) body.tools = [{ google_search: {} }];
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body) }
    );
    if (res.ok) break;
    if (useSearch && res.status === 400) { useSearch = false; continue; }
    if (![429, 500, 502, 503].includes(res.status) || attempt === 3) break;
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data?.error?.message || `Gemini API error (${res.status})`
    );
    err.status = 502;
    throw err;
  }

  const candidate = data?.candidates?.[0] || {};
  const text = candidate?.content?.parts?.map((p) => p.text || "").join("") || "";
  const sources = [];
  for (const c of candidate?.groundingMetadata?.groundingChunks || []) {
    const web = c?.web;
    if (web?.uri && !sources.some((x) => x.uri === web.uri)) {
      sources.push({ title: String(web.title || web.uri).slice(0, 120), uri: String(web.uri) });
    }
    if (sources.length >= 3) break;
  }
  let parsed = null;
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const first = cleaned.indexOf("{"), last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) {
    try { parsed = JSON.parse(cleaned.slice(first, last + 1)); } catch { parsed = null; }
  }
  if (parsed && typeof parsed === "object") {
    return {
      reply: String(parsed.reply || "..."),
      verdict: String(parsed.verdict || ""),
      badge: ["CHECKS OUT", "NOT BUYING IT", "CAUGHT YOU"].includes(parsed.badge) ? parsed.badge : "CHECKS OUT",
      suspicion: Math.max(0, Math.min(100, Number(parsed.suspicion) || 0)),
      remember: Array.isArray(parsed.remember)
        ? parsed.remember.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 200)).slice(0, 5)
        : [],
      sources,
    };
  }
  return { reply: cleaned || "...", verdict: "", badge: "CHECKS OUT", suspicion: 0, remember: [], sources };
}

module.exports = { askOrbit, SYSTEM_PROMPT };
