/* DUB BOOTH — subtitle import for clips (clip-core).
 *
 * DB.clip.parseSubs(text) -> {format:'srt'|'vtt'|null, cues:[{start, end, text, speaker|null, dash}], skipped:<n>}
 *   SRT and WebVTT: BOM, CRLF/CR, optional hours, comma or period millis, cue ids, cue settings, NOTE/STYLE/REGION
 *   blocks, multi-line text (joined with ' '), <i>/<b>/<u>/<font>/<c.x>/<v Name>/<ruby>/timestamp tags, {\an8}-style
 *   tags, HTML entities, empty cues, out-of-order cues. Garbage gives 0 cues and never throws.
 *   speaker: <v Name>, a leading "NAME:" or "[NAME]" (removed from the text), else null. A cue holding several
 *   dialogue-dash lines ("- Hi!\n- Hello.") is split into one cue per dash line (time shared by text length);
 *   such cues (and a cue that starts with a dash) get dash:true, meaning "a different person speaks now".
 *   skipped counts cues with broken timing (end <= start) and cues with no text left after cleaning.
 * DB.clip.cuesToLines(cues, segStart, segEnd) -> {lines:[{start, end, text, who}], speakers:[...], dropped, long:[i...]}
 * DB.clip.fixOverlaps(lines) -> {lines (sorted copies), trimmed}
 *
 * Everything returned is plain text; callers must still show it with textContent (never innerHTML).
 */
