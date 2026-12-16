// Chat, partner activity (location history) and profile photos.
import { randomCode, distanceMeters, formatDistance } from "./util.js";

const DAY = 86400000;
const KEEP_DAYS = 31;
const STAY_METERS = 150;        // points this close together count as one place
const STAY_TIME = 10 * 60000;   // and it is a "stop" after this long

const $ = id => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const dayKey = time => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const clock = time => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const duration = ms => ms < 3600000 ? `${Math.round(ms / 60000)} min` : `${Math.floor(ms / 3600000)} h ${Math.round(ms % 3600000 / 60000)} min`;

// Fills a round element with the photo, or with the first letter of the name.
export function paintAvatar(node, name, photo) {
  node.textContent = "";
  if (!photo) { node.textContent = (name || "?")[0].toUpperCase(); return; }
  const img = el("img");
  img.src = photo;
  img.alt = name;
  node.append(img);
}

// Groups history points (oldest first) into total distance and places stayed at.
export function summarize(points) {
  let distance = 0;
  const stops = [];
  let group = [];
  const close = () => {
    if (group.length && group.at(-1).time - group[0].time >= STAY_TIME) {
      stops.push({ lat: group[0].lat, lng: group[0].lng, from: group[0].time, to: group.at(-1).time });
    }
    group = [];
  };
  points.forEach((point, i) => {
    const previous = points[i - 1];
    if (previous) {
      const step = distanceMeters(previous, point);
      if (step > 50 && point.time - previous.time < 30 * 60000) distance += step;
    }
    if (group.length && distanceMeters(group[0], point) > STAY_METERS) close();
    group.push(point);
  });
  close();
  return { distance, stops };
}

