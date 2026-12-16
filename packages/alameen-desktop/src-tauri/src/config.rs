//! Desktop configuration: one typed struct, layered defaults < `<data>/desktop.toml` < `ALAMEEN_DESKTOP_*` env.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Deserialize;

#[derive(Debug, Clone)]
pub struct DesktopConfig {
    pub data_dir: PathBuf,
    pub port_base: u16,
    pub runtime: Runtime,
    pub server_heap_mb: u32,
    pub worker_heap_mb: u32,
    pub pg_shared_buffers_mb: u32,
    pub redis_maxmemory_mb: u32,
    /// Start the Facebook group watcher once a day (daily.rs). `group_watcher = false` in desktop.toml or
    /// ALAMEEN_DESKTOP_GROUP_WATCHER=0 turns it off; a second launch with --run-group-watcher still runs it.
    pub group_watcher_daily: bool,
}

#[derive(Debug, Clone)]
pub enum Runtime {
    /// The slice: dist, scripts and the front build come from a repo checkout.
    Repo { root: PathBuf },
}

impl Runtime {
    pub fn repo_root(&self) -> &Path {
        match self {
            Runtime::Repo { root } => root,
        }
    }
    pub fn server_dir(&self) -> PathBuf {
        self.repo_root().join("packages/twenty-server")
    }
    pub fn server_dist(&self) -> PathBuf {
        self.server_dir().join("dist")
    }
    pub fn front_build(&self) -> PathBuf {
        self.repo_root().join("packages/twenty-front/build")
    }
    pub fn dev_dir(&self) -> PathBuf {
        self.repo_root().join("alameen/dev")
    }
    pub fn app_dir(&self) -> PathBuf {
        self.repo_root().join("packages/twenty-apps/alameen")
    }
}

/// Fixed per data dir, never shifted: the front origin is the webview's storage key, so a moved port signs
/// the user out. Same layout as alameen/dev/.env.example.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ports {
    pub server: u16,
    pub front: u16,
    pub pg: u16,
    pub redis: u16,
}

impl Ports {
    pub fn from_base(base: u16) -> Ports {
        Ports { server: base, front: base + 1, pg: base + 32, redis: base + 79 }
    }
    pub fn all(&self) -> [u16; 4] {
        [self.pg, self.redis, self.server, self.front]
    }
}

#[derive(Debug, Clone)]
pub struct Binaries {
    pub node: PathBuf,
    pub postgres: PathBuf,
    pub pg_ctl: PathBuf,
    pub initdb: PathBuf,
    pub pg_isready: PathBuf,
    pub psql: PathBuf,
    pub redis: PathBuf,
    /// redis-cli, or valkey-cli where Valkey ships only that: alameen/dev's scripts purge cache keys and
    /// check the cron trigger with it.
    pub redis_cli: PathBuf,
}

/// Every path under the data dir, in one place.
#[derive(Debug, Clone)]
pub struct DataPaths {
    pub root: PathBuf,
    pub lock: PathBuf,
    pub socket: PathBuf,
    pub instance_id: PathBuf,
    pub secrets: PathBuf,
    pub state: PathBuf,
    /// Present from the moment the first run creates the database until it saves first_run_complete.
    pub first_run_pending: PathBuf,
    pub stack: PathBuf,
    pub pg: PathBuf,
    pub pg_tmp: PathBuf,
    pub redis: PathBuf,
    pub run: PathBuf,
    pub env_file: PathBuf,
    pub app_env: PathBuf,
    pub app_run: PathBuf,
    pub storage: PathBuf,
    pub tmp: PathBuf,
    pub logs: PathBuf,
    pub webview: PathBuf,
    /// When each daily job last started and how it ended (daily.rs).
    pub jobs: PathBuf,
    /// The group watcher's dir: its Facebook profile, seen.json, screenshots, lock.
    pub group_watcher: PathBuf,
}

