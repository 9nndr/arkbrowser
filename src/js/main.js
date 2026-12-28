import {
  isTauri,
  kvGet,
  kvSet,
  historyAdd,
  bookmarksList,
  bookmarksAdd,
  bookmarksDelete,
  webviewOpen,
  webviewBounds,
  webviewClose,
  webviewZoom,
  webviewUrl,
  webviewAction,
  winMinimize,
  winToggleMaximize,
  winClose,
  clearData,
  onEvent,
} from "./store.js";
import { setLang, t, getLang, locale } from "./i18n.js";
import { escapeHtml, hostLetter, hostOf, toast } from "./ui.js";
import { renderHome, leaveHome } from "./home.js";
import {
  renderHistoryPage,
  renderBookmarksPage,
  renderDownloadsPage,
  renderPrivacyPage,
  renderSettingsPage,
} from "./pages.js";

const ENGINES = {
  duckduckgo: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  brave: (q) => `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
};

const state = {
  tabs: [],
  activeId: null,
  nextId: 1,
  zoom: 1,
  engine: "duckduckgo",
  bookmarksBar: true,
  layout: "horizontal",
  open: new Set(), // labels with a live native webview
};

const $ = (id) => document.getElementById(id);

/* ------------------------------- helpers ------------------------------- */

const isInternal = (url) => !url || url.startsWith("ark://");

function normalizeUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "ark://home";
  if (s.startsWith("ark://") || /^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(s) && !s.includes(" ")) return "https://" + s;
  const build = ENGINES[state.engine] || ENGINES.duckduckgo;
  return build(s);
}

function titleFor(url) {
  const map = {
    "ark://home": t("newTab"),
    "ark://history": t("history"),
    "ark://bookmarks": t("bookmarks"),
    "ark://downloads": t("downloads"),
    "ark://privacy": t("privacy"),
    "ark://settings": t("settings"),
  };
  if (map[url]) return map[url];
  const host = hostOf(url);
  return host || url;
}

const activeTab = () => state.tabs.find((x) => x.id === state.activeId) || state.tabs[0];

function viewportBounds() {
  const r = $("viewport").getBoundingClientRect();
  return {
    x: Math.round(r.left),
    y: Math.round(r.top),
    width: Math.max(1, Math.round(r.width)),
    height: Math.max(1, Math.round(r.height)),
  };
}

/* ------------------------------- settings ------------------------------ */

async function applySettings() {
  const [theme, accent, layout, lang, engine, bar] = await Promise.all([
    kvGet("theme", "dark"),
    kvGet("accent", "#6366f1"),
    kvGet("layout", "horizontal"),
    kvGet("lang", getLang()),
    kvGet("searchEngine", "duckduckgo"),
    kvGet("bookmarksBar", "true"),
  ]);

  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.setProperty("--accent", accent);
  document.documentElement.style.setProperty(
    "--accent-soft",
    hexToRgba(accent, 0.16)
  );

  state.layout = layout;
  state.engine = engine;
  state.bookmarksBar = bar === "true";

  $("app").classList.toggle("layout-vertical", layout === "vertical");
  $("app").classList.toggle("layout-horizontal", layout !== "vertical");
  $("bookmarks-bar").classList.toggle("hidden", !state.bookmarksBar);
  $("btn-bookmarks-bar").classList.toggle("on", state.bookmarksBar);

  setLang(lang);
  renderTabs();
  if (state.tabs.length) renderViewport();
}

function hexToRgba(hex, alpha) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || "");
  if (!m) return `rgba(99,102,241,${alpha})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
}

/* ------------------------------ bookmarks bar -------------------------- */

async function renderBookmarksBar() {
  const bar = $("bookmarks-bar");
  const items = await bookmarksList("bar");
  bar.innerHTML = items
    .map(
      (b) =>
        `<button class="bm-pill" data-url="${escapeHtml(b.url)}" title="${escapeHtml(b.url)}">
           <span class="bm-dot"></span>${escapeHtml(b.title || hostOf(b.url))}
         </button>`
    )
    .join("");
  bar.querySelectorAll(".bm-pill").forEach((btn) =>
    btn.addEventListener("click", () => navigate(btn.dataset.url))
  );
}

