//! Companions on a USB serial port, at 115200 baud, 8 data bits, no parity, one stop bit and no flow control. The
//! port is driven directly: termios on Linux and macOS, the Win32 communications API on Windows.

use super::stream::{carry, Stream};
use super::Side;

/// The serial ports a companion may be on, as (port, description), sorted by port.
pub fn list_ports() -> Vec<(String, String)> {
    let mut ports = os::list_ports();
    ports.sort();
    ports
}

pub(super) fn run(port: &str, side: &Side) -> Result<(), String> {
    side.status(&format!("Opening {port}…"));
    let mut stream = os::Port::open(port).map_err(|e| format!("{port}: {e}"))?;
    side.connected();
    carry(&mut stream, side)
}

#[cfg(unix)]
mod os {
    use super::Stream;
    use std::ffi::CString;
    use std::io::{Error, ErrorKind, Result};

    pub struct Port {
        fd: libc::c_int,
    }

    impl Port {
        pub fn open(path: &str) -> Result<Port> {
            let path = CString::new(path).map_err(|_| Error::from(ErrorKind::InvalidInput))?;
            // SAFETY: `path` is a valid C string; the descriptor is owned by `Port` from here and closed on drop.
            let fd = unsafe { libc::open(path.as_ptr(), libc::O_RDWR | libc::O_NOCTTY | libc::O_NONBLOCK | libc::O_CLOEXEC) };
            if fd < 0 {
                return Err(Error::last_os_error());
            }
            let port = Port { fd };
            port.configure()?;
            Ok(port)
        }

        fn configure(&self) -> Result<()> {
            let check = |r: libc::c_int| if r == 0 { Ok(()) } else { Err(Error::last_os_error()) };
            // SAFETY: `self.fd` is an open descriptor, and `tio` is filled in by tcgetattr before it is changed.
            unsafe {
                // Keep other programs off the port while it is ours.
                libc::ioctl(self.fd, libc::TIOCEXCL as _);
                let mut tio: libc::termios = std::mem::zeroed();
                check(libc::tcgetattr(self.fd, &mut tio))?;
                libc::cfmakeraw(&mut tio);
                tio.c_cflag |= libc::CLOCAL | libc::CREAD;
                tio.c_cflag &= !(libc::CRTSCTS | libc::CSTOPB | libc::PARENB);
                tio.c_iflag &= !(libc::IXON | libc::IXOFF | libc::IXANY);
                // Reads return at once with whatever has arrived; `poll` does the waiting.
                tio.c_cc[libc::VMIN] = 0;
                tio.c_cc[libc::VTIME] = 0;
                check(libc::cfsetispeed(&mut tio, libc::B115200))?;
                check(libc::cfsetospeed(&mut tio, libc::B115200))?;
                check(libc::tcsetattr(self.fd, libc::TCSANOW, &tio))?;
                // Drop anything left over from before.
                libc::tcflush(self.fd, libc::TCIOFLUSH);
            }
            Ok(())
        }

        /// Wait up to `ms` for the port to be ready for `events`; whether it is.
        fn wait(&self, events: libc::c_short, ms: i32) -> Result<bool> {
            let mut p = libc::pollfd { fd: self.fd, events, revents: 0 };
            // SAFETY: one valid pollfd.
            if unsafe { libc::poll(&mut p, 1, ms) } < 0 {
                let e = Error::last_os_error();
                return if e.kind() == ErrorKind::Interrupted { Ok(false) } else { Err(e) };
            }
            if p.revents & (libc::POLLHUP | libc::POLLERR | libc::POLLNVAL) != 0 {
                return Err(Error::new(ErrorKind::BrokenPipe, "the device was disconnected"));
            }
            Ok(p.revents & events != 0)
        }
    }

