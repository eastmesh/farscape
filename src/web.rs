use crate::{app::{App, ChatKey, Conn, Outcome}, radio::{kind, protocol::{channel_text_limit, MAX_ROOM_POST_BYTES, MAX_TEXT_BYTES}, transport::{self, Target, Scanner}}};
use crate::mixer_store::MixerStore;
use serde_json::{Value, json};
use std::{collections::HashMap, io::Read, net::{IpAddr, SocketAddr}, sync::Arc, time::Duration};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

fn channel_preference_id(seed: &[u8;32], secret: &[u8;16]) -> String {
    let mut input=b"farscape-channel-preference-v1\0".to_vec(); input.extend_from_slice(secret);
    crate::util::hex(&crate::util::hmac_sha256(seed,&input))
}
fn contact_preference_id(seed: &[u8;32], key: &[u8;32]) -> String {
    let mut input=b"farscape-contact-preference-v1\0".to_vec(); input.extend_from_slice(key);
    crate::util::hex(&crate::util::hmac_sha256(seed,&input))
}
fn preference_seed(path:&std::path::Path) -> std::io::Result<[u8;32]> {
    match std::fs::read(path) {
        Ok(bytes)=>if let Ok(seed)=<[u8;32]>::try_from(bytes) { return Ok(seed) },
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
        Err(e)=>return Err(e),
    }
    // Missing, or cut short by power loss while it was first written (so no preference can have been
    // stored under it): make a new one. Written whole and renamed into place, so it is never partial.
    let mut seed=[0u8;32];getrandom::fill(&mut seed).map_err(|e|std::io::Error::other(e.to_string()))?;
    let tmp=path.with_extension("new");
    let mut opts=std::fs::OpenOptions::new();opts.write(true).create(true).truncate(true);
    #[cfg(unix)] {use std::os::unix::fs::OpenOptionsExt;opts.mode(0o600);}
    let result=(||{ use std::io::Write; let mut f=opts.open(&tmp)?; f.write_all(&seed)?; f.sync_all()?; std::fs::rename(&tmp,path) })();
    if result.is_err(){let _=std::fs::remove_file(&tmp);}
    result.map(|_|seed)
}
fn message_time(m: &crate::app::Message) -> u64 { if m.ts == 0 { m.recv } else { u64::from(m.ts) } }

fn web_message(id: usize, m: &crate::app::Message) -> Value {
    let timestamp = message_time(m);
    json!([id,timestamp,if m.out {"You"} else {&m.author},m.text,m.id,format!("{:?}",m.status),m.snr,m.out,m.recv])
}

fn contact_kind(kind: u8) -> Option<&'static str> {
    match kind { kind::COMPANION => Some("dm"), kind::ROOM => Some("room"), _ => None }
}

/// Companions whose messages are kept but who are no longer on the radio's contact list (the radio dropped them, for
/// example to make room for new contacts), in a fixed order. They stay listed so their conversations are not lost.
fn history_only_contacts(app: &App) -> Vec<[u8; 32]> {
    let mut keys: Vec<[u8; 32]> = app.chats.iter().filter_map(|(key, chat)| match key {
        ChatKey::Contact(pk) if !chat.msgs.is_empty() && app.contact(pk).is_none() && !app.is_blocked_contact(pk) => Some(*pk),
        _ => None,
    }).collect();
    keys.sort();
    keys
}

/// A conversation kept after the radio dropped its contact stays a room if it was one, so it keeps its place and look.
fn history_kind(app: &App, pk: &[u8; 32]) -> &'static str {
    if app.known_kind(pk) == Some(kind::ROOM) { "room" } else { "dm" }
}

/// Everything the read-only e-reader page shows, using the same conversation ids as the main page.
fn kindle_snapshot<'a>(app: &'a App, ids: &mut HashMap<ChatKey, usize>) -> crate::kindle::Snapshot<'a> {
    use crate::app::Status;
    use crate::kindle::{Entry, Kind, Snapshot, Track};
    let mut conversations: Vec<(ChatKey, Kind)> = app.channels.iter().map(|c| (ChatKey::Channel(c.secret), Kind::Channel)).collect();
    conversations.extend(app.extra_channels().map(|(secret,_)| (ChatKey::Channel(*secret), Kind::Channel)));
    conversations.extend(app.contacts.iter().filter(|c| !app.is_blocked_contact(&c.pubkey)).filter_map(|c| {
        let kind = match contact_kind(c.kind)? { "room" => Kind::Room, _ => Kind::Dm };
        Some((ChatKey::Contact(c.pubkey), kind))
    }));
    conversations.extend(history_only_contacts(app).into_iter().map(|pk| (ChatKey::Contact(pk), if history_kind(app, &pk) == "room" { Kind::Room } else { Kind::Dm })));
    let mut snap = Snapshot { connection: match &app.conn {Conn::Connected=>"Connected",Conn::Disconnected=>"Disconnected",Conn::Connecting(_)=>"Connecting"}, tracks: Vec::new(), entries: Vec::new() };
    for (key, kind) in conversations {
        let next = ids.len(); let id = *ids.entry(key).or_insert(next);
        snap.tracks.push(Track { id, name: app.chat_title(&key), kind });
        for m in app.chats.get(&key).into_iter().flat_map(|c| &c.msgs).filter(|m| !app.is_blocked(&key, m)) {
            // Outgoing messages are only marked when they fail.
            let status = (m.out && m.status == Status::Failed).then_some("Failed");
            let delivery = m.out.then_some(match m.status { Status::Pending => "Sending", Status::Sent | Status::Received => "Sent", Status::Delivered(_) => "Delivered", Status::Failed => "Failed" });
            snap.entries.push(Entry { track: id, time: message_time(m), id: m.id, author: &m.author, text: &m.text, out: m.out, status, delivery });
        }
    }
    snap
}

/// Validate an "add contact" request: 64 hex digit public key, optional name, and a companion, room, repeater or sensor.
/// A business card sent with a new contact: `meshcore://` and the hex of its advert, read and checked here rather
/// than trusting the page's reading of it. Any of MeshCore's four contact types can be added.
fn parse_contact_card_link(v: &Value) -> Option<Result<(crate::radio::packet::ContactCard, Vec<u8>), &'static str>> {
    let link = v["card"].as_str()?.trim();
    let raw = link.strip_prefix("meshcore://").filter(|h| h.len() <= 512).and_then(crate::util::unhex);
    let Some(card) = raw.as_deref().and_then(crate::radio::packet::read_contact_card) else { return Some(Err("That is not a valid MeshCore contact card")) };
    if !matches!(card.kind, kind::COMPANION | kind::REPEATER | kind::ROOM | kind::SENSOR) { return Some(Err("That kind of contact can’t be added")); }
    Some(Ok((card, raw.unwrap_or_default())))
}

fn parse_new_contact(v: &Value) -> Result<([u8;32], String, u8), &'static str> {
    let pk: [u8;32] = v["key"].as_str().map(str::trim).filter(|k|k.len()==64).and_then(crate::util::unhex)
        .and_then(|b|b.try_into().ok()).filter(|k|*k!=[0u8;32]).ok_or("Enter the contact's public key: 64 hexadecimal digits")?;
    let kind = match v["type"].as_str().unwrap_or("dm") { "dm" => kind::COMPANION, "room" => kind::ROOM, "repeater" => kind::REPEATER, "sensor" => kind::SENSOR, _ => return Err("Choose companion, room server, repeater or sensor") };
    let name = v["name"].as_str().unwrap_or("").trim();
    if name.len() > 31 || name.chars().any(char::is_control) { return Err("That name is too long for the radio, or has characters it can’t use"); }
    let name = if name.is_empty() { crate::util::hex(&pk[..4]) } else { name.to_string() };
    Ok((pk, name, kind))
}

/// An action's largest body: room for a bulk change to every contact a radio can hold (about 67 bytes a key).
const MAX_ACTION_BYTES: usize = 40_000;
/// The most contacts one bulk change takes.
const MAX_BULK: usize = 500;

/// Whether an action asks for the conversation's message history to be deleted too.
fn clear_history_too(v: &Value) -> bool { v["clearHistory"].as_bool() == Some(true) }

fn confirmed(v: &Value, expected: &str) -> bool { v["confirm"].as_str() == Some(expected) }

/// A contact's public key from an action's `key`: 64 hexadecimal digits.
fn contact_key(v: &Value) -> Option<[u8;32]> {
    v["key"].as_str().map(str::trim).filter(|k|k.len()==64).and_then(crate::util::unhex).and_then(|b|b.try_into().ok())
}

/// The contact an action names, by its key or by its chat's id (`destination`).
fn key_or_chat_contact(v: &Value, ids: &HashMap<ChatKey, usize>) -> Option<[u8;32]> {
    contact_key(v).or_else(|| {
        let id = v["destination"].as_u64()?;
        match ids.iter().find(|(_, i)| **i as u64 == id)?.0 { ChatKey::Contact(pk) => Some(*pk), ChatKey::Channel(_) => None }
    })
}

fn contact_type(kind: u8) -> &'static str {
    match kind { kind::COMPANION=>"companion", kind::REPEATER=>"repeater", kind::ROOM=>"room", kind::SENSOR=>"sensor", _=>"unknown" }
}

/// One change applied to many contacts (or heard nodes) at once from Settings → Contacts. Contacts the change
/// does not apply to (already a favourite, no route to reset, gone from the radio) are skipped. Returns how many changed.
fn bulk_contact_change(app: &mut App, value: &Value) -> Result<usize, &'static str> {
    let keys: Vec<[u8;32]> = value["keys"].as_array().ok_or("Select some contacts")?.iter()
        .filter_map(|k| k.as_str().filter(|k| k.len()==64).and_then(crate::util::unhex).and_then(|b| b.try_into().ok())).collect();
    if keys.is_empty() {return Err("Select some contacts");}
    if keys.len() > MAX_BULK {return Err("Select fewer contacts");}
    let mut changed = 0;
    match value["change"].as_str().unwrap_or("") {
        change @ ("favourite" | "unfavourite") => {
            let on = change == "favourite";
            for pk in keys { if app.contact(&pk).is_some_and(|c| (c.is_favourite()) != on) && app.set_favourite(pk,on) {changed += 1;} }
        }
        "reset-route" => for pk in keys {
            if app.contact(&pk).is_some_and(|c| c.path.is_known()) && app.reset_contact_path(pk) {changed += 1;}
        },
        "remove" => {
            if !confirmed(value,"REMOVE") {return Err("Contact removal requires confirmation");}
            for pk in keys {
                let Some(name) = app.contact(&pk).map(|c| c.name.clone()) else { continue };
                app.remove_contact(pk,&name);
                if clear_history_too(value) {app.clear_history(ChatKey::Contact(pk));}
                changed += 1;
            }
        }
        "clear-history" => {
            if !confirmed(value,"CLEAR") {return Err("Deleting message history requires confirmation");}
            for pk in keys { if app.clear_history(ChatKey::Contact(pk)) > 0 {changed += 1;} }
        }
        "add" => for pk in keys { if app.contact(&pk).is_none() && app.add_discovered(pk) {changed += 1;} },
        "dismiss" => for pk in keys { if app.discovered.iter().any(|d| d.pubkey == pk) {app.dismiss_discovered(pk); changed += 1;} },
        _ => return Err("Unknown bulk change"),
    }
    Ok(changed)
}

/// Settings → Contacts: every contact on the radio (repeaters and sensors included), the nodes it heard advertising
/// without adding, how full it is, and the rules it adds new contacts by.
fn contacts_json(app: &App, ids: &mut HashMap<ChatKey, usize>) -> Value {
    let mut entry = |c: &crate::radio::Contact, saved: bool| {
        let id = (saved && contact_kind(c.kind).is_some()).then(|| { let next=ids.len(); *ids.entry(ChatKey::Contact(c.pubkey)).or_insert(next) });
        let hops = c.path.hops();
        let messages = app.chats.get(&ChatKey::Contact(c.pubkey)).map_or(0, |h| h.msgs.len());
        json!({"key":crate::util::hex(&c.pubkey),"name":c.name,"type":contact_type(c.kind),"favourite":c.is_favourite(),"route":c.path.describe(),"hops":hops,
               "lastAdvert":c.last_advert,"lat":c.lat,"lon":c.lon,"id":id,"messages":messages,"blocked":app.is_blocked_contact(&c.pubkey),
               "login":(c.kind == kind::REPEATER).then(|| app.remotes.get(&c.pubkey).map_or("out", |r| if r.busy.is_some() {"pending"} else if r.logged_in == Some(true) {"admin"} else if r.logged_in.is_some() {"guest"} else {"out"}))})
    };
    // Message history kept for channels and contacts no longer on the radio, newest first, so it can be deleted.
    let mut histories: Vec<_> = app.chats.iter().filter(|(k, h)| !h.msgs.is_empty() && match k {
        ChatKey::Channel(secret) => !app.library.saved.contains_key(secret) && !app.channels.iter().any(|ch| &ch.secret == secret),
        ChatKey::Contact(pk) => app.contact(pk).is_none(),
    }).map(|(k, h)| {
        let last = h.msgs.iter().max_by_key(|m| m.recv);
        json!({"history":crate::store::key_str(k),"kind":if matches!(k, ChatKey::Channel(_)) {"channel"} else {"contact"},"name":app.chat_title(k),
               "messages":h.msgs.len(),"last":last.map(|m| m.recv),"preview":last.map(|m| m.text.chars().take(80).collect::<String>())})
    }).collect();
    histories.sort_by_key(|h| std::cmp::Reverse(h["last"].as_u64()));
    let contacts: Vec<_> = app.contacts.iter().map(|c| entry(c, true)).collect();
    let heard: Vec<_> = app.discovered.iter().filter(|d| app.contact(&d.pubkey).is_none()).map(|c| entry(c, false)).collect();
    // Contacts that left the radio, newest first: the server keeps every contact the radio has had, so these can be
    // added back under the same name and type.
    let mut removed: Vec<_> = app.known.iter().filter(|k| k.removed.is_some() && app.contact(&k.pubkey).is_none()).map(|k| {
        let (at, by) = k.removed.clone().unwrap_or_default();
        let messages = app.chats.get(&ChatKey::Contact(k.pubkey)).map_or(0, |h| h.msgs.len());
        json!({"key":crate::util::hex(&k.pubkey),"name":k.name,"type":contact_type(k.kind),"removedAt":at,"removedBy":by,"messages":messages})
    }).collect();
    removed.sort_by_key(|r| std::cmp::Reverse(r["removedAt"].as_u64()));
    // Everything blocked, by key (named as well as Farscape can) and by the names senders post under.
    let blocked_keys: Vec<_> = app.blocked_keys.iter().map(|pk| json!({"key":crate::util::hex(pk),"name":app.name_of(pk)})).collect();
    json!({"connected":app.connected() && app.me.is_some(),"contacts":contacts,"heard":heard,"histories":histories,"removed":removed,
           "blocked":{"keys":blocked_keys,"names":app.blocked_names},"keepChats":app.keep_chats,
           "max":app.device.as_ref().map(|d|d.max_contacts),
           "manualAdd":app.me.as_ref().map(|m|m.manual_add_contacts != 0),
           "autoadd":app.autoadd.map(|(config,hops)|json!({"config":config,"hops":hops}))})
}

/// The name and full key of the node whose public key starts with `prefix`, if Farscape knows one.
fn node_by_prefix(app: &App, prefix: &[u8]) -> Option<(String, [u8; 32])> {
    if prefix.is_empty() { return None; }
    if let Some(me) = app.me.as_ref().filter(|m| m.pubkey.starts_with(prefix)) { return Some((format!("{} (this companion)", me.name), me.pubkey)); }
    app.contacts.iter().chain(&app.discovered).find(|c| c.pubkey.starts_with(prefix)).map(|c| (c.name.clone(), c.pubkey))
        .or_else(|| app.known.iter().find(|k| k.pubkey.starts_with(prefix)).map(|k| (k.name.clone(), k.pubkey)))
}

/// A frequency, bandwidth, spreading factor and coding rate as a repeater's `radio` setting writes them.
fn radio_setting(freq_khz: u32, bw_hz: u32, sf: u8, cr: u8) -> String {
    let trim = |n: f64, places: usize| { let t = format!("{n:.places$}"); if t.contains('.') { t.trim_end_matches('0').trim_end_matches('.').to_string() } else { t } };
    format!("{},{},{sf},{cr}", trim(f64::from(freq_khz) / 1000.0, 3), trim(f64::from(bw_hz) / 1000.0, 2))
}

/// The repeater admin page: one repeater, what Farscape has read from it, its console and the login.
/// How each change asked for went: "waiting", "done", or "failed" with the reason. A change too old to remember is
/// left out.
fn changes_json(app: &App, ids: &[u64]) -> Value {
    let list: Vec<Value> = app.changes.iter().filter(|c| ids.contains(&c.id)).map(|c| match &c.outcome {
        Outcome::Waiting => json!({"id":c.id,"label":c.label,"state":"waiting"}),
        Outcome::Done => json!({"id":c.id,"label":c.label,"state":"done"}),
        Outcome::Failed(why) => json!({"id":c.id,"label":c.label,"state":"failed","error":why}),
    }).collect();
    json!({"changes":list})
}