async function refreshStar() {
  const tab = activeTab();
  const star = $("btn-bookmark");
  if (!tab || isInternal(tab.url)) {
    star.classList.remove("on");
    return;
  }
  const items = await bookmarksList("bar");
  star.classList.toggle("on", items.some((b) => b.url === tab.url));
}

/* --------------------------------- tabs -------------------------------- */

function tabHtml(tab) {
  const loading = tab.loading ? " loading" : "";
  return `
    <div class="tab ${tab.id === state.activeId ? "active" : ""} ${tab.pinned ? "pinned" : ""}${loading}"
         data-id="${tab.id}" role="tab" title="${escapeHtml(tab.title || tab.url)}">
      <span class="tab-fav">${escapeHtml(isInternal(tab.url) ? "A" : hostLetter(tab.url))}</span>
      <span class="tab-title">${escapeHtml(tab.title || titleFor(tab.url))}</span>
      <button class="tab-close" data-close="${tab.id}" title="✕">✕</button>
    </div>`;
}

function renderTabs() {
  const sorted = [...state.tabs].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const html = sorted.map(tabHtml).join("");
  const h = $("tabs-horizontal");
  const v = $("tabs-vertical");
  h.innerHTML = html;
  v.innerHTML = html;

  [h, v].forEach((container) => {
    container.querySelectorAll(".tab").forEach((el) => {
      el.addEventListener("mousedown", (e) => {
        if (e.target.closest("[data-close]")) return;
        if (e.button === 1) {
          e.preventDefault();
          closeTab(Number(el.dataset.id));
          return;
        }
        switchTab(Number(el.dataset.id));
      });
      el.addEventListener("dblclick", () => togglePin(Number(el.dataset.id)));
    });
    container.querySelectorAll("[data-close]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeTab(Number(btn.dataset.close));
      })
    );
  });
}

function createTab(url = "ark://home", opts = {}) {
  const normalized = normalizeUrl(url);
  const id = state.nextId++;
  const tab = {
    id,
    label: `tab-${id}`,
    url: normalized,
    title: titleFor(normalized),
    pinned: Boolean(opts.pinned),
    loading: !isInternal(normalized),
    lastRecorded: isInternal(normalized) ? normalized : null,
  };
  state.tabs.push(tab);
  state.activeId = tab.id;
  renderTabs();
  renderViewport();
  persistSession();
  return tab;
}

function switchTab(id) {
  if (state.activeId === id) return;
  state.activeId = id;
  renderTabs();
  renderViewport();
}

async function closeTab(id) {
  const idx = state.tabs.findIndex((x) => x.id === id);
  if (idx === -1) return;
  const tab = state.tabs[idx];
  if (state.open.has(tab.label)) {
    state.open.delete(tab.label);
    await webviewClose(tab.label);
  }
  state.tabs.splice(idx, 1);
  if (!state.tabs.length) {
    createTab("ark://home");
    return;
  }
  if (state.activeId === id) {
    state.activeId = state.tabs[Math.max(0, idx - 1)].id;
  }
  renderTabs();
  renderViewport();
  persistSession();
}

function togglePin(id) {
  const tab = state.tabs.find((x) => x.id === id);
  if (!tab) return;
  tab.pinned = !tab.pinned;
  renderTabs();
  persistSession();
}

async function persistSession() {
  if ((await kvGet("restoreSession", "true")) !== "true") return;
  const slim = state.tabs.map((x) => ({ url: x.url, pinned: x.pinned }));
  await kvSet("sessionTabs", JSON.stringify(slim));
}

/* ------------------------------- viewport ------------------------------ */

let rendering = false;
let renderQueued = false;

async function renderViewport() {
  if (rendering) {
    renderQueued = true;
    return;
  }
  rendering = true;
  try {
    await doRenderViewport();
  } finally {
    rendering = false;
    if (renderQueued) {
      renderQueued = false;
      await renderViewport();
    }
  }
}

