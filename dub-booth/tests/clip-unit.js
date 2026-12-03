#!/usr/bin/env node
/*
 * DUB BOOTH clip unit tests (plain Node, no browser):
 *   node dub-booth/tests/clip-unit.js
 * Loads js/clip/links.js and js/clip/subs.js (and js/featured.js) into a vm context with a minimal window stub and
 * checks link parsing (every YouTube / TikTok form, lookalike hosts, junk), SRT / WebVTT parsing edge cases,
 * cuesToLines (segment shifting, clipping, dropping, speakers, dialogue dashes) and fixOverlaps.
 * Prints a PASS/FAIL summary and exits non-zero on any failure.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
let passed = 0;
const failures = [];
let section = '';
function group(name) { section = name; console.log('\n' + name); }
function check(cond, msg, detail) {
  if (cond) { passed++; return true; }
  failures.push(section + ': ' + msg + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : ''));
  console.log('  FAIL ' + msg + (detail !== undefined ? '\n       got ' + JSON.stringify(detail) : ''));
  return false;
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6);

function load(files, withURL) {
  const sandbox = { console: console };
  sandbox.window = sandbox;
  if (withURL) sandbox.URL = URL;
  vm.createContext(sandbox);
  files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f }));
  return sandbox.DB;
}

const DB = load(['js/featured.js', 'js/clip/links.js', 'js/clip/subs.js'], true);
const DBnoURL = load(['js/clip/links.js'], false);
const C = DB.clip;

/* ------------------------------------------------------------------ */
group('featured.js');
check(Array.isArray(DB.FEATURED) && DB.FEATURED.length === 16, '16 featured clips', DB.FEATURED && DB.FEATURED.length);
check(DB.FEATURED.every((f) => /^[A-Za-z0-9_-]{11}$/.test(f.id) && f.title && f.source && f.channel && /^(movie|tv|cartoon)$/.test(f.kind)),
  'every featured clip has an 11-char id, title, source, channel, kind');
check(DB.FEATURED.filter((f) => f.vertical === true).length === 2, 'two vertical (Shorts) clips');
check(new Set(DB.FEATURED.map((f) => f.id)).size === 16, 'featured ids are unique');
check(DB.FEATURED.every((f) => C.parseLink(f.id).kind === 'youtube' && C.parseLink(f.id).id === f.id), 'every featured id parses as a bare YouTube id');

