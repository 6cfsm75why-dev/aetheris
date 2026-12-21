//! App settings (settings.json) and secrets (Windows Credential Manager via `keyring`).

use crate::util::{data, read_json, write_json, CmdResult, ErrStr};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Azure app (public client) ID used for Microsoft sign-in. Empty = use Aetheris's own (DEFAULT_CLIENT_ID).
    pub ms_client_id: String,
    /// Optional CurseForge API key (from console.curseforge.com). Kept on this PC only.
    pub curseforge_key: String,
    pub default_ram: u32,
    /// Keep the launcher open while playing (false = minimise it).
    pub keep_open: bool,
    /// Selfie mode in game (Vanilla, Fabric and Quilt, Minecraft 1.20.1 and newer).
    pub selfie: bool,
    /// Key that opens selfie mode: F1–F12, A–Z, 0–9, Insert, Home, End, PageUp, PageDown.
    pub selfie_key: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { ms_client_id: String::new(), curseforge_key: String::new(), default_ram: 4, keep_open: true, selfie: true, selfie_key: "F6".into() }
    }
}

/// Aetheris's own Azure app ("Aetheris Launcher", personal accounts, public client flows on).
/// Public by design: device-code apps have no secret. Needs Mojang approval before Minecraft APIs accept it.
pub const DEFAULT_CLIENT_ID: &str = "893c33d7-830b-4e43-ba15-67903bb704b9";

impl Settings {
    /// The client ID to actually use: the user's override if set, otherwise ours.
    pub fn client_id(&self) -> String {
        if self.ms_client_id.trim().is_empty() { DEFAULT_CLIENT_ID.to_string() } else { self.ms_client_id.trim().to_string() }
    }
}

static CACHE: Mutex<Option<Settings>> = Mutex::new(None);

pub fn get() -> Settings {
    let mut c = CACHE.lock().unwrap();
    if c.is_none() {
        *c = Some(read_json(&data().join("settings.json")).unwrap_or_default());
    }
    c.clone().unwrap()
}

#[tauri::command]
pub fn settings_get() -> Settings {
    get()
}

#[tauri::command]
pub fn settings_set(settings: Settings) -> CmdResult<Settings> {
    let mut s = settings;
    s.ms_client_id = s.ms_client_id.trim().to_string();
    s.curseforge_key = s.curseforge_key.trim().to_string();
    s.default_ram = s.default_ram.clamp(1, 64);
    s.selfie_key = crate::selfie::clean_key(&s.selfie_key);
    write_json(&data().join("settings.json"), &s).es()?;
    *CACHE.lock().unwrap() = Some(s.clone());
    Ok(s)
}

// ---------- secrets ----------
// Stored in the OS credential store. If that fails (rare), fall back to a file in the
// app's private data folder so the app still works.

fn fallback_path(key: &str) -> std::path::PathBuf {
    data().join("secrets").join(format!("{}.secret", key.replace(|c: char| !c.is_ascii_alphanumeric(), "_")))
}

pub fn secret_set(key: &str, value: &str) {
    let ok = keyring::Entry::new("Aetheris", key).and_then(|e| e.set_password(value)).is_ok();
    if ok && keyring::Entry::new("Aetheris", key).and_then(|e| e.get_password()).ok().as_deref() == Some(value) {
        let _ = std::fs::remove_file(fallback_path(key));
        return;
    }
    let p = fallback_path(key);
    let _ = std::fs::create_dir_all(p.parent().unwrap());
    let _ = std::fs::write(p, value);
}

pub fn secret_get(key: &str) -> Option<String> {
    if let Ok(v) = keyring::Entry::new("Aetheris", key).and_then(|e| e.get_password()) {
        return Some(v);
    }
    std::fs::read_to_string(fallback_path(key)).ok()
}

pub fn secret_delete(key: &str) {
    if let Ok(e) = keyring::Entry::new("Aetheris", key) {
        let _ = e.delete_credential();
    }
    let _ = std::fs::remove_file(fallback_path(key));
}
