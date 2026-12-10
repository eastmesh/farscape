//! Bluetooth LE on Windows, through the WinRT `Windows.Devices.Bluetooth` API.
//!
//! Devices are known by their Bluetooth address. Windows pairs with the PIN when asked to, and calls back on its own
//! threads with adverts and notifications.

use super::{looks_like_companion, stopping, Found, LinkEvent, Side, Sightings};
use std::sync::atomic::AtomicBool;
use std::time::Duration;
use windows::core::{Ref, GUID, HSTRING};
use windows::Devices::Bluetooth::Advertisement::{BluetoothLEAdvertisementReceivedEventArgs, BluetoothLEAdvertisementWatcher, BluetoothLEScanningMode};
use windows::Devices::Bluetooth::GenericAttributeProfile::{
    GattCharacteristic, GattClientCharacteristicConfigurationDescriptorValue, GattCommunicationStatus, GattValueChangedEventArgs, GattWriteOption,
};
use windows::Devices::Bluetooth::{BluetoothCacheMode, BluetoothConnectionStatus, BluetoothLEDevice};
use windows::Devices::Enumeration::{DeviceInformationCustomPairing, DevicePairingKinds, DevicePairingRequestedEventArgs, DevicePairingResultStatus};
use windows::Foundation::TypedEventHandler;
use windows::Storage::Streams::{DataReader, DataWriter};

const SERVICE: GUID = GUID::from_u128(0x6e400001_b5a3_f393_e0a9_e50e24dcca9e);
const TO_RADIO: GUID = GUID::from_u128(0x6e400002_b5a3_f393_e0a9_e50e24dcca9e);
const FROM_RADIO: GUID = GUID::from_u128(0x6e400003_b5a3_f393_e0a9_e50e24dcca9e);

fn why(e: windows::core::Error) -> String {
    let text = e.message();
    if text.is_empty() {
        format!("{e:?}")
    } else {
        text
    }
}

/// "AA:BB:CC:DD:EE:FF" for a 48-bit address.
fn address_text(address: u64) -> String {
    (0..6).rev().map(|byte| format!("{:02X}", (address >> (byte * 8)) & 0xFF)).collect::<Vec<_>>().join(":")
}

fn address_value(text: &str) -> Option<u64> {
    let hex = text.replace(':', "");
    (hex.len() == 12).then(|| u64::from_str_radix(&hex, 16).ok()).flatten()
}

pub(super) fn scan(sightings: &Sightings, stop: &AtomicBool) -> Result<(), String> {
    let watcher = BluetoothLEAdvertisementWatcher::new().map_err(why)?;
    // Active scanning asks for the scan response too, which is where many radios put their name.
    watcher.SetScanningMode(BluetoothLEScanningMode::Active).map_err(why)?;
    let seen = sightings.clone();
    let on_advert = TypedEventHandler::<BluetoothLEAdvertisementWatcher, BluetoothLEAdvertisementReceivedEventArgs>::new(
        move |_, args: Ref<BluetoothLEAdvertisementReceivedEventArgs>| {
            let args = args.ok()?;
            let advert = args.Advertisement()?;
            let name = advert.LocalName().map(|n| n.to_string()).unwrap_or_default();
            let services: Vec<String> = advert.ServiceUuids().map(|list| list.into_iter().map(|g| format!("{g:?}")).collect()).unwrap_or_default();
            if looks_like_companion(&name, &services) {
                seen.saw(Found { id: address_text(args.BluetoothAddress()?), name, rssi: args.RawSignalStrengthInDBm().ok(), paired: false });
            }
            Ok(())
        },
    );
    let token = watcher.Received(&on_advert).map_err(why)?;
    watcher.Start().map_err(|e| format!("cannot start scanning (is Bluetooth on?): {}", why(e)))?;
    while !stopping(stop) {
        std::thread::sleep(Duration::from_millis(200));
    }
    let _ = watcher.Stop();
    let _ = watcher.RemoveReceived(token);
    Ok(())
}

pub(super) fn run(id: &str, pin: u32, side: &Side) -> Result<(), String> {
    let address = address_value(id).ok_or_else(|| format!("{id} is not a Bluetooth address"))?;
    side.status("Connecting…");
    let device = BluetoothLEDevice::FromBluetoothAddressAsync(address).map_err(why)?.join().map_err(|e| format!("the radio wasn't found: {}", why(e)))?;
    let result = pair(&device, pin, side).and_then(|()| talk(&device, side));
    let _ = device.Close();
    result
}

