export function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

export function toast(message) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2400);
}

export function hostOf(url = "") {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (_) {
    return "";
  }
}

export function hostLetter(url = "") {
  const host = hostOf(url);
  return (host[0] || "A").toUpperCase();
}

export function formatTime(ts, locale) {
  if (!ts) return "";
  try {
    return new Date(ts * 1000).toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (_) {
    return "";
  }
}

export function formatDay(ts, locale) {
  const d = new Date(ts * 1000);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  const same = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (same(d, today)) return "__today__";
  if (same(d, yest)) return "__yesterday__";
  try {
    return d.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
  } catch (_) {
    return d.toDateString();
  }
}

export function groupByDay(items, locale) {
  const groups = [];
  let current = null;
  for (const item of items) {
    const key = formatDay(item.ts, locale);
    if (!current || current.key !== key) {
      current = { key, items: [] };
      groups.push(current);
    }
    current.items.push(item);
  }
  return groups;
}

export function debounce(fn, ms = 140) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
