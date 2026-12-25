# Farscape Mixer implementation plan

**Status** Implemented on `feature/mixer` after v0.13.0. Continue from this branch. The stages below describe the target and acceptance checks.

- Stages 1–2 have a shared router, global stop, third view, strip controls, inspector and backing controls. Start at `web/mixer-controller.js`. Indicators show triggers. Peak metering and a combined output limiter remain open.
- Stage 3 has per-radio browser drafts, named presets and explicit JSON exchange. Reload and import leave code inactive.
- Stages 4–5 have optional trigger grids, replay cue indexing, sender pitch and duration mapping. Native loops run on their own clocks. Next, measure drift under load and test independent cancellation of overlapping live and replay tails in one Strudel frame. Review licensing before bundling Strudel offline.
- Day Mix renders built-in instruments to WAV locally using the rolling 14-day snapshot. Its controls are independent of live playback. See `web/mixer.js` and `web/day-mix.js`. Test with `cargo build --locked` followed by `python3 tools/check_day_mix.py`. Use temporary radio data because the host permanently prunes expired records.

This file is the implementation brief. The release contains per-track Strudel editors and a backing editor. It does not contain the Mixer described here.

## Agent handoff

Verify the implemented stages before extending them. First read the repository instructions, README “Message music”, docs/strudel.md and the existing audio, replay, profile and view tests. Check how the current branch differs from v0.13.0. Keep unrelated edits intact. Record completed stages, changed assumptions, test commands and remaining issues in the pull request. Each stage should leave a working application. Do not tag a release or deploy a website as part of implementation unless requested.

**Outcome** A user opens Mixer, assigns sounds to two conversations, previews them, plays a separate loop, balances and solos tracks, and hears the same routing during live traffic and timeline replay. One visible action immediately silences everything. Reopening the app restores the mix without starting code or loops.

## Product decisions and scope

- Build a third main-client view next to Timeline and Chat. Use the existing connection, state, theme, conversation identities, message detector and transport. Keep Lite, e-reader and Kindle clients small and unchanged.
- Preserve ordinary alerts, custom files, silent tracks and bundled offline instruments. Introduce no automatic soundtrack. Existing Walzer presets remain usable. Selecting a new backing source stops the previous one. Starting a backing part always requires an explicit gesture.
- First deliver the routing, controls, bounded playback and recovery path. Then add persistence, timing and expressive controls. Do not claim full parity with the hosted Strudel editor. Keep user programs portable as plain Strudel JavaScript.
- No radio protocol changes. No uploads of message content or music code. No recording or cloud sharing by default. The Mixer is local to the browser.

## Screen and interaction contract

```text
 Timeline   Chat   [Mixer]                 [Stop all audio]   [Resume alerts]
 Live input • connected    Replay [▶] [Ⅱ] [■]   Backing [Play] [Stop]
 Clock  96 BPM   Grid [Immediate ▾]              Output [======---] 70%
 ─────────────────────────────────────────────────────────────────────────
 Tracks [filter…]          Selected track • Public           Master
 Public     Local     DM   [Instrument ▾] [Preset ▾]         peak / clip
  ▥ 80%     ▥ 55%   ▥ 65%  ┌────────────────────────────┐   Backing
  │ ●       │       │      │ Strudel editor             │   level [---●]
  │         │ ●     │ ●    │ draft • not running        │   [Edit loop]
 [M][S]    [M][S]  [M][S]  └────────────────────────────┘
 [Edit]    [Edit]  [Edit]  [Preview] [Apply] [Stop] [Save as…]
 ─────────────────────────────────────────────────────────────────────────
 Status • 2 tracks enabled • 0 queued • 0 dropped • last error [Details]
```

