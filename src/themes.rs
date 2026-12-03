//! User-made appearance. Farscape separates a theme *style* (`data-theme`: shape, layout, texture) from a
//! colour *scheme* (`data-color-scheme`: palette). The standalone Farscape Theme Tool writes `themes.json` into the data directory;
//! the web service reads it at request time so a browser refresh picks up changes.
//! This file format is shared with the standalone tool's `themes.json`.

use serde_json::{json, Value};
use std::path::PathBuf;

const MAX_THEMES: usize = 64;
const MAX_CSS: usize = 150_000;
const MAX_TOTAL: usize = 2_000_000;
const MAX_MODEL: usize = 100_000;

pub fn themes_path() -> PathBuf { crate::util::data_dir().join("themes.json") }

#[derive(Clone, Copy, PartialEq)]
enum Kind { Style, Scheme }

impl Kind {
    fn key(self) -> &'static str { if self == Kind::Style { "styles" } else { "schemes" } }
    /// The attribute Farscape puts on <html>: `data-theme` for a style, `data-color-scheme` for a palette.
    fn attr(self) -> &'static str { if self == Kind::Style { "data-theme" } else { "data-color-scheme" } }
}

fn valid_id(kind: Kind, id: &str) -> bool {
    let shaped = id.len() <= 40 && id.starts_with("x-") && !id.ends_with('-') && !id.contains("--")
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    // Colour schemes follow the built-in naming (`aurora-dark`, `aurora-light`): the suffix selects native light controls.
    shaped && (kind == Kind::Style || id.ends_with("-dark") || id.ends_with("-light"))
}

/// Every non-comment line must start inside this item's own selector scope, and nothing may
/// load external resources. This is defence in depth: the editor already generates scoped CSS.
fn css_ok(kind: Kind, id: &str, css: &str) -> bool {
    if css.len() > MAX_CSS || css.contains('\0') { return false; }
    let low = css.to_ascii_lowercase();
    if low.contains("@import") || low.contains("</") || low.contains("<!--") || low.contains("expression(") || low.contains("javascript:") || low.contains('\\') { return false; }
    if low.match_indices("url(").any(|(i, _)| !low[i..].starts_with("url(\"data:image/svg+xml,")) { return false; }
    // every `@` must open a media query
    if low.match_indices('@').any(|(i, _)| !low[i..].starts_with("@media(")) { return false; }
    let scope = format!("html[{}=\"{id}\"]", kind.attr());
    css.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with("/*")).all(|l| {
        l.starts_with(&scope)
            || ["@media(min-width:581px){", "@media(max-width:580px){"].iter().any(|m| l.strip_prefix(m).is_some_and(|r| r.starts_with(&scope)))
    })
}

fn clean_list(v: &Value, kind: Kind, total: &mut usize) -> Result<Vec<Value>, String> {
    let list = match v[kind.key()].as_array() { Some(l) => l, None => return Ok(Vec::new()) };
    if list.len() > MAX_THEMES { return Err(format!("At most {MAX_THEMES} {}", kind.key())); }
    let (mut out, mut seen) = (Vec::new(), std::collections::HashSet::new());
    for t in list {
        let id = t["id"].as_str().unwrap_or("");
        if !valid_id(kind, id) { return Err(format!("Invalid id “{id}”")); }
        if !seen.insert(id.to_string()) { return Err(format!("Duplicate id “{id}”")); }
        let label: String = t["label"].as_str().unwrap_or("").chars().filter(|c| !c.is_control() && !"<>&\"".contains(*c)).take(40).collect();
        let css = t["css"].as_str().unwrap_or("");
        if !css_ok(kind, id, css) { return Err(format!("“{label}” contains CSS that is not allowed")); }
        *total += css.len();
        if *total > MAX_TOTAL { return Err("Themes are too large".into()); }
        let model = t["model"].clone();
        if model.to_string().len() > MAX_MODEL { return Err("Theme data is too large".into()); }
        out.push(json!({"id":id,"label":if label.trim().is_empty(){id.to_string()}else{label.trim().to_string()},"css":css,"model":model}));
    }
    Ok(out)
}

/// Validate a pack `{styles:[{id,label,css,model?}], schemes:[…]}` and return a cleaned copy.
/// Styles are structure and shape (`data-theme`); schemes are palettes (`data-color-scheme`).
pub fn clean_pack(v: &Value) -> Result<Value, String> {
    let mut total = 0usize;
    Ok(json!({"styles":clean_list(v, Kind::Style, &mut total)?,"schemes":clean_list(v, Kind::Scheme, &mut total)?}))
}

