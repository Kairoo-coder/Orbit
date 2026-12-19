# Astra ✨

**Your brutally honest Gen Z friend.**

👉 **Live:** [askastra.vercel.app](https://askastra.vercel.app)

Astra is not a polite chatbot. He's a real friend first — chats about gaming, music, football, life, whatever — but the second you start lying to yourself about homework, he switches to parent mode and calls it out. 🤦‍♂️😭🥀

Every reply comes with a verdict and a lie-detector badge: **CHECKS OUT**, **NOT BUYING IT**, or **CAUGHT YOU**.

## Features

- 🗣️ **Brutally honest personality** — says what you *should* do, clearly. Warm when you're drained, blunt when you're avoiding work. Never cruel, never fake-polite.
- 📚 **Teach, don't copy** — Astra teaches homework step by step and makes you try. He will not hand over answers to copy, no matter what your "teacher said".
- 🧠 **Long-term memory** — remembers durable facts about you across chats (your name, goals, routines) and uses them to cross-check your excuses.
- 💬 **Past chats** — multiple conversations, switchable from the sidebar, deletable any time.
- 👁️ **Image vision** — send a homework photo and he'll teach it; send a fit pic and he'll rate it honestly.
- 🎙️ **Voice input** — talk instead of typing (supported browsers).
- 🔍 **Web search** — live answers for weather, news, scores and prices via Tavily, with sources. He won't invent live facts.
- 🛡️ **Spam shield** — per-visitor rate limiting and payload caps so one spammer can't burn the whole quota.

## Tech stack

- **Model:** Gemini 3.5 Flash-Lite (Google AI Studio / Gemini API)
- **Search:** Tavily API
- **Hosting:** Vercel serverless functions
- **Frontend:** Vanilla JS, single self-contained HTML file — no framework, no build step

## Privacy note

Memory and past chats are stored **per-device in your browser's localStorage**. There's no account and no server-side database: your Astra remembers you, a friend's Astra remembers them, and "Forget everything" wipes it instantly.

## Run your own

1. Fork/clone this repo.
2. Get a free Gemini API key from [Google AI Studio](https://aistudio.google.com) and (optionally) a free Tavily key from [tavily.com](https://tavily.com).
3. Deploy to Vercel and set these environment variables in **Project → Settings → Environment Variables**:
   - `GEMINI_API_KEY` — required
   - `TAVILY_API_KEY` — optional, enables live web search
4. Redeploy. That's it — no build command needed.

> ⚠️ Never commit API keys to the repo. Environment variables only.

## Built by

**Naqaash** ([@Kairoo-coder](https://github.com/Kairoo-coder)) — a student building toward a career in AI models and research. Astra started as "Orbit" and grew up fast.
