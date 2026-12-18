use listven_core::*;
use serde_json::json;
use std::time::Instant;
use uuid::Uuid;
fn note(id: Uuid, parent: &str, title: &str) -> Draft {
    serde_json::from_value(json!({"m":{"id":id,"rev":Uuid::new_v4(),"title":title,"tags":["заметки"],"files":"Москва.pdf","updated":now(),"deleted":0,"v":1},"baseRev":parent,"body":title,"doc":{"type":"doc","content":[{"type":"paragraph","text":title}]},"checkpoint":true})).unwrap()
}
fn rev(d: &Draft) -> &str {
    d.m["rev"].as_str().unwrap()
}
#[test]
fn transactions() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut s = Store::open(dir.path())?;
    let id = Uuid::new_v4();
    let a = note(id, "", "Молоко 🥛");
    s.save(std::slice::from_ref(&a), None)?;
    for q in ["МОЛО", "#Заметки", "москва"] {
        assert_eq!(s.search(q)?, [id.to_string()]);
    }
    let b = note(id, rev(&a), "Кофе");
    s.save(std::slice::from_ref(&b), None)?;
    for folders in [None, Some([json!("partial")].as_slice())] {
        assert!(matches!(
            s.save(
                &[note(id, rev(&b), "Лимон"), note(id, rev(&a), "Сахар")],
                folders
            ),
            Err(Error::Conflict)
        ));
        assert_eq!(s.setting("folders")?, "{}");
        assert_eq!(s.search("коф")?.len(), 1);
        assert!(s.search("лимон")?.is_empty());
    }
    assert_eq!(s.history(id)?.len(), 1);
    let c = note(id, rev(&b), "Кофе");
    s.save(std::slice::from_ref(&c), Some(&[json!("complete")]))?;
    assert_eq!(s.setting("folders")?, r#"["complete"]"#);
    let hash = s.put(b"abc")?;
    assert_eq!(hash, s.put(b"abc")?);
    assert_eq!(
        hash,
        "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD"
    );
    s.set("folders", "[]")?;
    let file = s.backup()?;
    let mut d = note(id, rev(&c), "Удалено");
    d.m["deleted"] = json!(now() - 31 * DAY);
    s.save(&[d], None)?;
    assert_eq!(s.clean()?, [id.to_string()]);
    assert!(s.get(id)?.is_none());
    s.restore(&file)?;
    assert_eq!(s.blob(&hash)?, b"abc");
    assert_eq!(s.setting("folders")?, "[]");
    assert_eq!(dir.path().join("Recovery").read_dir()?.count(), 1);
    for sql in [
        "UPDATE blobs SET data=X'00'",
        "DELETE FROM search",
        "CREATE VIEW fraud AS SELECT * FROM notes",
        "PRAGMA user_version=2",
    ] {
        let file = s.backup()?;
        rusqlite::Connection::open(&file)?.execute_batch(sql)?;
        assert!(s.restore(&file).is_err());
    }
    std::fs::write(&file, b"broken")?;
    assert!(s.restore(&file).is_err());
    assert_eq!(s.search("Кофе")?.len(), 1);
    assert!(s.purge(&[serde_json::from_value(c.m)?]).is_err());
    drop(s);
    let s = Store::open(dir.path())?;
    assert!(s.get(id)?.is_some());
    Ok(())
}
#[test]
fn volume() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut s = Store::open(dir.path())?;
    s.save(&[note(Uuid::new_v4(), "", "Кофе")], None)?;
    let batch = (1..=10000)
        .map(|i| note(Uuid::new_v4(), "", &format!("Библиотека {i}")))
        .collect::<Vec<_>>();
    let t = Instant::now();
    s.save(&batch, None)?;
    println!("10000 inserts {:?}", t.elapsed());
    let mut times = vec![];
    for _ in 0..50 {
        let t = Instant::now();
        assert_eq!(s.search("БИБЛИОТЕКА 456")?.len(), 11);
        times.push(t.elapsed())
    }
    times.sort();
    println!("10001 FTS p50 {:?} p95 {:?}", times[25], times[47]);
    let t = Instant::now();
    let init = s.init()?;
    assert_eq!(init["notes"].as_array().unwrap().len(), 10001);
    let _bytes = serde_json::to_vec(&init)?;
    println!("init+serialize {:?}", t.elapsed());
    Ok(())
}

