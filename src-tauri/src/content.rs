//! Mods, shaders, resource packs and modpacks from Modrinth (and CurseForge with an API key).

use crate::instances::{self, Instance, PackInfo};
use crate::tasks::{download_all, Dl, Task};
use crate::util::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

const MR: &str = "https://api.modrinth.com/v2";
const CF: &str = "https://api.curseforge.com/v1";

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct ContentEntry {
    pub source: String,
    pub project_id: String,
    pub version_id: String,
    pub file: String,
    pub folder: String,
    pub title: String,
}

fn content_path(i: &Instance) -> PathBuf { i.dir().join("content.json") }
pub fn content_map(i: &Instance) -> HashMap<String, ContentEntry> { read_json(&content_path(i)).unwrap_or_default() }
fn save_content(i: &Instance, m: &HashMap<String, ContentEntry>) { let _ = write_json(&content_path(i), m); }

pub fn forget_file(i: &Instance, file: &str) {
    let mut m = content_map(i);
    let base = file.trim_end_matches(".disabled");
    m.retain(|_, e| e.file != base);
    save_content(i, &m);
}

/// Installed project ids for "Installed" badges. Drops entries whose file was deleted by hand.
#[tauri::command]
pub fn content_installed(id: String) -> CmdResult<Vec<ContentEntry>> {
    let i = instances::load(&id).es()?;
    let mut m = content_map(&i);
    let gd = i.game_dir();
    m.retain(|_, e| gd.join(&e.folder).join(&e.file).exists() || gd.join(&e.folder).join(format!("{}.disabled", e.file)).exists());
    save_content(&i, &m);
    Ok(m.into_values().collect())
}

fn mr_loaders(loader: &str) -> Vec<&'static str> {
    match loader { "fabric" => vec!["fabric"], "quilt" => vec!["quilt", "fabric"], "neoforge" => vec!["neoforge"], "forge" => vec!["forge"], _ => vec![] }
}

// ---------------- search ----------------

#[derive(Serialize, Clone)]
pub struct Hit {
    pub source: String,
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub downloads: u64,
    pub icon_url: Option<String>,
    pub categories: Vec<String>,
    pub versions: Vec<String>,
    pub loaders: Vec<String>,
    pub kind: String,
    pub updated: String,
    pub url: String,
}

#[derive(Serialize)]
pub struct SearchResult { pub hits: Vec<Hit>, pub total: u64 }

#[derive(Deserialize)]
pub struct SearchQuery {
    pub source: String,
    pub query: String,
    /// mod | modpack | shader | resourcepack
    pub kind: String,
    pub loader: Option<String>,
    pub version: Option<String>,
    pub category: Option<String>,
    pub sort: String,
    pub offset: u32,
}

const LOADER_TAGS: [&str; 5] = ["fabric", "quilt", "neoforge", "forge", "minecraft"];