1. Add a labelled Mixer view button and support ?view=mixer. Extend savedView/startView and audit every two-view conditional in web/app.js, keyboard shortcuts, browser navigation, settings, overlays and focus restoration. Keep draft messages, selection, timeline scroll, cue and zoom. Do not silently stop or restart live programs on a view change. Show the emergency stop in all main views when audio is active.
2. List channels, rooms and DMs in timeline order with name, colour, emoji, sound mode and source. Show hidden and muted status with words or icons plus accessible labels. Add search, group filters and an always-visible backing strip. Use a scrollable strip area and keep the editor, master and stop reachable. Render only visible strips on large networks.
3. Each strip has level, mute, solo, activity, program status and Edit. Use labelled native range controls with arrow keys, numeric readouts, reset and touch-sized buttons. Selecting a strip never auditions it. Multiple solos form a set. Mixer mute affects audio only. It never changes chat notifications, visibility or radio behaviour. An ineligible track cannot be unmuted by solo.
4. The inspector edits one target at a time. Show source, live/replay eligibility, trigger policy, level, editor and error location. Distinguish draft, loading, ready, playing, paused and failed. Preserve unsaved text when switching. Preview is bounded and independent of the live cycle counter. Apply validates and activates the draft only after an explicit user gesture. Keep the last good draft for recovery. Stop disables the selected program and cancels its pending audio.
5. On phones, use a compact track list and full-width inspector with a back action. Pin Stop above the keyboard. Support 320 px width, 200% zoom, light/dark themes, keyboard-only operation, reduced motion and screen readers. No global hotkeys while editing text. Announce errors and transport changes without announcing every meter update.

## Current integration points