#[test]
fn attachment_retention_and_purge() -> Result<()> {
    let root = tempfile::tempdir()?;
    let mut s = Store::open(root.path())?;
    let orphan = s.put(b"orphan")?;
    let used = s.put(b"kept by history")?;
    let id = Uuid::new_v4();
    let mut first = note(id, "", "Document");
    first.doc["content"] = json!([{"type":"attachment","attrs":{"hash":used,"name":"file.txt"}}]);
    s.save(std::slice::from_ref(&first), None)?;
    let c = rusqlite::Connection::open(root.path().join("Listven.db"))?;
    c.execute("UPDATE blobs SET at=0", [])?;
    s.clean()?;
    assert!(s.blob(&orphan).is_err());
    assert_eq!(s.blob(&used)?, b"kept by history");
    let mut removed = note(id, rev(&first), "Removed");
    removed.m["deleted"] = json!(now());
    s.save(std::slice::from_ref(&removed), None)?;
    s.clean()?;
    assert_eq!(s.history(id)?.len(), 1);
    assert_eq!(s.blob(&used)?, b"kept by history");
    assert!(s.purge(&[serde_json::from_value(first.m)?]).is_err());
    s.purge(&[serde_json::from_value(removed.m)?])?;
    s.clean()?;
    assert!(s.get(id)?.is_none() && s.history(id)?.is_empty());
    assert!(s.search("Removed")?.is_empty() && s.blob(&used).is_err());
    Ok(())
}

#[test]
fn safety_snapshot_includes_uncheckpointed_wal() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut s = Store::open(dir.path())?;
    let id = Uuid::new_v4();
    s.save(&[note(id, "", "Из WAL")], None)?;
    assert!(dir.path().join("Listven.db-wal").metadata()?.len() > 0);
    // Keep the first connection open solely to prevent checkpoint-on-close.
    let upgraded = Store::open(dir.path())?;
    assert!(upgraded.get(id)?.is_some());
    let path = dir
        .path()
        .join("Recovery")
        .read_dir()?
        .next()
        .unwrap()?
        .path();
    let snap = rusqlite::Connection::open(path)?;
    assert_eq!(
        snap.query_row(
            "SELECT body FROM notes WHERE id=?1",
            [id.to_string()],
            |r| r.get::<_, String>(0)
        )?,
        "Из WAL"
    );
    Ok(())
}

#[test]
fn quick_tags_and_parallel_backup() -> Result<()> {
    let root = tempfile::tempdir()?;
    let mut store = Store::open(root.path())?;
    let id = Uuid::new_v4();
    let a = note(id, "", "before");
    let mut b = note(Uuid::new_v4(), "", "second");
    b.m["tags"] = json!(["другой", "заметки"]);
    let rev_a = rev(&a).to_owned();
    store.save(&[a, b], None)?;
    let quick = store.quick_init()?;
    assert_eq!(quick["tags"], json!(["заметки", "другой"]));
    assert!(quick.get("notes").is_none());
    let path = root.path().to_owned();
    let job = std::thread::spawn(move || Store::background_backup(&path));
    let changed = note(id, &rev_a, "after");
    store.save(&[changed], None)?;
    job.join().unwrap()?;
    assert!(store.last()? > 0);
    assert!(store.search("before")?.is_empty());
    assert_eq!(store.search("after")?, [id.to_string()]);
    let file = store.folder()?.read_dir()?.next().unwrap()?.path();
    let restored = tempfile::tempdir()?;
    let mut copy = Store::open(restored.path())?;
    copy.restore(&file)?;
    let body = copy.get(id)?.unwrap();
    for word in ["before", "after"] {
        assert_eq!(copy.search(word)?.len(), usize::from(body.contains(word)));
    }
    assert_eq!(copy.search("second")?.len(), 1);
    Ok(())
}