#[tauri::command]
pub async fn content_search(q: SearchQuery) -> CmdResult<SearchResult> {
    if q.source == "curseforge" { return cf_search(&q).await.es(); }
    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{}", q.kind)]];
    if let Some(l) = q.loader.as_ref().filter(|l| !l.is_empty() && (q.kind == "mod" || q.kind == "modpack")) {
        facets.push(vec![format!("categories:{l}")]);
    }
    if let Some(v) = q.version.as_ref().filter(|v| !v.is_empty()) { facets.push(vec![format!("versions:{v}")]); }
    if let Some(c) = q.category.as_ref().filter(|c| !c.is_empty()) { facets.push(vec![format!("categories:{c}")]); }
    let index = match q.sort.as_str() { "downloads" => "downloads", "updated" => "updated", "newest" => "newest", "follows" => "follows", _ => "relevance" };
    let u = format!("{MR}/search?query={}&facets={}&index={index}&limit=30&offset={}",
        urlencoding::encode(&q.query), urlencoding::encode(&serde_json::to_string(&facets).unwrap()), q.offset);
    let v: Value = get_json(&u).await.es()?;
    let hits = v["hits"].as_array().cloned().unwrap_or_default().iter().map(|h| {
        let cats: Vec<String> = h["categories"].as_array().cloned().unwrap_or_default().iter().filter_map(|x| x.as_str().map(String::from)).collect();
        Hit {
            source: "modrinth".into(),
            id: h["project_id"].as_str().unwrap_or("").into(),
            slug: h["slug"].as_str().unwrap_or("").into(),
            title: h["title"].as_str().unwrap_or("").into(),
            description: h["description"].as_str().unwrap_or("").into(),
            author: h["author"].as_str().unwrap_or("").into(),
            downloads: h["downloads"].as_u64().unwrap_or(0),
            icon_url: h["icon_url"].as_str().filter(|s| !s.is_empty()).map(String::from),
            loaders: cats.iter().filter(|c| LOADER_TAGS.contains(&c.as_str())).cloned().collect(),
            categories: h["display_categories"].as_array().cloned().unwrap_or_default().iter().filter_map(|x| x.as_str().map(String::from)).filter(|c| !LOADER_TAGS.contains(&c.as_str())).collect(),
            versions: h["versions"].as_array().cloned().unwrap_or_default().iter().filter_map(|x| x.as_str().map(String::from)).collect(),
            kind: h["project_type"].as_str().unwrap_or("").into(),
            updated: h["date_modified"].as_str().unwrap_or("").into(),
            url: format!("https://modrinth.com/{}/{}", h["project_type"].as_str().unwrap_or("mod"), h["slug"].as_str().unwrap_or("")),
        }
    }).collect();
    Ok(SearchResult { hits, total: v["total_hits"].as_u64().unwrap_or(0) })
}

// ---------------- Modrinth install ----------------

fn folder_for(kind: &str) -> anyhow::Result<&'static str> {
    Ok(match kind { "mod" => "mods", "shader" => "shaderpacks", "resourcepack" => "resourcepacks", "datapack" => "datapacks",
        "modpack" => anyhow::bail!("Modpacks are installed as new instances"), _ => "mods" })
}

async fn mr_versions(project: &str, kind: &str, inst: &Instance, strict_version: bool) -> anyhow::Result<Vec<Value>> {
    let mut u = format!("{MR}/project/{project}/version?");
    if kind == "mod" {
        u.push_str(&format!("loaders={}&", urlencoding::encode(&serde_json::to_string(&mr_loaders(&inst.loader)).unwrap())));
    }
    if strict_version { u.push_str(&format!("game_versions={}", urlencoding::encode(&format!("[\"{}\"]", inst.mc)))); }
    Ok(get_json::<Vec<Value>>(&u).await?)
}

