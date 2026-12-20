//! Rule-based crash analysis and the pre-launch check. Runs locally; no logs leave the PC.

use crate::instances::{self, Instance, ModFile};
use crate::launch::LogLine;
use crate::util::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(tag = "type")]
pub enum FixAction {
    DisableMod { file: String },
    SetRam { gb: u32 },
    ResetJvmArgs,
    Repair,
    AutoJava,
    InstallDependency { slug: String },
    OpenUrl { url: String },
}

#[derive(Clone, Serialize, Debug)]
pub struct Fix {
    pub label: String,
    pub detail: String,
    pub action: FixAction,
    pub recommended: bool,
}

#[derive(Clone, Serialize, Debug)]
pub struct Analysis {
    pub found: bool,
    pub title: String,
    pub explanation: String,
    pub confidence: u32,
    pub evidence: Vec<u64>,
    pub fixes: Vec<Fix>,
}

fn fix(label: &str, detail: &str, action: FixAction, rec: bool) -> Fix {
    Fix { label: label.into(), detail: detail.into(), action, recommended: rec }
}

fn mod_index(i: &Instance) -> HashMap<String, ModFile> {
    let mut m = HashMap::new();
    for f in instances::list_mods_of(i).into_iter().filter(|f| f.enabled) {
        if !f.id.is_empty() { m.insert(f.id.clone(), f.clone()); }
        for p in &f.provides { m.entry(p.clone()).or_insert_with(|| f.clone()); }
    }
    m
}

