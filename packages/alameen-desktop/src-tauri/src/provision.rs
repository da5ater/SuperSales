//! First-run and per-launch steps. Each is a probe plus an action, so a run killed at any point converges
//! on the next launch. The database `default` is dropped only while it holds no workspace: a first run killed
//! before its workspaces existed is redone from scratch, and a database with workspaces is never dropped,
//! whatever state.json says (it may be lost or restored without the database).

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use crate::config::{render_env, Binaries, DataPaths, DesktopConfig};
use crate::platform;
use crate::sidecar::base_env;
use crate::supervisor::{resp, InitStep, PlanStep, ProvisionStep, StackError, StepFuture, Steps};

#[derive(Debug, Serialize, Deserialize)]
pub struct Secrets {
    pub app_secret: String,
    pub pg_password: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct State {
    pub first_run_complete: bool,
    pub server_stamp: Option<String>,
    /// The alameen app version app.sh last completed with, and the one seed.mjs last completed with.
    #[serde(default)]
    pub app: Option<String>,
    #[serde(default)]
    pub seed: Option<String>,
}

pub struct Provisioner {
    cfg: DesktopConfig,
    bins: Binaries,
    paths: DataPaths,
    env: BTreeMap<String, String>,
    /// Longest a psql call may take: a Postgres that accepts the connection and then stalls must not hang
    /// the start, or the shutdown that waits for it.
    psql_timeout: Duration,
}

/// What the database `default` holds when the first-run step looks at it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DatabaseFound {
    Missing,
    /// It exists without core.workspace rows (no core schema yet, or a first run killed before Workspaces).
    NoWorkspaces,
    Workspaces(u64),
}

#[derive(Debug, PartialEq, Eq)]
enum DatabaseAction {
    Keep,
    Create,
    /// Drop and create: it holds no workspace, so nothing anyone made is in it.
    Recreate,
    /// state.json says the first run never completed but the database has this many workspaces: keep it
    /// and rebuild state.json from it, when it has the shape the first run makes.
    Adopt(u64),
    Fail(String),
}

/// `pending`: the first-run marker is present, so a first run started on this database and never finished.
/// Nobody can sign in before Ready, which comes after first_run_complete, so such a database holds only
/// what that first run made (perhaps a workspace half-made by create-workspaces) and is recreated.
fn database_action(first_run_complete: bool, pending: bool, found: DatabaseFound) -> DatabaseAction {
    match (first_run_complete, pending, found) {
        (true, _, DatabaseFound::Missing) => {
            DatabaseAction::Fail("the database `default` is missing although the first run completed".into())
        }
        (true, _, _) => DatabaseAction::Keep,
        (false, _, DatabaseFound::Missing) => DatabaseAction::Create,
        (false, true, _) | (false, false, DatabaseFound::NoWorkspaces) => DatabaseAction::Recreate,
        (false, false, DatabaseFound::Workspaces(n)) => DatabaseAction::Adopt(n),
    }
}

/// The stack's plan: init, Postgres and Valkey, first run or migrations, Server and Worker, Front, cron, then
/// the alameen app and seed (they talk to the running server, and app.sh checks the cron trigger).
pub fn plan() -> Vec<PlanStep> {
    use crate::sidecar::SidecarId::*;
    vec![
        PlanStep::Init(InitStep::Secrets),
        PlanStep::Init(InitStep::InitDb),
        PlanStep::Start(vec![Postgres, Redis]),
        PlanStep::Init(InitStep::CreateDatabase),
        PlanStep::Provision(ProvisionStep::Schema),
        PlanStep::Provision(ProvisionStep::InstanceCommands),
        PlanStep::Provision(ProvisionStep::CacheFlush),
        PlanStep::Provision(ProvisionStep::Workspaces),
        PlanStep::Provision(ProvisionStep::Migrations),
        PlanStep::Start(vec![Server, Worker]),
        PlanStep::Start(vec![Front]),
        PlanStep::Provision(ProvisionStep::CronTrigger),
        PlanStep::Provision(ProvisionStep::AppInstall),
        PlanStep::Provision(ProvisionStep::Seed),
    ]
}