async function doRenderViewport() {
  const tab = activeTab();
  if (!tab) return;
  {
    const bounds = viewportBounds();
    const internal = $("internal-page");
    const frame = $("web-frame");
    const notice = $("frame-notice");

    // hide every other native webview
    if (isTauri()) {
      for (const label of Array.from(state.open)) {
        if (label !== tab.label) await webviewBounds(label, bounds, false);
      }
    }

    if (isInternal(tab.url)) {
      leaveHome();
      frame.classList.add("hidden");
      notice.classList.add("hidden");
      internal.classList.remove("hidden");
      if (isTauri() && state.open.has(tab.label)) {
        await webviewBounds(tab.label, bounds, false);
      }
      await renderInternal(tab, internal);
    } else {
      leaveHome();
      internal.classList.add("hidden");
      if (isTauri()) {
        notice.classList.add("hidden");
        if (!state.open.has(tab.label)) {
          await webviewOpen(tab.label, tab.url, bounds);
          state.open.add(tab.label);
        } else {
          await webviewBounds(tab.label, bounds, true);
        }
        await webviewZoom(tab.label, state.zoom);
      } else {
        frame.classList.remove("hidden");
        if (frame.src !== tab.url) frame.src = tab.url;
        notice.classList.remove("hidden");
        $("frame-notice-text").textContent = t("previewNotice");
        const ext = $("frame-open-external");
        ext.textContent = t("openExternally");
        ext.href = tab.url;
      }
    }

    const omni = $("omnibox-input");
    if (document.activeElement !== omni) {
      omni.value = tab.url === "ark://home" ? "" : tab.url;
    }
    $("security-icon").style.opacity = isInternal(tab.url) ? "0.5" : "1";
    $("btn-back").disabled = false;
    $("btn-forward").disabled = false;
    await refreshStar();
  }
}

async function renderInternal(tab, container) {
  const url = tab.url;
  if (url === "ark://history") return renderHistoryPage(container, navigate);
  if (url === "ark://bookmarks") return renderBookmarksPage(container, navigate, onBookmarksChanged);
  if (url === "ark://downloads") return renderDownloadsPage(container);
  if (url === "ark://privacy") return renderPrivacyPage(container);
  if (url === "ark://settings") return renderSettingsPage(container, applySettings);
  return renderHome(container, navigate);
}

async function onBookmarksChanged() {
  await renderBookmarksBar();
  await refreshStar();
}

/* ------------------------------ navigation ----------------------------- */

async function navigate(raw) {
  const tab = activeTab();
  if (!tab) return;
  const url = normalizeUrl(raw);
  tab.url = url;
  tab.title = titleFor(url);
  tab.loading = !isInternal(url);
  tab.lastRecorded = null;

  if (!isInternal(url)) {
    $("loadbar").classList.add("active");
    await historyAdd(url, tab.title);
    tab.lastRecorded = url;
  }
  renderTabs();
  await renderViewport();
  persistSession();
}

async function goBack() {
  const tab = activeTab();
  if (!tab) return;
  if (isTauri() && state.open.has(tab.label)) {
    await webviewAction(tab.label, "back");
    return;
  }
  if (tab.history && tab.historyIndex > 0) {
    tab.historyIndex -= 1;
    tab.url = tab.history[tab.historyIndex];
    renderTabs();
    renderViewport();
  } else {
    navigate("ark://home");
  }
}

async function goForward() {
  const tab = activeTab();
  if (!tab) return;
  if (isTauri() && state.open.has(tab.label)) {
    await webviewAction(tab.label, "forward");
  }
}

async function reload() {
  const tab = activeTab();
  if (!tab) return;
  if (isInternal(tab.url)) {
    renderViewport();
    return;
  }
  if (isTauri() && state.open.has(tab.label)) {
    tab.loading = true;
    renderTabs();
    await webviewAction(tab.label, "reload");
  } else {
    const frame = $("web-frame");
    frame.src = frame.src;
  }
}