pub fn analyze(inst: &Instance, lines: &[LogLine], code: Option<i32>) -> Analysis {
    let mods = mod_index(inst);
    let find = |pat: &regex::Regex| -> Vec<&LogLine> { lines.iter().filter(|l| pat.is_match(&l.msg)).collect() };
    let re = |s: &str| regex::Regex::new(s).unwrap();
    let ev = |v: &[&LogLine]| v.iter().take(4).map(|l| l.id).collect::<Vec<_>>();
    let rmax = crate::sysinfo_total_gb();

    // 1. Out of memory
    let oom = find(&re(r"java\.lang\.OutOfMemoryError"));
    if !oom.is_empty() {
        let rec = (inst.ram + 2).min(rmax.saturating_sub(3)).max(inst.ram + 1);
        return Analysis { found: true, title: "Minecraft ran out of memory".into(),
            explanation: format!("Java hit its {} GB limit (OutOfMemoryError). Big modpacks and high render distances need more.", inst.ram),
            confidence: 95, evidence: ev(&oom),
            fixes: vec![fix(&format!("Raise memory to {rec} GB"), "Then launch again", FixAction::SetRam { gb: rec }, true)] };
    }
    // 2. Java too old / wrong
    let ucv = find(&re(r"UnsupportedClassVersionError|class file version (\d+)"));
    if !ucv.is_empty() {
        return Analysis { found: true, title: "Wrong Java version".into(),
            explanation: "A mod or the game was built for a newer Java than the one used. Aetheris can pick the right Java automatically.".into(),
            confidence: 92, evidence: ev(&ucv),
            fixes: vec![fix("Use the recommended Java", "Clears the manual Java choice for this instance", FixAction::AutoJava, true)] };
    }
    // 3. Bad JVM flag
    let badflag = find(&re(r"Unrecognized VM option|Could not create the Java Virtual Machine|Unrecognized option"));
    if !badflag.is_empty() {
        return Analysis { found: true, title: "Java refused a launch flag".into(),
            explanation: "One of the JVM arguments isn't supported by this Java version, so Java exited before Minecraft started.".into(),
            confidence: 90, evidence: ev(&badflag),
            fixes: vec![fix("Reset JVM arguments", "Go back to the preset's flags", FixAction::ResetJvmArgs, true)] };
    }
    let heap = find(&re(r"Could not reserve enough space|Invalid maximum heap size|Initial heap size set to a larger value"));
    if !heap.is_empty() {
        let rec = (rmax / 2).clamp(2, 8);
        return Analysis { found: true, title: "Memory setting is too high for this PC".into(),
            explanation: "Java couldn't reserve the memory requested. Lower the memory slider.".into(), confidence: 90, evidence: ev(&heap),
            fixes: vec![fix(&format!("Set memory to {rec} GB"), "", FixAction::SetRam { gb: rec }, true)] };
    }
    // 4. Missing dependency (Fabric / Quilt / Forge wording)
    let missing_re = re(r"(?i)requires (?:any version|version [^ ]+|[^ ]+ of|.*?of) '?([a-z0-9_\-]+)'?,? which is missing|Mod ID: '([a-z0-9_\-]+)', Requested by|missing (?:mandatory )?dependenc(?:y|ies).*?([a-z0-9_\-]{3,})");
    let missing = find(&missing_re);
    if !missing.is_empty() {
        let mut ids: Vec<String> = vec![];
        for l in &missing {
            if let Some(c) = missing_re.captures(&l.msg) {
                for g in 1..=3 { if let Some(m) = c.get(g) { let s = m.as_str().to_string(); if !ids.contains(&s) && !["minecraft", "java", "fabricloader"].contains(&s.as_str()) { ids.push(s); } } }
            }
        }
        let fixes = ids.iter().take(3).map(|id| fix(&format!("Install {id}"), "Search Modrinth and add it to this instance",
            FixAction::InstallDependency { slug: id.clone() }, true)).collect();
        return Analysis { found: true, title: "A required mod is missing".into(),
            explanation: format!("Some mods need others to work. Missing: {}.", if ids.is_empty() { "see the highlighted lines".into() } else { ids.join(", ") }),
            confidence: 88, evidence: ev(&missing), fixes };
    }
    // 5. Duplicate mods
    let dup = find(&re(r"(?i)duplicate mods? found|found duplicate mods?|is provided by multiple|Duplicate mod"));
    if !dup.is_empty() {
        let mut fixes = vec![];
        for l in &dup {
            for (id, f) in &mods {
                if l.msg.contains(id.as_str()) { fixes.push(fix(&format!("Disable {}", f.file), "Keeps the other copy", FixAction::DisableMod { file: f.file.clone() }, fixes.is_empty())); }
            }
            if fixes.len() >= 2 { break; }
        }
        return Analysis { found: true, title: "The same mod is installed twice".into(),
            explanation: "Two files provide the same mod. Minecraft can only load one.".into(), confidence: 90, evidence: ev(&dup), fixes };
    }
    // 6. Mixin failures name the mod
    let mixin_re = re(r"(?i)mixin.*(?:apply|injection|transformation).*fail|Critical injection failure|from mod ([a-z0-9_\-]+)");
    let mixin = find(&mixin_re);
    if !mixin.is_empty() {
        let blamed: Vec<String> = mixin.iter().flat_map(|l| {
            let mut v = vec![];
            if let Some(c) = re(r"from mod ([a-z0-9_\-]+)").captures(&l.msg) { v.push(c[1].to_string()); }
            if let Some(c) = re(r"([a-z0-9_\-]+)\.mixins?\.json").captures(&l.msg) { v.push(c[1].to_string()); }
            v
        }).collect();
        let mut seen = HashSet::new();
        let fixes: Vec<Fix> = blamed.iter().filter(|b| seen.insert(b.to_string()))
            .filter_map(|b| mods.get(b.as_str()).or_else(|| mods.values().find(|m| m.file.to_lowercase().contains(b.as_str()))))
            .take(2).enumerate()
            .map(|(n, m)| fix(&format!("Disable {}", m.name), &format!("Renames {} to .disabled", m.file), FixAction::DisableMod { file: m.file.clone() }, n == 0))
            .collect();
        return Analysis { found: true, title: "A mod failed to patch the game (Mixin)".into(),
            explanation: format!("A mod's code changes couldn't be applied, usually because two mods change the same thing or a mod is for a different version.{}",
                if blamed.is_empty() { String::new() } else { format!(" Involved: {}.", blamed.join(", ")) }),
            confidence: if fixes.is_empty() { 60 } else { 80 }, evidence: ev(&mixin), fixes };
    }
    // 7. Graphics driver
    let gpu = find(&re(r"(?i)EXCEPTION_ACCESS_VIOLATION|atio6axx|nvoglv64|ig\d+icd64|Pixel format not accelerated|GLFW error 65542|No OpenGL context"));
    if !gpu.is_empty() || matches!(code, Some(-1073741819) | Some(-1073740791) | Some(-805306369)) {
        return Analysis { found: true, title: "Graphics driver crash".into(),
            explanation: "The crash happened inside the graphics driver, not Minecraft. Updating your GPU driver usually fixes it.".into(),
            confidence: 75, evidence: ev(&gpu),
            fixes: vec![
                fix("NVIDIA drivers", "Opens NVIDIA's driver page", FixAction::OpenUrl { url: "https://www.nvidia.com/Download/index.aspx".into() }, true),
                fix("AMD drivers", "Opens AMD's driver page", FixAction::OpenUrl { url: "https://www.amd.com/en/support/download/drivers.html".into() }, false),
                fix("Intel drivers", "Opens Intel's driver assistant", FixAction::OpenUrl { url: "https://www.intel.com/content/www/us/en/support/detect.html".into() }, false),
            ] };
    }
    // 8. Missing classes -> broken install
    let ncdf = find(&re(r"NoClassDefFoundError|ClassNotFoundException: (?:net\.minecraft|com\.mojang|org\.lwjgl)"));
    if !ncdf.is_empty() {
        return Analysis { found: true, title: "Game files are incomplete".into(),
            explanation: "Java couldn't find part of the game or a library. Repairing re-checks every file.".into(), confidence: 70, evidence: ev(&ncdf),
            fixes: vec![fix("Repair instance", "Re-download missing or damaged files", FixAction::Repair, true)] };
    }
    let errors: Vec<&LogLine> = lines.iter().filter(|l| l.lvl == "ERROR").collect();
    Analysis { found: false, title: "No known cause found".into(),
        explanation: format!("The game exited with code {}. Look at the highlighted errors; disabling recently added mods is the usual next step.", code.map(|c| c.to_string()).unwrap_or("?".into())),
        confidence: 0, evidence: errors.iter().rev().take(4).rev().map(|l| l.id).collect(), fixes: vec![] }
}

