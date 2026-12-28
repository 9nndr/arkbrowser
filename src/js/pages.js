import {
  historyList,
  historyDelete,
  historyClear,
  bookmarksList,
  bookmarksAdd,
  bookmarksDelete,
  downloadsList,
  downloadsClear,
  kvGet,
  kvSet,
  clearData,
  appInfo,
} from "./store.js";
import { t, getLang, locale } from "./i18n.js";
import { escapeHtml, hostLetter, hostOf, formatTime, groupByDay, toast, debounce } from "./ui.js";

/* ============================== history ============================== */

export async function renderHistoryPage(container, navigate) {
  container.innerHTML = `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>${escapeHtml(t("history"))}</h1>
          <div class="sub" id="hist-sub"></div>
        </div>
        <button id="history-clear" class="btn btn-danger">${escapeHtml(t("clearAll"))}</button>
      </div>
      <input id="history-q" class="page-search" placeholder="${escapeHtml(t("search"))}" autocomplete="off" />
      <div id="history-list"></div>
    </div>
  `;

  const listEl = container.querySelector("#history-list");
  const subEl = container.querySelector("#hist-sub");

  const draw = async (q = "") => {
    const items = await historyList(q, 500);
    subEl.textContent = `${items.length} · ${t("statsHistory")}`;
    if (!items.length) {
      listEl.innerHTML = `<div class="empty-state">${escapeHtml(t("emptyHistory"))}</div>`;
      return;
    }
    const groups = groupByDay(items, locale());
    listEl.innerHTML = groups
      .map((g) => {
        const head =
          g.key === "__today__"
            ? new Date().toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })
            : g.key === "__yesterday__"
            ? new Date(Date.now() - 86400000).toLocaleDateString(locale(), {
                weekday: "long",
                day: "numeric",
                month: "long",
              })
            : g.key;
        return `
          <div class="day-head">${escapeHtml(head)}</div>
          <div class="card-list">
            ${g.items
              .map(
                (item) => `
              <div class="list-row">
                <span class="row-ico">${escapeHtml(hostLetter(item.url))}</span>
                <div class="list-row-main" data-url="${escapeHtml(item.url)}">
                  <div class="list-row-title">${escapeHtml(item.title || hostOf(item.url))}</div>
                  <div class="list-row-sub">${escapeHtml(item.url)} · ${escapeHtml(formatTime(item.ts, locale()))}</div>
                </div>
                <button class="icon-btn" data-del="${item.id}" title="${escapeHtml(t("delete"))}">✕</button>
              </div>`
              )
              .join("")}
          </div>`;
      })
      .join("");

    listEl.querySelectorAll(".list-row-main").forEach((el) =>
      el.addEventListener("click", () => navigate(el.dataset.url))
    );
    listEl.querySelectorAll("[data-del]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        await historyDelete(Number(btn.dataset.del));
        draw(container.querySelector("#history-q").value);
      })
    );
  };

  container.querySelector("#history-q").addEventListener("input", debounce((e) => draw(e.target.value)));
  container.querySelector("#history-clear").addEventListener("click", async () => {
    await historyClear();
    toast(t("cleared"));
    draw();
  });

  await draw();
}

/* ============================= bookmarks ============================ */

