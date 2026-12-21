//! Installing an instance's files and launching the game, with live logs.

use crate::instances::{self, Instance};
use crate::tasks::Task;
use crate::util::*;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};

#[derive(Clone, Serialize)]
pub struct LogLine {
    pub id: u64,
    pub instance: String,
    pub t: u64,
    pub lvl: String,
    pub src: String,
    pub msg: String,
}

#[derive(Clone, Serialize)]
pub struct GameEvent {
    pub id: String,
    pub state: String, // installing | starting | running | stopped | crashed | error
    pub message: String,
    pub code: Option<i32>,
    pub analysis: Option<crate::crash::Analysis>,
}

static RUNNING: Mutex<Option<HashMap<String, tokio::sync::mpsc::Sender<()>>>> = Mutex::new(None);
static INSTALLING: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static LOGS: Mutex<Option<HashMap<String, VecDeque<LogLine>>>> = Mutex::new(None);
static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

pub fn is_running(id: &str) -> bool {
    RUNNING.lock().unwrap().as_ref().map(|m| m.contains_key(id)).unwrap_or(false)
}

pub fn push_log(instance: &str, lvl: &str, src: &str, msg: &str, t: Option<u64>) {
    let line = LogLine {
        id: SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
        instance: instance.into(), t: t.unwrap_or_else(now_ms), lvl: lvl.into(), src: src.into(), msg: msg.into(),
    };
    {
        let mut g = LOGS.lock().unwrap();
        let q = g.get_or_insert_with(HashMap::new).entry(instance.to_string()).or_default();
        q.push_back(line.clone());
        while q.len() > 8000 { q.pop_front(); }
    }
    emit("game-log", line);
}

pub fn logs_of(id: &str) -> Vec<LogLine> {
    LOGS.lock().unwrap().as_ref().and_then(|m| m.get(id)).map(|q| q.iter().cloned().collect()).unwrap_or_default()
}

#[tauri::command]
pub fn game_logs(id: String) -> Vec<LogLine> {
    let v = logs_of(&id);
    if !v.is_empty() { return v; }
    // Nothing this session: show the last saved log so the console isn't empty after a restart.
    let Ok(i) = instances::load(&id) else { return v };
    let Ok(s) = std::fs::read_to_string(i.dir().join("last-session.log")) else { return v };
    for l in s.lines() {
        let (lvl, rest) = l.split_once('\t').unwrap_or(("INFO", l));
        let (src, msg) = rest.split_once('\t').unwrap_or(("", rest));
        let lvl = lvl.to_string(); let src = src.to_string(); let msg = msg.to_string();
        let line = LogLine { id: SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed), instance: id.clone(), t: 0, lvl, src, msg };
        LOGS.lock().unwrap().get_or_insert_with(HashMap::new).entry(id.clone()).or_default().push_back(line);
    }
    logs_of(&id)
}

#[tauri::command]
pub fn game_logs_clear(id: String) {
    if let Some(m) = LOGS.lock().unwrap().as_mut() { m.remove(&id); }
}

fn game_event(id: &str, state: &str, message: &str) {
    emit("game", GameEvent { id: id.into(), state: state.into(), message: message.into(), code: None, analysis: None });
}

// ---------------- install ----------------

/// Install loader + game files + Java for an instance. Returns the resolved version JSON.
pub async fn install(id: &str, force_loader: bool) -> anyhow::Result<(Instance, Value, crate::java::JavaRuntime)> {
    {
        let mut g = INSTALLING.lock().unwrap();
        let s = g.get_or_insert_with(HashSet::new);
        if !s.insert(id.to_string()) { anyhow::bail!("This instance is already being installed"); }
    }
    let r = install_inner(id, force_loader).await;
    INSTALLING.lock().unwrap().as_mut().map(|s| s.remove(id));
    r
}

