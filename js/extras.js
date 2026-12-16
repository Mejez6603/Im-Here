// I'm Here, SOS, shared places, mood and the anniversary counter.
import { randomCode, distanceMeters } from "./util.js";
import { seal, open } from "./crypto.js";

const $ = id => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const ENTER = 150;  // metres from a place that counts as arriving
const LEAVE = 250;  // further than this counts as leaving, so GPS jitter does not flap

export function initExtras({ backend, getMe, getPartner, getMap, getPosition, send, toast, run, closeSheets, showSpot }) {
  let pair = null;
  let stored = null;        // the pair's node as saved (encrypted)
  let places = [];          // [{ id, name, lat, lng }]
  let version = 0;

  const base = () => `pairs/${[getMe().uid, getPartner().uid].sort().join("_")}`;
  const paired = () => Boolean(getMe() && getPartner()?.paired);
  const needKey = () => {
    if (!pair) throw new Error(`${getPartner().name} needs to log in again first.`);
  };
  // Saves one value of the pair, encrypted and tied to its path.
  async function save(path, value) {
    needKey();
    await backend.set(`${base()}/${path}`, await seal(pair.key, value, path));
  }

  async function refresh() {
    const current = ++version;
    const read = async (box, path) => box && pair ? open(pair.key, box, path) : null;
    const partner = getPartner()?.uid, me = getMe()?.uid;
    const list = await Promise.all(Object.entries(stored?.places || {}).map(async ([id, box]) => {
      const place = await read(box, `places/${id}`);
      return place && { id, ...place };
    }));
    const theirMood = await read(stored?.mood?.[partner], `mood/${partner}`);
    const myMood = await read(stored?.mood?.[me], `mood/${me}`);
    const date = await read(stored?.anniversary, "anniversary");
    if (current !== version || !paired()) return;

    places = list.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    renderPlaces();
    $("partner-mood").textContent = theirMood || "";
    document.querySelectorAll("[data-mood]").forEach(b => b.classList.toggle("on", b.dataset.mood === myMood));
    $("anniversary").value = date || "";
    const days = date ? Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(`${date}T00:00`)) / 86400000) : null;
    $("together").hidden = days === null || days < 0;
    $("together").textContent = days >= 0 ? `💞 ${days} ${days === 1 ? "day" : "days"} together` : "";
  }

  /* ---------- I'm Here and SOS ---------- */

  async function sendSpot(type) {
    const position = await getPosition().catch(() => null);
    if (!position && type === "here") throw new Error("Your location is not ready yet. Try again in a moment.");
    await send({ type, ...(position && { lat: position.lat, lng: position.lng }) });
    toast(type === "sos" ? "SOS sent. If this is an emergency, also call for help." : `Sent to ${getPartner().name}.`);
  }

  $("btn-here").addEventListener("click", e => run(e.currentTarget, () => sendSpot("here")));

  // SOS needs a two second hold, so a pocket or a slip cannot send it.
  let holding;
  const sos = $("btn-sos");
  const release = () => { clearTimeout(holding); sos.classList.remove("holding"); };
  const hold = () => {
    release();
    sos.classList.add("holding");
    holding = setTimeout(() => { release(); navigator.vibrate?.(300); run(null, () => sendSpot("sos")); }, 2000);
  };
  sos.addEventListener("pointerdown", hold);
  ["pointerup", "pointerleave", "pointercancel", "blur"].forEach(t => sos.addEventListener(t, release));
  sos.addEventListener("keydown", e => (e.key === " " || e.key === "Enter") && !e.repeat && hold());
  sos.addEventListener("keyup", release);
  sos.addEventListener("contextmenu", e => e.preventDefault());

  /* ---------- places ---------- */

  function renderPlaces() {
    const list = $("place-list");
    list.textContent = "";
    if (!places.length) list.append(el("p", "hint", "No places yet. Add home, work or school."));
    places.forEach(place => {
      const row = el("div", "place");
      const go = el("button", "stop");
      go.append(el("b", "", place.name), el("span", "", "Tap to see it on the map"));
      go.addEventListener("click", () => showSpot(place.lat, place.lng));
      const remove = el("button", "remove", "✕");
      remove.setAttribute("aria-label", `Remove ${place.name}`);
      remove.addEventListener("click", () => {
        if (confirm(`Remove ${place.name}?`)) run(remove, () => backend.set(`${base()}/places/${place.id}`, null));
      });
      row.append(go, remove);
      list.append(row);
    });
  }

  async function addPlace(point) {
    const name = $("place-name").value.trim();
    if (!name) throw new Error("Give the place a name first.");
    if (places.length >= 10) throw new Error("You can save up to 10 places.");
    await save(`places/${randomCode(8)}`, { name, lat: point.lat, lng: point.lng });
    $("place-name").value = "";
    toast(`${name} saved.`);
  }

  $("form-place").addEventListener("submit", e => {
    e.preventDefault();
    run(e.submitter, async () => {
      const position = await getPosition().catch(() => null);
      if (!position) throw new Error("Your location is not ready yet.");
      await addPlace(position);
    });
  });
  $("btn-place-center").addEventListener("click", e => run(e.currentTarget, () => addPlace(getMap().getCenter())));

  // Runs on the phone that moves: it tells the partner when it arrives at or leaves a place.
  async function onPosition(position) {
    if (!paired() || !pair || position.acc > ENTER) return;
    const key = `imhere_inside_${getMe().uid}`;
    const inside = JSON.parse(localStorage.getItem(key) || "{}");
    const events = [];
    for (const place of places) {
      const meters = distanceMeters(position, place);
      const was = inside[place.id];
      const now = meters <= ENTER ? true : meters > LEAVE ? false : was ?? false;
      // The first check of a place is silent: we do not know where you came from.
      if (was !== undefined && now !== was) events.push({ type: "place", action: now ? "arrived at" : "left", place: place.name });
      inside[place.id] = now;
    }
    localStorage.setItem(key, JSON.stringify(inside));
    for (const event of events) await send(event);
  }

  /* ---------- us: mood and anniversary ---------- */

  document.querySelectorAll("[data-mood]").forEach(b => b.addEventListener("click", () => run(b, () => {
    const mine = b.classList.contains("on");
    return mine ? backend.set(`${base()}/mood/${getMe().uid}`, null) : save(`mood/${getMe().uid}`, b.dataset.mood);
  })));
  $("anniversary").addEventListener("change", e => run(null, () =>
    e.target.value ? save("anniversary", e.target.value) : backend.set(`${base()}/anniversary`, null)));

  const openDrawer = id => () => { closeSheets(); $(id).hidden = false; };
  $("btn-places").addEventListener("click", openDrawer("places"));
  $("btn-us").addEventListener("click", openDrawer("us"));

  return {
    onPosition: position => run(null, () => onPosition(position)),
    onPair(value) { pair = value; if (paired()) run(null, refresh); },
    paired() {
      return [backend.watch(base(), value => { stored = value; run(null, refresh); })];
    },
    reset() {
      version++;
      stored = null;
      places = [];
      $("partner-mood").textContent = "";
      $("together").hidden = true;
    }
  };
}
