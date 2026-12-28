# Changelog

What changed in Farscape, newest first. Settings → Updates shows the entries that are new since the version you have
installed, so add new entries at the top of the newest section (or start a new dated section) and leave older lines as
they are: a reworded line shows up as new.

Each section is headed `## YYYY-MM-DD`, with ` · <version>` added on the day a version was released. Each change is one
`- ` line.

## 2026-12-26

- Mixer now lists only the conversations shown on the timeline. Hiding a track there removes it from Mixer too.
- The backing track can play Strudel code: choose **Strudel code…** as its style. The play button, timeline playback and live messages can all start it.
- Downloads are now built for releases only, not after every change to main. **Pre-releases** offers a build of main when one is made by hand.
- Mixer, Strudel and Day Mix settings, code and presets are now kept on the Farscape host instead of in each browser, so every device shares them. What a browser already has moves over the first time it opens this version.
- **Strudel code…** is now one of the sounds for a channel, direct message or room, in Mixer and in its appearance and sound settings. **Load code** starts it without a second button in most browsers. After reloading the page, **Start Strudel channels** in Mixer starts them all.
- Split a Strudel song across tracks: paste a whole song in Mixer and choose which channel plays each part, such as the sub-bass on Public.
- Strudel can now load the full strudel.cc sound library: the standard drum kit, all Dirt-Samples, drum machines and their short names, piano, orchestral sounds, mridangam, wavetables and 125 General MIDI instruments. Tick **Load the full Strudel sample library (online)** beside the code.
- Strudel sounds download before the pattern starts, so the first notes are no longer skipped. If a sound cannot be downloaded, Farscape names it and plays the rest.
- **Preview 3s** in Mixer plays at the first click. Before, it opened a player with a second button, often out of sight.

## 2026-12-25

- Day Mix keeps your settings when you change the day, close it or reload: each conversation's level, mute, instrument, octave and Strudel code, plus the timing and mood. Reset returns them all to the defaults, except your Strudel code.
- Fixed crackling audio: backing tracks no longer click when they dip under messages, notes fade instead of being cut off, a limiter stops stacked sounds from distorting, and playback uses a larger buffer. The Lo-Fi mood no longer adds vinyl crackle.
- Day Mix can use Strudel code for any conversation's instrument and for the backing track. Try each sound before rendering. No player button is needed.
- Tracks respond to messages in more detail. In Mixer, set how long short and long messages play, and choose the note each sender plays. Day Mix follows these and has its own Message length control.
- Day Mix can now shape the song: choose a mood or press Surprise me, set BPM or tap it, pick any length from 10 seconds to 10 minutes, compress dead air, snap to a grid with swing, change key and scale, and add echo, reverb, warmth or vinyl crackle. Each conversation can have its own instrument and octave, and a map shows the time of day being played.
- Farscape has its own backing track. Choose one of nine styles in Mixer, shape its key, energy and parts, and play it any time, during timeline playback or while live messages arrive. Day Mix can put the same track behind a day's messages.
- Five new instruments for channels, direct messages and rooms: Marimba, Organ, Chip, Bass and Chime.
- Strudel has 27 more built-in presets, grouped by use. All of them share a key and work over plain HTTP.
- A Strudel loop that uses an unavailable sound or effect now says so instead of showing Playing in silence.
- Strudel runs locally with four track instruments and four backing loops. Built-in presets work without internet access. Online sample maps remain optional.

## 2026-12-25 · 0.14.0

- Mixer joins Chat and Timeline with per-track levels, mute and solo, Strudel previews, local presets, optional rhythmic triggers and a global Stop audio button.
- Important: Farscape now shows 14 days of messages without the 250-message limit per conversation. The host permanently deletes older history for all radios. Back up your logs before updating.
- Day Mix turns one local day of incoming messages into a one, two, four or eight minute WAV. Choose tracks, adjust levels and preview the result before downloading.

## 2026-12-25 · 0.13.0

- Open a track’s palette to play a Strudel pattern one cycle at a time as messages arrive or the timeline replays them.
- Settings → Sounds now has a separate Strudel backing loop and a Stop all Strudel button. Load trusted code online and save a copy before reloading the tab.

## 2026-12-25 · 0.12.0

- Musical message alerts now play short track notes. To hear looping accompaniment, enable “Loop ambient backing after messages” in Settings → Sounds. Stop music pauses automatic music until you resume or reload. Timed replay now includes simultaneous messages.
- Farscape is much faster. Connecting to a radio with many channels, contacts and waiting messages can take a fraction of a second rather than many seconds over a quick link. Pages open sooner because scripts and messages are sent compressed, and an open page now downloads only the conversations that changed.
- The timeline zooms and pans more smoothly with many busy tracks: only the tracks on screen are drawn, and the rest are drawn as you scroll to them.
- Kindle, e-ink and lite pages open faster with a long message history.
- Chat redraws only the messages that changed. In a long conversation, each new message used to redraw all of them.
- Fixed: zooming the timeline while following new messages made the bubbles drift behind the time grid. They now move with it.
- Fixed: a delivery confirmation that arrives late now marks the message as delivered and stops it being sent again.
- Fixed: blocking or unblocking someone, or removing a message, could sound an alert for older messages that came back into view.
- Fixed: a room known only from saved history was shown as a channel on Kindle pages.

## 2026-12-25 · 0.11.1

- **Message music** in Settings → Sounds adds sender notes, three ambient Walzer presets and optional notes during timeline playback. Choose instruments per conversation, customise tempo and mix, and save them in your profile. Music works offline and over plain LAN HTTP. The default chime is unchanged.
- **Catch up** lets you review missed activity. Radio diagnostics are also available.

## 2026-12-20

