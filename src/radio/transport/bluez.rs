//! Bluetooth LE on Linux, through BlueZ on the D-Bus system bus.
//!
//! BlueZ lists each adapter, device, GATT service and characteristic as an object. Connecting is: make sure BlueZ
//! knows the device, connect, pair if needed (Farscape's agent gives the PIN), wait for the services, then subscribe
//! to the radio's notifications and write frames to it one at a time.
//!
//! Notifications come on a socket of their own (AcquireNotify), which keeps other programs from subscribing while
//! Farscape has the radio. If another program subscribed first, they come as D-Bus signals instead (StartNotify),
//! and BlueZ sends one signal per subscribed program for each.

use super::dbus::{Bus, Kind, Message, Value, Woke, AGENT_PATH};
use super::{looks_like_companion, uart, Found, ScanEnd, Side, Sightings};
use std::collections::VecDeque;
use std::os::fd::{AsFd, AsRawFd, OwnedFd};
use std::time::{Duration, Instant};

const BLUEZ: &str = "org.bluez";
const PROPERTIES: &str = "org.freedesktop.DBus.Properties";
const ADAPTER: &str = "org.bluez.Adapter1";
const DEVICE: &str = "org.bluez.Device1";
const CHARACTERISTIC: &str = "org.bluez.GattCharacteristic1";

fn call(bus: &mut Bus, path: &str, interface: &str, member: &str, args: Vec<Value>, secs: u64) -> Result<Vec<Value>, String> {
    bus.call(Message::call(BLUEZ, path, interface, member, args), Duration::from_secs(secs))
}

/// Every object BlueZ has: a dictionary from object path to its interfaces and their properties.
fn objects(bus: &mut Bus) -> Result<Value, String> {
    let reply = call(bus, "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects", vec![], 10)?;
    reply.into_iter().next().ok_or_else(|| "BlueZ sent no objects".into())
}

/// The first Bluetooth adapter's path.
fn adapter(all: &Value) -> Result<String, String> {
    let (path, interfaces) = all.entries().find(|(_, interfaces)| interfaces.get(ADAPTER).is_some()).ok_or("no Bluetooth adapter found")?;
    if interfaces.get(ADAPTER).and_then(|a| a.get("Powered")).and_then(Value::as_bool) == Some(false) {
        return Err("the Bluetooth adapter is switched off".into());
    }
    Ok(path.to_owned())
}

fn property(bus: &mut Bus, path: &str, interface: &str, name: &str) -> Option<Value> {
    call(bus, path, PROPERTIES, "Get", vec![Value::Str(interface.into()), Value::Str(name.into())], 5).ok()?.into_iter().next()
}

fn flag(bus: &mut Bus, path: &str, interface: &str, name: &str) -> bool {
    property(bus, path, interface, name).and_then(|v| v.as_bool()) == Some(true)
}

/// Discover LE devices only.
fn start_discovery(bus: &mut Bus, adapter: &str) -> Result<(), String> {
    let _ = call(bus, adapter, ADAPTER, "SetDiscoveryFilter", vec![Value::options(vec![("Transport", Value::Str("le".into()))])], 5);
    match call(bus, adapter, ADAPTER, "StartDiscovery", vec![], 5) {
        Err(e) if !e.contains("InProgress") => Err(format!("cannot start scanning: {e}")),
        _ => Ok(()),
    }
}

