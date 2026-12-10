//! Leftovers of a previous run (shell SIGKILLed, crashed, power loss). A process is ours when it has our uid
//! and either carries exactly our instance marker in its environment, or is not a child of this shell and
//! works inside our data dir (cwd under `<data>`). The second test covers programs that rewrite their
//! environ area for a process title (Valkey, postgres backends). Nothing else is ever signalled. Runs only
//! while the data-dir lock is held.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use crate::platform;
use crate::sidecar::{ProcIdentity, MARKER_KEY};

/// Where leftovers of this instance are found and how Postgres among them is stopped.
#[derive(Debug, Clone)]
pub struct Leftovers {
    pub instance: String,
    /// Canonical data dir.
    pub data_dir: PathBuf,
    pub pg_ctl: PathBuf,
    pub pg_dir: PathBuf,
}

#[derive(Debug, Clone)]
pub struct Leftover {
    pub proc: ProcIdentity,
    pub comm: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Kind {
    Node,
    Redis,
    Postgres,
}

impl Leftover {
    fn kind(&self) -> Kind {
        match self.comm.as_str() {
            "postgres" => Kind::Postgres,
            "redis-server" | "valkey-server" => Kind::Redis,
            _ => Kind::Node,
        }
    }
}

pub fn marker_entry(instance: &str) -> String {
    format!("{MARKER_KEY}={instance}")
}

pub fn scan(l: &Leftovers) -> Vec<Leftover> {
    let entry = marker_entry(&l.instance);
    let uid = platform::current_uid();
    let me = std::process::id();
    platform::pids()
        .into_iter()
        .filter(|&pid| pid != me && platform::uid_of(pid) == Some(uid))
        .filter(|&pid| {
            platform::has_env_entry(pid, &entry)
                || (platform::cwd(pid).is_some_and(|c| c.starts_with(&l.data_dir)) && !platform::descends_from(pid, me))
        })
        .filter_map(|pid| {
            let proc = platform::identity(pid)?;
            platform::alive(&proc).then(|| Leftover { proc, comm: platform::comm(pid) })
        })
        .collect()
}

/// Stops leftovers in the stack's stop order: node processes, then Valkey, then Postgres through pg_ctl
/// (which also clears a stale postmaster.pid). Returns what is still running afterwards.
pub async fn stop_leftovers(l: &Leftovers) -> Vec<Leftover> {
    let (instance, pg_ctl, pg_dir) = (&l.instance, &l.pg_ctl, &l.pg_dir);
    let found = scan(l);
    if found.is_empty() {
        return found;
    }
    crate::shell_log(&format!(
        "stopping {} leftover process(es) of instance {instance}: {}",
        found.len(),
        found.iter().map(|l| format!("{}({})", l.proc.pid, l.comm)).collect::<Vec<_>>().join(" ")
    ));
    for kind in [Kind::Node, Kind::Redis] {
        let group: Vec<_> = found.iter().filter(|l| l.kind() == kind).map(|l| l.proc).collect();
        if group.is_empty() {
            continue;
        }
        for p in &group {
            platform::signal(p, platform::SIGTERM);
        }
        if !wait_gone(&group, Duration::from_secs(10)).await {
            for p in &group {
                platform::signal(p, platform::SIGKILL);
            }
            wait_gone(&group, Duration::from_secs(5)).await;
        }
    }
    let pg: Vec<_> = found.iter().filter(|l| l.kind() == Kind::Postgres).map(|l| l.proc).collect();
    if !pg.is_empty() || pg_dir.join("postmaster.pid").exists() {
        for mode in ["fast", "immediate"] {
            let _ = tokio::process::Command::new(pg_ctl)
                .args(["stop", "-w", "-t", "20", "-m", mode, "-D"])
                .arg(pg_dir)
                .output()
                .await;
            if wait_gone(&pg, Duration::from_secs(5)).await {
                break;
            }
        }
    }
    scan(l)
}

async fn wait_gone(procs: &[ProcIdentity], within: Duration) -> bool {
    let until = Instant::now() + within;
    loop {
        if procs.iter().all(|p| !platform::alive(p)) {
            return true;
        }
        if Instant::now() >= until {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use std::process::{Child, Command};

    fn leftovers(dir: &Path) -> Leftovers {
        Leftovers {
            instance: uuid::Uuid::new_v4().to_string(),
            data_dir: dir.canonicalize().unwrap(),
            pg_ctl: "pg_ctl".into(),
            pg_dir: dir.join("no-pg"),
        }
    }

    fn sleep_with(marker: &str, cwd: &Path) -> Child {
        Command::new("sleep").arg("300").env(MARKER_KEY, marker).current_dir(cwd).spawn().unwrap()
    }

    #[tokio::test]
    async fn stops_exact_marker_or_data_dir_cwd_and_nothing_else() {
        let data = std::env::temp_dir().join(format!("alameen-orphans-{}", uuid::Uuid::new_v4()));
        let elsewhere = data.with_extension("elsewhere");
        std::fs::create_dir_all(data.join("redis")).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();
        let l = leftovers(&data);
        let mut a = sleep_with(&l.instance, &elsewhere);
        // No marker (as when a program rewrites its environ), but working inside the data dir.
        let mut b = sleep_with("", &data.join("redis"));
        let mut other = sleep_with(&uuid::Uuid::new_v4().to_string(), &elsewhere);
        let mut prefix = sleep_with(&format!("{}x", l.instance), &elsewhere);
        let mut unmarked = Command::new("sleep").arg("300").current_dir(&elsewhere).spawn().unwrap();
        // /proc/<pid>/environ is readable once exec has happened.
        tokio::time::sleep(Duration::from_millis(200)).await;

        // b is this test process's child, so it only counts through the marker test: not found yet.
        let found: Vec<u32> = scan(&l).iter().map(|x| x.proc.pid).collect();
        assert_eq!(found, vec![a.id()]);
        // Seen from a process that is not its parent, b counts: emulate by reparenting through `setsid sh -c`.
        let mut c = Command::new("setsid")
            .args(["sh", "-c", "sleep 300 & exit 0"])
            .current_dir(data.join("redis"))
            .spawn()
            .unwrap();
        c.wait().unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;
        let found = scan(&l);
        assert_eq!(found.len(), 2, "{found:?}");
        let orphan = found.iter().find(|x| x.proc.pid != a.id()).unwrap().proc;

        let left = stop_leftovers(&l).await;
        assert!(left.is_empty());
        assert!(a.wait().unwrap().code().is_none(), "a was signalled");
        assert!(!platform::alive(&orphan), "the reparented data-dir process was stopped");
        for c in [&mut b, &mut other, &mut prefix, &mut unmarked] {
            assert!(c.try_wait().unwrap().is_none(), "a process that is not a leftover was touched");
            c.kill().unwrap();
            c.wait().unwrap();
        }
        std::fs::remove_dir_all(&data).unwrap();
        std::fs::remove_dir_all(&elsewhere).unwrap();
    }
}