    impl Stream for Port {
        fn read(&mut self, buf: &mut [u8], wait_ms: u32) -> Result<usize> {
            if !self.wait(libc::POLLIN, wait_ms as i32)? {
                return Ok(0);
            }
            // SAFETY: reads at most `buf.len()` bytes into `buf`.
            match unsafe { libc::read(self.fd, buf.as_mut_ptr().cast(), buf.len()) } {
                n if n > 0 => Ok(n as usize),
                // Readable with nothing to read: the device has gone.
                0 => Err(Error::new(ErrorKind::BrokenPipe, "the device was disconnected")),
                _ => match Error::last_os_error() {
                    e if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::Interrupted) => Ok(0),
                    e => Err(e),
                },
            }
        }

        fn write_all(&mut self, mut bytes: &[u8]) -> Result<()> {
            while !bytes.is_empty() {
                // SAFETY: writes at most `bytes.len()` bytes from `bytes`.
                let n = unsafe { libc::write(self.fd, bytes.as_ptr().cast(), bytes.len()) };
                if n < 0 {
                    let e = Error::last_os_error();
                    if !matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::Interrupted) {
                        return Err(e);
                    }
                    if !self.wait(libc::POLLOUT, 2000)? {
                        return Err(Error::new(ErrorKind::TimedOut, "the device stopped taking data"));
                    }
                    continue;
                }
                bytes = &bytes[n as usize..];
            }
            Ok(())
        }
    }

    impl Drop for Port {
        fn drop(&mut self) {
            // SAFETY: the descriptor is ours and closed once.
            unsafe { libc::close(self.fd) };
        }
    }

    /// USB serial devices (ttyACM for USB CDC radios, ttyUSB for USB-to-serial chips), described by the USB
    /// device's maker and product names.
    #[cfg(target_os = "linux")]
    pub fn list_ports() -> Vec<(String, String)> {
        let Ok(entries) = std::fs::read_dir("/sys/class/tty") else { return Vec::new() };
        entries
            .flatten()
            .filter_map(|entry| {
                let name = entry.file_name().into_string().ok()?;
                if !name.starts_with("ttyACM") && !name.starts_with("ttyUSB") {
                    return None;
                }
                // The names are on the USB device, one level up for ttyACM and two for ttyUSB.
                let device = entry.path().join("device");
                let usb = |file: &str| {
                    ["..", "../.."].iter().find_map(|up| std::fs::read_to_string(device.join(up).join(file)).ok()).map(|s| s.trim().to_owned()).unwrap_or_default()
                };
                let description = format!("{} {}", usb("manufacturer"), usb("product")).trim().to_owned();
                Some((format!("/dev/{name}"), description))
            })
            .collect()
    }

    /// Call-out devices, leaving out the Mac's own Bluetooth and debug ports.
    #[cfg(not(target_os = "linux"))]
    pub fn list_ports() -> Vec<(String, String)> {
        let Ok(entries) = std::fs::read_dir("/dev") else { return Vec::new() };
        entries
            .flatten()
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.starts_with("cu.") && !name.contains("Bluetooth") && !name.contains("debug-console"))
            .map(|name| (format!("/dev/{name}"), String::new()))
            .collect()
    }
}

#[cfg(windows)]
mod os {
    use super::Stream;
    use std::io::{Error, ErrorKind, Result};
    use windows::core::{HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Devices::Communication::{
        GetCommState, PurgeComm, SetCommState, SetCommTimeouts, COMMTIMEOUTS, DCB, NOPARITY, ONESTOPBIT, PURGE_RXCLEAR, PURGE_TXCLEAR,
    };
    use windows::Win32::Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, HANDLE};
    use windows::Win32::Storage::FileSystem::{CreateFileW, ReadFile, WriteFile, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_MODE, OPEN_EXISTING};
    use windows::Win32::System::Registry::{RegCloseKey, RegEnumValueW, RegOpenKeyExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ};

    fn io_error(e: windows::core::Error) -> Error {
        Error::other(e.message())
    }