function setZoom(next) {
  state.zoom = Math.max(0.5, Math.min(2.5, Math.round(next * 10) / 10));
  const badge = $("zoom-badge");
  badge.textContent = `${Math.round(state.zoom * 100)}%`;
  badge.classList.toggle("hidden", state.zoom === 1);
  const tab = activeTab();
  if (isTauri() && tab && state.open.has(tab.label)) {
    webviewZoom(tab.label, state.zoom);
  } else {
    $("internal-page").style.zoom = state.zoom === 1 ? "" : String(state.zoom);
  }
}

/* ------------------------------- find bar ------------------------------ */

function openFind() {
  const bar = $("find-bar");
  bar.classList.remove("hidden");
  const input = $("find-input");
  input.focus();
  input.select();
}

function closeFind() {
  $("find-bar").classList.add("hidden");
  $("find-count").textContent = "0/0";
}

function runFind(text) {
  const tab = activeTab();
  if (!tab) return;
  if (isTauri() && !isInternal(tab.url) && state.open.has(tab.label)) {
    webviewAction(tab.label, "find", text);
    $("find-count").textContent = "—";
    return;
  }
  const container = $("internal-page");
  if (!text) {
    $("find-count").textContent = "0/0";
    return;
  }
  const hay = (container.innerText || "").toLowerCase();
  const needle = text.toLowerCase();
  let count = 0;
  let i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) {
    count += 1;
    i += needle.length;
  }
  $("find-count").textContent = `${count}`;
  if (count) {
    try {
      window.getSelection().removeAllRanges();
      window.find(text, false, false, true, false, false, false);
    } catch (_) {}
  }
}

/* ----------------------------- command palette ------------------------- */

let paletteItems = [];
let paletteSel = 0;

async function openPalette() {
  const bd = $("palette-backdrop");
  const inp = $("palette-input");
  bd.classList.remove("hidden");
  inp.value = "";
  inp.focus();
  await drawPalette("");
}

function closePalette() {
  $("palette-backdrop").classList.add("hidden");
}

async function drawPalette(q) {
  const query = q.trim().toLowerCase();
  const [bar, speed, all] = await Promise.all([
    bookmarksList("bar"),
    bookmarksList("speeddial"),
    bookmarksList(),
  ]);
  const seen = new Set();
  const marks = [...all, ...bar, ...speed].filter((b) => {
    if (seen.has(b.url)) return false;
    seen.add(b.url);
    return true;
  });

  const items = [];
  for (const tab of state.tabs) {
    items.push({
      group: t("openTabs"),
      icon: isInternal(tab.url) ? "A" : hostLetter(tab.url),
      label: tab.title || titleFor(tab.url),
      hint: tab.url,
      run: () => switchTab(tab.id),
    });
  }
  for (const b of marks) {
    items.push({
      group: t("bookmarks"),
      icon: hostLetter(b.url),
      label: b.title || hostOf(b.url),
      hint: b.url,
      run: () => navigate(b.url),
    });
  }
  items.push(
    { group: t("actions"), icon: "＋", label: t("newTab"), hint: "Ctrl+T", run: () => createTab("ark://home") },
    { group: t("actions"), icon: "★", label: t("bookmarks"), hint: "ark://bookmarks", run: () => navigate("ark://bookmarks") },
    { group: t("actions"), icon: "🕘", label: t("history"), hint: "ark://history", run: () => navigate("ark://history") },
    { group: t("actions"), icon: "⤓", label: t("downloads"), hint: "ark://downloads", run: () => navigate("ark://downloads") },
    { group: t("actions"), icon: "🛡", label: t("privacy"), hint: "ark://privacy", run: () => navigate("ark://privacy") },
    { group: t("actions"), icon: "⚙", label: t("settings"), hint: "ark://settings", run: () => navigate("ark://settings") }
  );

  let filtered = items.filter(
    (it) =>
      !query ||
      it.label.toLowerCase().includes(query) ||
      it.hint.toLowerCase().includes(query)
  );

  if (query) {
    filtered.unshift({
      group: t("goTo"),
      icon: "↗",
      label: `${t("goTo")} "${q.trim()}"`,
      hint: "",
      run: () => navigate(q.trim()),
    });
  }

  paletteItems = filtered.slice(0, 40);
  paletteSel = 0;

  const res = $("palette-results");
  if (!paletteItems.length) {
    res.innerHTML = `<div class="empty-state" style="margin:8px">${escapeHtml(t("noResults"))}</div>`;
    return;
  }
  let html = "";
  let lastGroup = "";
  paletteItems.forEach((it, i) => {
    if (it.group !== lastGroup) {
      html += `<div class="palette-group">${escapeHtml(it.group)}</div>`;
      lastGroup = it.group;
    }
    html += `<div class="palette-item ${i === 0 ? "sel" : ""}" data-i="${i}">
      <span class="p-ico">${escapeHtml(it.icon)}</span>
      <span>${escapeHtml(it.label)}</span>
      <span class="hint">${escapeHtml(it.hint)}</span>
    </div>`;
  });
  res.innerHTML = html;

  res.querySelectorAll(".palette-item").forEach((el) => {
    el.addEventListener("mouseenter", () => {
      paletteSel = Number(el.dataset.i);
      paintPaletteSel();
    });
    el.addEventListener("click", () => {
      closePalette();
      paletteItems[Number(el.dataset.i)]?.run();
    });
  });
}

