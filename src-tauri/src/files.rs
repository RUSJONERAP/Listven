use super::*;
use serde::Deserialize;
use std::fs;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
#[derive(Deserialize)]
pub struct File {
    name: String,
    hash: String,
}
#[derive(Deserialize)]
pub struct Export {
    name: String,
    text: String,
    files: Vec<File>,
}
fn safe(s: &str) -> Result<&str> {
    let stem = s
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    ensure!(
        !s.is_empty()
            && !s.ends_with([' ', '.'])
            && !s.contains(|c: char| c.is_control() || r#"<>:"/\|?*"#.contains(c))
            && !matches!(
                stem.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            )
            && !((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.chars().count() == 4),
        "Invalid filename"
    );
    Ok(s)
}
pub fn directory(app: &AppHandle, s: &State, purpose: &str) -> Result<Option<PathBuf>> {
    if s.test {
        let d = s.root.join(purpose);
        fs::create_dir_all(&d)?;
        return Ok(Some(d));
    }
    let mut picker = app.dialog().file();
    if purpose == "Snapshots" {
        picker = picker.set_directory(s.store()?.folder()?);
    }
    Ok(picker
        .blocking_pick_folder()
        .map(|p| p.into_path())
        .transpose()?)
}
pub fn pick(app: &AppHandle, s: &State) -> Result<Option<PathBuf>> {
    let dir = s.store()?.folder()?;
    if s.test {
        return Ok(dir
            .read_dir()?
            .filter_map(|x| x.ok())
            .map(|x| x.path())
            .filter(|p| p.extension().is_some_and(|x| x == "db"))
            .max());
    }
    Ok(app
        .dialog()
        .file()
        .set_directory(dir)
        .add_filter("Listven", &["db"])
        .blocking_pick_file()
        .map(|p| p.into_path())
        .transpose()?)
}
pub fn link(app: &AppHandle, s: &State, url: &str) -> Result<()> {
    let u = tauri::Url::parse(url)?;
    ensure!(
        matches!(u.scheme(), "http" | "https") && u.has_host(),
        "Invalid URL"
    );
    if !s.test {
        app.opener().open_url(u.to_string(), None::<&str>)?;
    }
    Ok(())
}
pub fn attachment(app: &AppHandle, s: &State, f: File, copy: bool) -> Result<()> {
    let name = safe(&f.name)?;
    let data = s.store()?.blob(&f.hash)?;
    let target = if s.test {
        s.root.join(if copy { "Copies" } else { "Preview" })
    } else if copy {
        if let Some(p) = app.dialog().file().set_file_name(name).blocking_save_file() {
            fs::write(p.into_path()?, data)?;
        }
        return Ok(());
    } else {
        tempfile::Builder::new()
            .prefix("Listven-")
            .tempdir()?
            .keep()
    };
    if !copy {
        ensure!(
            matches!(
                name.rsplit_once('.')
                    .map(|x| x.1.to_ascii_lowercase())
                    .as_deref(),
                Some(
                    "png"
                        | "jpeg"
                        | "jpg"
                        | "webp"
                        | "gif"
                        | "txt"
                        | "pdf"
                        | "docx"
                        | "xlsx"
                        | "pptx"
                        | "mp3"
                        | "mp4"
                        | "wav"
                        | "zip"
                        | "rtf"
                        | "csv"
                )
            ),
            "Save a copy first / Сначала сохраните копию"
        );
    }
    fs::create_dir_all(&target)?;
    let path = target.join(name);
    fs::write(&path, data)?;
    if !copy && !s.test {
        fs::write(
            format!("{}:Zone.Identifier", path.display()),
            "[ZoneTransfer]\r\nZoneId=3",
        )?;
        app.opener()
            .open_path(path.to_string_lossy(), None::<&str>)?;
    }
    Ok(())
}
pub fn export(app: &AppHandle, s: &State, batch: Vec<Export>) -> Result<()> {
    if let Some(folder) = directory(app, s, "Exports")? {
        let target = folder.join(format!("Listven-{}", Uuid::new_v4().simple()));
        fs::create_dir(&target)?;
        for item in batch {
            fs::write(target.join(format!("{}.md", safe(&item.name)?)), item.text)?;
            for f in item.files {
                fs::write(target.join(safe(&f.name)?), s.store()?.blob(&f.hash)?)?;
            }
        }
        if !s.test {
            app.opener()
                .open_path(target.to_string_lossy(), None::<&str>)?;
        }
    }
    Ok(())
}
#[test]
fn traversal() {
    for s in [
        "..", r"..\item", "AUX.txt", "D:file", "a/b", "a.", "con", "x:stream",
    ] {
        assert!(safe(s).is_err())
    }
    assert!(safe("лист.pdf").is_ok());
}
