//! EastMesh MeshCore web client and companion-radio service.

// `n.is_multiple_of(m)` needs Rust 1.87; `n % m != 0` keeps older toolchains building.
#![allow(clippy::manual_is_multiple_of)]

mod app;
mod eink;
mod kindle;
mod lite;
mod mixer_store;
mod radio;
mod repeater;
mod store;
mod themes;
mod updater;
mod util;
mod web;

/// User-visible application name. "MeshCore" is used only to say what the app works with.
pub const APP_NAME: &str = "Farscape";
/// Shown wherever the app is presented, so it is never mistaken for the official app.
pub const DISCLAIMER: &str = "Independent open-source software, compatible with MeshCore radios. \
Not affiliated with or endorsed by the MeshCore project.";
pub const SOURCE_URL: &str = "https://github.com/eastmesh/farscape";

/// `--scan`: list serial ports and MeshCore BLE radios on the console (diagnostics).
fn scan_cli() {
    println!("Serial ports:");
    for (p, d) in radio::transport::serial::list_ports() {
        println!("  {p}  {d}");
    }
    println!("Scanning for MeshCore BLE radios for 10 s…");
    let s = radio::transport::Scanner::start();
    std::thread::sleep(std::time::Duration::from_secs(10));
    if let Some(e) = s.error() {
        println!("  error: {e}");
    }
    for f in s.found() {
        println!("  {}  {}  rssi={:?} paired={}", f.name, f.id, f.rssi, f.paired);
    }
    drop(s);
    std::thread::sleep(std::time::Duration::from_millis(800));
}

/// A session for `--probe`, with what the radio said and nobody has looked at yet.
struct Probe {
    session: radio::session::Session<()>,
    pending: std::collections::VecDeque<radio::session::Event<()>>,
}

