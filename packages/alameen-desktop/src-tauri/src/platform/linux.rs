//! Linux process identity, signals and port ownership, all read from /proc.

use std::path::Path;

use crate::sidecar::ProcIdentity;

pub const SIGTERM: i32 = libc::SIGTERM;
pub const SIGKILL: i32 = libc::SIGKILL;

pub fn current_uid() -> u32 {
    // SAFETY: getuid has no preconditions and cannot fail.
    unsafe { libc::getuid() }
}

/// Field 22 of /proc/<pid>/stat (start time in clock ticks since boot). Fields are counted after the last ')'
/// so a comm with spaces or parentheses cannot shift them.
pub fn identity(pid: u32) -> Option<ProcIdentity> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let rest = &stat[stat.rfind(')')? + 2..];
    let start_time = rest.split_whitespace().nth(19)?.parse().ok()?;
    Some(ProcIdentity { pid, start_time })
}

/// The process still runs and is the one we recorded, not a reused pid. A zombie counts as gone.
pub fn alive(proc: &ProcIdentity) -> bool {
    identity(proc.pid) == Some(*proc) && state(proc.pid).is_some_and(|s| s != 'Z' && s != 'X')
}

pub fn state(pid: u32) -> Option<char> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    stat[stat.rfind(')')? + 2..].chars().next()
}

pub fn uid_of(pid: u32) -> Option<u32> {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    status.lines().find_map(|l| l.strip_prefix("Uid:")).and_then(|l| l.split_whitespace().next()?.parse().ok())
}

/// The executable's name. Not /proc/<pid>/comm: node 24 renames its main thread to "MainThread".
pub fn comm(pid: u32) -> String {
    std::fs::read_link(format!("/proc/{pid}/exe"))
        .ok()
        .and_then(|p| Some(p.file_name()?.to_string_lossy().into_owned()))
        .unwrap_or_else(|| {
            std::fs::read_to_string(format!("/proc/{pid}/comm")).map(|s| s.trim().to_string()).unwrap_or_default()
        })
}

/// True when the environment of `pid` holds exactly the entry `entry` ("KEY=value"), not a prefix of it.
pub fn has_env_entry(pid: u32, entry: &str) -> bool {
    std::fs::read(format!("/proc/{pid}/environ"))
        .map(|env| env.split(|b| *b == 0).any(|e| e == entry.as_bytes()))
        .unwrap_or(false)
}

pub fn pids() -> Vec<u32> {
    let Ok(dir) = std::fs::read_dir("/proc") else { return vec![] };
    dir.filter_map(|e| e.ok()?.file_name().to_str()?.parse().ok()).collect()
}

/// Signals a process group, but only while its leader is still the process we started.
pub fn signal_group(leader: &ProcIdentity, sig: i32) -> bool {
    if !alive(leader) {
        return false;
    }
    // SAFETY: plain syscall; the leader's identity was checked just above.
    unsafe { libc::killpg(leader.pid as i32, sig) == 0 }
}

pub fn signal(proc: &ProcIdentity, sig: i32) -> bool {
    if !alive(proc) {
        return false;
    }
    // SAFETY: plain syscall; identity checked just above.
    unsafe { libc::kill(proc.pid as i32, sig) == 0 }
}

/// pid and comm of whoever listens on 127.0.0.1/0.0.0.0/:: `port`, when /proc lets us see it.
pub fn port_owner(port: u16) -> Option<(u32, String)> {
    let mut inodes = vec![];
    for table in ["/proc/net/tcp", "/proc/net/tcp6"] {
        let Ok(text) = std::fs::read_to_string(table) else { continue };
        for line in text.lines().skip(1) {
            let f: Vec<&str> = line.split_whitespace().collect();
            if f.len() < 10 || f[3] != "0A" {
                continue; // 0A = LISTEN
            }
            let local_port = f[1].rsplit(':').next().and_then(|p| u16::from_str_radix(p, 16).ok());
            if local_port == Some(port) {
                inodes.push(format!("socket:[{}]", f[9]));
            }
        }
    }
    for pid in pids() {
        let Ok(fds) = std::fs::read_dir(format!("/proc/{pid}/fd")) else { continue };
        for fd in fds.flatten() {
            if let Ok(target) = std::fs::read_link(fd.path()) {
                if inodes.iter().any(|i| Path::new(i) == target) {
                    return Some((pid, comm(pid)));
                }
            }
        }
    }
    None
}

/// The executable's path. The kernel appends " (deleted)" once the file was replaced (a package upgrade);
/// that suffix is dropped so the path still names the binary.
pub fn exe(pid: u32) -> Option<std::path::PathBuf> {
    let link = std::fs::read_link(format!("/proc/{pid}/exe")).ok()?;
    let text = link.to_str()?;
    Some(text.strip_suffix(" (deleted)").unwrap_or(text).into())
}

pub fn cwd(pid: u32) -> Option<std::path::PathBuf> {
    std::fs::read_link(format!("/proc/{pid}/cwd")).ok()
}

/// True when `ancestor` is `pid`'s parent, grandparent, and so on.
pub fn descends_from(pid: u32, ancestor: u32) -> bool {
    let mut p = pid;
    for _ in 0..64 {
        let Some(parent) = ppid(p) else { return false };
        if parent == ancestor {
            return true;
        }
        if parent <= 1 {
            return false;
        }
        p = parent;
    }
    false
}

fn ppid(pid: u32) -> Option<u32> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    stat[stat.rfind(')')? + 2..].split_whitespace().nth(1)?.parse().ok()
}