/// Install a Modrinth project (and its required dependencies) into an instance.
pub fn mr_install<'a>(inst: &'a Instance, project: &'a str, depth: u32, task: &'a Arc<Task>) -> std::pin::Pin<Box<dyn std::future::Future<Output = anyhow::Result<Vec<String>>> + Send + 'a>> {
    Box::pin(async move {
        let p: Value = get_json(&format!("{MR}/project/{project}")).await?;
        let pid = p["id"].as_str().unwrap_or(project).to_string();
        let kind = p["project_type"].as_str().unwrap_or("mod").to_string();
        let title = p["title"].as_str().unwrap_or(project).to_string();
        let folder = folder_for(&kind)?;
        if kind == "mod" && inst.loader == "vanilla" { anyhow::bail!("{title} is a mod. Vanilla instances can't load mods; create a Fabric or NeoForge instance."); }
        let mut versions = mr_versions(&pid, &kind, inst, true).await?;
        if versions.is_empty() && kind != "mod" { versions = mr_versions(&pid, &kind, inst, false).await?; }
        let Some(ver) = versions.first().cloned() else {
            anyhow::bail!("{title} has no version for {} {}", crate::versions::pretty_loader(&inst.loader), inst.mc);
        };
        let mut map = content_map(inst);
        if map.get(&pid).map(|e| e.version_id == ver["id"].as_str().unwrap_or("")).unwrap_or(false) {
            return Ok(vec![]);
        }
        let files = ver["files"].as_array().cloned().unwrap_or_default();
        let file = files.iter().find(|f| f["primary"].as_bool().unwrap_or(false)).or(files.first()).cloned()
            .ok_or_else(|| anyhow::anyhow!("{title} has no downloadable file"))?;
        let fname = file["filename"].as_str().unwrap_or("download.jar").to_string();
        let dir = inst.game_dir().join(folder);
        let dest = safe_join(&dir, &fname).ok_or_else(|| anyhow::anyhow!("bad file name"))?;
        task.detail(&format!("Downloading {title}"));
        crate::tasks::download_one(&Dl::new(file["url"].as_str().unwrap_or(""), dest, file["hashes"]["sha1"].as_str().map(String::from), file["size"].as_u64())).await?;
        if let Some(old) = map.get(&pid) {
            if old.file != fname { let _ = std::fs::remove_file(dir.join(&old.file)); let _ = std::fs::remove_file(dir.join(format!("{}.disabled", old.file))); }
        }
        map.insert(pid.clone(), ContentEntry { source: "modrinth".into(), project_id: pid.clone(), version_id: ver["id"].as_str().unwrap_or("").into(), file: fname, folder: folder.into(), title: title.clone() });
        save_content(inst, &map);
        let mut done = vec![title];
        if depth < 4 {
            for d in ver["dependencies"].as_array().cloned().unwrap_or_default() {
                if d["dependency_type"] != "required" { continue; }
                let dep_pid = match d["project_id"].as_str() {
                    Some(x) => x.to_string(),
                    None => match d["version_id"].as_str() {
                        Some(vid) => get_json::<Value>(&format!("{MR}/version/{vid}")).await?["project_id"].as_str().unwrap_or("").to_string(),
                        None => continue,
                    },
                };
                if dep_pid.is_empty() || content_map(inst).contains_key(&dep_pid) { continue; }
                match mr_install(inst, &dep_pid, depth + 1, task).await {
                    Ok(mut v) => done.append(&mut v),
                    Err(e) => eprintln!("dependency {dep_pid}: {e}"),
                }
            }
        }
        Ok(done)
    })
}

pub async fn install_by_slug(inst: &Instance, slug: &str) -> anyhow::Result<Vec<String>> {
    let task = Task::new("mod", Some(&inst.id), slug, &format!("→ {}", inst.name));
    match mr_install(inst, slug, 0, &task).await {
        Ok(v) => { task.finish(); Ok(v) }
        Err(e) => { task.fail(&e.to_string()); Err(e) }
    }
}

#[tauri::command]
pub async fn content_install(id: String, source: String, project: String, title: String) -> CmdResult<Vec<String>> {
    let i = instances::load(&id).es()?;
    let task = Task::new("mod", Some(&id), &title, &format!("→ {}", i.name));
    let r = if source == "curseforge" { cf_install(&i, project.parse().unwrap_or(0), 0, &task).await } else { mr_install(&i, &project, 0, &task).await };
    match r {
        Ok(v) => { task.finish(); Ok(v) }
        Err(e) => { task.fail(&e.to_string()); Err(e.to_string()) }
    }
}

// ---------------- CurseForge ----------------

fn cf_key() -> anyhow::Result<String> {
    let k = crate::settings::get().curseforge_key;
    if k.is_empty() { anyhow::bail!("Add a CurseForge API key in Settings to search CurseForge."); }
    Ok(k)
}

async fn cf_get(path: &str) -> anyhow::Result<Value> {
    let res = http().get(url(&format!("{CF}{path}"))).header("x-api-key", cf_key()?).header("Accept", "application/json")
        .timeout(std::time::Duration::from_secs(40)).send().await?;
    if res.status().as_u16() == 403 { anyhow::bail!("CurseForge rejected the API key (HTTP 403). Check it in Settings."); }
    if !res.status().is_success() { anyhow::bail!("CurseForge returned HTTP {}", res.status().as_u16()); }
    Ok(res.json().await?)
}

