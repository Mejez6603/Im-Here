// The splash screen at every start, then three slides the first time on this phone.
// A plain script on its own, so it works before the rest of the app has loaded.
(() => {
  const SEEN = "imhere_intro_seen";
  const splash = document.getElementById("splash");
  const intro = document.getElementById("intro");
  const track = intro.querySelector(".slides");
  const dots = intro.querySelectorAll(".dots span");
  const next = document.getElementById("btn-intro-next");
  const skip = document.getElementById("btn-intro-skip");

  let seen = false;
  try { seen = localStorage.getItem(SEEN) === "1"; } catch { /* private mode: show it */ }

  let done = false;
  function endSplash() {
    if (done) return;
    done = true;
    intro.hidden = seen; // ready underneath before the splash fades
    splash.classList.add("gone");
    setTimeout(() => splash.remove(), 500);
  }
  // Count from when the drawing is on screen, but never wait long on a slow connection.
  // The signature draws itself the first time; after that a still picture, briefly.
  const drawing = splash.querySelector("img");
  const begin = () => setTimeout(endSplash, seen ? 500 : 2300);
  drawing.src = seen ? "img/splash-still.png" : "img/splash.gif";
  if (drawing.complete) begin();
  else {
    drawing.addEventListener("load", begin);
    drawing.addEventListener("error", endSplash);
  }
  setTimeout(endSplash, 6000);
  splash.addEventListener("click", endSplash);

  const page = () => Math.round(track.scrollLeft / track.clientWidth) || 0;
  function mark() {
    const at = page();
    dots.forEach((dot, i) => dot.classList.toggle("on", i === at));
    next.textContent = at === dots.length - 1 ? "Get started" : "Next";
    skip.style.visibility = at === dots.length - 1 ? "hidden" : "";
  }
  function close() {
    try { localStorage.setItem(SEEN, "1"); } catch { /* shows again next time */ }
    intro.hidden = true;
  }
  track.addEventListener("scroll", mark, { passive: true });
  next.addEventListener("click", () => {
    if (page() >= dots.length - 1) return close();
    track.scrollTo({ left: (page() + 1) * track.clientWidth, behavior: "smooth" });
  });
  skip.addEventListener("click", close);

  // The About screen, opened from the I'm-Here label.
  const about = document.getElementById("about");
  document.getElementById("btn-about").addEventListener("click", () => { about.hidden = false; });
  document.getElementById("btn-about-close").addEventListener("click", () => { about.hidden = true; });
  about.addEventListener("click", e => { if (e.target === about) about.hidden = true; });
  document.getElementById("btn-about-intro").addEventListener("click", () => {
    about.hidden = true;
    intro.hidden = false;
    track.scrollLeft = 0;
    mark();
  });
})();
