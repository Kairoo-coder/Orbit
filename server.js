// Orbit server — zero dependencies, just Node 18+.
// Run locally:  GEMINI_API_KEY=your_key node server.js
// Deploy:       set GEMINI_API_KEY in your host's environment variables.

const http = require("http");
const fs = require("fs");
const path = require("path");
const { askOrbit } = require("./lib/orbit");

const PORT = process.env.PORT || 3000;
const indexHtml = fs.readFileSync(path.join(__dirname, "public", "index.html"));

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(indexHtml);
  }

  if (req.method === "POST" && req.url === "/api/chat") {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 200_000) req.destroy();
    });
    req.on("end", async () => {
      try {
        const { messages, now } = JSON.parse(body || "{}");
        if (!Array.isArray(messages) || messages.length === 0) {
          throw Object.assign(new Error("No messages sent."), { status: 400 });
        }
        const result = await askOrbit(messages, { now });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(e.status || 500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message || "Something broke." }));
      }
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`Orbit is live on http://localhost:${PORT}`);
  if (!process.env.GEMINI_API_KEY) {
    console.warn("WARNING: GEMINI_API_KEY is not set — Orbit cannot reply yet.");
  }
});
