#!/usr/bin/env node
/*
 * DUB BOOTH — end-to-end test of "Your Clip" (dub real clips: a local video file, a YouTube link, a TikTok link,
 * the Famous scenes shelf). Node + Playwright/Chromium. No network needed: the official YouTube IFrame API and
 * TikTok's player v1 are replaced at their real URLs (page.route) by the stand-ins in tests/fixtures/, so the
 * game's own loaders, origin checks and postMessage handling run unchanged.
 *
 *   node dub-booth/tests/clip.js                        # all phases (A-G), from the repo root or anywhere
 *   PHASES=A,C node dub-booth/tests/clip.js             # only some phases
 *   SHOTS_DIR=/some/dir node dub-booth/tests/clip.js    # also phase S: screenshots at 4 screen sizes
 *   REAL_YT=0 node dub-booth/tests/clip.js              # skip the optional real-YouTube check (G)
 *
 * Test videos are made at run time with ffmpeg (a white box sliding across a dark frame, so the frame on screen
 * tells the clip time; a portrait one; one whose file has no duration) in a temp folder; nothing big is committed.
 *
 * A  local file, Babble, 1280x800, file://: shelf (+ Your Clip, 16 Famous scenes); setup: load the WebM, set the
 *    segment, import tests/fixtures/clip-scene.srt, check the line list, edit a line's text and speaker; booth:
 *    the monitor shows the right frame, rehearse in sync (frame + drift), every line recorded holding Space
 *    (scores > 70), Listen, the premiere (Duck: clip sound ~0 under the lines, ~1 between them; drift < 0.15 s;
 *    frames move), results, best grade saved, Save video gives a WebM; leaving destroys the player; a WebM with
 *    no duration in the file still opens.
 * B  local file, MIC (fake mic WAV), 390x844 touch: portrait clip pillarboxed; the hand MARK flow (press and hold
 *    MARK LINE at known times, Backspace undo, one-tap speaker toggle) gives lines starting before 2.2 s and
 *    less than 0.6 s apart; every line recorded with the mic; premiere; results; after a reload the same file
 *    restores its lines ("Welcome back — restored N lines").
 * C  YouTube (mock IFrame API), http://: link forms recognised; a Famous scene with no lines opens the setup
 *    with its player loaded and laid exactly under the preview canvas; marking with M; booth: rehearse plays
 *    the player (setAudio(1)), a take mutes it, the premiere ducks it (mute / setVolume) and the scene clock
 *    follows the player; Save video hidden with the reason; the card turns "Ready" and opens straight in the
 *    booth; error 150 and an unreachable / hanging API give plain messages.
 * D  TikTok (mock player v1 page served from https://www.tiktok.com), http://: link -> player; the startup
 *    dance (mute + play, wait for time, pause + seek 0); duration; Low unavailable (explained); marking; take
 *    muted; premiere mute-ducking; messages from other origins / frames ignored; vm./vt. short links refused.
 * E  file:// + a YouTube / TikTok link or a Famous scene: the local-server panel (start.bat, ./start.sh,
 *    http://localhost:8765).
 * F  every phase: no page errors or console errors; leaving a clip leaves no iframes / video elements behind.
 * G  bonus, real network: the real IFrame API loads one Famous scene through the proxy (skipped if unreachable).
 * S  (SHOTS_DIR only) screenshots at 1280x800, 390x844, 844x390, 360x640: shelf, setup (empty, local-server
 *    panel, file with lines, YouTube), booth during a take, premiere, results.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  console.error('This test needs Playwright: npm i -D playwright (or run where it is installed).');
  process.exit(2);
}

const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const INDEX = 'file://' + path.join(ROOT, 'index.html');
const SHOTS = process.env.SHOTS_DIR ? path.resolve(process.env.SHOTS_DIR) : null;
const PHASES = (process.env.PHASES || 'A,B,C,D,E,G' + (SHOTS ? ',S' : '')).toUpperCase().split(',').map((s) => s.trim());
const REAL_YT = process.env.REAL_YT !== '0';
const ARGS = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  '--allow-file-access-from-files'];
const YT_MOCK = fs.readFileSync(path.join(FIX, 'yt-mock.js'), 'utf8');
const TT_MOCK = fs.readFileSync(path.join(FIX, 'tiktok-mock.html'), 'utf8');
const SRT = path.join(FIX, 'clip-scene.srt');
const FEAT0 = 'mFl8nzZuExE'; // DB.FEATURED[0]
const TT_ID = '7234567890123451111'; // the TikTok stand-in makes ids ending in 1111 12.5 s long
const END_ID = 'endsAt6sAAA'; // a 6 s YouTube stand-in: its segment ends at the video's own end

/* ---------------- results ---------------- */
const failures = [], notes = [], allErrors = [];
let oks = 0;
function ok(m) { oks++; console.log('  PASS ' + m); }
function fail(m) { failures.push(m); console.log('  FAIL ' + m); }
function check(c, m, extra) { if (c) ok(m); else fail(m + (extra !== undefined ? ' :: ' + JSON.stringify(extra).slice(0, 400) : '')); return !!c; }
function skip(m) { notes.push('skipped: ' + m); console.log('  SKIP ' + m); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const f3 = (x) => (x == null || !isFinite(x) ? String(x) : (+x).toFixed(3));
const maxAbs = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/* ---------------- media ---------------- */
let TMP = null;
function ffmpeg(args, out) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y'].concat(args), { stdio: out ? ['ignore', fs.openSync(out, 'w'), 'pipe'] : ['ignore', 'ignore', 'pipe'] });
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + String(r.stderr || '').slice(0, 300));
}
/** A white 160x100 box slides right at 64 px/s over a dark 640x360 frame and jumps back every 7 s: centre x = 100 + (64 t mod 448).
 *  (Fast enough that every 25 fps frame has its own position; 4:2:0 video puts the box on even pixels.) */
function boxVideo(file, dur, pipe) {
  const args = ['-f', 'lavfi', '-i', 'color=c=0x3a4660:s=640x360:r=25:d=' + dur, '-f', 'lavfi', '-i', 'color=c=white:s=160x100:r=25:d=' + dur,
    '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=' + dur,
    '-filter_complex', "[0:v][1:v]overlay=x='20+mod(64*t\\,448)':y=110:shortest=1[v]", '-map', '[v]', '-map', '2:a',
    '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '700k', '-c:a', 'libopus', '-b:a', '64k', '-shortest'];
  if (pipe) ffmpeg(args.concat(['-f', 'webm', 'pipe:1']), file); // written to a pipe: no duration / cues in the file
  else ffmpeg(args.concat([file]));
}
function makeMedia() {
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dubbooth-clip-'));
  const r = spawnSync('ffmpeg', ['-version']);
  if (r.status !== 0) throw new Error('ffmpeg is needed to make the test videos');
  boxVideo(path.join(TMP, 'box.webm'), 24);
  boxVideo(path.join(TMP, 'nodur.webm'), 6, true);
  // portrait 360x640, 16 s: a white box sliding down (top = 40 + 20 t)
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x4a3a2e:s=360x640:r=25:d=16', '-f', 'lavfi', '-i', 'color=c=white:s=160x120:r=25:d=16',
    '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=16',
    '-filter_complex', "[0:v][1:v]overlay=x=100:y='40+20*t':shortest=1[v]", '-map', '[v]', '-map', '2:a',
    '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '500k', '-c:a', 'libopus', '-b:a', '48k', '-shortest',
    path.join(TMP, 'portrait.webm')]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x8a5a2a:s=320x180', '-frames:v', '1', path.join(TMP, 'thumb.jpg')]);
  makeMicWav(path.join(TMP, 'voice.wav'));
}
/** A looping "voice" for the fake microphone: 1.1 s of harmonic buzz, then 0.5 s of near-silence. */
function makeMicWav(file) {
  const sr = 48000, P = 1.6, ON = 1.1, n = Math.round(P * sr);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let ph = 0, seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) - 0.5;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = rnd() * 0.0006;
    if (t < ON) {
      const f0 = 150 * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * t));
      ph += (2 * Math.PI * f0) / sr;
      let s = 0;
      for (let h = 1; h <= 10; h++) s += Math.sin(ph * h) * (Math.exp(-Math.pow((f0 * h - 700) / 280, 2)) + 0.3 / h);
      const edge = Math.min(1, t / 0.01, (ON - t) / 0.01);
      v += 0.25 * s * (0.65 + 0.35 * Math.abs(Math.sin(Math.PI * 4 * t))) * edge;
    }
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

/* ---------------- local http server ---------------- */
let PORT = 0, server = null;
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}
async function startServer() {
  PORT = await freePort();
  server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    await sleep(100);
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/index.html'); if (r.ok) return; } catch (e) { /* not up yet */ }
  }
  throw new Error('local http server did not start');
}
const HTTP = () => 'http://127.0.0.1:' + PORT + '/index.html';

/* ---------------- page helpers ---------------- */
/** Console / page errors of a page (F). Failed loads of hosts the test blocked on purpose are noted, not failed. */
function watch(page, tag, blocked, quiet) {
  const errs = [];
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || (m.type() === 'warning' && /DUB BOOTH/.test(t))) {
      const loc = (m.location && m.location().url) || '';
      if (blocked && /Failed to load resource/.test(t) && blocked.some((u) => u === loc)) { notes.push(tag + ': blocked request ' + loc); return; }
      errs.push(t);
      if (!quiet) console.log('    [' + tag + ' console ' + m.type() + '] ' + t.slice(0, 300));
    }
  });
  page.on('pageerror', (e) => { errs.push('pageerror: ' + e.message); console.log('    [' + tag + ' pageerror] ' + e.message); });
  page.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  return errs;
}
function noErrors(errs, tag) {
  allErrors.push.apply(allErrors, errs.map((e) => tag + ': ' + e));
  check(!errs.length, tag + ': no page errors or console errors (' + errs.length + ')', errs.slice(0, 4));
}
let shotN = 0;
async function shot(page, name, full) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full });
  shotN++;
}
async function errShot(page, name) {
  const dir = SHOTS || TMP;
  try { await page.screenshot({ path: path.join(dir, 'ERROR-' + name + '.png') }); console.log('    (screenshot ' + path.join(dir, 'ERROR-' + name + '.png') + ')'); } catch (e) { /* */ }
}
const st = (page) => page.evaluate(() => DB.debug.state());
const cs = (page) => page.evaluate(() => DB.debug.clipSetup());
const cl = (page) => page.evaluate(() => DB.debug.clip());
const screenIs = (page, name, ms) => page.waitForFunction((n) => DB.debug.state().screen === n, name, { timeout: ms || 8000 });
async function waitScene(page, t, ms) {
  await page.waitForFunction((x) => { const s = DB.debug.sceneTime(); return s != null && s >= x; }, t, { polling: 'raf', timeout: ms || 25000 });
}
async function waitClipTime(page, t, ms) {
  await page.waitForFunction((x) => { const d = DB.debug.clipSetup(); return d && d.time >= x; }, t, { polling: 'raf', timeout: ms || 15000 });
}
async function waitTake(page, line, ms) {
  await page.waitForFunction((i) => { const s = DB.debug.state(); return !s.recording && DB.debug.phase() === 'idle' && s.takes.some((tk) => tk.line === i); }, line, { polling: 50, timeout: ms || 30000 });
}
async function waitIdle(page, ms) { await page.waitForFunction(() => DB.debug.phase() === 'idle', null, { polling: 50, timeout: ms || 25000 }); }
async function waitReady(page, ms) {
  await page.waitForFunction(() => { const d = DB.debug.clipSetup(); return d && d.status !== 'loading'; }, null, { timeout: ms || 20000 });
  return cs(page);
}
async function enterBabble(page) {
  await page.click('#enterBtn');
  await screenIs(page, 'reels');
}
async function enterMic(page) {
  await page.click('#enterBtn');
  await screenIs(page, 'mic');
  await page.waitForFunction(() => !document.getElementById('micContinue').disabled, null, { timeout: 20000 });
  await page.click('#micContinue');
  await screenIs(page, 'reels');
}
/** In-page helpers: where the test video's white box is on a canvas (-> which frame is showing). */
function pageHelpers() {
  /** {white, lit, cx}: share of white pixels in the box band, share of non-black pixels, box centre x in 640-wide video px. */
  window.__box = function (id, vertical) {
    const c = document.getElementById(id);
    if (!c || !c.width || !c.height) return null;
    const x = c.getContext('2d'), W = c.width, H = c.height;
    const d = x.getImageData(0, 0, W, H).data;
    let n = 0, sx = 0, sy = 0, lit = 0, tot = 0, band = 0;
    const y0 = vertical ? 0 : Math.floor(H * 120 / 360), y1 = vertical ? H : Math.ceil(H * 200 / 360);
    for (let yy = 0; yy < H; yy += 3) {
      for (let xx = 0; xx < W; xx += 3) {
        const i = (yy * W + xx) * 4, b = d[i] + d[i + 1] + d[i + 2];
        tot++;
        if (b > 90) lit++;
        if (yy >= y0 && yy < y1) {
          band++;
          if (b > 690) { n++; sx += xx; sy += yy; }
        }
      }
    }
    return { white: band ? n / band : 0, lit: lit / tot, cx: n ? (sx / n) * 640 / W : null, cy: n ? (sy / n) * 360 / H : null, t: DB.debug.sceneTime() };
  };
  /** pixel brightness (r+g+b) at fractions of a canvas */
  window.__px = function (id, fx, fy) {
    const c = document.getElementById(id), x = c.getContext('2d');
    const d = x.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data;
    return d[0] + d[1] + d[2];
  };
}
/** Clip time shown by the box video (null if the box isn't visible): the 7 s cycle is unwrapped around `expect`. */
function boxTime(b, expect) {
  if (!b || b.cx == null) return null;
  const ph = (b.cx - 100) / 64;
  return ph + 7 * Math.round(((expect || 0) - ph) / 7);
}

