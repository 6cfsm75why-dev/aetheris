//! Skin wardrobe: a local library of skins (data/skins), imports from a PNG file or a player
//! name, the signed-in account's current skin, and uploading a skin to the Minecraft profile.

use crate::auth;
use crate::util::{data, http, new_id, now_ms, read_json, url, write_json, CmdResult, ErrStr};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::time::Duration;

#[derive(Clone, Serialize, Deserialize)]
pub struct SkinEntry {
    pub id: String,
    pub name: String,
    /// "classic" (4px arms) or "slim" (3px arms)
    pub variant: String,
    /// Where it came from: "file", "player:<name>", "account", "starter"
    pub source: String,
    pub added: u64,
}

/// What the UI gets: the entry plus the PNG as a data URL (skins are a few KB).
#[derive(Serialize)]
pub struct SkinView {
    #[serde(flatten)]
    pub entry: SkinEntry,
    pub data_url: String,
}

fn dir() -> PathBuf { data().join("skins") }
fn index_path() -> PathBuf { dir().join("skins.json") }
fn png_path(id: &str) -> PathBuf { dir().join(format!("{id}.png")) }

fn load() -> Vec<SkinEntry> { read_json(&index_path()).unwrap_or_default() }
fn save(list: &[SkinEntry]) -> CmdResult<()> { write_json(&index_path(), &list).es() }

fn data_url(bytes: &[u8]) -> String { format!("data:image/png;base64,{}", B64.encode(bytes)) }

fn clean_variant(v: &str) -> String { if v.eq_ignore_ascii_case("slim") { "slim".into() } else { "classic".into() } }

/// Check the bytes are a real Minecraft skin: a PNG that is 64×64, or the old 64×32 format.
fn check_png(bytes: &[u8]) -> CmdResult<(u32, u32)> {
    if bytes.len() < 24 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" {
        return Err("That file isn't a PNG image.".into());
    }
    let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if !(w == 64 && (h == 64 || h == 32)) {
        return Err(format!("A Minecraft skin is 64×64 pixels (or the old 64×32). This image is {w}×{h}."));
    }
    if bytes.len() > 512 * 1024 { return Err("That image is too large to be a skin.".into()); }
    Ok((w, h))
}

fn view(e: SkinEntry) -> Option<SkinView> {
    let bytes = std::fs::read(png_path(&e.id)).ok()?;
    Some(SkinView { data_url: data_url(&bytes), entry: e })
}

fn add(bytes: &[u8], name: &str, variant: &str, source: &str) -> CmdResult<SkinView> {
    check_png(bytes)?;
    std::fs::create_dir_all(dir()).es()?;
    let mut list = load();
    // Same image already saved? Return that one instead of a duplicate.
    for e in &list {
        if std::fs::read(png_path(&e.id)).map(|b| b == bytes).unwrap_or(false) {
            return view(e.clone()).ok_or_else(|| "Couldn't read the saved skin.".into());
        }
    }
    let name = name.trim();
    let e = SkinEntry {
        id: new_id(),
        name: if name.is_empty() { "New skin".into() } else { name.chars().take(40).collect() },
        variant: clean_variant(variant),
        source: source.into(),
        added: now_ms(),
    };
    std::fs::write(png_path(&e.id), bytes).es()?;
    list.push(e.clone());
    save(&list)?;
    Ok(SkinView { data_url: data_url(bytes), entry: e })
}

async fn download(u: &str) -> CmdResult<Vec<u8>> {
    // Skin servers still hand out http:// links; fetch over https.
    let u = u.replacen("http://", "https://", 1);
    let res = http().get(url(&u)).timeout(Duration::from_secs(30)).send().await.es()?;
    if !res.status().is_success() { return Err(format!("Couldn't download the skin (HTTP {}).", res.status().as_u16())); }
    Ok(res.bytes().await.es()?.to_vec())
}

#[tauri::command]
pub fn skins_list() -> Vec<SkinView> {
    let mut list: Vec<SkinView> = load().into_iter().filter_map(view).collect();
    list.sort_by(|a, b| b.entry.added.cmp(&a.entry.added));
    list
}

/// Import a skin PNG from disk. `variant` is the UI's guess from the arm pixels.
#[tauri::command]
pub fn skin_import_file(path: String, variant: String) -> CmdResult<SkinView> {
    let p = PathBuf::from(&path);
    let bytes = std::fs::read(&p).map_err(|_| "Couldn't open that file.".to_string())?;
    let name = p.file_stem().and_then(|s| s.to_str()).unwrap_or("New skin").replace(['_', '-'], " ");
    add(&bytes, &name, &variant, "file")
}

/// Save a skin the UI already has as a data URL (the built-in starter skin, or the account's skin).
#[tauri::command]
pub fn skin_import_data(data_url: String, name: String, variant: String, source: String) -> CmdResult<SkinView> {
    let b64 = data_url.split_once(",").map(|x| x.1).ok_or("Not an image.")?;
    let bytes = B64.decode(b64.trim()).map_err(|_| "Not an image.".to_string())?;
    let source = match source.as_str() { "account" | "starter" => source, _ => "file".into() };
    add(&bytes, &name, &variant, &source)
}

