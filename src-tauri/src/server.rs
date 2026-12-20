//! Hosting Minecraft servers: install, start/stop, console, players, metrics, server.properties.

use crate::tasks::{Dl, Task};
use crate::util::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct TunnelCfg {
    /// "playit" | "upnp" | ""
    pub provider: String,
    pub enabled: bool,
    pub playit_tunnel_id: String,
    pub address: String,
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Server {
    pub id: String,
    pub name: String,
    pub mc: String,
    pub loader: String,
    pub loader_version: String,
    pub port: u16,
    pub ram: u32,
    pub created: u64,
    pub eula: bool,
    pub installed: bool,
    /// Arguments after the java executable and memory flags, e.g. ["-jar","server.jar","nogui"]
    pub launch: Vec<String>,
    pub java_major: u32,
    pub instance_from: Option<String>,
    pub tunnel: TunnelCfg,
    pub icon: String,
}

impl Server {
    pub fn dir(&self) -> PathBuf { servers_dir().join(&self.id) }
    pub fn save(&self) -> anyhow::Result<()> { write_json(&self.dir().join("server.json"), self) }
}

pub fn load(id: &str) -> anyhow::Result<Server> {
    read_json(&servers_dir().join(id).join("server.json")).map_err(|_| anyhow::anyhow!("Server not found"))
}

#[derive(Clone, Serialize)]
pub struct Player { pub name: String, pub joined: u64, pub op: bool }

#[derive(Default)]
struct Runtime {
    status: String, // starting | online | stopping
    pid: u32,
    stdin: Option<tokio::sync::mpsc::Sender<String>>,
    kill: Option<tokio::sync::mpsc::Sender<()>>,
    started: u64,
    players: Vec<(String, u64)>,
    mspt: Option<f64>,
    lag: u32,
    hide_until: u64,
}

static RT: Mutex<Option<HashMap<String, Runtime>>> = Mutex::new(None);
static LOGS: Mutex<Option<HashMap<String, Vec<crate::launch::LogLine>>>> = Mutex::new(None);
static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

fn rt<R>(f: impl FnOnce(&mut HashMap<String, Runtime>) -> R) -> R {
    let mut g = RT.lock().unwrap();
    f(g.get_or_insert_with(HashMap::new))
}

fn slog(id: &str, lvl: &str, src: &str, msg: &str) {
    let line = crate::launch::LogLine { id: SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed), instance: id.into(), t: now_ms(), lvl: lvl.into(), src: src.into(), msg: msg.into() };
    {
        let mut g = LOGS.lock().unwrap();
        let v = g.get_or_insert_with(HashMap::new).entry(id.into()).or_default();
        v.push(line.clone());
        if v.len() > 5000 { v.drain(..1000); }
    }
    emit("server-log", line);
}

fn status_event(id: &str, status: &str, message: &str) {
    emit("server", serde_json::json!({"id": id, "status": status, "message": message}));
}

pub fn is_running(id: &str) -> bool { rt(|m| m.contains_key(id)) }

// ---------------- views ----------------

#[derive(Serialize)]
pub struct ServerView {
    #[serde(flatten)]
    pub server: Server,
    pub status: String,
    pub players: Vec<Player>,
    pub cpu: f32,
    pub ram_gb: f32,
    pub mspt: Option<f64>,
    pub uptime_ms: u64,
    pub lag: u32,
    pub whitelist: Vec<String>,
    pub mod_count: usize,
    pub max_players: u32,
}

fn names_in(path: PathBuf) -> Vec<String> {
    read_json::<Vec<Value>>(&path).unwrap_or_default().iter().filter_map(|x| x["name"].as_str().map(String::from)).collect()
}

static SYS: Mutex<Option<sysinfo::System>> = Mutex::new(None);

