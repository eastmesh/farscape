//! Bluetooth LE on macOS, through CoreBluetooth.
//!
//! CoreBluetooth reports everything to a delegate object, on a dispatch queue of our own. The delegate turns each
//! callback into an [`Event`] and posts it to the link's thread, which waits for the ones it needs. Devices are known
//! by the identifier macOS gives them (a UUID, not the radio's address). macOS asks for the PIN itself when the radio
//! wants one.

use super::{looks_like_companion, stopping, uart, Found, Side, Sightings};
use dispatch2::{DispatchQueue, DispatchQueueAttr, DispatchRetained};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, AllocAnyThread, DefinedClass};
use objc2_core_bluetooth::*;
use objc2_foundation::{NSArray, NSData, NSDictionary, NSError, NSNumber, NSString, NSUUID};
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// How long one write may wait for the radio's acknowledgement before the link is given up.
const WRITE_TIMEOUT: Duration = Duration::from_secs(10);

/// What CoreBluetooth told the delegate.
enum Event {
    Power(CBManagerState),
    Seen(Found, Vec<String>),
    Connected,
    ConnectFailed(String),
    Disconnected(Option<String>),
    Services(Result<(), String>),
    Characteristics(Result<(), String>),
    Subscribed(Result<(), String>),
    Value(Vec<u8>),
    Written(Result<(), String>),
}

fn outcome(error: Option<&NSError>) -> Result<(), String> {
    match error {
        Some(e) => Err(e.localizedDescription().to_string()),
        None => Ok(()),
    }
}

struct Inbox {
    events: Mutex<Sender<Event>>,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "FarscapeRadioDelegate"]
    #[ivars = Inbox]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl CBCentralManagerDelegate for Delegate {
        #[unsafe(method(centralManagerDidUpdateState:))]
        fn power_changed(&self, central: &CBCentralManager) {
            self.post(Event::Power(unsafe { central.state() }));
        }

        #[unsafe(method(centralManager:didDiscoverPeripheral:advertisementData:RSSI:))]
        fn discovered(&self, _central: &CBCentralManager, peripheral: &CBPeripheral, advert: &NSDictionary<NSString, AnyObject>, rssi: &NSNumber) {
            // The advertised name is fresher than the one macOS remembers.
            let mut name = unsafe { peripheral.name() }.map(|n| n.to_string()).unwrap_or_default();
            let mut services = Vec::new();
            unsafe {
                if let Some(local) = advert.objectForKey(CBAdvertisementDataLocalNameKey).and_then(|n| n.downcast::<NSString>().ok()) {
                    name = local.to_string();
                }
                if let Some(list) = advert.objectForKey(CBAdvertisementDataServiceUUIDsKey).and_then(|l| l.downcast::<NSArray>().ok()) {
                    services.extend(list.iter().filter_map(|u| u.downcast::<CBUUID>().ok()).map(|u| u.UUIDString().to_string()));
                }
            }
            let id = unsafe { peripheral.identifier() }.UUIDString().to_string();
            self.post(Event::Seen(Found { id, name, rssi: Some(rssi.shortValue()), paired: false }, services));
        }

        #[unsafe(method(centralManager:didConnectPeripheral:))]
        fn connected(&self, _central: &CBCentralManager, _peripheral: &CBPeripheral) {
            self.post(Event::Connected);
        }

        #[unsafe(method(centralManager:didFailToConnectPeripheral:error:))]
        fn connect_failed(&self, _central: &CBCentralManager, _peripheral: &CBPeripheral, error: Option<&NSError>) {
            self.post(Event::ConnectFailed(outcome(error).err().unwrap_or_else(|| "the connection failed".into())));
        }

        #[unsafe(method(centralManager:didDisconnectPeripheral:error:))]
        fn disconnected(&self, _central: &CBCentralManager, _peripheral: &CBPeripheral, error: Option<&NSError>) {
            self.post(Event::Disconnected(outcome(error).err()));
        }
    }

    unsafe impl CBPeripheralDelegate for Delegate {
        #[unsafe(method(peripheral:didDiscoverServices:))]
        fn services(&self, _peripheral: &CBPeripheral, error: Option<&NSError>) {
            self.post(Event::Services(outcome(error)));
        }

        #[unsafe(method(peripheral:didDiscoverCharacteristicsForService:error:))]
        fn characteristics(&self, _peripheral: &CBPeripheral, _service: &CBService, error: Option<&NSError>) {
            self.post(Event::Characteristics(outcome(error)));
        }

        #[unsafe(method(peripheral:didUpdateNotificationStateForCharacteristic:error:))]
        fn subscribed(&self, _peripheral: &CBPeripheral, _characteristic: &CBCharacteristic, error: Option<&NSError>) {
            self.post(Event::Subscribed(outcome(error)));
        }

        #[unsafe(method(peripheral:didUpdateValueForCharacteristic:error:))]
        fn value(&self, _peripheral: &CBPeripheral, characteristic: &CBCharacteristic, error: Option<&NSError>) {
            if error.is_none() {
                if let Some(data) = unsafe { characteristic.value() } {
                    self.post(Event::Value(data.to_vec()));
                }
            }
        }

        #[unsafe(method(peripheral:didWriteValueForCharacteristic:error:))]
        fn written(&self, _peripheral: &CBPeripheral, _characteristic: &CBCharacteristic, error: Option<&NSError>) {
            self.post(Event::Written(outcome(error)));
        }
    }
);