fn cf_loader(l: &str) -> Option<u32> { match l { "forge" => Some(1), "fabric" => Some(4), "quilt" => Some(5), "neoforge" => Some(6), _ => None } }
fn cf_class(kind: &str) -> u32 { match kind { "modpack" => 4471, "resourcepack" => 12, "shader" => 6552, _ => 6 } }

async fn cf_search(q: &SearchQuery) -> anyhow::Result<SearchResult> {
    let mut path = format!("/mods/search?gameId=432&classId={}&searchFilter={}&pageSize=30&index={}&sortOrder=desc&sortField={}",
        cf_class(&q.kind), urlencoding::encode(&q.query), q.offset,
        match q.sort.as_str() { "downloads" => 6, "updated" => 3, "newest" => 11, _ => 2 });
    if let Some(v) = q.version.as_ref().filter(|v| !v.is_empty()) { path.push_str(&format!("&gameVersion={v}")); }
    if let Some(l) = q.loader.as_deref().and_then(cf_loader) { if q.kind == "mod" { path.push_str(&format!("&modLoaderType={l}")); } }
    let v = cf_get(&path).await?;
    let hits = v["data"].as_array().cloned().unwrap_or_default().iter().map(|m| Hit {
        source: "curseforge".into(),
        id: m["id"].as_u64().unwrap_or(0).to_string(),
        slug: m["slug"].as_str().unwrap_or("").into(),
        title: m["name"].as_str().unwrap_or("").into(),
        description: m["summary"].as_str().unwrap_or("").into(),
        author: m["authors"][0]["name"].as_str().unwrap_or("").into(),
        downloads: m["downloadCount"].as_f64().unwrap_or(0.0) as u64,
        icon_url: m["logo"]["thumbnailUrl"].as_str().map(String::from),
        categories: m["categories"].as_array().cloned().unwrap_or_default().iter().filter_map(|c| c["name"].as_str().map(String::from)).take(3).collect(),
        versions: m["latestFilesIndexes"].as_array().cloned().unwrap_or_default().iter().filter_map(|x| x["gameVersion"].as_str().map(String::from)).collect(),
        loaders: m["latestFilesIndexes"].as_array().cloned().unwrap_or_default().iter().filter_map(|x| match x["modLoader"].as_u64() { Some(1) => Some("forge"), Some(4) => Some("fabric"), Some(5) => Some("quilt"), Some(6) => Some("neoforge"), _ => None }.map(String::from)).collect::<std::collections::BTreeSet<_>>().into_iter().collect(),
        kind: q.kind.clone(),
        updated: m["dateModified"].as_str().unwrap_or("").into(),
        url: m["links"]["websiteUrl"].as_str().unwrap_or("https://www.curseforge.com/minecraft").into(),
    }).collect();
    Ok(SearchResult { hits, total: v["pagination"]["totalCount"].as_u64().unwrap_or(0) })
}

