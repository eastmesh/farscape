//! A small D-Bus client: enough of the wire protocol to drive BlueZ over the system bus and to answer its pairing
//! agent calls. Little-endian messages only, and no file descriptor passing.
//!
//! A message is a fixed header (byte order, type, flags, version, body length, serial), an array of header fields
//! (path, interface, member and so on), padding to 8 bytes, then the body. Every value is aligned to its own size,
//! counted from the start of the message; the body starts 8-aligned, so it can be built on its own.

use std::collections::VecDeque;
use std::io::{ErrorKind, Read, Write};
use std::os::unix::net::UnixStream;
use std::time::{Duration, Instant};

/// A D-Bus value.
#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Byte(u8),
    Bool(bool),
    I16(i16),
    U16(u16),
    I32(i32),
    U32(u32),
    I64(i64),
    U64(u64),
    F64(f64),
    Str(String),
    Path(String),
    Signature(String),
    /// An array: the signature of its elements, and the elements.
    Array(String, Vec<Value>),
    Struct(Vec<Value>),
    /// A dictionary entry, found only in arrays.
    Entry(Box<Value>, Box<Value>),
    Variant(Box<Value>),
    /// A file descriptor's index; never sent, but readable so a message carrying one doesn't stop the reader.
    Fd(u32),
}

impl Value {
    /// An array of bytes.
    pub fn bytes(b: &[u8]) -> Value {
        Value::Array("y".into(), b.iter().map(|&x| Value::Byte(x)).collect())
    }

    /// A string-keyed dictionary of variants (`a{sv}`), as BlueZ takes options.
    pub fn options(entries: Vec<(&str, Value)>) -> Value {
        let entries = entries.into_iter().map(|(k, v)| Value::Entry(Box::new(Value::Str(k.into())), Box::new(Value::Variant(Box::new(v)))));
        Value::Array("{sv}".into(), entries.collect())
    }

    pub fn signature(&self) -> String {
        match self {
            Value::Byte(_) => "y".into(),
            Value::Bool(_) => "b".into(),
            Value::I16(_) => "n".into(),
            Value::U16(_) => "q".into(),
            Value::I32(_) => "i".into(),
            Value::U32(_) => "u".into(),
            Value::I64(_) => "x".into(),
            Value::U64(_) => "t".into(),
            Value::F64(_) => "d".into(),
            Value::Str(_) => "s".into(),
            Value::Path(_) => "o".into(),
            Value::Signature(_) => "g".into(),
            Value::Array(element, _) => format!("a{element}"),
            Value::Struct(fields) => format!("({})", fields.iter().map(Value::signature).collect::<String>()),
            Value::Entry(k, v) => format!("{{{}{}}}", k.signature(), v.signature()),
            Value::Variant(_) => "v".into(),
            Value::Fd(_) => "h".into(),
        }
    }

