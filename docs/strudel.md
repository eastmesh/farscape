# Play Strudel patterns in Farscape

Use this guide with Farscape 0.13.0 or later in the main web client. Start with your volume low. If you hear an unwanted loop, open **Settings → Sounds** and clear **Play sounds**. That stops the players in this tab. Check other open tabs if you still hear music.

## Mixer in v0.14.0 and later

1. Open Mixer from the header and select a track or the backing loop. Enable message sounds and raise the master and strip levels. Use **Try sound** to check the selected voice.
2. Paste trusted code. **Preview 3s** plays the first three seconds of the code at once and leaves the current sound in place. **Load code** starts it, replacing what was playing, and sets the track's Sound to **Strudel code…**. If your browser shows a button in the player, press it. Stop that player from its inspector or use **Stop audio** to silence everything.
3. Farscape stores drafts, named presets and Mixer settings on its host for the selected radio, so every browser that opens it has them. Save a named preset before experimenting. Export JSON for a backup or copy the source for strudel.cc. Import and reload leave code inactive. Review the source before loading it.
4. Leave timing on Immediate for notifications. For rhythmic triggers choose a sixteenth, eighth, quarter or bar at 40–240 BPM. The grid controls trigger timing. Free-running Strudel loops keep their own tempo. **Sender changes the Strudel note**, **Message length sets note length** and **Sender notes** leave the source unchanged. Length stretches each note with its decay and release. A sender's chosen note moves the program by its distance from C4.
5. Enable replay notes and choose whether live arrivals should sound during replay. Stopping replay can cut short an overlapping live note on the same Strudel track. For a downloadable recording, use Day Mix, where any conversation or the backing can also be Strudel code.


## Built-in presets on the local Strudel build

In Mixer, save any draft you want to keep before choosing **Open preset…**. Each built-in option replaces the draft and turns off online sample maps. **Preview 3s** lets you audition it. The first preview takes a moment to prepare. Edit the code and save a named copy to keep a variation. The track palette and Settings backing editor also offer **Try a local preset…**.

All presets are in C minor, like Farscape's message notes, so they can play together. They use only synthesized sounds.

| For | Presets |
| --- | --- |
| Channels | Dewdrop, Copper wire, Wooden steps, Harbour bell, Pixel hop, Sub post, Glass ladder, Tape organ |
| Direct messages | Twin sparks, Soft beacon, Knock knock, Paper plane, Whisper |
| Rooms | Campfire, Long hall, Roundtable |
| Alerts | Sonar, Watchtower, Radio static, Lone drum |
| Calm backing | Night ferry, Low tide, Northern lights, Solar wind, Music box |
| Groove backing | Relay lights, Switchyard, Late desk, Dub mast, Kalimba walk, Three on eight |
| Driving backing | Night express, Packet storm, Arcade relay, Broken antenna |

The groups are suggestions. Any track preset works on any conversation. To start from Farscape's own backing track, shape it in Mixer and choose **Open as Strudel code**.

Farscape supplies the [pinned runtime and license](../web/vendor/strudel/README.md). Releases through v0.14.0 still load the player online.

## Choose what starts the sound

| What you want | Where to go | What ends it |
| --- | --- | --- |
| One built-in note per arrival | Settings → Sounds → Musical notes | Each note ends on its own |
| A programmable instrument for one conversation | Track palette → Strudel track instrument | Each trigger schedules one cycle, then waits |
| A continuous pattern you start yourself | Settings → Sounds → Strudel backing loop | Stop in that editor |
| A preset that builds with traffic | Choose an ambient preset and enable Loop ambient backing after messages | A minute of quiet, or Stop music |

Strudel and the bundled Walzer accompaniment can play together. Leave the ambient option off while trying Strudel so you can hear one part at a time.

## Try a track first

1. In **Settings → Sounds**, enable **Play sounds** and **Play a sound when a message arrives**. Set Volume above zero.
2. On the timeline, open the palette for one conversation and set **Sound mode** to **Strudel code…**. In Mixer the same choice is **Sound**. Until its code is started, the conversation plays the default sound.
3. **Strudel track instrument** opens. Paste the following single-note test. It uses a synthesizer, so leave the sample maps unchecked.

```js
note("60").s("sine").gain(0.1).release(0.05)
```

4. Click **Load code**. If your browser shows **Enable track and preview**, press it. Expect one short sound and an **Enabled** status. Save the palette.
5. Wait for a new incoming message on that track. The first arrival plays the same cycle as the preview. Each later arrival advances one cycle. A pattern that repeats every cycle will sound identical each time. Use a multi-cycle pattern for variation.