- **Address book** now lists people by name in the Chat sidebar and on phones in Chats. Expand a name here or in the address book to open a linked companion, room or channel.

## 2026-12-20 · 0.10.0

- **Address book** groups companions, rooms and channels under a person's name. Add people from Chat or Settings → Contacts, then search by name to open their chats. Each browser keeps a separate book for each radio.
- **Extra channels** in Settings → Advanced → Channels lets you save more channels on the server than fit on the radio. With rotation enabled, Farscape checks for an existing copy and fills empty slots first, starting outside the reserved range. Only the final slots you choose (two by default) can swap channels when the radio is full.
- **Channel usage** shows which slots Farscape loaded and logs the last 256 successful channel sends per radio. After 30 seconds without a send, Farscape can restore frequently used channels to the reserved slots.
- **Receiving extra channels** requires a connected Farscape server and a radio that forwards live packet logs. The radio cannot queue messages for channels it does not have loaded.

## 2026-12-19 · 0.9.91

- **Track groups** have larger arrows for expanding and collapsing the group.
- **Long messages** now use a four-byte ordering marker for up to 16 parts in most cases. Update both clients to reassemble the new format. Older messages still join as before.
- **Message composers** show the UTF-8 bytes used and available per part, allowing for the radio name on channels and the invisible marker. The dots show how many packets will actually go out.
- Renaming a radio updates open composers. Queued or retried channel packets that no longer fit stay visible as failed instead of being cut short.

## 2026-12-19 · 0.9.9

- **Long messages** from updated Farscape clients now appear as one message when all packets arrive, even out of order. Incomplete messages stay readable, and each sent packet can still be retried separately.

## 2026-12-15

- **Reverse proxy** support lets one Farscape server work on multiple domain names. Set `--trusted-proxy IP` or `MESHCORE_TRUSTED_PROXY` and follow the Caddy or nginx examples in INSTALL.md.

## 2026-12-15 · 0.9.8

- **Timeline views** now read 1–9 and 0, matching the keyboard shortcuts. The dropdown shows just the number by default. You can turn the monitor icon back on in Settings → Timeline.
- Track and group backgrounds fill the row when you resize them, even with height buttons visible. Incoming messages no longer interrupt a resize.
- Search and timeline scrolling do less work on long message histories.
- The Send and New line buttons now keep their correct labels and respect the connection state. Offline storage no longer saves reader pages containing messages.

- A channel hidden from the timeline is now quiet like a muted chat: no sound, notification, unread count or glow when a message arrives. Hidden direct messages and rooms still call for attention.
- **Settings → Sounds:** a new section for every sound Farscape makes. **Play sounds** turns them all off at once. **Message sounds** turns the arrival sound on or off, chooses the sound for conversations without their own, keeps muted chats quiet (unless you untick it) and sets its volume. **Typing sounds** moved here from Messages. Each sound has a button to try it.
- **Typing sounds:** while you type, a typewriter bell rings as a message reaches the packet margin, and a carriage return plays as it moves on to its next packet. Settings → Messages → **Typing sounds** turns each one on or off, sets their volume and has buttons to try them.
- The dots that show how many messages a long text will go out as now sit above the text box, and above the large bubble and its packet ruler, rather than underneath.
- **HTTPS:** put a certificate and its key in the data folder as `tls/cert.pem` and `tls/key.pem` (or start Farscape with `--tls-cert` and `--tls-key`) and it serves HTTPS on its usual port, reachable by the name on the certificate. Notifications and the clipboard then work from other devices too.
- **Install as an app:** over HTTPS, Farscape installs as an app with its own icon and window: Settings → Updates → **Install as an app** offers it where the browser can, and says how on iPhone, iPad and Mac. The app still opens when the computer running Farscape is off, and says so.
- **Automatic repeater readings:** a repeater's Overview can read its status and sensors by itself every 1 to 24 hours, even with no page open, logging in with its saved password. Farscape keeps the latest 500 readings and charts battery, noise floor, SNR and packets an hour; download them as CSV or show them as a table.
- **Share contacts:** hold (or right-click) a companion or room in Chat's list and choose **Share contact**, or press **Share** beside a contact in Settings → Contacts, where **Share this companion…** shares your own. Copy the share code or the `meshcore://` link, send it through the device's share sheet, or put the code in the open chat's message box: Farscape and other MeshCore apps offer to add the contact from it.
- **B** closes the big bubble again, as well as opening it.
- The packet ruler on the large bubble is now just a bar with a tick every 10 bytes and the margin marker, without the byte counts.

## 2026-12-14

- **Packet margin and ruler:** message boxes now change colour gradually: green at the packet margin, through amber, to red as the packet being typed fills. Settings → Messages → **Packet margin** sets where that starts (15% of a packet unless changed). The large writing and reply bubble shows a **packet ruler** along its top with the bytes used and a marker to drag the margin; turn it off in Settings → Messages, or show and hide it with **Alt+R**.
- **Timeline views** remember where their tracks were scrolled to, and switching back to a view returns there.
- **Layout sync:** Settings → Profile → **Sync this device’s layout through Farscape** keeps the track layout (order, colours, heights, hidden tracks, groups, timeline views, label settings and emojis) the same on every device that turns it on: changes are saved in Farscape as you make them, and another syncing device takes them up when you switch to it, or once it has been left alone for a few seconds (never while you are writing or sending a message). It is off by default and chosen on each device; a device that doesn’t sync keeps its own layout. Turning it on when another device has already synced asks which layout to keep.
- A message too long for one MeshCore message shows a dot under its text box for each message it will go out as. Once sent, each dot fades away as its part goes out.
- The timeline's **View** box shows a small screen and the view's number (it said View 1 to View 10).
- On the timeline, **B** enlarges the selected message (it was **Z**), and **Ctrl+S** switches between Chat and the timeline while an enlarged message or the large text box is open (it was **Alt+V**). Both can be changed in Settings → Shortcuts.

