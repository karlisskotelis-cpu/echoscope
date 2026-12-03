#!/usr/bin/env node
/*
 * DUB BOOTH smoke / integration test (Node + Playwright/Chromium).
 *
 *   node dub-booth/tests/smoke.js            # from the repo root (or any directory)
 *   SHOTS_DIR=/some/dir node dub-booth/tests/smoke.js   # also save screenshots of every screen
 *   PHASES=C,D node dub-booth/tests/smoke.js             # run only some phases (default A,B,C,D)
 *
 * Static: index.html loads util, kit, every js/scenes/*.js, audio, game (in that order).
 * Phase A (desktop 1280x800, MIC mode): a fake microphone plays a generated WAV with a
 *   voice-like burst every 6 s. The test finds the burst phase from the live input meter and
 *   starts each take so the line's cue window lines up with a burst. Full playthroughs (every
 *   line scored, premiere, results, best grade saved) of "marigold" and "souffle".
 * Phase B (phone 390x844, BABBLE mode): Space (and the on-screen TALK button for one line)
 *   is held exactly during each line window of "marigold"; premiere, results, video export.
 * Phase C (desktop, BABBLE mode): EVERY registered scene: its reel thumbnail renders, the booth
 *   opens with a drawn monitor, rehearse runs, line 1 is recorded and scored; plus an offline
 *   render of each cast member's guide voice (audible, and the characters differ in pitch).
 * Phase D (desktop, BABBLE mode, bus taps) on "orbit": a full rehearse (guide voices audible in
 *   their windows and silent outside, per-character pitch, music on, every sfx on time); a full
 *   playthrough (no music and no scene sfx during takes; one line deliberately half-voiced);
 *   then the premiere (music, every take audible in its window, sfx on time, and each mouth
 *   following the recorded take, so the half-voiced line's mouth shuts halfway through).
 * Fails on any page error or console error, a missing scene file, scene draw errors,
 * unscored takes, or a premiere that never reaches its results.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  console.error('This test needs Playwright: npm i -D playwright (or run where it is installed).');
  process.exit(2);
}

const ROOT = path.resolve(__dirname, '..');
const INDEX = 'file://' + path.join(ROOT, 'index.html');
const SHOTS = process.env.SHOTS_DIR ? path.resolve(process.env.SHOTS_DIR) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const PHASES = (process.env.PHASES || 'A,B,C,D').toUpperCase().split(',').map((s) => s.trim());

const PERIOD = 6.0, BURST = 2.2;
const failures = [], notes = [];
function fail(msg) { failures.push(msg); console.log('  FAIL ' + msg); }
function ok(msg) { console.log('  ok   ' + msg); }
function check(cond, msg) { if (cond) ok(msg); else fail(msg); return cond; }
/** Runtime guard for every context: the built-in reels must not make a single network request. Local files only:
 *  a file: URL with a host (file://host/...) is a network share (SMB on Windows), so it counts as a request too. */
async function guardNet(ctx, label) {
  await ctx.route((u) => !/^(?:file:\/\/\/|data:|blob:|about:)/.test(u.href), (r) => { fail(label + ': network request to ' + r.request().url()); r.abort(); });
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[(s.length / 2) | 0] : 0; };
const maxOf = (a) => a.reduce((m, x) => (x > m ? x : m), 0);
const f3 = (x) => (x == null ? '-' : x.toFixed(3));

/* ---------- a 6 s looping "voice": 2.2 s of syllabic harmonic buzz, then near-silence ---------- */
function makeWav(file) {
  const sr = 48000, n = Math.round(PERIOD * sr);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let ph = 0, seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) - 0.5;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = rnd() * 0.0006;
    if (t < BURST) {
      const f0 = 140 * (1 + 0.03 * Math.sin(2 * Math.PI * 5.5 * t));
      ph += (2 * Math.PI * f0) / sr;
      let s = 0;
      for (let h = 1; h <= 12; h++) {
        const f = f0 * h;
        const w = Math.exp(-Math.pow((f - 650) / 260, 2)) + 0.6 * Math.exp(-Math.pow((f - 1500) / 300, 2)) + 0.3 / h;
        s += Math.sin(ph * h) * w;
      }
      const am = 0.62 + 0.38 * Math.abs(Math.sin(Math.PI * 4.6 * t));
      const edge = Math.min(1, t / 0.01, (BURST - t) / 0.01);
      v += 0.22 * s * am * edge;
    }
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

/* In-page helpers: f0 estimate (normalised autocorrelation) and canvas pixel stats. */
function pageHelpers() {
  window.__f0 = function (x, sr, from, N) {
    from = from || 0; N = N || 2048;
    const lo = Math.floor(sr / 520), hi = Math.floor(sr / 55), M = N - hi;
    if (from + N > x.length) return 0;
    let e0 = 0;
    for (let i = 0; i < M; i++) e0 += x[from + i] * x[from + i];
    if (e0 < 1e-6) return 0;
    const r = new Float32Array(hi + 2);
    let best = 0;
    for (let L = lo; L <= hi; L++) {
      let s = 0;
      for (let i = 0; i < M; i++) s += x[from + i] * x[from + i + L];
      r[L] = s / e0;
      if (r[L] > best) best = r[L];
    }
    if (best < 0.3) return 0;
    for (let L = lo + 1; L < hi; L++) if (r[L] > 0.85 * best && r[L] >= r[L - 1] && r[L] >= r[L + 1]) return sr / L;
    return 0;
  };
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < h; k++) {
          const a = i + k, b = a + h;
          const br = re[b] * cr - im[b] * ci, bi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - br; im[b] = im[a] - bi; re[a] += br; im[a] += bi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  /** YIN pitch at x[from..]: {f, ap} (ap = aperiodicity: ~0 for a clean pitch, ~0.5+ for noise/growl). */
  function yin(x, sr, from) {
    const W = 1024, tmin = Math.floor(sr / 600), tmax = Math.floor(sr / 50);
    const d = new Float32Array(tmax + 1), cm = new Float32Array(tmax + 1);
    for (let tau = 1; tau <= tmax; tau++) { let s = 0; for (let i = 0; i < W; i++) { const v = x[from + i] - x[from + i + tau]; s += v * v; } d[tau] = s; }
    let run = 0;
    for (let tau = 1; tau <= tmax; tau++) { run += d[tau]; cm[tau] = (d[tau] * tau) / (run || 1); }
    for (let tau = tmin; tau < tmax; tau++) {
      if (cm[tau] < 0.15) { while (tau + 1 < tmax && cm[tau + 1] < cm[tau]) tau++; return { f: sr / tau, ap: cm[tau] }; }
    }
    let bi = tmin;
    for (let tau = tmin; tau <= tmax; tau++) if (cm[tau] < cm[bi]) bi = tau;
    return { f: sr / bi, ap: cm[bi] };
  }
  /** Voice signature of a mono render: median YIN pitch/aperiodicity + 32-band log long-term spectrum. */
  window.__voiceSig = function (x, sr) {
    const n = 1024, bands = new Float64Array(32), fs = [], aps = [];
    let frames = 0, e2 = 0;
    for (let i = 0; i < x.length; i++) e2 += x[i] * x[i];
    for (let o = Math.floor(0.1 * sr); o + 4096 < x.length; o += 1500) {
      let e = 0;
      for (let i = 0; i < n; i++) e += x[o + i] * x[o + i];
      if (Math.sqrt(e / n) < 0.05) continue;
      const y = yin(x, sr, o);
      fs.push(y.f); aps.push(y.ap);
      const re = new Float64Array(n), im = new Float64Array(n);
      for (let i = 0; i < n; i++) re[i] = x[o + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
      fft(re, im);
      for (let k = 2; k < n / 2; k++) {
        const f = (k * sr) / n;
        if (f > 8000) break;
        const b = Math.floor((32 * Math.log(f / 80)) / Math.log(100));
        if (b >= 0 && b < 32) bands[b] += re[k] * re[k] + im[k] * im[k];
      }
      frames++;
    }
    const med = (a) => { const z = a.slice().sort((p, q) => p - q); return z.length ? z[(z.length / 2) | 0] : 0; };
    return { rms: Math.sqrt(e2 / x.length), f0: med(fs), ap: med(aps), frames: frames, lt: Array.from(bands, (v) => Math.log10(v / Math.max(1, frames) + 1e-12)) };
  };
  window.__sigDist = function (a, b) { let d = 0; for (let i = 0; i < 32; i++) d += Math.abs(a.lt[i] - b.lt[i]); return d / 32; };
  window.__cvStats = function (sel) {
    const cv = document.querySelector(sel);
    if (!cv || !cv.width || !cv.height) return null;
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    const step = Math.max(1, Math.floor(d.length / 4 / 6000));
    let n = 0, s = 0, s2 = 0;
    const cols = new Set();
    for (let i = 0; i < d.length; i += 4 * step) {
      const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      s += l; s2 += l * l; n++;
      cols.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4));
    }
    const m = s / n;
    return { w: cv.width, h: cv.height, mean: m, sd: Math.sqrt(Math.max(0, s2 / n - m * m)), colors: cols.size };
  };
}

