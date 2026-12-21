//! Capes: find a player's capes from Minecraft and the popular cape services, show and switch the
//! official Minecraft capes on the signed-in account, and keep a library of capes made in Aetheris.

use crate::auth;
use crate::util::{data, http, new_id, now_ms, read_json, url, write_json, CmdResult, ErrStr};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;

// ---------- library of Aetheris capes ----------

#[derive(Clone, Serialize, Deserialize)]
pub struct CapeEntry {
    pub id: String,
    pub name: String,
    /// "designer" (made in Aetheris) or "file" (imported)
    pub source: String,
    pub added: u64,
    #[serde(default)]
    pub updated: u64,
}

#[derive(Serialize)]
pub struct CapeView {
    #[serde(flatten)]
    pub entry: CapeEntry,
    pub data_url: String,
}

fn dir() -> PathBuf { data().join("capes") }
fn index_path() -> PathBuf { dir().join("capes.json") }
fn png_path(id: &str) -> PathBuf { dir().join(format!("{id}.png")) }
fn load() -> Vec<CapeEntry> { read_json(&index_path()).unwrap_or_default() }
fn save(list: &[CapeEntry]) -> CmdResult<()> { write_json(&index_path(), &list).es() }
fn data_url(bytes: &[u8]) -> String { format!("data:image/png;base64,{}", B64.encode(bytes)) }

/// PNG size check. Capes come as 64×32 (and HD multiples), OptiFine's 46×22, or animated strips.
fn png_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" { return None; }
    let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    Some((w, h))
}
fn check_cape(bytes: &[u8]) -> CmdResult<()> {
    let (w, h) = png_size(bytes).ok_or("That file isn't a PNG image.")?;
    let ok_shape = (w == 2 * h) || (w * 11 == h * 23) || (w * 17 == h * 22) || (h > 0 && w % 64 == 0 && h % (w / 2) == 0);
    if !ok_shape || w < 22 || w > 4096 {
        return Err(format!("A cape image is 64×32 pixels (or a bigger copy of that shape). This one is {w}×{h}."));
    }
    if bytes.len() > 4 * 1024 * 1024 { return Err("That image is too large for a cape.".into()); }
    Ok(())
}
fn view(e: CapeEntry) -> Option<CapeView> {
    let bytes = std::fs::read(png_path(&e.id)).ok()?;
    Some(CapeView { data_url: data_url(&bytes), entry: e })
}
fn decode_data_url(s: &str) -> CmdResult<Vec<u8>> {
    let b64 = s.split_once(',').map(|x| x.1).ok_or("Not an image.")?;
    B64.decode(b64.trim()).map_err(|_| "Not an image.".to_string())
}

#[tauri::command]
pub fn capes_list() -> Vec<CapeView> {
    let mut list: Vec<CapeView> = load().into_iter().filter_map(view).collect();
    list.sort_by(|a, b| b.entry.added.cmp(&a.entry.added));
    list
}

/// Save a cape from the designer. With `id`, overwrites that cape (editing); without, adds a new one.
#[tauri::command]
pub fn cape_save(id: Option<String>, name: String, data_url_in: String) -> CmdResult<CapeView> {
    let bytes = decode_data_url(&data_url_in)?;
    check_cape(&bytes)?;
    std::fs::create_dir_all(dir()).es()?;
    let mut list = load();
    let name = { let n = name.trim(); if n.is_empty() { "My cape".to_string() } else { n.chars().take(40).collect() } };
    let entry = match id.and_then(|id| list.iter_mut().find(|e| e.id == id)) {
        Some(e) => { e.name = name; e.updated = now_ms(); e.clone() }
        None => {
            let e = CapeEntry { id: new_id(), name, source: "designer".into(), added: now_ms(), updated: now_ms() };
            list.push(e.clone());
            e
        }
    };
    std::fs::write(png_path(&entry.id), &bytes).es()?;
    save(&list)?;
    Ok(CapeView { data_url: data_url(&bytes), entry })
}

