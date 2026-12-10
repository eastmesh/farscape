//! Frames over a byte stream (USB serial and TCP). The app marks each frame it sends with `<` and the frame's length
//! (two bytes, little-endian); the radio marks the frames it sends with `>`. Anything else on the line, such as text
//! the radio prints while it boots, is skipped.

use super::Side;
use std::io;

/// Longer than any frame the firmware sends, so a stray `>` with a nonsense length after it is passed over.
const MAX_FRAME: usize = 512;

/// A frame marked for sending to the radio.
pub fn wrap(frame: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(frame.len() + 3);
    out.push(b'<');
    out.extend_from_slice(&(frame.len() as u16).to_le_bytes());
    out.extend_from_slice(frame);
    out
}

/// Finds the radio's frames in the bytes as they arrive, however they are split up.
#[derive(Default)]
pub struct Unwrapper {
    pending: Vec<u8>,
}

impl Unwrapper {
    pub fn feed(&mut self, bytes: &[u8], mut frame: impl FnMut(Vec<u8>)) {
        self.pending.extend_from_slice(bytes);
        loop {
            match self.pending.iter().position(|&b| b == b'>') {
                None => return self.pending.clear(),
                Some(start) => drop(self.pending.drain(..start)),
            }
            let Some(&[lo, hi]) = self.pending.get(1..3) else { return };
            let len = usize::from(u16::from_le_bytes([lo, hi]));
            if len == 0 || len > MAX_FRAME {
                // Not the start of a frame after all.
                self.pending.remove(0);
                continue;
            }
            if self.pending.len() < 3 + len {
                return;
            }
            let rest = self.pending.split_off(3 + len);
            let whole = std::mem::replace(&mut self.pending, rest);
            frame(whole[3..].to_vec());
        }
    }
}

/// A connection that carries bytes both ways.
pub trait Stream {
    /// Read what has arrived, waiting up to `wait_ms` for something. 0 means nothing came in time.
    fn read(&mut self, buf: &mut [u8], wait_ms: u32) -> io::Result<usize>;
    fn write_all(&mut self, bytes: &[u8]) -> io::Result<()>;
}

/// Carry frames over `stream` until the link is closed or the stream fails.
pub fn carry(stream: &mut impl Stream, side: &Side) -> Result<(), String> {
    let mut unwrapper = Unwrapper::default();
    let mut buf = [0u8; 1024];
    while !side.stopping() {
        for frame in side.outgoing() {
            stream.write_all(&wrap(&frame)).map_err(|e| format!("write: {e}"))?;
        }
        let n = stream.read(&mut buf, 30).map_err(|e| format!("read: {e}"))?;
        unwrapper.feed(&buf[..n], |f| side.received(f));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unwrap_all(chunks: &[&[u8]]) -> Vec<Vec<u8>> {
        let mut u = Unwrapper::default();
        let mut frames = Vec::new();
        for c in chunks {
            u.feed(c, |f| frames.push(f));
        }
        frames
    }

    #[test]
    fn frames_are_found_among_noise_and_across_reads() {
        assert_eq!(unwrap_all(&[b"boot junk\r\n>\x02", b"\x00\x0a", b"\x0b>\x01\x00\x00"]), [vec![0x0a, 0x0b], vec![0x00]]);
    }

    #[test]
    fn a_stray_marker_is_passed_over() {
        // ">\r\n" reads as a length of 2573, far too long to be a frame.
        assert_eq!(unwrap_all(&[b"ready>\r\n", b">\x01\x00\x07"]), [vec![7]]);
        assert_eq!(unwrap_all(&[b">\x00\x00>\x01\x00\x09"]), [vec![9]], "an empty frame is not a frame");
    }

    #[test]
    fn frames_for_the_radio_are_marked_with_their_length() {
        assert_eq!(wrap(&[1, 2]), b"<\x02\x00\x01\x02");
    }
}
