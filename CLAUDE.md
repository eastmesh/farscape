# Working on Farscape

## Browser compatibility: check every web change

The web UI supports current browsers natively and older ones back to iOS/iPadOS 15 (Safari 15.0)
through `web/compat.js` (see "Browser support" in README.md). When adding or changing code in `web/`:

1. **Check what it relies on.** For each new browser feature (CSS property or function, DOM API,
   event property, JS syntax), check it exists in Safari 15.0. If it does not, either write it
   another way that works everywhere, or add a fallback to `web/compat.js` that runs only where
   the feature is missing.
2. **Prefer one code path.** Only keep a separate compatibility path when the modern one is
   clearly better. If the fallback works as well everywhere, use it everywhere.
3. **Don't trust input details that vary by device.** Touch browsers report clicks differently
   (iOS Safari does not count taps in `click.detail`), so time double-clicks and double-taps
   yourself, as the message bubbles and track emojis do.
4. **Test both modes.** Exercise the feature in a browser normally and with `?compat=legacy`,
   which forces every fallback on, with a mouse and with touch (`hasTouch`).
5. **Say what you checked.** When reporting a change, state whether it needed a fallback.

## Tests

- Web: `cd web && node --test *.test.js`
- Root tests (also read `web/app.js`): `node --test tests/*.test.js`
- Rust: `cargo test`

Many web tests run a slice of `web/app.js` in a `vm` sandbox; a new global the slice reads must be
added to that test's context.
