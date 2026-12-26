// Vercel server function: sends a push notification to the signed-in user's partner.
// The push carries only the kind of event and the sender's username, never any content.
const { getDatabase } = require("firebase-admin/database");
const { getMessaging } = require("firebase-admin/messaging");
const { init, signedIn, take } = require("./_firebase");

const HOUR = 60 * 60 * 1000;
// How long FCM keeps trying to deliver to a phone that is offline.
const TTL = { message: 24 * HOUR, photo: 24 * HOUR, sos: 24 * HOUR, tap: HOUR, here: HOUR, place: 6 * HOUR };
// Sends per minute. SOS has its own counter so ordinary traffic can never block it.
const LIMITS = { sos: 6, other: 30 };
const DEAD_TOKEN = ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"];

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    init();
    const { type } = req.body || {};
    if (typeof type !== "string" || !Object.hasOwn(TTL, type)) return res.status(400).json({ error: "Unknown request." });
    const user = await signedIn(req);
    if (!user) return res.status(401).json({ error: "Please log in again." });

    const db = getDatabase();
    const read = async path => (await db.ref(path).get()).val();
    const skip = () => res.status(200).json({ sent: false });

    const partner = await read(`links/${user.uid}`);
    if (typeof partner !== "string" || await read(`links/${partner}`) !== user.uid) return skip();
    const [token, name] = await Promise.all([read(`pushTokens/${partner}`), read(`names/${user.uid}`)]);
    if (typeof token !== "string" || !token) return skip();

    const bucket = type === "sos" ? "sos" : "other";
    if (!await take(`notifyLimits/${user.uid}/${bucket}`, LIMITS[bucket], 60 * 1000)) return skip();

    try {
      // Data only, so the app decides what to show. ("from" is a key FCM reserves.)
      await getMessaging().send({
        token,
        data: { type, sender: String(name || "") },
        android: { priority: "high", ttl: TTL[type] }
      });
    } catch (error) {
      if (!DEAD_TOKEN.includes(error.code)) throw error;
      // Only remove the token that failed; the phone may have registered a new one meanwhile.
      await db.ref(`pushTokens/${partner}`).transaction(current => current === token ? null : current);
      return skip();
    }
    return res.status(200).json({ sent: true });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Notifications are not available right now." });
  }
};
