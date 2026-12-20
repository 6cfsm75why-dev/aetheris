//! Instances: each is a folder with instance.json and its own game directory.

use crate::util::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::Read;
use std::path::{Path, PathBuf};

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct PackInfo {
    pub project_id: String,
    pub version_id: String,
    pub version_number: String,
    pub title: String,
    pub icon_url: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub mc: String,
    /// vanilla | fabric | quilt | neoforge | forge
    pub loader: String,
    pub loader_version: String,
    /// Version id to launch once installed (e.g. "fabric-loader-0.16.9-1.21.1")
    pub version_id: String,
    pub installed: bool,
    pub icon: String,
    pub c1: String,
    pub c2: String,
    pub ram: u32,
    pub preset: String,
    pub custom_args: Option<String>,
    pub java_home: Option<String>,
    pub playtime_sec: u64,
    pub last_played: Option<u64>,
    pub created: u64,
    pub last_crashed: bool,
    pub pack: Option<PackInfo>,
    pub desc: String,
}

impl Default for Instance {
    fn default() -> Self {
        Instance {
            id: String::new(), name: String::new(), mc: String::new(), loader: "vanilla".into(),
            loader_version: String::new(), version_id: String::new(), installed: false,
            icon: "Compass".into(), c1: "#06B6D4".into(), c2: "#1E3A8A".into(), ram: 4,
            preset: "vanilla".into(), custom_args: None, java_home: None, playtime_sec: 0,
            last_played: None, created: 0, last_crashed: false, pack: None, desc: String::new(),
        }
    }
}

impl Instance {
    pub fn dir(&self) -> PathBuf { instances_dir().join(&self.id) }
    pub fn game_dir(&self) -> PathBuf { self.dir().join("minecraft") }
    pub fn save(&self) -> anyhow::Result<()> { write_json(&self.dir().join("instance.json"), self) }
}

pub fn load(id: &str) -> anyhow::Result<Instance> {
    read_json(&instances_dir().join(id).join("instance.json")).map_err(|_| anyhow::anyhow!("Instance not found"))
}

#[derive(Serialize)]
pub struct InstanceView {
    #[serde(flatten)]
    pub inst: Instance,
    pub mod_count: usize,
    pub running: bool,
}

pub fn view(i: Instance) -> InstanceView {
    let mods = dir_size_count(&i.game_dir().join("mods"), ".jar");
    let running = crate::launch::is_running(&i.id);
    InstanceView { inst: i, mod_count: mods, running }
}

#[tauri::command]
pub fn instances_list() -> Vec<InstanceView> {
    let mut v: Vec<Instance> = std::fs::read_dir(instances_dir()).map(|rd| {
        rd.flatten().filter_map(|e| read_json::<Instance>(&e.path().join("instance.json")).ok()).collect()
    }).unwrap_or_default();
    v.sort_by(|a, b| b.last_played.unwrap_or(b.created).cmp(&a.last_played.unwrap_or(a.created)));
    v.into_iter().map(view).collect()
}

#[derive(Deserialize)]
pub struct NewInstance {
    pub name: String,
    pub mc: String,
    pub loader: String,
    #[serde(default)]
    pub loader_version: String,
    pub icon: String,
    pub c1: String,
    pub c2: String,
    pub ram: u32,
    #[serde(default)]
    pub desc: String,
}

pub fn create(n: NewInstance) -> anyhow::Result<Instance> {
    let name = n.name.trim();
    if name.is_empty() { anyhow::bail!("Please give the instance a name"); }
    let i = Instance {
        id: new_id(),
        name: name.to_string(),
        mc: n.mc,
        loader: n.loader.to_lowercase(),
        loader_version: n.loader_version,
        icon: n.icon, c1: n.c1, c2: n.c2,
        ram: n.ram.clamp(1, 64),
        preset: if n.ram >= 8 { "heavy".into() } else { "vanilla".into() },
        created: now_ms(),
        desc: n.desc,
        ..Default::default()
    };
    std::fs::create_dir_all(i.game_dir().join("mods"))?;
    i.save()?;
    Ok(i)
}