fn proc_stats(pid: u32) -> (f32, f32) {
    use sysinfo::{Pid, ProcessesToUpdate};
    let mut g = SYS.lock().unwrap();
    if g.is_none() { *g = sysinfo::System::new().ok(); }
    let Some(sys) = g.as_mut() else { return (0.0, 0.0) };
    let p = Pid::from_u32(pid);
    sys.refresh_processes(ProcessesToUpdate::Some(&[p]), true);
    let cpus = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1) as f32;
    sys.process(p).map(|pr| (pr.cpu_usage() / cpus, pr.memory() as f32 / 1073741824.0)).unwrap_or((0.0, 0.0))
}

pub fn view(s: Server) -> ServerView {
    let ops = names_in(s.dir().join("ops.json"));
    let whitelist = names_in(s.dir().join("whitelist.json"));
    let (status, pid, players, mspt, started, lag) = rt(|m| match m.get(&s.id) {
        Some(r) => (r.status.clone(), r.pid, r.players.clone(), r.mspt, r.started, r.lag),
        None => (if s.installed { "offline".into() } else { "not-installed".into() }, 0, vec![], None, 0, 0),
    });
    let (cpu, ram) = if pid > 0 { proc_stats(pid) } else { (0.0, 0.0) };
    let mod_count = dir_size_count(&s.dir().join("mods"), ".jar");
    let max_players = read_properties(&s).iter().find(|(k, _)| k == "max-players").and_then(|(_, v)| v.trim().parse().ok()).unwrap_or(20);
    ServerView {
        players: players.into_iter().map(|(n, j)| Player { op: ops.contains(&n), name: n, joined: j }).collect(),
        status, cpu, ram_gb: ram, mspt, uptime_ms: if started > 0 { now_ms() - started } else { 0 }, lag, whitelist, mod_count, max_players,
        server: s,
    }
}

#[tauri::command]
pub fn servers_list() -> Vec<ServerView> {
    let mut v: Vec<Server> = std::fs::read_dir(servers_dir()).map(|rd| rd.flatten()
        .filter_map(|e| read_json::<Server>(&e.path().join("server.json")).ok()).collect()).unwrap_or_default();
    v.sort_by_key(|s| s.created);
    v.into_iter().map(view).collect()
}

#[tauri::command]
pub fn server_get(id: String) -> CmdResult<ServerView> { load(&id).map(view).es() }

#[tauri::command]
pub fn server_logs(id: String) -> Vec<crate::launch::LogLine> {
    LOGS.lock().unwrap().as_ref().and_then(|m| m.get(&id).cloned()).unwrap_or_default()
}

// ---------------- create / install ----------------

#[derive(Deserialize)]
pub struct NewServer {
    pub name: String,
    pub mc: String,
    pub loader: String,
    #[serde(default)]
    pub loader_version: String,
    pub port: u16,
    pub ram: u32,
    pub instance_from: Option<String>,
    #[serde(default)]
    pub icon: String,
}

#[tauri::command]
pub async fn server_create(data: NewServer) -> CmdResult<ServerView> {
    let name = data.name.trim().to_string();
    if name.is_empty() { return Err("Give the server a name".into()); }
    let s = Server {
        id: new_id(), name, mc: data.mc, loader: data.loader.to_lowercase(), loader_version: data.loader_version,
        port: if data.port == 0 { 25565 } else { data.port }, ram: data.ram.clamp(1, 32), created: now_ms(),
        instance_from: data.instance_from.clone(), icon: if data.icon.is_empty() { "Server".into() } else { data.icon },
        ..Default::default()
    };
    std::fs::create_dir_all(s.dir()).es()?;
    write_properties(&s, &[
        ("server-port", s.port.to_string()), ("motd", format!("{} - hosted with Aetheris", s.name)), ("max-players", "10".into()),
        ("difficulty", "normal".into()), ("gamemode", "survival".into()), ("view-distance", "10".into()), ("pvp", "true".into()),
        ("white-list", "false".into()), ("online-mode", "true".into()), ("enable-command-block", "false".into()),
    ]).es()?;
    if let Some(iid) = &data.instance_from {
        if let Ok(i) = crate::instances::load(iid) {
            for f in ["mods", "config"] {
                let src = i.game_dir().join(f);
                if src.exists() { copy_dir(&src, &s.dir().join(f)).es()?; }
            }
            // Mods for the client only (shaders, minimaps...) often crash servers: drop the obvious ones.
            if let Ok(rd) = std::fs::read_dir(s.dir().join("mods")) {
                for e in rd.flatten() {
                    let n = e.file_name().to_string_lossy().to_lowercase();
                    if ["iris", "oculus", "sodium", "embeddium", "rubidium", "xaero", "journeymap", "fresh", "entityculling", "modmenu", "zoomify", "continuity"].iter().any(|k| n.starts_with(k)) {
                        let _ = std::fs::rename(e.path(), e.path().with_extension("jar.client-only"));
                    }
                }
            }
        }
    }
    s.save().es()?;
    let id = s.id.clone();
    tokio::spawn(async move { let _ = install(&id).await; });
    Ok(view(s))
}

