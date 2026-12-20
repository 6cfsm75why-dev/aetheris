//! Minecraft versions and mod loaders: Mojang's manifest, Fabric/Quilt profiles, NeoForge/Forge
//! installers, and installing a version's libraries, natives, client jar and assets.

use crate::tasks::{download_all, Dl, Task};
use crate::util::*;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub const MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const LIBRARIES_URL: &str = "https://libraries.minecraft.net/";
const RESOURCES_URL: &str = "https://resources.download.minecraft.net/";

#[derive(Serialize, Clone)]
pub struct McVersion {
    pub id: String,
    pub kind: String,
    pub released: String,
}

// ---------------- manifest ----------------

pub async fn manifest(force: bool) -> anyhow::Result<Value> {
    let cache = versions_dir().join("version_manifest_v2.json");
    let fresh = std::fs::metadata(&cache)
        .and_then(|m| m.modified())
        .map(|t| t.elapsed().map(|e| e.as_secs() < 1800).unwrap_or(false))
        .unwrap_or(false);
    if fresh && !force {
        if let Ok(v) = read_json::<Value>(&cache) { return Ok(v); }
    }
    match get_json::<Value>(MANIFEST_URL).await {
        Ok(v) => { let _ = write_json(&cache, &v); Ok(v) }
        Err(e) => read_json::<Value>(&cache).map_err(|_| e), // offline: use the cached copy
    }
}

#[tauri::command]
pub async fn mc_versions(snapshots: bool) -> CmdResult<Vec<McVersion>> {
    let m = manifest(false).await.es()?;
    Ok(m["versions"].as_array().cloned().unwrap_or_default().iter()
        .filter(|v| snapshots || v["type"] == "release")
        .map(|v| McVersion {
            id: v["id"].as_str().unwrap_or("").into(),
            kind: v["type"].as_str().unwrap_or("").into(),
            released: v["releaseTime"].as_str().unwrap_or("").into(),
        })
        .collect())
}

/// Download (or reuse) versions/<mc>/<mc>.json from Mojang.
pub async fn ensure_vanilla_json(mc: &str) -> anyhow::Result<Value> {
    let path = versions_dir().join(mc).join(format!("{mc}.json"));
    let mut m = manifest(false).await?;
    let mut entry = find_entry(&m, mc);
    if entry.is_none() { m = manifest(true).await?; entry = find_entry(&m, mc); }
    match entry {
        Some(e) => {
            let d = Dl::new(e["url"].as_str().unwrap_or(""), path.clone(), e["sha1"].as_str().map(String::from), None);
            if !(path.exists() && e["sha1"].as_str().map(|h| sha1_file(&path).map(|x| x == h).unwrap_or(false)).unwrap_or(true)) {
                crate::tasks::download_one(&d).await?;
            }
        }
        None if path.exists() => {}
        None => anyhow::bail!("Minecraft {mc} was not found in Mojang's version list"),
    }
    read_json(&path)
}

fn find_entry(m: &Value, id: &str) -> Option<Value> {
    m["versions"].as_array()?.iter().find(|v| v["id"] == id).cloned()
}

// ---------------- loaders ----------------

#[tauri::command]
pub async fn loader_versions(loader: String, mc: String) -> CmdResult<Vec<String>> {
    loader_versions_inner(&loader, &mc).await.es()
}

pub async fn loader_versions_inner(loader: &str, mc: &str) -> anyhow::Result<Vec<String>> {
    match loader {
        "fabric" => {
            let v: Value = get_json(&format!("https://meta.fabricmc.net/v2/versions/loader/{}", urlencoding::encode(mc))).await?;
            Ok(v.as_array().cloned().unwrap_or_default().iter()
                .filter_map(|x| x["loader"]["version"].as_str().map(String::from)).collect())
        }
        "quilt" => {
            let v: Value = get_json(&format!("https://meta.quiltmc.org/v3/versions/loader/{}", urlencoding::encode(mc))).await?;
            Ok(v.as_array().cloned().unwrap_or_default().iter()
                .filter_map(|x| x["loader"]["version"].as_str().map(String::from)).collect())
        }
        "neoforge" => {
            let v: Value = get_json("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge").await?;
            let prefix = neoforge_prefix(mc);
            let mut list: Vec<String> = v["versions"].as_array().cloned().unwrap_or_default().iter()
                .filter_map(|x| x.as_str().map(String::from))
                .filter(|x| x.starts_with(&prefix)).collect();
            list.reverse();
            Ok(list)
        }
        "forge" => {
            let xml = get_text("https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml").await?;
            let re = regex::Regex::new(r"<version>([^<]+)</version>").unwrap();
            let prefix = format!("{mc}-");
            let mut list: Vec<String> = re.captures_iter(&xml)
                .filter_map(|c| c[1].strip_prefix(&prefix).map(String::from)).collect();
            list.reverse();
            Ok(list)
        }
        _ => Ok(vec![]),
    }
}