pub fn load() -> Value {
    use std::io::Read;
    let mut bytes = Vec::new();
    let ok = std::fs::File::open(themes_path()).and_then(|f| f.take(MAX_TOTAL as u64 * 2).read_to_end(&mut bytes)).is_ok();
    let parsed = ok.then(|| serde_json::from_slice::<Value>(&bytes).ok()).flatten();
    parsed.and_then(|v| clean_pack(&v).ok()).unwrap_or_else(|| json!({"styles":[],"schemes":[]}))
}

fn each<'a>(pack: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> { pack[key].as_array().into_iter().flatten() }

/// Colour schemes first, then styles, so a style's explicit colours win.
pub fn css() -> String {
    let pack = load();
    each(&pack, "schemes").chain(each(&pack, "styles")).filter_map(|t| t["css"].as_str()).collect::<Vec<_>>().join("\n")
}

pub fn list_json() -> Value {
    let pack = load();
    let names = |key: &str| each(&pack, key).map(|t| json!({"id":t["id"],"label":t["label"]})).collect::<Vec<_>>();
    json!({"styles":names("styles"),"schemes":names("schemes")})
}

#[cfg(test)]
mod tests {
    use super::*;
    fn style(css: &str) -> Value { json!({"styles":[{"id":"x-mine","label":"Mine","css":css}]}) }
    #[test]
    fn accepts_scoped_css_and_rejects_everything_else() {
        let good = "/* Mine */\nhtml[data-theme=\"x-mine\"]{border-radius:3px}\n@media(min-width:581px){html[data-theme=\"x-mine\"] #board .row{grid-template-columns:200px 1fr}}";
        assert!(clean_pack(&style(good)).is_ok());
        for bad in ["body{display:none}", "@import 'x';", "html[data-theme=\"x-mine\"]{background:url(http://a/b)}", "html[data-theme=\"x-other\"]{}",
                    "html[data-theme=\"x-mine\"]{}</style><script>", "@font-face{}", "html[data-theme=\"x-mine\"]{c:\\41}",
                    "html[data-color-scheme=\"x-mine\"]{--a:#fff}"] {
            assert!(clean_pack(&style(bad)).is_err(), "{bad}");
        }
        assert!(clean_pack(&style("html[data-theme=\"x-mine\"]{mask:url(\"data:image/svg+xml,%3Csvg%3E\")}")).is_ok());
    }
    #[test]
    fn schemes_are_scoped_to_the_color_scheme_attribute() {
        let ok = json!({"schemes":[{"id":"x-sunset-dark","css":"html[data-color-scheme=\"x-sunset-dark\"]{--theme-ink:#fff}"}]});
        assert!(clean_pack(&ok).is_ok());
        let wrong_attr = json!({"schemes":[{"id":"x-sunset-dark","css":"html[data-theme=\"x-sunset-dark\"]{--theme-ink:#fff}"}]});
        assert!(clean_pack(&wrong_attr).is_err());
    }
    #[test]
    fn ids_must_be_namespaced_unique_and_schemes_need_a_mode_suffix() {
        for id in ["modern", "x-", "x-a--b", "x-Bad", "x-a b"] {
            assert!(clean_pack(&json!({"styles":[{"id":id,"css":""}]})).is_err(), "{id}");
        }
        for id in ["x-sunset", "x-sunset-", "aurora-dark"] {
            assert!(clean_pack(&json!({"schemes":[{"id":id,"css":""}]})).is_err(), "{id}");
        }
        assert!(clean_pack(&json!({"styles":[{"id":"x-a","css":""},{"id":"x-a","css":""}]})).is_err());
        assert!(clean_pack(&json!({"schemes":[{"id":"x-a-light","css":""}],"styles":[{"id":"x-a-light","css":""}]})).is_ok());
    }
    #[test]
    fn labels_are_stripped_and_old_or_missing_packs_are_empty() {
        let c = clean_pack(&json!({"styles":[{"id":"x-a","label":"<b>Hi</b>","css":""}]})).unwrap();
        assert_eq!(c["styles"][0]["label"], "bHi/b");
        assert_eq!(clean_pack(&json!({"themes":[{"id":"x-old"}]})).unwrap(), json!({"styles":[],"schemes":[]}));
    }
}