(function () {
  'use strict';
  var DB = (window.DB = window.DB || {});
  var C = (DB.clip = DB.clip || {});

  var MAX_CHARS = 8 * 1024 * 1024; // ~8 MB of text is far more than any real subtitle file
  var MAX_CUES = 20000;
  var MAX_LINE = 2000; // longest cue text line kept (a real subtitle line is far shorter)
  var MIN_LINE = 0.3;              // seconds; shorter lines are dropped
  var LONG_LINE = 8;               // seconds; longer lines are flagged

  var TS = '(?:(\\d{1,3}):)?(\\d{1,2}):(\\d{1,2})(?:[.,](\\d{1,9}))?';
  var TIMING = new RegExp('^\\s*' + TS + '\\s*-{1,2}>\\s*' + TS + '(?:[ \\t].*)?$');

  function r3(x) { return Math.round(x * 1000) / 1000; }

  function tsAt(m, i) {
    var h = m[i] ? +m[i] : 0, mi = +m[i + 1], s = +m[i + 2], f = m[i + 3] ? parseFloat('0.' + m[i + 3]) : 0;
    return h * 3600 + mi * 60 + s + f;
  }

  /* ---------------- text cleanup ---------------- */

  var NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
    lrm: '', rlm: '', shy: '', zwj: '', zwnj: '', hellip: '…', mdash: '—', ndash: '–',
    lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
    iexcl: '¡', iquest: '¿', copy: '©', reg: '®', trade: '™', deg: '°',
    eacute: 'é', egrave: 'è', ecirc: 'ê', aacute: 'á', agrave: 'à', acirc: 'â',
    iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', auml: 'ä',
    ouml: 'ö', uuml: 'ü', szlig: 'ß', Eacute: 'É', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü',
    euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', middot: '·',
    bull: '•', times: '×', divide: '÷', frac12: '½', frac14: '¼', frac34: '¾',
    hearts: '♥', sharp: '♯', music: '♪',
  };

  function fromCode(n) {
    if (!(n > 0) || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '';
    if (n < 32 || (n >= 0x7f && n < 0xa0)) return n === 9 || n === 10 ? ' ' : '';
    if (n === 0xa0) return ' ';
    if (String.fromCodePoint) return String.fromCodePoint(n);
    return n < 0x10000 ? String.fromCharCode(n) : '';
  }

  function decodeEntities(s) {
    return s.replace(/&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[A-Za-z][A-Za-z0-9]{1,10});/g, function (all, body) {
      if (body.charAt(0) === '#') {
        var n = body.charAt(1) === 'x' || body.charAt(1) === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        return fromCode(n);
      }
      if (Object.prototype.hasOwnProperty.call(NAMED, body)) return NAMED[body];
      var low = body.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(NAMED, low) && /^(amp|lt|gt|quot|apos|nbsp)$/.test(low)) return NAMED[low];
      return all;
    });
  }

  /** One raw cue text line -> {text, voice}. Tags are removed before entities are decoded. */
  function cleanLine(line) {
    var voice = null;
    // (bounded, and never across another '<' / '{': a long line full of openers with no closer stays linear)
    var vm = /<v(?:\.[^\s<>]{0,40})?[ \t]([^<>]{0,100})>/i.exec(line);
    if (vm && vm[1].trim()) voice = decodeEntities(vm[1]).replace(/\s+/g, ' ').trim().slice(0, 40) || null;
    var s = line
      .replace(/\{\\[^{}\n]{0,200}\}/g, '')         // {\an8}, {\i1}, {\pos(1,2)} ...
      .replace(/<\/?[A-Za-z][^<>]*>/g, '')         // <i> </b> <font color=..> <c.x> <v Name> <ruby> <rt> <lang en>
      .replace(/<\d[\d:.]*>/g, '');                // <00:00:01.000> karaoke timestamps
    s = decodeEntities(s);
    s = s.replace(/[\u0000-\u0008\u000b-\u001f\u007f​‎‏‪-‮⁦-⁩﻿]/g, '');
    return { text: s.replace(/\s+/g, ' ').trim(), voice: voice };
  }

  /* ---------------- speakers ---------------- */

  var STOP = ('look listen wait note notes nb warning ok okay well so now yes no yeah hey remember rule step question ' +
    'answer attention update reminder ps then also plus but and because like see here there this that what why how ' +
    'when where who which problem result results example tip fact truth reason point lesson quote hint important ' +
    'caution danger breaking news first second third finally today tonight tomorrow yesterday sorry please thanks ' +
    'guess imagine seriously honestly basically anyway meanwhile later chapter part scene act episode season title ' +
    'subtitle subtitles subtitled translation translated captions caption sync synced lyrics song music source ' +
    'credit credits re fwd fw dear subject from to cc date time location sign label rating warning disclaimer ' +
    'translator transcript edited encoded ripped').split(' ');
  var STOPSET = {};
  STOP.forEach(function (w) { STOPSET[w] = 1; });

  var SOUND = new RegExp('^(music|musical|playing|plays|laugh|laughter|sigh|applause|cheer|gasp|groan|scream|screech|' +
    'cry|cries|crying|sob|sobbing|cough|chuckle|whisper|shout|yell|door|doors|phone|ring|ringing|knock|thunder|' +
    'explosion|explosions|silence|inaudible|indistinct|chatter|continue|speaking|foreign|language|grunt|scoff|sniff|' +
    'sniffle|clear|clears|throat|pant|panting|breath|breathe|breathing|footstep|crash|bang|beep|buzz|buzzing|horn|' +
    'siren|bark|birds|wind|rain|sfx|noise|static|gunshot|sound|song|singing|sings|hum|humming|whistle|growl|snore|' +
    'snoring|sneeze|clap|clapping|tires|engine|alarm|bell|bells|click|thud|splash|sizzle|wail|moan|giggle|snicker|' +
    'mumble|mutter|stammer|stutter|exhale|inhale|kiss|slurp|gulp|hiccup|burp|upbeat|dramatic|tense|soft|loud|' +
    'distant|muffled|crowd|audience|indistinctly|off|screen|over|narrating|narration|on|tv|radio|in|the|a|an)' +
    '(s|es|ed|ing|ter)?$');

  function isAllCaps(s) { return /[A-Z]/.test(s) && s === s.toUpperCase() && !/[a-z]/.test(s); }

  /** Could this be a speaker label? 1-3 words, starts with a letter, ALL CAPS or Title Case, not a common word. */
  function looksLikeName(n) {
    n = n.replace(/\s+/g, ' ').trim();
    if (n.length < 2 || n.length > 30) return false;
    if (!/^[A-Za-zÀ-ɏ]/.test(n)) return false;
    if (/[^A-Za-zÀ-ɏ0-9 .'’#&-]/.test(n)) return false;
    var words = n.split(' ');
    if (words.length > 3) return false;
    if (STOPSET[words[0].toLowerCase().replace(/[^a-z]/g, '')] === 1 && words.length === 1) return false;
    if (STOPSET[n.toLowerCase().replace(/[^a-z ]/g, '')] === 1) return false;
    if (isAllCaps(n)) return true;
    return words.every(function (w) { return /^[A-ZÀ-Þ]/.test(w) || /^(de|da|del|van|von|der|la|le|di|du|of|the)$/.test(w); }) &&
      /^[A-ZÀ-Þ]/.test(words[0]);
  }

  function isSound(n) {
    var words = n.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
    return words.length > 0 && words.some(function (w) { return SOUND.test(w) && !/^(in|the|a|an|on|off|over)$/.test(w); });
  }

  function niceName(n) {
    n = n.replace(/\s+/g, ' ').trim();
    if (!isAllCaps(n)) return n;
    return n.toLowerCase().replace(/(^|[\s.\-])([a-zà-þ])/g, function (all, pre, ch) { return pre + ch.toUpperCase(); });
  }

  /** Pull a leading "NAME:" or "[NAME]" off the text. */
  function splitSpeaker(text) {
    var m = /^([^:\[\]()]{2,30}?)\s*:\s+(\S[\s\S]*)$/.exec(text);
    if (m && looksLikeName(m[1])) return { speaker: niceName(m[1]), text: m[2] };
    var b = /^\[([^\[\]]{2,30})\]\s*:?\s*(\S[\s\S]*)$/.exec(text);
    if (b && looksLikeName(b[1]) && !isSound(b[1])) return { speaker: niceName(b[1]), text: b[2] };
    return { speaker: null, text: text };
  }

  var DASH = /^[-‐‑–—](?![-‐‑–—\d])\s*/;

  /** Cleaned cue lines -> parts [{text, voice, dash}]: a new part starts at every dialogue-dash line. */
  function splitParts(cleaned) {
    var parts = [], cur = null;
    for (var i = 0; i < cleaned.length; i++) {
      var c = cleaned[i];
      if (!c.text) continue;
      var isDash = DASH.test(c.text);
      if (isDash || !cur) {
        cur = { lines: [], voice: null, dash: isDash };
        parts.push(cur);
      }
      cur.lines.push(isDash ? c.text.replace(DASH, '') : c.text);
      if (!cur.voice && c.voice) cur.voice = c.voice;
    }
    return parts;
  }

  /* ---------------- parseSubs ---------------- */

  C.parseSubs = function (text) {
    var res = { format: null, cues: [], skipped: 0 };
    try {
      if (text == null) return res;
      if (typeof text !== 'string') text = String(text);
      if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS);
      text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
      var lines = text.split('\n');
      var k = 0;
      while (k < lines.length && !lines[k].trim()) k++;
      var isVtt = k < lines.length && /^WEBVTT(?:[ \t]|$)/.test(lines[k].replace(/^﻿/, '').trim());
      if (isVtt) res.format = 'vtt';

      var raw = [], cur = null, open = false, skipBlock = false, prevBlank = true;
      for (var i = 0; i < lines.length && raw.length < MAX_CUES; i++) {
        var line = lines[i];
        if (!line.trim()) { open = false; skipBlock = false; prevBlank = true; continue; }
        if (prevBlank && /^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(line) && (isVtt || !TIMING.test(line))) skipBlock = true;
        prevBlank = false;
        if (skipBlock) continue;
        var m = TIMING.exec(line);
        if (m) {
          // an SRT counter with no blank line before it was read as text: drop it
          if (cur && open && cur.lines.length && /^\s*\d+\s*$/.test(cur.lines[cur.lines.length - 1]) &&
            lines[i - 1] === cur.lines[cur.lines.length - 1]) cur.lines.pop();
          var s = tsAt(m, 1), e = tsAt(m, 5);
          if (!isFinite(s) || !isFinite(e) || !(e > s)) { res.skipped++; cur = null; open = false; continue; }
          cur = { start: s, end: e, lines: [], n: raw.length };
          raw.push(cur);
          open = true;
          continue;
        }
        if (cur && open) cur.lines.push(line.length > MAX_LINE ? line.slice(0, MAX_LINE) : line);
      }
      if (!isVtt && raw.length) res.format = 'srt';

      var cues = [];
      raw.forEach(function (rc) {
        var cleaned = rc.lines.map(cleanLine);
        var parts = splitParts(cleaned);
        if (!parts.length) { res.skipped++; return; }
        var multi = parts.length > 1;
        var total = 0;
        parts.forEach(function (p) { p.text = p.lines.join(' ').replace(/\s+/g, ' ').trim(); p.len = Math.max(1, p.text.length); total += p.len; });
        var t = rc.start, span = rc.end - rc.start;
        parts.forEach(function (p, j) {
          var st = t, en = j === parts.length - 1 ? rc.end : t + span * (p.len / total);
          t = en;
          var sp = splitSpeaker(p.text);
          var speaker = p.voice || sp.speaker;
          var body = sp.text.replace(/\s+/g, ' ').trim();
          if (!body) { res.skipped++; return; }
          cues.push({ start: r3(st), end: r3(en), text: body, speaker: speaker || null, dash: !!(p.dash || (multi && j > 0)), n: rc.n * 1000 + j });
        });
      });
      cues.sort(function (a, b) { return a.start - b.start || a.n - b.n; });
      res.cues = cues.map(function (c) { return { start: c.start, end: c.end, text: c.text, speaker: c.speaker, dash: c.dash }; });
    } catch (err) {
      res.cues = [];
    }
    return res;
  };

  /* ---------------- cues -> booth lines ---------------- */

  C.cuesToLines = function (cues, segStart, segEnd) {
    var res = { lines: [], speakers: [], dropped: 0, long: [] };
    if (!Array.isArray(cues)) return res;
    segStart = +segStart;
    segEnd = +segEnd;
    if (!isFinite(segStart) || segStart < 0) segStart = 0;
    if (isNaN(segEnd) || !(segEnd > segStart)) return res;
    var len = segEnd - segStart;
    var list = cues.filter(function (c) {
      return c && typeof c === 'object' && isFinite(+c.start) && isFinite(+c.end) && +c.end > +c.start;
    }).map(function (c, i) { return { c: c, i: i }; });
    list.sort(function (a, b) { return (+a.c.start - +b.c.start) || a.i - b.i; });
    var prev = null;
    list.forEach(function (o) {
      var c = o.c, cs = +c.start, ce = +c.end;
      if (ce <= segStart || cs >= segEnd) return;
      var s = r3(Math.max(0, cs - segStart)), e = r3(Math.min(len, ce - segStart));
      if (r3(e - s) < MIN_LINE) { res.dropped++; return; }
      var who;
      var named = typeof c.speaker === 'string' ? c.speaker.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
      if (named) who = named;
      else if (c.dash) who = prev === 'Speaker 1' ? 'Speaker 2' : 'Speaker 1';
      else who = 'Speaker 1';
      prev = who;
      res.lines.push({ start: s, end: e, text: c.text == null ? '' : String(c.text), who: who });
      if (res.speakers.indexOf(who) < 0) res.speakers.push(who);
    });
    res.lines.forEach(function (L, i) { if (L.end - L.start > LONG_LINE) res.long.push(i); });
    return res;
  };

  C.fixOverlaps = function (lines) {
    var src = (Array.isArray(lines) ? lines : []).filter(function (L) {
      return L && typeof L === 'object' && isFinite(+L.start) && isFinite(+L.end);
    }).map(function (L, i) {
      var o = {};
      for (var key in L) if (Object.prototype.hasOwnProperty.call(L, key)) o[key] = L[key];
      o.start = +L.start; o.end = +L.end; o._i = i;
      return o;
    });
    src.sort(function (a, b) { return a.start - b.start || a._i - b._i; });
    var out = [], trimmed = 0;
    src.forEach(function (L) {
      while (out.length) {
        var P = out[out.length - 1];
        if (P.end > L.start + 1e-9) {
          P.end = r3(L.start);
          trimmed++;
          if (r3(P.end - P.start) < MIN_LINE) { out.pop(); continue; }
        }
        break;
      }
      out.push(L);
    });
    out.forEach(function (L) { delete L._i; });
    return { lines: out, trimmed: trimmed };
  };
})();
