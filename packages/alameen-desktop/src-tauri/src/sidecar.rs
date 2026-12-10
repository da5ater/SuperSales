//! What a sidecar is: its spec (how to start, check, stop and restart it) and its state.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::config::{Binaries, DesktopConfig};

/// Declaration order is start order; stop runs in reverse.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
pub enum SidecarId {
    Postgres,
    Redis,
    Server,
    Worker,
    Front,
}

impl SidecarId {
    pub const ALL: [SidecarId; 5] =
        [SidecarId::Postgres, SidecarId::Redis, SidecarId::Server, SidecarId::Worker, SidecarId::Front];

    pub fn name(self) -> &'static str {
        match self {
            SidecarId::Postgres => "postgres",
            SidecarId::Redis => "redis",
            SidecarId::Server => "server",
            SidecarId::Worker => "worker",
            SidecarId::Front => "front",
        }
    }
}

#[derive(Debug, Clone)]
pub struct SidecarSpec {
    pub id: SidecarId,
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub cwd: PathBuf,
    /// The whole environment of the process (spawned with a cleared env). Always holds the instance marker
    /// and TMPDIR.
    pub env: BTreeMap<String, String>,
    pub port: Option<u16>,
    pub health: HealthCheck,
    pub start_timeout: Duration,
    pub stop: StopMethod,
    pub restart: RestartPolicy,
    pub log: PathBuf,
}

