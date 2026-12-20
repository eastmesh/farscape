//! Host channels are separate from the hardware cache. Only the selected final
//! slots of a radio explicitly configured for rotation may be replaced.
use super::*;
use serde_json::{json, Value};
use std::{io, path::Path};

const HISTORY_LIMIT: usize = 256;
type Secret = [u8; 16];

// Use a fingerprint internally so the log never needs copies of channel keys.
#[derive(Clone)]
pub struct Usage {
    pub time: u64,
    pub slot: u8,
    pub name: String,
    fingerprint: String,
}

fn fingerprint(secret: &Secret) -> String {
    hex(&util::sha256(secret))
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Stage {
    Probe,
    Scan,
    Recheck,
    Drain,
    Verify,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Rotation {
    slot: u8,
    secret: Secret,
    message: Option<u64>, // None for idle filling and rebalancing.
    stage: Stage,
    count: u8,
}

#[derive(Clone, Default)]
pub struct Library {
    pub capacity: Option<u8>,
    pub count: u8,
    pub saved: BTreeMap<[u8; 16], String>,
    pub usage: VecDeque<Usage>,
    placements: BTreeMap<u8, String>,
    due: Option<Instant>,
}

impl Library {
    pub(super) fn load(path: &Path) -> io::Result<Self> {
        let bytes = match std::fs::read(path) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Self::default()),
            result => result?,
        };
        let data: Value = serde_json::from_slice(&bytes)?;
        let invalid = || io::Error::from(io::ErrorKind::InvalidData);
        let count = u8::try_from(data["count"].as_u64().ok_or_else(invalid)?).map_err(|_| invalid())?;
        let mut book = Self { count, ..Self::default() };
        if !data["capacity"].is_null() {
            book.capacity = Some(data["capacity"].as_u64().filter(|n| (1..=255).contains(n)).ok_or_else(invalid)? as u8);
            if book.count == 0 || book.count > book.capacity.unwrap() {
                return Err(invalid());
            }
        }
        for (key, name) in data["saved"].as_object().ok_or_else(invalid)? {
            let secret = util::unhex(key).and_then(|v| v.try_into().ok()).ok_or_else(invalid)?;
            book.saved.insert(secret, name.as_str().ok_or_else(invalid)?.to_owned());
        }
        if let Some(history) = data.get("usage") {
            for row in history.as_array().ok_or_else(invalid)?.iter().rev().take(HISTORY_LIMIT) {
                book.usage.push_front(Usage {
                    time: row["time"].as_u64().ok_or_else(invalid)?,
                    slot: u8::try_from(row["slot"].as_u64().ok_or_else(invalid)?).map_err(|_| invalid())?,
                    name: row["name"].as_str().ok_or_else(invalid)?.into(),
                    fingerprint: row["channel"].as_str().ok_or_else(invalid)?.into(),
                });
            }
        }
        if let Some(slots) = data.get("placements") {
            book.placements = serde_json::from_value(slots.clone())?;
        }
        book.due = book.capacity.map(|_| Instant::now());
        Ok(book)
    }

    fn save(&self, path: &Path) -> io::Result<()> {
        let saved: BTreeMap<_, _> = self.saved.iter().map(|(key, name)| (hex(key), name)).collect();
        let usage: Vec<_> =
            self.usage.iter().map(|u| json!({"time":u.time,"slot":u.slot,"name":u.name,"channel":u.fingerprint})).collect();
        let data = json!({"capacity":self.capacity,"count":self.count,"saved":saved,"usage":usage,"placements":self.placements});
        crate::store::write_private(path, &serde_json::to_vec(&data)?)
    }

    pub fn placed(&self, slot: u8, secret: &Secret) -> bool {
        self.placements.get(&slot).is_some_and(|id| *id == fingerprint(secret))
    }

    // Recency breaks ties, including multiple sends in the same second.
    pub fn rank(&self, secret: &Secret) -> (usize, usize) {
        let id = fingerprint(secret);
        let mut rank = (0, 0);
        for (i, event) in self.usage.iter().enumerate() {
            if event.fingerprint == id {
                rank = (rank.0 + 1, i + 1);
            }
        }
        rank
    }

    pub(super) fn path(key: &[u8; 32]) -> std::path::PathBuf {
        util::data_dir().join(format!("channel-library-{}.json", hex(key)))
    }
}

