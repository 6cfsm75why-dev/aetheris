//! Letting friends join: Playit.gg tunnels (official agent, run on demand) or UPnP port mapping.

use crate::settings::{secret_delete, secret_get, secret_set};
use crate::util::*;
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::Duration;

const API: &str = "https://api.playit.gg";
const SECRET_KEY: &str = "playit-secret";

static AGENT: Mutex<Option<tokio::sync::mpsc::Sender<()>>> = Mutex::new(None);

#[derive(Serialize, Clone)]
pub struct PlayitStatus { pub linked: bool, pub agent_running: bool }

#[tauri::command]
pub fn playit_status() -> PlayitStatus {
    PlayitStatus { linked: secret_get(SECRET_KEY).is_some(), agent_running: AGENT.lock().unwrap().is_some() }
}

async fn api(path: &str, body: Value, secret: Option<&str>) -> anyhow::Result<Value> {
    let mut req = http().post(url(&format!("{API}{path}"))).json(&body).timeout(Duration::from_secs(30));
    if let Some(s) = secret { req = req.header("Authorization", format!("Agent-Key {}", s.trim())); }
    let v: Value = req.send().await?.json().await?;
    match v["status"].as_str() {
        Some("success") => Ok(v["data"].clone()),
        Some("fail") => anyhow::bail!("playit: {}", v["data"]),
        _ => anyhow::bail!("playit error: {}", v["data"]),
    }
}

/// Link Aetheris to the user's playit.gg account: they approve it in the browser, we get a secret key.
#[tauri::command]
pub async fn playit_link() -> CmdResult<String> {
    let mut b = [0u8; 5];
    b.copy_from_slice(&uuid::Uuid::new_v4().as_bytes()[..5]);
    let code = hex::encode(b);
    let link = format!("https://playit.gg/claim/{code}");
    crate::instances::open_url(link.clone())?;
    let c2 = code.clone();
    tokio::spawn(async move {
        let r: anyhow::Result<()> = async {
            let start = now_ms();
            loop {
                if now_ms() - start > 10 * 60 * 1000 { anyhow::bail!("Linking timed out. Try again."); }
                let res = api("/claim/setup", json!({"code": c2, "agent_type": "self-managed", "version": format!("aetheris {VERSION}")}), None).await;
                match res.ok().as_ref().and_then(|v| v.as_str()) {
                    Some("UserAccepted") => break,
                    Some("UserRejected") => anyhow::bail!("Linking was declined on playit.gg"),
                    _ => tokio::time::sleep(Duration::from_secs(2)).await,
                }
            }
            for _ in 0..30 {
                if let Ok(v) = api("/claim/exchange", json!({"code": c2}), None).await {
                    if let Some(k) = v["secret_key"].as_str() { secret_set(SECRET_KEY, k); return Ok(()); }
                }
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
            anyhow::bail!("playit.gg didn't return a key. Try again.")
        }.await;
        emit("tunnel", json!({"state": if r.is_ok() { "linked" } else { "error" }, "message": r.err().map(|e| e.to_string()).unwrap_or_default()}));
    });
    Ok(link)
}

#[tauri::command]
pub fn playit_unlink() {
    agent_stop();
    secret_delete(SECRET_KEY);
}

/// Download the official playit agent (playitd) from GitHub releases the first time it's needed.
async fn ensure_agent() -> anyhow::Result<std::path::PathBuf> {
    let exe = tools_dir().join(if cfg!(windows) { "playitd.exe" } else { "playitd" });
    if exe.exists() { return Ok(exe); }
    let rel: Value = get_json("https://api.github.com/repos/playit-cloud/playit-agent/releases/latest").await?;
    let assets = rel["assets"].as_array().cloned().unwrap_or_default();
    let want: &[&str] = if cfg!(windows) { &["playitd-windows-x86_64-signed.exe", "playitd-windows-x86_64.exe"] } else { &["playit-linux-amd64"] };
    let a = want.iter().find_map(|w| assets.iter().find(|a| a["name"] == *w)).ok_or_else(|| anyhow::anyhow!("Couldn't find the playit agent download"))?;
    crate::tasks::download_one(&crate::tasks::Dl::new(a["browser_download_url"].as_str().unwrap_or(""), exe.clone(), None, a["size"].as_u64())).await?;
    #[cfg(unix)]
    { use std::os::unix::fs::PermissionsExt; std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755))?; }
    Ok(exe)
}