fn repeater_json(app: &App, pk: &[u8; 32], remembered: bool) -> Value {
    use crate::repeater::{role_name, shown_command, LineKind};
    let contact = app.contact(pk);
    let remote = app.remotes.get(pk);
    let admin = app.admins.get(pk);
    let login_state = match remote { Some(r) if r.busy.is_some() => "pending", Some(r) if r.logged_in.is_some() => "in", _ => "out" };
    let logged_in = remote.and_then(|r| r.logged_in);
    let status = admin.and_then(|a| a.status.as_ref()).map(|(at, s)| {
        let mut v = crate::repeater::status_json(s);
        v["at"] = json!(at);
        v
    });
    // Automatic readings: how often and when next, and how many are kept (the page reads them from /api/repeater-history).
    let watch = app.watches.get(pk).map(|w| json!({"every":w.every_hours,"next":w.next(),"lastTry":w.last_try,"error":w.last_error,"collecting":w.collecting,
        "count":w.samples.len(),"newest":w.samples.back().map(|s| s.at)}));
    let neighbours = admin.and_then(|a| a.neighbours.as_ref()).map(|(at, total, list)| json!({"at":at,"total":total,"list":list.iter().map(|n| json!({
        "prefix":crate::util::hex(&n.prefix),"name":node_by_prefix(app,&n.prefix).map(|n| n.0),"heardAgo":n.heard_ago,"snr":n.snr})).collect::<Vec<_>>()}));
    let acl = admin.and_then(|a| a.acl.as_ref()).map(|(at, list)| json!({"at":at,"list":list.iter().map(|e| json!({
        "prefix":crate::util::hex(&e.prefix),"name":node_by_prefix(app,&e.prefix).map(|n| n.0),"key":node_by_prefix(app,&e.prefix).map(|n| crate::util::hex(&n.1)),"permissions":e.permissions,"role":role_name(e.permissions)})).collect::<Vec<_>>()}));
    let settings: serde_json::Map<String, Value> = admin.map(|a| a.readings.iter().map(|(k, r)| (k.clone(), json!({"value":r.value,"error":r.error,"at":r.at}))).collect()).unwrap_or_default();
    // How far the repeater's clock is from this computer's, in seconds, as last read.
    let clock = admin.and_then(|a| a.readings.get("clock")).and_then(|r| Some((r.at, crate::repeater::read_clock(r.value.as_deref()?)?)))
        .map(|(at, time)| json!({"at":at,"offset":time as i64 - at as i64}));
    let console: Vec<_> = admin.map(|a| a.console.iter().map(|l| json!([l.at, match l.kind { LineKind::Command => "command", LineKind::Reply => "reply", LineKind::Note => "note" }, l.text])).collect()).unwrap_or_default();
    let failed: serde_json::Map<String, Value> = admin.map(|a| a.failed.iter().map(|(ask, why)| (ask.key().to_string(), json!(why))).collect()).unwrap_or_default();
    let companion = app.me.as_ref().map(|m| json!({"name":m.name,"lat":m.lat,"lon":m.lon,"radio":radio_setting(m.freq_khz,m.bw_hz,m.sf,m.cr),"tx":m.tx_power,"maxTx":m.max_tx_power}));
    json!({"key":crate::util::hex(pk),"name":contact.map_or_else(|| app.name_of(pk), |c| c.name.clone()),"onRadio":contact.is_some(),
        "isRepeater":contact.is_some_and(|c| c.kind == kind::REPEATER),"favourite":contact.is_some_and(|c| c.is_favourite()),
        "route":contact.map(|c| c.path.describe()),"hops":contact.map(|c| c.path.hops()),"lastAdvert":contact.map(|c| c.last_advert),
        "lat":contact.map(|c| c.lat),"lon":contact.map(|c| c.lon),"connected":app.connected() && app.me.is_some(),
        "login":{"state":login_state,"admin":logged_in == Some(true),"role":remote.and_then(|r| r.role).map(role_name),"error":remote.and_then(|r| r.login_error.clone()),"remembered":remembered},
        "status":status,"telemetry":admin.and_then(|a| a.telemetry.as_ref()).map(|(at, list)| json!({"at":at,"readings":list})),
        "owner":admin.and_then(|a| a.owner.as_ref()).map(|(at, o)| json!({"at":at,"firmware":o.firmware,"name":o.name,"info":o.info})),
        "neighbours":neighbours,"acl":acl,"settings":settings,"clock":clock,"console":console,
        "pending":admin.map(|a| a.pending().map(shown_command).collect::<Vec<_>>()).unwrap_or_default(),
        "asking":admin.map(|a| a.asking.iter().map(|k| k.key()).collect::<Vec<_>>()).unwrap_or_default(),"failed":failed,
        "watch":watch,"defaultPassword":admin.is_some_and(|a| a.default_password),"advancedRead":admin.is_some_and(|a| a.advanced_read),"companion":companion})
}

/// A repeater from an action's `key`, which must be a repeater on the radio.
fn repeater_key(app: &App, v: &Value) -> Result<[u8; 32], &'static str> {
    let pk = contact_key(v).ok_or("Select a repeater")?;
    app.contact(&pk).filter(|c| c.kind == kind::REPEATER).map(|_| pk).ok_or("That repeater is no longer on the radio")
}

/// Where a login's password is kept for this companion: by its own key and the node's.
fn login_slot(app: &App, pk: &[u8; 32]) -> Option<String> {
    app.me.as_ref().map(|me| format!("{}:{}", crate::util::hex(&me.pubkey), crate::util::hex(pk)))
}

/// What /api/state keeps between polls. Every open page asks every 1.5 s, and nearly all of the answer is message
/// history that has not changed, so each conversation's messages are kept as JSON text and made again only when they
/// change.
#[derive(Default)]
struct StateCache {
    messages: HashMap<ChatKey, MessagesJson>,
    preference_ids: HashMap<ChatKey, Option<String>>,
    /// The last few states sent, by tag, with the hash of each conversation's messages in them.
    sent: std::collections::VecDeque<(String, Arc<HashMap<ChatKey, u64>>)>,
}

/// How many states sent are remembered: pages open at once usually have the same one or the one before.
const STATES_REMEMBERED: usize = 8;

#[derive(Default)]
struct MessagesJson {
    id: usize,
    shown: Vec<(u64, crate::app::Status)>,
    json: String,
    hash: u64,
}

/// One conversation in /api/state: its details as JSON and which messages go with them.
struct StateEntry { key: ChatKey, meta: String, hash: u64 }

/// The state, worked out but not yet written as one text: a page that has it already needs only its tag.
struct StateParts { tag: String, rest: String, channels: Vec<StateEntry>, contacts: Vec<StateEntry> }

impl StateParts {
    /// The whole state as JSON. Conversations whose messages are as `known` has them say `"same":true` instead.
    fn body(&self, cache: &StateCache, known: Option<&Arc<HashMap<ChatKey, u64>>>) -> String {
        let same = |e: &StateEntry| known.is_some_and(|k| k.get(&e.key) == Some(&e.hash));
        let entries = || self.channels.iter().chain(&self.contacts);
        let size: usize = entries().map(|e| e.meta.len() + 20 + if same(e) { 0 } else { cache.messages[&e.key].json.len() }).sum();
        let mut out = String::with_capacity(self.rest.len() + size + 64);
        out.push_str(&self.rest);
        out.pop();
        for (name, list) in [("channels", &self.channels), ("contacts", &self.contacts)] {
            out.push_str(",\"");
            out.push_str(name);
            out.push_str("\":[");
            for (i, e) in list.iter().enumerate() {
                if i > 0 { out.push(','); }
                out.push_str(&e.meta);
                out.pop();
                if same(e) { out.push_str(",\"same\":true}"); }
                else { out.push_str(",\"messages\":"); out.push_str(&cache.messages[&e.key].json); out.push('}'); }
            }
            out.push(']');
        }
        out.push('}');
        out
    }
}

impl StateCache {
    /// The conversation's newest messages as a JSON array. Once stored, a message only ever changes its status, so the
    /// ids and statuses of the messages shown say exactly when the text is out of date.
    /// Messages from blocked senders are left out.
    /// Returns a hash of the text, which is kept in `messages`.
    fn messages(&mut self, app: &App, key: ChatKey, id: usize) -> u64 {
        let chat = app.chats.get(&key);
        let newest = || chat.into_iter().flat_map(|c| c.msgs.iter().rev().filter(|m| !app.is_blocked(&key, m)));
        let entry = self.messages.entry(key).or_default();
        let current = entry.id == id && !entry.json.is_empty() && entry.shown.len() == newest().count()
            && newest().zip(&entry.shown).all(|(m, &(i, s))| m.id == i && m.status == s);
        if !current {
            let json = Value::Array(newest().map(|m| web_message(id, m)).collect()).to_string();
            *entry = MessagesJson { id, shown: newest().map(|m| (m.id, m.status)).collect(), hash: hash(json.as_bytes()), json };
        }
        entry.hash
    }

    fn remember(&mut self, state: &StateParts) {
        if self.sent.iter().any(|(tag, _)| *tag == state.tag) { return; }
        if self.sent.len() == STATES_REMEMBERED { self.sent.pop_front(); }
        self.sent.push_back((state.tag.clone(), Arc::new(state.channels.iter().chain(&state.contacts).map(|e| (e.key, e.hash)).collect())));
    }

    /// A conversation's preference id is fixed by the seed and its key, so it is worked out once.
    fn preference_id(&mut self, key: ChatKey, seed: Option<&[u8; 32]>) -> Option<String> {
        self.preference_ids.entry(key).or_insert_with(|| seed.map(|seed| match &key {
            ChatKey::Channel(secret) => channel_preference_id(seed, secret),
            ChatKey::Contact(pk) => contact_preference_id(seed, pk),
        })).clone()
    }
}

/// What the radio can do with channel regions: whether it can send a channel's messages in a region of its own
/// (protocol 8 and later), with no region at all (12 and later), and its default region, if one is set.
fn regions_json(app: &App) -> Value {
    let protocol = app.device.as_ref().map_or(0, |d| d.protocol);
    json!({"supported":protocol>=8,"everywhere":protocol>=12,"default":app.default_scope.as_ref().and_then(|s| s.as_ref().map(|(n,_)| n.as_str()))})
}

/// What /api/state answers: the connection, every channel and companion or room with its newest messages, and the radio.
fn state_parts(app: &App, ids: &mut HashMap<ChatKey, usize>, cache: &mut StateCache, seed: Option<&[u8; 32]>, session: Option<&str>, saved: Option<&Target>, paused: bool) -> StateParts {
    let mut id_of = |key| { let next = ids.len(); *ids.entry(key).or_insert(next) };
    let mut shown = std::collections::HashSet::new();
    let mut channels = Vec::new();
    for ch in &app.channels {
        let key = ChatKey::Channel(ch.secret);
        let (id, chat) = (id_of(key), app.chats.get(&key));
        shown.insert(key);
        let meta = json!({"id":id,"slot":(!app.managed_slot(ch.idx)).then_some(ch.idx),"preferenceId":cache.preference_id(key, seed),"name":app.chat_title(&key),"confirmed":app.channel_confirmed(&ch.secret),"unread":chat.map_or(0,|c| c.unread),"region":app.channel_region(&ch.secret)});
        channels.push(StateEntry { key, meta: meta.to_string(), hash: cache.messages(app, key, id) });
    }
    for (secret,name) in app.extra_channels() {
        let key = ChatKey::Channel(*secret);
        let id = id_of(key);
        shown.insert(key);
        let meta = json!({"id":id,"slot":null,"preferenceId":cache.preference_id(key,seed),"name":name,
            "confirmed":true,"unread":app.chats.get(&key).map_or(0,|c|c.unread),"region":app.channel_region(secret)});
        channels.push(StateEntry { key, meta: meta.to_string(), hash: cache.messages(app, key, id) });
    }
    let mut contacts = Vec::new();
    for c in app.contacts.iter().filter(|c| !app.is_blocked_contact(&c.pubkey)) {
        let Some(kind) = contact_kind(c.kind) else { continue };
        let key = ChatKey::Contact(c.pubkey);
        let (id, chat, remote) = (id_of(key), app.chats.get(&key), app.remotes.get(&c.pubkey));
        shown.insert(key);
        let meta = json!({"id":id,"preferenceId":cache.preference_id(key, seed),"kind":kind,"name":app.chat_title(&key),"favourite":c.is_favourite(),"unread":chat.map_or(0,|c|c.unread),"joined":remote.and_then(|r|r.logged_in).is_some(),"busy":remote.and_then(|r|r.busy),"login_error":remote.and_then(|r|r.login_error.as_deref())});
        contacts.push(StateEntry { key, meta: meta.to_string(), hash: cache.messages(app, key, id) });
    }
    for pk in history_only_contacts(app) {
        let key = ChatKey::Contact(pk);
        let (id, chat) = (id_of(key), app.chats.get(&key));
        shown.insert(key);
        let meta = json!({"id":id,"preferenceId":cache.preference_id(key, seed),"kind":history_kind(app, &pk),"name":app.chat_title(&key),"unread":chat.map_or(0,|c|c.unread),"joined":false,"busy":null,"login_error":null,"onRadio":false});
        contacts.push(StateEntry { key, meta: meta.to_string(), hash: cache.messages(app, key, id) });
    }
    cache.messages.retain(|key, _| shown.contains(key));
    let radio = app.me.as_ref().map(|m| json!({"name":m.name,"frequency":m.freq_khz,"bandwidth":m.bw_hz,"sf":m.sf,"cr":m.cr,"power":m.tx_power,"maxPower":m.max_tx_power,"lat":m.lat,"lon":m.lon,"repeat":app.device.as_ref().and_then(|d| d.repeat),"clock":app.device_clock.map(|(t,_)|t)}));
    let channel_limit = channel_text_limit(app.me.as_ref().map_or("",|m|m.name.as_str()));
    let rest = json!({"connection":match &app.conn {Conn::Connected=>"Connected",Conn::Disconnected=>"Disconnected",Conn::Connecting(_)=>"Connecting"},"channelSyncReady":app.channel_sync_ready(),"preferenceSession":session,"radioIdentity":app.me.as_ref().map(|m|crate::util::hex(&m.pubkey)),"radio":radio,"remembered":saved.is_some(),"link":link_json(app,saved,paused),"limit":channel_limit,"limits":{"dm":MAX_TEXT_BYTES,"room":MAX_ROOM_POST_BYTES,"channel":channel_limit},"regions":regions_json(app)});
    let rest = rest.to_string();
    let tag = {
        use std::hash::Hasher;
        let (mut h, mut size) = (std::hash::DefaultHasher::new(), rest.len());
        h.write(rest.as_bytes());
        for list in [&channels, &contacts] {
            h.write_usize(list.len());
            for e in list { h.write(e.meta.as_bytes()); h.write_u64(e.hash); size += e.meta.len(); }
        }
        format!("\"{:016x}-{size:x}\"", h.finish())
    };
    StateParts { tag, rest, channels, contacts }
}

fn encode_target(t: &Target) -> Value {
    match t {
        Target::Tcp(a) => json!({"kind":"tcp","endpoint":a.to_string()}),
        Target::Serial(p) => json!({"kind":"serial","endpoint":p}),
        Target::Ble{id,name,pin} => json!({"kind":"ble","endpoint":id,"name":name,"pin":pin}),
    }
}
/// A companion for the Connection page: how it is reached, without its Bluetooth PIN.
fn describe_target(t: &Target) -> Value {
    match t {
        Target::Tcp(a) => json!({"kind":"tcp","endpoint":a.to_string()}),
        Target::Serial(p) => json!({"kind":"serial","endpoint":p}),
        Target::Ble{id,name,..} => json!({"kind":"ble","endpoint":id,"name":name}),
    }
}

/// What the Connection page shows about the link: its state, the companion it reaches (or last reached), the saved
/// companion this service reconnects to, and the connected radio's identity, hardware and battery.
fn link_json(app: &App, saved: Option<&Target>, paused: bool) -> Value {
    let (status, detail) = match &app.conn { Conn::Connected => ("Connected", None), Conn::Connecting(s) => ("Connecting", Some(s.as_str())), Conn::Disconnected => ("Disconnected", None) };
    let device = app.device.as_ref().map(|d| json!({"model":d.model,"version":d.version,"build":d.build_date,"protocol":d.protocol,"maxContacts":d.max_contacts,"maxChannels":d.max_channels}));
    let battery = app.batt.filter(|_| app.connected()).map(|(mv, used, total)| json!({"mv":mv,"usedKb":used,"totalKb":total}));
    json!({"status":status,"detail":detail,"target":app.target.as_ref().map(describe_target),"since":app.connected_since,"lastError":app.last_error,
           "saved":saved.map(describe_target),"autoReconnect":saved.is_some() && !paused,
           "node":app.me.as_ref().filter(|_| app.connected()).map(|m| json!({"name":m.name,"key":crate::util::hex(&m.pubkey)})),
           "device":device.filter(|_| app.connected()),"battery":battery})
}

