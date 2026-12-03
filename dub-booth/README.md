# DUB BOOTH

DUB BOOTH is a small browser game where you voice short cartoon scenes. Each reel is an animated scene,
about half a minute long, with its characters' voices removed. You record their lines one by one, on cue, in a
cosy late-night studio. Then you watch the premiere: the whole scene plays back with your takes mixed
in, and the characters' mouths move to your voice. Every take gets a sync score, and every premiere
gets a grade from S to D. Your best grade for each reel is saved in the browser.

All scenes, art, music and sfx are original and procedurally generated.

## The reels

| Reel | Genre | Difficulty | Length | Cast |
| --- | --- | --- | --- | --- |
| Marigold Lane | Soap Opera | 1 | 0:25 | Vera, Desmond |
| Orbit of Regret | Sci-Fi | 1 | 0:31 | Capt. Nova, UNIT-7 |
| Hedgerow Diaries | Nature Doc | 2 | 0:30 | Narrator, Fox |
| Rain on Fifth Street | Noir | 2 | 0:29 | Twitch, Det. Slate |
| The Toll of Grumblebridge | Fantasy | 2 | 0:30 | Grumble, Sir Pip |
| Soufflé or Die | Cooking Show | 3 | 0:27 | Chef Blaze, Tess |
| The Sock-O-Matic 3000 | Infomercial | 3 | 0:27 | Chaz, Doreen |

## How to play

1. **Enter the booth.** Allow the microphone, or pick Babble mode if you have no mic or would rather not use it.
2. **Pick a reel** from the reel shelf.
3. **Rehearse** (optional). The scene plays with a babbling guide voice, and karaoke subtitles show the timing.
4. **Record** a line. The monitor counts down 3, 2, 1, GO, and the line's cue block slides under the playhead
   on the tape. Speak while the playhead is inside the cream cue block. Start on time, keep going for the
   whole block and stop when it ends.
5. Your take is scored at once and gets a stamp: PERFECT SYNC, GREAT TAKE, GOOD, A BIT OFF, OUT OF SYNC, or DEAD AIR
   if nothing was heard.
   You can **Listen** to it, **Retake** it, or move on to the **Next line**.
6. When every line is in the can, hit **Premiere** (on the last line, the Next line button turns into it too). The curtains open, your dub plays lip-synced,
   and the results card shows your grade. You can watch it again, retake weak lines, or save the
   premiere as a video file (in browsers that support recording a canvas).

### Mic mode

Your real voice is recorded. Headphones are strongly recommended, so the music and effects do not leak into
the mic. The game measures the room's noise floor during the mic check, so a quiet room works best.
If your takes sound late or early in playback, adjust **Mic sync offset** in Settings (the gear button); takes you
already recorded are re-scored with the new offset.

### Babble mode

No mic needed. During a take, hold **Space** (or press and hold the big **HOLD TO TALK** button on touch
screens) and the character babbles in their own voice for as long as you hold it. Press when the cue block
starts and let go when it ends. You can switch modes at any time with the MIC / BABBLE chip in the header.

### Scoring

Each take is split into 20 ms frames, and the game decides which frames hold your voice. The score
(0 to 100) combines:

- **Coverage:** how much of the cue window you filled.
- **Onset:** how close your first sound was to the cue start.
- **Release:** how close your last sound was to the cue end.
- **Spill:** a penalty for talking well outside the window.

The stamp thresholds are 90 (PERFECT SYNC), 75 (GREAT TAKE), 55 (GOOD) and 35 (A BIT OFF). The premiere grade is based on the average:
S is 90 or more, A is 78, B is 62, C is 45, and anything lower is D.

## Controls