/* ------------------------------------------------------------------ */
group('parseLink: YouTube');
const ID = 'dQw4w9WgXcQ';
const yt = [
  ['https://www.youtube.com/watch?v=' + ID, ID, 0, false],
  ['https://youtube.com/watch?v=' + ID + '&t=1m30s', ID, 90, false],
  ['youtube.com/watch?v=' + ID + '&t=90', ID, 90, false],
  ['www.youtube.com/watch?v=' + ID + '&t=90s', ID, 90, false],
  ['http://www.youtube.com/watch?feature=share&v=' + ID + '&list=PL1234567890&index=2', ID, 0, false],
  ['https://www.youtube.com/watch?app=desktop&v=' + ID + '&pp=ygUEdGVzdA%3D%3D', ID, 0, false],
  ['https://m.youtube.com/watch?v=' + ID + '&pp=ygUE', ID, 0, false],
  ['https://music.youtube.com/watch?v=' + ID + '&si=abcDEF123', ID, 0, false],
  ['https://youtu.be/' + ID + '?si=abcdEFG_hij&t=42', ID, 42, false],
  ['youtu.be/' + ID, ID, 0, false],
  ['https://youtu.be/' + ID + '?t=1h2m3s', ID, 3723, false],
  ['https://www.youtube.com/shorts/aBcDeFgHiJk?feature=share', 'aBcDeFgHiJk', 0, true],
  ['https://youtube.com/shorts/aBcDeFgHiJk/', 'aBcDeFgHiJk', 0, true],
  ['https://m.youtube.com/shorts/aBcDeFgHiJk?si=zz', 'aBcDeFgHiJk', 0, true],
  ['https://www.youtube.com/embed/' + ID + '?start=30&rel=0', ID, 30, false],
  ['https://www.youtube.com/embed/' + ID, ID, 0, false],
  ['https://www.youtube-nocookie.com/embed/' + ID + '?start=5', ID, 5, false],
  ['youtube-nocookie.com/embed/' + ID, ID, 0, false],
  ['https://www.youtube.com/live/' + ID + '?feature=share', ID, 0, false],
  ['https://www.youtube.com/v/' + ID, ID, 0, false],
  ['https://www.youtube.com/watch?v=' + ID + '#t=1m5s', ID, 65, false],
  ['https://www.youtube.com/watch?v=-vZdvDjkm8w&t=1:05', '-vZdvDjkm8w', 65, false],
  ['https://www.youtube.com/watch?t=15s&v=' + ID, ID, 15, false],
  ['https://www.youtube.com/watch?v=' + ID + '&t=abc', ID, 0, false],
  ['https://www.youtube.com/watch?v=' + ID + '&t=0', ID, 0, false],
  ['https://www.youtube.com/watch?v=' + ID + '&t=2m', ID, 120, false],
  ['https://www.youtube.com/watch?v=' + ID + '&start=12.5', ID, 12.5, false],
  ['WWW.YOUTUBE.COM/watch?v=' + ID, ID, 0, false],
  ['HTTPS://WWW.YOUTUBE.COM/watch?v=' + ID, ID, 0, false],
  ['https://www.youtube.com./watch?v=' + ID, ID, 0, false],
  ['https://youtube.com:443/watch?v=' + ID, ID, 0, false],
  ['youtube.com:443/watch?v=' + ID, ID, 0, false],
  ['//www.youtube.com/watch?v=' + ID, ID, 0, false],
  ['  https://www.youtube.com/watch?v=' + ID + '  \n', ID, 0, false],
  ['Check this out! https://youtu.be/' + ID + '?si=x lol', ID, 0, false],
  ['<https://youtu.be/' + ID + '>', ID, 0, false],
  ['"https://youtu.be/' + ID + '".', ID, 0, false],
  ['\u200bhttps://youtu.be/' + ID, ID, 0, false],
  [ID, ID, 0, false],
  ['-vZdvDjkm8w', '-vZdvDjkm8w', 0, false],
  ['https://www.youtube.com/watch?v=I73sP93-0xA&list=RDI73sP93-0xA&start_radio=1', 'I73sP93-0xA', 0, false],
];
yt.forEach(([url, id, start, shorts]) => {
  const r = C.parseLink(url);
  check(r.kind === 'youtube' && r.id === id && near(r.start, start) && r.shorts === shorts && !r.error, 'youtube: ' + JSON.stringify(url), r);
});

