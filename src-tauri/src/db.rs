use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct DbState(pub Mutex<Connection>);

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HistoryItem {
    pub id: i64,
    pub url: String,
    pub title: String,
    pub ts: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BookmarkItem {
    pub id: i64,
    pub kind: String,
    pub url: String,
    pub title: String,
    pub ts: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DownloadItem {
    pub id: i64,
    pub url: String,
    pub path: String,
    pub state: String,
    pub total: i64,
    pub ts: i64,
}

pub fn now_ts() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn init_db(path: &Path) -> Result<Connection> {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;

        CREATE TABLE IF NOT EXISTS kv (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        ) WITHOUT ROWID;

        CREATE TABLE IF NOT EXISTS history (
            id INTEGER PRIMARY KEY,
            url TEXT NOT NULL,
            title TEXT NOT NULL,
            ts INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_history_ts ON history(ts DESC);

        CREATE TABLE IF NOT EXISTS bookmarks (
            id INTEGER PRIMARY KEY,
            kind TEXT NOT NULL,
            url TEXT NOT NULL,
            title TEXT NOT NULL,
            ts INTEGER NOT NULL,
            UNIQUE(kind, url)
        );

        CREATE TABLE IF NOT EXISTS downloads (
            id INTEGER PRIMARY KEY,
            url TEXT NOT NULL,
            path TEXT NOT NULL,
            state TEXT NOT NULL,
            total INTEGER NOT NULL,
            ts INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS favicons (
            host TEXT PRIMARY KEY,
            png BLOB NOT NULL
        ) WITHOUT ROWID;
        ",
    )?;
    seed_defaults(&conn)?;
    Ok(conn)
}

fn seed_defaults(conn: &Connection) -> Result<()> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM bookmarks", [], |r| r.get(0))?;
    if count == 0 {
        let ts = now_ts();
        let seeds = [
            ("speeddial", "https://github.com", "GitHub"),
            ("speeddial", "https://www.wikipedia.org", "Wikipedia"),
            ("speeddial", "https://duckduckgo.com", "DuckDuckGo"),
            ("speeddial", "https://developer.mozilla.org", "MDN Web Docs"),
            ("speeddial", "https://www.youtube.com", "YouTube"),
            ("speeddial", "https://www.reddit.com", "Reddit"),
            ("bar", "https://github.com", "GitHub"),
            ("bar", "https://news.ycombinator.com", "Hacker News"),
        ];
        for (kind, url, title) in seeds {
            conn.execute(
                "INSERT OR IGNORE INTO bookmarks(kind, url, title, ts) VALUES(?1, ?2, ?3, ?4)",
                params![kind, url, title, ts],
            )?;
        }
    }
    Ok(())
}