fn cf_install<'a>(inst: &'a Instance, mod_id: u64, depth: u32, task: &'a Arc<Task>) -> std::pin::Pin<Box<dyn std::future::Future<Output = anyhow::Result<Vec<String>>> + Send + 'a>> {
    Box::pin(async move {
        let m = cf_get(&format!("/mods/{mod_id}")).await?["data"].clone();
        let title = m["name"].as_str().unwrap_or("mod").to_string();
        let class = m["classId"].as_u64().unwrap_or(6);
        let folder = match class { 12 => "resourcepacks", 6552 => "shaderpacks", 4471 => anyhow::bail!("CurseForge modpacks can't be installed here yet. Use a Modrinth modpack."), _ => "mods" };
        let mut path = format!("/mods/{mod_id}/files?gameVersion={}&pageSize=30", inst.mc);
        if class == 6 { if let Some(l) = cf_loader(&inst.loader) { path.push_str(&format!("&modLoaderType={l}")); } }
        let files = cf_get(&path).await?["data"].as_array().cloned().unwrap_or_default();
        let mut files = files;
        files.sort_by(|a, b| b["fileDate"].as_str().unwrap_or("").cmp(a["fileDate"].as_str().unwrap_or("")));
        let f = files.iter().find(|f| f["releaseType"] == 1).or(files.first()).cloned()
            .ok_or_else(|| anyhow::anyhow!("{title} has no file for {} {}", crate::versions::pretty_loader(&inst.loader), inst.mc))?;
        let fname = f["fileName"].as_str().unwrap_or("download.jar").to_string();
        let Some(dl) = f["downloadUrl"].as_str() else {
            anyhow::bail!("MANUAL|{}|{title}'s author only allows downloads from the CurseForge website. Download it there and drop it in the mods folder.",
                m["links"]["websiteUrl"].as_str().unwrap_or("https://www.curseforge.com/minecraft"));
        };
        let sha1 = f["hashes"].as_array().and_then(|h| h.iter().find(|x| x["algo"] == 1)).and_then(|x| x["value"].as_str()).map(String::from);
        let dir = inst.game_dir().join(folder);
        task.detail(&format!("Downloading {title}"));
        crate::tasks::download_one(&Dl::new(dl, safe_join(&dir, &fname).ok_or_else(|| anyhow::anyhow!("bad name"))?, sha1, f["fileLength"].as_u64())).await?;
        let pid = format!("cf-{mod_id}");
        let mut map = content_map(inst);
        if let Some(old) = map.get(&pid) { if old.file != fname { let _ = std::fs::remove_file(dir.join(&old.file)); } }
        map.insert(pid.clone(), ContentEntry { source: "curseforge".into(), project_id: pid, version_id: f["id"].to_string(), file: fname, folder: folder.into(), title: title.clone() });
        save_content(inst, &map);
        let mut done = vec![title];
        if depth < 3 {
            for d in f["dependencies"].as_array().cloned().unwrap_or_default() {
                if d["relationType"] != 3 { continue; }
                let dep = d["modId"].as_u64().unwrap_or(0);
                if dep == 0 || content_map(inst).contains_key(&format!("cf-{dep}")) { continue; }
                if let Ok(mut v) = cf_install(inst, dep, depth + 1, task).await { done.append(&mut v); }
            }
        }
        Ok(done)
    })
}

// ---------------- Modpacks (.mrpack) ----------------

const ICONS: [(&str, &str, &str); 6] = [("Rocket", "#06B6D4", "#6366F1"), ("Gem", "#A855F7", "#4C1D95"), ("Flame", "#F97316", "#7C2D12"), ("Leaf", "#10B981", "#065F46"), ("Sword", "#EF4444", "#7F1D1D"), ("Compass", "#06B6D4", "#1E3A8A")];

#[tauri::command]
pub async fn modpack_install(project: String, title: String) -> CmdResult<String> {
    let task = Task::new("pack", Some(&project), &title, "Fetching modpack");
    let r: anyhow::Result<String> = async {
        let p: Value = get_json(&format!("{MR}/project/{project}")).await?;
        let versions: Vec<Value> = get_json(&format!("{MR}/project/{project}/version")).await?;
        let v = versions.first().ok_or_else(|| anyhow::anyhow!("This modpack has no versions"))?;
        let f = v["files"].as_array().and_then(|fs| fs.iter().find(|f| f["primary"].as_bool().unwrap_or(false)).or(fs.first())).cloned()
            .ok_or_else(|| anyhow::anyhow!("No .mrpack file"))?;
        let path = cache_dir().join(format!("{}.mrpack", v["id"].as_str().unwrap_or("pack")));
        task.detail("Downloading modpack file");
        crate::tasks::download_one(&Dl::new(f["url"].as_str().unwrap_or(""), path.clone(), f["hashes"]["sha1"].as_str().map(String::from), None)).await?;
        let info = PackInfo {
            project_id: p["id"].as_str().unwrap_or(&project).into(), version_id: v["id"].as_str().unwrap_or("").into(),
            version_number: v["version_number"].as_str().unwrap_or("").into(), title: p["title"].as_str().unwrap_or(&title).into(),
            icon_url: p["icon_url"].as_str().map(String::from),
        };
        let inst = install_mrpack(&path, Some(info), None, &task).await?;
        let _ = std::fs::remove_file(&path);
        Ok(inst.id)
    }.await;
    match r {
        Ok(id) => { task.finish(); Ok(id) }
        Err(e) => { task.fail(&e.to_string()); Err(e.to_string()) }
    }
}