## 2026-12-13 · 0.9.7

- In fullscreen, **Escape** closes an open text box or enlarged message without leaving fullscreen; with nothing open it leaves fullscreen as before. This works in Chrome, Edge and other Chromium browsers on `localhost` or `https://`; other browsers still leave fullscreen on any Escape.
- **Timeline views:** keys **1** to **9** and **0** switch between ten timeline views, each with its own hidden tracks, track order and heights, collapsed groups, focused track or group and time scale. Changes are kept in the view as you make them, with nothing to save, and a view you open for the first time starts as a copy of the one you were on. The **View** box on the toolbar switches too, and a view key in Chat opens the timeline on that view. Chat moves to **~** (the key left of 1); the timeline and the e-reader view no longer have keys of their own (one can be set in Settings → Shortcuts).
- Every button now has a keyboard shortcut, and all of them can be changed in Settings → Shortcuts. New ones: **1**, **2** and **3** open Chat, the timeline and the e-reader view, **,** opens Settings and **D** switches light and dark. On the timeline: **Alt+N** new chat, **A** show hidden tracks, **X** back to all tracks, **S** stop, **C** clock detail, **Page Down** scroll later, **Alt+1** single-line tracks, and for the selected message **M** its actions, **Z** enlarge and **O** show in Chat. In Chat: **M** mute, **F** favourite, **G** channel region, **Shift+M** mark all read, **P** find a chat and **End** newest message. A new key you had already given to something else stays with that.
- Each channel can have its own region, so its messages only go to the repeaters that carry that region. Set it from the track's palette button on the timeline, or from the region button beside a channel's name in Chat. A channel can also use the radio's default region, or no region at all. Messages you receive are not affected. This needs companion firmware that supports regions.
- **H** hides the selected track or group on the timeline, and **A** shows or hides the hidden tracks again.
- Settings → Shortcuts groups the actions (Anywhere, Timeline, Selected message or track, Big bubble, Text boxes, Chat) and lists every shortcut under the same headings; choose one to change it.
- On the timeline, **N** opens a new message on the selected track in the floating text box, and **Shift+N** in the large one.
- While a message is enlarged or the large text box is open, **Alt+V** switches between Chat and the timeline without closing it, and your draft stays. **R** there replies to the enlarged message in the big bubble.
- Companions and rooms you write to are now favourites on the radio, so it keeps them when its contact list is full. If the radio drops one anyway, Farscape adds it back as a favourite. Taking a contact off the favourites yourself stops this for that contact, and Settings → Contacts → **Keep my conversations on the radio** turns it off.

## 2026-12-12

- On the timeline, R replies to the selected message (change it in Settings → Shortcuts).
- With channel labels set to Emoji and name, a track taller than one line shows its name under the emoji when there is room.
- Channel emojis are sized to fit inside their track: large emoji sizes no longer push a short track's buttons out of view, and Auto keeps a pixel spare so an emoji's edges aren't cut off.
- A sun and moon button in the header switches the colour scheme between light and dark. Settings → Appearance → Color scheme now lists each scheme once.
- Settings → Messages → Notifications can show a browser notification for direct messages and mentions, or for every new message, while Farscape is open. They need Farscape served over HTTPS (for example behind a reverse proxy with a certificate); on a plain `http://` address the settings are greyed out and say why.

## 2026-12-11

- On Windows and Mac, the installer now lets your phones, tablets and other computers at home open Farscape, as on Linux: it prints the address to use on them. Windows may ask whether to let Farscape through its firewall; allow it on private networks. To keep Farscape to that one computer, set `FARSCAPE_BIND=127.0.0.1:8876` before running the installer. A copy you already have keeps working as before until you run the new installer again.
- Star a contact as a favourite from its chat: the star beside the mute bell, **Add to favourites** in its menu in the chat list (press and hold, or right-click), or the star on a repeater's page. When its contact list is full the radio replaces the oldest contact that isn't a favourite, so favourites stay. Favourites have a star in the chat list. Settings → Contacts still marks them too.
- The notice over the messages that said when the radio dropped contacts is gone. Contacts the radio drops are still listed under Settings → Contacts → **Removed from the radio**, to add back, and in the activity log.
- GitHub now builds every change to main for Linux, Windows and macOS, as the **latest-main** pre-release. With **Pre-releases** on in Settings → Updates, a copy installed with an installer updates to it, so it gets every change without git or building. With Pre-releases off nothing changes: only releases are offered. On Linux, `install-binary.sh main` installs it.

## 2026-12-11 · 0.9.6

- Settings → Updates has a **Pre-releases** switch, off to begin with. Off, Farscape updates only to releases. On, a copy installed with an installer also takes releases marked as pre-releases on GitHub, and a copy installed on Linux from a git clone follows every change to EastMesh main. A git-clone copy is built from source either way. To keep a git-clone copy following main, turn Pre-releases on; with it off, it waits for the next release newer than itself.
- Farscape installed on Linux from a git clone (with `scripts/install.sh`) updates from Settings → Updates again, as it did before: it checks EastMesh main, lists what changed, then fetches, builds, tests and installs it in the clone. Copies installed with the release installers still update from releases. A git-clone copy on 0.9.5 or older updates to this version from Settings → Updates as usual. If yours says it wasn't installed with its installer (an update attempt since the program was renamed can cause this), run `scripts/update.sh` in the clone once.
- Saving a setting on the Radio or Advanced settings pages now tells you whether the radio took it: **Saved.** once the radio confirms, or why it wasn't saved (the radio refused it, didn't answer, or disconnected). Before, it always said "Request queued; waiting for device readback" and never changed. Once saved, the fields show the values read back from the radio.

