//! Microsoft sign-in (device code flow) -> Xbox Live -> XSTS -> Minecraft services.
//! Refresh tokens live in the Windows Credential Manager; nothing is logged.

use crate::settings::{secret_delete, secret_get, secret_set};
use crate::util::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

const SCOPE: &str = "XboxLive.signin offline_access";
const MS_DEVICE: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode";
const MS_TOKEN: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Account {
    pub uuid: String,
    pub name: String,
    /// "msa" or "offline"
    pub kind: String,
    pub skin_url: Option<String>,
    /// "classic" or "slim", from the Minecraft profile.
    #[serde(default)]
    pub skin_variant: Option<String>,
    pub active: bool,
}

pub struct Session {
    pub name: String,
    pub uuid: String,
    pub token: String,
    pub xuid: String,
    pub user_type: String,
}

static TOKENS: Mutex<Option<HashMap<String, (String, String, u64)>>> = Mutex::new(None); // uuid -> (token, xuid, expires_ms)
static CANCEL: AtomicBool = AtomicBool::new(false);

fn accounts_path() -> std::path::PathBuf { data().join("accounts.json") }

pub fn accounts() -> Vec<Account> {
    read_json(&accounts_path()).unwrap_or_default()
}

pub fn save_accounts(a: &[Account]) -> anyhow::Result<()> { write_json(&accounts_path(), &a) }

#[tauri::command]
pub fn accounts_list() -> Vec<Account> { accounts() }

#[tauri::command]
pub fn account_set_active(uuid: String) -> CmdResult<Vec<Account>> {
    let mut a = accounts();
    for x in a.iter_mut() { x.active = x.uuid == uuid; }
    save_accounts(&a).es()?;
    Ok(a)
}

#[tauri::command]
pub fn account_remove(uuid: String) -> CmdResult<Vec<Account>> {
    let mut a = accounts();
    a.retain(|x| x.uuid != uuid);
    if !a.iter().any(|x| x.active) { if let Some(f) = a.first_mut() { f.active = true; } }
    secret_delete(&format!("msa-refresh-{uuid}"));
    save_accounts(&a).es()?;
    Ok(a)
}

/// Offline accounts are only for testing on a PC that already has a licensed Microsoft account.
#[tauri::command]
pub fn account_add_offline(name: String) -> CmdResult<Vec<Account>> {
    let name = name.trim().to_string();
    if !regex::Regex::new(r"^[A-Za-z0-9_]{3,16}$").unwrap().is_match(&name) {
        return Err("Names must be 3–16 letters, numbers or underscores.".into());
    }
    let mut a = accounts();
    if !a.iter().any(|x| x.kind == "msa") {
        return Err("Sign in with a Microsoft account that owns Minecraft first. Offline accounts are for testing only.".into());
    }
    let uuid = offline_uuid(&name);
    a.retain(|x| x.uuid != uuid);
    for x in a.iter_mut() { x.active = false; }
    a.push(Account { uuid, name, kind: "offline".into(), skin_url: None, skin_variant: None, active: true });
    save_accounts(&a).es()?;
    Ok(a)
}

/// Same UUID Minecraft itself uses for offline players: md5("OfflinePlayer:<name>") as UUID v3.
fn offline_uuid(name: &str) -> String {
    use md5::{Digest, Md5};
    let mut b: [u8; 16] = Md5::digest(format!("OfflinePlayer:{name}").as_bytes()).into();
    b[6] = (b[6] & 0x0f) | 0x30;
    b[8] = (b[8] & 0x3f) | 0x80;
    hex::encode(b)
}

#[derive(Serialize, Clone)]
pub struct DeviceCode {
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub message: String,
}

#[derive(Serialize, Clone)]
struct AuthEvent {
    state: String,
    message: String,
    account: Option<Account>,
}

fn client_id() -> CmdResult<String> {
    let id = crate::settings::get().client_id();
    if id.is_empty() {
        return Err("Microsoft sign-in isn't set up yet. Add your Azure app's Client ID in Settings (see the 'Microsoft Login' note).".into());
    }
    Ok(id)
}

