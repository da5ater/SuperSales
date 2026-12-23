//! Al-Amin desktop shell: holds the data-dir lock, supervises the local backend, shows the splash until the
//! stack is Ready, then opens the front in the same window. Every quit path goes through one shutdown.

pub mod config;
pub mod daily;
pub mod orphans;
pub mod platform;
pub mod provision;
pub mod sidecar;
pub mod supervisor;

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use config::{Binaries, DataPaths, DesktopConfig};
use daily::{DailyHandle, DailyJob};
use orphans::Leftovers;
use supervisor::{StackDef, StackPhase, Supervisor, SupervisorHandle};

static SHELL_LOG: OnceLock<Mutex<std::fs::File>> = OnceLock::new();

/// One line to stderr and `<data>/logs/shell.log`.
pub fn shell_log(msg: &str) {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs();
    let line = format!("[{:02}:{:02}:{:02}] {msg}\n", secs / 3600 % 24, secs / 60 % 60, secs % 60);
    let _ = std::io::stderr().write_all(line.as_bytes());
    if let Some(f) = SHELL_LOG.get() {
        if let Ok(mut f) = f.lock() {
            let _ = f.write_all(line.as_bytes());
        }
    }
}

/// tmp + rename, so a crash mid-write leaves the old file or the new one, never half of one.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(tmp, path)
}

pub fn run() -> i32 {
    // WebKitGTK's DMA-BUF renderer dies with "Error 71 (Protocol error) dispatching to Wayland display" on
    // this NVIDIA + Hyprland laptop, taking the shell with it. Set before any thread exists.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let backend_only = std::env::args().any(|a| a == "--backend-only");
    let run_group_watcher = std::env::args().any(|a| a == RUN_GROUP_WATCHER);
    let env = |k: &str| std::env::var(k).ok();
    let cfg = match DesktopConfig::load(&env) {
        Ok(cfg) => cfg,
        Err(e) => {
            eprintln!("alameen-desktop: {e}");
            return 2;
        }
    };
    let paths = cfg.paths();
    if let Err(e) = paths.ensure() {
        eprintln!("alameen-desktop: {}: {e}", paths.root.display());
        return 2;
    }
    let request = if run_group_watcher { single_instance::RUN_GROUP_WATCHER } else { single_instance::FOCUS };
    let lock = match single_instance::acquire(&paths, request) {
        Ok(single_instance::Acquired::First(lock)) => lock,
        Ok(single_instance::Acquired::Second) if run_group_watcher => {
            eprintln!("alameen-desktop: already running on {}; asked it to run the group watcher", paths.root.display());
            return 0;
        }
        Ok(single_instance::Acquired::Second) => {
            eprintln!("alameen-desktop: already running on {}; asked it to show its window", paths.root.display());
            return 0;
        }
        Err(e) => {
            eprintln!("alameen-desktop: {e}");
            return 2;
        }
    };
    if let Ok(f) = std::fs::OpenOptions::new().create(true).append(true).open(paths.logs.join("shell.log")) {
        let _ = SHELL_LOG.set(Mutex::new(f));
    }
    shell_log(&format!(
        "alameen-desktop {} pid {} data {} ports {:?}{}",
        env!("CARGO_PKG_VERSION"),
        std::process::id(),
        paths.root.display(),
        cfg.ports(),
        if backend_only { " (backend only)" } else { "" }
    ));
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("tokio runtime");
    let _guard = rt.enter();
    let (stack, jobs) = match stack_def(&cfg, &paths) {
        Ok((def, watcher)) => {
            let stack = Supervisor::spawn(def);
            let jobs = daily::spawn(watcher, stack.phase());
            (stack, Some(jobs))
        }
        Err(e) => {
            // Nothing to supervise: show the error the same way a failed stack shows it.
            shell_log(&format!("cannot start: {e}"));
            (Supervisor::spawn_failed(supervisor::StackError::new(e)), None)
        }
    };
    if run_group_watcher {
        if let Some(jobs) = &jobs {
            jobs.run_now();
        }
    }
    let focus = single_instance::listen(&paths, jobs.clone());
    let code = if backend_only {
        rt.block_on(backend_only_main(stack, jobs, cfg.front_url()))
    } else {
        tauri::async_runtime::set(rt.handle().clone());
        window::run(cfg, paths, stack, jobs, focus)
    };
    drop(lock);
    code
}