| Existing file | Work |
| --- | --- |
| web/index.html, web/app.js | Add the Mixer shell and view state. Reuse the existing track palette, Settings → Sounds and timeline transport. Avoid a second polling loop. |
| web/channel-audio.js | Keep createDetector as the arrival authority. Extend playback handles so decoded buffers and fallback audio elements can both be stopped. Revoke object URLs. |
| web/message-music.js | Reuse built-in voices and their limits. Route generated notes and Walzer through controlled gains. Split source selection from rendering. |
| web/strudel.js | Refactor TrackStudio into a player registry plus reusable editor UI. Reuse the same player from the palette, Settings and Mixer. Never clone an active iframe to move its controls. |
| web/app.js | Route processChannelNotifications, playTimelineNote and previews through one decision function. Keep messageSoundWanted, conversationRecords, replay speed, jump and reverse behaviour covered. |
| src/web.rs, web/sw.js | Register new scripts and styles in static routes and offline shell. Verify MIME types, cold start, update and offline reload. |
| tools/check_strudel.py, web/*.test.js, tests/*.test.js | Extend real audio checks and pure routing tests. Add integration fixtures for the full page. |

Prefer small browser modules with testable pure functions, consistent with the existing unbundled client. Suggested split: mixer-state.js, mixer-router.js, mixer-clock.js and mixer-view.js. Keep DOM and storage access out of scheduling logic.

## Audio architecture

```text
 new incoming messages ─┐
 timeline crossings ────┼─> eligibility → source selection → clock → player registry
 explicit preview ──────┘                                              │
 independent backing transport ────────────────────────────────────────┤
                               local audio graph or isolated renderer → speakers
 Stop all → invalidate queued work → silence outputs → dispose players
```

### Routing and identity

- Key a track by the radio scope and stable preference key already used for sound records, including dm: and room: prefixes. Never use a mutable label or slot. Store maps by key. On radio changes silence the old scope before loading the next. Skip records without a stable identity.
- Normalize each event internally to source, stable track key, message ID, monotonic arrival time, optional replay epoch and allowed numeric controls. Never put message bodies, keys, addresses, names or raw radio data into an iframe. No network fetch is triggered by a message to load a program.
- For automatic audio check the stop latch, global and message switches, volume, muted/hidden policy, mixer mute, solo set, direction and replay setting. Recheck after asynchronous record reads. Preserve silent, file and classic overrides. Enabled Strudel handles default and musical voices. Otherwise route through the saved built-in sound. Consume paused or failed events without a fallback chime. Make the reason for silence visible.
- During initial sync, reconnects, deletion, filtering, backfill and polling repeats play nothing historical. Replay intentionally permits repeated visits to the same message. Use a separate replay generation to cancel work on pause, seek, direction change and stop. Keep live input independent. Preserve simultaneous events across tracks. Expose a live-during-replay toggle.
- Default track response is one cycle per eligible arrival. Retain 32 onsets per cycle and the existing two-second cycle cap for the immediate mode. Bound burst handling per track and globally, drop overflow fairly and count it. Test rapid overlapping releases. Do not let missed events accumulate into a burst after a sleeping tab resumes.

### Graph, levels and safety

- Built-in sources use the existing unlocked AudioContext. Route source → strip gain → analyser → music bus → master gain → limiter → destination. Smooth changes over about 15 ms. Use the existing message volume as the music master, then multiply by strip gain and backing level exactly once. Do not change typing volume when moving a music fader.
- Strudel currently runs in separate sandboxed frames with separate AudioContexts. AudioNodes cannot cross context boundaries. First implement real per-frame output gain and metering in the frame, using supported runtime output hooks. Keep the sandbox. Verify sustained notes respond immediately. If output interception is unavailable, show an activity light and label any estimated level. Do not present a sum of frame peaks as a measured master signal. Prototype audio transfer to a shared bus separately before promising a global limiter.
- Keep a stable frame host independent of visible editors. Lazy-load on explicit enable. Bound active frames based on stress tests, display capacity errors and reclaim stopped contexts. Keep the opaque origin, integrity pin, restrictive CSP and explicit source checks. Use a per-player MessageChannel or validated instance IDs, protocol version, payload limits, finite numbers, timeouts and error handling. No same-origin access or parent eval. Reject stale acknowledgments. Treat imported code as untrusted even after it was saved.
- Stop all audio must work when the editor or CDN is broken. Latch silence synchronously, bump a generation, clear schedules/timers, mute buses, stop oscillators, buffers, file elements, typing sounds and Walzer workers, and remove Strudel frames without waiting for acknowledgments. Invalidate pending loads and previews. A late callback cannot recreate audio. Resume alerts restores permitted normal alerts only. Require explicit action to restart a loop or code. Preserve drafts and all ordinary preferences.

## Implementation stages and exit checks

### 1. Baseline, routing and stop

Capture current behaviour with fake clocks and mock sources. Introduce the shared router, registry and stop generation before adding UI. Test an arrival during loading, a stop during a record lookup, a radio swap and an old player reporting ready after disposal. Exit when the existing test suite passes, one event reaches at most one renderer and Stop prevents restart.

### 2. Mixer view and first working mix

Build the responsive view, filters, strips, mute/solo, backing controls and inspector. Connect physical controls in the palette and Settings to the same state. Test two active tracks plus one independent loop. Switching views must not create new players. Set a fader to zero and verify silence only for that source. Verify no visual meter activity in idle tracks. Confirm master stop works from Chat and Timeline.

### 3. Programs, presets and recovery

- Add a versioned local store. Use small validated preference records for levels and choices, IndexedDB for named program text. Suggested fields: schemaVersion, radioScope, tracks, backing, clock, presets. A preset has a stable ID, display name, kind, plain source, runtime version and revision. Keep active players, stop generations, cycle counters and solo selections transient.
- Implement save, duplicate, rename, delete with confirmation, import, export and copy plain code. Preserve an unmodified source string for use on strudel.cc. Store Mixer settings separately from existing sound records. Migrate old records without overwriting custom files. Check quota, invalid data, unsupported versions, duplicate IDs, deleted tracks and storage denial. A failed write keeps the prior data and offers text export.
- Exclude executable code from existing server profiles and layout sync by default. Make preset export explicit, size-limited and versioned. Render names as text. Import opens an inert draft for review. Reload restores preferences and drafts, never armed programs. Document that v0.13.0 drafts are tab-only and must be copied before updating.
- Exit when a saved preset round-trips without changes, malformed imports do not overwrite data and no fetch, evaluation or audio occurs on import or reload.

### 4. Clock, backing and replay

- Keep Immediate as default. Offer optional sixteenth, eighth, quarter and bar grids. Start with four beats per bar and a documented BPM range. Define one Strudel cycle per bar in sync mode, with a clear policy for setcps/setcpm in user code. Keep native Strudel timing for free-running loops. Do not silently rewrite source.
- Use a monotonic clock with shared epoch and lookahead. Translate browser timestamps into each renderer’s AudioContext time through measured offsets, including after suspend/resume. Schedule for the next boundary, preserving exact-boundary events once. Apply tempo changes at a boundary and recompute pending events without duplicates. Cap lookahead and cancel queued audio on transport changes.
- Replay should rebuild deterministic cycle positions from the cue for repeatable playback. Test reverse order, changing speed, two tracks on the same timestamp, rapid seeking, disconnects and a hidden tab. Keep Stop replay and Stop backing separate. Publish measured jitter and drift for synced playback before enabling it by default.

### 5. Expressive controls and offline support

Add opt-in mappings one at a time after confirming the data actually exists for live and replay events. Start with locally derived pitch from sender and duration from length. Consider hop count for echo and signal level for filter cutoff only if available. Clamp outputs, define missing-value defaults and keep raw metadata out of frames. Apply mappings outside the portable source. Provide a reset and a visible bypass.

Investigate a pinned offline Strudel distribution separately. Review licensing, third-party notices, source availability, asset size, sample rights, integrity checks and reproducible builds before bundling. Do not download arbitrary samples on import. Keep built-in offline instruments available regardless of this decision.

## Verification and delivery

1. Run npm ci --ignore-scripts and npm test. Run cargo test --locked and python3 tools/third_party_notices.py --check with the documented toolchain. Verify new asset routes in a built binary.
2. Run python3 tools/check_strudel.py both against the network and with STRUDEL_WEB_BUNDLE pointing to the official pinned dist/index.js. Extend it to measure sound, silence, retriggering, gain, mute, solo, stop during loading and frame disposal. Include tests with no CDN and blocked samples. Run a full-client session using the bundled radio simulator.
3. Exercise Chromium, Firefox and Safari where available, desktop and touch, normal and ?compat=legacy. Test keyboard focus, reduced motion and theme contrast. Measure many idle strips and a busy replay. No polling or animation loop per idle strip. Check memory, contexts, timers and frame count after repeated view changes.
4. Record observed results and any untested platforms. Include screenshots for desktop and mobile, a before/after routing table and evidence of silence after Stop. Run git diff --check. Update README.md, docs/strudel.md, INSTALL.md when dependencies change, CHANGELOG.md and the website guide for shipped behaviour.
5. Keep a rollback path that disables Mixer UI and scheduling while retaining existing sound preferences and exported drafts. Release only after the stop, isolation, migration and replay tests pass. Mark deferred stages explicitly in the handoff.

## Day Mix — compress a local day into a short audio track

Start this as a self-contained part of the Mixer alongside stages 1–2. The first slice can ship in a full-screen dialog, then move the same component into the third view. It must remain usable without a CDN, Strudel or an active backing loop.

**User flow** Open Mixer → Day Mix. Choose a local date and output length (one, two, four or eight minutes, default four). Choose active span to trim leading and trailing silence, or midnight to midnight for a whole day. Review included tracks, mute individual parts and set their levels. Render, inspect counts and duration, listen, seek, stop and download a WAV. No autoplay. Editing the source invalidates the old mix. Stop and close cancel outstanding requests and rendering, release audio and revoke object URLs.

1. Read the retained snapshot including records beyond the former 250-message limit. Convert local midnights independently for daylight saving. Filter to the selected interval, exclude blocked and outgoing records, filter by visible track set and mute settings. Use the timeline timestamp and receive-time fallback. Pass only numeric times, pitches, levels and built-in voice choices to the worker. Never transmit message bodies or author strings to the renderer. Explain history retention and report empty or oversized selections without a partial export.
2. Sort eligible events by source time with deterministic ties. Preserve relative gaps and simultaneous arrivals, mapping the source span into the target duration minus a short release tail. Clamp single-event spans. Bound voice density for busy intervals and report how many notes were combined or dropped. Do not accelerate existing recorded sound or change the pitch with the time scale.
3. Render offline in a cancellable worker using the bundled track timbres and sender pitch mapping, fixed attack/release and peak protection. Document sample rate, file size and unsupported sources. Never evaluate saved Strudel programs during an export. Reuse the same WAV bytes for preview and download. No message metadata, uploads or radio writes.
4. In later stages expose a time-density plot, skip-silence and quantisation options, a playback cursor linked to the original local time and opt-in offline renderers for explicitly reviewed programs. Keep calendar mapping available. Gate each renderer on deterministic output, hard cancellation, limits and sample licensing.
5. Test daylight saving days of 23 and 25 hours, local midnight boundaries, missing timestamps, over 250 records, blocked/outgoing messages, simultaneous tracks, sparse and dense days, empty days, cancelled jobs, stale responses, master stop, browser decoding, duration, sample peaks, repeatability and metadata absence. Measure worst-case memory on mobile. Verify timeline, live state and read receipts are unchanged.

Exit example: with two visible incoming tracks and a muted third, a four-minute export is exactly 240 seconds, the third is absent, preview is silent until Play, Stop cancels pending work and repeated downloads from identical inputs match byte for byte.