## 2026-12-10

- Repeaters are listed at the bottom of Chat's side panel. Choosing one opens a panel to log in and look after it: its status, sensors, owner and clock; a five-step Setup for its name, location, passwords, radio and adverts, with buttons to copy your companion's location and radio settings; its neighbours and who has access; and a console to send any repeater command. Only the settings you change are sent, and each is read back to show whether it took. A banner warns while it still has the default admin password, and **Remember it on this Farscape** logs in by itself next time.
- You can block a companion or a channel sender: double-click (or double-tap) one of their messages and choose **Block sender**, hold a DM in Chat's side panel and choose **Block**, or use **Block** in Settings → Contacts. Their messages are hidden and new ones ignored until you unblock them from the **Blocked** list in Settings → Contacts.
- Pressing Scan starts a new Bluetooth scan whenever the last one has stopped. Before, it did nothing for 12 seconds after the previous press, even if that scan had already ended or failed.
- On Linux, Farscape now gets your radio's Bluetooth messages through a channel of its own. Messages the radio sends twice in a row are no longer dropped as duplicates. Another program can't subscribe to the radio while Farscape is connected, so their replies can't get mixed up.
- USB and Wi-Fi (TCP) connections now cope with text the radio prints as it starts up. Before, stray text could swallow the radio's first replies and delay the connection by several seconds.
- A Bluetooth scan now stops after 30 seconds, or as soon as you connect, instead of running until Farscape is closed. It no longer competes with your radio's Bluetooth connection. Radios it found stay in the list.
- If the radio gives an answer Farscape doesn't expect, nothing gets stuck any more. Before, new messages could stop arriving until you reconnected, or a message could stay on "Sending…" or a room on "Logging in…". Now the message shows as failed so you can retry it, and the room login can be tried again.
- The code that talks to your radio (USB, TCP and Bluetooth, and the MeshCore companion protocol) has been rewritten from scratch for Farscape. Nothing should look or work differently; if your radio connects or behaves differently than before, please report it.
- Farscape updates itself from ready-built downloads instead of a git checkout, so Settings → Updates now works for installs made with the Linux, Windows and macOS installers, with no git, Rust or building needed. Updates are new releases. Each update is checked against its SHA-256 and test-run before it replaces the program; the old one is kept as `.previous`, and Farscape restarts itself. Copies from 0.9.5 or older need one last update by hand.
- The program is now called `farscape` (`farscape.exe` on Windows) instead of `meshcore-rust-client`. Installing a new release replaces the old program, and your settings and history are kept.
- Channel emojis on the timeline are no longer cut off at the top on Linux (Firefox and Chrome): each emoji now gets its font's full height in the label, at every emoji size, so the whole picture shows however a font draws it.
- A channel, DM or room whose name has an emoji uses the first one as its track emoji, unless you choose another. The name beside it leaves that emoji out so it isn't shown twice, and **Fill missing emojis** leaves those tracks alone.
- **Fill missing emojis** (Settings → Timeline) works again; it stopped with an error instead of filling anything.
- **E** makes the page fullscreen in Chat too, as on the timeline.
- Settings → Updates keeps showing what the last update brought after a later check finds nothing new, until a newer update replaces it.

## 2026-12-09