function attachLogging(page, label) {
  const log = { errors: [], missing: [], sceneWarnings: [] };
  page.on('pageerror', (e) => { log.errors.push('pageerror: ' + e.message); });
  page.on('console', (m) => {
    const txt = m.text(), url = (m.location() && m.location().url) || '';
    if (m.type() === 'error') {
      if (/Failed to load resource/.test(txt) && /\/js\/scenes\//.test(url)) log.missing.push(path.basename(url));
      else log.errors.push('console.error: ' + txt);
    } else if (m.type() === 'warning' && /\[DUB BOOTH\]/.test(txt)) {
      log.sceneWarnings.push(txt);
    }
  });
  log.label = label;
  return log;
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

const state = (page) => page.evaluate(() => DB.debug.state());
async function waitScene(page, t, timeout) {
  await page.waitForFunction((x) => { const s = DB.debug.sceneTime(); return s != null && s >= x; }, t, { polling: 4, timeout: timeout || 20000 });
}
async function waitTake(page, line, timeout) {
  await page.waitForFunction((i) => { const s = DB.debug.state(); return !s.recording && s.takes.some((tk) => tk.line === i); }, line, { polling: 50, timeout: timeout || 20000 });
}
async function waitIdle(page, timeout) {
  await page.waitForFunction(() => DB.debug.phase() === 'idle', null, { polling: 50, timeout: timeout || 20000 });
}
async function openReel(page, id) {
  await page.click('.reel[data-id="' + id + '"]');
  await page.waitForFunction((x) => DB.debug.state().screen === 'booth' && DB.debug.state().sceneId === x, id, { timeout: 5000 });
}
async function toReels(page) {
  if ((await state(page)).screen === 'reels') return;
  if (await page.isVisible('#btnReels')) await page.click('#btnReels');
  else await page.keyboard.press('Escape');
  await page.waitForFunction(() => DB.debug.state().screen === 'reels', null, { timeout: 5000 });
}
const sceneInfo = (page, id) => page.evaluate((x) => {
  const s = DB.getScene(x);
  return { id: s.id, duration: s.duration, music: s.music, lines: s.lines.map((L) => ({ who: L.who, s: L.start, e: L.end })), sfx: s.sfx.map((f) => ({ t: f.t, type: f.type })), cast: JSON.parse(JSON.stringify(s.cast)) };
}, id);

async function premiereToResults(page, label, shotPrefix) {
  const dur = await page.evaluate(() => DB.getScene(DB.debug.state().sceneId).duration);
  await page.click('#btnPremiere');
  await page.waitForFunction(() => DB.debug.state().screen === 'premiere', null, { timeout: 5000 });
  ok(label + ': premiere started');
  await page.waitForTimeout(1300);
  if (shotPrefix) await shot(page, shotPrefix + '-premiere-intro');
  await waitScene(page, Math.min(dur - 1, 9.6), 30000);
  if (shotPrefix) await shot(page, shotPrefix + '-premiere-scene');
  await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: (dur + 15) * 1000 });
  await page.waitForTimeout(1100);
  if (shotPrefix) await shot(page, shotPrefix + '-results');
  const res = await page.evaluate(() => DB.debug.lastResult());
  check(res && /^[SABCD]$/.test(res.grade), label + ': premiere reached results, grade ' + (res && res.grade) + ' (score ' + (res && res.score) + ')');
  const best = await page.evaluate((id) => localStorage.getItem('dubbooth.best.' + id), res && res.sceneId);
  check(!!best && JSON.parse(best).grade, label + ': best grade persisted in localStorage (' + best + ')');
  const rows = await page.$$eval('#resLines li', (l) => l.length);
  const n = await page.evaluate(() => DB.getScene(DB.debug.state().sceneId).lines.length);
  check(rows === n, label + ': results card lists every line (' + rows + '/' + n + ')');
  return res;
}

/** Hold Space (or the TALK button) over [a, b] in scene time during the current babble take. */
async function holdTalk(page, a, b, useButton) {
  await waitScene(page, a);
  if (useButton) {
    const box = await page.locator('#btnTalk').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  } else await page.keyboard.down('Space');
  await waitScene(page, b);
  if (useButton) await page.mouse.up(); else await page.keyboard.up('Space');
}

