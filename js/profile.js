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

// Cards on your partner's profile page: [title, [[icon, label, value]]].
function sections(p) {
  return [
    ["Favorites", [["🍜", "Food", p.favFood], ["🥤", "Drink", p.favDrink], ["🎨", "Color", p.favColor], ["🌷", "Flower", p.favFlower]]],
    ["Gift ideas", [["🎁", "Wishlist", p.wishlist], ["👕", "Shirt", p.shirt], ["👟", "Shoes", p.shoe], ["💍", "Ring", p.ring]]],
    ["Emergency", [["🩸", "Blood type", p.blood], ["⚠️", "Allergies", p.allergies]]]
  ];
}

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

export function showProfiles(mine, theirs, name) {
  const body = $("their-profile");
  body.textContent = "";
  for (const [title, rows] of sections(theirs)) {
    const filled = rows.filter(([, , value]) => value);
    if (!filled.length) continue;
    const card = make("div", "card"), grid = make("div", "facts");
    for (const [icon, label, value] of filled) {
      // Long answers get the whole row.
      const fact = make("div", value.length > 18 ? "fact wide" : "fact");
      fact.append(make("small", "", `${icon} ${label}`), make("span", "", value));
      grid.append(fact);
    }
    card.append(make("h3", "", title), grid);
    body.append(card);
  }

  const birthday = theirs.birthday && new Date(`${theirs.birthday}T00:00`).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
  const tags = [birthday && `🎂 ${birthday}`, theirs.love && `💞 ${theirs.love}`, theirs.phone && `📱 ${theirs.phone}`].filter(Boolean);
  $("their-tags").replaceChildren(...tags.map(text => make("span", "tag", text)));
  $("their-bio").textContent = theirs.about || "";
  $("their-bio").hidden = !theirs.about;
  if (!body.children.length && !tags.length && !theirs.about) body.append(make("p", "hint center", `${name} has not added anything yet.`));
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