async fn agent_start(secret: &str) -> anyhow::Result<()> {
    if AGENT.lock().unwrap().is_some() { return Ok(()); }
    let exe = ensure_agent().await?;
    let cfg = tools_dir().join("playit.toml");
    std::fs::write(&cfg, format!("secret_key = \"{}\"\n", secret.trim()))?;
    let mut c = tokio::process::Command::new(exe);
    c.arg("--secret-path").arg(&cfg).arg("--log-path").arg(tools_dir().join("playitd.log"));
    if cfg!(windows) { c.arg("--socket-path").arg(r"\\.\pipe\aetheris-playit"); } else { c.arg("--socket-path").arg(tools_dir().join("playit.sock")); }
    c.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    no_window(&mut c);
    let mut child = c.spawn()?;
    let (tx, mut rx) = tokio::sync::mpsc::channel::<()>(1);
    *AGENT.lock().unwrap() = Some(tx);
    tokio::spawn(async move {
        tokio::select! { _ = child.wait() => {}, _ = rx.recv() => { let _ = child.kill().await; } }
        *AGENT.lock().unwrap() = None;
        emit("tunnel", json!({"state": "agent-stopped"}));
    });
    Ok(())
}

pub fn agent_stop() {
    if let Some(t) = AGENT.lock().unwrap().take() { let _ = t.try_send(()); }
}

/// Stop the agent when no running server still has a playit tunnel switched on.
pub fn agent_maybe_stop() {
    let any = crate::server::servers_list().iter().any(|s| s.server.tunnel.enabled && s.server.tunnel.provider == "playit" && crate::server::is_running(&s.server.id));
    if !any { agent_stop(); }
}