    pub struct Port {
        handle: HANDLE,
        /// The read wait the port is set up for, to change it only when it changes.
        wait_ms: u32,
    }

    impl Port {
        pub fn open(name: &str) -> Result<Port> {
            // The device namespace reaches every port, COM10 and above included.
            let path = HSTRING::from(format!(r"\\.\{name}"));
            // SAFETY: plain Win32 calls on a handle owned by `Port` from here, closed on drop.
            let handle = unsafe {
                CreateFileW(&path, (GENERIC_READ | GENERIC_WRITE).0, FILE_SHARE_MODE(0), None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None)
            }
            .map_err(io_error)?;
            let mut port = Port { handle, wait_ms: 0 };
            // SAFETY: `dcb` is filled in by GetCommState before it is changed.
            unsafe {
                let mut dcb = DCB { DCBlength: std::mem::size_of::<DCB>() as u32, ..Default::default() };
                GetCommState(handle, &mut dcb).map_err(io_error)?;
                dcb.BaudRate = 115_200;
                dcb.ByteSize = 8;
                dcb.Parity = NOPARITY;
                dcb.StopBits = ONESTOPBIT;
                // Binary mode (bit 0), DTR on (bits 4-5 = 1) and RTS on (bits 12-13 = 1), with no flow control:
                // some USB radios only send while DTR is set.
                dcb._bitfield = 1 | (1 << 4) | (1 << 12);
                SetCommState(handle, &dcb).map_err(io_error)?;
                let _ = PurgeComm(handle, PURGE_RXCLEAR | PURGE_TXCLEAR);
            }
            port.set_wait(30)?;
            Ok(port)
        }

        /// Make a read return at once with whatever has arrived, or wait up to `ms` for the first byte.
        fn set_wait(&mut self, ms: u32) -> Result<()> {
            let ms = ms.max(1);
            if self.wait_ms != ms {
                let timeouts = COMMTIMEOUTS {
                    ReadIntervalTimeout: u32::MAX,
                    ReadTotalTimeoutMultiplier: u32::MAX,
                    ReadTotalTimeoutConstant: ms,
                    WriteTotalTimeoutMultiplier: 0,
                    WriteTotalTimeoutConstant: 2000,
                };
                // SAFETY: a valid handle and timeouts.
                unsafe { SetCommTimeouts(self.handle, &timeouts) }.map_err(io_error)?;
                self.wait_ms = ms;
            }
            Ok(())
        }
    }

    impl Stream for Port {
        fn read(&mut self, buf: &mut [u8], wait_ms: u32) -> Result<usize> {
            self.set_wait(wait_ms)?;
            let mut n = 0u32;
            // SAFETY: reads at most `buf.len()` bytes into `buf`.
            unsafe { ReadFile(self.handle, Some(buf), Some(&mut n), None) }.map_err(io_error)?;
            Ok(n as usize)
        }

        fn write_all(&mut self, mut bytes: &[u8]) -> Result<()> {
            while !bytes.is_empty() {
                let mut n = 0u32;
                // SAFETY: writes at most `bytes.len()` bytes from `bytes`.
                unsafe { WriteFile(self.handle, Some(bytes), Some(&mut n), None) }.map_err(io_error)?;
                if n == 0 {
                    return Err(Error::new(ErrorKind::TimedOut, "the device stopped taking data"));
                }
                bytes = &bytes[n as usize..];
            }
            Ok(())
        }
    }

    impl Drop for Port {
        fn drop(&mut self) {
            // SAFETY: the handle is ours and closed once.
            let _ = unsafe { CloseHandle(self.handle) };
        }
    }

