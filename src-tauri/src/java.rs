//! Java runtimes: find installed ones, pick the right major version, download Temurin when missing.

use crate::tasks::{Dl, Task};
use crate::util::{runtimes_dir, CmdResult, ErrStr};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Clone, Serialize, Debug)]
pub struct JavaRuntime {
    pub major: u32,
    pub version: String,
    pub vendor: String,
    /// Folder containing bin/java
    pub home: String,
    /// true = downloaded and managed by Aetheris
    pub managed: bool,
}

impl JavaRuntime {
    /// `gui` uses javaw.exe on Windows so no console window appears.
    pub fn bin(&self, gui: bool) -> PathBuf {
        let b = Path::new(&self.home).join("bin");
        if cfg!(windows) {
            b.join(if gui { "javaw.exe" } else { "java.exe" })
        } else {
            b.join("java")
        }
    }
}

/// Minecraft asks for e.g. 8, 16, 17, 21, 25. Map to versions Temurin publishes as LTS.
pub fn normalize_major(m: u32) -> u32 {
    match m {
        0..=8 => 8,
        9..=17 => 17,
        18..=21 => 21,
        _ => 25,
    }
}

fn parse_major(v: &str) -> u32 {
    let v = v.trim_matches('"');
    let mut parts = v.split(|c: char| c == '.' || c == '_' || c == '+' || c == '-');
    let first: u32 = parts.next().and_then(|x| x.parse().ok()).unwrap_or(0);
    if first == 1 { parts.next().and_then(|x| x.parse().ok()).unwrap_or(0) } else { first }
}

fn read_runtime(home: &Path, managed: bool) -> Option<JavaRuntime> {
    let release = std::fs::read_to_string(home.join("release")).ok()?;
    let exe = home.join("bin").join(if cfg!(windows) { "java.exe" } else { "java" });
    if !exe.exists() {
        return None;
    }
    let mut version = String::new();
    let mut vendor = String::from("Java");
    for line in release.lines() {
        if let Some(v) = line.strip_prefix("JAVA_VERSION=") { version = v.trim_matches('"').to_string(); }
        if let Some(v) = line.strip_prefix("IMPLEMENTOR=") { vendor = v.trim_matches('"').to_string(); }
    }
    let major = parse_major(&version);
    if major == 0 { return None; }
    Some(JavaRuntime { major, version, vendor, home: home.to_string_lossy().into(), managed })
}

fn candidate_roots() -> Vec<PathBuf> {
    let mut v = vec![];
    if cfg!(windows) {
        for base in ["C:\\Program Files", "C:\\Program Files (x86)"] {
            for vendor in ["Eclipse Adoptium", "Java", "Zulu", "Microsoft", "BellSoft", "Amazon Corretto", "Eclipse Foundation", "Semeru", "AdoptOpenJDK"] {
                v.push(PathBuf::from(base).join(vendor));
            }
        }
        if let Some(l) = dirs::data_local_dir() { v.push(l.join("Programs").join("Eclipse Adoptium")); }
    } else {
        v.push(PathBuf::from("/usr/lib/jvm"));
        v.push(PathBuf::from("/opt/java"));
    }
    v
}

pub fn detect() -> Vec<JavaRuntime> {
    let mut out: Vec<JavaRuntime> = vec![];
    let mut push = |r: JavaRuntime| {
        if !out.iter().any(|x| x.home == r.home) { out.push(r); }
    };
    if let Ok(rd) = std::fs::read_dir(runtimes_dir()) {
        for e in rd.flatten() {
            if let Some(r) = read_runtime(&e.path(), true) { push(r); }
        }
    }
    if let Ok(jh) = std::env::var("JAVA_HOME") {
        if let Some(r) = read_runtime(Path::new(&jh), false) { push(r); }
    }
    for root in candidate_roots() {
        if let Ok(rd) = std::fs::read_dir(&root) {
            for e in rd.flatten() {
                if let Some(r) = read_runtime(&e.path(), false) { push(r); }
            }
        }
    }
    out.sort_by(|a, b| b.major.cmp(&a.major).then(b.managed.cmp(&a.managed)));
    out
}

