// Firebase backend: same functions as backend-demo.js.
import { firebaseConfig, EMAIL_DOMAIN } from "./config.js";
import { makeRecovery } from "./util.js";

const SDK = "https://www.gstatic.com/firebasejs/11.0.2";
const [{ initializeApp }, auth, database] = await Promise.all([
  import(`${SDK}/firebase-app.js`),
  import(`${SDK}/firebase-auth.js`),
  import(`${SDK}/firebase-database.js`)
]);

const app = initializeApp(firebaseConfig);
const session = auth.getAuth(app);
const db = database.getDatabase(app);
const email = username => `${username}@${EMAIL_DOMAIN}`;
const toUser = u => u ? { uid: u.uid, username: u.email.split("@")[0] } : null;

const MESSAGES = {
  "auth/email-already-in-use": "That username is taken.",
  "auth/invalid-credential": "Wrong username or password.",
  "auth/too-many-requests": "Too many tries. Wait a few minutes.",
  "auth/network-request-failed": "No internet connection."
};
const friendly = error => new Error(MESSAGES[error.code] || error.message);

async function recoverApi(body) {
  const response = await fetch("/api/recover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Password recovery is not available right now.");
  return result;
}

let authCallback = () => {};
let signingUp = false;

export default {
  onAuth(cb) {
    authCallback = cb;
    auth.onAuthStateChanged(session, user => { if (!signingUp) cb(toUser(user)); });
  },

  async signUp(username, password, answers) {
    const recovery = await makeRecovery(answers);
    signingUp = true; // stay on the recovery code screen
    try {
      const { user } = await auth.createUserWithEmailAndPassword(session, email(username), password);
      await database.set(database.ref(db, `names/${user.uid}`), username);
      await database.set(database.ref(db, `recovery/${user.uid}`), recovery.record);
      return recovery.code;
    } catch (error) {
      if (session.currentUser) await auth.deleteUser(session.currentUser).catch(() => {});
      throw friendly(error);
    } finally {
      signingUp = false;
    }
  },

  async signIn(username, password) {
    await auth.signInWithEmailAndPassword(session, email(username), password).catch(e => { throw friendly(e); });
  },

  async signOut() { await auth.signOut(session); },
  // When this login happened, in seconds. The same number the database rules see.
  async loginTime() { return (await session.currentUser.getIdTokenResult()).claims.auth_time; },
  showSignedIn() { authCallback(toUser(session.currentUser)); },

  async getQuestions(username) { return (await recoverApi({ action: "questions", username })).questions; },
  async resetPassword(username, fields) { return (await recoverApi({ action: "reset", username, ...fields })).code; },

  // New security questions. The server only accepts this right after the password was entered.
  async changeQuestions({ password, q1, a1, q2, a2 }) {
    const user = session.currentUser;
    await auth.reauthenticateWithCredential(user, auth.EmailAuthProvider.credential(user.email, password)).catch(e => { throw friendly(e); });
    const token = await user.getIdToken(true);
    const response = await fetch("/api/recover", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action: "change", q1, a1, q2, a2 }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not change the questions right now.");
  },

  async get(path) { return (await database.get(database.ref(db, path))).val(); },
  // Only the children whose keys fall between from and to.
  async range(path, { from, to }) {
    const limits = [database.orderByKey(), from && database.startAt(from), to && database.endAt(to)].filter(Boolean);
    return (await database.get(database.query(database.ref(db, path), ...limits))).val();
  },
  // Asks the server to notify my partner's phone. Failing is harmless: the message itself is saved.
  async push(type) {
    try {
      const token = await session.currentUser.getIdToken();
      await fetch("/api/notify", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ type }) });
    } catch { /* offline or not set up */ }
  },
  async set(path, value) { await database.set(database.ref(db, path), value); },
  watch(path, cb, last) {
    const ref = database.ref(db, path);
    const target = last ? database.query(ref, database.orderByKey(), database.limitToLast(last)) : ref;
    return database.onValue(target, snap => cb(snap.val()), error => {
      console.warn(path, error.message);
      if (path.startsWith("links/")) cb(null); // no longer allowed to see it: they moved on
    });
  }
};