#[tauri::command]
pub async fn server_install(id: String) -> CmdResult<ServerView> {
    install(&id).await?;
    server_get(id)
}

async fn install(id: &str) -> CmdResult<()> {
    let mut s = load(id).es()?;
    let task = Task::new("server", Some(id), &format!("{} server", s.name), "Preparing");
    status_event(id, "installing", "");
    let r: anyhow::Result<()> = async {
        let v = crate::versions::ensure_vanilla_json(&s.mc).await?;
        s.java_major = crate::java::normalize_major(crate::launch::required_java(&v, &s.mc));
        let java = crate::java::ensure(s.java_major, &task).await?;
        let dir = s.dir();
        let server_dl = &v["downloads"]["server"];
        let vanilla_jar = || -> anyhow::Result<Dl> {
            if !server_dl.is_object() { anyhow::bail!("Mojang doesn't publish a server for {}", s.mc); }
            Ok(Dl::new(server_dl["url"].as_str().unwrap_or(""), dir.join("server.jar"), server_dl["sha1"].as_str().map(String::from), server_dl["size"].as_u64()))
        };
        match s.loader.as_str() {
            "vanilla" | "" => {
                crate::tasks::download_all(vec![vanilla_jar()?], &task, "Downloading server.jar").await?;
                s.launch = vec!["-jar".into(), "server.jar".into(), "nogui".into()];
            }
            "fabric" => {
                let lv = if s.loader_version.is_empty() { crate::versions::loader_versions_inner("fabric", &s.mc).await?.into_iter().next().ok_or_else(|| anyhow::anyhow!("Fabric doesn't support {} yet", s.mc))? } else { s.loader_version.clone() };
                let inst: Value = get_json("https://meta.fabricmc.net/v2/versions/installer").await?;
                let iv = inst.as_array().and_then(|a| a.iter().find(|x| x["stable"].as_bool().unwrap_or(false)).or(a.first()))
                    .and_then(|x| x["version"].as_str()).unwrap_or("1.0.1").to_string();
                let u = format!("https://meta.fabricmc.net/v2/versions/loader/{}/{lv}/{iv}/server/jar", s.mc);
                crate::tasks::download_all(vec![vanilla_jar()?, Dl::new(u, dir.join("fabric-server-launch.jar"), None, None)], &task, "Downloading Fabric server").await?;
                s.loader_version = lv;
                s.launch = vec!["-jar".into(), "fabric-server-launch.jar".into(), "nogui".into()];
            }
            "neoforge" | "forge" => {
                task.detail(&format!("Downloading the {} installer", crate::versions::pretty_loader(&s.loader)));
                let (jar, lv) = crate::versions::download_installer(&s.loader, &s.mc, &s.loader_version).await?;
                task.detail(&format!("Installing {} {lv} server (takes a minute)", crate::versions::pretty_loader(&s.loader)));
                let mut c = tokio::process::Command::new(java.bin(false));
                c.arg("-jar").arg(&jar).arg("--installServer").arg(&dir).current_dir(&dir)
                    .stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
                no_window(&mut c);
                let out = c.output().await?;
                s.loader_version = lv;
                let args_name = if cfg!(windows) { "win_args.txt" } else { "unix_args.txt" };
                let found = find_file(&dir.join("libraries"), args_name);
                s.launch = match found {
                    Some(p) => vec![format!("@{}", p.strip_prefix(&dir).unwrap_or(&p).to_string_lossy().replace('\\', "/")), "nogui".into()],
                    None => {
                        let jar = std::fs::read_dir(&dir)?.flatten().map(|e| e.file_name().to_string_lossy().to_string())
                            .find(|n| (n.starts_with("forge-") || n.starts_with("neoforge-")) && n.ends_with(".jar") && !n.contains("installer"));
                        match jar {
                            Some(j) => vec!["-jar".into(), j, "nogui".into()],
                            None => anyhow::bail!("The {} installer failed: {}", crate::versions::pretty_loader(&s.loader),
                                String::from_utf8_lossy(&out.stdout).lines().rev().take(4).collect::<Vec<_>>().join(" | ")),
                        }
                    }
                };
            }
            other => anyhow::bail!("{other} servers aren't supported"),
        }
        s.installed = true;
        s.save()?;
        Ok(())
    }.await;
    match r {
        Ok(()) => { task.finish(); status_event(id, "offline", "Installed"); Ok(()) }
        Err(e) => { task.fail(&e.to_string()); status_event(id, "error", &e.to_string()); Err(e.to_string()) }
    }
}

