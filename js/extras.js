// I'm Here, SOS, shared places, profile (mood, birthday, about me), calendar and the anniversary counter.
import { randomCode, distanceMeters } from "./util.js";
import { seal, open } from "./crypto.js";
import { fillForm, readForm, showProfiles, clearProfiles } from "./profile.js";

const $ = id => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

const DAY_MS = 86400000;
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const parseDate = text => { const [y, m, d] = text.split("-").map(Number); return { y, m, d }; };
const daysUntil = date => Math.round((date - startOfDay(new Date())) / DAY_MS);
const ordinal = n => n + (["st", "nd", "rd"][((n + 90) % 100 - 10) % 10 - 1] || "th");
const longDate = date => date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const thisMonth = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1);

// The next time this month and day comes around, today included.
function nextYearly(text) {
  const { m, d } = parseDate(text), today = startOfDay(new Date());
  let next = new Date(today.getFullYear(), m - 1, d);
  if (next < today) next = new Date(today.getFullYear() + 1, m - 1, d);
  return next;
}
// The next day of the month matching this date (short months use their last day).
function nextMonthly(text) {
  const { d } = parseDate(text), today = startOfDay(new Date());
  for (let i = 0; i < 14; i++) {
    const last = new Date(today.getFullYear(), today.getMonth() + i + 1, 0);
    const next = new Date(last.getFullYear(), last.getMonth(), Math.min(d, last.getDate()));
    if (next >= today) return next;
  }
}

const ENTER = 150;  // metres from a place that counts as arriving
const LEAVE = 250;  // further than this counts as leaving, so GPS jitter does not flap

