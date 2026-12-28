//! Updates Farscape from the ready-built downloads on GitHub, so a computer needs neither git nor Rust.
//!
//! GitHub builds every tagged release for each platform. Each release carries the platform archives,
//! `SHA256SUMS.txt`, `build.json` (the commit, its time and the version) and `CHANGELOG.md`. Checking reads the
//! latest release's `build.json`; installing downloads this platform's archive with the `curl` and unpacks it with
//! the `tar` that Linux, macOS and Windows 10 and later include, checks its SHA-256, puts the new program in place
//! of the running one (keeping the old one beside it as `.previous`) and restarts.
//!
//! A copy installed on Linux from a git clone with `scripts/install.sh` updates the way it was installed instead
//! (see `SourceInstall`): built from source by the update worker the install put beside it.
//!
//! Either way updates come from the latest release unless Settings → Updates turns on Pre-releases: then main is
//! offered as well. A download copy takes the last build GitHub was asked to make of it, the `latest-main` pre-release,
//! or a release marked as a pre-release when that is newer; a copy from a git clone builds every change to main.

use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

pub const REPO: &str = "eastmesh/farscape";
const MAX_CHANGES: usize = 300;
/// The changelog this build was made with: a newer one's extra lines are what an update brings.
const CHANGELOG: &str = include_str!("../CHANGELOG.md");

#[derive(Clone, Debug, PartialEq)]
pub struct Build {
    pub commit: String,
    pub version: String,
    /// When the commit was made, in seconds since 1970; 0 if unknown.
    pub time: u64,
}

impl Build {
    fn from_json(v: &Value) -> Option<Build> {
        let commit = v["commit"].as_str().filter(|c| c.len() == 40 && c.bytes().all(|b| b.is_ascii_hexdigit()))?;
        Some(Build { commit: commit.to_ascii_lowercase(), version: v["version"].as_str().unwrap_or("").chars().take(60).collect(), time: v["time"].as_u64().unwrap_or(0) })
    }
    fn to_json(&self) -> Value { json!({"commit":self.commit,"version":self.version,"time":self.time}) }
    /// How the build is named on the Updates page: a release by its tag, anything else by its commit and date.
    pub fn display(&self) -> String {
        let short: String = self.commit.chars().take(7).collect();
        if self.version.starts_with('v') { return self.version.clone(); }
        let name = if self.version.is_empty() { "Build".to_string() } else { self.version.clone() };
        if self.time == 0 { return format!("{name} · {short}"); }
        let d = crate::util::local(self.time);
        format!("{name} · {short} ({}-{:02}-{:02})", d.y, d.mo, d.d)
    }
    /// Whether this build is an update for `installed`: a different commit made no earlier.
    pub fn newer_than(&self, installed: &Build) -> bool {
        self.commit != installed.commit && (installed.time == 0 || self.time >= installed.time)
    }
}

/// The build that is running.
pub fn installed() -> Build {
    Build {
        commit: env!("FARSCAPE_COMMIT").to_string(),
        version: env!("FARSCAPE_VERSION").to_string(),
        time: env!("FARSCAPE_COMMIT_TIME").parse().unwrap_or(0),
    }
}

fn latest_release_url() -> String { format!("https://api.github.com/repos/{REPO}/releases/latest") }
/// The newest releases, pre-releases included; GitHub leaves drafts out for anyone who can't edit them.
fn releases_url() -> String { format!("https://api.github.com/repos/{REPO}/releases?per_page=20") }
/// The pre-release replaced by each build of main, which the Release workflow makes when run on main by hand.
const MAIN_BUILD_TAG: &str = "latest-main";
fn main_build_url() -> String { format!("https://api.github.com/repos/{REPO}/releases/tags/{MAIN_BUILD_TAG}") }

/// The end of the name of this platform's archive in a release, if GitHub builds one for it.
pub fn platform_suffix() -> Option<&'static str> {
    if cfg!(all(target_os = "linux", target_arch = "x86_64")) { Some("-linux-x86_64.tar.gz") }
    else if cfg!(all(windows, target_arch = "x86_64")) { Some("-windows-x86_64.zip") }
    else if cfg!(all(target_os = "macos", target_arch = "aarch64")) { Some("-macos-aarch64.tar.gz") }
    else if cfg!(all(target_os = "macos", target_arch = "x86_64")) { Some("-macos-x86_64.tar.gz") }
    else { None }
}

fn exe_name() -> &'static str { if cfg!(windows) { "farscape.exe" } else { "farscape" } }

/// Where this platform's installer puts Farscape. Only a copy there replaces itself: one run from a build folder
/// or a download is left alone.
pub fn install_path() -> Option<PathBuf> {
    let var = |name| std::env::var_os(name).map(PathBuf::from).filter(|p| p.is_absolute());
    if cfg!(windows) { var("LOCALAPPDATA").map(|d| d.join("Farscape").join(exe_name())) }
    else if cfg!(target_os = "macos") { var("HOME").map(|h| h.join("Applications/Farscape").join(exe_name())) }
    else { var("HOME").map(|h| h.join(".local/libexec/meshcore-web")) }
}

/// Whether two paths are the same file.
fn same_file(a: Option<&Path>, b: Option<&Path>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => a.canonicalize().ok().zip(b.canonicalize().ok()).is_some_and(|(a, b)| a == b),
        _ => false,
    }
}

/// What to do on Linux when a copy from a git clone has lost its update records.
const SOURCE_HINT: &str = " If you installed it from a git clone, run scripts/update.sh there once to turn updates back on.";

/// Why this copy can't update itself, if it can't.
pub fn unsupported_reason(suffix: Option<&str>, exe: Option<&Path>, install: Option<&Path>) -> Option<String> {
    let hint = if cfg!(target_os = "linux") { SOURCE_HINT } else { "" };
    if suffix.is_none() { return Some(format!("There is no ready-built Farscape for this kind of computer, so it can’t update itself from downloads. Build it from source to update it.{hint}")); }
    if !same_file(exe, install) { return Some(format!("This copy of Farscape wasn’t installed with its installer, so it can’t update itself. Install it as INSTALL.md describes to get updates here.{hint}")); }
    None
}

/// A copy installed on Linux from a git clone with `scripts/install.sh`. The update worker the install put beside it
/// (`scripts/update-worker.py`) fetches the latest release's tag, or main when Pre-releases is on, and
/// `scripts/update.sh` in the clone builds it, installs it and restarts the service. The worker runs in a systemd
/// unit of its own, so it carries on while the service restarts, and leaves how it went in `update-status.json`.
struct SourceInstall { config: PathBuf, worker: PathBuf }