| Where | Key | Action |
| --- | --- | --- |
| Title | Enter | Enter the booth |
| Reel shelf | Arrow keys, Enter | Move between reels (and the Your Clip / Famous scenes cards), open one |
| Reel shelf, mic check | Esc | Back |
| Booth | Enter | Record the selected line. If it already has a take, go to the next line, or to the premiere when all are done (a silent "dead air" take is recorded again instead) |
| Booth | R | Record (and retake) |
| Booth | P | Rehearse: play the scene with guide voices |
| Booth | L | Listen to your take |
| Booth | N | Next line (on the last line, once every take is in: the premiere) |
| Booth | Up / Down | Select a line |
| Booth | Space (hold) | Talk, in Babble mode |
| Booth | Esc | Cancel a take, stop playback, or go back to the reel shelf |
| Clip setup | Space | Play / pause the clip (right after a clip loads, the preview has the keyboard focus, so Space, M and Enter work at once) |
| Clip setup | M (hold) | Mark a line: press when someone starts talking, let go when they stop |
| Clip setup | Backspace | Undo your last mark |
| Clip setup | Left / Right | Jump 1 s back / forward (with Shift: 5 s) |
| Clip setup | Enter | Start dubbing |
| Clip setup | Esc | Stop marking, stop the preview, or leave a text field; else back to the reel shelf |
| Premiere | Esc | Skip to the results (or cancel the video recording) |
| Settings | Esc | Close |

All of these are buttons too, so the game is fully playable by touch or with a mouse. Every button can be
reached with Tab. The game respects `prefers-reduced-motion`.

## Dub real clips

Besides the cartoon reels you can dub real scenes from TV shows and movies. On the reel shelf, pick
**+ Your Clip**, or one of the **Famous scenes** under the reels (the *Your Clip* and *Famous scenes ↓* buttons
under the shelf's title jump straight there). The clip setup screen has three ways in:

1. **Paste a link** to a YouTube video (watch links, youtu.be, Shorts, /embed/, /live/, m. and music.
   addresses, or a bare 11-character id; a `t=` time becomes the segment start) or a TikTok video (the address
   with `/video/` in it; short vm./vt. links can't be opened by the game, so open them in the browser first and
   copy the full address).
2. **Choose a video file** on your device (or drop one onto the shelf or the setup screen, optionally with an
   `.srt` / `.vtt` subtitle file). MP4 (H.264) and WebM play almost everywhere.
3. **Famous scenes**: 16 short scenes from official YouTube channels.

Then:

- **Segment.** Up to 90 seconds of the clip. Scrub to a spot and press *Set start here* / *Set end here*. The
  default is the whole clip when it is 90 seconds or shorter (most Shorts and TikToks), otherwise the first 45
  seconds (or the part around the first subtitles). If you never set the end yourself, *Start dubbing* ends the
  scene 2 seconds after your last line, so you don't sit through a long silent tail (a message says so when that
  cuts more than a few seconds; *Set end here* changes it). That trim is redone on every start and isn't saved as
  your choice: the setup keeps the whole default segment, so lines you mark later in the clip still count. A
  YouTube or TikTok player is paused a quarter of a second before the video's own end, so the platform's end
  screen (with its suggested videos) never shows in the monitor.
- **Lines.** Either *import subtitles* (`.srt` or `.vtt`: speaker names like `JOHN:` or `[JOHN]` and dialogue
  dashes are recognised, cues too short to dub are skipped and lines over 8 s are flagged; a clip has 6 speakers at
  most, and further names share the 6th, keeping the name in the line's text), or **mark them by
  hand**: play the clip and hold **M** (or press and hold the big **MARK LINE** button) while someone talks. Press
  when they start, let go when they stop. Marks are moved 0.15 s earlier to make up for your reaction time. New
  lines alternate between Speaker 1 and Speaker 2; tap a line's speaker to switch it, and add or rename speakers
  above the list. Typing what they say is optional: a line without text shows "(say their line!)" in the booth,
  and just the speaker's name in the premiere's captions and the results. Every line can
  be nudged by 0.1 s, typed in exactly, previewed with a second either side, or deleted. **Backspace** undoes your
  last mark. Overlapping lines are trimmed (the later line wins).
- **Original sound while you dub** (for Listen and the premiere): *Duck* (the default: the clip's sound fades out
  under each of your lines, so music and noise stay but the original dialogue goes), *Low* (15 %), *Off* or *Full*.
- **Start dubbing** (Enter) opens the booth with the clip on the monitor. Rehearse plays the clip with its own
  sound (the original actors are your guide). During takes the clip is silent, unless you turn on *Hear the
  original during takes* in Settings (use headphones, or the mic will pick it up). Listen and the premiere mix your
  takes with the clip's sound as chosen above. In Babble mode every speaker gets their own voice.

If a clip can't be loaded (a bad link, a video that can't be embedded, no connection, a file the browser can't
play), the setup says why in one message with **Try again** and **Pick another clip** (scrolled into view, with
Try again focused; for a pasted link the reason also shows under the link field), and nothing of it is left
running. Offline, a link or a Famous scene says so straight away (the local-server steps only show when the game
was opened from its folder).