impl Probe {
    /// The next thing that happens, waiting up to `wait` for it.
    fn event(&mut self, wait: std::time::Duration) -> Option<radio::session::Event<()>> {
        let deadline = std::time::Instant::now() + wait;
        loop {
            if let Some(event) = self.pending.pop_front() {
                return Some(event);
            }
            if std::time::Instant::now() >= deadline {
                return None;
            }
            self.pending.extend(self.session.poll());
            if self.pending.is_empty() {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        }
    }

    /// Ask the radio one thing and wait for the answer, showing anything else it says meanwhile.
    fn ask(&mut self, request: radio::Request) -> Option<radio::session::Event<()>> {
        use radio::session::Event;
        use radio::Push;
        self.session.enqueue(request, ());
        let (request, ()) = self.session.next(|_, _| true)?;
        self.session.send(request, ());
        while let Some(event) = self.event(std::time::Duration::from_secs(20)) {
            match event {
                Event::Answer { .. } | Event::Contacts(_) | Event::Telemetry { .. } => return Some(event),
                Event::NoAnswer { .. } => {
                    println!("  no answer");
                    return None;
                }
                Event::Down { error, .. } => {
                    println!("[link] closed: {error:?}");
                    return None;
                }
                Event::Push(Push::Heard { .. } | Push::MessagesWaiting | Push::Advert(_) | Push::NewNode(_)) => {}
                other => println!("  (other) {other:?}"),
            }
        }
        None
    }

    fn reply(&mut self, request: radio::Request) -> Option<radio::Reply> {
        match self.ask(request)? {
            radio::session::Event::Answer { reply, .. } => Some(reply),
            _ => None,
        }
    }
}

/// `--probe <serial port | tcp:IP:port | BLE id>`: connect and run read-only queries (no message fetch, no settings
/// changes), printing what the radio reports. For diagnostics.
fn probe_cli(arg: &str, pin: u32) {
    use radio::packet::{decrypt_channel_post, payload, Packet};
    use radio::session::{Event, Session};
    use radio::transport::Target;
    use radio::{Push, Reply, Request};
    use std::time::{Duration, Instant};
    let target = if let Some(addr) = arg.strip_prefix("tcp:") {
        match addr.parse() {
            Ok(addr) => Target::Tcp(addr),
            Err(_) => {
                eprintln!("Use tcp:<IP>:<port>");
                return;
            }
        }
    } else if arg.starts_with("/org/bluez") || arg.len() == 17 && arg.contains(':') || arg.starts_with('{') {
        Target::Ble { id: arg.into(), name: arg.into(), pin }
    } else {
        Target::Serial(arg.into())
    };
    let mut probe = Probe { session: Session::new(std::sync::Arc::new(|| {})), pending: Default::default() };
    probe.session.open(target);
    // Wait for the link to come up.
    let t = Instant::now();
    loop {
        match probe.event(Duration::from_secs(60).saturating_sub(t.elapsed())) {
            Some(Event::Up) => break,
            Some(Event::Status(s)) => println!("[link] {s} ({:.1}s)", t.elapsed().as_secs_f32()),
            Some(Event::Down { error, .. }) => return println!("[link] closed: {error:?}"),
            Some(_) => {}
            None => return println!("timed out connecting"),
        }
    }
    println!("connected in {:.1}s", t.elapsed().as_secs_f32());
    if let Some(Reply::DeviceInfo(d)) = probe.reply(Request::DeviceQuery) {
        println!("DEVICE: {d:?}");
        if let Some(Reply::SelfInfo(s)) = probe.reply(Request::AppStart) {
            println!("SELF: name={} key={} freq={} kHz bw={} Hz sf={} cr={} tx={} dBm", s.name, util::hex(&s.pubkey[..8]), s.freq_khz, s.bw_hz, s.sf, s.cr, s.tx_power);
        }
        for (label, request) in [
            ("AUTO-ADD", Request::GetAutoAdd),
            ("TUNING", Request::GetTuning),
            ("REGION", Request::GetFloodScope),
            ("SENSORS", Request::GetCustomVars),
            ("REPEAT FREQS", Request::GetRepeatFrequencies),
            ("CLOCK", Request::GetDeviceTime),
        ] {
            println!("{label}: {:?}", probe.reply(request));
        }
        println!("BATT: {:?}", probe.reply(Request::GetBattery));
        let mut channels = Vec::new();
        for i in 0..d.max_channels {
            if let Some(Reply::Channel { index, name, secret }) = probe.reply(Request::GetChannel(i)) {
                if !name.is_empty() {
                    println!("CHANNEL {index}: {name}");
                    channels.push((name, secret));
                }
            }
        }
        if let Some(Event::Contacts(list)) = probe.ask(Request::GetContacts) {
            for c in list.contacts.iter().take(8) {
                println!("CONTACT: {:<24} {:<12} {}", c.name, radio::kind::name(c.kind), c.path.describe());
            }
            println!("{} contacts{}", list.contacts.len(), if list.complete() { "" } else { " (some lost on the way)" });
        }
        // Listen to overheard traffic and check channel packets decrypt (counts only, no content).
        let secs = std::env::var("MC_PROBE_LISTEN").ok().and_then(|v| v.parse().ok()).unwrap_or(0u64);
        if secs > 0 {
            println!("Listening for {secs} s…");
            let (mut total, mut posts, mut ok) = (0, 0, 0);
            let mut per: std::collections::BTreeMap<String, u32> = Default::default();
            let t = Instant::now();
            while t.elapsed() < Duration::from_secs(secs) {
                if let Some(Event::Push(Push::Heard { packet, .. })) = probe.event(Duration::from_millis(500)) {
                    total += 1;
                    if let Some(p) = Packet::parse(&packet).filter(|p| p.payload_type == payload::GROUP_TEXT) {
                        posts += 1;
                        if let Some((name, _)) = channels.iter().find(|(_, s)| decrypt_channel_post(p.payload, s).is_some()) {
                            ok += 1;
                            *per.entry(name.clone()).or_default() += 1;
                        }
                    }
                }
            }
            println!("Heard {total} packets: {posts} channel posts, {ok} decrypted with your channel keys {per:?}");
        }
    }
    drop(probe);
    std::thread::sleep(Duration::from_secs(2));
}

fn web_bind(args: &[String], env: Option<&str>) -> Result<std::net::SocketAddr, String> {
    let explicit=args.iter().position(|a|a=="--web" || a=="--bind").and_then(|i|args.get(i+1)).map(String::as_str);
    explicit.or(env).unwrap_or("0.0.0.0:8876").parse().map_err(|_|"Web bind must be an IPv4 IP:port, e.g. 0.0.0.0:8876".into())
}

fn trusted_proxy(args: &[String], env: Option<&str>) -> Result<Option<std::net::IpAddr>, String> {
    let value = match args.iter().position(|a| a == "--trusted-proxy") {
        Some(i) => Some(args.get(i + 1).ok_or("--trusted-proxy needs an IP address")?.as_str()),
        None => env,
    };
    value.map(|s| {
        s.parse::<std::net::IpAddr>().ok().filter(|ip| !ip.is_unspecified())
            .ok_or_else(|| "Set --trusted-proxy or MESHCORE_TRUSTED_PROXY to the proxy's exact IP address".to_string())
    }).transpose()
}

/// Where the certificate and key for HTTPS come from: `--tls-cert`/`--tls-key`, else MESHCORE_TLS_CERT/MESHCORE_TLS_KEY,
/// else `cert.pem` and `key.pem` in the `tls` folder of the data folder if both are there. None serves plain HTTP.
fn tls_files(args: &[String], env: impl Fn(&str) -> Option<String>, data: &std::path::Path) -> Result<Option<(std::path::PathBuf, std::path::PathBuf)>, String> {
    let arg = |name: &str| args.iter().position(|a| a == name).map(|i| args.get(i + 1).cloned().ok_or(format!("{name} needs a file")));
    let cert = arg("--tls-cert").transpose()?.or_else(|| env("MESHCORE_TLS_CERT")).filter(|p| !p.is_empty());
    let key = arg("--tls-key").transpose()?.or_else(|| env("MESHCORE_TLS_KEY")).filter(|p| !p.is_empty());
    match (cert, key) {
        (Some(c), Some(k)) => Ok(Some((c.into(), k.into()))),
        (None, None) => {
            let (c, k) = (data.join("tls").join("cert.pem"), data.join("tls").join("key.pem"));
            Ok((c.is_file() && k.is_file()).then_some((c, k)))
        }
        _ => Err("HTTPS needs both a certificate (--tls-cert) and its private key (--tls-key)".into()),
    }
}

/// The certificate chain and private key, read from their PEM files.
fn read_tls(files: Option<(std::path::PathBuf, std::path::PathBuf)>) -> Result<Option<web::Tls>, String> {
    let Some((cert, key)) = files else { return Ok(None) };
    let read = |p: &std::path::Path| std::fs::read(p).map_err(|e| format!("Can't read {}: {e}", p.display()));
    Ok(Some(web::Tls { certificate: read(&cert)?, private_key: read(&key)? }))
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a|a=="--help" || a=="-h") {
        println!("MeshCore web client\nUsage: farscape [--web|--bind IPv4:PORT] [--trusted-proxy IP] [--tls-cert CERT.pem --tls-key KEY.pem] [--scan | --probe DEVICE | --version]\nDefault bind: MESHCORE_BIND or 0.0.0.0:8876\nReverse proxy: --trusted-proxy IP or MESHCORE_TRUSTED_PROXY (preserve Host and set X-Forwarded-Proto)\nHTTPS: --tls-cert/--tls-key, MESHCORE_TLS_CERT/MESHCORE_TLS_KEY, or cert.pem and key.pem in {}",
            util::data_dir().join("tls").display());
        return;
    }
    if args.iter().any(|a|a=="--version" || a=="-V") {
        let build=updater::installed();
        println!("Farscape {} (commit {})",build.display(),build.commit);return;
    }
    if args.iter().any(|a|a=="--scan") { scan_cli(); return; }
    if let Some(i)=args.iter().position(|a|a=="--probe") {
        let pin=args.get(i+2).and_then(|p|p.parse().ok()).unwrap_or(123456);
        probe_cli(args.get(i+1).map(String::as_str).unwrap_or(""),pin); return;
    }
    let tls = tls_files(&args, |name| std::env::var(name).ok(), &util::data_dir()).and_then(read_tls);
    let proxy = trusted_proxy(&args, std::env::var("MESHCORE_TRUSTED_PROXY").ok().as_deref());
    match web_bind(&args,std::env::var("MESHCORE_BIND").ok().as_deref()).and_then(|addr| web::run(addr, tls?, proxy?)) {
        Ok(())=>{},
        Err(e)=>{eprintln!("MeshCore web client failed: {e}");std::process::exit(1);}
    }
}