#[tauri::command]
pub async fn mrpack_import(path: String) -> CmdResult<String> {
    let task = Task::new("pack", None, "Importing modpack", &path);
    match install_mrpack(Path::new(&path), None, None, &task).await {
        Ok(i) => { task.finish(); Ok(i.id) }
        Err(e) => { task.fail(&e.to_string()); Err(e.to_string()) }
    }
}

fn read_index(p: &Path) -> anyhow::Result<Value> {
    let f = std::fs::File::open(p)?;
    let mut z = zip::ZipArchive::new(f).map_err(|_| anyhow::anyhow!("That file isn't a valid .mrpack"))?;
    let mut s = String::new();
    z.by_name("modrinth.index.json").map_err(|_| anyhow::anyhow!("This pack has no modrinth.index.json (CurseForge .zip packs aren't supported yet)"))?.read_to_string(&mut s)?;
    Ok(serde_json::from_str(&s)?)
}

pub async fn install_mrpack(path: &Path, pack: Option<PackInfo>, existing: Option<Instance>, task: &Arc<Task>) -> anyhow::Result<Instance> {
    let index = read_index(path)?;
    let deps = &index["dependencies"];
    let mc = deps["minecraft"].as_str().ok_or_else(|| anyhow::anyhow!("Pack doesn't say which Minecraft version it needs"))?.to_string();
    let (loader, lv) = if let Some(v) = deps["fabric-loader"].as_str() { ("fabric", v) }
        else if let Some(v) = deps["quilt-loader"].as_str() { ("quilt", v) }
        else if let Some(v) = deps["neoforge"].as_str() { ("neoforge", v) }
        else if let Some(v) = deps["forge"].as_str() { ("forge", v) }
        else { ("vanilla", "") };
    let name = index["name"].as_str().unwrap_or("Modpack").to_string();
    let mut inst = match existing {
        Some(i) => i,
        None => {
            let (icon, c1, c2) = ICONS[(hash_str(&name) % ICONS.len() as u64) as usize];
            let file_count = index["files"].as_array().map(|f| f.len()).unwrap_or(0);
            let (lo, _) = crate::crash::recommended_ram(file_count);
            instances::create(instances::NewInstance {
                name: pack.as_ref().map(|p| p.title.clone()).unwrap_or(name.clone()), mc: mc.clone(), loader: loader.into(),
                loader_version: lv.into(), icon: icon.into(), c1: c1.into(), c2: c2.into(), ram: lo,
                desc: index["summary"].as_str().unwrap_or("").into(),
            })?
        }
    };
    let gd = inst.game_dir();
    // When updating, remove files the previous pack version installed.
    let old_index = inst.dir().join("mrpack-index.json");
    if let Ok(old) = read_json::<Value>(&old_index) {
        for f in old["files"].as_array().cloned().unwrap_or_default() {
            if let Some(p) = f["path"].as_str().and_then(|p| safe_join(&gd, p)) { let _ = std::fs::remove_file(p); }
        }
    }
    let mut dls = vec![];
    for f in index["files"].as_array().cloned().unwrap_or_default() {
        if f["env"]["client"] == "unsupported" { continue; }
        let Some(p) = f["path"].as_str().and_then(|p| safe_join(&gd, p)) else { continue };
        let Some(u) = f["downloads"][0].as_str() else { continue };
        dls.push(Dl::new(u, p, f["hashes"]["sha1"].as_str().map(String::from), f["fileSize"].as_u64()));
    }
    download_all(dls, task, "Downloading modpack files").await?;
    task.detail("Copying pack settings");
    let p2 = path.to_path_buf();
    let gd2 = gd.clone();
    tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
        extract_zip(&p2, &gd2, Some("overrides/"), false)?;
        extract_zip(&p2, &gd2, Some("client-overrides/"), false)?;
        Ok(())
    }).await??;
    write_json(&old_index, &index)?;
    let changed = inst.mc != mc || inst.loader != loader || inst.loader_version != lv;
    inst.mc = mc; inst.loader = loader.into(); inst.loader_version = lv.into();
    if changed { inst.version_id.clear(); inst.installed = false; }
    if let Some(p) = pack { inst.pack = Some(p); }
    inst.save()?;
    Ok(inst)
}

