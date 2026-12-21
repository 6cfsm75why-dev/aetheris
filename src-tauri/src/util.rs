//! Shared helpers: data folders, HTTP client, hashing, events, small JSON file helpers.

use serde::{de::DeserializeOwned, Serialize};
use sha1::{Digest, Sha1};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// Commands return `Result<T, String>` so errors show up in the UI as readable text.
pub type CmdResult<T> = Result<T, String>;

pub trait ErrStr<T> {
    fn es(self) -> CmdResult<T>;
}
impl<T, E: std::fmt::Display> ErrStr<T> for Result<T, E> {
    fn es(self) -> CmdResult<T> {
        self.map_err(|e| e.to_string())
    }
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static DATA: OnceLock<PathBuf> = OnceLock::new();

pub fn init(app: &AppHandle, data_dir: PathBuf) {
    let _ = APP.set(app.clone());
    let _ = DATA.set(data_dir);
    for d in [
        instances_dir(), servers_dir(), libraries_dir(), assets_dir(), versions_dir(),
        runtimes_dir(), tools_dir(), cache_dir(),
    ] {
        let _ = std::fs::create_dir_all(d);
    }
}

pub fn app() -> &'static AppHandle {
    APP.get().expect("app not initialised")
}

/// Send an event to the React UI. Errors are ignored (the window may be closing).
pub fn emit<S: Serialize + Clone>(event: &str, payload: S) {
    if let Some(a) = APP.get() {
        let _ = a.emit(event, payload);
    }
}

pub fn data() -> &'static Path {
    DATA.get().expect("data dir not initialised")
}
pub fn instances_dir() -> PathBuf { data().join("instances") }
pub fn servers_dir() -> PathBuf { data().join("servers") }
/// Shared, Minecraft-launcher-style folders so instances reuse each other's files.
pub fn libraries_dir() -> PathBuf { data().join("libraries") }
pub fn assets_dir() -> PathBuf { data().join("assets") }
pub fn versions_dir() -> PathBuf { data().join("versions") }
pub fn runtimes_dir() -> PathBuf { data().join("runtimes") }
pub fn tools_dir() -> PathBuf { data().join("tools") }
pub fn cache_dir() -> PathBuf { data().join("cache") }

pub const USER_AGENT: &str = concat!("Aetheris-Launcher/", env!("CARGO_PKG_VERSION"), " (Minecraft launcher)");
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn http() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .connect_timeout(Duration::from_secs(20))
            .pool_max_idle_per_host(16)
            .build()
            .expect("http client")
    })
}

/// In debug builds only, `AETHERIS_MIRROR=http://127.0.0.1:8765` sends every request to a
/// local test mirror (used to test the app without the real servers). Release builds ignore it.
pub fn url(u: &str) -> String {
    if cfg!(debug_assertions) {
        if let Ok(m) = std::env::var("AETHERIS_MIRROR") {
            if let Some(rest) = u.strip_prefix("https://").or_else(|| u.strip_prefix("http://")) {
                return format!("{}/{}", m.trim_end_matches('/'), rest);
            }
        }
    }
    u.to_string()
}

pub async fn get_json<T: DeserializeOwned>(u: &str) -> anyhow::Result<T> {
    let res = http().get(url(u)).timeout(Duration::from_secs(40)).send().await?;
    let status = res.status();
    if !status.is_success() {
        anyhow::bail!("{} returned HTTP {}", host_of(u), status.as_u16());
    }
    Ok(res.json::<T>().await?)
}

pub async fn get_text(u: &str) -> anyhow::Result<String> {
    let res = http().get(url(u)).timeout(Duration::from_secs(40)).send().await?;
    let status = res.status();
    if !status.is_success() {
        anyhow::bail!("{} returned HTTP {}", host_of(u), status.as_u16());
    }
    Ok(res.text().await?)
}

