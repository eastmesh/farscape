//! Read-only timeline page for e-ink readers (Kindle Paperwhite and similar).
//!
//! Rendered entirely on the server as plain HTML: no JavaScript, no animation, no polling
//! and no colour, so it works in old e-reader browsers and doesn't make e-ink flash.
//! Newest messages appear first; the reader pages through them with large Earlier / Later links.

use std::fmt::Write;

/// Messages shown per page: about one Paperwhite screen of short mesh messages.
pub const PAGE_SIZE: usize = 8;
/// Consecutive messages further apart than this get a "quiet" marker between them.
const QUIET_GAP: u64 = 30 * 60;
/// Auto-refresh interval, when the reader turns it on (latest page only).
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
}

pub struct Snapshot<'a> {
    pub connection: &'static str,
    pub tracks: Vec<Track>,
    pub entries: Vec<Entry<'a>>,
}

/// Position in the timeline: (time, message id).
type Cursor = (u64, u64);

#[derive(Default, Debug, PartialEq)]
struct Query {
    track: Option<usize>,
    before: Option<Cursor>,
    after: Option<Cursor>,
    auto: bool,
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
            "auto" => out.auto = v == "1",
            _ => {}
        }
    }
    out
}

fn link(track: Option<usize>, page: Option<(&str, Cursor)>, auto: bool) -> String {
    let mut parts = Vec::new();
    if let Some(t) = track {
        parts.push(format!("track={t}"));
    }
    if let Some((dir, (t, id))) = page {
        parts.push(format!("{dir}={t}.{id}"));
    }
    if auto {
        parts.push("auto=1".into());
    }
    if parts.is_empty() { "/kindle".into() } else { format!("/kindle?{}", parts.join("&amp;")) }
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
header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:.2em .8em;border-bottom:3px solid #000;padding-bottom:.3em}
.status{margin:0;font-size:.85em}
.pager{display:flex;gap:.4em;margin:.6em 0}
.pager a,.pager span{flex:1;display:block;min-height:2.4em;line-height:2.4em;text-align:center;border:2px solid #000;text-decoration:none;font-weight:bold}
.pager span{border-style:dotted;color:#555;font-weight:normal}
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
.msg p{margin:0;overflow-wrap:break-word}
.delivery{display:block;font-size:.8em;font-style:italic}
.empty{margin:2em 0;text-align:center}
.tracks{margin-top:1.5em;border-top:3px solid #000;padding-top:.4em}
.tracks h2{font-size:1em;margin:.2em 0 .4em}
.tracks ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.4em}
.tracks a{display:block;min-height:2.2em;line-height:2.2em;padding:0 .6em;border:2px solid #000;text-decoration:none}
.tracks a[aria-current]{background:#000;color:#fff}
footer{margin-top:1.2em;font-size:.8em}
";

pub fn render(snap: &Snapshot, query: &str, now: u64) -> String {
    let q = parse_query(query);
    let track = q.track.filter(|t| snap.tracks.iter().any(|x| x.id == *t));
    let mut list: Vec<&Entry> = snap.entries.iter().filter(|e| track.is_none_or(|t| e.track == t)).collect();
    list.sort_by_key(|e| (e.time, e.id));
    let key = |e: &Entry| (e.time, e.id);

    // Pick the page: before a cursor, after a cursor, or the latest messages.
    let (from, to) = match (q.before, q.after) {
        (Some(c), _) => {
            let end = list.partition_point(|e| key(e) < c);
            (end.saturating_sub(PAGE_SIZE), end)
        }
        (None, Some(c)) => {
            let begin = list.partition_point(|e| key(e) <= c);
            if list.len() - begin > PAGE_SIZE { (begin, begin + PAGE_SIZE) } else { (list.len().saturating_sub(PAGE_SIZE), list.len()) }
        }
        _ => (list.len().saturating_sub(PAGE_SIZE), list.len()),
    };
    let page = &list[from..to];
    let latest = to == list.len();

    let mut h = String::with_capacity(8192);
    h.push_str("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">");
    h.push_str("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
    let _ = write!(h, "<title>{} · Timeline</title>", crate::APP_NAME);
    if q.auto && latest {
        let _ = write!(h, "<meta http-equiv=\"refresh\" content=\"{AUTO_REFRESH_SECS}; url={}\">", link(track, None, true));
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
            Some(first) if from > 0 => {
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
        let mut prev: Option<&Entry> = if to < list.len() { Some(list[to]) } else { None };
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
    let shown: Vec<&Track> = snap.tracks.iter().filter(|t| t.kind == Kind::Channel || snap.entries.iter().any(|e| e.track == t.id)).collect();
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
        "<footer>Read-only view. Auto-refresh: <a href=\"{}\">{}</a>. Send messages from the main page.</footer></body></html>",
        link(track, q.before.map(|c| ("before", c)).or_else(|| q.after.map(|c| ("after", c))), !q.auto),
        if q.auto { "on (every minute) · turn off" } else { "off · turn on" }
    );
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(track: usize, time: u64, id: u64, text: &'static str) -> Entry<'static> {
        Entry { track, time, id, author: "Sam", text, out: false, status: None }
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
        assert!(!all.contains("<script>"));
        let dm = render(&s, "track=1", 1_000);
        assert_eq!(texts(&dm), vec!["private"]);
        assert!(dm.contains("Showing only <b>DM · Maya</b>"));
        // Unknown track ids fall back to everything; empty DMs aren't offered as filters.
        assert_eq!(texts(&render(&s, "track=9", 1_000)).len(), 2);
        assert!(!all.contains("DM · Quiet"));
    }

    #[test]
    fn quiet_gaps_and_auto_refresh() {
        let s = snapshot(vec![entry(0, 100_000, 1, "a"), entry(0, 100_000 + 2 * 3600 + 300, 2, "b")]);
        let html = render(&s, "auto=1", 200_000);
        assert!(html.contains("2 h 5 min with no messages"));
        assert!(html.contains("http-equiv=\"refresh\""));
        assert!(!render(&s, "", 200_000).contains("http-equiv"));
        // Auto-refresh never moves the reader off an older page.
        let many = snapshot((0..20).map(|i| entry(0, 1_000 + i, i, Box::leak(format!("m{i}").into_boxed_str()))).collect());
        let refreshed = render(&many, "auto=1", 2_000);
        assert!(refreshed.contains("http-equiv=\"refresh\""));
        assert_eq!(texts(&refreshed), (12..20).rev().map(|i| format!("m{i}")).collect::<Vec<_>>());
        assert!(!render(&many, "auto=1&before=1010.10", 2_000).contains("http-equiv"));
    }

    #[test]
    fn auto_refresh_from_later_page_follows_the_latest_track() {
        let s = snapshot((0..12).map(|i| entry(1, 1_000 + i, i, "message")).collect());
        let html = render(&s, "track=1&after=1003.3&auto=1", 2_000);
        assert!(html.contains("content=\"60; url=/kindle?track=1&amp;auto=1\""));
    }

    #[test]
    fn toggling_auto_refresh_keeps_the_reading_position() {
        let s = snapshot((0..12).map(|i| entry(1, 1_000 + i, i, "message")).collect());
        let html = render(&s, "track=1&before=1004.4", 2_000);
        assert!(html.contains("href=\"/kindle?track=1&amp;before=1004.4&amp;auto=1\">off · turn on"));
    }

    #[test]
    fn weekday_is_correct() {
        assert_eq!(weekday(1970, 1, 1), 4);
        assert_eq!(weekday(2026, 12, 2), 3);
        assert_eq!(weekday(2024, 2, 29), 4);
    }
}
