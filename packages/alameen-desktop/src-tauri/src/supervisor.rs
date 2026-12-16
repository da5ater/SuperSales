//! The stack supervisor: one task owns every sidecar's state (one writer). Sidecar wait tasks only report
//! exits on the command channel. Start follows the plan; stop runs in reverse order, each to completion.

use std::collections::BTreeMap;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, watch};

use crate::orphans::{self, Leftovers};
use crate::platform;
use crate::sidecar::{FailReason, HealthCheck, ProcIdentity, SidecarId, SidecarSpec, SidecarState, StopMethod};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum InitStep {
    Secrets,
    InitDb,
    CreateDatabase,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum ProvisionStep {
    Schema,
    InstanceCommands,
    CacheFlush,
    Workspaces,
    Migrations,
    CronTrigger,
    /// alameen/dev/app.sh: the alameen app, make-it-ours (Twenty's sample records, our menu and labels).
    AppInstall,
    /// alameen/dev/seed.mjs: onboarding done, Dad and the verify login joined, the Arabic sample.
    Seed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StackError {
    pub message: String,
    pub log: Option<PathBuf>,
}

impl StackError {
    pub fn new(message: impl Into<String>) -> StackError {
        StackError { message: message.into(), log: None }
    }
    pub fn with_log(mut self, log: PathBuf) -> StackError {
        self.log = Some(log);
        self
    }
    fn cancelled() -> StackError {
        StackError::new("cancelled: the shell is stopping")
    }
}

/// What the splash shows, emitted as the `stack` event.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "phase", content = "detail")]
pub enum StackPhase {
    Locking,
    CleaningLeftovers,
    Initializing(InitStep),
    Starting(SidecarId),
    Provisioning(ProvisionStep),
    Ready { front_url: String },
    Recovering(SidecarId),
    Stopping,
    Stopped,
    Failed(StackError),
}

#[derive(Debug, Clone)]
pub enum PlanStep {
    Init(InitStep),
    /// Spawned together, then each waited healthy in this order.
    Start(Vec<SidecarId>),
    Provision(ProvisionStep),
}

pub type StepFuture<'a> = Pin<Box<dyn Future<Output = Result<(), StackError>> + Send + 'a>>;

/// Init and provisioning steps. Each converges: it probes, then acts only on the difference.
pub trait Steps: Send + Sync + 'static {
    fn run<'a>(&'a self, step: &'a PlanStep, cancel: &'a watch::Receiver<bool>) -> StepFuture<'a>;
}

#[cfg(test)]
pub struct NoSteps;
#[cfg(test)]
impl Steps for NoSteps {
    fn run<'a>(&'a self, _: &'a PlanStep, _: &'a watch::Receiver<bool>) -> StepFuture<'a> {
        Box::pin(async { Ok(()) })
    }
}

pub struct StackDef {
    pub specs: Vec<SidecarSpec>,
    pub plan: Vec<PlanStep>,
    pub steps: Arc<dyn Steps>,
    pub leftovers: Option<Leftovers>,
    pub front_url: String,
    /// `<data>/stack.json`: phase and live sidecars, for status, verify and measure-ram.
    pub stack_file: Option<PathBuf>,
}

enum Cmd {
    Retry,
    Exited { id: SidecarId, generation: u64, status: String },
    Shutdown,
}

struct Running {
    proc: ProcIdentity,
    generation: u64,
    exit: watch::Receiver<Option<String>>,
}

#[derive(Clone)]
pub struct SupervisorHandle {
    cmd: mpsc::UnboundedSender<Cmd>,
    cancel: Arc<watch::Sender<bool>>,
    phase: watch::Receiver<StackPhase>,
    done: watch::Receiver<bool>,
}

impl SupervisorHandle {
    pub fn phase(&self) -> watch::Receiver<StackPhase> {
        self.phase.clone()
    }

    pub fn retry(&self) {
        let _ = self.cmd.send(Cmd::Retry);
    }

    /// Stops everything the stack started (reverse order) and returns once it is all gone. Idempotent.
    pub async fn shutdown(&self) {
        self.cancel.send_replace(true);
        let _ = self.cmd.send(Cmd::Shutdown);
        let mut done = self.done.clone();
        let _ = done.wait_for(|d| *d).await;
    }
}