/// MC 1.21.1 -> NeoForge "21.1.", 1.21 -> "21.0.", year-based 26.1 -> "26.1."
fn neoforge_prefix(mc: &str) -> String {
    if let Some(rest) = mc.strip_prefix("1.") {
        let mut p = rest.split('.');
        let minor = p.next().unwrap_or("0");
        let patch = p.next().unwrap_or("0");
        format!("{minor}.{patch}.")
    } else {
        format!("{mc}.")
    }
}

/// Install the loader's version profile and return the version id to launch.
pub async fn install_loader(loader: &str, mc: &str, loader_version: &str, task: &Arc<Task>) -> anyhow::Result<String> {
    ensure_vanilla_json(mc).await?;
    match loader {
        "vanilla" | "" => Ok(mc.to_string()),
        "fabric" | "quilt" => {
            let lv = if loader_version.is_empty() {
                loader_versions_inner(loader, mc).await?.into_iter().next()
                    .ok_or_else(|| anyhow::anyhow!("{loader} doesn't support Minecraft {mc} yet"))?
            } else { loader_version.to_string() };
            let id = format!("{loader}-loader-{lv}-{mc}");
            let path = versions_dir().join(&id).join(format!("{id}.json"));
            if !path.exists() {
                task.detail(&format!("Fetching {loader} {lv} profile"));
                let url = if loader == "fabric" {
                    format!("https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json", urlencoding::encode(mc), urlencoding::encode(&lv))
                } else {
                    format!("https://meta.quiltmc.org/v3/versions/loader/{}/{}/profile/json", urlencoding::encode(mc), urlencoding::encode(&lv))
                };
                let mut v: Value = get_json(&url).await?;
                v["id"] = json!(id);
                write_json(&path, &v)?;
            }
            Ok(id)
        }
        "neoforge" | "forge" => install_forge_like(loader, mc, loader_version, task).await,
        other => anyhow::bail!("Unknown mod loader: {other}"),
    }
}

pub fn installer_url(loader: &str, mc: &str, lv: &str) -> String {
    if loader == "neoforge" {
        format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{lv}/neoforge-{lv}-installer.jar")
    } else {
        format!("https://maven.minecraftforge.net/net/minecraftforge/forge/{mc}-{lv}/forge-{mc}-{lv}-installer.jar")
    }
}

pub async fn download_installer(loader: &str, mc: &str, loader_version: &str) -> anyhow::Result<(PathBuf, String)> {
    let lv = if loader_version.is_empty() {
        loader_versions_inner(loader, mc).await?.into_iter().next()
            .ok_or_else(|| anyhow::anyhow!("{loader} has no builds for Minecraft {mc}"))?
    } else { loader_version.to_string() };
    let jar = cache_dir().join(format!("{loader}-{mc}-{lv}-installer.jar"));
    if !jar.exists() {
        crate::tasks::download_one(&Dl::new(installer_url(loader, mc, &lv), jar.clone(), None, None)).await?;
    }
    Ok((jar, lv))
}

