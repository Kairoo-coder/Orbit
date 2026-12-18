# Orbit 🛰️

Brutally honest. On your side. A Gen Z parent-friend AI that calls out
self-lying, tells you clearly what you SHOULD do, puts study before fun,
and teaches homework instead of handing over answers.

## Get your API key (free)

1. Go to [Google AI Studio](https://aistudio.google.com) and sign in.
2. Click **Get API key** → **Create API key**.
3. Copy the key. **Never** put it in the code, never share it, never
   commit it to GitHub. It only ever goes in environment variables.

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer. No installs needed —
Orbit has zero dependencies.

```bash
cd orbit-deploy
GEMINI_API_KEY=your_key_here node server.js
```

Then open http://localhost:3000

## Put it online so other people can use it

### Option A: Vercel (easiest)
1. Put this folder in a GitHub repo (the `.gitignore` keeps your key out).
2. Go to [vercel.com](https://vercel.com), **Add New → Project**, import the repo.
3. In **Settings → Environment Variables**, add:
   - `GEMINI_API_KEY` = your key
4. Deploy. You get a public link like `orbit-xyz.vercel.app` to share.

### Option B: Render
1. Put this folder in a GitHub repo.
2. Go to [render.com](https://render.com), **New → Web Service**, connect the repo.
3. Start command: `node server.js`
4. Add environment variable `GEMINI_API_KEY` = your key.
5. Deploy and share the link.

## Settings

| Variable | What it does |
|---|---|
| `GEMINI_API_KEY` | Required. Your key from Google AI Studio. |
| `GEMINI_MODEL` | Optional. Defaults to `gemini-2.5-flash`. |
| `PORT` | Optional. Defaults to `3000` (hosts set this for you). |

## How it works

- `public/index.html` — the dark chat UI. No key in here, ever.
- `lib/orbit.js` — Orbit's personality (system prompt) + the Gemini call.
  This is the file to edit if you want to change how Orbit behaves.
- `server.js` — tiny zero-dependency server for local/Render/Railway.
- `api/chat.js` — the same endpoint as a Vercel serverless function.

The browser sends the chat history to `/api/chat`; the server adds the
system prompt and your key, calls Gemini, and returns Orbit's reply with
a verdict and a suspicion badge (CHECKS OUT / NOT BUYING IT / CAUGHT YOU).

## Watch your usage

Anyone with your link uses **your** API key and your free quota. That's
fine for friends. If Orbit blows up, add rate limiting and check your
usage in Google AI Studio.