impl Delegate {
    fn new(events: Sender<Event>) -> Retained<Self> {
        let this = Self::alloc().set_ivars(Inbox { events: Mutex::new(events) });
        unsafe { msg_send![super(this), init] }
    }

    fn post(&self, event: Event) {
        if let Ok(events) = self.ivars().events.lock() {
            let _ = events.send(event);
        }
    }
}

/// A CentralManager with its delegate, once Bluetooth is on.
struct Bluetooth {
    manager: Retained<CBCentralManager>,
    delegate: Retained<Delegate>,
    events: Receiver<Event>,
    _queue: DispatchRetained<DispatchQueue>,
}

impl Bluetooth {
    fn start() -> Result<Bluetooth, String> {
        let (post, events) = channel();
        let delegate = Delegate::new(post);
        let queue = DispatchQueue::new("farscape.bluetooth", DispatchQueueAttr::SERIAL);
        let manager = unsafe {
            CBCentralManager::initWithDelegate_queue(CBCentralManager::alloc(), Some(ProtocolObject::from_ref(&*delegate)), Some(&queue))
        };
        let bluetooth = Bluetooth { manager, delegate, events, _queue: queue };
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline {
            let Ok(Event::Power(state)) = bluetooth.events.recv_timeout(Duration::from_millis(200)) else { continue };
            match state {
                CBManagerState::PoweredOn => return Ok(bluetooth),
                CBManagerState::PoweredOff => return Err("Bluetooth is switched off".into()),
                CBManagerState::Unauthorized => {
                    return Err("Farscape may not use Bluetooth – allow it in System Settings › Privacy & Security › Bluetooth".into())
                }
                CBManagerState::Unsupported => return Err("this Mac has no Bluetooth LE".into()),
                _ => {}
            }
        }
        Err("Bluetooth did not become ready".into())
    }

    /// Wait up to `seconds` for the event `pick` accepts, giving up if the link is closed or the radio goes.
    fn until<T>(&self, seconds: u64, stop: &AtomicBool, what: &str, mut pick: impl FnMut(Event) -> Option<Result<T, String>>) -> Result<T, String> {
        let deadline = Instant::now() + Duration::from_secs(seconds);
        while Instant::now() < deadline {
            if stopping(stop) {
                return Err("cancelled".into());
            }
            match self.events.recv_timeout(Duration::from_millis(100)) {
                Ok(Event::ConnectFailed(why)) => return Err(why),
                Ok(Event::Disconnected(why)) => return Err(why.unwrap_or_else(|| "the radio disconnected".into())),
                Ok(event) => {
                    if let Some(result) = pick(event) {
                        return result;
                    }
                }
                Err(_) => {}
            }
        }
        Err(format!("timed out {what}"))
    }
}

pub(super) fn scan(sightings: &Sightings, stop: &AtomicBool) -> Result<(), String> {
    let bluetooth = Bluetooth::start()?;
    unsafe { bluetooth.manager.scanForPeripheralsWithServices_options(None, None) };
    while !stopping(stop) {
        if let Ok(Event::Seen(found, services)) = bluetooth.events.recv_timeout(Duration::from_millis(200)) {
            if looks_like_companion(&found.name, &services) {
                sightings.saw(found);
            }
        }
    }
    unsafe { bluetooth.manager.stopScan() };
    Ok(())
}