group('parseLink: TikTok');
const TT = '6718335390845095173';
const tt = [
  ['https://www.tiktok.com/@scout2015/video/' + TT, TT],
  ['https://www.tiktok.com/@some.user_name/video/7234567890123456789?is_from_webapp=1&sender_device=pc&web_id=123', '7234567890123456789'],
  ['tiktok.com/@a/video/' + TT, TT],
  ['www.tiktok.com/@a/video/' + TT + '/', TT],
  ['https://m.tiktok.com/v/' + TT + '.html', TT],
  ['https://m.tiktok.com/@a/video/' + TT + '?lang=en', TT],
  ['https://www.tiktok.com/embed/v2/' + TT, TT],
  ['https://www.tiktok.com/embed/' + TT, TT],
  ['https://www.tiktok.com/player/v1/' + TT + '?music_info=1&description=1', TT],
  ['https://www.tiktok.com/video/' + TT, TT],
  ['Look at this https://www.tiktok.com/@x/video/' + TT + '?_r=1 #fyp', TT],
  [TT, TT],
  ['123456789012345', '123456789012345'],
];
tt.forEach(([url, id]) => {
  const r = C.parseLink(url);
  check(r.kind === 'tiktok' && r.id === id && !r.error, 'tiktok: ' + JSON.stringify(url), r);
});
['https://vm.tiktok.com/ZMabc123/', 'vm.tiktok.com/ZMabc123', 'https://vt.tiktok.com/ZSabcdEF/', 'https://www.tiktok.com/t/ZT8abcDEF/',
  "Check out this video! https://vm.tiktok.com/ZMNs7xyz/"].forEach((u) => {
  const r = C.parseLink(u);
  check(r.error === 'tiktok-short' && /\/video\//.test(r.message) && /browser/.test(r.message), 'short link asks for the full address: ' + u, r);
});

group('parseLink: lookalikes, wrong schemes, junk');
const bad = [
  'https://youtube.com.evil.com/watch?v=' + ID,
  'https://www.youtube.com.evil.com/watch?v=' + ID,
  'https://notyoutube.com/watch?v=' + ID,
  'https://evil-youtube.com/watch?v=' + ID,
  'https://youtube.co/watch?v=' + ID,
  'https://youtu.be.evil.com/' + ID,
  'https://www.youtube.com@evil.com/watch?v=' + ID,
  'https://user:pass@www.youtube.com/watch?v=' + ID,
  'https://evil.com/?u=https://www.youtube.com/watch?v=' + ID,
  'https://evil.com/youtube.com/watch?v=' + ID,
  'https://www.yоutube.com/watch?v=' + ID, // Cyrillic o
  'javascript:alert(1)//youtube.com/watch?v=' + ID,
  'ftp://youtube.com/watch?v=' + ID,
  'file:///C:/Videos/clip.mp4',
  'data:text/html,<script>alert(1)</script>',
  'blob:https://www.youtube.com/1234',
  'https://www.tiktok.com.evil.com/@u/video/' + TT,
  'https://nottiktok.com/@u/video/' + TT,
  'https://tiktok.co/@u/video/' + TT,
  'https://www.tiktok.com/@user/video/123',
  'https://www.tiktok.com/@user/video/abc6718335390845095173',
  'https://www.youtube.com/watch?v=short',
  'https://www.youtube.com/watch?v=' + ID + 'X',
  'https://www.youtube.com/watch?v=dQw4w9WgXc!',
  'https://www.youtube.com/',
  'https://www.youtube.com/watch',
  'https://www.youtube.com/shorts/',
  'https://example.com/video.mp4',
  'hello world',
  'not a link at all, sorry',
  '12345',
  '1234567890123456789012345',
  '../../etc/passwd',
  'x'.repeat(5000),
];
bad.forEach((u) => {
  const r = C.parseLink(u);
  check(r.error === 'unknown' && typeof r.message === 'string' && r.message.length > 10 && !r.kind && !r.id, 'rejected: ' + JSON.stringify(u.slice(0, 80)), r);
});
check(C.parseLink('https://www.youtube.com/playlist?list=PL123').error === 'unknown' && /playlist/i.test(C.parseLink('https://www.youtube.com/playlist?list=PL123').message), 'playlist link explains itself');
check(/playlist/i.test(C.parseLink('https://www.youtube.com/embed/videoseries?list=PL123').message), 'embed videoseries is a playlist');
check(/profile/i.test(C.parseLink('https://www.tiktok.com/@someone').message), 'TikTok profile link explains itself');
check(/photo/i.test(C.parseLink('https://www.tiktok.com/@someone/photo/' + TT).message), 'TikTok photo post explains itself');
check(/channel|page/i.test(C.parseLink('https://www.youtube.com/@SomeChannel').message), 'YouTube channel link explains itself');
[undefined, null, '', '   ', '\n\t', '\u200b'].forEach((v) => {
  const r = C.parseLink(v);
  check(r.error === 'empty' && r.message.length > 5, 'empty input ' + JSON.stringify(v) + ' -> empty', r);
});
[42, {}, [], true].forEach((v) => {
  let r; let threw = false;
  try { r = C.parseLink(v); } catch (e) { threw = true; }
  check(!threw && r && (r.error === 'unknown' || r.error === 'empty'), 'non-string input ' + JSON.stringify(v) + ' does not throw', r);
});
check(near(C._parseYtTime('1h'), 3600) && near(C._parseYtTime('01:02:03'), 3723) && isNaN(C._parseYtTime('1x')), 'time formats (1h, 01:02:03, junk)');

group('parseLink without the URL API (fallback parser)');
[
  ['https://www.youtube.com/watch?v=' + ID + '&t=1m30s', 'youtube', ID],
  ['youtu.be/' + ID, 'youtube', ID],
  ['https://www.tiktok.com/@a/video/' + TT, 'tiktok', TT],
].forEach(([u, kind, id]) => {
  const r = DBnoURL.clip.parseLink(u);
  check(r.kind === kind && r.id === id, 'fallback parses ' + u, r);
});
['https://www.youtube.com@evil.com/watch?v=' + ID, 'https://youtube.com.evil.com/watch?v=' + ID, 'javascript:alert(1)'].forEach((u) => {
  check(DBnoURL.clip.parseLink(u).error === 'unknown', 'fallback rejects ' + u, DBnoURL.clip.parseLink(u));
});

/* ------------------------------------------------------------------ */
group('parseSubs: SRT fixture (BOM, CRLF, tags, entities, speakers, dashes, broken/empty/out-of-order cues)');
const srt = C.parseSubs(fs.readFileSync(path.join(FIX, 'sample.srt'), 'utf8'));
check(srt.format === 'srt', 'format srt', srt.format);
check(srt.skipped === 2, 'skipped = 2 (end before start, empty cue)', srt.skipped);
check(srt.cues.length === 9, '9 cues', srt.cues.length);
const S = srt.cues;
check(S.every((c, i) => i === 0 || c.start >= S[i - 1].start), 'cues sorted by start');
check(S[0].start === 1 && S[0].end === 3.5 && S[0].text === 'Hello there, general Kenobi.' && S[0].speaker === null, 'multi-line <i> cue joined', S[0]);
check(S[1].text === "I'm <not> sure & you know it." && S[1].speaker === 'John' && S[1].end === 5.2, 'NAME: speaker + entities + SRT cue coordinates ignored', S[1]);
check(S[2].dash && S[3].dash && S[2].text === 'Are you coming?' && S[3].text === 'Not today.' && S[2].start === 6 && S[3].end === 8 &&
  near(S[2].end, S[3].start) && S[2].end > 6.5 && S[2].end < 7.5, 'two-dash cue split in two by text length', [S[2], S[3]]);
check(S[4].start === 9.5 && near(S[4].end, 10.1) && S[4].text === 'Up here!' && S[4].speaker === 'Mary', '{\\an8} + [NAME] + period millis "09.5"', S[4]);
check(S[5].text === '[laughs] Out of order cue.' && S[5].speaker === null, '[laughs] is a sound, not a speaker', S[5]);
check(S[6].text === 'No blank line before me \u2014 and ABC.' && S[6].start === 17, 'cue without a blank line before its counter; numeric entities', S[6]);
check(S[7].start === 19 && near(S[7].end, 19.9) && S[7].text === 'Missing hours.', 'SRT time without hours', S[7]);
check(S[8].start === 20 && S[8].end === 30.5 && S[8].text.indexOf('<') < 0, '<font> stripped, out-of-order cue sorted last', S[8]);

group('parseSubs: VTT fixture (header, NOTE/STYLE/REGION, ids, settings, <v>, <c>, timestamps)');
const vtt = C.parseSubs(fs.readFileSync(path.join(FIX, 'sample.vtt'), 'utf8'));
const V = vtt.cues;
check(vtt.format === 'vtt', 'format vtt', vtt.format);
check(V.length === 12 && vtt.skipped === 1, '12 cues, 1 skipped (only an empty <i> tag)', { n: V.length, skipped: vtt.skipped });
check(V[0].start === 1 && V[0].end === 3 && V[0].text === "We are in New York City and it's lovely." && V[0].speaker === 'Roger Bingham', '<v Name> speaker, cue id + settings ignored', V[0]);
check(V[1].text === "It's a blue apple tree!" && V[1].speaker === 'Esme', '<v.class Name> + <c.yellow>', V[1]);
check(V[2].start === 7.25 && V[2].speaker === 'Narrator' && V[2].text === 'Meanwhile \u2014 far away\u2026', '<b>NAME:</b> speaker, &nbsp; &#x2014; &hellip;', V[2]);
check(V[3].speaker === 'Mrs. Smith' && V[3].text === 'Tea?', 'Title-case "Mrs. Smith:" speaker', V[3]);
check(V[4].text === 'Karaoke words', 'karaoke timestamp tags stripped', V[4]);
check(V[5].start === 15 && V[5].end === 15.2, 'short cue kept by the parser (dropped later by cuesToLines)', V[5]);
check(V[6].speaker === null && V[6].text === 'Look: this is not a speaker.', '"Look:" is not a speaker', V[6]);
check(V[7].speaker === null && V[7].text === '[Door slams] What was that?', '[Door slams] is a sound, not a speaker', V[7]);
check(V[8].dash && V[9].dash && V[10].dash && V[8].start === 21 && V[10].end === 23 && V[8].text === 'I will go.' && V[10].text === 'Fine.', 'three-dash cue split', V.slice(8, 11));
check(V[11].text === 'Tom & Jerry <3 &unknown; 1 < 2', 'entities decoded once; "<3" kept; unknown entity left', V[11]);
check(!V.some((c) => /NOTE|STYLE|REGION|cue\(|Kind:/.test(c.text)), 'NOTE / STYLE / REGION / header lines never become cues');

group('parseSubs: edge cases');
let r = C.parseSubs('1\n00:01,000 --> 00:02,500\nShort form\n');
check(r.format === 'srt' && r.cues.length === 1 && r.cues[0].start === 1 && r.cues[0].end === 2.5, 'SRT mm:ss,mmm', r);
r = C.parseSubs('WEBVTT\n\n01:02:03.004 --> 01:02:04.5\nHours and short millis');
check(r.cues.length === 1 && near(r.cues[0].start, 3723.004) && near(r.cues[0].end, 3724.5), 'VTT with hours, 1-digit millis', r);
r = C.parseSubs('WEBVTT\r\rid1\r00:00.000 --> 00:01.000\rold mac line endings\r');
check(r.cues.length === 1 && r.cues[0].text === 'old mac line endings', 'CR-only line endings', r);
r = C.parseSubs('00:00:05,000 --> 00:00:06,000\nB\n\n00:00:01,000 --> 00:00:02,000\nA\n\n00:00:03,000-->00:00:04,000\nmid');
check(r.cues.length === 3 && r.cues.map((c) => c.text).join('|') === 'A|mid|B', 'out-of-order cues sorted, arrow without spaces', r.cues);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:02,000\nLine one\n\nLine after a blank line is ignored\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo');
check(r.cues.length === 2 && r.cues[0].text === 'Line one' && r.cues[1].text === 'Two', 'stray text outside cues ignored', r.cues);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:01,000\nzero length\n\n2\n00:00:02,000 --> 00:00:03,000\n\n');
check(r.cues.length === 0 && r.skipped === 2, 'zero-length and empty cues skipped', r);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:03,000\n<i>- Where?</i>\n<i>- There!</i>\n');
check(r.cues.length === 2 && r.cues[0].dash && r.cues[1].dash && r.cues[0].text === 'Where?' && r.cues[1].text === 'There!', 'dashes inside <i> tags', r.cues);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:03,000\nWho is it?\n- Me!\n');
check(r.cues.length === 2 && !r.cues[0].dash && r.cues[1].dash, 'line then dash line = two speakers', r.cues);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:03,000\n- Single dash cue\n');
check(r.cues.length === 1 && r.cues[0].dash && r.cues[0].text === 'Single dash cue', 'single dash cue marks a speaker change', r.cues);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:03,000\n-5 degrees outside.\n\n2\n00:00:04,000 --> 00:00:05,000\n--and then he left.\n');
check(r.cues.length === 2 && !r.cues[0].dash && !r.cues[1].dash && r.cues[0].text === '-5 degrees outside.', 'negative number / double dash are not dialogue dashes', r.cues);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:03,000\nBOB: Hi.\n\n2\n00:00:04,000 --> 00:00:05,000\nDR. JONES: Hello, Bob.\n\n3\n00:00:06,000 --> 00:00:07,000\nAt 10:30 we leave.\n\n4\n00:00:08,000 --> 00:00:09,000\nNote: bring snacks.\n\n5\n00:00:10,000 --> 00:00:11,000\nhttp://example.com is not a name\n\n6\n00:00:12,000 --> 00:00:13,000\n[NARRATOR]: Once upon a time\n\n7\n00:00:14,000 --> 00:00:15,000\n[MUSIC PLAYING]\n\n8\n00:00:16,000 --> 00:00:17,000\nthe end: really\n');
check(r.cues[0].speaker === 'Bob' && r.cues[0].text === 'Hi.', 'BOB: -> Bob', r.cues[0]);
check(r.cues[1].speaker === 'Dr. Jones' && r.cues[1].text === 'Hello, Bob.', 'DR. JONES: -> Dr. Jones', r.cues[1]);
check(r.cues[2].speaker === null && r.cues[2].text === 'At 10:30 we leave.', 'clock time is not a speaker', r.cues[2]);
check(r.cues[3].speaker === null, '"Note:" is not a speaker', r.cues[3]);
check(r.cues[4].speaker === null, 'URL is not a speaker', r.cues[4]);
check(r.cues[5].speaker === 'Narrator' && r.cues[5].text === 'Once upon a time', '[NARRATOR]: speaker', r.cues[5]);
check(r.cues[6].speaker === null && r.cues[6].text === '[MUSIC PLAYING]', '[MUSIC PLAYING] stays text', r.cues[6]);
check(r.cues[7].speaker === null, 'lower-case "the end:" is not a speaker', r.cues[7]);
r = C.parseSubs('WEBVTT\n\nNOTE\n00:00:01.000 --> 00:00:02.000\nhidden in a note\n\n00:00:03.000 --> 00:00:04.000\nvisible');
check(r.cues.length === 1 && r.cues[0].text === 'visible', 'timing line inside a NOTE block is ignored', r.cues);
r = C.parseSubs('WEBVTT\n\n00:00:01.000 --> 00:00:02.000 position:10%,line-left align:left size:35%\n<ruby>漢<rt>kan</rt></ruby> &#x1F600; &#0; &#xD800; &#1114112;');
check(r.cues.length === 1 && r.cues[0].text.indexOf('\u0000') < 0 && r.cues[0].text.indexOf('\ud83d\ude00') >= 0, 'unicode + emoji entity, invalid code points dropped', r.cues);
r = C.parseSubs('WEBVTT\n');
check(r.format === 'vtt' && r.cues.length === 0, 'header-only VTT: 0 cues', r);
const junk = [undefined, null, '', 'lorem ipsum dolor', '-->', '\u0000\u0001\u0002binary\uFFFD\uFFFD', '{"json": [1,2,3]}', '<html><body>nope</body></html>',
  '99:99:99,999 --> aa:bb:cc,ddd\ntext', 12345, {}, [], Buffer.from([0xff, 0xfe, 0, 1]).toString('latin1'), '\n\n\n', '1\n2\n3\n'];
junk.forEach((j) => {
  let rr, threw = false;
  try { rr = C.parseSubs(j); } catch (e) { threw = true; }
  check(!threw && rr && Array.isArray(rr.cues) && rr.cues.length === 0 && (rr.format === null), 'garbage -> 0 cues, no throw: ' + JSON.stringify(String(j)).slice(0, 40), rr);
});
let big = 'WEBVTT\n\n';
for (let i = 0; i < 3000; i++) big += '00:' + String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0') + '.000 --> 00:' + String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0') + '.800\nLine ' + i + '\n\n';
let t0 = Date.now();
r = C.parseSubs(big);
check(r.cues.length === 3000 && Date.now() - t0 < 2000, '3000 cues parse quickly (' + (Date.now() - t0) + ' ms)', r.cues.length);
// a crafted file must not freeze the page: long lines full of tag openers with no closer stay linear
[['{\\', '{\\ x 1 MB'], ['<v x', '<v x x 1 MB'], ['<v' + ' '.repeat(1 << 20), '<v + 1 MB of spaces'], ['<v.', '<v. x 1 MB']].forEach((evil) => {
  const body = evil[0].length > 100 ? evil[0] : evil[0].repeat(Math.ceil((1 << 20) / evil[0].length));
  const tt = Date.now();
  let rr, threw = false;
  try { rr = C.parseSubs('1\n00:00:01,000 --> 00:00:03,000\n' + body + '\n'); } catch (e) { threw = true; }
  const ms = Date.now() - tt;
  check(!threw && rr && rr.cues.length <= 1 && ms < 200, 'one cue line of ' + evil[1] + ' parses in under 200 ms (' + ms + ' ms)', ms);
});
t0 = Date.now();
let evilMany = '';
for (let i = 0; i < 2000; i++) evilMany += String(i + 1) + '\n00:00:01,000 --> 00:00:03,000\n' + '<v x'.repeat(500) + '{\\'.repeat(300) + '\n\n';
r = C.parseSubs(evilMany);
check(Date.now() - t0 < 1500, '4 MB of such cues (the import limit) parses in ' + (Date.now() - t0) + ' ms', r.cues.length);
r = C.parseSubs('1\n00:00:01,000 --> 00:00:02,000\n<script>alert(1)</script><img src=x onerror=alert(1)>Hi');
check(r.cues[0].text === 'alert(1)Hi', 'markup is stripped to plain text', r.cues[0]);

/* ------------------------------------------------------------------ */
group('cuesToLines');
let L = C.cuesToLines([
  { start: 0, end: 1, text: 'before', speaker: null },
  { start: 1.5, end: 3, text: 'straddles start', speaker: null },
  { start: 4, end: 5, text: 'inside', speaker: 'Ann' },
  { start: 9.8, end: 10.5, text: 'tiny tail', speaker: null },
  { start: 10, end: 10.2, text: 'after', speaker: null },
  { start: 6, end: 6.2, text: 'too short', speaker: null },
], 2, 10);
check(L.lines.length === 2, '2 lines kept', L);
check(L.lines[0].start === 0 && L.lines[0].end === 1 && L.lines[0].text === 'straddles start' && L.lines[0].who === 'Speaker 1', 'cue straddling the segment start is clipped to 0', L.lines[0]);
check(L.lines[1].start === 2 && L.lines[1].end === 3 && L.lines[1].who === 'Ann', 'cue shifted by segStart, named speaker kept', L.lines[1]);
check(L.dropped === 2, 'dropped = 2 (clipped tail 0.2 s, short cue 0.2 s); cues outside the segment are not counted', L.dropped);
check(JSON.stringify(L.speakers) === JSON.stringify(['Speaker 1', 'Ann']), 'speakers in order of appearance', L.speakers);
check(L.long.length === 0, 'no long lines');
L = C.cuesToLines([{ start: 5, end: 25, text: 'long one' }, { start: 26, end: 27, text: 'ok' }], 0, 30);
check(L.long.length === 1 && L.long[0] === 0 && L.lines[0].end === 25, 'lines over 8 s flagged in long[]', L);
L = C.cuesToLines([{ start: 100, end: 104, text: 'end clipped' }], 95, 102.5);
check(L.lines.length === 1 && L.lines[0].start === 5 && L.lines[0].end === 7.5, 'cue clipped to segEnd - segStart', L.lines);
L = C.cuesToLines([{ start: 1.1, end: 2.2, text: 'float' }], 0.1, 5.1);
check(L.lines[0].start === 1 && L.lines[0].end === 2.1, 'times rounded to ms (no 2.0999999)', L.lines[0]);
L = C.cuesToLines(C.parseSubs('1\n00:00:01,000 --> 00:00:03,000\n- Hi!\n- Hello.\n\n2\n00:00:04,000 --> 00:00:05,000\n- How are you?\n\n3\n00:00:06,000 --> 00:00:07,000\nPlain line.\n\n4\n00:00:08,000 --> 00:00:09,000\n- Reply after plain\n\n5\n00:00:10,000 --> 00:00:11,000\nKIM: Named.\n\n6\n00:00:12,000 --> 00:00:13,000\n- dash after named\n').cues, 0, 20);
check(L.lines.map((x) => x.who).join('|') === 'Speaker 1|Speaker 2|Speaker 1|Speaker 1|Speaker 2|Kim|Speaker 1', 'dialogue dashes alternate speakers', L.lines.map((x) => x.who));
check(JSON.stringify(L.speakers) === JSON.stringify(['Speaker 1', 'Speaker 2', 'Kim']), 'speakers list', L.speakers);
L = C.cuesToLines(vtt.cues, 0, 30);
check(L.lines.some((x) => x.who === 'Roger Bingham') && L.lines.some((x) => x.who === 'Esme') && L.dropped === 1, '<v> voices become speakers; 0.2 s cue dropped', { speakers: L.speakers, dropped: L.dropped });
L = C.cuesToLines(srt.cues, 0, 25);
check(L.lines[L.lines.length - 1].end === 25 && L.long.length === 0 && L.lines.length === 9, 'SRT fixture: last cue clipped at the segment end', L.lines[L.lines.length - 1]);
check(C.cuesToLines(null, 0, 10).lines.length === 0 && C.cuesToLines([{ start: 1, end: 2 }], 5, 5).lines.length === 0 &&
  C.cuesToLines([{ start: 1, end: 2 }], 5, 1).lines.length === 0 && C.cuesToLines([{ start: 'x', end: 2 }, null, 7], 0, 10).lines.length === 0,
  'bad input -> no lines, no throw');
L = C.cuesToLines([{ start: 1, end: 2, text: null }, { start: 3, end: 4, text: 42, speaker: '  Zed  ' }], 0, 10);
check(L.lines[0].text === '' && L.lines[1].text === '42' && L.lines[1].who === 'Zed', 'text coerced to string, speaker trimmed', L.lines);

group('fixOverlaps');
let F = C.fixOverlaps([{ start: 0, end: 2, text: 'a' }, { start: 1, end: 3, text: 'b' }]);
check(F.lines.length === 2 && F.lines[0].end === 1 && F.lines[1].start === 1 && F.trimmed === 1, 'later line start wins', F);
F = C.fixOverlaps([{ start: 0, end: 2, text: 'a' }, { start: 0.2, end: 3, text: 'b' }]);
check(F.lines.length === 1 && F.lines[0].text === 'b' && F.trimmed === 1, 'line left with < 0.3 s is dropped', F);
const orig = [{ start: 5, end: 6, text: 'c', who: 'spk2' }, { start: 1, end: 2, text: 'a', who: 'spk1' }, { start: 3, end: 4, text: 'b', who: 'spk1' }];
F = C.fixOverlaps(orig);
check(F.trimmed === 0 && F.lines.map((x) => x.text).join('') === 'abc' && F.lines[2].who === 'spk2', 'sorted, untouched when nothing overlaps (extra fields kept)', F);
check(orig[0].text === 'c' && orig[0].start === 5 && F.lines[0] !== orig[1], 'input not mutated (copies returned)');
F = C.fixOverlaps([{ start: 0, end: 10, text: 'a' }, { start: 2, end: 9, text: 'b' }, { start: 4, end: 6, text: 'c' }, { start: 4.1, end: 5, text: 'd' }]);
check(F.lines.map((x) => x.text + x.start + '-' + x.end).join(',') === 'a0-2,b2-4,d4.1-5' && F.trimmed === 3, 'chain of overlaps', F.lines);
F = C.fixOverlaps([{ start: 1, end: 2 }, { start: 1, end: 3 }]);
check(F.lines.length === 1 && F.lines[0].end === 3, 'same start: the later one wins', F);
check(C.fixOverlaps(null).lines.length === 0 && C.fixOverlaps([null, { start: NaN, end: 1 }, 'x']).lines.length === 0, 'bad input -> empty');
F = C.fixOverlaps([{ start: 0, end: 1.3 }, { start: 1, end: 2 }]);
check(F.lines.length === 2 && F.lines[0].end === 1 && F.lines[0].end - F.lines[0].start >= 0.3, 'exactly-long-enough remainder kept', F);

/* ------------------------------------------------------------------ */
console.log('\n' + (failures.length ? 'FAIL: ' + failures.length + ' of ' + (passed + failures.length) + ' checks failed' : 'PASS: all ' + passed + ' checks passed'));
if (failures.length) failures.forEach((f) => console.log('  - ' + f));
process.exit(failures.length ? 1 : 0);