fn find_file(dir: &std::path::Path, name: &str) -> Option<PathBuf> {
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let p = e.path();
        if p.is_dir() { if let Some(f) = find_file(&p, name) { return Some(f); } }
        else if e.file_name() == name { return Some(p); }
    }
    None
}

#[tauri::command]
pub fn server_accept_eula(id: String) -> CmdResult<()> {
    let mut s = load(&id).es()?;
    std::fs::write(s.dir().join("eula.txt"), "# Accepted in Aetheris by the user. https://aka.ms/MinecraftEULA\neula=true\n").es()?;
    s.eula = true;
    s.save().es()
}

#[tauri::command]
pub async fn server_delete(id: String) -> CmdResult<()> {
    if is_running(&id) { return Err("Stop the server first.".into()); }
    let s = load(&id).es()?;
    if s.tunnel.enabled { let _ = crate::tunnel::disable(&id).await; }
    std::fs::remove_dir_all(s.dir()).es()
}

// ---------------- server.properties ----------------

pub fn read_properties(s: &Server) -> Vec<(String, String)> {
    std::fs::read_to_string(s.dir().join("server.properties")).unwrap_or_default().lines()
        .filter(|l| !l.starts_with('#'))
        .filter_map(|l| l.split_once('=').map(|(k, v)| (k.trim().to_string(), v.to_string()))).collect()
}

fn write_properties(s: &Server, set: &[(&str, String)]) -> anyhow::Result<()> {
    let mut props = read_properties(s);
    for (k, v) in set {
        let v = v.replace(['\n', '\r'], " ");
        match props.iter_mut().find(|(pk, _)| pk == k) { Some(p) => p.1 = v, None => props.push((k.to_string(), v)) }
    }
    let body: String = props.iter().map(|(k, v)| format!("{k}={v}\n")).collect();
    std::fs::write(s.dir().join("server.properties"), format!("#Minecraft server properties (edited by Aetheris)\n{body}"))?;
    Ok(())
}

#[tauri::command]
pub fn server_properties(id: String) -> CmdResult<HashMap<String, String>> {
    Ok(read_properties(&load(&id).es()?).into_iter().collect())
}

