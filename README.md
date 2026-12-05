# Farscape

A **web-only** MeshCore companion client and host service. Open it in any browser on the host or trusted LAN. Chat and the DAW-inspired conversation timeline share one live companion backend and one composer. Supports USB serial, Bluetooth LE, and TCP companions, subject to host OS and firmware support.

Based on [sblandford/meshcore-rust-client](https://github.com/sblandford/meshcore-rust-client). Upstream history and the [GPL-3.0-only license](LICENSE) are retained. This is independent software, not an official MeshCore app.

## Screenshots

These screenshots show sample traffic, not messages from a live radio.

### Browser Timeline

![Timeline with colored message tracks, playback controls, a playhead clock, and the shared composer](docs/screenshots/web-timeline.png)

### Browser Chat

![Browser Chat with the conversation list and an open conversation](docs/screenshots/web-chat.png)

## Features

- Chat lists recent conversations and all channels, rooms, and companions, including unused destinations. Chat and Timeline share the composer and per-conversation drafts.
- Timeline opens by default and shows tracks with messages. Search by name, drag to pan, reorder tracks, choose track colors, and hide or temporarily show hidden tracks. Channel messages are colored by sender name.
- Visual playback offers Jump and 1×, 2×, 4×, 8×, and 16× speeds. Click the local-time ruler to set the playhead; the time readout follows playback. Live edge shows the current local time in red.
- Outgoing messages are marked in Chat and Timeline only when sending fails. A failed or unconfirmed acknowledgment does not prove the recipient did not receive the message.
- Add a companion or room server by public key from the **+** (new chat) dialog: paste the 64-character key or a `meshcore://contact/add` link. The contact is saved on the companion and preselected as the destination.
- Companion settings for RF, node preferences, channels, diagnostics, and firmware-supported advanced controls.
- Saved companion profiles with reconnect after service restart; saved room login after the room confirms authentication.

## Timeline controls

- Use the header to switch between **Timeline**, **Chat**, and **Settings**. Click a lane to choose the shared composer's destination; use **+** to start a conversation from Chat.
- Click the local-time ruler to set a cue and playhead. Playback is visual, not audio: **Jump** advances between messages, while the numbered speeds advance timeline time at the selected multiple of real time. The timeline follows the playhead during playback.
- Use the zoom buttons or Ctrl/Command+wheel for time zoom; zoom anchors on the playhead when one is set. Alt+wheel changes track height, ordinary wheel scrolls tracks vertically, and horizontal scrolling or Shift+wheel pans time.
- Click a track name to choose its color. Drag its handle to reorder it, or use Alt+Up/Down while the handle is focused. Use its eye to hide or unhide it; **Show all** temporarily reveals hidden tracks without clearing their saved choices. Track display preferences are local to the browser.
- **Follow latest** follows the selected conversation's newest message; **Live edge** tracks the current time. The top-right readout turns red and displays current local time while Live edge is active.

## E-reader (Kindle) view

Open `http://<host-ip>:8876/kindle` in a Kindle Paperwhite's browser (or any e-reader) for a read-only timeline. Time runs down the page, eight messages per screen, with large **Earlier** / **Later** / **Latest** buttons, day headings, and markers for quiet gaps. It is plain black-and-white HTML with no JavaScript or animation, so e-ink doesn't flash. Conversation types are shown by border style (solid channel, dashed DM, double room); tap a conversation at the bottom to show only that one. It refreshes when you tap **Refresh**, or every minute if you turn on auto-refresh (only on the latest page, so it never moves you while reading older messages). Times use the host's time zone in 24-hour format. Hidden tracks and colours from the main page are browser-only settings and aren't applied here.

## Themes

Settings → Display has two independent menus. **Theme style** is shape and texture; **Color scheme** is the palette. Any style works with any scheme.

- **Styles:** Modern rounded, Original compact, Logic-inspired, **Logic · Vivid** (the Logic layout with high-saturation message bubbles and chat boxes that follow each track's colour), Old-school mixer, ’80s Studio Mixer, plus **Capsule** (pill buttons and speech-bubble messages), **Block** (square, thick borders, hard offset shadows), **Leaf** (asymmetric organic corners), **Wire** (borderless, underline-only controls) and **Ticket** (dashed edges, monospace).
- **Schemes** (each in dark and light): Standard, Aurora, Field Notes, Amber Radio, **Ember Black**, **Tidepool**, **Topo** (contour-line lanes), **Paper Terminal** (ruled lanes), **Blueprint** (graph-paper lanes) and **High Contrast**.
- **Channel emoji size** includes **Auto (fill track height)**: each track's emoji grows to fill the height its track header has free, and shrinks only if it would be wider than the label. In **Emoji and name** mode, up to half the label width is kept for the name.
- **Show timeline grid lines** (on by default) can be turned off to remove the vertical time grid from every track, including Blueprint's graph paper and Paper Terminal's ruled lines.
- **High Contrast** is flat with 2px borders and AAA text contrast. It keeps outlines visible even if "Show … outlines" is off, and is chosen automatically on first run when the system asks for more contrast (`prefers-contrast: more`).

## Custom themes

The standalone [**Farscape Theme Tool**](https://github.com/eastmesh/farscape-theme-tool/releases/latest) provides Windows and Linux Mint downloads for creating colour schemes and theme styles in a WYSIWYG editor: colours, borders, layout, icons, and drag-to-move elements. Saved themes appear under Settings → Display, in the Color scheme and Theme style menus.

## Linux installation

The installer supports Debian/Ubuntu-family Linux, including Linux Mint. Run as the user who should own the service—not as root:

```sh
git clone https://github.com/eastmesh/farscape.git
cd farscape
./scripts/install.sh
```

Fresh installs bind to **`0.0.0.0:8876`** so other LAN devices can reach the page. On the host, open `http://127.0.0.1:8876/`; elsewhere, use the host’s LAN IP. For local-only access, pass `--bind 127.0.0.1:8876`. The service starts at boot; updates use `./scripts/update.sh`. On supported graphical desktops, the optional tray launcher opens the web UI.

## Run from source

```sh
cargo run --locked                          # Start the web service
cargo run --locked -- --bind 127.0.0.1:8876 # Bind only to loopback
cargo run --locked -- --help                # Options and diagnostics
cargo test --locked
```

The default listener is all IPv4 interfaces at port 8876. Set `MESHCORE_BIND` or use `--bind IP:PORT` to choose another address. The browser can connect to a companion attached to the host; a browser on a different device does not directly access its local USB or Bluetooth radios.

## Security

The LAN client has no login or TLS. Anyone who can reach it may read conversations, operate the companion, transmit, and access settings. Keep it on trusted networks; do not expose it to the internet.

See [INSTALL.md](INSTALL.md) for setup and [EASTMESH.md](EASTMESH.md) for service details. Upstream client notes are retained in [UPSTREAM.md](UPSTREAM.md).
