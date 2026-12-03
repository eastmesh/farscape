use super::{LinkEvent, Notify, drain, stopped};
use crate::proto::{SerialDeframer, serial_wrap};
use std::io::{ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::{atomic::AtomicBool, mpsc::Receiver};
use std::time::Duration;

pub(super) fn run(addr: SocketAddr, rx: Receiver<Vec<u8>>, stop: &AtomicBool, notify: &Notify) -> Result<(), String> {
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3)).map_err(|e| format!("TCP {addr}: {e}"))?;
    stream.set_read_timeout(Some(Duration::from_millis(40))).map_err(|e| e.to_string())?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).map_err(|e| e.to_string())?;
    if stopped(stop) { return Ok(()); }
    notify(LinkEvent::Connected);
    let mut decoder = SerialDeframer::default();
    let mut buffer = [0; 1024];
    while !stopped(stop) {
        for frame in drain(&rx) {
            if stopped(stop) { return Ok(()); }
            stream.write_all(&serial_wrap(&frame)).map_err(|e| format!("TCP write: {e}"))?;
        }
        match stream.read(&mut buffer) {
            Ok(0) => return Err("TCP companion closed the connection".into()),
            Ok(n) => decoder.push(&buffer[..n], |frame| notify(LinkEvent::Frame(frame))),
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => {},
            Err(e) => return Err(format!("TCP read: {e}")),
        }
    }
    Ok(())
}
