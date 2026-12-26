import { firebaseConfig } from "./config.js";
import { randomCode, cleanCode, cleanUsername, validUsername, distanceMeters, formatDistance, ago } from "./util.js";
import { initFeatures, paintAvatar } from "./features.js";
import { initChat } from "./chat.js";
import { initMemories } from "./memories.js";
import { initUpdate } from "./update.js";
import { initExtras } from "./extras.js";
import { unlockKeys, loadKeys, forgetKeys } from "./crypto.js";

const demo = !firebaseConfig.apiKey;
const backend = (await import(demo ? "./backend-demo.js" : "./backend-firebase.js")).default;

const $ = id => document.getElementById(id);
const DAY = 86400000;

let me = null;          // { uid, username }
let keys = null;        // my encryption keys
let loginPassword = null; // held only from log in until the keys are unlocked
let partner = null;     // { uid, name, paired }
let sharing = true;
let myPosition = null;
let theirPosition = null;
let theirSharing = true;
let watchId = null;
let lastSent = 0;
let online = true;      // connected to the database
let offlineTimer;
let locationOk = true;  // the phone can currently read its location
let map = null;
const markers = {};
let line = null;        // { path, label } between the two dots
let fitted = null;      // positions used for the last automatic fit
const stops = { session: [], invite: [], partner: [], paired: [] };

const stop = group => { stops[group].forEach(fn => fn()); stops[group] = []; };
const show = view => ["login", "signup", "code", "forgot", "home"].forEach(v => $(`view-${v}`).hidden = v !== view);
const panel = name => {
  ["loading", "unpaired", "waiting", "paired"].forEach(p => $(`panel-${p}`).hidden = p !== name);
  document.body.classList.toggle("paired", name === "paired");
};
// Remembered on this phone, so a disconnect that happened while the app was closed is noticed.
const pairedKey = () => `imhere_paired_${me.uid}`;
const soon = promise => Promise.race([promise, new Promise(done => setTimeout(done, 3000))]).catch(() => {});

let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").hidden = true, 4000);
}

// Runs an action, shows its error, and blocks double taps.
async function run(button, action) {
  if (button) button.disabled = true;
  try { await action(); }
  catch (error) { console.error(error); toast(error.message); }
  finally { if (button) button.disabled = false; }
}
const onSubmit = (id, action) => $(id).addEventListener("submit", e => {
  e.preventDefault();
  run(e.submitter, () => action(Object.fromEntries(new FormData(e.target)), e.target));
});
const onClick = (id, action) => $(id).addEventListener("click", e => run(e.currentTarget, action));

const features = initFeatures({
  backend, toast, run,
  getMe: () => me, getPartner: () => partner, getMap: () => map,
  onPhotos: () => repaintMarkers(),
  onClose: () => map && fitBoth()
});

let extras = null;
let memories = null;
const chat = initChat({
  backend, toast, run,
  getMe: () => me, getPartner: () => partner, getMap: () => map, getMarkers: () => markers, getKeys: () => keys,
  showSpot: (lat, lng) => features.showSpot(lat, lng),
  closeSheets: () => features.closeSheets(),
  onPair: pair => { extras?.onPair(pair); memories?.onPair(); },
  isOnline: () => online,
  getPosition: () => currentPosition()
});
memories = initMemories({
  backend, toast, run,
  getMe: () => me, getPartner: () => partner, getMap: () => map,
  getPosition: () => currentPosition(),
  getKey: () => chat.key(), addPhoto: chat.addPhoto, loadPhoto: chat.loadPhoto,
  showSpot: (lat, lng) => features.showSpot(lat, lng),
  closeSheets: () => features.closeSheets()
});
initUpdate();
extras = initExtras({
  backend, toast, run,
  getMe: () => me, getPartner: () => partner, getMap: () => map,
  getPosition: currentPosition,
  send: payload => chat.send(payload),
  showSpot: (lat, lng) => features.showSpot(lat, lng),
  closeSheets: () => features.closeSheets(),
  onName: showPartnerName,
  isOnline: () => online
});

// The nickname your partner chose replaces their username on screen.
function showPartnerName(name) {
  partner.name = name;
  document.querySelectorAll(".partner-name").forEach(el => el.textContent = name);
  if (markers.them) markers.them.getElement().querySelector(".marker").title = name;
  features.showPhotos();
  repaintMarkers();
  chat.refresh();
  render();
}