pub(super) fn scan(sightings: &Sightings, end: &ScanEnd) -> Result<(), String> {
    let mut bus = Bus::system()?;
    let adapter = adapter(&objects(&mut bus)?)?;
    start_discovery(&mut bus, &adapter)?;
    let mut result = Ok(());
    // BlueZ adds what it hears to its objects; look through them now and then.
    while !end.reached() {
        match objects(&mut bus) {
            Ok(all) => {
                for (path, interfaces) in all.entries() {
                    let Some(device) = interfaces.get(DEVICE).filter(|_| path.starts_with(&adapter)) else { continue };
                    let name = device.get("Name").or(device.get("Alias")).and_then(Value::as_str).unwrap_or_default();
                    let services: Vec<String> = device.get("UUIDs").map_or_else(Vec::new, |u| u.items().iter().filter_map(Value::as_str).map(str::to_owned).collect());
                    if looks_like_companion(name, &services) {
                        sightings.saw(Found {
                            id: path.to_owned(),
                            name: name.to_owned(),
                            rssi: device.get("RSSI").and_then(Value::as_i64).map(|r| r as i16),
                            paired: device.get("Paired").and_then(Value::as_bool).unwrap_or(false),
                        });
                    }
                }
            }
            Err(e) => {
                result = Err(e);
                break;
            }
        }
        bus.discard_held();
        std::thread::sleep(Duration::from_millis(700));
    }
    let _ = call(&mut bus, &adapter, ADAPTER, "StopDiscovery", vec![], 3);
    result
}

pub(super) fn run(id: &str, pin: u32, side: &Side) -> Result<(), String> {
    let mut bus = Bus::system()?;
    bus.agent_pin = Some(pin);
    // Pairing started by this connection asks this connection's agent for the PIN.
    let _ = call(&mut bus, "/org/bluez", "org.bluez.AgentManager1", "RegisterAgent", vec![Value::Path(AGENT_PATH.into()), Value::Str("KeyboardDisplay".into())], 5);
    let result = device_path(&mut bus, id).and_then(|device| {
        // A radio another program on this computer already connected stays connected after Farscape is done.
        let was_connected = flag(&mut bus, &device, DEVICE, "Connected");
        let result = connect(&mut bus, &device, side).and_then(|gatt| match gatt {
            Some(gatt) => gatt.carry(&mut bus, side),
            None => Ok(()),
        });
        if !was_connected {
            let _ = call(&mut bus, &device, DEVICE, "Disconnect", vec![], 5);
        }
        result
    });
    let _ = call(&mut bus, "/org/bluez", "org.bluez.AgentManager1", "UnregisterAgent", vec![Value::Path(AGENT_PATH.into())], 3);
    result
}

/// The device's object path. A scan gives one; a Bluetooth address (from the command line) is found on the first
/// adapter.
fn device_path(bus: &mut Bus, id: &str) -> Result<String, String> {
    if id.starts_with('/') {
        return Ok(id.to_owned());
    }
    let adapter = adapter(&objects(bus)?)?;
    Ok(format!("{adapter}/dev_{}", id.to_uppercase().replace(':', "_")))
}

/// The radio's two UART characteristics, once connected.
struct Gatt {
    device: String,
    to_radio: String,
    from_radio: String,
}