/// The systemd unit the worker runs in.
const WORKER_UNIT: &str = "meshcore-web-update";

impl SourceInstall {
    /// The install's records, if this copy is the one `scripts/install.sh` installed from a clone.
    fn find(exe: Option<&Path>) -> Option<SourceInstall> {
        if !cfg!(target_os = "linux") { return None; }
        let home = std::env::var_os("HOME").map(PathBuf::from).filter(|p| p.is_absolute())?;
        let source = SourceInstall { config: home.join(".config/meshcore-timeline"), worker: home.join(".local/libexec/meshcore-update-worker.py") };
        let recorded = source.config.join("checkout").is_file() && source.config.join("installed-commit").is_file() && source.worker.is_file();
        (recorded && same_file(exe, install_path().as_deref())).then_some(source)
    }

    /// Whether the worker has written how it is going since `time`.
    fn written_since(&self, time: SystemTime) -> bool {
        std::fs::metadata(self.config.join("update-status.json")).and_then(|m| m.modified()).is_ok_and(|m| m >= time)
    }

    /// Whether the worker is checking or installing now.
    fn busy(&self) -> bool { self.status(&installed(), 0, false, worker_running)["busy"] == true }

    /// What the worker is asked to follow: the latest release, or every change to main.
    fn channel(prerelease: bool) -> &'static str { if prerelease { "main" } else { "release" } }

    /// What Settings → Updates shows, from what the worker last wrote. `worker_running` says whether it still is.
    fn status(&self, running: &Build, run: u64, prerelease: bool, worker_running: impl Fn() -> bool) -> Value {
        let installed = std::fs::read_to_string(self.config.join("installed-commit")).unwrap_or_default().trim().to_string();
        let saved: Value = std::fs::read(self.config.join("update-status.json")).ok().filter(|b| b.len() < 1 << 20)
            .and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        let mut state = saved["state"].as_str().filter(|s| ["checking", "installing", "ready", "error"].contains(s)).unwrap_or("idle");
        let mut message = saved["message"].as_str().unwrap_or("Check for updates.").to_string();
        if matches!(state, "checking" | "installing") && !worker_running() {
            state = "error";
            message = "The update stopped before it finished; try again. journalctl --user -u meshcore-web-update says why.".into();
        }
        let mut latest = saved["latest"].as_str().filter(|c| c.len() == 40 && c.bytes().all(|b| b.is_ascii_hexdigit()));
        // What it found for the other choice says nothing about this one. Workers before the choice only knew main.
        if matches!(state, "ready" | "error") && saved["channel"].as_str().unwrap_or("main") != Self::channel(prerelease) {
            (state, message, latest) = ("idle", "Check for updates.".into(), None);
        }
        let name = saved["name"].as_str().filter(|n| !n.is_empty() && n.chars().count() <= 80).map(str::to_string);
        // The worker says when what it found isn't an update: a release older than this copy.
        let available = state == "ready" && saved["available"].as_bool() != Some(false)
            && latest.is_some_and(|l| !installed.is_empty() && l != installed);
        json!({"state":state,"message":message,"installed":running.display(),"installedCommit":installed,
            "latest":latest.map(|l| name.unwrap_or_else(|| format!("main · {}", &l[..7]))),"latestCommit":latest,
            "available":available,"changes":saved["changes"].as_array().cloned().unwrap_or_default(),"changesFrom":saved["changesFrom"],
            "busy":matches!(state, "checking" | "installing"),"run":run,"from":"git","prerelease":prerelease})
    }

    /// Start the worker on `op` ("check-update" or "install-update").
    fn start(&self, op: &str, prerelease: bool) -> Result<(), &'static str> {
        let unit = format!("--unit={WORKER_UNIT}");
        let output = Command::new("systemd-run").args(["--user", "--collect", &unit, "--property=Type=exec", "--"])
            .arg("/usr/bin/python3").arg(&self.worker).arg(op).arg(Self::channel(prerelease)).output()
            .map_err(|_| "Couldn’t start the update: systemd-run is needed")?;
        if !output.status.success() { return Err("Couldn’t start the update (another update may be running)"); }
        Ok(())
    }
}

/// Whether the update worker is still at work.
fn worker_running() -> bool {
    Command::new("systemctl").args(["--user", "is-active", &format!("{WORKER_UNIT}.service")]).output()
        .is_ok_and(|o| o.status.success() || String::from_utf8_lossy(&o.stdout).trim() == "activating")
}

struct Inner {
    state: &'static str,
    message: String,
    latest: Option<Build>,
    changes: Vec<Value>,
    /// The commit that was installed when `changes` was worked out.
    changes_from: String,
    busy: bool,
    /// Counts checks and installs begun, so the page can tell a new result from the last one when they read the same.
    run: u64,
    /// Whether to offer pre-releases (from a git clone: every change to main) as well as releases.
    prerelease: bool,
    /// For a copy from a git clone: when the worker was last started, and what it is doing.
    started: Option<(SystemTime, &'static str)>,
}

pub struct Updater {
    inner: Mutex<Inner>,
    file: PathBuf,
    exe: Option<PathBuf>,
    unsupported: Option<String>,
    /// Set for a copy installed from a git clone, which updates from source instead of from downloads.
    source: Option<SourceInstall>,
}

impl Updater {
    /// Picks up where the last run left off: the last check and the changes it found.
    pub fn load(file: PathBuf) -> Arc<Updater> {
        let exe = std::env::current_exe().ok();
        let source = SourceInstall::find(exe.as_deref());
        let unsupported = if source.is_some() { None } else { unsupported_reason(platform_suffix(), exe.as_deref(), install_path().as_deref()) };
        let mut updater = Self::with(file, exe, unsupported, &installed());
        updater.source = source;
        Arc::new(updater)
    }