/** Record every line of the open clip scene in Babble mode, holding Space over each line window. */
async function babbleAll(page, label, opts) {
  opts = opts || {};
  const info = await cl(page);
  const scores = [];
  for (let i = 0; i < info.lines.length; i++) {
    const L = info.lines[i];
    await page.evaluate((k) => DB.game.selectLine(k), i);
    await page.evaluate(() => document.getElementById('monitor').focus());
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 15000 });
    await waitScene(page, L.start + 0.02);
    await page.keyboard.down('Space');
    if (i === 0 && opts.duringTake) { await sleep(200); await opts.duringTake(); }
    await waitScene(page, L.end - 0.03);
    await page.keyboard.up('Space');
    await waitTake(page, i);
    const tk = await page.evaluate((k) => DB.debug.take(k), i);
    scores.push(tk ? tk.score : null);
    await sleep(120);
  }
  return scores;
}

/** Sample a running premiere until its results show: scene time, clip sound level, drift (+ the frame if `frameCv`). */
async function samplePremiere(page, frameCv, extra) {
  const out = [];
  const t0 = Date.now();
  for (;;) {
    const s = await page.evaluate(([cv, ex]) => {
      const c = DB.debug.clip();
      const r = { t: DB.debug.sceneTime(), level: c && c.audioLevel, drift: c && c.drift, prem: c && c.premiere, playing: c && c.providerPlaying,
        done: !document.getElementById('results').hidden, pt: c && c.providerTime };
      if (cv) r.box = window.__box(cv);
      if (ex === 'yt') {
        const list = (window.__ytMock && window.__ytMock.created) || [];
        const p = list.length ? list[list.length - 1].player : null;
        if (p) { r.muted = p.muted; r.vol = p.vol; }
      }
      return r;
    }, [frameCv || null, extra && extra.kind || null]);
    if (extra && extra.frame) {
      try { const m = await extra.frame.evaluate(() => window.__state && window.__state.muted); s.muted = m; } catch (e) { /* frame gone */ }
    }
    out.push(s);
    if (s.done || Date.now() - t0 > 90000) break;
    await sleep(70);
  }
  return out;
}
/** For a sample at scene time t: 'in' (inside a line's duck window), 'out' (well clear of all of them) or null. */
function duckZone(lines, t, margin) {
  const P = 0.15, R = 0.08;
  margin = margin == null ? 0.04 : margin;
  let near = false;
  for (const L of lines) {
    if (t >= L.start - P + margin && t <= L.end + P - margin) return 'in';
    if (t > L.start - P - R - margin && t < L.end + P + R + margin) near = true;
  }
  return near ? null : 'out';
}

/** A browser context whose only "internet" is the stand-ins for the official players (+ thumbnails). */
async function mockContext(browser, opts, settings, init) {
  const ctx = await browser.newContext(opts);
  const blocked = [];
  await ctx.route((u) => !/^http:\/\/127\.0\.0\.1:/.test(u.href) && !/^(about|blob|data|file):/.test(u.href), (route) => { blocked.push(route.request().url()); route.abort(); });
  await ctx.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: YT_MOCK }));
  await ctx.route('https://www.tiktok.com/player/v1/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: TT_MOCK }));
  const thumb = fs.readFileSync(path.join(TMP, 'thumb.jpg'));
  await ctx.route('https://i.ytimg.com/vi/**', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: thumb }));
  await ctx.addInitScript(([s, i]) => {
    try { localStorage.setItem('dubbooth.settings', JSON.stringify(s)); } catch (e) { /* */ }
    if (i) window.__ytMock = i;
  }, [settings || { mode: 'babble', volume: 1 }, init || null]);
  await ctx.addInitScript(pageHelpers);
  ctx._blocked = blocked;
  return ctx;
}
async function fileContext(browser, opts, settings) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript((s) => { try { localStorage.setItem('dubbooth.settings', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('dubbooth.settings') || '{}'), s))); } catch (e) { /* */ } }, settings || { mode: 'babble' });
  await ctx.addInitScript(pageHelpers);
  return ctx;
}
/** The mock YouTube player (latest one made for `id`). */
const ytPlayer = (page, id) => page.evaluate((v) => {
  const list = (window.__ytMock && window.__ytMock.created || []).filter((c) => !v || c.videoId === v);
  const p = list.length ? list[list.length - 1].player : null;
  return p ? { muted: p.muted, vol: p.vol, state: p.state(), calls: p.calls.slice(-200), destroyed: p.calls.indexOf('destroy') >= 0, n: list.length,
    states: (p.states || []).slice(), media: p.media() } : null;
}, id || null);
/** No player left anywhere: no iframes, no <video>, nothing parked, the embed host empty and hidden. */
async function nothingLeft(page) {
  return page.evaluate(() => ({
    iframes: document.querySelectorAll('iframe').length,
    videos: document.querySelectorAll('video').length,
    parked: Array.prototype.reduce.call(document.querySelectorAll('.dbclip-park'), (n, p) => n + p.childElementCount, 0),
    host: document.getElementById('embedHost').childElementCount,
    hasEmbed: document.getElementById('app').classList.contains('has-embed'),
    setup: DB.debug.clipSetup(),
  }));
}
const clean = (n) => !n.iframes && !n.videos && !n.parked && !n.host && !n.hasEmbed && n.setup === null;