Each clip's setup (segment, lines, speakers, audio mode) is saved in this browser, so loading the same clip again
restores it, and a Famous scene you've marked goes straight to the booth next time ("Ready" on its card; *Edit
lines* in the booth takes you back to the setup). A card only says "Ready" when its saved lines are inside the
saved segment; otherwise it says "Mark lines first". Your best grade per clip is saved too.

**What leaves your device.** Nothing you make. Video files are played straight from your disk (a `blob:` URL):
they are never uploaded or copied. YouTube and TikTok clips play inside the platforms' own official embedded
players (YouTube's IFrame Player API and TikTok's embed player); the game never downloads, records or stores
their videos. Those players are only loaded when you open a clip. The Famous scenes thumbnails (from
`i.ytimg.com`) are only requested when the game runs from the local server and the Famous scenes section comes on
screen (or you focus or hover one of its cards, or press *Famous scenes ↓*). Your takes stay in memory and your
settings in `localStorage`.

**Limits.**

- *Save video* works for clips from files (the clip, your takes and the captions are recorded just like a cartoon
  premiere). It is hidden for YouTube and TikTok clips: the platform's player can't be recorded by a web page.
- TikTok's player can only mute: *Duck* mutes the original under your lines and *Low* isn't available.
- YouTube and TikTok decide what plays: a video whose owner turned off embedding, or that was removed, shows a
  plain message instead. Their own player starts the video, so the first frame can take a moment to appear.
- YouTube and TikTok clips need the game to run from a local web server (see below). From `file://` the Famous
  scene cards say *Needs local server* and the setup explains how to start it. The built-in reels and video files
  work either way.

## How to run

No build step and no dependencies. Either:

- open `index.html` directly in a browser (file://): the cartoon reels and your own video files work, or
- run the local server, which YouTube and TikTok clips need (their players refuse pages opened from disk):
  - **Windows:** double-click `start.bat`. It serves the folder on http://localhost:8765 (with Python 3.7 or newer
    if you have it, otherwise with the bundled PowerShell server `serve.ps1`) and opens your browser. It always
    serves its own folder (also from a network share), and tells you to unzip the game first if it's started from
    inside the zip.
  - **Mac / Linux:** run `./start.sh` (it uses `python3 -m http.server 8765` and opens your browser).
  - Then play at http://localhost:8765. Press Ctrl+C in the server window to stop it.
- or serve the folder with any static server, for example:

  ```sh
  cd dub-booth
  python3 -m http.server 8765
  ```

  and visit http://localhost:8765.

### Browser notes

- Browsers only allow the microphone on secure origins: **https://**, **http://localhost**, or a local
  **file://** page. On a plain http:// address on your network, the mic will be blocked. Use
  Babble mode there, or serve the game over https.
- If you blocked the mic once, the browser remembers it. Allow it again from the site-permissions icon in
  the address bar, then press Try again on the mic check.
- Recording a video of the premiere uses `MediaRecorder`. The Save video button is hidden in browsers
  without it. The video records in real time, so it takes as long as the scene.
- Desktop Chrome, Edge and Firefox are the main targets. Safari should work, but has had less testing.

## Running the smoke test

From the repo root (needs Node and Playwright with Chromium available):

```sh
node dub-booth/tests/smoke.js
SHOTS_DIR=/some/dir node dub-booth/tests/smoke.js   # also save screenshots of every screen
```

It takes about eight minutes. `PHASES=C,D node dub-booth/tests/smoke.js` runs just some phases. It checks:

- **Static:** `index.html` loads util, kit, every scene file, audio, featured, the clip scripts (links, subs,
  providers, setup) and game, in that order, with no modules. No file contains a network URL, except the clip
  scripts and the shelf, which may only name the official YouTube / TikTok player hosts and the YouTube
  thumbnail host. Bare `https://` / `http://localhost` strings, protocol-relative `//host` URLs (in HTML, JS and
  CSS), dynamic `import()` and web workers are flagged too, apart from a few listed exceptions (the local-server
  hint and the code that builds the official player addresses).
  The whole of `index.html` is checked, not just its attributes: no inline `<script>`, `@import`, meta refresh or
  network API either. URLs spelled to dodge the check (a template literal like `` `${location.protocol}//host` ``,
  escaped `\/\/` or `\u003a`, a scheme split over strings) are flagged as well.
