#!/usr/bin/env node
/*
 * DUB BOOTH clip provider tests (Node + Playwright/Chromium + ffmpeg):
 *   node dub-booth/tests/clip-providers.js
 *   REAL_YT=0 node dub-booth/tests/clip-providers.js     # skip the optional real-YouTube check
 *
 * Serves the game folder from a throwaway local HTTP server and drives js/clip/providers.js in a bare harness page:
 *  - file provider with ffmpeg-made WebM clips (moving white bar -> seek accuracy from the drawn frame, a portrait
 *    clip -> pillarbox, a MediaRecorder clip with unknown duration, a broken file), play/time/pause/rate,
 *    audio through Web Audio (master bus level, ramped gain), destroy revoking the blob: URL, no-Web-Audio fallback;
 *  - YouTube provider against tests/fixtures/yt-mock.js served at the real https://www.youtube.com/iframe_api URL
 *    (ready, playerVars, seek from unstarted / while playing / while paused, play, interpolated monotonic time,
 *    setAudio, error codes 2/5/100/101/150, runtime errors, moving between hosts with and without moveBefore,
 *    API unreachable and API timeout);
 *  - TikTok provider against tests/fixtures/tiktok-mock.html served at https://www.tiktok.com/player/v1/<id>
 *    (startup dance, duration, seek, play, mute ducking, wrong-origin / wrong-frame / unflagged messages ignored,
 *    error, timeout, rebuild);
 *  - envProblem from file:// and http://, sourceKey;
 *  - optional: the real YouTube IFrame API through the proxy for one featured clip (skipped if unreachable).
 * Every other network request is blocked. Prints PASS/FAIL and exits non-zero on failure.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  console.error('This test needs Playwright (with Chromium).');
  process.exit(2);
}

const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dubbooth-clips-'));
const REAL_YT = process.env.REAL_YT !== '0';
const ARGS = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  '--allow-file-access-from-files'];

let passed = 0, skipped = 0;
const failures = [], notes = [];
let section = '';
function group(name) { section = name; console.log('\n' + name); }
function check(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); return true; }
  failures.push(section + ': ' + msg);
  console.log('  FAIL ' + msg + (detail !== undefined ? '\n       got ' + JSON.stringify(detail).slice(0, 600) : ''));
  return false;
}
function skip(msg) { skipped++; console.log('  skip ' + msg); }
const near = (a, b, eps) => typeof a === 'number' && Math.abs(a - b) <= eps;
const f2 = (x) => (typeof x === 'number' ? x.toFixed(2) : String(x));

/* ---------------- media ---------------- */
function ffmpeg(args) { execFileSync('ffmpeg', ['-v', 'error', '-y'].concat(args), { stdio: ['ignore', 'ignore', 'pipe'] }); }
function makeMedia() {
  const enc = ['-c:v', 'libvpx', '-b:v', '300k', '-deadline', 'realtime', '-cpu-used', '8', '-g', '25', '-c:a', 'libopus', '-b:a', '48k'];
  // 640x360, black with a 16 px white bar whose left edge is at x = 30 * t; 440 Hz tone
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=25:d=20', '-f', 'lavfi', '-i', 'color=c=white:s=16x360:r=25:d=20',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=20', '-filter_complex', "[0][1]overlay=x='t*30':y=0:eval=frame[v]",
    '-map', '[v]', '-map', '2:a'].concat(enc, ['-t', '20', path.join(TMP, 'box.webm')]));
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=25:d=8', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=8']
    .concat(enc, ['-t', '8', path.join(TMP, 'portrait.webm')]));
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=10', '-f', 'lavfi', '-i', 'sine=frequency=550:sample_rate=48000:duration=10']
    .concat(enc, ['-t', '10', path.join(TMP, 'colors.webm')]));
  const junk = Buffer.alloc(20000);
  for (let i = 0; i < junk.length; i++) junk[i] = (i * 7919 + 13) & 255;
  fs.writeFileSync(path.join(TMP, 'broken.mp4'), junk);
}

/* ---------------- harness + server ---------------- */
const SCRIPTS = ['js/util.js', 'js/audio.js', 'js/featured.js', 'js/clip/links.js', 'js/clip/subs.js', 'js/clip/providers.js'];
function harness(prefix) {
  return '<!doctype html><html><head><meta charset="utf-8"><title>clip providers harness</title></head>' +
    '<body style="margin:0;background:#222">' +
    '<div id="mon" style="position:relative;width:640px;height:360px;background:#000"></div>' +
    '<div id="mon2" style="position:relative;width:480px;height:270px;background:#000;margin-top:8px"></div>' +
    '<canvas id="cv" width="640" height="360"></canvas>' +
    SCRIPTS.map((s) => '<script src="' + prefix + s + '"></script>').join('') +
    '<script>(' + pageHelpers.toString() + ')();</script></body></html>';
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.webm': 'video/webm', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.srt': 'text/plain; charset=utf-8', '.png': 'image/png' };
function startServer() {
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); res.end(); return; }
    if (p === '/__harness.html') { res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(harness('/')); return; }
    let file;
    if (p.indexOf('/__media/') === 0) file = path.join(TMP, path.basename(p));
    else {
      file = path.resolve(ROOT, '.' + p);
      if (file !== ROOT && file.indexOf(ROOT + path.sep) !== 0) { res.writeHead(403); res.end(); return; }
    }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/* in-page helpers (stringified into the harness) */
