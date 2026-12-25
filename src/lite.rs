//! The lite chat page at /lite: chat for browsers too old for the main page (iOS 9 Safari and similar).
//!
//! The main page needs a current browser to parse its scripts, so on anything older it would be blank; it sends
//! such browsers here instead. This page is plain server-rendered HTML: a list of conversations, and one
//! conversation's messages with a text box. Sending is an ordinary form post to `/lite/send`, checked and sent like
//! the main page's messages, that comes back to the conversation; no script is needed for it.
//!
//! A few lines of old-browser-safe script keep a page current: they ask for a short stamp of what it shows
//! (`/lite/stamp`) every few seconds and reload when it changes. A conversation is not reloaded while something is
//! typed in its text box or earlier messages are being read; a "New messages" link appears instead. Without script,
//! the conversation list refreshes once a minute and a conversation has a Refresh link.
//!
//! The styles use only what Safari 9 has: prefixed flexbox, no custom properties, no grid and no gap.

use crate::eink::{clock, day_heading, day_key, esc};
use crate::kindle::{Entry, Kind, Snapshot, Track};
use std::fmt::Write;

/// Messages a conversation page shows; "Earlier messages" pages back through the rest.
const PAGE_SIZE: usize = 50;
/// How often the page checks for changes, in seconds.
const WATCH_SECS: u32 = 5;
/// Without script, the conversation list reloads this often, in seconds. A conversation does not: it would throw
/// away what is being typed.
const LIST_REFRESH_SECS: u32 = 60;
/// A conversation scrolled further than this from its end, in CSS pixels, is being read and is not reloaded.
const READING_PX: u32 = 150;

#[derive(Debug, Default, PartialEq)]
struct Query {
    chat: Option<usize>,
    before: Option<(u64, u64)>,
}

fn parse_query(q: &str) -> Query {
    let mut out = Query::default();
    for (k, v) in q.split('&').filter_map(|kv| kv.split_once('=')) {
        match k {
            "c" => out.chat = v.parse().ok(),
            "before" => out.before = v.split_once('.').and_then(|(t, id)| Some((t.parse().ok()?, id.parse().ok()?))),
            _ => {}
        }
    }
    out
}

fn kind_label(k: Kind) -> &'static str {
    match k {
        Kind::Channel => "Channel",
        Kind::Dm => "Direct message",
        Kind::Room => "Room",
    }
}

/// One conversation's messages, oldest first.
fn messages<'s>(snap: &'s Snapshot, chat: usize) -> Vec<&'s Entry<'s>> {
    let mut list: Vec<&Entry> = snap.entries.iter().filter(|e| e.track == chat).collect();
    list.sort_by_key(|e| (e.time, e.id));
    list
}

/// Conversations for the list: channels always, others once they have messages, newest activity first.
fn conversations<'s>(snap: &'s Snapshot) -> Vec<(&'s Track, Option<&'s Entry<'s>>)> {
    let mut newest: std::collections::HashMap<usize, &Entry> = std::collections::HashMap::new();
    for e in &snap.entries {
        let last = newest.entry(e.track).or_insert(e);
        if (e.time, e.id) > (last.time, last.id) { *last = e; }
    }
    let mut list: Vec<(&Track, Option<&Entry>)> = snap
        .tracks
        .iter()
        .map(|t| (t, newest.get(&t.id).copied()))
        .filter(|(t, last)| t.kind == Kind::Channel || last.is_some())
        .collect();
    list.sort_by(|a, b| b.1.map(|e| (e.time, e.id)).cmp(&a.1.map(|e| (e.time, e.id))).then_with(|| a.0.name.cmp(&b.0.name)));
    list
}

