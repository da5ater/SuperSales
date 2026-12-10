//! Placeholders so the crate type-checks off Linux. Every call reports that the platform is unsupported:
//! the Windows slice replaces this file (Job Object, process creation time + image path identity).

use crate::sidecar::ProcIdentity;

pub const SIGTERM: i32 = 15;
pub const SIGKILL: i32 = 9;

pub fn current_uid() -> u32 {
    0
}
pub fn identity(_pid: u32) -> Option<ProcIdentity> {
    None
}
pub fn alive(_proc: &ProcIdentity) -> bool {
    false
}
pub fn state(_pid: u32) -> Option<char> {
    None
}
pub fn uid_of(_pid: u32) -> Option<u32> {
    None
}
pub fn comm(_pid: u32) -> String {
    String::new()
}
pub fn has_env_entry(_pid: u32, _entry: &str) -> bool {
    false
}
pub fn pids() -> Vec<u32> {
    vec![]
}
pub fn signal_group(_leader: &ProcIdentity, _sig: i32) -> bool {
    false
}
pub fn signal(_proc: &ProcIdentity, _sig: i32) -> bool {
    false
}
pub fn port_owner(_port: u16) -> Option<(u32, String)> {
    None
}
pub fn exe(_pid: u32) -> Option<std::path::PathBuf> {
    None
}
pub fn cwd(_pid: u32) -> Option<std::path::PathBuf> {
    None
}
pub fn descends_from(_pid: u32, _ancestor: u32) -> bool {
    false
}
