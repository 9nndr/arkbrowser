#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod db;

use commands::{percent_decode, TitleMsg};
use db::{init_db, DbState};
use std::sync::Mutex;
use tauri::{http::Response, Emitter, Manager};

// 1x1 transparent GIF used as the title-beacon response.
const PIXEL: [u8; 43] = [
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00,
    0xff, 0xff, 0xff, 0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
];

fn main() {
    tauri::Builder::default()
        // Page-title beacon: <img src="http://arktitle.localhost/<label>/<title>?u=<url>">
        // A page cannot report its own title to the shell without IPC access, so the
        // injected script fires this request and we forward it to the main webview.
        .register_uri_scheme_protocol("arktitle", |ctx, request| {
            let uri = request.uri();
            let path = uri.path().trim_start_matches('/').to_string();
            let query = uri.query().unwrap_or("");
            let (raw_label, raw_title) = path.split_once('/').unwrap_or((path.as_str(), ""));
            let label = percent_decode(raw_label);
            let title = percent_decode(raw_title);
            let url = query
                .split('&')
                .find_map(|pair| pair.strip_prefix("u="))
                .map(percent_decode)
                .unwrap_or_default();
            if !label.is_empty() {
                let _ = ctx.app_handle().emit_to(
                    "main",
                    "ark://tab-title",
                    TitleMsg {
                        label,
                        title,
                        url,
                    },
                );
            }
            Response::builder()
                .header("Content-Type", "image/gif")
                .header("Access-Control-Allow-Origin", "*")
                .header("Cache-Control", "no-store")
                .body(PIXEL.to_vec())
                .unwrap()
        })
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("."));
            let db_path = data_dir.join("arkbrowser.sqlite3");
            let conn = init_db(&db_path).expect("failed to initialize the local database");
            app.manage(DbState(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::db_kv_get,
            commands::db_kv_set,
            commands::db_history_list,
            commands::db_history_add,
            commands::db_history_delete,
            commands::db_history_clear,
            commands::db_bookmarks_list,
            commands::db_bookmarks_add,
            commands::db_bookmarks_delete,
            commands::db_downloads_list,
            commands::db_downloads_clear,
            commands::tab_webview_open,
            commands::tab_webview_bounds,
            commands::tab_webview_close,
            commands::tab_webview_zoom,
            commands::tab_webview_url,
            commands::tab_webview_action,
            commands::win_minimize,
            commands::win_toggle_maximize,
            commands::win_close,
            commands::win_is_maximized,
            commands::app_info,
            commands::browser_clear_data,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ArkBrowser");
}