async fn install_inner(id: &str, force_loader: bool) -> anyhow::Result<(Instance, Value, crate::java::JavaRuntime)> {
    let mut inst = instances::load(id)?;
    let task = Task::new("install", Some(id), &format!("{} · Minecraft {}", inst.name, inst.mc),
        &format!("{} {}", crate::versions::pretty_loader(&inst.loader), inst.mc));
    let r: anyhow::Result<(Value, crate::java::JavaRuntime)> = async {
        if inst.version_id.is_empty() || force_loader || crate::versions::load_version(&inst.version_id).is_err() {
            inst.version_id = crate::versions::install_loader(&inst.loader, &inst.mc, &inst.loader_version, &task).await?;
            if inst.loader_version.is_empty() {
                inst.loader_version = inst.version_id.split('-').nth(2).unwrap_or("").to_string();
                if inst.loader == "neoforge" { inst.loader_version = inst.version_id.trim_start_matches("neoforge-").to_string(); }
            }
            inst.save()?;
        }
        let v = crate::versions::install_version(&inst.version_id, &task).await?;
        let java = match &inst.java_home {
            Some(h) if !h.is_empty() => crate::java::detect().into_iter().find(|r| &r.home == h)
                .ok_or_else(|| anyhow::anyhow!("The Java chosen for this instance is no longer installed"))?,
            _ => crate::java::ensure(required_java(&v, &inst.mc), &task).await?,
        };
        Ok((v, java))
    }.await;
    match r {
        Ok((v, java)) => {
            inst.installed = true;
            inst.save()?;
            task.finish();
            Ok((inst, v, java))
        }
        Err(e) => { task.fail(&e.to_string()); Err(e) }
    }
}

pub fn required_java(v: &Value, mc: &str) -> u32 {
    v["javaVersion"]["majorVersion"].as_u64().map(|x| x as u32).unwrap_or_else(|| {
        if mc_at_least(mc, 1, 20, 5) { 21 } else if mc_at_least(mc, 1, 17, 0) { 17 } else { 8 }
    })
}

#[tauri::command]
pub async fn instance_install(id: String, repair: Option<bool>) -> CmdResult<instances::InstanceView> {
    if repair.unwrap_or(false) {
        if let Ok(i) = instances::load(&id) {
            if !i.version_id.is_empty() { let _ = std::fs::remove_dir_all(crate::versions::natives_dir(&i.version_id)); }
        }
    }
    install(&id, repair.unwrap_or(false)).await.es()?;
    Ok(instances::view(instances::load(&id).es()?))
}

// ---------------- arguments ----------------

pub fn preset_flags(preset: &str, java_major: u32) -> Vec<String> {
    let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
    match preset {
        "vanilla" if java_major >= 21 => {
            let mut f = s(&["-XX:+UseZGC", "-XX:+DisableExplicitGC"]);
            if java_major < 24 { f.insert(1, "-XX:+ZGenerational".into()); }
            f
        }
        "vanilla" => s(&["-XX:+UseG1GC", "-XX:MaxGCPauseMillis=100", "-XX:+DisableExplicitGC"]),
        "potato" => s(&["-XX:+UseG1GC", "-XX:MaxGCPauseMillis=50", "-XX:G1HeapRegionSize=4M", "-XX:+UseStringDeduplication", "-XX:+DisableExplicitGC", "-Xss1M"]),
        _ => s(&["-XX:+UseG1GC", "-XX:+ParallelRefProcEnabled", "-XX:MaxGCPauseMillis=200", "-XX:+UnlockExperimentalVMOptions",
            "-XX:+DisableExplicitGC", "-XX:+AlwaysPreTouch", "-XX:G1NewSizePercent=30", "-XX:G1MaxNewSizePercent=40",
            "-XX:G1HeapRegionSize=8M", "-XX:G1ReservePercent=20", "-XX:G1HeapWastePercent=5", "-XX:G1MixedGCCountTarget=4",
            "-XX:InitiatingHeapOccupancyPercent=15", "-XX:G1MixedGCLiveThresholdPercent=90",
            "-XX:SurvivorRatio=32", "-XX:+PerfDisableSharedMem", "-XX:MaxTenuringThreshold=1"])
            .into_iter()
            // This flag was removed in Java 20; Java refuses to start if it's given.
            .chain(if java_major < 20 { vec!["-XX:G1RSetUpdatingPauseIntervalPercent=5".to_string()] } else { vec![] })
            .collect(),
    }
}