#[tauri::command]
pub fn server_set_properties(id: String, props: HashMap<String, String>, ram: Option<u32>, name: Option<String>) -> CmdResult<ServerView> {
    let mut s = load(&id).es()?;
    let allowed = ["max-players", "difficulty", "gamemode", "view-distance", "simulation-distance", "pvp", "white-list", "online-mode", "enable-command-block", "motd", "server-port", "spawn-protection", "allow-flight", "hardcore", "level-seed"];
    let set: Vec<(&str, String)> = props.iter().filter(|(k, _)| allowed.contains(&k.as_str())).map(|(k, v)| (allowed.iter().find(|a| **a == k).copied().unwrap(), v.clone())).collect();
    write_properties(&s, &set).es()?;
    if let Some(p) = props.get("server-port").and_then(|p| p.parse::<u16>().ok()) { s.port = p; }
    if let Some(r) = ram { s.ram = r.clamp(1, 32); }
    if let Some(n) = name.filter(|n| !n.trim().is_empty()) { s.name = n.trim().into(); }
    s.save().es()?;
    // whitelist on/off works live
    if let Some(w) = props.get("white-list") { let _ = send(&id, if w == "true" { "whitelist on" } else { "whitelist off" }); }
    Ok(view(s))
}

// ---------------- running ----------------

fn send(id: &str, line: &str) -> Result<(), String> {
    let tx = rt(|m| m.get(id).and_then(|r| r.stdin.clone())).ok_or("The server isn't running")?;
    tx.try_send(line.to_string()).map_err(|_| "The server isn't accepting commands".to_string())
}

#[tauri::command]
pub fn server_command(id: String, command: String) -> CmdResult<()> {
    let c = command.trim().trim_start_matches('/').to_string();
    if c.is_empty() { return Ok(()); }
    slog(&id, "CMD", "", &c);
    send(&id, &c)
}

#[tauri::command]
pub async fn server_start(id: String) -> CmdResult<()> {
    if is_running(&id) { return Err("Already running".into()); }
    let s = load(&id).es()?;
    if !s.installed { return Err("The server is still installing.".into()); }
    if !s.eula { return Err("EULA".into()); }
    if std::net::TcpListener::bind(("0.0.0.0", s.port)).is_err() {
        return Err(format!("Port {} is already in use. Stop the other server or change the port.", s.port));
    }
    let task = Task::new("server", Some(&id), &format!("Starting {}", s.name), "Checking Java");
    let java = match crate::java::ensure(s.java_major.max(8), &task).await { Ok(j) => { task.finish(); j } Err(e) => { task.fail(&e.to_string()); return Err(e.to_string()); } };
    let mut args = vec![format!("-Xms{}G", (s.ram / 2).max(1)), format!("-Xmx{}G", s.ram)];
    args.extend(crate::launch::preset_flags("heavy", java.major));
    args.extend(s.launch.iter().cloned());
    let mut c = tokio::process::Command::new(java.bin(false));
    c.args(&args).current_dir(s.dir()).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
    no_window(&mut c);
    let mut child = c.spawn().map_err(|e| format!("Could not start Java: {e}"))?;
    let pid = child.id().unwrap_or(0);
    let (tx, mut rx) = tokio::sync::mpsc::channel::<String>(64);
    let (ktx, mut krx) = tokio::sync::mpsc::channel::<()>(1);
    rt(|m| { m.insert(id.clone(), Runtime { status: "starting".into(), pid, stdin: Some(tx), kill: Some(ktx), started: now_ms(), ..Default::default() }); });
    LOGS.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.clone(), vec![]);
    slog(&id, "INFO", "Aetheris", &format!("Starting {} {} {} with {} GB", s.name, crate::versions::pretty_loader(&s.loader), s.mc, s.ram));
    status_event(&id, "starting", "");

    let mut stdin = child.stdin.take().unwrap();
    tokio::spawn(async move {
        while let Some(line) = rx.recv().await {
            if stdin.write_all(format!("{line}\n").as_bytes()).await.is_err() { break; }
            let _ = stdin.flush().await;
        }
    });
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let id1 = id.clone();
    let tick_ok = mc_at_least(&s.mc, 1, 20, 3) || !s.mc.starts_with("1.");
    tokio::spawn(async move {
        let mut lines = BufReader::new(out).lines();
        while let Ok(Some(l)) = lines.next_line().await { handle_line(&id1, &l, tick_ok); }
    });
    let id2 = id.clone();
    tokio::spawn(async move {
        let mut lines = BufReader::new(err).lines();
        while let Ok(Some(l)) = lines.next_line().await { slog(&id2, "WARN", "stderr", &l); }
    });
    let id3 = id.clone();
    tokio::spawn(async move {
        let status = tokio::select! {
            s = child.wait() => s,
            _ = krx.recv() => { let _ = child.kill().await; child.wait().await }
        };
        let was_stopping = rt(|m| m.get(&id3).map(|r| r.status == "stopping").unwrap_or(false));
        rt(|m| { m.remove(&id3); });
        let code = status.ok().and_then(|s| s.code()).unwrap_or(-1);
        let crashed = code != 0 && !was_stopping;
        slog(&id3, if crashed { "ERROR" } else { "INFO" }, "Aetheris", &format!("Server stopped (exit code {code})"));
        status_event(&id3, if crashed { "crashed" } else { "offline" }, "");
        if let Ok(s) = load(&id3) { if s.tunnel.enabled && s.tunnel.provider == "upnp" { let _ = crate::tunnel::upnp_remove(s.port).await; } }
        crate::tunnel::agent_maybe_stop();
    });
    Ok(())
}

