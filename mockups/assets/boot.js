/* Boot screen markup + dismissal. Include right after <body> on the app entry page. */
(function () {
  const STATUS = ["Unloading the glossary", "Checking your account", "Opening your yard"];
  const art = `<svg class="boot-art" viewBox="0 0 180 170" aria-hidden="true">
    <ellipse class="boot-shadow" cx="96" cy="150" rx="34" ry="10" fill="#C3C9EE"/>
    <path d="M22 160V18h8v142zM22 18h132v8H22z" fill="#DDE1F8"/>
    <path d="M30 26l22 22M52 26L30 48" stroke="#C3C9EE" stroke-width="3"/>
    <rect x="86" y="24" width="20" height="10" rx="2" fill="#B9C0EC"/>
    <line class="boot-cable" x1="96" y1="34" x2="96" y2="96" stroke="#8A93C9" stroke-width="2"/>
    <g class="boot-box">
      <path d="M96 92l34 17-34 17-34-17z" fill="#F38BE4"/>
      <path d="M62 109l34 17v26l-34-17z" fill="#E04FCF"/>
      <path d="M130 109l-34 17v26l34-17z" fill="#B2309F"/>
      <path d="M70 116v20M78 120v20M86 124v20M106 124v20M114 120v20M122 116v20" stroke="#fff" stroke-opacity=".35" stroke-width="1.5"/>
    </g>
  </svg>`;
  const el = document.createElement("div");
  el.className = "boot";
  el.id = "boot";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.innerHTML = `<div class="boot-inner">${art}<span class="boot-word">LGX</span><span class="boot-lane"><span></span></span><span class="boot-status" id="boot-status">${STATUS[0]}</span></div>`;
  document.body.prepend(el);

  let i = 0;
  const timer = setInterval(() => {
    i = Math.min(i + 1, STATUS.length - 1);
    const s = document.getElementById("boot-status");
    if (s) s.textContent = STATUS[i];
  }, 900);

  const preview = new URLSearchParams(location.search).get("preview") === "loading";
  function done() {
    if (preview) return; /* design review: keep it on screen */
    clearInterval(timer);
    if (Number(getComputedStyle(el).opacity) < 0.05) { el.remove(); return; } /* never shown: just drop it */
    el.classList.add("done");
    el.addEventListener("animationend", () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 600);
  }
  /* Real readiness only: fonts + window load. In the app this also waits for the auth session. */
  Promise.all([document.fonts.ready, new Promise((r) => (document.readyState === "complete" ? r() : addEventListener("load", r, { once: true })))]).then(done);
})();