pub struct Supervisor {
    specs: BTreeMap<SidecarId, SidecarSpec>,
    def: StackDef,
    states: BTreeMap<SidecarId, SidecarState>,
    running: BTreeMap<SidecarId, Running>,
    restarts: BTreeMap<SidecarId, Vec<Instant>>,
    generation: u64,
    phase: watch::Sender<StackPhase>,
    cmd_tx: mpsc::UnboundedSender<Cmd>,
    cmd_rx: mpsc::UnboundedReceiver<Cmd>,
    cancel: watch::Receiver<bool>,
    done: watch::Sender<bool>,
}

impl Supervisor {
    /// A stack that cannot be built (bad config, missing binaries): Failed with `err` on every attempt, so the
    /// splash shows it like any other failure.
    pub fn spawn_failed(err: StackError) -> SupervisorHandle {
        struct Fails(StackError);
        impl Steps for Fails {
            fn run<'a>(&'a self, _: &'a PlanStep, _: &'a watch::Receiver<bool>) -> StepFuture<'a> {
                Box::pin(async { Err(self.0.clone()) })
            }
        }
        Supervisor::spawn(StackDef {
            specs: vec![],
            plan: vec![PlanStep::Init(InitStep::Secrets)],
            steps: Arc::new(Fails(err)),
            leftovers: None,
            front_url: String::new(),
            stack_file: None,
        })
    }

    pub fn spawn(def: StackDef) -> SupervisorHandle {
        let (cmd_tx, cmd_rx) = mpsc::unbounded_channel();
        let (cancel_tx, cancel_rx) = watch::channel(false);
        let (phase_tx, phase_rx) = watch::channel(StackPhase::Locking);
        let (done_tx, done_rx) = watch::channel(false);
        let handle = SupervisorHandle {
            cmd: cmd_tx.clone(),
            cancel: Arc::new(cancel_tx),
            phase: phase_rx,
            done: done_rx,
        };
        let sup = Supervisor {
            specs: def.specs.iter().map(|s| (s.id, s.clone())).collect(),
            states: def.specs.iter().map(|s| (s.id, SidecarState::Stopped)).collect(),
            def,
            running: BTreeMap::new(),
            restarts: BTreeMap::new(),
            generation: 0,
            phase: phase_tx,
            cmd_tx,
            cmd_rx,
            cancel: cancel_rx,
            done: done_tx,
        };
        tokio::spawn(sup.run());
        handle
    }

    async fn run(mut self) {
        'attempt: loop {
            match self.start().await {
                Ok(()) => self.set_phase(StackPhase::Ready { front_url: self.def.front_url.clone() }),
                Err(_) if self.cancelled() => {}
                Err(e) => self.fail(e).await,
            }
            while let Some(cmd) = self.cmd_rx.recv().await {
                match cmd {
                    Cmd::Shutdown => break,
                    Cmd::Retry if matches!(*self.phase.borrow(), StackPhase::Failed(_)) && !self.cancelled() => {
                        continue 'attempt
                    }
                    Cmd::Retry => {}
                    Cmd::Exited { id, generation, status } => {
                        if self.running.get(&id).is_some_and(|r| r.generation == generation) {
                            self.on_exit(id, status).await;
                        }
                    }
                }
                if self.cancelled() {
                    break;
                }
            }
            break;
        }
        self.set_phase(StackPhase::Stopping);
        self.stop_all().await;
        self.set_phase(StackPhase::Stopped);
        self.done.send_replace(true);
    }

    fn cancelled(&self) -> bool {
        *self.cancel.borrow()
    }

    fn set_phase(&self, phase: StackPhase) {
        crate::shell_log(&format!("stack: {}", serde_json::to_string(&phase).unwrap_or_default()));
        self.phase.send_replace(phase);
        self.write_stack_file();
    }

    fn set_state(&mut self, id: SidecarId, state: SidecarState) {
        crate::shell_log(&format!("{}: {}", id.name(), state.label()));
        self.states.insert(id, state);
        self.write_stack_file();
    }

    fn write_stack_file(&self) {
        let Some(path) = &self.def.stack_file else { return };
        #[derive(Serialize)]
        struct Entry {
            id: SidecarId,
            state: &'static str,
            pid: Option<u32>,
            start_time: Option<u64>,
        }
        let body = serde_json::json!({
            "shell_pid": std::process::id(),
            "phase": &*self.phase.borrow(),
            "sidecars": self.states.iter().map(|(id, s)| Entry {
                id: *id,
                state: s.label(),
                pid: s.proc().map(|p| p.pid),
                start_time: s.proc().map(|p| p.start_time),
            }).collect::<Vec<_>>(),
        });
        let _ = crate::write_atomic(path, serde_json::to_string_pretty(&body).unwrap_or_default().as_bytes());
    }

    async fn start(&mut self) -> Result<(), StackError> {
        self.set_phase(StackPhase::CleaningLeftovers);
        let left = self.stop_leftovers().await;
        if !left.is_empty() {
            let list: Vec<String> = left.iter().map(|l| format!("{} ({})", l.proc.pid, l.comm)).collect();
            return Err(StackError::new(format!("leftover processes would not stop: {}", list.join(", "))));
        }
        for spec in self.specs.values() {
            if let Some(port) = spec.port {
                if port_taken(port) {
                    let owner = platform::port_owner(port).map(|(pid, comm)| format!("{comm} (pid {pid})"));
                    let reason = FailReason::PortTaken { port, owner };
                    return Err(StackError::new(format!("{}: {reason}", spec.id.name())));
                }
            }
        }
        for step in self.def.plan.clone() {
            if self.cancelled() {
                return Err(StackError::cancelled());
            }
            match &step {
                PlanStep::Init(s) => self.set_phase(StackPhase::Initializing(*s)),
                PlanStep::Provision(s) => self.set_phase(StackPhase::Provisioning(*s)),
                PlanStep::Start(ids) => {
                    for &id in ids {
                        self.set_phase(StackPhase::Starting(id));
                        self.spawn_sidecar(id)?;
                    }
                    for &id in ids {
                        self.wait_healthy(id).await?;
                    }
                    continue;
                }
            }
            let steps = self.def.steps.clone();
            steps.run(&step, &self.cancel).await?;
        }
        Ok(())
    }

    fn spawn_sidecar(&mut self, id: SidecarId) -> Result<(), StackError> {
        let spec = &self.specs[&id];
        let log = rotate_log(&spec.log).map_err(|e| StackError::new(format!("{}: log {e}", id.name())))?;
        let err_log = log.try_clone().map_err(|e| StackError::new(e.to_string()))?;
        let mut cmd = tokio::process::Command::new(&spec.program);
        cmd.args(&spec.args)
            .current_dir(&spec.cwd)
            .env_clear()
            .envs(&spec.env)
            .stdin(Stdio::null())
            .stdout(log)
            .stderr(err_log);
        #[cfg(unix)]
        cmd.process_group(0);
        let mut child = cmd.spawn().map_err(|e| {
            let reason = FailReason::SpawnFailed(format!("{}: {e}", spec.program.display()));
            StackError::new(format!("{}: {reason}", id.name()))
        })?;
        let pid = child.id().unwrap_or(0);
        let proc = platform::identity(pid).unwrap_or(ProcIdentity { pid, start_time: 0 });
        self.generation += 1;
        let generation = self.generation;
        let (exit_tx, exit_rx) = watch::channel(None);
        let cmd_tx = self.cmd_tx.clone();
        tokio::spawn(async move {
            let status = match child.wait().await {
                Ok(s) => describe_exit(s),
                Err(e) => format!("wait failed: {e}"),
            };
            exit_tx.send_replace(Some(status.clone()));
            let _ = cmd_tx.send(Cmd::Exited { id, generation, status });
        });
        crate::shell_log(&format!("{}: spawned pid {pid} (log {})", id.name(), spec.log.display()));
        self.running.insert(id, Running { proc, generation, exit: exit_rx });
        self.set_state(id, SidecarState::Starting { proc, since: Instant::now() });
        Ok(())
    }

    async fn wait_healthy(&mut self, id: SidecarId) -> Result<(), StackError> {
        let spec = self.specs[&id].clone();
        let since = Instant::now();
        let deadline = since + spec.start_timeout;
        loop {
            if self.cancelled() {
                return Err(StackError::cancelled());
            }
            let Some(run) = self.running.get(&id) else {
                return Err(StackError::new(format!("{} is not running", id.name())));
            };
            let proc = run.proc;
            let exited = run.exit.borrow().clone();
            if let Some(status) = exited {
                return Err(self.sidecar_failed(id, FailReason::ExitedEarly(status)));
            }
            if check_health(&spec.health, since).await {
                self.set_state(id, SidecarState::Healthy { proc });
                return Ok(());
            }
            if Instant::now() >= deadline {
                return Err(self.sidecar_failed(id, FailReason::HealthTimeout));
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    }

    fn sidecar_failed(&mut self, id: SidecarId, reason: FailReason) -> StackError {
        let message = format!("{}: {reason}", id.name());
        self.set_state(id, SidecarState::Failed { reason });
        StackError::new(message).with_log(self.specs[&id].log.clone())
    }

    async fn on_exit(&mut self, id: SidecarId, status: String) {
        self.running.remove(&id);
        let policy = self.specs[&id].restart;
        let now = Instant::now();
        if !policy.allows(self.restarts.entry(id).or_default(), now) {
            let reason = match policy {
                crate::sidecar::RestartPolicy::Never => FailReason::DiedWhileRunning(status),
                _ => FailReason::TooManyRestarts,
            };
            let err = self.sidecar_failed(id, reason);
            return self.fail(err).await;
        }
        self.restarts.entry(id).or_default().push(now);
        self.set_state(id, SidecarState::Failed { reason: FailReason::DiedWhileRunning(status) });
        self.set_phase(StackPhase::Recovering(id));
        // The worker runs against the server's dist and queues: cycle it with the server.
        let ids: &[SidecarId] = if id == SidecarId::Server {
            self.stop_one(SidecarId::Worker).await;
            &[SidecarId::Server, SidecarId::Worker]
        } else {
            std::slice::from_ref(&id)
        };
        for &rid in ids {
            if let Err(e) = self.restart_one(rid).await {
                if !self.cancelled() {
                    self.fail(e).await;
                }
                return;
            }
        }
        self.set_phase(StackPhase::Ready { front_url: self.def.front_url.clone() });
    }

    async fn restart_one(&mut self, id: SidecarId) -> Result<(), StackError> {
        self.spawn_sidecar(id)?;
        self.wait_healthy(id).await
    }

    /// A failed stack runs nothing: stop every sidecar, then show the error.
    async fn fail(&mut self, err: StackError) {
        crate::shell_log(&format!("stack failed: {}", err.message));
        self.stop_all().await;
        self.set_phase(StackPhase::Failed(err));
    }

    async fn stop_all(&mut self) {
        for id in SidecarId::ALL.iter().rev() {
            self.stop_one(*id).await;
        }
        let left = self.stop_leftovers().await;
        if !left.is_empty() {
            crate::shell_log(&format!("{} marked process(es) survived the stop", left.len()));
        }
    }

    async fn stop_leftovers(&self) -> Vec<orphans::Leftover> {
        match &self.def.leftovers {
            Some(l) => orphans::stop_leftovers(l).await,
            None => vec![],
        }
    }

    async fn stop_one(&mut self, id: SidecarId) {
        let Some(mut run) = self.running.remove(&id) else { return };
        if run.exit.borrow().is_none() {
            self.set_state(id, SidecarState::Stopping { proc: run.proc });
            match self.specs[&id].stop.clone() {
                StopMethod::PgCtl { pg_ctl, data_dir, timeout } => {
                    for mode in ["fast", "immediate"] {
                        let _ = tokio::process::Command::new(&pg_ctl)
                            .args(["stop", "-w", "-t", &timeout.as_secs().to_string(), "-m", mode, "-D"])
                            .arg(&data_dir)
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .status()
                            .await;
                        if wait_exit(&mut run.exit, Duration::from_secs(5)).await {
                            break;
                        }
                    }
                }
                StopMethod::RedisShutdown { port, timeout } => {
                    let _ = resp(port, "SHUTDOWN SAVE").await;
                    if !wait_exit(&mut run.exit, timeout).await {
                        platform::signal(&run.proc, platform::SIGTERM);
                        if !wait_exit(&mut run.exit, Duration::from_secs(5)).await {
                            platform::signal(&run.proc, platform::SIGKILL);
                            wait_exit(&mut run.exit, Duration::from_secs(5)).await;
                        }
                    }
                }
                StopMethod::TermGroup { grace } => {
                    platform::signal_group(&run.proc, platform::SIGTERM);
                    if !wait_exit(&mut run.exit, grace).await {
                        crate::shell_log(&format!("{}: no exit {grace:?} after SIGTERM, SIGKILL", id.name()));
                        platform::signal_group(&run.proc, platform::SIGKILL);
                        wait_exit(&mut run.exit, Duration::from_secs(5)).await;
                    }
                }
            }
        }
        self.set_state(id, SidecarState::Stopped);
    }
}

/// The webview opens `localhost`, which WebKit may resolve to ::1 first: a listener on [::1]:port would get
/// our page's requests. Any bind error on 127.0.0.1 counts; on ::1 only "in use" does (IPv6 may be off).
fn port_taken(port: u16) -> bool {
    std::net::TcpListener::bind(("127.0.0.1", port)).is_err()
        || matches!(std::net::TcpListener::bind(("::1", port)), Err(e) if e.kind() == std::io::ErrorKind::AddrInUse)
}

async fn wait_exit(exit: &mut watch::Receiver<Option<String>>, within: Duration) -> bool {
    matches!(tokio::time::timeout(within, exit.wait_for(|s| s.is_some())).await, Ok(Ok(_)))
}

pub(crate) fn describe_exit(status: std::process::ExitStatus) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(sig) = status.signal() {
            return format!("killed by signal {sig}");
        }
    }
    match status.code() {
        Some(c) => format!("exit code {c}"),
        None => "exited".into(),
    }
}

