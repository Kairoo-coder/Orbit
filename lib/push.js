// Luna & Ezra Web Push — pure Node crypto, no npm dependency.
// Implements RFC 8291 (aes128gcm payload encryption) + RFC 8292 (VAPID).
// Deploy to lib/push.js.
//
// Env (Vercel > Settings > Environment Variables, Production):
//   VAPID_PUBLIC_KEY   base64url uncompressed P-256 point (65 bytes) — public-safe
//   VAPID_PRIVATE_KEY  base64url raw P-256 scalar (32 bytes) — SECRET, env only
//   VAPID_SUBJECT      mailto:you@example.com  (or https://askvex.vercel.app)
// Optional, for storing subscriptions + scheduled idle jobs in Supabase:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (SECRET, env only, never client)
// Everything fails safe: unconfigured push never breaks chat.
const crypto = require("crypto");

function b64uEncode(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uDecode(str) {
  if (typeof str !== "string") return null;
  const s = str.trim().replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  try { return Buffer.from(s, "base64"); } catch (e) { return null; }
}

function vapidConfig() {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = String(process.env.VAPID_SUBJECT || "https://askvex.vercel.app").trim();
  const pub = b64uDecode(publicKey);
  const priv = b64uDecode(privateKey);
  const ok = !!(pub && pub.length === 65 && pub[0] === 0x04 && priv && priv.length === 32 &&
    /^(mailto:|https:\/\/)/.test(subject));
  return { configured: ok, publicKey: ok ? publicKey : "", subject, _pub: pub, _priv: priv };
}
function pushConfigured() { return vapidConfig().configured; }
function vapidPublicKey() { return vapidConfig().publicKey; }

// Push-service hosts only — this endpoint must never become an SSRF cannon
// that POSTs to arbitrary URLs someone hands it.
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com", "android.googleapis.com",
  "push.services.mozilla.com", "web.push.apple.com",
  "notify.windows.com", "push.apple.com",
];
function isPushEndpoint(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith("." + s));
  } catch (e) { return false; }
}

// Validate + normalise a browser PushSubscription JSON. Returns null if bad.
function cleanSubscription(raw) {
  if (!raw || typeof raw !== "object") return null;
  const endpoint = typeof raw.endpoint === "string" ? raw.endpoint.slice(0, 1024) : "";
  if (!isPushEndpoint(endpoint)) return null;
  const keys = raw.keys && typeof raw.keys === "object" ? raw.keys : {};
  const p256dh = typeof keys.p256dh === "string" ? keys.p256dh.slice(0, 200) : "";
  const auth = typeof keys.auth === "string" ? keys.auth.slice(0, 100) : "";
  const uaPublic = b64uDecode(p256dh);
  const authSecret = b64uDecode(auth);
  if (!uaPublic || uaPublic.length !== 65 || uaPublic[0] !== 0x04) return null;
  if (!authSecret || authSecret.length < 16) return null;
  return { endpoint, keys: { p256dh, auth } };
}
function endpointHash(endpoint) {
  return crypto.createHash("sha256").update(String(endpoint)).digest("hex").slice(0, 32);
}

function hmac(key, data) { return crypto.createHmac("sha256", key).update(data).digest(); }

// RFC 8291 encryption. Exported for tests (fixed salt/ephemeral injection).
function encryptPayload(subscription, payloadBuf, opts) {
  opts = opts || {};
  const uaPublic = b64uDecode(subscription.keys.p256dh);
  const authSecret = b64uDecode(subscription.keys.auth);
  const ecdh = crypto.createECDH("prime256v1");
  if (opts.ephemeralPrivate) ecdh.setPrivateKey(opts.ephemeralPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(null, "uncompressed"); // 65 bytes
  const shared = ecdh.computeSecret(uaPublic);
  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic,
  ]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])])).slice(0, 32);
  const salt = opts.salt || crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([
    Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), Buffer.from([1]),
  ])).slice(0, 16);
  const nonce = hmac(prk, Buffer.concat([
    Buffer.from("Content-Encoding: nonce\0", "utf8"), Buffer.from([1]),
  ])).slice(0, 12);
  const recordSize = 4096;
  // Single record: payload + 0x02 final-record delimiter. Payloads here are
  // tiny (<1KB); refuse anything that would need multi-record framing.
  if (payloadBuf.length > recordSize - 17 - 16) throw new Error("push payload too large");
  const plaintext = Buffer.concat([payloadBuf, Buffer.from([2])]);
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(recordSize, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, ciphertext]);
}

function vapidJwt(endpoint, cfg) {
  const aud = new URL(endpoint).origin;
  const header = b64uEncode(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64uEncode(Buffer.from(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: cfg.subject,
  })));
  const signingInput = header + "." + payload;
  const pub = cfg._pub;
  const keyObject = crypto.createPrivateKey({
    key: {
      kty: "EC", crv: "P-256",
      x: b64uEncode(pub.slice(1, 33)), y: b64uEncode(pub.slice(33, 65)),
      d: b64uEncode(cfg._priv),
    },
    format: "jwk",
  });
  const signature = crypto.sign("sha256", Buffer.from(signingInput), {
    key: keyObject, dsaEncoding: "ieee-p1363",
  });
  return signingInput + "." + b64uEncode(signature);
}