#[tauri::command]
pub fn instance_create(data: NewInstance) -> CmdResult<InstanceView> {
    create(data).map(view).es()
}

/// Update editable fields. Unknown fields are ignored.
#[tauri::command]
pub fn instance_update(id: String, patch: Value) -> CmdResult<InstanceView> {
    let mut i = load(&id).es()?;
    let mut v = serde_json::to_value(&i).es()?;
    let allowed = ["name", "icon", "c1", "c2", "ram", "preset", "custom_args", "java_home", "desc"];
    if let (Some(o), Some(p)) = (v.as_object_mut(), patch.as_object()) {
        for (k, val) in p {
            if allowed.contains(&k.as_str()) { o.insert(k.clone(), val.clone()); }
        }
    }
    i = serde_json::from_value(v).es()?;
    i.ram = i.ram.clamp(1, 64);
    i.save().es()?;
    Ok(view(i))
}

#[tauri::command]
pub fn instance_delete(id: String) -> CmdResult<()> {
    if crate::launch::is_running(&id) { return Err("Stop the game before deleting this instance.".into()); }
    let i = load(&id).es()?;
    std::fs::remove_dir_all(i.dir()).es()
}

#[tauri::command]
pub fn open_path(kind: String, id: Option<String>) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let p = match kind.as_str() {
        "instance" => load(id.as_deref().unwrap_or("")).es()?.game_dir(),
        "mods" => { let g = load(id.as_deref().unwrap_or("")).es()?.game_dir().join("mods"); let _ = std::fs::create_dir_all(&g); g }
        "server" => servers_dir().join(id.unwrap_or_default()),
        "logs" => data().join("logs"),
        _ => data().to_path_buf(),
    };
    app().opener().open_path(p.to_string_lossy().to_string(), None::<&str>).es()
}

#[tauri::command]
pub fn open_url(url: String) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("Only web links can be opened".into()); }
    app().opener().open_url(url, None::<&str>).es()
}

// ---------------- mods in an instance ----------------

#[derive(Clone, Serialize, Default)]
pub struct ModFile {
    pub file: String,
    pub enabled: bool,
    pub id: String,
    pub name: String,
    pub version: String,
    pub loader: String,
    pub depends: Vec<String>,
    pub provides: Vec<String>,
    pub size: u64,
}

