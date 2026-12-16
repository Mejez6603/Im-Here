// Vercel server function: password recovery. Needs two environment variables in Vercel:
//   FIREBASE_SERVICE_ACCOUNT  the whole service account JSON (secret, never commit it)
//   FIREBASE_DATABASE_URL     the Realtime Database URL
const crypto = require("node:crypto");
const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");

const DOMAIN = "users.example.com";          // same as js/config.js
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_TRIES = 5;
const LOCK_MS = 60 * 60 * 1000;

const cleanCode = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const cleanAnswer = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const hash = (text, salt) => crypto.pbkdf2Sync(text, salt, 100000, 32, "sha256").toString("hex");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function init() {
  if (getApps().length) return;
  initializeApp({
    credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
    databaseURL: process.env.FIREBASE_DATABASE_URL
  });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    init();
    const { action, username, code, a1, a2, password } = req.body || {};
    if (!/^[a-z0-9_]{3,20}$/.test(username || "")) return res.status(400).json({ error: "No account with that username." });

    const user = await getAuth().getUserByEmail(`${username}@${DOMAIN}`).catch(e => {
      if (e.code === "auth/user-not-found") return null;
      throw e;
    });
    const db = getDatabase();
    const record = user && (await db.ref(`recovery/${user.uid}`).get()).val();
    if (!record) return res.status(404).json({ error: "No account with that username." });

    if (action === "questions") return res.status(200).json({ questions: [record.q1, record.q2] });
    if (action !== "reset") return res.status(400).json({ error: "Unknown request." });
    if (typeof password !== "string" || password.length < 8) return res.status(400).json({ error: "Use 8 or more characters." });

    // Count the try before checking it, so parallel guesses cannot skip the limit.
    const attempt = await db.ref(`recoveryAttempts/${user.uid}`).transaction(a => {
      if (!a || Date.now() - a.since > LOCK_MS) return { count: 1, since: Date.now() };
      return { count: a.count + 1, since: a.since };
    });
    if (attempt.snapshot.val().count > MAX_TRIES) return res.status(429).json({ error: "Too many tries. Wait an hour." });

    const byCode = Boolean(code) && same(hash(cleanCode(code), record.salt), record.codeHash);
    const byAnswers = Boolean(a1 && a2) &&
      same(hash(cleanAnswer(a1), record.salt), record.a1Hash) &&
      same(hash(cleanAnswer(a2), record.salt), record.a2Hash);
    if (!byCode && !byAnswers) return res.status(403).json({ error: "That code or those answers are not right." });

    const next = Array.from({ length: 16 }, () => ALPHABET[crypto.randomInt(32)]).join("");
    await getAuth().updateUser(user.uid, { password });
    await getAuth().revokeRefreshTokens(user.uid);
    // Phones that were already signed in lose access to locations right away.
    await db.ref(`revokedAt/${user.uid}`).set(Math.floor(Date.now() / 1000));
    await db.ref(`recovery/${user.uid}/codeHash`).set(hash(next, record.salt));
    await db.ref(`recoveryAttempts/${user.uid}`).remove();
    return res.status(200).json({ code: next.match(/.{4}/g).join("-") });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Password recovery is not available right now." });
  }
};