    fn with(file: PathBuf, exe: Option<PathBuf>, unsupported: Option<String>, running: &Build) -> Updater {
        let saved: Value = std::fs::read(&file).ok().filter(|b| b.len() < 1 << 20).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        let latest = Build::from_json(&saved["latest"]);
        let changes = saved["changes"].as_array().cloned().unwrap_or_default();
        let changes_from = saved["changesFrom"].as_str().unwrap_or("").to_string();
        let (state, message) = match (saved["state"].as_str(), &latest) {
            // The last run was replaced by an update: say whether it is the one now running.
            (Some("restarting"), Some(target)) if target.commit == running.commit => ("ready", format!("Farscape was updated to {}.", target.display())),
            (Some("restarting"), Some(target)) => ("error", format!("The update to {} didn’t take; this is still {}.", target.display(), running.display())),
            (Some("ready"), Some(_)) => ("ready", saved["message"].as_str().unwrap_or("").to_string()),
            _ => ("idle", "Check for updates.".to_string()),
        };
        let prerelease = saved["prerelease"].as_bool().unwrap_or(false);
        let updater = Updater { inner: Mutex::new(Inner { state, message, latest, changes, changes_from, busy: false, run: 0, prerelease, started: None }), file, exe, unsupported, source: None };
        updater.save(&updater.inner.lock().unwrap());
        updater
    }

    fn save(&self, inner: &Inner) {
        let value = json!({"state":inner.state,"message":inner.message,"prerelease":inner.prerelease,
            "latest":inner.latest.as_ref().map(Build::to_json),"changes":inner.changes,"changesFrom":inner.changes_from});
        if let Some(dir) = self.file.parent() { let _ = std::fs::create_dir_all(dir); }
        let temp = self.file.with_extension("json.tmp");
        if std::fs::write(&temp, value.to_string()).is_ok() { let _ = std::fs::rename(&temp, &self.file); }
    }

    /// What Settings → Updates shows.
    pub fn status(&self) -> Value {
        match &self.source {
            Some(source) => self.source_status(source, &installed(), worker_running),
            None => self.status_for(&installed()),
        }
    }

    fn source_status(&self, source: &SourceInstall, running: &Build, worker_running: impl Fn() -> bool) -> Value {
        let (run, prerelease, started) = { let inner = self.inner.lock().unwrap(); (inner.run, inner.prerelease, inner.started) };
        let mut status = source.status(running, run, prerelease, worker_running);
        // Until the worker writes its first word, the file still holds how the last run went: say this one has begun.
        if let Some((time, state)) = started {
            if status["busy"] != true && time.elapsed().is_ok_and(|e| e < Duration::from_secs(15)) && !source.written_since(time) {
                let message = if state == "installing" { "Starting the update…" } else { "Checking for updates…" };
                for (key, value) in [("state", json!(state)), ("message", json!(message)), ("busy", json!(true)), ("available", json!(false))] { status[key] = value; }
            }
        }
        status
    }

    /// For a copy from a git clone: hand `op` to the update worker.
    fn start_worker(&self, source: &SourceInstall, op: &str) -> Result<(), &'static str> {
        if source.busy() { return Err("An update check or install is already running"); }
        let prerelease = self.inner.lock().unwrap().prerelease;
        let time = SystemTime::now();
        source.start(op, prerelease)?;
        let mut inner = self.inner.lock().unwrap();
        inner.run += 1;
        inner.started = Some((time, if op == "install-update" { "installing" } else { "checking" }));
        Ok(())
    }