function paintPaletteSel() {
  const nodes = document.querySelectorAll("#palette-results .palette-item");
  nodes.forEach((el) => el.classList.toggle("sel", Number(el.dataset.i) === paletteSel));
  nodes[paletteSel]?.scrollIntoView({ block: "nearest" });
}

/* -------------------------------- wiring ------------------------------- */

function wireEvents() {
  $("btn-new-tab").addEventListener("click", () => createTab("ark://home"));
  $("btn-new-tab-side").addEventListener("click", () => createTab("ark://home"));
  $("btn-back").addEventListener("click", goBack);
  $("btn-forward").addEventListener("click", goForward);
  $("btn-reload").addEventListener("click", reload);
  $("btn-home").addEventListener("click", () => navigate("ark://home"));
  $("btn-history").addEventListener("click", () => navigate("ark://history"));
  $("btn-downloads").addEventListener("click", () => navigate("ark://downloads"));
  $("btn-settings").addEventListener("click", () => navigate("ark://settings"));
  $("btn-cmd-palette").addEventListener("click", openPalette);
  $("btn-win-min").addEventListener("click", winMinimize);
  $("btn-win-max").addEventListener("click", winToggleMaximize);
  $("btn-win-close").addEventListener("click", winClose);

  $("btn-bookmarks-bar").addEventListener("click", async () => {
    state.bookmarksBar = !state.bookmarksBar;
    await kvSet("bookmarksBar", state.bookmarksBar);
    $("bookmarks-bar").classList.toggle("hidden", !state.bookmarksBar);
    $("btn-bookmarks-bar").classList.toggle("on", state.bookmarksBar);
  });

  $("btn-toggle-sidebar").addEventListener("click", async () => {
    const next = state.layout === "vertical" ? "horizontal" : "vertical";
    await kvSet("layout", next);
    await applySettings();
    if (isTauri()) {
      const tab = activeTab();
      if (tab && state.open.has(tab.label)) {
        await webviewBounds(tab.label, viewportBounds(), !isInternal(tab.url));
      }
    }
  });

  $("btn-bookmark").addEventListener("click", async () => {
    const tab = activeTab();
    if (!tab || isInternal(tab.url)) return;
    const items = await bookmarksList("bar");
    const existing = items.find((b) => b.url === tab.url);
    if (existing) {
      await bookmarksDelete(existing.id);
      toast(t("deleted"));
    } else {
      await bookmarksAdd("bar", tab.url, tab.title || hostOf(tab.url));
      toast(t("saved"));
    }
    await onBookmarksChanged();
  });

  $("omnibox-form").addEventListener("submit", (e) => {
    e.preventDefault();
    navigate($("omnibox-input").value);
    $("omnibox-input").blur();
  });

  document.querySelectorAll(".side-link").forEach((btn) =>
    btn.addEventListener("click", () => navigate(btn.dataset.page))
  );

  $("palette-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "palette-backdrop") closePalette();
  });
  $("palette-input").addEventListener("input", (e) => drawPalette(e.target.value));

  $("find-close").addEventListener("click", closeFind);
  $("find-input").addEventListener("input", (e) => runFind(e.target.value));
  $("find-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") runFind(e.target.value);
    if (e.key === "Escape") closeFind();
  });

  $("btn-shield").addEventListener("click", (e) => {
    e.stopPropagation();
    $("privacy-pop").classList.toggle("hidden");
  });
  document.querySelectorAll("#privacy-pop [data-priv]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      $("privacy-pop").classList.add("hidden");
      await clearData(btn.dataset.priv);
      toast(t("cleared"));
    })
  );
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#privacy-pop") && !e.target.closest("#btn-shield")) {
      $("privacy-pop").classList.add("hidden");
    }
  });

  window.addEventListener("resize", () => {
    const tab = activeTab();
    if (isTauri() && tab && state.open.has(tab.label) && !isInternal(tab.url)) {
      webviewBounds(tab.label, viewportBounds(), true);
    }
  });

  window.addEventListener("keydown", (e) => {
    const paletteOpen = !$("palette-backdrop").classList.contains("hidden");
    if (paletteOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        paletteSel = Math.min(paletteSel + 1, paletteItems.length - 1);
        paintPaletteSel();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        paletteSel = Math.max(paletteSel - 1, 0);
        paintPaletteSel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = paletteItems[paletteSel];
        closePalette();
        item?.run();
      } else if (e.key === "Escape") {
        e.preventDefault();
        closePalette();
      }
      return;
    }

    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (ctrl && key === "t") {
      e.preventDefault();
      createTab("ark://home");
    } else if (ctrl && key === "w") {
      e.preventDefault();
      closeTab(state.activeId);
    } else if (ctrl && key === "k") {
      e.preventDefault();
      openPalette();
    } else if (ctrl && key === "h") {
      e.preventDefault();
      navigate("ark://history");
    } else if (ctrl && key === "j") {
      e.preventDefault();
      navigate("ark://downloads");
    } else if (ctrl && key === "d") {
      e.preventDefault();
      $("btn-bookmark").click();
    } else if (ctrl && key === "r") {
      e.preventDefault();
      reload();
    } else if (ctrl && key === "l") {
      e.preventDefault();
      $("omnibox-input").focus();
      $("omnibox-input").select();
    } else if (ctrl && key === "f") {
      e.preventDefault();
      openFind();
    } else if (ctrl && e.shiftKey && key === "b") {
      e.preventDefault();
      $("btn-toggle-sidebar").click();
    } else if (ctrl && e.shiftKey && key === "d") {
      e.preventDefault();
      $("btn-bookmarks-bar").click();
    } else if (ctrl && key === "tab") {
      e.preventDefault();
      const idx = state.tabs.findIndex((x) => x.id === state.activeId);
      const next = state.tabs[(idx + 1) % state.tabs.length];
      if (next) switchTab(next.id);
    } else if (ctrl && (key === "=" || key === "+")) {
      e.preventDefault();
      setZoom(state.zoom + 0.1);
    } else if (ctrl && key === "-") {
      e.preventDefault();
      setZoom(state.zoom - 0.1);
    } else if (ctrl && key === "0") {
      e.preventDefault();
      setZoom(1);
    } else if (e.altKey && e.key === "ArrowLeft") {
      e.preventDefault();
      goBack();
    } else if (e.altKey && e.key === "ArrowRight") {
      e.preventDefault();
      goForward();
    } else if (e.key === "Escape") {
      closeFind();
      $("privacy-pop").classList.add("hidden");
    }
  });
}