/// Opens `<id>.log` for this run and keeps the previous one as `<id>.1.log`.
fn rotate_log(path: &std::path::Path) -> std::io::Result<std::fs::File> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    if path.exists() {
        std::fs::rename(path, path.with_extension("1.log"))?;
    }
    std::fs::File::create(path)
}

async fn check_health(check: &HealthCheck, since: Instant) -> bool {
    match check {
        HealthCheck::PgIsReady { pg_isready, port } => tokio::process::Command::new(pg_isready)
            .args(["-q", "-t", "2", "-h", "127.0.0.1", "-p", &port.to_string()])
            .status()
            .await
            .is_ok_and(|s| s.success()),
        HealthCheck::RedisPing { port } => resp(*port, "PING").await.is_ok_and(|r| r.starts_with("+PONG")),
        HealthCheck::HttpOk { port, path } => http_status(*port, path).await == Some(200),
        HealthCheck::AliveFor(d) => since.elapsed() >= *d,
    }
}

/// One inline RESP command over TCP, first reply line back. No client crate.
pub async fn resp(port: u16, command: &str) -> std::io::Result<String> {
    let io = async {
        let mut s = TcpStream::connect(("127.0.0.1", port)).await?;
        s.write_all(format!("{command}\r\n").as_bytes()).await?;
        let mut buf = vec![0u8; 512];
        let n = s.read(&mut buf).await?;
        Ok(String::from_utf8_lossy(&buf[..n]).into_owned())
    };
    tokio::time::timeout(Duration::from_secs(2), io)
        .await
        .unwrap_or_else(|_| Err(std::io::Error::new(std::io::ErrorKind::TimedOut, "redis timed out")))
}