    /// Turns pre-releases on or off. What the last check found came from the other choice, so it is set aside: the
    /// page checks again straight away.
    pub fn set_prerelease(&self, on: bool) -> Result<(), &'static str> {
        if self.unsupported.is_some() { return Err("This copy of Farscape can’t update itself"); }
        if self.source.as_ref().is_some_and(SourceInstall::busy) { return Err("An update check or install is already running"); }
        let mut inner = self.inner.lock().unwrap();
        if inner.busy { return Err("An update check or install is already running"); }
        if inner.prerelease != on {
            inner.prerelease = on;
            inner.latest = None; inner.state = "idle"; inner.message = "Check for updates.".into();
            self.save(&inner);
        }
        Ok(())
    }

    fn status_for(&self, running: &Build) -> Value {
        let inner = self.inner.lock().unwrap();
        let available = self.unsupported.is_none() && inner.state == "ready" && inner.latest.as_ref().is_some_and(|l| l.newer_than(running));
        let (state, message) = match &self.unsupported { Some(why) => ("unsupported", why.clone()), None => (inner.state, inner.message.clone()) };
        json!({"state":state,"message":message,"installed":running.display(),"installedCommit":running.commit,
            "latest":inner.latest.as_ref().map(Build::display),"latestCommit":inner.latest.as_ref().map(|l|l.commit.clone()),
            "available":available,"changes":inner.changes,"changesFrom":inner.changes_from,
            "busy":inner.busy,"run":inner.run,"prerelease":inner.prerelease})
    }

    fn begin(&self, state: &'static str, message: String) -> Result<(), &'static str> {
        if self.unsupported.is_some() { return Err("This copy of Farscape can’t update itself"); }
        let mut inner = self.inner.lock().unwrap();
        if inner.busy { return Err("An update check or install is already running"); }
        inner.busy = true; inner.state = state; inner.message = message; inner.run += 1;
        Ok(())
    }

    fn finish(&self, state: &'static str, message: String, update: impl FnOnce(&mut Inner)) {
        let mut inner = self.inner.lock().unwrap();
        update(&mut inner);
        inner.busy = false; inner.state = state; inner.message = message;
        self.save(&inner);
    }

    pub fn check(self: &Arc<Self>) -> Result<(), &'static str> {
        if let Some(source) = &self.source { return self.start_worker(source, "check-update"); }
        self.begin("checking", "Checking for updates…".into())?;
        let this = Arc::clone(self);
        let prerelease = self.inner.lock().unwrap().prerelease;
        std::thread::spawn(move || {
            let running = installed();
            match find_release(prerelease) {
                Ok((release, build, changelog)) => {
                    let newer = build.newer_than(&running);
                    // A build of main says so in its name; a release marked as a pre-release is named by its tag.
                    let marked = release.prerelease && release.tag != MAIN_BUILD_TAG;
                    let message = if newer { format!("Update available: {}{}.", build.display(), if marked { " (a pre-release)" } else { "" }) }
                        else if build.commit == running.commit { "Farscape is up to date.".to_string() }
                        else { format!("This copy is newer than the latest release ({}).", build.display()) };
                    let changes = if newer { changelog.map(|log| changes_since(&log, CHANGELOG)).unwrap_or_default() } else { Vec::new() };
                    this.finish("ready", message, |inner| {
                        inner.latest = Some(build);
                        // A check that finds nothing new keeps the changes found last.
                        if !changes.is_empty() { inner.changes = changes; inner.changes_from = running.commit.clone(); }
                    });
                }
                Err(e) => this.finish("error", format!("Couldn’t check for updates: {e}"), |_| {}),
            }
        });
        Ok(())
    }

    pub fn install(self: &Arc<Self>) -> Result<(), &'static str> {
        if let Some(source) = &self.source { return self.start_worker(source, "install-update"); }
        {
            let inner = self.inner.lock().unwrap();
            if !inner.latest.as_ref().is_some_and(|l| l.newer_than(&installed())) { return Err("There is no update to install; check for updates first"); }
        }
        self.begin("downloading", "Downloading the update…".into())?;
        let this = Arc::clone(self);
        std::thread::spawn(move || {
            let Some(exe) = this.exe.clone() else { return this.finish("error", "Couldn’t install the update: Farscape can’t find its own program file".into(), |_| {}); };
            let work = exe.with_file_name(".farscape-update");
            let result = this.download_and_replace(&exe, &work);
            let _ = std::fs::remove_dir_all(&work);
            match result {
                Ok(build) => {
                    let display = build.display();
                    this.finish("restarting", format!("Restarting Farscape as {display}…"), |inner| inner.latest = Some(build));
                    std::thread::sleep(Duration::from_millis(1500));
                    restart(&exe);
                }
                Err(e) => this.finish("error", format!("Couldn’t install the update: {e}"), |_| {}),
            }
        });
        Ok(())
    }

    fn download_and_replace(&self, exe: &Path, work: &Path) -> Result<Build, String> {
        let running = installed();
        let prerelease = self.inner.lock().unwrap().prerelease;
        let (release, build, _) = find_release(prerelease)?;
        if !build.newer_than(&running) { return Err("the newest build is no longer an update for this one; check again".into()); }
        let _ = std::fs::remove_dir_all(work);
        std::fs::create_dir_all(work).map_err(|e| format!("can’t make a folder for the download ({e})"))?;
        let archive = work.join(&release.archive_name);
        curl_to_file(&release.archive_url, &archive)?;
        let sums = curl_text(&release.sums_url)?;
        let expected = expected_sha256(&sums, &release.archive_name).ok_or("the checksum list doesn’t cover this download")?;
        let actual = crate::util::hex(&sha256(&std::fs::read(&archive).map_err(|e| format!("can’t read the download ({e})"))?));
        if actual != expected { return Err("the download doesn’t match its checksum; try again".into()); }
        { let mut inner = self.inner.lock().unwrap(); inner.state = "installing"; inner.message = format!("Installing {}…", build.display()); }
        let unpacked = work.join("unpacked");
        std::fs::create_dir_all(&unpacked).map_err(|e| format!("can’t unpack the download ({e})"))?;
        let status = Command::new("tar").arg("-xf").arg(&archive).arg("-C").arg(&unpacked).status().map_err(|_| "tar is needed to unpack the update".to_string())?;
        if !status.success() { return Err("the download couldn’t be unpacked".into()); }
        let new = find_file(&unpacked, exe_name(), 3).ok_or("the download has no Farscape program in it")?;
        // Run the new program once before using it, so one that can't start here never replaces a working one.
        let output = Command::new(&new).arg("--version").output().map_err(|e| format!("the new program won’t run here ({e})"))?;
        if !output.status.success() || !String::from_utf8_lossy(&output.stdout).contains(&build.commit) {
            return Err("the new program didn’t report the version it should be".into());
        }
        replace_program(exe, &new).map_err(|e| format!("couldn’t put the new program in place ({e})"))?;
        Ok(build)
    }
}

#[derive(Debug)]
struct Release { tag: String, archive_name: String, archive_url: String, sums_url: String, prerelease: bool }

/// Reads the latest release, or with `prerelease` the newest build including pre-releases and the build of main: the
/// archive for this platform, its checksums, the build it holds and its changelog.
fn find_release(prerelease: bool) -> Result<(Release, Build, Option<String>), String> {
    let read = |url: &str| -> Result<Value, String> {
        let text = curl_text(url).map_err(|e| if e.contains("404") { "no release has been published yet".to_string() } else { e })?;
        serde_json::from_str(&text).map_err(|_| "GitHub’s answer couldn’t be read".to_string())
    };
    let suffix = platform_suffix().unwrap_or("\u{0}");
    let (release, build, changelog_url) = if prerelease {
        let tagged = read(&releases_url()).and_then(|list| newest_release(&list, suffix).cloned()).and_then(|json| read_build(&json, suffix));
        // No build of main yet, or none for this computer: the releases alone.
        let main = read(&main_build_url()).ok().and_then(|json| read_build(&json, suffix).ok());
        match (tagged, main) {
            (Ok(tagged), Some(main)) => if prefer_main(&tagged.1, &main.1) { main } else { tagged },
            (Ok(tagged), None) => tagged,
            (Err(_), Some(main)) => main,
            (Err(e), None) => return Err(e),
        }
    } else {
        read_build(&read(&latest_release_url())?, suffix)?
    };
    let changelog = changelog_url.and_then(|url| curl_text(&url).ok());
    Ok((release, build, changelog))
}

/// A release's download for this computer and the build it holds, with where to read its changelog.
fn read_build(json: &Value, suffix: &str) -> Result<(Release, Build, Option<String>), String> {
    let (release, build_url, changelog_url) = parse_release(json, suffix)?;
    let build: Value = serde_json::from_str(&curl_text(&build_url)?).map_err(|_| "the build description couldn’t be read".to_string())?;
    let build = Build::from_json(&build).ok_or("the build description is incomplete")?;
    Ok((release, build, changelog_url))
}

/// Whether to offer the build of main rather than the newest release: it is of a later commit. A release of the
/// same commit is offered instead, named by its tag.
fn prefer_main(release: &Build, main: &Build) -> bool {
    main.commit != release.commit && main.time > release.time
}

/// The most recently published release in GitHub's list that isn't a draft and has a download for this computer.
/// The build of main is left out: it is read on its own, as being replaced in place it keeps its first date.
fn newest_release<'a>(releases: &'a Value, suffix: &str) -> Result<&'a Value, String> {
    let published: Vec<&Value> = releases.as_array().map(|list| list.iter().filter(|r| r["draft"] != true && r["tag_name"] != MAIN_BUILD_TAG).collect()).unwrap_or_default();
    let usable = published.iter().copied().filter(|r| parse_release(r, suffix).is_ok()).max_by_key(|r| r["published_at"].as_str().unwrap_or(""));
    match (usable, published.first()) {
        (Some(release), _) => Ok(release),
        // None will do: say what is wrong with the newest.
        (None, Some(newest)) => Err(parse_release(newest, suffix).err().unwrap_or_default()),
        (None, None) => Err("no release has been published yet".into()),
    }
}

