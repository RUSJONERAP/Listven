use super::*;
use crate::files::{Export, File};
use listven_core::{Draft, Revision};
use serde::Deserialize;
use tauri::ipc::{InvokeBody, Request, Response};
#[derive(Deserialize)]
#[serde(tag = "op", content = "p", rename_all = "camelCase")]
pub enum Op {
    McpStatus,
    McpAccess(mcp::Access),
    McpCredentials,
    McpFinish(mcp::Completion),
    Legacy,
    Migrated,
    Init,
    Get(Uuid),
    History(Uuid),
    Search(String),
    Save(Vec<Draft>),
    Retag {
        batch: Vec<Draft>,
        folders: Vec<Value>,
    },
    Purge(Vec<Revision>),
    Folders(Vec<Value>),
    Prefs(Value),
    Backup,
    Restore,
    Dir,
    Open(File),
    Copy(File),
    Link(String),
    Export(Vec<Export>),
    Ready,
    Close(String),
    Cancel,
    Quick,
    TestClose,
}
fn trusted(w: &WebviewWindow) -> Result<()> {
    ensure!(matches!(w.label(), "main" | "quick"), "Access denied");
    Ok(())
}
async fn worker<T: Send + 'static>(
    f: impl FnOnce() -> Result<T> + Send + 'static,
) -> std::result::Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn put(
    window: WebviewWindow,
    request: Request<'_>,
) -> std::result::Result<String, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Binary payload required".into());
    };
    let data = data.clone();
    worker(move || {
        trusted(&window)?;
        Ok(window.state::<State>().store()?.put(&data)?)
    })
    .await
}
#[tauri::command]
pub async fn blob(window: WebviewWindow, hash: String) -> std::result::Result<Response, String> {
    worker(move || {
        trusted(&window)?;
        Ok(Response::new(window.state::<State>().store()?.blob(&hash)?))
    })
    .await
}
#[tauri::command]
pub async fn dispatch(window: WebviewWindow, request: Op) -> std::result::Result<Value, String> {
    worker(move || handle(window, request)).await
}
fn handle(w: WebviewWindow, op: Op) -> Result<Value> {
    trusted(&w)?;
    let app = w.app_handle();
    let s = w.state::<State>();
    let small = w.label() == "quick";
    if small {
        ensure!(
            matches!(
                op,
                Op::Init
                    | Op::Ready
                    | Op::Close(_)
                    | Op::Cancel
                    | Op::Save(_)
                    | Op::Open(_)
                    | Op::Copy(_)
                    | Op::Link(_)
                    | Op::Get(_)
            ),
            "Access denied"
        )
    }
    match op {
        Op::McpStatus => return mcp::status(app),
        Op::McpAccess(a) => return mcp::configure(app, a),
        Op::McpCredentials => return mcp::credentials(app),
        Op::McpFinish(c) => mcp::complete(app, c)?,
        Op::Legacy => return windows::legacy(app, &s.root),
        Op::Migrated => {
            let path = s.root.join(".tauri-v1");
            if !path.exists() {
                std::fs::write(path, b"0.3.0")?;
            }
        }
        Op::Init if small => return Ok(s.store()?.quick_init()?),
        Op::Init => return Ok(s.store()?.init()?),
        Op::Get(id) => return Ok(json!(s.store()?.get(id)?)),
        Op::History(id) => return Ok(json!(s.store()?.history(id)?)),
        Op::Search(q) => {
            return Ok(Value::Array(
                s.store()?
                    .search(&q)?
                    .into_iter()
                    .map(Value::String)
                    .collect(),
            ));
        }
        Op::Save(batch) => s.store()?.save(&batch, None)?,
        Op::Retag { batch, folders } => s.store()?.save(&batch, Some(&folders))?,
        Op::Folders(f) => s.store()?.set("folders", &serde_json::to_string(&f)?)?,
        Op::Purge(batch) => s.store()?.purge(&batch)?,
        Op::Prefs(p) => {
            ensure!(
                matches!(p["lang"].as_str(), Some("ru" | "en"))
                    && matches!(p["theme"].as_str(), Some("dark" | "light" | "auto"))
                    && p["tray"].is_boolean()
                    && p["startup"].is_boolean()
                    && p["hot"]
                        .as_str()
                        .is_some_and(|k| k.len() == 1 && k.as_bytes()[0].is_ascii_uppercase()),
                "Invalid preferences"
            );
            configure(app, &p, false)?;
            s.store()?.set("prefs", &p.to_string())?;
        }
        Op::Backup => {
            let _snapshot = s.snapshot_lock()?;
            Store::background_backup(&s.root)?;
            return Ok(json!(s.store()?.last()?));
        }
        Op::Dir => {
            if let Some(dir) = files::directory(app, &s, "Snapshots")? {
                let _snapshot = s.snapshot_lock()?;
                s.store()?.set("dir", &dir.to_string_lossy())?;
            }
            return Ok(json!(s.store()?.folder()?));
        }
        Op::Restore => {
            let _lock = s.quick_lock.try_lock().map_err(|_| anyhow!("Busy"))?;
            ensure!(
                app.get_webview_window("quick").is_none(),
                "Close Quick Note / Закройте быструю заметку"
            );
            if let Some(path) = files::pick(app, &s)? {
                let _snapshot = s.snapshot_lock()?;
                s.store()?.restore(&path)?;
                return Ok(json!(true));
            }
        }
        Op::Link(url) => files::link(app, &s, &url)?,
        Op::Open(f) => files::attachment(app, &s, f, false)?,
        Op::Copy(f) => files::attachment(app, &s, f, true)?,
        Op::Export(batch) => files::export(app, &s, batch)?,
        Op::Ready => {
            w.set_focus()?;
            if small {
                s.quick_ready.store(true, SeqCst)
            } else if !s.ready.swap(true, SeqCst) {
                let prefs = s.store()?.prefs()?;
                if let Err(e) = mcp::start(app) {
                    report(app, e);
                }
                maintenance(app.clone());
                if let Err(e) = configure(app, &prefs, true) {
                    report(app, e);
                }
            }
        }
        Op::Quick => quick(app)?,
        Op::Cancel => {
            s.both.store(false, SeqCst);
            s.exit.store(false, SeqCst);
        }
        Op::Close(open) => {
            if small {
                s.quick_ready.store(false, SeqCst);
                w.destroy()?;
                app.emit_to("main", "native", json!({"eventName":"refresh","open":open}))?;
                if !open.is_empty() {
                    show(app, "main");
                }
            } else {
                let bounds = *s.bounds.lock().map_err(|_| anyhow!("Window unavailable"))?;
                if let Some(mut b) = bounds {
                    b[4] = i32::from(w.is_maximized()?);
                    s.store()?.set("window", &serde_json::to_string(&b)?)?;
                }
                if !s.exit.load(SeqCst) && s.store()?.prefs()?["tray"] == true {
                    w.hide()?;
                } else {
                    w.destroy()?;
                }
            }
        }
        Op::TestClose => {
            ensure!(s.test, "Disabled");
            w.close()?;
        }
    }
    Ok(Value::Null)
}