pub fn host_of(u: &str) -> String {
    u.split("://").nth(1).unwrap_or(u).split('/').next().unwrap_or(u).to_string()
}

pub fn sha1_file(p: &Path) -> std::io::Result<String> {
    let mut f = std::fs::File::open(p)?;
    let mut h = Sha1::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 { break; }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finalize()))
}

pub fn sha512_file(p: &Path) -> std::io::Result<String> {
    use sha2::Sha512;
    let mut f = std::fs::File::open(p)?;
    let mut h = Sha512::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 { break; }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finalize()))
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Reject paths that would escape the target folder ("../", absolute paths, drive letters).
pub fn safe_join(base: &Path, rel: &str) -> Option<PathBuf> {
    let rel = rel.replace('\\', "/");
    let p = Path::new(&rel);
    let mut out = base.to_path_buf();
    for c in p.components() {
        match c {
            Component::Normal(s) => out.push(s),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if out == base { None } else { Some(out) }
}

pub fn read_json<T: DeserializeOwned>(p: &Path) -> anyhow::Result<T> {
    let s = std::fs::read_to_string(p)?;
    Ok(serde_json::from_str(&s)?)
}

/// Write JSON atomically (temp file then rename) so a crash never leaves half a file.
pub fn write_json<T: Serialize>(p: &Path, v: &T) -> anyhow::Result<()> {
    if let Some(d) = p.parent() { std::fs::create_dir_all(d)?; }
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(v)?)?;
    std::fs::rename(&tmp, p)?;
    Ok(())
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..12].to_string()
}

/// Hide the console window of child processes on Windows.
pub fn no_window(cmd: &mut tokio::process::Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

pub fn os_name() -> &'static str {
    if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "osx" } else { "linux" }
}

/// Compare Minecraft release versions like "1.20.3" (snapshots compare as 0).
pub fn mc_at_least(v: &str, major: u32, minor: u32, patch: u32) -> bool {
    let p: Vec<u32> = v.split('.').map(|x| x.parse().unwrap_or(0)).collect();
    let t = (p.first().copied().unwrap_or(0), p.get(1).copied().unwrap_or(0), p.get(2).copied().unwrap_or(0));
    t >= (major, minor, patch)
}

pub fn dir_size_count(dir: &Path, ext: &str) -> usize {
    std::fs::read_dir(dir)
        .map(|rd| rd.filter_map(|e| e.ok()).filter(|e| e.file_name().to_string_lossy().ends_with(ext)).count())
        .unwrap_or(0)
}

pub fn copy_dir(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for e in std::fs::read_dir(src)? {
        let e = e?;
        let to = dst.join(e.file_name());
        if e.file_type()?.is_dir() { copy_dir(&e.path(), &to)?; } else { std::fs::copy(e.path(), to)?; }
    }
    Ok(())
}

/// Extract a zip, optionally only entries under `prefix` (which is stripped).
pub fn extract_zip(zip_path: &Path, dest: &Path, prefix: Option<&str>, skip_meta_inf: bool) -> anyhow::Result<usize> {
    let f = std::fs::File::open(zip_path)?;
    let mut z = zip::ZipArchive::new(f)?;
    let mut n = 0;
    for i in 0..z.len() {
        let mut e = z.by_index(i)?;
        let name = e.name().replace('\\', "/");
        let rel = match prefix {
            Some(p) => match name.strip_prefix(p) { Some(r) => r.to_string(), None => continue },
            None => name.clone(),
        };
        if rel.is_empty() || (skip_meta_inf && rel.starts_with("META-INF/")) { continue; }
        let Some(out) = safe_join(dest, &rel) else { continue };
        if e.is_dir() { std::fs::create_dir_all(&out)?; continue; }
        if let Some(d) = out.parent() { std::fs::create_dir_all(d)?; }
        let mut w = std::fs::File::create(&out)?;
        std::io::copy(&mut e, &mut w)?;
        n += 1;
    }
    Ok(n)
}