/// A second launch with this flag asks the running shell to run the group watcher now; a first launch runs
/// it as soon as the stack is Ready.
const RUN_GROUP_WATCHER: &str = "--run-group-watcher";

fn stack_def(cfg: &DesktopConfig, paths: &DataPaths) -> Result<(StackDef, DailyJob), String> {
    let bins = Binaries::resolve(&|k| std::env::var(k).ok())?;
    let instance = instance_id(paths)?;
    let provisioner = provision::Provisioner::new(cfg.clone(), bins.clone(), &instance);
    let watcher = group_watcher_job(cfg, paths, &bins, &instance);
    let def = StackDef {
        specs: sidecar::stack_specs(cfg, &bins, &instance),
        plan: provision::plan(),
        steps: Arc::new(provisioner),
        leftovers: Some(Leftovers {
            instance,
            data_dir: paths.root.canonicalize().map_err(|e| format!("{}: {e}", paths.root.display()))?,
            sidecar_exes: [&bins.postgres, &bins.redis, &bins.node].map(|b| orphans::canonical_exe(b)).to_vec(),
            postgres: orphans::canonical_exe(&bins.postgres),
            pg_ctl: bins.pg_ctl.clone(),
            pg_dir: paths.pg.clone(),
        }),
        front_url: cfg.front_url(),
        stack_file: Some(paths.stack.clone()),
    };
    Ok((def, watcher))
}

/// The Facebook group watcher through alameen/dev/group-watcher.sh, which mints the workspace's API key. It
/// waits for a Facebook login in its profile (`group-watcher.sh --login`), and stops after two hours.
fn group_watcher_job(cfg: &DesktopConfig, paths: &DataPaths, bins: &Binaries, instance: &str) -> DailyJob {
    let mut env = sidecar::base_env(cfg, bins, instance);
    env.extend(provision::script_env(paths));
    env.insert("ALAMEEN_WATCHER_DIR".into(), paths.group_watcher.to_string_lossy().into_owned());
    // The watcher's own settings (WATCHER_CHROME, WATCHER_MAX_POSTS, ...), FACEBOOK_ORIGIN, which a live check
    // points at the fake Facebook (jobs/lib/fake-facebook-cli.mjs), and the display WATCHER_HEADED=1 needs.
    for (key, value) in std::env::vars() {
        if key.starts_with("WATCHER_") || ["FACEBOOK_ORIGIN", "DISPLAY", "WAYLAND_DISPLAY"].contains(&key.as_str()) {
            env.insert(key, value);
        }
    }
    let minutes = |m: u64| std::time::Duration::from_secs(m * 60);
    DailyJob {
        name: "group-watcher",
        program: cfg.runtime.dev_dir().join("group-watcher.sh"),
        args: vec![],
        env,
        marker: Some(format!("ALAMEEN_DESKTOP_JOB=group-watcher:{instance}")),
        cwd: paths.run.clone(),
        log: paths.logs.join("group-watcher.log"),
        state_file: paths.jobs.clone(),
        needs: Some(paths.group_watcher.join("profile")),
        on_timer: cfg.group_watcher_daily,
        period: minutes(24 * 60),
        first_delay: minutes(5),
        check_every: minutes(10),
        max_run: minutes(120),
    }
}