/* ================================================================== */
/* A: a local file, Babble, desktop, file://                           */
/* ================================================================== */
async function phaseA(browser) {
  console.log('\nA: local video file, Babble mode, 1280x800, file://');
  const ctx = await fileContext(browser, { viewport: { width: 1280, height: 800 }, acceptDownloads: true }, { mode: 'babble' });
  const page = await ctx.newPage();
  const errs = watch(page, 'A');
  const requests = [];
  page.on('request', (r) => { if (!/^(file|data|blob|about):/.test(r.url())) requests.push(r.url()); });
  try {
    await page.goto(INDEX);
    await enterBabble(page);
    const shelf = await page.evaluate(() => {
      const yc = document.getElementById('yourClipCard');
      return {
        yc: !!yc && yc.offsetParent !== null, ycTitle: yc && yc.querySelector('.reel-title').textContent,
        reels: document.querySelectorAll('.reel').length, famousShown: !document.getElementById('famous').hidden,
        cards: document.querySelectorAll('#famousShelf .fs-card').length, featured: DB.FEATURED.length,
        titles: Array.from(document.querySelectorAll('.fs-card .reel-title')).map((e) => e.textContent),
        via: Array.from(document.querySelectorAll('.fs-card .fs-via')).every((e) => e.textContent === 'via YouTube'),
        badges: Array.from(document.querySelectorAll('.fs-badge')).map((b) => b.textContent),
        thumbs: document.querySelectorAll('.fs-thumb').length, local: !document.getElementById('famousLocal').hidden,
      };
    });
    check(shelf.yc && shelf.ycTitle === '+ Your Clip' && shelf.reels === 7, 'A: the shelf shows the 7 reels and the "+ Your Clip" card', shelf);
    check(shelf.famousShown && shelf.cards === 16 && shelf.featured === 16 && shelf.via && shelf.titles[0] === 'Do You Know the Muffin Man?',
      'A: "Famous scenes" shows 16 cards (title, source, channel, via YouTube)', { cards: shelf.cards, featured: shelf.featured });
    check(shelf.badges.length === 16 && shelf.badges.every((b) => b === 'Needs local server'), 'A: from file:// every Famous card says "Needs local server" (none can play here)', shelf.badges.slice(0, 3));
    check(shelf.local && shelf.thumbs === 0, 'A: from file:// no thumbnails are loaded and the local-server note shows', shelf);

    await page.click('#yourClipCard');
    await screenIs(page, 'clip');
    const empty = await page.evaluate(() => ({ work: !document.getElementById('clipWork').hidden, hint: document.querySelector('.way-file .way-hint').textContent }));
    check(!empty.work && /stays on your device/.test(empty.hint), 'A: the setup opens empty, saying the file stays on the device', empty);

    // load the video
    await page.setInputFiles('#fileInput', path.join(TMP, 'box.webm'));
    let d = await waitReady(page);
    check(d.status === 'ready' && d.kind === 'file' && Math.abs(d.duration - 24) < 0.2 && d.title === 'box' && /^file:/.test(d.key),
      'A: box.webm loads (24 s, title "box", key ' + d.key + ')', d);
    check(d.segStart === 0 && Math.abs(d.segEnd - 24) < 0.05, 'A: default segment = the whole clip (shorter than 90 s)', [d.segStart, d.segEnd]);
    await sleep(300);
    let b = await page.evaluate(() => window.__box('clipCv'));
    check(b && b.lit > 0.5 && b.white > 0.05 && Math.abs(boxTime(b, 0) - 0) < 0.1, 'A: the preview shows the first frame (box at t ' + f3(boxTime(b, 0)) + ')', b);

    // segment: scrub to 2.0 s -> Set start here; 18 s later with the arrow keys -> Set end here
    await page.evaluate(() => { const r = document.getElementById('scrubRange'); r.value = '2'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForFunction(() => Math.abs(DB.debug.clipSetup().time - 2) < 0.05, null, { timeout: 5000 });
    await page.click('#cSetStart');
    await page.evaluate(() => document.getElementById('clipGlass').focus && document.activeElement.blur());
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Shift+ArrowRight'); await sleep(120); }
    for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await sleep(120); }
    await page.waitForFunction(() => Math.abs(DB.debug.clipSetup().time - 20) < 0.05, null, { timeout: 5000 });
    await sleep(200);
    b = await page.evaluate(() => window.__box('clipCv'));
    check(b && Math.abs(boxTime(b, 20) - 20) < 0.1, 'A: scrubbing / arrow keys show the frame at 20 s (box at ' + f3(boxTime(b, 20)) + ')', b);
    await page.click('#cSetEnd');
    d = await cs(page);
    const ro = await page.evaluate(() => [document.getElementById('segStartOut').textContent, document.getElementById('segEndOut').textContent, document.getElementById('segLenOut').textContent]);
    check(d.segStart === 2 && d.segEnd === 20 && ro.join('|') === '0:02.0|0:20.0|18.0 s', 'A: segment set to 2.0 s .. 20.0 s (' + ro.join(' ') + ')', [d.segStart, d.segEnd, ro]);

    // subtitles
    await page.setInputFiles('#subsInput', SRT);
    await page.waitForFunction(() => DB.debug.clipSetup().lines.length >= 7, null, { timeout: 5000 });
    d = await cs(page);
    const rows = await page.evaluate(() => Array.from(document.querySelectorAll('#clipLines > li.cl')).map((li) => ({
      text: li.querySelector('.cl-text').value, who: li.querySelector('.spk-chip span').textContent, out: li.classList.contains('is-out'),
    })));
    const note = await page.evaluate(() => document.getElementById('clipNote').textContent);
    const want = ['Who left the projector running?', 'Not me. I was out back.', 'Then who keeps changing the reels?', 'Ghosts, probably.', 'Very funny.',
      "Let's just finish the scene.", 'Fine.'];
    check(d.lines.length === 7 && rows.length === 7 && rows.every((r, i) => r.text === want[i] && !r.out), 'A: clip-scene.srt gives the 7 lines inside the segment, tags/entities cleaned', rows);
    check(rows[0].who === 'Vera' && rows[1].who === 'Desmond' && rows[3].who !== rows[4].who && rows[6].who === 'Vera', 'A: speakers from "NAME:", "[NAME]" and dialogue dashes', rows.map((r) => r.who));
    check(Math.abs(d.lines[0].start - 3.4) < 0.01 && Math.abs(d.lines[6].end - 19.6) < 0.01 && Math.abs(d.lines[3].end - d.lines[4].start) < 0.01,
      'A: line times kept (clip time; the dash cue split in two)', d.lines.map((L) => [L.start, L.end]));
    check(/Imported 7 lines/.test(note), 'A: import notice: ' + note);

    // edit line 2: text and speaker
    await page.fill('#clipLines > li:nth-child(2) .cl-text', 'Not me, I was <b>out back</b>!');
    await page.press('#clipLines > li:nth-child(2) .cl-text', 'Enter');
    const before = (await cs(page)).lines[1].spk;
    await page.click('#clipLines > li:nth-child(2) .spk-chip');
    d = await cs(page);
    const chip = await page.evaluate(() => document.querySelector('#clipLines > li:nth-child(2) .spk-chip span').textContent);
    check(d.lines[1].text === 'Not me, I was <b>out back</b>!' && d.lines[1].spk !== before && chip === d.speakers[d.lines[1].spk],
      'A: line 2 edited: new text (kept as plain text) and speaker switched to ' + chip, d.lines[1]);
    check(await page.evaluate(() => !document.querySelector('#scr-clip b b, #clipLines .cl-top b')), 'A: typed markup is not rendered as HTML');
    check(await page.evaluate(() => document.querySelector('input[name="amode"][value="duck"]').checked), 'A: the audio mode defaults to Duck');

    // to the booth
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Enter');
    await screenIs(page, 'booth');
    let c = await cl(page);
    check(c.kind === 'file' && !c.embed && c.lines.length === 7 && c.offset === 2 && Math.abs(c.duration - 18) < 0.01 && c.audioMode === 'duck' &&
      c.sceneId === 'clip:' + d.key, 'A: Enter opens the booth with the clip scene (' + c.sceneId + ', 7 lines, offset 2 s)', c && { id: c.sceneId, n: c.lines.length });
    check(Math.abs(c.lines[0].start - 1.4) < 0.01 && c.lines[1].text === 'Not me, I was <b>out back</b>!' && c.lines[1].who !== 'spk2',
      'A: scene lines in scene time (0 = segment start) with the edits', c.lines.slice(0, 2));
    // the dash cue made two lines back to back: each take still plays to its own line's end
    const tw = await page.evaluate(() => DB.debug.takeWindows());
    const b2b = c.lines.map((L, i) => i).filter((i) => i + 1 < c.lines.length && c.lines[i + 1].start - c.lines[i].end < 0.1);
    check(b2b.length >= 1 && c.lines.every((L, i) => tw[i][1] >= L.end - 1e-6 && tw[i][0] <= L.start),
      'A: lines back to back (' + b2b.map((i) => (i + 1) + '/' + (i + 2)).join(', ') + '): every take plays its whole line', { lines: c.lines.map((L) => [L.start, L.end]), tw });
    const sub = await page.evaluate(() => ({ who: document.getElementById('subWho').textContent, text: document.getElementById('subText').textContent, bTags: document.querySelectorAll('#subText b').length }));
    check(/VERA/i.test(sub.who) && /projector/.test(sub.text), 'A: the subtitle shows line 1 (' + sub.who + ': ' + sub.text + ')', sub);
    await sleep(500);
    b = await page.evaluate(() => window.__box('monCv'));
    check(b && b.lit > 0.5 && Math.abs(boxTime(b, 3.52) - 3.52) < 0.1, 'A: the booth monitor shows the clip frame at line 1 (box at ' + f3(boxTime(b, 3.52)) + ' s)', b);

    // rehearse: the clip with its own sound, in sync (drift and the frame on screen)
    await page.keyboard.press('p');
    await page.waitForFunction(() => DB.debug.phase() === 'rehearse' && DB.debug.sceneTime() > 1, null, { timeout: 10000 });
    const drifts = [], ferr = [], bts = [];
    let lvl = [];
    for (let i = 0; i < 25; i++) {
      const s = await page.evaluate(() => ({ c: DB.debug.clip(), b: window.__box('monCv') }));
      drifts.push(s.c.drift);
      lvl.push(s.c.audioLevel);
      if (s.b && s.b.cx != null) { const bt = boxTime(s.b, s.b.t + 2); ferr.push(bt - (s.b.t + 2)); bts.push(bt); }
      await sleep(100);
    }
    check(maxAbs(drifts) < 0.15, 'A: rehearse: the clip follows the scene clock (max drift ' + f3(maxAbs(drifts)) + ' s)', drifts);
    check(ferr.length > 20 && maxAbs(ferr) < 0.15, 'A: rehearse: the frame on the monitor matches the scene time (max error ' + f3(maxAbs(ferr)) + ' s)', ferr.map(f3));
    check(bts.length > 2 && bts[bts.length - 1] - bts[0] > 2 && new Set(bts.map((x) => x.toFixed(2))).size > 15, 'A: rehearse: the picture moves (frames from ' + f3(bts[0]) + ' to ' + f3(bts[bts.length - 1]) + ' s)');
    check(lvl.every((x) => x === 1), 'A: rehearse plays the original sound at full level', lvl);
    await page.keyboard.press('Escape');
    await waitIdle(page);
    await sleep(250);
    check(!(await cl(page)).providerPlaying, 'A: stopping the rehearsal pauses the clip');

    // every line, holding Space
    const scores = await babbleAll(page, 'A', {
      duringTake: async () => {
        const x = await page.evaluate(() => ({ c: DB.debug.clip(), b: window.__box('monCv') }));
        check(x.c.providerPlaying && Math.abs(x.c.drift) < 0.15 && x.c.audioLevel === 0,
          'A: during a take the clip plays in sync and silent (drift ' + f3(x.c.drift) + ', level ' + x.c.audioLevel + ')', x.c);
        check(x.b && Math.abs(boxTime(x.b, x.b.t + 2) - (x.b.t + 2)) < 0.15, 'A: during a take the monitor shows the right frame', x.b);
      },
    });
    check(scores.length === 7 && scores.every((s) => s > 70), 'A: all 7 lines recorded holding Space, every score > 70 (' + scores.join(', ') + ')', scores);

    // listen to line 2 (Duck)
    await page.evaluate(() => DB.game.selectLine(1));
    await page.keyboard.press('l');
    await page.waitForFunction(() => DB.debug.phase() === 'listen', null, { timeout: 8000 });
    const L1 = (await cl(page)).lines[1];
    await waitScene(page, L1.start + 0.3);
    c = await cl(page);
    check(c.providerPlaying && c.audioLevel === 0 && Math.abs(c.drift) < 0.15, 'A: Listen plays the clip, ducked under the line (level ' + c.audioLevel + ')', c);
    await waitIdle(page);

    // premiere
    check(await page.isEnabled('#btnPremiere'), 'A: Premiere is unlocked');
    await page.click('#btnPremiere');
    await screenIs(page, 'premiere');
    await page.waitForFunction(() => { const c = DB.debug.clip(); return c && c.premiere === 'live'; }, null, { timeout: 15000 });
    const sm = await samplePremiere(page, 'premCv');
    const lines = (await cl(page)).lines;
    const live = sm.filter((s) => s.prem === 'live' && s.t != null && s.t > 0.3 && s.t < 17.8 && !s.done);
    const ins = live.filter((s) => duckZone(lines, s.t) === 'in'), outs = live.filter((s) => duckZone(lines, s.t) === 'out');
    check(live.length > 80, 'A: premiere sampled ' + live.length + ' times while the clip played');
    check(ins.length > 20 && ins.every((s) => s.level < 0.02), 'A: Duck: the clip sound is ~0 inside the line windows (' + ins.length + ' samples, max ' + f3(Math.max.apply(null, ins.map((s) => s.level))) + ')',
      ins.filter((s) => s.level >= 0.02).slice(0, 3));
    check(outs.length > 10 && outs.every((s) => s.level > 0.98), 'A: Duck: ~1 between the lines (' + outs.length + ' samples, min ' + f3(Math.min.apply(null, outs.map((s) => s.level))) + ')',
      outs.filter((s) => s.level <= 0.98).slice(0, 3));
    const pd = live.filter((s) => s.drift != null).map((s) => s.drift);
    check(pd.length > 50 && maxAbs(pd) < 0.15, 'A: premiere: drift stays < 0.15 s (max ' + f3(maxAbs(pd)) + ')', pd.filter((x) => Math.abs(x) >= 0.15).slice(0, 5));
    const fr = live.filter((s) => s.box && s.box.cx != null);
    const fe = fr.map((s) => boxTime(s.box, s.box.t + 2) - (s.box.t + 2));
    check(fr.length > 50 && maxAbs(fe) < 0.15, 'A: premiere: the frame on screen matches the scene time (max error ' + f3(maxAbs(fe)) + ' s)', fr.map((s, i) => [f3(s.box.t), f3(fe[i])]).filter((x) => Math.abs(x[1]) >= 0.1));
    const pbt = fr.map((s) => boxTime(s.box, s.box.t + 2));
    check(fr.length > 2 && pbt[pbt.length - 1] - pbt[0] > 12 && new Set(pbt.map((x) => x.toFixed(2))).size > 100 && fr.every((s) => s.box.lit > 0.3),
      'A: premiere: the screen is not black and the frames change over time (' + new Set(pbt.map((x) => x.toFixed(2))).size + ' different frames, ' + f3(pbt[0]) + ' -> ' + f3(pbt[pbt.length - 1]) + ' s)');
    await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 30000 });
    await sleep(700);
    const res = await page.evaluate(() => DB.debug.lastResult());
    check(res && /^[SABCD]$/.test(res.grade) && res.score > 70, 'A: results: grade ' + (res && res.grade) + ' (' + (res && res.score) + ')', res);
    const best = await page.evaluate((id) => { try { return JSON.parse(localStorage.getItem('dubbooth.best.' + id)); } catch (e) { return null; } }, c.sceneId);
    check(best && best.grade === res.grade && best.score === res.score, 'A: best grade saved under dubbooth.best.' + c.sceneId, best);
    check(!(await cl(page)).providerPlaying, 'A: the clip is paused once the premiere is over');
    const saved = await page.evaluate((k) => { try { return JSON.parse(localStorage.getItem('dubbooth.clip.' + k)); } catch (e) { return null; } }, d.key);
    check(saved && saved.v === 1 && saved.segStart === 2 && saved.segEnd === 20 && saved.audioMode === 'duck' && saved.lines.length === 7 && saved.speakers.length >= 2 && saved.title === 'box',
      'A: the clip setup is saved under dubbooth.clip.' + d.key, saved && { seg: [saved.segStart, saved.segEnd], n: saved.lines.length });

    // Save video
    const canExport = await page.evaluate(() => DB.debug.exportSupported());
    if (canExport) {
      check(await page.isVisible('#btnSave'), 'A: Save video is offered for a file clip');
      const dlP = page.waitForEvent('download', { timeout: 90000 });
      await page.click('#btnSave');
      const dl = await dlP;
      const file = path.join(TMP, 'export-' + dl.suggestedFilename());
      await dl.saveAs(file);
      const buf = fs.readFileSync(file);
      check(buf.length > 50000 && buf.readUInt32BE(0) === 0x1a45dfa3 && /^dub-booth-clip-box\.webm$/.test(dl.suggestedFilename()),
        'A: Save video gives a WebM file ' + dl.suggestedFilename() + ' (' + Math.round(buf.length / 1024) + ' KB)');
      await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 15000 });
      const resNote = () => page.evaluate(() => ({ note: document.getElementById('resNote').textContent, link: !!document.querySelector('#resNote a[download]'),
        save: !document.getElementById('btnSave').hidden }));
      let rn = await resNote();
      check(/^Saved dub-booth-clip-box\.webm \(/.test(rn.note) && rn.link && rn.save, 'A: the results say "' + rn.note + '"', rn);
      // a note another scene left behind (an online clip's "No Save video ...") must not stay under this scene's
      // Save video on its next results
      await page.evaluate(() => { document.getElementById('resNote').textContent = "No Save video for YouTube clips: the platform's player can't be recorded."; });
      await page.click('#btnAgain');
      await page.waitForFunction(() => DB.debug.phase() === 'premiere' && document.getElementById('results').hidden, null, { timeout: 8000 });
      await sleep(400);
      await page.keyboard.press('Escape'); // skip to the results
      await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 8000 });
      rn = await resNote();
      check(/^Saved dub-booth-clip-box\.webm \(/.test(rn.note) && !/YouTube/.test(rn.note) && rn.link && rn.save,
        'A: the next results of the same scene rewrite the note (no stale "No Save video" text): "' + rn.note + '"', rn);
    } else skip('A: MediaRecorder export not supported in this browser');

    // leave: the player goes away
    await page.click('#btnReels');
    await screenIs(page, 'reels');
    await sleep(200);
    const left = await nothingLeft(page);
    check(clean(left), 'A: back on the shelf the clip player is destroyed (no video element, nothing parked)', left);

    // a WebM whose file has no duration
    await page.click('#yourClipCard');
    await page.setInputFiles('#fileInput', path.join(TMP, 'nodur.webm'));
    d = await waitReady(page);
    check(d.status === 'ready' && (Math.abs(d.duration - 6) < 0.3 || d.duration === 0), 'A: a WebM with no duration in the file still opens (duration ' + f3(d.duration) + ')', d);
    // subtitles with overlaps, a cue too short to dub, a broken cue and 7 speakers: the summary counts what's left
    const ts = (x) => '00:00:0' + x.toFixed(3).replace('.', ',');
    const cuesX = [[0.2, 0.6, 'ANNA: one'], [0.7, 1.1, 'BORIS: two'], [1.2, 1.6, 'CLARA: three'], [1.7, 2.1, 'DMITRI: four'], [2.2, 2.6, 'ELENA: five'],
      [2.7, 3.1, 'FELIX: six'], [3.2, 3.6, 'GRETA: seven'], [3.7, 4.5, 'ANNA: eight'], [4.4, 5.0, 'BORIS: nine'], [5.0, 5.4, 'CLARA: ten'],
      [5.1, 5.6, 'DMITRI: eleven'], [5.65, 5.75, 'ELENA: tiny']];
    const srtX = cuesX.map((q, i) => (i + 1) + '\n' + ts(q[0]) + ' --> ' + ts(q[1]) + '\n' + q[2] + '\n').join('\n') + '\n13\n00:00:09,000 --> 00:00:08,000\nBroken timing.\n';
    fs.writeFileSync(path.join(TMP, 'crowd.srt'), srtX);
    await page.setInputFiles('#subsInput', path.join(TMP, 'crowd.srt'));
    await page.waitForFunction(() => /crowd\.srt/.test(document.getElementById('clipNote').textContent), null, { timeout: 5000 });
    const sx = await page.evaluate(() => ({ note: document.getElementById('clipNote').textContent, foot: document.getElementById('clipFoot').textContent, d: DB.debug.clipSetup() }));
    const greta = sx.d.lines.find((L) => /seven/.test(L.text));
    check(/^Imported 10 lines from crowd\.srt/.test(sx.note) && /1 too short to dub/.test(sx.note) && /Trimmed 1 overlapping line/.test(sx.note) &&
      /1 line was covered by a later line and dropped/.test(sx.note) && /1 unreadable cue in the file/.test(sx.note) && sx.foot === '10 lines in the segment',
    'A: subtitle import summary matches the list: "' + sx.note + '"', sx.note);
    check(sx.d.speakers.length === 6 && /1 more speaker than fit \(6 at most\)/.test(sx.note) && greta && greta.text === 'Greta: seven' && greta.spk === 5,
      'A: a 7th speaker shares the 6th, with the name kept in the text ("' + (greta && greta.text) + '")', { speakers: sx.d.speakers, greta });
    await page.click('#clipBack');
    await screenIs(page, 'reels');
    check(!requests.length, 'A: nothing was requested from the network', requests.slice(0, 5));
  } catch (e) {
    fail('A: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await errShot(page, 'A');
  }
  noErrors(errs, 'A');
  await ctx.close();
}