/* ------------------------------- events -------------------------------- */

async function wireNativeEvents() {
  await onEvent("ark://page-load", async (p) => {
    const tab = state.tabs.find((x) => x.label === p.label);
    if (!tab) return;
    tab.loading = false;
    if (p.url && p.url !== tab.url) {
      tab.url = p.url;
      tab.title = titleFor(p.url);
    }
    if (p.url && !isInternal(p.url) && tab.lastRecorded !== p.url) {
      tab.lastRecorded = p.url;
      await historyAdd(p.url, tab.title || titleFor(p.url));
    }
    renderTabs();
    if (tab.id === state.activeId) {
      const omni = $("omnibox-input");
      if (document.activeElement !== omni) omni.value = tab.url;
      $("loadbar").classList.remove("active");
      await refreshStar();
    }
  });

  await onEvent("ark://tab-title", (p) => {
    const tab = state.tabs.find((x) => x.label === p.label);
    if (!tab) return;
    if (p.title) tab.title = p.title;
    if (p.url && p.url !== tab.url) tab.url = p.url;
    tab.loading = false;
    renderTabs();
    if (tab.id === state.activeId) {
      const omni = $("omnibox-input");
      if (document.activeElement !== omni) omni.value = tab.url;
      $("loadbar").classList.remove("active");
    }
  });

  await onEvent("ark://tab-nav", async (p) => {
    const tab = state.tabs.find((x) => x.label === p.label);
    if (!tab || !p.url) return;
    tab.url = p.url;
    tab.title = titleFor(p.url);
    tab.loading = true;
    $("loadbar").classList.add("active");
    if (tab.lastRecorded !== p.url) {
      tab.lastRecorded = p.url;
      await historyAdd(p.url, tab.title);
    }
    renderTabs();
    if (tab.id === state.activeId) {
      const omni = $("omnibox-input");
      if (document.activeElement !== omni) omni.value = p.url;
    }
  });

  await onEvent("ark://new-window", (p) => {
    if (p.url) createTab(p.url);
  });

  await onEvent("ark://downloads", (p) => {
    if (p.state === "downloading") toast(`${t("downloadStarted")}: ${(p.path || "").split(/[\\/]/).pop() || ""}`);
    else if (p.state === "done") toast(t("downloadDone"));
    else toast(t("downloadFailed"));
    const tab = activeTab();
    if (tab && tab.url === "ark://downloads") renderViewport();
  });
}

