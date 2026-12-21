//! Saving images made in the app (renders from the Render tab) to a file the user picks.

use crate::util::CmdResult;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use std::path::PathBuf;

/// Write a PNG data URL to `path` (adds .png if missing). Returns the path written.
#[tauri::command]
pub fn image_save(data_url_in: String, path: String) -> CmdResult<String> {
    let b64 = data_url_in.split_once(',').map(|x| x.1).ok_or("Not an image.")?;
    let bytes = B64.decode(b64.trim()).map_err(|_| "Not an image.".to_string())?;
    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" { return Err("Not a PNG image.".into()); }
    if bytes.len() > 128 * 1024 * 1024 { return Err("That image is too large to save.".into()); }
    let mut p = PathBuf::from(path);
    if p.extension().map(|e| !e.eq_ignore_ascii_case("png")).unwrap_or(true) { p.set_extension("png"); }
    std::fs::write(&p, bytes).map_err(|e| format!("Couldn't save the image: {e}"))?;
    Ok(p.to_string_lossy().into_owned())
}