/* ================================================================== */
/* B: local file, mic mode, phone, hand marking, restore after reload  */
/* ================================================================== */
async function phaseB() {
  console.log('\nB: local video file, MIC mode (fake mic), 390x844 touch, file://');
  const browser = await chromium.launch({ args: ARGS.concat(['--use-file-for-fake-audio-capture=' + path.join(TMP, 'voice.wav')]) });
  const ctx = await fileContext(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }, { mode: 'mic' });
  const page = await ctx.newPage();
  const errs = watch(page, 'B');
  const cdp = await ctx.newCDPSession(page);
  async function touch(sel, down) {
    if (down) {
      const r = await page.locator(sel).boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] });
    } else await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  try {
    await page.goto(INDEX);
    await enterMic(page);
    await page.tap('#yourClipCard');
    await screenIs(page, 'clip');
    await page.setInputFiles('#fileInput', path.join(TMP, 'portrait.webm'));
    let d = await waitReady(page);
    check(d.status === 'ready' && Math.abs(d.duration - 16) < 0.2 && d.aspect < 0.6 && d.segStart === 0 && Math.abs(d.segEnd - 16) < 0.05, 'B: portrait.webm loads (16 s, 9:16)', d);
    await sleep(300);
    const bars = await page.evaluate(() => ({ l: window.__px('clipCv', 0.04, 0.5), r: window.__px('clipCv', 0.96, 0.5), m: window.__px('clipCv', 0.5, 0.75) }));
    check(bars.l < 30 && bars.r < 30 && bars.m > 100, 'B: the portrait clip is pillarboxed on the preview', bars);
    const vis = await page.evaluate(() => { const m = document.getElementById('cMark').getBoundingClientRect(), g = document.getElementById('clipGlass').getBoundingClientRect(); return { mb: m.bottom, gt: g.top, vh: innerHeight, sw: document.scrollingElement.scrollWidth }; });
    check(vis.mb <= vis.vh && vis.gt >= 0 && vis.sw <= 391, 'B: preview and MARK LINE fit on the phone screen, no sideways scroll', vis);

    // hand marking while the clip plays from the start
    await page.tap('#cFromStart');
    await page.waitForFunction(() => DB.debug.clipSetup().playing, null, { timeout: 5000 });
    const plan = [[1.0, 2.4], [2.85, 4.1], [5.0, 6.6], [7.2, 8.0], [9.0, 10.4]];
    const got = [];
    for (let i = 0; i < plan.length; i++) {
      await waitClipTime(page, plan[i][0]);
      await touch('#cMark', true);
      const t0 = (await cs(page)).time;
      await waitClipTime(page, plan[i][1]);
      await touch('#cMark', false);
      const t1 = (await cs(page)).time;
      got.push([t0, t1]);
      if (i === 3) {
        await sleep(100);
        const n = (await cs(page)).lines.length;
        await page.keyboard.press('Backspace');
        const n2 = (await cs(page)).lines.length;
        check(n === 4 && n2 === 3, 'B: Backspace undoes the last mark (' + n + ' -> ' + n2 + ' lines)');
      }
    }
    await page.tap('#cPlay');
    await sleep(200);
    d = await cs(page);
    const kept = [got[0], got[1], got[2], got[4]];
    check(d.lines.length === 4 && !d.playing, 'B: 4 lines marked by holding MARK LINE (one undone), clip paused', d.lines);
    const errsT = d.lines.map((L, i) => [L.start - (kept[i][0] - 0.15), L.end - (kept[i][1] - 0.15)]);
    check(errsT.every((e) => Math.abs(e[0]) < 0.12 && Math.abs(e[1]) < 0.12), 'B: marks follow the presses (0.15 s earlier for reaction time)', { lines: d.lines, presses: kept });
    check(d.lines.map((L) => L.spk).join('') === '0101', 'B: new lines alternate Speaker 1 / Speaker 2', d.lines.map((L) => L.spk));
    check(d.lines[0].start < 2.2 && d.lines[1].start - d.lines[0].end < 0.6 && d.lines[1].start - d.lines[0].end > 0, 'B: tight timing: line 1 starts at ' + f3(d.lines[0].start) +
      ' s, the gap to line 2 is ' + f3(d.lines[1].start - d.lines[0].end) + ' s');
    await page.tap('#clipLines > li:nth-child(3) .spk-chip');
    d = await cs(page);
    check(d.lines[2].spk === 1, 'B: one tap on a line\'s speaker switches it', d.lines[2]);
    await page.fill('#clipLines > li:nth-child(1) .cl-text', 'Is this thing on?');
    await page.press('#clipLines > li:nth-child(1) .cl-text', 'Enter');
    const linesB = (await cs(page)).lines;

    await page.tap('#cStart');
    await screenIs(page, 'booth');
    let c = await cl(page);
    check(c.lines.length === 4 && c.offset === 0 && c.lines[0].text === 'Is this thing on?' && c.lines[1].text === '(say their line!)', 'B: booth opened; a line without text says "(say their line!)"', c.lines);
    await sleep(400);
    const pb = await page.evaluate(() => ({ l: window.__px('monCv', 0.1, 0.5), r: window.__px('monCv', 0.9, 0.5), m: window.__px('monCv', 0.5, 0.5) }));
    check(pb.l < 30 && pb.r < 30 && pb.m > 100, 'B: pillarboxed on the booth monitor too', pb);

    // every line with the (fake) microphone
    for (let i = 0; i < c.lines.length; i++) {
      await page.evaluate((k) => DB.game.selectLine(k), i);
      await page.tap('#btnRecord');
      await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 15000 });
      if (i === 0) {
        const x = await page.evaluate(() => ({ t: DB.debug.sceneTime(), c: DB.debug.clip() }));
        check(x.t != null && x.t >= -0.01 && x.c.providerTime >= 0 && x.c.providerTime < c.lines[0].start, 'B: line 1 (at ' + c.lines[0].start + ' s) gets a shortened pre-roll from 0 (scene time ' + f3(x.t) + ')', x);
      }
      await waitTake(page, i);
    }
    const takes = await page.evaluate(() => [0, 1, 2, 3].map((i) => DB.debug.take(i)));
    // the fake mic buzzes on and off regardless of the cue, so scores are low; what matters is that the voice was heard
    check(takes.every((t) => t && t.mode === 'mic' && typeof t.score === 'number' && t.stamp !== 'DEAD AIR' && t.coverage > 0.3),
      'B: all 4 lines recorded with the mic and scored (scores ' + takes.map((t) => t && t.score).join(', ') + '; voice heard in ' +
      takes.map((t) => t && Math.round(t.coverage * 100) + '%').join(', ') + ' of the cue windows)', takes);

    await page.tap('#btnPremiere');
    await screenIs(page, 'premiere');
    await page.waitForFunction(() => { const c = DB.debug.clip(); return c && c.premiere === 'live'; }, null, { timeout: 15000 });
    await sleep(1500);
    c = await cl(page);
    check(c.providerPlaying && Math.abs(c.drift) < 0.15, 'B: the premiere plays the clip in sync (drift ' + f3(c.drift) + ')', c);
    await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 40000 });
    await sleep(600);
    const res = await page.evaluate(() => DB.debug.lastResult());
    check(res && /^[SABCD]$/.test(res.grade), 'B: results: grade ' + (res && res.grade) + ' (' + (res && res.score) + ')', res);
    const rl = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#resLines .rl-text'), (e) => e.textContent));
    check(rl.length === 4 && rl[0] === 'Is this thing on?' && rl[1] === '\u2026' && rl.every((t) => !/say their line/.test(t)),
      'B: results show a line left without text as "\u2026", not the booth\'s "(say their line!)" hint', rl);

    // reload: the same file restores its lines
    await page.reload();
    await enterMic(page);
    await page.tap('#yourClipCard');
    await page.setInputFiles('#fileInput', path.join(TMP, 'portrait.webm'));
    d = await waitReady(page);
    const wb = await page.evaluate(() => document.getElementById('clipNote').textContent);
    const same = d.lines.length === linesB.length && d.lines.every((L, i) => L.start === linesB[i].start && L.end === linesB[i].end && L.spk === linesB[i].spk && L.text === linesB[i].text);
    check(wb === 'Welcome back — restored 4 lines for this clip.' && d.restored === 4 && same, 'B: after a reload the same file says "' + wb + '" with the same lines', { d: d.lines, before: linesB });
    // the end was trimmed to 2 s after the last line for that dub, but the player never set it: the whole default
    // segment comes back, so a line marked later in the clip is still in the scene
    check(d.segStart === 0 && Math.abs(d.segEnd - 16) < 0.05, 'B: the restored segment is the whole clip again (' + f3(d.segEnd) + ' s), not the end trimmed for the last dub', [d.segStart, d.segEnd]);
    await page.evaluate(() => DB.clipSetup._addLine(13.0, 14.2, 0, 'A later line'));
    const ftB = await page.evaluate(() => ({ foot: document.getElementById('clipFoot').textContent, sub: document.getElementById('cStartSub').textContent }));
    check(ftB.foot === '5 lines in the segment' && /^5 lines \u00b7 1[56]\.\d s$/.test(ftB.sub), 'B: a line marked after the last dub\'s end counts: "' + ftB.foot + '", "' + ftB.sub + '"', ftB);
  } catch (e) {
    fail('B: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await errShot(page, 'B');
  }
  noErrors(errs, 'B');
  await ctx.close();
  await browser.close();
}