impl App {
    pub fn rotation_slots(&self) -> Option<std::ops::Range<u8>> {
        let n = self.device.as_ref()?.max_channels;
        (self.library.count > 0 && self.library.count <= n && self.library.capacity == Some(n)).then(|| n - self.library.count..n)
    }

    pub fn managed_slot(&self, index: u8) -> bool {
        self.reserved(index)
            || (self.rotation_slots().is_some()
                && self.channels.iter().any(|ch| ch.idx == index && self.library.placed(index, &ch.secret)))
    }

    pub fn reserved(&self, index: u8) -> bool {
        self.rotation_slots().is_some_and(|slots| slots.contains(&index))
    }

    pub fn extra_channels(&self) -> impl Iterator<Item = (&[u8; 16], &String)> {
        self.library
            .saved
            .iter()
            .filter(|(key, _)| self.library.capacity.is_some() && !self.channels.iter().any(|c| &c.secret == *key))
    }

    fn commit_library(&mut self, book: Library) -> Result<(), &'static str> {
        let key = self.channel_cache_identity.ok_or("Verify the radio first")?;
        if self.library_unreadable {
            return Err("Could not read the channel library. Check the server data folder.");
        }
        book.save(&Library::path(&key)).map_err(|_| "Could not save the channel library")?;
        self.library = book;
        Ok(())
    }

    pub fn configure_rotation(&mut self, count: Option<u8>) -> Result<(), &'static str> {
        let mut book = self.library.clone();
        book.capacity = None;
        if let Some(count) = count {
            if !self.channel_sync_ready() {
                return Err("Wait for all channel slots to be verified");
            }
            let n = self.device.as_ref().unwrap().max_channels;
            if count == 0 || count > n {
                return Err("Choose a slot count between one and the radio capacity");
            }
            book.count = count;
            book.placements.retain(|slot, _| *slot < n);
            // Make a durable copy before the first write, even on a full radio.
            for ch in self.channels.iter().filter(|ch| ch.idx >= n - count && ch.idx < n) {
                book.saved.insert(ch.secret, ch.name.clone());
            }
            book.capacity = Some(n);
        }
        book.due = book.capacity.map(|_| Instant::now());
        self.commit_library(book)
    }

    pub fn save_extra(&mut self, name: &str, secret: [u8; 16]) -> Result<(), &'static str> {
        if self.rotation_slots().is_none() {
            return Err("Enable slot rotation first");
        }
        if name.is_empty() || name.len() > 31 || name.contains('\0') {
            return Err("Use a channel name of 1–31 bytes");
        }
        if self.library.saved.contains_key(&secret) || self.channels.iter().any(|c| c.secret == secret) {
            return Err("That channel is already available");
        }
        let mut book = self.library.clone();
        book.saved.insert(secret, name.to_string());
        book.due = Some(Instant::now());
        self.commit_library(book)
    }

    pub fn forget_extra(&mut self, secret: [u8; 16]) -> Result<(), &'static str> {
        if self.channels.iter().any(|c| c.secret == secret && self.reserved(c.idx)) {
            return Err("This channel is loaded. Disable rotation before forgetting its saved copy.");
        }
        let mut book = self.library.clone();
        book.saved.remove(&secret).ok_or("Channel not found")?;
        let id = fingerprint(&secret);
        book.usage.retain(|event| event.fingerprint != id);
        book.placements.retain(|_, channel| *channel != id);
        self.commit_library(book)
    }

    fn persist_activity(&mut self) {
        if let Some(identity) = self.channel_cache_identity {
            if self.library.save(&Library::path(&identity)).is_err() {
                self.note("Could not save channel usage and slot assignments".into());
            }
        }
    }

    pub(super) fn record_send(&mut self, slot: u8, secret: Secret) {
        if self.rotation_slots().is_none() {
            return;
        }
        let Some(ch) = self.channels.iter().find(|c| c.idx == slot && c.secret == secret) else { return };
        let event = Usage { slot, time: now(), name: ch.name.clone(), fingerprint: fingerprint(&secret) };
        self.library.usage.push_back(event);
        if self.library.usage.len() > HISTORY_LIMIT {
            self.library.usage.pop_front();
        }
        // Don't bounce a rarely used channel out between consecutive messages.
        self.library.due = Some(Instant::now() + Duration::from_secs(30));
        self.persist_activity();
    }

    pub(super) fn reconcile_placement(&mut self, index: u8) {
        let actual = self.channels.iter().find(|c| c.idx == index).map(|ch| ch.secret);
        if self.library.placements.contains_key(&index) && !actual.is_some_and(|key| self.library.placed(index, &key)) {
            self.library.placements.remove(&index);
            self.persist_activity();
        }
        if actual.is_none() && self.rotation_slots().is_some() {
            self.library.due = Some(Instant::now());
        }
    }

    // Every empty slot is eligible, in ascending order. Only the last N
    // slots may ever have an occupant replaced, even if we placed it.
    fn destination_slot(&self) -> Option<u8> {
        let slots = self.rotation_slots()?;
        if let Some(free) = (0..slots.end).find(|i| !self.channels.iter().any(|ch| ch.idx == *i)) {
            return Some(free);
        }
        self.channels
            .iter()
            .filter(|ch| slots.contains(&ch.idx) && self.library.saved.contains_key(&ch.secret))
            .min_by_key(|ch| self.library.rank(&ch.secret))
            .map(|ch| ch.idx)
    }

    fn worth_loading(&self, slot: u8, secret: &Secret) -> bool {
        self.channels.iter().find(|c| c.idx == slot).is_none_or(|ch| self.library.rank(secret).0 > self.library.rank(&ch.secret).0)
    }

    pub(super) fn maintain_channels(&mut self, instant: Instant) {
        if !self.library.due.is_some_and(|t| instant >= t)
            || !self.connected()
            || self.syncing
            || self.session.busy()
            || self.session.queued().next().is_some()
            || !self.channel_sync_ready()
        {
            return;
        }
        self.library.due = None;
        let Some(slot) = self.destination_slot() else { return };
        let Some(secret) = self.extra_channels().map(|(key, _)| *key).max_by_key(|key| self.library.rank(key)) else { return };
        if self.worth_loading(slot, &secret) {
            let (request, purpose) = self.prepare_slot(slot, secret, None, None);
            self.ask(request, purpose);
        }
    }

    fn prepare_slot(&self, slot: u8, secret: Secret, message: Option<u64>, loaded: Option<u8>) -> (Request, Purpose) {
        let stage = if loaded.is_some() { Stage::Probe } else { Stage::Scan };
        let first = loaded.unwrap_or_else(|| (slot + 1) % self.library.capacity.unwrap());
        (Request::GetChannel(first), Purpose::Rotate(Rotation { slot, secret, message, stage, count: self.library.count }))
    }

    pub(super) fn channel_send(&self, secret: Secret, timestamp: u32, text: &str, id: u64) -> Option<(Request, Purpose)> {
        let loaded = self.channels.iter().find(|c| c.secret == secret && self.confirmed_channels.contains(&c.idx));
        if self.rotation_slots().is_none() || !self.library.saved.contains_key(&secret) {
            let request = Request::SendChannelText { index: loaded?.idx, timestamp, text: text.into() };
            return Some((request, Purpose::Send(ChatKey::Channel(secret), id)));
        }
        if !self.channel_sync_ready() {
            return None;
        }
        // Even if every reserved slot now holds an unknown channel, search
        // for a matching key elsewhere before declining the send.
        let slot = self.destination_slot().unwrap_or(self.rotation_slots()?.start);
        Some(self.prepare_slot(slot, secret, Some(id), loaded.map(|ch| ch.idx)))
    }

    pub(super) fn rotation_valid(&self, op: Rotation, request: &Request) -> bool {
        if op.stage == Stage::Verify {
            return true;
        }
        if !self.channel_sync_ready()
            || self.rotation_slots().is_none()
            || op.count != self.library.count
            || !self.library.saved.contains_key(&op.secret)
        {
            return false;
        }
        if let Request::SetChannel { index, .. } = request {
            return op.slot == *index
                && self.destination_slot() == Some(*index)
                && (op.message.is_some() || self.worth_loading(*index, &op.secret));
        }
        true
    }

    pub(super) fn fail_rotation(&mut self, op: Rotation) {
        if let Some(id) = op.message {
            self.set_status(ChatKey::Channel(op.secret), id, Status::Failed);
        }
    }

    fn slot_ready(&mut self, op: Rotation, index: u8) {
        let key = ChatKey::Channel(op.secret);
        if let Some(id) = op.message {
            if let Some(m) = self.msg_ref(key, id) {
                let send = Request::SendChannelText { index, timestamp: m.ts, text: m.text.clone() };
                self.session.put_back(send, Purpose::Send(key, id));
            }
        } else {
            self.library.due = Some(Instant::now());
        }
    }

    // Preflight, drain, write and readback share the normal serialized queue.
    // Finish each operation before a later send can change the same slot.
    pub(super) fn rotation_reply(&mut self, mut op: Rotation, request: Request, reply: Reply) {
        let slot = op.slot;
        let secret = op.secret;
        if !matches!(request, Request::SetChannel { .. }) && !self.rotation_valid(op, &request) {
            // A setting may have changed with a fetch already on the wire.
            // The radio has popped that message, so it still needs delivery.
            if let Reply::Message(m) = reply {
                self.on_message(m);
                self.fetch_messages();
            }
            self.fail_rotation(op);
            return;
        }
        match (request, reply) {
            (Request::GetChannel(asked), Reply::Channel { index, name, secret: found }) if index == asked => {
                let present = !name.is_empty() || found != [0; 16];
                let current = self.channels.iter().find(|c| c.idx == index);
                let changed = current.map_or(present, |c| c.name != name || c.secret != found);
                if op.stage == Stage::Verify || changed {
                    self.on_channel(index, name, found);
                }
                if present && found == secret {
                    if op.stage == Stage::Verify {
                        self.diagnostics.placements += 1;
                        self.library.placements.insert(index, fingerprint(&secret));
                        self.persist_activity();
                    }
                    self.slot_ready(op, index);
                } else if op.stage == Stage::Verify {
                    // A radio that acknowledges writes but leaves the slot
                    // empty must not trigger an endless automatic write loop.
                    self.library.due = None;
                    self.diagnostics.rejected += 1;
                    self.note(format!("Channel slot {slot} failed verification"));
                    self.fail_rotation(op);
                } else if op.stage == Stage::Probe || (op.stage == Stage::Scan && index != slot) {
                    let previous = if op.stage == Stage::Probe { slot } else { index };
                    op.stage = Stage::Scan;
                    self.session.put_back(Request::GetChannel((previous + 1) % self.library.capacity.unwrap()), Purpose::Rotate(op));
                } else if op.stage == Stage::Recheck {
                    // A second client may have edited the slot during the drain.
                    if changed {
                        self.fail_rotation(op);
                        self.note(format!("Slot {index} changed during channel preparation"));
                    } else {
                        self.write_slot(op);
                    }
                } else {
                    // Re-evaluate after the full scan. Another queued send
                    // may have filled the original candidate in the meantime.
                    let candidate = self.destination_slot();
                    if (present && !self.library.saved.contains_key(&found) && self.reserved(slot)) || candidate.is_none() {
                        self.note("Reserved slot changed outside Farscape. Apply the slot count again to save its contents.".into());
                        self.fail_rotation(op);
                        return;
                    }
                    op.slot = candidate.unwrap();
                    if op.message.is_none() && !self.worth_loading(op.slot, &secret) {
                        return;
                    }
                    op.stage = Stage::Drain;
                    self.session.put_back(Request::NextMessage, Purpose::Rotate(op));
                }
            }
            (Request::NextMessage, Reply::Message(m)) => {
                self.on_message(m);
                self.session.put_back(Request::NextMessage, Purpose::Rotate(op));
            }
            (Request::NextMessage, Reply::ChannelData) => self.session.put_back(Request::NextMessage, Purpose::Rotate(op)),
            (Request::NextMessage, Reply::NoMoreMessages) => {
                op.stage = Stage::Recheck;
                self.session.put_back(Request::GetChannel(slot), Purpose::Rotate(op));
            }
            (Request::SetChannel { .. }, Reply::Ok) => {
                op.stage = Stage::Verify;
                self.session.put_back(Request::GetChannel(slot), Purpose::Rotate(op));
            }
            _ => {
                self.fail_rotation(op);
                self.note(format!("Channel slot {slot} could not be prepared"));
            }
        }
    }

    fn write_slot(&mut self, op: Rotation) {
        let name = self.library.saved[&op.secret].clone();
        self.session.put_back(Request::SetChannel { index: op.slot, name, secret: op.secret }, Purpose::Rotate(op));
    }
}