/// Copy any Java player's current skin by their name (public Mojang API).
#[tauri::command]
pub async fn skin_import_player(name: String) -> CmdResult<SkinView> {
    let name = name.trim().to_string();
    if name.is_empty() || name.len() > 16 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Player names are 1–16 letters, numbers or underscores.".into());
    }
    let res = http().get(url(&format!("https://api.mojang.com/users/profiles/minecraft/{name}")))
        .timeout(Duration::from_secs(20)).send().await.es()?;
    if res.status().as_u16() == 404 || res.status().as_u16() == 204 {
        return Err(format!("There's no Java player called \"{name}\"."));
    }
    if !res.status().is_success() { return Err(format!("Mojang's player lookup failed (HTTP {}).", res.status().as_u16())); }
    let p: Value = res.json().await.es()?;
    let id = p["id"].as_str().ok_or("Player not found.")?;
    let real_name = p["name"].as_str().unwrap_or(&name).to_string();
    let prof: Value = http().get(url(&format!("https://sessionserver.mojang.com/session/minecraft/profile/{id}")))
        .timeout(Duration::from_secs(20)).send().await.es()?.json().await.es()?;
    let tex_b64 = prof["properties"].as_array()
        .and_then(|a| a.iter().find(|x| x["name"] == "textures"))
        .and_then(|x| x["value"].as_str()).ok_or("That player has no skin data.")?;
    let tex: Value = serde_json::from_slice(&B64.decode(tex_b64).es()?).es()?;
    let skin = &tex["textures"]["SKIN"];
    let u = skin["url"].as_str().ok_or(format!("{real_name} uses a default skin, so there's nothing to copy."))?;
    let variant = if skin["metadata"]["model"] == "slim" { "slim" } else { "classic" };
    let bytes = download(u).await?;
    add(&bytes, &real_name, variant, &format!("player:{real_name}"))
}

/// The active account's current skin, for showing and saving. None for offline accounts.
#[tauri::command]
pub async fn skin_account_current() -> CmdResult<Option<Value>> {
    let Some(acc) = auth::active() else { return Ok(None) };
    let Some(u) = acc.skin_url.clone() else { return Ok(None) };
    let bytes = download(&u).await?;
    check_png(&bytes)?;
    Ok(Some(serde_json::json!({
        "name": acc.name,
        "variant": acc.skin_variant.clone().unwrap_or_else(|| "classic".into()),
        "data_url": data_url(&bytes),
    })))
}

#[tauri::command]
pub fn skin_update(id: String, name: Option<String>, variant: Option<String>) -> CmdResult<SkinView> {
    let mut list = load();
    let e = list.iter_mut().find(|e| e.id == id).ok_or("That skin isn't in your wardrobe any more.")?;
    if let Some(n) = name { let n = n.trim(); if !n.is_empty() { e.name = n.chars().take(40).collect(); } }
    if let Some(v) = variant { e.variant = clean_variant(&v); }
    let out = e.clone();
    save(&list)?;
    view(out).ok_or_else(|| "Couldn't read the saved skin.".into())
}

#[tauri::command]
pub fn skin_delete(id: String) -> CmdResult<()> {
    let mut list = load();
    list.retain(|e| e.id != id);
    save(&list)?;
    let _ = std::fs::remove_file(png_path(&id));
    Ok(())
}

/// Upload a saved skin to the signed-in Microsoft account, so it shows in game and to other players.
#[tauri::command]
pub async fn skin_apply(id: String) -> CmdResult<Vec<auth::Account>> {
    let acc = auth::active().ok_or("Sign in with a Microsoft account first.")?;
    if acc.kind != "msa" {
        return Err("Offline accounts can't change skins on Minecraft's servers. Switch to your Microsoft account.".into());
    }
    let e = load().into_iter().find(|e| e.id == id).ok_or("That skin isn't in your wardrobe any more.")?;
    let bytes = std::fs::read(png_path(&e.id)).es()?;
    check_png(&bytes)?;
    let s = auth::session(&acc).await?;
    let part = reqwest::multipart::Part::bytes(bytes).file_name("skin.png").mime_str("image/png").es()?;
    let form = reqwest::multipart::Form::new().text("variant", e.variant.clone()).part("file", part);
    let res = http().post(url("https://api.minecraftservices.com/minecraft/profile/skins"))
        .bearer_auth(&s.token).multipart(form).timeout(Duration::from_secs(60)).send().await.es()?;
    match res.status().as_u16() {
        200..=299 => {}
        401 => return Err("Your Microsoft sign-in expired. Sign in again and retry.".into()),
        429 => return Err("Minecraft is limiting skin changes right now. Wait a minute and try again.".into()),
        400 => return Err("Minecraft rejected this skin image.".into()),
        c => return Err(format!("Minecraft couldn't change your skin (HTTP {c}).")),
    }
    // The reply is the updated profile: pick up the new skin link.
    let p: Value = res.json().await.unwrap_or(Value::Null);
    let active = p["skins"].as_array().and_then(|s| s.iter().find(|x| x["state"] == "ACTIVE"));
    let mut all = auth::accounts();
    for x in all.iter_mut() {
        if x.uuid == acc.uuid {
            if let Some(a) = active {
                x.skin_url = a["url"].as_str().map(String::from).or(x.skin_url.take());
                x.skin_variant = a["variant"].as_str().map(|v| v.to_lowercase());
            } else {
                x.skin_variant = Some(e.variant.clone());
            }
        }
    }
    auth::save_accounts(&all).es()?;
    Ok(all)
}