/// Connect to the device and find its UART service; `None` if the link was closed meanwhile.
fn connect(bus: &mut Bus, device: &str, side: &Side) -> Result<Option<Gatt>, String> {
    if property(bus, device, DEVICE, "Address").is_none() {
        // BlueZ forgets devices it hasn't heard from in a while, unless they are paired: listen for this one.
        side.status("Looking for the radio…");
        let adapter = device.rsplit_once('/').map_or("/org/bluez/hci0", |(a, _)| a).to_owned();
        start_discovery(bus, &adapter)?;
        let t = Instant::now();
        while property(bus, device, DEVICE, "Address").is_none() && t.elapsed() < Duration::from_secs(15) && !side.stopping() {
            std::thread::sleep(Duration::from_millis(300));
        }
        let _ = call(bus, &adapter, ADAPTER, "StopDiscovery", vec![], 3);
        if property(bus, device, DEVICE, "Address").is_none() {
            return Err("the radio wasn't found: check it is on and in range, then scan for it again".into());
        }
    }
    if !flag(bus, device, DEVICE, "Connected") {
        side.status("Connecting…");
        let mut attempt = 1;
        while let Err(e) = call(bus, device, DEVICE, "Connect", vec![], 30) {
            if side.stopping() {
                return Ok(None);
            }
            if attempt == 3 {
                return Err(format!("connect failed: {e}"));
            }
            attempt += 1;
            side.status(&format!("Connect failed ({e}), retrying…"));
            std::thread::sleep(Duration::from_millis(800));
        }
    }
    if !flag(bus, device, DEVICE, "Paired") {
        side.status("Pairing…");
        match call(bus, device, DEVICE, "Pair", vec![], 60) {
            Ok(_) => {
                // Trusted devices may reconnect without asking.
                let _ = call(bus, device, PROPERTIES, "Set", vec![Value::Str(DEVICE.into()), Value::Str("Trusted".into()), Value::Variant(Box::new(Value::Bool(true)))], 5);
            }
            Err(e) if e.contains("AlreadyExists") => {}
            Err(e) if e.contains("Authentication") => return Err(format!("pairing failed – check the PIN ({e})")),
            // Some radios work without pairing; if this one doesn't, subscribing fails below and says so.
            Err(e) => side.status(&format!("Pairing skipped: {e}")),
        }
    }
    side.status("Discovering services…");
    let t = Instant::now();
    while !flag(bus, device, DEVICE, "ServicesResolved") {
        if side.stopping() {
            return Ok(None);
        }
        if t.elapsed() > Duration::from_secs(20) {
            return Err("timed out waiting for the radio's services".into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let all = objects(bus)?;
    let find = |uuid: &str| {
        all.entries()
            .filter(|(path, _)| path.starts_with(&format!("{device}/")))
            .find(|(_, interfaces)| interfaces.get(CHARACTERISTIC).and_then(|c| c.get("UUID")).and_then(Value::as_str).is_some_and(|u| u.eq_ignore_ascii_case(uuid)))
            .map(|(path, _)| path.to_owned())
    };
    let (Some(to_radio), Some(from_radio)) = (find(uart::TO_RADIO), find(uart::FROM_RADIO)) else {
        return Err("the device has no MeshCore (Nordic UART) service".into());
    };
    Ok(Some(Gatt { device: device.to_owned(), to_radio, from_radio }))
}

/// Where the radio's notifications come from.
enum Notifications {
    /// A socket of Farscape's own, one notification per packet.
    Socket(OwnedFd),
    /// PropertiesChanged signals, one per subscribed program.
    Signals,
}

/// Subscribe on a socket of our own. BlueZ refuses while another program is subscribed, and older versions (before
/// 5.46) lack the call.
fn acquire_notify(bus: &mut Bus, characteristic: &str) -> Result<OwnedFd, String> {
    if !bus.passes_fds {
        return Err("the system bus doesn't pass sockets".into());
    }
    let call = Message::call(BLUEZ, characteristic, CHARACTERISTIC, "AcquireNotify", vec![Value::options(vec![])]);
    let mut reply = bus.call_for_reply(call, Duration::from_secs(10))?;
    let handle = reply.body.first().cloned().unwrap_or(Value::Fd(u32::MAX));
    reply.take_fd(&handle).ok_or_else(|| "BlueZ sent no socket".into())
}

/// Hand on every notification waiting on the socket.
fn read_notifications(socket: &OwnedFd, side: &Side) -> Result<(), String> {
    let mut buf = [0u8; 1024];
    loop {
        // SAFETY: reads at most `buf.len()` bytes into `buf`.
        let n = unsafe { libc::recv(socket.as_raw_fd(), buf.as_mut_ptr().cast(), buf.len(), libc::MSG_DONTWAIT) };
        if n > 0 {
            side.received(buf[..n as usize].to_vec());
            continue;
        }
        if n == 0 {
            // An empty packet, or the end: BlueZ closes the socket when the radio disconnects.
            let mut poll = libc::pollfd { fd: socket.as_raw_fd(), events: libc::POLLIN, revents: 0 };
            // SAFETY: one valid pollfd.
            unsafe { libc::poll(&mut poll, 1, 0) };
            if poll.revents & libc::POLLHUP != 0 {
                return Err("the radio disconnected".into());
            }
            continue;
        }
        let e = std::io::Error::last_os_error();
        return match e.kind() {
            std::io::ErrorKind::WouldBlock | std::io::ErrorKind::Interrupted => Ok(()),
            _ => Err(format!("notifications: {e}")),
        };
    }
}

impl Gatt {
    /// Subscribe to the radio's notifications and carry frames until the link is closed or the radio goes.
    fn carry(&self, bus: &mut Bus, side: &Side) -> Result<(), String> {
        bus.add_match(&format!("type='signal',interface='{PROPERTIES}',member='PropertiesChanged',path='{}'", self.device))?;
        if flag(bus, &self.from_radio, CHARACTERISTIC, "Notifying") {
            side.status("Warning: another program on this computer is using this radio; close it, or replies may be mixed up");
        }
        let notifications = match acquire_notify(bus, &self.from_radio) {
            Ok(socket) => Notifications::Socket(socket),
            Err(_) => {
                bus.add_match(&format!("type='signal',interface='{PROPERTIES}',member='PropertiesChanged',path='{}'", self.from_radio))?;
                call(bus, &self.from_radio, CHARACTERISTIC, "StartNotify", vec![], 10).map_err(|e| format!("cannot subscribe to the radio: {e}"))?;
                Notifications::Signals
            }
        };
        side.connected();
        let result = self.exchange(bus, side, &notifications);
        // Closing the socket ends a subscription made with it.
        if let Notifications::Signals = notifications {
            let _ = call(bus, &self.from_radio, CHARACTERISTIC, "StopNotify", vec![], 3);
        }
        result
    }

    fn exchange(&self, bus: &mut Bus, side: &Side, notifications: &Notifications) -> Result<(), String> {
        let mut waiting: VecDeque<Vec<u8>> = VecDeque::new();
        // The write the radio hasn't acknowledged yet: its call's serial, and when it was sent. One at a time, so
        // frames reach the radio in order.
        let mut writing: Option<(u32, Instant)> = None;
        // Signals only: with another program subscribed, every notification arrives once for each. Only a write
        // makes the radio send something new, so the same frame again soon after, with no write between, is taken
        // for a copy.
        let mut last_frame: Option<(Vec<u8>, Instant)> = None;
        while !side.stopping() {
            waiting.extend(side.outgoing());
            if writing.is_none() {
                if let Some(frame) = waiting.pop_front() {
                    let write = Message::call(BLUEZ, &self.to_radio, CHARACTERISTIC, "WriteValue", vec![
                        Value::bytes(&frame),
                        Value::options(vec![("type", Value::Str("request".into()))]),
                    ]);
                    writing = Some((bus.send(&write)?, Instant::now()));
                    last_frame = None;
                }
            }
            if writing.is_some_and(|(_, since)| since.elapsed() > Duration::from_secs(10)) {
                return Err("the radio stopped acknowledging writes".into());
            }
            let wait = Duration::from_millis(if waiting.is_empty() { 40 } else { 5 });
            let woke = match notifications {
                Notifications::Socket(socket) => bus.next_or(socket.as_fd(), wait)?,
                Notifications::Signals => bus.next(wait)?.map_or(Woke::Nothing, |m| Woke::Message(Box::new(m))),
            };
            let m = match woke {
                Woke::Message(m) => *m,
                Woke::Other => {
                    if let Notifications::Socket(socket) = notifications {
                        read_notifications(socket, side)?;
                    }
                    continue;
                }
                Woke::Nothing => continue,
            };
            match m.kind {
                Kind::Signal if m.member == "PropertiesChanged" => {
                    let changed = m.body.get(1);
                    if m.path == self.from_radio {
                        let Some(frame) = changed.and_then(|c| c.get("Value")).map(Value::as_bytes) else { continue };
                        let repeat = last_frame.as_ref().is_some_and(|(f, at)| *f == frame && at.elapsed() < Duration::from_millis(250));
                        last_frame = Some((frame.clone(), Instant::now()));
                        if !repeat {
                            side.received(frame);
                        }
                    } else if m.path == self.device && changed.and_then(|c| c.get("Connected")).and_then(Value::as_bool) == Some(false) {
                        return Err("the radio disconnected".into());
                    }
                }
                Kind::Return | Kind::Error if writing.is_some_and(|(serial, _)| m.reply_to == Some(serial)) => {
                    writing = None;
                    if m.kind == Kind::Error {
                        side.status(&format!("Write failed: {} {}", m.error, m.detail()));
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }
}