- Typing @ in a message box lists people to mention; choosing one writes @[name], as Reply does.
- Chat's message box now grows until it fills the conversation, then makes its text smaller to fit before it scrolls.
- Farscape now keeps a record of every contact your radio has had. Contacts the radio drops to make room for new ones (or that you remove) are listed in Settings → Contacts under **Removed from the radio**, where **Add back** returns them with their name and type, even ones you never messaged.
- A notice says when the radio drops contacts by itself, with a button to review them.
- If the radio's contact list arrives incomplete, Farscape keeps the contacts it had and reads the list again, instead of losing the missing ones.
- A room the radio no longer has stays a room on the timeline, keeping its track settings, instead of turning into a direct message track.
- Settings → Connection has an **Activity log** showing what Farscape and the radio have done recently.
- Pinching the timeline up and down resizes every track together, not just the one under your fingers.
- Holding a message in Chat works as on the timeline on phones too: the phone's own long-press menu no longer opens the actions instead of enlarging the message. A right-click in Chat now shows the browser's menu, as on the timeline.
- Chat's go-to-newest button is a round 44-pixel button everywhere; on phones it was stretched into an oval.
- The large compose and reply bubble grows to fill the screen on phones as well (it stopped well short before), and once full its text gets smaller to fit instead of scrolling.
- The timeline opens on the last 30 minutes, instead of jumping back to the selected track's last message, however long ago that was.
- Contacts shared as `<public key:type:name>` can be added: paste one into the add contact box, or tap one in a message to review and add it. Repeaters and sensors can now be added too, from these, from contact links and cards, or by public key.
- Plainer wording across the app: settings help, button hints, error messages and the connection, profile, shortcut and update pages no longer talk about servers, services, bytes, JSON or HTTP. The Advanced page keeps the radio's own setting names.
- Settings → Messages → **Show the message box in Chat** can hide Chat's message box, to only read there. Reply then opens the large reply bubble.
- A DM or room track that shows its emoji no longer has the envelope or house icon before it.
- Chat has a button to go to the newest message: it appears over the bottom of the conversation once you scroll up, with the number of unread messages below.
- The message actions bubble (Copy, Reply, Favourite) has a new last button that shows the message in the other view: **Show in Chat** on the timeline opens its chat scrolled to it, and **Show on the timeline** in Chat opens the timeline at the message.
- The header clock can be shown on phones turned sideways without showing it when they are upright: Settings → Clocks has a switch for each. If you had it on for phones, both start on.
- On phones, the button that opens the list of chats says **Chats** instead of Conversations.
- Messages in Chat answer the same gestures as on the timeline: holding one enlarges it, and a double-click or double-tap brings up Copy, Reply and Favourite. **Swap click and hold with double click on messages** in Settings → Messages swaps them in Chat too.
- Chat's messages sit in the middle of the column. Settings → Messages → **Centre messages in the chat column** turns this off, to put yours on the right and everyone else's on the left as before. It is saved in profiles.
- Tracks can be dragged into and out of groups on the timeline: drag a track's handle among a group's tracks (or onto the lower half of its bar, which is outlined) to add it, or beside an ungrouped track to take it out.
- Holding a message in Chat (or right-clicking it) brings up Copy, Reply and Favourite, as on the timeline. Reply starts the message box with the sender's mention.
- **W** hides or shows the timeline's toolbar, and **Q** the header (in Chat too). Both can be changed in Settings → Shortcuts.
- A group hidden on the timeline no longer shows in Chat's Groups list.
- The header can be hidden in Chat too. While it is hidden, the button to bring it back sits beside the chat's mute bell. Chat and the timeline each remember whether their header is hidden.
- Chat's message box grows as you type, so long messages wrap instead of scrolling sideways, up to two-fifths of the window; then it scrolls. Enter still sends, and Shift+Enter starts a new line.
- In Chat, a sender's name shows the emoji you chose for their DM track on the timeline.
- Holding a chat in Chat's list (or the phone Conversations view), or right-clicking it, offers to delete its message history or remove the contact, channel or room from the radio. Each asks first.
- Chat no longer lists repeaters and sensors, which can't be chatted with. They are still in Settings → Contacts.
- Links in timeline bubbles work with a tap, without enlarging the message first: web links open in a new tab, MeshCore invitations open the invitation, and `#channel` names open the channel. Tapping elsewhere on the bubble works as before.
- A `#name` in a message is now a link: it opens that channel's chat if the radio has it, otherwise Settings → Advanced → Channels with the name filled in a free slot, ready to **Add channel**.
- Long lines with no spaces (such as long links or keys) now wrap inside their bubble on iPhones and iPads with iOS 15.0 to 15.3, where they ran off the side.
- The note under Chat's message box saying messages over a number of bytes are sent in parts is gone.
- Chat shows the emoji you chose for each conversation's track on the timeline: as its picture in the chat list (and the phone Conversations view) and before its name at the top of the chat, as groups already did.
- The chat list's Companions section (and its filter) is now called **DMs**.
- Settings → Messages → **Chat text size** makes Chat's messages and message box smaller or larger (85% to 200%). It is remembered and saved in profiles.
- Chat's message box can be moved up the column: drag the grip above it (or focus it and use the arrow keys), and the space below it is left empty. Where you leave it is remembered (as a share of the column, so it suits other screens) and saved in profiles; double-click or double-tap the grip to put it back at the bottom.
- Fixed an empty strip at the bottom of Chat on phones.
- Swiping an enlarged message sideways brings the next (or previous) message in behind it as you drag, growing and fading in as far as you have dragged; let go and it settles into place as the old one flies off, or slides back out if you didn't swipe far enough.
- Chat no longer redraws the whole conversation, and resets where it is scrolled, every time anything on the radio changes. The open chat is left alone unless its own messages change, and new ones are added at the end: you follow them if you are at the bottom and stay put if you have scrolled up. The side panel and the phone Conversations view wait until you stop scrolling them before updating.
- Chat has a **Mark all as read** button (✓✓) beside the search box in the side panel and the phone Conversations view. It clears every unread count at once, muted chats included, and is greyed out when nothing is unread.
- On phones, the Conversations button opens a full-screen list that matches the side panel on computers: chats and devices sorted into Recent, Groups, Channels, Companions, Rooms, and Repeaters and sensors, with a search box and a filter button to choose which sections show and how they are sorted.
- Chats can be muted with the bell beside the chat's name. A muted chat shows no unread count in the side panel (or the Conversations view on phones) or its group, is marked with a struck-through bell, and does not make the sides of the window glow. Mutes are remembered and saved in profiles.
- Every big bubble (an enlarged message, and the large reply and compose boxes) has a drop shadow. On touch screens they follow your finger when dragged: let go after a short drag and the bubble springs back; drag or flick it further and it flies off the screen, stepping to the next or previous message, closing the enlarged message, or putting the reply or compose box away with your draft kept.
- Chat on computers and tablets shows the conversation in a fixed-width column with the side panel beside it, both centred in the window.
- New messages are easier to notice in Chat: one arriving in the open chat fades in with a short glow in the conversation's colour, and the empty space either side of the centred chat glows in the colour of the conversation the message came from. Turn either off in Settings → Messages.
- Channels, conversations and groups have stronger default colours, drawn at random from twelve (red, blue, yellow, green, orange, purple, cyan, magenta, lime, indigo, teal and pink) instead of cycling through three. Each keeps its colour on every visit and in every browser, and no colour repeats until all twelve are in use. Colours you chose yourself are kept, and choosing one never changes another track's colour.
- Chat shows your groups. The side panel has a Groups section, each group with its emoji and colour and the chats in it, and the Conversations picker on phones lists them after Recent.
- The chat side panel lists Companions and Rooms separately, with Repeaters and sensors in a section of their own. A filter button beside the search box chooses which sections show and sorts them by newest message, name or last heard; your choice is remembered and saved in profiles.
- Chat can use the timeline's colours: Settings → Messages → Use timeline bubble colours in Chat, and Colour the chat background with the track colour. Both follow Vivid timeline colours, which fills the bubbles and background with the full colour as on the timeline.
- Each Settings section now has an icon beside its name: a link for Connection, an antenna for Radio, a chip for Device, people for Contacts, sliders for Advanced, a palette for Appearance, a speech bubble for Messages, tracks for Timeline, a clock for Clocks, a folder for Groups, a keyboard for Shortcuts, a card for Profile and a download arrow for Updates. They follow the theme's line style and colours.
- The chat side panel now shows on tablets too, in portrait and landscape: any screen at least 700 pixels wide and 501 tall. On touch screens its rows, headings and search box are at least 44 pixels tall so they are easy to tap. Phones keep the Conversations button.
- Chat on a computer now has a panel down the left side with your recent chats (newest first, with the last message and any unread count), every channel, and every device on the radio: companions, room servers, repeaters and sensors, with how far away they are and when they were last heard. Click a chat, channel, companion or room to open it; click a repeater or sensor to see it in Settings → Contacts. Search at the top filters all three lists, and each list can be folded away. Phones and small windows keep the Conversations button.
- Settings is tidier. On wider screens its sections run down the side in three groups: Companion (Connection, Radio, Device, Contacts, Advanced), This browser and Farscape (Updates); phones keep the tabs across the top. The long Display page is split into Appearance (theme, outlines, colours), Messages (display, writing and replying, enlarged messages, tooltips), Timeline (tracks, track labels, time ruler) and Clocks (time format, playback clock, header clock), with each group of options in its own card, two columns side by side where there is room. Profile has a page of its own. Every option works as before and keeps its setting.
- You can write and reply in the large bubble only: Settings → Display → Write and reply in the large bubble only. Writing on a track and Reply then open the large bubble instead of the small one beside the message.
- Each newer feature can be turned on and off in Settings → Display: Keep sender colours distinct, Use Farscape's colour picker, Fade button hints after 5 seconds, Zoom in when skipping to a message (the old way), Show AM and PM at half size on the playback clock, Show seconds on the header clock and Show the header clock on phones. Profiles keep them.
- Previous message, Next message and search results no longer change the time scale. They zoomed the timeline in to 90 seconds every time; now they centre the message at the scale you chose. Only the zoom slider, the mouse wheel, pinching and the zoom shortcuts change it.
- Tooltips on buttons and controls fade out after five seconds, and stay away while the mouse rests; move off and rest again to see one again.
- The time ruler can show day and night: Settings → Display → Show day and night on the time ruler. It turns light by day and dark by night, dusky at dawn and dusk, with a sun at midday and a moon at midnight, and its times stay readable over it.
- The ruler's buttons and the playback clock no longer overlap on small phones. With the toolbar collapsed and the clock on the ruler, the clock could cover the buttons on phones 375 pixels wide or narrower, and push the live button off the screen with the header collapsed too. The zoom slider and buttons take a little less room there.
- The time range (10m, 24h) now sits under the zoom slider, without making the ruler taller, which leaves the slider more width.
- The clock in the header shows hours and minutes, without seconds, and is hidden on phones, where the playback clock already shows the time.
- AM and PM on the playback clock are drawn at half height, like the milliseconds, in every clock face: in segments on the seven-segment clock and in LEDs on the LED clock, instead of full-size plain text that didn't match.
- Colour settings open a picker of the page's own in every browser, straight away: a colour square, a hue bar, a hex box, preset swatches and your recent colours. Safari had started showing a box of swatches first. System picker… still opens the browser's own picker.
- You can choose the colour of your own message bubbles: Settings → Display → Your bubble colour. Automatic gives them one the way everyone else's is picked.
- Different senders no longer share look-alike bubble colours. Names that differed by a letter or a number (Node1, Node2) got almost the same colour, and only the hue varied. Colours now also vary in tone, a new sender gets a colour that looks different from the senders already shown, and each keeps the colour it was given.
- Browsers that can show the timeline are no longer sent to the lite chat page. The check that picks out old browsers counted any error as "too old", including a security policy (from a proxy, an extension or a managed device) that blocks running code from text, so some current browsers were sent away. Now only a browser that genuinely can't read the page's scripts goes to /lite, and the lite chat list has a Full page with timeline link back.