fn decode_target(v: &Value) -> Option<Target> {
    let e=v["endpoint"].as_str().filter(|s| !s.is_empty() && !s.contains('\0'))?;
    match v["kind"].as_str()? {
        "tcp" => e.parse::<SocketAddr>().ok().filter(|a|a.port()!=0 && !a.ip().is_unspecified()).map(Target::Tcp),
        "serial" => Some(Target::Serial(e.into())),
        "ble" => Some(Target::Ble{id:e.into(),name:v["name"].as_str()?.into(),pin:v["pin"].as_u64().filter(|&n|n<=999999)? as u32}),
        _=>None,
    }
}
fn save_target(path:&std::path::Path, target:Option<&Target>) -> std::io::Result<()> {
    save_json(path, &target.map(encode_target).unwrap_or(Value::Null))
}
pub(crate) fn save_json(path:&std::path::Path, value:&Value) -> std::io::Result<()> {
    use std::io::Write;
    let tmp=path.with_extension("new");
    let mut opts=std::fs::OpenOptions::new(); opts.write(true).create_new(true);
    #[cfg(unix)] {use std::os::unix::fs::OpenOptionsExt; opts.mode(0o600);}
    // A save cut short before its rename (power loss) leaves the temporary file behind: clear it,
    // or every later save would fail. create_new still never writes through an existing file or link.
    let mut f=match opts.open(&tmp) {
        Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists => { std::fs::remove_file(&tmp)?; opts.open(&tmp)? }
        other => other?,
    };
    let result=(||{ f.write_all(value.to_string().as_bytes())?; f.sync_all()?; std::fs::rename(&tmp,path) })();
    if result.is_err(){let _=std::fs::remove_file(tmp);} result
}
/// The largest settings profile the server keeps: custom notification sounds travel inside it.
const MAX_PROFILE_BYTES: usize = 32 * 1024 * 1024;
/// The most named profiles the server keeps.
const MAX_PROFILES: usize = 100;
/// A profile the browser saved to the server, shared by every browser that loads it. Only its outline is checked here;
/// the page validates each value again when it loads one, as it does for a file.
fn shared_profile(value:Value) -> Result<Value, &'static str> {
    if value["format"] != "farscape-profile" || value["version"] != 1 || !value["settings"].is_object() {
        return Err("That is not a Farscape profile");
    }
    Ok(value)
}
/// A profile's name as typed, trimmed: up to 40 characters (100 bytes) and no control characters.
fn profile_name(raw:&str) -> Option<String> {
    let name=raw.trim();
    (!name.is_empty() && name.chars().count()<=40 && name.len()<=100 && !name.chars().any(char::is_control)).then(|| name.to_owned())
}
/// Each named profile is its own file, named by the hex of its name so any name is a safe file name.
fn profile_path(dir:&std::path::Path, name:&str) -> std::path::PathBuf { dir.join(format!("{}.json",crate::util::hex(name.as_bytes()))) }
fn list_profiles(dir:&std::path::Path) -> Vec<Value> {
    let mut list: Vec<(String,u64)> = std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|entry| {
        let file=entry.file_name().into_string().ok()?;
        let name=String::from_utf8(crate::util::unhex(file.strip_suffix(".json")?)?).ok().and_then(|n|profile_name(&n))?;
        let saved=entry.metadata().ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
        Some((name,saved))
    }).collect();
    list.sort_by_key(|(name,_)|name.to_lowercase());
    list.into_iter().map(|(name,saved)|json!({"name":name,"saved":saved})).collect()
}
/// Saves, or with `delete` removes, a named profile from the body {"name", "profile"} or {"name", "delete": true}.
fn update_profile(dir:&std::path::Path, body:&[u8]) -> Result<(), &'static str> {
    let mut value: Value = serde_json::from_slice(body).map_err(|_| "That file isn’t a Farscape profile")?;
    let name=value["name"].as_str().and_then(profile_name).ok_or("Give the profile a name of up to 40 characters")?;
    let path=profile_path(dir,&name);
    if value["delete"] == true {
        return match std::fs::remove_file(&path) { Ok(()) => Ok(()), Err(e) if e.kind()==std::io::ErrorKind::NotFound => Err("No profile has that name"), Err(_) => Err("Farscape couldn’t delete the profile") };
    }
    let profile=shared_profile(value["profile"].take())?;
    if !path.exists() && list_profiles(dir).len()>=MAX_PROFILES { return Err("Farscape already keeps 100 profiles; delete one first"); }
    std::fs::create_dir_all(dir).map_err(|_| "Farscape couldn’t save the profile")?;
    save_json(&path,&profile).map_err(|_| "Farscape couldn’t save the profile")
}

/// The largest synced layout the server keeps (track layout, timeline views, groups and emojis).
const MAX_LAYOUT_BYTES: usize = 4 * 1024 * 1024;
/// The layout that browsers which turned on layout sync share. Each save gets a new revision, which only grows (it is
/// the save's time in milliseconds, or one more than the last), so a browser can tell whether it has the latest.
/// Only the outline is checked here; the page validates every value again when it applies one, as it does for a file.
fn synced_layout(path:&std::path::Path) -> Option<Value> {
    let bytes=std::fs::read(path).ok().filter(|b|b.len()<=MAX_LAYOUT_BYTES+64)?;
    let value: Value=serde_json::from_slice(&bytes).ok()?;
    (value["revision"].is_u64() && value["layout"].is_object()).then_some(value)
}
/// What GET /api/layout-sync?since=<revision> answers: just the revision when the browser has it, else the layout too.
fn layout_sync_reply(path:&std::path::Path, since:Option<u64>) -> Value {
    match synced_layout(path) {
        Some(value) if since.is_some() && value["revision"].as_u64()==since => json!({"revision":value["revision"]}),
        Some(value) => value,
        None => json!({"revision":null}),
    }
}
/// Saves the layout from the body {"layout": {...}} as the new synced layout and returns its revision.
fn save_synced_layout(path:&std::path::Path, body:&[u8], now_ms:u64) -> Result<u64, &'static str> {
    let mut value: Value=serde_json::from_slice(body).map_err(|_| "That is not a Farscape layout")?;
    let layout=value["layout"].take();
    if layout["format"] != "farscape-track-layout" || layout["version"] != 1 || !layout["settings"].is_object() {
        return Err("That is not a Farscape layout");
    }
    let last=synced_layout(path).and_then(|v|v["revision"].as_u64()).unwrap_or(0);
    let revision=now_ms.max(last+1);
    if let Some(dir)=path.parent() { std::fs::create_dir_all(dir).map_err(|_| "Farscape couldn’t save the layout")?; }
    save_json(path,&json!({"revision":revision,"layout":layout})).map_err(|_| "Farscape couldn’t save the layout")?;
    Ok(revision)
}

fn load_target(path:&std::path::Path)->Option<Target>{
    let f=std::fs::File::open(path).ok()?;
    let mut bytes=Vec::new(); f.take(4097).read_to_end(&mut bytes).ok()?;
    if bytes.len()>4096{return None;}
    decode_target(&serde_json::from_slice(&bytes).ok()?)
}

fn startup_retry_target(paused:bool,disconnected:bool,retry_due:bool,pending:Option<&Target>,saved:Option<&Target>)->Option<Target>{
    if !paused && disconnected && retry_due { pending.or(saved).cloned() } else { None }
}

/// Whether a request's Host header names this server. Plain HTTP takes only its address, so a page on another site
/// can't reach it under a name of its own (DNS rebinding). Over HTTPS a browser only gets as far as a request for a
/// name the certificate covers, so any name on the right port will do: certificates are issued for names.
fn valid_host(addr: SocketAddr, host: &str, tls: bool) -> bool {
    if tls {
        // "name", "name:port", "[v6]" or "[v6]:port"; with no port, HTTPS's own.
        let (name, port) = match host.strip_prefix('[') {
            Some(rest) => match rest.split_once(']') {
                Some((ip, "")) => (ip, Some(443)),
                Some((ip, tail)) => (ip, tail.strip_prefix(':').and_then(|p| p.parse().ok())),
                None => return false,
            },
            None => match host.rsplit_once(':') { Some((n, p)) => (n, p.parse().ok()), None => (host, Some(443)) },
        };
        return !name.is_empty() && port == Some(addr.port()) && name.chars().all(|c| c.is_ascii_alphanumeric() || "-.:".contains(c));
    }
    if !addr.ip().is_unspecified() {
        // Browsers leave the default port out of the Host header.
        let bare = match addr { SocketAddr::V4(a) => a.ip().to_string(), SocketAddr::V6(a) => format!("[{}]", a.ip()) };
        return host == addr.to_string() || (addr.port() == 80 && host == bare);
    }
    host.parse::<SocketAddr>().is_ok_and(|h| h.is_ipv4() && !h.ip().is_unspecified() && h.port() == addr.port())
        || (addr.port() == 80 && host.parse::<std::net::Ipv4Addr>().is_ok_and(|ip| !ip.is_unspecified()))
}

// A configured proxy preserves Host and replaces X-Forwarded-Proto. Only the TCP peer
// establishes trust. No forwarding header from a direct client changes the origin.
fn request_origin(addr: SocketAddr, tls: bool, proxy: Option<IpAddr>, peer: Option<IpAddr>,
                  headers: &[Header]) -> Option<String> {
    let mut hosts = headers.iter().filter(|h| h.field.equiv("Host"));
    let host = hosts.next()?.value.as_str();
    if hosts.next().is_some() { return None; }
    if proxy.is_some() && proxy == peer {
        let mut protocols = headers.iter().filter(|h| h.field.equiv("X-Forwarded-Proto"));
        if let Some(proto) = protocols.next() {
            if protocols.next().is_some() { return None; }
            return proxy_origin(host, proto.value.as_str());
        }
    }
    let scheme = if tls { "https" } else { "http" };
    valid_host(addr, host, tls).then(|| format!("{scheme}://{host}"))
}

fn proxy_origin(host: &str, scheme: &str) -> Option<String> {
    let default_port = match scheme { "https" => 443, "http" => 80, _ => return None };
    let (name, port) = if let Some(rest) = host.strip_prefix('[') {
        let (ip, tail) = rest.split_once(']')?;
        ip.parse::<std::net::Ipv6Addr>().ok()?;
        (&host[..ip.len()+2], if tail.is_empty() { None } else { Some(tail.strip_prefix(':')?) })
    } else {
        let (name, port) = host.split_once(':').map_or((host, None), |(n, p)| (n, Some(p)));
        let dns = name.strip_suffix('.').unwrap_or(name);
        if dns.len() > 253 || !dns.split('.').all(|label| {
            (1..=63).contains(&label.len()) && !label.starts_with('-') && !label.ends_with('-')
                && label.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        }) { return None; }
        (name, port)
    };
    // Browsers lowercase DNS names and omit the default port in Origin.
    let mut origin = format!("{scheme}://{}", name.to_ascii_lowercase());
    if let Some(p) = port {
        if !p.bytes().all(|b| b.is_ascii_digit()) { return None; }
        let port = p.parse::<u16>().ok()?;
        if port == 0 { return None; }
        if port != default_port { origin.push_str(&format!(":{port}")); }
    }
    Some(origin)
}

/// Send a response without holding up the service loop. Writing blocks while the client is not
/// reading (a phone asleep mid-download, a half-open connection), and that loop also serves every
/// other browser and the radio, so one stalled client froze them all. tiny_http still sends the
/// responses on one connection in request order. Should a thread be unavailable, the dropped
/// request is answered with a 500 by tiny_http.
fn send<R: Read + Send + 'static>(req: Request, response: Response<R>) {
    let _ = std::thread::Builder::new().name("http-response".into()).spawn(move || { let _ = req.respond(response); });
}
/// Bodies smaller than this fit in a packet or so anyway and are sent as they are.
const MIN_GZIP: usize = 1024;

/// Whether the browser takes gzip (every one does; scripts and proxies may not).
fn accepts_gzip(req: &Request) -> bool {
    req.headers().iter().find(|h| h.field.equiv("Accept-Encoding")).is_some_and(|h| h.value.as_str().split(',').any(|coding| {
        let (name, weight) = coding.split_once(';').unwrap_or((coding, ""));
        name.trim().eq_ignore_ascii_case("gzip") && weight.trim().strip_prefix("q=").is_none_or(|q| q.trim().parse::<f32>().is_ok_and(|q| q > 0.0))
    }))
}
/// Whether a kind of file gets smaller: pictures are compressed already.
fn compressible(mime: &str) -> bool { !mime.starts_with("image/") }

fn gzip(body: &[u8], level: u32) -> Vec<u8> {
    use std::io::Write;
    let mut out = flate2::write::GzEncoder::new(Vec::with_capacity(body.len() / 3), flate2::Compression::new(level));
    // Writing to memory cannot fail.
    let _ = out.write_all(body);
    out.finish().unwrap_or_default()
}

/// Send `body` with `headers`, compressed if the browser takes it. Compressing is done on the response's own thread, so
/// a large answer does not hold up the service loop. A file built in is compressed once and kept.
fn send_body(req: Request, status: u16, mime: &str, mut headers: Vec<Header>, body: Body) {
    headers.push(Header::from_bytes("Content-Type", mime).unwrap());
    let compress = body.len() >= MIN_GZIP && compressible(mime);
    if compress { headers.push(Header::from_bytes("Vary", "Accept-Encoding").unwrap()); }
    let compress = compress && accepts_gzip(&req);
    if compress { headers.push(Header::from_bytes("Content-Encoding", "gzip").unwrap()); }
    let _ = std::thread::Builder::new().name("http-response".into()).spawn(move || {
        let body: std::borrow::Cow<'static, [u8]> = match body {
            Body::Asset(i) if compress => ASSETS_GZIP[i].get_or_init(|| gzip(ASSETS[i].2, 9)).as_slice().into(),
            Body::Asset(i) => ASSETS[i].2.into(),
            Body::Made(data) if compress => gzip(&data, 3).into(),
            Body::Made(data) => data.into(),
        };
        let len = body.len();
        let _ = req.respond(Response::new(StatusCode(status), headers, std::io::Cursor::new(body), Some(len), None));
    });
}
enum Body {
    /// A file built in, by its place in `ASSETS`.
    Asset(usize),
    Made(Vec<u8>),
}
impl Body {
    fn len(&self) -> usize { match self { Body::Asset(i) => ASSETS[*i].2.len(), Body::Made(data) => data.len() } }
}
static ASSETS_GZIP: [std::sync::OnceLock<Vec<u8>>; ASSETS.len()] = [const { std::sync::OnceLock::new() }; ASSETS.len()];

fn respond(req: Request, status: u16, mime: &str, data: Vec<u8>) {
    send_body(req, status, mime, vec![Header::from_bytes("Cache-Control", "no-store").unwrap(), Header::from_bytes("X-Content-Type-Options", "nosniff").unwrap()], Body::Made(data));
}
/// Send the browser on to `to` with a GET (after a form post, so a refresh does not post it again).
fn see_other(req: Request, to: &str) {
    send(req, Response::empty(StatusCode(303)).with_header(Header::from_bytes("Location", to).unwrap())
        .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap()));
}

/// The largest form the e-ink page posts: a reply of a few hundred bytes, percent-encoded.
const MAX_FORM_BYTES: usize = 8192;

/// The fields of an `application/x-www-form-urlencoded` body (`+` is a space, `%XX` a byte, read as UTF-8).
fn form_fields(body: &[u8]) -> HashMap<String, String> {
    let hex = |b: u8| (b as char).to_digit(16).map(|d| d as u8);
    let decode = |s: &[u8]| {
        let mut out = Vec::with_capacity(s.len());
        let mut i = 0;
        while i < s.len() {
            match (s[i], s.get(i + 1).copied().and_then(hex), s.get(i + 2).copied().and_then(hex)) {
                (b'%', Some(hi), Some(lo)) => { out.push(hi << 4 | lo); i += 3; }
                (b'+', ..) => { out.push(b' '); i += 1; }
                (b, ..) => { out.push(b); i += 1; }
            }
        }
        String::from_utf8_lossy(&out).into_owned()
    };
    body.split(|&b| b == b'&').filter_map(|pair| {
        let mut it = pair.splitn(2, |&b| b == b'=');
        Some((decode(it.next()?), decode(it.next().unwrap_or(b""))))
    }).collect()
}

fn reply(req: Request, status: u16, data: Value) { respond(req, status, "application/json", data.to_string().into_bytes()); }

/// A validator for a response body. Tags are only compared against ones this build handed out,
/// so a fast hash plus the length is enough: it only decides whether to answer 304.
fn etag(body: &[u8]) -> String { format!("\"{:016x}-{:x}\"", hash(body), body.len()) }
fn hash(bytes: &[u8]) -> u64 {
    use std::hash::Hasher;
    let mut h = std::hash::DefaultHasher::new(); h.write(bytes);
    h.finish()
}
fn not_modified(req: &Request, tag: &str) -> bool {
    req.headers().iter().find(|h| h.field.equiv("If-None-Match"))
        .is_some_and(|h| h.value.as_str().split(',').any(|t| { let t = t.trim(); t == "*" || t.strip_prefix("W/").unwrap_or(t) == tag }))
}
/// Answer with a body the browser may keep, but must revalidate before every use ("no-cache"):
/// unchanged bodies cost a 304 with no payload instead of a full download.
/// The tag is sent as weak because the same one covers the plain and the compressed body.
fn respond_validated(req: Request, mime: &str, tag: &str, body: impl FnOnce() -> Body) {
    let weak = format!("W/{tag}");
    let headers: Vec<_> = [("Cache-Control", "no-cache"), ("ETag", weak.as_str()), ("X-Content-Type-Options", "nosniff")].iter().map(|(k, v)| Header::from_bytes(*k, *v).unwrap()).collect();
    if not_modified(&req, tag) {
        send(req, Response::new(StatusCode(304), headers, std::io::Cursor::new(Vec::new()), Some(0), None));
    } else {
        send_body(req, 200, mime, headers, body());
    }
}