function currentPosition() {
  // An old reading must never be sent as where you are now.
  if (myPosition && Date.now() - myPosition.time < 3 * 60000) return Promise.resolve(myPosition);
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), reject, { enableHighAccuracy: true, timeout: 8000 }));
}

/* ---------- password boxes: show/hide and Caps Lock warning ---------- */

const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 4l16 16"/></svg>';

document.querySelectorAll('input[type="password"]').forEach(input => {
  const box = document.createElement("span");
  box.className = "password-box";
  input.before(box);

  const eye = document.createElement("button");
  eye.type = "button";
  eye.className = "eye";
  eye.innerHTML = EYE;
  const setVisible = visible => {
    input.type = visible ? "text" : "password";
    eye.classList.toggle("on", visible);
    eye.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    eye.setAttribute("aria-pressed", visible);
  };
  setVisible(false);
  eye.addEventListener("click", () => setVisible(input.type === "password"));
  box.append(input, eye);

  const warning = document.createElement("span");
  warning.className = "caps";
  warning.setAttribute("role", "status");
  warning.textContent = "⚠ Caps Lock is on";
  warning.hidden = true;
  box.after(warning);

  const check = e => { if (e.getModifierState) warning.hidden = !e.getModifierState("CapsLock"); };
  ["keydown", "keyup", "mousedown"].forEach(type => input.addEventListener(type, check));
  input.addEventListener("blur", () => warning.hidden = true);
  // Hide the password again once the form is cleared or the screen changes.
  input.form.addEventListener("reset", () => setVisible(false));
  document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => setVisible(false)));
});
/* ---------- accounts ---------- */

document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => {
  $("form-reset").hidden = true;
  $("form-find").hidden = false;
  show(b.dataset.go);
}));

onSubmit("form-login", async (f, form) => {
  $("login-notice").hidden = true;
  loginPassword = f.password;
  try { await backend.signIn(cleanUsername(f.username), f.password); }
  catch (error) { loginPassword = null; throw error; }
  form.reset();
});

onSubmit("form-signup", async (f, form) => {
  const username = cleanUsername(f.username);
  if (!validUsername(username)) throw new Error("Username: 3-20 letters, numbers or _.");
  const code = await backend.signUp(username, f.password, f);
  loginPassword = f.password;
  form.reset();
  showCode(code);
});

function showCode(code) {
  $("code-value").textContent = code;
  show("code");
}
$("btn-code-done").addEventListener("click", () => {
  $("code-value").textContent = "";
  show("login");
  backend.showSignedIn();
});

let resetName = "";
onSubmit("form-find", async (f, form) => {
  resetName = cleanUsername(f.username);
  if (!validUsername(resetName)) throw new Error("No account with that username.");
  const [q1, q2] = await backend.getQuestions(resetName);
  $("rq1").textContent = q1;
  $("rq2").textContent = q2;
  form.hidden = true;
  $("form-reset").hidden = false;
});

onSubmit("form-reset", async (f, form) => {
  if (!f.code && !(f.a1 && f.a2)) throw new Error("Enter the code, or answer both questions.");
  const newCode = await backend.resetPassword(resetName, f);
  form.reset();
  toast("Password changed. This is your new recovery code.");
  showCode(newCode);
});

onSubmit("form-questions", async (f, form) => {
  await backend.changeQuestions(f);
  form.reset();
  toast("Security questions changed.");
});

onClick("btn-logout", async () => {
  if (!confirm("Log out? Your partner will stop seeing you, and you will need your password to come back.")) return;
  const uid = me.uid;
  stopTracking();
  // Take my location and this phone's notifications away first. Do not wait long if offline.
  await soon(Promise.all([backend.set(`locations/${uid}`, null), backend.set(`pushTokens/${uid}`, null)]));
  await forgetKeys(uid).catch(() => {});
  await backend.signOut();
});

backend.onAuth(user => {
  if (user?.uid === me?.uid && me) return;
  leaveSession();
  me = user;
  if (!me) {
    window.ImHereNative?.setTracking(false); // logged out: the app stops reading the location
    return show("login");
  }
  show("home");
  panel("loading");
  $("me-name").textContent = me.username;
  openSession(me.uid);
});