/* ------------------------------------------------------------------ */
/* Static: script order in index.html                                  */
/* ------------------------------------------------------------------ */
function staticChecks() {
  console.log('\nStatic: index.html script order');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const srcs = Array.from(html.matchAll(/<script\s+src="([^"]+)"\s*><\/script>/g)).map((m) => m[1]);
  const files = fs.readdirSync(path.join(ROOT, 'js', 'scenes')).filter((f) => /\.js$/.test(f)).map((f) => 'js/scenes/' + f);
  const sceneTags = srcs.filter((s) => /^js\/scenes\//.test(s));
  const RANK = { 'js/util.js': 0, 'js/kit.js': 1, 'js/audio.js': 3, 'js/featured.js': 4, 'js/clip/links.js': 5, 'js/clip/subs.js': 6,
    'js/clip/providers.js': 7, 'js/clip/setup.js': 8, 'js/game.js': 9 };
  const ord = srcs.map((s) => (/^js\/scenes\//.test(s) ? 2 : s in RANK ? RANK[s] : -1));
  const present = Object.keys(RANK).every((f) => srcs.indexOf(f) >= 0);
  check(present && ord.every((v, i) => v >= 0 && (i === 0 || v > ord[i - 1] || (v === 2 && ord[i - 1] === 2))) && ord[0] === 0 && ord[ord.length - 1] === 9,
    'script order is util, kit, scenes, audio, featured, clip/links, clip/subs, clip/providers, clip/setup, game (' + srcs.join(', ') + ')');
  const htmlNoSvg = html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
  // the whole page, not just attributes: <style>@import, a meta refresh, a srcset candidate, an inline handler or <script>
  const htmlBad = [];
  if (/type="module"/.test(html)) htmlBad.push('an ES module');
  if (/\b(?:https?|wss?):\/\//i.test(htmlNoSvg)) htmlBad.push('an absolute URL');
  if (/\b(?:src|href|action|formaction|poster|srcset|data|background)\s*=\s*["']?\s*\/\//i.test(htmlNoSvg) || /url\(\s*["']?\s*\/\//i.test(htmlNoSvg) ||
    /(?:['"`(=,}\s]|\burl\()\s*\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.test(htmlNoSvg)) htmlBad.push('a protocol-relative URL');
  if (/@import\b/i.test(html)) htmlBad.push('a CSS @import');
  if (/http-equiv\s*=\s*["']?\s*refresh/i.test(html)) htmlBad.push('a meta refresh');
  if (Array.from(html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)).some((m) => !/\bsrc\s*=/.test(m[1]) || m[2].trim())) htmlBad.push('an inline <script>');
  if (/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|Worker)\s*\(/.test(html)) htmlBad.push('a network API');
  check(!htmlBad.length, 'no ES modules, inline scripts, @import, meta refresh or network URLs (absolute or protocol-relative) in index.html' +
    (htmlBad.length ? ': ' + htmlBad.join(', ') : ''));
  const missingTags = files.filter((f) => sceneTags.indexOf(f) < 0), missingFiles = sceneTags.filter((s) => files.indexOf(s) < 0);
  check(!missingTags.length && !missingFiles.length, 'every scene file has a script tag and every tag has a file (' + files.length + ' scenes)' +
    (missingTags.length ? '; untagged: ' + missingTags.join(', ') : '') + (missingFiles.length ? '; missing: ' + missingFiles.join(', ') : ''));

  // Network: only the official YouTube / TikTok players and YouTube thumbnails, and only from the clip code.
  console.log('\nStatic: network URLs in code');
  const ALLOWED = {
    'js/featured.js': ['www.youtube.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com', 'www.tiktok.com', 'i.ytimg.com'],
    'js/game.js': ['i.ytimg.com'],
    'js/clip/setup.js': ['i.ytimg.com'],
  };
  const CLIP_HOSTS = ['www.youtube.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com', 'www.tiktok.com', 'i.ytimg.com'];
  // ...and on those hosts only the player API, the embed / player pages, thumbnails, or a bare origin (origin checks)
  const PATHS = [/^https:\/\/[^/]+\/?$/, /^https:\/\/www\.youtube\.com\/iframe_api$/, /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//,
    /^https:\/\/www\.tiktok\.com\/player\/v1\//, /^https:\/\/i\.ytimg\.com\/vi\//];
  const code = [];
  (function walk(dir) {
    fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).forEach((d) => {
      const rel = dir + '/' + d.name;
      if (d.isDirectory()) walk(rel);
      else if (/\.(js|css)$/.test(d.name)) code.push(rel);
    });
  })('js');
  code.push('css/style.css');
  // A bare scheme ('https://' + text) or a localhost URL can hide a request to any host, so they are allowed only as
  // these exact pieces of text: help messages that name the local server, and the link parser adding a scheme.
  const EXEMPT = {
    'js/game.js': ['https://, http://localhost'],
    'js/clip/providers.js': ['then open http://localhost:8765'],
    'js/clip/links.js': ["'https://' + "],
  };
  const bad = [];
  code.forEach((rel) => {
    const css = /\.css$/.test(rel);
    let src = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // JS line comments ("//" not right after ':', a quote or the '}' of a template's ${...}, so URLs and '//host'
    // strings survive); CSS has none
    if (!css) src = src.replace(/(^|[^:'"`\\}])\/\/[^\n]*/g, '$1');
    (EXEMPT[rel] || []).forEach((t) => { src = src.split(t).join(' '); });
    const allowed = /^js\/clip\//.test(rel) ? CLIP_HOSTS : ALLOWED[rel] || [];
    (src.match(/\b(?:https?|wss?):\/\/[^\s'"`)<>]*/gi) || []).forEach((u) => {
      if (/^http:\/\/www\.w3\.org\/2000\/svg/.test(u)) return;
      const m = /^https:\/\/([^/:?#,]+)/.exec(u);
      if (!m || allowed.indexOf(m[1].toLowerCase()) < 0 || !PATHS.some((re) => re.test(u))) bad.push(rel + ': ' + (u || '(bare scheme)'));
    });
    // protocol-relative URLs ('//host.tld/...', url(//host...)), dynamic import(), workers, and network APIs
    (src.match(/(?:['"`(=,}]|\burl\()\s*\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) || []).forEach((u) => bad.push(rel + ': protocol-relative ' + u.trim()));
    // URLs spelled so the checks above can't read them: escaped slashes or colon, or a scheme split over strings
    if (!css && /['"`][^'"`\n]*?(?:\\\/\\\/|\\u003a|\\x3a)/i.test(src)) bad.push(rel + ': an escaped "//" or ":" in a string');
    if (!css && /['"`](?:s|ps|tps|ttps|ss)?:\/\//i.test(src.replace(/\b(?:https?|wss?):\/\//gi, ''))) bad.push(rel + ': a URL scheme split over strings');
    if (!css && /(?:^|[^.\w$])import\s*\(/.test(src)) bad.push(rel + ': dynamic import()');
    if (!css && /\bnew\s+(?:Shared)?Worker\s*\(/.test(src)) bad.push(rel + ': starts a worker');
    if (/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\s*\(/.test(src.replace(/new\s+XMLHttpRequest/g, 'XMLHttpRequest('))) bad.push(rel + ': uses a network API');
  });
  check(!bad.length, 'no network URLs (absolute, bare-scheme, protocol-relative, import(), workers) except the official YouTube / TikTok players and thumbnails in the clip code (' + code.length + ' files)' +
    (bad.length ? ': ' + bad.slice(0, 6).join('; ') : ''));
  return files.length;
}

/* ------------------------------------------------------------------ */
/* Phase A: microphone                                                 */
/* ------------------------------------------------------------------ */
async function micPlaythrough(page, id, period, shots) {
  const lines = (await sceneInfo(page, id)).lines;
  let st = await state(page);
  check(st.sceneId === id && st.mode === 'mic' && st.lineIndex === 0 && !st.recording, 'A: booth open on ' + id + ' line 1 in mic mode');
  for (let i = 0; i < lines.length; i++) {
    st = await state(page);
    if (st.lineIndex !== i) fail('A: ' + id + ' expected to be on line ' + (i + 1) + ', on ' + (st.lineIndex + 1));
    // next burst onset far enough ahead for the 2 s pre-roll
    const plan = await page.evaluate((P) => {
      const o = window.__onsets, last = o[o.length - 1], now = DB.audio.now();
      let on = last;
      while (on - 2.15 < now + 0.35) on += P;
      return { on: on, press: on - 2.15 - 0.012 };
    }, period);
    await page.waitForFunction((t) => DB.audio.now() >= t, plan.press, { polling: 2, timeout: 15000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 3000 });
    if (shots && i === 0) {
      await waitScene(page, lines[i].s - 1.2);
      await shot(page, 'desktop-09-take-countdown');
      await waitScene(page, lines[i].s + 1.2);
      await shot(page, 'desktop-10-take-live');
    }
    await waitTake(page, i);
    await page.waitForTimeout(shots && i === 0 ? 650 : 150);
    if (shots && i === 0) await shot(page, 'desktop-11-take-stamp');
    const tk = await page.evaluate((k) => DB.debug.take(k), i);
    check(tk && tk.score > 0 && tk.mode === 'mic', 'A: ' + id + ' line ' + (i + 1) + ' scored ' + (tk && tk.score) + ' "' + (tk && tk.stamp) + '" (cov ' + f3(tk && tk.coverage) + ', onset ' + f3(tk && tk.onset) + ', release ' + f3(tk && tk.release) + ', spill ' + f3(tk && tk.spill) + ')');
    if (tk && tk.partial) notes.push('A: ' + id + ' line ' + (i + 1) + ' take was partial (missing blocks)');
    if (shots && i === 1) {
      await page.keyboard.press('l'); // listen back to this take
      await page.waitForFunction(() => DB.debug.phase() === 'listen', null, { timeout: 3000 });
      await page.waitForTimeout(900);
      await shot(page, 'desktop-12-listen');
      await waitIdle(page);
      ok('A: listen played the take back');
    }
    if (i < lines.length - 1) {
      await page.keyboard.press('Enter'); // Enter = next line once the take exists
      await page.waitForFunction((k) => DB.debug.state().lineIndex === k, i + 1, { timeout: 3000 });
    }
  }
  st = await state(page);
  check(st.takes.length === lines.length && st.takes.every((t) => typeof t.score === 'number' && t.stamp), 'A: ' + id + ' debug state lists ' + st.takes.length + ' scored takes');
  if (shots) await shot(page, 'desktop-13-booth-all-done');
  return premiereToResults(page, 'A ' + id, shots ? 'desktop-14' : null);
}

async function phaseMic(browserArgs) {
  console.log('\nPhase A: MIC mode (fake microphone), desktop 1280x800: marigold + souffle');
  const wav = path.join(os.tmpdir(), 'dubbooth-smoke-voice.wav');
  makeWav(wav);
  const browser = await chromium.launch({ args: browserArgs.concat(['--use-file-for-fake-audio-capture=' + wav]) });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await guardNet(ctx, 'A');
  const page = await ctx.newPage();
  const log = attachLogging(page, 'A');
  try {
    await page.goto(INDEX);
    await page.waitForTimeout(500);
    await shot(page, 'desktop-01-title');
    const nScenes = await page.evaluate(() => DB.scenes.length);
    check(nScenes >= 1, 'A: ' + nScenes + ' scene(s) registered: ' + (await page.evaluate(() => DB.scenes.map((s) => s.id).join(', '))));
    log.nScenes = nScenes;
    await page.click('#enterBtn');
    await page.waitForFunction(() => DB.debug.state().screen === 'mic', null, { timeout: 5000 });
    await page.waitForTimeout(400);
    await shot(page, 'desktop-02-miccheck-start');
    await page.waitForFunction(() => /Mic ready/.test(document.getElementById('micStatus').textContent), null, { timeout: 20000 });
    ok('A: mic check reached "Mic ready"');
    const cap = await page.evaluate(() => DB.debug.captureKind());
    check(cap === 'worklet', 'A: capture path is AudioWorklet (got ' + cap + ')');
    await shot(page, 'desktop-03-miccheck-ready');
    await page.click('#micContinue');
    await page.waitForFunction(() => DB.debug.state().screen === 'reels', null, { timeout: 5000 });
    await page.waitForTimeout(600);
    const cards = await page.$$eval('.reel', (b) => b.length);
    check(cards === nScenes, 'A: reel shelf shows a card per scene (' + cards + ')');
    await shot(page, 'desktop-04-reels');
    await page.hover('.reel[data-id="marigold"]');
    await page.waitForTimeout(700);
    await shot(page, 'desktop-05-reels-hover');
    await openReel(page, 'marigold');
    await page.waitForTimeout(400);
    await shot(page, 'desktop-06-booth');

    // settings modal
    await page.click('#gearBtn');
    await page.waitForTimeout(400);
    await shot(page, 'desktop-07-settings');
    await page.keyboard.press('Escape');
    check(await page.evaluate(() => document.getElementById('settings').hidden), 'A: settings modal closes with Esc');

    // rehearse a little (guide voices + music)
    await page.keyboard.press('p');
    await waitScene(page, 3.2, 8000);
    await shot(page, 'desktop-08-rehearse');
    check((await page.evaluate(() => DB.debug.phase())) === 'rehearse', 'A: rehearse plays (P)');
    await page.keyboard.press('Escape');
    await waitIdle(page);

    // burst detector (rising edges of the input level, on the AudioContext clock)
    await page.evaluate(() => {
      window.__onsets = [];
      let quiet = 0;
      setInterval(() => {
        const lv = DB.audio.level(), now = DB.audio.now();
        if (lv < 0.02) quiet = quiet || now;
        else if (lv > 0.05 && quiet && now - quiet > 1.0) { window.__onsets.push(now - 0.006); quiet = 0; }
      }, 4);
    });
    await page.waitForFunction(() => window.__onsets.length >= 2, null, { timeout: 20000 });
    const ons = await page.evaluate(() => window.__onsets.slice());
    const period = ons[ons.length - 1] - ons[ons.length - 2];
    check(Math.abs(period - PERIOD) < 0.08, 'A: fake mic burst period measured ' + period.toFixed(3) + ' s');

    await micPlaythrough(page, 'marigold', period, true);

    // second full playthrough in mic mode
    await toReels(page);
    await openReel(page, 'souffle');
    await micPlaythrough(page, 'souffle', period, false);
    await toReels(page);
    // the shelf refreshes its badges on the next animation frame
    await page.waitForFunction(() => /^[SABCD]$/.test(document.querySelector('.reel[data-id="souffle"] .reel-best').textContent), null, { timeout: 3000 }).catch(() => {});
    const badge = await page.$eval('.reel[data-id="souffle"] .reel-best', (e) => e.textContent);
    check(/^[SABCD]$/.test(badge), 'A: souffle reel card shows its best grade (' + badge + ')');
  } catch (e) {
    fail('A: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await shot(page, 'desktop-ERROR');
  }
  await browser.close();
  return log;
}

/* ------------------------------------------------------------------ */
/* Phase B: babble mode on a phone                                     */
/* ------------------------------------------------------------------ */
async function phaseBabble(browserArgs) {
  console.log('\nPhase B: BABBLE mode, phone 390x844 (Space + TALK button), video export');
  const browser = await chromium.launch({ args: browserArgs });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
  await guardNet(ctx, 'B');
  const page = await ctx.newPage();
  const log = attachLogging(page, 'B');
  try {
    await page.goto(INDEX);
    await page.waitForTimeout(500);
    await shot(page, 'phone-01-title');
    await page.click('#enterBtn');
    await page.waitForFunction(() => DB.debug.state().screen === 'mic', null, { timeout: 5000 });
    await page.waitForTimeout(2200);
    await shot(page, 'phone-02-miccheck');
    await page.click('#micBabble');
    await page.waitForFunction(() => DB.debug.state().screen === 'reels', null, { timeout: 5000 });
    await page.waitForTimeout(600);
    await shot(page, 'phone-03-reels');
    await openReel(page, 'marigold');
    await page.waitForTimeout(400);
    await shot(page, 'phone-04-booth');
    const st = await state(page);
    check(st.mode === 'babble' && st.sceneId === 'marigold', 'B: booth open in babble mode');
    check(await page.isVisible('#btnTalk'), 'B: TALK button visible in babble mode');

    await page.click('#modeChip');
    await page.waitForTimeout(400);
    await shot(page, 'phone-05-settings');
    await page.click('#setDone');

    const lines = (await sceneInfo(page, 'marigold')).lines;
    const monInView = () => page.evaluate(() => { const r = document.getElementById('monitor').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    let monitorStayed = true;
    for (let i = 0; i < lines.length; i++) {
      const useButton = i === 1;
      if (!(await monInView())) monitorStayed = false;
      if (useButton) await page.tap('#btnRecord'); else await page.keyboard.press('Enter');
      await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 3000 });
      if (i === 0) { await waitScene(page, lines[i].s - 1.1); await shot(page, 'phone-06-take-countdown'); }
      await waitScene(page, lines[i].s + 0.01);
      if (useButton) {
        const box = await page.locator('#btnTalk').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
      } else await page.keyboard.down('Space');
      if (i === 0) { await waitScene(page, lines[i].s + 1.0); await shot(page, 'phone-07-take-talking'); }
      await waitScene(page, lines[i].e - 0.02);
      if (useButton) await page.mouse.up(); else await page.keyboard.up('Space');
      await waitTake(page, i);
      await page.waitForTimeout(i === 0 ? 650 : 120);
      if (i === 0) await shot(page, 'phone-08-take-stamp');
      const tk = await page.evaluate((k) => DB.debug.take(k), i);
      check(tk && tk.score >= 70, 'B: line ' + (i + 1) + (useButton ? ' (TALK button)' : ' (Space)') + ' scored ' + (tk && tk.score) + ' "' + (tk && tk.stamp) + '"');
      if (i < lines.length - 1) {
        await page.keyboard.press('Enter');
        await page.waitForFunction((k) => DB.debug.state().lineIndex === k, i + 1, { timeout: 3000 });
      }
    }
    check(monitorStayed && (await monInView()), 'B: the monitor stays on screen while stepping through every line on a phone');
    const nx = await page.evaluate(() => {
      const b = document.getElementById('btnNext'), r = b.getBoundingClientRect();
      return { label: b.querySelector('.lbl').textContent, enabled: !b.disabled, onScreen: r.top >= 0 && r.bottom <= innerHeight };
    });
    check(nx.label === 'Premiere' && nx.enabled && nx.onScreen, 'B: with every take in, the last line\'s Next button is an on-screen Premiere button (' + JSON.stringify(nx) + ')');
    await page.evaluate(() => window.scrollTo(0, 1e5));
    await page.tap('#lineList li:nth-child(3) .line-btn');
    await page.waitForTimeout(700);
    check((await state(page)).lineIndex === 2 && (await monInView()), 'B: tapping a line in the script selects it and brings the monitor back into view');
    await page.evaluate(() => DB.game.selectLine(5));
    await page.evaluate(() => document.getElementById('btnPremiere').scrollIntoView({ block: 'center' }));
    await shot(page, 'phone-09-booth-done');
    const res = await premiereToResults(page, 'B', 'phone-10');
    check(res.score >= 70, 'B: babble premiere graded ' + res.grade + ' / ' + res.score + ' (expected a good grade with exact timing)');

    // video export
    const canExport = await page.evaluate(() => DB.debug.exportSupported());
    if (canExport) {
      check(await page.isVisible('#btnSave'), 'B: Save video button shown (export supported)');
      const dur = await page.evaluate(() => DB.getScene('marigold').duration);
      const dlP = page.waitForEvent('download', { timeout: (dur + 20) * 1000 });
      await page.click('#btnSave');
      await page.waitForTimeout(1500);
      await shot(page, 'phone-11-exporting');
      const dl = await dlP;
      const file = path.join(os.tmpdir(), 'dubbooth-smoke-' + dl.suggestedFilename());
      await dl.saveAs(file);
      const size = fs.statSync(file).size;
      check(size > 50000 && /\.(webm|mp4)$/.test(dl.suggestedFilename()), 'B: saved video ' + dl.suggestedFilename() + ' (' + (size / 1024).toFixed(0) + ' KB)');
      const head = fs.readFileSync(file).subarray(0, 4).toString('hex');
      check(head === '1a45dfa3' || /ftyp/.test(fs.readFileSync(file).subarray(0, 12).toString('latin1')), 'B: video file has a WebM/MP4 header (' + head + ')');
      await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 5000 });
      await page.waitForTimeout(700);
      await shot(page, 'phone-12-results-after-export');
    } else {
      check(!(await page.isVisible('#btnSave')), 'B: Save video hidden (export unsupported here)');
      notes.push('B: video export not supported in this Chromium; Save video hidden');
    }
  } catch (e) {
    fail('B: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await shot(page, 'phone-ERROR');
  }
  await browser.close();
  return log;
}

/* ------------------------------------------------------------------ */
/* Phase C: every registered scene                                     */
/* ------------------------------------------------------------------ */
async function phaseScenes(browserArgs) {
  console.log('\nPhase C: every registered scene (babble), desktop');
  const browser = await chromium.launch({ args: browserArgs });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await guardNet(ctx, 'C');
  await ctx.addInitScript(() => { try { localStorage.setItem('dubbooth.settings', JSON.stringify({ mode: 'babble' })); } catch (e) { /* */ } });
  await ctx.addInitScript(pageHelpers);
  const page = await ctx.newPage();
  const log = attachLogging(page, 'C');
  try {
    await page.goto(INDEX);
    await page.click('#enterBtn');
    await page.waitForFunction(() => DB.debug.state().screen === 'reels', null, { timeout: 5000 });
    await page.waitForTimeout(500);
    const ids = await page.evaluate(() => DB.scenes.map((s) => s.id));
    log.nScenes = ids.length;
    for (const id of ids) {
      const sc = await sceneInfo(page, id);
      // reel card + thumbnail
      const card = await page.evaluate((x) => {
        const b = document.querySelector('.reel[data-id="' + x + '"]');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { title: b.querySelector('.reel-title').textContent, meta: b.querySelector('.reel-meta').textContent, badge: b.querySelector('.reel-best').textContent, w: r.width, h: r.height };
      }, id);
      const th = await page.evaluate((x) => window.__cvStats('.reel[data-id="' + x + '"] canvas'), id);
      check(card && card.w > 200 && th && th.sd > 6 && th.colors > 24,
        'C: ' + id + ' reel card renders ("' + (card && card.title) + '", ' + (card && card.meta) + ', ' + (card && card.badge) + '; thumbnail ' + (th ? th.w + 'x' + th.h + ' sd ' + th.sd.toFixed(1) + ', ' + th.colors + ' colours' : 'missing') + ')');

      // Guide voices, rendered offline: every character is audible, pitched timbres sound at their
      // declared pitch, and characters differ by more than the words do (each character also says
      // the other character's line as a control).
      const vr = await page.evaluate(async (x) => {
        const s = DB.getScene(x), A = DB.audio, ids = Object.keys(s.cast), sig = {};
        const textOf = (cid) => { const L = s.lines.find((l) => l.who === cid); return L ? L.text : 'la la la la la la la'; };
        for (const cid of ids) {
          for (const tid of ids) {
            const data = await A._renderOffline(2.8, (oc, dest, h) => {
              const b = h.babble(s.cast[cid].voice, { seed: 7 });
              b.node.connect(dest);
              b.say(0.1, 2.6, textOf(tid), 11);
            });
            sig[cid + '|' + tid] = window.__voiceSig(data, 44100);
          }
        }
        const out = { voices: [], pairs: [] };
        ids.forEach((cid) => { const g = sig[cid + '|' + cid]; out.voices.push({ id: cid, timbre: s.cast[cid].voice.timbre, pitch: s.cast[cid].voice.pitch, rms: g.rms, f0: g.f0, ap: g.ap }); });
        for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
          const A1 = ids[a], B1 = ids[b];
          const cross = window.__sigDist(sig[A1 + '|' + A1], sig[B1 + '|' + B1]);
          const self = Math.max(window.__sigDist(sig[A1 + '|' + A1], sig[A1 + '|' + B1]), window.__sigDist(sig[B1 + '|' + B1], sig[B1 + '|' + A1]));
          out.pairs.push({ a: A1, b: B1, cross: cross, self: self });
        }
        return out;
      }, id);
      const desc = vr.voices.map((v) => v.id + ' ' + v.timbre + ' ' + v.pitch + 'Hz' + (v.ap < 0.2 ? ' (heard ' + v.f0.toFixed(0) + 'Hz)' : ' (unpitched)') + ' rms ' + v.rms.toFixed(2)).join(', ');
      const pitchOk = vr.voices.every((v) => v.rms > 0.02 && (v.ap >= 0.2 || (v.f0 > 0.75 * v.pitch && v.f0 < 1.3 * v.pitch)));
      // Two characters are told apart if the voice changes the spectrum much more than the words do,
      // or one voice is pitched and the other a whisper/growl, or both are pitched far apart.
      const vOf = (k) => vr.voices.find((v) => v.id === k);
      const apartOk = vr.pairs.every((p) => {
        const a = vOf(p.a), b = vOf(p.b);
        const quality = Math.min(a.ap, b.ap) < 0.15 && Math.max(a.ap, b.ap) > 0.35;
        const pitch = a.ap < 0.2 && b.ap < 0.2 && Math.max(a.f0, b.f0) / Math.min(a.f0, b.f0) > 1.25;
        return p.cross > p.self && (p.cross > 2 * p.self || quality || pitch);
      });
      check(pitchOk && apartOk, 'C: ' + id + ' guide voices audible and distinct: ' + desc + '; spectral distance ' + vr.pairs.map((p) => p.cross.toFixed(2) + ' vs same-voice ' + p.self.toFixed(2)).join(', '));

      // booth
      await openReel(page, id);
      await page.waitForTimeout(350);
      const mon = await page.evaluate(() => window.__cvStats('#monCv'));
      check(mon && mon.sd > 8 && mon.colors > 30, 'C: ' + id + ' booth opens, monitor drawn (' + (mon ? mon.w + 'x' + mon.h + ', ' + mon.colors + ' colours' : 'missing') + ')');
      const sub = await page.$eval('#subText', (e) => e.textContent);
      check(sub.length > 3, 'C: ' + id + ' subtitle shows line 1 ("' + sub + '")');
      // music bed: audible in rehearse, gone during the take
      await page.evaluate(() => {
        const an = DB.audio.debugTap('music'), buf = new Float32Array(2048);
        window.__mus = { rehearse: 0, take: 0, styles: {} };
        clearInterval(window.__musIv);
        window.__musIv = setInterval(() => {
          const ph = DB.debug.phase(), t = DB.debug.sceneTime();
          an.getFloatTimeDomainData(buf);
          let s = 0;
          for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
          const r = Math.sqrt(s / buf.length);
          if (ph === 'rehearse' && t > 0.8) { window.__mus.rehearse = Math.max(window.__mus.rehearse, r); window.__mus.styles[DB.audio.musicStyle()] = 1; }
          if (ph === 'take' && t != null) {
            const L = DB.getScene(DB.debug.state().sceneId).lines[DB.debug.state().lineIndex];
            if (t > L.start - 1.2) window.__mus.take = Math.max(window.__mus.take, r);
          }
        }, 25);
      });
      await page.keyboard.press('p');
      await waitScene(page, 2.2, 8000);
      await page.keyboard.press('Escape');
      await waitIdle(page);
      const L = sc.lines[0];
      if (L) {
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 3000 });
        await holdTalk(page, L.s + 0.01, L.e - 0.02, false);
        await waitTake(page, 0);
        await page.waitForTimeout(500);
        const tk = await page.evaluate(() => DB.debug.take(0));
        check(tk && tk.score >= 70 && tk.mode === 'babble', 'C: ' + id + ' line 1 take scored ' + (tk && tk.score) + ' "' + (tk && tk.stamp) + '"');
      }
      const mus = await page.evaluate(() => { clearInterval(window.__musIv); return window.__mus; });
      check(mus.rehearse > 0.003 && Object.keys(mus.styles).join() === String(sc.music) && mus.take < 0.0005,
        'C: ' + id + ' "' + sc.music + '" music heard in rehearse (peak rms ' + mus.rehearse.toFixed(4) + ') and silent during the take (' + mus.take.toFixed(5) + ')');
      await shot(page, 'scene-' + id + '-booth');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => DB.debug.state().screen === 'reels', null, { timeout: 5000 });
      await page.waitForTimeout(250);
      const prog = await page.$eval('.reel[data-id="' + id + '"] .reel-prog', (e) => e.textContent);
      check(/1\/\d+ lines in the can/.test(prog), 'C: ' + id + ' reel card shows progress ("' + prog + '")');
    }
  } catch (e) {
    fail('C: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await shot(page, 'scenes-ERROR');
  }

  // A browser without MediaRecorder: Save video must be hidden, everything else still works.
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await guardNet(ctx2, 'C (no MediaRecorder)');
  await ctx2.addInitScript(() => {
    try { localStorage.setItem('dubbooth.settings', JSON.stringify({ mode: 'babble' })); } catch (e) { /* */ }
    try { delete window.MediaRecorder; window.MediaRecorder = undefined; } catch (e) { /* */ }
  });
  const page2 = await ctx2.newPage();
  const log2 = attachLogging(page2, 'C (no MediaRecorder)');
  try {
    await page2.goto(INDEX);
    await page2.click('#enterBtn');
    await page2.waitForFunction(() => DB.debug.state().screen === 'reels', null, { timeout: 5000 });
    await openReel(page2, 'marigold');
    const lines = (await sceneInfo(page2, 'marigold')).lines;
    for (let i = 0; i < lines.length; i++) {
      await page2.evaluate((k) => DB.game.selectLine(k), i);
      await page2.keyboard.press('Enter');
      await page2.waitForFunction(() => DB.debug.state().recording, null, { timeout: 3000 });
      await holdTalk(page2, lines[i].s + 0.01, lines[i].e - 0.02, false);
      await waitTake(page2, i);
    }
    await page2.click('#btnPremiere');
    await page2.waitForFunction(() => DB.debug.state().screen === 'premiere', null, { timeout: 5000 });
    await page2.waitForTimeout(800);
    await page2.keyboard.press('Escape'); // skip to results
    await page2.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 5000 });
    const hidden = await page2.evaluate(() => !DB.debug.exportSupported() && document.getElementById('btnSave').hidden);
    check(hidden, 'C: without MediaRecorder the Save video button is hidden (skip-to-results path also works)');
  } catch (e) {
    fail('C (no MediaRecorder): ' + (e && e.message ? e.message.split('\n')[0] : e));
  }
  log.errors.push.apply(log.errors, log2.errors);
  log.sceneWarnings.push.apply(log.sceneWarnings, log2.sceneWarnings);
  log.missing.push.apply(log.missing, log2.missing);
  await browser.close();
  return log;
}

/* ------------------------------------------------------------------ */
/* Phase D: what you hear, and what the mouths do (bus taps)           */
/* ------------------------------------------------------------------ */
function probeScript() {
  const A = DB.audio, names = ['music', 'sfx', 'voice', 'take'];
  const taps = names.map((n) => A.debugTap(n));
  const buf = new Float32Array(2048), sr = A.sampleRate();
  function rms(an) { an.getFloatTimeDomainData(buf); let s = 0; for (let i = 1024; i < 2048; i++) s += buf[i] * buf[i]; return Math.sqrt(s / 1024); }
  window.__S = [];
  let k = 0;
  clearInterval(window.__probe);
  window.__probe = setInterval(() => {
    const st = DB.debug.sceneTime(), ph = DB.debug.phase();
    const lag = ph === 'take' || ph === 'analysing' ? -512 / sr : A.outputLatency() - 512 / sr;
    const row = { t: st == null ? null : st + lag, ph: ph, m: rms(taps[0]), x: rms(taps[1]), v: rms(taps[2]), k: rms(taps[3]), mus: A.musicStyle(), line: DB.debug.state().lineIndex };
    if (k++ % 5 === 0 && row.v > 0.01) { taps[2].getFloatTimeDomainData(buf); row.f0 = window.__f0(buf, sr, 0, 2048); }
    window.__S.push(row);
  }, 20);
}

function sfxOnTime(rows, sfx, label) {
  sfx.forEach((fx) => {
    const before = maxOf(rows.filter((r) => r.t > fx.t - 0.3 && r.t < fx.t - 0.06).map((r) => r.x));
    const near = rows.filter((r) => r.t > fx.t - 0.06 && r.t < fx.t + 0.5);
    const peak = maxOf(near.map((r) => r.x));
    const thr = Math.max(0.01, before * 1.3);
    const on = near.find((r) => r.x > thr);
    const err = on ? on.t - fx.t : null;
    check(peak > 0.02 && peak > before * 1.3 && on && Math.abs(err) < 0.15,
      label + ': sfx "' + fx.type + '" at ' + fx.t + ' s heard (peak ' + peak.toFixed(3) + ', onset ' + (err == null ? '-' : (err >= 0 ? '+' : '') + (err * 1000).toFixed(0) + ' ms)'));
  });
}

async function phaseAudio(browserArgs) {
  const ID = 'orbit', HALF = 3;
  console.log('\nPhase D: what you hear (bus taps) and lip-sync, babble mode, desktop: ' + ID);
  const browser = await chromium.launch({ args: browserArgs });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await guardNet(ctx, 'D');
  await ctx.addInitScript(() => { try { localStorage.setItem('dubbooth.settings', JSON.stringify({ mode: 'babble' })); } catch (e) { /* */ } });
  await ctx.addInitScript(pageHelpers);
  const page = await ctx.newPage();
  const log = attachLogging(page, 'D');
  try {
    await page.goto(INDEX);
    await page.click('#enterBtn');
    await page.waitForFunction(() => DB.debug.state().screen === 'reels', null, { timeout: 5000 });
    const sc = await sceneInfo(page, ID);
    await openReel(page, ID);
    await page.evaluate(probeScript);

    // --- 1. full rehearse ---
    await page.keyboard.press('p');
    await page.waitForFunction(() => DB.debug.phase() === 'rehearse', null, { timeout: 3000 });
    await waitIdle(page, (sc.duration + 10) * 1000);
    let rows = await page.evaluate(() => window.__S.filter((r) => r.ph === 'rehearse' && r.t != null));
    check(rows.length > sc.duration * 30, 'D: rehearse ran to the end on its own (' + rows.length + ' probe samples)');
    const inLine = (r) => sc.lines.some((L) => r.t > L.s - 0.3 && r.t < L.e + 0.4);
    const outV = maxOf(rows.filter((r) => !inLine(r)).map((r) => r.v));
    const lineV = sc.lines.map((L) => mean(rows.filter((r) => r.t > L.s + 0.15 && r.t < L.e - 0.15).map((r) => r.v)));
    check(lineV.every((v) => v > 0.02) && outV < 0.003, 'D: guide voices audible in every line window (rms ' + lineV.map((v) => v.toFixed(3)).join(' ') + ') and silent between lines (max ' + outV.toFixed(4) + ')');
    const byWho = {};
    sc.lines.forEach((L) => {
      const f = rows.filter((r) => r.t > L.s + 0.1 && r.t < L.e - 0.1 && r.f0 > 0).map((r) => r.f0);
      byWho[L.who] = (byWho[L.who] || []).concat(f);
    });
    const who = Object.keys(byWho), f0s = who.map((w) => median(byWho[w]));
    const decl = who.map((w) => sc.cast[w].voice.pitch);
    const pitchOk = who.every((w, i) => f0s[i] > 0.7 * decl[i] && f0s[i] < 1.4 * decl[i]) && Math.max(...f0s) / Math.max(1, Math.min(...f0s)) > 1.3;
    check(pitchOk, 'D: each character has their own guide voice (' + who.map((w, i) => w + ' ' + f0s[i].toFixed(0) + ' Hz, declared ' + decl[i]).join('; ') + ')');
    const musRows = rows.filter((r) => r.t > 1 && r.t < sc.duration - 1);
    const secs = [];
    for (let s = 1; s < sc.duration - 1; s++) secs.push(mean(musRows.filter((r) => r.t >= s && r.t < s + 1).map((r) => r.m)));
    check(musRows.every((r) => r.mus === sc.music) && mean(musRows.map((r) => r.m)) > 0.002 && secs.filter((v) => v > 0.0003).length >= secs.length * 0.85,
      'D: "' + sc.music + '" music plays through the rehearse (mean rms ' + mean(musRows.map((r) => r.m)).toFixed(4) + ', ' + secs.filter((v) => v > 0.0003).length + '/' + secs.length + ' seconds audible)');
    sfxOnTime(rows, sc.sfx, 'D rehearse');

    // --- 2. every line, one of them only half voiced ---
    await page.evaluate(() => { window.__S.length = 0; });
    const holds = [];
    for (let i = 0; i < sc.lines.length; i++) {
      const L = sc.lines[i];
      const b = i === HALF ? L.s + 0.45 * (L.e - L.s) : L.e - 0.02;
      holds.push([L.s + 0.01, b]);
      await page.evaluate((k) => DB.game.selectLine(k), i);
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => DB.debug.state().recording, null, { timeout: 3000 });
      await holdTalk(page, L.s + 0.01, b, i === 5);
      await waitTake(page, i);
      await page.waitForTimeout(200);
    }
    const takes = [];
    for (let i = 0; i < sc.lines.length; i++) takes.push(await page.evaluate((k) => DB.debug.take(k), i));
    const fullScores = takes.filter((tk, i) => i !== HALF).map((tk) => tk.score);
    check(fullScores.every((s) => s >= 70), 'D: fully voiced takes score well (' + fullScores.join(', ') + ')');
    check(takes[HALF].score > 0 && takes[HALF].score < Math.min(...fullScores) && takes[HALF].coverage < 0.6,
      'D: half-voiced line ' + (HALF + 1) + ' scores lower (' + takes[HALF].score + ', coverage ' + f3(takes[HALF].coverage) + ')');
    rows = await page.evaluate(() => window.__S.filter((r) => r.ph === 'take' && r.t != null));
    const late = rows.filter((r) => { const L = sc.lines[r.line]; return L && r.t > L.s - 0.4; });
    const fxIn = sc.sfx.filter((fx) => sc.lines.some((L) => fx.t > L.s - 2 && fx.t < L.e + 1));
    check(late.length > 100 && late.every((r) => r.mus == null) && maxOf(late.map((r) => r.m)) < 0.001,
      'D: no music during takes (' + late.length + ' samples, max rms ' + maxOf(late.map((r) => r.m)).toFixed(5) + ')');
    check(maxOf(late.map((r) => r.x)) < 0.003, 'D: no scene sfx during takes (' + fxIn.map((f) => f.type + '@' + f.t).join(', ') + ' fall inside take windows; max sfx rms ' + maxOf(late.map((r) => r.x)).toFixed(5) + ')');
    const talkV = late.filter((r) => holds.some((h) => r.t > h[0] + 0.1 && r.t < h[1] - 0.05)).map((r) => r.v);
    const quietV = late.filter((r) => holds.every((h) => r.t < h[0] - 0.1 || r.t > h[1] + 0.25)).map((r) => r.v);
    check(mean(talkV) > 0.02 && maxOf(quietV) < 0.003, 'D: babble take voice is heard only while TALK is held (held rms ' + mean(talkV).toFixed(3) + ', released max ' + maxOf(quietV).toFixed(4) + ')');

    // --- 3. premiere ---
    await page.evaluate((id) => {
      const s = DB.getScene(id), orig = s.draw;
      window.__M = [];
      s.draw = function (c, t, st) {
        if (st.mode === 'premiere' && DB.debug.state().screen === 'premiere' && DB.debug.phase() === 'premiere') window.__M.push({ t: t, m: Object.assign({}, st.mouth) });
        return orig.call(this, c, t, st);
      };
      window.__S.length = 0;
    }, ID);
    await page.click('#btnPremiere');
    await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: (sc.duration + 15) * 1000 });
    const res = await page.evaluate(() => DB.debug.lastResult());
    check(res && /^[SABCD]$/.test(res.grade), 'D: premiere reached results, grade ' + (res && res.grade) + ' (' + (res && res.score) + ')');
    rows = await page.evaluate(() => window.__S.filter((r) => r.ph === 'premiere' && r.t != null));
    const pm = rows.filter((r) => r.t > 0.6 && r.t < sc.duration - 0.6);
    check(pm.length > 100 && pm.every((r) => r.mus === sc.music) && mean(pm.map((r) => r.m)) > 0.002, 'D: music plays in the premiere (mean rms ' + mean(pm.map((r) => r.m)).toFixed(4) + ')');
    const win = (i) => { const L = sc.lines[i], nx = sc.lines[i + 1]; return [Math.max(0, L.s - 0.35), Math.min(L.e + 0.6, nx ? nx.s - 0.1 : 1e9, sc.duration)]; };
    const takeIn = sc.lines.map((L, i) => mean(rows.filter((r) => r.t > holds[i][0] + 0.12 && r.t < holds[i][1] - 0.08).map((r) => r.k)));
    const takeOut = maxOf(rows.filter((r) => r.t > 0 && r.t < sc.duration && sc.lines.every((L, i) => { const w = win(i); return r.t < w[0] - 0.08 || r.t > w[1] + 0.12; })).map((r) => r.k));
    check(takeIn.every((v) => v > 0.02) && takeOut < 0.002, 'D: every take plays at its line (rms ' + takeIn.map((v) => v.toFixed(3)).join(' ') + '), silence outside the trimmed windows (max ' + takeOut.toFixed(4) + ')');
    const L3 = sc.lines[HALF], cut = holds[HALF][1];
    const halfOn = mean(rows.filter((r) => r.t > L3.s + 0.12 && r.t < cut - 0.08).map((r) => r.k));
    const halfOff = maxOf(rows.filter((r) => r.t > cut + 0.25 && r.t < L3.e).map((r) => r.k));
    check(halfOn > 0.02 && halfOff < 0.003, 'D: half-voiced take is heard for its first half only (on ' + halfOn.toFixed(3) + ', off max ' + halfOff.toFixed(4) + ')');
    sfxOnTime(rows, sc.sfx, 'D premiere');
    const M = await page.evaluate(() => window.__M);
    const mouthIn = sc.lines.map((L, i) => mean(M.filter((f) => f.t > holds[i][0] + 0.08 && f.t < holds[i][1] - 0.08).map((f) => f.m[L.who] || 0)));
    check(M.length > sc.duration * 20 && mouthIn.every((v) => v > 0.2), 'D: premiere mouths open while each take is voiced (mean ' + mouthIn.map((v) => v.toFixed(2)).join(' ') + ', ' + M.length + ' frames)');
    const mOff = M.filter((f) => f.t > cut + 0.2 && f.t < L3.e - 0.05).map((f) => f.m[L3.who] || 0);
    check(mOff.length > 10 && maxOf(mOff) < 0.08, 'D: ' + L3.who + "'s mouth shuts when the half-voiced take goes quiet (max " + maxOf(mOff).toFixed(3) + ' over ' + mOff.length + ' frames), so mouths follow the takes, not the script');
    const between = M.filter((f) => sc.lines.every((L, i) => { const w = win(i); return f.t < w[0] - 0.06 || f.t > w[1] + 0.06; }));
    check(between.every((f) => Object.keys(f.m).every((k) => !f.m[k])), 'D: mouths stay shut between takes (' + between.length + ' frames)');
  } catch (e) {
    fail('D: ' + (e && e.message ? e.message.split('\n')[0] : e));
    await shot(page, 'audio-ERROR');
  }
  await browser.close();
  return log;
}

(async () => {
  const t0 = Date.now();
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files'];
  console.log('DUB BOOTH smoke test: ' + INDEX + (SHOTS ? '\nscreenshots: ' + SHOTS : '') + '\nphases: ' + PHASES.join(','));
  const nFiles = staticChecks();
  const logs = [];
  if (PHASES.indexOf('A') >= 0) logs.push(await phaseMic(args));
  if (PHASES.indexOf('B') >= 0) logs.push(await phaseBabble(args));
  if (PHASES.indexOf('C') >= 0) logs.push(await phaseScenes(args));
  if (PHASES.indexOf('D') >= 0) logs.push(await phaseAudio(args));

  console.log('\nConsole / page errors');
  logs.forEach((l) => {
    if (l.missing.length) fail(l.label + ': scene files failed to load: ' + Array.from(new Set(l.missing)).join(', '));
    if (l.nScenes != null && l.nScenes !== nFiles) fail(l.label + ': ' + l.nScenes + ' scenes registered but ' + nFiles + ' scene files exist');
    l.errors.forEach((e) => fail(l.label + ': ' + e));
    l.sceneWarnings.forEach((w) => fail(l.label + ': ' + w));
    if (!l.errors.length && !l.sceneWarnings.length && !l.missing.length) ok(l.label + ': no page errors, console errors or scene warnings');
  });
  const uniq = Array.from(new Set(notes));
  if (uniq.length) { console.log('\nNotes'); uniq.forEach((n) => console.log('  - ' + n)); }
  console.log('\n' + (failures.length ? 'FAILED: ' + failures.length + ' problem(s)' : 'PASSED') + ' in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  process.exit(failures.length ? 1 : 0);
})();
