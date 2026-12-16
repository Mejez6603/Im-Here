const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I

export function randomCode(length) {
  return [...crypto.getRandomValues(new Uint8Array(length))].map(b => ALPHABET[b % 32]).join("");
}
export const cleanCode = s => (s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const cleanAnswer = s => (s || "").trim().toLowerCase().replace(/\s+/g, " ");
export const cleanUsername = s => (s || "").trim().toLowerCase();
export const validUsername = s => /^[a-z0-9_]{3,20}$/.test(s);

const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");

// Must match the hashing in api/recover.js
export async function hash(text, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(text), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
}

export async function makeRecovery({ q1, a1, q2, a2 }) {
  const code = randomCode(16);
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return {
    code: code.match(/.{4}/g).join("-"),
    record: {
      salt, q1: q1.trim(), q2: q2.trim(),
      codeHash: await hash(code, salt),
      a1Hash: await hash(cleanAnswer(a1), salt),
      a2Hash: await hash(cleanAnswer(a2), salt)
    }
  };
}

export function distanceMeters(a, b) {
  const rad = d => d * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
export const formatDistance = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;

export function ago(time) {
  const s = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