## 2026-12-08

- The lite chat page now really refreshes on its own. An open conversation never reloaded when new messages arrived, and its "New messages" and Refresh links did nothing, because they pointed at the address the page was already on. It now shows new messages and delivery changes within a few seconds, waits while you are typing or scrolled up reading earlier messages, and the conversation list refreshes once a minute even without script.
- Older iPhones, iPads and Macs (iOS 9 to 14 and browsers of that age) can chat again: the main page needs a newer browser, so it now sends them to a lite chat page at /lite instead of showing a blank page. It lists the conversations and opens one as a chat with bubbles, delivery status and a box to send from, and shows new messages as they arrive without disturbing what you are typing. It has no timeline, settings or contacts.
- A companion, repeater, room or sensor the radio adds from its advert now appears in the contact list straight away. The radio reports a newly added node the same way as one it heard but didn't save, so every new node was listed under Heard, not added, and only moved to the contacts after a reconnect. The service now asks the radio whether it saved the node.
- The page no longer gets stuck loading, which showed as a blank page on older iPads, iPhones and Macs. When a browser opened several connections to the service at once, as it does while loading the page, the service answered only some of them until another connection closed, so a script, font or picture could wait indefinitely. Older Safari opens a new connection for each file it loads in parallel and hit this most often; every connection is now answered straight away.

## 2026-12-07

