/* Shared shell for the static mockups: icons, navigation, mock learner data, helpers. */
(function () {
  const ICONS = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    book: '<path d="M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0-2 2 2 2 0 0 0 2 2h12"/><path d="M9 7h6"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M3 20h18"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    flame: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    cards: '<rect x="3" y="7" width="14" height="13" rx="2"/><path d="M7 4h11a2 2 0 0 1 2 2v11"/>',
    choice: '<circle cx="5" cy="6" r="1.6"/><circle cx="5" cy="12" r="1.6"/><circle cx="5" cy="18" r="1.6"/><path d="M10 6h10M10 12h10M10 18h10"/>',
    match: '<path d="M3 7h5M16 7h5M3 17h5M16 17h5M8 7c4 0 4 10 8 10M8 17c4 0 4-10 8-10"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    repeat: '<path d="M4 11a8 8 0 0 1 14-4.5L20 9M20 4v5h-5M20 13a8 8 0 0 1-14 4.5L4 15M4 20v-5h5"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M10 17h4v4h-4z"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    shuffle: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  };

  function icon(name, cls = "") {
    return `<svg class="icon ${cls}" aria-hidden="true" viewBox="0 0 24 24">${ICONS[name] || ""}</svg>`;
  }

  /* Brand mark: a small isometric container */
  const BRAND_MARK = `<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
    <path d="M20 6l15 8-15 8-15-8z" fill="#8FD2FF"/>
    <path d="M5 14l15 8v13L5 27z" fill="#5FBCFE"/>
    <path d="M35 14l-15 8v13l15-8z" fill="#3F63E8"/>
    <path d="M9 18.2v10.6M13 20.3v10.6M17 22.4v10.6" stroke="#2F9BE8" stroke-width="1.3"/>
    <path d="M23 22.4v10.6M27 20.3v10.6M31 18.2v10.6" stroke="#2A46B8" stroke-width="1.3"/>
  </svg>`;

  /* Mastery glyph: a container that fills up as the word is learned (shape + colour, not colour alone) */
  function statusGlyph(s) {
    const fill = { new: 0, learning: 4, familiar: 8, mastered: 12 }[s];
    const check = s === "mastered" ? '<path d="M4.2 7.3l2 2 3.6-3.8" stroke="#223075" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' : "";
    return `<svg class="status-dot" viewBox="0 0 14 14" aria-hidden="true">
      <rect x="0.75" y="0.75" width="12.5" height="12.5" rx="3" fill="#fff" stroke="var(--s-c)" stroke-width="1.5"/>
      <rect x="1.5" y="${13 - fill - 0.5}" width="11" height="${fill}" rx="2" fill="var(--s-c)"/>${check}</svg>`;
  }
  const STATUS_LABEL = { new: "New", learning: "Learning", familiar: "Familiar", mastered: "Mastered" };
  function statusChip(s) {
    return `<span class="status" data-s="${s}">${statusGlyph(s)}${STATUS_LABEL[s]}</span>`;
  }

  /* ---------- Mock learner data (deterministic, for mockups only) ---------- */
  const G = window.GLOSSARY;
  const topicName = Object.fromEntries(G.topics.map((t) => [t.id, t.name]));
  const byId = Object.fromEntries(G.terms.map((t) => [t.id, t]));
  const pairOf = {};
  G.pairs.forEach(([a, b]) => {
    (pairOf[a] = pairOf[a] || []).push(b);
    (pairOf[b] = pairOf[b] || []).push(a);
  });

  const learner = {};
  G.terms.forEach((t, i) => {
    const k = (i * 37 + 11) % 80;
    let status, score;
    if (k < 14) { status = "new"; score = 0; }
    else if (k < 40) { status = "learning"; score = 8 + ((k * 7) % 30); }
    else if (k < 62) { status = "familiar"; score = 42 + ((k * 5) % 36); }
    else { status = "mastered"; score = 82 + ((k * 3) % 18); }
    learner[t.id] = {
      status, score,
      due: status !== "new" && k % 7 === 0,
      weak: status === "learning" && k % 3 === 0,
      saved: k % 9 === 0,
    };
  });
  ["demurrage", "detention", "consignee"].forEach((id) => { learner[id].weak = true; learner[id].due = true; });
  learner.demurrage.saved = true;

  const counts = { new: 0, learning: 0, familiar: 0, mastered: 0 };
  Object.values(learner).forEach((l) => counts[l.status]++);

  const MOCK = {
    user: { name: "An Nguyen", email: "an.nguyen@example.com", initials: "AN", timezone: "Asia/Ho_Chi_Minh", dailyGoal: 60, streak: 7, bestStreak: 12, xpTotal: 2340, xpToday: 120, wordsPractisedToday: 18 },
    learner, counts,
    dueCount: Object.values(learner).filter((l) => l.due).length,
    weakCount: Object.values(learner).filter((l) => l.weak).length,
    savedCount: Object.values(learner).filter((l) => l.saved).length,
  };

  /* ---------- Shell rendering ---------- */
  const NAV = [
    { id: "home", label: "Home", href: "home.html", icon: "home" },
    { id: "dictionary", label: "Dictionary", href: "dictionary.html", icon: "book" },
    { id: "practice", label: "Practice", href: "practice.html", icon: "target" },
    { id: "progress", label: "Progress", href: "progress.html", icon: "chart" },
  ];

  function renderShell() {
    const page = document.body.dataset.page;
    const sidebar = document.querySelector("[data-slot=sidebar]");
    const mobileBar = document.querySelector("[data-slot=mobile-bar]");
    const bottom = document.querySelector("[data-slot=bottom-nav]");
    const links = (cls) => NAV.map((n) => `<a href="${n.href}" aria-label="${n.label}" ${n.id === page ? 'aria-current="page"' : ""} class="${cls}">${icon(n.icon)}<span>${n.label}</span></a>`).join("");
    const brand = `<a class="brand" href="home.html" aria-label="Logistics Glossary home">${BRAND_MARK}<span class="brand-text"><span class="brand-name">LGX</span><span class="brand-sub">Logistics Glossary</span></span></a>`;
    if (sidebar) {
      sidebar.innerHTML = `${brand}<nav class="nav" aria-label="Main">${links("")}</nav>
        <div class="sidebar-foot">
          <div class="stat-inline">${icon("flame", "flame")}<strong>${MOCK.user.streak}</strong> day streak</div>
          <div class="stat-inline">${icon("bolt", "bolt")}<strong>${MOCK.user.xpTotal.toLocaleString("en")}</strong> XP</div>
          <div class="goal"><div class="goal-head"><span>Daily goal</span><span>${MOCK.user.xpToday} / ${MOCK.user.dailyGoal} XP</span></div><div class="goal-track"><span style="transform:scaleX(${Math.min(1, MOCK.user.xpToday / MOCK.user.dailyGoal)})"></span></div></div>
        </div>
        <a class="account ${page === "settings" ? "is-active" : ""}" href="settings.html" ${page === "settings" ? 'aria-current="page"' : ""}><span class="avatar" aria-hidden="true">${MOCK.user.initials}</span><span class="account-text"><strong>${MOCK.user.name}</strong><span>Settings</span></span>${icon("settings")}</a>`;
    }
    if (mobileBar) {
      mobileBar.innerHTML = `<a class="brand" href="home.html" aria-label="Logistics Glossary home">${BRAND_MARK}<span class="brand-text"><span class="brand-name">LGX</span></span></a>
        <div class="mobile-stats">
          <span class="stat-inline" aria-label="${MOCK.user.streak} day streak">${icon("flame", "flame")}<strong>${MOCK.user.streak}</strong></span>
          <span class="stat-inline" aria-label="${MOCK.user.xpTotal} XP">${icon("bolt", "bolt")}<strong>${MOCK.user.xpTotal.toLocaleString("en")}</strong></span>
          <a class="avatar avatar-link" href="settings.html" aria-label="Account and settings">${MOCK.user.initials}</a>
        </div>`;
    }
    if (bottom) bottom.innerHTML = links("");
  }

  function fold(s) {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  }

  function speak(text) {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB";
    u.rate = 0.9;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  window.UI = { icon, statusGlyph, statusChip, STATUS_LABEL, MOCK, G, byId, topicName, pairOf, fold, speak };
  document.addEventListener("DOMContentLoaded", renderShell);
})();