- **Network, at run time:** every phase's browser fails any request that isn't to the page's own local files (a
  `file://host/...` network share counts as a request), so a network request the static check missed fails the run.
- **A, mic mode, desktop:** a fake microphone is fed by a generated WAV file. It runs the mic check, then
  two full playthroughs (Marigold Lane and Soufflé or Die): every line recorded and scored, the premiere,
  the results card, and the saved best grade.
- **B, Babble mode, phone-sized touch screen:** a full Marigold Lane playthrough using Space and the
  HOLD TO TALK button. The monitor must stay on screen while you step through the lines. Ends with the
  premiere, the results and a video export (a real WebM file).
- **C, every scene:** the reel card and its thumbnail render, the guide voices are audible and each
  character sounds different, the booth opens with the monitor drawn, rehearse plays with the reel's
  music, and line 1 is recorded (with the music silent) and scored. A browser without `MediaRecorder`
  must hide Save video.
- **D, what you hear (Orbit of Regret):** analysers on the music, sfx, voice and take buses check:
  - in rehearse: guide voices only inside their lines, each at its character's pitch; music playing;
    every sfx on time;
  - during takes: no music and no scene sfx;
  - in the premiere: music, every take at its line, and the sfx;
  - lip-sync: each mouth follows the recorded take. A line that is deliberately only half voiced must
    close its mouth halfway through.

It fails on any page error, console error, missing scene file or scene warning.

The clip code has its own tests (no network needed; YouTube and TikTok are replaced by stand-ins that speak their
players' protocols):

```sh
node dub-booth/tests/clip-unit.js        # link recognition, .srt / .vtt parsing (and its speed on hostile files), lines from subtitles
node dub-booth/tests/clip-providers.js   # the file, YouTube and TikTok players behind the common interface (incl. play() cancelled by pause(), and pause-then-play with late player events)
node dub-booth/tests/clip.js             # end to end: Your Clip and Famous scenes, about four minutes
SHOTS_DIR=/some/dir node dub-booth/tests/clip.js   # also save screenshots at 1280x800, 390x844, 844x390, 360x640
```

`tests/clip.js` also needs `ffmpeg` (it makes its test videos at run time: a white box sliding across a dark
frame, so the frame on screen tells the clip time) and `python3` (a local web server for the YouTube / TikTok
phases). `PHASES=A,C` runs just some phases; `REAL_YT=0` skips the optional real-network check. It checks:

- **A, your own file, Babble mode, desktop, opened from the folder:** the shelf shows + Your Clip and the 16 Famous
  scenes (each saying *Needs local server*, with no thumbnails requested); load a video, set the segment, import
  `tests/fixtures/clip-scene.srt` (speakers, dash lines, tags and cues outside the segment), edit a line. In the booth the monitor shows the right frame, rehearse stays in sync
  (frame and drift under 0.15 s), every line is recorded with Space, then Listen, the premiere (in Duck mode the
  clip's sound is off under each line and back between them), the results, the saved best grade, and Save video
  (a real WebM, and the results' "Saved ..." note rewritten on the next results of the same scene). Leaving removes
  the player. A WebM with no duration in the file still opens.
- **B, your own file, mic mode, phone-sized touch screen:** a portrait clip is pillarboxed; lines are marked by
  holding MARK LINE at known times (with an undo and a speaker toggle); every line is recorded with the fake
  mic; premiere and results (a line without text listed as "…"); after a reload the same file gets its lines back
  with the whole default segment (not the end trimmed for the last dub), so a line marked later still counts.
- **C, YouTube (stand-in player API):** Famous thumbnails requested only once that section is reached, link forms
  (the preview gets the keyboard focus once a link loads; Enter there is Start dubbing, Space plays and pauses), the
  Famous scene card, the player laid exactly under the preview, marking with M, a quick Pause-then-Play, Esc pausing
  the preview without leaving, the scene ending 2 s after the last line when the segment's end was never set (also
  when a "Ready" card goes straight to the booth, with the untrimmed end saved), rehearse at full sound, takes
  muted, the premiere ducking the player while the scene clock follows it (and the player holding at the segment's
  end during the outro), Save video hidden with the reason, the card turning "Ready", a 6 s video whose segment
  ends at its end (the preview and rehearse pause the player before it, so it never reaches ENDED), and plain
  messages for a clip that can't be embedded (one card with Try again / Pick another clip, no player left, in view
  on a 360x640 screen), for a YouTube that can't be reached or never answers (a pasted link and a Famous scene),
  and for being offline.
- **D, TikTok (stand-in player page):** the player's startup, duration, Low explained as unavailable, marking,
  muted takes, the premiere's mute ducking (the player holding at the segment's end during the outro), and
  messages from other sites or frames ignored.