/// A short summary that changes whenever what a page shows changes: a message added or removed, a delivery state,
/// the radio connecting or dropping, or the local date turning. Plain ASCII: the page holds it in a script string.
fn stamp_of(snap: &Snapshot, chat: Option<usize>, now: u64) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut mix = |v: u64| {
        h ^= v;
        h = h.wrapping_mul(0x0100_0000_01b3);
    };
    let mut count = 0u64;
    for e in snap.entries.iter().filter(|e| chat.is_none_or(|c| e.track == c)) {
        count += 1;
        mix(e.id);
        mix(e.track as u64);
        mix(e.delivery.map_or(0, |d| d.len() as u64 + 1));
    }
    let (y, m, d) = day_key(now);
    format!("{count}.{h:x}.{}.{y}-{m}-{d}", snap.connection)
}

/// The stamp of the page this query shows, at time `now` (answer to /lite/stamp).
pub fn stamp(snap: &Snapshot, query: &str, now: u64) -> String {
    let chat = parse_query(query).chat.filter(|c| snap.tracks.iter().any(|t| t.id == *c));
    stamp_of(snap, chat, now)
}

const STYLE: &str = "
*{-webkit-box-sizing:border-box;box-sizing:border-box}
html{background:#13171a;color:#e6ebed}
body{margin:0 auto;max-width:48em;font:17px/1.4 -apple-system,'Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%}
a{color:#7cdbc2}
header{position:relative;padding:.7em 1em;border-bottom:1px solid #343e43;background:#1b2226}
header h1{margin:0;font-size:1.15em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
header .sub{margin:.1em 0 0;font-size:.8em;color:#a9b9c0}
header .back{display:inline-block;margin-bottom:.3em;text-decoration:none;font-weight:bold}
.chats{list-style:none;margin:0;padding:0}
.chats a{display:block;padding:.75em 1em;border-bottom:1px solid #293136;color:#e6ebed;text-decoration:none}
.chats .top{display:-webkit-box;display:-webkit-flex;display:flex}
.chats .name{-webkit-box-flex:1;-webkit-flex:1;flex:1;font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chats time{margin-left:.6em;font-size:.8em;color:#a9b9c0}
.chats .kind{font-size:.75em;color:#a9b9c0;text-transform:uppercase;letter-spacing:.04em}
.chats .preview{display:block;margin-top:.15em;color:#a9b9c0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.log{list-style:none;margin:0;padding:.5em .7em}
.day{margin:.9em 0 .4em;text-align:center;font-size:.8em;color:#a9b9c0}
.msg{margin:.35em 0;overflow:hidden}
.bubble{float:left;max-width:85%;padding:.45em .7em;border-radius:14px;background:#242c31;word-wrap:break-word;overflow-wrap:break-word;white-space:pre-wrap}
.msg.out .bubble{float:right;background:#1f5a4b}
.who{display:block;font-size:.8em;font-weight:bold;color:#7cdbc2}
.meta{display:block;margin-top:.15em;font-size:.72em;color:#a9b9c0;text-align:right}
.msg.failed .meta{color:#ff9a8a;font-weight:bold}
.more{display:block;margin:.6em .7em;padding:.6em;text-align:center;border:1px solid #45535a;border-radius:8px;text-decoration:none}
.empty{margin:2em 1em;text-align:center;color:#a9b9c0}
.notice{display:block;margin:0;padding:.6em 1em;background:#7cdbc2;color:#13171a;font-weight:bold;text-align:center;text-decoration:none}
.error{margin:.6em .7em;padding:.5em .7em;border-radius:8px;background:#5a2a24;color:#fff;font-weight:bold}
form{padding:.6em .7em 1.2em;border-top:1px solid #343e43;background:#1b2226}
form label{display:block;margin-bottom:.3em;font-size:.8em;color:#a9b9c0}
.compose{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:end;-webkit-align-items:flex-end;align-items:flex-end}
textarea{display:block;-webkit-box-flex:1;-webkit-flex:1;flex:1;min-width:0;min-height:2.6em;margin:0;padding:.45em .6em;font:inherit;color:#e6ebed;background:#242c31;border:1px solid #45535a;border-radius:10px;-webkit-appearance:none}
button{margin-left:.5em;min-height:2.6em;padding:0 1.1em;font:inherit;font-weight:bold;color:#13171a;background:#7cdbc2;border:0;border-radius:10px;-webkit-appearance:none}
footer{padding:1em;font-size:.8em;color:#a9b9c0;text-align:center}
";

fn head(h: &mut String, title: &str) {
    h.push_str("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">");
    h.push_str("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
    h.push_str("<meta name=\"apple-mobile-web-app-capable\" content=\"yes\">");
    let _ = write!(h, "<title>{} · {}</title><style>{STYLE}</style>", esc(title), crate::APP_NAME);
}

/// Old-browser script (ES3) that reloads the page at `url` when its stamp changes. On a conversation, a draft in the
/// text box is never thrown away and earlier messages being read are not scrolled away from: the "New messages" link
/// shows instead, and the page reloads once the reader is back at the end with nothing typed. Errors wait for the
/// next check.
///
/// The reload goes to `url` with a fresh `r` parameter: a conversation's address ends in `#end`, and sending a
/// browser to the address it is already on with a fragment only scrolls to the fragment, without reloading.
fn watch(h: &mut String, stamp: &str, chat: Option<usize>, url: &str) {
    let stamp_url = format!("/lite/stamp{}", chat.map_or(String::new(), |c| format!("?c={c}")));
    let (base, frag) = url.split_once('#').map_or((url, String::new()), |(b, f)| (b, format!("#{f}")));
    let sep = if base.contains('?') { '&' } else { '?' };
    let _ = write!(h, "<script>(function(){{var s=\"{stamp}\";function busy(){{var t=document.getElementById(\"text\");if(!t)return false;\
if(t.value!==\"\"||document.activeElement===t)return true;var d=document.documentElement,b=document.body;\
var y=window.pageYOffset||d.scrollTop||b.scrollTop||0;var v=window.innerHeight||d.clientHeight;\
return y+v<Math.max(d.scrollHeight,b.scrollHeight)-{READING_PX};}}\
function check(){{var x;try{{x=new XMLHttpRequest();}}catch(e){{return;}}x.onreadystatechange=function(){{if(x.readyState!==4)return;\
if(x.status===200&&x.responseText&&x.responseText!==s){{if(!busy()){{location.replace(\"{base}{sep}r=\"+new Date().getTime()+\"{frag}\");return;}}\
var n=document.getElementById(\"fresh\");if(n)n.style.display=\"block\";}}\
setTimeout(check,{ms});}};x.open(\"GET\",\"{stamp_url}\"+(\"{stamp_url}\".indexOf(\"?\")<0?\"?\":\"&\")+\"t=\"+new Date().getTime(),true);x.send(null);}}\
setTimeout(check,{ms});}})();</script>", ms = WATCH_SECS * 1000);
}

/// The page for a query: the conversation list, or one conversation. `draft` and `error` bring back what was typed
/// when sending failed.
pub fn render(snap: &Snapshot, query: &str, draft: Option<&str>, error: Option<&str>, now: u64) -> String {
    let q = parse_query(query);
    match q.chat.and_then(|c| snap.tracks.iter().find(|t| t.id == c)) {
        Some(t) => render_chat(snap, t, q.before, draft, error, now),
        None => render_list(snap, error, now),
    }
}

fn render_list(snap: &Snapshot, error: Option<&str>, now: u64) -> String {
    let mut h = String::with_capacity(8192);
    head(&mut h, "Chats");
    watch(&mut h, &stamp_of(snap, None, now), None, "/lite");
    let _ = write!(h, "<noscript><meta http-equiv=\"refresh\" content=\"{LIST_REFRESH_SECS}; url=/lite\"></noscript>");
    let _ = write!(h, "</head><body><header><h1>{} chats</h1><p class=\"sub\">Radio: {}</p></header>", crate::APP_NAME, esc(snap.connection));
    if let Some(err) = error {
        let _ = write!(h, "<p class=\"error\" role=\"alert\">Not sent: {}</p>", esc(err));
    }
    let list = conversations(snap);
    if list.is_empty() {
        h.push_str("<p class=\"empty\">No conversations yet. Connect a companion radio from the full page on a newer browser.</p>");
    } else {
        h.push_str("<ul class=\"chats\">");
        for (t, last) in list {
            let _ = write!(h, "<li><a href=\"/lite?c={}#end\"><span class=\"top\"><span class=\"name\">{}</span>", t.id, esc(&t.name));
            if let Some(e) = last {
                let when = if day_key(e.time) == day_key(now) { clock(e.time) } else { day_heading(e.time, now) };
                let _ = write!(h, "<time>{}</time>", esc(&when));
            }
            let _ = write!(h, "</span><span class=\"kind\">{}</span>", kind_label(t.kind));
            match last {
                Some(e) => {
                    let who = if e.out { "You" } else { e.author };
                    let text: String = e.text.chars().take(120).collect();
                    let _ = write!(h, "<span class=\"preview\">{}{}</span>", if who.is_empty() { String::new() } else { format!("{}: ", esc(who)) }, esc(&text));
                }
                None => h.push_str("<span class=\"preview\">No messages yet</span>"),
            }
            h.push_str("</a></li>");
        }
        h.push_str("</ul>");
    }
    // A way back for a browser that can run the main page but was left here (a bookmark or home-screen icon): the
    // main page only sends browsers that cannot parse its scripts back here.
    h.push_str("<footer><a href=\"/lite\">Refresh</a> · <a href=\"/\">Full page with timeline</a></footer></body></html>");
    h
}

fn render_chat(snap: &Snapshot, t: &Track, before: Option<(u64, u64)>, draft: Option<&str>, error: Option<&str>, now: u64) -> String {
    let all = messages(snap, t.id);
    let key = |e: &Entry| (e.time, e.id);
    let end = before.map_or(all.len(), |c| all.partition_point(|e| key(e) < c));
    let from = end.saturating_sub(PAGE_SIZE);
    let page = &all[from..end];
    let latest = end == all.len();
    let here = format!("/lite?c={}#end", t.id);
    // Links that show the latest messages again from this very page: a fresh `r` makes their address differ from the
    // page's own, or following them would only scroll to `#end` (see `watch`).
    let reload = format!("/lite?c={}&amp;r={now}#end", t.id);

    let mut h = String::with_capacity(16384);
    head(&mut h, &t.name);
    if latest {
        watch(&mut h, &stamp_of(snap, Some(t.id), now), Some(t.id), &here);
    }
    let _ = write!(
        h,
        "</head><body><header><a class=\"back\" href=\"/lite\">‹ Chats</a><h1>{}</h1><p class=\"sub\">{} · radio: {}</p></header>",
        esc(&t.name),
        kind_label(t.kind),
        esc(snap.connection)
    );
    if from > 0 {
        let _ = write!(h, "<a class=\"more\" href=\"/lite?c={}&amp;before={}.{}\">Earlier messages</a>", t.id, page[0].time, page[0].id);
    }
    if page.is_empty() {
        h.push_str("<p class=\"empty\">No messages yet.</p>");
    } else {
        h.push_str("<ol class=\"log\">");
        let mut prev_day = None;
        for e in page {
            let day = day_key(e.time);
            if prev_day != Some(day) {
                let _ = write!(h, "<li class=\"day\">{}</li>", day_heading(e.time, now));
                prev_day = Some(day);
            }
            let failed = e.delivery == Some("Failed");
            let _ = write!(h, "<li class=\"msg{}{}\"><div class=\"bubble\">", if e.out { " out" } else { "" }, if failed { " failed" } else { "" });
            // Names matter where several people talk; a DM is between two.
            if !e.out && t.kind != Kind::Dm && !e.author.is_empty() {
                let _ = write!(h, "<span class=\"who\">{}</span>", esc(e.author));
            }
            h.push_str(&esc(e.text));
            let _ = write!(h, "<span class=\"meta\">{}", clock(e.time));
            if let Some(d) = e.delivery {
                let _ = write!(h, " · {}", if failed { "Not sent" } else { d });
            }
            h.push_str("</span></div></li>");
        }
        h.push_str("</ol>");
    }
    if !latest {
        let _ = write!(h, "<a class=\"more\" href=\"{}\">Latest messages</a>", here.replace('&', "&amp;"));
    }
    let _ = write!(h, "<a id=\"fresh\" class=\"notice\" href=\"{reload}\" style=\"display:none\">New messages · tap to show</a>");
    if let Some(err) = error {
        let _ = write!(h, "<p class=\"error\" role=\"alert\">Not sent: {}</p>", esc(err));
    }
    let _ = write!(
        h,
        "<form id=\"end\" method=\"post\" action=\"/lite/send\" accept-charset=\"utf-8\"><input type=\"hidden\" name=\"c\" value=\"{}\">\
<label for=\"text\">Message {}</label><div class=\"compose\"><textarea id=\"text\" name=\"text\" rows=\"2\" required>{}</textarea>\
<button type=\"submit\">Send</button></div></form><footer><a href=\"{}\">Refresh</a></footer></body></html>",
        t.id,
        esc(&t.name),
        esc(draft.unwrap_or("")),
        reload
    );
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(track: usize, time: u64, id: u64, text: &'static str, out: bool) -> Entry<'static> {
        Entry { track, time, id, author: "Sam", text, out, status: None, delivery: out.then_some("Delivered") }
    }

    fn snapshot(entries: Vec<Entry<'static>>) -> Snapshot<'static> {
        Snapshot {
            connection: "Connected",
            tracks: vec![
                Track { id: 0, name: "#public".into(), kind: Kind::Channel },
                Track { id: 1, name: "Maya".into(), kind: Kind::Dm },
                Track { id: 2, name: "Quiet".into(), kind: Kind::Dm },
            ],
            entries,
        }
    }

    #[test]
    fn the_list_shows_active_conversations_newest_first() {
        let s = snapshot(vec![entry(0, 1000, 1, "old", false), entry(1, 2000, 2, "hi <there>", false)]);
        let h = render(&s, "", None, None, 2100);
        let maya = h.find(">Maya<").unwrap();
        let public = h.find(">#public<").unwrap();
        assert!(maya < public, "the conversation with the newest message comes first");
        assert!(!h.contains(">Quiet<"), "a DM without messages is not listed");
        assert!(h.contains("Sam: hi &lt;there&gt;"), "previews are escaped");
        assert!(h.contains("href=\"/lite?c=1#end\""));
    }

    #[test]
    fn a_conversation_shows_its_messages_and_a_send_form() {
        let s = snapshot(vec![entry(1, 1000, 1, "from Maya", false), entry(1, 1010, 2, "from me", true), entry(0, 1020, 3, "elsewhere", false)]);
        let h = render(&s, "c=1", None, None, 1100);
        assert!(h.contains("from Maya") && h.contains("from me") && !h.contains("elsewhere"));
        assert!(h.contains("<li class=\"msg out\">"), "own messages are marked");
        assert!(h.contains("· Delivered"));
        assert!(!h.contains("class=\"who\""), "no names in a DM");
        assert!(h.contains("action=\"/lite/send\"") && h.contains("name=\"c\" value=\"1\""));
        assert!(h.contains("/lite/stamp?c=1"), "the latest page watches for changes");
    }

    #[test]
    fn channels_name_the_sender_and_failed_sends_say_so() {
        let mut failed = entry(0, 1010, 2, "lost", true);
        failed.delivery = Some("Failed");
        let s = snapshot(vec![entry(0, 1000, 1, "hello", false), failed]);
        let h = render(&s, "c=0", None, None, 1100);
        assert!(h.contains("<span class=\"who\">Sam</span>"));
        assert!(h.contains("msg out failed") && h.contains("· Not sent"));
    }

    #[test]
    fn long_conversations_page_back() {
        let entries: Vec<_> = (0..120).map(|i| entry(1, 1000 + i, i, "m", false)).collect();
        let s = snapshot(entries);
        let h = render(&s, "c=1", None, None, 2000);
        assert_eq!(h.matches("class=\"msg").count(), PAGE_SIZE);
        assert!(h.contains("before=1070.70"), "earlier link starts at the first message shown");
        let older = render(&s, "c=1&before=1070.70", None, None, 2000);
        assert_eq!(older.matches("class=\"msg").count(), PAGE_SIZE);
        assert!(older.contains("Latest messages") && !older.contains("/lite/stamp"), "older pages hold still");
    }

    #[test]
    fn a_failed_send_keeps_the_draft_and_says_why() {
        let s = snapshot(vec![]);
        let h = render(&s, "c=1", Some("a <draft>"), Some("Radio is not ready"), 1000);
        assert!(h.contains(">a &lt;draft&gt;</textarea>"));
        assert!(h.contains("Not sent: Radio is not ready"));
    }

    #[test]
    fn unknown_conversations_show_the_list() {
        let h = render(&snapshot(vec![]), "c=99", None, Some("Unknown destination"), 1000);
        assert!(h.contains("chats</h1>"));
        assert!(h.contains("Not sent: Unknown destination"), "a failed send still says why");
        assert_eq!(parse_query("c=x&before=1.2"), Query { chat: None, before: Some((1, 2)) });
    }

    #[test]
    fn the_stamp_follows_messages_and_delivery() {
        let mut s = snapshot(vec![entry(1, 1000, 1, "a", true)]);
        let a = stamp(&s, "c=1", 1000);
        assert_eq!(a, stamp(&s, "c=1", 1000));
        assert!(a.is_ascii() && !a.contains('"') && !a.contains('\\'));
        s.entries[0].delivery = Some("Failed");
        assert_ne!(a, stamp(&s, "c=1", 1000), "a delivery change shows");
        let other = stamp(&s, "c=0", 1000);
        s.entries.push(entry(0, 1001, 2, "b", false));
        assert_eq!(stamp(&s, "c=1", 1000), stamp(&s, "c=1", 1000));
        assert_ne!(other, stamp(&s, "c=0", 1000), "a new message in that conversation shows");
    }

    #[test]
    fn a_conversation_reloads_to_a_new_address() {
        // Going to the address the page is already on, `#end` and all, would only scroll: every way back to the
        // latest messages carries a fresh `r`.
        let s = snapshot(vec![entry(1, 1000, 1, "a", false)]);
        let h = render(&s, "c=1", None, None, 1234);
        assert!(h.contains("location.replace(\"/lite?c=1&r=\"+new Date().getTime()+\"#end\")"));
        assert!(h.contains("id=\"fresh\" class=\"notice\" href=\"/lite?c=1&amp;r=1234#end\""));
        assert!(h.contains("<footer><a href=\"/lite?c=1&amp;r=1234#end\">Refresh</a>"));
        assert!(h.contains("pageYOffset"), "earlier messages being read are not scrolled away");
        assert!(!h.contains("http-equiv=\"refresh\""), "without script a conversation does not reload over typing");
        assert_eq!(parse_query("c=1&r=1234"), Query { chat: Some(1), before: None });
    }

    #[test]
    fn the_list_reloads_with_or_without_script() {
        let h = render(&snapshot(vec![]), "", None, None, 1000);
        assert!(h.contains("location.replace(\"/lite?r=\"+new Date().getTime()+\"\")"));
        assert!(h.contains("<noscript><meta http-equiv=\"refresh\" content=\"60; url=/lite\"></noscript>"));
        assert!(h.contains("<a href=\"/\">Full page with timeline</a>"), "a capable browser can leave");
    }

    #[test]
    fn the_styles_avoid_what_safari_9_lacks() {
        for bad in ["var(--", "display:grid", "gap:", "color-mix", ":is(", ":where(", "position:sticky", "clamp("] {
            assert!(!STYLE.contains(bad), "{bad}");
        }
        let h = render(&snapshot(vec![entry(1, 1000, 1, "a", false)]), "c=1", None, None, 1000);
        let script = h.split("<script>").nth(1).unwrap().split("</script>").next().unwrap();
        for bad in ["=>", "let ", "const ", "`", "fetch(", "?."] {
            assert!(!script.contains(bad), "the page script stays ES3: {bad}");
        }
    }
}
