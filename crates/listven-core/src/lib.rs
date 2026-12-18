mod backup;
pub mod sync;
use regex::Regex;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::OnceLock,
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error(transparent)]
    Db(#[from] rusqlite::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error("Conflict / Конфликт версий")]
    Conflict,
    #[error("Invalid data / Некорректные данные ({0})")]
    Invalid(&'static str),
}
pub type Result<T> = std::result::Result<T, Error>;
pub const DAY: i64 = 86400000;
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
pub fn count(p: &Value, k: &str, n: i64) -> i64 {
    p[k].as_i64().unwrap_or(n).clamp(1, 3650)
}
#[derive(Deserialize)]
pub struct Revision {
    pub id: Uuid,
    pub rev: Uuid,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub m: Value,
    pub doc: Value,
    pub body: String,
    pub base_rev: String,
    #[serde(default)]
    pub checkpoint: bool,
}
#[derive(Deserialize)]
struct Meta {
    id: Uuid,
    rev: Uuid,
    v: u32,
    title: String,
    tags: Vec<String>,
    files: String,
    updated: i64,
    deleted: i64,
}
fn meta(m: &Value, doc: &Value) -> Result<Meta> {
    let item: Meta = Meta::deserialize(m)?;
    if item.v != 1
        || item.updated < 0
        || item.deleted < 0
        || doc["type"] != "doc"
        || m["id"] != item.id.to_string()
        || m["rev"] != item.rev.to_string()
    {
        return Err(Error::Invalid("v1"));
    }
    Ok(item)
}
pub struct Store {
    db: Connection,
    root: PathBuf,
}
fn rows(c: &Connection, sql: &str, args: impl rusqlite::Params) -> Result<Vec<String>> {
    Ok(c.prepare_cached(sql)?
        .query_map(args, |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?)
}
fn set(c: &Connection, key: &str, v: &str) -> Result<()> {
    c.execute("INSERT OR REPLACE INTO settings VALUES(?1,?2)", [key, v])?;
    Ok(())
}
fn remove(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM search WHERE id=?1", [id])?;
    c.execute("DELETE FROM notes WHERE id=?1", [id])?;
    Ok(())
}
fn save(c: &Connection, d: &Draft) -> Result<()> {
    let m = meta(&d.m, &d.doc)?;
    let id = m.id.to_string();
    let rev = m.rev.to_string();
    let (old, mut stamp): (String, i64) = c
        .prepare_cached("SELECT rev,stamp FROM notes WHERE id=?1")?
        .query_row([&id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?
        .unwrap_or_default();
    if old == rev {
        return Ok(());
    }
    if old != d.base_rev {
        return Err(Error::Conflict);
    }
    let doc = d.doc.to_string();
    if !old.is_empty() && (now().saturating_sub(stamp) > 60000 || d.checkpoint) {
        c.prepare_cached("INSERT INTO history SELECT id,json_extract(meta,'$.updated'),doc,body FROM notes WHERE id=?1 AND doc<>?2")?.execute([&id,&doc])?;
        c.prepare_cached("DELETE FROM history WHERE rowid IN (SELECT rowid FROM history WHERE id=?1 ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET 100)")?.execute([&id])?;
        stamp = now();
    }
    c.prepare_cached("INSERT INTO notes VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,meta=excluded.meta,doc=excluded.doc,body=excluded.body,stamp=excluded.stamp")?.execute(params![id,rev,d.m.to_string(),doc,d.body,stamp])?;
    // FTS5 id is UNINDEXED. A new UUID has no previous row to remove.
    if !old.is_empty() {
        c.prepare_cached("DELETE FROM search WHERE id=?1")?
            .execute([&id])?;
    }
    c.prepare_cached("INSERT INTO search VALUES(?1,?2,?3,?4,?5)")?
        .execute(params![id, m.title, d.body, m.tags.join(" "), m.files])?;
    Ok(())
}
pub fn digest(data: &[u8]) -> String {
    use std::fmt::Write;
    Sha256::digest(data)
        .iter()
        .fold(String::with_capacity(64), |mut s, b| {
            let _ = write!(s, "{b:02X}");
            s
        })
}
impl Store {
    pub fn open(root: &Path) -> Result<Self> {
        std::fs::create_dir_all(root)?;
        let path = root.join("Listven.db");
        if path.exists() {
            backup::prepare(&path, root)?;
        }
        let db = Connection::open(path)?;
        db.execute_batch(include_str!("schema.sql"))?;
        let s = Self {
            db,
            root: root.into(),
        };
        if s.setting("device")? == "{}" {
            s.set("device", &Uuid::new_v4().to_string())?;
        }
        Ok(s)
    }
    pub fn setting(&self, key: &str) -> Result<String> {
        Ok(self
            .db
            .query_row("SELECT value FROM settings WHERE key=?1", [key], |r| {
                r.get(0)
            })
            .optional()?
            .unwrap_or_else(|| "{}".into()))
    }
    pub fn set(&self, key: &str, v: &str) -> Result<()> {
        set(&self.db, key, v)
    }
    pub fn prefs(&self) -> Result<Value> {
        Ok(serde_json::from_str(&self.setting("prefs")?)?)
    }
    pub fn init(&self) -> Result<Value> {
        let mut result = json!({"prefs":self.prefs()?, "folders":self.setting("folders")?, "root":self.root, "dir":self.folder()?,"last":self.last()?});
        result["notes"] = Value::Array(
            rows(&self.db, "SELECT meta FROM notes", [])?
                .into_iter()
                .map(Value::String)
                .collect(),
        );
        Ok(result)
    }
    pub fn quick_init(&self) -> Result<Value> {
        // Keep the first occurrence order used by tag completion in the editor.
        let mut stmt = self.db.prepare_cached(
            "SELECT j.value FROM notes AS n, json_each(n.meta,'$.tags') AS j ORDER BY n.rowid",
        )?;
        let mut seen = std::collections::HashSet::new();
        let mut tags = Vec::new();
        for row in stmt.query_map([], |row| row.get::<_, String>(0))? {
            let tag = row?;
            if !seen.contains(&tag) {
                seen.insert(tag.clone());
                tags.push(tag);
            }
        }
        Ok(json!({"prefs":self.prefs()?, "tags":tags}))
    }
    pub fn get(&self, id: Uuid) -> Result<Option<String>> {
        Ok(self
            .db
            .prepare_cached("SELECT doc FROM notes WHERE id=?1")?
            .query_row([id.to_string()], |r| r.get(0))
            .optional()?)
    }
    pub fn history(&self, id: Uuid) -> Result<Vec<String>> {
        rows(
            &self.db,
            "SELECT json_object('at',at,'doc',json(doc),'body',body) FROM history WHERE id=?1 ORDER BY at DESC,rowid DESC",
            [id.to_string()],
        )
    }
    pub fn save(&mut self, batch: &[Draft], folders: Option<&[Value]>) -> Result<()> {
        let tx = self
            .db
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        for j in batch {
            save(&tx, j)?;
        }
        if let Some(f) = folders {
            set(&tx, "folders", &serde_json::to_string(f)?)?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn purge(&mut self, batch: &[Revision]) -> Result<()> {
        let tx = self.db.transaction()?;
        for m in batch {
            let id = m.id.to_string();
            if !tx.prepare("SELECT 1 FROM notes WHERE id=?1 AND rev=?2 AND json_extract(meta,'$.deleted')>0")?.exists([&id,&m.rev.to_string()])?{return Err(Error::Conflict)}
            remove(&tx, &id)?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn search(&self, q: &str) -> Result<Vec<String>> {
        static RE: OnceLock<Regex> = OnceLock::new();
        let re = RE.get_or_init(|| Regex::new(r"[\p{L}\p{M}\p{N}]+").expect("constant pattern"));
        let terms = re
            .find_iter(q)
            .take(32)
            .map(|t| format!("\"{}\"*", t.as_str()))
            .collect::<Vec<_>>();
        if terms.is_empty() {
            return Ok(vec![]);
        }
        rows(
            &self.db,
            "SELECT id FROM search WHERE search MATCH ?1 ORDER BY bm25(search,0,8,1,5,3)",
            [terms.join(" ")],
        )
    }
    pub fn put(&self, data: &[u8]) -> Result<String> {
        let hash = digest(data);
        self.db.execute(
            "INSERT OR IGNORE INTO blobs VALUES(?1,?2,?3)",
            params![hash, data, now()],
        )?;
        Ok(hash)
    }
    pub fn blob(&self, hash: &str) -> Result<Vec<u8>> {
        if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Error::Invalid("SHA256"));
        }
        Ok(self
            .db
            .query_row("SELECT data FROM blobs WHERE hash=?1", [hash], |r| r.get(0))?)
    }
    pub fn clean(&mut self) -> Result<Vec<String>> {
        let days = count(&self.prefs()?, "days", 30);
        let tx = self.db.transaction()?;
        let expired = rows(
            &tx,
            "SELECT id FROM notes WHERE json_extract(meta,'$.deleted') BETWEEN 1 AND ?1",
            [now() - 30 * DAY],
        )?;
        for id in &expired {
            remove(&tx, id)?;
        }
        tx.execute("DELETE FROM history WHERE at<?1", [now() - days * DAY])?;
        tx.execute("DELETE FROM blobs WHERE at<?1 AND NOT EXISTS(SELECT 1 FROM notes WHERE instr(doc,hash)) AND NOT EXISTS(SELECT 1 FROM history WHERE instr(doc,hash))",[now()-DAY])?;
        tx.commit()?;
        Ok(expired)
    }
}