    /// Looks through variants, as every accessor does.
    fn inner(&self) -> &Value {
        match self {
            Value::Variant(v) => v.inner(),
            v => v,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self.inner() {
            Value::Str(s) | Value::Path(s) | Value::Signature(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self.inner() {
            Value::Bool(b) => Some(*b),
            _ => None,
        }
    }

    pub fn as_i64(&self) -> Option<i64> {
        Some(match *self.inner() {
            Value::Byte(x) => x.into(),
            Value::I16(x) => x.into(),
            Value::U16(x) => x.into(),
            Value::I32(x) => x.into(),
            Value::U32(x) => x.into(),
            Value::I64(x) => x,
            Value::U64(x) => x as i64,
            _ => return None,
        })
    }

    /// An array's elements (none for anything else).
    pub fn items(&self) -> &[Value] {
        match self.inner() {
            Value::Array(_, items) => items,
            _ => &[],
        }
    }

    /// The bytes of a byte array.
    pub fn as_bytes(&self) -> Vec<u8> {
        self.items().iter().filter_map(|v| if let Value::Byte(b) = v { Some(*b) } else { None }).collect()
    }

    /// A dictionary's entries, as (key, value).
    pub fn entries(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.items().iter().filter_map(|e| match e {
            Value::Entry(k, v) => Some((k.as_str()?, &**v)),
            _ => None,
        })
    }

    /// The value under `key` in a dictionary.
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.entries().find(|(k, _)| *k == key).map(|(_, v)| v)
    }
}

// ---------------------------------------------------------------- marshalling

fn alignment(type_code: u8) -> usize {
    match type_code {
        b'y' | b'g' | b'v' => 1,
        b'n' | b'q' => 2,
        b'x' | b't' | b'd' | b'(' | b'{' => 8,
        _ => 4,
    }
}

/// Where the single complete type starting at `sig[start]` ends.
fn type_end(sig: &[u8], start: usize) -> Option<usize> {
    match *sig.get(start)? {
        b'a' => type_end(sig, start + 1),
        open @ (b'(' | b'{') => {
            let close = if open == b'(' { b')' } else { b'}' };
            let mut at = start + 1;
            while *sig.get(at)? != close {
                at = type_end(sig, at)?;
            }
            Some(at + 1)
        }
        _ => Some(start + 1),
    }
}

/// Each complete type in a signature.
fn split_signature(sig: &str) -> Option<Vec<&str>> {
    let mut types = Vec::new();
    let mut at = 0;
    while at < sig.len() {
        let end = type_end(sig.as_bytes(), at)?;
        types.push(&sig[at..end]);
        at = end;
    }
    Some(types)
}

struct Encoder {
    out: Vec<u8>,
}

impl Encoder {
    fn align(&mut self, to: usize) {
        while self.out.len() % to != 0 {
            self.out.push(0);
        }
    }

    fn raw(&mut self, align: usize, bytes: &[u8]) {
        self.align(align);
        self.out.extend_from_slice(bytes);
    }

    fn string(&mut self, s: &str) {
        self.raw(4, &(s.len() as u32).to_le_bytes());
        self.out.extend_from_slice(s.as_bytes());
        self.out.push(0);
    }

    fn signature(&mut self, s: &str) {
        self.out.push(s.len() as u8);
        self.out.extend_from_slice(s.as_bytes());
        self.out.push(0);
    }

    fn value(&mut self, v: &Value) {
        match v {
            Value::Byte(x) => self.out.push(*x),
            Value::Bool(x) => self.raw(4, &u32::from(*x).to_le_bytes()),
            Value::I16(x) => self.raw(2, &x.to_le_bytes()),
            Value::U16(x) => self.raw(2, &x.to_le_bytes()),
            Value::I32(x) => self.raw(4, &x.to_le_bytes()),
            Value::U32(x) | Value::Fd(x) => self.raw(4, &x.to_le_bytes()),
            Value::I64(x) => self.raw(8, &x.to_le_bytes()),
            Value::U64(x) => self.raw(8, &x.to_le_bytes()),
            Value::F64(x) => self.raw(8, &x.to_le_bytes()),
            Value::Str(s) | Value::Path(s) => self.string(s),
            Value::Signature(s) => self.signature(s),
            Value::Array(element, items) => {
                self.align(4);
                let length_at = self.out.len();
                self.out.extend_from_slice(&[0; 4]);
                // The padding before the first element is there even when there are none, and isn't counted.
                self.align(alignment(element.as_bytes()[0]));
                let start = self.out.len();
                for item in items {
                    self.value(item);
                }
                let length = (self.out.len() - start) as u32;
                self.out[length_at..length_at + 4].copy_from_slice(&length.to_le_bytes());
            }
            Value::Struct(fields) => {
                self.align(8);
                fields.iter().for_each(|f| self.value(f));
            }
            Value::Entry(k, v) => {
                self.align(8);
                self.value(k);
                self.value(v);
            }
            Value::Variant(inner) => {
                self.signature(&inner.signature());
                self.value(inner);
            }
        }
    }
}

struct Decoder<'a> {
    data: &'a [u8],
    at: usize,
}

/// Deeper than any message BlueZ sends; a guard against a malformed one.
const MAX_DEPTH: usize = 32;

impl<'a> Decoder<'a> {
    fn align(&mut self, to: usize) {
        self.at = self.at.div_ceil(to) * to;
    }

    fn take(&mut self, align: usize, n: usize) -> Option<&'a [u8]> {
        self.align(align);
        let bytes = self.data.get(self.at..self.at.checked_add(n)?)?;
        self.at += n;
        Some(bytes)
    }