// If starting fails (no signal), try again when the connection returns or after a while.
function openSession(uid) {
  run(null, async () => {
    try { await startSession(uid); }
    catch (error) {
      const again = () => {
        clearTimeout(timer);
        removeEventListener("online", again);
        if (me?.uid === uid) { stop("session"); openSession(uid); }
      };
      const timer = setTimeout(again, 15000);
      addEventListener("online", again);
      throw error;
    }
  });
}

/* ---------- one phone per account ---------- */
// sessions/uid holds the time of the newest login. The database rules refuse older logins.

async function startSession(uid) {
  const mine = await backend.loginTime();
  const newest = await backend.get(`sessions/${uid}`);
  if (me?.uid !== uid) return;
  if (newest > mine) return replaced();
  if (newest !== mine) await backend.set(`sessions/${uid}`, mine);
  const password = loginPassword;
  keys = password ? await unlockKeys(backend, uid, password) : await loadKeys(uid);
  loginPassword = null; // kept until here, so a retry after a lost signal can still unlock
  // A disconnect tapped without signal must not be lost when the app closes.
  if (localStorage.getItem(`imhere_leaving_${uid}`)) run(null, async () => {
    await backend.set(`links/${uid}`, null);
    localStorage.removeItem(`imhere_leaving_${uid}`);
  });
  if (me?.uid !== uid) return;
  if (!keys) return endSession("Please log in again to turn on secure chat.");

  stops.session.push(...features.signedIn());
  features.showPhotos();
  stops.session.push(backend.watch(`sessions/${uid}`, value => { if (value > mine) run(null, replaced); }));
  stops.session.push(backend.watch(`links/${uid}`, linked => run(null, () => onMyLink(linked))));
  stops.session.push(backend.watch(`sharing/${uid}`, value => { sharing = value !== false; applySharing(); }));
  stops.session.push(backend.watch(".info/connected", value => {
    clearTimeout(offlineTimer);
    if (value !== false) { online = true; return render(); }
    offlineTimer = setTimeout(() => { online = false; render(); }, 4000);
  }));
  // A pause tapped without signal must not be lost when the app closes.
  if (localStorage.getItem(`imhere_pause_${uid}`)) run(null, () => backend.set(`sharing/${uid}`, false));
  registerPush(uid);
  setTimeout(() => me?.uid === uid && registerPush(uid), 10000); // the token can arrive late
  run(null, async () => {
    if (!await backend.get(`resetNotice/${uid}`).catch(() => null)) return;
    if (document.hidden || !confirm("Your password was reset with your recovery code or answers. If that was not you, change your password and security questions now.\n\nPress OK once you have read this.")) return;
    await backend.set(`resetNotice/${uid}`, null);
  });
}

// Which phone gets the notifications for this account.
function registerPush(uid) {
  const token = window.ImHereNative?.pushToken?.() || null;
  backend.set(`pushTokens/${uid}`, token).catch(() => {});
}

const replaced = () => endSession("You were logged in on another phone. If that was not you, reset your password.");

async function endSession(message) {
  const uid = me?.uid;
  leaveSession(); // stop sending this phone's location first
  if (uid) await forgetKeys(uid).catch(() => {});
  await backend.signOut();
  $("login-notice").textContent = message;
  $("login-notice").hidden = false;
}

function leaveSession() {
  ["paired", "partner", "invite", "session"].forEach(stop);
  stopTracking();
  features.reset(true);
  chat.reset();
  extras.reset();
  keys = null;
  partner = null;
  myPosition = null;
  resetInviteBox();
  if (map) { map.remove(); map = null; line = fitted = null; delete markers.me; delete markers.them; }
}

/* ---------- pairing ---------- */
// Two people are connected only when links/A = B and links/B = A.

