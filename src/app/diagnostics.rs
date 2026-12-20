use super::*;
use serde_json::{json, Value};

#[derive(Default)]
pub(crate) struct Diagnostics {
    radio: Option<[u8; 32]>,
    links: VecDeque<(u64, bool)>,
    samples: VecDeque<(u64, i8, f32)>,
    hops: [u64; 5],
    nodes: HashMap<[u8; 32], u64>,
    packets: u64,
    pub(super) matched: u64,
    pub(super) queued: u64,
    pub(super) duplicates: u64,
    pub(super) accepted: u64,
    pub(super) delivered: u64,
    pub(super) failed: u64,
    pub(super) timeouts: u64,
    pub(super) placements: u64,
    pub(super) rejected: u64,
}
impl Diagnostics {
    pub(super) fn identify(&mut self, key: [u8; 32], since: Option<u64>) {
        if self.radio.is_some_and(|old| old != key) {
            *self = Self::default();
            if let Some(t) = since {
                self.link(t, true);
            }
        }
        self.radio = Some(key);
    }
    pub(super) fn link(&mut self, t: u64, up: bool) {
        if self.links.len() == 16 {
            self.links.pop_front();
        }
        self.links.push_back((t, up));
    }
    pub(super) fn node(&mut self, key: [u8; 32]) {
        if self.nodes.len() < 4096 {
            self.nodes.entry(key).or_insert_with(now);
        }
    }
    pub(super) fn heard(&mut self, raw: &[u8], rssi: i8, snr: f32) {
        self.packets += 1;
        if self.samples.len() == 120 {
            self.samples.pop_front();
        }
        self.samples.push_back((now(), rssi, snr));
        if let Some(p) = Packet::parse(raw).filter(|p| p.flood) {
            self.hops[crate::radio::packet::path_shape(p.path_len).0.min(4)] += 1;
        }
    }
    pub(crate) fn snapshot(&self, app: &App) -> Value {
        json!({"radio":self.radio.map(|k|hex(&k)),"links":self.links,"samples":self.samples,
        "hops":self.hops,"nodes":self.nodes.values().collect::<Vec<_>>(),"packets":self.packets,
        "matched":self.matched,"queued":self.queued,"duplicates":self.duplicates,
        "accepted":self.accepted,"delivered":self.delivered,"failed":self.failed,"timeouts":self.timeouts,
        "placements":self.placements,"rejected":self.rejected,"slots":app.rotation_slots().map(|s|s.len()),
        "extra":app.extra_channels().count()})
    }
}

#[test]
fn samples_are_bounded_and_only_flood_paths_count() {
    let mut d = Diagnostics::default();
    for _ in 0..125 {
        d.heard(&[1, 65, 1, 2], -81, 2.5);
    }
    d.heard(&[2, 0], -65, 1.);
    assert_eq!(d.samples.len(), 120);
    assert_eq!(d.hops, [0, 125, 0, 0, 0]);
    d.identify([1; 32], None);
    d.node([3; 32]);
    d.node([3; 32]);
    assert_eq!(d.nodes.len(), 1);
    d.identify([2; 32], Some(1));
    assert!(d.samples.is_empty() && d.nodes.is_empty());
}
