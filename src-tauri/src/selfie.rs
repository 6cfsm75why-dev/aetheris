//! Selfie mode: Aetheris carries a small in-game add-on for every Minecraft release from 1.20.1 and adds it when
//! you press Play. Vanilla instances are started through Fabric behind the scenes; Fabric and Quilt instances get it
//! next to their own mods. Nothing is copied into the instance's mods folder.

use crate::instances::Instance;
use crate::util::data;
use std::path::PathBuf;

include!(concat!(env!("CARGO_MANIFEST_DIR"), "/selfie/jars.rs"));

/// The add-on built for this exact Minecraft version, if there is one.
pub fn jar_for(mc: &str) -> Option<&'static [u8]> {
    JARS.iter().find(|(v, _)| *v == mc).map(|(_, b)| *b)
}

pub fn supported_versions() -> Vec<&'static str> { JARS.iter().map(|(v, _)| *v).collect() }

pub fn clean_key(k: &str) -> String {
    let k = k.trim().to_uppercase().replace(' ', "");
    let ok = matches!(k.as_str(), "INSERT" | "HOME" | "END" | "PAGEUP" | "PAGEDOWN")
        || (k.len() == 1 && k.chars().all(|c| c.is_ascii_alphanumeric()))
        || (k.starts_with('F') && k[1..].parse::<u8>().map(|n| (1..=12).contains(&n)).unwrap_or(false));
    if ok { k } else { "F6".into() }
}

/// What to do for this instance: None = no selfie (switched off, unsupported version or loader).
pub struct Plan { pub jar: PathBuf, pub via_fabric: bool }

pub fn plan(inst: &Instance) -> Option<Plan> {
    let s = crate::settings::get();
    if !s.selfie { return None; }
    if !matches!(inst.loader.as_str(), "vanilla" | "fabric" | "quilt") { return None; }
    let bytes = jar_for(&inst.mc)?;
    let dir = data().join("selfie");
    std::fs::create_dir_all(&dir).ok()?;
    let jar = dir.join(format!("aetheris-selfie-{}.jar", inst.mc));
    if std::fs::read(&jar).map(|b| b != bytes).unwrap_or(true) { std::fs::write(&jar, bytes).ok()?; }
    Some(Plan { jar, via_fabric: inst.loader == "vanilla" })
}

/// Write the add-on's settings into the instance (config/aetheris-selfie.properties).
pub fn write_config(inst: &Instance) {
    let s = crate::settings::get();
    let dir = inst.game_dir().join("config");
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(dir.join("aetheris-selfie.properties"),
        format!("# Written by Aetheris. Change these in Aetheris > Settings > Selfie mode.\nenabled={}\nkey={}\n", s.selfie, clean_key(&s.selfie_key)));
}

/// JVM arguments that load the add-on without touching the mods folder.
pub fn jvm_args(p: &Plan) -> Vec<String> {
    let path = p.jar.to_string_lossy().to_string();
    vec![format!("-Dfabric.addMods={path}"), format!("-Dloader.addMods={path}")]
}

#[tauri::command]
pub fn selfie_info() -> serde_json::Value {
    serde_json::json!({ "versions": supported_versions() })
}