/* ================================================================== */
/* C: YouTube through the (mock) official IFrame API, http://          */
/* ================================================================== */
async function phaseC(browser) {
  console.log('\nC: YouTube (mock IFrame Player API at its real URL), 1280x800, http://');
  const ctx = await mockContext(browser, { viewport: { width: 1280, height: 800 } }, { mode: 'babble', volume: 1 },
    { durations: { [FEAT0]: 12, abcdefghijk: 300, [END_ID]: 6 }, errors: { errEmbed150: 150 } });
  const page = await ctx.newPage();
  const errs = watch(page, 'C', ctx._blocked);
  try {
    const thumbReqs = [];
    page.on('request', (r) => { if (/^https:\/\/i\.ytimg\.com\//.test(r.url())) thumbReqs.push(r.url()); });
    await page.goto(HTTP());
    await enterBabble(page);
    await sleep(1200);
    const th0 = await page.evaluate(() => ({ top: document.getElementById('famous').getBoundingClientRect().top, vh: innerHeight,
      badges: Array.from(document.querySelectorAll('.fs-badge')).map((b) => b.textContent) }));
    check(th0.top > th0.vh && thumbReqs.length === 0, 'C: just opening the shelf requests no thumbnails while Famous scenes is below the fold', { top: th0.top, requests: thumbReqs.length });
    check(th0.badges.length === 16 && th0.badges.every((b) => b === 'Mark lines first (1 min)'), 'C: over http every Famous card says "Mark lines first (1 min)"', th0.badges.slice(0, 2));
    await page.click('#jumpFamous');
    await page.waitForFunction(() => document.querySelectorAll('.fs-window.has-thumb').length >= 1, null, { timeout: 8000 }).catch(() => {});
    const th = await page.evaluate(() => ({ thumbs: document.querySelectorAll('.fs-window.has-thumb').length, srcs: Array.from(document.querySelectorAll('.fs-thumb')).map((i) => i.getAttribute('src')), local: !document.getElementById('famousLocal').hidden }));
    check(th.thumbs >= 1 && !th.local && th.srcs.length === 16 && th.srcs.every((s) => /^https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/mqdefault\.jpg$/.test(s)),
      'C: "Famous scenes ↓" scrolls there and the cards then load YouTube thumbnails (i.ytimg.com/vi/<id>/mqdefault.jpg)', th);
    await page.evaluate(() => window.scrollTo(0, 0));

    // link forms
    await page.click('#yourClipCard');
    await screenIs(page, 'clip');
    const forms = [
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=abc&pp=ygU', 'YouTube video'],
      ['youtu.be/dQw4w9WgXcQ?t=42', 'YouTube video'],
      ['https://www.youtube.com/shorts/aBcDeFgHiJk?feature=share', 'YouTube Short'],
      ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&index=2', 'YouTube video'],
      ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube video'],
      ['https://www.youtube.com/embed/dQw4w9WgXcQ?start=7', 'YouTube video'],
      ['https://www.youtube.com/live/dQw4w9WgXcQ?si=x', 'YouTube video'],
      ['Watch this! https://youtu.be/dQw4w9WgXcQ', 'YouTube video'],
      ['dQw4w9WgXcQ', 'YouTube video'],
    ];
    const seen = [];
    for (const [link, what] of forms) {
      await page.fill('#linkInput', link);
      await page.click('#linkLoad');
      const s = await page.evaluate(() => document.getElementById('linkStatus').textContent);
      seen.push(s);
      if (!check(s.indexOf('Recognised: ' + what) === 0, 'C: "' + link + '" -> ' + s)) break;
    }
    await page.fill('#linkInput', 'https://www.youtube.com/watch?v=abcdefghijk&t=1m5s');
    await page.click('#linkLoad');
    let d = await waitReady(page);
    check(d.status === 'ready' && d.kind === 'youtube' && d.segStart === 65 && d.segEnd === 110 && d.duration === 300, 'C: t=1m5s becomes the segment start (65 s .. 110 s of a 300 s video)', d);
    await sleep(100);
    const af = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check(af === 'clipMon', 'C: once a link has loaded, the preview has the keyboard focus (so Space, M and Enter work at once)', af);
    // Enter there means Start dubbing (on a focused Play button it used to play the clip instead)
    await page.keyboard.press('Enter');
    await sleep(200);
    const en = await page.evaluate(() => ({ screen: DB.debug.state().screen, playing: DB.debug.clipSetup().playing, sub: document.getElementById('cStartSub').textContent,
      note: document.getElementById('clipNote').textContent, ae: document.activeElement && document.activeElement.id }));
    check(en.screen === 'clip' && !en.playing && en.sub === 'Mark a line first' && /Mark at least one line first/.test(en.note) && en.ae === 'clipMon',
      'C: Enter right after the link loads is Start dubbing (no lines yet, so it says to mark one), not Play', en);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => DB.debug.clipSetup().playing, null, { timeout: 8000 });
    await page.keyboard.press('Space');
    check(!(await cs(page)).playing, 'C: Space on the focused preview plays and pauses the clip');
    for (const bad of ['https://www.youtube.com/playlist?list=PL123', 'https://www.youtube.com/@SomeChannel', 'https://vimeo.com/123456', '']) {
      await page.fill('#linkInput', bad);
      await page.click('#linkLoad');
      const s = await page.evaluate(() => ({ t: document.getElementById('linkStatus').textContent, err: document.getElementById('linkStatus').classList.contains('is-err') }));
      check(s.err && s.t.length > 10 && !/Recognised/.test(s.t), 'C: "' + bad + '" is refused: ' + s.t);
    }
    await page.click('#clipBack');
    await screenIs(page, 'reels');
    await sleep(200);
    let left = await nothingLeft(page);
    const yp = await ytPlayer(page, 'abcdefghijk');
    check(clean(left) && yp && yp.destroyed, 'C: back on the shelf the YouTube player is destroyed', { left, calls: yp && yp.calls.slice(-4) });

    // a Famous scene without lines -> the setup, with its player loaded
    await page.click('.fs-card[data-yt="' + FEAT0 + '"]');
    await screenIs(page, 'clip');
    d = await waitReady(page);
    const created = await page.evaluate(() => window.__ytMock.created.slice(-1).map((c) => ({ id: c.videoId, vars: c.opts.playerVars, host: c.opts.host }))[0]);
    check(d.status === 'ready' && d.kind === 'youtube' && d.title === 'Do You Know the Muffin Man?' && d.duration === 12 && d.key === 'yt:' + FEAT0,
      'C: the Famous card opens the setup with its YouTube player loaded', d);
    check(created && created.id === FEAT0 && created.host === 'https://www.youtube.com' && created.vars.controls === 0 && created.vars.playsinline === 1 &&
      created.vars.disablekb === 1 && created.vars.rel === 0 && created.vars.origin === 'http://127.0.0.1:' + PORT, 'C: YT.Player made with the spec\'s playerVars and origin', created);
    await sleep(300);
    const pos = (target) => page.evaluate((t) => {
      const a = document.getElementById('embedHost').getBoundingClientRect(), g = document.getElementById(t).getBoundingClientRect();
      const f = document.querySelector('#embedHost iframe');
      return { dx: Math.abs(a.left - g.left) + Math.abs(a.top - g.top) + Math.abs(a.width - g.width) + Math.abs(a.height - g.height),
        top: (document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2) || {}).id || '', iframe: !!f, pe: f && getComputedStyle(f).pointerEvents };
    }, target);
    let p = await pos('clipGlass');
    check(p.dx < 1.5 && p.top === 'clipCv' && p.iframe && p.pe === 'none', 'C: the player fills the preview monitor, under its canvas, pointer-events none', p);

    // mark three lines with M
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Space');
    await page.waitForFunction(() => DB.debug.clipSetup().playing, null, { timeout: 8000 });
    for (const [a, z] of [[1.0, 2.6], [3.3, 4.6], [5.5, 6.8]]) {
      await waitClipTime(page, a);
      await page.keyboard.down('m');
      await waitClipTime(page, z);
      await page.keyboard.up('m');
    }
    await page.keyboard.press('Space');
    d = await cs(page);
    check(d.lines.length === 3 && d.lines.every((L) => L.end - L.start > 1) && d.lines.map((L) => L.spk).join('') === '010', 'C: three lines marked with M on the YouTube clip', d.lines);
    // Esc while the preview plays stops it and stays on the setup (a second Esc would leave)
    await page.keyboard.press('Space');
    await page.waitForFunction(() => DB.debug.clipSetup().playing, null, { timeout: 8000 });
    await page.keyboard.press('Escape');
    await sleep(300);
    const esc = await page.evaluate(() => ({ screen: DB.debug.state().screen, playing: DB.debug.clipSetup().playing, lines: DB.debug.clipSetup().lines.length }));
    const escP = await ytPlayer(page, FEAT0);
    check(esc.screen === 'clip' && !esc.playing && escP.state === 2 && esc.lines === 3, 'C: Esc while the preview plays pauses it and stays on the setup', { esc, state: escP.state });
    await page.fill('#clipLines > li:nth-child(1) .cl-text', 'Do you know the muffin man?');
    await page.press('#clipLines > li:nth-child(1) .cl-text', 'Enter');
    await page.focus('#clipMon');
    await page.keyboard.press('Enter'); // Start dubbing
    await screenIs(page, 'booth');
    await sleep(300);
    let c = await cl(page);
    check(c.kind === 'youtube' && c.embed && c.sceneId === 'clip:yt:' + FEAT0 && c.lines.length === 3 && c.audioMode === 'duck', 'C: the booth opens on clip:yt:' + FEAT0, c);
    const lastEnd = Math.max.apply(null, c.lines.map((L) => L.end));
    const trimToast = await page.evaluate(() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; });
    check(Math.abs(c.duration - (lastEnd + 2)) < 0.06 && c.duration < 11 && /2 s after your last line/.test(trimToast),
      'C: the segment end was never set, so the scene ends 2 s after the last line (' + f3(c.duration) + ' s of 12), and a toast says so', { dur: c.duration, lastEnd, toast: trimToast });
    p = await pos('monGlass');
    check(p.dx < 1.5 && p.top === 'monCv', 'C: in the booth the player sits exactly under the monitor canvas', p);

    // spy on the provider's audio calls
    await page.evaluate(() => {
      const prov = DB.clipSetup.active();
      const orig = prov.setAudio;
      window.__aud = [];
      prov.setAudio = function (v) { window.__aud.push({ v, ph: DB.debug.phase(), t: DB.debug.sceneTime() }); return orig.apply(this, arguments); };
    });
    // rehearse
    await page.keyboard.press('p');
    await page.waitForFunction(() => DB.debug.phase() === 'rehearse' && DB.debug.sceneTime() > 0.5, null, { timeout: 10000 });
    const rd = [];
    for (let i = 0; i < 15; i++) { rd.push((await cl(page)).drift); await sleep(120); }
    let m = await ytPlayer(page, FEAT0);
    let aud = await page.evaluate(() => window.__aud.splice(0));
    check(aud.length && aud.some((a) => a.v === 1) && aud.filter((a) => a.ph === 'rehearse').every((a) => a.v === 1) && !m.muted && m.vol === 100 && m.state === 1,
      'C: rehearse plays the YouTube player at full volume (setAudio(1), unmuted, volume 100)', { aud: aud.slice(0, 5), m: { muted: m.muted, vol: m.vol, state: m.state } });
    check(maxAbs(rd) < 0.25, 'C: rehearse: the scene clock follows the player (max drift ' + f3(maxAbs(rd)) + ' s)', rd);
    await page.keyboard.press('Escape');
    await waitIdle(page);
    await sleep(200);
    check((await ytPlayer(page, FEAT0)).state === 2, 'C: stopping the rehearsal pauses the player');

    // takes
    const scores = await babbleAll(page, 'C', {
      duringTake: async () => {
        const x = await ytPlayer(page, FEAT0);
        const cc = await cl(page);
        check(x.muted && x.state === 1 && cc.audioLevel === 0 && Math.abs(cc.drift) < 0.25, 'C: during a take the player plays muted (drift ' + f3(cc.drift) + ')', { m: x.muted, s: x.state, c: cc });
      },
    });
    aud = await page.evaluate(() => window.__aud.splice(0));
    check(aud.filter((a) => a.ph === 'take' || a.ph === 'cueing').every((a) => a.v === 0) && aud.some((a) => a.v === 0), 'C: takes set the clip sound to 0 (setAudio(0))', aud.slice(0, 6));
    check(scores.every((s) => s > 70), 'C: all 3 lines recorded (' + scores.join(', ') + ')', scores);

    // premiere: mute / setVolume ducking, scene clock follows the player
    await page.click('#btnPremiere');
    await screenIs(page, 'premiere');
    await page.waitForFunction(() => { const c = DB.debug.clip(); return c && c.premiere === 'live'; }, null, { timeout: 15000 });
    p = await pos('cinema');
    check(p.dx < 1.5 && p.top === 'premCv', 'C: in the premiere the player sits under the cinema canvas', p);
    const sm = await samplePremiere(page, null, { kind: 'yt' });
    const { lines, duration: cDur, offset: cOff } = await cl(page);
    // while the scene runs (the premiere's outro follows it, with the clip holding its last frame)
    const live = sm.filter((s) => s.prem === 'live' && s.t != null && s.t > 0.3 && s.t < cDur - 0.2 && !s.done);
    const ins = live.filter((s) => duckZone(lines, s.t, 0.12) === 'in'), outs = live.filter((s) => duckZone(lines, s.t, 0.12) === 'out');
    check(ins.length > 15 && ins.every((s) => s.muted === true && s.level === 0), 'C: premiere: muted inside every line window (' + ins.length + ' samples)', ins.filter((s) => !(s.muted === true && s.level === 0)).slice(0, 3));
    check(outs.length > 5 && outs.every((s) => s.muted === false && s.vol === 100 && s.level === 1), 'C: premiere: unmuted at volume 100 between the lines (' + outs.length + ' samples)', outs.filter((s) => !(s.muted === false && s.vol === 100 && s.level === 1)).slice(0, 3));
    const pd = live.filter((s) => s.drift != null).map((s) => s.drift);
    check(pd.length > 40 && maxAbs(pd) < 0.25, 'C: premiere: the scene clock follows the player time (max |player - scene| ' + f3(maxAbs(pd)) + ' s)', pd.filter((x) => Math.abs(x) >= 0.25).slice(0, 5));
    const ctail = sm.filter((s) => s.prem === 'live' && s.t != null && s.t > cDur + 0.3 && !s.done);
    check(ctail.length > 5 && ctail.every((s) => !s.playing && s.pt != null && s.pt - cOff <= cDur + 0.15),
      'C: premiere: after the scene\'s end the player holds at the segment end (' + ctail.length + ' samples in the outro)', ctail.filter((s) => s.playing || s.pt - cOff > cDur + 0.15).slice(0, 3));
    aud = await page.evaluate(() => window.__aud.splice(0));
    const calls = (await ytPlayer(page, FEAT0)).calls;
    check(calls.indexOf('mute') >= 0 && calls.indexOf('unMute') >= 0 && calls.indexOf('setVolume') >= 0, 'C: ducking went through the player\'s mute / unMute / setVolume');
    await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 30000 });
    await sleep(600);
    const res = await page.evaluate(() => DB.debug.lastResult());
    const sv = await page.evaluate(() => ({ save: document.getElementById('btnSave').offsetParent !== null && !document.getElementById('btnSave').hidden, note: document.getElementById('resNote').textContent }));
    check(res && /^[SABCD]$/.test(res.grade), 'C: results: grade ' + (res && res.grade) + ' (' + (res && res.score) + ')', res);
    check(!sv.save && /YouTube/.test(sv.note) && /can't be recorded/.test(sv.note), 'C: Save video is hidden, with the reason: "' + sv.note + '"', sv);
    check((await ytPlayer(page, FEAT0)).state !== 1, 'C: the player is paused after the premiere');

    // the card is now Ready, and opens straight in the booth
    await page.click('#btnReels');
    await screenIs(page, 'reels');
    await sleep(200);
    left = await nothingLeft(page);
    check(clean(left), 'C: leaving to the shelf destroys the player (no iframe left)', left);
    const card = await page.evaluate((id) => { const b = document.querySelector('.fs-card[data-yt="' + id + '"]'); return { badge: b.querySelector('.fs-badge').textContent, best: b.querySelector('.reel-best').textContent }; }, FEAT0);
    check(card.badge === 'Ready' && card.best === res.grade, 'C: the Famous card now says "Ready" with the best grade ' + card.best, card);
    // the end was never set by the player: saved untrimmed and flagged, so it's trimmed again on every start
    const rec0 = await page.evaluate((k) => { try { return JSON.parse(localStorage.getItem('dubbooth.clip.' + k)); } catch (e) { return null; } }, 'yt:' + FEAT0);
    check(rec0 && rec0.segAuto === true && rec0.segStart === 0 && rec0.segEnd === 12 && rec0.lines.length === 3,
      'C: the saved setup keeps the untrimmed segment end (12 s) and that the player never set it', rec0 && { segAuto: rec0.segAuto, seg: [rec0.segStart, rec0.segEnd] });
    // (a note another clip left behind: loading a clip must clear it, even when it goes straight to the booth)
    await page.evaluate(() => { const n = document.getElementById('clipNote'); n.textContent = 'None of your saved lines are inside the segment.'; n.classList.add('is-warn'); });
    await page.click('.fs-card[data-yt="' + FEAT0 + '"]');
    await screenIs(page, 'booth', 15000);
    c = await cl(page);
    check(c.lines.length === 3 && c.lines[0].text === 'Do you know the muffin man?' && c.kind === 'youtube', 'C: a Ready Famous scene goes straight to the booth with its lines', c.lines);
    const lastEnd2 = Math.max.apply(null, c.lines.map((L) => L.end));
    check(Math.abs(c.duration - (lastEnd2 + 2)) < 0.06, 'C: straight to the booth, the scene still ends 2 s after the last line (' + f3(c.duration) + ' s, not the whole 12 s)', { dur: c.duration, lastEnd2 });
    await page.click('#btnEditLines');
    await screenIs(page, 'clip');
    d = await cs(page);
    check(d.lines.length === 3 && d.segEnd === 12, 'C: Edit lines goes back to its setup, with the whole default segment again (lines marked later still count)', { n: d.lines.length, segEnd: d.segEnd });
    const nt = await page.evaluate(() => ({ text: document.getElementById('clipNote').textContent, warn: document.getElementById('clipNote').classList.contains('is-warn') }));
    check(!/saved lines/.test(nt.text) && !nt.warn, 'C: no stale note from an earlier clip after the direct start ("' + nt.text + '")', nt);

    // a clip whose segment ends at the video's own end (the default for clips up to 90 s): the player is paused a
    // little before it, so it never reaches ENDED (YouTube's end screen with suggested videos in the monitor)
    await page.fill('#linkInput', 'https://youtu.be/' + END_ID);
    await page.click('#linkLoad');
    d = await waitReady(page);
    check(d.status === 'ready' && d.duration === 6 && d.segEnd === 6, 'C: a 6 s video gets the whole clip as its segment', d);
    await page.evaluate(() => DB.clipSetup._addLine(3.6, 5.8, 0, 'Right at the end'));
    const sub6 = await page.evaluate(() => document.getElementById('cStartSub').textContent);
    check(sub6 === '1 line \u00b7 6.0 s', 'C: Start dubbing says "' + sub6 + '" (a short segment\'s length is not zero-padded)', sub6);
    const endRun = async (label, start, isOn) => {
      const n0 = (await ytPlayer(page, END_ID)).states.length;
      await start();
      await page.waitForFunction(isOn, null, { timeout: 10000 });
      let maxT = 0;
      for (let i = 0; i < 200; i++) {
        const x = await page.evaluate(() => { const p = DB.clipSetup.active(); return { t: p ? p.time() : 0, on: p ? p.playing() : false }; });
        maxT = Math.max(maxT, x.t);
        if (!(await page.evaluate(isOn))) break;
        await sleep(40);
      }
      await sleep(500);
      const yp6 = await ytPlayer(page, END_ID);
      const st = yp6.states.slice(n0);
      check(st.indexOf(0) < 0 && yp6.state === 2 && maxT < 6 - 0.1 && yp6.media < 6 - 0.1,
        'C: ' + label + ' pauses the player before its end (furthest ' + f3(maxT) + ' s of 6; states ' + st.join(',') + ', never 0 = ENDED)', { st, state: yp6.state, maxT, media: yp6.media });
    };
    await endRun('the setup preview (Play from start)', () => page.click('#cFromStart'), () => DB.debug.clipSetup().playing);
    await page.focus('#clipMon');
    await page.keyboard.press('Enter');
    await screenIs(page, 'booth');
    c = await cl(page);
    check(c.duration === 6, 'C: the scene ends with the video (last line + 2 s is past its end)', c.duration);
    await endRun('rehearse', () => page.keyboard.press('p'), () => DB.debug.phase() === 'rehearse' || DB.debug.phase() === 'cueing');
    await page.click('#btnEditLines');
    await screenIs(page, 'clip');

    // error 150 (on a small phone-sized window: the card with the reason and Try again sits below the ways in)
    await page.setViewportSize({ width: 360, height: 640 });
    await page.fill('#linkInput', 'https://youtu.be/errEmbed150');
    await page.click('#linkLoad');
    d = await waitReady(page);
    await sleep(150);
    const em = await page.evaluate(() => { const r = document.getElementById('clipMsgCard').getBoundingClientRect(); return { link: document.getElementById('linkStatus').textContent,
      msg: document.getElementById('clipMsg').textContent, top: r.top, bottom: r.bottom, vh: innerHeight, ae: document.activeElement && document.activeElement.id }; });
    check(d.status === 'error' && /owner doesn't allow it to be played inside other sites/.test(em.link) && /owner doesn't allow it to be played inside other sites/.test(em.msg), 'C: error 150 -> "' + em.msg + '" (also under the link)', em);
    check(em.top >= 0 && em.bottom <= em.vh && em.ae === 'clipRetry', 'C: at 360x640 the error card is scrolled into view and Try again has the focus', em);
    await page.setViewportSize({ width: 1280, height: 800 });
    const ec = await page.evaluate(() => ({ card: !document.getElementById('clipMsgCard').hidden, acts: !document.getElementById('clipMsgActs').hidden,
      retry: !!document.getElementById('clipRetry').offsetParent, other: !!document.getElementById('clipOther').offsetParent,
      work: !!document.getElementById('clipWork').offsetParent, frames: document.querySelectorAll('#embedHost iframe').length, made: window.__ytMock.created.length }));
    check(ec.card && ec.acts && ec.retry && ec.other && !ec.work && !ec.frames, 'C: the error is one card with Try again / Pick another clip, the dead preview is hidden and no player is left', ec);
    await page.click('#clipRetry');
    d = await waitReady(page);
    const made2 = await page.evaluate(() => window.__ytMock.created.length);
    check(d.status === 'error' && made2 === ec.made + 1, 'C: Try again loads the clip once more (and fails the same way)', { status: d.status, made: made2 });
    await page.click('#clipOther');
    await sleep(150);
    const po = await page.evaluate(() => ({ card: !document.getElementById('clipMsgCard').hidden, link: document.getElementById('linkInput').value, focus: document.activeElement && document.activeElement.id }));
    check(!po.card && po.link === '' && po.focus === 'linkInput', 'C: Pick another clip clears the card and puts the cursor in an empty link field', po);
    await page.click('#clipBack');
    await screenIs(page, 'reels');
    check(clean(await nothingLeft(page)), 'C: nothing left over after the failed clip');
  } catch (e) {
    fail('C: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await errShot(page, 'C');
  }
  noErrors(errs, 'C');
  await ctx.close();

  // the IFrame API can't be reached: blocked (fails fast) / hangs (10 s timeout)
  for (const how of ['blocked', 'hangs']) {
    const ctx2 = await mockContext(browser, { viewport: { width: 1280, height: 800 } }, { mode: 'babble', volume: 1 });
    const hung = [];
    await ctx2.route('https://www.youtube.com/iframe_api', (route) => { if (how === 'blocked') route.abort('internetdisconnected'); else hung.push(route); });
    const page2 = await ctx2.newPage();
    const errs2 = watch(page2, 'C-' + how, ['https://www.youtube.com/iframe_api']);
    try {
      await page2.goto(HTTP());
      await enterBabble(page2);
      await page2.click('#yourClipCard');
      await page2.fill('#linkInput', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      const t0 = Date.now();
      await page2.click('#linkLoad');
      const d2 = await waitReady(page2, 16000);
      const secs = (Date.now() - t0) / 1000;
      const m2 = await page2.evaluate(() => document.getElementById('clipMsg').textContent);
      check(d2.status === 'error' && m2 === "Can't reach YouTube — check your internet connection." && (how === 'blocked' ? secs < 4 : secs > 9 && secs < 13),
        'C: the YouTube API ' + (how === 'blocked' ? 'is blocked' : 'never answers') + ' -> "' + m2 + '" after ' + secs.toFixed(1) + ' s', d2);
      if (how === 'blocked') {
        // the reason sits under the pasted link too, and Try again has the focus
        const lk = await page2.evaluate(() => ({ link: document.getElementById('linkStatus').textContent, ae: document.activeElement && document.activeElement.id }));
        check(lk.link === "Can't reach YouTube — check your internet connection." && lk.ae === 'clipRetry', 'C: a pasted link that fails: the reason under the link field, focus on Try again', lk);
        // a Famous scene that fails: nothing was pasted, so the link field's status stays as it was; the card names the scene
        await page2.click('#clipOther');
        await page2.click('#clipBack');
        await screenIs(page2, 'reels');
        await page2.click('.fs-card[data-yt="' + FEAT0 + '"]');
        await screenIs(page2, 'clip');
        const d3 = await waitReady(page2, 8000);
        const fe = await page2.evaluate(() => ({ link: document.getElementById('linkStatus').textContent, err: document.getElementById('linkStatus').classList.contains('is-err'),
          msg: document.getElementById('clipMsg').textContent, ae: document.activeElement && document.activeElement.id }));
        check(d3.status === 'error' && !fe.err && !/didn't load/.test(fe.link) && /^Couldn't load "Do You Know the Muffin Man\?"\. Can't reach YouTube/.test(fe.msg) && fe.ae === 'clipRetry',
          'C: a Famous scene that fails says so on the card ("' + fe.msg + '"), not under the empty link field; Try again has the focus', fe);
        // offline over http://: the panel says so, without telling the player to start a server they already run
        await page2.click('#clipOther');
        await ctx2.setOffline(true);
        await page2.fill('#linkInput', 'https://youtu.be/BDuZqYeNiOA');
        await page2.click('#linkLoad');
        await sleep(150);
        const off = await page2.evaluate(() => ({ link: document.getElementById('linkStatus').textContent, head: document.getElementById('envHead').textContent,
          steps: !document.getElementById('envSteps').hidden, panel: !document.getElementById('envPanel').hidden, msg: document.getElementById('envMsg').textContent }));
        check(off.panel && off.head === "You're offline" && !off.steps && /offline/.test(off.msg) && /you seem to be offline/.test(off.link) && !/local server/.test(off.link + off.head + off.msg),
          'C: offline: "' + off.head + '" / "' + off.link + '" (no local-server steps)', off);
        await ctx2.setOffline(false);
      }
    } catch (e) {
      fail('C-' + how + ': ' + (e && e.message ? e.message.split('\n')[0] : e));
      await errShot(page2, 'C-' + how);
    }
    // a failed script load logs a console error in Chromium: that one is expected here
    noErrors(errs2.filter((e) => !/iframe_api|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e)), 'C-' + how);
    hung.forEach((r) => r.abort().catch(() => {}));
    await ctx2.close();
  }
}