fn is(attribute: &CBAttribute, uuid: &str) -> bool {
    unsafe { attribute.UUID().UUIDString() }.to_string().eq_ignore_ascii_case(uuid)
}

pub(super) fn run(id: &str, _pin: u32, side: &Side) -> Result<(), String> {
    let bluetooth = Bluetooth::start()?;
    let identifier = NSUUID::initWithUUIDString(NSUUID::alloc(), &NSString::from_str(id)).ok_or_else(|| format!("{id} is not a macOS Bluetooth identifier"))?;
    let known = unsafe { bluetooth.manager.retrievePeripheralsWithIdentifiers(&NSArray::from_retained_slice(&[identifier])) };
    let radio = known.firstObject().ok_or("macOS doesn't know this radio – scan for it first")?;
    unsafe { radio.setDelegate(Some(ProtocolObject::from_ref(&*bluetooth.delegate))) };
    side.status("Connecting…");
    unsafe { bluetooth.manager.connectPeripheral_options(&radio, None) };
    let result = talk(&bluetooth, &radio, side);
    unsafe { bluetooth.manager.cancelPeripheralConnection(&radio) };
    result
}

fn talk(bluetooth: &Bluetooth, radio: &CBPeripheral, side: &Side) -> Result<(), String> {
    let stop = &side.stop;
    bluetooth.until(30, stop, "connecting", |event| matches!(event, Event::Connected).then_some(Ok(())))?;

    side.status("Discovering services…");
    let service_uuid = unsafe { CBUUID::UUIDWithString(&NSString::from_str(uart::SERVICE)) };
    unsafe { radio.discoverServices(Some(&NSArray::from_retained_slice(&[service_uuid]))) };
    bluetooth.until(20, stop, "discovering services", |event| match event {
        Event::Services(result) => Some(result),
        _ => None,
    })?;
    let service = unsafe { radio.services() }
        .and_then(|list| list.iter().find(|s| is(s, uart::SERVICE)))
        .ok_or("the device has no MeshCore (Nordic UART) service")?;
    unsafe { radio.discoverCharacteristics_forService(None, &service) };
    bluetooth.until(20, stop, "discovering characteristics", |event| match event {
        Event::Characteristics(result) => Some(result),
        _ => None,
    })?;
    let characteristics = unsafe { service.characteristics() }.ok_or("the radio's service has no characteristics")?;
    let find = |uuid: &str| characteristics.iter().find(|c| is(c, uuid)).ok_or("a MeshCore characteristic is missing");
    let to_radio = find(uart::TO_RADIO)?;
    let from_radio = find(uart::FROM_RADIO)?;

    // Subscribing is what makes macOS ask for the PIN, if the radio wants one, so allow time to type it.
    unsafe { radio.setNotifyValue_forCharacteristic(true, &from_radio) };
    bluetooth.until(60, stop, "subscribing", |event| match event {
        Event::Subscribed(result) => Some(result.map_err(|e| format!("cannot subscribe to the radio: {e}"))),
        _ => None,
    })?;
    side.connected();

    // One write in flight at a time: the next waits for the radio to acknowledge the last.
    let mut writing: Option<Instant> = None;
    let mut waiting = std::collections::VecDeque::new();
    while !side.stopping() {
        waiting.extend(side.outgoing());
        if writing.is_none() {
            if let Some(frame) = waiting.pop_front() {
                let data = NSData::with_bytes(&frame);
                unsafe { radio.writeValue_forCharacteristic_type(&data, &to_radio, CBCharacteristicWriteType::WithResponse) };
                writing = Some(Instant::now());
            }
        }
        if writing.is_some_and(|since| since.elapsed() > WRITE_TIMEOUT) {
            return Err("the radio stopped acknowledging writes".into());
        }
        match bluetooth.events.recv_timeout(Duration::from_millis(20)) {
            Ok(Event::Value(frame)) => side.received(frame),
            Ok(Event::Written(result)) => {
                writing = None;
                if let Err(e) = result {
                    side.status(&format!("Write failed: {e}"));
                }
            }
            Ok(Event::Disconnected(why)) => return Err(why.unwrap_or_else(|| "the radio disconnected".into())),
            Ok(_) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return Err("Bluetooth stopped reporting".into()),
        }
    }
    Ok(())
}