#[cfg(test)]
mod web_startup_tests {
    use super::*;
    #[test]
    fn proxy_requires_a_specific_address_and_cli_takes_precedence() {
        assert_eq!(trusted_proxy(&[], None).unwrap(), None);
        assert_eq!(trusted_proxy(&[], Some("::1")).unwrap(), Some("::1".parse().unwrap()));
        let args = ["--trusted-proxy".into(), "127.0.0.1".into()];
        assert_eq!(trusted_proxy(&args, Some("::1")).unwrap(), Some("127.0.0.1".parse().unwrap()));
        assert!(trusted_proxy(&args[..1], Some("::1")).is_err());
        for invalid in ["", "*", "0.0.0.0", "::", "proxy.example", "127.0.0.1:443"] {
            assert!(trusted_proxy(&[], Some(invalid)).is_err());
        }
    }

    #[test]
    fn web_is_the_default_startup_and_bind_is_configurable() {
        assert_eq!(web_bind(&[], None).unwrap().to_string(),"0.0.0.0:8876");
        assert_eq!(web_bind(&[],Some("127.0.0.1:9000")).unwrap().to_string(),"127.0.0.1:9000");
        assert_eq!(web_bind(&["--web".into(),"127.0.0.1:8000".into()],None).unwrap().to_string(),"127.0.0.1:8000");
        assert!(web_bind(&["--bind".into(),"not-an-address".into()],None).is_err());
    }

