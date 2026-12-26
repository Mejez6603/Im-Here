// Demo backend: everything is kept in localStorage so two tabs can act as two phones.
// It does NOT enforce the security rules; only use it for trying the screens.
import { makeRecovery, hash, cleanAnswer, cleanCode, randomCode } from "./util.js";

const KEY = "imhere_demo";
const load = () => JSON.parse(localStorage.getItem(KEY) || '{"users":{},"data":{}}');
const save = db => { localStorage.setItem(KEY, JSON.stringify(db)); notify(); };

const watchers = new Set();
const notify = () => watchers.forEach(w => w());
addEventListener("storage", e => { if (e.key === KEY) notify(); });

const read = (db, path) => path.split("/").reduce((node, k) => node?.[k], db.data) ?? null;

let authCallback = () => {};
const session = () => {
  const name = sessionStorage.getItem(KEY);
  const user = name && load().users[name];
  return user ? { uid: user.uid, username: name } : null;
};
const setSession = name => {
  name ? sessionStorage.setItem(KEY, name) : sessionStorage.removeItem(KEY);
  authCallback(session());
};

export default {
  onAuth(cb) { authCallback = cb; cb(session()); },

  async signUp(username, password, answers) {
    const recovery = await makeRecovery(answers);
    const db = load();
    if (db.users[username]) throw new Error("That username is taken.");
    const uid = randomCode(20);
    db.users[username] = { uid, password: await hash(password, username), recovery: recovery.record };
    (db.data.names ??= {})[uid] = username;
    save(db);
    sessionStorage.setItem(KEY, username);
    sessionStorage.setItem(`${KEY}_at`, Date.now());
    return recovery.code;
  },

  async signIn(username, password) {
    const user = load().users[username];
    if (!user || user.password !== await hash(password, username)) throw new Error("Wrong username or password.");
    sessionStorage.setItem(`${KEY}_at`, Date.now());
    setSession(username);
  },

  async signOut() { setSession(null); },
  async loginTime() { return Number(sessionStorage.getItem(`${KEY}_at`)) || 0; },
  showSignedIn() { authCallback(session()); },

  async getQuestions(username) {
    const r = load().users[username]?.recovery;
    if (!r) throw new Error("No account with that username.");
    return [r.q1, r.q2];
  },

  async resetPassword(username, { code, a1, a2, password }) {
    const r = load().users[username].recovery;
    const byCode = code && await hash(cleanCode(code), r.salt) === r.codeHash;
    const byAnswers = a1 && a2 && await hash(cleanAnswer(a1), r.salt) === r.a1Hash && await hash(cleanAnswer(a2), r.salt) === r.a2Hash;
    if (!byCode && !byAnswers) throw new Error("That code or those answers are not right.");
    const next = randomCode(16);
    const db = load();
    db.users[username].password = await hash(password, username);
    db.users[username].recovery.codeHash = await hash(next, r.salt);
    save(db);
    return next.match(/.{4}/g).join("-");
  },

  async changeQuestions({ password, q1, a1, q2, a2 }) {
    const db = load(), name = sessionStorage.getItem(KEY), user = db.users[name];
    if (!user || user.password !== await hash(password, name)) throw new Error("Wrong username or password.");
    const { salt } = user.recovery;
    Object.assign(user.recovery, { q1, q2, a1Hash: await hash(cleanAnswer(a1), salt), a2Hash: await hash(cleanAnswer(a2), salt) });
    save(db);
  },

  async get(path) { return read(load(), path); },
  async range(path, { from, to }) {
    return Object.fromEntries(Object.entries(read(load(), path) || {}).filter(([k]) => (!from || k >= from) && (!to || k <= to)));
  },
  async push() {},

  async set(path, value) {
    const db = load();
    const keys = path.split("/");
    const last = keys.pop();
    const node = keys.reduce((n, k) => (n[k] ??= {}), db.data);
    if (value === null) delete node[last]; else node[last] = value;
    save(db);
  },

  watch(path, cb) {
    let previous;
    const check = () => {
      const value = read(load(), path);
      const json = JSON.stringify(value);
      if (json !== previous) { previous = json; cb(value); }
    };
    watchers.add(check);
    queueMicrotask(() => watchers.has(check) && check());
    return () => watchers.delete(check);
  }
};
