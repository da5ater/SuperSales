//! Leftovers of a previous run (shell SIGKILLed, power loss): every process of our uid whose environment
//! holds exactly our instance marker. Nothing else is ever signalled. Runs only while the data-dir lock is held.

use std::path::Path;
use std::time::{Duration, Instant};

use crate::platform;
use crate::sidecar::{ProcIdentity, MARKER_KEY};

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

pub fn scan(instance: &str) -> Vec<Leftover> {
    let entry = marker_entry(instance);
    let uid = platform::current_uid();
    let me = std::process::id();
    platform::pids()
        .into_iter()
        .filter(|&pid| pid != me && platform::uid_of(pid) == Some(uid) && platform::has_env_entry(pid, &entry))
        .filter_map(|pid| {
            let proc = platform::identity(pid)?;
            platform::alive(&proc).then(|| Leftover { proc, comm: platform::comm(pid) })
        })
        .collect()
}

/// Stops leftovers in the stack's stop order: node processes, then Valkey, then Postgres through pg_ctl
/// (which also clears a stale postmaster.pid). Returns what is still running afterwards.
pub async fn stop_leftovers(instance: &str, pg_ctl: &Path, pg_dir: &Path) -> Vec<Leftover> {
    let found = scan(instance);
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
    scan(instance)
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
    use std::process::{Child, Command};

    fn marked_sleep(marker: &str) -> Child {
        Command::new("sleep").arg("300").env(MARKER_KEY, marker).spawn().unwrap()
    }

    #[tokio::test]
    async fn stops_only_exact_marker_matches() {
        let ours = uuid::Uuid::new_v4().to_string();
        let mut a = marked_sleep(&ours);
        let mut b = marked_sleep(&ours);
        let mut other = marked_sleep(&uuid::Uuid::new_v4().to_string());
        let mut prefix = marked_sleep(&format!("{ours}x"));
        let mut unmarked = Command::new("sleep").arg("300").spawn().unwrap();
        // /proc/<pid>/environ is readable once exec has happened.
        tokio::time::sleep(Duration::from_millis(200)).await;

        let mut pids: Vec<u32> = scan(&ours).iter().map(|l| l.proc.pid).collect();
        pids.sort();
        let mut want = vec![a.id(), b.id()];
        want.sort();
        assert_eq!(pids, want);

        let left = stop_leftovers(&ours, Path::new("pg_ctl"), Path::new("/nonexistent")).await;
        assert!(left.is_empty());
        assert!(a.wait().unwrap().code().is_none(), "a was signalled");
        assert!(b.wait().unwrap().code().is_none(), "b was signalled");
        for c in [&mut other, &mut prefix, &mut unmarked] {
            assert!(c.try_wait().unwrap().is_none(), "a foreign process was touched");
            c.kill().unwrap();
            c.wait().unwrap();
        }
    }
}