For historical messages, enable **Play musical notes during timeline playback** in Sounds and play across an incoming message. Replay uses the track instrument with cycle positions derived from the replay cues. Muted or hidden tracks normally stay quiet. A message sent by you does not trigger a note.

## Try a backing loop

In Mixer, set the backing track's **Style** to **Strudel code…**, choose a preset or paste code, and press **Load code**. **Play backing track** and the timeline's **♫** button then start and stop it.

You can also use Settings. Open **Settings → Sounds → Strudel backing loop**. Paste trusted code and click **Load code**, then **Play loop** if that button appears. The same test above now repeats even without traffic. Click **Stop** after a few seconds. The timeline transport controls recorded messages and does not stop this loop.

Each editor has its own player. They do not share a beat clock. To change a running program, edit the text and load it again. Loading replaces the current player. Use **Stop all Strudel** in Sounds to remove all Strudel players in this tab. **Stop music** also pauses automatic musical alerts. **Resume music** allows alerts again, but you must load the Strudel programs again.

## Give each part of a song its own channel

In Mixer, open **Split a Strudel song across tracks** and paste a whole song. Farscape lists its parts:

- Named patterns: `sub: note("<36 34>").s("sine")`, and `$:` patterns
- Variables: `const sub = note("<36 34>").s("sine")`
- The layers of a single `stack(…)`

A comment just above a part without a name becomes its name. Press **Preview** to hear a part, choose a track for each and press **Assign parts**. With `sub` on Public, each message on Public plays the next cycle of the sub-bass. Name the parts you want to keep, since a part without a name loses its track when its comment or first sound changes. Parts written with `.p("name")` or `.d1` are not recognised. Several parts can share a track, and any part can go to the backing loop instead. Some browsers show a button for each track, which you press once to start it.

Each track receives the whole song with the other parts muted, so tempo, samples and helper code still apply. You can edit that code like any other draft. Up to nine players can run at once, and as with any Strudel instrument it waits after a reload: press **Start Strudel channels** in Mixer. Press **Play backing track** to restart a backing loop.

## Move code between Farscape and strudel.cc

Copy plain JavaScript between the editor and [strudel.cc](https://strudel.cc/). Save a copy in a text file before reloading. Editing a draft does not change playback until you load it. The Settings and palette editors save drafts on the Farscape host too. Code and active players are excluded from profiles and layout sync.

The player uses [@strudel/web 1.4.0](https://www.npmjs.com/package/@strudel/web/v/1.4.0). A backing loop uses the Strudel scheduler. A track queries up to 32 event starts from one cycle per trigger, with at most eight triggers per delivery batch. Cycles slower than two seconds are compressed. Releases and effects can last longer, and separate arrivals can overlap. A trigger carries no sender, message text or radio identifier.

For sampled sounds, check **Load the full Strudel sample library (online)** before loading the code. It has the same sounds as strudel.cc, plus the whole Dirt-Samples folder:

- Drums: `s("bd hh sd")`, and drum machines by full or short name, such as `.bank("RolandTR909")` or `.bank("tr909")`
- Instruments: `piano`, orchestral and percussion sounds (VCSL), `mridangam_*` and 125 General MIDI instruments (`gm_*`)
- Wavetables: `wt_digital` and `wt_vgame`. These need HTTPS or localhost.

Loading the library fetches only lists of sounds. Each sound downloads when a pattern first uses it. The player downloads what the first 16 cycles need before it starts, waiting up to 20 seconds. A sound first needed later, or at a pitch that uses another recording, can miss its first note.

The website may offer newer functions, visual tools and MIDI devices unavailable here. Remote sample hosts outside the player's allowed origins may be blocked.

## If you hear nothing

- **No playback button** — Refresh the page and check that the local Farscape host is reachable. Retry without the sample library. See the [network requirements](../INSTALL.md#optional-strudel-audio).
- **Preview works but arrivals are silent** — Check the saved sound mode, the track's mute and visibility, and whether music is paused. Test with a new incoming message.
- **A pattern works online but fails here** — Try the single-note test, then add your functions and samples one at a time. Check the error beside the editor.
- **A sound was not found or could not be downloaded** — Check the sample library option and your connection, then load the code again.
- **A message about HTTPS** — `shape`, `crush`, `distort`, `supersaw`, wavetables and similar effects need an AudioWorklet, which browsers allow only over HTTPS or on localhost. Remove the effect or set up HTTPS.
- **No internet** — Choose a built-in Strudel preset or use synthesized voices without the online sample library. The radio does not require the Strudel service.

Only run code you trust. The browser isolates the player from Farscape's page, but a program can use processor time, produce loud sounds and make network requests. Review code before running it.