export function initExtras({ backend, getMe, getPartner, getMap, getPosition, send, toast, run, closeSheets, showSpot, onName, isOnline }) {
  let pair = null;
  let stored = null;        // the pair's node as saved (encrypted)
  let places = [];          // [{ id, name, lat, lng }]
  let version = 0;
  let mine = {};            // my profile, see profile.js
  let theirs = {};          // my partner's profile
  let anniversary = null;   // "YYYY-MM-DD"
  let month = thisMonth();  // month shown in the calendar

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
    // Older versions saved only the mood text here; now it holds the whole profile.
    const norm = value => typeof value === "string" ? { mood: value } : value || {};
    const theirProfile = norm(await read(stored?.mood?.[partner], `mood/${partner}`));
    const myProfile = norm(await read(stored?.mood?.[me], `mood/${me}`));
    const date = await read(stored?.anniversary, "anniversary");
    if (current !== version || !paired()) return;

    places = list.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    renderPlaces();
    mine = myProfile;
    theirs = theirProfile;
    anniversary = date;
    $("partner-mood").textContent = theirProfile.mood || "";
    $("partner-note").textContent = theirProfile.about || "";
    $("partner-note").hidden = !theirProfile.about;
    document.querySelectorAll("[data-mood]").forEach(b => b.classList.toggle("on", b.dataset.mood === myProfile.mood));
    $("anniversary").value = date || "";
    $("profile-name").textContent = getMe().username;
    // Do not overwrite what you are typing.
    if ($("profile").hidden || !document.activeElement?.closest("#form-profile")) fillForm(myProfile);
    // Your partner is shown by the nickname they chose.
    const shown = theirProfile.nickname || getPartner().username;
    if (getPartner().name !== shown) onName(shown);
    showProfiles(myProfile, theirProfile, shown);
    const days = date ? Math.floor((startOfDay(new Date()) - new Date(`${date}T00:00`)) / DAY_MS) : null;
    $("together").hidden = days === null || days < 0;
    $("together").textContent = days >= 0 ? `\u{1F49E} ${days} ${days === 1 ? "day" : "days"} together` : "";
    renderUpcoming();
    renderCalendar();
    birthdayNotice();
  }

  /* ---------- I'm Here and SOS ---------- */

  async function sendSpot(type) {
    const position = await getPosition().catch(() => null);
    if (!position && type === "here") throw new Error("Your location is not ready yet. Try again in a moment.");
    const message = { type, ...(position && { lat: position.lat, lng: position.lng }) };
    if (!isOnline()) {
      run(null, () => send(message)); // goes out if the connection returns while the app is open
      return toast(type === "sos" ? "No connection: SOS is NOT sent yet. Call or text them." : "No connection. Not sent yet.");
    }
    await send(message);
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

  /* ---------- profile ---------- */

  // The whole profile, mood included, is saved as one encrypted value.
  async function saveMine(patch) {
    const next = { ...mine, ...patch };
    for (const key of Object.keys(next)) if (!next[key]) delete next[key];
    if (!Object.keys(next).length) return backend.set(`${base()}/mood/${getMe().uid}`, null);
    await save(`mood/${getMe().uid}`, next);
  }

  document.querySelectorAll("[data-mood]").forEach(b => b.addEventListener("click", () =>
    run(b, () => saveMine({ mood: b.classList.contains("on") ? "" : b.dataset.mood }))));

  $("form-profile").addEventListener("submit", e => {
    e.preventDefault();
    run(e.submitter, async () => {
      const values = readForm(), birthday = values.birthday;
      if (birthday && new Date(`${birthday}T00:00`) > new Date()) throw new Error("Pick a birthday in the past.");
      await saveMine(values);
      toast("Profile saved.");
    });
  });

  $("anniversary").addEventListener("change", e => run(null, () =>
    e.target.value ? save("anniversary", e.target.value) : backend.set(`${base()}/anniversary`, null)));

  /* ---------- coming up and the calendar ---------- */

  function renderUpcoming() {
    const name = getPartner().name, items = [];
    if (theirs.birthday) {
      const date = nextYearly(theirs.birthday);
      items.push({ date, icon: "\u{1F382}", title: `${name}'s birthday`, note: `turns ${date.getFullYear() - parseDate(theirs.birthday).y}` });
    }
    if (mine.birthday) {
      const date = nextYearly(mine.birthday);
      items.push({ date, icon: "\u{1F382}", title: "Your birthday", note: `turns ${date.getFullYear() - parseDate(mine.birthday).y}` });
    }
    if (anniversary) {
      const start = parseDate(anniversary), began = new Date(`${anniversary}T00:00`);
      if (began > startOfDay(new Date())) {
        items.push({ date: began, icon: "\u{1F49E}", title: "Your anniversary" });
      } else {
        const date = nextYearly(anniversary), years = date.getFullYear() - start.y;
        if (years >= 1) items.push({ date, icon: "\u{1F49E}", title: `${ordinal(years)} anniversary` });
        const monthly = nextMonthly(anniversary);
        const months = (monthly.getFullYear() - start.y) * 12 + monthly.getMonth() + 1 - start.m;
        if (months > 0 && months % 12 !== 0) items.push({ date: monthly, icon: "\u{1F4AB}", title: `${months} months together` });
      }
    }
    items.sort((a, b) => a.date - b.date);
    const list = $("upcoming");
    list.textContent = "";
    if (!items.length) list.append(el("p", "hint", "Add your birthdays and anniversary to see them here."));
    for (const item of items) {
      const days = daysUntil(item.date);
      const when = days === 0 ? "today!" : days === 1 ? "tomorrow" : `in ${days} days`;
      const row = el("div", "stop");
      row.append(el("b", "", `${item.icon} ${item.title}`),
        el("span", "", `${longDate(item.date)} · ${when}${item.note ? ` · ${item.note}` : ""}`));
      list.append(row);
    }
  }

  function renderCalendar() {
    const grid = $("cal");
    grid.textContent = "";
    $("cal-title").textContent = month.toLocaleDateString([], { month: "long", year: "numeric" });
    "SMTWTFS".split("").forEach(letter => grid.append(el("b", "", letter)));
    for (let i = 0; i < month.getDay(); i++) grid.append(el("span"));
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const today = startOfDay(new Date()).getTime();
    const start = anniversary ? new Date(`${anniversary}T00:00`) : null;
    for (let day = 1; day <= count; day++) {
      const date = new Date(month.getFullYear(), month.getMonth(), day);
      const marks = [];
      for (const birthday of [mine.birthday, theirs.birthday]) {
        if (birthday && parseDate(birthday).m === month.getMonth() + 1 && parseDate(birthday).d === day) marks.push("\u{1F382}");
      }
      if (start && date > start) {
        const a = parseDate(anniversary);
        if (a.m === month.getMonth() + 1 && a.d === day) marks.push("\u{1F49E}");
        else if (Math.min(a.d, count) === day) marks.push("•");
      }
      const cell = el("span", `day ${date.getTime() === today ? "today" : ""}`, String(day));
      cell.append(el("small", "", marks.join("")));
      grid.append(cell);
    }
  }

  $("cal-prev").addEventListener("click", () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderCalendar(); });
  $("cal-next").addEventListener("click", () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderCalendar(); });

  // A small reminder when your partner's birthday is today or tomorrow, once a day.
  function birthdayNotice() {
    if (!theirs.birthday) return;
    const days = daysUntil(nextYearly(theirs.birthday));
    if (days > 1) return;
    const flag = `imhere_birthday_${getMe().uid}_${startOfDay(new Date()).getTime()}`;
    if (localStorage.getItem(flag)) return;
    localStorage.setItem(flag, "1");
    const name = getPartner().name;
    toast(days === 0 ? `\u{1F382} It's ${name}'s birthday today!` : `\u{1F382} ${name}'s birthday is tomorrow.`);
  }

  /* ---------- screens ---------- */

  const openDrawer = id => () => { closeSheets(); $(id).hidden = false; };
  $("btn-places").addEventListener("click", openDrawer("places"));
  $("btn-us").addEventListener("click", () => {
    month = thisMonth();
    renderCalendar();
    openDrawer("us")();
  });
  $("btn-profile").addEventListener("click", () => { if (paired()) openDrawer("profile")(); });
  $("btn-their-profile").addEventListener("click", openDrawer("their"));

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
      mine = {};
      theirs = {};
      anniversary = null;
      $("partner-mood").textContent = "";
      $("partner-note").hidden = true;
      $("together").hidden = true;
      clearProfiles();
    }
  };
}