/* ================================================================== */
/* D: TikTok through the (mock) official player v1, http://           */
/* ================================================================== */
async function phaseD(browser) {
  console.log('\nD: TikTok (mock player v1 page at https://www.tiktok.com), 1280x800, http://');
  const ctx = await mockContext(browser, { viewport: { width: 1280, height: 800 } }, { mode: 'babble', volume: 1 });
  await ctx.route('https://evil.example/**', (route) => route.fulfill({
    status: 200, contentType: 'text/html',
    body: '<script>parent.postMessage({type:"onError","x-tiktok-player":true,value:{code:1}},"*");' +
      'parent.postMessage(JSON.stringify({type:"onCurrentTime","x-tiktok-player":true,value:{currentTime:500,duration:900}}),"*");</script>',
  }));
  const page = await ctx.newPage();
  const errs = watch(page, 'D', ctx._blocked);
  const ttFrame = () => page.frames().find((f) => /^https:\/\/www\.tiktok\.com\/player\/v1\//.test(f.url()));
  try {
    await page.goto(HTTP());
    await enterBabble(page);
    await page.click('#yourClipCard');
    for (const sl of ['https://vm.tiktok.com/ZMabc1234/', 'https://vt.tiktok.com/ZSxyz987/']) {
      await page.fill('#linkInput', sl);
      await page.click('#linkLoad');
      const s = await page.evaluate(() => document.getElementById('linkStatus').textContent);
      check(/short link/.test(s) && /\/video\//.test(s) && (await cs(page)) === null, 'D: ' + sl + ' -> "' + s + '"');
    }
    await page.fill('#linkInput', 'https://www.tiktok.com/@some.one/video/' + TT_ID + '?is_from_webapp=1&lang=en');
    await page.click('#linkLoad');
    const rec = await page.evaluate(() => document.getElementById('linkStatus').textContent);
    check(/^Recognised: TikTok video/.test(rec), 'D: the TikTok link is recognised: ' + rec);
    let d = await waitReady(page, 25000);
    check(d.status === 'ready' && d.kind === 'tiktok' && d.duration === 12.5 && d.key === 'tt:' + TT_ID && d.segStart === 0 && d.segEnd === 12.5,
      'D: the TikTok player loads; duration 12.5 s from onCurrentTime', d);
    const fr = ttFrame();
    const ts = fr ? await fr.evaluate(() => window.__state) : null;
    const src = await page.evaluate(() => { const f = document.querySelector('#embedHost iframe'); return f ? f.getAttribute('src') : null; });
    check(src === 'https://www.tiktok.com/player/v1/' + TT_ID + '?controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0',
      'D: the official player v1 iframe with the spec\'s parameters', src);
    const rv = ts ? ts.received : [];
    const iP = rv.indexOf('play'), iPause = rv.indexOf('pause'), iSeek = rv.indexOf('seekTo:0');
    check(ts && rv.indexOf('mute') >= 0 && rv.indexOf('mute') < iP && iP < iPause && iPause < iSeek && ts.state === 2 && ts.started,
      'D: startup dance: mute + play, wait for time, then pause + seekTo 0 (' + rv.slice(0, 8).join(', ') + ')', ts);
    const am = await page.evaluate(() => ({ low: document.querySelector('input[name="amode"][value="low"]').disabled, note: document.getElementById('amodeNote').textContent, mode: document.querySelector('input[name="amode"]:checked').value }));
    check(am.low && /TikTok/.test(am.note) && /only mute/.test(am.note) && am.mode === 'duck', 'D: "Low" is unavailable for TikTok, explained: ' + am.note, am);

    // messages from elsewhere are ignored
    await page.evaluate(() => {
      window.postMessage({ type: 'onError', 'x-tiktok-player': true, value: { code: 1 } }, '*');
      window.postMessage(JSON.stringify({ type: 'onCurrentTime', 'x-tiktok-player': true, value: { currentTime: 300, duration: 900 } }), '*');
      const f = document.createElement('iframe');
      f.src = 'https://evil.example/frame.html';
      f.id = 'evilFrame';
      document.body.appendChild(f);
    });
    await sleep(900);
    d = await cs(page);
    check(d.status === 'ready' && !d.error && d.time < 1 && d.duration === 12.5, 'D: messages from another origin / frame are ignored (no error, time ' + f3(d.time) + ')', d);
    await page.evaluate(() => document.getElementById('evilFrame').remove());

    // mark lines with M
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Space');
    await page.waitForFunction(() => DB.debug.clipSetup().playing, null, { timeout: 8000 });
    for (const [a, z] of [[1.0, 2.7], [3.6, 5.0]]) {
      await waitClipTime(page, a);
      await page.keyboard.down('m');
      await waitClipTime(page, z);
      await page.keyboard.up('m');
    }
    await page.keyboard.press('Space');
    d = await cs(page);
    check(d.lines.length === 2, 'D: two lines marked on the TikTok clip', d.lines);
    await page.click('#cStart');
    await screenIs(page, 'booth');
    let c = await cl(page);
    check(c.kind === 'tiktok' && c.embed && c.audioMode === 'duck' && c.sceneId === 'clip:tt:' + TT_ID, 'D: booth opened on clip:tt:' + TT_ID, c);
    const scores = await babbleAll(page, 'D', {
      duringTake: async () => {
        const mu = await ttFrame().evaluate(() => ({ muted: window.__state.muted, state: window.__state.state }));
        const cc = await cl(page);
        check(mu.muted && mu.state === 1 && cc.audioLevel === 0, 'D: during a take the TikTok player plays muted', { mu, level: cc.audioLevel });
      },
    });
    check(scores.every((s) => s > 70), 'D: both lines recorded (' + scores.join(', ') + ')', scores);

    await page.click('#btnPremiere');
    await screenIs(page, 'premiere');
    await page.waitForFunction(() => { const c = DB.debug.clip(); return c && c.premiere === 'live'; }, null, { timeout: 15000 });
    const sm = await samplePremiere(page, null, { frame: ttFrame() });
    const { lines, duration: dDur, offset: dOff } = await cl(page);
    // while the scene runs (the premiere's outro follows it, with the clip holding its last frame)
    const live = sm.filter((s) => s.prem === 'live' && s.t != null && s.t > 0.4 && s.t < dDur - 0.2 && !s.done);
    const ins = live.filter((s) => duckZone(lines, s.t, 0.2) === 'in'), outs = live.filter((s) => duckZone(lines, s.t, 0.2) === 'out');
    check(ins.length > 10 && ins.every((s) => s.muted === true), 'D: premiere: TikTok muted inside the line windows (' + ins.length + ' samples)', ins.filter((s) => !s.muted).slice(0, 3));
    check(outs.length > 10 && outs.every((s) => s.muted === false), 'D: premiere: unmuted between them (' + outs.length + ' samples)', outs.filter((s) => s.muted).slice(0, 3));
    const pd = live.filter((s) => s.drift != null).map((s) => s.drift);
    check(pd.length > 30 && maxAbs(pd) < 0.3, 'D: premiere: the scene clock follows the player (max ' + f3(maxAbs(pd)) + ' s)', pd.filter((x) => Math.abs(x) >= 0.3).slice(0, 5));
    const dtail = sm.filter((s) => s.prem === 'live' && s.t != null && s.t > dDur + 0.3 && !s.done);
    check(dtail.length > 5 && dtail.every((s) => !s.playing && s.pt != null && s.pt - dOff <= dDur + 0.2),
      'D: premiere: after the scene\'s end the TikTok player holds at the segment end (' + dtail.length + ' samples in the outro)', dtail.filter((s) => s.playing || s.pt - dOff > dDur + 0.2).slice(0, 3));
    await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 30000 });
    await sleep(500);
    const sv = await page.evaluate(() => ({ save: document.getElementById('btnSave').offsetParent !== null && !document.getElementById('btnSave').hidden, note: document.getElementById('resNote').textContent }));
    check(!sv.save && /TikTok/.test(sv.note), 'D: no Save video for TikTok: "' + sv.note + '"', sv);
    await page.keyboard.press('Escape');
    await screenIs(page, 'reels');
    await sleep(300);
    const left = await nothingLeft(page);
    check(clean(left) && !ttFrame(), 'D: leaving destroys the TikTok player (iframe removed)', left);
  } catch (e) {
    fail('D: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await errShot(page, 'D');
  }
  noErrors(errs, 'D');
  const other = ctx._blocked.filter((u) => !/^https:\/\/evil\.example\//.test(u));
  check(!other.length, 'D: no request went anywhere but the stand-ins', other.slice(0, 5));
  await ctx.close();
}

/* ================================================================== */
/* E: file:// + a YouTube / TikTok link -> the local-server panel      */
/* ================================================================== */
async function phaseE(browser) {
  console.log('\nE: file:// + YouTube / TikTok -> the local-server panel');
  const ctx = await fileContext(browser, { viewport: { width: 1280, height: 800 } }, { mode: 'babble' });
  const page = await ctx.newPage();
  const errs = watch(page, 'E');
  const requests = [];
  page.on('request', (r) => { if (!/^(file|data|blob|about):/.test(r.url())) requests.push(r.url()); });
  try {
    await page.goto(INDEX);
    await enterBabble(page);
    await page.click('#yourClipCard');
    for (const link of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.tiktok.com/@a/video/' + TT_ID]) {
      await page.fill('#linkInput', link);
      await page.click('#linkLoad');
      await sleep(150);
      const env = await page.evaluate(() => ({ shown: !document.getElementById('envPanel').hidden, msg: document.getElementById('envMsg').textContent, panel: document.getElementById('envPanel').textContent, status: document.getElementById('linkStatus').textContent }));
      // one reason, then the steps once (start.bat / ./start.sh / localhost:8765 are in the steps, not repeated)
      check(env.shown && /opened straight from its folder/.test(env.msg) && !/start\.bat/.test(env.msg) && /start\.bat/.test(env.panel) && /\.\/start\.sh/.test(env.panel) &&
        /localhost:8765/.test(env.panel) && /Recognised a (YouTube|TikTok) link/.test(env.status),
        'E: ' + link.slice(0, 30) + '… from file:// -> "' + env.msg + '" + the steps', env);
      check((await cs(page)) === null, 'E: no player was created');
    }
    await page.click('#famousJump');
    await screenIs(page, 'reels');
    await page.click('.fs-card[data-yt="' + FEAT0 + '"]');
    await screenIs(page, 'clip');
    const env = await page.evaluate(() => ({ shown: !document.getElementById('envPanel').hidden, msg: document.getElementById('envMsg').textContent, panel: document.getElementById('envPanel').textContent,
      head: document.getElementById('envHead').textContent, steps: !document.getElementById('envSteps').hidden }));
    check(env.shown && /opened straight from its folder/.test(env.msg) && /localhost:8765/.test(env.panel) && env.steps && env.head === 'One step first: start the local server',
      'E: a Famous scene from file:// shows the same panel, with its heading and the steps', env);
    check(!requests.length, 'E: nothing was requested from the network', requests);
    check(clean(await nothingLeft(page)), 'E: no player left behind');
  } catch (e) {
    fail('E: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await errShot(page, 'E');
  }
  noErrors(errs, 'E');
  await ctx.close();
}

/* ================================================================== */
/* G: bonus, the real YouTube IFrame API through the proxy             */
/* ================================================================== */
async function phaseG() {
  console.log('\nG: bonus: the real YouTube IFrame API (through the proxy, if reachable)');
  if (!REAL_YT) { skip('G: REAL_YT=0'); return; }
  const proxy = process.env.https_proxy || process.env.HTTPS_PROXY;
  let browser = null;
  try {
    browser = await chromium.launch(proxy ? { args: ARGS, proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : { args: ARGS });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('dubbooth.settings', JSON.stringify({ mode: 'babble' })); } catch (e) { /* */ } });
    const page = await ctx.newPage();
    const errs = watch(page, 'G', null, true);
    await page.goto(HTTP());
    await enterBabble(page);
    await page.click('.fs-card[data-yt="' + FEAT0 + '"]');
    await screenIs(page, 'clip');
    const d = await waitReady(page, 45000);
    const src = await page.evaluate(() => { const f = document.querySelector('#embedHost iframe'); return f ? f.getAttribute('src') : ''; });
    if (d.status === 'ready') {
      check(d.duration > 0 && /^https:\/\/www\.youtube\.com\/embed\/mFl8nzZuExE\?/.test(src), 'G: real API: player ready, duration ' + f3(d.duration) + ' s, iframe ' + src.slice(0, 60) + '…', d);
    } else if (/Can't reach YouTube|didn't load in time/.test(d.error || '')) {
      skip('G: YouTube is not reachable from here (' + d.error + ')');
      await browser.close();
      browser = null;
      return;
    } else fail('G: the real player failed: ' + d.error);
    await page.click('#clipBack');
    await screenIs(page, 'reels');
    // the real player may log its own noise (blocked video hosts on this machine): only our own errors count
    const own = errs.filter((e) => /DUB BOOTH|pageerror/.test(e) && !/www-embed-player|youtube/i.test(e));
    noErrors(own, 'G');
  } catch (e) {
    skip('G: ' + (e && e.message ? e.message.split('\n')[0] : e));
  } finally {
    if (browser) await browser.close();
  }
}

/* ================================================================== */
/* S: screenshots at four sizes (SHOTS_DIR only)                       */
/* ================================================================== */
async function phaseS(browser) {
  console.log('\nS: screenshots -> ' + SHOTS);
  const sizes = [
    ['1280x800', { width: 1280, height: 800 }, false],
    ['390x844', { width: 390, height: 844 }, true],
    ['844x390', { width: 844, height: 390 }, true],
    ['360x640', { width: 360, height: 640 }, true],
  ];
  for (const [name, vp, touch] of sizes) {
    const opts = { viewport: vp, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch };
    // file://: shelf, setup (empty), local-server panel
    const fctx = await fileContext(browser, opts, { mode: 'babble' });
    let page = await fctx.newPage();
    let errs = watch(page, 'S' + name);
    try {
      await page.goto(INDEX);
      await enterBabble(page);
      await sleep(400);
      await shot(page, name + '-01-shelf-top');
      await page.evaluate(() => document.getElementById('yourClipCard').scrollIntoView({ block: 'start' }));
      await sleep(300);
      await shot(page, name + '-02-shelf-yourclip-famous-file');
      await page.click('#yourClipCard');
      await screenIs(page, 'clip');
      await sleep(300);
      await shot(page, name + '-03-setup-empty');
      await page.fill('#linkInput', 'https://youtu.be/dQw4w9WgXcQ');
      await page.click('#linkLoad');
      await sleep(250);
      await page.evaluate(() => document.getElementById('envPanel').scrollIntoView({ block: 'center' }));
      await sleep(200);
      await shot(page, name + '-04-setup-local-server-panel');
      check(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1), 'S ' + name + ': setup has no sideways scroll');
    } catch (e) {
      fail('S ' + name + ' (file): ' + (e && e.message ? e.message.split('\n')[0] : e));
      await errShot(page, 'S-' + name + '-file');
    }
    noErrors(errs, 'S' + name + ' file');
    await fctx.close();

    // http + stand-ins: shelf with thumbnails, setup with a file + lines, YouTube setup, booth take, premiere, results
    const ctx = await mockContext(browser, opts, { mode: 'babble', volume: 1 }, { durations: { [FEAT0]: 8 } });
    page = await ctx.newPage();
    errs = watch(page, 'S' + name, ctx._blocked);
    try {
      await page.goto(HTTP());
      await page.addStyleTag({ content: '.dbclip-embed iframe{background:linear-gradient(120deg,#244a7a,#7a2450)!important}' });
      await enterBabble(page);
      await page.waitForFunction(() => document.querySelectorAll('.fs-window.has-thumb').length >= 2, null, { timeout: 5000 }).catch(() => {});
      await page.evaluate(() => document.getElementById('famous').scrollIntoView({ block: 'start' }));
      await sleep(400);
      await shot(page, name + '-05-shelf-famous-http');
      await page.click('#yourClipCard');
      await screenIs(page, 'clip');
      await page.setInputFiles('#fileInput', path.join(TMP, 'box.webm'));
      await waitReady(page);
      await page.setInputFiles('#subsInput', SRT);
      await page.waitForFunction(() => DB.debug.clipSetup().lines.length >= 7, null, { timeout: 5000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(400);
      await shot(page, name + '-06-setup-file-lines');
      await page.evaluate(() => document.getElementById('clipLines').scrollIntoView({ block: 'center' }));
      await sleep(250);
      await shot(page, name + '-07-setup-file-lines-list');
      await page.click('#clipBack');
      await screenIs(page, 'reels');
      await page.click('.fs-card[data-yt="' + FEAT0 + '"]');
      await screenIs(page, 'clip');
      await waitReady(page);
      await page.evaluate(() => { DB.clipSetup._addLine(1.0, 2.6, 0, 'Do you know the muffin man?'); DB.clipSetup._addLine(3.2, 4.8, 1, ''); });
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(400);
      await shot(page, name + '-08-setup-youtube');
      check(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1), 'S ' + name + ': YouTube setup has no sideways scroll');
      await page.click('#cStart');
      await screenIs(page, 'booth');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate(() => DB.game.selectLine(0));
      await page.click('#btnRecord');
      await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 15000 });
      await waitScene(page, 1.05);
      await page.evaluate(() => DB.game.talkDown());
      await sleep(400);
      await shot(page, name + '-09-booth-youtube-take');
      const al = await page.evaluate(() => {
        const a = document.getElementById('embedHost').getBoundingClientRect(), g = document.getElementById('monGlass').getBoundingClientRect();
        return Math.abs(a.left - g.left) + Math.abs(a.top - g.top) + Math.abs(a.width - g.width) + Math.abs(a.height - g.height);
      });
      check(al < 2, 'S ' + name + ': the player is aligned with the booth monitor (' + al.toFixed(1) + ' px)');
      await waitScene(page, 2.55);
      await page.evaluate(() => DB.game.talkUp());
      await waitTake(page, 0);
      await page.evaluate(() => DB.game.selectLine(1));
      await page.click('#btnRecord');
      await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 15000 });
      await waitScene(page, 3.25);
      await page.evaluate(() => DB.game.talkDown());
      await waitScene(page, 4.75);
      await page.evaluate(() => DB.game.talkUp());
      await waitTake(page, 1);
      check(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1), 'S ' + name + ': booth has no sideways scroll');
      await page.click('#btnPremiere');
      await screenIs(page, 'premiere');
      await waitScene(page, 1.6, 20000);
      await sleep(100);
      await shot(page, name + '-10-premiere-youtube');
      await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 30000 });
      await sleep(1200);
      await shot(page, name + '-11-results-youtube');
      // a file clip in the booth, during a take
      await page.click('#btnReels');
      await screenIs(page, 'reels');
      await page.click('#yourClipCard');
      await page.setInputFiles('#fileInput', path.join(TMP, 'box.webm'));
      const dd = await waitReady(page);
      if (!dd.lines.length) {
        await page.setInputFiles('#subsInput', SRT);
        await page.waitForFunction(() => DB.debug.clipSetup().lines.length >= 7, null, { timeout: 5000 });
      }
      await page.click('#cStart');
      await screenIs(page, 'booth');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('#btnRecord');
      await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 15000 });
      const L0 = (await cl(page)).lines[0];
      await waitScene(page, L0.start - 0.8);
      await shot(page, name + '-12-booth-file-countdown');
      await waitScene(page, L0.start + 0.1);
      await page.evaluate(() => DB.game.talkDown());
      await sleep(350);
      await shot(page, name + '-13-booth-file-take');
      await page.evaluate(() => DB.game.talkUp());
      await page.keyboard.press('Escape');
    } catch (e) {
      fail('S ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e));
      await errShot(page, 'S-' + name);
    }
    noErrors(errs, 'S' + name);
    await ctx.close();
  }
  ok('S: ' + shotN + ' screenshots in ' + SHOTS);
}