/// Step 1: get a code for the user to enter at microsoft.com/link. Polling continues in the background
/// and reports through the "auth" event.
#[tauri::command]
pub async fn auth_start() -> CmdResult<DeviceCode> {
    let cid = client_id()?;
    let res: Value = http().post(url(MS_DEVICE)).form(&[("client_id", cid.as_str()), ("scope", SCOPE)])
        .send().await.es()?.json().await.es()?;
    if let Some(e) = res["error_description"].as_str() { return Err(format!("Microsoft rejected the request: {e}")); }
    let device_code = res["device_code"].as_str().unwrap_or("").to_string();
    let interval = res["interval"].as_u64().unwrap_or(5);
    let expires = res["expires_in"].as_u64().unwrap_or(900);
    let dc = DeviceCode {
        user_code: res["user_code"].as_str().unwrap_or("").into(),
        verification_uri: res["verification_uri"].as_str().unwrap_or("https://microsoft.com/link").into(),
        expires_in: expires,
        message: res["message"].as_str().unwrap_or("").into(),
    };
    CANCEL.store(false, Ordering::SeqCst);
    tokio::spawn(async move {
        let r = poll_device(&cid, &device_code, interval, expires).await;
        let ev = match r {
            Ok(acc) => AuthEvent { state: "success".into(), message: format!("Signed in as {}", acc.name), account: Some(acc) },
            Err(e) => AuthEvent { state: if CANCEL.load(Ordering::SeqCst) { "cancelled".into() } else { "error".into() }, message: e, account: None },
        };
        emit("auth", ev);
    });
    Ok(dc)
}

#[tauri::command]
pub fn auth_cancel() { CANCEL.store(true, Ordering::SeqCst); }

async fn poll_device(cid: &str, device_code: &str, mut interval: u64, expires: u64) -> Result<Account, String> {
    let start = now_ms();
    loop {
        if CANCEL.load(Ordering::SeqCst) { return Err("Sign-in cancelled".into()); }
        if now_ms() - start > expires * 1000 { return Err("The sign-in code expired. Try again.".into()); }
        tokio::time::sleep(Duration::from_secs(interval)).await;
        let res: Value = http().post(url(MS_TOKEN)).form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", cid), ("device_code", device_code),
        ]).send().await.es()?.json().await.es()?;
        match res["error"].as_str() {
            Some("authorization_pending") => continue,
            Some("slow_down") => { interval += 5; continue; }
            Some("authorization_declined") => return Err("Sign-in was declined.".into()),
            Some("expired_token") => return Err("The sign-in code expired. Try again.".into()),
            Some(_) => return Err(res["error_description"].as_str().unwrap_or("Sign-in failed").to_string()),
            None => {}
        }
        let access = res["access_token"].as_str().unwrap_or("");
        let refresh = res["refresh_token"].as_str().unwrap_or("");
        emit("auth", AuthEvent { state: "working".into(), message: "Signing in to Xbox Live…".into(), account: None });
        let (acc, mc_token, xuid, exp) = minecraft_chain(access).await?;
        secret_set(&format!("msa-refresh-{}", acc.uuid), refresh);
        TOKENS.lock().unwrap().get_or_insert_with(HashMap::new).insert(acc.uuid.clone(), (mc_token, xuid, exp));
        let mut all = accounts();
        all.retain(|x| x.uuid != acc.uuid);
        for x in all.iter_mut() { x.active = false; }
        all.push(Account { active: true, ..acc.clone() });
        save_accounts(&all).map_err(|e| e.to_string())?;
        return Ok(acc);
    }
}

fn xerr_message(code: u64) -> String {
    match code {
        2148916233 => "This Microsoft account has no Xbox profile yet. Sign in once at xbox.com to create one, then try again.".into(),
        2148916235 => "Xbox Live isn't available in your country.".into(),
        2148916236 | 2148916237 => "This account needs adult verification on xbox.com first.".into(),
        2148916238 => "This is a child account. An adult must add it to a Microsoft family first.".into(),
        c => format!("Xbox sign-in failed (XErr {c})."),
    }
}