fn hash_str(s: &str) -> u64 { s.bytes().fold(1469598103934665603u64, |h, b| (h ^ b as u64).wrapping_mul(1099511628211)) }

#[derive(Serialize)]
pub struct PackUpdate { pub version_id: String, pub version_number: String }

#[tauri::command]
pub async fn pack_check_update(id: String) -> CmdResult<Option<PackUpdate>> {
    let i = instances::load(&id).es()?;
    let Some(p) = i.pack else { return Ok(None) };
    let versions: Vec<Value> = get_json(&format!("{MR}/project/{}/version", p.project_id)).await.es()?;
    let Some(v) = versions.first() else { return Ok(None) };
    let vid = v["id"].as_str().unwrap_or("");
    if vid.is_empty() || vid == p.version_id { return Ok(None); }
    Ok(Some(PackUpdate { version_id: vid.into(), version_number: v["version_number"].as_str().unwrap_or("").into() }))
}

#[tauri::command]
pub async fn pack_update(id: String) -> CmdResult<()> {
    let i = instances::load(&id).es()?;
    if crate::launch::is_running(&id) { return Err("Close the game before updating.".into()); }
    let p = i.pack.clone().ok_or("This instance isn't from a Modrinth modpack")?;
    let task = Task::new("update", Some(&id), &format!("{} update", i.name), "Fetching new version");
    let r: anyhow::Result<()> = async {
        let versions: Vec<Value> = get_json(&format!("{MR}/project/{}/version", p.project_id)).await?;
        let v = versions.first().ok_or_else(|| anyhow::anyhow!("No versions"))?;
        let f = v["files"].as_array().and_then(|fs| fs.iter().find(|f| f["primary"].as_bool().unwrap_or(false)).or(fs.first())).cloned()
            .ok_or_else(|| anyhow::anyhow!("No .mrpack file"))?;
        let path = cache_dir().join(format!("{}.mrpack", v["id"].as_str().unwrap_or("pack")));
        crate::tasks::download_one(&Dl::new(f["url"].as_str().unwrap_or(""), path.clone(), f["hashes"]["sha1"].as_str().map(String::from), None)).await?;
        let info = PackInfo { version_id: v["id"].as_str().unwrap_or("").into(), version_number: v["version_number"].as_str().unwrap_or("").into(), ..p };
        install_mrpack(&path, Some(info), Some(i), &task).await?;
        let _ = std::fs::remove_file(&path);
        Ok(())
    }.await;
    match r { Ok(()) => { task.finish(); Ok(()) } Err(e) => { task.fail(&e.to_string()); Err(e.to_string()) } }
}