/* ================================================================== */
(async () => {
  const t0 = Date.now();
  console.log('DUB BOOTH clip test: ' + ROOT + '\nphases: ' + PHASES.join(','));
  let browser = null;
  try {
    makeMedia();
    console.log('test videos made with ffmpeg in ' + TMP);
    if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
    if (PHASES.some((p) => 'CDGS'.indexOf(p) >= 0)) { await startServer(); console.log('local server on ' + HTTP()); }
    browser = await chromium.launch({ args: ARGS });
    if (PHASES.includes('A')) await phaseA(browser);
    if (PHASES.includes('B')) await phaseB();
    if (PHASES.includes('C')) await phaseC(browser);
    if (PHASES.includes('D')) await phaseD(browser);
    if (PHASES.includes('E')) await phaseE(browser);
    if (PHASES.includes('G')) await phaseG();
    if (PHASES.includes('S') && SHOTS) await phaseS(browser);
    console.log('\nF: errors across all phases');
    check(!allErrors.length, 'F: no page errors or console errors in any phase (' + allErrors.length + ')', allErrors.slice(0, 5));
  } catch (e) {
    fail('harness: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.kill();
    if (TMP && !process.env.KEEP_MEDIA) { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* */ } }
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  if (notes.length) console.log('\nNotes:\n  ' + Array.from(new Set(notes)).join('\n  '));
  if (failures.length) {
    console.log('\nFAIL: ' + failures.length + ' of ' + (oks + failures.length) + ' checks failed (' + secs + ' s):\n  ' + failures.join('\n  '));
    process.exit(1);
  }
  console.log('\nPASS: all ' + oks + ' checks passed in ' + secs + ' s');
  process.exit(0);
})();
process.on('exit', () => { if (server) { try { server.kill(); } catch (e) { /* */ } } });
