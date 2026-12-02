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
| Reel shelf | Arrow keys, Enter | Move between reels, open one |
| Reel shelf, mic check | Esc | Back |
| Booth | Enter | Record the selected line. If it already has a take, go to the next line, or to the premiere when all are done (a silent "dead air" take is recorded again instead) |
| Booth | R | Record (and retake) |
| Booth | P | Rehearse: play the scene with guide voices |
| Booth | L | Listen to your take |
| Booth | N | Next line (on the last line, once every take is in: the premiere) |
| Booth | Up / Down | Select a line |
| Booth | Space (hold) | Talk, in Babble mode |
| Booth | Esc | Cancel a take, stop playback, or go back to the reel shelf |
| Premiere | Esc | Skip to the results (or cancel the video recording) |
| Settings | Esc | Close |

All of these are buttons too, so the game is fully playable by touch or with a mouse. Every button can be
reached with Tab. The game respects `prefers-reduced-motion`.

## How to run

No build step and no dependencies. Either:

- open `index.html` directly in a browser (file://), or
- serve the folder with any static server, for example:

  ```sh
  cd dub-booth
  python3 -m http.server
  ```

  and visit http://localhost:8000.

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

- **Static:** `index.html` loads util, kit, every scene file, audio and game, in that order, with no
  modules or network URLs.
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
- `js/game.js` (`DB.game`, `DB.debug`): screens, takes, scoring, the premiere and video export.
- `tests/smoke.js`: end-to-end smoke test (Playwright).