function pageHelpers() {
  window.T = {
    mkFile: async (url, name, type) => new File([await (await fetch(url)).blob()], name, { type: type }),
    hooks: () => {
      const h = { states: [], errors: [] };
      h.onState = (s) => h.states.push(s);
      h.onError = (c, m) => h.errors.push([c, m]);
      return h;
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    frames: (n) => new Promise((r) => { let k = 0; (function f() { if (++k >= n) r(); else requestAnimationFrame(f); })(); }),
    errOf: async (p) => { try { await p; return null; } catch (e) { return { code: e && e.code, message: e && e.message }; } },
    samples: async (fn, ms) => {
      const out = [], t0 = performance.now();
      while (performance.now() - t0 < ms) { out.push(fn()); await new Promise((r) => requestAnimationFrame(r)); }
      return out;
    },
    /** centre x of the white bar on row 180 of the canvas, or -1 */
    barX: (cv) => {
      const d = cv.getContext('2d').getImageData(0, 180, cv.width, 1).data;
      let a = -1, b = -1;
      for (let x = 0; x < cv.width; x++) {
        const l = (d[x * 4] + d[x * 4 + 1] + d[x * 4 + 2]) / 3;
        if (l > 128) { if (a < 0) a = x; b = x; }
      }
      return a < 0 ? -1 : (a + b + 1) / 2;
    },
    lum: (cv, x, y, w, h) => {
      const d = cv.getContext('2d').getImageData(x, y, w, h).data;
      let s = 0, mg = 0;
      for (let i = 0; i < d.length; i += 4) { s += (d[i] + d[i + 1] + d[i + 2]) / 3; if (d[i] > 200 && d[i + 2] > 200 && d[i + 1] < 60) mg++; }
      return { mean: s / (d.length / 4), magenta: mg };
    },
    rms: async (an, ms) => {
      const buf = new Float32Array(an.fftSize), vals = [], t0 = performance.now();
      while (performance.now() - t0 < ms) {
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        vals.push(Math.sqrt(s / buf.length));
        await new Promise((r) => setTimeout(r, 20));
      }
      return vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    },
    /** a MediaRecorder WebM: browsers report its duration as Infinity */
    record: async (secs) => {
      const c = document.createElement('canvas');
      c.width = 320; c.height = 180;
      const x = c.getContext('2d');
      let i = 0;
      const paint = () => { x.fillStyle = 'hsl(' + (i++ * 12) + ',80%,50%)'; x.fillRect(0, 0, 320, 180); };
      paint();
      const rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const iv = setInterval(paint, 40);
      rec.start(250);
      await new Promise((r) => setTimeout(r, secs * 1000));
      const stopped = new Promise((r) => { rec.onstop = r; });
      rec.stop();
      await stopped;
      clearInterval(iv);
      return new File(chunks, 'recorded.webm', { type: 'video/webm' });
    },
    frameOf: (p) => {
      const M = window.__ytMock;
      for (let i = M.created.length - 1; i >= 0; i--) if (M.created[i].videoId === p.videoId) return M.created[i];
      return null;
    },
  };
}

/* ---------------- browser plumbing ---------------- */
let BASE = '';
const YT_MOCK = fs.readFileSync(path.join(FIX, 'yt-mock.js'), 'utf8');
const TT_MOCK = fs.readFileSync(path.join(FIX, 'tiktok-mock.html'), 'utf8');

async function openPage(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const log = { pageErrors: [], blocked: [], ytHits: 0, ttHits: 0 };
  // block everything that is not our server (registered first = lowest priority)
  await ctx.route((u) => !u.href.startsWith(BASE) && !/^(about|blob|data|file):/.test(u.href), (route) => {
    log.blocked.push(route.request().url());
    route.abort();
  });
  if (opts.yt === 'mock') {
    await ctx.route('https://www.youtube.com/iframe_api', (route) => { log.ytHits++; route.fulfill({ status: 200, contentType: 'text/javascript', body: YT_MOCK }); });
  } else if (opts.yt === 'hang') {
    await ctx.route('https://www.youtube.com/iframe_api', (route) => { log.ytHits++; route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* loads, never calls back */' }); });
  } else if (opts.yt === 'abort') {
    await ctx.route('https://www.youtube.com/iframe_api', (route) => { log.ytHits++; route.abort('internetdisconnected'); });
  }
  if (opts.tt) {
    await ctx.route('https://www.tiktok.com/player/v1/**', (route) => { log.ttHits++; route.fulfill({ status: 200, contentType: 'text/html', body: TT_MOCK }); });
  }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => log.pageErrors.push(String(e && e.message ? e.message : e)));
  await page.goto(opts.url || BASE + '/__harness.html');
  return { ctx, page, log };
}

function monotonic(arr) {
  let worst = 0;
  for (let i = 1; i < arr.length; i++) worst = Math.min(worst, arr[i] - arr[i - 1]);
  return worst;
}
function maxStep(arr) {
  let m = 0;
  for (let i = 1; i < arr.length; i++) m = Math.max(m, arr[i] - arr[i - 1]);
  return m;
}

/* ------------------------------------------------------------------ */
async function testFile(browser) {
  group('File provider (ffmpeg WebM, Web Audio routing)');
  const { ctx, page, log } = await openPage(browser);
  try {
    const a = await page.evaluate(async () => {
      DB.audio.init();
      const h = (window.fh = T.hooks());
      const f = (window.ff = await T.mkFile('/__media/box.webm', 'My Show S01E02.webm', 'video/webm'));
      const p = (window.fp = DB.clip.createProvider({ kind: 'file', file: f }, h));
      const info = await p.load();
      return {
        info, kind: p.kind, label: p.label, canCapture: p.canCapture, audioControl: p.audioControl, vertical: p.vertical,
        duration: p.duration, isVideo: p.mediaEl instanceof HTMLVideoElement, src: p.mediaEl.src, states: h.states.slice(),
        playsinline: p.mediaEl.hasAttribute('playsinline'), preload: p.mediaEl.preload,
        key: DB.clip.sourceKey({ kind: 'file', file: f }, info.duration), keyAgain: DB.clip.sourceKey({ kind: 'file', file: f }, info.duration + 0.3),
        keyOther: DB.clip.sourceKey({ kind: 'file', file: f }, info.duration + 5), ctx: DB.audio.ctx && DB.audio.ctx.state,
      };
    });
    check(near(a.info.duration, 20, 0.1) && a.duration === a.info.duration, 'load(): duration ' + f2(a.info.duration) + ' s (20 s clip)', a.info);
    check(near(a.info.aspect, 16 / 9, 0.01) && a.vertical === false, 'aspect 16:9, not vertical', a);
    check(a.kind === 'file' && a.label === 'Your file' && a.canCapture === true && a.audioControl === 'level', 'kind / label / canCapture / audioControl');
    check(a.isVideo && /^blob:/.test(a.src) && a.playsinline && a.preload === 'auto', 'hidden <video playsinline preload=auto> from a blob: URL', a);
    check(a.states[0] === 'loading' && a.states.indexOf('ready') > 0, 'onState: loading then ready', a.states);
    check(/^file:[0-9a-z]+$/.test(a.key) && a.key === a.keyAgain && a.key !== a.keyOther, 'sourceKey file:<hash>, stable for the same file (' + a.key + ')', a);
    check(a.ctx === 'running', 'AudioContext running', a.ctx);

    const s = await page.evaluate(async () => {
      const p = fp, cv = document.getElementById('cv'), c = cv.getContext('2d');
      const out = [];
      for (const t of [0.5, 3.2, 7.77, 12.04, 18.4, 2.0, 0]) {
        const t0 = performance.now();
        await p.seek(t);
        const ms = performance.now() - t0;
        c.fillStyle = '#f0f'; c.fillRect(0, 0, 640, 360);
        const drew = p.drawFrame(c, 0, 0, 640, 360);
        const x = T.barX(cv);
        out.push({ t, ms, drew, x, est: x < 0 ? null : (x - 8) / 30, time: p.time() });
      }
      return out;
    });
    s.forEach((r) => {
      check(r.drew && r.est != null && Math.abs(r.est - r.t) <= 0.1 && near(r.time, r.t, 0.01) && r.ms < 2500,
        'seek(' + r.t + '): frame shows t = ' + f2(r.est) + ' (bar x ' + r.x + '), time() ' + f2(r.time) + ', ' + r.ms.toFixed(0) + ' ms', r);
    });

    const pl = await page.evaluate(async () => {
      const p = fp, cv = document.getElementById('cv'), c = cv.getContext('2d');
      await p.seek(1);
      const t0 = performance.now();
      await p.play();
      const latency = performance.now() - t0;
      const xs = [];
      const samples = await T.samples(() => [performance.now(), p.time()], 1200);
      p.drawFrame(c, 0, 0, 640, 360); xs.push(T.barX(cv));
      await T.sleep(400);
      p.drawFrame(c, 0, 0, 640, 360); xs.push(T.barX(cv));
      return { latency, samples, xs, playing: p.playing(), states: fh.states.slice() };
    });
    const ts = pl.samples.map((x) => x[1]);
    const wall = (pl.samples[pl.samples.length - 1][0] - pl.samples[0][0]) / 1000;
    check(pl.playing && pl.latency < 1500, 'play() resolves once playing (' + pl.latency.toFixed(0) + ' ms)', pl.latency);
    check(monotonic(ts) >= 0, 'time() monotonic while playing (' + ts.length + ' samples)', monotonic(ts));
    check(near(ts[ts.length - 1] - ts[0], wall, 0.15), 'time() advances in real time (' + f2(ts[ts.length - 1] - ts[0]) + ' s over ' + f2(wall) + ' s)');
    check(pl.xs[0] > 0 && pl.xs[1] - pl.xs[0] > 6, 'drawn frames move while playing (bar x ' + pl.xs.join(' -> ') + ')', pl.xs);
    check(pl.states.indexOf('playing') >= 0, 'onState: playing', pl.states);

    const au = await page.evaluate(async () => {
      const p = fp, an = DB.audio.debugTap('master');
      const g = DB.audio.connectMedia(p.mediaEl), g2 = DB.audio.connectMedia(p.mediaEl);
      p.setAudio(1);
      await T.sleep(150);
      const on1 = await T.rms(an, 300);
      p.setAudio(0);
      const v0 = g.gain.value;
      await T.sleep(200);
      const vOff = g.gain.value, off = await T.rms(an, 300);
      p.setAudio(1);
      await T.sleep(200);
      const on2 = await T.rms(an, 300);
      p.setAudio(0.5);
      await T.sleep(150);
      const half = g.gain.value;
      p.setAudio(1);
      return { same: g === g2, isGain: g instanceof GainNode, muted: p.mediaEl.muted, vol: p.mediaEl.volume, on1, off, on2, v0, vOff, half };
    });
    check(au.isGain && au.same, 'DB.audio.connectMedia returns the same GainNode on repeat calls');
    check(au.muted === false && au.vol === 1, 'media element unmuted at full volume (loudness via the gain)', au);
    check(au.on1 > 0.01 && au.on2 > 0.01 && au.off < 0.002, 'clip audio reaches the master bus (rms ' + au.on1.toFixed(4) + '), setAudio(0) silences it (' + au.off.toFixed(5) + '), setAudio(1) restores it (' + au.on2.toFixed(4) + ')', au);
    check(au.v0 > 0.5 && au.vOff < 0.001 && near(au.half, 0.5, 0.01), 'setAudio ramps the gain (just after the call ' + f2(au.v0) + ', 200 ms later ' + f2(au.vOff) + ')', au);

    const pd = await page.evaluate(async () => {
      const p = fp;
      p.pause();
      await T.sleep(80);
      const a = p.time();
      await T.sleep(250);
      const b = p.time();
      p.setRate(1.03); const r1 = p.mediaEl.playbackRate;
      p.setRate(99); const r2 = p.mediaEl.playbackRate;
      p.setRate('x'); const r3 = p.mediaEl.playbackRate;
      p.setRate(1);
      const url = p.mediaEl.src, el = p.mediaEl;
      const playingBefore = p.playing();
      p.destroy();
      let fetched = true;
      try { await fetch(url); } catch (e) { fetched = false; }
      const c = document.getElementById('cv').getContext('2d');
      let threw = false, t = null, drew = null;
      try { t = p.time(); drew = p.drawFrame(c, 0, 0, 640, 360); p.setAudio(1); p.pause(); p.destroy(); } catch (e) { threw = true; }
      const seekAfter = await T.errOf(p.seek(1));
      const playAfter = await T.errOf(p.play());
      return { playingBefore, a, b, r1, r2, r3, revoked: !fetched, removed: !el.isConnected, srcGone: !el.getAttribute('src'), mediaEl: p.mediaEl, drew, t, threw, seekAfter, playAfter };
    });
    check(!pd.playingBefore && Math.abs(pd.b - pd.a) < 0.001, 'pause(): playing() false, time() holds (' + f2(pd.a) + ')', pd);
    check(near(pd.r1, 1.03, 1e-6) && pd.r2 === 2 && pd.r3 === 1, 'setRate (1.03, clamped to 2, junk -> 1)', pd);
    check(pd.revoked && pd.removed && pd.srcGone && pd.mediaEl === null, 'destroy() revokes the blob: URL and removes the element', pd);
    check(!pd.threw && pd.drew === false && pd.seekAfter === null && pd.playAfter && pd.playAfter.code === 'destroyed', 'calls after destroy() are harmless', pd);

    const pt = await page.evaluate(async () => {
      const f = await T.mkFile('/__media/portrait.webm', 'portrait clip.webm', 'video/webm');
      const p = DB.clip.createProvider({ kind: 'file', file: f }, T.hooks());
      const info = await p.load();
      await p.seek(2);
      const cv = document.getElementById('cv'), c = cv.getContext('2d');
      c.fillStyle = '#f0f'; c.fillRect(0, 0, 640, 360);
      const drew = p.drawFrame(c, 0, 0, 640, 360);
      const r = { info, vertical: p.vertical, drew, left: T.lum(cv, 0, 0, 210, 360), right: T.lum(cv, 430, 0, 210, 360), mid: T.lum(cv, 230, 10, 180, 340) };
      p.destroy();
      return r;
    });
    check(near(pt.info.aspect, 0.5625, 0.01) && pt.vertical === true && near(pt.info.duration, 8, 0.1), 'portrait clip: aspect 9:16, vertical, duration ' + f2(pt.info.duration), pt.info);
    check(pt.drew && pt.left.mean < 2 && pt.right.mean < 2 && pt.left.magenta === 0 && pt.mid.mean > 40, 'portrait frame pillarboxed (black bars ' + f2(pt.left.mean) + '/' + f2(pt.right.mean) + ', picture ' + f2(pt.mid.mean) + ')', pt);

    const co = await page.evaluate(async () => {
      const f = await T.mkFile('/__media/colors.webm', 'colors.webm', 'video/webm');
      const p = DB.clip.createProvider({ kind: 'file', file: f }, T.hooks());
      const info = await p.load();
      await p.seek(4);
      const cv = document.getElementById('cv'), c = cv.getContext('2d');
      c.fillStyle = '#000'; c.fillRect(0, 0, 640, 360);
      const drew = p.drawFrame(c, 0, 0, 640, 360);
      const all = T.lum(cv, 0, 0, 640, 360);
      p.destroy();
      return { info, drew, all };
    });
    check(co.drew && co.all.mean > 40, 'testsrc2 clip draws a non-black frame (mean ' + f2(co.all.mean) + ')', co);

    const inf = await page.evaluate(async () => {
      const f = await T.record(3);
      const probe = document.createElement('video');
      probe.src = URL.createObjectURL(f);
      await new Promise((r) => { probe.onloadedmetadata = r; probe.onerror = r; setTimeout(r, 4000); });
      const rawDuration = probe.duration;
      URL.revokeObjectURL(probe.src);
      const p = DB.clip.createProvider({ kind: 'file', file: f }, T.hooks());
      const t0 = performance.now();
      const info = await p.load();
      const ms = performance.now() - t0;
      const back = p.mediaEl.currentTime;
      await p.seek(1);
      const c = document.getElementById('cv').getContext('2d');
      const drew = p.drawFrame(c, 0, 0, 640, 360);
      p.destroy();
      return { rawDuration: String(rawDuration), info, ms, back, drew };
    });
    if (inf.rawDuration === 'Infinity' || inf.rawDuration === 'NaN') {
      check((inf.info.duration === null || near(inf.info.duration, 3, 0.7)) && inf.ms < 7000 && inf.back < 0.5 && inf.drew,
        'MediaRecorder WebM (raw duration ' + inf.rawDuration + '): duration found = ' + inf.info.duration + ' in ' + inf.ms.toFixed(0) + ' ms, back at ' + f2(inf.back), inf);
      if (inf.info.duration === null) notes.push('Infinity-duration WebM: duration stayed unknown (null), UI must ask for a manual end');
    } else {
      skip('MediaRecorder WebM reported a finite duration (' + inf.rawDuration + '); the Infinity path was not exercised');
    }

    const br = await page.evaluate(async () => {
      const f = await T.mkFile('/__media/broken.mp4', 'broken.mp4', 'video/mp4');
      const p = DB.clip.createProvider({ kind: 'file', file: f }, T.hooks());
      const e = await T.errOf(p.load());
      p.destroy();
      const e2 = await T.errOf(DB.clip.createProvider({ kind: 'file', file: null }, {}).load());
      const g = await T.mkFile('/__media/box.webm', 'box.webm', 'video/webm');
      const q = DB.clip.createProvider({ kind: 'file', file: g }, T.hooks());
      const ql = q.load();
      const t0 = performance.now();
      q.destroy();
      const e4 = await T.errOf(ql), ms4 = performance.now() - t0;
      let e3 = null;
      try { DB.clip.createProvider({ kind: 'vhs' }); } catch (x) { e3 = x.code; }
      return { e, e2, e3, e4, ms4 };
    });
    check(br.e && br.e.code === 'decode' && /MP4 \(H\.264\) or WebM/.test(br.e.message), 'undecodable file -> "' + (br.e && br.e.message) + '"', br);
    check(br.e2 && br.e2.code === 'no-file' && br.e3 === 'bad-source', 'missing file / unknown kind are refused', br);
    check(br.e4 && br.e4.code === 'destroyed' && br.ms4 < 1000, 'destroy() during load ends load() promptly (' + f2(br.ms4) + ' ms)', br);
  } catch (e) {
    check(false, 'file provider: ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  check(!log.pageErrors.length, 'no page errors', log.pageErrors);
  check(!log.blocked.length, 'no network requests outside the local server', log.blocked);
  await ctx.close();

  group('File provider before Web Audio exists (element volume fallback)');
  const p2 = await openPage(browser);
  try {
    const r = await p2.page.evaluate(async () => {
      const f = await T.mkFile('/__media/colors.webm', 'colors.webm', 'video/webm');
      const p = DB.clip.createProvider({ kind: 'file', file: f }, T.hooks());
      await p.load();
      p.setAudio(0.3);
      const v1 = p.mediaEl.volume;
      p.setAudio(0);
      const v0 = p.mediaEl.volume;
      await p.play();
      await T.sleep(200);
      const playing = p.playing();
      p.setAudio(1);
      const r = { ready: DB.audio.ready(), v1, v0, v2: p.mediaEl.volume, playing };
      // Web Audio starts later: the next setAudio routes the element into the master bus
      DB.audio.init();
      p.setAudio(0.8);
      r.routedVol = p.mediaEl.volume;
      r.gain = DB.audio.connectMedia(p.mediaEl).gain.value;
      p.destroy();
      return r;
    });
    check(!r.ready && near(r.v1, 0.3, 1e-6) && r.v0 === 0 && r.v2 === 1 && r.playing, 'setAudio drives element volume when Web Audio is not running yet', r);
    check(r.routedVol === 1 && r.gain > 0.7, 'after DB.audio.init() the clip is routed through its gain', r);
  } catch (e) {
    check(false, 'fallback: ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  check(!p2.log.pageErrors.length, 'no page errors', p2.log.pageErrors);
  await p2.ctx.close();
}

/* ------------------------------------------------------------------ */
async function testYouTube(browser) {
  group('YouTube provider (mock IFrame API at https://www.youtube.com/iframe_api)');
  const { ctx, page, log } = await openPage(browser, { yt: 'mock' });
  try {
    const a = await page.evaluate(async () => {
      window.__ytMock = {
        errors: { AAAAAAAA101: 101, AAAAAAAA150: 150, AAAAAAAA100: 100, AAAAAAAAA_2: 2, AAAAAAAAA_5: 5 },
        errorOnPlay: { BBBBBBBBB_0: 150 }, errorOnPlayN: { BBBBBBBBB_1: [101, 2] }, zeroDurationUntilPlay: { CCCCCCCCCC0: 1 }, durations: { CCCCCCCCCC0: 42 },
      };
      window.onYouTubeIframeAPIReady = function () { window.__prevReady = (window.__prevReady || 0) + 1; };
      const h = (window.yh = T.hooks());
      const p = (window.yp = DB.clip.createProvider({ kind: 'youtube', id: 'mFl8nzZuExE' }, h));
      const env = DB.clip.envProblem('youtube');
      const info = await p.load();
      const rec = T.frameOf(p);
      p.mount(document.getElementById('mon'));
      await T.frames(2);
      const ifr = document.querySelector('#mon iframe');
      const r = ifr.getBoundingClientRect();
      return {
        env, info, kind: p.kind, label: p.label, canCapture: p.canCapture, audioControl: p.audioControl, vertical: p.vertical,
        prevReady: window.__prevReady, host: rec.opts.host, vars: rec.opts.playerVars, videoId: rec.opts.videoId, origin: location.origin,
        pe: getComputedStyle(ifr).pointerEvents, w: r.width, h: r.height, states: h.states.slice(), drew: p.drawFrame(document.getElementById('cv').getContext('2d')),
        scripts: document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').length, time: p.time(),
      };
    });
    check(a.env === null, 'envProblem("youtube") is null over http');
    check(a.info.duration === 120 && near(a.info.aspect, 16 / 9, 1e-6) && a.vertical === false, 'load(): duration ' + a.info.duration + ', 16:9', a.info);
    check(a.kind === 'youtube' && a.label === 'YouTube' && a.canCapture === false && a.audioControl === 'level' && a.drew === false, 'kind / label / no capture / level audio / drawFrame false');
    const v = a.vars || {};
    check(a.host === 'https://www.youtube.com' && a.videoId === 'mFl8nzZuExE' && v.controls === 0 && v.disablekb === 1 && v.rel === 0 && v.playsinline === 1 &&
      v.iv_load_policy === 3 && v.fs === 0 && v.modestbranding === 1 && v.cc_load_policy === 0 && v.enablejsapi === 1 && v.origin === a.origin,
    'YT.Player gets the spec playerVars and origin ' + a.origin, a);
    check(a.prevReady === 1, 'an existing onYouTubeIframeAPIReady handler is still called', a.prevReady);
    check(a.pe === 'none' && near(a.w, 640, 1) && near(a.h, 360, 1), 'mounted iframe fills the host, pointer-events none', a);
    check(a.states.join() === 'loading,ready', 'onState during load: loading, ready', a.states);

    const sk = await page.evaluate(async () => {
      const p = yp, pl = T.frameOf(p).player;
      const t0 = performance.now();
      await p.seek(30);
      return { ms: performance.now() - t0, state: pl.state(), media: pl.media(), time: p.time(), playing: p.playing(), states: yh.states.slice(), muted: pl.muted, vol: pl.vol };
    });
    check(sk.state === 2 && near(sk.media, 30, 0.3) && near(sk.time, 30, 0.3) && !sk.playing && sk.ms < 2600,
      'seek(30) from unstarted: paused on the frame at ' + f2(sk.media) + ' (time() ' + f2(sk.time) + ', ' + sk.ms.toFixed(0) + ' ms)', sk);
    check(sk.states.indexOf('playing') < 0 && sk.muted === false && sk.vol === 100, 'the muted priming play is invisible to hooks; sound restored after', sk);

    const pl = await page.evaluate(async () => {
      const p = yp, pl = T.frameOf(p).player;
      const t0 = performance.now();
      await p.play();
      const latency = performance.now() - t0;
      const samples = await T.samples(() => [performance.now(), p.time(), pl.getCurrentTime()], 1500);
      return { latency, samples, playing: p.playing(), media: pl.media(), last: p.time(), state: pl.state(), states: yh.states.slice() };
    });
    const ts = pl.samples.map((x) => x[1]), raw = pl.samples.map((x) => x[2]);
    const wall = (pl.samples[pl.samples.length - 1][0] - pl.samples[0][0]) / 1000;
    check(pl.playing && pl.state === 1 && pl.states.indexOf('playing') >= 0, 'play() resolves when PLAYING (' + pl.latency.toFixed(0) + ' ms)', pl);
    check(monotonic(ts) >= 0 && maxStep(ts) < 0.1, 'time() is monotonic and smooth (max step ' + maxStep(ts).toFixed(3) + ' s; raw getCurrentTime steps ' + maxStep(raw).toFixed(3) + ' s)', { worst: monotonic(ts), step: maxStep(ts) });
    check(maxStep(raw) >= 0.2, 'the mock reports coarse times, so interpolation was exercised');
    check(near(ts[ts.length - 1] - ts[0], wall, 0.3) && near(pl.last, pl.media, 0.35), 'time() tracks the player (' + f2(ts[ts.length - 1] - ts[0]) + ' s over ' + f2(wall) + ' s; ' + f2(pl.last) + ' vs ' + f2(pl.media) + ')', pl);

    const ops = await page.evaluate(async () => {
      const p = yp, pl = T.frameOf(p).player, out = {};
      await p.seek(60);
      out.seekPlaying = { time: p.time(), media: pl.media(), state: pl.state() };
      p.pause();
      await T.sleep(300);
      const a = p.time();
      await T.sleep(200);
      out.pause = { playing: p.playing(), state: pl.state(), a, b: p.time(), media: pl.media() };
      const t0 = performance.now();
      await p.seek(10);
      out.seekPaused = { ms: performance.now() - t0, time: p.time(), media: pl.media(), state: pl.state() };
      p.setAudio(0.5); out.half = { vol: pl.vol, muted: pl.muted };
      p.setAudio(0); out.zero = { vol: pl.vol, muted: pl.muted };
      p.setAudio(0.25); out.quarter = { vol: pl.vol, muted: pl.muted };
      p.setAudio(1); out.full = { vol: pl.vol, muted: pl.muted };
      const n = pl.calls.length;
      for (let i = 0; i < 20; i++) p.setAudio(1);
      out.extraCalls = pl.calls.length - n;
      p.setRate(1.5);
      return out;
    });
    check(near(ops.seekPlaying.time, 60, 0.5) && near(ops.seekPlaying.media, 60, 0.5) && ops.seekPlaying.state === 1, 'seek(60) while playing', ops.seekPlaying);
    check(!ops.pause.playing && ops.pause.state === 2 && near(ops.pause.a, ops.pause.b, 0.001) && near(ops.pause.b, ops.pause.media, 0.3), 'pause(): stops, time() holds at the paused position', ops.pause);
    check(near(ops.seekPaused.time, 10, 0.05) && near(ops.seekPaused.media, 10, 0.05) && ops.seekPaused.state === 2 && ops.seekPaused.ms < 1300, 'seek(10) while paused stays paused (' + ops.seekPaused.ms.toFixed(0) + ' ms)', ops.seekPaused);
    check(ops.half.vol === 50 && !ops.half.muted && ops.zero.muted && ops.quarter.vol === 25 && !ops.quarter.muted && ops.full.vol === 100 && !ops.full.muted,
      'setAudio -> setVolume(round(level*100)), mute at 0, unMute above', ops);
    check(ops.extraCalls === 0, 'repeated setAudio(1) sends nothing new', ops.extraCalls);

    // play() cancelled by pause() while YouTube is still buffering: settles at once as 'cancelled'
    const ycx = await page.evaluate(async () => {
      const p = yp, pl = T.frameOf(p).player;
      const t0 = performance.now();
      const pr = T.errOf(p.play());
      await T.sleep(30);
      p.pause();
      const e = await pr;
      const ms = performance.now() - t0;
      await T.sleep(500);
      return { code: e && e.code, ms, playing: p.playing(), state: pl.state() };
    });
    check(ycx.code === 'cancelled' && ycx.ms < 300 && !ycx.playing && ycx.state === 2, 'play() then pause(): play() rejects at once as "cancelled", the player stays paused', ycx);

    // the real player reports state changes late (postMessage): pause() must stop claiming to play at once,
    // and a play() right after it must still send playVideo (a quick Pause-then-Play in the setup resumed nothing)
    const yqk = await page.evaluate(async () => {
      const p = yp, pl = T.frameOf(p).player, out = [];
      __ytMock.eventDelay = 60;
      try {
        for (const gap of [0, 40]) {
          await p.play();
          await T.sleep(250);
          const n0 = yh.states.length;
          p.pause();
          const after = p.playing();
          if (gap) await T.sleep(gap);
          const pr = T.errOf(p.play());
          const e = await pr;
          await T.sleep(300);
          out.push({ gap, playingRightAfterPause: after, e: e && e.code, playing: p.playing(), state: pl.state(),
            pausedHooks: yh.states.slice(n0).filter((s) => s === 'paused').length });
        }
        p.pause();
        await T.sleep(200);
      } finally { __ytMock.eventDelay = 0; }
      return out;
    });
    check(yqk.every((r) => r.playingRightAfterPause === false), 'pause(): playing() is false at once, before the player reports PAUSED', yqk);
    check(yqk.every((r) => r.e === null && r.playing && r.state === 1), 'pause() then play() 0 / 40 ms later (60 ms event latency): it plays again', yqk);
    check(yqk.every((r) => r.pausedHooks === 1), 'one "paused" state per pause (the late report is not a second one)', yqk);

    const vt = await page.evaluate(async () => {
      const p = DB.clip.createProvider({ kind: 'youtube', id: 'wpzuaxNZD2k' }, T.hooks());
      p.mount(document.getElementById('mon2')); // before load
      const info = await p.load();
      await T.frames(3);
      const m = document.getElementById('mon2').getBoundingClientRect();
      const ifr = document.querySelector('#mon2 iframe');
      const r = ifr ? ifr.getBoundingClientRect() : null;
      const out = { info, vertical: p.vertical, w: r && r.width, h: r && r.height, off: r && (r.left + r.width / 2) - (m.left + m.width / 2), pe: ifr && getComputedStyle(ifr).pointerEvents };
      p.destroy();
      out.gone = !document.querySelector('#mon2 iframe') && !document.querySelector('#mon2 .dbclip-embed');
      const s = DB.clip.createProvider({ kind: 'youtube', id: 'aBcDeFgHiJk', shorts: true }, T.hooks());
      out.shorts = s.vertical && s.aspect < 1;
      s.destroy();
      return out;
    });
    check(vt.vertical && near(vt.info.aspect, 9 / 16, 1e-6) && near(vt.w, 270 * 9 / 16, 1.5) && near(vt.h, 270, 1) && near(vt.off, 0, 1) && vt.pe === 'none',
      'vertical featured clip: pillarboxed ' + f2(vt.w) + 'x' + f2(vt.h) + ' centred (mounted before load)', vt);
    check(vt.shorts, 'shorts:true link -> vertical');
    check(vt.gone, 'destroy() removes the embed from the host');

    const mv = await page.evaluate(async () => {
      const p = yp, ifr = document.querySelector('#mon iframe');
      ifr.contentWindow.__marker = 42;
      const n = __ytMock.created.length, before = p.time();
      p.unmount();
      const parked = !!document.querySelector('.dbclip-park iframe[data-video-id="mFl8nzZuExE"]') && !document.querySelector('#mon iframe');
      p.mount(document.getElementById('mon2'));
      const ifr2 = document.querySelector('#mon2 iframe');
      await p.play();
      await T.sleep(200);
      const r = { parked, same: ifr2 === ifr, marker: ifr2 && ifr2.contentWindow.__marker, created: __ytMock.created.length - n, before, playing: p.playing(), after: p.time() };
      p.pause();
      return r;
    });
    check(mv.parked && mv.same && mv.marker === 42 && mv.created === 0 && mv.playing && mv.after > mv.before, 'unmount/mount moves the live player with moveBefore (same frame, not reloaded, still plays)', mv);

    const rb = await page.evaluate(async () => {
      const p = yp, saved = Element.prototype.moveBefore;
      try {
        delete Element.prototype.moveBefore;
        await p.seek(25);
        const n = __ytMock.created.length;
        p.mount(document.getElementById('mon'));
        await p.play();
        const pl = T.frameOf(p).player;
        const r = { created: __ytMock.created.length - n, inHost: !!document.querySelector('#mon iframe'), media: pl.media(), time: p.time(), playing: p.playing(), muted: pl.muted, vol: pl.vol };
        p.pause();
        return r;
      } finally { Element.prototype.moveBefore = saved; }
    });
    check(rb.created === 1 && rb.inHost && near(rb.media, 25, 0.6) && near(rb.time, rb.media, 0.4) && rb.playing && !rb.muted && rb.vol === 100,
      'without moveBefore the player is rebuilt in the new host and resumes at 25 s (' + f2(rb.media) + ')', rb);

    const er = await page.evaluate(async () => {
      const out = {};
      for (const id of ['AAAAAAAA101', 'AAAAAAAA150', 'AAAAAAAA100', 'AAAAAAAAA_2', 'AAAAAAAAA_5']) {
        const h = T.hooks(), p = DB.clip.createProvider({ kind: 'youtube', id }, h);
        out[id] = { e: await T.errOf(p.load()), hookErrors: h.errors.length };
        p.destroy();
      }
      const h0 = T.hooks(), p0 = DB.clip.createProvider({ kind: 'youtube', id: 'BBBBBBBBB_0' }, h0);
      out.firstPlay = { e: await T.errOf(p0.load()), hook: h0.errors.length };
      p0.destroy();
      const h = T.hooks(), p = DB.clip.createProvider({ kind: 'youtube', id: 'BBBBBBBBB_1' }, h);
      await p.load();
      out.runtime = { e: await T.errOf(p.play()), hook: h.errors.slice() };
      p.destroy();
      const z = DB.clip.createProvider({ kind: 'youtube', id: 'CCCCCCCCCC0' }, T.hooks());
      out.zero = await z.load();
      out.zeroState = T.frameOf(z).player.state();
      z.destroy();
      out.bad = await T.errOf(DB.clip.createProvider({ kind: 'youtube', id: 'nope' }, T.hooks()).load());
      __ytMock.readyDelay = 3000;
      const d = DB.clip.createProvider({ kind: 'youtube', id: 'DDDDDDDDDDD' }, T.hooks());
      d.mount(document.getElementById('mon2'));
      const dl = d.load();
      await T.sleep(150);
      const t0 = performance.now();
      d.destroy();
      out.destroyedLoad = { e: await T.errOf(dl), ms: performance.now() - t0, left: document.querySelectorAll('#mon2 iframe').length };
      out.seekAfterDestroy = await T.errOf(d.seek(3));
      __ytMock.readyDelay = 60;
      out.apiLoads = __ytMock.apiLoads;
      out.scripts = document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').length;
      return out;
    });
    const emb = /doesn't allow it to be played inside other sites/;
    check(er.AAAAAAAA101.e && er.AAAAAAAA101.e.code === 'yt-101' && emb.test(er.AAAAAAAA101.e.message), 'onError 101 -> "' + (er.AAAAAAAA101.e && er.AAAAAAAA101.e.message) + '"', er.AAAAAAAA101);
    check(er.AAAAAAAA150.e && er.AAAAAAAA150.e.code === 'yt-150' && emb.test(er.AAAAAAAA150.e.message), 'onError 150 -> embedding not allowed', er.AAAAAAAA150);
    check(er.AAAAAAAA100.e && er.AAAAAAAA100.e.code === 'yt-100' && /removed or is private/.test(er.AAAAAAAA100.e.message), 'onError 100 -> "' + (er.AAAAAAAA100.e && er.AAAAAAAA100.e.message) + '"', er.AAAAAAAA100);
    check(er.AAAAAAAAA_2.e && er.AAAAAAAAA_2.e.code === 'yt-2' && /isn't valid/.test(er.AAAAAAAAA_2.e.message), 'onError 2 -> "' + (er.AAAAAAAAA_2.e && er.AAAAAAAAA_2.e.message) + '"', er.AAAAAAAAA_2);
    check(er.AAAAAAAAA_5.e && er.AAAAAAAAA_5.e.code === 'yt-5' && /couldn't play this video/.test(er.AAAAAAAAA_5.e.message), 'onError 5 -> "' + (er.AAAAAAAAA_5.e && er.AAAAAAAAA_5.e.message) + '"', er.AAAAAAAAA_5);
    check(['AAAAAAAA101', 'AAAAAAAA150', 'AAAAAAAA100', 'AAAAAAAAA_2', 'AAAAAAAAA_5'].every((k) => er[k].hookErrors === 0), 'load-time errors reject load() only (no duplicate onError)');
    check(er.firstPlay.e && er.firstPlay.e.code === 'yt-150' && er.firstPlay.hook === 0, 'a video that refuses to play inside other sites fails at load (the priming play), not mid-dub', er.firstPlay);
    check(er.runtime.e && er.runtime.e.code === 'yt-101' && er.runtime.hook.length === 1 && er.runtime.hook[0][0] === 'yt-101', 'error after load: play() rejects and hooks.onError fires once', er.runtime);
    check(er.zero.duration === 42 && er.zeroState === 2, 'getDuration() 0 until played: muted priming finds 42 s and leaves it paused', er);
    check(er.bad && er.bad.code === 'yt-2', 'malformed id refused before touching YouTube', er.bad);
    check(er.destroyedLoad.e && er.destroyedLoad.e.code === 'destroyed' && er.destroyedLoad.ms < 500 && er.destroyedLoad.left === 0,
      'destroy() while the player is still starting ends load() at once (' + er.destroyedLoad.ms.toFixed(0) + ' ms)', er.destroyedLoad);
    check(er.seekAfterDestroy === null, 'seek() is best effort: resolves (never rejects) after destroy', er.seekAfterDestroy);
    check(er.apiLoads === 1 && er.scripts === 1 && log.ytHits === 1, 'the IFrame API script is loaded once for all players', { apiLoads: er.apiLoads, scripts: er.scripts, hits: log.ytHits });
  } catch (e) {
    check(false, 'youtube: ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  check(!log.pageErrors.length, 'no page errors', log.pageErrors);
  check(!log.blocked.length, 'no other network requests', log.blocked);
  await ctx.close();

  group('YouTube API unreachable / not answering');
  const ab = await openPage(browser, { yt: 'abort' });
  try {
    const r = await ab.page.evaluate(async () => {
      const p = DB.clip.createProvider({ kind: 'youtube', id: 'mFl8nzZuExE' }, T.hooks());
      const t0 = performance.now();
      const e = await T.errOf(p.load());
      return { e, ms: performance.now() - t0, scripts: document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').length };
    });
    check(r.e && r.e.code === 'yt-offline' && /Can't reach YouTube/.test(r.e.message) && r.ms < 3000 && r.scripts === 0, 'script fails to load -> "' + (r.e && r.e.message) + '" at once (' + r.ms.toFixed(0) + ' ms)', r);
    await ab.ctx.unroute('https://www.youtube.com/iframe_api');
    await ab.ctx.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: YT_MOCK }));
    const r2 = await ab.page.evaluate(async () => {
      const p = DB.clip.createProvider({ kind: 'youtube', id: 'mFl8nzZuExE' }, T.hooks());
      const info = await p.load();
      p.destroy();
      return info;
    });
    check(r2.duration === 120, 'a later attempt loads the API again and works', r2);
  } catch (e) {
    check(false, 'abort: ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  await ab.ctx.close();

  const hg = await openPage(browser, { yt: 'hang' });
  try {
    const r = await hg.page.evaluate(async () => {
      const dflt = DB.clip._cfg.apiTimeout;
      DB.clip._cfg.apiTimeout = 1500;
      const p = DB.clip.createProvider({ kind: 'youtube', id: 'mFl8nzZuExE' }, T.hooks());
      const t0 = performance.now();
      const e = await T.errOf(p.load());
      return { dflt, e, ms: performance.now() - t0 };
    });
    check(r.dflt === 10000, 'API timeout defaults to 10 s');
    check(r.e && r.e.code === 'yt-offline' && /Can't reach YouTube/.test(r.e.message) && r.ms >= 1400 && r.ms < 3000, 'API never calls back -> "' + (r.e && r.e.message) + '" after the timeout (' + r.ms.toFixed(0) + ' ms)', r);
  } catch (e) {
    check(false, 'hang: ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  check(!hg.log.pageErrors.length, 'no page errors', hg.log.pageErrors);
  await hg.ctx.close();
}

/* ------------------------------------------------------------------ */
async function testTikTok(browser) {
  group('TikTok provider (mock player v1 at https://www.tiktok.com/player/v1/<id>)');
  const { ctx, page, log } = await openPage(browser, { tt: true });
  const ID = '7234567890123456789';
  const mockFrame = () => page.frames().filter((f) => f.url().indexOf('/player/v1/' + ID) >= 0).pop();
  try {
    const a = await page.evaluate(async (id) => {
      const h = (window.th = T.hooks());
      const p = (window.tp = DB.clip.createProvider({ kind: 'tiktok', id }, h));
      const t0 = performance.now();
      const info = await p.load();
      const ms = performance.now() - t0;
      p.mount(document.getElementById('mon'));
      await T.frames(3);
      const ifr = document.querySelector('#mon iframe');
      const r = ifr.getBoundingClientRect(), m = document.getElementById('mon').getBoundingClientRect();
      return {
        info, ms, kind: p.kind, label: p.label, canCapture: p.canCapture, audioControl: p.audioControl, vertical: p.vertical, duration: p.duration,
        src: ifr.src, allow: ifr.getAttribute('allow'), pe: getComputedStyle(ifr).pointerEvents, w: r.width, h: r.height,
        off: r.left + r.width / 2 - (m.left + m.width / 2), states: h.states.slice(), time: p.time(), playing: p.playing(), env: DB.clip.envProblem('tiktok'),
      };
    }, ID);
    check(a.env === null, 'envProblem("tiktok") is null over http');
    check(a.info.duration === 30 && a.duration === 30 && near(a.info.aspect, 9 / 16, 1e-6), 'load(): duration ' + a.info.duration + ' s from onCurrentTime, 9:16 (' + a.ms.toFixed(0) + ' ms)', a);
    check(a.kind === 'tiktok' && a.label === 'TikTok' && a.canCapture === false && a.audioControl === 'mute' && a.vertical === true, 'kind / label / no capture / mute-only audio / vertical');
    const want = 'https://www.tiktok.com/player/v1/' + ID + '?controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';
    check(a.src === want, 'iframe src is the official player v1 URL with every control hidden', a.src);
    check(/autoplay/.test(a.allow) && /fullscreen/.test(a.allow) && /encrypted-media/.test(a.allow) && a.pe === 'none', 'allow="autoplay; fullscreen; encrypted-media", pointer-events none', a);
    check(near(a.w, 202.5, 1.5) && near(a.h, 360, 1) && near(a.off, 0, 1), 'pillarboxed 9:16 in the 640x360 host (' + f2(a.w) + 'x' + f2(a.h) + ')', a);
    check(a.states.join() === 'loading,ready' && !a.playing && near(a.time, 0, 0.3), 'after load: paused at 0, hooks saw loading, ready', a);
    const ms = await mockFrame().evaluate(() => window.__state);
    const rec = ms.received.join(' ');
    check(ms.dropped.length > 0 && /mute play/.test(rec) && /pause seekTo:0/.test(rec) && rec.indexOf('pause') > rec.indexOf('play'),
      'startup dance: commands re-sent until the player listens, mute + play, then pause + seekTo(0) (' + rec + '; dropped ' + ms.dropped.join(' ') + ')', ms);
    check(ms.state === 2 && near(ms.t, 0, 0.3) && ms.muted === false, 'player left paused at 0 and unmuted (level 1)', ms);

    const sk = await page.evaluate(async () => {
      const t0 = performance.now();
      await tp.seek(10);
      return { ms: performance.now() - t0, time: tp.time() };
    });
    let st = await mockFrame().evaluate(() => window.__state);
    check(near(sk.time, 10, 0.05) && near(st.t, 10, 0.05) && st.state === 2 && sk.ms < 1600, 'seek(10) while paused (' + sk.ms.toFixed(0) + ' ms)', { sk, t: st.t });

    const pl = await page.evaluate(async () => {
      const t0 = performance.now();
      await tp.play();
      const latency = performance.now() - t0;
      const samples = await T.samples(() => [performance.now(), tp.time()], 1500);
      return { latency, samples, playing: tp.playing(), states: th.states.slice(), last: tp.time() };
    });
    st = await mockFrame().evaluate(() => ({ state: window.__state.state, t: window.__state.t, anchor: window.__state.anchor, now: performance.now() }));
    const mediaNow = st.state === 1 ? st.t + (st.now - st.anchor) / 1000 : st.t;
    const ts = pl.samples.map((x) => x[1]);
    const wall = (pl.samples[pl.samples.length - 1][0] - pl.samples[0][0]) / 1000;
    check(pl.playing && st.state === 1 && pl.states.indexOf('playing') >= 0, 'play() resolves when the player reports playing (' + pl.latency.toFixed(0) + ' ms)', pl.states);
    check(monotonic(ts) >= 0 && maxStep(ts) < 0.1, 'time() monotonic and smooth (max step ' + maxStep(ts).toFixed(3) + ' s; the player reports every 250 ms)', { worst: monotonic(ts), step: maxStep(ts) });
    check(near(ts[ts.length - 1] - ts[0], wall, 0.3) && near(pl.last, mediaNow, 0.4), 'time() tracks the player (' + f2(pl.last) + ' vs ' + f2(mediaNow) + ')', { last: pl.last, mediaNow });

    const du = await page.evaluate(async () => {
      tp.setAudio(0); await T.sleep(120);
      tp.setAudio(0.3); await T.sleep(60);
      tp.setAudio(0.7); await T.sleep(120);
      for (let i = 0; i < 10; i++) tp.setAudio(1);
      tp.setAudio(0); await T.sleep(120);
      const m = tp.muted();
      tp.setAudio(1); await T.sleep(120);
      return { mutedReport: m, after: tp.muted() };
    });
    st = await mockFrame().evaluate(() => window.__state);
    const tail = st.received.filter((x) => /^(mute|unMute)$/.test(x)).slice(-4).join(' ');
    check(tail === 'mute unMute mute unMute' && du.mutedReport === true && du.after === false && st.muted === false,
      'ducking = mute/unMute, only on change (last: ' + tail + ')', { du, tail });

    // messages that must be ignored
    const before = await page.evaluate(() => ({ t: tp.time(), d: tp.duration, playing: tp.playing(), errors: th.errors.length }));
    await page.evaluate(() => {
      window.postMessage({ type: 'onCurrentTime', value: { currentTime: 999, duration: 999 }, 'x-tiktok-player': true }, '*');
      window.postMessage(JSON.stringify({ type: 'onStateChange', value: 2, 'x-tiktok-player': true }), '*');
      window.postMessage({ type: 'onError', value: 1, 'x-tiktok-player': true }, '*');
    });
    await mockFrame().evaluate(() => {
      parent.postMessage({ type: 'onCurrentTime', value: { currentTime: 444, duration: 444 } }, '*');
      parent.postMessage({ type: 'onStateChange', value: 2, 'x-tiktok-player': 'yes' }, '*');
      parent.postMessage('{"type":"onError","value":1', '*');
    });
    await page.evaluate(async () => {
      const f = document.createElement('iframe');
      f.id = 'other';
      f.src = 'https://www.tiktok.com/player/v1/1111111111111111111';
      document.body.appendChild(f);
      await new Promise((r) => { f.onload = r; });
    });
    const other = page.frames().find((f) => f.url().indexOf('1111111111111111111') >= 0);
    await other.evaluate(() => {
      parent.postMessage({ type: 'onCurrentTime', value: { currentTime: 555, duration: 555 }, 'x-tiktok-player': true }, '*');
      parent.postMessage({ type: 'onError', value: 5, 'x-tiktok-player': true }, '*');
    });
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => ({ t: tp.time(), d: tp.duration, playing: tp.playing(), errors: th.errors.length }));
    check(after.t < 100 && after.t > before.t && after.d === 30 && after.playing && after.errors === 0,
      'ignored: same-page fakes (wrong origin), unflagged / malformed messages from the player, and messages from another tiktok.com frame', { before, after });

    const pz = await page.evaluate(async () => {
      tp.pause();
      await T.sleep(300);
      const a = tp.time();
      await T.sleep(200);
      return { playing: tp.playing(), a, b: tp.time() };
    });
    st = await mockFrame().evaluate(() => window.__state);
    check(!pz.playing && st.state === 2 && near(pz.a, pz.b, 0.001) && near(pz.b, st.t, 0.35), 'pause()', { pz, t: st.t });

    // paused, then stepped forward: the player reports where each seek landed, which is not playback
    const sp = await page.evaluate(async () => {
      for (const t of [8, 9, 10]) { await tp.seek(t); await T.sleep(350); }
      await T.sleep(400);
      const afterSeeks = tp.playing();
      tp.pause(); // a pause sent to a player that is already paused: no state report comes back
      await T.sleep(200);
      const afterPause = tp.playing();
      const t0 = performance.now();
      const err = await T.errOf(tp.play());
      const ms = performance.now() - t0;
      await T.sleep(700);
      const r = { afterSeeks, afterPause, err, ms, playing: tp.playing(), t: tp.time() };
      tp.pause();
      await T.sleep(300);
      return r;
    });
    st = await mockFrame().evaluate(() => window.__state);
    const rcv = st.received || [];
    check(!sp.afterSeeks && !sp.afterPause && !sp.err && sp.playing && sp.t > 10.3 && rcv.lastIndexOf('play') > rcv.lastIndexOf('seekTo:10') && st.state === 2,
      'seeks while paused are not taken for playback; play() afterwards really starts it (' + sp.ms.toFixed(0) + ' ms)', { sp, received: rcv.slice(-6) });

    // play() cancelled by pause(): settles at once as 'cancelled' (never resolves later and pauses someone else)
    const cx = await page.evaluate(async () => {
      const t0 = performance.now();
      const pr = T.errOf(tp.play());
      tp.pause();
      const e = await pr;
      const ms = performance.now() - t0;
      await T.sleep(700);
      return { code: e && e.code, ms, playing: tp.playing() };
    });
    st = await mockFrame().evaluate(() => window.__state);
    check(cx.code === 'cancelled' && cx.ms < 250 && !cx.playing && st.state === 2, 'play() then pause(): play() rejects at once as "cancelled", the player stays paused', { cx, state: st.state });

    const rb = await page.evaluate(async () => {
      const saved = Element.prototype.moveBefore;
      try {
        delete Element.prototype.moveBefore;
        await tp.seek(5);
        const old = document.querySelector('#mon iframe');
        tp.mount(document.getElementById('mon2'));
        await tp.play();
        await T.sleep(100);
        const now = document.querySelector('#mon2 iframe');
        const r = { moved: !!now && now !== old && !old.isConnected, time: tp.time(), playing: tp.playing() };
        tp.pause();
        await T.sleep(200);
        return r;
      } finally { Element.prototype.moveBefore = saved; }
    });
    const fr2 = mockFrame();
    st = fr2 ? await fr2.evaluate(() => window.__state) : {};
    check(rb.moved && near(rb.time, 5, 0.6) && rb.playing && /seekTo:5/.test((st.received || []).join(' ')),
      'without moveBefore the embed is rebuilt in the new host and seeks back to 5 s', { rb, received: st.received });

    const ee = await page.evaluate(async () => {
      const out = {};
      const h = T.hooks();
      const p = DB.clip.createProvider({ kind: 'tiktok', id: '7234567890123450000' }, h);
      out.err = await T.errOf(p.load());
      out.hook = h.errors.length;
      p.destroy();
      DB.clip._cfg.ttTimeout = 2000;
      const q = DB.clip.createProvider({ kind: 'tiktok', id: '7234567890123459999' }, T.hooks());
      const t0 = performance.now();
      out.slow = await T.errOf(q.load());
      out.ms = performance.now() - t0;
      window.__slowTT = q; // destroyed below, after checking that it went quiet
      out.bad = await T.errOf(DB.clip.createProvider({ kind: 'tiktok', id: '123' }, T.hooks()).load());
      tp.destroy();
      out.gone = !document.querySelector('#mon2 iframe') && !document.querySelector('#mon2 .dbclip-embed');
      window.postMessage({ type: 'onCurrentTime', value: { currentTime: 1, duration: 2 }, 'x-tiktok-player': true }, '*');
      out.afterDestroy = await T.errOf(tp.play());
      out.seekAfterDestroy = await T.errOf(tp.seek(2));
      return out;
    });
    // after a failed startup the provider stops sending mute + play into the (parked) player
    const slowFr = page.frames().find((f) => /\/player\/v1\/7234567890123459999/.test(f.url()));
    let quiet = null;
    if (slowFr) {
      await slowFr.evaluate(() => { window.__got = []; window.addEventListener('message', (e) => { const d = typeof e.data === 'string' ? e.data : JSON.stringify(e.data); window.__got.push(d); }); });
      await new Promise((r) => setTimeout(r, 2500));
      quiet = await slowFr.evaluate(() => window.__got.filter((d) => /"play"|"mute"/.test(d)).length);
    }
    await page.evaluate(() => { window.__slowTT.destroy(); });
    check(slowFr && quiet === 0, 'after "didn\'t start" no more mute / play messages go to that player (' + quiet + ' in 2.5 s)', quiet);
    check(ee.err && ee.err.code === 'tt-error' && /can't play this video/.test(ee.err.message) && ee.hook === 0, 'player onError -> "' + (ee.err && ee.err.message) + '"', ee);
    check(ee.slow && ee.slow.code === 'tt-timeout' && ee.ms >= 1900 && ee.ms < 3500, 'player never answers -> "' + (ee.slow && ee.slow.message) + '" (' + ee.ms.toFixed(0) + ' ms)', ee);
    check(ee.bad && ee.bad.code === 'tt-error', 'malformed TikTok id refused', ee.bad);
    check(ee.gone && ee.afterDestroy && ee.afterDestroy.code === 'destroyed' && ee.seekAfterDestroy === null, 'destroy() removes the iframe; later play() rejects cleanly, seek() resolves', ee);
  } catch (e) {
    check(false, 'tiktok: ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  check(!log.pageErrors.length, 'no page errors', log.pageErrors);
  check(!log.blocked.length, 'no other network requests', log.blocked);
  await ctx.close();
}

/* ------------------------------------------------------------------ */
async function testEnv(browser) {
  group('envProblem / sourceKey');
  const fileHarness = path.join(TMP, 'harness.html');
  fs.writeFileSync(fileHarness, harness('file://' + ROOT.split(path.sep).join('/') + '/'));
  const { ctx, page, log } = await openPage(browser, { url: 'file://' + fileHarness });
  try {
    const r = await page.evaluate(async () => {
      const y = DB.clip.envProblem('youtube'), t = DB.clip.envProblem('tiktok'), f = DB.clip.envProblem('file'), x = DB.clip.envProblem('vhs');
      const e = await T.errOf(DB.clip.createProvider({ kind: 'youtube', id: 'mFl8nzZuExE' }, T.hooks()).load());
      const e2 = await T.errOf(DB.clip.createProvider({ kind: 'tiktok', id: '7234567890123456789' }, T.hooks()).load());
      return {
        y, t, f, x, e, e2, scripts: document.querySelectorAll('script[src*="youtube"]').length, frames: document.querySelectorAll('iframe').length,
        k1: DB.clip.sourceKey({ kind: 'youtube', id: 'mFl8nzZuExE' }), k2: DB.clip.sourceKey({ kind: 'tiktok', id: '7234567890123456789' }),
        k3: DB.clip.sourceKey({ kind: 'youtube', id: 'x"><img>' }), k4: DB.clip.sourceKey(null), k5: DB.clip.sourceKey({ kind: 'tiktok', id: '12' }),
      };
    });
    const msg = /start\.bat/.test(r.y) && /\.\/start\.sh/.test(r.y) && /http:\/\/localhost:8765/.test(r.y);
    check(msg && r.y === r.t, 'from file://, YouTube and TikTok explain the local server: "' + r.y + '"', r);
    check(r.f === null && typeof r.x === 'string', 'local files work from file://', r);
    check(r.e && r.e.code === 'env' && r.e2 && r.e2.code === 'env' && r.scripts === 0 && r.frames === 0, 'load() from file:// refuses without touching the network', r);
    check(r.k1 === 'yt:mFl8nzZuExE' && r.k2 === 'tt:7234567890123456789' && r.k3 === null && r.k4 === null && r.k5 === null, 'sourceKey yt:/tt: and rejects junk ids', r);
  } catch (e) {
    check(false, 'env: ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  check(!log.pageErrors.length, 'no page errors', log.pageErrors);
  check(!log.blocked.length, 'no network requests', log.blocked);
  await ctx.close();
}

/* ------------------------------------------------------------------ */
async function testRealYouTube() {
  group('Bonus: the real YouTube IFrame API (through the proxy, if reachable)');
  if (!REAL_YT) { skip('REAL_YT=0'); return; }
  const proxy = process.env.https_proxy || process.env.HTTPS_PROXY;
  let browser;
  try {
    // Playwright sends loopback through the proxy unless told otherwise: our harness server must bypass it
    browser = await chromium.launch(proxy ? { args: ARGS, proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : { args: ARGS });
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e.message || e)));
    await page.goto(BASE + '/__harness.html');
    const r = await page.evaluate(async () => {
      DB.clip._cfg.readyTimeout = 20000;
      const h = T.hooks();
      const p = DB.clip.createProvider({ kind: 'youtube', id: 'mFl8nzZuExE' }, h);
      const out = {};
      const t0 = performance.now();
      const race = await Promise.race([p.load().then((i) => ({ info: i }), (e) => ({ err: { code: e.code, message: e.message } })), T.sleep(45000).then(() => ({ err: { code: 'test-timeout' } }))]);
      out.ms = performance.now() - t0;
      Object.assign(out, race);
      out.api = !!(window.YT && window.YT.Player);
      out.iframe = (document.querySelector('.dbclip-embed iframe') || {}).src || null;
      p.destroy();
      return out;
    });
    if (r.info && r.info.duration > 0) {
      check(true, 'real API loaded, player ready, duration ' + f2(r.info.duration) + ' s for "Do You Know the Muffin Man?" (' + r.ms.toFixed(0) + ' ms)');
      check(/^https:\/\/www\.youtube\.com\/embed\/mFl8nzZuExE\?/.test(r.iframe || ''), 'embed iframe on www.youtube.com/embed', r.iframe);
    } else if (r.api) {
      skip('real API loaded but the player gave no duration (' + JSON.stringify(r.err) + '); video hosts are not reachable here');
    } else {
      skip('YouTube not reachable from this machine (' + JSON.stringify(r.err) + ')');
    }
    if (errs.length) notes.push('real YouTube page errors: ' + errs.join(' | '));
  } catch (e) {
    skip('real YouTube check could not run: ' + (e && e.message ? e.message.split('\n')[0] : e));
  } finally {
    if (browser) await browser.close();
  }
}

/* ------------------------------------------------------------------ */
(async () => {
  const t0 = Date.now();
  // a hung step must fail the run, not block it
  setTimeout(() => {
    console.log('\nFAIL: watchdog - the run took over 6 minutes (last section: ' + section + ')');
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }, 360000).unref();
  console.log('DUB BOOTH clip provider tests\nmedia: ' + TMP);
  let server = null, browser = null;
  try {
    makeMedia();
    server = await startServer();
    BASE = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ args: ARGS });
    await testFile(browser);
    await testYouTube(browser);
    await testTikTok(browser);
    await testEnv(browser);
  } catch (e) {
    check(false, 'test run: ' + (e && e.stack ? e.stack : e));
  } finally {
    if (browser) await browser.close();
  }
  await testRealYouTube();
  if (server) server.close();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* */ }
  if (notes.length) { console.log('\nNotes'); notes.forEach((n) => console.log('  - ' + n)); }
  console.log('\n' + (failures.length ? 'FAIL: ' + failures.length + ' of ' + (passed + failures.length) + ' checks failed' : 'PASS: all ' + passed + ' checks passed') +
    (skipped ? ' (' + skipped + ' skipped)' : '') + ' in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(failures.length ? 1 : 0);
})();