#[tauri::command]
pub fn cape_import_file(path: String) -> CmdResult<CapeView> {
    let p = PathBuf::from(&path);
    let bytes = std::fs::read(&p).map_err(|_| "Couldn't open that file.".to_string())?;
    check_cape(&bytes)?;
    std::fs::create_dir_all(dir()).es()?;
    let mut list = load();
    let name: String = p.file_stem().and_then(|s| s.to_str()).unwrap_or("Imported cape").replace(['_', '-'], " ").chars().take(40).collect();
    let e = CapeEntry { id: new_id(), name, source: "file".into(), added: now_ms(), updated: now_ms() };
    std::fs::write(png_path(&e.id), &bytes).es()?;
    list.push(e.clone());
    save(&list)?;
    Ok(CapeView { data_url: data_url(&bytes), entry: e })
}

#[tauri::command]
pub fn cape_rename(id: String, name: String) -> CmdResult<CapeView> {
    let mut list = load();
    let e = list.iter_mut().find(|e| e.id == id).ok_or("That cape isn't in your library any more.")?;
    let n = name.trim(); if !n.is_empty() { e.name = n.chars().take(40).collect(); }
    let out = e.clone();
    save(&list)?;
    view(out).ok_or_else(|| "Couldn't read the saved cape.".into())
}

#[tauri::command]
pub fn cape_delete(id: String) -> CmdResult<()> {
    let mut list = load();
    list.retain(|e| e.id != id);
    save(&list)?;
    let _ = std::fs::remove_file(png_path(&id));
    Ok(())
}

/// Write a cape PNG where the user chose (for uploading to a cape service).
#[tauri::command]
pub fn cape_export(data_url_in: String, path: String) -> CmdResult<String> {
    let bytes = decode_data_url(&data_url_in)?;
    check_cape(&bytes)?;
    let mut p = PathBuf::from(path);
    if p.extension().is_none() { p.set_extension("png"); }
    std::fs::write(&p, bytes).map_err(|e| format!("Couldn't save the file: {e}"))?;
    Ok(p.to_string_lossy().into_owned())
}

// ---------- finding a player's capes ----------

#[derive(Serialize, Clone)]
pub struct FoundCape {
    pub provider: String,
    pub label: String,
    pub data_url: String,
}

#[derive(Serialize)]
pub struct CapeLookup {
    pub name: String,
    pub uuid: String,
    pub found: Vec<FoundCape>,
    /// Providers that answered "no cape" (or couldn't be reached), so the UI can say so.
    pub none: Vec<String>,
}

async fn fetch_png(u: &str) -> Option<Vec<u8>> {
    let res = http().get(url(u)).timeout(Duration::from_secs(12)).send().await.ok()?;
    if !res.status().is_success() { return None; }
    let bytes = res.bytes().await.ok()?.to_vec();
    check_cape(&bytes).ok()?;
    Some(bytes)
}

fn dashed(u: &str) -> String {
    if u.len() != 32 { return u.to_string(); }
    format!("{}-{}-{}-{}-{}", &u[0..8], &u[8..12], &u[12..16], &u[16..20], &u[20..32])
}

async fn resolve(name: &str) -> CmdResult<(String, String)> {
    let name = name.trim();
    if name.is_empty() || name.len() > 16 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Player names are 1–16 letters, numbers or underscores.".into());
    }
    let res = http().get(url(&format!("https://api.mojang.com/users/profiles/minecraft/{name}")))
        .timeout(Duration::from_secs(15)).send().await.es()?;
    if matches!(res.status().as_u16(), 204 | 404) { return Err(format!("There's no Java player called \"{name}\".")); }
    if !res.status().is_success() { return Err(format!("Mojang's player lookup failed (HTTP {}).", res.status().as_u16())); }
    let p: Value = res.json().await.es()?;
    Ok((p["name"].as_str().unwrap_or(name).to_string(), p["id"].as_str().ok_or("Player not found.")?.to_string()))
}

async fn mojang_cape(uuid: &str) -> Option<Vec<u8>> {
    let prof: Value = http().get(url(&format!("https://sessionserver.mojang.com/session/minecraft/profile/{uuid}")))
        .timeout(Duration::from_secs(12)).send().await.ok()?.json().await.ok()?;
    let v = prof["properties"].as_array()?.iter().find(|x| x["name"] == "textures")?["value"].as_str()?.to_string();
    let tex: Value = serde_json::from_slice(&B64.decode(v).ok()?).ok()?;
    let u = tex["textures"]["CAPE"]["url"].as_str()?.replacen("http://", "https://", 1);
    fetch_png(&u).await
}

