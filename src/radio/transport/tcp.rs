//! Companions reached over TCP: WiFi firmware, or a serial port shared on the network. The frames are marked as on
//! a serial line.

use super::stream::{carry, Stream};
use super::Side;
use std::io::{self, ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

struct Connection(TcpStream);

impl Stream for Connection {
    fn read(&mut self, buf: &mut [u8], wait_ms: u32) -> io::Result<usize> {
        self.0.set_read_timeout(Some(Duration::from_millis(u64::from(wait_ms.max(1)))))?;
        match self.0.read(buf) {
            Ok(0) => Err(io::Error::new(ErrorKind::UnexpectedEof, "the companion closed the connection")),
            Ok(n) => Ok(n),
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => Ok(0),
            Err(e) => Err(e),
        }
    }

    fn write_all(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.0.write_all(bytes)
    }
}

pub(super) fn run(addr: SocketAddr, side: &Side) -> Result<(), String> {
    let stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3)).map_err(|e| format!("TCP {addr}: {e}"))?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).map_err(|e| e.to_string())?;
    // Frames are small and each one waits for an answer: send them at once.
    let _ = stream.set_nodelay(true);
    if side.stopping() {
        return Ok(());
    }
    side.connected();
    carry(&mut Connection(stream), side).map_err(|e| format!("TCP {e}"))
}

#[cfg(test)]
mod tests {
    use super::super::{Link, LinkEvent, Target};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{mpsc::channel, Arc};
    use std::time::Duration;

    #[test]
    fn frames_go_both_ways_and_a_closed_connection_closes_the_link() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let (tx, rx) = channel();
        let link = Link::open(Target::Tcp(listener.local_addr().unwrap()), Arc::new(move |e| drop(tx.send(e))));
        let wait = || rx.recv_timeout(Duration::from_secs(2)).expect("an event");
        assert!(matches!(wait(), LinkEvent::Connected));
        let (mut radio, _) = listener.accept().unwrap();
        radio.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        link.send(vec![1, 2]);
        let mut bytes = [0; 5];
        radio.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"<\x02\x00\x01\x02");
        radio.write_all(b">\x02").unwrap();
        radio.write_all(b"\x00\x03\x04>\x01\x00\x05").unwrap();
        for expected in [vec![3, 4], vec![5]] {
            assert!(matches!(wait(), LinkEvent::Frame(f) if f == expected));
        }
        drop(radio);
        assert!(matches!(wait(), LinkEvent::Closed(Some(why)) if why.contains("closed the connection")));
    }

    #[test]
    fn nobody_listening_closes_the_link_with_the_reason() {
        let addr = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let (tx, rx) = channel();
        let _link = Link::open(Target::Tcp(addr), Arc::new(move |e| drop(tx.send(e))));
        assert!(matches!(rx.recv_timeout(Duration::from_secs(5)).unwrap(), LinkEvent::Closed(Some(why)) if why.starts_with("TCP 127.0.0.1")));
    }
}