    fn fixed<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N, N)?.try_into().ok()
    }

    fn u32(&mut self) -> Option<u32> {
        self.fixed().map(u32::from_le_bytes)
    }

    fn text(&mut self, len: usize) -> Option<String> {
        let s = String::from_utf8_lossy(self.take(1, len)?).into_owned();
        self.take(1, 1)?; // its NUL
        Some(s)
    }

    fn value(&mut self, sig: &str, depth: usize) -> Option<Value> {
        if depth > MAX_DEPTH {
            return None;
        }
        Some(match sig.as_bytes()[0] {
            b'y' => Value::Byte(self.take(1, 1)?[0]),
            b'b' => Value::Bool(self.u32()? != 0),
            b'n' => Value::I16(i16::from_le_bytes(self.fixed()?)),
            b'q' => Value::U16(u16::from_le_bytes(self.fixed()?)),
            b'i' => Value::I32(i32::from_le_bytes(self.fixed()?)),
            b'u' => Value::U32(self.u32()?),
            b'h' => Value::Fd(self.u32()?),
            b'x' => Value::I64(i64::from_le_bytes(self.fixed()?)),
            b't' => Value::U64(u64::from_le_bytes(self.fixed()?)),
            b'd' => Value::F64(f64::from_le_bytes(self.fixed()?)),
            b's' => {
                let len = self.u32()? as usize;
                Value::Str(self.text(len)?)
            }
            b'o' => {
                let len = self.u32()? as usize;
                Value::Path(self.text(len)?)
            }
            b'g' => {
                let len = usize::from(self.take(1, 1)?[0]);
                Value::Signature(self.text(len)?)
            }
            b'v' => {
                let Value::Signature(inner) = self.value("g", depth)? else { return None };
                // A variant holds exactly one complete type.
                if type_end(inner.as_bytes(), 0)? != inner.len() {
                    return None;
                }
                Value::Variant(Box::new(self.value(&inner, depth + 1)?))
            }
            b'a' => {
                let len = self.u32()? as usize;
                let element = &sig[1..type_end(sig.as_bytes(), 1)?];
                self.align(alignment(element.as_bytes()[0]));
                let end = self.at.checked_add(len).filter(|&end| end <= self.data.len())?;
                let mut items = Vec::new();
                while self.at < end {
                    items.push(self.value(element, depth + 1)?);
                }
                Value::Array(element.into(), items)
            }
            open @ (b'(' | b'{') => {
                self.align(8);
                let fields: Vec<Value> = split_signature(&sig[1..sig.len() - 1])?.into_iter().map(|f| self.value(f, depth + 1)).collect::<Option<_>>()?;
                if open == b'{' {
                    let [key, value] = <[Value; 2]>::try_from(fields).ok()?;
                    Value::Entry(Box::new(key), Box::new(value))
                } else {
                    Value::Struct(fields)
                }
            }
            _ => return None,
        })
    }
}