/// Export an instance as a .mrpack. Files found on Modrinth are referenced by URL; others go in overrides.
#[tauri::command]
pub async fn mrpack_export(id: String, dest: String) -> CmdResult<String> {
    let i = instances::load(&id).es()?;
    let task = Task::new("export", Some(&id), &format!("Exporting {}", i.name), "Hashing files");
    let r: anyhow::Result<String> = async {
        let gd = i.game_dir();
        let mut files: Vec<(String, PathBuf, String, String, u64)> = vec![];
        for folder in ["mods", "resourcepacks", "shaderpacks"] {
            if let Ok(rd) = std::fs::read_dir(gd.join(folder)) {
                for e in rd.flatten() {
                    let n = e.file_name().to_string_lossy().to_string();
                    if !e.path().is_file() || n.ends_with(".disabled") { continue; }
                    let p = e.path();
                    let s1 = sha1_file(&p)?; let s5 = sha512_file(&p)?;
                    files.push((format!("{folder}/{n}"), p, s1, s5, e.metadata()?.len()));
                }
            }
        }
        task.detail("Looking files up on Modrinth");
        let hashes: Vec<&String> = files.iter().map(|f| &f.2).collect();
        let found: Value = if hashes.is_empty() { json!({}) } else {
            http().post(url(&format!("{MR}/version_files"))).json(&json!({"hashes": hashes, "algorithm": "sha1"})).send().await?.json().await?
        };
        let mut entries = vec![];
        let mut overrides: Vec<(String, PathBuf)> = vec![];
        for (rel, p, s1, s5, size) in &files {
            let url = found[s1]["files"].as_array().and_then(|fs| fs.iter().find(|f| f["hashes"]["sha1"] == s1.as_str())).and_then(|f| f["url"].as_str());
            match url {
                Some(u) => entries.push(json!({"path": rel, "hashes": {"sha1": s1, "sha512": s5}, "env": {"client": "required", "server": "required"}, "downloads": [u], "fileSize": size})),
                None => overrides.push((format!("overrides/{rel}"), p.clone())),
            }
        }
        fn walk(dir: &Path, base: &Path, out: &mut Vec<(String, PathBuf)>) {
            if let Ok(rd) = std::fs::read_dir(dir) { for e in rd.flatten() {
                let p = e.path();
                if p.is_dir() { walk(&p, base, out); } else if let Ok(r) = p.strip_prefix(base) { out.push((format!("overrides/{}", r.to_string_lossy().replace('\\', "/")), p.clone())); }
            } }
        }
        let linked = entries.len();
        let bundled = files.len() - linked;
        walk(&gd.join("config"), &gd, &mut overrides);
        let mut deps = json!({"minecraft": i.mc});
        let key = match i.loader.as_str() { "fabric" => Some("fabric-loader"), "quilt" => Some("quilt-loader"), "neoforge" => Some("neoforge"), "forge" => Some("forge"), _ => None };
        if let Some(k) = key { deps[k] = json!(i.loader_version); }
        let index = json!({"formatVersion": 1, "game": "minecraft", "versionId": i.pack.as_ref().map(|p| p.version_number.clone()).unwrap_or("1.0.0".into()),
            "name": i.name, "summary": format!("Exported from Aetheris"), "files": entries, "dependencies": deps});
        task.detail("Writing .mrpack");
        let dest_p = PathBuf::from(&dest);
        tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
            let f = std::fs::File::create(&dest_p)?;
            let mut z = zip::ZipWriter::new(f);
            let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            z.start_file("modrinth.index.json", opt)?;
            z.write_all(serde_json::to_string_pretty(&index)?.as_bytes())?;
            for (name, p) in overrides {
                z.start_file(name, opt)?;
                let mut r = std::fs::File::open(p)?;
                std::io::copy(&mut r, &mut z)?;
            }
            z.finish()?;
            Ok(())
        }).await??;
        Ok(format!("Exported {} files ({linked} linked to Modrinth, {bundled} bundled, plus your config folder)", files.len()))
    }.await;
    match r { Ok(m) => { task.finish(); Ok(m) } Err(e) => { task.fail(&e.to_string()); Err(e.to_string()) } }
}
