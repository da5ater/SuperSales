//! OS process control. Linux is proven in the slice; Windows returns `Unsupported` until its bundle lands
//! (Job Object with KILL_ON_JOB_CLOSE, creation-time identity), see README "Windows gaps".

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
pub use linux::*;

#[cfg(not(target_os = "linux"))]
mod windows;
#[cfg(not(target_os = "linux"))]
pub use windows::*;