/// Microsoft access token -> Minecraft access token + profile.
async fn minecraft_chain(ms_access: &str) -> Result<(Account, String, String, u64), String> {
    let xbl: Value = http().post(url("https://user.auth.xboxlive.com/user/authenticate")).json(&json!({
        "Properties": {"AuthMethod": "RPS", "SiteName": "user.auth.xboxlive.com", "RpsTicket": format!("d={ms_access}")},
        "RelyingParty": "http://auth.xboxlive.com", "TokenType": "JWT"
    })).header("Accept", "application/json").send().await.es()?.json().await.es()?;
    let xbl_token = xbl["Token"].as_str().ok_or("Xbox Live sign-in failed")?.to_string();
    let uhs = xbl["DisplayClaims"]["xui"][0]["uhs"].as_str().unwrap_or("").to_string();

    let res = http().post(url("https://xsts.auth.xboxlive.com/xsts/authorize")).json(&json!({
        "Properties": {"SandboxId": "RETAIL", "UserTokens": [xbl_token]},
        "RelyingParty": "rp://api.minecraftservices.com/", "TokenType": "JWT"
    })).header("Accept", "application/json").send().await.es()?;
    let xsts: Value = res.json().await.es()?;
    if let Some(code) = xsts["XErr"].as_u64() { return Err(xerr_message(code)); }
    let xsts_token = xsts["Token"].as_str().ok_or("XSTS sign-in failed")?.to_string();
    let xuid = xsts["DisplayClaims"]["xui"][0]["xid"].as_str().unwrap_or("").to_string();

    let res = http().post(url("https://api.minecraftservices.com/authentication/login_with_xbox"))
        .json(&json!({"identityToken": format!("XBL3.0 x={uhs};{xsts_token}")})).send().await.es()?;
    if res.status().as_u16() == 403 {
        return Err("Minecraft sign-in isn't switched on for this launcher yet (HTTP 403). Mojang still has to approve its app ID. If you set a custom Azure app in Settings, that app needs approval instead.".into());
    }
    let mc: Value = res.json().await.es()?;
    let token = mc["access_token"].as_str().ok_or("Minecraft sign-in failed")?.to_string();
    let exp = now_ms() + mc["expires_in"].as_u64().unwrap_or(86400) * 1000;

    let res = http().get(url("https://api.minecraftservices.com/minecraft/profile")).bearer_auth(&token).send().await.es()?;
    if res.status().as_u16() == 404 {
        return Err("This Microsoft account doesn't own Minecraft: Java Edition.".into());
    }
    let p: Value = res.json().await.es()?;
    let skin_obj = p["skins"].as_array().and_then(|s| s.iter().find(|x| x["state"] == "ACTIVE").or(s.first()));
    let skin = skin_obj.and_then(|s| s["url"].as_str()).map(String::from);
    let skin_variant = skin_obj.and_then(|s| s["variant"].as_str()).map(|v| v.to_lowercase());
    let acc = Account {
        uuid: p["id"].as_str().ok_or("No Minecraft profile found")?.to_string(),
        name: p["name"].as_str().unwrap_or("Player").to_string(),
        kind: "msa".into(),
        skin_url: skin,
        skin_variant,
        active: true,
    };
    Ok((acc, token, xuid, exp))
}

/// A valid session for launching, refreshing tokens if needed.
pub async fn session(acc: &Account) -> Result<Session, String> {
    if acc.kind == "offline" {
        return Ok(Session { name: acc.name.clone(), uuid: acc.uuid.clone(), token: "0".into(), xuid: "0".into(), user_type: "legacy".into() });
    }
    if let Some((t, x, exp)) = TOKENS.lock().unwrap().get_or_insert_with(HashMap::new).get(&acc.uuid).cloned() {
        if exp > now_ms() + 120_000 {
            return Ok(Session { name: acc.name.clone(), uuid: acc.uuid.clone(), token: t, xuid: x, user_type: "msa".into() });
        }
    }
    let key = format!("msa-refresh-{}", acc.uuid);
    let refresh = secret_get(&key).ok_or("Please sign in again (your saved login is missing).")?;
    let cid = client_id()?;
    let res: Value = http().post(url(MS_TOKEN)).form(&[
        ("grant_type", "refresh_token"), ("client_id", cid.as_str()), ("refresh_token", refresh.as_str()), ("scope", SCOPE),
    ]).send().await.es()?.json().await.es()?;
    let access = res["access_token"].as_str().ok_or("Your Microsoft login expired. Please sign in again.")?;
    if let Some(r) = res["refresh_token"].as_str() { secret_set(&key, r); }
    let (fresh, token, xuid, exp) = minecraft_chain(access).await?;
    TOKENS.lock().unwrap().get_or_insert_with(HashMap::new).insert(acc.uuid.clone(), (token.clone(), xuid.clone(), exp));
    // keep the account's name/skin up to date
    let mut all = accounts();
    for x in all.iter_mut() { if x.uuid == fresh.uuid { x.name = fresh.name.clone(); x.skin_url = fresh.skin_url.clone(); x.skin_variant = fresh.skin_variant.clone(); } }
    let _ = save_accounts(&all);
    Ok(Session { name: fresh.name, uuid: fresh.uuid, token, xuid, user_type: "msa".into() })
}

pub fn active() -> Option<Account> {
    accounts().into_iter().find(|a| a.active)
}
