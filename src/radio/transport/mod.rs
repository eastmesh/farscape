//! The links that carry frames between Farscape and the radio: USB serial, TCP and Bluetooth LE.
//!
//! Each open link runs on a thread of its own. It sends the frames it is handed and reports what happens (progress
//! while connecting, the link coming up, each frame received, the link closing) through a callback.

use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};

mod stream;
pub mod serial;
mod tcp;

#[cfg(target_os = "linux")]
mod dbus;
#[cfg(target_os = "linux")]
#[path = "bluez.rs"]
mod ble;
#[cfg(windows)]
#[path = "winrt.rs"]
mod ble;
#[cfg(target_os = "macos")]
#[path = "corebluetooth.rs"]
mod ble;

/// The Nordic UART service MeshCore companions offer over Bluetooth LE, and its two characteristics. Each write and
/// each notification carries exactly one frame.
#[cfg_attr(windows, allow(dead_code))]
mod uart {
    pub const SERVICE: &str = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
    /// Written by the app.
    pub const TO_RADIO: &str = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
    /// Notified by the radio.
    pub const FROM_RADIO: &str = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
}

/// Whether an advertising device looks like a MeshCore companion: it offers the UART service, or (when its
/// advert leaves the service out) has the firmware's default name.
fn looks_like_companion(name: &str, services: &[String]) -> bool {
    services.iter().any(|s| s.eq_ignore_ascii_case(uart::SERVICE)) || name.starts_with("MeshCore")
}

/// Where the radio is.
#[derive(Clone, Debug, PartialEq)]
pub enum Target {
    /// A serial port: a device path, or a COM port on Windows.
    Serial(String),
    /// A companion that serves its frames over TCP (WiFi firmware, or a serial bridge).
    Tcp(SocketAddr),
    /// A Bluetooth LE device, by the id a scan gave it, and the PIN to pair with if it isn't paired yet.
    Ble { id: String, name: String, pin: u32 },
}

impl Target {
    pub fn label(&self) -> String {
        match self {
            Target::Serial(port) => format!("USB {port}"),
            Target::Tcp(addr) => format!("TCP {addr}"),
            Target::Ble { name, .. } => format!("BLE {name}"),
        }
    }
}

/// What a link reports.
pub enum LinkEvent {
    /// Progress while connecting, or a problem worth knowing about.
    Status(String),
    /// The link is up: frames can be sent.
    Connected,
    Frame(Vec<u8>),
    /// The link has closed, with the reason if it failed.
    Closed(Option<String>),
}

/// How a link reports events. It is called on the link's own thread.
pub type Notify = Arc<dyn Fn(LinkEvent) + Send + Sync>;

/// An open link. Dropping it closes the connection.
pub struct Link {
    outgoing: Sender<Vec<u8>>,
    stop: Arc<AtomicBool>,
}

impl Link {
    pub fn open(target: Target, notify: Notify) -> Link {
        let (outgoing, frames) = channel();
        let stop = Arc::new(AtomicBool::new(false));
        let side = Side { frames, stop: stop.clone(), notify: notify.clone() };
        std::thread::Builder::new()
            .name("radio-link".into())
            .spawn(move || {
                let result = match &target {
                    Target::Serial(port) => serial::run(port, &side),
                    Target::Tcp(addr) => tcp::run(*addr, &side),
                    Target::Ble { id, pin, .. } => ble::run(id, *pin, &side),
                };
                notify(LinkEvent::Closed(result.err()));
            })
            .expect("start the radio link thread");
        Link { outgoing, stop }
    }

    /// A link that goes nowhere, for tests: the frames sent on it come out of the receiver.
    #[cfg(test)]
    pub fn fake() -> (Link, Receiver<Vec<u8>>) {
        let (outgoing, frames) = channel();
        (Link { outgoing, stop: Arc::new(AtomicBool::new(false)) }, frames)
    }

