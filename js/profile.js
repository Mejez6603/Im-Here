// What is in a profile and how it is shown: the form, your partner's details,
// the dot colors, the Call buttons and the medical line on the SOS screen.
const $ = id => document.getElementById(id);

export const COLORS = ["#ff4d7d", "#8b5cf6", "#2f7bff", "#12b886", "#f59f00", "#fa5252"];
const LOVE = ["Words of affirmation", "Quality time", "Receiving gifts", "Acts of service", "Physical touch"];
const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

// Digits, spaces and the usual phone signs only, so it is safe to put in a tel: link.
export const validPhone = text => /^\+?[0-9 ()-]{3,20}$/.test(text);

export function fillForm(mine) {
  const form = $("form-profile");
  for (const field of form.elements) {
    if (field.name && field.type !== "radio") field.value = mine[field.name] || "";
  }
  form.elements.color.value = COLORS.includes(mine.color) ? mine.color : "";
}

export function readForm() {
  const values = Object.fromEntries(new FormData($("form-profile")));
  for (const key of Object.keys(values)) values[key] = values[key].trim();
  if (values.phone && !validPhone(values.phone)) throw new Error("Use only numbers for the phone number.");
  if (values.love && !LOVE.includes(values.love)) values.love = "";
  if (values.blood && !BLOOD.includes(values.blood)) values.blood = "";
  return values;
}

// Sections of your partner's profile page: [title, [[label, value]]].
function sections(p) {
  const birthday = p.birthday && new Date(`${p.birthday}T00:00`).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
  return [
    ["About", [["About", p.about], ["Birthday", birthday], ["Love language", p.love], ["Phone", p.phone]]],
    ["Favorites", [["Food", p.favFood], ["Drink", p.favDrink], ["Color", p.favColor], ["Flower", p.favFlower]]],
    ["Gift ideas", [["Wishlist", p.wishlist], ["Shirt", p.shirt], ["Shoes", p.shoe], ["Ring", p.ring]]],
    ["Emergency", [["Blood type", p.blood], ["Allergies", p.allergies]]]
  ];
}

export function showProfiles(mine, theirs, name) {
  const body = $("their-profile");
  body.textContent = "";
  for (const [title, rows] of sections(theirs)) {
    const filled = rows.filter(([, value]) => value);
    if (!filled.length) continue;
    const heading = document.createElement("h3");
    heading.textContent = title;
    const list = document.createElement("dl");
    for (const [label, value] of filled) {
      const term = document.createElement("dt"), detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = value;
      list.append(term, detail);
    }
    body.append(heading, list);
  }
  if (!body.children.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = `${name} has not added anything yet.`;
    body.append(empty);
  }
  $("their-title").textContent = name;

  const style = document.documentElement.style;
  for (const [property, color] of [["--me-color", mine.color], ["--them-color", theirs.color]]) {
    if (COLORS.includes(color)) style.setProperty(property, color);
    else style.removeProperty(property);
  }

  const phone = theirs.phone && validPhone(theirs.phone) ? theirs.phone.replace(/[^+0-9]/g, "") : "";
  for (const link of document.querySelectorAll("[data-call]")) {
    link.hidden = !phone;
    if (phone) link.href = `tel:${phone}`;
    else link.removeAttribute("href");
  }

  const medical = [theirs.blood && `Blood type ${theirs.blood}`, theirs.allergies && `Allergies: ${theirs.allergies}`].filter(Boolean);
  $("sos-medical").textContent = medical.join(" · ");
  $("sos-medical").hidden = !medical.length;
}

export function clearProfiles() {
  showProfiles({}, {}, "Your partner");
  $("form-profile").reset();
}