async fn install_forge_like(loader: &str, mc: &str, loader_version: &str, task: &Arc<Task>) -> anyhow::Result<String> {
    task.detail(&format!("Downloading the {} installer", pretty_loader(loader)));
    let (jar, lv) = download_installer(loader, mc, loader_version).await?;
    // The installer jar contains version.json, whose "id" is the version it will create.
    let id = {
        let f = std::fs::File::open(&jar)?;
        let mut z = zip::ZipArchive::new(f)?;
        let mut s = String::new();
        std::io::Read::read_to_string(&mut z.by_name("version.json")?, &mut s)?;
        serde_json::from_str::<Value>(&s)?["id"].as_str().unwrap_or("").to_string()
    };
    if id.is_empty() { anyhow::bail!("The {} installer is missing its version information", pretty_loader(loader)); }
    if versions_dir().join(&id).join(format!("{id}.json")).exists() {
        return Ok(id);
    }
    let vanilla = ensure_vanilla_json(mc).await?;
    let java = crate::java::ensure(vanilla["javaVersion"]["majorVersion"].as_u64().unwrap_or(17) as u32, task).await?;
    let profiles = data().join("launcher_profiles.json");
    if !profiles.exists() { std::fs::write(&profiles, r#"{"profiles":{}}"#)?; }
    task.detail(&format!("Running the {} {lv} installer (this takes a minute)", pretty_loader(loader)));
    let mut cmd = tokio::process::Command::new(java.bin(false));
    cmd.arg("-jar").arg(&jar).arg("--installClient").arg(data()).current_dir(cache_dir())
        .stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
    no_window(&mut cmd);
    let out = cmd.output().await?;
    if !versions_dir().join(&id).join(format!("{id}.json")).exists() {
        let log = String::from_utf8_lossy(&out.stdout).lines().rev().take(6).collect::<Vec<_>>().join(" | ");
        anyhow::bail!("The {} installer failed: {log}", pretty_loader(loader));
    }
    Ok(id)
}

pub fn pretty_loader(l: &str) -> &'static str {
    match l { "fabric" => "Fabric", "quilt" => "Quilt", "neoforge" => "NeoForge", "forge" => "Forge", _ => "Vanilla" }
}

// ---------------- resolving and installing a version ----------------

pub fn load_version(id: &str) -> anyhow::Result<Value> {
    let p = versions_dir().join(id).join(format!("{id}.json"));
    read_json(&p).map_err(|_| anyhow::anyhow!("Version {id} is not installed"))
}

/// Load a version JSON and merge in its `inheritsFrom` parents (child entries win).
pub fn resolve(id: &str) -> anyhow::Result<Value> {
    let v = load_version(id)?;
    match v["inheritsFrom"].as_str() {
        Some(parent) => Ok(merge(&v, &resolve(parent)?)),
        None => Ok(v),
    }
}

/// The root (vanilla) id of a version, whose jar is the client jar.
pub fn base_id(id: &str) -> String {
    match load_version(id).ok().and_then(|v| v["inheritsFrom"].as_str().map(String::from)) {
        Some(p) => base_id(&p),
        None => id.to_string(),
    }
}

fn merge(child: &Value, parent: &Value) -> Value {
    let mut out = parent.clone();
    if let (Some(o), Some(c)) = (out.as_object_mut(), child.as_object()) {
        for (k, v) in c {
            match k.as_str() {
                "libraries" | "arguments" | "inheritsFrom" => {}
                _ => { o.insert(k.clone(), v.clone()); }
            }
        }
        let mut libs = child["libraries"].as_array().cloned().unwrap_or_default();
        libs.extend(parent["libraries"].as_array().cloned().unwrap_or_default());
        o.insert("libraries".into(), Value::Array(libs));
        let mut args = parent["arguments"].clone();
        for kind in ["game", "jvm"] {
            let mut a = parent["arguments"][kind].as_array().cloned().unwrap_or_default();
            a.extend(child["arguments"][kind].as_array().cloned().unwrap_or_default());
            if !a.is_empty() {
                if !args.is_object() { args = json!({}); }
                args[kind] = Value::Array(a);
            }
        }
        if args.is_object() { o.insert("arguments".into(), args); }
        o.remove("inheritsFrom");
    }
    out
}

pub fn rules_allow(rules: &Value, features: &HashMap<&str, bool>) -> bool {
    let Some(arr) = rules.as_array() else { return true };
    let mut allow = false;
    for r in arr {
        let action = r["action"].as_str() == Some("allow");
        let mut matches = true;
        if let Some(n) = r["os"]["name"].as_str() { if n != os_name() { matches = false; } }
        if let Some(a) = r["os"]["arch"].as_str() { if a == "x86" && cfg!(target_pointer_width = "64") { matches = false; } }
        if let Some(f) = r["features"].as_object() {
            for (k, v) in f {
                if features.get(k.as_str()).copied().unwrap_or(false) != v.as_bool().unwrap_or(false) { matches = false; }
            }
        }
        if matches { allow = action; }
    }
    allow
}

/// "group:artifact:version[:classifier][@ext]" -> relative path in the libraries folder.
pub fn maven_path(name: &str) -> Option<String> {
    let (coords, ext) = match name.split_once('@') { Some((c, e)) => (c, e), None => (name, "jar") };
    let p: Vec<&str> = coords.split(':').collect();
    if p.len() < 3 { return None; }
    let (g, a, v) = (p[0].replace('.', "/"), p[1], p[2]);
    let file = match p.get(3) { Some(c) => format!("{a}-{v}-{c}.{ext}"), None => format!("{a}-{v}.{ext}") };
    Some(format!("{g}/{a}/{v}/{file}"))
}

fn lib_key(name: &str) -> String {
    let p: Vec<&str> = name.split('@').next().unwrap_or(name).split(':').collect();
    match p.len() { 0..=2 => name.to_string(), 3 => format!("{}:{}", p[0], p[1]), _ => format!("{}:{}:{}", p[0], p[1], p[3]) }
}

pub struct LibFiles {
    pub downloads: Vec<Dl>,
    pub classpath: Vec<PathBuf>,
    pub natives: Vec<(PathBuf, Vec<String>)>, // jar + extract excludes
    pub missing_local: Vec<String>,
}

pub fn library_files(v: &Value) -> LibFiles {
    let features = HashMap::new();
    let mut seen = HashSet::new();
    let mut out = LibFiles { downloads: vec![], classpath: vec![], natives: vec![], missing_local: vec![] };
    let libdir = libraries_dir();
    for lib in v["libraries"].as_array().cloned().unwrap_or_default() {
        if !rules_allow(&lib["rules"], &features) { continue; }
        let name = lib["name"].as_str().unwrap_or("");
        // Main artifact
        let art = &lib["downloads"]["artifact"];
        let has_natives = lib["natives"].is_object();
        let key = lib_key(name);
        if art.is_object() {
            let path = art["path"].as_str().map(String::from).or_else(|| maven_path(name));
            if let Some(rel) = path {
                let full = libdir.join(&rel);
                let url = art["url"].as_str().unwrap_or("");
                if url.is_empty() {
                    if !full.exists() { out.missing_local.push(rel.clone()); }
                } else {
                    out.downloads.push(Dl::new(url, full.clone(), art["sha1"].as_str().map(String::from), art["size"].as_u64()));
                }
                if seen.insert(key.clone()) { out.classpath.push(full); }
            }
        } else if !has_natives || lib["downloads"].is_null() {
            // Fabric/Quilt style: name + maven base url
            if let Some(rel) = maven_path(name) {
                let base = lib["url"].as_str().unwrap_or(LIBRARIES_URL);
                let base = if base.ends_with('/') { base.to_string() } else { format!("{base}/") };
                let full = libdir.join(&rel);
                out.downloads.push(Dl::new(format!("{base}{rel}"), full.clone(), lib["sha1"].as_str().map(String::from), lib["size"].as_u64()));
                if seen.insert(key.clone()) { out.classpath.push(full); }
            }
        }
        // Legacy natives (pre-1.19): classifier jar extracted into the natives folder
        if has_natives {
            if let Some(cls) = lib["natives"][os_name()].as_str() {
                let cls = cls.replace("${arch}", if cfg!(target_pointer_width = "64") { "64" } else { "32" });
                let c = &lib["downloads"]["classifiers"][&cls];
                let rel = c["path"].as_str().map(String::from).or_else(|| maven_path(&format!("{name}:{cls}")));
                if let Some(rel) = rel {
                    let full = libdir.join(&rel);
                    let url = c["url"].as_str().map(String::from)
                        .unwrap_or_else(|| format!("{}{}", lib["url"].as_str().unwrap_or(LIBRARIES_URL), rel));
                    out.downloads.push(Dl::new(url, full.clone(), c["sha1"].as_str().map(String::from), c["size"].as_u64()));
                    let excl = lib["extract"]["exclude"].as_array().cloned().unwrap_or_default()
                        .iter().filter_map(|x| x.as_str().map(String::from)).collect();
                    out.natives.push((full, excl));
                }
            }
        }
    }
    out
}

pub fn client_jar_path(id: &str) -> PathBuf {
    let b = base_id(id);
    versions_dir().join(&b).join(format!("{b}.jar"))
}

pub fn natives_dir(id: &str) -> PathBuf {
    versions_dir().join(id).join("natives")
}

/// Download everything a version needs to start. Safe to call every launch (only fetches what's missing).
pub async fn install_version(id: &str, task: &Arc<Task>) -> anyhow::Result<Value> {
    let v = resolve(id)?;
    let libs = library_files(&v);
    if !libs.missing_local.is_empty() {
        anyhow::bail!("{} library files are missing. Try 'Repair' on this instance.", libs.missing_local.len());
    }
    let mut files = libs.downloads.clone();
    // client jar
    let client = &v["downloads"]["client"];
    if client.is_object() {
        files.push(Dl::new(client["url"].as_str().unwrap_or(""), client_jar_path(id), client["sha1"].as_str().map(String::from), client["size"].as_u64()));
    }
    // log4j config
    let logf = &v["logging"]["client"]["file"];
    if logf.is_object() {
        let p = assets_dir().join("log_configs").join(logf["id"].as_str().unwrap_or("client.xml"));
        files.push(Dl::new(logf["url"].as_str().unwrap_or(""), p, logf["sha1"].as_str().map(String::from), logf["size"].as_u64()));
    }
    download_all(files, task, "Downloading libraries").await?;

    // assets
    let ai = &v["assetIndex"];
    if ai.is_object() {
        let aid = ai["id"].as_str().unwrap_or("legacy");
        let ipath = assets_dir().join("indexes").join(format!("{aid}.json"));
        crate::tasks::download_all(vec![Dl::new(ai["url"].as_str().unwrap_or(""), ipath.clone(), ai["sha1"].as_str().map(String::from), ai["size"].as_u64())], task, "Asset index").await?;
        let index: Value = read_json(&ipath)?;
        let mut assets = vec![];
        if let Some(objs) = index["objects"].as_object() {
            for (_, o) in objs {
                let h = o["hash"].as_str().unwrap_or("");
                if h.len() < 2 { continue; }
                let p = assets_dir().join("objects").join(&h[..2]).join(h);
                let mut d = Dl::new(format!("{RESOURCES_URL}{}/{h}", &h[..2]), p, Some(h.to_string()), o["size"].as_u64());
                d.trust_existing = true;
                assets.push(d);
            }
        }
        download_all(assets, task, "Downloading assets").await?;
    }

    // legacy natives
    if !libs.natives.is_empty() {
        let nd = natives_dir(id);
        let list = libs.natives.clone();
        tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
            std::fs::create_dir_all(&nd)?;
            for (jar, excl) in list {
                let f = std::fs::File::open(&jar)?;
                let mut z = zip::ZipArchive::new(f)?;
                for i in 0..z.len() {
                    let mut e = z.by_index(i)?;
                    let name = e.name().to_string();
                    if e.is_dir() || excl.iter().any(|x| name.starts_with(x.as_str())) || name.starts_with("META-INF/") { continue; }
                    let Some(out) = safe_join(&nd, &name) else { continue };
                    if let Some(d) = out.parent() { std::fs::create_dir_all(d)?; }
                    let mut w = std::fs::File::create(&out)?;
                    std::io::copy(&mut e, &mut w)?;
                }
            }
            Ok(())
        }).await??;
    }
    Ok(v)
}

