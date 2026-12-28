/**
 * Data + native bridge.
 *
 * Inside Tauri every call goes to the Rust side (SQLite + native WebView2 child
 * webviews). Opened directly in a browser it falls back to localStorage and an
 * iframe so the whole UI can be previewed and screenshotted.
 */

export const isTauri = () =>
  Boolean(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);

async function invoke(cmd, args = {}) {
  return window.__TAURI_INTERNALS__.invoke(cmd, args);
}

const LS_KEY = "arkbrowser_db_v1";

function nowTs() {
  return Math.floor(Date.now() / 1000);
}

function seed() {
  const ts = nowTs();
  return {
    kv: {
      theme: "dark",
      accent: "#6366f1",
      layout: "horizontal",
      lang: "ar",
      searchEngine: "duckduckgo",
      bookmarksBar: "true",
      restoreSession: "true",
    },
    history: [],
    bookmarks: [
      { id: 1, kind: "speeddial", url: "https://github.com", title: "GitHub", ts },
      { id: 2, kind: "speeddial", url: "https://www.wikipedia.org", title: "Wikipedia", ts },
      { id: 3, kind: "speeddial", url: "https://duckduckgo.com", title: "DuckDuckGo", ts },
      { id: 4, kind: "speeddial", url: "https://developer.mozilla.org", title: "MDN Web Docs", ts },
      { id: 5, kind: "speeddial", url: "https://www.youtube.com", title: "YouTube", ts },
      { id: 6, kind: "speeddial", url: "https://www.reddit.com", title: "Reddit", ts },
      { id: 7, kind: "bar", url: "https://github.com", title: "GitHub", ts },
      { id: 8, kind: "bar", url: "https://news.ycombinator.com", title: "Hacker News", ts },
    ],
    downloads: [],
    nextId: 20,
  };
}

function loadLS() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.kv) return parsed;
    }
  } catch (_) {}
  const fresh = seed();
  saveLS(fresh);
  return fresh;
}

function saveLS(db) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(db));
  } catch (_) {}
}

/* ------------------------------- kv ------------------------------- */

export async function kvGet(key, fallback = null) {
  if (isTauri()) {
    const v = await invoke("db_kv_get", { key });
    return v ?? fallback;
  }
  const db = loadLS();
  return key in db.kv ? db.kv[key] : fallback;
}

export async function kvSet(key, value) {
  if (isTauri()) return invoke("db_kv_set", { key, value: String(value) });
  const db = loadLS();
  db.kv[key] = String(value);
  saveLS(db);
}

/* ----------------------------- history ---------------------------- */

export async function historyList(query = "", limit = 300) {
  if (isTauri()) return invoke("db_history_list", { query, limit });
  const db = loadLS();
  const q = String(query || "").toLowerCase();
  return db.history
    .filter((h) => !q || h.url.toLowerCase().includes(q) || h.title.toLowerCase().includes(q))
    .slice(0, limit);
}

export async function historyAdd(url, title) {
  if (isTauri()) return invoke("db_history_add", { url, title });
  const db = loadLS();
  db.history.unshift({ id: db.nextId++, url, title: title || url, ts: nowTs() });
  db.history = db.history.slice(0, 1000);
  saveLS(db);
}

export async function historyDelete(id) {
  if (isTauri()) return invoke("db_history_delete", { id });
  const db = loadLS();
  db.history = db.history.filter((h) => h.id !== id);
  saveLS(db);
}

export async function historyClear() {
  if (isTauri()) return invoke("db_history_clear");
  const db = loadLS();
  db.history = [];
  saveLS(db);
}

/* ---------------------------- bookmarks --------------------------- */

export async function bookmarksList(kind = null) {
  if (isTauri()) return invoke("db_bookmarks_list", { kind });
  const db = loadLS();
  return kind ? db.bookmarks.filter((b) => b.kind === kind) : [...db.bookmarks];
}

export async function bookmarksAdd(kind, url, title) {
  if (isTauri()) return invoke("db_bookmarks_add", { kind, url, title });
  const db = loadLS();
  const existing = db.bookmarks.find((b) => b.kind === kind && b.url === url);
  if (existing) {
    existing.title = title;
    existing.ts = nowTs();
  } else {
    db.bookmarks.push({ id: db.nextId++, kind, url, title, ts: nowTs() });
  }
  saveLS(db);
}

export async function bookmarksDelete(id) {
  if (isTauri()) return invoke("db_bookmarks_delete", { id });
  const db = loadLS();
  db.bookmarks = db.bookmarks.filter((b) => b.id !== id);
  saveLS(db);
}

/* ---------------------------- downloads --------------------------- */

export async function downloadsList() {
  if (isTauri()) return invoke("db_downloads_list");
  return loadLS().downloads;
}

export async function downloadsClear() {
  if (isTauri()) return invoke("db_downloads_clear");
  const db = loadLS();
  db.downloads = [];
  saveLS(db);
}

/* --------------------------- browsing data ------------------------ */

export async function clearData(scope = "all") {
  if (isTauri()) return invoke("browser_clear_data", { scope });
  const db = loadLS();
  if (scope === "history" || scope === "all") db.history = [];
  saveLS(db);
}

/* ------------------------------ tabs ------------------------------ */

export async function webviewOpen(label, url, bounds) {
  if (!isTauri()) return;
  return invoke("tab_webview_open", { label, url, ...bounds });
}

export async function webviewBounds(label, bounds, visible) {
  if (!isTauri()) return;
  return invoke("tab_webview_bounds", { label, ...bounds, visible });
}

export async function webviewClose(label) {
  if (!isTauri()) return;
  return invoke("tab_webview_close", { label });
}

export async function webviewZoom(label, zoom) {
  if (!isTauri()) return;
  return invoke("tab_webview_zoom", { label, zoom });
}

export async function webviewUrl(label) {
  if (!isTauri()) return "";
  return invoke("tab_webview_url", { label });
}

export async function webviewAction(label, action, arg = null) {
  if (!isTauri()) return;
  return invoke("tab_webview_action", { label, action, arg });
}

/* ----------------------------- window ----------------------------- */

export function winMinimize() {
  if (isTauri()) invoke("win_minimize");
}
export function winToggleMaximize() {
  if (isTauri()) invoke("win_toggle_maximize");
}
export function winClose() {
  if (isTauri()) invoke("win_close");
}

export async function appInfo() {
  if (isTauri()) return invoke("app_info");
  return { name: "ArkBrowser", version: "0.4.0", tauri: "preview" };
}

/* ----------------------------- events ----------------------------- */

export async function onEvent(name, handler) {
  if (!isTauri()) return () => {};
  const api = window.__TAURI__ && window.__TAURI__.event;
  if (!api || !api.listen) return () => {};
  const un = await api.listen(name, (e) => handler(e.payload));
  return typeof un === "function" ? un : () => {};
}