const ASSETS: &[(&str, &str, &[u8])] = &[
    ("/", "text/html; charset=utf-8", include_bytes!("../web/index.html")),
    ("/compat.js", "text/javascript; charset=utf-8", include_bytes!("../web/compat.js")),
    ("/channel-audio.js", "text/javascript; charset=utf-8", include_bytes!("../web/channel-audio.js")),
    ("/mix-engine.js", "text/javascript; charset=utf-8", include_bytes!("../web/mix-engine.js")),
    ("/backing-track.js", "text/javascript; charset=utf-8", include_bytes!("../web/backing-track.js")),
    ("/day-mix.js", "text/javascript; charset=utf-8", include_bytes!("../web/day-mix.js")),
    ("/mixer.js", "text/javascript; charset=utf-8", include_bytes!("../web/mixer.js")),
    ("/mixer-router.js", "text/javascript; charset=utf-8", include_bytes!("../web/mixer-router.js")),
    ("/mixer-clock.js", "text/javascript; charset=utf-8", include_bytes!("../web/mixer-clock.js")),
    ("/mixer-store.js", "text/javascript; charset=utf-8", include_bytes!("../web/mixer-store.js")),
    ("/strudel-song.js", "text/javascript; charset=utf-8", include_bytes!("../web/strudel-song.js")),
    ("/song-view.js", "text/javascript; charset=utf-8", include_bytes!("../web/song-view.js")),
    ("/mixer-state.js", "text/javascript; charset=utf-8", include_bytes!("../web/mixer-state.js")),
    ("/mixer-view.js", "text/javascript; charset=utf-8", include_bytes!("../web/mixer-view.js")),
    ("/mixer-controller.js", "text/javascript; charset=utf-8", include_bytes!("../web/mixer-controller.js")),
    ("/mixer-view.css", "text/css; charset=utf-8", include_bytes!("../web/mixer-view.css")),
    ("/vendor/strudel/web-1.4.0.js", "text/javascript; charset=utf-8", include_bytes!("../web/vendor/strudel/web-1.4.0.js")),
    ("/vendor/strudel/soundfonts-1.4.0.js", "text/javascript; charset=utf-8", include_bytes!("../web/vendor/strudel/soundfonts-1.4.0.js")),
    ("/strudel.js", "text/javascript; charset=utf-8", include_bytes!("../web/strudel.js")),
    ("/message-music.js", "text/javascript; charset=utf-8", include_bytes!("../web/message-music.js")),
    ("/walzer-buffer.js", "text/javascript; charset=utf-8", include_bytes!("../web/walzer-buffer.js")),
    ("/walzer/index.js", "text/javascript; charset=utf-8", include_bytes!("../web/walzer/index.js")),
    ("/walzer/tail.worker.js", "text/javascript; charset=utf-8", include_bytes!("../web/walzer/tail.worker.js")),
    ("/walzer/engine/worklet.js", "text/javascript; charset=utf-8", include_bytes!("../web/walzer/engine/worklet.js")),
    ("/walzer/engine/music-engine.wasm", "application/wasm", include_bytes!("../web/walzer/engine/music-engine.wasm")),
    ("/notifications.js", "text/javascript; charset=utf-8", include_bytes!("../web/notifications.js")),
    ("/app.js", "text/javascript; charset=utf-8", include_bytes!("../web/app.js")),
    ("/button-shortcuts.js", "text/javascript; charset=utf-8", include_bytes!("../web/button-shortcuts.js")),
    ("/global-search.js", "text/javascript; charset=utf-8", include_bytes!("../web/global-search.js")),
    ("/address-book.js", "text/javascript; charset=utf-8", include_bytes!("../web/address-book.js")),
    ("/repeater-admin.js", "text/javascript; charset=utf-8", include_bytes!("../web/repeater-admin.js")),
    ("/color-picker.js", "text/javascript; charset=utf-8", include_bytes!("../web/color-picker.js")),
    ("/assets/farscape-wordmark.png", "image/png", include_bytes!("../web/assets/farscape-wordmark.png")),
    ("/assets/farscape-icon-black.png", "image/png", include_bytes!("../web/assets/farscape-icon-black.png")),
    ("/assets/farscape-icon-white.png", "image/png", include_bytes!("../web/assets/farscape-icon-white.png")),
    ("/assets/farscape-app-192.png", "image/png", include_bytes!("../web/assets/farscape-app-192.png")),
    ("/assets/farscape-app-512.png", "image/png", include_bytes!("../web/assets/farscape-app-512.png")),
    ("/manifest.webmanifest", "application/manifest+json", include_bytes!("../web/manifest.webmanifest")),
    ("/sw.js", "text/javascript; charset=utf-8", include_bytes!("../web/sw.js")),
    ("/fonts/Lora-Variable.ttf", "font/ttf", include_bytes!("../assets/fonts/Lora-Variable.ttf")),
    ("/fonts/Ubuntu-Light.ttf", "font/ttf", include_bytes!("../assets/fonts/Ubuntu-Light.ttf")),
];

/// Listens on `addr`. A program started by its own update waits a little for the one it replaced to let go of
/// the address.
fn bind(addr: SocketAddr, tls: Option<&Tls>) -> Result<Server, String> {
    let wait = std::env::var_os("FARSCAPE_RESTART_WAIT").is_some();
    let deadline = std::time::Instant::now() + Duration::from_secs(if wait { 20 } else { 0 });
    loop {
        let server = match tls {
            Some(t) => Server::https(addr, tiny_http::SslConfig { certificate: t.certificate.clone(), private_key: t.private_key.clone() }),
            None => Server::http(addr),
        };
        match server {
            Ok(server) => return Ok(server),
            Err(e) if std::time::Instant::now() >= deadline => return Err(e.to_string()),
            Err(_) => std::thread::sleep(Duration::from_millis(250)),
        }
    }
}

/// A certificate chain and its private key, as PEM, to serve HTTPS with.
pub struct Tls {
    pub certificate: Vec<u8>,
    pub private_key: Vec<u8>,
}