pub fn memory_and_flags(inst: &Instance, java_major: u32) -> Vec<String> {
    if let Some(c) = &inst.custom_args {
        if !c.trim().is_empty() { return c.split_whitespace().map(String::from).collect(); }
    }
    let ram = inst.ram.max(1);
    let mut v = vec![format!("-Xms{}G", (ram / 2).max(1)), format!("-Xmx{ram}G")];
    v.extend(preset_flags(&inst.preset, java_major));
    v
}

/// Exposed so the Tuner shows the exact flags that will be used.
#[tauri::command]
pub fn jvm_args_preview(id: String) -> CmdResult<String> {
    let i = instances::load(&id).es()?;
    let major = crate::versions::resolve(&i.version_id).map(|v| crate::java::normalize_major(required_java(&v, &i.mc)))
        .unwrap_or_else(|_| crate::java::normalize_major(if mc_at_least(&i.mc, 1, 20, 5) { 21 } else if mc_at_least(&i.mc, 1, 17, 0) { 17 } else { 8 }));
    let mut c = i.clone();
    c.custom_args = None;
    Ok(memory_and_flags(&c, major).join(" "))
}

fn subst(s: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = s.to_string();
    for (k, v) in vars { out = out.replace(&format!("${{{k}}}"), v); }
    out
}

fn collect_args(arr: &Value, vars: &HashMap<&str, String>) -> Vec<String> {
    let feats = HashMap::new();
    let mut out = vec![];
    for a in arr.as_array().cloned().unwrap_or_default() {
        if let Some(s) = a.as_str() { out.push(subst(s, vars)); continue; }
        if !crate::versions::rules_allow(&a["rules"], &feats) { continue; }
        match &a["value"] {
            Value::String(s) => out.push(subst(s, vars)),
            Value::Array(xs) => for x in xs { if let Some(s) = x.as_str() { out.push(subst(s, vars)); } },
            _ => {}
        }
    }
    out
}