- **E:** opened from the folder, a link or a Famous scene shows a short message and the panel with how to start
  the local server.
- **F:** no page or console errors in any phase, and leaving a clip leaves no player behind.
- **G (needs internet, skipped without it):** the real YouTube player API loads one Famous scene.

## Adding a scene

Each scene is one classic script in `js/scenes/`. It registers itself with `DB.registerScene({...})`.
Add a `<script>` tag for it in `index.html`, after `js/kit.js` and before `js/audio.js`.
`js/scenes/marigold.js` is the reference scene to copy from.

```js
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;   // K = drawing helpers (characters, mouths, shapes)
  DB.registerScene({
    id: 'myscene',                 // unique slug (also the key for saved bests)
    title: 'My Scene',
    genre: 'Western',              // short tag on the reel card
    blurb: 'One line teaser.',
    difficulty: 2,                 // 1..3
    duration: 24.0,                // seconds
    order: 8,                      // position on the reel shelf
    music: 'noir',                 // one of DB.MUSIC_STYLES, or null
    palette: ['#hex', '#hex', '#hex'],
    cast: {
      sal: { name: 'Sal', color: '#e0a060', voice: { pitch: 140, rate: 6.0, timbre: 'gruff' } },
    },
    lines: [
      // start/end = when the mouth moves. First line starts at 2.2 s or later.
      // Leave at least 0.6 s between lines. Last line ends 1.2 s or more before the scene's duration.
      { who: 'sal', text: 'This town ain\'t big enough.', start: 2.4, end: 4.4 },
    ],
    sfx: [{ t: 5.0, type: 'door' }],   // optional, types from DB.SFX_TYPES
    draw: function (ctx, t, s) {
      // ctx is already scaled to 640x360. s.mouth[castId] is 0..1,
      // s.talking[castId], s.lineIndex, s.mode ('preview' | 'rehearse' | 'take' | 'premiere').
    },
  });
})();
```

- Voice timbres: `warm`, `bright`, `gruff`, `robot`, `squeak`, `breathy`.
- Music styles: `soap`, `space`, `nature`, `noir`, `cooking`, `fantasy`.
- `registerScene` checks the definition. It logs a console warning for timing or cast mistakes. It skips a
  scene with no `id` or `draw`, or a duplicate `id`. If a scene's `draw()` throws, the engine logs one
  warning and carries on, so the rest of the game keeps working.

## Files

- `index.html`: page structure and screens.
- `css/style.css`: the whole look.
- `js/util.js`: shared helpers and the scene registry.
- `js/kit.js`: canvas drawing kit for scenes.
- `js/scenes/*.js`: the reels.
- `js/audio.js` (`DB.audio`): Web Audio engine. Handles mic capture, babble voices, music, sfx and take playback.
- `js/featured.js` (`DB.FEATURED`): the Famous scenes list (official, embeddable YouTube clips).
- `js/clip/links.js`, `js/clip/subs.js`, `js/clip/providers.js` (`DB.clip`): link recognition, `.srt` / `.vtt`
  parsing, and the three clip players (your file, YouTube, TikTok) behind one interface.
- `js/clip/setup.js` (`DB.clipSetup`): the clip setup screen (segment, marking, subtitles, audio mode) and saving
  each clip's setup.
- `js/game.js` (`DB.game`, `DB.debug`): screens, takes, scoring, the premiere and video export, for cartoon reels
  and clips alike.
- `start.bat`, `serve.ps1`, `start.sh`: the local server launchers (for YouTube and TikTok clips).
- `tests/smoke.js`: end-to-end smoke test (Playwright).
- `tests/clip-unit.js`, `tests/clip-providers.js`, `tests/clip.js`, `tests/fixtures/`: tests for the clip code
  (`fixtures/clip-scene.srt` is the subtitle file the end-to-end test imports).