- On a touch screen, a vertical two-finger pinch on a track changes its height: spread the fingers apart to make it taller, or pinch them together to make it shorter. It grows a line at a time as the gap between the fingers widens, and is kept when you lift them. A closed group's bar works the same way. A sideways pinch still zooms the time scale. The way the fingers first move decides which a pinch does.
- A selected channel, DM or room track is now outlined in its colour, as a selected group is, in every colour scheme, instead of having its lane shaded. With vivid tracks on, the outline takes the track's text colour so it shows against the coloured lane. The track's name stays highlighted as before.
- The timeline redraws much faster. Tracks and their messages are kept between redraws rather than built again, so new messages arriving, hiding a track or changing a favourite no longer restyle every bubble, and zooming no longer restyles the whole timeline to move the grid lines. On a busy day view a redraw takes about a seventh of the time and a zoom step under half.
- The service answers the page's regular update checks about four times faster, as it keeps each conversation's messages ready to send until they change.
- Settings → Advanced no longer clears the output of Read diagnostics, or a private key just exported, when the radio's readings change (the battery is read every minute). An exported key that arrived while the page was being redrawn could also go missing; it now always appears.
- The service no longer stops if the radio reports a contact's route as longer than the route it stores, which could happen while matching relays heard repeating your direct messages.
- The time ruler, the playhead clock and the chat view draw times much faster, so playback, panning and Live edge use less processor time, and a long chat opens faster.
- A selected group now works like a selected track for previous and next message (J and L, the arrow keys and the toolbar buttons) whenever its bar shows its tracks' messages: collapsed with "Show messages in collapsed group bars" on, or focused. They step through the messages of all the group's tracks in time order, and the group stays selected. K plays every visible track, as before.
- With the compact track column on, a group's bar now fills its whole row. A narrow column made the group's buttons wrap onto extra lines, which made the row taller than the bar and left an empty strip under it. The group's header is now cut off at the bar's height, as a track's is.
- Group bars now behave like tracks. Tapping a group's bar, or the empty part of its header, selects the group (it gets an outline in its colour) instead of moving the cue, so a tap no longer redraws the timeline. A double tap focuses it after the same short wait a track uses, and a triple tap at once. The group's name still collapses and expands it.
- The track-height shortcuts now use the + and - keys: Alt+= / Alt+- for every track, and Alt++ / Alt+_ (Alt+Shift with the same keys) for the selected track or group. On a Mac, Option with these keys works too. Plain + and - still zoom.
- Double-clicking or double-tapping empty space in a track or group bar now works on slower devices. The first click moves the cue and redraws the timeline, and on a slow phone or tablet that redraw could delay the second click past the double-click window, so the group bar (for example a collapsed group showing its messages) didn't fill the timeline. Clicks are now timed from when they happened, not from when they were handled.
- Keyboard shortcuts change track heights a line at a time: Shift+Down / Shift+Up for every track (tracks and groups with their own height keep the difference), and Alt+Shift+Down / Alt+Shift+Up for the selected track. They can be changed in Settings → Shortcuts.
- The /eink page is now its own page, separate from /kindle, and can reply: every message has a Reply button that opens a simple form, with the message quoted and @[name] filled in for channels and rooms. If a reply can't be sent, the form says why and keeps the text. A Back to timeline link returns to the main page's timeline.
- The page opens on the timeline the first time, and after that on whichever of Chat and Timeline was used last, so a refresh keeps you where you were.
- The e-reader page has a copy at /eink, which the e-reader button now opens; /kindle still works for existing bookmarks.
- Settings → Connection shows what the service is connected to: the companion's name, how it is reached (USB port, TCP address or Bluetooth device), its public key, hardware, firmware, radio settings and battery, and how long it has been connected. When it is not connected the page says which companion it last used, why the link closed and whether it is reconnecting by itself; when the service itself stops answering, it says that. The connect form opens on the companion in use, and the saved companion can be reconnected after Disconnect even when a scan no longer lists it.
- Double-clicking or double-tapping a group bar fills the timeline with that group, showing every message from its tracks in one bar, as a focused channel does. Doing it again, tapping the group's name or Show all tracks brings the other tracks back.
- Settings → Contacts can change many contacts at once: tick them (or select every contact the filters show) to favourite, unfavourite, reset routes, delete their messages or remove them; heard nodes can be added or dismissed in bulk too. A Favourites filter joins the type filter.
- Removing a channel, room or contact offers to delete its message history as well. History kept from removed conversations is listed, under its name, in Settings → Contacts to delete later, and a track's settings can delete its messages. Deleted messages are removed from the history file on disk, not just hidden.
- Sending a long message empties the message box straight away and shows which part is going out (Sending part 2 of 3…), instead of leaving the text in the box for the several seconds the parts take; anything not sent comes back.
- Settings → Contacts manages the radio's contacts: every type is listed with its route and when it was last heard, with favourites, route reset, removal and a shortcut to the conversation's timeline track.
- Nodes the radio hears advertising but does not save (because of its auto-add settings, hop limit or a full list) are listed under Heard, not added, and can be added with the route they were heard on. Before, they were only noted by the service and never shown.
- Reloading contacts from the radio now also drops contacts the radio no longer has.
- Replying in the big bubble no longer quotes the message being replied to above the text box.
- Settings → Updates lists what changed between your version and the newest one, from this changelog.
- Compose boxes are green while there is room and turn red as the text nears the next split point of a long message; once a new part begins they are green again.
- Profiles can be saved to the server under a name, then loaded or deleted from any browser using it. Export and Import still make backup files.
- Settings → Show tooltips turns off message previews and button hints.
- Message previews take the colours, edges and text margin of the message they show; button hints take the colour scheme's accent.
- Tooltips are slightly smaller and disappear as soon as the mouse moves; resting again brings them back.
- Long messages split into parts are sent five seconds apart.
- Enlarging, or replying to, a message shown in a collapsed group bar keeps its colours.
- One setting, Swap click and hold with double click on messages, replaces the separate single-click and double-click settings, which are always on now.
- Export profile saves every setting (theme, display, clock, gestures, shortcuts, track layout, groups, emojis and sounds, custom sound files included), Import profile loads one, and Reset all settings returns everything to its default.
- An option makes a click on an empty part of a track write a message there, and a double click open the large message bubble.
- Collapsed group bars work the timeline like channel lanes: drag, wheel, pinch and taps.
- Failed outgoing messages can be retried from their actions.
- Messages longer than one packet are split between words and sent in parts instead of being refused.
- Reply mode drops its buttons and hint line, and tooltips are larger.