#[derive(Debug, Clone)]
pub enum HealthCheck {
    PgIsReady { pg_isready: PathBuf, port: u16 },
    RedisPing { port: u16 },
    HttpOk { port: u16, path: &'static str },
    AliveFor(Duration),
}

#[derive(Debug, Clone)]
pub enum StopMethod {
    /// `pg_ctl stop -m fast`, then `-m immediate` (crash-safe through the WAL). Never SIGKILL.
    PgCtl { pg_ctl: PathBuf, data_dir: PathBuf, timeout: Duration },
    /// RESP `SHUTDOWN SAVE`, then SIGTERM, then SIGKILL.
    RedisShutdown { port: u16, timeout: Duration },
    /// SIGTERM to the process group, SIGKILL after `grace`.
    TermGroup { grace: Duration },
}

#[derive(Debug, Clone, Copy)]
pub enum RestartPolicy {
    Never,
    OnFailure { max: usize, within: Duration },
}

impl RestartPolicy {
    /// Whether one more restart fits, given the restarts already made (oldest first). Prunes old ones.
    pub fn allows(self, history: &mut Vec<Instant>, now: Instant) -> bool {
        match self {
            RestartPolicy::Never => false,
            RestartPolicy::OnFailure { max, within } => {
                history.retain(|t| now.duration_since(*t) < within);
                history.len() < max
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ProcIdentity {
    pub pid: u32,
    /// Field 22 of /proc/<pid>/stat: a reused pid has a different start time.
    pub start_time: u64,
}

#[derive(Debug, Clone)]
pub enum SidecarState {
    Stopped,
    Starting { proc: ProcIdentity, since: Instant },
    Healthy { proc: ProcIdentity },
    Stopping { proc: ProcIdentity },
    Failed { reason: FailReason },
}

impl SidecarState {
    pub fn proc(&self) -> Option<ProcIdentity> {
        match self {
            SidecarState::Starting { proc, .. } | SidecarState::Healthy { proc } | SidecarState::Stopping { proc } => {
                Some(*proc)
            }
            SidecarState::Stopped | SidecarState::Failed { .. } => None,
        }
    }
    pub fn label(&self) -> &'static str {
        match self {
            SidecarState::Stopped => "stopped",
            SidecarState::Starting { .. } => "starting",
            SidecarState::Healthy { .. } => "healthy",
            SidecarState::Stopping { .. } => "stopping",
            SidecarState::Failed { .. } => "failed",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "detail")]
pub enum FailReason {
    PortTaken { port: u16, owner: Option<String> },
    ExitedEarly(String),
    HealthTimeout,
    DiedWhileRunning(String),
    TooManyRestarts,
    SpawnFailed(String),
}

impl std::fmt::Display for FailReason {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FailReason::PortTaken { port, owner } => match owner {
                Some(o) => write!(f, "port {port} is taken by {o} (set ALAMEEN_DESKTOP_PORT_BASE to move every port)"),
                None => write!(f, "port {port} is taken (set ALAMEEN_DESKTOP_PORT_BASE to move every port)"),
            },
            FailReason::ExitedEarly(s) => write!(f, "exited before it was healthy ({s})"),
            FailReason::HealthTimeout => write!(f, "did not become healthy in time"),
            FailReason::DiedWhileRunning(s) => write!(f, "stopped unexpectedly ({s})"),
            FailReason::TooManyRestarts => write!(f, "kept crashing (3 restarts in 5 minutes)"),
            FailReason::SpawnFailed(s) => write!(f, "could not start: {s}"),
        }
    }
}

/// The five sidecars of the stack.
pub fn stack_specs(cfg: &DesktopConfig, bins: &Binaries, instance: &str) -> Vec<SidecarSpec> {
    let paths = cfg.paths();
    let ports = cfg.ports();
    let rt = &cfg.runtime;
    let base_env = base_env(cfg, bins, instance);
    let log = |id: SidecarId| paths.logs.join(format!("{}.log", id.name()));
    let os = |s: &str| OsString::from(s);
    let loopback = cfg.shell_dir().join("sidecar/loopback.cjs");
    let restart = RestartPolicy::OnFailure { max: 3, within: Duration::from_secs(300) };
    let node_spec = |id, args: Vec<OsString>, port, health, start_timeout, grace| SidecarSpec {
        id,
        program: bins.node.clone(),
        args,
        cwd: paths.run.clone(),
        env: base_env.clone(),
        port,
        health,
        start_timeout,
        stop: StopMethod::TermGroup { grace },
        restart,
        log: log(id),
    };
    vec![
        SidecarSpec {
            id: SidecarId::Postgres,
            program: bins.postgres.clone(),
            args: vec![
                os("-D"),
                paths.pg.clone().into(),
                os("-p"),
                os(&ports.pg.to_string()),
                os("-k"),
                paths.run.clone().into(),
                os("-c"),
                os("listen_addresses=127.0.0.1"),
                os("-c"),
                os(&format!("shared_buffers={}MB", cfg.pg_shared_buffers_mb)),
            ],
            cwd: paths.root.clone(),
            env: base_env.clone(),
            port: Some(ports.pg),
            health: HealthCheck::PgIsReady { pg_isready: bins.pg_isready.clone(), port: ports.pg },
            start_timeout: Duration::from_secs(60),
            stop: StopMethod::PgCtl {
                pg_ctl: bins.pg_ctl.clone(),
                data_dir: paths.pg.clone(),
                timeout: Duration::from_secs(20),
            },
            restart: RestartPolicy::Never,
            log: log(SidecarId::Postgres),
        },
        SidecarSpec {
            id: SidecarId::Redis,
            program: bins.redis.clone(),
            args: [
                "--port",
                &ports.redis.to_string(),
                "--bind",
                "127.0.0.1",
                "--dir",
                &paths.redis.to_string_lossy(),
                "--maxmemory",
                &format!("{}mb", cfg.redis_maxmemory_mb),
                "--maxmemory-policy",
                "noeviction",
                "--daemonize",
                "no",
                // Valkey's proc title rewrite clobbers /proc/<pid>/environ, which hides the instance marker
                // from the leftover scan.
                "--set-proc-title",
                "no",
            ]
            .iter()
            .map(|s| os(s))
            .collect(),
            cwd: paths.redis.clone(),
            env: base_env.clone(),
            port: Some(ports.redis),
            health: HealthCheck::RedisPing { port: ports.redis },
            start_timeout: Duration::from_secs(20),
            stop: StopMethod::RedisShutdown { port: ports.redis, timeout: Duration::from_secs(5) },
            restart: RestartPolicy::Never,
            log: log(SidecarId::Redis),
        },
        node_spec(
            SidecarId::Server,
            vec![
                os(&format!("--max-old-space-size={}", cfg.server_heap_mb)),
                os("--require"),
                loopback.clone().into(),
                rt.server_dist().join("main.js").into(),
            ],
            Some(ports.server),
            HealthCheck::HttpOk { port: ports.server, path: "/healthz" },
            Duration::from_secs(180),
            Duration::from_secs(10),
        ),
        node_spec(
            SidecarId::Worker,
            vec![
                os(&format!("--max-old-space-size={}", cfg.worker_heap_mb)),
                os("--require"),
                loopback.into(),
                rt.server_dist().join("queue-worker/queue-worker.js").into(),
            ],
            None,
            HealthCheck::AliveFor(Duration::from_secs(3)),
            Duration::from_secs(30),
            Duration::from_secs(10),
        ),
        node_spec(
            SidecarId::Front,
            vec![
                rt.dev_dir().join("serve-front.mjs").into(),
                rt.front_build().into(),
                os(&ports.front.to_string()),
                os(&cfg.server_url()),
            ],
            Some(ports.front),
            HealthCheck::HttpOk { port: ports.front, path: "/" },
            Duration::from_secs(20),
            Duration::from_secs(5),
        ),
    ]
}

/// The environment every sidecar and provisioning command gets: nothing inherited but PATH, HOME, LANG and
/// the user's identity, plus the instance marker and a TMPDIR under the data dir (/tmp is a RAM disk here).
pub fn base_env(cfg: &DesktopConfig, bins: &Binaries, instance: &str) -> BTreeMap<String, String> {
    let mut env = BTreeMap::new();
    for key in ["HOME", "USER", "LOGNAME", "LANG", "SYSTEMROOT", "LOCALAPPDATA", "APPDATA", "USERPROFILE"] {
        if let Ok(v) = std::env::var(key) {
            env.insert(key.to_string(), v);
        }
    }
    let mut path = vec![];
    if let Some(dir) = bins.node.parent() {
        path.push(dir.to_path_buf());
    }
    path.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()));
    env.insert("PATH".into(), std::env::join_paths(path).unwrap_or_default().to_string_lossy().into_owned());
    env.insert("TMPDIR".into(), cfg.paths().tmp.to_string_lossy().into_owned());
    env.insert(MARKER_KEY.into(), instance.to_string());
    env
}

pub const MARKER_KEY: &str = "ALAMEEN_DESKTOP_INSTANCE";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restart_policy_counts_inside_the_window() {
        let policy = RestartPolicy::OnFailure { max: 3, within: Duration::from_secs(300) };
        let t0 = Instant::now();
        let mut history = vec![];
        for i in 0..3 {
            assert!(policy.allows(&mut history, t0 + Duration::from_secs(i)));
            history.push(t0 + Duration::from_secs(i));
        }
        assert!(!policy.allows(&mut history, t0 + Duration::from_secs(10)));
        // The first restart ages out of the window: one more is allowed.
        assert!(policy.allows(&mut history, t0 + Duration::from_secs(300)));
        assert!(!RestartPolicy::Never.allows(&mut vec![], t0));
    }
}