export async function renderBookmarksPage(container, navigate, onChanged) {
  container.innerHTML = `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>${escapeHtml(t("bookmarks"))}</h1>
          <div class="sub" id="bm-sub"></div>
        </div>
      </div>

      <form id="bm-add-form" class="setting-card col" style="margin-bottom:18px">
        <div class="setting-label">${escapeHtml(t("addBookmarkTitle"))}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="bm-title" class="page-search" style="margin:0;flex:1 1 200px" placeholder="${escapeHtml(t("titlePlaceholder"))}" />
          <input id="bm-url" class="page-search" style="margin:0;flex:2 1 260px" placeholder="${escapeHtml(t("urlPlaceholder"))}" />
          <select id="bm-kind" style="height:38px">
            <option value="bar">${escapeHtml(t("kindBar"))}</option>
            <option value="speeddial">${escapeHtml(t("kindSpeedDial"))}</option>
            <option value="bookmark">${escapeHtml(t("kindBookmark"))}</option>
          </select>
          <button class="btn btn-primary" type="submit" style="height:38px">${escapeHtml(t("addBookmark"))}</button>
        </div>
      </form>

      <div id="bm-list"></div>
    </div>
  `;

  const listEl = container.querySelector("#bm-list");
  const subEl = container.querySelector("#bm-sub");

  const draw = async () => {
    const items = await bookmarksList();
    subEl.textContent = `${items.length} · ${t("statsBookmarks")}`;
    if (!items.length) {
      listEl.innerHTML = `<div class="empty-state">${escapeHtml(t("emptyBookmarks"))}</div>`;
      return;
    }
    const order = ["bar", "speeddial", "bookmark"];
    const labels = { bar: t("kindBar"), speeddial: t("kindSpeedDial"), bookmark: t("kindBookmark") };
    const kinds = [...new Set(items.map((i) => i.kind))].sort(
      (a, b) => order.indexOf(a) - order.indexOf(b)
    );
    listEl.innerHTML = kinds
      .map(
        (kind) => `
        <div class="day-head">${escapeHtml(labels[kind] || kind)}</div>
        <div class="card-list">
          ${items
            .filter((i) => i.kind === kind)
            .map(
              (item) => `
            <div class="list-row">
              <span class="row-ico">${escapeHtml(hostLetter(item.url))}</span>
              <div class="list-row-main" data-url="${escapeHtml(item.url)}">
                <div class="list-row-title">${escapeHtml(item.title || hostOf(item.url))}</div>
                <div class="list-row-sub">${escapeHtml(item.url)}</div>
              </div>
              <button class="icon-btn" data-del="${item.id}" title="${escapeHtml(t("delete"))}">✕</button>
            </div>`
            )
            .join("")}
        </div>`
      )
      .join("");

    listEl.querySelectorAll(".list-row-main").forEach((el) =>
      el.addEventListener("click", () => navigate(el.dataset.url))
    );
    listEl.querySelectorAll("[data-del]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        await bookmarksDelete(Number(btn.dataset.del));
        onChanged?.();
        draw();
      })
    );
  };

  container.querySelector("#bm-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    let url = container.querySelector("#bm-url").value.trim();
    const title = container.querySelector("#bm-title").value.trim();
    const kind = container.querySelector("#bm-kind").value;
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    await bookmarksAdd(kind, url, title || hostOf(url));
    e.target.reset();
    onChanged?.();
    toast(t("saved"));
    draw();
  });

  await draw();
}

/* ============================= downloads ============================ */

export async function renderDownloadsPage(container) {
  const items = await downloadsList();
  container.innerHTML = `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>${escapeHtml(t("downloads"))}</h1>
          <div class="sub">${items.length}</div>
        </div>
        <button id="dl-clear" class="btn btn-danger">${escapeHtml(t("clearAll"))}</button>
      </div>
      ${
        items.length
          ? `<div class="card-list">${items
              .map((d) => {
                const name = (d.path || "").split(/[\\/]/).pop() || d.url;
                return `
            <div class="list-row">
              <span class="row-ico">⤓</span>
              <div class="list-row-main">
                <div class="list-row-title">${escapeHtml(name)}</div>
                <div class="list-row-sub">${escapeHtml(d.path || d.url)}</div>
              </div>
              <span class="chip ${escapeHtml(d.state)}">${escapeHtml(d.state)}</span>
            </div>`;
              })
              .join("")}</div>`
          : `<div class="empty-state">${escapeHtml(t("emptyDownloads"))}</div>`
      }
    </div>
  `;
  container.querySelector("#dl-clear")?.addEventListener("click", async () => {
    await downloadsClear();
    renderDownloadsPage(container);
  });
}

/* ============================== privacy ============================= */

export async function renderPrivacyPage(container) {
  container.innerHTML = `
    <div class="page">
      <div class="page-header"><h1>${escapeHtml(t("privacy"))}</h1></div>
      <p class="setting-hint" style="margin:0 0 16px">${escapeHtml(t("privacyIntro"))}</p>
      <div class="settings-grid">
        <div class="setting-card">
          <div>
            <div class="setting-label">${escapeHtml(t("clearSiteData"))}</div>
            <div class="setting-hint">${escapeHtml(t("clearDataHint"))}</div>
          </div>
          <button class="btn btn-danger" data-priv="site">${escapeHtml(t("clearSiteData"))}</button>
        </div>
        <div class="setting-card">
          <div>
            <div class="setting-label">${escapeHtml(t("clearHistory"))}</div>
            <div class="setting-hint">${escapeHtml(t("history"))}</div>
          </div>
          <button class="btn btn-danger" data-priv="history">${escapeHtml(t("clearHistory"))}</button>
        </div>
        <div class="setting-card">
          <div>
            <div class="setting-label">${escapeHtml(t("clearAllData"))}</div>
            <div class="setting-hint">${escapeHtml(t("clearDataHint"))}</div>
          </div>
          <button class="btn btn-danger" data-priv="all">${escapeHtml(t("clearAll"))}</button>
        </div>
      </div>
    </div>
  `;
  container.querySelectorAll("[data-priv]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      await clearData(btn.dataset.priv);
      toast(t("cleared"));
    })
  );
}

/* ============================= settings ============================= */