function cleanPushPayload(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const clean = (v, cap) => String(v || "").replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, cap);
  let url = clean(r.url, 200);
  if (!url.startsWith("/") || url.startsWith("//")) url = "/";
  return {
    title: clean(r.title, 80) || "Luna & Ezra",
    body: clean(r.body, 220),
    tag: clean(r.tag, 80) || "vex",
    url,
  };
}

// Send one push. Resolves {ok, status, gone} — never throws.
async function sendPush(subscription, payload, opts) {
  opts = opts || {};
  try {
    const sub = cleanSubscription(subscription);
    if (!sub) return { ok: false, status: 0, error: "bad subscription" };
    const cfg = vapidConfig();
    if (!cfg.configured) return { ok: false, status: 0, error: "push not configured" };
    const body = encryptPayload(sub, Buffer.from(JSON.stringify(cleanPushPayload(payload))));
    const ttl = Math.max(0, Math.min(7 * 24 * 3600, Number(opts.ttlSeconds) || 3600));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 4000);
    let res;
    try {
      res = await fetch(sub.endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Encoding": "aes128gcm",
          TTL: String(ttl),
          Urgency: opts.urgency === "low" ? "low" : "normal",
          Authorization: "vapid t=" + vapidJwt(sub.endpoint, cfg) + ", k=" + cfg.publicKey,
        },
        body,
      });
    } finally { clearTimeout(timer); }
    return { ok: res.status >= 200 && res.status < 300, status: res.status,
             gone: res.status === 404 || res.status === 410 };
  } catch (e) {
    return { ok: false, status: 0, error: String((e && e.message) || e).slice(0, 120) };
  }
}

// ---- Optional Supabase storage (service-role, server only) ----
function storeConfig() {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { configured: /^https:\/\//.test(url) && key.length > 20, url, key };
}
function storeConfigured() { return storeConfig().configured; }
async function storeFetch(path, init) {
  const cfg = storeConfig();
  if (!cfg.configured) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(cfg.url + "/rest/v1/" + path, {
      ...init, signal: controller.signal,
      headers: {
        apikey: cfg.key, Authorization: "Bearer " + cfg.key,
        "Content-Type": "application/json", ...(init && init.headers),
      },
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) {}
    return { ok: res.ok, status: res.status, data };
  } catch (e) { return null; } finally { clearTimeout(timer); }
}
async function storeSubscription(sub, userId) {
  const r = await storeFetch("vex_push_subscriptions?on_conflict=endpoint", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      endpoint: sub.endpoint, subscription: sub,
      user_id: userId || null, updated_at: new Date().toISOString(),
    }),
  });
  return !!(r && r.ok);
}
async function deleteSubscription(endpoint) {
  const r = await storeFetch(
    "vex_push_subscriptions?endpoint=eq." + encodeURIComponent(endpoint),
    { method: "DELETE", headers: { Prefer: "return=minimal" } });
  return !!(r && r.ok);
}
async function createJob(job) {
  const r = await storeFetch("vex_push_jobs", {
    method: "POST", headers: { Prefer: "return=minimal" },
    body: JSON.stringify(job),
  });
  return !!(r && r.ok);
}
async function jobState(id) {
  const r = await storeFetch(
    "vex_push_jobs?id=eq." + encodeURIComponent(id) + "&select=cancelled,sent_at", { method: "GET" });
  if (!r || !r.ok || !Array.isArray(r.data) || !r.data.length) return null;
  return r.data[0];
}
async function markJob(id, patch) {
  const r = await storeFetch("vex_push_jobs?id=eq." + encodeURIComponent(id), {
    method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch),
  });
  return !!(r && r.ok);
}
async function dueJobs(limit) {
  const now = new Date().toISOString();
  const r = await storeFetch(
    "vex_push_jobs?sent_at=is.null&cancelled=eq.false&send_at=lte." +
    encodeURIComponent(now) + "&order=send_at.asc&limit=" + (limit || 20) +
    "&select=id,subscription,payload", { method: "GET" });
  return r && r.ok && Array.isArray(r.data) ? r.data : [];
}
// Verify a Supabase user access token (optional; guest push still works).
async function userIdFromToken(token) {
  const cfg = storeConfig();
  if (!cfg.configured || !token || typeof token !== "string" || token.length > 4000) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(cfg.url + "/auth/v1/user", {
      signal: controller.signal,
      headers: { apikey: cfg.key, Authorization: "Bearer " + token },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data.id === "string" ? data.id : null;
  } catch (e) { return null; } finally { clearTimeout(timer); }
}

module.exports = {
  b64uEncode, b64uDecode, pushConfigured, vapidPublicKey, isPushEndpoint,
  cleanSubscription, cleanPushPayload, endpointHash, encryptPayload, vapidJwt,
  vapidConfig, sendPush, storeConfigured, storeSubscription, deleteSubscription,
  createJob, jobState, markJob, dueJobs, userIdFromToken,
};