#[tauri::command]
pub async fn tunnel_enable(id: String, provider: String) -> CmdResult<crate::server::ServerView> {
    let mut s = crate::server::load(&id).es()?;
    emit("tunnel", json!({"state": "connecting", "id": id, "step": "Starting"}));
    let step = |m: &str| emit("tunnel", json!({"state": "connecting", "id": id, "step": m}));
    let addr: anyhow::Result<String> = async {
        match provider.as_str() {
            "playit" => {
                let secret = secret_get(SECRET_KEY).ok_or_else(|| anyhow::anyhow!("Link your playit.gg account first"))?;
                step("Starting the playit agent");
                agent_start(&secret).await?;
                let mut agent_id = String::new();
                for _ in 0..15 {
                    if let Ok(r) = api("/agents/rundata", json!({}), Some(&secret)).await { agent_id = r["agent_id"].as_str().unwrap_or("").into(); break; }
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
                if agent_id.is_empty() { anyhow::bail!("The playit agent didn't come online"); }
                // Reuse this server's tunnel if it still exists, so the address stays the same.
                let mut tid = s.tunnel.playit_tunnel_id.clone();
                if !tid.is_empty() {
                    let l = api("/tunnels/list", json!({"tunnel_id": tid, "agent_id": null}), Some(&secret)).await.ok();
                    if l.as_ref().and_then(|l| l["tunnels"].as_array()).map(|a| a.is_empty()).unwrap_or(true) { tid.clear(); }
                }
                if tid.is_empty() {
                    step("Creating a Minecraft tunnel");
                    let r = api("/tunnels/create", json!({
                        "name": format!("Aetheris {}", s.name).chars().take(30).collect::<String>(),
                        "tunnel_type": "minecraft-java", "port_type": "tcp", "port_count": 1,
                        "origin": {"type": "agent", "data": {"agent_id": agent_id, "local_ip": "127.0.0.1", "local_port": s.port}},
                        "enabled": true, "alloc": null, "firewall_id": null, "proxy_protocol": null
                    }), Some(&secret)).await?;
                    tid = r["id"].as_str().unwrap_or("").into();
                    s.tunnel.playit_tunnel_id = tid.clone();
                    s.save()?;
                }
                step("Waiting for an address");
                for _ in 0..40 {
                    let l = api("/tunnels/list", json!({"tunnel_id": tid, "agent_id": null}), Some(&secret)).await?;
                    let t = &l["tunnels"][0];
                    if t["alloc"]["status"] == "allocated" {
                        let d = &t["alloc"]["data"];
                        let host = t["domain"]["name"].as_str().or(d["assigned_domain"].as_str()).unwrap_or("").to_string();
                        let port = d["port_start"].as_u64().unwrap_or(25565);
                        let srv_ok = d["assigned_srv"].as_str().is_some() || t["tunnel_type"] == "minecraft-java";
                        return Ok(if port == 25565 || srv_ok { host } else { format!("{host}:{port}") });
                    }
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
                anyhow::bail!("playit.gg didn't assign an address in time")
            }
            "upnp" => {
                step("Looking for your router (UPnP)");
                upnp_add(s.port).await
            }
            _ => anyhow::bail!("Unknown tunnel type"),
        }
    }.await;
    match addr {
        Ok(a) => {
            s.tunnel.provider = provider; s.tunnel.enabled = true; s.tunnel.address = a.clone(); s.save().es()?;
            emit("tunnel", json!({"state": "live", "id": id, "address": a}));
            Ok(crate::server::view(s))
        }
        Err(e) => {
            emit("tunnel", json!({"state": "error", "id": id, "message": e.to_string()}));
            Err(e.to_string())
        }
    }
}

pub async fn disable(id: &str) -> anyhow::Result<()> {
    let mut s = crate::server::load(id)?;
    if s.tunnel.provider == "upnp" { let _ = upnp_remove(s.port).await; }
    s.tunnel.enabled = false;
    s.save()?;
    agent_maybe_stop();
    Ok(())
}

#[tauri::command]
pub async fn tunnel_disable(id: String) -> CmdResult<crate::server::ServerView> {
    disable(&id).await.es()?;
    crate::server::server_get(id)
}

// ---------------- UPnP ----------------

fn local_ip_towards(addr: std::net::SocketAddr) -> Option<std::net::IpAddr> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect(addr).ok()?;
    s.local_addr().ok().map(|a| a.ip())
}

async fn upnp_add(port: u16) -> anyhow::Result<String> {
    use igd_next::aio::tokio::search_gateway;
    let gw = search_gateway(Default::default()).await.map_err(|_| anyhow::anyhow!("No UPnP router found. Turn on UPnP in your router settings or use playit.gg instead."))?;
    let ip = local_ip_towards(gw.addr).ok_or_else(|| anyhow::anyhow!("Couldn't work out this PC's local address"))?;
    gw.add_port(igd_next::PortMappingProtocol::TCP, port, std::net::SocketAddr::new(ip, port), 0, "Aetheris Minecraft server").await
        .map_err(|e| anyhow::anyhow!("Your router refused the port mapping: {e}"))?;
    let ext = gw.get_external_ip().await.map_err(|e| anyhow::anyhow!("Router didn't report a public IP: {e}"))?;
    Ok(if port == 25565 { ext.to_string() } else { format!("{ext}:{port}") })
}

pub async fn upnp_remove(port: u16) -> anyhow::Result<()> {
    use igd_next::aio::tokio::search_gateway;
    let gw = search_gateway(Default::default()).await?;
    gw.remove_port(igd_next::PortMappingProtocol::TCP, port).await?;
    Ok(())
}