export async function renderSettingsPage(container, onSettingChanged) {
  const [theme, accent, layout, lang, engine, restore, bar, info] = await Promise.all([
    kvGet("theme", "dark"),
    kvGet("accent", "#6366f1"),
    kvGet("layout", "horizontal"),
    kvGet("lang", getLang()),
    kvGet("searchEngine", "duckduckgo"),
    kvGet("restoreSession", "true"),
    kvGet("bookmarksBar", "true"),
    appInfo(),
  ]);

  const select = (id, options, current) => `
    <select id="${id}">
      ${options
        .map(
          ([value, label]) =>
            `<option value="${escapeHtml(value)}" ${value === current ? "selected" : ""}>${escapeHtml(label)}</option>`
        )
        .join("")}
    </select>`;

  container.innerHTML = `
    <div class="page">
      <div class="page-header"><h1>${escapeHtml(t("settings"))}</h1></div>

      <div class="day-head">${escapeHtml(t("appearance"))}</div>
      <div class="settings-grid">
        <div class="setting-card">
          <span class="setting-label">${escapeHtml(t("theme"))}</span>
          ${select("set-theme", [["dark", t("dark")], ["light", t("light")]], theme)}
        </div>
        <div class="setting-card">
          <span class="setting-label">${escapeHtml(t("accent"))}</span>
          <input id="set-accent" type="color" value="${escapeHtml(accent)}" />
        </div>
        <div class="setting-card">
          <span class="setting-label">${escapeHtml(t("layout"))}</span>
          ${select("set-layout", [["horizontal", t("horizontal")], ["vertical", t("vertical")]], layout)}
        </div>
        <div class="setting-card">
          <span class="setting-label">${escapeHtml(t("language"))}</span>
          ${select(
            "set-lang",
            [
              ["ar", "العربية"],
              ["en", "English"],
              ["de", "Deutsch"],
              ["es", "Español"],
              ["fr", "Français"],
              ["ru", "Русский"],
              ["uk", "Українська"],
            ],
            lang
          )}
        </div>
      </div>

      <div class="day-head">${escapeHtml(t("behavior"))}</div>
      <div class="settings-grid">
        <div class="setting-card">
          <span class="setting-label">${escapeHtml(t("searchEngine"))}</span>
          ${select(
            "set-engine",
            [
              ["duckduckgo", "DuckDuckGo"],
              ["google", "Google"],
              ["brave", "Brave Search"],
              ["bing", "Bing"],
            ],
            engine
          )}
        </div>
        <div class="setting-card">
          <div>
            <div class="setting-label">${escapeHtml(t("restoreSession"))}</div>
          </div>
          <button id="set-restore" class="switch ${restore === "true" ? "on" : ""}"></button>
        </div>
        <div class="setting-card">
          <div>
            <div class="setting-label">${escapeHtml(t("bookmarks"))}</div>
            <div class="setting-hint">${escapeHtml(t("kindBar"))}</div>
          </div>
          <button id="set-bar" class="switch ${bar === "true" ? "on" : ""}"></button>
        </div>
      </div>

      <div class="day-head">${escapeHtml(t("about"))}</div>
      <div class="about-box">
        <img src="assets/icon.svg" alt="" />
        <div>
          <div class="setting-label">${escapeHtml(t("appName"))} ${escapeHtml(info.version || "")}</div>
          <div class="setting-hint">${escapeHtml(t("appDesc"))}</div>
          <div class="setting-hint">WebView2 · SQLite · Tauri ${escapeHtml(info.tauri || "")}</div>
        </div>
      </div>
    </div>
  `;

  const bindSelect = (id, key) => {
    container.querySelector(id)?.addEventListener("change", async (e) => {
      await kvSet(key, e.target.value);
      await onSettingChanged?.();
      if (key === "lang") await renderSettingsPage(container, onSettingChanged);
      toast(t("saved"));
    });
  };
  bindSelect("#set-theme", "theme");
  bindSelect("#set-layout", "layout");
  bindSelect("#set-lang", "lang");
  bindSelect("#set-engine", "searchEngine");

  container.querySelector("#set-accent")?.addEventListener("change", async (e) => {
    await kvSet("accent", e.target.value);
    await onSettingChanged?.();
  });

  container.querySelector("#set-restore")?.addEventListener("click", async (e) => {
    const next = !e.currentTarget.classList.contains("on");
    e.currentTarget.classList.toggle("on", next);
    await kvSet("restoreSession", next ? "true" : "false");
  });

  container.querySelector("#set-bar")?.addEventListener("click", async (e) => {
    const next = !e.currentTarget.classList.contains("on");
    e.currentTarget.classList.toggle("on", next);
    await kvSet("bookmarksBar", next ? "true" : "false");
    await onSettingChanged?.();
  });
}