    #[test]
    fn https_files_come_from_the_options_the_environment_or_the_data_folder() {
        let dir = std::env::temp_dir().join(format!("farscape-tls-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let none = |_: &str| None;
        assert_eq!(tls_files(&[], none, &dir).unwrap(), None, "plain HTTP by default");
        let args: Vec<String> = ["--tls-cert", "a.pem", "--tls-key", "b.pem"].map(String::from).to_vec();
        assert_eq!(tls_files(&args, none, &dir).unwrap(), Some(("a.pem".into(), "b.pem".into())));
        let env = |n: &str| Some(if n == "MESHCORE_TLS_CERT" { "c.pem" } else { "d.pem" }.to_string());
        assert_eq!(tls_files(&[], env, &dir).unwrap(), Some(("c.pem".into(), "d.pem".into())));
        assert!(tls_files(&args[..2], none, &dir).is_err(), "a certificate without its key");
        assert!(tls_files(&["--tls-cert".into()], none, &dir).is_err());
        std::fs::create_dir_all(dir.join("tls")).unwrap();
        std::fs::write(dir.join("tls/cert.pem"), "x").unwrap();
        assert_eq!(tls_files(&[], none, &dir).unwrap(), None, "only with both files");
        std::fs::write(dir.join("tls/key.pem"), "y").unwrap();
        assert_eq!(tls_files(&[], none, &dir).unwrap(), Some((dir.join("tls/cert.pem"), dir.join("tls/key.pem"))));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