// ---------------------------------------------------------------- messages

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Kind {
    #[default]
    Call = 1,
    Return = 2,
    Error = 3,
    Signal = 4,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Message {
    pub kind: Kind,
    pub serial: u32,
    pub reply_to: Option<u32>,
    pub path: String,
    pub interface: String,
    pub member: String,
    pub error: String,
    pub destination: String,
    pub sender: String,
    pub body: Vec<Value>,
}

mod field {
    pub const PATH: u8 = 1;
    pub const INTERFACE: u8 = 2;
    pub const MEMBER: u8 = 3;
    pub const ERROR: u8 = 4;
    pub const REPLY_TO: u8 = 5;
    pub const DESTINATION: u8 = 6;
    pub const SENDER: u8 = 7;
    pub const SIGNATURE: u8 = 8;
}

impl Message {
    pub fn call(destination: &str, path: &str, interface: &str, member: &str, body: Vec<Value>) -> Message {
        Message { kind: Kind::Call, destination: destination.into(), path: path.into(), interface: interface.into(), member: member.into(), body, ..Default::default() }
    }

    fn reply(to: &Message, body: Vec<Value>) -> Message {
        Message { kind: Kind::Return, reply_to: Some(to.serial), destination: to.sender.clone(), body, ..Default::default() }
    }

    fn error_reply(to: &Message, name: &str, text: &str) -> Message {
        Message { kind: Kind::Error, error: name.into(), body: vec![Value::Str(text.into())], ..Message::reply(to, vec![]) }
    }

    /// The first argument, as text: an error's explanation.
    pub fn detail(&self) -> &str {
        self.body.first().and_then(Value::as_str).unwrap_or("")
    }

    fn encode(&self, serial: u32) -> Vec<u8> {
        let mut body = Encoder { out: Vec::new() };
        self.body.iter().for_each(|v| body.value(v));
        let mut fields = Vec::new();
        let mut add = |code: u8, value: Value| fields.push(Value::Struct(vec![Value::Byte(code), Value::Variant(Box::new(value))]));
        if !self.path.is_empty() {
            add(field::PATH, Value::Path(self.path.clone()));
        }
        for (code, text) in [(field::INTERFACE, &self.interface), (field::MEMBER, &self.member), (field::ERROR, &self.error), (field::DESTINATION, &self.destination)] {
            if !text.is_empty() {
                add(code, Value::Str(text.clone()));
            }
        }
        if let Some(serial) = self.reply_to {
            add(field::REPLY_TO, Value::U32(serial));
        }
        if !self.body.is_empty() {
            add(field::SIGNATURE, Value::Signature(self.body.iter().map(Value::signature).collect()));
        }
        let mut m = Encoder { out: vec![b'l', self.kind as u8, 0, 1] };
        m.out.extend_from_slice(&(body.out.len() as u32).to_le_bytes());
        m.out.extend_from_slice(&serial.to_le_bytes());
        m.value(&Value::Array("(yv)".into(), fields));
        m.align(8);
        m.out.extend_from_slice(&body.out);
        m.out
    }

    /// The length of the message at the start of `data`, once its fixed header has arrived.
    fn length(data: &[u8]) -> Option<usize> {
        let word = |at: usize| u32::from_le_bytes(data[at..at + 4].try_into().unwrap()) as usize;
        (data.len() >= 16).then(|| (16 + word(12)).div_ceil(8) * 8 + word(4))
    }

    fn decode(data: &[u8]) -> Result<Message, String> {
        if data[0] != b'l' {
            return Err("big-endian D-Bus messages are not supported".into());
        }
        let kind = match data[1] {
            1 => Kind::Call,
            2 => Kind::Return,
            3 => Kind::Error,
            4 => Kind::Signal,
            other => return Err(format!("unknown D-Bus message type {other}")),
        };
        let mut m = Message { kind, serial: u32::from_le_bytes(data[8..12].try_into().unwrap()), ..Default::default() };
        let fields = Decoder { data, at: 12 }.value("a(yv)", 0).ok_or("unreadable D-Bus header")?;
        let mut signature = String::new();
        for f in fields.items() {
            let Value::Struct(f) = f else { continue };
            let (Some(Value::Byte(code)), Some(value)) = (f.first(), f.get(1)) else { continue };
            let text = value.as_str().unwrap_or_default().to_owned();
            match *code {
                field::PATH => m.path = text,
                field::INTERFACE => m.interface = text,
                field::MEMBER => m.member = text,
                field::ERROR => m.error = text,
                field::REPLY_TO => m.reply_to = value.as_i64().map(|s| s as u32),
                field::DESTINATION => m.destination = text,
                field::SENDER => m.sender = text,
                field::SIGNATURE => signature = text,
                _ => {}
            }
        }
        let fields_len = u32::from_le_bytes(data[12..16].try_into().unwrap()) as usize;
        let mut body = Decoder { data: &data[(16 + fields_len).div_ceil(8) * 8..], at: 0 };
        for ty in split_signature(&signature).ok_or("unreadable D-Bus signature")? {
            m.body.push(body.value(ty, 0).ok_or_else(|| format!("unreadable {} message body", m.member))?);
        }
        Ok(m)
    }
}

// ---------------------------------------------------------------- the connection

/// Where Farscape's pairing agent is served.
pub const AGENT_PATH: &str = "/farscape/agent";

pub struct Bus {
    socket: UnixStream,
    last_serial: u32,
    /// Bytes read but not yet a whole message.
    unread: Vec<u8>,
    /// Messages that arrived while waiting for a reply, for `next`.
    held: VecDeque<Message>,
    /// The name the bus gave this connection.
    pub unique_name: String,
    /// The PIN the pairing agent gives when BlueZ asks for one.
    pub agent_pin: Option<u32>,
}

impl Bus {
    /// The system bus, where BlueZ is.
    pub fn system() -> Result<Bus, String> {
        let from_env = std::env::var("DBUS_SYSTEM_BUS_ADDRESS").ok().and_then(|a| {
            a.split(';').find_map(|addr| addr.strip_prefix("unix:")?.split(',').find_map(|kv| kv.strip_prefix("path=")).map(str::to_owned))
        });
        let paths = from_env.into_iter().chain(["/run/dbus/system_bus_socket".into(), "/var/run/dbus/system_bus_socket".into()]);
        let mut last_error = None;
        for path in paths {
            match UnixStream::connect(&path) {
                Ok(socket) => return Bus::start(socket),
                Err(e) => last_error = Some(e),
            }
        }
        Err(format!("cannot reach the D-Bus system bus ({}); is Bluetooth (BlueZ) running?", last_error.map_or_else(String::new, |e| e.to_string())))
    }

    fn start(socket: UnixStream) -> Result<Bus, String> {
        let mut bus = Bus { socket, last_serial: 0, unread: Vec::new(), held: VecDeque::new(), unique_name: String::new(), agent_pin: None };
        bus.authenticate()?;
        let hello = bus.call(Message::call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "Hello", vec![]), Duration::from_secs(5))?;
        bus.unique_name = hello.first().and_then(Value::as_str).unwrap_or_default().to_owned();
        Ok(bus)
    }

    /// Prove who we are by the socket's credentials (the EXTERNAL mechanism), naming our user id in hex.
    fn authenticate(&mut self) -> Result<(), String> {
        let failed = |e: std::io::Error| format!("D-Bus sign-in: {e}");
        // SAFETY: getuid cannot fail.
        let uid = unsafe { libc::getuid() };
        self.socket.write_all(format!("\0AUTH EXTERNAL {}\r\n", crate::util::hex(uid.to_string().as_bytes())).as_bytes()).map_err(failed)?;
        self.socket.set_read_timeout(Some(Duration::from_secs(5))).map_err(failed)?;
        let mut line = Vec::new();
        let mut byte = [0u8];
        while !line.ends_with(b"\r\n") {
            self.socket.read_exact(&mut byte).map_err(failed)?;
            line.push(byte[0]);
        }
        if !line.starts_with(b"OK ") {
            return Err(format!("the D-Bus system bus refused Farscape: {}", String::from_utf8_lossy(&line).trim()));
        }
        self.socket.write_all(b"BEGIN\r\n").map_err(failed)
    }

    /// Send a message; returns its serial, which its reply will name.
    pub fn send(&mut self, message: &Message) -> Result<u32, String> {
        self.last_serial += 1;
        self.socket.write_all(&message.encode(self.last_serial)).map_err(|e| format!("D-Bus write: {e}"))?;
        Ok(self.last_serial)
    }

    /// Call a method and wait for its reply. An error reply becomes `Err`, with BlueZ's error names shortened
    /// ("Failed", "AuthenticationFailed").
    pub fn call(&mut self, call: Message, timeout: Duration) -> Result<Vec<Value>, String> {
        let serial = self.send(&call)?;
        let deadline = Instant::now() + timeout;
        loop {
            let Some(m) = self.receive(deadline)? else { return Err(format!("{} timed out", call.member)) };
            if m.reply_to != Some(serial) {
                self.held.push_back(m);
                continue;
            }
            return match m.kind {
                Kind::Error => Err(format!("{} {}", m.error.trim_start_matches("org.bluez.Error."), m.detail()).trim().to_owned()),
                _ => Ok(m.body),
            };
        }
    }

    /// The next message (a signal, or the reply to a call sent with `send`), waiting up to `wait`.
    pub fn next(&mut self, wait: Duration) -> Result<Option<Message>, String> {
        match self.held.pop_front() {
            Some(m) => Ok(Some(m)),
            None => self.receive(Instant::now() + wait),
        }
    }

    /// Forget messages held for `next`.
    pub fn discard_held(&mut self) {
        self.held.clear();
    }

    /// Ask the bus to pass on the signals that match `rule`.
    pub fn add_match(&mut self, rule: &str) -> Result<(), String> {
        let call = Message::call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "AddMatch", vec![Value::Str(rule.into())]);
        self.call(call, Duration::from_secs(5)).map(drop)
    }

    /// Read the next message from the socket, by `deadline`. Method calls to us are answered here.
    fn receive(&mut self, deadline: Instant) -> Result<Option<Message>, String> {
        loop {
            if let Some(len) = Message::length(&self.unread).filter(|&len| self.unread.len() >= len) {
                let bytes: Vec<u8> = self.unread.drain(..len).collect();
                let m = Message::decode(&bytes)?;
                if m.kind == Kind::Call {
                    let answer = self.answer(&m);
                    self.send(&answer)?;
                    continue;
                }
                return Ok(Some(m));
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Ok(None);
            }
            self.socket.set_read_timeout(Some(left)).map_err(|e| format!("D-Bus: {e}"))?;
            let mut buf = [0u8; 4096];
            match self.socket.read(&mut buf) {
                Ok(0) => return Err("the D-Bus connection closed".into()),
                Ok(n) => self.unread.extend_from_slice(&buf[..n]),
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => return Ok(None),
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => return Err(format!("D-Bus read: {e}")),
            }
        }
    }

    /// Answer a method call. The only object served is the pairing agent: it gives BlueZ the PIN when asked and
    /// accepts everything else it is asked to approve, since pairing only happens when the user asked to connect.
    fn answer(&self, call: &Message) -> Message {
        if call.path != AGENT_PATH || call.interface != "org.bluez.Agent1" {
            return Message::error_reply(call, "org.freedesktop.DBus.Error.UnknownMethod", "No such method");
        }
        let pin = self.agent_pin.unwrap_or(123456);
        match call.member.as_str() {
            "RequestPasskey" => Message::reply(call, vec![Value::U32(pin)]),
            "RequestPinCode" => Message::reply(call, vec![Value::Str(format!("{pin:06}"))]),
            _ => Message::reply(call, vec![]),
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn messages_round_trip() {
        let mut call = Message::call("org.bluez", "/org/bluez/hci0/dev_X", "org.bluez.GattCharacteristic1", "WriteValue", vec![
            Value::bytes(&[1, 2, 3]),
            Value::options(vec![("type", Value::Str("request".into())), ("offset", Value::U16(0))]),
        ]);
        let bytes = call.encode(7);
        assert_eq!(Message::length(&bytes), Some(bytes.len()));
        let back = Message::decode(&bytes).unwrap();
        call.serial = 7;
        assert_eq!(back, call);
        assert_eq!(back.body[0].as_bytes(), [1, 2, 3]);
        assert_eq!(back.body[1].get("type").and_then(Value::as_str), Some("request"));
        assert_eq!(back.body[1].get("offset").and_then(Value::as_i64), Some(0));
    }

    #[test]
    fn nested_dictionaries_like_get_managed_objects() {
        let device = Value::Array("{sa{sv}}".into(), vec![Value::Entry(
            Box::new(Value::Str("org.bluez.Device1".into())),
            Box::new(Value::options(vec![
                ("Name", Value::Str("MeshCore-x".into())),
                ("RSSI", Value::I16(-60)),
                ("Paired", Value::Bool(true)),
                ("UUIDs", Value::Array("s".into(), vec![])),
                ("ManufacturerData", Value::Array("{qv}".into(), vec![Value::Entry(Box::new(Value::U16(0x59)), Box::new(Value::Variant(Box::new(Value::bytes(&[9])))))])),
            ])),
        )]);
        let objects = Value::Array("{oa{sa{sv}}}".into(), vec![Value::Entry(Box::new(Value::Path("/org/bluez/hci0/dev_A".into())), Box::new(device))]);
        let reply = Message { kind: Kind::Return, reply_to: Some(3), body: vec![objects.clone(), Value::Struct(vec![Value::F64(1.5), Value::U64(9)])], ..Default::default() };
        let back = Message::decode(&reply.encode(9)).unwrap();
        assert_eq!(back.body[0], objects);
        let props = back.body[0].get("/org/bluez/hci0/dev_A").unwrap().get("org.bluez.Device1").unwrap();
        assert_eq!(props.get("RSSI").and_then(Value::as_i64), Some(-60));
        assert_eq!(props.get("Paired").and_then(Value::as_bool), Some(true));
        assert_eq!(back.body[1], Value::Struct(vec![Value::F64(1.5), Value::U64(9)]));
    }

    #[test]
    fn malformed_messages_are_refused_not_followed() {
        let ok = Message::call("a.b", "/", "a.b", "M", vec![Value::Str("x".into())]).encode(1);
        let mut long_string = ok.clone();
        let body_at = ok.len() - 6;
        long_string[body_at..body_at + 4].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(Message::decode(&long_string).is_err());
        let mut big_endian = ok.clone();
        big_endian[0] = b'B';
        assert!(Message::decode(&big_endian).is_err());
        assert_eq!(split_signature("a{sv}(ii)y"), Some(vec!["a{sv}", "(ii)", "y"]));
        assert_eq!(split_signature("a{sv"), None);
    }

    /// A private bus for tests, if dbus-daemon is installed: its socket path, and the daemon (stopped on drop).
    pub(crate) struct TestBus {
        pub socket: std::path::PathBuf,
        daemon: std::process::Child,
        dir: std::path::PathBuf,
    }

    impl TestBus {
        pub fn start() -> Option<TestBus> {
            // Plain characters only: anything else in a D-Bus address must be escaped.
            static STARTED: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
            let n = STARTED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!("farscape-dbus-{}-{n}", std::process::id()));
            std::fs::create_dir_all(&dir).ok()?;
            let socket = dir.join("bus");
            let daemon = std::process::Command::new("dbus-daemon").arg("--session").arg(format!("--address=unix:path={}", socket.display())).arg("--nofork")
                .stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().ok()?;
            let t = Instant::now();
            while !socket.exists() && t.elapsed() < Duration::from_secs(5) {
                std::thread::sleep(Duration::from_millis(20));
            }
            Some(TestBus { socket, daemon, dir })
        }

        pub fn connect(&self) -> Bus {
            Bus::start(UnixStream::connect(&self.socket).unwrap()).unwrap()
        }
    }

    impl Drop for TestBus {
        fn drop(&mut self) {
            let _ = self.daemon.kill();
            let _ = self.daemon.wait();
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn a_real_bus_carries_calls_signals_and_agent_requests() {
        let Some(test_bus) = TestBus::start() else { return eprintln!("dbus-daemon is not installed: skipped") };
        let mut agent = test_bus.connect();
        let agent_name = agent.unique_name.clone();
        assert!(agent_name.starts_with(':'));
        agent.agent_pin = Some(4321);
        let mut app = test_bus.connect();
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let s = stop.clone();
        // The agent's side answers calls while it waits for messages, as the link thread does.
        let serving = std::thread::spawn(move || {
            while !s.load(std::sync::atomic::Ordering::Relaxed) {
                agent.next(Duration::from_millis(20)).unwrap();
            }
            agent
        });
        let ask = |member: &str| Message::call(&agent_name, AGENT_PATH, "org.bluez.Agent1", member, vec![Value::Path("/org/bluez/hci0/dev_A".into())]);
        assert_eq!(app.call(ask("RequestPasskey"), Duration::from_secs(2)).unwrap(), [Value::U32(4321)]);
        assert_eq!(app.call(ask("RequestPinCode"), Duration::from_secs(2)).unwrap(), [Value::Str("004321".into())]);
        assert_eq!(app.call(ask("RequestAuthorization"), Duration::from_secs(2)).unwrap(), []);
        let elsewhere = Message::call(&agent_name, "/somewhere", "org.example", "Poke", vec![]);
        assert!(app.call(elsewhere, Duration::from_secs(2)).unwrap_err().contains("UnknownMethod"));
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        let mut agent = serving.join().unwrap();

        // Signals reach those who asked for them.
        app.add_match("type='signal',interface='org.freedesktop.DBus.Properties',path='/char'").unwrap();
        // The bus's own NameAcquired signal, sent after Hello, is not what this test is about.
        app.discard_held();
        let changed = |path: &str| Message {
            kind: Kind::Signal,
            path: path.into(),
            interface: "org.freedesktop.DBus.Properties".into(),
            member: "PropertiesChanged".into(),
            body: vec![Value::Str("org.bluez.GattCharacteristic1".into()), Value::options(vec![("Value", Value::bytes(&[5, 6]))]), Value::Array("s".into(), vec![])],
            ..Default::default()
        };
        agent.send(&changed("/other")).unwrap();
        agent.send(&changed("/char")).unwrap();
        let got = app.next(Duration::from_secs(2)).unwrap().expect("the signal");
        assert_eq!((got.kind, got.path.as_str(), got.body[1].get("Value").map(Value::as_bytes)), (Kind::Signal, "/char", Some(vec![5, 6])));
        assert_eq!(app.next(Duration::from_millis(200)).unwrap(), None, "the other path's signal wasn't asked for");
    }
}