    /// The ports Windows lists under HARDWARE\DEVICEMAP\SERIALCOMM: each value's data is a port name (COM3) and its
    /// name the driver's device (\Device\USBSER000), whose last part describes it.
    pub fn list_ports() -> Vec<(String, String)> {
        let mut ports = Vec::new();
        let key_name = HSTRING::from(r"HARDWARE\DEVICEMAP\SERIALCOMM");
        let mut key = HKEY::default();
        // SAFETY: the key is closed below; every buffer is passed with its length.
        unsafe {
            if RegOpenKeyExW(HKEY_LOCAL_MACHINE, PCWSTR(key_name.as_ptr()), None, KEY_READ, &mut key).is_err() {
                return ports;
            }
            for index in 0.. {
                let mut name = [0u16; 256];
                let mut name_len = name.len() as u32;
                let mut data = [0u16; 128];
                let mut data_len = std::mem::size_of_val(&data) as u32;
                let found = RegEnumValueW(key, index, Some(PWSTR(name.as_mut_ptr())), &mut name_len, None, None, Some(data.as_mut_ptr().cast()), Some(&mut data_len));
                if found.is_err() {
                    break;
                }
                let port = String::from_utf16_lossy(&data[..data_len as usize / 2]).trim_end_matches('\0').to_owned();
                let device = String::from_utf16_lossy(&name[..name_len as usize]);
                ports.push((port, device.rsplit('\\').next().unwrap_or_default().to_owned()));
            }
            let _ = RegCloseKey(key);
        }
        ports
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::super::{Link, LinkEvent, Target};
    use std::sync::{mpsc::channel, Arc};
    use std::time::Duration;

    /// A pseudo-terminal stands in for the radio's USB port.
    #[test]
    fn frames_cross_a_serial_line() {
        let (mut controller, mut device) = (0, 0);
        // SAFETY: openpty fills in two descriptors, closed at the end of the test.
        assert_eq!(unsafe { libc::openpty(&mut controller, &mut device, std::ptr::null_mut(), std::ptr::null(), std::ptr::null()) }, 0);
        // SAFETY: ttyname returns a C string for an open terminal.
        let path = unsafe { std::ffi::CStr::from_ptr(libc::ttyname(device)) }.to_string_lossy().into_owned();
        let (tx, rx) = channel();
        let link = Link::open(Target::Serial(path.clone()), Arc::new(move |e| drop(tx.send(e))));
        let wait = || rx.recv_timeout(Duration::from_secs(2)).expect("an event");
        assert!(matches!(wait(), LinkEvent::Status(s) if s == format!("Opening {path}…")));
        assert!(matches!(wait(), LinkEvent::Connected));
        link.send(vec![22, 3]);
        let mut got = [0u8; 5];
        let mut read = 0;
        while read < got.len() {
            // SAFETY: reads into the unread part of `got`.
            let n = unsafe { libc::read(controller, got[read..].as_mut_ptr().cast(), got.len() - read) };
            assert!(n > 0, "the request reaches the radio");
            read += n as usize;
        }
        assert_eq!(&got, b"<\x02\x00\x16\x03");
        let answer = b"boot>\x02\x00\x0a\x0b";
        // SAFETY: writes the whole of `answer`.
        assert_eq!(unsafe { libc::write(controller, answer.as_ptr().cast(), answer.len()) }, answer.len() as isize);
        assert!(matches!(wait(), LinkEvent::Frame(f) if f == [0x0a, 0x0b]));
        drop(link);
        assert!(matches!(wait(), LinkEvent::Closed(None)));
        // SAFETY: both descriptors are ours.
        unsafe {
            libc::close(controller);
            libc::close(device);
        }
    }

    #[test]
    fn a_missing_port_closes_the_link_with_the_reason() {
        let (tx, rx) = channel();
        let _link = Link::open(Target::Serial("/dev/no-such-radio".into()), Arc::new(move |e| drop(tx.send(e))));
        let mut why = None;
        while let Ok(e) = rx.recv_timeout(Duration::from_secs(2)) {
            if let LinkEvent::Closed(reason) = e {
                why = reason;
                break;
            }
        }
        assert!(why.is_some_and(|w| w.starts_with("/dev/no-such-radio: ")));
    }
}
