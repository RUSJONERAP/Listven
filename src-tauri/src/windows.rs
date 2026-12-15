use anyhow::{Result, bail};
use std::{path::Path, sync::mpsc, time::Duration};
use tauri::{
    AppHandle, WebviewUrl, WebviewWindowBuilder,
    webview::{NewWindowResponse, PageLoadEvent},
};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS, ICoreWebView2_3,
};
use windows_core::{Interface, PCWSTR, w};
use windows_sys::Win32::{Foundation::*, System::Threading::*, UI::WindowsAndMessaging::*};

pub fn error(message: &str) {
    let text: Vec<_> = message.encode_utf16().chain([0]).collect();
    // Both strings are nul terminated and alive until MessageBoxW returns.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            w!("Listven").as_ptr(),
            MB_ICONERROR,
        );
    }
}
// Same kernel objects as 0.2.2, including wake-up from a second process.
pub struct Instance(HANDLE, HANDLE);
impl Instance {
    pub fn acquire(test: bool) -> Result<Option<Self>> {
        let name = if test {
            "Listven.Tests"
        } else {
            "Listven.Windows"
        };
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
        // Named handles live for the process lifetime, closed once by Drop.
        unsafe {
            let lock = CreateMutexW(std::ptr::null(), 0, wide(name).as_ptr());
            let exists = GetLastError() == ERROR_ALREADY_EXISTS;
            if lock.is_null() {
                return Err(std::io::Error::last_os_error().into());
            }
            let wake = CreateEventW(
                std::ptr::null(),
                0,
                0,
                wide(&format!("{name}.Wake")).as_ptr(),
            );
            let pair = Self(lock, wake);
            if wake.is_null() {
                return Err(std::io::Error::last_os_error().into());
            }
            if exists {
                SetEvent(wake);
                return Ok(None);
            }
            Ok(Some(pair))
        }
    }
    pub fn monitor(&self) -> usize {
        self.1 as usize
    }
}
impl Drop for Instance {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
            if !self.1.is_null() {
                CloseHandle(self.1);
            }
        }
    }
}
pub fn monitor(app: AppHandle, event: usize) {
    // The event belongs to Instance, held across the entire Tauri run loop.
    std::thread::spawn(move || {
        while unsafe { WaitForSingleObject(event as HANDLE, INFINITE) } == WAIT_OBJECT_0 {
            super::show(&app, "main");
        }
    });
}

const ORIGIN: &str = "https://listven.invalid/index.html";
pub fn legacy(app: &AppHandle, root: &Path) -> Result<serde_json::Value> {
    let profile = root.join("WebView");
    if root.join(".tauri-v1").is_file() || !profile.try_exists()? {
        return Ok(serde_json::Value::Null);
    }
    let blank = tempfile::tempdir_in(root)?;
    std::fs::write(
        blank.path().join("index.html"),
        "<!doctype html><meta charset=utf-8>",
    )?;
    let dir: Vec<u16> = blank
        .path()
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();
    let (tx, rx) = mpsc::channel::<Result<String>>();
    const GET_STORAGE: &str = r#"
        Object.fromEntries(Object.entries(localStorage).filter(([key]) =>
            ['active','side','fold','left','middle'].includes(key) ||
            /^draft:[0-9a-f-]{36}$/.test(key)))
    "#;
    let view = WebviewWindowBuilder::new(app, "transfer", WebviewUrl::App("transfer.html".into()))
        .visible(false)
        .skip_taskbar(true)
        .data_directory(profile)
        .on_navigation(|u| {
            u.as_str() == ORIGIN || u.as_str() == "http://tauri.localhost/transfer.html"
        })
        .on_permission_request(|_, _| tauri::webview::PermissionResponse::Deny)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(move |v, p| {
            if !matches!(p.event(), PageLoadEvent::Finished) {
                return;
            }
            let sender = tx.clone();
            let result = if p.url().as_str() == ORIGIN {
                v.eval_with_callback(GET_STORAGE, move |s| {
                    let _ = sender.send(Ok(s));
                })
            } else {
                let path = dir.clone();
                v.with_webview(move |wv| {
                    // Map the original HTTPS host locally before navigating.
                    // COM runs on the UI thread, with nul-terminated UTF-16 buffers.
                    let mapped = || -> windows_core::Result<()> {
                        unsafe {
                            let web = wv.controller().CoreWebView2()?;
                            web.cast::<ICoreWebView2_3>()?
                                .SetVirtualHostNameToFolderMapping(
                                    w!("listven.invalid"),
                                    PCWSTR(path.as_ptr()),
                                    COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS,
                                )?;
                            web.Navigate(w!("https://listven.invalid/index.html"))
                        }
                    };
                    if let Err(e) = mapped() {
                        let _ = sender.send(Err(e.into()));
                    }
                })
            };
            if let Err(e) = result {
                let _ = tx.send(Err(e.into()));
            }
        })
        .build()?;
    let answer = rx.recv_timeout(Duration::from_secs(30));
    view.destroy()?;
    let data: serde_json::Value = serde_json::from_str(&answer??)?;
    if !data.is_object() {
        bail!("Cannot read Listven 0.2.2 localStorage")
    }
    Ok(data)
}

// Keep the per-user shortcut owned by the 0.2.2 installer. No Run keys.
pub fn startup(enabled: bool) -> Result<()> {
    let link = std::path::PathBuf::from(
        std::env::var_os("APPDATA").ok_or_else(|| anyhow::anyhow!("APPDATA missing"))?,
    )
    .join(r"Microsoft\Windows\Start Menu\Programs\Startup\Listven.lnk");
    shortcut(&link, enabled)
}
fn shortcut(path: &Path, enabled: bool) -> Result<()> {
    use win_bindings::Win32::{
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize, IPersistFile,
        },
        UI::Shell::{IShellLinkW, ShellLink},
    };
    use windows_core::HSTRING;
    if !enabled {
        if path.try_exists()? {
            std::fs::remove_file(path)?;
        }
        return Ok(());
    }
    let target = HSTRING::from(std::env::current_exe()?.as_os_str());
    let destination = HSTRING::from(path.as_os_str());
    // The blocking worker owns this COM apartment until both interfaces drop.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let saved = (|| -> windows_core::Result<()> {
            let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            shell.SetPath(&target)?;
            shell.cast::<IPersistFile>()?.Save(&destination, true)
        })();
        CoUninitialize();
        saved?;
    }
    Ok(())
}
#[test]
fn isolated_shortcut() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let link = dir.path().join("Listven.lnk");
    shortcut(&link, true)?;
    assert!(link.metadata()?.len() > 0);
    shortcut(&link, false)?;
    assert!(!link.exists());
    Ok(())
}
