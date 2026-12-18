// Vercel serverless version of the chat endpoint.
// Set GEMINI_API_KEY in Vercel > Project > Settings > Environment Variables.
const { askOrbit } = require("../lib/orbit");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    const { messages, now } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "No messages sent." });
    }
    const result = await askOrbit(messages, { now });
    return res.status(200).json(result);
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || "Something broke." });
  }
};
