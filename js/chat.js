// Encrypted chat, Love Taps, I'm Here, SOS, check-ins, reactions and "Seen".
import { randomCode } from "./util.js";
import { sharedKey, seal, open } from "./crypto.js";
import { tapIcon } from "./features.js";

const $ = id => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const clock = time => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const DAY = 86400000;

export function initChat({ backend, getMe, getPartner, getMap, getMarkers, getKeys, toast, run, showSpot, closeSheets, onPair, isOnline, getPosition }) {
  let pair = null;      // { key, code } shared with the partner
  let raw = [];         // [id, stored message], oldest first
  let messages = [];    // the same, decrypted
  let seen = null;      // ids already handled; null until the first load
  let version = 0;
  let lastTap = 0;
  let loaded = false;   // the saved messages have arrived
  const photos = new Map(); // photo id -> promise of the decrypted picture
  const opened = new Map(); // message id -> decrypted message
  const tidied = new Set(); // old messages already checked for a photo to delete
  const SHOWN = 100;        // newest messages kept in the chat
  let older = [];           // the ones before those
  let stick = true;         // scroll to the newest message
  let reactions = new Map(); // message id -> { uid: emoji }
  let theirSeen = 0;        // time of the newest message your partner has read
  let mySeen = 0;
  let reacting = null;      // id of the message with the emoji bar open
  const REACTIONS = ["❤️", "😂", "😮", "😢", "👍"];
  // The server and the Android app know these kinds; everything else is an ordinary message.
  const PUSH = ["photo", "tap", "sos", "here", "place"];

  const chatKey = () => [getMe().uid, getPartner().uid].sort().join("_");
  const flag = name => `imhere_${name}_${getMe().uid}_${chatKey()}`;
  const paired = () => Boolean(getMe() && getPartner()?.paired);

  // Sends { type, ... } to the partner, encrypted.
  async function send(payload) {
    if (!paired()) return;
    if (!pair) throw new Error(`${getPartner().name} needs to log in again before you can send secure messages.`);
    const from = getMe().uid, time = Date.now();
    const box = await seal(pair.key, payload, `${from}|${time}`);
    await backend.set(`chats/${chatKey()}/${time}_${randomCode(4)}`, { from, time, ...box });
    if (payload.type === "react") return; // a reaction is not worth ringing a closed phone
    backend.push(PUSH.includes(payload.type) ? payload.type : "message");
  }

  async function refresh() {
    const current = ++version;
    const list = await Promise.all(raw.map(decrypt));
    if (current !== version || !paired()) return;
    reactions = new Map();
    for (const m of list) if (m.type === "react") reactions.set(m.to, { ...reactions.get(m.to), [m.from]: m.emoji });
    const real = list.filter(m => m.type !== "react");
    messages = real.slice(-SHOWN);
    older = real.slice(0, -SHOWN);
    arrivedReactions(list);
    render();
    react();
    tidy();
  }

  async function decrypt([id, m]) {
    if (opened.has(id)) return opened.get(id);
    if (m.text) return { id, from: m.from, time: m.time, type: m.tap ? "tap" : "text", text: m.text, plain: true };
    const body = pair && await open(pair.key, m, `${m.from}|${m.time}`);
    const message = { id, from: m.from, time: m.time, ...(body || { type: "locked" }) };
    if (body) opened.set(id, message);
    return message;
  }

  // Photos of messages that have dropped out of the chat would only fill the free storage.
  async function tidy() {
    for (const m of older) {
      if (m.from !== getMe()?.uid || m.type !== "photo" || tidied.has(m.id)) continue;
      tidied.add(m.id);
      run(null, () => backend.set(`photos/${chatKey()}/${m.photo}`, null));
    }
  }

  /* ---------- photos ---------- */

  const MAX_PHOTO = 400000; // characters, about 300 KB

  // Makes the picture small enough to store and quick to send.
  async function shrink(file) {
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That file is not a picture."); });
    const canvas = document.createElement("canvas");
    for (let side = 1280, quality = .8; ; side = Math.round(side * .8), quality = Math.max(.5, quality - .1)) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff"; // transparent pictures would turn black as JPEG
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.length <= MAX_PHOTO || side < 500) return { url, w: canvas.width, h: canvas.height };
    }
  }

  // Shrinks, encrypts and stores a picture. Memories use this too.
  async function addPhoto(file) {
    if (!pair) throw new Error(`${getPartner().name} needs to log in again before you can send photos.`);
    const { url, w, h } = await shrink(file);
    const id = `${Date.now()}_${randomCode(6)}`;
    const box = await seal(pair.key, url, `photo|${id}`);
    await backend.set(`photos/${chatKey()}/${id}`, { from: getMe().uid, ...box });
    return { id, w, h };
  }

  async function sendPhoto(file) {
    toast("Sending photo...");
    const { id, w, h } = await addPhoto(file);
    await send({ type: "photo", photo: id, w, h });
    toast("Photo sent.");
  }

  function loadPhoto(id) {
    if (!photos.has(id)) {
      const key = pair?.key, path = `photos/${chatKey()}/${id}`;
      photos.set(id, (async () => {
        // Kept on the phone (still encrypted), so each photo is downloaded only once.
        const cache = await self.caches?.open("imhere-photos").catch(() => null);
        const saved = `https://photos.invalid/${id}`;
        let box = await cache?.match(saved).then(r => r?.json());
        if (!box) {
          box = await backend.get(path);
          if (box) await cache?.put(saved, new Response(JSON.stringify(box))).catch(() => {});
        }
        const url = box && key ? await open(key, box, `photo|${id}`) : null;
        return typeof url === "string" && url.startsWith("data:image/jpeg;base64,") ? url : null;
      })().catch(() => { photos.delete(id); return null; }));
    }
    return photos.get(id);
  }

  function photoFor(m) {
    const img = el("img", "chat-photo");
    img.alt = "Photo";
    if (m.w > 0 && m.h > 0) img.style.aspectRatio = `${Number(m.w)} / ${Number(m.h)}`;
    // Only fetch the pictures you actually scroll to.
    const watcher = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      watcher.disconnect();
      loadPhoto(m.photo).then(url => {
        if (!url) return img.replaceWith(el("span", "", "This photo is no longer available."));
        img.src = url;
        img.addEventListener("click", () => { $("viewer-img").src = url; $("viewer").hidden = false; });
      });
    }, { rootMargin: "200px" });
    watcher.observe(img);
    return img;
  }

  $("btn-attach").addEventListener("click", () => $("chat-file").click());
  $("chat-file").addEventListener("change", e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) run($("btn-attach"), () => sendPhoto(file));
  });
  $("viewer").addEventListener("click", () => { $("viewer").hidden = true; $("viewer-img").removeAttribute("src"); });

  /* ---------- showing messages ---------- */

  const partnerName = () => getPartner().name;
  const who = m => m.from === getMe().uid ? "You" : partnerName();

  function mapButton(m) {
    const button = el("button", "on-map", "Show on map");
    button.addEventListener("click", () => showSpot(m.lat, m.lng));
    return button;
  }

  function bubbleFor(m) {
    const mine = m.from === getMe().uid;
    const bubble = el("div", `bubble ${mine ? "mine" : ""} ${m.type}`);
    if (m.type === "tap") {
      bubble.append(el("small", "", mine ? `You sent ${partnerName()} a Love Tap` : `${partnerName()} sent you a Love Tap`), tapIcon(m.text));
    } else if (m.type === "photo") {
      bubble.append(photoFor(m));
    } else if (m.type === "here") {
      bubble.append(el("span", "", `📍 ${who(m)}: I'm here!`));
    } else if (m.type === "sos") {
      bubble.append(el("span", "", `🆘 SOS from ${mine ? "you" : partnerName()}`));
    } else if (m.type === "place") {
      bubble.append(el("span", "", `🏠 ${who(m)} ${m.action} ${m.place}`));
    } else if (m.type === "check") {
      bubble.append(el("span", "", mine ? `💚 You asked: are you okay?` : `💚 ${partnerName()} asks: are you okay?`));
    } else if (m.type === "ok") {
      bubble.append(el("span", "", `✅ ${who(m)}: I'm okay`));
    } else if (m.type === "battery") {
      bubble.append(el("span", "", `🪫 ${mine ? "Your" : `${partnerName()}'s`} phone was at ${Number(m.level)}%`));
    } else if (m.type === "locked") {
      bubble.append(el("span", "", "🔒 This message cannot be opened on this account."));
    } else {
      bubble.append(el("span", "", m.text));
    }
    if (m.lat != null) bubble.append(mapButton(m));
    const foot = el("time", "", (m.plain ? "not encrypted · " : "") + clock(m.time));
    bubble.append(foot);
    const given = Object.values(reactions.get(m.id) || {}).filter(Boolean);
    if (given.length) bubble.append(el("span", "reaction-badge", given.join("")));
    if (!mine && m.type !== "locked") foot.append(reactButton(m));
    if (!mine && reacting === m.id) bubble.append(reactBar(m));
    return bubble;
  }

  function reactButton(m) {
    const button = el("button", "react-open", "☺");
    button.type = "button";
    button.setAttribute("aria-label", "React to this message");
    button.addEventListener("click", () => { reacting = reacting === m.id ? null : m.id; render(); });
    return button;
  }

  function reactBar(m) {
    const bar = el("div", "react-bar"), current = reactions.get(m.id)?.[getMe().uid];
    for (const emoji of REACTIONS) {
      const button = el("button", emoji === current ? "on" : "", emoji);
      button.type = "button";
      button.addEventListener("click", () => {
        reacting = null;
        run(button, () => send({ type: "react", to: m.id, emoji: emoji === current ? "" : emoji }));
        render();
      });
      bar.append(button);
    }
    return bar;
  }

  // "Seen" goes under the newest of my messages your partner has read.
  function seenLabel(list) {
    const last = messages.filter(m => m.from === getMe().uid && m.time <= theirSeen).at(-1);
    if (last && last === messages.filter(m => m.from === getMe().uid).at(-1)) list.querySelector(`[data-id="${last.id}"]`)?.after(el("small", "seen", "Seen"));
  }

  function markSeen() {
    const latest = messages.filter(m => m.from !== getMe().uid).at(-1)?.time;
    if (!latest || latest <= mySeen || $("chat").hidden || document.hidden) return;
    mySeen = latest;
    backend.set(`seen/${chatKey()}/${getMe().uid}`, latest).catch(() => { mySeen = 0; });
  }

  function render() {
    if (!paired()) return;
    if ($("chat").hidden) return badge(); // nothing to draw while it is closed
    const list = $("chat-list");
    const bottom = stick || list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const from = list.scrollTop;
    stick = false;
    list.textContent = "";
    $("chat-secure").textContent = pair
      ? `🔒 End-to-end encrypted · security code ${pair.code}`
      : `${partnerName()} needs to log in again to turn on secure chat.`;
    if (!messages.length) list.append(el("p", "hint", `Say hi to ${partnerName()} 👋`));
    messages.forEach(m => {
      const bubble = bubbleFor(m);
      bubble.dataset.id = m.id;
      list.append(bubble);
    });
    seenLabel(list);
    markSeen();
    list.scrollTop = bottom ? list.scrollHeight : from;
    // Pictures load after this, so stay at the newest message.
    if (bottom) list.querySelectorAll("img").forEach(img => img.addEventListener("load", () => list.scrollTop = list.scrollHeight, { once: true }));
    badge();
  }

  function badge() {
    if (!paired()) return;
    if (!$("chat").hidden && messages.length) localStorage.setItem(flag("read"), messages.filter(m => m.from !== getMe().uid).at(-1)?.time || 0);
    const read = Number(localStorage.getItem(flag("read")) || 0);
    const unread = messages.filter(m => m.from !== getMe().uid && m.time > read).length;
    $("unread").hidden = !unread;
    $("unread").textContent = unread;
  }

  /* ---------- what happens when a message arrives ---------- */

  function preview(m) {
    if (m.type === "tap") return `Sent you a Love Tap ${m.text}`;
    if (m.type === "here") return "I'm here!";
    if (m.type === "photo") return "Sent you a photo";
    if (m.type === "sos") return "SOS! Open the app now.";
    if (m.type === "place") return `${m.action} ${m.place}`;
    if (m.type === "check") return "Are you okay?";
    if (m.type === "ok") return "I'm okay";
    if (m.type === "battery") return `Phone battery is at ${Number(m.level)}%`;
    return m.text;
  }

  let reacted = null; // reaction ids already handled
  function arrivedReactions(list) {
    if (!loaded || !pair) return; // before the key, nothing can be told apart
    const mine = list.filter(m => m.type === "react" && m.from !== getMe().uid);
    const news = reacted && mine.filter(m => m.emoji && !reacted.has(m.id)).at(-1);
    reacted = new Set(mine.map(m => m.id));
    if (news) window.ImHereNative?.notify(partnerName(), `Reacted ${news.emoji} to your message`);
  }

  // Your partner asked if you are okay. It stays until you answer, or for an hour.
  function checkIn() {
    const ask = messages.filter(m => m.type === "check" && m.from !== getMe().uid && m.time > Date.now() - 3600000).at(-1);
    const answered = ask && messages.some(m => m.from === getMe().uid && (m.type === "ok" || m.type === "sos") && m.time > ask.time);
    if (!ask || answered || ask.time <= Number(localStorage.getItem(flag("check")) || 0)) { $("check-alert").hidden = true; return; }
    if (!$("check-alert").hidden && $("check-alert").dataset.time === String(ask.time)) return;
    $("check-alert").dataset.time = ask.time;
    $("check-text").textContent = `${partnerName()} is asking at ${clock(ask.time)}.`;
    $("check-alert").hidden = false;
    navigator.vibrate?.([200, 100, 200]);
  }
  const closeCheck = () => {
    localStorage.setItem(flag("check"), $("check-alert").dataset.time);
    $("check-alert").hidden = true;
  };
  async function answer(type) {
    const position = await getPosition().catch(() => null);
    const message = { type, ...(position && { lat: position.lat, lng: position.lng }) };
    if (!isOnline()) {
      run(null, () => send(message)); // goes out if the connection returns while the app is open
      return toast(type === "sos" ? "No connection: SOS is NOT sent yet. Call or text them." : "No connection. Not sent yet.");
    }
    await send(message);
    closeCheck();
    toast(type === "sos" ? "SOS sent. If this is an emergency, also call for help." : "Answer sent.");
  }
  $("check-ok").addEventListener("click", e => run(e.currentTarget, () => answer("ok")));
  $("check-help").addEventListener("click", e => run(e.currentTarget, () => answer("sos")));
  $("check-later").addEventListener("click", closeCheck);
  $("btn-check").addEventListener("click", e => run(e.currentTarget, async () => {
    if (!isOnline()) throw new Error("No connection. Not sent.");
    await send({ type: "check" });
    toast(`Asked ${getPartner().name}. You will be told when they answer.`);
  }));
  document.addEventListener("visibilitychange", () => { if (paired()) render(); });

  // Flies the emoji from the sender to the receiver along the distance line.
  function fly(emoji, mine) {
    const map = getMap(), markers = getMarkers();
    if (!map) return;
    // If the page is in the background, play it when the person comes back.
    if (document.hidden) return document.addEventListener("visibilitychange", () => paired() && fly(emoji, mine), { once: true });
    const from = markers[mine ? "me" : "them"], to = markers[mine ? "them" : "me"];
    const size = map.getSize();
    const bottom = { x: size.x / 2, y: size.y * .65 }, top = { x: size.x / 2, y: size.y * .2 };
    // The trip itself is the message, so it always moves. "Reduce motion" gets one emoji and no bounce.
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (let i = 0; i < (calm ? 1 : 3); i++) {
      const flyer = el("div", "flyer");
      flyer.append(tapIcon(emoji));
      $("panel-paired").append(flyer);
      const start = performance.now() + i * 220;
      const step = now => {
        const t = Math.max(0, Math.min(1, (now - start) / 1800));
        // Read the dots every frame, so zooming or moving the map keeps the path right.
        const a = from && to ? map.latLngToContainerPoint(from.getLatLng()) : bottom;
        const b = from && to ? map.latLngToContainerPoint(to.getLatLng()) : top;
        const p = t * t * (3 - 2 * t);
        const pop = !calm && t > .85 ? 1 + (t - .85) * 5 : 1;
        flyer.style.transform = `translate(${a.x + (b.x - a.x) * p}px, ${a.y + (b.y - a.y) * p}px) translate(-50%, -50%) scale(${pop})`;
        flyer.style.opacity = now < start ? 0 : t > .9 ? (1 - t) * 10 : 1;
        if (t < 1 && flyer.isConnected) requestAnimationFrame(step); else flyer.remove();
      };
      requestAnimationFrame(step);
    }
  }

  function showSos(m) {
    $("sos-text").textContent = `${partnerName()} sent an SOS at ${clock(m.time)}.`;
    $("sos-alert").dataset.time = m.time;
    $("sos-map").hidden = m.lat == null;
    $("sos-map").onclick = () => { dismiss(); showSpot(m.lat, m.lng); };
    $("sos-ok").onclick = () => dismiss();
    const dismiss = () => { localStorage.setItem(flag("sos"), m.time); $("sos-alert").hidden = true; };
    $("sos-alert").hidden = false;
    navigator.vibrate?.([500, 200, 500, 200, 500]);
  }

  // Taps fly, SOS opens a warning, arrivals show a short note.
  function react() {
    // Before the saved messages arrive the list is empty; old ones must not count as new.
    if (!loaded) return;
    const first = seen === null;
    const fresh = messages.filter(m => m.type !== "locked" && !seen?.has(m.id));
    if (messages.some(m => m.type === "locked") && !pair) return; // wait for the key
    seen = new Set(messages.map(m => m.id));

    // The Android app shows a notification when this arrives while the app is in the background.
    const incoming = first ? null : fresh.filter(m => m.from !== getMe().uid).at(-1);
    if (incoming) window.ImHereNative?.notify(partnerName(), preview(incoming));

    const sos = messages.filter(m => m.type === "sos" && m.from !== getMe().uid && m.time > Date.now() - DAY).at(-1);
    if (sos && sos.time > Number(localStorage.getItem(flag("sos")) || 0) && ($("sos-alert").hidden || $("sos-alert").dataset.time !== String(sos.time))) showSos(sos);

    checkIn();
    if (!first) {
      const news = fresh.filter(m => m.from !== getMe().uid && ["place", "here", "ok", "battery"].includes(m.type)).at(-1);
      if (news) toast(news.type === "here" ? `📍 ${partnerName()}: I'm here!`
        : news.type === "ok" ? `✅ ${partnerName()} is okay`
        : news.type === "battery" ? `🪫 ${partnerName()}'s phone is at ${Number(news.level)}%`
        : `🏠 ${partnerName()} ${news.action} ${news.place}`);
    }

    const played = Number(localStorage.getItem(flag("tap")) || 0);
    const taps = fresh.filter(m => m.type === "tap" && m.time > played && !(first && m.from === getMe().uid)).slice(-3);
    if (!taps.length) return;
    localStorage.setItem(flag("tap"), taps.at(-1).time);
    // On first load, wait for both dots to appear on the map.
    taps.forEach((m, i) => setTimeout(() => paired() && fly(m.text, m.from === getMe().uid), (first ? 3000 : 0) + i * 900));
  }

  /* ---------- buttons ---------- */

  document.querySelectorAll("[data-tap]").forEach(button => {
    button.addEventListener("click", () => {
      // Restart the little jump on every tap.
      button.classList.remove("sent");
      void button.offsetWidth;
      button.classList.add("sent");
      $("tap-tray").hidden = true;
      if (Date.now() - lastTap < 800) return;
      lastTap = Date.now();
      run(null, () => send({ type: "tap", text: button.dataset.tap }));
    });
  });

  $("btn-more-taps").addEventListener("click", () => { $("tap-tray").hidden = !$("tap-tray").hidden; });

  $("btn-chat").addEventListener("click", () => {
    closeSheets();
    $("chat").hidden = false;
    $("chat-title").textContent = partnerName();
    stick = true;
    render();
    $("chat-input").focus();
  });

  $("form-chat").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("chat-input").value.trim();
    if (!text) return;
    // Cleared at once, so a slow connection does not lead to sending it twice.
    $("chat-input").value = "";
    stick = true;
    if (!isOnline()) toast("No connection. It sends when you are back online, if the app stays open.");
    run(null, async () => {
      try { await send({ type: "text", text }); }
      catch (error) { $("chat-input").value ||= text; throw error; }
    });
  });

  return {
    send,
    addPhoto: async file => (await addPhoto(file)).id,
    loadPhoto,
    key: () => pair?.key,
    // Redraw after your partner's name changed.
    refresh() {
      if (!paired()) return;
      $("chat-title").textContent = partnerName();
      render();
    },
    paired() {
      return [
        backend.watch(`publicKeys/${getPartner().uid}`, theirs => run(null, async () => {
          pair = theirs && getKeys() ? await sharedKey(getKeys(), theirs) : null;
          onPair(pair);
          await refresh();
        })),
        backend.watch(`chats/${chatKey()}`, value => {
          loaded = true;
          raw = Object.entries(value || {}).sort(([a], [b]) => a.localeCompare(b));
          run(null, refresh);
        }, SHOWN * 2 + 30), // reactions are messages too, so ask for more than are shown
        backend.watch(`seen/${chatKey()}/${getPartner().uid}`, value => { theirSeen = Number(value) || 0; render(); })
      ];
    },
    reset() {
      version++;
      pair = null;
      raw = [];
      messages = [];
      seen = null;
      loaded = false;
      photos.clear();
      opened.clear();
      tidied.clear();
      older = [];
      reactions = new Map();
      reacted = null;
      reacting = null;
      theirSeen = mySeen = 0;
      $("check-alert").hidden = true;
      $("tap-tray").hidden = true;
      $("viewer").hidden = true;
      onPair(null);
      $("unread").hidden = true;
      $("sos-alert").hidden = true;
      document.querySelectorAll(".flyer").forEach(f => f.remove());
    }
  };
}