async function onMyLink(uid) {
  stop("partner");
  stop("paired");
  stopTracking();
  features.reset();
  chat.reset();
  extras.reset();
  memories.reset();
  partner = null;
  if (!uid) {
    window.ImHereNative?.setTracking(false); // not connected to anyone
    localStorage.removeItem(pairedKey());
    panel("unpaired");
    const pending = localStorage.getItem(`imhere_invite_${me.uid}`);
    if (pending) watchInvite(pending);
    return;
  }
  stop("invite");
  resetInviteBox();
  const name = await backend.get(`names/${uid}`) || "your partner";
  partner = { uid, name, username: name, paired: false };
  document.querySelectorAll(".partner-name").forEach(el => el.textContent = name);
  features.showPhotos();
  stops.partner.push(backend.watch(`links/${uid}`, theirs => run(null, () => onTheirLink(theirs))));
}

async function onTheirLink(theirs) {
  if (!partner) return;
  if (theirs === me.uid) return startPaired();
  if (partner.paired || localStorage.getItem(pairedKey()) === partner.uid) {
    toast(`${partner.name} disconnected.`);
    return disconnect();
  }
  panel("waiting");
  // If the inviter declines, the code disappears without a link back.
  const code = localStorage.getItem("imhere_joined");
  if (code && !stops.invite.length) {
    stops.invite.push(backend.watch(`invites/${code}`, invite => run(null, async () => {
      if (invite || !partner || partner.paired) return;
      if (await backend.get(`links/${partner.uid}`) === me.uid) return;
      toast(`${partner.name} did not accept.`);
      await disconnect();
    })));
  }
}

async function disconnect() {
  localStorage.removeItem("imhere_joined");
  localStorage.removeItem(pairedKey());
  const uid = me.uid, other = partner?.uid;
  localStorage.setItem(`imhere_leaving_${uid}`, "1");
  // Sent together, so it takes effect on this phone even without signal.
  const done = Promise.all([
    backend.set(`locations/${uid}`, null).catch(() => {}),
    other && backend.set(`history/${uid}/${other}`, null).catch(() => {}),
    backend.set(`links/${uid}`, null)
  ]).then(() => localStorage.removeItem(`imhere_leaving_${uid}`));
  if (online) await done;
  else done.catch(() => {});
}

function resetInviteBox() {
  $("invite-box").hidden = true;
  $("invite-request").hidden = true;
  $("btn-invite").hidden = false;
  $("invite-qr").textContent = "";
}

let requester = null;
function watchInvite(code) {
  stop("invite");
  $("btn-invite").hidden = true;
  $("invite-box").hidden = false;
  $("invite-code").textContent = code.match(/.{4}/g).join("-");
  $("invite-qr").textContent = "";
  if (window.QRCode) new window.QRCode($("invite-qr"), { text: `${location.origin}${location.pathname}#join=${code}`, width: 160, height: 160 });
  stops.invite.push(backend.watch(`invites/${code}`, invite => run(null, async () => {
    if (!invite || Date.now() - invite.created > DAY) return forgetInvite();
    const asking = invite.claimedBy && invite.claimedBy !== requester;
    requester = invite.claimedBy || null;
    $("invite-request").hidden = !requester;
    if (!requester) return;
    const name = await backend.get(`names/${requester}`) || "Someone";
    $("request-name").textContent = name;
    if (asking) window.ImHereNative?.notify(name, "Wants to connect with you. Open the app to answer.");
  })));
}

function forgetInvite() {
  stop("invite");
  localStorage.removeItem(`imhere_invite_${me.uid}`);
  requester = null;
  resetInviteBox();
}

async function removeInvite() {
  const code = localStorage.getItem(`imhere_invite_${me.uid}`);
  stop("invite");
  if (code) await backend.set(`invites/${code}`, null);
  forgetInvite();
}

onClick("btn-invite", async () => {
  const code = randomCode(8);
  await backend.set(`invites/${code}`, { from: me.uid, created: Date.now() });
  localStorage.setItem(`imhere_invite_${me.uid}`, code);
  watchInvite(code);
});
onClick("btn-invite-cancel", removeInvite);
onClick("btn-decline", removeInvite);
onClick("btn-accept", async () => {
  const uid = requester;
  if (!uid) return;
  const code = localStorage.getItem(`imhere_invite_${me.uid}`);
  await backend.set(`links/${me.uid}`, uid); // link first, so the other side sees it before the code goes
  await backend.set(`invites/${code}`, null);
  localStorage.removeItem(`imhere_invite_${me.uid}`);
});