/// Pre-1.7 asset layouts: copy hashed objects to their real names.
pub fn prepare_legacy_assets(v: &Value, game_dir: &Path) -> anyhow::Result<Option<PathBuf>> {
    let aid = v["assetIndex"]["id"].as_str().unwrap_or("");
    let ipath = assets_dir().join("indexes").join(format!("{aid}.json"));
    let Ok(index) = read_json::<Value>(&ipath) else { return Ok(None) };
    let virt = index["virtual"].as_bool().unwrap_or(false);
    let map_res = index["map_to_resources"].as_bool().unwrap_or(false);
    if !virt && !map_res { return Ok(None); }
    let target = if map_res { game_dir.join("resources") } else { assets_dir().join("virtual").join(aid) };
    if let Some(objs) = index["objects"].as_object() {
        for (name, o) in objs {
            let h = o["hash"].as_str().unwrap_or("");
            if h.len() < 2 { continue; }
            let src = assets_dir().join("objects").join(&h[..2]).join(h);
            if let Some(dst) = safe_join(&target, name) {
                if !dst.exists() {
                    if let Some(d) = dst.parent() { std::fs::create_dir_all(d)?; }
                    let _ = std::fs::copy(&src, &dst);
                }
            }
        }
    }
    Ok(Some(target))
}
