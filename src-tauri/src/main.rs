#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod commands;
mod files;
mod mcp;
mod windows;
use anyhow::{Result, anyhow, ensure};
use listven_core::{Store, count, now};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Theme, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    webview::NewWindowResponse,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use uuid::Uuid;
struct State {
    db: Mutex<Store>,
    root: PathBuf,
    test: bool,
    ready: AtomicBool,
    quick_ready: AtomicBool,
    exit: AtomicBool,
    both: AtomicBool,
    quick_lock: Mutex<()>,
    snapshots: Mutex<()>,
    bounds: Mutex<Option<[i32; 5]>>,
    hot: Mutex<String>,
}
impl State {
    // Always acquire before the store when both are needed.
    fn snapshot_lock(&self) -> Result<MutexGuard<'_, ()>> {
        self.snapshots
            .lock()
            .map_err(|_| anyhow!("Backup unavailable"))
    }
    fn store(&self) -> Result<MutexGuard<'_, Store>> {
        self.db.lock().map_err(|_| anyhow!("Storage unavailable"))
    }
}
fn show(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
fn report(app: &AppHandle, msg: impl ToString) {
    let _ = app.emit_to(
        "main",
        "native",
        json!({"eventName":"error","message":msg.to_string()}),
    );
}
fn theme(p: &Value) -> Option<Theme> {
    match p["theme"].as_str() {
        Some("dark") => Some(Theme::Dark),
        Some("light") => Some(Theme::Light),
        _ => None,
    }
}
fn create(app: &AppHandle, small: bool) -> Result<WebviewWindow> {
    let state = app.state::<State>();
    let prefs = state.store()?.prefs()?;
    let (label, url, w, h, mw, mh) = if small {
        ("quick", "index.html?quick", 470, 350, 344., 221.)
    } else {
        ("main", "index.html", 1190, 780, 644., 401.)
    };
    let saved = *state
        .bounds
        .lock()
        .map_err(|_| anyhow!("Window unavailable"))?;
    let view = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .data_directory(state.root.join("WebView3"))
        .title("Listven")
        .visible(false)
        .always_on_top(small)
        .theme(theme(&prefs))
        .min_inner_size(mw, mh)
        .browser_accelerator_keys(false)
        .disable_drag_drop_handler()
        .devtools(state.test)
        .on_navigation(|u| {
            u.scheme() == "http"
                && u.host_str() == Some("tauri.localhost")
                && matches!(u.path(), "/" | "/index.html")
                && matches!(u.query(), None | Some("quick"))
        })
        .on_permission_request(|_, _| tauri::webview::PermissionResponse::Deny)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    let outer = view.outer_size()?;
    let inner = view.inner_size()?;
    let dx = outer.width.saturating_sub(inner.width);
    let dy = outer.height.saturating_sub(inner.height);
    let mut size = PhysicalSize::new(w - dx.min(w), h - dy.min(h));
    let mut pos = None;
    let mut max = false;
    let mut area = view.current_monitor()?.map(|m| *m.work_area());
    if !small
        && let Some([x, y, width, height, zoom]) = saved
        && width >= 360
        && height >= 260
        && let Some(m) = view.monitor_from_point(f64::from(x) + 60., f64::from(y) + 10.)?
    {
        area = Some(*m.work_area());
        size = PhysicalSize::new(
            (width as u32).saturating_sub(dx),
            (height as u32).saturating_sub(dy),
        );
        pos = Some(PhysicalPosition::new(x, y));
        max = zoom > 0;
    }
    if let Some(a) = area {
        size.width = size.width.min(a.size.width.saturating_sub(dx));
        size.height = size.height.min(a.size.height.saturating_sub(dy));
    }
    view.set_size(size)?;
    if let Some(p) = pos {
        view.set_position(p)?;
    } else {
        view.center()?;
    }
    if max {
        view.maximize()?;
    }
    view.show()?;
    Ok(view)
}
fn quick(app: &AppHandle) -> Result<()> {
    let state = app.state::<State>();
    ensure!(state.ready.load(SeqCst), "Listven is starting");
    let _guard = state.quick_lock.try_lock().map_err(|_| anyhow!("Busy"))?;
    if app.get_webview_window("quick").is_none() {
        create(app, true)?;
    }
    show(app, "quick");
    Ok(())
}
fn request_quick(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(e) = quick(&app) {
            report(&app, e);
        }
    });
}
fn configure(app: &AppHandle, p: &Value, starting: bool) -> Result<()> {
    let s = app.state::<State>();
    let en = p["lang"] == "en";
    let tray = app
        .tray_by_id("notes")
        .ok_or_else(|| anyhow!("Tray unavailable"))?;
    let open = MenuItem::with_id(app, "open", "Listven", true, None::<&str>)?;
    let quick = MenuItem::with_id(
        app,
        "quick",
        if en {
            "Quick Note"
        } else {
            "Быстрая заметка"
        },
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(
        app,
        "quit",
        if en { "Quit" } else { "Выйти" },
        true,
        None::<&str>,
    )?;
    tray.set_menu(Some(Menu::with_items(app, &[&open, &quick, &quit])?))?;
    tray.set_visible(p["tray"] == true)?;
    for w in app.webview_windows().values() {
        w.set_theme(theme(p))?;
    }
    if s.test {
        return Ok(());
    }
    let old = s.store()?.prefs()?;
    if (starting && p["startup"] == true)
        || (!starting
            && p["startup"] != old["startup"]
            && (p["startup"] == true || old["startup"] == true))
    {
        windows::startup(p["startup"] == true)?;
    }
    let key = p["hot"].as_str().unwrap_or("N");
    ensure!(
        key.len() == 1 && key.as_bytes()[0].is_ascii_uppercase(),
        "Invalid shortcut"
    );
    let shortcut = format!("Ctrl+Shift+{key}");
    let mut hot = s.hot.lock().map_err(|_| anyhow!("Shortcut unavailable"))?;
    if shortcut != *hot && (starting || old["hot"].as_str().unwrap_or("N") != key) {
        app.global_shortcut()
            .register(shortcut.as_str())
            .map_err(|_| {
                anyhow!(if en {
                    "Shortcut unavailable"
                } else {
                    "Сочетание клавиш занято"
                })
            })?;
        if !hot.is_empty() {
            app.global_shortcut().unregister(hot.as_str())?;
        }
        *hot = shortcut;
    }
    Ok(())
}
fn maintenance(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(2500));
        loop {
            let work = || -> Result<()> {
                let s = app.state::<State>();
                if app.get_webview_window("quick").is_some() {
                    return Ok(());
                }
                let _snapshot = s.snapshot_lock()?;
                let mut db = s.store()?;
                let expired = db.clean()?;
                if now().saturating_sub(db.last()?) >= count(&db.prefs()?, "hours", 24) * 3600000 {
                    drop(db);
                    Store::background_backup(&s.root)?;
                    db = s.store()?;
                }
                app.emit_to(
                    "main",
                    "native",
                    json!({"eventName":"maintenance","expired":expired,"last":db.last()?}),
                )?;
                Ok(())
            };
            if let Err(e) = work() {
                report(&app, e);
            }
            std::thread::sleep(Duration::from_secs(3600));
        }
    });
}
fn run() -> Result<()> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    let test = args.iter().any(|a| a == "--test");
    let Some(instance) = windows::Instance::acquire(test)? else {
        return Ok(());
    };
    let event = instance.monitor();
    let root = if test {
        std::env::temp_dir().join("Listven-E2E").join(
            Uuid::parse_str(args.last().ok_or_else(|| anyhow!("Missing profile"))?)?.to_string(),
        )
    } else {
        PathBuf::from(std::env::var("LOCALAPPDATA")?).join("Listven")
    };
    let db = Store::open(&root)?;
    let bounds = serde_json::from_str(&db.setting("window")?).ok();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        request_quick(app)
                    }
                })
                .build(),
        )
        .manage(Mutex::new(mcp::Hub::default()))
        .manage(State {
            root,
            db: Mutex::new(db),
            test,
            ready: false.into(),
            quick_ready: false.into(),
            exit: false.into(),
            both: false.into(),
            bounds: Mutex::new(bounds),
            quick_lock: Mutex::new(()),
            snapshots: Mutex::new(()),
            hot: Mutex::new(String::new()),
        })
        .invoke_handler(tauri::generate_handler![
            commands::dispatch,
            commands::put,
            commands::blob
        ])
        .setup(move |app| {
            TrayIconBuilder::with_id("notes")
                .icon(app.default_window_icon().ok_or("Missing icon")?.clone())
                .tooltip("Listven")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "quick" => request_quick(app),
                    "quit" => {
                        app.state::<State>().exit.store(true, SeqCst);
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.close();
                        }
                    }
                    _ => show(app, "main"),
                })
                .on_tray_icon_event(|tray, e| {
                    if matches!(e, TrayIconEvent::DoubleClick { .. }) {
                        show(tray.app_handle(), "main")
                    }
                })
                .build(app)?
                .set_visible(false)?;
            create(app.handle(), false)?;
            windows::monitor(app.handle().clone(), event);
            Ok(())
        })
        .on_window_event(|w, e| {
            let s = w.state::<State>();
            let main = w.label() == "main";
            if main
                && matches!(e, WindowEvent::Moved(_) | WindowEvent::Resized(_))
                && w.is_minimized().is_ok_and(|v| !v)
                && w.is_maximized().is_ok_and(|v| !v)
                && let (Ok(p), Ok(sz), Ok(mut b)) =
                    (w.outer_position(), w.outer_size(), s.bounds.lock())
            {
                *b = Some([p.x, p.y, sz.width as i32, sz.height as i32, 0]);
            }
            if let WindowEvent::CloseRequested { api, .. } = e {
                if main
                    && s.ready.load(SeqCst)
                    && let Some(q) = w.app_handle().get_webview_window("quick")
                {
                    api.prevent_close();
                    s.both.store(true, SeqCst);
                    let _ = q.close();
                    return;
                }
                if (main && s.ready.load(SeqCst))
                    || (w.label() == "quick" && s.quick_ready.load(SeqCst))
                {
                    api.prevent_close();
                    let _ = w.emit_to(w.label(), "native", json!({"eventName":"flush"}));
                }
            }
            if w.label() == "quick"
                && matches!(e, WindowEvent::Destroyed)
                && s.both.swap(false, SeqCst)
            {
                let _ = w.emit_to("main", "native", json!({"eventName":"flush"}));
            }
        })
        .run(tauri::generate_context!())?;
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        windows::error(&format!("{e:#}"));
    }
}