fn handle_line(id: &str, line: &str, tick_ok: bool) {
    static RE: std::sync::OnceLock<(regex::Regex, regex::Regex, regex::Regex, regex::Regex, regex::Regex, regex::Regex, regex::Regex)> = std::sync::OnceLock::new();
    let (main, paper, done, join, left, mspt, hidden) = RE.get_or_init(|| (
        regex::Regex::new(r"^\[[^\]]+\] \[([^\]/]+)/(\w+)\](?: \[[^\]]*\])?:? ?(.*)$").unwrap(),
        regex::Regex::new(r"^\[\d\d:\d\d:\d\d (\w+)\]:? ?(.*)$").unwrap(),
        regex::Regex::new(r"^Done \(([\d.,]+)s\)!").unwrap(),
        regex::Regex::new(r"^([A-Za-z0-9_]{1,16}) joined the game").unwrap(),
        regex::Regex::new(r"^([A-Za-z0-9_]{1,16}) left the game").unwrap(),
        regex::Regex::new(r"Average time per tick: ([\d.]+) ?ms").unwrap(),
        regex::Regex::new(r"^(The game is running|Target tick rate|Average time per tick|Percentiles|The game is (sprinting|frozen|stepping)|P50|Tick rate)").unwrap(),
    ));
    let (src, lvl, msg) = if let Some(c) = main.captures(line) {
        (c[1].to_string(), c[2].to_uppercase(), c[3].to_string())
    } else if let Some(c) = paper.captures(line) {
        (String::new(), c[1].to_uppercase(), c[2].to_string())
    } else {
        (String::new(), if line.contains("Exception") || line.starts_with("\tat ") { "ERROR".into() } else { "INFO".into() }, line.to_string())
    };
    let lvl = match lvl.as_str() { "WARN" | "WARNING" => "WARN", "ERROR" | "FATAL" | "SEVERE" => "ERROR", "DEBUG" | "TRACE" => "DEBUG", _ => "INFO" };
    if let Some(c) = mspt.captures(&msg) {
        let v: f64 = c[1].parse().unwrap_or(0.0);
        rt(|m| if let Some(r) = m.get_mut(id) { r.mspt = Some(v); });
    }
    let hide = rt(|m| m.get(id).map(|r| r.hide_until > now_ms()).unwrap_or(false)) && hidden.is_match(&msg);
    if done.is_match(&msg) {
        rt(|m| if let Some(r) = m.get_mut(id) { r.status = "online".into(); });
        status_event(id, "online", "");
        if tick_ok {
            let id2 = id.to_string();
            tokio::spawn(async move {
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    let online = rt(|m| match m.get_mut(&id2) { Some(r) if r.status == "online" => { r.hide_until = now_ms() + 1500; true } _ => false });
                    if !online { break; }
                    let _ = send(&id2, "tick query");
                }
            });
        }
    }
    if let Some(c) = join.captures(&msg) {
        let n = c[1].to_string();
        rt(|m| if let Some(r) = m.get_mut(id) { r.players.retain(|(x, _)| x != &n); r.players.push((n.clone(), now_ms())); });
        emit("server-player", serde_json::json!({"id": id, "name": n, "joined": true}));
    }
    if let Some(c) = left.captures(&msg) {
        let n = c[1].to_string();
        rt(|m| if let Some(r) = m.get_mut(id) { r.players.retain(|(x, _)| x != &n); });
    }
    if msg.contains("Can't keep up!") { rt(|m| if let Some(r) = m.get_mut(id) { r.lag += 1; }); }
    if !hide { slog(id, lvl, &src, &msg); }
}