/// Exact major preferred. Java 17+ games also run on a newer Java; Java 8 games need 8.
pub fn pick(needed: u32) -> Option<JavaRuntime> {
    let all = detect();
    if let Some(r) = all.iter().find(|r| r.major == needed && r.managed) { return Some(r.clone()); }
    if let Some(r) = all.iter().find(|r| r.major == needed) { return Some(r.clone()); }
    if needed >= 17 {
        let mut newer: Vec<&JavaRuntime> = all.iter().filter(|r| r.major > needed).collect();
        newer.sort_by_key(|r| r.major);
        return newer.first().map(|r| (*r).clone());
    }
    None
}

/// Find or download the Java a game version needs.
pub async fn ensure(needed: u32, task: &Arc<Task>) -> anyhow::Result<JavaRuntime> {
    let needed = normalize_major(needed);
    if let Some(r) = pick(needed) { return Ok(r); }
    install(needed, task).await
}

pub async fn install(major: u32, task: &Arc<Task>) -> anyhow::Result<JavaRuntime> {
    let (os, ext) = if cfg!(windows) { ("windows", "zip") } else { ("linux", "tar.gz") };
    let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" };
    let url = format!("https://api.adoptium.net/v3/binary/latest/{major}/ga/{os}/{arch}/jre/hotspot/normal/eclipse");
    task.detail(&format!("Downloading Java {major} (Eclipse Temurin)"));
    let archive = crate::util::cache_dir().join(format!("temurin-{major}.{ext}"));
    let _ = std::fs::remove_file(&archive);
    crate::tasks::download_one(&Dl::new(url, archive.clone(), None, None)).await?;
    task.detail(&format!("Unpacking Java {major}"));
    let dest = runtimes_dir().join(format!("temurin-{major}"));
    let _ = std::fs::remove_dir_all(&dest);
    std::fs::create_dir_all(&dest)?;
    let a2 = archive.clone();
    let d2 = dest.clone();
    tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
        if a2.to_string_lossy().ends_with(".zip") {
            // Temurin zips contain one top folder like "jdk-21.0.5+11-jre/": strip it.
            let f = std::fs::File::open(&a2)?;
            let mut z = zip::ZipArchive::new(f)?;
            let top = z.by_index(0)?.name().split('/').next().unwrap_or("").to_string();
            drop(z);
            crate::util::extract_zip(&a2, &d2, Some(&format!("{top}/")), false)?;
        } else {
            let f = std::fs::File::open(&a2)?;
            let mut ar = tar::Archive::new(flate2::read::GzDecoder::new(f));
            for e in ar.entries()? {
                let mut e = e?;
                let p = e.path()?.into_owned();
                let rel: PathBuf = p.components().skip(1).collect();
                if rel.as_os_str().is_empty() { continue; }
                let out = d2.join(rel);
                if let Some(d) = out.parent() { std::fs::create_dir_all(d)?; }
                e.unpack(&out)?;
            }
        }
        Ok(())
    })
    .await??;
    let _ = std::fs::remove_file(&archive);
    read_runtime(&dest, true).ok_or_else(|| anyhow::anyhow!("Java {major} downloaded but could not be read"))
}

// ---------- commands ----------

#[tauri::command]
pub fn java_list() -> Vec<JavaRuntime> {
    detect()
}

#[tauri::command]
pub async fn java_install(major: u32) -> CmdResult<JavaRuntime> {
    let task = Task::new("java", None, &format!("Java {major} runtime"), "Eclipse Temurin");
    match install(normalize_major(major), &task).await {
        Ok(r) => { task.finish(); Ok(r) }
        Err(e) => { task.fail(&e.to_string()); Err(e.to_string()) }
    }
}

#[tauri::command]
pub fn java_remove(home: String) -> CmdResult<()> {
    let p = PathBuf::from(&home);
    if !p.starts_with(runtimes_dir()) { return Err("Only Java runtimes downloaded by Aetheris can be removed here.".into()); }
    std::fs::remove_dir_all(p).es()
}