impl DataPaths {
    pub fn new(root: &Path) -> DataPaths {
        let p = |s: &str| root.join(s);
        DataPaths {
            root: root.to_path_buf(),
            lock: p("desktop.lock"),
            socket: p("desktop.sock"),
            instance_id: p("instance-id"),
            secrets: p("secrets.json"),
            state: p("state.json"),
            first_run_pending: p("first-run.pending"),
            stack: p("stack.json"),
            pg: p("pg"),
            pg_tmp: p("pg.tmp"),
            redis: p("redis"),
            run: p("run"),
            env_file: p("run/.env"),
            app_env: p("run/alameen.env"),
            app_run: p("app"),
            storage: p("storage"),
            tmp: p("tmp"),
            logs: p("logs"),
            webview: p("webview"),
            jobs: p("jobs.json"),
            group_watcher: p("group-watcher"),
        }
    }

    pub fn ensure(&self) -> std::io::Result<()> {
        for d in [&self.root, &self.redis, &self.run, &self.storage, &self.tmp, &self.logs, &self.webview] {
            std::fs::create_dir_all(d)?;
        }
        Ok(())
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct FileConfig {
    port_base: Option<u16>,
    repo: Option<PathBuf>,
    server_heap_mb: Option<u32>,
    worker_heap_mb: Option<u32>,
    pg_shared_buffers_mb: Option<u32>,
    redis_maxmemory_mb: Option<u32>,
    group_watcher: Option<bool>,
}

pub const DEFAULT_PORT_BASE: u16 = 3700;

impl DesktopConfig {
    /// `env` is the process environment in production and a map in tests.
    pub fn load(env: &dyn Fn(&str) -> Option<String>) -> Result<DesktopConfig, String> {
        let data_dir = match env("ALAMEEN_DESKTOP_DATA_DIR") {
            Some(d) if !d.is_empty() => PathBuf::from(d),
            _ => default_data_dir(env)?,
        };
        let file: FileConfig = match std::fs::read_to_string(data_dir.join("desktop.toml")) {
            Ok(text) => toml::from_str(&text).map_err(|e| format!("{}: {e}", data_dir.join("desktop.toml").display()))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => FileConfig::default(),
            Err(e) => return Err(format!("{}: {e}", data_dir.join("desktop.toml").display())),
        };
        let num = |key: &str, from_file: Option<u32>, default: u32| -> Result<u32, String> {
            match env(key) {
                Some(v) => v.parse().map_err(|_| format!("{key}={v} is not a number")),
                None => Ok(from_file.unwrap_or(default)),
            }
        };
        let port_base = match env("ALAMEEN_DESKTOP_PORT_BASE") {
            Some(v) => v.parse().map_err(|_| format!("ALAMEEN_DESKTOP_PORT_BASE={v} is not a port"))?,
            None => file.port_base.unwrap_or(DEFAULT_PORT_BASE),
        };
        if port_base < 1024 || port_base > 65535 - 79 {
            return Err(format!("port base {port_base} is out of range (1024..{})", 65535 - 79));
        }
        let repo = env("ALAMEEN_REPO")
            .map(PathBuf::from)
            .or(file.repo)
            .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.."));
        let repo = repo.canonicalize().map_err(|e| format!("repo {}: {e}", repo.display()))?;
        Ok(DesktopConfig {
            data_dir,
            port_base,
            runtime: Runtime::Repo { root: repo },
            server_heap_mb: num("ALAMEEN_DESKTOP_SERVER_HEAP_MB", file.server_heap_mb, 1024)?,
            worker_heap_mb: num("ALAMEEN_DESKTOP_WORKER_HEAP_MB", file.worker_heap_mb, 768)?,
            pg_shared_buffers_mb: file.pg_shared_buffers_mb.unwrap_or(128),
            redis_maxmemory_mb: file.redis_maxmemory_mb.unwrap_or(128),
            group_watcher_daily: match env("ALAMEEN_DESKTOP_GROUP_WATCHER").as_deref() {
                Some("0") => false,
                Some("1") => true,
                Some(v) => return Err(format!("ALAMEEN_DESKTOP_GROUP_WATCHER={v} must be 0 or 1")),
                None => file.group_watcher.unwrap_or(true),
            },
        })
    }

    /// packages/alameen-desktop of the repo: the loopback preload lives there.
    pub fn shell_dir(&self) -> PathBuf {
        self.runtime.repo_root().join("packages/alameen-desktop")
    }

    pub fn ports(&self) -> Ports {
        Ports::from_base(self.port_base)
    }

    pub fn paths(&self) -> DataPaths {
        DataPaths::new(&self.data_dir)
    }

    pub fn front_url(&self) -> String {
        format!("http://localhost:{}/", self.ports().front)
    }

    pub fn server_url(&self) -> String {
        format!("http://localhost:{}", self.ports().server)
    }
}

/// `app_local_data_dir()` for identifier com.alameen.desktop, computed without a Tauri app so `--backend-only`
/// and the window agree. Local, not roaming: Postgres lives there.
fn default_data_dir(env: &dyn Fn(&str) -> Option<String>) -> Result<PathBuf, String> {
    if cfg!(windows) {
        let base = env("LOCALAPPDATA").ok_or("LOCALAPPDATA is not set")?;
        return Ok(PathBuf::from(base).join("com.alameen.desktop"));
    }
    let base = match env("XDG_DATA_HOME") {
        Some(d) if !d.is_empty() => PathBuf::from(d),
        _ => PathBuf::from(env("HOME").ok_or("HOME is not set")?).join(".local/share"),
    };
    Ok(base.join("com.alameen.desktop"))
}

impl Binaries {
    pub fn resolve(env: &dyn Fn(&str) -> Option<String>) -> Result<Binaries, String> {
        let path = env("PATH").unwrap_or_default();
        let find = |name: &str| -> Result<PathBuf, String> {
            std::env::split_paths(&path)
                .map(|d| d.join(name))
                .find(|p| p.is_file())
                .ok_or_else(|| format!("{name} not found on PATH"))
        };
        let node = match env("ALAMEEN_DESKTOP_NODE") {
            Some(n) if !n.is_empty() => PathBuf::from(n),
            _ => find("node")?,
        };
        Ok(Binaries {
            node,
            postgres: find("postgres")?,
            pg_ctl: find("pg_ctl")?,
            initdb: find("initdb")?,
            pg_isready: find("pg_isready")?,
            psql: find("psql")?,
            redis: find("redis-server")?,
            redis_cli: find("redis-cli")
                .or_else(|_| find("valkey-cli"))
                .map_err(|_| "redis-cli (or valkey-cli) not found on PATH".to_string())?,
        })
    }

    /// The repo pins node ^24.5 (root package.json engines).
    pub fn check_node(&self) -> Result<String, String> {
        let out = Command::new(&self.node)
            .arg("--version")
            .output()
            .map_err(|e| format!("{}: {e}", self.node.display()))?;
        let version = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if node_version_ok(&version) {
            Ok(version)
        } else {
            Err(format!(
                "{} is {version}; the server needs node ^24.5 (set ALAMEEN_DESKTOP_NODE)",
                self.node.display()
            ))
        }
    }

    /// Major version of the postgres binary, from `postgres --version` ("postgres (PostgreSQL) 18.6").
    pub fn postgres_major(&self) -> Result<u32, String> {
        let out = Command::new(&self.postgres)
            .arg("--version")
            .output()
            .map_err(|e| format!("{}: {e}", self.postgres.display()))?;
        let text = String::from_utf8_lossy(&out.stdout);
        text.split_whitespace()
            .last()
            .and_then(|v| v.split('.').next())
            .and_then(|m| m.parse().ok())
            .ok_or_else(|| format!("cannot read the postgres version from {text:?}"))
    }
}

pub fn node_version_ok(version: &str) -> bool {
    let mut parts = version.trim_start_matches('v').split('.').map(|p| p.parse::<u32>());
    matches!((parts.next(), parts.next()), (Some(Ok(24)), Some(Ok(minor))) if minor >= 5)
}

/// The Twenty server env: packages/twenty-server/.env.example with up.sh's overrides on top.
pub fn render_env(example: &str, overrides: &BTreeMap<String, String>) -> String {
    let mut seen = std::collections::BTreeSet::new();
    let mut out = String::new();
    for line in example.lines() {
        let key = line.split_once('=').map(|(k, _)| k.trim()).filter(|k| !k.starts_with('#'));
        match key.and_then(|k| overrides.get_key_value(k)) {
            Some((k, v)) => {
                seen.insert(k.clone());
                out.push_str(&format!("{k}={v}\n"));
            }
            None => {
                out.push_str(line);
                out.push('\n');
            }
        }
    }
    for (k, v) in overrides {
        if !seen.contains(k) {
            out.push_str(&format!("{k}={v}\n"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env_of(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: BTreeMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |k| map.get(k).cloned()
    }

    #[test]
    fn layers_defaults_file_and_env() {
        let dir = std::env::temp_dir().join(format!("alameen-cfg-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("desktop.toml"), "port_base = 3500\nserver_heap_mb = 900\n").unwrap();
        let d = dir.to_str().unwrap();
        let cfg = DesktopConfig::load(&env_of(&[("ALAMEEN_DESKTOP_DATA_DIR", d), ("ALAMEEN_REPO", "/")])).unwrap();
        assert_eq!((cfg.port_base, cfg.server_heap_mb, cfg.worker_heap_mb), (3500, 900, 768));
        let cfg = DesktopConfig::load(&env_of(&[
            ("ALAMEEN_DESKTOP_DATA_DIR", d),
            ("ALAMEEN_REPO", "/"),
            ("ALAMEEN_DESKTOP_PORT_BASE", "3400"),
        ]))
        .unwrap();
        assert_eq!(cfg.ports(), Ports { server: 3400, front: 3401, pg: 3432, redis: 3479 });
        std::fs::write(dir.join("desktop.toml"), "prot_base = 1\n").unwrap();
        assert!(DesktopConfig::load(&env_of(&[("ALAMEEN_DESKTOP_DATA_DIR", d), ("ALAMEEN_REPO", "/")])).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn redis_cli_is_resolved_like_the_other_binaries() {
        let dir = std::env::temp_dir().join(format!("alameen-bins-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["node", "postgres", "pg_ctl", "initdb", "pg_isready", "psql", "redis-server", "valkey-cli"] {
            std::fs::write(dir.join(name), "").unwrap();
        }
        let path = dir.to_str().unwrap();
        let bins = Binaries::resolve(&env_of(&[("PATH", path)])).unwrap();
        assert_eq!(bins.redis_cli, dir.join("valkey-cli"), "Valkey's own name when redis-cli is absent");
        std::fs::write(dir.join("redis-cli"), "").unwrap();
        assert_eq!(Binaries::resolve(&env_of(&[("PATH", path)])).unwrap().redis_cli, dir.join("redis-cli"));
        std::fs::remove_file(dir.join("redis-cli")).unwrap();
        std::fs::remove_file(dir.join("valkey-cli")).unwrap();
        let err = Binaries::resolve(&env_of(&[("PATH", path)])).unwrap_err();
        assert!(err.contains("redis-cli"), "{err}");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn node_versions() {
        assert!(node_version_ok("v24.5.0"));
        assert!(node_version_ok("v24.24.0"));
        assert!(!node_version_ok("v24.4.9"));
        assert!(!node_version_ok("v26.1.0"));
        assert!(!node_version_ok(""));
    }

    #[test]
    fn env_overrides_replace_and_append() {
        let overrides: BTreeMap<String, String> =
            [("NODE_PORT", "3400"), ("NEW_KEY", "x")].iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        let out = render_env("# NODE_PORT=1\nNODE_PORT=3000\nOTHER=1\n", &overrides);
        assert_eq!(out, "# NODE_PORT=1\nNODE_PORT=3400\nOTHER=1\nNEW_KEY=x\n");
    }
}