/// Pair with the PIN, unless Windows already has a bond with the radio.
fn pair(device: &BluetoothLEDevice, pin: u32, side: &Side) -> Result<(), String> {
    let pairing = device.DeviceInformation().and_then(|info| info.Pairing()).map_err(why)?;
    if pairing.IsPaired().unwrap_or(false) || !pairing.CanPair().unwrap_or(false) {
        return Ok(());
    }
    side.status("Pairing…");
    let custom: DeviceInformationCustomPairing = pairing.Custom().map_err(why)?;
    let pin = HSTRING::from(format!("{pin:06}"));
    let on_request = TypedEventHandler::<DeviceInformationCustomPairing, DevicePairingRequestedEventArgs>::new(move |_, args: Ref<DevicePairingRequestedEventArgs>| {
        let args = args.ok()?;
        if args.PairingKind()? == DevicePairingKinds::ProvidePin {
            args.AcceptWithPin(&pin)
        } else {
            args.Accept()
        }
    });
    let token = custom.PairingRequested(&on_request).map_err(why)?;
    let kinds = DevicePairingKinds::ConfirmOnly | DevicePairingKinds::ProvidePin | DevicePairingKinds::ConfirmPinMatch;
    let outcome = custom.PairAsync(kinds).map_err(why).and_then(|op| op.join().map_err(why)).and_then(|r| r.Status().map_err(why));
    let _ = custom.RemovePairingRequested(token);
    match outcome? {
        DevicePairingResultStatus::Paired | DevicePairingResultStatus::AlreadyPaired => Ok(()),
        other => Err(format!("pairing failed ({other:?}) – check the PIN")),
    }
}

fn talk(device: &BluetoothLEDevice, side: &Side) -> Result<(), String> {
    side.status("Discovering services…");
    // Uncached, so a radio whose firmware changed is read afresh.
    let services = device.GetGattServicesForUuidWithCacheModeAsync(SERVICE, BluetoothCacheMode::Uncached).map_err(why)?.join().map_err(why)?;
    let status = services.Status().map_err(why)?;
    if status != GattCommunicationStatus::Success {
        return Err(format!("cannot read the radio's services ({status:?}) – is it in range?"));
    }
    let service = services.Services().map_err(why)?.GetAt(0).map_err(|_| "the device has no MeshCore (Nordic UART) service".to_string())?;
    let characteristic = |uuid: GUID| -> Result<GattCharacteristic, String> {
        let found = service.GetCharacteristicsForUuidAsync(uuid).map_err(why)?.join().map_err(why)?;
        found.Characteristics().map_err(why)?.GetAt(0).map_err(|_| "a MeshCore characteristic is missing".to_string())
    };
    let to_radio = characteristic(TO_RADIO)?;
    let from_radio = characteristic(FROM_RADIO)?;

    let notify = side.notifier();
    let on_value = TypedEventHandler::<GattCharacteristic, GattValueChangedEventArgs>::new(move |_, args: Ref<GattValueChangedEventArgs>| {
        let buffer = args.ok()?.CharacteristicValue()?;
        let mut frame = vec![0u8; buffer.Length()? as usize];
        DataReader::FromBuffer(&buffer)?.ReadBytes(&mut frame)?;
        notify(LinkEvent::Frame(frame));
        Ok(())
    });
    let token = from_radio.ValueChanged(&on_value).map_err(why)?;
    let result = subscribe(&from_radio).and_then(|()| {
        side.connected();
        exchange(device, &to_radio, side)
    });
    let _ = from_radio.RemoveValueChanged(token);
    result
}

fn subscribe(from_radio: &GattCharacteristic) -> Result<(), String> {
    let status = from_radio
        .WriteClientCharacteristicConfigurationDescriptorAsync(GattClientCharacteristicConfigurationDescriptorValue::Notify)
        .map_err(why)?
        .join()
        .map_err(why)?;
    if status != GattCommunicationStatus::Success {
        return Err(format!("cannot subscribe to the radio ({status:?})"));
    }
    Ok(())
}

/// Write frames to the radio, one at a time and each acknowledged, until the link is closed or the radio goes.
fn exchange(device: &BluetoothLEDevice, to_radio: &GattCharacteristic, side: &Side) -> Result<(), String> {
    while !side.stopping() {
        if device.ConnectionStatus().is_ok_and(|s| s == BluetoothConnectionStatus::Disconnected) {
            return Err("the radio disconnected".into());
        }
        for frame in side.outgoing() {
            let writer = DataWriter::new().map_err(why)?;
            writer.WriteBytes(&frame).map_err(why)?;
            let buffer = writer.DetachBuffer().map_err(why)?;
            let written = to_radio.WriteValueWithResultAndOptionAsync(&buffer, GattWriteOption::WriteWithResponse).and_then(|op| op.join());
            match written {
                Ok(r) if r.Status().ok() == Some(GattCommunicationStatus::Success) => {}
                Ok(r) => side.status(&format!("Write failed: {:?}", r.Status().ok())),
                Err(e) => return Err(format!("write failed: {}", why(e))),
            }
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_are_written_and_read_back() {
        assert_eq!(address_text(0x0000_AABB_CCDD_EEFF), "AA:BB:CC:DD:EE:FF");
        assert_eq!(address_value("AA:BB:CC:DD:EE:FF"), Some(0xAABB_CCDD_EEFF));
        assert_eq!(address_value("AA:BB"), None);
    }
}
