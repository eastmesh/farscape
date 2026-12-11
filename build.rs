//! Records what this build is (see `build_identity`), keeps the program's old name working for older updaters on
//! Linux (see `legacy_program_name`), and embeds the icon and version information into the Windows executable
//! using the Windows SDK resource compiler (rc.exe), only warning if rc.exe cannot be found.

use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=packaging/icons/meshcore.ico");
    println!("cargo:rerun-if-changed=build.rs");
    build_identity();
    legacy_program_name();
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") || env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc") {
        return;
    }
    let Some(rc) = find_rc() else {
        println!("cargo:warning=rc.exe not found; the executable will have no icon");
        return;
    };
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let ico = Path::new(&env::var("CARGO_MANIFEST_DIR").unwrap()).join("packaging/icons/meshcore.ico");
    let ver = env::var("CARGO_PKG_VERSION").unwrap();
    let mut v: Vec<u32> = ver.split(['.', '-']).filter_map(|p| p.parse().ok()).collect();
    v.resize(4, 0);
    let commas = format!("{},{},{},{}", v[0], v[1], v[2], v[3]);
    let script = format!(
        r#"1 ICON "{ico}"
1 VERSIONINFO
FILEVERSION {commas}
PRODUCTVERSION {commas}
FILEOS 0x40004
FILETYPE 0x1
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "080904b0"
    BEGIN
      VALUE "CompanyName", "Simon Blandford"
      VALUE "FileDescription", "EastMesh MeshCore Web Client"
      VALUE "FileVersion", "{ver}"
      VALUE "InternalName", "farscape"
      VALUE "LegalCopyright", "Copyright (C) Simon Blandford. GNU GPL v3."
      VALUE "OriginalFilename", "farscape.exe"
      VALUE "ProductName", "EastMesh MeshCore Web Client"
      VALUE "ProductVersion", "{ver}"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x0809, 1200
  END
END
"#,
        ico = ico.display().to_string().replace('\\', "\\\\"),
    );
    let rc_file = out.join("meshcore.rc");
    let res_file = out.join("meshcore.res");
    std::fs::write(&rc_file, script).unwrap();
    let ok = Command::new(&rc).arg("/nologo").arg("/fo").arg(&res_file).arg(&rc_file).status().map(|s| s.success()).unwrap_or(false);
    if ok {
        // link.exe accepts compiled .res files as ordinary inputs.
        println!("cargo:rustc-link-arg-bins={}", res_file.display());
    } else {
        println!("cargo:warning=rc.exe failed; the executable will have no icon");
    }
}

/// rc.exe from $RC, PATH, or the newest installed Windows 10/11 SDK.
fn find_rc() -> Option<PathBuf> {
    if let Ok(p) = env::var("RC") {
        return Some(p.into());
    }
    if Command::new("rc.exe").arg("/?").output().is_ok() {
        return Some("rc.exe".into());
    }
    let arch = if env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("aarch64") { "arm64" } else { "x64" };
    let base = PathBuf::from(env::var("ProgramFiles(x86)").unwrap_or_else(|_| r"C:\Program Files (x86)".into())).join(r"Windows Kits\10\bin");
    let mut vers: Vec<PathBuf> = std::fs::read_dir(&base).ok()?.flatten().map(|e| e.path()).filter(|p| p.join(arch).join("rc.exe").exists()).collect();
    vers.sort();
    vers.pop().map(|p| p.join(arch).join("rc.exe"))
}

/// What this build is, for the updater: the commit it was built from, when that commit was made (seconds since
/// 1970) and a version to show. GitHub's release builds set FARSCAPE_VERSION to the tag; a build from a checkout
/// asks git for the commit, and one without git says so.
fn build_identity() {
    for name in ["FARSCAPE_VERSION", "GITHUB_SHA"] {
        println!("cargo:rerun-if-env-changed={name}");
    }
    println!("cargo:rerun-if-changed=.git/HEAD");
    println!("cargo:rerun-if-changed=.git/refs/heads");
    let git = |args: &[&str]| {
        Command::new("git").args(args).output().ok().filter(|o| o.status.success())
            .and_then(|o| String::from_utf8(o.stdout).ok()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    };
    let commit = env::var("GITHUB_SHA").ok().filter(|s| !s.is_empty()).or_else(|| git(&["rev-parse", "HEAD"])).unwrap_or_else(|| "unknown".into());
    let time = git(&["show", "-s", "--format=%ct", &commit]).unwrap_or_else(|| "0".into());
    let version = env::var("FARSCAPE_VERSION").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "source build".into());
    println!("cargo:rustc-env=FARSCAPE_COMMIT={commit}");
    println!("cargo:rustc-env=FARSCAPE_COMMIT_TIME={time}");
    println!("cargo:rustc-env=FARSCAPE_VERSION={version}");
}

/// Before the program was renamed farscape, scripts/update.sh installed `target/release/meshcore-rust-client`. A copy
/// installed from a git clone before then still updates with that script: Settings → Updates pulls this version,
/// builds it, then installs the program by its old name. Point the old name at the new program, so that update
/// installs this build instead of failing, or of installing the old program left over from an earlier build.
/// Only Linux release builds are affected; this can go once no install from before the rename is left.
fn legacy_program_name() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("linux") || env::var("PROFILE").as_deref() != Ok("release") {
        return;
    }
    // OUT_DIR is <target>/release/build/<package>-<hash>/out.
    let Some(dir) = env::var_os("OUT_DIR").map(PathBuf::from).and_then(|out| out.ancestors().nth(3).map(Path::to_path_buf)) else { return };
    if dir.file_name().and_then(|n| n.to_str()) != Some("release") {
        return;
    }
    let legacy = dir.join("meshcore-rust-client");
    if std::fs::read_link(&legacy).is_ok_and(|target| target == Path::new("farscape")) {
        return;
    }
    let _ = std::fs::remove_file(&legacy);
    #[cfg(unix)]
    if let Err(e) = std::os::unix::fs::symlink("farscape", &legacy) {
        println!("cargo:warning=couldn't point meshcore-rust-client at farscape for older updaters: {e}");
    }
}