pub fn read_mod_jar(path: &Path) -> ModFile {
    let file = path.file_name().unwrap_or_default().to_string_lossy().to_string();
    let mut m = ModFile {
        enabled: !file.ends_with(".disabled"),
        size: std::fs::metadata(path).map(|x| x.len()).unwrap_or(0),
        name: file.trim_end_matches(".disabled").trim_end_matches(".jar").to_string(),
        file,
        loader: "unknown".into(),
        ..Default::default()
    };
    let Ok(f) = std::fs::File::open(path) else { return m };
    let Ok(mut z) = zip::ZipArchive::new(f) else { return m };
    let mut read = |n: &str| -> Option<String> {
        let mut s = String::new();
        z.by_name(n).ok()?.read_to_string(&mut s).ok()?;
        Some(s)
    };
    if let Some(s) = read("fabric.mod.json") {
        m.loader = "fabric".into();
        let clean: String = s.chars().filter(|c| *c != '\n' && *c != '\r' && *c != '\t').collect();
        if let Ok(v) = serde_json::from_str::<Value>(&clean) {
            m.id = v["id"].as_str().unwrap_or("").into();
            m.name = v["name"].as_str().unwrap_or(&m.id).into();
            m.version = v["version"].as_str().unwrap_or("").into();
            if let Some(d) = v["depends"].as_object() { m.depends = d.keys().cloned().collect(); }
            if let Some(p) = v["provides"].as_array() { m.provides = p.iter().filter_map(|x| x.as_str().map(String::from)).collect(); }
        } else if let Some(c) = regex::Regex::new(r#""id"\s*:\s*"([^"]+)""#).unwrap().captures(&s) {
            m.id = c[1].to_string();
        }
    } else if let Some(s) = read("quilt.mod.json") {
        m.loader = "quilt".into();
        if let Ok(v) = serde_json::from_str::<Value>(&s) {
            let q = &v["quilt_loader"];
            m.id = q["id"].as_str().unwrap_or("").into();
            m.version = q["version"].as_str().unwrap_or("").into();
            m.name = q["metadata"]["name"].as_str().unwrap_or(&m.id).into();
            m.depends = q["depends"].as_array().cloned().unwrap_or_default().iter()
                .filter_map(|d| d.as_str().map(String::from).or_else(|| d["id"].as_str().map(String::from))).collect();
            m.provides = q["provides"].as_array().cloned().unwrap_or_default().iter()
                .filter_map(|d| d.as_str().map(String::from).or_else(|| d["id"].as_str().map(String::from))).collect();
        }
    } else if let Some((s, l)) = read("META-INF/neoforge.mods.toml").map(|s| (s, "neoforge")).or_else(|| read("META-INF/mods.toml").map(|s| (s, "forge"))) {
        m.loader = l.into();
        if let Ok(v) = s.parse::<toml::Table>() {
            if let Some(first) = v.get("mods").and_then(|x| x.as_array()).and_then(|a| a.first()) {
                m.id = first.get("modId").and_then(|x| x.as_str()).unwrap_or("").into();
                m.name = first.get("displayName").and_then(|x| x.as_str()).unwrap_or(&m.id).into();
                let ver = first.get("version").and_then(|x| x.as_str()).unwrap_or("");
                m.version = if ver.contains("${") { String::new() } else { ver.into() };
            }
            if let Some(deps) = v.get("dependencies").and_then(|d| d.get(&m.id)).and_then(|d| d.as_array()) {
                for d in deps {
                    let required = d.get("mandatory").and_then(|x| x.as_bool()).unwrap_or(false)
                        || d.get("type").and_then(|x| x.as_str()) == Some("required");
                    if required {
                        if let Some(id) = d.get("modId").and_then(|x| x.as_str()) { m.depends.push(id.into()); }
                    }
                }
            }
        }
    }
    m
}

pub fn list_mods_of(i: &Instance) -> Vec<ModFile> {
    let dir = i.game_dir().join("mods");
    let mut v: Vec<ModFile> = std::fs::read_dir(&dir).map(|rd| rd.flatten()
        .filter(|e| { let n = e.file_name().to_string_lossy().to_string(); n.ends_with(".jar") || n.ends_with(".jar.disabled") })
        .map(|e| read_mod_jar(&e.path())).collect()).unwrap_or_default();
    v.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    v
}

#[tauri::command]
pub async fn mods_list(id: String) -> CmdResult<Vec<ModFile>> {
    let i = load(&id).es()?;
    tokio::task::spawn_blocking(move || list_mods_of(&i)).await.es()
}

pub fn set_mod_enabled(i: &Instance, file: &str, enabled: bool) -> anyhow::Result<String> {
    let dir = i.game_dir().join("mods");
    let src = safe_join(&dir, file).ok_or_else(|| anyhow::anyhow!("bad file name"))?;
    let base = file.trim_end_matches(".disabled");
    let new = if enabled { base.to_string() } else { format!("{base}.disabled") };
    if new != file { std::fs::rename(&src, dir.join(&new))?; }
    Ok(new)
}

#[tauri::command]
pub fn mod_toggle(id: String, file: String, enabled: bool) -> CmdResult<String> {
    let i = load(&id).es()?;
    set_mod_enabled(&i, &file, enabled).es()
}

#[tauri::command]
pub fn mod_delete(id: String, file: String) -> CmdResult<()> {
    let i = load(&id).es()?;
    let p = safe_join(&i.game_dir().join("mods"), &file).ok_or("bad file name")?;
    std::fs::remove_file(p).es()?;
    crate::content::forget_file(&i, &file);
    Ok(())
}
