//! Mixer, Strudel and Day Mix settings, kept here so every browser that opens this Farscape shares them.
//! Each item has a key and the revision it was last changed at, so browsers fetch only what is new and two of them can
//! change different tracks without undoing each other. The page validates every value again when it reads one.
use crate::web::save_json;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::PathBuf;

/// The largest set of changes accepted at once.
pub const MAX_BODY_BYTES: usize = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES: usize = 16 * 1024 * 1024;
const MAX_ITEM_BYTES: usize = 512 * 1024;
const MAX_ITEMS: usize = 5000;
/// Deleted items are remembered this long, so browsers that were away learn of the deletion.
const DELETED_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const KINDS: [&str; 8] = ["song", "mix", "track", "preset", "draft", "library", "daymix", "daymix-tracks"];

/// A deleted item holds null.
pub struct MixerStore { path: PathBuf, revision: u64, items: BTreeMap<String, (u64, Value)> }

impl MixerStore {
    pub fn open(path: PathBuf) -> Self {
        let mut store = MixerStore { path, revision: 0, items: BTreeMap::new() };
        let Ok(bytes) = std::fs::read(&store.path) else { return store };
        match serde_json::from_slice::<Value>(&bytes).ok().and_then(|v| parse(&v)) {
            Some((revision, items)) => { store.revision = revision; store.items = items; }
            // Keep an unreadable file for rescue: the next save would replace it.
            None => { let _ = std::fs::rename(&store.path, store.path.with_extension("damaged")); }
        }
        store
    }
    /// What changed after a revision, or everything ("full") for a browser that has nothing or was away too long.
    pub fn reply(&self, since: Option<u64>) -> Value {
        let since = since.filter(|&s| s <= self.revision && s.saturating_add(DELETED_MS) > self.revision);
        let items: Map<String, Value> = self.items.iter()
            .filter(|(_, (revision, value))| since.map_or(!value.is_null(), |s| *revision > s))
            .map(|(key, (_, value))| (key.clone(), value.clone())).collect();
        json!({"revision":self.revision,"full":since.is_none(),"items":items})
    }
    /// Saves {"changes":{key:value}}, where null deletes, all or none of it.
    pub fn save(&mut self, body: &[u8], now_ms: u64) -> Result<u64, &'static str> {
        const INVALID: &str = "Those are not Farscape Mixer settings";
        let mut body: Value = serde_json::from_slice(body).map_err(|_| INVALID)?;
        let Value::Object(changes) = body["changes"].take() else { return Err(INVALID) };
        let revision = now_ms.max(self.revision + 1);
        let mut items = self.items.clone();
        let mut changed = false;
        for (key, value) in changes {
            if key.len() > 400 || !KINDS.contains(&key.split(':').next().unwrap_or("")) { return Err(INVALID); }
            if value.to_string().len() > MAX_ITEM_BYTES { return Err("One of the Mixer settings is too big to save"); }
            if items.get(&key).map_or(value.is_null(), |(_, old)| *old == value) { continue; }
            items.insert(key, (revision, value));
            changed = true;
        }
        if !changed { return Ok(self.revision); }
        items.retain(|_, (at, value)| !value.is_null() || at.saturating_add(DELETED_MS) > revision);
        let size: usize = items.iter().map(|(key, (_, value))| key.len() + value.to_string().len()).sum();
        if items.len() > MAX_ITEMS || size > MAX_TOTAL_BYTES { return Err("Farscape’s Mixer storage is full. Delete some presets"); }
        let saved: Map<String, Value> = items.iter().map(|(key, (at, value))| (key.clone(), json!([at, value]))).collect();
        const FAILED: &str = "Farscape couldn’t save the Mixer settings";
        if let Some(dir) = self.path.parent() { std::fs::create_dir_all(dir).map_err(|_| FAILED)?; }
        save_json(&self.path, &json!({"version":1,"revision":revision,"items":saved})).map_err(|_| FAILED)?;
        self.revision = revision;
        self.items = items;
        Ok(revision)
    }
}
fn parse(value: &Value) -> Option<(u64, BTreeMap<String, (u64, Value)>)> {
    if value["version"] != 1 { return None; }
    let items = value["items"].as_object()?.iter()
        .map(|(key, item)| Some((key.clone(), (item.get(0)?.as_u64()?, item.get(1)?.clone())))).collect::<Option<_>>()?;
    Some((value["revision"].as_u64()?, items))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn items_persist_and_browsers_get_only_what_changed() {
        let dir = std::env::temp_dir().join(format!("farscape-mixer-store-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("web-mixer.json");
        let mut store = MixerStore::open(path.clone());
        assert_eq!(store.reply(None), json!({"revision":0,"full":true,"items":{}}));
        assert_eq!(store.save(br#"{"changes":{"daymix":{"bpm":90},"draft:radio:a:x":"s(\"bd\")"}}"#, 5000), Ok(5000));
        assert_eq!(store.save(br#"{"changes":{"daymix":{"bpm":90}}}"#, 6000), Ok(5000), "nothing new");
        assert_eq!(store.save(br#"{"changes":{"draft:radio:a:x":null}}"#, 100), Ok(5001), "grows even if the clock went back");
        let mut store = MixerStore::open(path.clone());
        assert_eq!(store.reply(Some(5000)), json!({"revision":5001,"full":false,"items":{"draft:radio:a:x":null}}));
        assert_eq!(store.reply(None), json!({"revision":5001,"full":true,"items":{"daymix":{"bpm":90}}}));
        assert_eq!(store.reply(Some(9999))["full"], true, "a browser ahead of a restored host starts again");
        assert_eq!(store.reply(Some(5001))["items"], json!({}));
        for bad in [&b"nope"[..], br#"{"changes":[]}"#, br#"{"changes":{"daymix":1,"other":1}}"#] { assert!(store.save(bad, 9999).is_err()); }
        let big = json!({"changes":{"daymix":"x".repeat(MAX_ITEM_BYTES)}}).to_string();
        assert!(store.save(big.as_bytes(), 9999).is_err());
        assert_eq!(store.reply(None)["revision"], 5001, "rejected saves change nothing");
        store.save(br#"{"changes":{"daymix":2}}"#, 5001 + DELETED_MS).unwrap();
        assert_eq!(store.items.len(), 1, "old deletions are forgotten");
        assert_eq!(store.reply(Some(5000))["full"], true);
        std::fs::write(&path, b"{broken").unwrap();
        assert_eq!(MixerStore::open(path.clone()).reply(None)["revision"], 0);
        assert!(path.with_extension("damaged").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