#[tauri::command]
pub async fn server_stop(id: String) -> CmdResult<()> {
    stop(&id).await
}

pub async fn stop(id: &str) -> CmdResult<()> {
    let kill = rt(|m| m.get_mut(id).map(|r| { r.status = "stopping".into(); r.kill.clone() }));
    let Some(kill) = kill else { return Err("The server isn't running".into()) };
    status_event(id, "stopping", "");
    let _ = send(id, "stop");
    let id2 = id.to_string();
    tokio::spawn(async move {
        for _ in 0..60 {
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            if !is_running(&id2) { return; }
        }
        if let Some(k) = kill { let _ = k.try_send(()); }
    });
    Ok(())
}

pub async fn stop_all_and_wait() {
    let ids: Vec<String> = rt(|m| m.keys().cloned().collect());
    for id in &ids { let _ = stop(id).await; }
    for _ in 0..40 {
        if rt(|m| m.is_empty()) { break; }
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    }
    rt(|m| for r in m.values() { if let Some(k) = &r.kill { let _ = k.try_send(()); } });
}

/// Add/remove a player from the whitelist. Works while offline too (looks up the UUID from Mojang).
#[tauri::command]
pub async fn server_whitelist(id: String, name: String, add: bool) -> CmdResult<Vec<String>> {
    let s = load(&id).es()?;
    if is_running(&id) {
        send(&id, &format!("whitelist {} {}", if add { "add" } else { "remove" }, name))?;
        tokio::time::sleep(std::time::Duration::from_millis(700)).await;
    } else {
        let p = s.dir().join("whitelist.json");
        let mut list: Vec<Value> = read_json(&p).unwrap_or_default();
        list.retain(|x| x["name"].as_str().map(|n| !n.eq_ignore_ascii_case(&name)).unwrap_or(true));
        if add {
            let prof: Value = get_json(&format!("https://api.mojang.com/users/profiles/minecraft/{}", urlencoding::encode(&name))).await
                .map_err(|_| format!("No Minecraft player called {name}"))?;
            let raw = prof["id"].as_str().unwrap_or("");
            if raw.len() != 32 { return Err(format!("No Minecraft player called {name}")); }
            let uuid = format!("{}-{}-{}-{}-{}", &raw[0..8], &raw[8..12], &raw[12..16], &raw[16..20], &raw[20..]);
            list.push(serde_json::json!({"uuid": uuid, "name": prof["name"]}));
        }
        write_json(&p, &list).es()?;
    }
    Ok(names_in(s.dir().join("whitelist.json")))
}