/// A random id made once per data dir: the marker every sidecar carries in its env.
fn instance_id(paths: &DataPaths) -> Result<String, String> {
    if let Ok(id) = std::fs::read_to_string(&paths.instance_id) {
        let id = id.trim();
        if uuid::Uuid::parse_str(id).is_ok() {
            return Ok(id.to_string());
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    write_atomic(&paths.instance_id, id.as_bytes()).map_err(|e| format!("instance-id: {e}"))?;
    Ok(id)
}

/// `--backend-only`: the same supervisor with no window. Prints phases, stops on SIGINT/SIGTERM/SIGHUP,
/// retries a failed stack on SIGUSR1. measure-ram's browser arm and verify use it.
async fn backend_only_main(stack: SupervisorHandle, jobs: Option<DailyHandle>, front_url: String) -> i32 {
    let mut phase = stack.phase();
    let printer = tokio::spawn(async move {
        loop {
            if let StackPhase::Ready { .. } = &*phase.borrow_and_update() {
                println!("ready: {front_url}");
            }
            if phase.changed().await.is_err() {
                break;
            }
        }
    });
    signals::wait_for_quit(&stack).await;
    shutdown(&stack, &jobs).await;
    printer.abort();
    0
}

/// The job first: it talks to the server the stack is about to stop.
async fn shutdown(stack: &SupervisorHandle, jobs: &Option<DailyHandle>) {
    if let Some(jobs) = jobs {
        jobs.shutdown().await;
    }
    stack.shutdown().await;
}

mod signals {
    use super::SupervisorHandle;

    /// Returns on SIGINT, SIGTERM or SIGHUP (session logout). SIGUSR1 retries a failed stack.
    #[cfg(unix)]
    pub async fn wait_for_quit(stack: &SupervisorHandle) {
        use tokio::signal::unix::{signal, SignalKind};
        let mut int = signal(SignalKind::interrupt()).expect("SIGINT handler");
        let mut term = signal(SignalKind::terminate()).expect("SIGTERM handler");
        let mut hup = signal(SignalKind::hangup()).expect("SIGHUP handler");
        let mut usr1 = signal(SignalKind::user_defined1()).expect("SIGUSR1 handler");
        loop {
            tokio::select! {
                _ = int.recv() => break,
                _ = term.recv() => break,
                _ = hup.recv() => break,
                _ = usr1.recv() => { stack.retry(); continue; }
            }
        }
        crate::shell_log("quit signal received");
    }

    #[cfg(not(unix))]
    pub async fn wait_for_quit(_stack: &SupervisorHandle) {
        let _ = tokio::signal::ctrl_c().await;
    }
}

/// One shell per data dir: an OS file lock held for the process lifetime (dropped by the OS on crash or
/// SIGKILL, unlike a pid file). A second launch on the same data dir asks the first to show its window over
/// `<data>/desktop.sock` and exits. A dev instance with another data dir runs beside it.
mod single_instance {
    use super::*;

    pub enum Acquired {
        First(std::fs::File),
        Second,
    }

    /// What a second launch asks the first one, one line over `<data>/desktop.sock`.
    pub const FOCUS: &str = "focus";
    pub const RUN_GROUP_WATCHER: &str = "run group-watcher";

    pub fn acquire(paths: &DataPaths, request: &str) -> Result<Acquired, String> {
        let file = std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(&paths.lock)
            .map_err(|e| format!("{}: {e}", paths.lock.display()))?;
        match file.try_lock() {
            Ok(()) => Ok(Acquired::First(file)),
            Err(std::fs::TryLockError::WouldBlock) => {
                notify_first(&paths.socket, request);
                Ok(Acquired::Second)
            }
            Err(std::fs::TryLockError::Error(e)) => Err(format!("{}: {e}", paths.lock.display())),
        }
    }

    #[cfg(unix)]
    fn notify_first(socket: &Path, request: &str) {
        if let Ok(mut s) = std::os::unix::net::UnixStream::connect(socket) {
            let _ = s.write_all(format!("{request}\n").as_bytes());
        }
    }

    #[cfg(not(unix))]
    fn notify_first(_socket: &Path, _request: &str) {}

    /// Called with the lock held, so a socket file left by a crashed shell is ours to replace.
    #[cfg(unix)]
    pub fn listen(paths: &DataPaths, jobs: Option<DailyHandle>) -> tokio::sync::watch::Receiver<u64> {
        let (tx, rx) = tokio::sync::watch::channel(0u64);
        let _ = std::fs::remove_file(&paths.socket);
        match tokio::net::UnixListener::bind(&paths.socket) {
            Ok(listener) => {
                tokio::spawn(async move {
                    while let Ok((conn, _)) = listener.accept().await {
                        // An older shell's launch sends "focus" and so does a connection that says nothing in 2 s.
                        let request = read_request(conn).await;
                        match (request.as_str(), &jobs) {
                            (RUN_GROUP_WATCHER, Some(jobs)) => {
                                shell_log("second launch asks for the group watcher: it runs once the stack is Ready");
                                jobs.run_now();
                            }
                            (RUN_GROUP_WATCHER, None) => shell_log("second launch asks for the group watcher: no stack"),
                            _ => {
                                shell_log("second launch on this data dir: it exits, this shell keeps running");
                                tx.send_modify(|n| *n += 1);
                            }
                        }
                    }
                });
            }
            Err(e) => shell_log(&format!("{}: {e}", paths.socket.display())),
        }
        rx
    }

    #[cfg(unix)]
    async fn read_request(conn: tokio::net::UnixStream) -> String {
        use tokio::io::{AsyncBufReadExt, AsyncReadExt};
        let mut line = String::new();
        let mut reader = tokio::io::BufReader::new(conn).take(256);
        let read = tokio::time::timeout(std::time::Duration::from_secs(2), reader.read_line(&mut line)).await;
        if matches!(read, Ok(Ok(_))) { line.trim().to_string() } else { String::new() }
    }

    #[cfg(not(unix))]
    pub fn listen(_paths: &DataPaths, _jobs: Option<DailyHandle>) -> tokio::sync::watch::Receiver<u64> {
        tokio::sync::watch::channel(0u64).1
    }
}

mod window {
    use super::*;
    use tauri::{Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

    struct AppState {
        stack: SupervisorHandle,
        log_dir: PathBuf,
    }

    #[derive(serde::Serialize)]
    struct StackState {
        phase: StackPhase,
        log_dir: PathBuf,
    }

    #[tauri::command]
    fn stack_state(state: tauri::State<'_, AppState>) -> StackState {
        StackState { phase: state.stack.phase().borrow().clone(), log_dir: state.log_dir.clone() }
    }

    #[tauri::command]
    fn retry(state: tauri::State<'_, AppState>) {
        state.stack.retry();
    }

    pub fn run(
        cfg: DesktopConfig,
        paths: DataPaths,
        stack: SupervisorHandle,
        jobs: Option<DailyHandle>,
        mut focus: tokio::sync::watch::Receiver<u64>,
    ) -> i32 {
        let stopped = Arc::new(AtomicBool::new(false));
        let ports = cfg.ports();
        let front_url: Url = cfg.front_url().parse().expect("front url");
        let app = tauri::Builder::default()
            .manage(AppState { stack: stack.clone(), log_dir: paths.logs.clone() })
            .invoke_handler(tauri::generate_handler![stack_state, retry])
            .setup({
                let stack = stack.clone();
                let jobs = jobs.clone();
                let stopped = stopped.clone();
                move |app| {
                    let allowed = move |url: &Url| {
                        let host = url.host_str().unwrap_or_default();
                        url.scheme() == "tauri"
                            || host == "tauri.localhost"
                            || ((host == "localhost" || host == "127.0.0.1")
                                && [Some(ports.front), Some(ports.server)].contains(&url.port()))
                    };
                    let handle = app.handle().clone();
                    let profile = paths.webview.join("trial-sign-in");
                    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("splash.html".into()))
                        .title("الأمين")
                        .inner_size(1280.0, 800.0)
                        // A tiling compositor ignores the minimum (Hyprland tiles a window to half of a
                        // 1920 screen, 941 px) and GTK then lays the page out at the minimum and clips
                        // it. 800 x 600 keeps half-screen tiling above it; Twenty's own breakpoint is 768.
                        .min_inner_size(800.0, 600.0)
                        .data_directory(paths.webview.clone())
                        .on_new_window(move |url, _| {
                            use tauri::webview::NewWindowResponse;
                            let Ok(origin) = std::env::var("ALAMEEN_TRIAL_ORIGIN") else {
                                return NewWindowResponse::Allow;
                            };
                            if url.scheme() != "http" || url.host_str() != Some("127.0.0.1")
                                || url.origin().ascii_serialization() != origin
                                || !url.path().starts_with("/trial/consent/")
                            {
                                return NewWindowResponse::Deny;
                            }
                            let handle = handle.clone();
                            let profile = profile.clone();
                            tauri::async_runtime::spawn(async move {
                                if let Some(window) = handle.get_webview_window("trial-sign-in") {
                                    let _ = window.navigate(url);
                                    let _ = window.set_focus();
                                    return;
                                }
                                let _ = WebviewWindowBuilder::new(&handle, "trial-sign-in", WebviewUrl::External(url))
                                    .title("تسجيل دخول تجريبي")
                                    .data_directory(profile)
                                    .on_new_window(|_, _| NewWindowResponse::Deny)
                                    .on_navigation(move |next| next.origin().ascii_serialization() == origin
                                        && next.path().starts_with("/trial/consent/"))
                                    .build();
                            });
                            NewWindowResponse::Deny
                        })
                        .on_navigation(move |url| {
                            let ok = allowed(url);
                            if !ok {
                                shell_log(&format!("navigation to {url} denied"));
                            }
                            ok
                        });
                    #[cfg(feature = "probe")]
                    let builder = probe::attach(builder, &paths, ports.front);
                    let window = builder.build()?;
                    let splash_url = window.url()?;

                    // Ready: open the front. Failed: back to the splash, which shows the error and a retry.
                    let mut phase = stack.phase();
                    let w = window.clone();
                    tauri::async_runtime::spawn(async move {
                        loop {
                            let target = match &*phase.borrow_and_update() {
                                StackPhase::Ready { .. } => Some(&front_url),
                                StackPhase::Failed(_) => Some(&splash_url),
                                _ => None,
                            };
                            if let Some(target) = target {
                                if w.url().ok().as_ref().map(|u| u.origin()) != Some(target.origin()) {
                                    let _ = w.navigate(target.clone());
                                }
                            }
                            if phase.changed().await.is_err() {
                                break;
                            }
                        }
                    });

                    let w = window.clone();
                    tauri::async_runtime::spawn(async move {
                        while focus.changed().await.is_ok() {
                            shell_log("showing the window for the second launch");
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    });

                    let handle = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        signals::wait_for_quit(&stack).await;
                        quit(&handle, &stack, &jobs, &stopped).await;
                    });
                    Ok(())
                }
            })
            .build(tauri::generate_context!())
            .expect("tauri app");
        app.run_return(move |app, event| match event {
            RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } if label == "main" => {
                api.prevent_close();
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
                let (app, stack, jobs, stopped) = (app.clone(), stack.clone(), jobs.clone(), stopped.clone());
                tauri::async_runtime::spawn(async move { quit(&app, &stack, &jobs, &stopped).await });
            }
            RunEvent::ExitRequested { api, .. } if !stopped.load(Ordering::SeqCst) => {
                api.prevent_exit();
                let (app, stack, jobs, stopped) = (app.clone(), stack.clone(), jobs.clone(), stopped.clone());
                tauri::async_runtime::spawn(async move { quit(&app, &stack, &jobs, &stopped).await });
            }
            _ => {}
        })
    }

    /// The one quit path: stop the daily job and the stack, then let the app exit.
    async fn quit(app: &tauri::AppHandle, stack: &SupervisorHandle, jobs: &Option<DailyHandle>, stopped: &AtomicBool) {
        super::shutdown(stack, jobs).await;
        stopped.store(true, Ordering::SeqCst);
        app.exit(0);
    }

    /// Test seam, compiled only with `--features probe` (never in the shipped build): evaluates the script
    /// named by ALAMEEN_DESKTOP_PROBE in each front page once it loads, and appends what the script reports
    /// through `document.title = "alameen-probe:" + json` to `<data>/logs/probe.jsonl`. Stands in for
    /// WebDriver, which this machine's webkit2gtk-4.1 does not ship (no WebKitWebDriver).
    #[cfg(feature = "probe")]
    mod probe {
        use super::*;
        use tauri::webview::PageLoadEvent;

        pub fn attach<'a>(
            builder: WebviewWindowBuilder<'a, tauri::Wry, tauri::App>,
            paths: &DataPaths,
            front_port: u16,
        ) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::App> {
            let Some(script) = std::env::var("ALAMEEN_DESKTOP_PROBE").ok().and_then(|p| std::fs::read_to_string(p).ok())
            else {
                return builder;
            };
            let out = paths.logs.join("probe.jsonl");
            builder
                .on_page_load(move |w, payload| {
                    if payload.event() == PageLoadEvent::Finished && payload.url().port() == Some(front_port) {
                        let _ = w.eval(&script);
                    }
                })
                .on_document_title_changed(move |_, title| {
                    if let Some(json) = title.strip_prefix("alameen-probe:") {
                        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&out) {
                            let _ = writeln!(f, "{json}");
                        }
                    }
                })
        }
    }
}
