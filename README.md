# Farscape

A **web-only** MeshCore companion client and host service. Run the service on the computer attached to your radio, then open it in any browser on that host or your trusted LAN. Chat and the DAW-inspired conversation timeline share one live companion backend and one composer. Supports USB serial, Bluetooth LE, and TCP companions, subject to host OS and firmware support.

This is independent software, not an official MeshCore app.

## Screenshots

These screenshots use sample traffic from the bundled radio simulator (`tools/radio_sim.py --busy`), not messages from a live radio. `tools/readme_screenshots.js` retakes them.

### Timeline

Each channel, room, and direct conversation gets its own track. Messages sit at the time they were heard and are coloured by sender. This is Farscape's default look, **Leaf** with **Field Notes · Dark**.

![Timeline with a track per channel and conversation, sender-coloured message bubbles, playback controls and the shared composer](docs/screenshots/web-timeline.png)

Theme style and colour scheme are chosen separately. This is **Capsule** with **Field Notes · Light**:

![The same timeline in the Capsule style with the Field Notes light colour scheme](docs/screenshots/web-timeline-light.png)

### Chat

![Chat showing the Public channel, with recent chats, channels and the radio's devices in the side panel](docs/screenshots/web-chat.png)

### Settings

![Settings open on the Appearance page: sections down the side, and the theme, outline and colour options in cards](docs/screenshots/web-settings-display.png)

### Phone and e-reader

<p>
  <img src="docs/screenshots/web-mobile.png" alt="Chat on a phone-sized screen" width="300">
  <img src="docs/screenshots/kindle.png" alt="The black-and-white e-reader timeline at /eink" width="380">
</p>

## Features

- **Timeline** opens by default and shows a track for each conversation with messages. Search tracks by name, drag to pan, reorder tracks, choose track colours, and hide tracks or temporarily show hidden ones. Channel messages are coloured by sender name.
- **Track groups** gather channels and conversations under one bar, with its own emoji and colour, that collapses and expands. Create them in Settings → Groups, or from a track's palette button. A group's bar answers taps as a track's lane does: tap it (or the empty part of its header) to select the group (when its bar shows messages, previous and next message, J and L, then step through all its tracks), and double-click (or double-tap) its bar to fill the timeline with it, showing every message from its tracks in one bar the way a focused track does; do it again, tap the group's name or use **Show all tracks** to go back.
- **Colours:** every colour setting (tracks, groups, your bubbles, the playback clock) opens the same colour picker in every browser: a saturation and brightness square, a hue bar, a hex box, preset swatches and your recent colours, with **System picker…** for the browser's own one. Channels, conversations and groups start with one of twelve strong colours (red, blue, yellow, green, orange, purple, cyan, magenta, lime, indigo, teal and pink), picked at random from each one's identity, so it stays the same on every visit and in every browser; no colour is used twice until all twelve are. Each sender's bubbles get a colour of their own, chosen to look different from the senders already shown, and keep it. Settings → Appearance → **Your bubble colour** colours the messages you send; **Automatic** gives yours one the same way.
- **Settings** are grouped down the side on wider screens (tabs across the top on phones), each section with its own icon: Companion (Connection, Radio, Device, Contacts, Advanced), This browser (Appearance, Messages, Timeline, Clocks, Groups, Shortcuts, Profile) and Farscape (Updates).
- **Profiles:** Settings → Profile → **Export profile** saves every browser setting (theme, display, clock, gestures, shortcuts, track layout, groups, emojis and sounds, custom sound files included) to a file; **Import profile** loads one, and **Reset all settings** returns everything to its default. **Save profile** keeps a named profile in the server's data folder (`web-profiles/`, next to the saved companion; saving under an existing name replaces it), and **Load** or **Delete** acts on the one picked from the list, so every browser using the server can share the same settings; keep exporting files for backups. A profile saved before names existed appears as **Default**. Favourite messages are kept.
- **Per-conversation appearance:** each track's palette button sets an emoji, track colour, group, and notification sound (default chime, a custom audio file up to 1 MiB, or silent). DM and room track names start with an envelope or a house to tell them from channels, except when the track shows its emoji instead. Sounds and track preferences are stored in the browser.
- **Visual playback** offers Jump and speeds from 1× to 128×, forwards or in reverse (−1× to −128×); **J** and **L** change the speed while playing. There is a choice of playhead clock faces (Classic, Seven-segment, LED, Flip, Terminal, Minimal). Live edge tracks the current local time. Default shortcuts include **K** or **Space** (play/pause), **F** (follow latest), **T** (follow new messages), and **Home** / **End** (scroll earlier / jump to latest).
- **Chat** on computers and tablets (screens at least 700 pixels wide and 501 tall) shows the conversation in a fixed-width column (up to 760 pixels) with a side panel beside it, the pair centred in the window. The panel sits beside the conversation with **Recent chats** (last message, time and unread count), your track **Groups** (each with its emoji and colour, listing its chats), **Channels**, **DMs** (companions you can message directly) and **Rooms**. Each companion and room is listed with its route and when it was last heard, and a dot that is green when it was heard in the last hour and yellow within a day; repeaters and sensors, which can't be chatted with, are left to Settings → Contacts. Clicking a chat, channel, companion or room opens it; holding it (or right-clicking it) offers **Delete message history** and **Remove contact** (or channel, or room), each asking first. The search box filters every section; the filter button beside it chooses which sections show and sorts them by newest message, name or last heard. Sections and groups fold away, and these choices are remembered in the browser (and saved in profiles). On phones and smaller windows, the **Chats** button opens the same panel full screen, with the same search, filter and sections by type, including chats you haven't used yet; choosing one returns to it. Settings → Messages → **Use timeline bubble colours in Chat** gives Chat's bubbles the sender colours they have on the timeline (and yours Your bubble colour), and **Colour the chat background with the track colour** tints Chat like the conversation's track; both follow **Vivid timeline colours**, filling bubbles and background with the full colour, and High Contrast keeps its plain backgrounds with coloured edges. New messages arriving in the open chat fade in with a short glow in the conversation's colour, and in Chat the empty space either side of the centred chat glows in the colour of the conversation a message came from (where the window is wide enough to leave space there); Settings → Messages → **Animate new messages** and **Glow the sides of the window when a message arrives** turn these off. The ✓✓ button beside the panel's search box marks every chat as read (it is greyed out when nothing is unread). Each chat shows the emoji chosen for its track (with the track's palette button) in the list and before its name, and a message's sender name shows the emoji of that person's DM track. The header collapse button works in Chat too; while the header is hidden its expand button sits beside the chat's mute bell, and Chat and the timeline each remember their own choice. A group hidden on the timeline (all its tracks hidden) is left out of the panel's Groups. Messages in Chat answer the same gestures as on the timeline: holding one enlarges it, and a double-click or double-tap opens Copy, Reply and Favourite (Settings → Messages can swap the two), with the same timing on phones and computers; a touch hold doesn't bring up the browser's own menu or select text. Reply starts the message box with the sender's mention. Scrolled up from the newest message, a round arrow button over the bottom of the conversation takes you back down, showing how many unread messages are below. Chat's message box grows as you type until it fills the conversation (the messages make way, keeping the newest in sight), then its text gets smaller to fit, down to 12 pixels, and only then does it scroll; Enter sends and Shift+Enter starts a new line. Typing **@** in any message box (Chat's, the timeline's, or the large reply bubble) lists people to mention, those who wrote in the conversation first (newest first), then your companions; typing more narrows the list. Tap or click a name, or choose one with the arrow keys and Enter or Tab, to write `@[name]` as Reply does; Escape closes the list. Messages sit in the middle of the column; Settings → Messages → **Centre messages in the chat column** turns that off, putting yours on the right and others' on the left. Settings → Messages → **Show the message box in Chat** can turn the message box off to only read there; Reply then writes in the large reply bubble. Settings → Messages → **Chat text size** scales Chat's messages and message box from 85% to 200%. Drag the grip above Chat's message box to move it up the column (arrow keys work too; double-click or double-tap the grip to put it back); the space below is left empty and the position is remembered. The bell beside a chat's name mutes it: a muted chat shows no unread count in the side panel (or the full-screen Chats list on phones) or its group, has a struck-through bell there instead, and does not make the sides glow. Mutes are remembered (and saved in profiles); a chat's notification sound is set separately with its track's palette button. Chat and Timeline share the composer and per-conversation drafts, and message input is limited to the MeshCore firmware sizes.
- **Message actions:** on the timeline, press and hold a message to enlarge it, then swipe the enlarged message sideways to step through the track (the next message slides in behind it as you drag) or up or down to close it; the bubble follows your finger and flies off the screen (a reply or compose bubble swipes away the same way, keeping your draft), and double-click (or double-tap) it to copy, reply (prefilled with `@[sender]`), favourite it or retry a failed send. The last button shows the message in the other view: **Show in Chat** from the timeline opens its chat scrolled to it, with the message outlined for a moment, and **Show on the timeline** from Chat opens the timeline at the message, showing its track and selecting it. Settings → **Swap click and hold with double click on messages** swaps the two. Settings → **Show tooltips** turns off message previews and button hints. Messages too long for one packet are split between words and sent five seconds apart. Compose boxes are green while there is room and turn red as the text nears a split point; once a new part begins they are green again. Settings → **Clicking an empty part of a track** can make a click there open the floating text box, and a double click the large one, to write to that track. **Search messages** (magnifier in the header) finds messages by channel, user, or text.
- Outgoing messages are marked in Chat and Timeline only when sending fails. A failed or unconfirmed acknowledgment does not prove the recipient did not receive the message.
- Add a companion, room server, repeater or sensor by public key from the **+** (new chat) dialog: paste the 64-character key, a `meshcore://contact/add` link, a contact card or a share code written as `<public key:type:name>` (type 1 companion, 2 repeater, 3 room server, 4 sensor). The contact is saved on the companion; a companion or room is preselected as the destination, and a repeater or sensor is listed in Settings → Contacts. Share codes in messages are links too, opening the same review as other MeshCore invitations.
- A `#name` in a message is a link: it opens that channel's chat if the radio has it, otherwise Settings → Advanced → Channels with the name filled in a free slot, ready to **Add channel** (a hashtag channel's key comes from its name).
- **Fullscreen / focus mode:** press **E** (or the fullscreen button) to toggle, in Chat too, and **Escape** to leave. **W** hides or shows the timeline's toolbar and **Q** the header (in Chat too); all three can be changed in Settings → Shortcuts. When the header is hidden, the Farscape wordmark floats behind the timeline. On iPhone, Share → Add to Home Screen opens Farscape as an app.
- **Customisable keyboard shortcuts** in Settings → Shortcuts.
- Companion settings for RF, node preferences, channels, diagnostics, and firmware-supported advanced controls.
- Saved companion profiles with reconnect after service restart; saved room login after the room confirms authentication.
- **Contacts:** Settings → Contacts lists every contact on the radio (companions, repeaters, room servers and sensors) with its route and when it was last heard; mark favourites (kept when the radio replaces old contacts), reset a route, show a conversation on the timeline or remove a contact. When the radio's auto-add settings stop it saving a node it hears, the node appears under **Heard, not added**, to add (with the route it was heard on) or dismiss. The page explains the radio's current auto-add rules and links to them. Tick contacts (or **Select all shown**, which follows the search and type filters) to favourite, unfavourite, reset routes, delete message history or remove them together; heard nodes can be added or dismissed the same way. Removing a channel, room or contact offers to delete its message history too; otherwise the history is kept and listed under **History of removed conversations**, with its name, to delete later. A track's settings can also delete its message history. Deleting rewrites the history file without those messages. Farscape keeps a record of every contact each radio has had (in its data folder, so every browser sees the same list). When the radio drops a contact, usually because its list is full and it makes room by replacing the oldest contact that isn't a favourite, or when you remove one, it is listed under **Removed from the radio** with its type, who removed it and when; **Add back** puts it back on the radio with its name and type (rooms stay rooms), **Add all back** does them all, and **Forget** stops listing it. A notice over the messages says when the radio drops contacts by itself, with **Review** to open this list; it is shown once per radio until dismissed. When the radio's contact list arrives incomplete, Farscape keeps the contacts it had and reads the list again instead of losing the missing ones. Settings → Connection → **Activity log** shows what Farscape and the radio have done recently.
- **Updates:** Farscape installed with its installer (Linux, Windows or macOS) checks for and installs updates from Settings → Updates, listing what changed since your version from [CHANGELOG.md](CHANGELOG.md). Updates are each new release, downloaded ready-built, so no git, Rust or building is needed on the computer; each is checked against its SHA-256 and test-run before it replaces the running program, the old program is kept beside it as `.previous`, and Farscape restarts itself.

## Timeline controls

- The header icons switch between **Chat** and **Timeline**, open the **E-reader** view (/eink), and open **Search** and **Settings**. The page opens on the timeline the first time, and after that on whichever of Chat and Timeline you used last. Click a track to choose the shared composer's destination; use **+** to start a new conversation.
- Click the local-time ruler to set a cue and playhead, or drag the cue handle along the ruler to move it. Previous/next message moves the cue to the message it skips to, so play and stop start from there. Playback is visual, not audio: **Jump** advances between messages, while the numbered speeds advance timeline time at the selected multiple of real time. The timeline follows the playhead during playback. Previous/next message buttons stay within the selected track.
- The slider at the left of the ruler sets the visible time range (1 minute to 24 hours); Ctrl/Command+wheel zooms too, anchoring on the playhead when one is set. The toolbar's track-height slider and single-line button set how many lines each track shows. On a touch screen, pinching sideways zooms time, and pinching up and down makes every track (and closed group bar) taller or shorter by the same number of lines, keeping the differences between them. Ordinary wheel scrolls tracks vertically; horizontal scrolling or Shift+wheel pans time.
- Drag a track's handle to reorder it. Dropping it among a group's tracks (or on the lower half of the group's bar, which is outlined while you drag) puts it in that group; dropping it on the upper half of a bar, beside an ungrouped track or below the last track takes it out of its group. Alt+Up/Down also moves a track while its handle is focused. Alt with the + and - keys (Alt+= / Alt+-) makes every track one line taller or shorter (custom heights keep their difference), and adding Shift (Alt++ / Alt+_) does the same for the selected track or group; all four can be changed in Settings → Shortcuts. Use its eye to hide or unhide it; **Show all** temporarily reveals hidden tracks without clearing their saved choices. Track display preferences are local to the browser.
- The timeline opens on the last 30 minutes. **Follow latest** keeps the view ending at the present, moving on to show the selected conversation's newest message as one arrives (a conversation whose last message is old no longer pulls the view back to it); **Live edge** tracks the current time. They keep running when you change the time range, and playback keeps running when tracks are hidden or shown.
- With the toolbar collapsed, the playhead clock can be shown centred on the ruler (Settings → Timeline).
- **Large bubble only** (Settings → Messages) makes writing on a track and Reply open the large bubble instead of the small one beside the message.
- Newer features each have a switch in Settings: distinct sender colours and Farscape's colour picker (Appearance), fading button hints (Messages), zooming in when skipping to a message (Timeline), half-size AM/PM and the header clock's seconds and showing it on phones, held upright and turned sideways separately (Clocks).
- **Day and night** (Settings → Timeline) colours the time ruler by the time of day: light by day, dark by night, with a sun at midday and a moon at midnight.

## E-reader (Kindle) view

Open `http://<host-ip>:8876/eink` in a Kindle Paperwhite's browser (or any e-reader) for a read-only timeline. `/eink` can also reply: each message has a **Reply** button that opens a plain form (no script needed) with the message quoted, and in a channel or room the reply starts with `@[name]`. Sending returns to the latest page; if it can't be sent (for example a room you aren't logged into) the form comes back with the reason and your text. **Back to timeline** at the top opens the main page on the timeline. The read-only page is still served at `/kindle`. Time runs down the page, eight messages per screen, with large **Earlier** / **Later** / **Latest** buttons, day headings, and markers for quiet gaps. It is plain black-and-white HTML with no animation, so e-ink doesn't flash. Conversation types are shown by border style (solid channel, dashed DM, double room); tap a conversation at the bottom to show only that one. The latest page updates itself when new messages arrive: it checks for new messages every 10 seconds and redraws only when there is something new (a message, a failed send, the radio connecting or dropping, or the date turning over so **Today** stays right), so the screen doesn't flash in between. Older pages never move while you read them, and **Refresh** updates on demand. Turn auto-update off from the footer link; browsers without JavaScript refresh the latest page once a minute instead. Times use the host's time zone in 24-hour format. Hidden tracks and colours from the main page are browser-only settings and aren't applied here.

## Browser support

Current Safari, Chrome, Edge, Firefox and Brave get every feature natively. Older browsers back to **iOS/iPadOS 15** (Safari 15.0), and other browsers of that age, get the same features through `web/compat.js`, which detects what is missing and fills it in only there:

- **Dialogs** (settings, search, reader, new chat) use a built-in stand-in where `<dialog>` is missing (Safari before 15.4), with Escape to close, a click-blocking backdrop and focus kept inside.
- **Theme colours** written with `color-mix()` (Safari before 16.2) are computed in script, so tinted lanes, borders and bubbles keep their colours.
- **Full-height layouts** track the visible screen height where `dvh` units are missing (Safari before 15.4), so the composer is not hidden behind the toolbar.
- Small differences remain: keyboard focus rings also show after a tap where `:focus-visible` is missing, `overflow: clip` becomes `hidden`, and scroll chaining and themed scrollbars follow the browser's defaults.

The page records which fallbacks it used in `<html data-compat="…">`. Add `?compat=legacy` to the address to force all of them on a current browser for testing.

Browsers older than that (**iOS/iPadOS 9 to 14**, Safari 9 to 14, and others from before about 2020) can't run the main page's scripts, so the main page sends them to the **lite chat page** at `/lite` instead of showing a blank page. Only a browser that can't parse the main page's scripts is sent there; anything else that goes wrong, such as a security policy that blocks evaluating code, leaves the main page in place. The lite chat list has a **Full page with timeline** link back. It has no timeline: it lists the conversations, newest first, and opens one as a chat with message bubbles, delivery status (Sending, Sent, Delivered, Not sent) and a box to send from. It is plain HTML, so sending works even without script; a few lines of old-browser script check every few seconds and show new messages and delivery changes as they arrive, but never reload over something you are typing or earlier messages you have scrolled up to read ("New messages" appears instead). Without script, the conversation list refreshes once a minute. Settings, contacts and connecting the radio still need the main page on a newer browser. Any browser can open `/lite` directly.

## Themes

Settings → Appearance has two independent menus. **Theme style** is shape and texture; **Color scheme** is the palette. Any style works with any scheme. A new browser starts with **Leaf** and **Field Notes · Dark** (or High Contrast, below).

- **Styles:** Modern rounded, Original compact, Logic-inspired, **Logic · Vivid** (the Logic layout with high-saturation message bubbles and chat boxes that follow each track's colour), Old-school mixer, ’80s Studio Mixer, plus **Capsule** (pill buttons and speech-bubble messages), **Block** (square, thick borders, hard offset shadows), **Leaf** (asymmetric organic corners), **Wire** (borderless, underline-only controls) and **Ticket** (dashed edges, monospace).
- **Schemes** (each in dark and light): Standard, Aurora, Field Notes, Amber Radio, **Ember Black**, **Tidepool**, **Topo** (contour-line lanes), **Paper Terminal** (ruled lanes), **Blueprint** (graph-paper lanes) and **High Contrast**.
- **Channel emoji size** includes **Auto (fill track height)**: each track's emoji grows to fill the height its track header has free, and shrinks only if it would be wider than the label. In **Emoji and name** mode, up to half the label width is kept for the name.
- **Fill missing emojis** gives every channel, room and DM track that has no emoji one from a chosen **Emoji family** (Animals, Nature, Food and drink, Space and weather, Travel and places, Sport and games, Objects, Coloured shapes or Faces), skipping emojis already in use. Tracks that already have an emoji keep it.
- **Vivid** timelines shade the selected track 10% darker and the selected message 20% darker.
- **Show timeline grid lines** (on by default) can be turned off to remove the vertical time grid from every track, including Blueprint's graph paper and Paper Terminal's ruled lines.
- **High Contrast** is flat with 2px borders and AAA text contrast. It keeps outlines visible even if "Show … outlines" is off, and is chosen automatically on first run when the system asks for more contrast (`prefers-contrast: more`).

## Custom themes

The standalone [**Farscape Theme Tool**](https://github.com/eastmesh/farscape-theme-tool/releases/latest) provides Windows and Linux Mint downloads for creating colour schemes and theme styles in a WYSIWYG editor: colours, borders, layout, icons, and drag-to-move elements. Saved themes appear under Settings → Appearance, in the Color scheme and Theme style menus.

## Installation

See [INSTALL.md](INSTALL.md) for details, updates and uninstalling. Each release includes a `SHA256SUMS.txt` to check downloads against.

### Linux (Debian, Ubuntu, Linux Mint; x86_64)

Install the latest release with one command, as your normal user (not with `sudo`). No Rust or source build is needed:

```sh
curl -fsSL https://raw.githubusercontent.com/eastmesh/farscape/main/scripts/install-binary.sh | bash
```

It downloads the release archive, checks its SHA-256 and installs a per-user systemd service that starts at boot. It listens on **`0.0.0.0:8876`** so other LAN devices can reach the page: on the host open `http://127.0.0.1:8876/`, elsewhere use the host's LAN IP. Set `FARSCAPE_BIND=127.0.0.1:8876` before running it for local-only access. After that, update from Settings → Updates (running the command again also works).

### Windows and macOS

Download the archive for your platform (Windows x86_64, macOS Apple Silicon or Intel) from [Releases](https://github.com/eastmesh/farscape/releases), extract it and follow its `INSTALL.txt`: run `install.ps1` on Windows or `./install.sh` on macOS. Farscape then starts at sign-in (a scheduled task on Windows, a LaunchAgent on macOS) and opens at `http://127.0.0.1:8876/`. These installs listen on this computer only. The uninstall helpers keep your data.

### From source

`./scripts/install.sh` in a clone builds Farscape locally and installs it as a service with an optional tray launcher; `./scripts/update.sh` rebuilds it from the newest main. Settings → Updates also works there, replacing the build with the latest release's ready-built download. It is meant for development and source installs.

## Run from source

```sh
cargo run --locked                          # Start the web service
cargo run --locked -- --bind 127.0.0.1:8876 # Bind only to loopback
cargo run --locked -- --help                # Options and diagnostics
cargo test --locked                         # Rust tests
npm ci && npm test                          # Browser-side tests (Node)
```

The default listener is all IPv4 interfaces at port 8876. Set `MESHCORE_BIND` or use `--bind IP:PORT` to choose another address. The browser can connect to a companion attached to the host; a browser on a different device does not directly access its local USB or Bluetooth radios.

## Security

The LAN client has no login or TLS. Anyone who can reach it may read conversations, operate the companion, transmit, install updates, and access settings. Keep it on trusted networks; do not expose it to the internet.

See [INSTALL.md](INSTALL.md) for setup and [EASTMESH.md](EASTMESH.md) for service details.

## License

Farscape is licensed under the [GNU General Public License v3.0 only](LICENSE). It includes modified code from meshcore-rust-client, also GPL-3.0.
