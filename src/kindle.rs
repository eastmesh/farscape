//! Read-only timeline page for e-ink readers (Kindle Paperwhite and similar).
//!
//! Rendered entirely on the server as plain HTML with no animation and no colour, so it works in
//! old e-reader browsers and doesn't make e-ink flash. Newest messages appear first; the reader
//! pages through them with large Earlier / Later links.
//!
//! The latest page updates itself: a few lines of old-browser-safe script ask for a short stamp of
//! the messages shown (`/kindle/stamp`) and reload only when it changes, so the screen redraws only
//! when a message arrives. Without script, a once-a-minute refresh stands in.

use std::fmt::Write;

/// Messages shown per page: about one Paperwhite screen of short mesh messages.
pub const PAGE_SIZE: usize = 8;
/// Consecutive messages further apart than this get a "quiet" marker between them.
const QUIET_GAP: u64 = 30 * 60;
/// How often the latest page checks for new messages.
const WATCH_SECS: u32 = 10;
/// Refresh interval for browsers without script (latest page only).
const AUTO_REFRESH_SECS: u32 = 60;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Channel,
    Dm,
    Room,
}

pub struct Track {
    pub id: usize,
    pub name: String,
    pub kind: Kind,
}

pub struct Entry<'a> {
    pub track: usize,
    /// Unix seconds (sender's timestamp, or receive time when the sender's is missing).
    pub time: u64,
    /// Stable message id, used to order same-second messages and as a page cursor.
    pub id: u64,
    pub author: &'a str,
    pub text: &'a str,
    pub out: bool,
    /// Delivery note for outgoing messages ("Failed" only).
    pub status: Option<&'static str>,
    /// Every outgoing message's delivery state, for the lite chat page: Sending, Sent, Delivered or Failed.
    pub delivery: Option<&'static str>,
}

pub struct Snapshot<'a> {
    pub connection: &'static str,
    pub tracks: Vec<Track>,
    pub entries: Vec<Entry<'a>>,
}

/// Position in the timeline: (time, message id).
pub(crate) type Cursor = (u64, u64);

#[derive(Debug, PartialEq)]
struct Query {
    track: Option<usize>,
    before: Option<Cursor>,
    after: Option<Cursor>,
    /// Update the latest page when messages arrive: on unless the reader turned it off (auto=0).
    auto: bool,
}

impl Default for Query {
    fn default() -> Self { Query { track: None, before: None, after: None, auto: true } }
}

fn parse_cursor(v: &str) -> Option<Cursor> {
    let (t, id) = v.split_once('.')?;
    Some((t.parse().ok()?, id.parse().ok()?))
}

fn parse_query(q: &str) -> Query {
    let mut out = Query::default();
    for (k, v) in q.split('&').filter_map(|kv| kv.split_once('=')) {
        match k {
            "track" => out.track = v.parse().ok(),
            "before" => out.before = parse_cursor(v),
            "after" => out.after = parse_cursor(v),
            "auto" => out.auto = v != "0",
            _ => {}
        }
    }
    out
}

/// Page address, escaped for an HTML attribute.
fn link(track: Option<usize>, page: Option<(&str, Cursor)>, auto: bool) -> String {
    raw_link(track, page, auto).replace('&', "&amp;")
}

fn raw_link(track: Option<usize>, page: Option<(&str, Cursor)>, auto: bool) -> String {
    let mut parts = Vec::new();
    if let Some(t) = track {
        parts.push(format!("track={t}"));
    }
    if let Some((dir, (t, id))) = page {
        parts.push(format!("{dir}={t}.{id}"));
    }
    if !auto {
        parts.push("auto=0".into());
    }
    if parts.is_empty() { "/kindle".into() } else { format!("/kindle?{}", parts.join("&")) }
}

fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&#39;"),
            c => o.push(c),
        }
    }
    o
}

fn track_label(t: &Track) -> String {
    match t.kind {
        Kind::Channel => t.name.clone(),
        Kind::Dm => format!("DM · {}", t.name),
        Kind::Room => format!("Room · {}", t.name),
    }
}

fn kind_class(k: Kind) -> &'static str {
    match k {
        Kind::Channel => "channel",
        Kind::Dm => "dm",
        Kind::Room => "room",
    }
}

const WEEKDAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/// Day of week (0 = Sunday) for a civil date (Sakamoto's method).
fn weekday(y: i64, m: u32, d: u32) -> usize {
    const T: [i64; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let y = if m < 3 { y - 1 } else { y };
    (y + y.div_euclid(4) - y.div_euclid(100) + y.div_euclid(400) + T[(m - 1) as usize] + d as i64).rem_euclid(7) as usize
}

fn day_key(t: u64) -> (i64, u32, u32) {
    let l = crate::util::local(t);
    (l.y, l.mo, l.d)
}

fn day_heading(t: u64, now: u64) -> String {
    let (y, m, d) = day_key(t);
    if (y, m, d) == day_key(now) {
        return "Today".into();
    }
    if (y, m, d) == day_key(now.saturating_sub(86_400)) {
        return "Yesterday".into();
    }
    let base = format!("{} {d} {}", WEEKDAYS[weekday(y, m, d)], MONTHS[(m - 1) as usize]);
    if y == day_key(now).0 { base } else { format!("{base} {y}") }
}

fn clock(t: u64) -> String {
    let l = crate::util::local(t);
    format!("{:02}:{:02}", l.h, l.mi)
}

fn gap_text(secs: u64) -> String {
    let (d, h, m) = (secs / 86_400, secs / 3600 % 24, secs / 60 % 60);
    if d > 0 {
        format!("{d} d {h} h")
    } else if h > 0 {
        format!("{h} h {m} min")
    } else {
        format!("{m} min")
    }
}

const STYLE: &str = "
*{box-sizing:border-box}
html{background:#fff;color:#000}
body{margin:0 auto;max-width:44em;padding:.6em .8em 2em;font:20px/1.4 Georgia,'Bookerly',serif;-webkit-text-size-adjust:100%}
a{color:#000}
h1{font-size:1.3em;margin:0}
header{display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;-webkit-justify-content:space-between;justify-content:space-between;-webkit-align-items:baseline;align-items:baseline;border-bottom:3px solid #000;padding-bottom:.3em}
header h1{margin-right:.8em}
.status{margin:0;font-size:.85em}
.pager{display:-webkit-box;display:-webkit-flex;display:flex;margin:.6em 0}
.pager a,.pager span{-webkit-box-flex:1;-webkit-flex:1;flex:1;display:block;min-height:2.4em;line-height:2.4em;text-align:center;border:2px solid #000;text-decoration:none;font-weight:bold}
.pager span{border-style:dotted;color:#555;font-weight:normal}
.pager a+a,.pager span+a{margin-left:.4em}
.filter-note{margin:.2em 0;font-size:.85em}
ol{list-style:none;margin:0;padding:0}
.day{margin:1em 0 .3em;padding:.15em .4em;background:#000;color:#fff;font-weight:bold}
.gap{margin:.4em 0;text-align:center;font-size:.8em;font-style:italic}
.gap:before,.gap:after{content:' — '}
.msg{padding:.45em 0;border-bottom:1px solid #000}
.msg.out{padding-left:.6em;border-left:6px solid #000}
.meta{font-size:.8em;margin-bottom:.15em}
.meta time{font-weight:bold;margin-right:.4em}
.track{display:inline-block;padding:0 .35em;border:2px solid #000}
.track.dm{border-style:dashed}
.track.room{border-style:double;border-width:4px}
.msg p{margin:0;word-wrap:break-word;overflow-wrap:break-word}
.delivery{display:block;font-size:.8em;font-style:italic}
.empty{margin:2em 0;text-align:center}
.tracks{margin-top:1.5em;border-top:3px solid #000;padding-top:.4em}
.tracks h2{font-size:1em;margin:.2em 0 .4em}
.tracks ul{list-style:none;margin:0;padding:0}
.tracks li{display:inline-block;vertical-align:top;margin:0 .4em .4em 0}
.tracks a{display:block;min-height:2.2em;line-height:2.2em;padding:0 .6em;border:2px solid #000;text-decoration:none}
.tracks a[aria-current]{background:#000;color:#fff}
footer{margin-top:1.2em;font-size:.8em}
";

/// Some of a filter's messages, oldest first.
pub(crate) struct Page<'s> {
    pub entries: Vec<&'s Entry<'s>>,
    /// Whether there are older messages.
    pub earlier: bool,
    /// The message after the last one shown; `None` on the latest page.
    pub next: Option<&'s Entry<'s>>,
}

/// The page before a cursor, after a cursor, or of the latest messages. Only the page is put in order: sorting a long
/// history to show a few messages took most of the time a page view did.
pub(crate) fn pick_page<'s>(snap: &'s Snapshot, track: Option<usize>, before: Option<Cursor>, after: Option<Cursor>, size: usize) -> Page<'s> {
    let mut list: Vec<(Cursor, &Entry)> = snap.entries.iter().filter(|e| track.is_none_or(|t| e.track == t)).map(|e| ((e.time, e.id), e)).collect();
    let len = list.len();
    let latest = (len.saturating_sub(size), len);
    let (from, to) = match (before, after) {
        (Some(c), _) => {
            let end = list.iter().filter(|(k, _)| *k < c).count();
            (end.saturating_sub(size), end)
        }
        (None, Some(c)) => {
            let begin = list.iter().filter(|(k, _)| *k <= c).count();
            if len - begin > size { (begin, begin + size) } else { latest }
        }
        _ => latest,
    };
    // The page and the message after it, in place; then in order.
    if from > 0 && from < len { list.select_nth_unstable_by_key(from, |x| x.0); }
    let tail = &mut list[from..];
    let want = (to + 1).min(len) - from;
    if want < tail.len() { tail.select_nth_unstable_by_key(want, |x| x.0); }
    tail[..want].sort_unstable_by_key(|x| x.0);
    Page { entries: tail[..to - from].iter().map(|x| x.1).collect(), earlier: from > 0, next: tail[..want].get(to - from).map(|x| x.1) }
}

fn known_track(snap: &Snapshot, track: Option<usize>) -> Option<usize> {
    track.filter(|t| snap.tracks.iter().any(|x| x.id == *t))
}

/// A short summary that changes whenever a message is added, removed or fails, for the latest
/// page to compare against without downloading itself again. It also changes when the radio
/// connects or drops and when the local date turns, so the page's status line and its "Today" and
/// "Yesterday" headings never go stale on a quiet mesh. Plain ASCII: the page holds it in a script string.
fn stamp_of(snap: &Snapshot, track: Option<usize>, now: u64) -> String {
    let (mut count, mut newest, mut failed) = (0usize, 0, 0usize);
    for e in snap.entries.iter().filter(|e| track.is_none_or(|t| e.track == t)) {
        count += 1;
        newest = newest.max(e.id);
        failed += usize::from(e.status.is_some());
    }
    let (y, m, d) = day_key(now);
    format!("{count}.{newest}.{failed}.{}.{y}-{m}-{d}", snap.connection)
}

/// The stamp of the page this query shows, at time `now` (answer to /kindle/stamp).
pub fn stamp(snap: &Snapshot, query: &str, now: u64) -> String {
    stamp_of(snap, known_track(snap, parse_query(query).track), now)
}

pub fn render(snap: &Snapshot, query: &str, now: u64) -> String {
    let q = parse_query(query);
    let track = known_track(snap, q.track);
    let key = |e: &Entry| (e.time, e.id);
    let Page { entries: page, earlier, next } = pick_page(snap, track, q.before, q.after, PAGE_SIZE);
    let latest = next.is_none();

    let mut h = String::with_capacity(8192);
    h.push_str("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">");
    h.push_str("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
    let _ = write!(h, "<title>{} · Timeline</title>", crate::APP_NAME);
    if q.auto && latest {
        // Plain ES3 for old e-reader browsers. Reload only when the stamp changes; any error just waits
        // for the next check. The time parameter keeps the browser from answering from its cache.
        let stamp_url = format!("/kindle/stamp{}", track.map_or(String::new(), |t| format!("?track={t}")));
        let _ = write!(h, "<script>(function(){{var s=\"{}\";function check(){{var x;try{{x=new XMLHttpRequest();}}catch(e){{return;}}\
x.onreadystatechange=function(){{if(x.readyState!==4)return;if(x.status===200&&x.responseText&&x.responseText!==s){{location.replace(\"{}\");return;}}setTimeout(check,{});}};\
x.open(\"GET\",\"{stamp_url}\"+(\"{stamp_url}\".indexOf(\"?\")<0?\"?\":\"&\")+\"t=\"+new Date().getTime(),true);x.send(null);}}setTimeout(check,{});}})();</script>",
            stamp_of(snap, track, now), raw_link(track, None, true), WATCH_SECS * 1000, WATCH_SECS * 1000);
        let _ = write!(h, "<noscript><meta http-equiv=\"refresh\" content=\"{AUTO_REFRESH_SECS}; url={}\"></noscript>", link(track, None, true));
    }
    let _ = write!(h, "<style>{STYLE}</style></head><body>");

    let _ = write!(
        h,
        "<header><h1>{} timeline</h1><p class=\"status\">{} · updated {}</p></header>",
        crate::APP_NAME,
        esc(snap.connection),
        clock(now)
    );

    let pager = |h: &mut String| {
        h.push_str("<nav class=\"pager\" aria-label=\"Pages\">");
        match page.first() {
            Some(first) if earlier => {
                let _ = write!(h, "<a href=\"{}\">◀ Earlier</a>", link(track, Some(("before", key(first))), q.auto));
            }
            _ => h.push_str("<span aria-disabled=\"true\">◀ Earlier</span>"),
        }
        match page.last() {
            Some(last) if !latest => {
                let _ = write!(h, "<a href=\"{}\">Later ▶</a>", link(track, Some(("after", key(last))), q.auto));
                let _ = write!(h, "<a href=\"{}\">Latest ▶▶</a>", link(track, None, q.auto));
            }
            _ => {
                let _ = write!(h, "<a href=\"{}\">Refresh</a>", link(track, None, q.auto));
            }
        }
        h.push_str("</nav>");
    };
    pager(&mut h);

    if let Some(t) = track.and_then(|t| snap.tracks.iter().find(|x| x.id == t)) {
        let _ = write!(h, "<p class=\"filter-note\">Showing only <b>{}</b> · <a href=\"{}\">show all</a></p>", esc(&track_label(t)), link(None, None, q.auto));
    }

    if page.is_empty() {
        h.push_str("<p class=\"empty\">No messages yet.</p>");
    } else {
        h.push_str("<ol class=\"timeline\">");
        let mut prev: Option<&Entry> = next;
        for (i, e) in page.iter().rev().enumerate() {
            let new_day = prev.is_none_or(|p| day_key(p.time) != day_key(e.time));
            if i == 0 || new_day {
                let _ = write!(h, "<li class=\"day\">{}</li>", day_heading(e.time, now));
            }
            if let Some(p) = prev.filter(|p| p.time.saturating_sub(e.time) >= QUIET_GAP) {
                let _ = write!(h, "<li class=\"gap\">{} with no messages</li>", gap_text(p.time.saturating_sub(e.time)));
            }
            let t = snap.tracks.iter().find(|t| t.id == e.track);
            let kind = t.map_or(Kind::Channel, |t| t.kind);
            let _ = write!(h, "<li class=\"msg{}\"><div class=\"meta\"><time>{}</time>", if e.out { " out" } else { "" }, clock(e.time));
            if let Some(t) = t {
                let _ = write!(h, "<span class=\"track {}\">{}</span>", kind_class(kind), esc(&track_label(t)));
            }
            h.push_str("</div><p>");
            let author = if e.out { "You" } else { e.author };
            if !author.is_empty() {
                let _ = write!(h, "<b>{}:</b> ", esc(author));
            }
            h.push_str(&esc(e.text));
            if let Some(s) = e.status {
                let _ = write!(h, "<span class=\"delivery\">{s}</span>");
            }
            h.push_str("</p></li>");
            prev = Some(e);
        }
        h.push_str("</ol>");
        pager(&mut h);
    }

    // Conversation filter: channels always, others once they have messages (as on the main timeline).
    let used: std::collections::HashSet<usize> = snap.entries.iter().map(|e| e.track).collect();
    let shown: Vec<&Track> = snap.tracks.iter().filter(|t| t.kind == Kind::Channel || used.contains(&t.id)).collect();
    if !shown.is_empty() {
        h.push_str("<section class=\"tracks\"><h2>Conversations</h2><ul>");
        let _ = write!(h, "<li><a href=\"{}\"{}>All</a></li>", link(None, None, q.auto), if track.is_none() { " aria-current=\"page\"" } else { "" });
        for t in shown {
            let current = if track == Some(t.id) { " aria-current=\"page\"" } else { "" };
            let _ = write!(h, "<li><a href=\"{}\"{current}>{}</a></li>", link(Some(t.id), None, q.auto), esc(&track_label(t)));
        }
        h.push_str("</ul></section>");
    }

    let _ = write!(
        h,
        "<footer>Read-only view. Auto-update: <a href=\"{}\">{}</a>. Send messages from the <a href=\"/\">main page</a>.</footer></body></html>",
        link(track, q.before.map(|c| ("before", c)).or_else(|| q.after.map(|c| ("after", c))), !q.auto),
        if q.auto { "on (latest page shows new messages as they arrive) · turn off" } else { "off · turn on" }
    );
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(track: usize, time: u64, id: u64, text: &'static str) -> Entry<'static> {
        Entry { track, time, id, author: "Sam", text, out: false, status: None, delivery: None }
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

    fn texts(html: &str) -> Vec<String> {
        html.split("<li class=\"msg").skip(1).map(|s| s.split("</b> ").nth(1).unwrap().split('<').next().unwrap().to_string()).collect()
    }

    #[test]
    fn query_parsing_ignores_junk() {
        assert_eq!(parse_query("track=3&before=100.7&auto=1&x=y"), Query { track: Some(3), before: Some((100, 7)), after: None, auto: true });
        assert_eq!(parse_query("auto=0"), Query { auto: false, ..Query::default() });
        assert_eq!(parse_query("track=-1&before=abc&after=1"), Query::default());
    }

    #[test]
    fn pages_move_through_time_in_order() {
        let entries = (0..20).map(|i| entry(0, 1_000 + i * 60, i, Box::leak(format!("m{i}").into_boxed_str()))).collect();
        let s = snapshot(entries);
        let latest = render(&s, "", 10_000);
        assert_eq!(texts(&latest), (12..20).rev().map(|i| format!("m{i}")).collect::<Vec<_>>());
        assert!(latest.contains("href=\"/kindle?before=1720.12\""));
        let earlier = render(&s, "before=1720.12", 10_000);
        assert_eq!(texts(&earlier), (4..12).rev().map(|i| format!("m{i}")).collect::<Vec<_>>());
        let first = render(&s, "before=1240.4", 10_000);
        assert_eq!(texts(&first), (0..4).rev().map(|i| format!("m{i}")).collect::<Vec<_>>());
        assert!(first.contains("<span aria-disabled=\"true\">◀ Earlier</span>"));
        // Later from the oldest page; a short final page shows the latest full page instead.
        assert_eq!(texts(&render(&s, "after=1180.3", 10_000)), (4..12).rev().map(|i| format!("m{i}")).collect::<Vec<_>>());
        assert_eq!(texts(&render(&s, "after=1660.11", 10_000)), texts(&latest));
        let same_second = snapshot(vec![entry(0, 2_000, 3, "older id"), entry(0, 2_000, 9, "newer id")]);
        assert_eq!(texts(&render(&same_second, "", 2_000)), vec!["newer id", "older id"]);
    }

    #[test]
    fn track_filter_and_escaping() {
        let s = snapshot(vec![entry(0, 100, 1, "<script>x</script> & co"), entry(1, 200, 2, "private")]);
        let all = render(&s, "", 1_000);
        assert!(all.contains("&lt;script&gt;x&lt;/script&gt; &amp; co"));
        assert!(!all.contains("<script>x"));
        let dm = render(&s, "track=1", 1_000);
        assert_eq!(texts(&dm), vec!["private"]);
        assert!(dm.contains("Showing only <b>DM · Maya</b>"));
        // Unknown track ids fall back to everything; empty DMs aren't offered as filters.
        assert_eq!(texts(&render(&s, "track=9", 1_000)).len(), 2);
        assert!(!all.contains("DM · Quiet"));
    }

    #[test]
    fn quiet_gaps() {
        let s = snapshot(vec![entry(0, 100_000, 1, "a"), entry(0, 100_000 + 2 * 3600 + 300, 2, "b")]);
        assert!(render(&s, "", 200_000).contains("2 h 5 min with no messages"));
    }

    /// The stamp embedded in a page's update check, if it has one.
    fn watched_stamp(html: &str) -> Option<&str> {
        html.split("<script>(function(){var s=\"").nth(1).map(|r| r.split('"').next().unwrap())
    }

    #[test]
    fn latest_page_watches_for_new_messages_by_default() {
        let many = snapshot((0..20).map(|i| entry(0, 1_000 + i, i, Box::leak(format!("m{i}").into_boxed_str()))).collect());
        let latest = render(&many, "", 2_000);
        assert_eq!(watched_stamp(&latest), Some(stamp(&many, "", 2_000).as_str()));
        assert!(latest.contains("x.open(\"GET\",\"/kindle/stamp\"+"));
        assert!(latest.contains("location.replace(\"/kindle\")"));
        // Browsers without script fall back to a once-a-minute refresh.
        assert!(latest.contains("<noscript><meta http-equiv=\"refresh\" content=\"60; url=/kindle\"></noscript>"));
        assert!(latest.contains(">on (latest page shows new messages as they arrive) · turn off</a>"));
        // Bookmarks from when auto-refresh was opt-in still work.
        assert_eq!(watched_stamp(&render(&many, "auto=1", 2_000)), watched_stamp(&latest));
        // Never on an older page, so the reader is not moved; never once turned off.
        assert!(watched_stamp(&render(&many, "before=1010.10", 2_000)).is_none());
        assert!(!render(&many, "before=1010.10", 2_000).contains("http-equiv"));
        let off = render(&many, "auto=0", 2_000);
        assert!(watched_stamp(&off).is_none() && !off.contains("http-equiv"));
        assert!(off.contains("href=\"/kindle\">off · turn on</a>"));
    }

    #[test]
    fn stamp_changes_when_a_message_arrives_or_fails() {
        let base = || vec![entry(0, 1_000, 1, "a"), entry(1, 1_001, 2, "b")];
        let before = stamp(&snapshot(base()), "", 2_000);
        let mut arrived = base(); arrived.push(entry(0, 1_002, 3, "c"));
        assert_ne!(stamp(&snapshot(arrived), "", 2_000), before);
        // A late message with an older timestamp still counts.
        let mut late = base(); late.push(entry(0, 10, 4, "late"));
        assert_ne!(stamp(&snapshot(late), "", 2_000), before);
        let mut failed = base(); failed[1].status = Some("Failed");
        assert_ne!(stamp(&snapshot(failed), "", 2_000), before);
        assert_eq!(stamp(&snapshot(base()), "", 2_000), before);
        // A filtered page only watches its own conversation.
        let other = || { let mut v = base(); v.push(entry(1, 1_005, 5, "dm")); v };
        assert_eq!(stamp(&snapshot(other()), "track=0", 2_000), stamp(&snapshot(base()), "track=0", 2_000));
        assert_ne!(stamp(&snapshot(other()), "track=1", 2_000), stamp(&snapshot(base()), "track=1", 2_000));
    }

    #[test]
    fn stamp_changes_when_the_radio_drops_or_the_day_turns() {
        // Without a new message the page still has to redraw its status line and its day headings.
        let connected = snapshot(vec![entry(0, 1_000, 1, "a")]);
        let mut dropped = snapshot(vec![entry(0, 1_000, 1, "a")]);
        dropped.connection = "Disconnected";
        let now = 1_000_000;
        assert_ne!(stamp(&dropped, "", now), stamp(&connected, "", now));
        assert_eq!(stamp(&connected, "", now), stamp(&connected, "", now));
        assert_ne!(stamp(&connected, "", now + 86_400), stamp(&connected, "", now));
        // The page embeds it in a double-quoted script string.
        assert!(stamp(&dropped, "", now).chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-'));
    }

    #[test]
    fn page_style_does_not_need_flex_gap() {
        // Older e-reader browsers lay out flex boxes without `gap`, or have no unprefixed flexbox at
        // all; spacing comes from margins, and long words wrap with the older word-wrap name too.
        assert!(!STYLE.contains(";gap:") && !STYLE.contains("{gap:"));
        assert!(STYLE.contains("display:-webkit-box;display:-webkit-flex;display:flex"));
        assert!(STYLE.contains("word-wrap:break-word;overflow-wrap:break-word"));
    }

    #[test]
    fn update_from_later_page_follows_the_latest_track() {
        let s = snapshot((0..12).map(|i| entry(1, 1_000 + i, i, "message")).collect());
        let html = render(&s, "track=1&after=1003.3", 2_000);
        assert!(html.contains("location.replace(\"/kindle?track=1\")"));
        assert!(html.contains("\"/kindle/stamp?track=1\""));
        assert!(html.contains("content=\"60; url=/kindle?track=1\""));
    }

    #[test]
    fn toggling_auto_update_keeps_the_reading_position() {
        let s = snapshot((0..12).map(|i| entry(1, 1_000 + i, i, "message")).collect());
        let html = render(&s, "track=1&before=1004.4", 2_000);
        assert!(html.contains("href=\"/kindle?track=1&amp;before=1004.4&amp;auto=0\">on (latest page shows new messages as they arrive) · turn off"));
        let off = render(&s, "track=1&before=1004.4&auto=0", 2_000);
        assert!(off.contains("href=\"/kindle?track=1&amp;before=1004.4\">off · turn on"));
        assert!(off.contains("href=\"/kindle?track=1&amp;auto=0\">Latest ▶▶"), "turning it off sticks while paging");
    }

    #[test]
    fn weekday_is_correct() {
        assert_eq!(weekday(1970, 1, 1), 4);
        assert_eq!(weekday(2026, 12, 2), 3);
        assert_eq!(weekday(2024, 2, 29), 4);
    }
}