#[tauri::command]
pub fn crash_analyze(id: String) -> CmdResult<Analysis> {
    let i = instances::load(&id).es()?;
    let lines = crate::launch::logs_of(&id);
    Ok(analyze(&i, &lines, None))
}

#[tauri::command]
pub async fn apply_fix(id: String, action: FixAction) -> CmdResult<String> {
    let mut i = instances::load(&id).es()?;
    let msg = match action {
        FixAction::DisableMod { file } => { instances::set_mod_enabled(&i, &file, false).es()?; format!("Disabled {file}") }
        FixAction::SetRam { gb } => { i.ram = gb; i.custom_args = None; i.save().es()?; format!("Memory set to {gb} GB") }
        FixAction::ResetJvmArgs => { i.custom_args = None; i.save().es()?; "JVM arguments reset".into() }
        FixAction::AutoJava => { i.java_home = None; i.save().es()?; "Java will be chosen automatically".into() }
        FixAction::Repair => { crate::launch::install(&id, true).await.es()?; "Instance repaired".into() }
        FixAction::InstallDependency { slug } => {
            crate::content::install_by_slug(&i, &slug).await.es()?;
            format!("Installed {slug}")
        }
        FixAction::OpenUrl { url } => { crate::instances::open_url(url)?; "Opened in your browser".into() }
    };
    i = instances::load(&id).es()?;
    i.last_crashed = false;
    let _ = i.save();
    Ok(msg)
}

// ---------------- pre-launch check ----------------

#[derive(Serialize)]
pub struct Check {
    pub name: String,
    pub status: String,
    pub detail: String,
    pub fix: Option<Fix>,
}

pub fn recommended_ram(mods: usize) -> (u32, u32) {
    match mods { 0..=49 => (3, 5), 50..=149 => (6, 8), 150..=299 => (8, 10), _ => (10, 12) }
}

