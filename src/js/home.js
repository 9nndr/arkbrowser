import { bookmarksList, bookmarksDelete, historyList, downloadsList } from "./store.js";
import { t, locale } from "./i18n.js";
import { escapeHtml, hostLetter, hostOf } from "./ui.js";

let clockTimer = null;

function stopClock() {
  if (clockTimer) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
}

export async function renderHome(container, navigate) {
  stopClock();
  const [speedDial, history, marks, downloads] = await Promise.all([
    bookmarksList("speeddial"),
    historyList("", 500),
    bookmarksList(),
    downloadsList(),
  ]);

  const now = new Date();
  const loc = locale();
  const timeStr = now.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
  const dateStr = now.toLocaleDateString(loc, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  container.innerHTML = `
    <div class="home">
      <div class="home-inner">
        <div id="home-clock" class="home-clock">${escapeHtml(timeStr)}</div>
        <div class="home-date">${escapeHtml(dateStr)}</div>

        <form id="home-search-form" class="home-search">
          <input id="home-search-input" type="text" autocomplete="off"
                 placeholder="${escapeHtml(t("searchPlaceholder"))}" />
          <button class="btn btn-primary" type="submit">${escapeHtml(t("search"))}</button>
        </form>

        ${
          speedDial.length
            ? `<div class="speed-grid">${speedDial
                .map(
                  (item) => `
              <button class="speed-card" data-url="${escapeHtml(item.url)}" title="${escapeHtml(item.url)}">
                <span class="speed-icon">${escapeHtml(hostLetter(item.url))}</span>
                <span class="speed-name">${escapeHtml(item.title || hostOf(item.url))}</span>
                <span class="speed-del" data-del="${item.id}" title="${escapeHtml(t("delete"))}">✕</span>
              </button>`
                )
                .join("")}</div>`
            : `<div class="empty-state">${escapeHtml(t("speedDialEmpty"))}</div>`
        }

        <div class="home-quick">
          <button class="btn btn-ghost" data-go="ark://history">🕘 ${escapeHtml(t("statsHistory"))} · ${history.length}</button>
          <button class="btn btn-ghost" data-go="ark://bookmarks">★ ${escapeHtml(t("statsBookmarks"))} · ${marks.length}</button>
          <button class="btn btn-ghost" data-go="ark://downloads">⤓ ${escapeHtml(t("statsDownloads"))} · ${downloads.length}</button>
          <button class="btn btn-ghost" data-go="ark://settings">⚙ ${escapeHtml(t("settings"))}</button>
        </div>
      </div>
    </div>
  `;

  clockTimer = setInterval(() => {
    const el = document.getElementById("home-clock");
    if (!el) return stopClock();
    el.textContent = new Date().toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
  }, 10000);

  container.querySelector("#home-search-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = container.querySelector("#home-search-input")?.value.trim();
    if (val) navigate(val);
  });

  container.querySelectorAll(".speed-card").forEach((card) => {
    card.addEventListener("click", async (e) => {
      const del = e.target.closest("[data-del]");
      if (del) {
        e.stopPropagation();
        await bookmarksDelete(Number(del.dataset.del));
        renderHome(container, navigate);
        return;
      }
      navigate(card.dataset.url);
    });
  });

  container.querySelectorAll("[data-go]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.go));
  });
}

export function leaveHome() {
  stopClock();
}