pub fn build_command(inst: &Instance, v: &Value, java: &crate::java::JavaRuntime, sess: &crate::auth::Session, extra_jvm: &[String]) -> anyhow::Result<Vec<String>> {
    let game_dir = inst.game_dir();
    std::fs::create_dir_all(&game_dir)?;
    let libs = crate::versions::library_files(v);
    let mut cp: Vec<String> = libs.classpath.iter().map(|p| p.to_string_lossy().to_string()).collect();
    let client = crate::versions::client_jar_path(&inst.version_id).to_string_lossy().to_string();
    if !cp.contains(&client) { cp.push(client); }
    let sep = if cfg!(windows) { ";" } else { ":" };
    let natives = crate::versions::natives_dir(&inst.version_id);
    std::fs::create_dir_all(&natives)?;
    let legacy_assets = crate::versions::prepare_legacy_assets(v, &game_dir)?;
    let assets_root = assets_dir().to_string_lossy().to_string();
    let mut vars: HashMap<&str, String> = HashMap::new();
    vars.insert("auth_player_name", sess.name.clone());
    vars.insert("version_name", inst.version_id.clone());
    vars.insert("game_directory", game_dir.to_string_lossy().into());
    vars.insert("assets_root", assets_root.clone());
    vars.insert("assets_index_name", v["assetIndex"]["id"].as_str().unwrap_or("legacy").into());
    vars.insert("auth_uuid", sess.uuid.clone());
    vars.insert("auth_access_token", sess.token.clone());
    vars.insert("auth_session", format!("token:{}:{}", sess.token, sess.uuid));
    vars.insert("clientid", crate::settings::get().client_id());
    vars.insert("auth_xuid", sess.xuid.clone());
    vars.insert("user_type", sess.user_type.clone());
    vars.insert("version_type", v["type"].as_str().unwrap_or("release").into());
    vars.insert("user_properties", "{}".into());
    vars.insert("game_assets", legacy_assets.map(|p| p.to_string_lossy().to_string()).unwrap_or(assets_root));
    vars.insert("natives_directory", natives.to_string_lossy().into());
    vars.insert("launcher_name", "aetheris".into());
    vars.insert("launcher_version", VERSION.into());
    vars.insert("classpath", cp.join(sep));
    vars.insert("classpath_separator", sep.into());
    vars.insert("library_directory", libraries_dir().to_string_lossy().into());
    vars.insert("resolution_width", "1280".into());
    vars.insert("resolution_height", "720".into());

    let mut cmd = vec![java.bin(true).to_string_lossy().to_string()];
    cmd.extend(memory_and_flags(inst, java.major));
    cmd.extend(extra_jvm.iter().cloned());
    cmd.push("-Dlog4j2.formatMsgNoLookups=true".into());
    if let Some(arg) = v["logging"]["client"]["argument"].as_str() {
        let f = v["logging"]["client"]["file"]["id"].as_str().unwrap_or("client.xml");
        let p = assets_dir().join("log_configs").join(f);
        if p.exists() { cmd.push(arg.replace("${path}", &p.to_string_lossy())); }
    }
    if v["arguments"]["jvm"].is_array() {
        cmd.extend(collect_args(&v["arguments"]["jvm"], &vars));
    } else {
        cmd.push(subst("-Djava.library.path=${natives_directory}", &vars));
        cmd.push("-cp".into());
        cmd.push(vars["classpath"].clone());
    }
    cmd.push(v["mainClass"].as_str().ok_or_else(|| anyhow::anyhow!("version has no main class"))?.to_string());
    if v["arguments"]["game"].is_array() {
        cmd.extend(collect_args(&v["arguments"]["game"], &vars));
    } else if let Some(s) = v["minecraftArguments"].as_str() {
        cmd.extend(s.split(' ').filter(|x| !x.is_empty()).map(|x| subst(x, &vars)));
    }
    Ok(cmd)
}

// ---------------- launching ----------------

#[tauri::command]
pub async fn launch_instance(id: String) -> CmdResult<()> {
    if is_running(&id) { return Err("This instance is already running.".into()); }
    let acc = crate::auth::active().ok_or("Add a Minecraft account first (top right).")?;
    game_event(&id, "installing", "Checking game files");
    let res = async {
        let (inst, v, java) = install(&id, false).await.map_err(|e| e.to_string())?;
        game_event(&id, "starting", "Signing in");
        let sess = crate::auth::session(&acc).await?;
        let (run_inst, run_v, extra, note) = with_selfie(&inst, v).await;
        let cmd = build_command(&run_inst, &run_v, &java, &sess, &extra).map_err(|e| e.to_string())?;
        spawn_game(inst, cmd, sess.token, note).await.map_err(|e| e.to_string())
    }.await;
    if let Err(e) = &res {
        emit("game", GameEvent { id: id.clone(), state: "error".into(), message: e.clone(), code: None, analysis: None });
    }
    res
}

