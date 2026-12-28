use crate::db::{now_ts, BookmarkItem, DbState, DownloadItem, HistoryItem};
use rusqlite::params;
use serde::Serialize;
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewBuilder, WebviewUrl,
};
use url::Url;

#[derive(Clone, Serialize)]
pub struct PageLoadMsg {
    pub label: String,
    pub url: String,
}

#[derive(Clone, Serialize)]
pub struct TitleMsg {
    pub label: String,
    pub title: String,
    pub url: String,
}

#[derive(Clone, Serialize)]
pub struct NavMsg {
    pub label: String,
    pub url: String,
}

#[derive(Clone, Serialize)]
pub struct NewWindowMsg {
    pub url: String,
}

#[derive(Clone, Serialize)]
pub struct DownloadMsg {
    pub url: String,
    pub path: String,
    pub state: String,
}

/// Minimal percent-decoder so we do not need an extra crate for the title beacon.
pub fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/* ------------------------------- database ------------------------------- */

#[tauri::command]
pub fn db_kv_get(state: State<'_, DbState>, key: String) -> Result<Option<String>, String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT value FROM kv WHERE key = ?1")
        .map_err(|e| e.to_string())?;
    let mut rows = stmt.query(params![key]).map_err(|e| e.to_string())?;
    if let Some(row) = rows.next().map_err(|e| e.to_string())? {
        Ok(Some(row.get(0).map_err(|e| e.to_string())?))
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub fn db_kv_set(state: State<'_, DbState>, key: String, value: String) -> Result<(), String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO kv(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn db_history_list(
    state: State<'_, DbState>,
    query: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<HistoryItem>, String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    let lim = limit.unwrap_or(300).clamp(1, 2000);
    let pattern = format!("%{}%", query.unwrap_or_default());
    let mut stmt = conn
        .prepare("SELECT id, url, title, ts FROM history WHERE url LIKE ?1 OR title LIKE ?1 ORDER BY ts DESC LIMIT ?2")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![pattern, lim], |r| {
            Ok(HistoryItem {
                id: r.get(0)?,
                url: r.get(1)?,
                title: r.get(2)?,
                ts: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[tauri::command]
pub fn db_history_add(state: State<'_, DbState>, url: String, title: String) -> Result<(), String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO history(url, title, ts) VALUES(?1, ?2, ?3)",
        params![url, title, now_ts()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn db_history_delete(state: State<'_, DbState>, id: i64) -> Result<(), String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM history WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn db_history_clear(state: State<'_, DbState>) -> Result<(), String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM history", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn db_bookmarks_list(
    state: State<'_, DbState>,
    kind: Option<String>,
) -> Result<Vec<BookmarkItem>, String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<BookmarkItem> {
        Ok(BookmarkItem {
            id: r.get(0)?,
            kind: r.get(1)?,
            url: r.get(2)?,
            title: r.get(3)?,
            ts: r.get(4)?,
        })
    };
    let items: Vec<BookmarkItem> = match kind {
        Some(k) => {
            let mut stmt = conn
                .prepare("SELECT id, kind, url, title, ts FROM bookmarks WHERE kind = ?1 ORDER BY id ASC")
                .map_err(|e| e.to_string())?;
            let rows = stmt.query_map(params![k], map_row).map_err(|e| e.to_string())?;
            rows.filter_map(|r| r.ok()).collect()
        }
        None => {
            let mut stmt = conn
                .prepare("SELECT id, kind, url, title, ts FROM bookmarks ORDER BY kind ASC, id ASC")
                .map_err(|e| e.to_string())?;
            let rows = stmt.query_map([], map_row).map_err(|e| e.to_string())?;
            rows.filter_map(|r| r.ok()).collect()
        }
    };
    Ok(items)
}

#[tauri::command]
pub fn db_bookmarks_add(
    state: State<'_, DbState>,
    kind: String,
    url: String,
    title: String,
) -> Result<(), String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO bookmarks(kind, url, title, ts) VALUES(?1, ?2, ?3, ?4)
         ON CONFLICT(kind, url) DO UPDATE SET title = excluded.title, ts = excluded.ts",
        params![kind, url, title, now_ts()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn db_bookmarks_delete(state: State<'_, DbState>, id: i64) -> Result<(), String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM bookmarks WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn db_downloads_list(state: State<'_, DbState>) -> Result<Vec<DownloadItem>, String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT id, url, path, state, total, ts FROM downloads ORDER BY ts DESC LIMIT 300")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(DownloadItem {
                id: r.get(0)?,
                url: r.get(1)?,
                path: r.get(2)?,
                state: r.get(3)?,
                total: r.get(4)?,
                ts: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[tauri::command]
pub fn db_downloads_clear(state: State<'_, DbState>) -> Result<(), String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM downloads", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/* -------------------------------- tabs ---------------------------------- */

fn init_script(label: &str) -> String {
    let safe = label.replace('\\', "").replace('\'', "");
    format!(
        r#"(function(){{
  var L = '{safe}';
  var last = '';
  function beacon(){{
    try {{
      var t = (document.title || '').slice(0, 300);
      var u = location.href;
      if (t === last) return;
      last = t;
      var img = new Image();
      img.src = 'http://arktitle.localhost/' + encodeURIComponent(L) + '/' + encodeURIComponent(t) + '?u=' + encodeURIComponent(u);
    }} catch (e) {{}}
  }}
  if (document.readyState === 'complete') beacon();
  window.addEventListener('load', beacon);
  window.addEventListener('hashchange', beacon);
  window.addEventListener('popstate', beacon);
  var iv = setInterval(beacon, 1200);
  setTimeout(function(){{ clearInterval(iv); }}, 120000);
}})();"#,
        safe = safe
    )
}

#[tauri::command]
pub fn tab_webview_open(
    app: AppHandle,
    label: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|e| e.to_string())?;
    if let Some(wv) = app.get_webview(&label) {
        let _ = wv.navigate(parsed);
        let _ = wv.set_position(LogicalPosition::new(x, y));
        let _ = wv.set_size(LogicalSize::new(width.max(1.0), height.max(1.0)));
        let _ = wv.show();
        return Ok(());
    }
    let window = app
        .get_window("main")
        .ok_or_else(|| "main window not found".to_string())?;

    let load_label = label.clone();
    let load_app = app.clone();
    let nav_label = label.clone();
    let nav_app = app.clone();
    let new_app = app.clone();
    let dl_app = app.clone();

    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(parsed))
        .initialization_script(init_script(&label))
        .on_page_load(move |_wv, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                let _ = load_app.emit_to(
                    "main",
                    "ark://page-load",
                    PageLoadMsg {
                        label: load_label.clone(),
                        url: payload.url().to_string(),
                    },
                );
            }
        })
        .on_navigation(move |url| {
            let _ = nav_app.emit_to(
                "main",
                "ark://tab-nav",
                NavMsg {
                    label: nav_label.clone(),
                    url: url.to_string(),
                },
            );
            true
        })
        .on_new_window(move |url, _features| {
            let _ = new_app.emit_to(
                "main",
                "ark://new-window",
                NewWindowMsg {
                    url: url.to_string(),
                },
            );
            NewWindowResponse::Deny
        })
        .on_download(move |wv, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let path = destination.to_string_lossy().to_string();
                    if let Some(db) = wv.try_state::<DbState>() {
                        if let Ok(conn) = db.0.lock() {
                            let _ = conn.execute(
                                "INSERT INTO downloads(url, path, state, total, ts) VALUES(?1, ?2, ?3, 0, ?4)",
                                params![url.to_string(), path, "downloading", now_ts()],
                            );
                        }
                    }
                    let _ = dl_app.emit_to(
                        "main",
                        "ark://downloads",
                        DownloadMsg {
                            url: url.to_string(),
                            path,
                            state: "downloading".to_string(),
                        },
                    );
                }
                DownloadEvent::Finished { url, path, success } => {
                    let path = path.map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
                    let state = if success { "done" } else { "failed" };
                    if let Some(db) = wv.try_state::<DbState>() {
                        if let Ok(conn) = db.0.lock() {
                            let _ = conn.execute(
                                "UPDATE downloads SET state = ?1, path = CASE WHEN ?2 = '' THEN path ELSE ?2 END
                                 WHERE id = (SELECT MAX(id) FROM downloads WHERE url = ?3)",
                                params![state, path, url.to_string()],
                            );
                        }
                    }
                    let _ = dl_app.emit_to(
                        "main",
                        "ark://downloads",
                        DownloadMsg {
                            url: url.to_string(),
                            path,
                            state: state.to_string(),
                        },
                    );
                }
                _ => {}
            }
            true
        });

    window
        .add_child(
            builder,
            LogicalPosition::new(x, y),
            LogicalSize::new(width.max(1.0), height.max(1.0)),
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn tab_webview_bounds(
    app: AppHandle,
    label: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<(), String> {
    if let Some(wv) = app.get_webview(&label) {
        let _ = wv.set_position(LogicalPosition::new(x, y));
        let _ = wv.set_size(LogicalSize::new(width.max(1.0), height.max(1.0)));
        if visible {
            let _ = wv.show();
        } else {
            let _ = wv.hide();
        }
    }
    Ok(())
}

#[tauri::command]
pub fn tab_webview_close(app: AppHandle, label: String) -> Result<(), String> {
    if let Some(wv) = app.get_webview(&label) {
        let _ = wv.close();
    }
    Ok(())
}

#[tauri::command]
pub fn tab_webview_zoom(app: AppHandle, label: String, zoom: f64) -> Result<(), String> {
    if let Some(wv) = app.get_webview(&label) {
        wv.set_zoom(zoom.clamp(0.25, 3.0))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn tab_webview_url(app: AppHandle, label: String) -> Result<String, String> {
    if let Some(wv) = app.get_webview(&label) {
        return Ok(wv.url().map(|u| u.to_string()).unwrap_or_default());
    }
    Ok(String::new())
}

#[tauri::command]
pub fn tab_webview_action(
    app: AppHandle,
    label: String,
    action: String,
    arg: Option<String>,
) -> Result<(), String> {
    let wv = app
        .get_webview(&label)
        .ok_or_else(|| "webview not found".to_string())?;
    let text = arg.unwrap_or_default();
    let js = match action.as_str() {
        "back" => "history.back()".to_string(),
        "forward" => "history.forward()".to_string(),
        "reload" => "location.reload()".to_string(),
        "stop" => "window.stop()".to_string(),
        "find" => format!(
            "window.find({}, false, false, true)",
            serde_json::to_string(&text).unwrap_or_else(|_| "\"\"".to_string())
        ),
        "eval" => text,
        other => return Err(format!("unknown action: {}", other)),
    };
    wv.eval(&js).map_err(|e| e.to_string())
}

/* ------------------------------- window --------------------------------- */

#[tauri::command]
pub fn win_minimize(app: AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.minimize();
    }
}

#[tauri::command]
pub fn win_toggle_maximize(app: AppHandle) {
    if let Some(w) = app.get_window("main") {
        let maximized = w.is_maximized().unwrap_or(false);
        let _ = if maximized { w.unmaximize() } else { w.maximize() };
    }
}

#[tauri::command]
pub fn win_close(app: AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.close();
    }
}

#[tauri::command]
pub fn win_is_maximized(app: AppHandle) -> bool {
    app.get_window("main")
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> serde_json::Value {
    let pkg = app.package_info();
    serde_json::json!({
        "name": "ArkBrowser",
        "version": pkg.version.to_string(),
        "tauri": tauri::VERSION,
    })
}

#[tauri::command]
pub fn browser_clear_data(app: AppHandle, state: State<'_, DbState>, scope: String) -> Result<(), String> {
    if scope == "site" || scope == "all" {
        if let Some(wv) = app.get_webview("main") {
            let _ = wv.clear_all_browsing_data();
        }
    }
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    if scope == "history" || scope == "all" {
        conn.execute("DELETE FROM history", [])
            .map_err(|e| e.to_string())?;
    }
    if scope == "favicons" || scope == "all" || scope == "site" {
        conn.execute("DELETE FROM favicons", [])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