fn parse_release(json: &Value, suffix: &str) -> Result<(Release, String, Option<String>), String> {
    let assets: Vec<(&str, &str)> = json["assets"].as_array().map(|a| a.iter().filter_map(|x| Some((x["name"].as_str()?, x["browser_download_url"].as_str()?))).collect()).unwrap_or_default();
    let url = |name: &str| assets.iter().find(|(n, _)| *n == name).map(|(_, u)| u.to_string());
    let (archive_name, archive_url) = assets.iter().find(|(n, _)| n.ends_with(suffix)).map(|(n, u)| (n.to_string(), u.to_string())).ok_or("this release has no download for this computer")?;
    let sums_url = url("SHA256SUMS.txt").ok_or("this release has no checksum list")?;
    let build_url = url("build.json").ok_or("this release was published before Farscape could update from releases")?;
    let tag = json["tag_name"].as_str().unwrap_or("").to_string();
    Ok((Release { tag, archive_name, archive_url, sums_url, prerelease: json["prerelease"] == true }, build_url, url("CHANGELOG.md")))
}

fn curl() -> Command {
    let mut c = Command::new("curl");
    c.args(["--fail", "--silent", "--show-error", "--location", "--proto", "=https", "--tlsv1.2", "--max-time", "300", "--retry", "2",
        "--user-agent", "Farscape-updater", "--header", "Accept: application/vnd.github+json"]);
    c
}

fn curl_error(output: &std::process::Output) -> String {
    let detail = String::from_utf8_lossy(&output.stderr);
    let detail = detail.trim().trim_start_matches("curl: ");
    if detail.is_empty() { "the download failed".into() } else { format!("the download failed ({})", detail.chars().take(200).collect::<String>()) }
}

fn curl_text(url: &str) -> Result<String, String> {
    let output = curl().arg(url).output().map_err(|_| "curl is needed to download updates".to_string())?;
    if !output.status.success() { return Err(curl_error(&output)); }
    String::from_utf8(output.stdout).map_err(|_| "the download isn’t text".into())
}

fn curl_to_file(url: &str, path: &Path) -> Result<(), String> {
    let output = curl().arg("--output").arg(path).arg(url).output().map_err(|_| "curl is needed to download updates".to_string())?;
    if output.status.success() { Ok(()) } else { Err(curl_error(&output)) }
}

/// The SHA-256 listed for `name` in a `sha256sum` style list.
fn expected_sha256(sums: &str, name: &str) -> Option<String> {
    sums.lines().find_map(|line| {
        let (hash, file) = line.trim().split_once(char::is_whitespace)?;
        let file = file.trim_start().trim_start_matches('*');
        (file == name && hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit())).then(|| hash.to_ascii_lowercase())
    })
}

fn find_file(dir: &Path, name: &str, depth: u32) -> Option<PathBuf> {
    let entries: Vec<_> = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).collect();
    entries.iter().find(|p| p.is_file() && p.file_name().is_some_and(|n| n == name)).cloned()
        .or_else(|| if depth == 0 { None } else { entries.iter().filter(|p| p.is_dir()).find_map(|p| find_file(p, name, depth - 1)) })
}

/// Puts `new` where `exe` is, keeping the old program as `<name>.previous`. The running program keeps working
/// until it restarts: Unix replaces the name, and Windows lets a running program be renamed out of the way.
fn replace_program(exe: &Path, new: &Path) -> std::io::Result<()> {
    let mut previous = exe.as_os_str().to_owned(); previous.push(".previous");
    let previous = PathBuf::from(previous);
    #[cfg(unix)] {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(new, std::fs::Permissions::from_mode(0o755))?;
        std::fs::copy(exe, &previous)?;
        std::fs::rename(new, exe)
    }
    #[cfg(not(unix))] {
        let _ = std::fs::remove_file(&previous);
        std::fs::rename(exe, &previous)?;
        std::fs::rename(new, exe).inspect_err(|_| { let _ = std::fs::rename(&previous, exe); })
    }
}

/// Starts the new program in place of this one. Under systemd (Linux) or launchd (macOS) the service restarts it
/// once this one stops; otherwise (Windows, or started by hand) this one starts it, then stops.
fn restart(exe: &Path) -> ! {
    let supervised = std::env::var_os("INVOCATION_ID").is_some() || (cfg!(target_os = "macos") && parent_is_launchd());
    if !supervised {
        let mut command = Command::new(exe);
        command.args(std::env::args_os().skip(1)).env("FARSCAPE_RESTART_WAIT", "1");
        #[cfg(windows)] {
            use std::os::windows::process::CommandExt;
            // Detached, and out of the Task Scheduler's job if it allows that, so ending this process leaves it running.
            const DETACHED_PROCESS: u32 = 0x8; const CREATE_NEW_PROCESS_GROUP: u32 = 0x200; const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
            if command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB).spawn().is_err() {
                let _ = command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP).spawn();
            }
        }
        #[cfg(not(windows))] { let _ = command.spawn(); }
        std::process::exit(0);
    }
    // A failure exit, which systemd's Restart=on-failure and launchd's KeepAlive both answer by starting it again.
    std::process::exit(75)
}

#[cfg(unix)]
fn parent_is_launchd() -> bool { std::os::unix::process::parent_id() == 1 }
#[cfg(not(unix))]
fn parent_is_launchd() -> bool { false }

/// The changelog's `## ` sections as (heading, its `- ` lines).
fn changelog_sections(text: &str) -> Vec<(String, Vec<String>)> {
    let mut sections: Vec<(String, Vec<String>)> = Vec::new();
    for line in text.lines() {
        if let Some(heading) = line.strip_prefix("## ") { sections.push((heading.trim().to_string(), Vec::new())); }
        else if let (Some(item), Some(last)) = (line.strip_prefix("- "), sections.last_mut()) {
            if !item.trim().is_empty() { last.1.push(item.trim().to_string()); }
        }
    }
    sections
}