## 2026-12-06

- Track groups: draw the live edge, cue point and playhead over group bars; an open group's bar shrinks to a single line; bars have no edge lines; groups follow the height slider and can take bar styles and track-style controls.
- Moving the timeline in live mode moves the live now point with it.
- Double-click (or double-tap) a track's or a group's emoji to open its settings, timed by the page so touch and older browsers work.
- Channels, DMs and rooms can be removed from the radio in track settings, after a confirmation box.
- Timeline bubbles stay in place as earlier ones scroll off.
- Transport controls in tape-deck order: play, rewind, fast-forward, stop and skip to the end, with the playback clock to either side. Playback starts at 1x, speed labels are plain and the speed sits on the right.
- Reverse playback at speeds up to 128x.
- Hold the playhead clock to jump to a time.
- An enlarged message view: a large, swipeable bubble with optional arrow buttons and a big reply mode. It replaces the message reader; hold a message to enlarge it and double-click for its actions.
- Pinch to zoom the timeline's time scale.
- An E-reader (Kindle) view beside Chat and Timeline, updating as messages arrive.
- Sending is protected against a double Enter or tap sending a message twice.
- The service recovers from saves and key files left half-written by a power cut, keeps message history readable after a cut-short write, and no longer freezes for everyone when one browser stalls.
- MeshCore invites written in brackets or before punctuation become links.
- Overlong pastes into the composer are cut without freezing the page.
- Compatibility with iOS and iPadOS 15: missing browser features are detected and filled in, colour mixes stay right after theme changes.
- Emoji family autofill gives every track without an emoji one from a chosen family, rooms and DMs included; auto emoji sizing works in older browsers.
- Vivid selection shading and a movable cue point.
- Group headers have hide and colour buttons, and the ruler has a live-edge button.
- Export and import of the track layout, track-name emojis included.
- Collapsed group bars can show their tracks' messages, and be resized.
- The minimised channel name column is narrower, and the ruler zoom cell tighter.
- Lines between channel tracks hide with the grid lines.
- State polls and static files are revalidated instead of sent again, so the page uses less data.

## 2026-12-05

- Built-in Ping, Two-tone and Bell notification sounds; sounds fall back to an audio element when Web Audio stalls, and the saved sound is shown.
- Track groups have a colour picker.
- An Auto channel emoji size fills the track height, beside a channel emoji size option.
- A setting hides the timeline grid lines.
- The state poll retries when a request stalls.
- Live and Follow keep running when the timescale changes, playback keeps running when tracks are hidden or shown, and previous/next message jumps stay in the selected track.
- Collapsible track groups on the timeline.
- When the tracks don't fill the timeline, or the header is hidden, a small Farscape wordmark floats under the bubbles.
- An option shows the playhead clock, centred, on the ruler when the toolbar is collapsed.
- Floating message boxes close on a click elsewhere or a scroll.
- Advanced settings lays channel slots out in tidy rows, and removing a channel from the radio shows its progress.
- Message action icons are inked to stay readable on the colour behind them.
- Reply uses the normal message box.
- Builds of the Farscape service for Windows and macOS.

## 2026-12-05 · 0.9-beta

- Fullscreen: E toggles it and Escape leaves it.
- The Timeline header icon is a director's clapperboard.
- Message input is limited to the sizes MeshCore firmware accepts.
- A colour pass keeps text readable on every scheme and track colour.
- Messages without an author name drop the empty sender chip.
- The reply box takes the colour the message will have once sent, grows as you type, and the browser's long-press menu no longer opens on the timeline.
- Outgoing messages are marked only when they fail, and contacts can be added by public key.
- Pending sends are kept separately, so none are lost.
- Bug fixes for stuck states, the Host check, the favourite label and settings rebuilds.
- The message actions bubble is the same on mobile as on desktop, without a close button or padding, and the reply box likewise.
- The Updates page no longer shows the trusted-LAN notice.
- The minimised channel name column keeps room for about eight letters.
- Track heights stay fixed: bubbles stack while there is room and overlap when there is not; bubbles size to their text.
- Replying from the message actions bubble prefills @[User].
- Header controls sit to the right of the logo.
- Vivid channel names are darker and sender shading is stronger.
- An LED clock face (a 5x7 matrix of round LED lenses), a playback clock colour setting, and toolbar controls of one height.
- The connection indicator stays a circle in short landscape layouts.
- A smaller header logo, no doubled scrollbar on desktop, and timeline bubbles sized to their content without a track height cap.
- Per-conversation colours and notification sounds, with custom colours for DM and room tracks.
- A searchable conversation picker in Chat.
- Customisable channel labels and playback clock.
- Better theme contrast and appearance fallbacks.
- Timeline tracks are kept while scrolling, so scrolling is smoother.
- MeshCore links and timeline display refinements; the expanded mobile ruler lines up.

## 2026-12-04 · 0.3.4

- First Farscape release.
- Timeline gestures and message display improvements.
- A channel's colour applies and saves as soon as it is picked, and the message action popup and its reply box take the channel's colour.
- Updates work from a checkout ahead of the installed revision.
- Connection shown as a status dot, and icon-only message actions.
- The track height slider and vivid track divider are back, and the ruler controls line up.
- The mobile header fits on a single row, with an adjusted logo and controls.
- Ruler controls stay clear, and fullscreen stays reachable.
- Notes on moving from the earlier timeline repository.
