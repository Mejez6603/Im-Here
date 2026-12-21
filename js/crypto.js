// End-to-end encryption for the chat and everything else the two partners write to each other.
// Each account has an ECDH key pair. The private key is stored in the database only after it is
// encrypted with a key made from the password, so the database alone cannot read any message.
// On the phone it is kept in a form that scripts can use but cannot copy out.

const enc = new TextEncoder();
const dec = new TextDecoder();
// In pieces, because passing a whole photo to one function call overflows.
const b64 = bytes => {
  const all = new Uint8Array(bytes);
  let text = "";
  for (let i = 0; i < all.length; i += 0x8000) text += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(text);
};
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const CURVE = { name: "ECDH", namedCurve: "P-256" };

function store(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("imhere", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = action(open.result.transaction("keys", mode).objectStore("keys"));
      request.onsuccess = () => { open.result.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
    };
  });
}
export const loadKeys = uid => store("readonly", s => s.get(uid));
export const forgetKeys = uid => store("readwrite", s => s.delete(uid));
const saveKeys = (uid, keys) => store("readwrite", s => s.put(keys, uid));

async function passwordKey(password, uid) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(`imhere:${uid}`), iterations: 600000 },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// Called at log in or sign up, while the password is known.
export async function unlockKeys(backend, uid, password) {
  const wrapper = await passwordKey(password, uid);
  const saved = await backend.get(`keys/${uid}`);
  let jwk = null, publicKey = saved?.publicKey;
  if (saved) {
    try {
      jwk = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(saved.iv) }, wrapper, unb64(saved.data))));
    } catch { /* the password was reset, so the old key cannot be opened */ }
  }
  if (!jwk) {
    const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
    jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    publicKey = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapper, enc.encode(JSON.stringify(jwk)));
    await backend.set(`keys/${uid}`, { iv: b64(iv), data: b64(data), publicKey });
  }
  await backend.set(`publicKeys/${uid}`, publicKey);
  const keys = { privateKey: await crypto.subtle.importKey("jwk", jwk, CURVE, false, ["deriveBits"]), publicKey };
  await saveKeys(uid, keys);
  return keys;
}

// The key only these two accounts can work out, plus a code both can compare.
export async function sharedKey(mine, theirPublicKey) {
  const theirs = await crypto.subtle.importKey("raw", unb64(theirPublicKey), CURVE, false, []);
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256);
  const base = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("imhere"), info: enc.encode("pair") },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode([mine.publicKey, theirPublicKey].sort().join("|"))));
  const code = [0, 1, 2].map(i => String((digest[i * 2] << 8 | digest[i * 2 + 1]) % 10000).padStart(4, "0")).join(" ");
  return { key, code };
}

// "context" ties the result to its place, so it cannot be moved somewhere else unnoticed.
export async function seal(key, value, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(context) }, key, enc.encode(JSON.stringify(value)));
  return { iv: b64(iv), data: b64(data) };
}
export async function open(key, box, context) {
  try {
    const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv), additionalData: enc.encode(context) }, key, unb64(box.data));
    return JSON.parse(dec.decode(data));
  } catch {
    return null;
  }
}