/// Add Selfie mode when it's on and this instance can have it. Vanilla instances start through Fabric for this;
/// if that can't be set up (offline, say), the game still starts normally, just without selfie mode.
async fn with_selfie(inst: &Instance, v: Value) -> (Instance, Value, Vec<String>, Option<(&'static str, String)>) {
    let Some(plan) = crate::selfie::plan(inst) else { return (inst.clone(), v, vec![], None) };
    crate::selfie::write_config(inst);
    let key = crate::selfie::clean_key(&crate::settings::get().selfie_key);
    if !plan.via_fabric {
        return (inst.clone(), v, crate::selfie::jvm_args(&plan), Some(("INFO", format!("Selfie mode is on: press {key} in game"))));
    }
    let task = Task::new("install", Some(&inst.id), &format!("{} · Selfie mode", inst.name), "Setting up selfie mode");
    let r: anyhow::Result<(String, Value)> = async {
        let id = crate::versions::install_loader("fabric", &inst.mc, "", &task).await?;
        let fv = crate::versions::install_version(&id, &task).await?;
        Ok((id, fv))
    }.await;
    match r {
        Ok((id, fv)) => {
            task.finish();
            let mut run = inst.clone();
            run.version_id = id;
            (run, fv, crate::selfie::jvm_args(&plan), Some(("INFO", format!("Selfie mode is on: press {key} in game"))))
        }
        Err(e) => {
            task.fail(&e.to_string());
            (inst.clone(), v, vec![], Some(("WARN", format!("Selfie mode couldn't be set up this time ({e}); starting without it"))))
        }
    }
}

async fn spawn_game(inst: Instance, cmd: Vec<String>, token: String, note: Option<(&'static str, String)>) -> anyhow::Result<()> {
    let id = inst.id.clone();
    game_logs_clear(id.clone());
    push_log(&id, "INFO", "Aetheris", &format!("Launching {} ({}) with Java from {}", inst.name, inst.version_id, cmd[0]), None);
    if let Some((lvl, msg)) = note { push_log(&id, lvl, "Aetheris", &msg, None); }
    let mut c = tokio::process::Command::new(&cmd[0]);
    c.args(&cmd[1..]).current_dir(inst.game_dir())
        .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
    no_window(&mut c);
    let mut child = c.spawn().map_err(|e| anyhow::anyhow!("Could not start Java: {e}"))?;
    let (tx, mut rx) = tokio::sync::mpsc::channel::<()>(1);
    RUNNING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.clone(), tx);
    game_event(&id, "running", "");
    if !crate::settings::get().keep_open {
        use tauri::Manager;
        if let Some(w) = app().get_webview_window("main") { let _ = w.minimize(); }
    }

    // Hide the access token if a mod prints it. Offline accounts use a dummy token ("0"), so skip those.
    let redact = Arc::new(if token.len() > 20 { token } else { "\u{1}\u{1}no-token\u{1}".to_string() });
    let parser = Arc::new(Mutex::new(XmlLog::default()));
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let (id1, id2, r1, r2, p1) = (id.clone(), id.clone(), redact.clone(), redact.clone(), parser.clone());
    let t_out = tokio::spawn(async move {
        let mut lines = BufReader::new(out).lines();
        while let Ok(Some(l)) = lines.next_line().await { p1.lock().unwrap().feed(&id1, &l.replace(r1.as_str(), "••••••")); }
    });
    let t_err = tokio::spawn(async move {
        let mut lines = BufReader::new(err).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            let l = l.replace(r2.as_str(), "••••••");
            let lvl = if l.contains("Exception") || l.contains("Error") || l.starts_with("\tat ") { "ERROR" } else { "WARN" };
            push_log(&id2, lvl, "stderr", &l, None);
        }
    });
    let started = std::time::Instant::now();
    tokio::spawn(async move {
        let mut killed = false;
        let status = tokio::select! {
            s = child.wait() => s,
            _ = rx.recv() => { killed = true; let _ = child.kill().await; child.wait().await }
        };
        let _ = t_out.await;
        let _ = t_err.await;
        RUNNING.lock().unwrap().as_mut().map(|m| m.remove(&id));
        let code = status.ok().and_then(|s| s.code());
        let lines = logs_of(&id);
        let crash_report = lines.iter().any(|l| l.msg.contains("---- Minecraft Crash Report ----") || l.msg.contains("#@!@# Game crashed!"));
        let crashed = !killed && (code.unwrap_or(0) != 0 || crash_report);
        let mut inst = instances::load(&id).unwrap_or(inst);
        inst.playtime_sec += started.elapsed().as_secs();
        inst.last_played = Some(now_ms());
        inst.last_crashed = crashed;
        let _ = inst.save();
        let saved: String = lines.iter().rev().take(4000).rev().map(|l| format!("{}\t{}\t{}\n", l.lvl, l.src, l.msg)).collect();
        let _ = std::fs::write(inst.dir().join("last-session.log"), saved);
        push_log(&id, "INFO", "Aetheris", &format!("Game exited with code {} after {}s", code.map(|c| c.to_string()).unwrap_or("?".into()), started.elapsed().as_secs()), None);
        let analysis = if crashed { Some(crate::crash::analyze(&inst, &logs_of(&id), code)) } else { None };
        emit("game", GameEvent {
            id: id.clone(), state: if crashed { "crashed".into() } else { "stopped".into() },
            message: String::new(), code, analysis,
        });
    });
    Ok(())
}

