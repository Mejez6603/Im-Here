// Vercel server function: password recovery and changing the recovery questions.
// Environment variables: see _firebase.js.
const crypto = require("node:crypto");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");
const { init, signedIn, take } = require("./_firebase");

const DOMAIN = "users.example.com";          // same as js/config.js
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const HOUR = 60 * 60 * 1000;
// The code and the answers are counted apart, so wrong answers never lock out the code.
const CODE_PER_HOUR = 10;
const ANSWERS_PER_HOUR = 5;
const ANSWERS_PER_DAY = 10;
const RECENT_LOGIN_SECONDS = 5 * 60;

const cleanCode = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const cleanAnswer = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const hash = (text, salt) => crypto.pbkdf2Sync(text, salt, 100000, 32, "sha256").toString("hex");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const text = (s, max) => typeof s === "string" && s.trim().length > 0 && s.length <= max;

// New questions and answers for the signed-in user. The salt and codeHash stay, so the
// recovery code keeps working.
async function change(req, res) {
  const user = await signedIn(req);
  if (!user || Date.now() / 1000 - user.auth_time > RECENT_LOGIN_SECONDS) {
    return res.status(401).json({ error: "Enter your password again." });
  }
  const { q1, a1, q2, a2 } = req.body;
  if (![q1, q2].every(q => text(q, 120)) || ![a1, a2].every(a => text(a, 200))) {
    return res.status(400).json({ error: "Fill in both questions and answers." });
  }
  const ref = getDatabase().ref(`recovery/${user.uid}`);
  const record = (await ref.get()).val();
  if (!record) return res.status(404).json({ error: "This account has no recovery set up." });

  await ref.update({
    q1: q1.trim(), q2: q2.trim(),
    a1Hash: hash(cleanAnswer(a1), record.salt),
    a2Hash: hash(cleanAnswer(a2), record.salt)
  });
  await getDatabase().ref(`recoveryAttempts/${user.uid}`).remove();
  return res.status(200).json({ ok: true });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    init();
    const { action, username, code, a1, a2, password } = req.body || {};
    if (action === "change") return await change(req, res);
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

    // Count each try before checking it, so parallel guesses cannot skip the limit.
    const attempts = `recoveryAttempts/${user.uid}`;
    const gaveCode = Boolean(code);
    const gaveAnswers = Boolean(a1 && a2);
    const tryCode = gaveCode && await take(`${attempts}/code`, CODE_PER_HOUR, HOUR);
    // The daily count only moves when the hourly limit lets the guess through.
    const tryAnswers = gaveAnswers &&
      await take(`${attempts}/answers`, ANSWERS_PER_HOUR, HOUR) &&
      await take(`${attempts}/answersDay`, ANSWERS_PER_DAY, 24 * HOUR);
    if ((gaveCode || gaveAnswers) && !tryCode && !tryAnswers) {
      const error = gaveCode ? "Too many tries. Wait an hour." : "Too many tries. Use your recovery code, or try again later.";
      return res.status(429).json({ error });
    }

    const byCode = tryCode && same(hash(cleanCode(code), record.salt), record.codeHash);
    const byAnswers = tryAnswers &&
      same(hash(cleanAnswer(a1), record.salt), record.a1Hash) &&
      same(hash(cleanAnswer(a2), record.salt), record.a2Hash);
    if (!byCode && !byAnswers) return res.status(403).json({ error: "That code or those answers are not right." });

    const next = Array.from({ length: 16 }, () => ALPHABET[crypto.randomInt(32)]).join("");
    await getAuth().updateUser(user.uid, { password });
    await getAuth().revokeRefreshTokens(user.uid);
    // Phones that were already signed in lose access to locations right away, and stop
    // getting notifications.
    await db.ref(`revokedAt/${user.uid}`).set(Math.floor(Date.now() / 1000));
    await db.ref(`pushTokens/${user.uid}`).remove();
    await db.ref(`recovery/${user.uid}/codeHash`).set(hash(next, record.salt));
    await db.ref(attempts).remove();
    await db.ref(`resetNotice/${user.uid}`).set(Date.now());
    return res.status(200).json({ code: next.match(/.{4}/g).join("-") });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Password recovery is not available right now." });
  }
};