/// The changelog lines in `newer` that `known` does not have, newest first, as [{title, items}].
fn changes_since(newer: &str, known: &str) -> Vec<Value> {
    let known: std::collections::HashSet<String> = changelog_sections(known).into_iter().flat_map(|(_, items)| items).collect();
    let mut count = 0;
    changelog_sections(newer).into_iter().filter_map(|(title, items)| {
        let fresh: Vec<String> = items.into_iter().filter(|i| !known.contains(i)).take(MAX_CHANGES - count).collect();
        count += fresh.len();
        (!fresh.is_empty()).then(|| json!({"title":title,"items":fresh}))
    }).collect()
}

/// SHA-256 (FIPS 180-4), for checking downloads without another dependency.
pub fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
        0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
        0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    let mut message = data.to_vec();
    message.push(0x80);
    while message.len() % 64 != 56 { message.push(0); }
    message.extend_from_slice(&((data.len() as u64) * 8).to_be_bytes());
    for block in message.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, word) in block.chunks_exact(4).enumerate() { w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]); }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ (!e & g);
            let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g; g = f; f = e; e = d.wrapping_add(t1); d = c; c = b; b = a; a = t1.wrapping_add(t2);
        }
        for (x, y) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) { *x = x.wrapping_add(y); }
    }
    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() { out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes()); }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build(c: char, time: u64, version: &str) -> Build { Build { commit: c.to_string().repeat(40), version: version.into(), time } }
    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("farscape-updater-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir); std::fs::create_dir_all(&dir).unwrap(); dir
    }

    #[test]
    fn sha256_matches_the_standard_vectors() {
        assert_eq!(crate::util::hex(&sha256(b"")), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(crate::util::hex(&sha256(b"abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(crate::util::hex(&sha256(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
        assert_eq!(crate::util::hex(&sha256(&vec![b'a'; 1_000_000])), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
    }

    #[test]
    fn checksum_lists_are_read_as_sha256sum_writes_them() {
        let h = "A".repeat(64);
        let sums = format!("{}  other.zip\n{h} *farscape-linux-x86_64.tar.gz\n", "b".repeat(64));
        assert_eq!(expected_sha256(&sums, "farscape-linux-x86_64.tar.gz"), Some("a".repeat(64)));
        assert_eq!(expected_sha256(&sums, "missing.tar.gz"), None);
        assert_eq!(expected_sha256("short  x.tar.gz", "x.tar.gz"), None);
    }

    #[test]
    fn a_build_is_an_update_only_when_it_is_a_later_commit() {
        let running = build('a', 100, "v0.9.5");
        assert!(build('b', 200, "v0.9.6").newer_than(&running));
        assert!(!build('a', 200, "v0.9.5").newer_than(&running), "same commit");
        assert!(!build('b', 50, "v0.9.5").newer_than(&running), "an older stable release is not offered");
        assert!(build('b', 50, "v0.9.5").newer_than(&build('a', 0, "source build")), "unknown age: any other commit");
    }

    #[test]
    fn builds_are_named_by_tag_or_by_commit_and_date() {
        assert_eq!(build('a', 1_700_000_000, "v0.9.6").display(), "v0.9.6");
        assert!(build('a', 1_700_000_000, "source build").display().starts_with("source build · aaaaaaa (2023-11-1"));
        assert_eq!(build('a', 0, "source build").display(), "source build · aaaaaaa");
        assert_eq!(Build::from_json(&json!({"commit":"x","version":"v1"})), None, "a commit must be 40 hex digits");
    }

    #[test]
    fn releases_give_this_platforms_archive_checksums_and_build() {
        let release = json!({"assets":[
            {"name":"farscape-v0.9.6-linux-x86_64.tar.gz","browser_download_url":"https://x/l"},
            {"name":"farscape-v0.9.6-windows-x86_64.zip","browser_download_url":"https://x/w"},
            {"name":"SHA256SUMS.txt","browser_download_url":"https://x/s"},
            {"name":"build.json","browser_download_url":"https://x/b"},
            {"name":"CHANGELOG.md","browser_download_url":"https://x/c"}]});
        let (r, build, log) = parse_release(&release, "-windows-x86_64.zip").unwrap();
        assert_eq!((r.archive_name.as_str(), r.archive_url.as_str(), r.sums_url.as_str()), ("farscape-v0.9.6-windows-x86_64.zip", "https://x/w", "https://x/s"));
        assert_eq!((build.as_str(), log.as_deref()), ("https://x/b", Some("https://x/c")));
        assert!(parse_release(&release, "-macos-aarch64.tar.gz").is_err(), "no archive for this platform");
        let old = json!({"assets":[{"name":"meshcore-rust-client-v0.9.5-linux-x86_64.tar.gz","browser_download_url":"https://x/l"},{"name":"SHA256SUMS.txt","browser_download_url":"https://x/s"}]});
        assert!(parse_release(&old, "-linux-x86_64.tar.gz").unwrap_err().contains("before Farscape could update"));
    }

    #[test]
    fn pre_releases_are_offered_only_when_asked_for() {
        let asset = |name: &str| json!({"name":name,"browser_download_url":format!("https://x/{name}")});
        let release = |tag: &str, pre: bool, published: &str, platform: bool| {
            let mut assets = vec![asset("SHA256SUMS.txt"), asset("build.json")];
            if platform { assets.push(asset(&format!("farscape-{tag}-linux-x86_64.tar.gz"))); }
            json!({"tag_name":tag,"prerelease":pre,"draft":false,"published_at":published,"assets":assets})
        };
        let suffix = "-linux-x86_64.tar.gz";
        let tag = |r: Result<&Value, String>| r.map(|r| r["tag_name"].as_str().unwrap().to_string());
        let list = json!([release("v1.1-rc1", true, "2026-12-10T00:00:00Z", true), release("v1.0", false, "2026-12-01T00:00:00Z", true)]);
        assert_eq!(tag(newest_release(&list, suffix)), Ok("v1.1-rc1".into()));
        assert!(parse_release(newest_release(&list, suffix).unwrap(), suffix).unwrap().0.prerelease);
        // A release made after the pre-release wins, wherever GitHub lists it.
        let list = json!([release("v1.1-rc1", true, "2026-12-10T00:00:00Z", true), release("v1.1", false, "2026-12-11T00:00:00Z", true)]);
        assert_eq!(tag(newest_release(&list, suffix)), Ok("v1.1".into()));
        // Drafts and releases with nothing for this computer are passed over.
        let mut draft = release("v1.2", false, "2026-12-12T00:00:00Z", true); draft["draft"] = json!(true);
        let list = json!([draft, release("v1.2-rc1", true, "2026-12-11T00:00:00Z", false), release("v1.0", false, "2026-12-01T00:00:00Z", true)]);
        assert_eq!(tag(newest_release(&list, suffix)), Ok("v1.0".into()));
        assert!(newest_release(&json!([release("v1.2-rc1", true, "2026-12-11T00:00:00Z", false)]), suffix).unwrap_err().contains("no download for this computer"));
        assert_eq!(newest_release(&json!([]), suffix).unwrap_err(), "no release has been published yet");
        // The build of main is read on its own: replaced in place, it keeps the date it was first published.
        let list = json!([release("latest-main", true, "2026-12-12T00:00:00Z", true), release("v1.0", false, "2026-12-01T00:00:00Z", true)]);
        assert_eq!(tag(newest_release(&list, suffix)), Ok("v1.0".into()));
        assert_eq!(newest_release(&json!([release("latest-main", true, "2026-12-12T00:00:00Z", true)]), suffix).unwrap_err(), "no release has been published yet");
    }

    #[test]
    fn the_build_of_main_is_offered_when_it_is_of_a_later_commit() {
        let release = build('a', 100, "v1.0");
        assert!(prefer_main(&release, &build('b', 200, "main")), "main has moved on since the release");
        assert!(!prefer_main(&release, &build('a', 100, "main")), "the same commit is offered as the release, by its tag");
        assert!(!prefer_main(&release, &build('b', 50, "main")), "a release made after the last build of main");
        let main = json!({"tag_name":"latest-main","prerelease":true,"assets":[
            {"name":"farscape-main-linux-x86_64.tar.gz","browser_download_url":"https://x/l"},
            {"name":"SHA256SUMS.txt","browser_download_url":"https://x/s"},{"name":"build.json","browser_download_url":"https://x/b"}]});
        let (release, _, _) = parse_release(&main, "-linux-x86_64.tar.gz").unwrap();
        assert_eq!((release.tag.as_str(), release.prerelease, release.archive_name.as_str()), (MAIN_BUILD_TAG, true, "farscape-main-linux-x86_64.tar.gz"));
        assert!(build('b', 1_700_000_000, "main").display().starts_with("main · bbbbbbb ("), "named as main, by commit and date");
    }

    #[test]
    fn the_pre_release_choice_is_kept_and_sets_aside_the_last_check() {
        let dir = temp("prerelease");
        let file = dir.join("update.json");
        let running = build('a', 100, "v0.9.5");
        let updater = Updater::with(file.clone(), None, None, &running);
        assert_eq!(updater.status_for(&running)["prerelease"], false, "releases only, to begin with");
        updater.finish("ready", "Farscape is up to date.".into(), |i| { i.latest = Some(running.clone()); i.changes = vec![json!({"title":"t","items":["kept"]})]; });
        updater.set_prerelease(true).unwrap();
        let status = updater.status_for(&running);
        assert_eq!((status["prerelease"].clone(), status["state"].clone(), status["latest"].clone()), (json!(true), json!("idle"), Value::Null));
        assert_eq!(status["changes"][0]["items"][0], "kept", "what the last update brought stays");
        assert_eq!(Updater::with(file.clone(), None, None, &running).status_for(&running)["prerelease"], true, "kept between runs");
        updater.inner.lock().unwrap().busy = true;
        assert!(updater.set_prerelease(false).is_err(), "not while checking or installing");
        let unsupported = Updater::with(file, None, Some("not installed".into()), &running);
        assert!(unsupported.set_prerelease(false).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn changes_are_the_lines_this_build_has_not_seen() {
        let known = "# Changelog\n\n## 2026-12-05 · 0.9\n\n- First.\n";
        let newer = "# Changelog\n\n## 2026-12-07\n\n- Newest.\n\n## 2026-12-05 · 0.9\n\n- First.\n- Late addition.\n";
        assert_eq!(changes_since(newer, known), vec![json!({"title":"2026-12-07","items":["Newest."]}), json!({"title":"2026-12-05 · 0.9","items":["Late addition."]})]);
        assert!(changes_since(known, known).is_empty());
        assert!(!changelog_sections(CHANGELOG).is_empty(), "the real changelog parses");
    }

    #[test]
    fn only_the_installed_copy_updates_itself() {
        let dir = temp("paths");
        let exe = dir.join("meshcore-web"); std::fs::write(&exe, "x").unwrap();
        let other = dir.join("elsewhere"); std::fs::write(&other, "x").unwrap();
        assert_eq!(unsupported_reason(Some("-linux-x86_64.tar.gz"), Some(&exe), Some(&exe)), None);
        assert!(unsupported_reason(Some("-linux-x86_64.tar.gz"), Some(&other), Some(&exe)).unwrap().contains("installer"));
        assert!(unsupported_reason(Some("-linux-x86_64.tar.gz"), Some(&exe), None).is_some());
        assert!(unsupported_reason(None, Some(&exe), Some(&exe)).unwrap().contains("kind of computer"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn status_survives_a_restart_and_says_how_the_update_went() {
        let dir = temp("status");
        let file = dir.join("update.json");
        let running = build('a', 100, "v0.9.5");
        let updater = Updater::with(file.clone(), None, None, &running);
        assert_eq!(updater.status_for(&running)["state"], "idle");
        updater.finish("ready", "Update available: x.".into(), |i| { i.latest = Some(build('b', 200, "v0.9.6")); i.changes = vec![json!({"title":"t","items":["new"]})]; i.changes_from = running.commit.clone(); });
        let status = updater.status_for(&running);
        assert_eq!((status["available"].clone(), status["changesFrom"].clone()), (json!(true), json!(running.commit)));
        assert_eq!(Updater::with(file.clone(), None, None, &running).status_for(&running)["changes"], json!([{"title":"t","items":["new"]}]), "kept between runs");
        // Restarting into the new build reports it, keeping what the update brought.
        updater.finish("restarting", "Restarting…".into(), |_| {});
        let after = build('b', 200, "v0.9.6");
        let status = Updater::with(file.clone(), None, None, &after).status_for(&after);
        assert_eq!(status["state"], "ready"); assert!(status["message"].as_str().unwrap().starts_with("Farscape was updated to v0.9.6"));
        assert_eq!(status["available"], false); assert_eq!(status["changes"][0]["items"][0], "new");
        // Coming back as the old build means it didn't take.
        updater.finish("restarting", "Restarting…".into(), |_| {});
        assert_eq!(Updater::with(file, None, None, &running).status_for(&running)["state"], "error");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_unsupported_copy_never_offers_an_update() {
        let dir = temp("unsupported");
        let running = build('a', 100, "v0.9.5");
        let updater = Arc::new(Updater::with(dir.join("update.json"), None, Some("not installed".into()), &running));
        updater.finish("ready", "".into(), |i| i.latest = Some(build('b', 200, "v0.9.6")));
        let status = updater.status_for(&running);
        assert_eq!((status["state"].clone(), status["message"].clone(), status["available"].clone()), (json!("unsupported"), json!("not installed"), json!(false)));
        assert!(updater.check().is_err() && updater.install().is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_copy_from_a_git_clone_shows_what_its_worker_found() {
        let dir = temp("source");
        let source = SourceInstall { config: dir.clone(), worker: dir.join("update-worker.py") };
        let (old, new) = ("a".repeat(40), "b".repeat(40));
        std::fs::write(dir.join("installed-commit"), format!("{old}\n")).unwrap();
        let running = build('a', 100, "source build");
        let idle = source.status(&running, 0, true, || false);
        assert_eq!((idle["state"].clone(), idle["available"].clone(), idle["from"].clone()), (json!("idle"), json!(false), json!("git")));
        let write = |status: Value| std::fs::write(dir.join("update-status.json"), status.to_string()).unwrap();
        write(json!({"state":"ready","message":"Update available","latest":new,"changes":[{"title":"2026-12-11","items":["New"]}],"changesFrom":old}));
        let ready = source.status(&running, 3, true, || false);
        assert_eq!((ready["available"].clone(), ready["latest"].clone(), ready["latestCommit"].clone(), ready["run"].clone()), (json!(true), json!("main · bbbbbbb"), json!(new), json!(3)));
        assert_eq!((ready["installedCommit"].clone(), ready["changesFrom"].clone(), ready["changes"][0]["items"][0].clone()), (json!(old), json!(old), json!("New")));
        write(json!({"state":"installing","message":"Building and restarting the service","latest":new}));
        let busy = source.status(&running, 0, true, || true);
        assert_eq!((busy["state"].clone(), busy["busy"].clone(), busy["available"].clone()), (json!("installing"), json!(true), json!(false)));
        let stopped = source.status(&running, 0, true, || false);
        assert_eq!((stopped["state"].clone(), stopped["busy"].clone()), (json!("error"), json!(false)), "the worker stopped without saying how it went");
        std::fs::write(dir.join("installed-commit"), format!("{new}\n")).unwrap();
        write(json!({"state":"ready","message":"Update installed successfully","latest":new}));
        assert_eq!(source.status(&running, 0, true, || false)["available"], json!(false), "installed now");
        // What the worker found for main isn't shown when following releases, and the other way round.
        std::fs::write(dir.join("installed-commit"), format!("{old}\n")).unwrap();
        let other = source.status(&running, 0, false, || false);
        assert_eq!((other["state"].clone(), other["latest"].clone(), other["available"].clone(), other["prerelease"].clone()), (json!("idle"), Value::Null, json!(false), json!(false)));
        write(json!({"state":"ready","message":"Update available: v1.0.","latest":new,"channel":"release","name":"v1.0","available":true}));
        let release = source.status(&running, 0, false, || false);
        assert_eq!((release["latest"].clone(), release["available"].clone()), (json!("v1.0"), json!(true)), "a release is named by its tag");
        assert_eq!(source.status(&running, 0, true, || false)["state"], json!("idle"));
        // A release older than this copy is not an update.
        write(json!({"state":"ready","message":"This copy is newer than the latest release (v0.9).","latest":new,"channel":"release","name":"v0.9","available":false}));
        assert_eq!(source.status(&running, 0, false, || false)["available"], json!(false));
        // A check under way shows whichever it is for.
        write(json!({"state":"checking","message":"Checking EastMesh main","channel":"main"}));
        assert_eq!(source.status(&running, 0, false, || true)["busy"], json!(true));
        // Just started, the worker has yet to write anything: the last result isn't shown as this run's.
        write(json!({"state":"ready","message":"Farscape is up to date.","latest":old,"channel":"release","available":false}));
        std::thread::sleep(Duration::from_millis(50));
        let mut updater = Updater::with(dir.join("update.json"), None, None, &running);
        updater.source = Some(SourceInstall { config: dir.clone(), worker: dir.join("update-worker.py") });
        updater.inner.lock().unwrap().started = Some((SystemTime::now(), "checking"));
        let starting = updater.source_status(updater.source.as_ref().unwrap(), &running, || true);
        assert_eq!((starting["state"].clone(), starting["busy"].clone(), starting["message"].clone()), (json!("checking"), json!(true), json!("Checking for updates…")));
        std::thread::sleep(Duration::from_millis(50));
        write(json!({"state":"ready","message":"Farscape is up to date.","latest":old,"channel":"release","available":false}));
        assert_eq!(updater.source_status(updater.source.as_ref().unwrap(), &running, || false)["message"], json!("Farscape is up to date."), "then what it wrote");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_copy_is_from_a_git_clone_only_with_its_records_and_at_the_installed_place() {
        assert!(SourceInstall::find(None).is_none());
        let dir = temp("not-installed");
        let exe = dir.join("farscape");
        std::fs::write(&exe, "").unwrap();
        assert!(SourceInstall::find(Some(&exe)).is_none(), "a build run from elsewhere is left alone");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn replacing_keeps_the_old_program() {
        let dir = temp("replace");
        let exe = dir.join("meshcore-web"); std::fs::write(&exe, "old").unwrap();
        let new = dir.join("new"); std::fs::write(&new, "new").unwrap();
        replace_program(&exe, &new).unwrap();
        assert_eq!(std::fs::read_to_string(&exe).unwrap(), "new");
        assert_eq!(std::fs::read_to_string(dir.join("meshcore-web.previous")).unwrap(), "old");
        assert!(!new.exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_program_is_found_inside_the_unpacked_folder() {
        let dir = temp("find");
        std::fs::create_dir_all(dir.join("farscape-v0.9.6-linux-x86_64")).unwrap();
        std::fs::write(dir.join("farscape-v0.9.6-linux-x86_64").join(exe_name()), "x").unwrap();
        assert_eq!(find_file(&dir, exe_name(), 3), Some(dir.join("farscape-v0.9.6-linux-x86_64").join(exe_name())));
        assert_eq!(find_file(&dir, "missing", 3), None);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