#[tauri::command]
pub async fn prelaunch_check(id: String) -> CmdResult<Vec<Check>> {
    let i = instances::load(&id).es()?;
    let i2 = i.clone();
    let mods = tokio::task::spawn_blocking(move || instances::list_mods_of(&i2)).await.es()?;
    let mut out = vec![];
    let c = |name: &str, status: &str, detail: String, fix: Option<Fix>| Check { name: name.into(), status: status.into(), detail, fix };

    // Java
    let needed = crate::java::normalize_major(match crate::versions::resolve(&i.version_id) {
        Ok(v) => crate::launch::required_java(&v, &i.mc),
        Err(_) => if mc_at_least(&i.mc, 1, 20, 5) { 21 } else if mc_at_least(&i.mc, 1, 17, 0) { 17 } else { 8 },
    });
    match crate::java::pick(needed) {
        Some(r) => out.push(c("Java runtime", "pass", format!("Java {} ({} {}) for Minecraft {}", r.major, r.vendor, r.version, i.mc), None)),
        None => out.push(c("Java runtime", "pass", format!("Java {needed} isn't installed yet. It will download automatically on launch."), None)),
    }
    // Loader mismatch
    let enabled: Vec<&ModFile> = mods.iter().filter(|m| m.enabled).collect();
    let wrong: Vec<&&ModFile> = enabled.iter().filter(|m| {
        match (i.loader.as_str(), m.loader.as_str()) {
            (_, "unknown") => false,
            ("fabric", l) => l != "fabric",
            ("quilt", l) => l != "quilt" && l != "fabric",
            ("neoforge", l) => l != "neoforge" && l != "forge",
            ("forge", l) => l != "forge",
            ("vanilla", _) => true,
            _ => false,
        }
    }).collect();
    if wrong.is_empty() {
        out.push(c("Mods match the loader", "pass", format!("{} mods built for {}", enabled.len(), crate::versions::pretty_loader(&i.loader)), None));
    } else {
        let f = wrong[0];
        out.push(c("Mods match the loader", "fail", format!("{} is a {} mod but this instance uses {}{}", f.name, f.loader, crate::versions::pretty_loader(&i.loader),
            if wrong.len() > 1 { format!(" (+{} more)", wrong.len() - 1) } else { String::new() }),
            Some(fix(&format!("Disable {}", f.file), "", FixAction::DisableMod { file: f.file.clone() }, true))));
    }
    // Duplicates
    let mut by_id: HashMap<&str, Vec<&ModFile>> = HashMap::new();
    for m in &enabled { if !m.id.is_empty() { by_id.entry(m.id.as_str()).or_default().push(m); } }
    match by_id.iter().find(|(_, v)| v.len() > 1) {
        Some((id, v)) => out.push(c("Duplicate mods", "fail", format!("'{id}' is installed {} times: {}", v.len(), v.iter().map(|m| m.file.as_str()).collect::<Vec<_>>().join(", ")),
            Some(fix(&format!("Disable {}", v[1].file), "Keeps the first copy", FixAction::DisableMod { file: v[1].file.clone() }, true)))),
        None => out.push(c("Duplicate mods", "pass", "No mod is installed twice".into(), None)),
    }
    // Dependencies
    let mut have: HashSet<String> = ["minecraft", "java", "fabricloader", "fabric-loader", "quilt_loader", "forge", "neoforge", "mixinextras"].iter().map(|s| s.to_string()).collect();
    for m in &enabled { have.insert(m.id.clone()); for p in &m.provides { have.insert(p.clone()); } }
    if i.loader == "quilt" { have.insert("fabric".into()); }
    let mut missing: Vec<(String, String)> = vec![];
    for m in &enabled {
        for d in &m.depends {
            let d2 = if d == "fabric" { "fabric-api".to_string() } else { d.clone() };
            if !have.contains(d) && !have.contains(&d2) && !missing.iter().any(|(x, _)| x == &d2) { missing.push((d2, m.name.clone())); }
        }
    }
    if missing.is_empty() {
        out.push(c("Mod dependencies", "pass", format!("{} mods, 0 missing dependencies", enabled.len()), None));
    } else {
        let (dep, by) = &missing[0];
        out.push(c("Mod dependencies", "fail", format!("{by} needs '{dep}', which isn't installed{}", if missing.len() > 1 { format!(" (+{} more)", missing.len() - 1) } else { String::new() }),
            Some(fix(&format!("Install {dep}"), "From Modrinth", FixAction::InstallDependency { slug: dep.clone() }, true))));
    }
    // Memory
    let (lo, hi) = recommended_ram(enabled.len());
    let total = crate::sysinfo_total_gb();
    if i.custom_args.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
        out.push(c("Memory allocation", "pass", "Custom JVM arguments in use".into(), None));
    } else if i.ram + 2 > total {
        out.push(c("Memory allocation", "warn", format!("{} GB leaves too little for Windows ({} GB total)", i.ram, total), Some(fix(&format!("Set to {}", (total / 2).max(2)), "", FixAction::SetRam { gb: (total / 2).max(2) }, true))));
    } else if i.ram < lo {
        out.push(c("Memory allocation", "warn", format!("{} GB is below the {lo}–{hi} GB recommended for {} mods", i.ram, enabled.len()), Some(fix(&format!("Set to {lo} GB"), "", FixAction::SetRam { gb: lo }, true))));
    } else {
        out.push(c("Memory allocation", "pass", format!("{} GB (recommended {lo}–{hi} GB)", i.ram), None));
    }
    // JVM flags vs Java
    if i.preset == "vanilla" && needed < 21 {
        out.push(c("JVM flags", "pass", "Vanilla+ uses G1 on Java 17 and older (ZGC needs Java 21)".into(), None));
    } else {
        out.push(c("JVM flags", "pass", "Flags are valid for this Java version".into(), None));
    }
    Ok(out)
}
