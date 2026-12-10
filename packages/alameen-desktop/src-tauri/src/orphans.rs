//! Leftovers of a previous run (shell SIGKILLed, crashed, power loss). A process is ours when it has our uid
//! and either carries exactly our instance marker in its environment, or runs one of the sidecar binaries
//! with its cwd inside our data dir and is not a child of this shell. The second test covers programs that
//! rewrite their environ area for a process title (postgres backends); it needs the binary as well as the
//! cwd so the user's own terminal, `less` or `psql` sitting in `<data>/logs` is never touched. Nothing else is
//! ever signalled. Runs only while the data-dir lock is held.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::platform;
use crate::sidecar::{ProcIdentity, MARKER_KEY};

/// Where leftovers of this instance are found and how Postgres among them is stopped.
#[derive(Debug, Clone)]
pub struct Leftovers {
    pub instance: String,
    /// Canonical data dir.
    pub data_dir: PathBuf,
    /// Canonical paths of the sidecar binaries (postgres, redis-server, node), as /proc/<pid>/exe shows them.
    pub sidecar_exes: Vec<PathBuf>,
    /// Canonical path of the postgres binary.
    pub postgres: PathBuf,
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

/// The canonical form of a binary path, as /proc/<pid>/exe reports it (symlinks such as redis-server ->
/// valkey-server resolved).
pub fn canonical_exe(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

pub fn scan(l: &Leftovers) -> Vec<Leftover> {
    let entry = marker_entry(&l.instance);
    let uid = platform::current_uid();
    let me = std::process::id();
    platform::pids()
        .into_iter()
        .filter(|&pid| pid != me && platform::uid_of(pid) == Some(uid))
        .filter(|&pid| platform::has_env_entry(pid, &entry) || is_unmarked_sidecar(l, pid, me))
        .filter_map(|pid| {
            let proc = platform::identity(pid)?;
            platform::alive(&proc).then(|| Leftover { proc, comm: platform::comm(pid) })
        })
        .collect()
}

fn is_unmarked_sidecar(l: &Leftovers, pid: u32, me: u32) -> bool {
    platform::exe(pid).is_some_and(|e| l.sidecar_exes.contains(&e))
        && platform::cwd(pid).is_some_and(|c| c.starts_with(&l.data_dir))
        && !platform::descends_from(pid, me)
}

/// The postmaster that `<pg>/postmaster.pid` names, when that pid is a live postgres of ours working in this
/// data dir. A pid file left by a power loss or a SIGKILLed Postgres names a pid the OS may since have given
/// to any process; pg_ctl would signal it blindly.
fn live_postmaster(l: &Leftovers) -> Option<ProcIdentity> {
    let text = std::fs::read_to_string(l.pg_dir.join("postmaster.pid")).ok()?;
    let pid: u32 = text.lines().next()?.trim().parse().ok()?;
    let pg_dir = l.pg_dir.canonicalize().ok()?;
    let ours = platform::uid_of(pid) == Some(platform::current_uid())
        && platform::exe(pid).as_deref() == Some(l.postgres.as_path())
        && platform::cwd(pid).as_deref() == Some(pg_dir.as_path());
    ours.then(|| platform::identity(pid)).flatten()
}

/// Stops leftovers in the stack's stop order: node processes, then Valkey, then Postgres through pg_ctl when
/// postmaster.pid names a live postmaster of ours. A stale postmaster.pid is removed without signalling
/// anything (Postgres refuses to start while the pid in it belongs to a live process). Returns what is still
/// running afterwards.
pub async fn stop_leftovers(l: &Leftovers) -> Vec<Leftover> {
    let (instance, pg_ctl, pg_dir) = (&l.instance, &l.pg_ctl, &l.pg_dir);
    let found = scan(l);
    let postmaster = live_postmaster(l);
    let pid_file = pg_dir.join("postmaster.pid");
    if postmaster.is_none() && pid_file.exists() && !anyone_works_in(pg_dir) {
        crate::shell_log("postmaster.pid names no live postgres of ours: removed it, signalled nothing");
        let _ = std::fs::remove_file(&pid_file);
    }
    if found.is_empty() && postmaster.is_none() {
        return found;
    }
    crate::shell_log(&format!(
        "stopping {} leftover process(es) of instance {instance}: {}",
        found.len(),
        found.iter().map(|l| format!("{}({})", l.proc.pid, l.comm)).collect::<Vec<_>>().join(" ")
    ));
    // Postgres processes go through pg_ctl while their postmaster lives; without one they are orphaned
    // backends and stop like any other process.
    let signalled: &[Kind] =
        if postmaster.is_some() { &[Kind::Node, Kind::Redis] } else { &[Kind::Node, Kind::Redis, Kind::Postgres] };
    for kind in signalled {
        let group: Vec<_> = found.iter().filter(|l| l.kind() == *kind).map(|l| l.proc).collect();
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
    if let Some(postmaster) = postmaster {
        let mut pg: Vec<_> = found.iter().filter(|l| l.kind() == Kind::Postgres).map(|l| l.proc).collect();
        pg.push(postmaster);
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

/// Some process of our uid has its cwd in `dir` (Postgres chdirs into its data dir).
fn anyone_works_in(dir: &Path) -> bool {
    let Ok(dir) = dir.canonicalize() else { return false };
    let uid = platform::current_uid();
    platform::pids()
        .into_iter()
        .any(|pid| platform::uid_of(pid) == Some(uid) && platform::cwd(pid).as_deref() == Some(dir.as_path()))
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

    struct Dirs {
        data: PathBuf,
        elsewhere: PathBuf,
        /// Copies of `sleep` named like sidecar binaries, so /proc/<pid>/exe names them.
        bin: PathBuf,
    }

    impl Dirs {
        fn new() -> Dirs {
            let data = std::env::temp_dir().join(format!("alameen-orphans-{}", uuid::Uuid::new_v4()));
            let d = Dirs { elsewhere: data.with_extension("elsewhere"), bin: data.with_extension("bin"), data };
            for sub in ["redis", "logs", "pg"] {
                std::fs::create_dir_all(d.data.join(sub)).unwrap();
            }
            std::fs::create_dir_all(&d.elsewhere).unwrap();
            std::fs::create_dir_all(&d.bin).unwrap();
            for name in ["redis-server", "postgres"] {
                std::fs::copy(which("sleep"), d.bin.join(name)).unwrap();
            }
            d
        }

        fn leftovers(&self) -> Leftovers {
            let bin = self.bin.canonicalize().unwrap();
            Leftovers {
                instance: uuid::Uuid::new_v4().to_string(),
                data_dir: self.data.canonicalize().unwrap(),
                sidecar_exes: vec![bin.join("redis-server"), bin.join("postgres")],
                postgres: bin.join("postgres"),
                pg_ctl: self.bin.join("pg_ctl"),
                pg_dir: self.data.join("pg"),
            }
        }

        /// A fake pg_ctl that records its call and stops the pid in postmaster.pid, as the real one does.
        fn fake_pg_ctl(&self) -> PathBuf {
            let called = self.bin.join("pg_ctl.called");
            let script = format!(
                "#!/bin/sh\necho \"$@\" >> {}\nfor a; do d=$a; done\nkill \"$(head -n1 \"$d/postmaster.pid\")\"\n",
                called.display()
            );
            let path = self.bin.join("pg_ctl");
            std::fs::write(&path, script).unwrap();
            std::fs::set_permissions(&path, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
            called
        }
    }

    impl Drop for Dirs {
        fn drop(&mut self) {
            for d in [&self.data, &self.elsewhere, &self.bin] {
                let _ = std::fs::remove_dir_all(d);
            }
        }
    }

    fn which(name: &str) -> PathBuf {
        let out = Command::new("sh").args(["-c", &format!("command -v {name}")]).output().unwrap();
        PathBuf::from(String::from_utf8(out.stdout).unwrap().trim()).canonicalize().unwrap()
    }

    fn sleep_with(marker: &str, cwd: &Path) -> Child {
        Command::new("sleep").arg("300").env(MARKER_KEY, marker).current_dir(cwd).spawn().unwrap()
    }

    /// Starts `program args` detached from this process (reparented away by `setsid sh -c '... &'`), as a
    /// leftover of a killed shell or the user's own terminal is. Returns its identity.
    async fn detached(program: &Path, args: &str, cwd: &Path) -> ProcIdentity {
        let pidfile = cwd.join(format!(".pid-{}", uuid::Uuid::new_v4()));
        let script = format!("{} {args} & echo $! > {}", program.display(), pidfile.display());
        // No inherited stdout: a process still holding cargo's pipe would keep `cargo test | tail` open.
        Command::new("setsid")
            .args(["sh", "-c", &script])
            .current_dir(cwd)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        let pid: u32 = std::fs::read_to_string(&pidfile).unwrap().trim().parse().unwrap();
        std::fs::remove_file(&pidfile).unwrap();
        platform::identity(pid).unwrap()
    }

    #[tokio::test]
    async fn stops_the_marker_and_unmarked_sidecars_and_spares_bystanders() {
        let d = Dirs::new();
        let l = d.leftovers();
        let mut a = sleep_with(&l.instance, &d.elsewhere);
        let mut other = sleep_with(&uuid::Uuid::new_v4().to_string(), &d.elsewhere);
        let mut prefix = sleep_with(&format!("{}x", l.instance), &d.elsewhere);
        let mut unmarked = Command::new("sleep").arg("300").current_dir(&d.elsewhere).spawn().unwrap();
        // The user's terminal and pager in <data>/logs: not our children, cwd inside the data dir, not a sidecar.
        let shell = detached(Path::new("sh"), "-c 'sleep 300; :'", &d.data.join("logs")).await;
        let pager = detached(&which("sleep"), "300", &d.data.join("logs")).await;
        // A sidecar binary whose environ lost the marker (a process title rewrite), left by a killed shell.
        let valkey = detached(&d.bin.join("redis-server"), "300", &d.data.join("redis")).await;
        // The same binary as our child: only the marker test could find it, and it has no marker.
        let mut child_sidecar =
            Command::new(d.bin.join("redis-server")).arg("300").current_dir(d.data.join("redis")).spawn().unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;

        let mut found: Vec<u32> = scan(&l).iter().map(|x| x.proc.pid).collect();
        found.sort();
        let mut want = vec![a.id(), valkey.pid];
        want.sort();
        assert_eq!(found, want);

        assert!(stop_leftovers(&l).await.is_empty());
        assert!(a.wait().unwrap().code().is_none(), "a was signalled");
        assert!(!platform::alive(&valkey), "the unmarked sidecar was stopped");
        assert!(platform::alive(&shell) && platform::alive(&pager), "a bystander in the data dir was touched");
        for c in [&mut other, &mut prefix, &mut unmarked, &mut child_sidecar] {
            assert!(c.try_wait().unwrap().is_none(), "a process that is not a leftover was touched");
            c.kill().unwrap();
            c.wait().unwrap();
        }
        // Each detached process leads its own session's group: this also ends the bystander shell's `sleep`.
        for p in [shell, pager] {
            let pgid = unsafe { libc::getpgid(p.pid as i32) };
            assert!(pgid > 1, "no process group for {}", p.pid);
            unsafe { libc::kill(-pgid, libc::SIGKILL) };
        }
    }

    #[tokio::test]
    async fn a_stale_postmaster_pid_signals_nothing_and_is_removed() {
        let d = Dirs::new();
        let l = d.leftovers();
        let called = d.fake_pg_ctl();
        // After a reboot the pid in the file belongs to some other process of the same user.
        let mut reused = Command::new("sleep").arg("300").current_dir(&d.elsewhere).spawn().unwrap();
        std::fs::write(l.pg_dir.join("postmaster.pid"), format!("{}\n{}\n", reused.id(), l.pg_dir.display())).unwrap();

        assert!(stop_leftovers(&l).await.is_empty());
        assert!(reused.try_wait().unwrap().is_none(), "the process that reused the pid was signalled");
        assert!(!called.exists(), "pg_ctl ran on a stale pid file");
        assert!(!l.pg_dir.join("postmaster.pid").exists(), "the stale pid file is gone, so Postgres can start");
        reused.kill().unwrap();
        reused.wait().unwrap();
    }

    #[tokio::test]
    async fn a_live_postmaster_of_ours_is_stopped_through_pg_ctl() {
        let d = Dirs::new();
        let l = d.leftovers();
        let called = d.fake_pg_ctl();
        let postmaster = detached(&d.bin.join("postgres"), "300", &l.pg_dir).await;
        let pid_file = format!("{}\n{}\n", postmaster.pid, l.pg_dir.display());
        std::fs::write(l.pg_dir.join("postmaster.pid"), pid_file).unwrap();

        assert!(stop_leftovers(&l).await.is_empty());
        assert!(called.exists(), "pg_ctl was not called");
        assert!(!platform::alive(&postmaster));
    }
}