onSubmit("form-join", async (f, form) => {
  const code = cleanCode(f.code);
  const invite = code.length === 8 ? await backend.get(`invites/${code}`) : null;
  if (!invite || Date.now() - invite.created > DAY) throw new Error("That code is wrong or has expired.");
  if (invite.from === me.uid) throw new Error("That is your own code. Your partner enters it.");
  if (invite.claimedBy) throw new Error("That code was already used.");
  await removeInvite(); // drop my own unused code
  await backend.set(`invites/${code}/claimedBy`, me.uid);
  localStorage.setItem("imhere_joined", code);
  await backend.set(`links/${me.uid}`, invite.from);
  form.reset();
});

onClick("btn-wait-cancel", disconnect);
onClick("btn-share", async () => {
  const text = `Join me on I'm-Here. My code: ${$("invite-code").textContent}\nGet the app: ${location.origin}/get.html`;
  if (window.ImHereNative?.share) return window.ImHereNative.share(text);
  if (navigator.share) return navigator.share({ text }).catch(() => {});
  await navigator.clipboard.writeText(text);
  toast("Invite copied.");
});
onClick("btn-disconnect", async () => {
  if (partner && confirm(`Disconnect from ${partner.name}? You will stop seeing each other's location.`)) await disconnect();
});

// A QR code opens the app with #join=CODE; fill the box, the user still taps Connect.
const joinCode = location.hash.match(/^#join=([A-Z0-9]{8})$/)?.[1];
if (joinCode) {
  $("form-join").elements.code.value = joinCode;
  history.replaceState(null, "", location.pathname);
}

/* ---------- map and location ---------- */

function startPaired() {
  if (partner.paired) return;
  partner.paired = true;
  localStorage.setItem(pairedKey(), partner.uid);
  stop("invite");
  localStorage.removeItem("imhere_joined");
  theirPosition = null;
  theirSharing = true;
  panel("paired");
  if (!map) {
    map = window.L.map("map", { zoomControl: false, attributionControl: false }).setView([12.8797, 121.774], 5);
    window.L.control.attribution({ position: "bottomright", prefix: false }).addTo(map); // OpenStreetMap requires its credit
    map.on("resize", fitBoth); // the map may be created while the screen is hidden
    map.on("click", () => showCard(false));
    new ResizeObserver(() => map?.invalidateSize()).observe($("map"));
    window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
  }
  stops.paired.push(backend.watch(`locations/${partner.uid}`, value => { theirPosition = value; render(); }));
  stops.paired.push(backend.watch(`sharing/${partner.uid}`, value => { theirSharing = value !== false; render(); }));
  stops.paired.push(...features.paired(), ...extras.paired(), ...chat.paired(), ...memories.paired());
  applySharing();
  if (!localStorage.getItem("imhere_card_hint")) {
    localStorage.setItem("imhere_card_hint", "1");
    toast(`Tap ${partner.name}'s photo on the map to see details.`);
  }
}

function applySharing() {
  if (!partner?.paired) return;
  if (!sharing) window.ImHereNative?.setTracking(false);
  sharing ? startTracking() : stopTracking();
  render();
}

// Inside the Android app, the phone itself reads the location, so it keeps working with the screen off.
const native = () => window.ImHereNative;
window.imHereLocationState = ok => { locationOk = ok; render(); };
window.imHereLocation = (latitude, longitude, accuracy, battery) => {
  if (watchId !== null) run(null, () => sendPosition({ latitude, longitude, accuracy }, battery));
};

function startTracking() {
  if (watchId !== null) return;
  if (native()) {
    lastSent = 0;
    watchId = "app";
    return native().setTracking(true);
  }
  if (!navigator.geolocation) return toast("This device cannot share its location.");
  lastSent = 0;
  watchId = navigator.geolocation.watchPosition(
    p => run(null, () => sendPosition(p.coords)),
    locationFailed,
    { enableHighAccuracy: true, maximumAge: 5000 });
}

// Tells your partner once when this phone is nearly empty, so silence does not worry them.
function watchBattery(level) {
  if (level == null || level < 0) return;
  const flag = `imhere_lowbattery_${me.uid}`;
  if (level >= 25) return localStorage.removeItem(flag);
  if (level > 15 || !online || localStorage.getItem(flag)) return;
  localStorage.setItem(flag, "1");
  chat.send({ type: "battery", level }).catch(() => localStorage.removeItem(flag));
}

function locationFailed(error) {
  if (error.code === 3) return; // only slow
  if (locationOk) toast(error.code === 1 ? "Location permission is off. Allow it to share your location." : "Cannot get your location right now.");
  locationOk = false;
  render();
}

function stopTracking() {
  if (watchId === "app") native()?.setTracking(false);
  else if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

async function sendPosition({ latitude, longitude, accuracy }, nativeBattery) {
  myPosition = { lat: latitude, lng: longitude, acc: Math.round(accuracy), time: Date.now() };
  locationOk = true;
  render();
  if (Date.now() - lastSent < 10000) return;
  lastSent = Date.now();
  const battery = await navigator.getBattery?.().catch(() => null);
  if (battery) myPosition.battery = Math.round(battery.level * 100);
  else if (nativeBattery >= 0 && nativeBattery <= 100) myPosition.battery = nativeBattery;
  if (sharing && partner?.paired && myPosition) {
    const point = myPosition;
    watchBattery(point.battery);
    // Not awaited: without signal these wait, and the trail must still get every point.
    run(null, () => backend.set(`locations/${me.uid}`, point));
    run(null, () => features.record(point));
    extras.onPosition(point);
  }
}


// A browser sends nothing while you stand still, so ask again once a minute. Only a real new
// reading is sent: an old position must never look current. The Android app reads on its own.
setInterval(() => {
  if (watchId !== null && watchId !== "app" && partner?.paired) {
    navigator.geolocation.getCurrentPosition(p => run(null, () => sendPosition(p.coords)), locationFailed,
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
  }
}, 60000);
setInterval(() => render(), 15000);

onClick("btn-pause", async () => {
  const next = !sharing, uid = me.uid;
  if (next) localStorage.removeItem(`imhere_pause_${uid}`);
  else { localStorage.setItem(`imhere_pause_${uid}`, "1"); stopTracking(); myPosition = null; }
  const writes = [backend.set(`sharing/${uid}`, next)];
  if (!next) writes.push(backend.set(`locations/${uid}`, null));
  if (online) await Promise.all(writes);
  else toast("No connection. Your partner will see this when you are back online.");
});

function fitBoth() {
  const all = Object.values(markers).map(m => m.getLatLng());
  if (!all.length) return;
  // Keep both dots clear of the top labels and the bottom card.
  const card = document.querySelector(".bottom").offsetHeight;
  map.fitBounds(window.L.latLngBounds(all), { paddingTopLeft: [50, 160], paddingBottomRight: [50, card + 40], maxZoom: 16, animate: false }); // animated fits can drop one dot
}
$("btn-fit").addEventListener("click", () => map && fitBoth());

// The details card opens when you tap your partner's photo on the map. Love Taps stay on screen.
const sheet = document.querySelector(".bottom .sheet");
function showCard(open) {
  sheet.hidden = !open;
  if (open && map) {
    // Re-fit only if the card now covers one of the dots.
    const top = sheet.getBoundingClientRect().top - 24;
    if (Object.values(markers).some(m => map.latLngToContainerPoint(m.getLatLng()).y > top)) fitBoth();
  }
}
$("btn-fold").addEventListener("click", () => showCard(false));
// The details (and SOS and Pause) must be reachable even when your partner is not on the map.
$("btn-more").addEventListener("click", () => {
  const open = sheet.hidden;
  features.closeSheets();
  showCard(open);
});
$("btn-profile-logout").addEventListener("click", () => $("btn-logout").click());

// The Android Back button closes what is on top. False means there was nothing to close.
window.imHereBack = () => {
  const open = id => !$(id).hidden;
  if (open("sos-alert")) $("sos-ok").click();
  else if (memories.cancelPick()) return true;
  else if (open("check-alert")) $("check-later").click();
  else if (open("tap-tray")) $("tap-tray").hidden = true;
  else if (open("viewer")) $("viewer").click();
  else if (open("about")) $("btn-about-close").click();
  else if (open("intro")) $("btn-intro-skip").click();
  else if (document.querySelector(".drawer:not([hidden])")) document.querySelector(".drawer:not([hidden]) [data-close]").click();
  else if (!sheet.hidden) showCard(false);
  else return false;
  return true;
};
document.addEventListener("visibilitychange", () => {
  render();
  if (me && !document.hidden) registerPush(me.uid);
});

// Fit again only when someone really moved, so zooming by hand is not undone by GPS jitter.
function keepBothVisible() {
  const now = [markers.me, markers.them].map(m => m?.getLatLng() ?? null);
  const moved = !fitted || now.some((at, i) => !at !== !fitted[i] || (at && at.distanceTo(fitted[i]) > 20));
  if (!moved) return;
  fitted = now;
  fitBoth();
}

function drawLine() {
  if (!markers.me || !markers.them) {
    line?.path.remove();
    line?.label.remove();
    line = null;
    return;
  }
  const a = markers.me.getLatLng(), b = markers.them.getLatLng();
  if (!line) {
    line = {
      path: window.L.polyline([], { color: "#ff4d7d", weight: 4, dashArray: "2 10", lineCap: "round", interactive: false }).addTo(map),
      label: window.L.marker(a, { interactive: false, keyboard: false }).addTo(map)
    };
  }
  line.path.setLatLngs([a, b]);
  line.label.setLatLng([(a.lat + b.lat) / 2, (a.lng + b.lng) / 2]);
  const text = document.createElement("span");
  text.textContent = formatDistance(a.distanceTo(b));
  if (line.text === text.textContent) return;
  line.text = text.textContent;
  line.label.setIcon(window.L.divIcon({ html: text, className: "line-label", iconSize: [0, 0] }));
}

function place(key, position, label) {
  if (!position) {
    markers[key]?.remove();
    delete markers[key];
    return;
  }
  const at = [position.lat, position.lng];
  if (markers[key]) return markers[key].setLatLng(at);
  const dot = document.createElement("div");
  dot.className = `marker ${key}`;
  paintAvatar(dot, label, features.photo(key));
  dot.title = label;
  const icon = window.L.divIcon({ html: dot, className: "", iconSize: [46, 46], iconAnchor: [23, 23] });
  markers[key] = window.L.marker(at, { icon, zIndexOffset: key === "them" ? 100 : 0 }).addTo(map);
  markers[key].on("click", () => key === "them" ? showCard(sheet.hidden) : features.openActivity(true));
}

function repaintMarkers() {
  for (const [key, marker] of Object.entries(markers)) {
    const dot = marker.getElement()?.querySelector(".marker");
    if (dot) paintAvatar(dot, key === "me" ? me.username : partner.name, features.photo(key));
  }
}

function render() {
  // In the app the page keeps running in the background; drawing there only costs battery.
  if (!partner?.paired || !map || (document.hidden && native())) return;
  const theirs = theirSharing ? theirPosition : null;
  place("me", sharing ? myPosition : null, me.username);
  place("them", theirs, partner.name);
  drawLine();
  keepBothVisible();

  const state = !online ? "No connection"
    : !sharing ? "❚❚ Sharing is paused"
    : !locationOk ? "Your location is off"
    : !myPosition ? "Finding your location…"
    : `● Sharing with ${partner.name}`;
  $("sharing-notice").textContent = state;
  $("sharing-notice").classList.toggle("off", !state.startsWith("●"));
  $("btn-pause").textContent = sharing ? "Pause sharing" : "Resume sharing";

  $("partner-status").textContent = !theirSharing ? "Paused sharing"
    : !theirs ? "Waiting for location…"
    : Date.now() - theirs.time > 5 * 60000 ? `Old location · last seen ${ago(theirs.time)}`
    : `Updated ${ago(theirs.time)}`;
  $("distance").textContent = theirs && sharing && myPosition ? formatDistance(distanceMeters(myPosition, theirs)) : "–";
  $("battery").textContent = theirs?.battery != null ? `${theirs.battery}%` : "–";
  $("accuracy").textContent = theirs?.acc != null ? formatDistance(theirs.acc) : "–";
}

document.querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", () => run(button, async () => {
  await navigator.clipboard.writeText($(button.dataset.copy).textContent);
  toast("Copied.");
})));
$("demo-banner").hidden = !demo;
window.imHereReady = true; // the Android app reloads the page if this never appears