pub fn run(addr: SocketAddr, tls: Option<Tls>, proxy: Option<IpAddr>) -> Result<(), String> {
    let server = Arc::new(bind(addr, tls.as_ref()).map_err(|e| if tls.is_some() { format!("HTTPS could not start: {e}") } else { e })?);
    let tls = tls.is_some();
    let updater = crate::updater::Updater::load(crate::util::data_dir().join("update.json"));
    // What the radio says is handled as it arrives rather than at the loop's next turn: requests go one at a time, so
    // reading the radio took a turn for each.
    let waker = server.clone();
    let mut app = App::new(Arc::new(move || waker.unblock()));
    // Conversation numbers are kept between runs: the page stores its track layout by them.
    let mut ids = crate::store::load_conversation_ids();
    let mut saved_ids = ids.len();
    let preference_seed=preference_seed(&crate::util::data_dir().join("web-channel-preferences.key")).ok();
    let mut session_bytes=[0u8;16];
    let session_id=getrandom::fill(&mut session_bytes).ok().map(|_|crate::util::hex(&session_bytes));
    let mut scan: Option<Scanner> = None;
    let profile=crate::util::data_dir().join("web-companion.json");
    let profile_dir=crate::util::data_dir().join("web-profiles");
    // The single profile kept before profiles had names becomes "Default".
    let legacy_profile=crate::util::data_dir().join("web-profile.json");
    if legacy_profile.is_file() && std::fs::create_dir_all(&profile_dir).is_ok() && !profile_path(&profile_dir,"Default").exists() {
        let _=std::fs::rename(&legacy_profile,profile_path(&profile_dir,"Default"));
    }
    let layout_file=crate::util::data_dir().join("web-layout-sync.json");
    let mut mixer_store=MixerStore::open(crate::util::data_dir().join("web-mixer.json"));
    let mut saved=load_target(&profile);
    let mut pending:Option<Target>=None;
    let mut paused=false;
    let mut retry=std::time::Instant::now();
    let room_file=crate::util::data_dir().join("web-rooms.json");
    let mut room_credentials: serde_json::Map<String,Value> = std::fs::read(&room_file).ok().filter(|b|b.len()<=262144).and_then(|b|serde_json::from_slice(&b).ok()).unwrap_or_default();
    let mut room_pending = HashMap::<[u8;32],(String,String)>::new();
    let mut attempted = std::collections::HashSet::new();
    // Repeaters read by themselves, and the readings kept from them.
    let watch_file=crate::util::data_dir().join("web-repeater-readings.json");
    app.watches=std::fs::read(&watch_file).ok().filter(|b|b.len()<=16<<20).and_then(|b|serde_json::from_slice::<Value>(&b).ok()).map(|v|crate::repeater::watches_from_json(&v)).unwrap_or_default();
    let mut watches_saved=std::time::Instant::now();
    let mut asset_tags = HashMap::<usize, String>::new();
    let mut state_cache = StateCache::default();
    let mut next_cleanup = std::time::Instant::now();
    let mut next_disk = next_cleanup;
    loop {
        let now = std::time::Instant::now();
        if now >= next_cleanup {
            let disk = now >= next_disk;
            app.expire_history(crate::util::now().saturating_sub(crate::store::HISTORY_SECONDS), disk);
            next_cleanup = now + Duration::from_secs(60);
            if disk { next_disk = now + Duration::from_secs(3600); }
        }
        app.tick();
        if ids.len() != saved_ids {
            match crate::store::save_conversation_ids(&ids) { Ok(()) => saved_ids = ids.len(), Err(e) => { app.note(format!("Could not save conversation numbers: {e}")); saved_ids = ids.len(); } }
        }
        if let Some(t)=pending.as_ref().filter(|_|app.connected() && app.me.is_some()) {
            if save_target(&profile,Some(t)).is_ok(){saved=pending.take();} else {pending=None; app.toast("Could not save companion connection".into());}
        }
        if let Some(t)=startup_retry_target(paused,app.conn==Conn::Disconnected,std::time::Instant::now()>=retry,pending.as_ref(),saved.as_ref()) {
            app.remotes.clear();app.connect(t);retry=std::time::Instant::now()+Duration::from_secs(10);
        }
        if !app.connected() { room_pending.clear(); attempted.clear(); }
        else if let Some(me)=&app.me {
            let identity=crate::util::hex(&me.pubkey);
            // A password is remembered once the login it was typed for succeeds (rooms and repeaters alike).
            let finished: Vec<[u8;32]>=room_pending.keys().copied().filter(|pk|app.remotes.get(pk).is_some_and(|r|r.logged_in.is_some() || r.busy.is_none())).collect();
            for pk in finished {
                let Some((pending_slot, password))=room_pending.remove(&pk) else { continue };
                if app.remotes.get(&pk).and_then(|r|r.logged_in).is_some() {
                    let mut next=room_credentials.clone();next.insert(pending_slot,json!(password));
                    if next==room_credentials || save_json(&room_file,&json!(next)).is_ok(){room_credentials=next;} else {app.toast("Could not remember the login".into());}
                }
            }
            // A repeater's new admin password replaces the one saved for it, so logging in again still works.
            let changed: Vec<([u8;32],String)>=app.admins.iter_mut().filter_map(|(pk,a)|a.new_password.take().map(|p|(*pk,p))).collect();
            for (pk,password) in changed {
                let slot=format!("{identity}:{}",crate::util::hex(&pk));
                if room_credentials.contains_key(&slot) {
                    let mut next=room_credentials.clone();next.insert(slot,json!(password));
                    if save_json(&room_file,&json!(next)).is_ok(){room_credentials=next;} else {app.toast("Could not save the repeater's new password".into());}
                }
            }
            let rooms: Vec<_>=app.contacts.iter().filter(|c|c.kind==kind::ROOM).map(|c|c.pubkey).collect();
            for pk in rooms {
                let slot=format!("{identity}:{}",crate::util::hex(&pk));
                if let Some(pass)=room_credentials.get(&slot).and_then(Value::as_str).filter(|p|p.len()<=100 && !p.contains('\0')) {
                    if attempted.insert(pk) { room_pending.insert(pk,(slot,pass.into())); app.login(pk,pass); }
                }
            }
        }
        // The next repeater due to be read, logging in with its saved password if there is one.
        if let Some(pk)=app.due_watch() {
            let password=login_slot(&app,&pk).and_then(|slot|room_credentials.get(&slot)).and_then(Value::as_str).filter(|p|p.len()<=100 && !p.contains('\0')).map(str::to_string);
            app.start_watch(pk,password.as_deref());
        }
        // Readings are saved at most every few seconds, as a status and its sensors arrive close together.
        if app.watches_dirty && watches_saved.elapsed()>=Duration::from_secs(5) {
            app.watches_dirty=false;watches_saved=std::time::Instant::now();
            if save_json(&watch_file,&crate::repeater::watches_json(&app.watches)).is_err(){app.note("Could not save the repeaters' readings".into());}
        }
        let Some(mut req) = server.recv_timeout(Duration::from_millis(50)).map_err(|e| e.to_string())? else { continue };
        let header = |name: &'static str| req.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str());
        let peer = req.remote_addr().map(SocketAddr::ip);
        let Some(own) = request_origin(addr, tls, proxy, peer, req.headers()) else {
            reply(req, 403, json!({"error":"Use the configured server address"})); continue;
        };
        let path = req.url().split('?').next().unwrap_or("");
        if req.method() == &Method::Get {
            if let Some((i, &(_, mime, bytes))) = ASSETS.iter().enumerate().find(|(_, (p, _, _))| *p == path) {
                let tag = asset_tags.entry(i).or_insert_with(|| etag(bytes)).clone();
                respond_validated(req, mime, &tag, || Body::Asset(i)); continue;
            }
            // Themes made with the standalone Farscape Theme Tool (read fresh so refreshes pick up changes).
            if path == "/kindle" {
                let query = req.url().split_once('?').map_or("", |(_, q)| q).to_string();
                let page = crate::kindle::render(&kindle_snapshot(&app, &mut ids), &query, crate::util::now());
                respond(req, 200, "text/html; charset=utf-8", page.into_bytes()); continue;
            }
            if path == "/kindle/stamp" {
                let query = req.url().split_once('?').map_or("", |(_, q)| q).to_string();
                let stamp = crate::kindle::stamp(&kindle_snapshot(&app, &mut ids), &query, crate::util::now());
                respond(req, 200, "text/plain; charset=utf-8", stamp.into_bytes()); continue;
            }
            // The e-ink page (the main page's e-reader button opens it): /kindle's own copy, with replies.
            if path == "/eink" || path == "/eink/stamp" || path == "/eink/reply" {
                let query = req.url().split_once('?').map_or("", |(_, q)| q).to_string();
                let snap = kindle_snapshot(&app, &mut ids);
                match path {
                    "/eink" => respond(req, 200, "text/html; charset=utf-8", crate::eink::render(&snap, &query, crate::util::now()).into_bytes()),
                    "/eink/stamp" => respond(req, 200, "text/plain; charset=utf-8", crate::eink::stamp(&snap, &query, crate::util::now()).into_bytes()),
                    _ => match crate::eink::reply_page(&snap, &query, None, None) {
                        Some(page) => respond(req, 200, "text/html; charset=utf-8", page.into_bytes()),
                        None => see_other(req, "/eink"),
                    },
                }
                continue;
            }
            // The lite chat page, for browsers too old for the main page (the main page sends them here).
            if path == "/lite" || path == "/lite/stamp" {
                let query = req.url().split_once('?').map_or("", |(_, q)| q).to_string();
                let snap = kindle_snapshot(&app, &mut ids);
                if path == "/lite" { respond(req, 200, "text/html; charset=utf-8", crate::lite::render(&snap, &query, None, None, crate::util::now()).into_bytes()); }
                else { respond(req, 200, "text/plain; charset=utf-8", crate::lite::stamp(&snap, &query, crate::util::now()).into_bytes()); }
                continue;
            }
            if path == "/api/profiles" { reply(req, 200, json!(list_profiles(&profile_dir))); continue; }
            if path == "/api/profile" {
                // ?name= carries the name's UTF-8 bytes in hex, as the page sends it.
                let name=req.url().split_once("?name=").and_then(|(_,h)|crate::util::unhex(h)).and_then(|b|String::from_utf8(b).ok()).and_then(|n|profile_name(&n));
                match name.and_then(|n|std::fs::read(profile_path(&profile_dir,&n)).ok()) {
                    Some(bytes) => respond(req, 200, "application/json", bytes),
                    None => reply(req, 404, json!({"error":"No saved profile has that name"})),
                }
                continue;
            }
            if path == "/api/layout-sync" {
                let since=req.url().split_once("?since=").and_then(|(_,n)|n.parse().ok());
                reply(req, 200, layout_sync_reply(&layout_file, since)); continue;
            }
            if path == "/api/mixer-store" {
                let since=req.url().split_once("?since=").and_then(|(_,n)|n.parse().ok());
                reply(req, 200, mixer_store.reply(since)); continue;
            }
            if path == "/custom-themes.css" { respond(req, 200, "text/css; charset=utf-8", crate::themes::css().into_bytes()); continue; }
            if path == "/custom-themes.json" { reply(req, 200, crate::themes::list_json()); continue; }
            let value = match path {
                "/api/update" => updater.status(),
                "/api/diagnostics" => app.diagnostics.snapshot(&app),
                "/api/state" => {
                    let state = state_parts(&app, &mut ids, &mut state_cache, preference_seed.as_ref(), session_id.as_deref(), saved.as_ref(), paused);
                    // A page that says it can (Farscape-Delta) is sent only the messages of the conversations that
                    // changed since the state it has, which it names by its tag.
                    let known = header("Farscape-Delta").and_then(|_| header("If-None-Match")).and_then(|tag| state_cache.sent.iter().find(|(t, _)| t == tag.trim_start_matches("W/"))).map(|(_, hashes)| hashes.clone());
                    let cache = &mut state_cache;
                    respond_validated(req, "application/json", &state.tag, || {
                        cache.remember(&state);
                        Body::Made(state.body(cache, known.as_ref()).into_bytes())
                    });
                    continue;
                }
                "/api/settings" if app.connected() => {
                    let device = app.device.as_ref();
                    let saved: Vec<_> = app.library.saved.iter().map(|(secret,name)| {
                        let next=ids.len();
                        let id=*ids.entry(ChatKey::Channel(*secret)).or_insert(next);
                        let slot=app.channels.iter().find(|ch|ch.secret==*secret).map(|c|c.idx);
                        json!({"name":name,"id":id,"slot":slot,"sends":app.library.rank(secret).0,
                            "placed":slot.is_some_and(|i|app.library.placed(i,secret) && app.channel_confirmed(secret))})
                    }).collect();
                    let usage: Vec<_>=app.library.usage.iter().rev().map(|u|json!({"name":u.name,"slot":u.slot,"time":u.time})).collect();
                    let library=json!({"saved":saved,"usage":usage,"slots":app.rotation_slots().map(|slots|slots.collect::<Vec<_>>()),"count":app.library.count,"capacity":device.map(|d|d.max_channels),
                        "enabled":app.library.capacity.is_some(),"ready":app.channel_sync_ready(),
                        "radio":app.me.as_ref().map(|me|crate::util::hex(&me.pubkey))});
                    json!({"library":library,"model":device.map(|d| &d.model),"firmware":device.map(|d| &d.version),"console":device.is_some_and(|d|d.protocol>=14),"pathHash":device.and_then(|d|d.path_hash_mode),"scope":app.default_scope.as_ref().map(|s|s.as_ref().map(|c|c.0.as_str()).unwrap_or("")),"tuning":app.tuning,"autoadd":app.autoadd,"preferences":app.me.as_ref().map(|m|[m.manual_add_contacts,m.telemetry_modes,m.advert_loc_policy,m.multi_acks]),"channels":app.channels.iter().map(|c|json!([c.idx,c.name])).collect::<Vec<_>>(),"free":app.free_channel_slot(),"custom":app.custom_vars,"battery":app.batt})
                }
                "/api/contacts" => contacts_json(&app, &mut ids),
                "/api/repeater" => {
                    let query = req.url().split_once('?').map_or("", |(_, q)| q);
                    let pk = query.split('&').find_map(|p| p.strip_prefix("key=")).filter(|k| k.len()==64).and_then(crate::util::unhex).and_then(|b| <[u8;32]>::try_from(b).ok());
                    let Some(pk) = pk else { reply(req,400,json!({"error":"Select a repeater"})); continue; };
                    let remembered = login_slot(&app,&pk).is_some_and(|slot| room_credentials.contains_key(&slot));
                    repeater_json(&app, &pk, remembered)
                }
                "/api/repeater-history" => {
                    let query = req.url().split_once('?').map_or("", |(_, q)| q);
                    let pk = query.split('&').find_map(|p| p.strip_prefix("key=")).filter(|k| k.len()==64).and_then(crate::util::unhex).and_then(|b| <[u8;32]>::try_from(b).ok());
                    let Some(pk) = pk else { reply(req,400,json!({"error":"Select a repeater"})); continue; };
                    json!({"samples":app.watches.get(&pk).map(|w| w.samples.iter().map(crate::repeater::sample_json).collect::<Vec<_>>()).unwrap_or_default()})
                }
                "/api/log" => json!({"log":app.log.iter().map(|(at,text)|json!([at,text])).collect::<Vec<_>>()}),
                "/api/changes" => {
                    let query = req.url().split_once('?').map_or("", |(_, q)| q);
                    let ids: Vec<u64> = query.split('&').find_map(|p| p.strip_prefix("ids=")).unwrap_or("").split(',').filter_map(|n| n.parse().ok()).take(64).collect();
                    changes_json(&app, &ids)
                }
                "/api/devices" => json!({"serial":transport::serial::list_ports(),"ble":scan.as_ref().map(|s| s.found().iter().map(|f| json!([f.id,f.name])).collect::<Vec<_>>()),"scanError":scan.as_ref().and_then(Scanner::error)}),
                _ => { reply(req,404,json!({"error":"Not found"})); continue; }
            };
            reply(req,200,value); continue;
        }
        if req.method() == &Method::Post && path == "/api/profile" {
            if header("Origin") != Some(own.as_str()) || header("Content-Type") != Some("application/json") {
                reply(req,403,json!({"error":"Same-origin JSON required"})); continue;
            }
            if !matches!(req.body_length(), Some(1..=MAX_PROFILE_BYTES)) {
                reply(req,413,json!({"error":"The profile is too big to save"})); continue;
            }
            let mut body = Vec::new();
            if req.as_reader().take(MAX_PROFILE_BYTES as u64).read_to_end(&mut body).is_err() {
                reply(req,400,json!({"error":"The profile did not arrive in full"})); continue;
            }
            match update_profile(&profile_dir,&body) {
                Ok(()) => reply(req,200,json!({"ok":true})),
                Err(e) => reply(req,400,json!({"error":e})),
            }
            continue;
        }
        if req.method() == &Method::Post && path == "/api/layout-sync" {
            if header("Origin") != Some(own.as_str()) || header("Content-Type") != Some("application/json") {
                reply(req,403,json!({"error":"Same-origin JSON required"})); continue;
            }
            if !matches!(req.body_length(), Some(1..=MAX_LAYOUT_BYTES)) {
                reply(req,413,json!({"error":"The layout is too big to sync"})); continue;
            }
            let mut body = Vec::new();
            if req.as_reader().take(MAX_LAYOUT_BYTES as u64).read_to_end(&mut body).is_err() {
                reply(req,400,json!({"error":"The layout did not arrive in full"})); continue;
            }
            let now_ms=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0,|d|d.as_millis() as u64);
            match save_synced_layout(&layout_file,&body,now_ms) {
                Ok(revision) => reply(req,200,json!({"revision":revision})),
                Err(e) => reply(req,400,json!({"error":e})),
            }
            continue;
        }
        if req.method() == &Method::Post && path == "/api/mixer-store" {
            if header("Origin") != Some(own.as_str()) || header("Content-Type") != Some("application/json") {
                reply(req,403,json!({"error":"Same-origin JSON required"})); continue;
            }
            if !matches!(req.body_length(), Some(1..=crate::mixer_store::MAX_BODY_BYTES)) {
                reply(req,413,json!({"error":"Too many Mixer settings to save at once"})); continue;
            }
            let mut body = Vec::new();
            if req.as_reader().take(crate::mixer_store::MAX_BODY_BYTES as u64).read_to_end(&mut body).is_err() {
                reply(req,400,json!({"error":"The Mixer settings did not arrive in full"})); continue;
            }
            let now_ms=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0,|d|d.as_millis() as u64);
            match mixer_store.save(&body,now_ms) {
                Ok(revision) => reply(req,200,json!({"revision":revision})),
                Err(e) => reply(req,400,json!({"error":e})),
            }
            continue;
        }
        // A reply from the e-ink page or a message from the lite chat page is an ordinary form post; it is sent
        // through the same checks as the main page's.
        let form_page = match path { "/eink/send" => Some("/eink"), "/lite/send" => Some("/lite"), _ => None }.filter(|_| req.method() == &Method::Post);
        let eink_send = form_page == Some("/eink");
        if req.method() != &Method::Post || (path != "/api/action" && form_page.is_none()) {
            reply(req,404,json!({"error":"Not found"})); continue;
        }
        // For a form, the reply page's address (to show it again if sending fails) and the text typed.
        let mut eink_form: Option<(String, String)> = None;
        // For the lite page, the conversation (to return to it) and the text typed.
        let mut lite_form: Option<(Option<u64>, String)> = None;
        let value = if let Some(page) = form_page {
            // Same-origin by the Origin header, or by the Referer for old browsers that send no Origin.
            let same_origin = match header("Origin") { Some(o) => o == own, None => header("Referer").is_some_and(|r| r.starts_with(&format!("{own}{page}"))) };
            let form_type = header("Content-Type").is_some_and(|t| t.starts_with("application/x-www-form-urlencoded"));
            if !same_origin || !form_type || !matches!(req.body_length(), Some(1..=MAX_FORM_BYTES)) {
                let refusal: &[u8] = if eink_send { b"Send replies from the e-ink page." } else { b"Send messages from the chat page." };
                respond(req,403,"text/plain; charset=utf-8",refusal.to_vec()); continue;
            }
            let mut body = Vec::new();
            let _ = req.as_reader().take(MAX_FORM_BYTES as u64).read_to_end(&mut body);
            let form = form_fields(&body);
            let field = |k: &str| form.get(k).map_or("", String::as_str);
            if eink_send {
                let (track, msg) = (field("track").parse::<u64>().ok(), field("msg").parse::<u64>().ok());
                eink_form = Some((format!("track={}&msg={}", track.unwrap_or(u64::MAX), msg.unwrap_or(0)), field("text").to_string()));
                json!({"op":"send","destination":track,"text":field("text")})
            } else {
                let chat = field("c").parse::<u64>().ok();
                lite_form = Some((chat, field("text").to_string()));
                json!({"op":"send","destination":chat,"text":field("text")})
            }
        } else {
            if header("Origin") != Some(own.as_str()) || header("Content-Type") != Some("application/json") || !matches!(req.body_length(), Some(1..=MAX_ACTION_BYTES)) {
                reply(req,403,json!({"error":"Same-origin JSON required"})); continue;
            }
            let mut body = Vec::new();
            req.as_reader().take(MAX_ACTION_BYTES as u64).read_to_end(&mut body).ok().and_then(|_| serde_json::from_slice::<Value>(&body).ok()).unwrap_or(Value::Null)
        };
        let text = |k: &str| value[k].as_str().unwrap_or("");
        // Changes asked of the radio by this action are numbered from here: the page asks how each went.
        let first_change = app.next_change_id();
        let result = match text("op") {
            "check-update" => updater.check(),
            "install-update" => updater.install(),
            "update-channel" => match value["prerelease"].as_bool() { Some(on) => updater.set_prerelease(on), None => Err("Say whether to offer pre-releases") },
            // A scan still listening carries on; one that has stopped (out of time, for a connection, or failed) starts afresh.
            "scan" => { if !scan.as_ref().is_some_and(Scanner::listening) { scan = Some(Scanner::start()); } Ok(()) }
            "connect" => {
                let endpoint = text("endpoint");
                // The saved or current companion was checked when it first connected, so it can be chosen again even
                // when a scan no longer reports it (a Bluetooth device not advertising, a port the scan misses).
                let known = [saved.as_ref(),app.target.as_ref()].into_iter().flatten().find(|t| match (t,text("transport")) {
                    (Target::Serial(p),"serial") => p==endpoint, (Target::Ble{id,..},"ble") => id==endpoint, _ => false }).cloned()
                    .map(|t| match t { Target::Ble{id,name,pin} => Target::Ble{id,name,pin:value["pin"].as_u64().filter(|p|*p>0 && *p<=999999).map_or(pin,|p|p as u32)}, t => t });
                let target = known.or_else(|| match text("transport") {
                    "tcp" => endpoint.parse::<SocketAddr>().ok().filter(|a| a.port()!=0 && !a.ip().is_unspecified()).map(Target::Tcp),
                    "serial" => transport::serial::list_ports().into_iter().find(|(p,_)| p==endpoint).map(|(p,_)|Target::Serial(p)),
                    "ble" => scan.as_ref().and_then(|s|s.found().into_iter().find(|f|f.id==endpoint)).map(|f|Target::Ble{id:f.id,name:f.name,pin:value["pin"].as_u64().filter(|p|*p<=999999).unwrap_or(0) as u32}),
                    _ => None,
                });
                // A scan still listening would compete with the new connection for the Bluetooth radio.
                if let (Some(s),Some(Target::Ble{..}))=(&scan,&target) { s.stop(); }
                if let Some(t)=target { pending=Some(t.clone()); paused=false; retry=std::time::Instant::now()+Duration::from_secs(10); app.me=None; app.remotes.clear(); room_pending.clear(); attempted.clear(); app.connect(t); Ok(()) } else { Err("Select a discovered device or enter a TCP IP:port") }
            }
            "disconnect" => { paused=true;pending=None;app.disconnect(); Ok(()) }
            "forget" => { if save_target(&profile,None).is_ok(){saved=None;pending=None;paused=true;app.disconnect();Ok(())}else{Err("Could not clear saved companion")} }
            // A channel's region and keeping conversations are Farscape's settings, not the radio's.
            "channel-region" => (|| {
                let id = value["channel"].as_u64().ok_or("Select a channel")?;
                match ids.iter().find(|(_,i)| **i as u64==id).map(|(k,_)|*k) {
                    Some(ChatKey::Channel(secret)) => app.set_channel_region(secret,text("region")),
                    _ => Err("Select a channel"),
                }
            })(),
            "keep-chats" => match value["on"].as_bool() { Some(on) => app.set_keep_chats(on), None => Err("Choose on or off") },
            // Blocking is kept by Farscape, not the radio, so it works with no radio connected.
            "block" => (|| {
                let on = value["blocked"].as_bool().ok_or("Choose block or unblock")?;
                if let Some(pk) = contact_key(&value) { return app.set_blocked_contact(pk,on); }
                if let Some(id) = value["destination"].as_u64() {
                    return match ids.iter().find(|(_,i)| **i as u64==id).map(|(k,_)|*k) {
                        Some(ChatKey::Contact(pk)) if app.contact(&pk).is_none_or(|c| c.kind==kind::COMPANION) => app.set_blocked_contact(pk,on),
                        Some(_) => Err("Only companions can be blocked; block a sender by its name instead"),
                        None => Err("Unknown conversation"),
                    };
                }
                app.set_blocked_name(text("name"),on)
            })(),
            _ if !app.connected() || app.me.is_none() => Err("Radio is not ready"),
            "send" | "retry" | "room-login" | "room-logout" | "room-resync" => (|| {
                let id = value["destination"].as_u64().or(value["channel"].as_u64()).ok_or("Select a destination")?;
                let key = ids.iter().find(|(_,i)| **i as u64==id).map(|(k,_)|*k).ok_or("Unknown destination")?;
                let contact = match key { ChatKey::Contact(pk) => Some(app.contact(&pk).filter(|c|contact_kind(c.kind).is_some()).ok_or("This contact is no longer on the radio; add it again from Contacts to send")?), _=>None };
                if !matches!(text("op"), "send" | "retry") {
                    let pk=contact.filter(|c|c.kind==kind::ROOM).ok_or("Select a room")?.pubkey;
                    let pass=text("password");
                    let slot=format!("{}:{}",crate::util::hex(&app.me.as_ref().unwrap().pubkey),crate::util::hex(&pk));
                    if text("op")=="room-logout" {
                        let mut next=room_credentials.clone();
                        if next.remove(&slot).is_some(){save_json(&room_file,&json!(next)).map_err(|_|"Could not forget room password")?;room_credentials=next;}
                        attempted.insert(pk);room_pending.remove(&pk);app.logout(pk);
                    }
                    else if text("op")=="room-resync" {
                        if app.remotes.get(&pk).is_some_and(|r|r.busy.is_some()) {return Err("Room login already pending");}
                        let pass=room_credentials.get(&slot).and_then(Value::as_str).ok_or("Log in once to save this room password")?;
                        attempted.insert(pk);
                        app.remote(pk).logged_in=None;
                        room_pending.insert(pk,(slot,pass.into()));
                        app.login(pk,pass);
                    }
                    else if pass.len()<=100 && !pass.contains('\0') {
                        if app.remotes.get(&pk).is_some_and(|r|r.busy.is_some() || r.logged_in.is_some()) {return Err("Room already logged in or login pending");}
                        attempted.insert(pk);
                        room_pending.insert(pk,(slot,pass.into()));
                        app.login(pk,pass);
                    }
                    else { return Err("Invalid room password"); }
                    return Ok(());
                }
                let mut limit=MAX_TEXT_BYTES;
                match key {
                    ChatKey::Channel(secret) => {
                        if app.rotation_slots().is_some() && app.library.saved.contains_key(&secret) {
                            if !app.channel_sync_ready() {return Err("Wait for channel verification before sending");}
                        } else {
                            if !app.channels.iter().any(|c|c.secret==secret) {return Err("Channel unavailable");}
                            if !app.channel_confirmed(&secret) {return Err("Channel is cached but not confirmed by the radio; verification will retry automatically");}
                        }
                        limit=channel_text_limit(&app.me.as_ref().unwrap().name);
                    }
                    ChatKey::Contact(pk) if contact.is_some_and(|c|c.kind==kind::ROOM) => {
                        if app.remotes.get(&pk).and_then(|r|r.logged_in).is_none() {return Err("Log into the room first");}
                        limit=MAX_ROOM_POST_BYTES;
                    }
                    _=>{}
                }
                if text("op")=="retry" {
                    let message=value["message"].as_u64().ok_or("Select a message")?;
                    return if app.retry_text(key,message) {Ok(())} else {Err("That message can no longer be retried")};
                }
                let msg=text("text").trim();
                if msg.is_empty() || msg.contains('\0') {return Err("Invalid message content");}
                if msg.len()>limit {return Err("Message is longer than this conversation allows");}
                app.send_text(key,msg); Ok(())
            })(),
            "repeater-login" => (|| {
                let pk = repeater_key(&app,&value)?;
                if app.remotes.get(&pk).is_some_and(|r|r.busy.is_some()) {return Err("Already logging in to this repeater");}
                let slot = login_slot(&app,&pk).ok_or("Radio is not ready")?;
                let password = if value["saved"].as_bool()==Some(true) {
                    room_credentials.get(&slot).and_then(Value::as_str).ok_or("No password is saved for this repeater")?.to_string()
                } else {
                    let p = text("password");
                    if p.len()>15 || p.chars().any(char::is_control) {return Err("Repeater passwords are up to 15 characters");}
                    if value["remember"].as_bool()==Some(true) {room_pending.insert(pk,(slot.clone(),p.to_string()));}
                    else {
                        room_pending.remove(&pk);
                        let mut next=room_credentials.clone();
                        if next.remove(&slot).is_some(){save_json(&room_file,&json!(next)).map_err(|_|"Could not forget the saved password")?;room_credentials=next;}
                    }
                    p.to_string()
                };
                app.remote(pk).logged_in=None;
                app.login(pk,&password);
                Ok(())
            })(),
            "repeater-logout" => (|| {
                let pk = repeater_key(&app,&value)?;
                if value["forget"].as_bool()==Some(true) {
                    let slot = login_slot(&app,&pk).ok_or("Radio is not ready")?;
                    let mut next=room_credentials.clone();
                    if next.remove(&slot).is_some(){save_json(&room_file,&json!(next)).map_err(|_|"Could not forget the saved password")?;room_credentials=next;}
                }
                room_pending.remove(&pk);
                app.logout(pk);
                Ok(())
            })(),
            // Automatic readings: how often (0 stops them), read now, or forget the readings kept.
            "repeater-watch" => (|| {
                let pk = repeater_key(&app,&value)?;
                if value["forget"].as_bool()==Some(true) {app.forget_watch(&pk);return Ok(());}
                if value["now"].as_bool()==Some(true) {return app.watch_now(&pk);}
                let every = value["every"].as_u64().and_then(|h| u32::try_from(h).ok()).ok_or("Choose how often to read it")?;
                app.set_watch(pk,every)
            })(),
            "repeater-ask" => (|| {
                let pk = repeater_key(&app,&value)?;
                let ask = crate::repeater::Ask::from_key(text("ask")).ok_or("Unknown request")?;
                if app.remotes.get(&pk).and_then(|r|r.logged_in).is_none() {return Err("Log in to the repeater first");}
                if ask == crate::repeater::Ask::Acl && !app.is_admin_of(&pk) {return Err("Only an admin can read the access list");}
                app.repeater_ask(pk,ask);
                Ok(())
            })(),
            "repeater-cli" => (|| {
                let pk = repeater_key(&app,&value)?;
                let command = text("command").trim();
                if command.is_empty() {return Err("Type a command");}
                if command.len()>crate::repeater::MAX_COMMAND_BYTES || command.chars().any(char::is_control) {return Err("That command is too long, or has line breaks");}
                app.repeater_command(pk,command)
            })(),
            "repeater-read" => (|| {
                let pk = repeater_key(&app,&value)?;
                app.repeater_read_settings(pk,value["advanced"].as_bool()==Some(true))
            })(),
            "repeater-save" => match repeater_key(&app,&value) {
                Ok(pk) => {
                    let changes: Option<Vec<(String,String)>> = value["settings"].as_object().filter(|m|!m.is_empty() && m.len()<=40)
                        .map(|m| m.iter().filter_map(|(k,v)| Some((k.clone(), match v { Value::String(s)=>s.clone(), Value::Number(n)=>n.to_string(), Value::Bool(b)=>if *b {"on".into()} else {"off".into()}, _=>return None }))).collect());
                    match changes.map(|c| app.repeater_change(pk,&c)) {
                        Some(Ok(queued)) => {reply(req,202,json!({"accepted":true,"queued":queued}));continue;}
                        Some(Err(e)) => {reply(req,400,json!({"error":e}));continue;}
                        None => Err("Nothing to change"),
                    }
                }
                Err(e) => Err(e),
            },
            "path-hash" if app.device.as_ref().and_then(|d|d.path_hash_mode).is_some() => {
                if let Some(n)=value["mode"].as_u64().filter(|&n|n<=2) {app.save_path_hash_mode(n as u8);Ok(())} else {Err("Invalid path hash size")}
            }
            "scope" if app.default_scope.is_some() && value["name"].is_string() && text("name").len()<=30 && !text("name").contains('\0') => {
                let n=text("name").trim().trim_start_matches('#'); app.save_scope((!n.is_empty()).then_some(n));Ok(())
            }
            "tuning" if app.tuning.is_some() => {
                let int=|key|value[key].as_u64().and_then(|v|u32::try_from(v).ok());
                if let (Some(rx),Some(air))=(int("rx"),int("air")) {app.save_tuning(rx,air);Ok(())} else {Err("Invalid tuning values")}
            }
            "preferences" => (|| {
                let int=|key,max|value[key].as_u64().filter(|&n|n<=max).map(|n|n as u8).ok_or("Invalid preferences");
                let telemetry = int("basic",2)? | int("location",2)?<<2 | int("sensor",2)?<<4;
                let manual=int("manual",1)?; let share=int("share",1)?; let acks=int("acks",1)?;
                if app.autoadd.is_some() {app.save_autoadd(int("config",31)?,int("hops",64)?);}
                app.save_other(manual,telemetry,share,acks); Ok(())
            })(),
            "custom" if app.custom_vars.iter().any(|(k,_)|k==text("name")) && value["value"].is_string() && text("value").len()<=100 && !text("value").contains('\0') => {app.save_custom_var(text("name"),text("value"));Ok(())}
            "channel-rotation" | "channel-save" | "channel-forget" => (|| {
                if text("radio")!=crate::util::hex(&app.me.as_ref().unwrap().pubkey) {return Err("The radio changed. Reload Settings.");}
                match text("op") {
                    "channel-rotation" if confirmed(&value,"ROTATE") => {
                        let count=if value["enabled"].as_bool().ok_or("Choose whether to rotate channels")? {
                            Some(value["count"].as_u64().and_then(|v|u8::try_from(v).ok()).ok_or("Choose a valid slot count")?)
                        }else{None};
                        app.configure_rotation(count)
                    }
                    "channel-save" => {
                        let name=text("name").trim();
                        let key=if text("key").is_empty() && name.starts_with('#') {crate::util::hashtag_secret(name)}
                            else {crate::util::unhex(text("key")).and_then(|v|v.try_into().ok()).ok_or("Enter a 32-digit hex key or a #hashtag name")?};
                        app.save_extra(name,key)
                    }
                    "channel-forget" if confirmed(&value,"FORGET") => {
                        let id=value["id"].as_u64().ok_or("Choose a saved channel")?;
                        let secret=ids.iter().find_map(|(k,v)|match k { ChatKey::Channel(s) if *v as u64==id=>Some(*s),_=>None });
                        app.forget_extra(secret.ok_or("Unknown channel")?)
                    }
                    _=>Err("Confirm this change first")
                }
            })(),
            "channel" => (|| {
                let max=app.device.as_ref().ok_or("Channel capacity not available")?.max_channels;
                let slot=value["slot"].as_u64().filter(|&s|s<u64::from(max)).ok_or("Invalid channel slot")? as u8;
                if app.managed_slot(slot) {return Err("Disable rotation or forget the saved copy before editing this slot");}
                let existing=app.channels.iter().find(|c|c.idx==slot);
                if value["remove"].as_bool()==Some(true) {
                    let Some(secret)=existing.map(|c|c.secret).filter(|_|confirmed(&value,"REMOVE")) else {return Err("Channel removal requires confirmation")};
                    app.set_channel(slot,"",[0;16]);
                    if clear_history_too(&value) {app.clear_history(ChatKey::Channel(secret));}
                    return Ok(());
                }
                let name=text("name").trim();
                if name.is_empty() || name.len()>31 || name.contains('\0') {return Err("Invalid channel name");}
                let key=if !text("key").is_empty() {crate::util::unhex(text("key")).and_then(|v|<[u8;16]>::try_from(v).ok())} else if name.starts_with('#') {Some(crate::util::hashtag_secret(name))} else {existing.map(|c|c.secret)};
                app.set_channel(slot,name,key.ok_or("Enter a 32-digit hex channel key or a #hashtag name")?);Ok(())
            })(),
            "channel-key" if confirmed(&value,"REVEAL") => {
                if let Some(ch)=app.channels.iter().find(|c|Some(u64::from(c.idx))==value["slot"].as_u64()) {reply(req,200,json!({"key":crate::util::hex(&ch.secret)}));continue;}
                Err("Channel not found")
            }
            "key-export" if confirmed(&value,"EXPORT") => {app.private_key=None;app.export_private_key();Ok(())}
            "key-read" if confirmed(&value,"EXPORT") => {reply(req,200,json!({"key":app.private_key.take().map(|k|crate::util::hex(&k))}));continue;}
            "key-import" if confirmed(&value,"IMPORT") => {
                if let Some(k)=crate::util::unhex(text("key")).and_then(|v|<[u8;64]>::try_from(v).ok()) {app.import_private_key(k);Ok(())} else {Err("Enter a 128-digit hexadecimal key")}
            }
            "reset" if confirmed(&value,"RESET") => {app.factory_reset();Ok(())}
            "reboot" if confirmed(&value,"REBOOT") => {app.reboot();Ok(())}
            "remove-contact" => (|| {
                let id = value["destination"].as_u64().ok_or("Select a contact")?;
                let key = ids.iter().find(|(_,i)| **i as u64==id).map(|(k,_)|*k).ok_or("Unknown contact")?;
                let ChatKey::Contact(pk) = key else { return Err("Select a contact") };
                let contact = app.contact(&pk).filter(|c|contact_kind(c.kind).is_some()).ok_or("Contact unavailable")?;
                if !confirmed(&value,"REMOVE") {return Err("Contact removal requires confirmation");}
                let name = contact.name.clone(); app.remove_contact(pk,&name);
                if clear_history_too(&value) {app.clear_history(key);}
                Ok(())
            })(),
            "clear-history" => (|| {
                if !confirmed(&value,"CLEAR") {return Err("Deleting message history requires confirmation");}
                let key = if let Some(id)=value["destination"].as_u64() { ids.iter().find(|(_,i)| **i as u64==id).map(|(k,_)|*k).ok_or("Unknown conversation")? }
                    else if let Some(pk)=contact_key(&value) { ChatKey::Contact(pk) }
                    else { crate::store::parse_key(text("history")).ok_or("Select a conversation")? };
                app.clear_history(key); Ok(())
            })(),
            "telemetry" => {app.request_self_telemetry();Ok(())}
            "diagnostics" => {reply(req,200,json!({"telemetry":app.self_telemetry,"console":app.cli_log}));continue;}
            "cli" if app.device.as_ref().is_some_and(|d|d.protocol>=14) && !text("command").trim().is_empty() && text("command").len()<=120 && !text("command").contains(['\0','\r','\n']) => {app.run_cli(text("command"));Ok(())}
            "rf" => (|| {
                let int = |name: &str, min: i64, max: i64| value[name].as_i64().filter(|n| (min..=max).contains(n)).ok_or("Those radio settings aren’t valid");
                let khz = int("frequency",150000,2500000)? as u32;
                let bw = int("bandwidth",1000,500000)? as u32;
                let sf = int("sf",5,12)? as u8;
                let cr = int("cr",5,8)? as u8;
                let me = app.me.as_ref().ok_or("Radio is not ready")?;
                let tx = int("power",-9,i64::from(me.max_tx_power))? as i8;
                let old_repeat = app.device.as_ref().and_then(|d|d.repeat);
                let repeat = old_repeat.map(|old|value["repeat"].as_bool().unwrap_or(old));
                if repeat == Some(true) && !app.repeat_freqs.is_empty() && !app.repeat_freqs.iter().any(|&(lo,hi)|(lo..=hi).contains(&khz)) {return Err("Repeat is not allowed on this frequency");}
                let change_power = me.tx_power != tx;
                if (khz,bw,sf,cr) != (me.freq_khz,me.bw_hz,me.sf,me.cr) || repeat != old_repeat {app.save_radio(khz,bw,sf,cr,repeat);}
                if change_power {app.save_tx_power(tx);}
                Ok(())
            })(),
            "location" => {
                if let (Some(lat),Some(lon)) = (value["lat"].as_f64().filter(|n|(-90.0..=90.0).contains(n)),value["lon"].as_f64().filter(|n|(-180.0..=180.0).contains(n))) {app.save_location(lat,lon);Ok(())} else {Err("Enter a valid latitude and longitude")}
            }
            "pin" => {
                if let Some(pin)=value["pin"].as_u64().filter(|p|*p==0 || (100000..=999999).contains(p)) {app.save_pin(pin as u32);Ok(())} else {Err("Use six digits or 0 to clear the PIN")}
            }
            "read-clock" => {app.read_device_clock();Ok(())}
            "refresh-contacts" => {app.refresh_contacts();Ok(())}
            "add-contact" if value["card"].is_string() => match parse_contact_card_link(&value).unwrap_or(Err("Missing card")) {
                Ok((card,raw)) => {
                    if app.me.as_ref().is_some_and(|m|m.pubkey==card.pubkey) {Err("That is this companion's own card")}
                    else {
                        let existing=app.contact(&card.pubkey).is_some();
                        app.add_contact_card(&card,&raw);
                        let key=ChatKey::Contact(card.pubkey); let next=ids.len(); let id=*ids.entry(key).or_insert(next);
                        reply(req,202,json!({"accepted":true,"id":id,"existing":existing}));continue;
                    }
                }
                Err(e) => Err(e),
            },
            "add-contact" => match parse_new_contact(&value) {
                Ok((pk,name,kind)) => {
                    if app.me.as_ref().is_some_and(|m|m.pubkey==pk) {Err("That is this companion's own key")}
                    else {
                        let existing=app.contact(&pk).is_some();
                        if !existing {app.add_contact(pk,&name,kind);}
                        // The conversation id is fixed now, so the page can open it once the radio confirms.
                        let key=ChatKey::Contact(pk); let next=ids.len(); let id=*ids.entry(key).or_insert(next);
                        reply(req,202,json!({"accepted":true,"id":id,"existing":existing}));continue;
                    }
                }
                Err(e) => Err(e),
            },
            "contact-add-heard" => match contact_key(&value) {
                Some(pk) if app.contact(&pk).is_some() => Err("That node is already a contact"),
                Some(pk) => if app.add_discovered(pk) {Ok(())} else {Err("That node is no longer in the heard list")},
                None => Err("Select a node"),
            },
            "contact-add-all-heard" => {
                let keys: Vec<_> = app.discovered.iter().map(|d|d.pubkey).filter(|pk|app.contact(pk).is_none()).collect();
                if keys.is_empty() {Err("No heard nodes to add")} else {for pk in keys {app.add_discovered(pk);} Ok(())}
            }
            "contact-restore" => match contact_key(&value) { Some(pk) => app.restore_contact(pk), None => Err("Select a contact") },
            "contact-forget" => match contact_key(&value) { Some(pk) => app.forget_known(pk), None => Err("Select a contact") },
            "contact-dismiss" => match contact_key(&value) { Some(pk) => {app.dismiss_discovered(pk);Ok(())}, None => Err("Select a node") },
            // A contact by its key (Settings → Contacts, the repeater page) or by its chat (the chat heading and menu).
            "contact-favourite" => {
                match (key_or_chat_contact(&value, &ids), value["favourite"].as_bool()) {
                    (Some(pk), Some(on)) => if app.set_favourite(pk,on) {Ok(())} else {Err("Contact unavailable")},
                    _ => Err("Select a contact"),
                }
            },
            "contact-reset-path" => match contact_key(&value) {
                Some(pk) => if app.reset_contact_path(pk) {Ok(())} else {Err("Contact unavailable")},
                None => Err("Select a contact"),
            },
            "contact-delete" => (|| {
                let pk = contact_key(&value).ok_or("Select a contact")?;
                let name = app.contact(&pk).map(|c|c.name.clone()).ok_or("Contact unavailable")?;
                if !confirmed(&value,"REMOVE") {return Err("Contact removal requires confirmation");}
                app.remove_contact(pk,&name);
                if clear_history_too(&value) {app.clear_history(ChatKey::Contact(pk));}
                Ok(())
            })(),
            "contact-bulk" => match bulk_contact_change(&mut app,&value) {
                Ok(changed) => {reply(req,202,json!({"accepted":true,"changed":changed}));continue;}
                Err(e) => Err(e),
            },
            "advert" => {app.advert(value["flood"].as_bool().unwrap_or(false));Ok(())}
            "clock" => {app.sync_clock();Ok(())}
            "name" if !text("name").trim().is_empty() && text("name").len()<=31 && !text("name").contains('\0') => {app.save_name(text("name"));Ok(())}
            _ => Err("Unsupported or invalid action"),
        };
        if let Some((chat, typed)) = lite_form {
            // Sent: back to the conversation, where the message appears. Not sent: the conversation with the reason
            // and the text kept.
            let chat = chat.map_or(String::new(), |c| c.to_string());
            match result {
                Ok(()) => see_other(req, &format!("/lite?c={chat}#end")),
                Err(e) => {
                    let page = crate::lite::render(&kindle_snapshot(&app, &mut ids), &format!("c={chat}"), Some(&typed), Some(e), crate::util::now());
                    respond(req, 400, "text/html; charset=utf-8", page.into_bytes());
                }
            }
            continue;
        }
        if let Some((reply_query, typed)) = eink_form {
            // Sent: back to the latest page, where the reply appears. Not sent: the reply page again, with the reason
            // and the text kept.
            match result {
                Ok(()) => see_other(req, "/eink"),
                Err(e) => match crate::eink::reply_page(&kindle_snapshot(&app, &mut ids), &reply_query, Some(&typed), Some(e)) {
                    Some(page) => respond(req, 400, "text/html; charset=utf-8", page.into_bytes()),
                    None => see_other(req, "/eink"),
                },
            }
            continue;
        }
        if let Err(e)=result {reply(req,400,json!({"error":e}));} else {reply(req,202,json!({"accepted":true,"changes":app.changes_since(first_change)}));}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contacts_off_the_radio_are_listed_as_removed_newest_first_with_their_type() {
        let mut app = crate::app::tests::test_app();
        let known = |pk: u8, kind: u8, name: &str, removed: Option<(u64, &str)>| crate::store::KnownContact { pubkey: [pk; 32], kind, name: name.into(), removed: removed.map(|(at, by)| (at, by.to_string())) };
        app.known = vec![known(1, kind::ROOM, "Hut", Some((100, "radio"))), known(2, kind::COMPANION, "Sam", Some((200, "you"))), known(3, kind::REPEATER, "Hill", None)];
        let body = contacts_json(&app, &mut HashMap::new());
        let removed: Vec<_> = body["removed"].as_array().unwrap().iter().map(|r| (r["name"].as_str().unwrap().to_string(), r["type"].as_str().unwrap().to_string(), r["removedBy"].as_str().unwrap().to_string())).collect();
        assert_eq!(removed, [("Sam".to_string(), "companion".to_string(), "you".to_string()), ("Hut".to_string(), "room".to_string(), "radio".to_string())]);
        assert_eq!(history_kind(&app, &[1; 32]), "room", "a dropped room keeps its kind");
        assert_eq!(history_kind(&app, &[9; 32]), "dm");
    }

    #[test]
    fn changes_are_reported_by_number() {
        use crate::app::Change;
        let mut app = crate::app::tests::test_app();
        app.changes.extend([
            Change { id: 4, label: "Tuning".into(), outcome: Outcome::Done },
            Change { id: 5, label: "Region".into(), outcome: Outcome::Failed("the radio refused it (unsupported command)".into()) },
            Change { id: 6, label: "Name".into(), outcome: Outcome::Waiting },
        ]);
        assert_eq!(changes_json(&app, &[5, 6, 9]), json!({"changes":[
            {"id":5,"label":"Region","state":"failed","error":"the radio refused it (unsupported command)"},
            {"id":6,"label":"Name","state":"waiting"}]}), "one no longer remembered is left out");
    }

    #[test]
    fn blocked_senders_are_hidden_until_unblocked() {
        use crate::app::{Channel, Message, Status};
        let (ann, ben) = ([0xA1; 32], [0xB2; 32]);
        let mut app = crate::app::tests::app_with_contacts(&[(ann, "Ann"), (ben, "Ben")], &[]);
        let public = [1; 16];
        app.channels = vec![Channel { idx: 0, name: "Public".into(), secret: public }];
        let post = |id: u64, author: &str, out: bool| Message { id, out, ts: id as u32, recv: id, author: author.into(), text: format!("hi {id}"),
            status: Status::Received, txt_type: 0, snr: None, path_len: 0, ack: 0, attempt: 0, deadline: None, repeats: Vec::new() };
        app.chats.entry(ChatKey::Channel(public)).or_default().msgs.extend([post(1, "Ann", false), post(2, "Sam", false), post(3, "Ann", true), post(4, "Ben", false)]);
        app.chats.entry(ChatKey::Contact(ann)).or_default().msgs.push(post(5, "", false));
        let (mut ids, mut cache) = (HashMap::new(), StateCache::default());
        let mut state = |app: &App| -> (Vec<String>, Vec<u64>) {
            let body: Value = serde_json::from_str(&state_body(app, &mut ids, &mut cache, None, None, None, false)).unwrap();
            let names = body["contacts"].as_array().unwrap().iter().map(|c| c["name"].as_str().unwrap().to_string()).collect();
            let posts = body["channels"][0]["messages"].as_array().unwrap().iter().map(|m| m[4].as_u64().unwrap()).collect();
            (names, posts)
        };
        assert_eq!(state(&app), (vec!["Ann".to_string(), "Ben".into()], vec![4, 3, 2, 1]));
        app.set_blocked_contact(ann, true).unwrap();
        assert_eq!(state(&app), (vec!["Ben".to_string()], vec![4, 3, 2]), "Ann's conversation and posts are hidden, not our own");
        app.set_blocked_name("Sam", true).unwrap();
        assert_eq!(state(&app).1, [4, 3]);
        let listed = contacts_json(&app, &mut HashMap::new());
        assert_eq!(listed["blocked"]["names"], json!(["Ann", "Sam"]));
        assert_eq!(listed["blocked"]["keys"][0]["name"], "Ann");
        assert_eq!(listed["contacts"].as_array().unwrap().iter().map(|c| c["blocked"].as_bool().unwrap()).collect::<Vec<_>>(), [true, false]);
        app.set_blocked_name("Ann", false).unwrap();
        assert_eq!(state(&app), (vec!["Ann".to_string(), "Ben".into()], vec![4, 3, 1]), "unblocking the name lets the companion back too");
        assert!(app.set_blocked_name(" ", true).is_err());
    }

    #[test]
    fn repeater_radio_settings_are_written_as_the_repeater_reads_them() {
        assert_eq!(radio_setting(869_525, 250_000, 11, 5), "869.525,250,11,5");
        assert_eq!(radio_setting(910_525, 62_500, 7, 5), "910.525,62.5,7,5");
        assert_eq!(radio_setting(433_000, 125_000, 12, 8), "433,125,12,8");
    }

    #[test]
    fn the_repeater_page_names_neighbours_and_masks_passwords_waiting_to_go() {
        let mut app = crate::app::tests::app_with_contacts(&[([0xA1; 32], "Ann")], &[]);
        let pk = [0x22; 32];
        let admin = app.admin(pk);
        admin.neighbours = Some((10, 2, vec![crate::repeater::Neighbour { prefix: vec![0xA1; 6], heard_ago: 30, snr: 6.5 }, crate::repeater::Neighbour { prefix: vec![0xEE; 4], heard_ago: 90, snr: -2.0 }]));
        admin.command("password hunter2");
        admin.readings.insert("clock".into(), crate::repeater::Reading { value: Some("00:01 - 29/2/2024 UTC".into()), error: None, at: 1_709_164_800 });
        let page = repeater_json(&app, &pk, true);
        assert_eq!(page["neighbours"]["list"][0]["name"], "Ann");
        assert_eq!(page["neighbours"]["list"][1]["name"], Value::Null);
        assert_eq!(page["pending"], json!(["password ••••••"]));
        assert_eq!(page["clock"]["offset"], 60, "the repeater is a minute ahead");
        assert_eq!((page["login"]["state"].as_str(), page["login"]["remembered"].as_bool()), (Some("out"), Some(true)));
        assert!(!page.to_string().contains("hunter2"));
    }

    /// /api/state as it was built before its messages were kept between polls.
    fn state_body(app: &App, ids: &mut HashMap<ChatKey, usize>, cache: &mut StateCache, seed: Option<&[u8;32]>, session: Option<&str>, saved: Option<&Target>, paused: bool) -> String {
        state_parts(app, ids, cache, seed, session, saved, paused).body(cache, None)
    }
    fn reference_state(app: &App, ids: &mut HashMap<ChatKey, usize>, seed: Option<&[u8;32]>, session: Option<&str>, saved: Option<&Target>, paused: bool) -> Value {
        let channels: Vec<_> = app.channels.iter().map(|ch| {
            let k = ChatKey::Channel(ch.secret);
            let next = ids.len(); let id = *ids.entry(k).or_insert(next);
            let chat = app.chats.get(&k);
            let messages: Vec<_> = chat.into_iter().flat_map(|c| c.msgs.iter().rev()).map(|m| web_message(id, m)).collect();
            json!({"id":id,"slot":ch.idx,"preferenceId":seed.map(|seed|channel_preference_id(seed,&ch.secret)),"name":app.chat_title(&k),"confirmed":app.channel_confirmed(&ch.secret),"unread":chat.map_or(0,|c| c.unread),"region":app.channel_region(&ch.secret),"messages":messages})
        }).collect();
        let mut contacts: Vec<_> = app.contacts.iter().filter_map(|c| {
            let kind = contact_kind(c.kind)?;
            let key = ChatKey::Contact(c.pubkey);
            let next = ids.len(); let id = *ids.entry(key).or_insert(next);
            let chat = app.chats.get(&key);
            let messages: Vec<_> = chat.into_iter().flat_map(|c| c.msgs.iter().rev()).map(|m| web_message(id,m)).collect();
            let remote = app.remotes.get(&c.pubkey);
            Some(json!({"id":id,"preferenceId":seed.map(|seed|contact_preference_id(seed,&c.pubkey)),"kind":kind,"name":app.chat_title(&key),"favourite":c.is_favourite(),"unread":chat.map_or(0,|c|c.unread),"messages":messages,"joined":remote.and_then(|r|r.logged_in).is_some(),"busy":remote.and_then(|r|r.busy),"login_error":remote.and_then(|r|r.login_error.as_deref())}))
        }).collect();
        contacts.extend(history_only_contacts(app).into_iter().map(|pk| {
            let key = ChatKey::Contact(pk);
            let next = ids.len(); let id = *ids.entry(key).or_insert(next);
            let chat = app.chats.get(&key);
            let messages: Vec<_> = chat.into_iter().flat_map(|c| c.msgs.iter().rev()).map(|m| web_message(id,m)).collect();
            json!({"id":id,"preferenceId":seed.map(|seed|contact_preference_id(seed,&pk)),"kind":history_kind(app, &pk),"name":app.chat_title(&key),"unread":chat.map_or(0,|c|c.unread),"messages":messages,"joined":false,"busy":null,"login_error":null,"onRadio":false})
        }));
        let radio = app.me.as_ref().map(|m| json!({"name":m.name,"frequency":m.freq_khz,"bandwidth":m.bw_hz,"sf":m.sf,"cr":m.cr,"power":m.tx_power,"maxPower":m.max_tx_power,"lat":m.lat,"lon":m.lon,"repeat":app.device.as_ref().and_then(|d| d.repeat),"clock":app.device_clock.map(|(t,_)|t)}));
        json!({"connection":match &app.conn {Conn::Connected=>"Connected",Conn::Disconnected=>"Disconnected",Conn::Connecting(_)=>"Connecting"},"channelSyncReady":app.channel_sync_ready(),"preferenceSession":session,"radioIdentity":app.me.as_ref().map(|m|crate::util::hex(&m.pubkey)),"channels":channels,"contacts":contacts,"radio":radio,"remembered":saved.is_some(),"link":link_json(app,saved,paused),"limit":channel_text_limit(app.me.as_ref().map_or("",|m|m.name.as_str())),"limits":{"dm":MAX_TEXT_BYTES,"room":MAX_ROOM_POST_BYTES,"channel":channel_text_limit(app.me.as_ref().map_or("",|m|m.name.as_str()))},"regions":regions_json(app)})
    }

    #[test]
    fn kept_state_messages_match_a_fresh_build_after_every_change() {
        use crate::app::{Channel, Message, Status};
        let (ann, ben) = ([0xA1; 32], [0xB2; 32]);
        let mut app = crate::app::tests::app_with_contacts(&[(ann, "Ann"), (ben, "Ben")], &[]);
        let (public, quiet) = ([1; 16], [2; 16]);
        app.channels = vec![Channel { idx: 0, name: "Public".into(), secret: public }, Channel { idx: 1, name: "#quiet".into(), secret: quiet }];
        let message = |id: u64, out: bool| Message { id, out, ts: 1_000 + id as u32, recv: 1_000 + id, author: format!("Sam {id}"), text: format!("text \"{id}\"\n"),
            status: if out { Status::Sent } else { Status::Received }, txt_type: 0, snr: Some(-3.5), path_len: 2, ack: 0, attempt: 0, deadline: None, repeats: Vec::new() };
        for id in 1..=300 { app.chats.entry(ChatKey::Channel(public)).or_default().msgs.push(message(id, id % 7 == 0)); }
        for id in 301..=310 { app.chats.entry(ChatKey::Contact(ann)).or_default().msgs.push(message(id, id % 2 == 0)); }
        let seed = [9; 32];
        let (mut ids, mut fresh_ids, mut cache) = (HashMap::new(), HashMap::new(), StateCache::default());
        let mut check = |app: &App, what: &str| {
            let body: Value = serde_json::from_str(&state_body(app, &mut ids, &mut cache, Some(&seed), Some("session"), None, false)).unwrap();
            assert_eq!(body, reference_state(app, &mut fresh_ids, Some(&seed), Some("session"), None, false), "{what}");
            cache.messages.get(&ChatKey::Contact(ann)).map(|m| m.json.as_ptr())
        };
        let full: Value = serde_json::from_str(&state_body(&app, &mut HashMap::new(), &mut StateCache::default(), None, None, None, false)).unwrap();
        assert_eq!(full["channels"][0]["messages"].as_array().unwrap().len(), 300);
        let kept = check(&app, "first poll");
        assert_eq!(check(&app, "unchanged"), kept, "an unchanged conversation reuses its JSON");
        app.chats.get_mut(&ChatKey::Channel(public)).unwrap().msgs[290].status = Status::Delivered(1200);
        check(&app, "a status change among the newest messages");
        app.chats.get_mut(&ChatKey::Channel(public)).unwrap().msgs[3].status = Status::Failed;
        check(&app, "a status change beyond the former 250-message limit");
        app.expire_history(1004, false);
        assert_eq!(app.chats[&ChatKey::Channel(public)].msgs.len(), 297);
        check(&app, "expiry without a new arrival");
        app.chats.get_mut(&ChatKey::Contact(ann)).unwrap().msgs.push(message(311, true));
        assert_ne!(check(&app, "a new message"), kept);
        app.chats.get_mut(&ChatKey::Contact(ann)).unwrap().msgs.retain(|m| m.id != 305);
        check(&app, "a message removed");
        app.chats.entry(ChatKey::Channel(quiet)).or_default().msgs.push(message(400, false));
        check(&app, "a first message in a quiet channel");
        app.contacts.retain(|c| c.pubkey != ann);
        assert!(check(&app, "a contact removed").is_some(), "a companion dropped from the radio keeps its conversation");
        app.contacts.retain(|c| c.pubkey != ben);
        check(&app, "a contact with no messages removed");
        app.chats.remove(&ChatKey::Contact(ann));
        assert_eq!(check(&app, "its history deleted"), None, "a conversation no longer listed is forgotten");
        app.chats.remove(&ChatKey::Channel(public));
        check(&app, "history deleted");
    }

    #[test]
    fn a_page_is_sent_only_the_conversations_that_changed() {
        use crate::app::{Channel, Message, Status};
        let mut app = crate::app::tests::app_with_contacts(&[], &[]);
        let (a, b) = ([1; 16], [2; 16]);
        app.channels = vec![Channel { idx: 0, name: "A".into(), secret: a }, Channel { idx: 1, name: "B".into(), secret: b }];
        let message = |id: u64| Message { id, out: false, ts: id as u32, recv: id, author: "Sam".into(), text: format!("hello {id}"), status: Status::Received,
            txt_type: 0, snr: None, path_len: 0, ack: 0, attempt: 0, deadline: None, repeats: Vec::new() };
        app.chats.entry(ChatKey::Channel(a)).or_default().msgs.push(message(1));
        app.chats.entry(ChatKey::Channel(b)).or_default().msgs.push(message(2));
        let (mut ids, mut cache) = (HashMap::new(), StateCache::default());
        let first = state_parts(&app, &mut ids, &mut cache, None, None, None, false);
        cache.remember(&first);
        assert_eq!(state_parts(&app, &mut ids, &mut cache, None, None, None, false).tag, first.tag, "an unchanged state keeps its tag");
        app.chats.get_mut(&ChatKey::Channel(b)).unwrap().msgs.push(message(3));
        let next = state_parts(&app, &mut ids, &mut cache, None, None, None, false);
        assert_ne!(next.tag, first.tag);
        let known = cache.sent[0].1.clone();
        let body: Value = serde_json::from_str(&next.body(&cache, Some(&known))).unwrap();
        assert_eq!((&body["channels"][0]["same"], body["channels"][0].get("messages")), (&json!(true), None));
        assert_eq!((body["channels"][1].get("same"), body["channels"][1]["messages"].as_array().unwrap().len()), (None, 2));
        for id in 10..30 { app.chats.get_mut(&ChatKey::Channel(b)).unwrap().msgs.push(message(id)); let s = state_parts(&app, &mut ids, &mut cache, None, None, None, false); cache.remember(&s); }
        assert_eq!(cache.sent.len(), STATES_REMEMBERED);
    }

    #[test]
    fn answers_are_compressed_for_browsers_that_take_it() {
        let req = |value: &str| -> Request { tiny_http::TestRequest::new().with_header(Header::from_bytes("Accept-Encoding", value).unwrap()).into() };
        for (value, takes) in [("gzip, deflate, br", true), ("br, GZIP;q=0.5", true), ("gzip;q=0", false), ("identity", false), ("x-gzip-like", false)] {
            assert_eq!(accepts_gzip(&req(value)), takes, "{value}");
        }
        let text = b"hello mesh ".repeat(500);
        let mut back = Vec::new();
        flate2::read::GzDecoder::new(gzip(&text, 3).as_slice()).read_to_end(&mut back).unwrap();
        assert_eq!(back, text);
    }

    #[test]
    fn synced_layout_saves_with_growing_revisions() {
        let dir=std::env::temp_dir().join(format!("farscape-layout-sync-{}",std::process::id()));
        let _=std::fs::remove_dir_all(&dir);
        let path=dir.join("web-layout-sync.json");
        assert_eq!(layout_sync_reply(&path,None),json!({"revision":null}),"nothing synced yet");
        let good=br#"{"layout":{"format":"farscape-track-layout","version":1,"settings":{"channelLabelMode":"name"},"emojis":{}}}"#;
        let first=save_synced_layout(&path,good,5000).unwrap();
        assert_eq!(first,5000);
        let full=layout_sync_reply(&path,None);
        assert_eq!(full["layout"]["settings"]["channelLabelMode"],"name");
        assert_eq!(layout_sync_reply(&path,Some(5000)),json!({"revision":5000}),"a browser with the latest gets only the revision");
        assert!(layout_sync_reply(&path,Some(4000))["layout"].is_object());
        assert_eq!(save_synced_layout(&path,good,100).unwrap(),5001,"the revision grows even if the clock went back");
        assert_eq!(save_synced_layout(&path,good,9000).unwrap(),9000);
        assert!(save_synced_layout(&path,br#"{"layout":{"format":"farscape-profile","version":1,"settings":{}}}"#,9999).is_err());
        assert!(save_synced_layout(&path,br#"{"layout":{"format":"farscape-track-layout","version":1,"settings":[]}}"#,9999).is_err());
        assert!(save_synced_layout(&path,b"nope",9999).is_err());
        assert_eq!(layout_sync_reply(&path,None)["revision"],9000,"rejected saves change nothing");
        let _=std::fs::remove_dir_all(&dir);
    }
    #[test]
    fn named_profiles_save_list_and_delete() {
        let dir=std::env::temp_dir().join(format!("farscape-profiles-{}",std::process::id()));
        let _=std::fs::remove_dir_all(&dir);
        let good=|name:&str|format!(r#"{{"name":{},"profile":{{"format":"farscape-profile","version":1,"settings":{{"themeStyle":"leaf"}}}}}}"#,json!(name));
        assert!(update_profile(&dir,good("  Kitchen tablet 📡 ").as_bytes()).is_ok());
        assert!(update_profile(&dir,good("alice").as_bytes()).is_ok());
        let names: Vec<_>=list_profiles(&dir).iter().map(|p|p["name"].as_str().unwrap().to_owned()).collect();
        assert_eq!(names,["alice","Kitchen tablet 📡"]);
        assert_eq!(std::fs::read_to_string(profile_path(&dir,"alice")).unwrap().contains("leaf"),true);
        assert!(update_profile(&dir,good("../escape").as_bytes()).is_ok());
        assert!(std::fs::read_dir(&dir).unwrap().count()==3,"any name stays inside the folder");
        assert!(update_profile(&dir,good("").as_bytes()).is_err());
        assert!(update_profile(&dir,good(&"x".repeat(41)).as_bytes()).is_err());
        assert!(update_profile(&dir,br#"{"name":"bad","profile":{"format":"farscape-track-layout","version":1,"settings":{}}}"#).is_err());
        assert!(update_profile(&dir,br#"{"name":"bad","profile":{"format":"farscape-profile","version":1,"settings":[]}}"#).is_err());
        assert!(update_profile(&dir,b"not json").is_err());
        assert!(update_profile(&dir,br#"{"name":"alice","delete":true}"#).is_ok());
        assert!(update_profile(&dir,br#"{"name":"alice","delete":true}"#).is_err());
        assert_eq!(list_profiles(&dir).len(),2);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_favourite_is_named_by_key_or_by_chat_and_shown_with_the_chat() {
        let (ann, ben, hill) = ([0x11; 32], [0x22; 32], [0x33; 32]);
        let mut app = crate::app::tests::app_with_contacts(&[(ann, "Ann"), (ben, "Ben")], &[]);
        crate::app::tests::hear(&mut app, hill, kind::REPEATER, "Hill", &[], true);
        app.contacts.iter_mut().find(|c| c.pubkey == ben).unwrap().flags |= 1;
        app.contacts.iter_mut().find(|c| c.pubkey == hill).unwrap().flags |= 1;
        app.channels = vec![crate::app::Channel { idx: 0, name: "Public".into(), secret: [1; 16] }];
        let (mut ids, mut cache) = (HashMap::new(), StateCache::default());
        let body: Value = serde_json::from_str(&state_body(&app, &mut ids, &mut cache, None, None, None, false)).unwrap();
        let shown: Vec<_> = body["contacts"].as_array().unwrap().iter().map(|c| (c["name"].as_str().unwrap(), c["favourite"].as_bool())).collect();
        assert_eq!(shown, [("Ann", Some(false)), ("Ben", Some(true))], "repeaters have no chat");
        assert_eq!(repeater_json(&app, &hill, false)["favourite"], true, "the repeater page says so");
        let id = |key: ChatKey| json!(ids[&key]);
        assert_eq!(key_or_chat_contact(&json!({"destination":id(ChatKey::Contact(ben))}), &ids), Some(ben));
        assert_eq!(key_or_chat_contact(&json!({"key":crate::util::hex(&ann),"destination":id(ChatKey::Contact(ben))}), &ids), Some(ann), "a key wins");
        assert_eq!(key_or_chat_contact(&json!({"destination":id(ChatKey::Channel([1; 16]))}), &ids), None, "not a channel");
        assert_eq!(key_or_chat_contact(&json!({"destination":999}), &ids), None);
        assert_eq!(key_or_chat_contact(&json!({}), &ids), None);
    }

    #[test]
    fn bulk_contact_changes_apply_to_each_selected_contact() {
        let (ann, ben, cat) = ([0x11; 32], [0x22; 32], [0x33; 32]);
        let mut app = crate::app::tests::app_with_contacts(&[(ann, "Ann"), (ben, "Ben")], &[(cat, "Cat")]);
        let hex = |pk: &[u8; 32]| crate::util::hex(pk);
        let bulk = |app: &mut App, v: Value| bulk_contact_change(app, &v);
        assert_eq!(bulk(&mut app, json!({"change":"favourite","keys":[hex(&ann),hex(&ben),hex(&cat)]})), Ok(2), "the heard node is skipped");
        assert_eq!(bulk(&mut app, json!({"change":"remove","keys":[hex(&ann)]})), Err("Contact removal requires confirmation"));
        assert_eq!(bulk(&mut app, json!({"change":"add","keys":[hex(&cat),hex(&ann)]})), Ok(1), "only heard nodes are added");
        assert_eq!(bulk(&mut app, json!({"change":"dismiss","keys":[hex(&cat)]})), Ok(1));
        assert!(app.discovered.is_empty());
        assert_eq!(bulk(&mut app, json!({"change":"favourite","keys":[]})), Err("Select some contacts"));
        assert_eq!(bulk(&mut app, json!({"change":"melt","keys":[hex(&ann)]})), Err("Unknown bulk change"));
        let removals = crate::app::tests::queued_commands(&app).len();
        assert_eq!(bulk(&mut app, json!({"change":"remove","confirm":"REMOVE","keys":[hex(&ann),hex(&ben)]})), Ok(2));
        assert_eq!(crate::app::tests::queued_commands(&app)[removals..].iter().filter(|r| matches!(r, crate::radio::Request::RemoveContact(_))).count(), 2);
    }

    #[test]
    fn the_connection_page_never_shows_the_bluetooth_pin() {
        let ble=Target::Ble{id:"AA:BB".into(),name:"MeshPod".into(),pin:123456};
        let shown=describe_target(&ble);
        assert_eq!(shown,json!({"kind":"ble","endpoint":"AA:BB","name":"MeshPod"}));
        let app=crate::app::tests::app_with_contacts(&[],&[]);
        let link=link_json(&app,Some(&ble),false);
        assert!(!link.to_string().contains("123456"));
        assert_eq!(link["status"],"Connected");assert_eq!(link["autoReconnect"],true);
        assert_eq!(link_json(&app,Some(&ble),true)["autoReconnect"],false,"a manual disconnect pauses reconnection");
        assert_eq!(link_json(&app,None,false)["saved"],Value::Null);
    }

    #[test]
    fn eink_reply_forms_are_decoded() {
        let f = form_fields(b"track=3&msg=12&text=%40%5BSam%5D+hi+%F0%9F%93%A1+50%25&empty=&bad=%zz%4");
        assert_eq!(f["track"], "3"); assert_eq!(f["msg"], "12");
        assert_eq!(f["text"], "@[Sam] hi \u{1F4E1} 50%");
        assert_eq!(f["empty"], ""); assert_eq!(f["bad"], "%zz%4", "broken escapes are kept as typed");
    }

    #[test]
    fn saved_ble_target_is_selected_for_startup_retry() {
        let target=Target::Ble{id:"device-address".into(),name:"Companion".into(),pin:123456};
        let saved=decode_target(&encode_target(&target));
        assert_eq!(startup_retry_target(false,true,true,None,saved.as_ref()),Some(target));
    }

    #[test]
    fn startup_retry_respects_pause_connection_and_retry_deadline() {
        let target=Target::Tcp("127.0.0.1:4500".parse().unwrap());
        assert_eq!(startup_retry_target(true,true,true,None,Some(&target)),None);
        assert_eq!(startup_retry_target(false,false,true,None,Some(&target)),None);
        assert_eq!(startup_retry_target(false,true,false,None,Some(&target)),None);
    }

    #[test]
    fn only_the_configured_peer_can_supply_the_external_scheme() {
        let addr = "127.0.0.1:8876".parse().unwrap();
        let proxy = Some("127.0.0.1".parse().unwrap());
        let other = Some("192.0.2.10".parse().unwrap());
        let host = Header::from_bytes("Host", "radio.example").unwrap();
        let proto = Header::from_bytes("X-Forwarded-Proto", "https").unwrap();
        let headers = [host.clone(), proto.clone()];
        let origin = |trusted, peer, headers: &[Header]| request_origin(addr, false, trusted, peer, headers);
        assert_eq!(origin(proxy, proxy, &headers).as_deref(), Some("https://radio.example"));
        assert_eq!(origin(None, proxy, &headers), None);
        assert_eq!(origin(proxy, other, &headers), None);
        assert_eq!(origin(proxy, None, &headers), None);
        assert_eq!(origin(proxy, proxy, &headers[..1]), None);
        assert_eq!(origin(proxy, proxy, &[host.clone(), proto.clone(), proto.clone()]), None);
        assert_eq!(origin(proxy, proxy, &[host.clone(), host, proto.clone()]), None);
        let direct = Header::from_bytes("Host", "127.0.0.1:8876").unwrap();
        assert_eq!(origin(proxy, other, &[direct, proto]).as_deref(), Some("http://127.0.0.1:8876"));
    }

    #[test]
    fn proxy_origin_uses_browser_ports_and_rejects_malformed_authorities() {
        for (host, scheme, expected) in [
            ("Radio.Example:443", "https", "https://radio.example"),
            ("sub.mesh.example:8443", "https", "https://sub.mesh.example:8443"),
            ("localhost:80", "http", "http://localhost"),
            ("[::1]:8088", "http", "http://[::1]:8088"),
        ] {
            assert_eq!(proxy_origin(host, scheme).as_deref(), Some(expected));
        }
        for host in ["", "x..y", "a,b", "user@name", "bad/path", "bad:0", "bad:65536", "bad:", "[bad]"] {
            assert_eq!(proxy_origin(host, "https"), None);
        }
        assert_eq!(proxy_origin("mesh.example", "https,http"), None);
        assert_eq!(proxy_origin("mesh.example", "ftp"), None);
    }

    fn valid_host_http(addr: SocketAddr, host: &str) -> bool { valid_host(addr, host, false) }

    #[test]
    fn over_https_any_name_on_the_port_is_accepted() {
        let wildcard: SocketAddr = "0.0.0.0:8876".parse().unwrap();
        assert!(valid_host(wildcard, "farscape.home.arpa:8876", true));
        assert!(valid_host(wildcard, "192.168.1.25:8876", true));
        assert!(valid_host(wildcard, "[fd00::1]:8876", true));
        assert!(!valid_host(wildcard, "farscape.home.arpa:9999", true));
        assert!(!valid_host(wildcard, "farscape.home.arpa", true), "no port means 443");
        assert!(!valid_host(wildcard, "bad/name:8876", true));
        assert!(!valid_host(wildcard, ":8876", true));
        let https: SocketAddr = "0.0.0.0:443".parse().unwrap();
        assert!(valid_host(https, "farscape.home.arpa", true));
        assert!(valid_host(https, "[fd00::1]", true));
        assert!(!valid_host(https, "[fd00::1", true));
        assert!(!valid_host(wildcard, "example.com:8876", false), "plain HTTP still takes addresses only");
    }

    #[test]
    fn wildcard_bind_accepts_numeric_hosts_on_its_port() {
        let wildcard = "0.0.0.0:8876".parse().unwrap();
        assert!(valid_host_http(wildcard, "127.0.0.1:8876"));
        assert!(valid_host_http(wildcard, "192.168.1.25:8876"));
        assert!(!valid_host_http(wildcard, "example.com:8876"));
        assert!(!valid_host_http(wildcard, "192.168.1.25:9999"));
        assert!(!valid_host_http("127.0.0.1:8876".parse().unwrap(), "192.168.1.25:8876"));
        assert!(!valid_host_http("127.0.0.1:8876".parse().unwrap(), "127.0.0.1"));
    }

    #[test]
    fn specific_bind_on_port_80_accepts_host_without_port() {
        assert!(valid_host_http("192.168.1.25:80".parse().unwrap(), "192.168.1.25"));
        assert!(valid_host_http("192.168.1.25:80".parse().unwrap(), "192.168.1.25:80"));
        assert!(valid_host_http("[::1]:80".parse().unwrap(), "[::1]"));
        assert!(!valid_host_http("192.168.1.25:80".parse().unwrap(), "192.168.1.26"));
    }

    #[test]
    fn companion_profiles_reopen_and_can_be_forgotten() {
        let dir=std::env::var_os("TMPDIR").map(std::path::PathBuf::from).unwrap_or_else(std::env::temp_dir).join(format!("mesh-profile-test-{}",std::process::id()));
        std::fs::create_dir(&dir).unwrap(); let path=dir.join("profile.json");
        for target in [Target::Tcp("127.0.0.1:4500".parse().unwrap()),Target::Serial("/dev/ttyACM0".into()),Target::Ble{id:"id".into(),name:"Companion".into(),pin:123456}] {
            save_target(&path,Some(&target)).unwrap(); assert_eq!(load_target(&path),Some(target));
        }
        #[cfg(unix)] {use std::os::unix::fs::PermissionsExt;assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode()&0o777,0o600);}
        save_target(&path,None).unwrap();assert_eq!(load_target(&path),None);
        // A save interrupted before its rename (power loss) leaves the temporary file behind;
        // later saves must still work.
        std::fs::write(path.with_extension("new"),b"{\"partial").unwrap();
        let target=Target::Tcp("127.0.0.1:4501".parse().unwrap());
        save_target(&path,Some(&target)).unwrap();assert_eq!(load_target(&path),Some(target));
        assert!(!path.with_extension("new").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn new_contact_requests_are_validated() {
        let key = "ab".repeat(32);
        assert_eq!(parse_new_contact(&json!({"key":key,"name":" Sam ","type":"room"})), Ok(([0xab;32],"Sam".into(),kind::ROOM)));
        assert_eq!(parse_new_contact(&json!({"key":key.to_uppercase()})), Ok(([0xab;32],"abababab".into(),kind::COMPANION)));
        assert!(parse_new_contact(&json!({"key":&key[2..]})).is_err());
        assert!(parse_new_contact(&json!({"key":"0".repeat(64)})).is_err());
        assert!(parse_new_contact(&json!({"key":"zz".repeat(32)})).is_err());
        assert_eq!(parse_new_contact(&json!({"key":key,"type":"repeater"})).map(|c|c.2), Ok(kind::REPEATER));
        assert_eq!(parse_new_contact(&json!({"key":key,"type":"sensor"})).map(|c|c.2), Ok(kind::SENSOR));
        assert!(parse_new_contact(&json!({"key":key,"type":"lamp"})).is_err());
        assert!(parse_new_contact(&json!({"key":key,"name":"x".repeat(32)})).is_err());
        assert!(parse_new_contact(&json!({"key":key,"name":"a\nb"})).is_err());
    }

    #[test]
    fn reset_requires_explicit_confirmation() {
        assert!(!confirmed(&json!({"op":"reset"}), "RESET"));
        assert!(!confirmed(&json!({"confirm":"reset"}), "RESET"));
        assert!(confirmed(&json!({"confirm":"RESET"}), "RESET"));
    }

    #[test]
    fn preference_seed_is_persistent_and_private() {
        let dir=std::env::temp_dir().join(format!("farscape-preference-key-{}-{}",std::process::id(),crate::util::now()));
        std::fs::create_dir_all(&dir).unwrap(); let path=dir.join("key");
        let first=preference_seed(&path).unwrap(); assert_eq!(first,preference_seed(&path).unwrap());
        #[cfg(unix)] {use std::os::unix::fs::PermissionsExt;assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,0o600);}
        // A key file cut short while first written (power loss) is replaced, not rejected forever.
        for partial in [&[][..],&first[..5]] {
            std::fs::write(&path,partial).unwrap();
            let fresh=preference_seed(&path).unwrap(); assert_eq!(fresh,preference_seed(&path).unwrap()); assert_ne!(fresh,first);
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn channel_preference_ids_are_stable_opaque_and_keyed() {
        let seed=[7u8;32]; let secret=[9u8;16];
        let id=channel_preference_id(&seed,&secret);
        assert_eq!(id,channel_preference_id(&seed,&secret));
        assert_ne!(id,channel_preference_id(&[8;32],&secret));
        assert_ne!(id,channel_preference_id(&seed,&[10;16]));
        assert!(!id.contains(&crate::util::hex(&secret)));
        assert_ne!(id,contact_preference_id(&seed,&[9;32]));
    }

    #[test]
    fn connection_burst_is_answered() {
        // A browser loading the page opens several keep-alive connections at once and keeps them
        // open. Each must be served without waiting for another to close (vendor/tiny_http).
        use std::io::{Read as _, Write as _};
        let server = std::sync::Arc::new(Server::http("127.0.0.1:0").unwrap());
        let port = server.server_addr().to_ip().unwrap().port();
        let responder = server.clone();
        std::thread::spawn(move || { for req in responder.incoming_requests() { send(req, Response::from_string("ok")); } });
        for round in 0..3 {
            let mut socks: Vec<_> = (0..8).map(|_| std::net::TcpStream::connect(("127.0.0.1", port)).unwrap()).collect();
            for s in &mut socks {
                s.write_all(format!("GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: keep-alive\r\n\r\n").as_bytes()).unwrap();
                s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            }
            let answered = socks.iter_mut().map(|s| { let mut b = [0u8; 12]; s.read_exact(&mut b).is_ok() && b.starts_with(b"HTTP/1.1 200") }).filter(|&ok| ok).count();
            assert_eq!(answered, 8, "round {round}: only {answered} of 8 connections were answered");
            // Keep the connections open into the next round, as a browser would.
            std::mem::forget(socks);
        }
    }

    #[test]
    fn etags_follow_the_body_and_match_conditional_requests() {
        let a=etag(b"{\"x\":1}");
        assert_eq!(a,etag(b"{\"x\":1}"));
        assert_ne!(a,etag(b"{\"x\":2}"));
        assert!(a.starts_with('"') && a.ends_with('"'));
        let req=|value:&str| -> Request { tiny_http::TestRequest::new().with_header(Header::from_bytes("If-None-Match",value).unwrap()).into() };
        assert!(not_modified(&req(&a),&a));
        assert!(not_modified(&req(&format!("\"other\", W/{a}")),&a));
        assert!(not_modified(&req("*"),&a));
        assert!(!not_modified(&req("\"other\""),&a));
        assert!(!not_modified(&tiny_http::TestRequest::new().into(),&a));
    }

    #[test]
    fn every_embedded_asset_has_a_unique_path() {
        let mut paths: Vec<_>=ASSETS.iter().map(|(p,_,_)|*p).collect(); paths.sort(); paths.dedup();
        assert_eq!(paths.len(),ASSETS.len());
    }

    #[test]
    fn web_message_uses_sender_timestamp_unless_missing() {
        let mut m = crate::app::Message { id: 4, out: false, ts: 1_700_000_000, recv: 1_700_003_600,
            author: "Sam".into(), text: "Delayed message".into(), status: crate::app::Status::Received,
            txt_type: 0, snr: None, path_len: 0, ack: 0, attempt: 0, deadline: None, repeats: vec![] };
        assert_eq!(web_message(0, &m)[1], json!(1_700_000_000u64));
        m.ts = 0;
        assert_eq!(web_message(0, &m)[1], json!(1_700_003_600u64));
    }
}