/* --------------------------------- boot -------------------------------- */

function previewParams() {
  const params = new URLSearchParams(location.search);
  return {
    screen: params.get("screen"),
    layout: params.get("layout"),
    palette: params.get("palette"),
    find: params.get("find"),
    lang: params.get("lang"),
    theme: params.get("theme"),
    url: params.get("url"),
  };
}

async function boot() {
  const preview = previewParams();
  if (preview.lang) await kvSet("lang", preview.lang);
  if (preview.theme) await kvSet("theme", preview.theme);
  if (preview.layout) await kvSet("layout", preview.layout);

  await applySettings();
  await renderBookmarksBar();
  wireEvents();
  await wireNativeEvents();

  const restore = (await kvGet("restoreSession", "true")) === "true";
  const saved = restore ? await kvGet("sessionTabs", null) : null;

  if (preview.screen) {
    const screens = {
      home: "ark://home",
      history: "ark://history",
      bookmarks: "ark://bookmarks",
      downloads: "ark://downloads",
      privacy: "ark://privacy",
      settings: "ark://settings",
      web: preview.url || "https://example.com",
    };
    const first = screens[preview.screen] || "ark://home";
    createTab("ark://home");
    if (preview.screen !== "home") createTab(first);
    if (preview.screen === "tabs") {
      createTab("ark://history");
      createTab("ark://bookmarks");
      createTab("ark://settings");
    }
    if (preview.palette) {
      setTimeout(() => openPalette(), 120);
    }
    if (preview.find) {
      openFind();
      $("find-input").value = preview.find;
      runFind(preview.find);
    }
    return;
  }

  if (saved) {
    try {
      const list = JSON.parse(saved);
      if (Array.isArray(list) && list.length) {
        list.forEach((s) => createTab(s.url, { pinned: s.pinned }));
        state.activeId = state.tabs[state.tabs.length - 1].id;
        renderTabs();
        renderViewport();
        return;
      }
    } catch (_) {}
  }
  createTab("ark://home");
}

boot();