export function initFeatures({ backend, getMe, getPartner, getMap, toast, run, onPhotos, onClose }) {
  const photos = { me: null, them: null };
  let stops = [];
  let lastPoint = null;
  let trail = null;
  let period = 1;
  let messages = [];
  let request = 0;

  const chatKey = () => [getMe().uid, getPartner().uid].sort().join("_");
  const readKey = () => `imhere_read_${getMe().uid}_${chatKey()}`;
  const paired = () => Boolean(getMe() && getPartner()?.paired);

  function showPhotos() {
    const me = getMe(), partner = getPartner();
    if (me) paintAvatar($("my-avatar"), me.username, photos.me);
    if (partner) paintAvatar($("partner-avatar"), partner.name, photos.them);
    onPhotos();
  }

  /* ---------- profile photo ---------- */

  $("btn-photo").addEventListener("click", () => $("photo-input").click());
  $("photo-input").addEventListener("change", e => run(null, async () => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That file is not a picture."); });
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = el("canvas");
    canvas.width = canvas.height = 128;
    canvas.getContext("2d").drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 128, 128);
    await backend.set(`avatars/${getMe().uid}`, canvas.toDataURL("image/jpeg", 0.8));
    toast("Photo updated.");
  }));

  /* ---------- history ---------- */

  // Saves a point when you moved, or every 5 minutes. Stored per partner, so a new partner never sees it.
  async function record({ lat, lng, time }) {
    if (!paired()) return;
    if (lastPoint && distanceMeters(lastPoint, { lat, lng }) < 50 && time - lastPoint.time < 5 * 60000) return;
    lastPoint = { lat, lng, time };
    await backend.set(`history/${getMe().uid}/${getPartner().uid}/${dayKey(time)}/${time}`, lastPoint);
  }

  async function prune() {
    const flag = `imhere_pruned_${getMe().uid}`;
    if (localStorage.getItem(flag) === dayKey(Date.now())) return;
    const base = `history/${getMe().uid}/${getPartner().uid}`;
    await Promise.all(Array.from({ length: 30 }, (_, i) => backend.set(`${base}/${dayKey(Date.now() - (KEEP_DAYS + i + 1) * DAY)}`, null)));
    localStorage.setItem(flag, dayKey(Date.now()));
  }

  /* ---------- activity sheet ---------- */

  function hideTrail() {
    trail?.remove();
    trail = null;
  }

  async function placeName(stop) {
    const key = `imhere_place_${stop.lat.toFixed(4)}_${stop.lng.toFixed(4)}`;
    const saved = localStorage.getItem(key);
    if (saved) return saved;
    await new Promise(r => setTimeout(r, 1100)); // the free OpenStreetMap service allows one request a second
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=${stop.lat.toFixed(4)}&lon=${stop.lng.toFixed(4)}`);
    if (!response.ok) return null;
    const data = await response.json();
    const name = data.name || data.display_name?.split(",").slice(0, 2).join(",");
    if (name) localStorage.setItem(key, name);
    return name || null;
  }

  async function openActivity() {
    if (!paired()) return;
    const partner = getPartner();
    const mine = ++request;
    $("chat").hidden = true;
    $("activity").hidden = false;
    $("activity-title").textContent = `${partner.name}'s activity`;
    document.querySelectorAll("[data-period]").forEach(b => b.classList.toggle("on", Number(b.dataset.period) === period));
    $("activity-list").textContent = "Loading…";

    const data = await backend.get(`history/${partner.uid}/${getMe().uid}`) || {};
    if (mine !== request) return;
    const today = new Date().setHours(0, 0, 0, 0);
    const since = today - (period - 1) * DAY;
    const points = Object.values(data).flatMap(day => Object.values(day)).filter(p => p.time >= since).sort((a, b) => a.time - b.time);
    const summary = summarize(points);
    stops = summary.stops;

    $("stat-distance").textContent = formatDistance(summary.distance);
    $("stat-places").textContent = stops.length;
    $("stat-longest").textContent = stops.length ? duration(Math.max(...stops.map(s => s.to - s.from))) : "–";

    hideTrail();
    if (points.length > 1) trail = window.L.polyline(points.map(p => [p.lat, p.lng]), { color: "#8b5cf6", weight: 4, opacity: .7 }).addTo(getMap());

    const list = $("activity-list");
    list.textContent = "";
    if (!points.length) return list.append(el("p", "hint", "Nothing recorded for this time yet."));
    if (!stops.length) return list.append(el("p", "hint", "No stops of 10 minutes or more yet."));

    let heading = "";
    const waiting = [];
    [...stops].reverse().forEach(stop => {
      const date = new Date(stop.from).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
      if (date !== heading) list.append(el("h3", "", heading = date));
      const row = el("button", "stop");
      const name = el("b", "", "Finding place name…");
      row.append(name, el("span", "", `${clock(stop.from)} – ${clock(stop.to)} · ${duration(stop.to - stop.from)}`));
      row.addEventListener("click", () => {
        closeSheets(); // show the place, not the panel over it
        getMap().setView([stop.lat, stop.lng], 17, { animate: false });
        const pin = window.L.circleMarker([stop.lat, stop.lng], { radius: 12, color: "#8b5cf6", weight: 4, fillOpacity: .3 }).addTo(getMap());
        setTimeout(() => pin.remove(), 8000);
        toast("Tap ⛶ to see you both again.");
      });
      list.append(row);
      waiting.push([stop, name]);
    });
    for (const [stop, name] of waiting) {
      if (mine !== request) return;
      name.textContent = await placeName(stop).catch(() => null) || `${stop.lat.toFixed(4)}, ${stop.lng.toFixed(4)}`;
    }
  }

  function closeSheets() {
    request++;
    $("activity").hidden = true;
    $("chat").hidden = true;
    hideTrail();
  }

  $("btn-activity").addEventListener("click", () => run(null, openActivity));
  document.querySelectorAll("[data-period]").forEach(b => b.addEventListener("click", () => {
    period = Number(b.dataset.period);
    run(null, openActivity);
  }));
  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => { closeSheets(); onClose(); }));

  /* ---------- chat ---------- */

  function renderChat() {
    const partner = getPartner();
    if (!partner) return;
    const list = $("chat-list");
    list.textContent = "";
    if (!messages.length) list.append(el("p", "hint", `Say hi to ${partner.name} 👋`));
    messages.forEach(m => {
      const bubble = el("div", `bubble ${m.from === getMe().uid ? "mine" : ""}`);
      bubble.append(el("span", "", m.text), el("time", "", clock(m.time)));
      list.append(bubble);
    });
    list.scrollTop = list.scrollHeight;
    badge();
  }

  function badge() {
    if (!paired()) return;
    if (!$("chat").hidden && messages.length) localStorage.setItem(readKey(), messages.at(-1).time);
    const read = Number(localStorage.getItem(readKey()) || 0);
    const unread = messages.filter(m => m.from !== getMe().uid && m.time > read).length;
    $("unread").hidden = !unread;
    $("unread").textContent = unread;
  }

  $("btn-chat").addEventListener("click", () => {
    closeSheets();
    $("chat").hidden = false;
    $("chat-title").textContent = getPartner().name;
    renderChat();
    $("chat-input").focus();
  });

  $("form-chat").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("chat-input").value.trim();
    if (!text || !paired()) return;
    $("chat-input").value = "";
    const time = Date.now();
    run(null, () => backend.set(`chats/${chatKey()}/${time}_${randomCode(4)}`, { from: getMe().uid, text, time }));
  });

  return {
    record,
    openActivity: () => run(null, openActivity),
    photo: key => photos[key],
    showPhotos,
    // Each returns the functions that stop its live updates.
    signedIn() {
      return [backend.watch(`avatars/${getMe().uid}`, value => { photos.me = value; showPhotos(); })];
    },
    paired() {
      run(null, prune);
      return [
        backend.watch(`avatars/${getPartner().uid}`, value => { photos.them = value; showPhotos(); }),
        backend.watch(`chats/${chatKey()}`, value => {
          messages = Object.entries(value || {}).sort(([a], [b]) => a.localeCompare(b)).map(([, m]) => m);
          renderChat();
        }, 100)
      ];
    },
    reset(everything) {
      closeSheets();
      messages = [];
      lastPoint = null;
      photos.them = null;
      if (everything) photos.me = null;
      $("unread").hidden = true;
    }
  };
}