#[tauri::command]
pub fn stop_instance(id: String) -> CmdResult<()> {
    let tx = RUNNING.lock().unwrap().as_ref().and_then(|m| m.get(&id).cloned());
    match tx { Some(t) => { let _ = t.try_send(()); Ok(()) } None => Err("Not running".into()) }
}

pub fn stop_all() {
    if let Some(m) = RUNNING.lock().unwrap().as_ref() { for t in m.values() { let _ = t.try_send(()); } }
}

// ---------------- log4j XML parsing ----------------
// Mojang's log config prints <log4j:Event> XML to stdout so launchers can read levels reliably.

#[derive(Default)]
struct XmlLog { buf: Option<String> }

impl XmlLog {
    fn feed(&mut self, inst: &str, line: &str) {
        if let Some(b) = &mut self.buf {
            b.push_str(line);
            b.push('\n');
            if line.contains("</log4j:Event>") {
                let ev = self.buf.take().unwrap();
                parse_event(inst, &ev);
            }
            return;
        }
        if line.trim_start().starts_with("<log4j:Event") {
            if line.contains("</log4j:Event>") { parse_event(inst, line); } else { self.buf = Some(format!("{line}\n")); }
            return;
        }
        plain_line(inst, line);
    }
}

fn attr(s: &str, name: &str) -> String {
    let key = format!("{name}=\"");
    s.find(&key).and_then(|i| s[i + key.len()..].split('"').next()).unwrap_or("").to_string()
}

fn cdata(s: &str, tag: &str) -> Option<String> {
    let start = s.find(&format!("<log4j:{tag}>"))?;
    let rest = &s[start..];
    let a = rest.find("<![CDATA[")? + 9;
    let b = rest.find("]]>")?;
    Some(rest[a..b].to_string())
}

fn parse_event(inst: &str, ev: &str) {
    let lvl = match attr(ev, "level").as_str() { "WARN" => "WARN", "ERROR" | "FATAL" => "ERROR", "DEBUG" | "TRACE" => "DEBUG", _ => "INFO" };
    let thread = attr(ev, "thread");
    let t = attr(ev, "timestamp").parse::<u64>().ok();
    if let Some(m) = cdata(ev, "Message") {
        for (i, l) in m.lines().enumerate() { push_log(inst, lvl, &thread, l, t.map(|x| x + i as u64 * 0)); }
    }
    if let Some(th) = cdata(ev, "Throwable") {
        for l in th.lines() { push_log(inst, "ERROR", &thread, l, t); }
    }
}

fn plain_line(inst: &str, line: &str) {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| regex::Regex::new(r"^\[[^\]]+\] \[([^\]/]+)/(INFO|WARN|ERROR|DEBUG|FATAL|TRACE)\](?: \[[^\]]*\])?:? ?(.*)$").unwrap());
    if let Some(c) = re.captures(line) {
        let lvl = match &c[2] { "FATAL" => "ERROR", "TRACE" => "DEBUG", x => x };
        push_log(inst, lvl, &c[1], &c[3], None);
    } else if !line.trim().is_empty() {
        let lvl = if line.starts_with("\tat ") || line.contains("Exception") { "ERROR" } else { "INFO" };
        push_log(inst, lvl, "", line, None);
    }
}
