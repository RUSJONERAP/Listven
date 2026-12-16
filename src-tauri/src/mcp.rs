use super::*;
use listven_core::Draft;
use listven_mcp::{Reply, Tool, authenticate, pipe, receive, send};
use serde::{Deserialize, Serialize};
use tokio::{
    io::AsyncReadExt,
    net::windows::named_pipe::{NamedPipeServer, ServerOptions},
    sync::oneshot,
    time::timeout,
};

#[derive(Clone, Copy, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Access {
    enabled: bool,
    read: bool,
    search: bool,
    create: bool,
    edit: bool,
}
impl Access {
    fn allows(&self, t: &Tool) -> bool {
        self.enabled
            && match t {
                Tool::ListNotes { .. } | Tool::ReadNote { .. } => self.read,
                Tool::SearchNotes { .. } => self.search,
                Tool::CreateNote { .. } => self.create,
                _ => self.edit && self.read,
            }
    }
}
#[derive(Default, Serialize, Deserialize)]
struct Settings {
    key: String,
    access: Access,
}
struct Pending {
    id: Uuid,
    tool: Tool,
    tx: oneshot::Sender<Reply>,
}
#[derive(Default)]
pub struct Hub {
    settings: Settings,
    listener: Option<tauri::async_runtime::JoinHandle<()>>,
    pending: Option<Pending>,
}
#[derive(Deserialize)]
pub struct Completion {
    id: Uuid,
    result: Option<Value>,
    error: Option<String>,
    draft: Option<Draft>,
}
fn lock(app: &AppHandle) -> Result<MutexGuard<'_, Hub>> {
    app.state::<Mutex<Hub>>()
        .inner()
        .lock()
        .map_err(|_| anyhow!("MCP unavailable"))
}
fn bind(key: &str, first: bool) -> std::io::Result<NamedPipeServer> {
    ServerOptions::new()
        .first_pipe_instance(first)
        .reject_remote_clients(true)
        .create(pipe(key))
}
fn listener(app: &AppHandle, key: &str) -> Result<tauri::async_runtime::JoinHandle<()>> {
    let mut server = tauri::async_runtime::block_on(async { bind(key, true) })?;
    let app = app.clone();
    let key = key.to_owned();
    Ok(tauri::async_runtime::spawn(async move {
        let slots = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
        loop {
            if server.connect().await.is_err() {
                break;
            }
            let Ok(next) = bind(&key, false) else { break };
            let current = std::mem::replace(&mut server, next);
            let Ok(slot) = slots.clone().try_acquire_owned() else {
                continue;
            };
            let handle = app.clone();
            let secret = key.clone();
            tokio::spawn(async move {
                let _slot = slot;
                let _ = serve(handle, secret, current).await;
            });
        }
        report(&app, "MCP connection stopped. Re-enable MCP in Settings.");
    }))
}
fn stop_pending(h: &mut Hub, app: &AppHandle) {
    if let Some(p) = h.pending.take() {
        let _ = p.tx.send(Reply::error("Request cancelled"));
        let _ = app.emit_to("main", "native", json!({"eventName":"mcpCancel","id":p.id}));
    }
}
pub fn start(app: &AppHandle) -> Result<()> {
    let path = app.state::<State>().root.join("mcp.json");
    if !path.try_exists()? {
        return Ok(());
    }
    let settings: Settings = serde_json::from_slice(&std::fs::read(path)?)?;
    let mut h = lock(app)?;
    if settings.access.enabled {
        ensure!(
            settings.key.len() == 64 && settings.key.bytes().all(|b| b.is_ascii_hexdigit()),
            "Invalid MCP configuration"
        );
        h.listener = Some(listener(app, &settings.key)?);
    }
    h.settings = settings;
    Ok(())
}
pub fn configure(app: &AppHandle, mut access: Access) -> Result<Value> {
    let mut h = lock(app)?;
    let enabled = h.settings.access.enabled;
    if !access.read {
        access.edit = false;
    }
    if !access.enabled {
        access = Access::default();
    }
    let key = if !access.enabled {
        String::new()
    } else if enabled {
        h.settings.key.clone()
    } else {
        format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
    };
    let settings = Settings { key, access };
    let root = &app.state::<State>().root;
    let temp = tempfile::NamedTempFile::new_in(root)?;
    serde_json::to_writer(temp.as_file(), &settings)?;
    temp.as_file().sync_all()?;
    let new_listener = if !enabled && access.enabled {
        Some(listener(app, &settings.key)?)
    } else {
        None
    };
    if let Err(e) = temp.persist(root.join("mcp.json")) {
        if let Some(job) = new_listener {
            job.abort();
        }
        return Err(e.error.into());
    }
    if let Some(job) = new_listener {
        h.listener = Some(job);
    }
    if !access.enabled
        && let Some(job) = h.listener.take()
    {
        job.abort();
    }
    stop_pending(&mut h, app);
    h.settings = settings;
    Ok(json!(access))
}
pub fn status(app: &AppHandle) -> Result<Value> {
    Ok(json!(lock(app)?.settings.access))
}
pub fn credentials(app: &AppHandle) -> Result<Value> {
    let h = lock(app)?;
    ensure!(h.settings.access.enabled, "MCP disabled");
    let command = std::env::current_exe()?.with_file_name("listven-mcp.exe");
    ensure!(command.is_file(), "listven-mcp.exe missing");
    Ok(json!({"command":command,"env":{"LISTVEN_MCP_KEY":h.settings.key}}))
}
async fn serve(app: AppHandle, key: String, mut conn: NamedPipeServer) -> Result<()> {
    let tool: Tool = timeout(Duration::from_secs(4), async {
        authenticate(&mut conn, &key, true).await?;
        receive(&mut conn).await
    })
    .await??;
    tool.validate()?;
    let id = Uuid::new_v4();
    let (tx, rx) = oneshot::channel();
    let denied = {
        let mut h = lock(&app)?;
        if h.settings.key != key || !h.settings.access.allows(&tool) {
            Some("Permission denied in Listven settings")
        } else if h.pending.is_some() || !app.state::<State>().ready.load(SeqCst) {
            Some("Listven busy")
        } else {
            h.pending = Some(Pending {
                id,
                tool: tool.clone(),
                tx,
            });
            None
        }
    };
    if let Some(msg) = denied {
        return send(&mut conn, &Reply::error(msg)).await;
    }
    if tool.edit() {
        show(&app, "main");
    }
    let event = app.emit_to(
        "main",
        "native",
        json!({"eventName":"mcp","id":id,"tool":tool}),
    );
    let mut byte = [0];
    let reply = if event.is_err() {
        Reply::error("Listven window unavailable")
    } else {
        tokio::select! {
        r=rx=>r.unwrap_or_else(|_|Reply::error("Cancelled")),
        _=conn.read(&mut byte)=>Reply::error("Client disconnected"),
        _=tokio::time::sleep(Duration::from_secs(55))=>Reply::error("Listven request timed out")
        }
    };
    {
        let mut h = lock(&app)?;
        if h.pending.as_ref().is_some_and(|p| p.id == id) {
            stop_pending(&mut h, &app);
        }
    }
    timeout(Duration::from_secs(3), send(&mut conn, &reply)).await??;
    Ok(())
}
// The editor prepares a v1 draft using the same metadata rules as manual edits.
// Only a live, authorised request can commit it, and only against the requested revision.
pub fn complete(app: &AppHandle, c: Completion) -> Result<()> {
    let mut h = lock(app)?;
    ensure!(
        h.pending.as_ref().is_some_and(|p| p.id == c.id),
        "Expired request"
    );
    let p = h.pending.take().ok_or_else(|| anyhow!("Expired request"))?;
    ensure!(
        !p.tx.is_closed() && h.settings.access.allows(&p.tool),
        "Permission revoked"
    );
    if let Some(err) = c.error {
        let _ = p.tx.send(Reply::error(&err));
        return Ok(());
    }
    let result = if let Some(mut d) = c.draft {
        let matches = match p.tool {
            Tool::CreateNote { .. } => d.base_rev.is_empty(),
            Tool::AppendNote { id, revision, .. } | Tool::ReplaceText { id, revision, .. } => {
                d.m["id"] == id.to_string() && d.base_rev == revision.to_string()
            }
            _ => false,
        };
        ensure!(matches && d.m["deleted"] == 0, "Invalid MCP draft");
        d.checkpoint = true;
        app.state::<State>()
            .store()?
            .save(std::slice::from_ref(&d), None)?;
        json!({"id":d.m["id"],"revision":d.m["rev"]})
    } else {
        ensure!(
            matches!(
                p.tool,
                Tool::ReadNote { .. } | Tool::ListNotes { .. } | Tool::SearchNotes { .. }
            ),
            "Draft required"
        );
        c.result.ok_or_else(|| anyhow!("Missing response"))?
    };
    let _ = p.tx.send(Reply {
        result: Some(result),
        error: None,
    });
    Ok(())
}
