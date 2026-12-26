// Shared by the server functions. The leading underscore keeps Vercel from serving this file.
// Needs two environment variables in Vercel:
//   FIREBASE_SERVICE_ACCOUNT  the whole service account JSON (secret, never commit it)
//   FIREBASE_DATABASE_URL     the Realtime Database URL
const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");

function init() {
  if (getApps().length) return;
  initializeApp({
    credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
    databaseURL: process.env.FIREBASE_DATABASE_URL
  });
}

// The signed-in user behind "Authorization: Bearer <ID token>", or null. Applies the same
// checks as database.rules.json: a login older than sessions/uid or revokedAt/uid is refused.
async function signedIn(req) {
  const match = /^Bearer (\S+)$/.exec(req.headers.authorization || "");
  if (!match) return null;
  const token = await getAuth().verifyIdToken(match[1], true).catch(e => {
    if (String(e.code).startsWith("auth/") && e.code !== "auth/internal-error") return null;
    throw e;
  });
  if (!token) return null;
  const db = getDatabase();
  const [newest, revoked] = await Promise.all([
    db.ref(`sessions/${token.uid}`).get(),
    db.ref(`revokedAt/${token.uid}`).get()
  ]);
  const stale = snap => snap.exists() && !(token.auth_time >= snap.val());
  return stale(newest) || stale(revoked) ? null : token;
}

// Counts one use and says whether it is still within `max` per time window.
async function take(path, max, windowMs) {
  const result = await getDatabase().ref(path).transaction(a => {
    if (!a || Date.now() - a.since >= windowMs) return { count: 1, since: Date.now() };
    return { count: a.count + 1, since: a.since };
  });
  return result.snapshot.val().count <= max;
}

module.exports = { init, signedIn, take };
