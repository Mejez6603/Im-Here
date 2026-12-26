// Memory pins: a note and photo at a spot on the shared map. Encrypted like the places.
import { randomCode } from "./util.js";
import { seal, open } from "./crypto.js";

const $ = id => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const MAX = 50;

export function initMemories({ backend, getMe, getPartner, getMap, getPosition, getKey, addPhoto, loadPhoto, toast, run, closeSheets, showSpot }) {
  let stored = {};      // as saved (encrypted)
  let pins = [];        // [{ id, title, note, date, lat, lng, photo }]
  let markers = [];
  let version = 0;
  let picking = null;   // map click handler while choosing a spot

  const paired = () => Boolean(getMe() && getPartner()?.paired);
  const base = () => `pairs/${[getMe().uid, getPartner().uid].sort().join("_")}/pins`;

  async function refresh() {
    const current = ++version, key = getKey();
    const list = await Promise.all(Object.entries(stored).map(async ([id, box]) => {
      const pin = key && await open(key, box, `pins/${id}`);
      return pin && { ...pin, id };
    }));
    if (current !== version || !paired()) return;
    pins = list.filter(Boolean).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    drawMarkers();
    if (!$("memories").hidden) renderList();
  }

  function drawMarkers() {
    markers.forEach(m => m.remove());
    const map = getMap();
    markers = !map ? [] : pins.map(pin => {
      const icon = window.L.divIcon({ html: "<span class=\"pin\">📌</span>", className: "", iconSize: [34, 34], iconAnchor: [17, 30] });
      return window.L.marker([pin.lat, pin.lng], { icon, title: pin.title, alt: pin.title })
        .addTo(map).on("click", () => openList(pin.id));
    });
  }

  function renderList() {
    const list = $("memory-list");
    list.textContent = "";
    if (!pins.length) list.append(el("p", "hint center", "No memories yet. Pin your first date, a trip or a favourite place."));
    for (const pin of pins) {
      const card = el("div", "card memory");
      card.dataset.id = pin.id;
      card.append(el("h3", "", pin.title));
      if (pin.date) card.append(el("small", "", new Date(`${pin.date}T00:00`).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })));
      if (pin.note) card.append(el("p", "", pin.note));
      if (pin.photo) {
        const img = el("img");
        img.alt = pin.title;
        card.append(img);
        loadPhoto(pin.photo).then(url => {
          if (!url) return img.remove();
          img.src = url;
          img.addEventListener("click", () => { $("viewer-img").src = url; $("viewer").hidden = false; });
        });
      }
      const actions = el("div", "memory-actions");
      const go = el("button", "chip-btn", "Show on map");
      go.addEventListener("click", () => showSpot(pin.lat, pin.lng));
      const remove = el("button", "chip-btn plain", "Remove");
      remove.addEventListener("click", () => {
        if (!confirm(`Remove "${pin.title}" for both of you?`)) return;
        run(remove, async () => {
          await backend.set(`${base()}/${pin.id}`, null);
          if (pin.photo) await backend.set(`photos/${base().split("/")[1]}/${pin.photo}`, null);
        });
      });
      actions.append(go, remove);
      card.append(actions);
      list.append(card);
    }
  }

  function openList(id) {
    closeSheets();
    $("memories").hidden = false;
    renderList();
    if (id) $("memory-list").querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: "start" });
  }

  async function save(point) {
    const form = $("form-memory"), title = form.elements.title.value.trim();
    if (!title) throw new Error("Give the memory a title first.");
    if (pins.length >= MAX) throw new Error(`You can keep up to ${MAX} memories.`);
    const key = getKey();
    if (!key) throw new Error(`${getPartner().name} needs to log in again first.`);
    const file = form.elements.photo.files[0];
    if (file) toast("Saving...");
    const id = randomCode(8);
    const pin = {
      title, note: form.elements.note.value.trim(), date: form.elements.date.value,
      lat: point.lat, lng: point.lng, photo: file ? await addPhoto(file) : ""
    };
    await backend.set(`${base()}/${id}`, await seal(key, pin, `pins/${id}`));
    form.reset();
    $("memory-add").open = false;
    toast("Memory pinned 📌");
  }

  // True if there was a spot being chosen.
  function stopPicking() {
    const was = Boolean(picking);
    if (picking) getMap()?.off("click", picking);
    picking = null;
    return was;
  }

  // Using anything besides the map means you changed your mind.
  document.addEventListener("click", e => {
    if (picking && !e.target.closest("#map, #btn-memory-pick, #toast")) stopPicking();
  }, true);

  $("btn-memories").addEventListener("click", () => openList());
  $("form-memory").addEventListener("submit", e => {
    e.preventDefault();
    run(e.submitter, async () => {
      const position = await getPosition().catch(() => null);
      if (!position) throw new Error("Your location is not ready yet.");
      await save(position);
    });
  });
  $("btn-memory-pick").addEventListener("click", () => {
    if (!$("form-memory").elements.title.value.trim()) return toast("Give the memory a title first.");
    stopPicking();
    closeSheets();
    toast("Now tap the spot on the map.");
    picking = e => {
      picking = null;
      run(null, async () => {
        await save(e.latlng);
        openList();
      });
    };
    getMap().once("click", picking);
  });

  return {
    cancelPick: stopPicking,
    onPair() { if (paired()) run(null, refresh); },
    paired() {
      return [backend.watch(base(), value => { stored = value || {}; run(null, refresh); })];
    },
    reset() {
      version++;
      stopPicking();
      stored = {};
      pins = [];
      markers.forEach(m => m.remove());
      markers = [];
      $("memory-list").textContent = "";
      $("form-memory").reset();
    }
  };
}