/// Look up capes for a player name, or the active account when `name` is empty.
#[tauri::command]
pub async fn capes_lookup(name: Option<String>) -> CmdResult<CapeLookup> {
    let wanted = match name.filter(|n| !n.trim().is_empty()) {
        Some(n) => n,
        None => auth::active().map(|a| a.name).ok_or("Sign in, or type a player name to look up.")?,
    };
    let (name, uuid) = resolve(&wanted).await?;
    let d = dashed(&uuid);
    // OptiFine's cape server only speaks plain http.
    let (of_url, mc_url, laby_url) = (
        format!("http://s.optifine.net/capes/{name}.png"),
        format!("https://minecraftcapes.net/profile/{uuid}/cape"),
        format!("https://www.labymod.net/page/php/getCapeTexture.php?uuid={d}"),
    );
    let (mojang, optifine, mcapes, laby) = tokio::join!(mojang_cape(&uuid), fetch_png(&of_url), fetch_png(&mc_url), fetch_png(&laby_url));
    let mut found = vec![];
    let mut none = vec![];
    for (provider, label, r) in [
        ("mojang", "Minecraft", mojang),
        ("optifine", "OptiFine", optifine),
        ("minecraftcapes", "MinecraftCapes", mcapes),
        ("labymod", "LabyMod", laby),
    ] {
        match r {
            Some(b) => found.push(FoundCape { provider: provider.into(), label: label.into(), data_url: data_url(&b) }),
            None => none.push(provider.to_string()),
        }
    }
    Ok(CapeLookup { name, uuid, found, none })
}

// ---------- official capes on the signed-in account ----------

#[derive(Serialize)]
pub struct OwnedCape { pub id: String, pub alias: String, pub active: bool, pub data_url: Option<String> }

async fn owned_from(p: &Value) -> Vec<OwnedCape> {
    let mut out = vec![];
    for c in p["capes"].as_array().cloned().unwrap_or_default() {
        let data = match c["url"].as_str() { Some(u) => fetch_png(&u.replacen("http://", "https://", 1)).await.map(|b| data_url(&b)), None => None };
        out.push(OwnedCape {
            id: c["id"].as_str().unwrap_or_default().into(),
            alias: c["alias"].as_str().unwrap_or("Cape").replace('_', " "),
            active: c["state"] == "ACTIVE",
            data_url: data,
        });
    }
    out
}

fn mc_error(code: u16) -> String {
    match code {
        401 => "Your Microsoft sign-in expired. Sign in again and retry.".into(),
        403 => "Minecraft sign-in isn't switched on for this launcher yet (HTTP 403). Mojang still has to approve its app ID.".into(),
        429 => "Minecraft is limiting requests right now. Wait a minute and try again.".into(),
        c => format!("Minecraft couldn't do that (HTTP {c})."),
    }
}

async fn msa_session() -> CmdResult<auth::Session> {
    let acc = auth::active().ok_or("Sign in with a Microsoft account first.")?;
    if acc.kind != "msa" { return Err("Offline accounts don't have Minecraft capes. Switch to your Microsoft account.".into()); }
    auth::session(&acc).await
}

/// The official Minecraft capes this account owns (Migrator, Minecon, 15th Anniversary…).
#[tauri::command]
pub async fn capes_owned() -> CmdResult<Vec<OwnedCape>> {
    let s = msa_session().await?;
    let res = http().get(url("https://api.minecraftservices.com/minecraft/profile")).bearer_auth(&s.token)
        .timeout(Duration::from_secs(20)).send().await.es()?;
    if !res.status().is_success() { return Err(mc_error(res.status().as_u16())); }
    let p: Value = res.json().await.es()?;
    Ok(owned_from(&p).await)
}

/// Show one of the account's official capes, or hide the cape when `id` is None.
#[tauri::command]
pub async fn cape_equip(id: Option<String>) -> CmdResult<Vec<OwnedCape>> {
    let s = msa_session().await?;
    let u = url("https://api.minecraftservices.com/minecraft/profile/capes/active");
    let req = match &id {
        Some(cid) => http().put(u).json(&json!({ "capeId": cid })),
        None => http().delete(u),
    };
    let res = req.bearer_auth(&s.token).timeout(Duration::from_secs(20)).send().await.es()?;
    if !res.status().is_success() { return Err(mc_error(res.status().as_u16())); }
    let p: Value = res.json().await.unwrap_or(Value::Null);
    Ok(owned_from(&p).await)
}