impl Steps for Provisioner {
    fn run<'a>(&'a self, step: &'a PlanStep, cancel: &'a watch::Receiver<bool>) -> StepFuture<'a> {
        Box::pin(async move {
            match step {
                PlanStep::Init(InitStep::Secrets) => self.secrets_and_env(),
                PlanStep::Init(InitStep::InitDb) => self.init_db(cancel).await,
                PlanStep::Init(InitStep::CreateDatabase) => self.create_database(cancel).await,
                PlanStep::Provision(p) => self.provision(*p, cancel).await,
                PlanStep::Start(_) => Ok(()),
            }
        })
    }
}

impl Provisioner {
    pub fn new(cfg: DesktopConfig, bins: Binaries, instance: &str) -> Provisioner {
        let env = base_env(&cfg, &bins, instance);
        Provisioner { paths: cfg.paths(), cfg, bins, env, psql_timeout: Duration::from_secs(60) }
    }

    fn state(&self) -> Result<State, StackError> {
        match std::fs::read_to_string(&self.paths.state) {
            Ok(s) => serde_json::from_str(&s).map_err(|e| StackError::new(format!("state.json: {e}"))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(State::default()),
            Err(e) => Err(StackError::new(format!("state.json: {e}"))),
        }
    }

    fn save_state(&self, state: &State) -> Result<(), StackError> {
        crate::write_atomic(&self.paths.state, serde_json::to_string_pretty(state).unwrap().as_bytes())
            .map_err(|e| StackError::new(format!("state.json: {e}")))
    }

    fn mark_first_run_pending(&self) -> Result<(), StackError> {
        crate::write_atomic(&self.paths.first_run_pending, b"")
            .map_err(|e| StackError::new(format!("{}: {e}", self.paths.first_run_pending.display())))
    }

    fn clear_first_run_pending(&self) -> Result<(), StackError> {
        std::fs::remove_file(&self.paths.first_run_pending)
            .or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) })
            .map_err(|e| StackError::new(format!("{}: {e}", self.paths.first_run_pending.display())))
    }

    fn secrets(&self) -> Result<Secrets, StackError> {
        let text =
            std::fs::read_to_string(&self.paths.secrets).map_err(|e| StackError::new(format!("secrets.json: {e}")))?;
        serde_json::from_str(&text).map_err(|e| StackError::new(format!("secrets.json: {e}")))
    }

    /// Secrets are made once and never regenerated (a new APP_SECRET signs every user out, a new password
    /// locks us out of our own database). The server env is rewritten every launch from config.
    fn secrets_and_env(&self) -> Result<(), StackError> {
        let rt = &self.cfg.runtime;
        for (path, what) in
            [(rt.server_dist().join("main.js"), "the server"), (rt.front_build().join("index.html"), "the front")]
        {
            if !path.is_file() {
                return Err(StackError::new(format!(
                    "{what} is not built ({} is missing): run `npx nx build twenty-server` and `npx nx build twenty-front`",
                    path.display()
                )));
            }
        }
        self.bins.check_node().map_err(StackError::new)?;
        link_dist(&self.paths.run.join("dist"), &rt.server_dist())?;
        if !self.paths.secrets.exists() {
            let token = || uuid::Uuid::new_v4().simple().to_string();
            let s = Secrets { app_secret: format!("{}{}", token(), token()), pg_password: token() };
            write_private(&self.paths.secrets, serde_json::to_string_pretty(&s).unwrap().as_bytes())?;
        }
        let secrets = self.secrets()?;
        let example = std::fs::read_to_string(rt.server_dir().join(".env.example"))
            .map_err(|e| StackError::new(format!("twenty-server/.env.example: {e}")))?;
        let ports = self.cfg.ports();
        let mut o: BTreeMap<String, String> = BTreeMap::new();
        let mut set = |k: &str, v: String| {
            o.insert(k.to_string(), v);
        };
        set("PG_DATABASE_URL", format!("postgres://postgres:{}@127.0.0.1:{}/default", secrets.pg_password, ports.pg));
        set("REDIS_URL", format!("redis://127.0.0.1:{}", ports.redis));
        set("APP_SECRET", secrets.app_secret.clone());
        set("NODE_PORT", ports.server.to_string());
        set("SERVER_URL", self.cfg.server_url());
        set("FRONTEND_URL", format!("http://localhost:{}", ports.front));
        for flag in [
            "MESSAGING_PROVIDER_GMAIL_ENABLED",
            "MESSAGING_PROVIDER_MICROSOFT_ENABLED",
            "CALENDAR_PROVIDER_GOOGLE_ENABLED",
            "CALENDAR_PROVIDER_MICROSOFT_ENABLED",
            "IS_IMAP_SMTP_CALDAV_ENABLED",
            "IS_BILLING_ENABLED",
            "IS_MULTIWORKSPACE_ENABLED",
            "SIGN_IN_PREFILLED",
        ] {
            set(flag, "false".into());
        }
        set("STORAGE_TYPE", "local".into());
        set("STORAGE_LOCAL_PATH", self.paths.storage.to_string_lossy().into_owned());
        write_private(&self.paths.env_file, render_env(&example, &o).as_bytes())?;
        self.write_app_env(&secrets)
    }

    /// The env file alameen/dev's scripts read with ALAMEEN_BACKEND=native (lib.sh): bash sources it and
    /// seed.mjs splits it on `=`, so values stay unquoted and must hold no shell-special characters.
    fn write_app_env(&self, secrets: &Secrets) -> Result<(), StackError> {
        let ports = self.cfg.ports();
        let path = |p: &Path| p.to_string_lossy().into_owned();
        let values = [
            ("SERVER_PORT", ports.server.to_string()),
            ("FRONT_PORT", ports.front.to_string()),
            ("PG_PORT", ports.pg.to_string()),
            ("REDIS_PORT", ports.redis.to_string()),
            ("APP_SECRET", secrets.app_secret.clone()),
            ("PG_PASSWORD", secrets.pg_password.clone()),
            ("RUN_DIR", path(&self.paths.app_run)),
            ("SERVER_CWD", path(&self.paths.run)),
            ("REDIS_CLI", path(&self.bins.redis_cli)),
        ];
        let mut text = String::new();
        for (key, value) in values {
            if !value.chars().all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c)) {
                return Err(StackError::new(format!(
                    "{key} ({value}) has a character alameen/dev's scripts cannot take: move the data dir to a plain path"
                )));
            }
            text.push_str(&format!("{key}={value}\n"));
        }
        write_private(&self.paths.app_env, text.as_bytes())
    }

    /// The alameen app's version from its package.json, the key of AppInstall and Seed.
    fn app_version(&self) -> Result<String, StackError> {
        let path = self.cfg.runtime.app_dir().join("package.json");
        std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
            .and_then(|v| v["version"].as_str().map(str::to_string))
            .ok_or_else(|| StackError::new(format!("{} has no version", path.display())))
    }

    fn script_env(&self) -> BTreeMap<String, String> {
        script_env(&self.paths)
    }

    async fn init_db(&self, cancel: &watch::Receiver<bool>) -> Result<(), StackError> {
        let binary_major = self.bins.postgres_major().map_err(StackError::new)?;
        let version_file = self.paths.pg.join("PG_VERSION");
        if version_file.exists() {
            let data_major: u32 = std::fs::read_to_string(&version_file)
                .ok()
                .and_then(|v| v.trim().parse().ok())
                .ok_or_else(|| StackError::new(format!("{} is unreadable", version_file.display())))?;
            if data_major != binary_major {
                return Err(StackError::new(format!(
                    "the database in {} is PostgreSQL {data_major} but {} is PostgreSQL {binary_major}: it was not started or changed",
                    self.paths.pg.display(),
                    self.bins.postgres.display()
                )));
            }
            return Ok(());
        }
        if self.paths.pg_tmp.exists() {
            std::fs::remove_dir_all(&self.paths.pg_tmp).map_err(|e| StackError::new(format!("pg.tmp: {e}")))?;
        }
        let pwfile = self.paths.tmp.join("initdb-pw");
        write_private(&pwfile, self.secrets()?.pg_password.as_bytes())?;
        let log = self.paths.logs.join("initdb.log");
        let args: Vec<OsString> = vec![
            "-D".into(),
            self.paths.pg_tmp.clone().into(),
            "-U".into(),
            "postgres".into(),
            format!("--pwfile={}", pwfile.display()).into(),
            "--auth-host=scram-sha-256".into(),
            "--auth-local=scram-sha-256".into(),
            "--encoding=UTF8".into(),
            "--locale=C".into(),
        ];
        let result = self.command(&self.bins.initdb, &args, &BTreeMap::new(), &log, true, cancel).await;
        let _ = std::fs::remove_file(&pwfile);
        result?;
        std::fs::rename(&self.paths.pg_tmp, &self.paths.pg).map_err(|e| StackError::new(format!("pg.tmp -> pg: {e}")))
    }

    async fn create_database(&self, cancel: &watch::Receiver<bool>) -> Result<(), StackError> {
        let state = self.state()?;
        let found = self.database_found(cancel).await?;
        let pending = self.paths.first_run_pending.exists();
        match database_action(state.first_run_complete, pending, found) {
            // A marker left by a shell that died between saving first_run_complete and removing it would
            // later turn a lost state.json into a drop of real data: clear it whenever the database is kept.
            DatabaseAction::Keep => self.clear_first_run_pending(),
            DatabaseAction::Fail(message) => Err(StackError::new(message)),
            DatabaseAction::Create => {
                self.mark_first_run_pending()?;
                self.psql("postgres", "create database \"default\"", cancel).await.map(|_| ())
            }
            DatabaseAction::Recreate => {
                crate::shell_log("first run unfinished: recreating the database `default` (only that first run wrote to it)");
                self.mark_first_run_pending()?;
                self.psql("postgres", "drop database \"default\" with (force)", cancel).await?;
                self.psql("postgres", "create database \"default\"", cancel).await.map(|_| ())
            }
            DatabaseAction::Adopt(n) => {
                let log = self.paths.logs.join("db-init.log");
                if let Err(e) = self.check_shape(&log, cancel).await {
                    return Err(StackError::new(format!(
                        "{} says the first run never completed, but the database `default` holds {n} workspace(s) \
                         that are not the two the first run makes; nothing was dropped ({}). If this data dir holds \
                         nothing you need, quit and delete {} to start over.",
                        self.paths.state.display(),
                        e.message,
                        self.paths.root.display()
                    )));
                }
                crate::shell_log(&format!(
                    "state.json says the first run never completed, but the database holds its {n} workspaces: \
                     kept it, rebuilt state.json"
                ));
                // No server stamp: Migrations runs the instance commands once. app.sh and seed.mjs run again
                // (both idempotent).
                self.save_state(&State { first_run_complete: true, ..State::default() })
            }
        }
    }

    async fn database_found(&self, cancel: &watch::Receiver<bool>) -> Result<DatabaseFound, StackError> {
        if self.psql("postgres", "select 1 from pg_database where datname = 'default'", cancel).await? != "1" {
            return Ok(DatabaseFound::Missing);
        }
        if self.psql("default", "select to_regclass('core.workspace') is not null", cancel).await? != "t" {
            return Ok(DatabaseFound::NoWorkspaces);
        }
        let count: u64 = self
            .psql("default", "select count(*) from core.workspace", cancel)
            .await?
            .parse()
            .map_err(|e| StackError::new(format!("counting core.workspace: {e}")))?;
        Ok(if count == 0 { DatabaseFound::NoWorkspaces } else { DatabaseFound::Workspaces(count) })
    }

    async fn provision(&self, step: ProvisionStep, cancel: &watch::Receiver<bool>) -> Result<(), StackError> {
        let state = self.state()?;
        let dist = self.cfg.runtime.server_dist();
        let command_js: OsString = dist.join("command/command.js").into();
        let init_log = self.paths.logs.join("db-init.log");
        let none = BTreeMap::new();
        match step {
            ProvisionStep::Schema if !state.first_run_complete => {
                let _ = std::fs::write(&init_log, "");
                self.node(&[dist.join("database/scripts/setup-db.js").into()], &none, &init_log, cancel).await
            }
            ProvisionStep::InstanceCommands if !state.first_run_complete => {
                let args = [command_js, "run-instance-commands".into(), "--force".into(), "--include-slow".into()];
                self.node(&args, &none, &init_log, cancel).await
            }
            ProvisionStep::CacheFlush if !state.first_run_complete => {
                self.node(&[command_js, "cache:flush".into()], &none, &init_log, cancel).await
            }
            ProvisionStep::Workspaces if !state.first_run_complete => {
                let script = self.cfg.runtime.dev_dir().join("create-workspaces.cjs");
                let env = BTreeMap::from([("TWENTY_SERVER_DIST".to_string(), dist.to_string_lossy().into_owned())]);
                self.node(&[script.into()], &env, &init_log, cancel).await?;
                self.check_shape(&init_log, cancel).await?;
                self.save_state(&State {
                    first_run_complete: true,
                    server_stamp: Some(self.server_stamp()?),
                    ..State::default()
                })?;
                // After the save: a crash between the two leaves a stale marker that first_run_complete outranks.
                self.clear_first_run_pending()
            }
            ProvisionStep::Migrations if state.first_run_complete => {
                let stamp = self.server_stamp()?;
                if state.server_stamp.as_deref() != Some(&stamp) {
                    let log = self.paths.logs.join("db-migrate.log");
                    let _ = std::fs::write(&log, "");
                    let args = [command_js, "run-instance-commands".into(), "--force".into()];
                    self.node(&args, &none, &log, cancel).await?;
                    self.save_state(&State { server_stamp: Some(stamp), ..self.state()? })?;
                }
                // No workspace shape check here: the user may delete, suspend or add workspaces, and the dev
                // shape is checked once, when the first run makes it.
                Ok(())
            }
            ProvisionStep::CronTrigger => {
                // Cron-triggered logic functions only fire once Twenty's per-minute CronTriggerCronJob is in Redis.
                let exists = resp(self.cfg.ports().redis, "EXISTS bull:cron-queue:repeat:CronTriggerCronJob")
                    .await
                    .map_err(|e| StackError::new(format!("redis: {e}")))?;
                if exists.starts_with(":1") {
                    return Ok(());
                }
                let log = self.paths.logs.join("cron.log");
                self.node(&[command_js, "cron:trigger:start-cron-trigger".into()], &none, &log, cancel).await
            }
            // app.sh and seed.mjs are idempotent but slow (an app build, sign-ins): run each once per app version.
            ProvisionStep::AppInstall => {
                let version = self.app_version()?;
                if state.app.as_deref() == Some(&version) {
                    return Ok(());
                }
                let log = self.paths.logs.join("app.log");
                let script = self.cfg.runtime.dev_dir().join("app.sh");
                self.command(Path::new("bash"), &[script.into()], &self.script_env(), &log, true, cancel).await?;
                self.save_state(&State { app: Some(version), ..self.state()? })
            }
            ProvisionStep::Seed => {
                let version = self.app_version()?;
                if state.seed.as_deref() == Some(&version) {
                    return Ok(());
                }
                let log = self.paths.logs.join("seed.log");
                let script = self.cfg.runtime.dev_dir().join("seed.mjs");
                self.command(&self.bins.node, &[script.into()], &self.script_env(), &log, true, cancel).await?;
                self.save_state(&State { seed: Some(version), ..self.state()? })
            }
            _ => Ok(()),
        }
    }

    /// Exactly the two dev workspaces, both active, ours the newest (single-workspace Twenty signs everyone
    /// into the newest). Same check as up.sh. Only for the first run, which makes that shape.
    async fn check_shape(&self, log: &Path, cancel: &watch::Receiver<bool>) -> Result<(), StackError> {
        let path = self.cfg.runtime.dev_dir().join("accounts.json");
        let accounts: serde_json::Value = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .ok_or_else(|| StackError::new(format!("{} is unreadable", path.display())))?;
        let email = accounts["ours"]["owner"]["email"].as_str().unwrap_or_default();
        if email.is_empty() || !email.chars().all(|c| c.is_ascii_alphanumeric() || "@._-".contains(c)) {
            return Err(StackError::new(format!("accounts.json: bad owner email {email:?}")));
        }
        let sql = format!(
            "select count(*) || ' ' || count(*) filter (where \"activationStatus\" = 'ACTIVE') || ' ' || \
             coalesce((select id from core.workspace order by \"createdAt\" desc limit 1) = \
             (select uw.\"workspaceId\" from core.\"userWorkspace\" uw join core.\"user\" u on u.id = uw.\"userId\" \
             where u.email = '{email}' and uw.\"deletedAt\" is null order by uw.\"createdAt\" limit 1), false) \
             from core.workspace"
        );
        let shape = self.psql("default", &sql, cancel).await?;
        if shape != "2 2 true" {
            return Err(StackError::new(format!(
                "the database does not have the expected workspaces (workspaces, active, ours newest: {shape}; want 2 2 true)"
            ))
            .with_log(log.to_path_buf()));
        }
        Ok(())
    }

    /// Size and mtime of dist/main.js: a new server build runs the instance commands once.
    fn server_stamp(&self) -> Result<String, StackError> {
        let meta = std::fs::metadata(self.cfg.runtime.server_dist().join("main.js"))
            .map_err(|e| StackError::new(format!("dist/main.js: {e}")))?;
        let mtime =
            meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).unwrap_or_default();
        Ok(format!("{}-{}", meta.len(), mtime.as_secs()))
    }

    /// One query, tuples only. Gives up after `psql_timeout` or on cancel, and the psql process dies with
    /// the call (kill_on_drop).
    async fn psql(&self, db: &str, sql: &str, cancel: &watch::Receiver<bool>) -> Result<String, StackError> {
        let mut cmd = tokio::process::Command::new(&self.bins.psql);
        cmd.args(["-h", "127.0.0.1", "-p", &self.cfg.ports().pg.to_string(), "-U", "postgres", "-d", db])
            .args(["-v", "ON_ERROR_STOP=1", "-qtAc", sql])
            .env_clear()
            .envs(&self.env)
            .env("PGPASSWORD", self.secrets()?.pg_password)
            .env("PGCONNECT_TIMEOUT", "10")
            .stdin(Stdio::null())
            .kill_on_drop(true);
        let mut cancel = cancel.clone();
        let out = tokio::select! {
            out = tokio::time::timeout(self.psql_timeout, cmd.output()) => match out {
                Ok(out) => out.map_err(|e| StackError::new(format!("psql: {e}")))?,
                Err(_) => {
                    return Err(StackError::new(format!(
                        "psql: Postgres did not answer within {} s",
                        self.psql_timeout.as_secs()
                    )))
                }
            },
            _ = async { let _ = cancel.wait_for(|c| *c).await; } => {
                return Err(StackError::new("cancelled: the shell is stopping"));
            }
        };
        if !out.status.success() {
            return Err(StackError::new(format!("psql: {}", String::from_utf8_lossy(&out.stderr).trim())));
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    async fn node(
        &self,
        args: &[OsString],
        extra_env: &BTreeMap<String, String>,
        log: &Path,
        cancel: &watch::Receiver<bool>,
    ) -> Result<(), StackError> {
        self.command(&self.bins.node, args, extra_env, log, false, cancel).await
    }

    /// Runs one step command with the sidecar env (instance marker included, so a crash leaves it findable),
    /// cwd `<data>/run`, output into `log`. Cancel stops its process group.
    async fn command(
        &self,
        program: &Path,
        args: &[OsString],
        extra_env: &BTreeMap<String, String>,
        log: &Path,
        truncate: bool,
        cancel: &watch::Receiver<bool>,
    ) -> Result<(), StackError> {
        let file = std::fs::OpenOptions::new()
            .create(true)
            .append(!truncate)
            .write(true)
            .truncate(truncate)
            .open(log)
            .map_err(|e| StackError::new(format!("{}: {e}", log.display())))?;
        let err_file = file.try_clone().map_err(|e| StackError::new(e.to_string()))?;
        let what = args
            .iter()
            .find_map(|a| Path::new(a).file_name().filter(|_| !a.to_string_lossy().starts_with('-')))
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        crate::shell_log(&format!("step: {} {what} (log {})", program.display(), log.display()));
        let mut cmd = tokio::process::Command::new(program);
        cmd.args(args)
            .current_dir(&self.paths.run)
            .env_clear()
            .envs(&self.env)
            .envs(extra_env)
            .stdin(Stdio::null())
            .stdout(file)
            .stderr(err_file);
        #[cfg(unix)]
        cmd.process_group(0);
        let mut child = cmd.spawn().map_err(|e| StackError::new(format!("{}: {e}", program.display())))?;
        let proc = platform::identity(child.id().unwrap_or(0));
        let mut cancel = cancel.clone();
        tokio::select! {
            status = child.wait() => {
                let status = status.map_err(|e| StackError::new(e.to_string()))?;
                if status.success() {
                    Ok(())
                } else {
                    Err(StackError::new(format!("{what} failed ({status})")).with_log(log.to_path_buf()))
                }
            }
            _ = async { let _ = cancel.wait_for(|c| *c).await; } => {
                if let Some(p) = proc {
                    platform::signal_group(&p, platform::SIGTERM);
                    if tokio::time::timeout(Duration::from_secs(10), child.wait()).await.is_err() {
                        platform::signal_group(&p, platform::SIGKILL);
                        let _ = child.wait().await;
                    }
                }
                Err(StackError::new("cancelled: the shell is stopping"))
            }
        }
    }
}

/// Env for alameen/dev's scripts: the native backend and the shell's own tmp dir.
pub fn script_env(paths: &DataPaths) -> BTreeMap<String, String> {
    BTreeMap::from([
        ("ALAMEEN_BACKEND".to_string(), "native".to_string()),
        ("ALAMEEN_ENV_FILE".to_string(), paths.app_env.to_string_lossy().into_owned()),
        ("ALAMEEN_TMPDIR".to_string(), paths.tmp.to_string_lossy().into_owned()),
    ])
}

/// Twenty's TypeORM entity and migration globs are relative to the working directory (`dist/engine/...` in
/// core.datasource.ts), and node sidecars run with cwd `<data>/run` so the shell's own `.env` is the one
/// Twenty reads. `<data>/run/dist` points at the server's dist so both hold. Node resolves the real path,
/// so entities load as the same modules main.js uses.
fn link_dist(link: &Path, dist: &Path) -> Result<(), StackError> {
    if std::fs::read_link(link).is_ok_and(|t| t == dist) {
        return Ok(());
    }
    let err = |e: std::io::Error| StackError::new(format!("{}: {e}", link.display()));
    if std::fs::symlink_metadata(link).is_ok() {
        std::fs::remove_file(link).map_err(err)?;
    }
    #[cfg(unix)]
    return std::os::unix::fs::symlink(dist, link).map_err(err);
    #[cfg(not(unix))]
    return Err(StackError::new("the dist link is not implemented off unix (Windows gap)"));
}

/// tmp + rename, mode 0600 on unix.
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), StackError> {
    let tmp: PathBuf = path.with_extension("tmp");
    let write = || -> std::io::Result<()> {
        let mut opts = std::fs::OpenOptions::new();
        opts.create(true).write(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
        std::io::Write::write_all(&mut opts.open(&tmp)?, bytes)?;
        std::fs::rename(&tmp, path)
    };
    write().map_err(|e| StackError::new(format!("{}: {e}", path.display())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_database_the_unfinished_first_run_wrote_is_ever_dropped() {
        use DatabaseAction::*;
        use DatabaseFound::*;
        // state.json lost (or restored without the database), no first run in flight: keep the workspaces.
        assert_eq!(database_action(false, false, Workspaces(2)), Adopt(2));
        assert_eq!(database_action(false, false, Workspaces(1)), Adopt(1));
        // A first run killed while it made the workspaces (one, or two with one not yet active): recreate.
        assert_eq!(database_action(false, true, Workspaces(1)), Recreate);
        assert_eq!(database_action(false, true, Workspaces(2)), Recreate);
        // A first run killed before its workspaces existed.
        assert_eq!(database_action(false, true, NoWorkspaces), Recreate);
        assert_eq!(database_action(false, false, NoWorkspaces), Recreate);
        assert_eq!(database_action(false, false, Missing), Create);
        assert_eq!(database_action(false, true, Missing), Create);
        // After the first run completed nothing is ever dropped, a stale marker included.
        assert_eq!(database_action(true, false, Workspaces(3)), Keep);
        assert_eq!(database_action(true, true, Workspaces(2)), Keep);
        assert_eq!(database_action(true, false, NoWorkspaces), Keep);
        assert!(matches!(database_action(true, false, Missing), Fail(_)));
    }

    /// A provisioner whose psql is a script that records its pid and hangs, as a psql talking to a stalled
    /// Postgres does.
    fn hanging_psql() -> (Provisioner, PathBuf, PathBuf) {
        let dir = std::env::temp_dir().join(format!("alameen-prov-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let pidfile = dir.join("psql.pid");
        let psql = dir.join("psql");
        std::fs::write(&psql, format!("#!/bin/sh\necho $$ > {}\nexec sleep 300\n", pidfile.display())).unwrap();
        std::fs::set_permissions(&psql, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        std::fs::write(dir.join("secrets.json"), r#"{"app_secret":"x","pg_password":"y"}"#).unwrap();
        let d = dir.to_str().unwrap().to_string();
        let cfg = DesktopConfig::load(&|k: &str| match k {
            "ALAMEEN_DESKTOP_DATA_DIR" => Some(d.clone()),
            "ALAMEEN_REPO" => Some("/".into()),
            _ => None,
        })
        .unwrap();
        let t = PathBuf::from("/bin/true");
        let bins = Binaries {
            node: t.clone(),
            postgres: t.clone(),
            pg_ctl: t.clone(),
            initdb: t.clone(),
            pg_isready: t.clone(),
            psql,
            redis: t.clone(),
            redis_cli: t,
        };
        (Provisioner::new(cfg, bins, "test"), dir, pidfile)
    }

    async fn psql_gone(pidfile: &Path) -> bool {
        let pid: u32 = std::fs::read_to_string(pidfile).unwrap().trim().parse().unwrap();
        for _ in 0..30 {
            if platform::state(pid).is_none_or(|s| s == 'Z' || s == 'X') {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        false
    }

    #[tokio::test]
    async fn a_hung_psql_times_out_and_dies() {
        let (mut p, dir, pidfile) = hanging_psql();
        p.psql_timeout = Duration::from_secs(1);
        let (_tx, rx) = watch::channel(false);
        let t0 = std::time::Instant::now();
        let err = p.psql("default", "select 1", &rx).await.unwrap_err();
        assert!(t0.elapsed() < Duration::from_secs(5), "took {:?}", t0.elapsed());
        assert!(err.message.contains("did not answer"), "{err:?}");
        assert!(psql_gone(&pidfile).await, "the hung psql was left running");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn a_hung_psql_gives_way_to_shutdown() {
        let (p, dir, pidfile) = hanging_psql();
        let (tx, rx) = watch::channel(false);
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(500)).await;
            tx.send_replace(true);
            tokio::time::sleep(Duration::from_secs(10)).await;
        });
        let t0 = std::time::Instant::now();
        let err = p.psql("default", "select 1", &rx).await.unwrap_err();
        assert!(t0.elapsed() < Duration::from_secs(5), "took {:?}", t0.elapsed());
        assert!(err.message.starts_with("cancelled"), "{err:?}");
        assert!(psql_gone(&pidfile).await, "the hung psql was left running");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