    /// Queue a frame for the radio. Frames go in the order they are sent.
    pub fn send(&self, frame: Vec<u8>) {
        // The thread has gone only once the link has closed, which it reports.
        let _ = self.outgoing.send(frame);
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// The link thread's end: the frames to send, whether to stop, and where to report.
pub(crate) struct Side {
    frames: Receiver<Vec<u8>>,
    stop: Arc<AtomicBool>,
    notify: Notify,
}

impl Side {
    pub fn stopping(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }

    /// Frames waiting to be sent, oldest first.
    pub fn outgoing(&self) -> Vec<Vec<u8>> {
        self.frames.try_iter().collect()
    }

    pub fn status(&self, text: &str) {
        (self.notify)(LinkEvent::Status(text.into()));
    }

    pub fn connected(&self) {
        (self.notify)(LinkEvent::Connected);
    }

    pub fn received(&self, frame: Vec<u8>) {
        (self.notify)(LinkEvent::Frame(frame));
    }

    /// The callback itself, for links that receive on threads of their own.
    #[cfg(windows)]
    pub fn notifier(&self) -> Notify {
        self.notify.clone()
    }
}

/// A Bluetooth LE device found by a scan.
#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    /// What to connect with: a BlueZ object path, a Bluetooth address, or a CoreBluetooth identifier.
    pub id: String,
    pub name: String,
    pub rssi: Option<i16>,
    pub paired: bool,
}

/// The devices a scan has found so far.
#[derive(Clone, Default)]
pub(crate) struct Sightings(Arc<Mutex<Vec<Found>>>);

impl Sightings {
    /// Add a device, or bring one already found up to date.
    pub fn saw(&self, found: Found) {
        let mut list = self.0.lock().unwrap();
        match list.iter_mut().find(|f| f.id == found.id) {
            Some(known) => {
                // Adverts don't always carry the name or the signal strength; keep what an earlier one gave.
                if !found.name.is_empty() {
                    known.name = found.name;
                }
                known.rssi = found.rssi.or(known.rssi);
                known.paired = found.paired;
            }
            None => list.push(found),
        }
    }

    fn list(&self) -> Vec<Found> {
        self.0.lock().unwrap().clone()
    }
}

/// A Bluetooth LE scan running in the background until dropped.
pub struct Scanner {
    sightings: Sightings,
    error: Arc<Mutex<Option<String>>>,
    stop: Arc<AtomicBool>,
}

impl Scanner {
    pub fn start() -> Scanner {
        let sightings = Sightings::default();
        let error = Arc::new(Mutex::new(None));
        let stop = Arc::new(AtomicBool::new(false));
        let (s, e, st) = (sightings.clone(), error.clone(), stop.clone());
        std::thread::Builder::new()
            .name("ble-scan".into())
            .spawn(move || {
                if let Err(why) = ble::scan(&s, &st) {
                    *e.lock().unwrap() = Some(why);
                }
            })
            .expect("start the Bluetooth scan thread");
        Scanner { sightings, error, stop }
    }

    /// The companions found so far.
    pub fn found(&self) -> Vec<Found> {
        self.sightings.list()
    }

    /// Why the scan stopped, if it failed.
    pub fn error(&self) -> Option<String> {
        self.error.lock().unwrap().clone()
    }
}

impl Drop for Scanner {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

fn stopping(flag: &AtomicBool) -> bool {
    flag.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn later_sightings_keep_what_earlier_ones_learned() {
        let s = Sightings::default();
        s.saw(Found { id: "A".into(), name: "MeshCore-A".into(), rssi: Some(-60), paired: false });
        s.saw(Found { id: "B".into(), name: String::new(), rssi: None, paired: true });
        s.saw(Found { id: "A".into(), name: String::new(), rssi: None, paired: true });
        assert_eq!(s.list(), [
            Found { id: "A".into(), name: "MeshCore-A".into(), rssi: Some(-60), paired: true },
            Found { id: "B".into(), name: String::new(), rssi: None, paired: true },
        ]);
    }

    #[test]
    fn companions_are_known_by_service_or_name() {
        assert!(looks_like_companion("Radio", &["6E400001-B5A3-F393-E0A9-E50E24DCCA9E".into()]));
        assert!(looks_like_companion("MeshCore-1234", &[]));
        assert!(!looks_like_companion("Headphones", &["0000110b-0000-1000-8000-00805f9b34fb".into()]));
    }

    #[test]
    fn targets_are_labelled_by_transport() {
        assert_eq!(Target::Serial("/dev/ttyACM0".into()).label(), "USB /dev/ttyACM0");
        assert_eq!(Target::Tcp("10.0.0.2:5000".parse().unwrap()).label(), "TCP 10.0.0.2:5000");
        assert_eq!(Target::Ble { id: "x".into(), name: "MeshPod".into(), pin: 1 }.label(), "BLE MeshPod");
    }
}
