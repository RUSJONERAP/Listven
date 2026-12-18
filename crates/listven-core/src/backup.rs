use super::*;
use rusqlite::{
    OpenFlags,
    backup::{Backup, StepResult},
};
use std::fs;
fn read(path: &Path) -> Result<Connection> {
    let c = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    c.execute_batch("PRAGMA trusted_schema=OFF")?;
    if c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? != 1 {
        return Err(Error::Invalid("user_version"));
    }
    Ok(c)
}
fn copy(from: &Connection, to: &mut Connection) -> Result<()> {
    if !matches!(Backup::new(from, to)?.step(-1)?, StepResult::Done) {
        return Err(Error::Invalid("database busy"));
    }
    Ok(())
}
fn validate(c: &Connection) -> Result<()> {
    c.execute_batch("PRAGMA trusted_schema=OFF")?;
    let reference = Connection::open_in_memory()?;
    reference.execute_batch(include_str!("schema.sql"))?;
    let schema = "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY name";
    if rows(c, schema, [])? != rows(&reference, schema, [])?
        || c.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))? != "ok"
        || c.prepare("PRAGMA foreign_key_check")?.exists([])?
    {
        return Err(Error::Invalid("schema / integrity"));
    }
    let mut stmt = c.prepare("SELECT id,rev,meta,doc FROM notes")?;
    let mut cursor = stmt.query([])?;
    while let Some(row) = cursor.next()? {
        let m = meta(
            &serde_json::from_str(&row.get::<_, String>(2)?)?,
            &serde_json::from_str(&row.get::<_, String>(3)?)?,
        )?;
        if m.id.to_string() != row.get::<_, String>(0)?
            || m.rev.to_string() != row.get::<_, String>(1)?
        {
            return Err(Error::Invalid("revision"));
        }
    }
    let mut stmt = c.prepare("SELECT hash,data FROM blobs")?;
    let mut cursor = stmt.query([])?;
    while let Some(row) = cursor.next()? {
        if row.get::<_, String>(0)? != digest(&row.get::<_, Vec<u8>>(1)?) {
            return Err(Error::Invalid("SHA256"));
        }
    }
    let invalid_history = "SELECT 1 FROM history WHERE NOT json_valid(doc)
        OR json_extract(doc,'$.type') IS NOT 'doc' OR typeof(body)<>'text'";
    if c.prepare(invalid_history)?.exists([])? {
        return Err(Error::Invalid("history"));
    }
    if c.prepare("SELECT 1 WHERE (SELECT count(*) FROM notes) <> (SELECT count(*) FROM search)")?
        .exists([])?
    {
        return Err(Error::Invalid("FTS count"));
    }
    for raw in rows(c, "SELECT value FROM settings WHERE key='folders'", [])? {
        let v: Value = serde_json::from_str(&raw)?;
        if v != json!({}) && !v.is_array() {
            return Err(Error::Invalid("folders"));
        }
    }
    c.execute("INSERT INTO search(search) VALUES('integrity-check')", [])?;
    Ok(())
}
fn snapshot(c: &Connection, dir: &Path) -> Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let date: String = c.query_row("SELECT strftime('%Y%m%d-%H%M%S','now')", [], |r| r.get(0))?;
    let target = dir.join(format!(
        "Listven-{date}-{:03}-{}.db",
        now() % 1000,
        Uuid::new_v4().simple()
    ));
    let temp = tempfile::NamedTempFile::new_in(dir)?;
    {
        let mut dest = Connection::open(temp.path())?;
        copy(c, &mut dest)?;
        validate(&dest)?;
        dest.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);PRAGMA journal_mode=DELETE;")?;
    }
    temp.persist_noclobber(&target).map_err(|e| e.error)?;
    Ok(target)
}
pub(super) fn prepare(path: &Path, root: &Path) -> Result<()> {
    let c = read(path)?;
    if !root.join(".tauri-v1").is_file() {
        snapshot(&c, &root.join("Recovery"))?;
    }
    Ok(())
}
impl Store {
    pub fn folder(&self) -> Result<PathBuf> {
        let d = self.setting("dir")?;
        Ok(if d == "{}" {
            self.root.join("Backups")
        } else {
            d.into()
        })
    }
    pub fn last(&self) -> Result<i64> {
        Ok(self.setting("last")?.parse().unwrap_or_default())
    }
    /// Run the existing Backup API, validation and rotation on a dedicated
    /// connection. Only the timestamp is written to the live WAL database.
    pub fn background_backup(root: &Path) -> Result<()> {
        let db = Connection::open_with_flags(
            root.join("Listven.db"),
            OpenFlags::SQLITE_OPEN_READ_WRITE,
        )?;
        db.execute_batch(
            "PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;",
        )?;
        let store = Self {
            db,
            root: root.into(),
        };
        store.backup()?;
        Ok(())
    }
    pub fn backup(&self) -> Result<PathBuf> {
        let dir = self.folder()?;
        let path = snapshot(&self.db, &dir)?;
        self.set("last", &now().to_string())?;
        let pattern = Regex::new(r"^Listven-[0-9]{8}-[0-9]{6}-[0-9]{3}-[a-f0-9]{32}\.db$")
            .expect("constant pattern");
        let mut files = fs::read_dir(dir)?
            .filter_map(|x| x.ok())
            .filter(|x| pattern.is_match(&x.file_name().to_string_lossy()))
            .map(|x| x.path())
            .collect::<Vec<_>>();
        files.sort();
        for file in files
            .iter()
            .rev()
            .skip(count(&self.prefs()?, "keep", 7) as usize)
        {
            if *file != path {
                fs::remove_file(file)?;
            }
        }
        Ok(path)
    }
    pub fn restore(&mut self, path: &Path) -> Result<()> {
        let tmp = tempfile::NamedTempFile::new_in(&self.root)?;
        let mut candidate = Connection::open(tmp.path())?;
        copy(&read(path)?, &mut candidate)?;
        validate(&candidate)?;
        for key in ["dir", "prefs", "window", "device"] {
            set(&candidate, key, &self.setting(key)?)?;
        }
        set(&candidate, "last", "0")?;
        snapshot(&self.db, &self.root.join("Recovery"))?;
        copy(&candidate, &mut self.db)?;
        Ok(())
    }
}
