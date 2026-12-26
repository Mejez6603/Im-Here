// Offers the newest APK when the installed Android app is older than the published one.
const RELEASE = "Mejez6603/Im-Here"; // change this if you host your own copy
const $ = id => document.getElementById(id);

export function initUpdate() {
  const app = window.ImHereNative;
  if (!app) return;
  $("update-later").addEventListener("click", () => { $("update-bar").hidden = true; });
  // Apps from before this feature have no version() and count as old.
  const mine = app.version ? app.version() : 0;
  const show = latest => {
    $("update-link").href = `https://github.com/${RELEASE}/releases/download/android-latest/Im-Here.apk`;
    $("update-bar").hidden = !(latest > mine);
  };
  const [latest, at] = (localStorage.getItem("imhere_latest") || "0 0").split(" ").map(Number);
  if (Date.now() - at < 3 * 3600000) return show(latest);
  fetch(`https://api.github.com/repos/${RELEASE}/releases/tags/android-latest`)
    .then(r => r.ok ? r.json() : null)
    .then(release => {
      const build = Number(release?.body?.match(/Build (\d+)/)?.[1] || 0);
      if (!build) return;
      localStorage.setItem("imhere_latest", `${build} ${Date.now()}`);
      show(build);
    })
    .catch(() => {});
}
