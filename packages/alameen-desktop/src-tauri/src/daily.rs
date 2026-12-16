//! A desktop job the shell starts once a day while the stack is Ready, and again on request (a second launch
//! with `--run-group-watcher`). The one job today is the Facebook group watcher (alameen/dev/group-watcher.sh).
//! When it last started and how it ended live in `<data>/jobs.json`, so a restart of the shell neither repeats
//! the day's run nor skips it.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::{mpsc, watch};

use crate::platform;
use crate::supervisor::{describe_exit, StackPhase};

#[derive(Debug, Clone)]
pub struct DailyJob {
    pub name: &'static str,
    pub program: PathBuf,
    pub args: Vec<OsString>,
    /// The whole environment: the job starts from an empty one.
    pub env: BTreeMap<String, String>,
    /// An env entry ("KEY=value") only this job's processes carry. Playwright starts Chromium in a session of
    /// its own, out of the job's process group: whatever still carries the marker when the job ends is killed.
    pub marker: Option<String>,
    pub cwd: PathBuf,
    /// Holds the last run's output.
    pub log: PathBuf,
    /// `<data>/jobs.json`, shared by every job, keyed by name.
    pub state_file: PathBuf,
    /// The job is skipped while this is missing (the watcher's Facebook profile: no `--login` yet).
    pub needs: Option<PathBuf>,
    /// Off, it runs only on request.
    pub on_timer: bool,
    pub period: Duration,
    /// After the stack turns Ready, so a launch is not slowed by a run in its first minutes.
    pub first_delay: Duration,
    pub check_every: Duration,
    /// A run still going after this is stopped.
    pub max_run: Duration,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct JobState {
    /// Seconds since the epoch.
    pub last_start: Option<u64>,
    pub last_end: Option<u64>,
    pub last_exit: Option<String>,
}

/// Due when it never ran, a period has passed since it last started, or the clock went back past that start.
pub fn is_due(last_start: Option<u64>, now: u64, period: Duration) -> bool {
    match last_start {
        None => true,
        Some(start) => start > now || now - start >= period.as_secs(),
    }
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

pub fn read_state(file: &Path, name: &str) -> JobState {
    std::fs::read_to_string(file)
        .ok()
        .and_then(|t| serde_json::from_str::<BTreeMap<String, JobState>>(&t).ok())
        .and_then(|mut all| all.remove(name))
        .unwrap_or_default()
}

fn write_state(file: &Path, name: &str, state: &JobState) {
    let mut all: BTreeMap<String, JobState> =
        std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    all.insert(name.to_string(), state.clone());
    let text = serde_json::to_vec_pretty(&all).unwrap_or_default();
    if let Err(e) = crate::write_atomic(file, &text) {
        crate::shell_log(&format!("{}: {e}", file.display()));
    }
}

#[derive(Clone)]
pub struct DailyHandle {
    request: mpsc::UnboundedSender<()>,
    cancel: Arc<watch::Sender<bool>>,
    done: watch::Receiver<bool>,
}

impl DailyHandle {
    /// Runs the job as soon as the stack is Ready, whether or not it is due. A request made while it runs is
    /// dropped: that run is the answer.
    pub fn run_now(&self) {
        let _ = self.request.send(());
    }

    /// Stops a running job (SIGTERM to its process group, SIGKILL after 15 s) and returns once it is gone.
    /// Idempotent. The quit path calls it before the stack stops, since the job talks to the server.
    pub async fn shutdown(&self) {
        self.cancel.send_replace(true);
        let mut done = self.done.clone();
        let _ = done.wait_for(|d| *d).await;
    }
}

pub fn spawn(job: DailyJob, phase: watch::Receiver<StackPhase>) -> DailyHandle {
    let (request, requests) = mpsc::unbounded_channel();
    let (cancel, cancel_rx) = watch::channel(false);
    let (done_tx, done) = watch::channel(false);
    tokio::spawn(async move {
        main_loop(job, phase, requests, cancel_rx).await;
        done_tx.send_replace(true);
    });
    DailyHandle { request, cancel: Arc::new(cancel), done }
}

async fn main_loop(
    job: DailyJob,
    mut phase: watch::Receiver<StackPhase>,
    mut requests: mpsc::UnboundedReceiver<()>,
    mut cancel: watch::Receiver<bool>,
) {
    let mut ready_since: Option<Instant> = None;
    let mut requested = false;
    let mut warned_missing = false;
    loop {
        if *cancel.borrow() {
            return;
        }
        let ready = matches!(*phase.borrow_and_update(), StackPhase::Ready { .. });
        ready_since = if ready { ready_since.or(Some(Instant::now())) } else { None };
        if let Some(since) = ready_since {
            let timer = job.on_timer
                && since.elapsed() >= job.first_delay
                && is_due(read_state(&job.state_file, job.name).last_start, now_secs(), job.period);
            if requested || timer {
                match job.needs.as_ref().filter(|p| !p.exists()) {
                    Some(missing) => {
                        if requested || !warned_missing {
                            crate::shell_log(&format!(
                                "{}: skipped, {} is missing (sign in once: alameen/dev/group-watcher.sh --login)",
                                job.name,
                                missing.display()
                            ));
                            warned_missing = true;
                        }
                    }
                    None => {
                        warned_missing = false;
                        if !run(&job, &mut cancel).await {
                            return;
                        }
                        while requests.try_recv().is_ok() {}
                    }
                }
                requested = false;
            }
        }
        tokio::select! {
            changed = phase.changed() => if changed.is_err() { return },
            got = requests.recv() => match got {
                Some(()) => requested = true,
                None => return,
            },
            _ = tokio::time::sleep(next_check(&job, ready_since)) => {}
            _ = cancel.wait_for(|c| *c) => return,
        }
    }
}

/// The regular check, or sooner when the first delay after Ready ends before it.
fn next_check(job: &DailyJob, ready_since: Option<Instant>) -> Duration {
    let left = ready_since.map(|since| job.first_delay.saturating_sub(since.elapsed()));
    match left {
        // A floor, so a delay that ran out between the two reads never makes a zero-length sleep.
        Some(left) if !left.is_zero() => left.min(job.check_every).max(Duration::from_millis(100)),
        _ => job.check_every,
    }
}

/// One run, recorded in jobs.json before it starts (a shell killed mid-run does not run it again that day)
/// and when it ends. False when the shell is stopping.
async fn run(job: &DailyJob, cancel: &mut watch::Receiver<bool>) -> bool {
    let mut state = read_state(&job.state_file, job.name);
    state.last_start = Some(now_secs());
    state.last_end = None;
    state.last_exit = None;
    write_state(&job.state_file, job.name, &state);
    let (exit, go_on) = match start(job) {
        Err(e) => (e, true),
        Ok((mut child, proc)) => {
            crate::shell_log(&format!("{}: started pid {} (log {})", job.name, proc.pid, job.log.display()));
            let why = tokio::select! {
                status = child.wait() => {
                    let exit = match status {
                        Ok(s) => describe_exit(s),
                        Err(e) => format!("wait failed: {e}"),
                    };
                    kill_marked(job);
                    state.last_end = Some(now_secs());
                    state.last_exit = Some(exit.clone());
                    write_state(&job.state_file, job.name, &state);
                    crate::shell_log(&format!("{}: {exit}", job.name));
                    return true;
                }
                _ = tokio::time::sleep(job.max_run) => "ran past its limit",
                _ = cancel.wait_for(|c| *c) => "the shell is stopping",
            };
            // No identity (start_time 0): signal_group would send nothing, so kill the child itself.
            if proc.start_time == 0 || !platform::signal_group(&proc, platform::SIGTERM) {
                let _ = child.start_kill();
            }
            if tokio::time::timeout(Duration::from_secs(15), child.wait()).await.is_err() {
                platform::signal_group(&proc, platform::SIGKILL);
                let _ = child.start_kill();
                let _ = child.wait().await;
            }
            kill_marked(job);
            (format!("stopped: {why}"), !*cancel.borrow())
        }
    };
    crate::shell_log(&format!("{}: {exit}", job.name));
    state.last_end = Some(now_secs());
    state.last_exit = Some(exit);
    write_state(&job.state_file, job.name, &state);
    go_on
}

/// SIGKILL every process of this user that still carries the job's marker (identity read from /proc, so a
/// reused pid is never hit).
fn kill_marked(job: &DailyJob) {
    let Some(marker) = &job.marker else { return };
    let uid = platform::current_uid();
    for pid in platform::pids() {
        if platform::uid_of(pid) == Some(uid) && platform::has_env_entry(pid, marker) {
            if let Some(proc) = platform::identity(pid) {
                crate::shell_log(&format!("{}: killing leftover pid {pid} ({})", job.name, platform::comm(pid)));
                platform::signal(&proc, platform::SIGKILL);
            }
        }
    }
}

fn start(job: &DailyJob) -> Result<(tokio::process::Child, crate::sidecar::ProcIdentity), String> {
    let file = std::fs::File::create(&job.log).map_err(|e| format!("{}: {e}", job.log.display()))?;
    let err_file = file.try_clone().map_err(|e| e.to_string())?;
    let mut cmd = tokio::process::Command::new(&job.program);
    cmd.args(&job.args)
        .current_dir(&job.cwd)
        .env_clear()
        .envs(&job.env)
        .envs(job.marker.as_ref().and_then(|m| m.split_once('=')))
        .stdin(Stdio::null())
        .stdout(file)
        .stderr(err_file)
        .kill_on_drop(true);
    #[cfg(unix)]
    cmd.process_group(0);
    let child = cmd.spawn().map_err(|e| format!("did not start: {}: {e}", job.program.display()))?;
    let pid = child.id().unwrap_or(0);
    let proc = platform::identity(pid).unwrap_or(crate::sidecar::ProcIdentity { pid, start_time: 0 });
    Ok((child, proc))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    const DAY: Duration = Duration::from_secs(24 * 3600);

    #[test]
    fn due_once_a_period() {
        assert!(is_due(None, 1_000, DAY));
        assert!(!is_due(Some(1_000), 1_000 + 3600, DAY));
        assert!(is_due(Some(1_000), 1_000 + DAY.as_secs(), DAY));
        // The clock went back past the last start: run rather than wait for the clock to catch up.
        assert!(is_due(Some(10_000), 1_000, DAY));
    }

    struct Fixture {
        dir: PathBuf,
        phase: watch::Sender<StackPhase>,
    }

    impl Fixture {
        fn new(tag: &str) -> Fixture {
            let dir = std::env::temp_dir().join(format!("alameen-daily-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Fixture { dir, phase: watch::channel(StackPhase::Locking).0 }
        }

        /// A job that appends a line to `runs` and then runs `body`.
        fn job(&self, body: &str) -> DailyJob {
            let runs = self.dir.join("runs");
            DailyJob {
                name: "test-job",
                program: "/bin/sh".into(),
                args: vec!["-c".into(), format!("echo run >> {}; {body}", runs.display()).into()],
                env: BTreeMap::from([("PATH".to_string(), "/usr/bin:/bin".to_string())]),
                marker: Some(format!("ALAMEEN_DAILY_TEST={}", self.dir.display())),
                cwd: self.dir.clone(),
                log: self.dir.join("job.log"),
                state_file: self.dir.join("jobs.json"),
                needs: None,
                on_timer: true,
                period: DAY,
                first_delay: Duration::ZERO,
                check_every: Duration::from_millis(50),
                max_run: Duration::from_secs(60),
            }
        }

        fn runs(&self) -> usize {
            std::fs::read_to_string(self.dir.join("runs")).map(|t| t.lines().count()).unwrap_or(0)
        }

        fn ready(&self) {
            self.phase.send_replace(StackPhase::Ready { front_url: "http://localhost:1/".into() });
        }

        fn state(&self) -> JobState {
            read_state(&self.dir.join("jobs.json"), "test-job")
        }
    }

    async fn until(what: &str, check: impl Fn() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(10);
        while !check() {
            assert!(Instant::now() < deadline, "timed out waiting for: {what}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    #[tokio::test]
    async fn runs_only_once_ready_then_not_again_the_same_day() {
        let f = Fixture::new("once");
        let handle = spawn(f.job("exit 0"), f.phase.subscribe());
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(f.runs(), 0, "ran before the stack was Ready");
        f.ready();
        until("the first run ends", || f.state().last_exit.is_some()).await;
        assert_eq!(f.state().last_exit.as_deref(), Some("exit code 0"));
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(f.runs(), 1, "ran twice in one period");
        handle.shutdown().await;

        // A new shell on the same data dir reads jobs.json: still not due.
        let handle = spawn(f.job("exit 0"), f.phase.subscribe());
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(f.runs(), 1, "a restart ran it again");
        // A request runs it anyway.
        handle.run_now();
        until("the requested run", || f.runs() == 2).await;
        handle.shutdown().await;
    }

    #[tokio::test]
    async fn off_the_timer_it_runs_only_on_request() {
        let f = Fixture::new("off");
        f.ready();
        let handle = spawn(DailyJob { on_timer: false, ..f.job("exit 0") }, f.phase.subscribe());
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(f.runs(), 0);
        handle.run_now();
        until("the requested run", || f.runs() == 1).await;
        handle.shutdown().await;
    }

    #[tokio::test]
    async fn a_failed_run_is_recorded_and_waits_for_the_next_period() {
        let f = Fixture::new("fail");
        f.ready();
        let handle = spawn(f.job("exit 3"), f.phase.subscribe());
        until("the run ends", || f.state().last_exit.is_some()).await;
        assert_eq!(f.state().last_exit.as_deref(), Some("exit code 3"));
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(f.runs(), 1);
        handle.shutdown().await;
    }

    #[tokio::test]
    async fn skipped_while_the_needed_path_is_missing() {
        let f = Fixture::new("needs");
        f.ready();
        let needed = f.dir.join("profile");
        let handle = spawn(DailyJob { needs: Some(needed.clone()), ..f.job("exit 0") }, f.phase.subscribe());
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(f.runs(), 0);
        assert_eq!(f.state(), JobState::default(), "a skip must not count as the day's run");
        std::fs::create_dir_all(&needed).unwrap();
        until("the run once the profile exists", || f.runs() == 1).await;
        handle.shutdown().await;
    }

    #[tokio::test]
    async fn shutdown_stops_a_running_job_and_its_children() {
        let f = Fixture::new("stop");
        f.ready();
        let pidfile = f.dir.join("child.pid");
        // A grandchild that ignores nothing: it must die with the job's process group.
        let body = format!("sleep 300 & echo $! > {}; wait", pidfile.display());
        let handle = spawn(f.job(&body), f.phase.subscribe());
        until("the job's child", || pidfile.exists() && !std::fs::read_to_string(&pidfile).unwrap().trim().is_empty())
            .await;
        let pid: u32 = std::fs::read_to_string(&pidfile).unwrap().trim().parse().unwrap();
        let child = platform::identity(pid).expect("the child runs");
        handle.shutdown().await;
        until("the child is gone", || !platform::alive(&child)).await;
        assert_eq!(f.state().last_exit.as_deref(), Some("stopped: the shell is stopping"));
    }

    #[tokio::test]
    async fn a_process_that_left_the_group_dies_with_the_job() {
        let f = Fixture::new("escape");
        f.ready();
        let pidfile = f.dir.join("escaped.pid");
        // Like Playwright's Chromium: a new session, so the job's process group never reaches it.
        let body = format!("setsid sleep 300 & echo $! > {}; wait", pidfile.display());
        let handle = spawn(f.job(&body), f.phase.subscribe());
        until("the escaped child", || pidfile.exists() && !std::fs::read_to_string(&pidfile).unwrap().trim().is_empty())
            .await;
        let pid: u32 = std::fs::read_to_string(&pidfile).unwrap().trim().parse().unwrap();
        let escaped = platform::identity(pid).expect("the escaped child runs");
        handle.shutdown().await;
        until("the escaped child is gone", || !platform::alive(&escaped)).await;
    }

    #[test]
    fn the_first_check_waits_only_for_the_first_delay() {
        let job = DailyJob { first_delay: Duration::from_secs(300), check_every: Duration::from_secs(600), ..Fixture::new("next").job("") };
        let left = next_check(&job, Some(Instant::now()));
        assert!(left <= Duration::from_secs(300) && left > Duration::from_secs(290), "{left:?}");
        assert_eq!(next_check(&job, None), Duration::from_secs(600));
    }

    #[tokio::test]
    async fn a_run_past_its_limit_is_stopped() {
        let f = Fixture::new("limit");
        f.ready();
        let handle =
            spawn(DailyJob { max_run: Duration::from_millis(300), ..f.job("sleep 300") }, f.phase.subscribe());
        until("the stop", || f.state().last_exit.is_some()).await;
        assert_eq!(f.state().last_exit.as_deref(), Some("stopped: ran past its limit"));
        handle.shutdown().await;
    }
}
