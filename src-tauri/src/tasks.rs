//! Background jobs (downloads, installs) with progress reported to the UI's downloads popover.

use crate::util::{emit, http, url};
use futures_util::StreamExt;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;

#[derive(Clone, Serialize)]
pub struct TaskInfo {
    pub id: String,
    pub kind: String,
    pub target: Option<String>,
    pub name: String,
    pub detail: String,
    pub done: u64,
    pub total: u64,
    pub state: String, // running | done | error
    pub error: Option<String>,
}

pub struct Task {
    info: Mutex<TaskInfo>,
    done: AtomicU64,
    last: Mutex<Instant>,
}

impl Task {
    pub fn new(kind: &str, target: Option<&str>, name: &str, detail: &str) -> Arc<Task> {
        let t = Arc::new(Task {
            info: Mutex::new(TaskInfo {
                id: crate::util::new_id(),
                kind: kind.into(),
                target: target.map(|s| s.to_string()),
                name: name.into(),
                detail: detail.into(),
                done: 0,
                total: 0,
                state: "running".into(),
                error: None,
            }),
            done: AtomicU64::new(0),
            last: Mutex::new(Instant::now() - Duration::from_secs(1)),
        });
        t.emit_now();
        t
    }
    pub fn snapshot(&self) -> TaskInfo {
        let mut i = self.info.lock().unwrap().clone();
        i.done = self.done.load(Ordering::Relaxed);
        i
    }
    fn emit_now(&self) {
        emit("task", self.snapshot());
    }
    fn emit_throttled(&self) {
        let mut l = self.last.lock().unwrap();
        if l.elapsed() > Duration::from_millis(150) {
            *l = Instant::now();
            drop(l);
            self.emit_now();
        }
    }
    pub fn stage(&self, detail: &str, total: u64) {
        {
            let mut i = self.info.lock().unwrap();
            i.detail = detail.into();
            i.total = total;
        }
        self.done.store(0, Ordering::Relaxed);
        self.emit_now();
    }
    pub fn detail(&self, detail: &str) {
        self.info.lock().unwrap().detail = detail.into();
        self.emit_now();
    }
    pub fn inc(&self, n: u64) {
        self.done.fetch_add(n, Ordering::Relaxed);
        self.emit_throttled();
    }
    pub fn finish(&self) {
        {
            let mut i = self.info.lock().unwrap();
            i.state = "done".into();
            if i.total == 0 { i.total = 1; }
            self.done.store(i.total, Ordering::Relaxed);
        }
        self.emit_now();
    }
    pub fn fail(&self, e: &str) {
        {
            let mut i = self.info.lock().unwrap();
            i.state = "error".into();
            i.error = Some(e.into());
        }
        self.emit_now();
    }
}

#[derive(Clone, Debug)]
pub struct Dl {
    pub url: String,
    pub path: PathBuf,
    pub sha1: Option<String>,
    pub size: Option<u64>,
    /// For content-addressed files (assets) a size check is enough; hashing 4,000 files every launch is slow.
    pub trust_existing: bool,
}

impl Dl {
    pub fn new(url: impl Into<String>, path: PathBuf, sha1: Option<String>, size: Option<u64>) -> Dl {
        Dl { url: url.into(), path, sha1, size, trust_existing: false }
    }
    fn is_valid(&self) -> bool {
        let Ok(meta) = std::fs::metadata(&self.path) else { return false };
        if let Some(s) = self.size { if meta.len() != s { return false; } }
        if self.trust_existing { return true; }
        match &self.sha1 {
            Some(h) => crate::util::sha1_file(&self.path).map(|x| x.eq_ignore_ascii_case(h)).unwrap_or(false),
            None => meta.len() > 0,
        }
    }
}

/// Download everything that is missing or corrupt, 16 at a time, verifying SHA-1 hashes.
pub async fn download_all(items: Vec<Dl>, task: &Arc<Task>, label: &str) -> anyhow::Result<()> {
    let todo: Vec<Dl> = tokio::task::spawn_blocking(move || items.into_iter().filter(|d| !d.is_valid()).collect())
        .await?;
    if todo.is_empty() {
        return Ok(());
    }
    task.stage(&format!("{label} ({} files)", todo.len()), todo.len() as u64);
    let results: Vec<anyhow::Result<()>> = futures_util::stream::iter(todo.into_iter().map(|d| {
        let task = task.clone();
        async move {
            let r = download_one(&d).await;
            task.inc(1);
            r
        }
    }))
    .buffer_unordered(16)
    .collect()
    .await;
    let errors: Vec<String> = results.into_iter().filter_map(|r| r.err().map(|e| e.to_string())).collect();
    if !errors.is_empty() {
        anyhow::bail!("{} file(s) failed to download. First error: {}", errors.len(), errors[0]);
    }
    Ok(())
}

pub async fn download_one(d: &Dl) -> anyhow::Result<()> {
    let mut last_err = anyhow::anyhow!("download failed");
    for attempt in 0..3 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(600 * attempt)).await;
        }
        match try_download(d).await {
            Ok(()) => return Ok(()),
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

async fn try_download(d: &Dl) -> anyhow::Result<()> {
    if let Some(dir) = d.path.parent() {
        tokio::fs::create_dir_all(dir).await?;
    }
    let res = http().get(url(&d.url)).send().await?;
    if !res.status().is_success() {
        anyhow::bail!("{} returned HTTP {}", d.url, res.status().as_u16());
    }
    let tmp = d.path.with_extension(format!("part{}", std::process::id()));
    let mut f = tokio::fs::File::create(&tmp).await?;
    let mut stream = res.bytes_stream();
    let mut hasher = <sha1::Sha1 as sha1::Digest>::new();
    let mut size = 0u64;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        sha1::Digest::update(&mut hasher, &chunk);
        size += chunk.len() as u64;
        f.write_all(&chunk).await?;
    }
    f.flush().await?;
    drop(f);
    if let Some(expected) = &d.sha1 {
        let got = hex::encode(sha1::Digest::finalize(hasher));
        if !got.eq_ignore_ascii_case(expected) {
            let _ = tokio::fs::remove_file(&tmp).await;
            anyhow::bail!("hash mismatch for {}", d.path.file_name().unwrap_or_default().to_string_lossy());
        }
    } else if let Some(s) = d.size {
        if s != size {
            let _ = tokio::fs::remove_file(&tmp).await;
            anyhow::bail!("size mismatch for {}", d.url);
        }
    }
    tokio::fs::rename(&tmp, &d.path).await?;
    Ok(())
}