pub async fn http_status(port: u16, path: &str) -> Option<u16> {
    let io = async {
        let mut s = TcpStream::connect(("127.0.0.1", port)).await.ok()?;
        s.write_all(format!("GET {path} HTTP/1.0\r\nHost: localhost:{port}\r\n\r\n").as_bytes()).await.ok()?;
        let mut buf = vec![0u8; 64];
        let n = s.read(&mut buf).await.ok()?;
        String::from_utf8_lossy(&buf[..n]).split_whitespace().nth(1)?.parse().ok()
    };
    tokio::time::timeout(Duration::from_secs(3), io).await.ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sidecar::RestartPolicy;
    use std::collections::BTreeMap;
    use std::ffi::OsString;

    struct Fake {
        dir: PathBuf,
        instance: String,
    }

    impl Fake {
        fn new() -> Fake {
            let dir = std::env::temp_dir().join(format!("alameen-sup-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            Fake { dir, instance: uuid::Uuid::new_v4().to_string() }
        }

        fn spec(&self, id: SidecarId, script: &str, restart: RestartPolicy) -> SidecarSpec {
            let mut env = BTreeMap::new();
            env.insert("PATH".to_string(), std::env::var("PATH").unwrap());
            env.insert(crate::sidecar::MARKER_KEY.to_string(), self.instance.clone());
            SidecarSpec {
                id,
                program: "sh".into(),
                args: vec![OsString::from("-c"), OsString::from(script)],
                cwd: self.dir.clone(),
                env,
                port: None,
                health: HealthCheck::AliveFor(Duration::from_millis(300)),
                start_timeout: Duration::from_secs(5),
                stop: StopMethod::TermGroup { grace: Duration::from_secs(1) },
                restart,
                log: self.dir.join(format!("{}.log", id.name())),
            }
        }

        fn stack(&self, specs: Vec<SidecarSpec>) -> SupervisorHandle {
            let plan = vec![
                PlanStep::Start(vec![SidecarId::Postgres]),
                PlanStep::Start(specs.iter().map(|s| s.id).filter(|id| *id != SidecarId::Postgres).collect()),
            ];
            Supervisor::spawn(StackDef {
                specs,
                plan,
                steps: Arc::new(NoSteps),
                leftovers: Some(self.leftovers()),
                front_url: "http://localhost:1/".into(),
                stack_file: Some(self.dir.join("stack.json")),
            })
        }

        /// Default fake stack: "postgres" never restarts, "server" and "worker" restart on failure.
        fn default_specs(&self) -> Vec<SidecarSpec> {
            let on_failure = RestartPolicy::OnFailure { max: 3, within: Duration::from_secs(300) };
            vec![
                self.spec(SidecarId::Postgres, "exec sleep 300", RestartPolicy::Never),
                self.spec(SidecarId::Server, "exec sleep 300", on_failure),
                self.spec(SidecarId::Worker, "exec sleep 300", on_failure),
            ]
        }

        fn pid_of(&self, id: SidecarId) -> Option<u32> {
            let v: serde_json::Value =
                serde_json::from_str(&std::fs::read_to_string(self.dir.join("stack.json")).ok()?).ok()?;
            v["sidecars"].as_array()?.iter().find(|s| s["id"] == id.name_variant())?["pid"].as_u64().map(|p| p as u32)
        }

        fn leftovers(&self) -> Leftovers {
            Leftovers {
                instance: self.instance.clone(),
                data_dir: self.dir.canonicalize().unwrap(),
                sidecar_exes: vec![],
                postgres: "/nonexistent/postgres".into(),
                pg_ctl: "pg_ctl".into(),
                pg_dir: self.dir.join("no-pg"),
            }
        }

        fn marked(&self) -> usize {
            orphans::scan(&self.leftovers()).len()
        }
    }

    impl Drop for Fake {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    impl SidecarId {
        fn name_variant(self) -> serde_json::Value {
            serde_json::to_value(self).unwrap()
        }
    }

    async fn wait_phase(h: &SupervisorHandle, pred: impl Fn(&StackPhase) -> bool) -> StackPhase {
        let mut rx = h.phase();
        let phase = tokio::time::timeout(Duration::from_secs(20), rx.wait_for(|p| pred(p)))
            .await
            .expect("phase timeout")
            .unwrap()
            .clone();
        phase
    }

    fn is_ready(p: &StackPhase) -> bool {
        matches!(p, StackPhase::Ready { .. })
    }

    fn kill(pid: u32, sig: i32) {
        unsafe { libc::kill(pid as i32, sig) };
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn starts_ready_and_stops_everything() {
        let f = Fake::new();
        let h = f.stack(f.default_specs());
        wait_phase(&h, is_ready).await;
        assert_eq!(f.marked(), 3);
        h.shutdown().await;
        assert_eq!(*h.phase().borrow(), StackPhase::Stopped);
        assert_eq!(f.marked(), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn worker_then_server_restart_postgres_fails_the_stack() {
        let f = Fake::new();
        let h = f.stack(f.default_specs());
        wait_phase(&h, is_ready).await;

        let worker = f.pid_of(SidecarId::Worker).unwrap();
        kill(worker, libc::SIGKILL);
        wait_phase(&h, |p| matches!(p, StackPhase::Recovering(SidecarId::Worker))).await;
        wait_phase(&h, is_ready).await;
        assert_ne!(f.pid_of(SidecarId::Worker), Some(worker), "worker was restarted");

        let server = f.pid_of(SidecarId::Server).unwrap();
        let worker = f.pid_of(SidecarId::Worker).unwrap();
        kill(server, libc::SIGKILL);
        wait_phase(&h, |p| matches!(p, StackPhase::Recovering(SidecarId::Server))).await;
        wait_phase(&h, is_ready).await;
        assert_ne!(f.pid_of(SidecarId::Server), Some(server));
        assert_ne!(f.pid_of(SidecarId::Worker), Some(worker), "worker cycles with the server");
        assert_eq!(f.marked(), 3);

        kill(f.pid_of(SidecarId::Postgres).unwrap(), libc::SIGKILL);
        let failed = wait_phase(&h, |p| matches!(p, StackPhase::Failed(_))).await;
        assert!(format!("{failed:?}").contains("postgres"), "{failed:?}");
        assert_eq!(f.marked(), 0, "nothing runs under a failed stack");

        h.retry();
        wait_phase(&h, is_ready).await;
        assert_eq!(f.marked(), 3);
        h.shutdown().await;
        assert_eq!(f.marked(), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn fourth_crash_in_the_window_fails() {
        let f = Fake::new();
        let h = f.stack(f.default_specs());
        wait_phase(&h, is_ready).await;
        for _ in 0..3 {
            let pid = f.pid_of(SidecarId::Worker).unwrap();
            kill(pid, libc::SIGKILL);
            wait_phase(&h, |p| matches!(p, StackPhase::Recovering(_))).await;
            wait_phase(&h, is_ready).await;
        }
        kill(f.pid_of(SidecarId::Worker).unwrap(), libc::SIGKILL);
        let failed = wait_phase(&h, |p| matches!(p, StackPhase::Failed(_))).await;
        assert!(format!("{failed:?}").contains("kept crashing"), "{failed:?}");
        assert_eq!(f.marked(), 0);
        h.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn early_exit_fails_and_stops_the_rest() {
        let f = Fake::new();
        let mut specs = f.default_specs();
        specs[1] = f.spec(SidecarId::Server, "exit 3", RestartPolicy::Never);
        let h = f.stack(specs);
        let failed = wait_phase(&h, |p| matches!(p, StackPhase::Failed(_))).await;
        assert!(format!("{failed:?}").contains("exit code 3"), "{failed:?}");
        assert_eq!(f.marked(), 0);
        h.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn shutdown_kills_a_stopped_or_term_ignoring_sidecar_within_budget() {
        let f = Fake::new();
        let on_failure = RestartPolicy::OnFailure { max: 3, within: Duration::from_secs(300) };
        let specs = vec![
            f.spec(SidecarId::Postgres, "exec sleep 300", RestartPolicy::Never),
            f.spec(SidecarId::Server, "trap '' TERM; sleep 300 & wait; sleep 300", on_failure),
            f.spec(SidecarId::Worker, "exec sleep 300", on_failure),
        ];
        let h = f.stack(specs);
        wait_phase(&h, is_ready).await;
        kill(f.pid_of(SidecarId::Worker).unwrap(), libc::SIGSTOP);
        let t0 = Instant::now();
        h.shutdown().await;
        // Two TermGroup stops with a 1 s grace plus SIGKILL: well under the 60 s budget scaled down.
        assert!(t0.elapsed() < Duration::from_secs(8), "shutdown took {:?}", t0.elapsed());
        assert_eq!(f.marked(), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn taken_port_fails_without_spawning() {
        let f = Fake::new();
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let mut specs = f.default_specs();
        specs[1].port = Some(port);
        let h = f.stack(specs);
        let failed = wait_phase(&h, |p| matches!(p, StackPhase::Failed(_))).await;
        assert!(format!("{failed:?}").contains(&format!("port {port} is taken")), "{failed:?}");
        assert_eq!(f.marked(), 0);
        assert!(listener.local_addr().is_ok(), "the foreign listener is untouched");
        h.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_listener_on_ipv6_loopback_fails_the_port_check() {
        let Ok(listener) = std::net::TcpListener::bind(("::1", 0)) else {
            eprintln!("no IPv6 loopback on this host: skipped");
            return;
        };
        let f = Fake::new();
        let port = listener.local_addr().unwrap().port();
        let mut specs = f.default_specs();
        specs[2].port = Some(port);
        let h = f.stack(specs);
        let failed = wait_phase(&h, |p| matches!(p, StackPhase::Failed(_))).await;
        assert!(format!("{failed:?}").contains(&format!("port {port} is taken")), "{failed:?}");
        assert_eq!(f.marked(), 0);
        h.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn leftovers_of_a_killed_shell_are_stopped_before_start() {
        let f = Fake::new();
        let mut leftover = std::process::Command::new("sleep")
            .arg("300")
            .env(crate::sidecar::MARKER_KEY, &f.instance)
            .spawn()
            .unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;
        let h = f.stack(f.default_specs());
        wait_phase(&h, is_ready).await;
        assert!(leftover.try_wait().unwrap().is_some(), "the leftover was stopped");
        assert_eq!(f.marked(), 3, "exactly one of each sidecar");
        h.shutdown().await;
    }
}
