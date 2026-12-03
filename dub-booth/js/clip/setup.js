/* DUB BOOTH — clip setup: the "Your Clip" screen (DB.clipSetup).
 *
 * Load a clip (a video file on this device, a YouTube or TikTok link, or one of the Famous scenes), pick a
 * segment of at most 90 s, mark its lines by hand (hold M / the MARK LINE button) or import .srt/.vtt
 * subtitles, choose what happens to the original audio, then build a clip scene object and hand it to the
 * booth (DB.game.openClipScene). The setup of every clip is saved in localStorage under
 * 'dubbooth.clip.<sourceKey>' (times, text, speakers, never the video).
 *
 * Untrusted text (file names, subtitle text, links, typed lines, stored data) is only ever put into
 * textContent / value, never into innerHTML. Everything read back from localStorage is validated.
 */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util;
  var CS = (DB.clipSetup = {});

  var MAX_SEG = 90;      // longest segment (s)
  var DEF_SEG = 45;      // default segment length (s)
  var MIN_LINE = 0.3;    // shortest dubbable line (s)
  var LONG_LINE = 8;     // lines longer than this are flagged
  var REACT = 0.15;      // marks are moved this much earlier (you press after you hear the line start)
  var MAX_SPK = 6, MAX_LINES = 200, MAX_TEXT = 200, MAX_NAME = 32, MAX_TITLE = 80;
  var MODES = ['duck', 'low', 'off', 'full'];
  var COLORS = ['#ffb347', '#6cc7ff', '#ff7a9c', '#8fdc6a', '#c59bff', '#ffe066'];
  var VOICES = [
    { pitch: 150, rate: 6.3, timbre: 'warm' },
    { pitch: 235, rate: 7.0, timbre: 'bright' },
    { pitch: 108, rate: 5.7, timbre: 'gruff' },
    { pitch: 330, rate: 7.6, timbre: 'squeak' },
    { pitch: 190, rate: 6.2, timbre: 'breathy' },
    { pitch: 128, rate: 6.0, timbre: 'robot' },
  ];
  var BLANK = '(say their line!)';
  var EMBED_END = 0.25;  // embeds stop this long before the video's own end (ENDED = YouTube's end screen)
  var VIDEO_EXT = /\.(mp4|m4v|webm|mov|mkv|ogv|ogg|avi|3gp)$/i;
  var SUB_EXT = /\.(srt|vtt)$/i;

  var C = null;          // the clip being set up (see loadSource)
  var touchUI = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function icon(name) {
    var ns = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(ns, 'svg');
    s.setAttribute('class', 'i');
    s.setAttribute('aria-hidden', 'true');
    var u = document.createElementNS(ns, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }
  function G() { return DB.game; }
  function r2(t) { return Math.round(t * 100) / 100; }
  function fin(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  /** m:ss.s */
  function fmt(t) {
    var d = Math.round(Math.max(0, +t || 0) * 10), m = Math.floor(d / 600), s = (d - m * 600) / 10;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  /** Plain one-line text from anything (strips control characters), at most n chars. */
  function clean(s, n) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  }
  function host() { return $('embedHost'); }
  function ready() { return !!(C && C.status === 'ready' && C.provider); }
  /** The preview's full sound level: embeds follow the master volume, like in the booth. */
  function fullLevel(p) {
    var v = 1;
    try { v = G().clipFull ? +G().clipFull(p) : 1; } catch (e) { v = 1; }
    return isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
  }
  function isEmbed() { return !!(C && C.provider && C.provider.kind !== 'file'); }
  function provLabel(kind) { return kind === 'youtube' ? 'YouTube' : kind === 'tiktok' ? 'TikTok' : 'your file'; }

  /* ------------------------------------------------------------------ */
  /* persistence                                                         */
  /* ------------------------------------------------------------------ */

  function storeKey(k) { return 'dubbooth.clip.' + k; }

  /** A validated copy of a stored clip record, or null. dur = clip duration if known (0 = unknown). */
  function cleanRecord(r, dur) {
    if (!r || typeof r !== 'object' || Array.isArray(r) || r.v !== 1) return null;
    var lim = dur > 0 && isFinite(dur) ? dur + 0.5 : 6 * 3600;
    var s0 = fin(r.segStart), s1 = fin(r.segEnd);
    if (s0 == null || s1 == null || s0 < 0 || s1 <= s0 || s1 - s0 > MAX_SEG + 0.5 || s1 > lim) return null;
    if (!Array.isArray(r.speakers) || !r.speakers.length || r.speakers.length > MAX_SPK) return null;
    var speakers = [];
    for (var i = 0; i < r.speakers.length; i++) {
      var sp = r.speakers[i];
      if (!sp || typeof sp !== 'object' || typeof sp.name !== 'string') return null;
      speakers.push({
        name: clean(sp.name, MAX_NAME) || 'Speaker ' + (i + 1),
        color: typeof sp.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(sp.color) ? sp.color : COLORS[i % COLORS.length],
      });
    }
    if (!Array.isArray(r.lines) || r.lines.length > MAX_LINES) return null;
    var lines = [];
    r.lines.forEach(function (L) {
      if (!L || typeof L !== 'object') return;
      var s = fin(L.start), e = fin(L.end), k = L.speaker;
      if (s == null || e == null || s < 0 || e <= s || e > lim) return;
      if (typeof k !== 'number' || k !== Math.floor(k) || k < 0 || k >= speakers.length) k = 0;
      lines.push({ start: r2(s), end: r2(e), text: typeof L.text === 'string' ? clean(L.text, MAX_TEXT) : '', spk: k });
    });
    return {
      segStart: s0, segEnd: Math.min(s1, dur > 0 && isFinite(dur) ? dur : s1),
      segAuto: r.segAuto === true, // the end was never set by the player (Start dubbing trims it again each time)
      audioMode: MODES.indexOf(r.audioMode) >= 0 ? r.audioMode : 'duck',
      speakers: speakers, lines: lines,
      title: typeof r.title === 'string' ? clean(r.title, MAX_TITLE) : '',
    };
  }
  function readSaved(key, dur) {
    if (!key) return null;
    return cleanRecord(U.store.get(storeKey(key), null), dur);
  }
  /** True when this clip has saved lines that can be dubbed: at least one inside its saved segment (Famous scenes
   *  shelf: "Ready", and a click goes straight to the booth). */
  CS.hasSaved = function (key) {
    var r = readSaved(key, 0);
    return !!(r && r.lines.some(function (L) { return Math.min(L.end, r.segEnd) - Math.max(L.start, r.segStart) >= MIN_LINE - 1e-6; }));
  };

  var saveTimer = 0;
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); }
  function save() {
    clearTimeout(saveTimer);
    if (!C || !C.key || C.status !== 'ready') return;
    if (!C.lines.length) { U.store.remove(storeKey(C.key)); return; }
    // an end the player never set is saved untrimmed (the 2 s-after-the-last-line trim is redone on every start,
    // so lines marked later in the clip still count)
    var auto = !C.segTouched;
    U.store.set(storeKey(C.key), {
      v: 1,
      segStart: r2(C.segStart),
      segEnd: r2(auto && C.segAutoEnd != null ? C.segAutoEnd : C.segEnd),
      segAuto: auto,
      audioMode: C.audioMode,
      speakers: C.speakers.map(function (s) { return { name: s.name, color: s.color }; }),
      lines: C.lines.map(function (L) { return { start: L.start, end: L.end, text: L.text, speaker: L.spk }; }),
      title: C.title,
    });
  }

  /* ------------------------------------------------------------------ */
  /* loading / releasing a clip                                          */
  /* ------------------------------------------------------------------ */

  function defaultSpeakers() {
    return [{ name: 'Speaker 1', color: COLORS[0] }, { name: 'Speaker 2', color: COLORS[1] }];
  }

  /** Destroy the active clip's player (iframes, listeners, blob URLs). */
  function release() {
    clearTimeout(saveTimer);
    if (!C) return;
    if (C.status === 'ready') save();
    var p = C.provider;
    if (C.featured) setCardBusy(C.featured.id, false);
    C.tok = null;
    C.playTok = null;
    C = null;
    if (p) { try { p.destroy(); } catch (e) { /* */ } }
    var h = host();
    if (h) while (h.firstChild) h.removeChild(h.firstChild);
    var mk = $('cMark');
    if (mk) mk.classList.remove('is-down');
  }
  CS.release = release;

  function hooks(tok) {
    return {
      onError: function (code, message) {
        if (!C || C.tok !== tok) return;
        var msg = String(message || 'The clip stopped with an error.');
        C.lastError = msg;
        if (G().screen() === 'clip') {
          setMsg(msg, true);
          if (C.status !== 'ready') linkStatus(msg, 'err');
        } else if (G().clipError) G().clipError(msg);
      },
      onState: function (st) {
        if (!C || C.tok !== tok) return;
        C.state = st;
      },
    };
  }

  /**
   * Start loading a source: {kind:'file', file} | {kind:'youtube', id} | {kind:'tiktok', id}.
   * opts: {title, featured, start (s), subs (File), direct (go straight to the booth when lines are saved)}
   */
  function loadSource(source, opts) {
    opts = opts || {};
    release();
    G().ensureAudio();
    var tok = {};
    C = {
      tok: tok, source: source, kind: source.kind, provider: null, status: 'loading', state: 'loading',
      key: null, duration: 0, aspect: 16 / 9, durUnknown: false,
      title: clean(opts.title, MAX_TITLE) || (source.kind === 'file' ? 'Your clip' : provLabel(source.kind) + ' clip'),
      featured: opts.featured || null, startHint: fin(opts.start) || 0,
      segStart: 0, segEnd: DEF_SEG, segTouched: false,
      lines: [], speakers: defaultSpeakers(), audioMode: 'duck', nextId: 0, marks: [],
      subs: null, subsName: '', stopAt: null, previewId: null, mark: null, seeking: false, seekNext: null,
      scrubbing: false, direct: !!opts.direct, restored: 0, lastError: '', opts: opts, playTok: null,
      linkText: typeof opts.linkText === 'string' ? opts.linkText : null, segAutoEnd: null,
    };
    setMsg('');
    note('');
    if (!opts.direct) {
      showWork(true);
      setMsg('Loading ' + (source.kind === 'file' ? 'your video' : 'the ' + provLabel(source.kind) + ' player') + '…');
      renderAll();
    }
    var p;
    try {
      p = DB.clip.createProvider(source, hooks(tok));
    } catch (e) {
      loadFailed(tok, (e && e.message) || "That clip couldn't be opened.");
      return;
    }
    C.provider = p;
    // embeds live in the one embed host (game.js lays it over whichever monitor is showing),
    // so the player never has to move (moving an iframe reloads it)
    if (p.kind !== 'file') { try { p.mount(host()); } catch (e) { /* */ } }
    var loading;
    try { loading = Promise.resolve(p.load()); } catch (e) { loading = Promise.reject(e); }
    loading.then(function (info) {
      if (!C || C.tok !== tok) return;
      info = info || {};
      var d = fin(info.duration);
      if (d == null) d = fin(p.duration);
      C.durUnknown = !(d > 0);
      C.duration = d > 0 ? d : 0;
      var a = fin(info.aspect) || fin(p.aspect);
      C.aspect = a > 0.2 && a < 5 ? a : p.vertical ? 9 / 16 : 16 / 9;
      try { C.key = DB.clip.sourceKey(source, C.duration); } catch (e) { C.key = null; }
      C.status = 'ready';
      if (C.featured) setCardBusy(C.featured.id, false);
      setupFromSaved();
      try { p.setAudio(fullLevel(p)); } catch (e) { /* */ }
      if (opts.subs) importSubs(opts.subs);
      var directFailed = false;
      if (C.direct) {
        // Famous scene with saved lines: straight to the booth (unless the player went elsewhere)
        C.direct = false;
        if (G().screen() === 'reels' && startDubbing(true)) return;
        if (G().screen() === 'reels') G().show('clip'); // the saved lines can't be dubbed as they are: fix them here
        else if (G().screen() !== 'clip') { release(); return; }
        directFailed = true;
      }
      try { p.seek(C.segStart); } catch (e) { /* */ }
      setMsg('');
      showWork(true);
      renderAll();
      if (directFailed) {
        note(C.restored ? 'None of your saved lines are inside the segment — move the segment or mark new lines.'
          : "Your saved lines for this clip couldn't be used — mark them again.", true);
      } else if (C.restored) note('Welcome back — restored ' + C.restored + (C.restored === 1 ? ' line' : ' lines') + ' for this clip.', false, true);
      else if (C.durUnknown) note("This video didn't say how long it is: set the segment's end by hand.", false, true);
      else note(touchUI ? 'Play the clip and hold MARK LINE while someone talks.' : 'Play the clip (Space) and hold M or MARK LINE while someone talks.');
      linkStatus(source.kind === 'file' ? '' : 'Loaded: ' + provLabel(source.kind) + ' video.', 'ok');
      if (source.kind === 'file') fileStatus('Loaded ' + clean(source.file && source.file.name, 60) + ' (' + (C.durUnknown ? 'length unknown' : fmt(C.duration)) + ').', 'ok');
      // keyboard: out of the link / file field onto the preview, so Space plays, M marks and Enter starts dubbing
      // straight away (on a button Enter would click it instead)
      var ae = document.activeElement;
      if (!touchUI && (!ae || ae === document.body || ae.id === 'linkInput' || ae.id === 'linkLoad' || ae.id === 'fileInput')) {
        focusPreview();
      } else if (touchUI && ae && ae.id === 'linkInput') {
        // touch: close the on-screen keyboard so the loaded clip is in view
        try { ae.blur(); } catch (e) { /* */ }
      }
    }, function (err) {
      loadFailed(tok, (err && err.message) || "That clip couldn't be loaded.");
    });
  }

  /** Loading failed: drop the player (no iframe or timer left running) and show one error card with a way on. */
  function loadFailed(tok, msg) {
    if (!C || C.tok !== tok) return;
    C.status = 'error';
    C.lastError = msg;
    C.playTok = null;
    if (C.featured) setCardBusy(C.featured.id, false);
    var p = C.provider;
    C.provider = null;
    if (p) { try { p.destroy(); } catch (e) { /* */ } }
    var h = host();
    if (h) while (h.firstChild) h.removeChild(h.firstChild);
    if (C.direct && G().screen() === 'reels') {
      C.direct = false;
      G().show('clip');
    }
    if (G().screen() !== 'clip') { G().toast(msg, { kind: 'warn' }); return; }
    showWork(false);
    // a Famous scene wasn't pasted: name it on the card, and leave the (empty) link field's status alone
    setMsg(C.linkText == null && C.featured ? "Couldn't load \"" + clean(C.title, 60) + '". ' + msg : msg, true, true);
    if (C.kind === 'file') fileStatus("That file didn't open (see below).", 'err');
    else if (C.linkText != null) linkStatus(msg, 'err');
    else linkStatus('', '');
    renderAll();
    // the card sits under the ways in: bring it (the reason and Try again) into view, on small phones too
    var card = $('clipMsgCard'), ae = document.activeElement;
    var typingElsewhere = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'file' &&
      !(ae.id === 'linkInput' && C.linkText != null && ae.value === C.linkText);
    try { card.scrollIntoView({ block: 'nearest' }); } catch (e) { /* */ }
    if (!touchUI && !typingElsewhere) { try { $('clipRetry').focus({ preventScroll: true }); } catch (e) { /* */ } }
    else if (touchUI && ae && ae.id === 'linkInput') { try { ae.blur(); } catch (e) { /* */ } }
  }

  /** "Try again" on the error card: the same source again. */
  function retryLoad() {
    if (!C || C.status !== 'error') return;
    var src = C.source, opts = C.opts || {};
    opts.direct = false;
    if (src.kind === 'file') fileStatus('Opening ' + clean(src.file && src.file.name, 60) + '…', 'ok');
    else linkStatus('Loading…', 'ok');
    loadSource(src, opts);
  }
  /** "Pick another clip" on the error card. */
  function pickAnother() {
    release();
    setMsg('');
    showWork(false);
    linkStatus('', '');
    fileStatus('', '');
    $('linkInput').value = '';
    renderAll();
    // (not on touch: that would pop up the on-screen keyboard)
    if (!touchUI) { try { $('linkInput').focus({ preventScroll: true }); } catch (e) { /* */ } }
  }

  /** Restore this clip's saved setup, or pick defaults. */
  function setupFromSaved() {
    var dur = C.duration, rec = readSaved(C.key, dur);
    if (rec) {
      C.segStart = rec.segStart;
      C.segEnd = rec.segEnd;
      C.segTouched = !rec.segAuto;
      C.segAutoEnd = null;
      C.audioMode = rec.audioMode;
      C.speakers = rec.speakers.length >= 2 ? rec.speakers : rec.speakers.concat([{ name: 'Speaker 2', color: COLORS[1] }]);
      C.lines = rec.lines.map(function (L) { return { id: ++C.nextId, start: L.start, end: L.end, text: L.text, spk: L.spk, src: 'saved' }; });
      if (rec.title) C.title = rec.title;
      C.restored = C.lines.length;
    } else {
      var s0 = C.startHint > 0 && (!dur || C.startHint < dur - 1) ? C.startHint : 0;
      var len = dur ? (dur - s0 <= MAX_SEG ? dur - s0 : DEF_SEG) : DEF_SEG;
      C.segStart = r2(s0);
      C.segEnd = r2(s0 + len);
    }
    if (C.audioMode === 'low' && muteOnly()) C.audioMode = 'duck';
    normalize(true);
  }

  /** Keyboard focus on the preview monitor: Space, M, Backspace, Enter and the arrows all reach CS.key from there. */
  function focusPreview() {
    if (touchUI) return;
    try { $('clipMon').focus({ preventScroll: true }); } catch (e) { /* */ }
  }

  function muteOnly() { return !!(C && C.provider && C.provider.audioControl === 'mute'); }

  function loadFile(file, subs) {
    if (!file) return;
    var name = String(file.name || '');
    var type = String(file.type || '');
    if (!/^video\//.test(type) && !VIDEO_EXT.test(name)) {
      // (shown next to the file button: the note under the preview is hidden while no clip is loaded)
      var why = /^audio\//.test(type) ? "That's an audio file. Pick a video file (MP4 or WebM work best)." : "That doesn't look like a video file. Pick an MP4, WebM or MOV file.";
      fileStatus(why, 'err');
      if (ready()) note(why, true);
      return;
    }
    fileStatus('Opening ' + clean(name, 60) + '…', 'ok');
    linkStatus('', '');
    $('linkInput').value = ''; // a stale (or failed) link must not sit in the field
    hideEnv();
    loadSource({ kind: 'file', file: file }, { title: name.replace(/\.[^.]+$/, ''), subs: subs || null });
  }

  function featuredById(id) {
    var list = DB.FEATURED || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function loadLink(text) {
    if (ready() && C.linkText != null && String(text) === C.linkText) {
      linkStatus('That clip is already loaded: press Play (Space).', 'ok');
      focusPreview();
      return;
    }
    var r;
    try { r = DB.clip.parseLink(text); } catch (e) { r = { error: 'unknown', message: "That link couldn't be read." }; }
    if (!r || r.error) {
      linkStatus((r && r.message) || "That link couldn't be read.", 'err');
      return;
    }
    var env = DB.clip.envProblem(r.kind);
    if (env) {
      linkStatus('Recognised a ' + provLabel(r.kind) + ' link, but ' + envWhy(env) + ' (see below).', 'err');
      showEnv(env);
      return;
    }
    hideEnv();
    var fe = r.kind === 'youtube' ? featuredById(r.id) : null;
    linkStatus('Recognised: ' + (r.kind === 'youtube' ? (r.shorts ? 'YouTube Short' : 'YouTube video') : 'TikTok video') + '. Loading…', 'ok');
    fileStatus('', '');
    loadSource(r.kind === 'youtube' ? { kind: 'youtube', id: r.id, shorts: !!r.shorts } : { kind: r.kind, id: r.id }, {
      start: r.start, featured: fe, linkText: String(text),
      title: fe ? fe.title : r.kind === 'youtube' ? (r.shorts ? 'YouTube Short' : 'YouTube clip') : 'TikTok clip',
    });
  }

  function loadFeatured(item) {
    var env = DB.clip.envProblem('youtube');
    hideEnv();
    if (env) {
      release();
      showWork(false);
      showEnv(env);
      linkStatus('"' + clean(item.title, 60) + '" plays through YouTube, but ' + envWhy(env) + ' (see below).', 'err');
      return;
    }
    linkStatus('', '');
    loadSource({ kind: 'youtube', id: item.id }, { featured: item, title: item.title });
  }

  /** Famous scene card on the shelf: saved lines -> straight to the booth; otherwise the setup screen. */
  CS.openFeatured = function (item) {
    if (!item || typeof item.id !== 'string') return;
    var env = DB.clip.envProblem('youtube');
    if (env || !CS.hasSaved('yt:' + item.id)) { CS.open({ featured: item }); return; }
    if (C && C.direct && C.featured && C.featured.id === item.id && C.status === 'loading') return; // already on its way
    setCardBusy(item.id, true);
    loadSource({ kind: 'youtube', id: item.id }, { featured: item, title: item.title, direct: true });
  };

  function setCardBusy(id, on) {
    var list = document.querySelectorAll('.fs-card');
    for (var i = 0; i < list.length; i++) if (list[i].getAttribute('data-yt') === id) list[i].classList.toggle('is-loading', on);
  }

  /* ------------------------------------------------------------------ */
  /* screen entry points                                                 */
  /* ------------------------------------------------------------------ */

  /** Open the setup screen. opts: {file, subs, featured} (all optional). */
  CS.open = function (opts) {
    opts = opts || {};
    G().show('clip');
    hideEnv();
    if (opts.file) loadFile(opts.file, opts.subs);
    else if (opts.featured) loadFeatured(opts.featured);
    else {
      if (C) release();
      showWork(false);
      linkStatus('', '');
      fileStatus('', '');
      if (!touchUI) setTimeout(function () { if (G().screen() === 'clip') $('linkInput').focus({ preventScroll: true }); }, 60);
    }
    renderAll();
  };

  /** Back from the booth ("Edit lines"): the clip stays loaded. */
  CS.edit = function () {
    if (!C) { CS.open(); return; }
    // an automatic segment end (2 s after the last line) goes back to the default while editing
    if (!C.segTouched && C.segAutoEnd != null) { C.segEnd = C.segAutoEnd; C.segAutoEnd = null; }
    G().show('clip');
    showWork(true);
    renderAll();
    if (ready()) { try { C.provider.setAudio(fullLevel(C.provider)); } catch (e) { /* */ } }
  };

  /** Leaving the setup screen: stop playback and any mark in progress. */
  CS.leave = function () {
    if (!C) return;
    endMark(true);
    C.stopAt = null;
    C.previewId = null;
    C.playTok = null; // a play still seeking must not start once we're gone
    if (C.provider) { try { C.provider.pause(); } catch (e) { /* */ } }
    if (C.status === 'ready') save();
  };

  /** The active clip's provider (for the embed host), or null. */
  CS.active = function () { return C && C.provider && C.status !== 'error' ? C.provider : null; };

  /** Files dropped on the shelf or on this screen. */
  CS.takeFiles = function (files) {
    var video = null, subs = null;
    for (var i = 0; files && i < files.length; i++) {
      var f = files[i], n = String(f.name || ''), t = String(f.type || '');
      if (!video && (/^video\//.test(t) || VIDEO_EXT.test(n))) video = f;
      else if (!subs && (SUB_EXT.test(n) || t === 'text/vtt' || t === 'application/x-subrip')) subs = f;
    }
    if (video) { CS.open({ file: video, subs: subs }); return true; }
    if (subs && ready()) { if (G().screen() !== 'clip') CS.edit(); importSubs(subs); return true; }
    if (G().screen() === 'clip') {
      note(subs ? 'Load a video first, then drop the subtitles.' : 'Drop a video file (MP4, WebM or MOV), and optionally an .srt or .vtt subtitle file.', true);
    }
    return false;
  };

  /* ------------------------------------------------------------------ */
  /* UI: messages                                                        */
  /* ------------------------------------------------------------------ */

  /** The message card above the work area. actions: show "Try again" / "Pick another clip" (load errors). */
  function setMsg(text, isErr, actions) {
    var m = $('clipMsg'), card = $('clipMsgCard');
    if (!m) return;
    m.textContent = text || '';
    if (card) {
      card.hidden = !text;
      card.classList.toggle('is-err', !!isErr);
      $('clipMsgActs').hidden = !(text && actions);
    }
  }
  function linkStatus(text, kind) {
    var s = $('linkStatus');
    s.textContent = text || s.getAttribute('data-default') || '';
    s.className = 'way-status' + (text && kind ? ' is-' + kind : '');
  }
  function fileStatus(text, kind) {
    var s = $('fileStatus');
    s.textContent = text || '';
    s.hidden = !text;
    s.className = 'way-status' + (kind ? ' is-' + kind : '');
  }
  /** Short reason for the link status ("..., but <why> (see below).") */
  function envWhy(msg) {
    var M = DB.clip.MSG;
    if (msg === M.needServer) return 'it needs the local server';
    if (msg === M.offline) return 'you seem to be offline';
    return "this browser can't show its player";
  }
  function showEnv(msg) {
    var p = $('envPanel'), server = msg === DB.clip.MSG.needServer;
    // the server steps only when the server is what's missing (offline over http:// it would be wrong advice)
    $('envHead').textContent = server ? 'One step first: start the local server'
      : msg === DB.clip.MSG.offline ? "You're offline" : "YouTube and TikTok clips can't play here";
    $('envSteps').hidden = !server;
    // the steps are listed right under it: say only why here (the full sentence is for toasts)
    $('envMsg').textContent = server ? "YouTube and TikTok players don't work in a page opened straight from its folder." : msg;
    p.hidden = false;
  }
  function hideEnv() { $('envPanel').hidden = true; }
  var noteTimer = 0;
  /** The note under the transport. warn: shown in red, cleared after 9 s. important: a note the player must see
   *  (restored lines, a subtitle import's summary). */
  function note(text, warn, important) {
    var n = $('clipNote');
    n.textContent = text || '';
    n.classList.toggle('is-warn', !!warn);
    clearTimeout(noteTimer);
    if (text && warn) noteTimer = setTimeout(function () { if (n.textContent === text) { n.textContent = ''; n.classList.remove('is-warn'); } }, 9000);
    // a warning or important note the player can't fully see right now (scrolled away, small screen) also
    // pops up as a toast
    if (text && (warn || important) && G().screen() === 'clip' && !inView(n)) G().toast(text, warn ? { kind: 'warn' } : {});
  }
  /** The whole element is on screen. */
  function inView(e) {
    if (!e || !e.offsetParent) return false;
    var r = e.getBoundingClientRect(), vh = window.innerHeight || document.documentElement.clientHeight;
    return r.top >= 0 && r.bottom <= vh + 1;
  }
  function showWork(on) {
    $('clipWork').hidden = !on;
    $('scr-clip').classList.toggle('has-clip', !!on);
  }

  /* ------------------------------------------------------------------ */
  /* playback in the setup preview                                       */
  /* ------------------------------------------------------------------ */

  function curTime() {
    if (!ready()) return 0;
    var t = fin(C.provider.time());
    return t == null ? 0 : t;
  }
  function playing() { return !!(ready() && C.provider.playing()); }
  function maxT() { return C.duration > 0 ? C.duration : Math.max(C.segEnd + 30, 600); }
  /** Where preview playback stops at the latest: embeds a little before the video's own end. */
  function endT() { return C.duration > 0 ? C.duration - (isEmbed() ? EMBED_END : 0) : Infinity; }

  /** Play from `from` (or the current position) until `stopAt` (or on). A later pause, Start dubbing or leaving
   *  the screen cancels a play that is still seeking (C.playTok). */
  function play(from, stopAt) {
    if (!ready()) return;
    var p = C.provider, tok = C.playTok = { pending: true };
    G().ensureAudio();
    try { p.setAudio(fullLevel(p)); } catch (e) { /* */ }
    C.stopAt = stopAt == null ? null : stopAt;
    var live = function () { return ready() && C.provider === p && C.playTok === tok && G().screen() === 'clip'; };
    var go = function () {
      if (!live()) { tok.pending = false; return; }
      Promise.resolve(p.play()).then(function () { tok.pending = false; }, function (e) {
        tok.pending = false;
        if (!live() || (e && e.code === 'cancelled')) return; // paused or superseded meanwhile
        note((e && e.message) || "The clip didn't start playing. Press Play again.", true);
      });
    };
    if (from != null) Promise.resolve(p.seek(Math.max(0, from))).then(go, go);
    else go();
  }
  /** A play still seeking / starting up. */
  function starting() { return !!(C && C.playTok && C.playTok.pending); }
  function pause() {
    if (!ready()) return;
    C.stopAt = null;
    C.previewId = null;
    C.playTok = null;
    try { C.provider.pause(); } catch (e) { /* */ }
  }
  function togglePlay() {
    if (!ready()) return;
    if (playing() || starting()) { pause(); return; }
    var t = curTime();
    if (t >= endT() - 0.1) play(C.segStart, C.segEnd);
    else play(null, t < C.segEnd - 0.05 ? C.segEnd : null);
  }
  function playSegment() { if (ready()) play(C.segStart, C.segEnd); }

  /** Coalesced seeks while scrubbing (one at a time, the latest target wins). */
  function seekTo(t) {
    if (!ready()) return;
    t = U.clamp(t, 0, maxT());
    if (C.seeking) { C.seekNext = t; return; }
    C.seeking = true;
    var p = C.provider;
    var done = function () {
      if (!C || C.provider !== p) return;
      C.seeking = false;
      if (C.seekNext != null) { var n = C.seekNext; C.seekNext = null; seekTo(n); }
    };
    Promise.resolve(p.seek(t)).then(done, done);
  }

  /* ------------------------------------------------------------------ */
  /* marking                                                             */
  /* ------------------------------------------------------------------ */

  /** The speaker for a new line starting at t: the other one of Speaker 1/2 from the line before it. */
  function nextSpeaker(t) {
    var prev = null;
    for (var i = 0; i < C.lines.length; i++) if (C.lines[i].start < t && (!prev || C.lines[i].start > prev.start)) prev = C.lines[i];
    if (!prev) return 0;
    return prev.spk === 0 ? 1 : 0;
  }

  function markDown() {
    if (!ready() || C.mark) return;
    var was = playing(), t = curTime();
    if (!was) {
      // paused: play on from here (or from the segment start if we're past it), and the mark starts now
      if (t >= Math.min(C.segEnd, endT()) - 0.05 || t < C.segStart - 0.05) { t = C.segStart; play(t, C.segEnd); } else play(null, C.segEnd);
    }
    var t0 = was ? Math.max(0, t - REACT) : t;
    C.mark = { t0: t0, spk: nextSpeaker(t0) };
    $('cMark').classList.add('is-down');
  }
  function markUp() { endMark(false); }
  function endMark(cancel) {
    if (!C || !C.mark) return;
    var m = C.mark;
    C.mark = null;
    $('cMark').classList.remove('is-down');
    if (cancel) return;
    var t1 = Math.max(m.t0, curTime() - REACT);
    if (C.duration) t1 = Math.min(t1, C.duration);
    if (t1 - m.t0 < MIN_LINE) { note('Too short: keep holding MARK for as long as the line lasts.', true); return; }
    if (C.lines.length >= MAX_LINES) { note('That\'s the most lines one clip can have (' + MAX_LINES + ').', true); return; }
    var L = { id: ++C.nextId, start: r2(m.t0), end: r2(t1), text: '', spk: m.spk, src: 'mark' };
    C.lines.push(L);
    C.marks.push(L.id);
    var trimmed = normalize();
    renderLines({ reveal: L.id, fresh: L.id });
    var n = C.lines.length;
    note('Line ' + (lineIndex(L.id) + 1) + ' marked (' + (L.end - L.start).toFixed(1) + ' s). ' + n + (n === 1 ? ' line' : ' lines') + ' so far.' + (trimmed ? ' ' + trimNote(trimmed) : ''));
    saveSoon();
  }
  function undoMark() {
    if (!C) return;
    while (C.marks.length) {
      var id = C.marks.pop(), i = lineIndex(id);
      if (i >= 0) {
        C.lines.splice(i, 1);
        renderLines();
        note('Removed your last mark.');
        saveSoon();
        return;
      }
    }
    note('Nothing to undo.');
  }

  /* ------------------------------------------------------------------ */
  /* lines model                                                         */
  /* ------------------------------------------------------------------ */

  function lineIndex(id) {
    for (var i = 0; i < C.lines.length; i++) if (C.lines[i].id === id) return i;
    return -1;
  }
  function trimNote(n) { return 'Trimmed ' + n + ' overlapping ' + (n === 1 ? 'line' : 'lines') + ' (the later line wins).'; }

  /** Overlaps trimmed (later start wins), < 0.3 s leftovers dropped, sorted. Local fallback. */
  function fixLocal(lines) {
    var s = lines.slice().sort(function (a, b) { return a.start - b.start || a.end - b.end; }), out = [], trimmed = 0;
    for (var i = 0; i < s.length; i++) {
      var L = s[i], nx = s[i + 1];
      if (nx && L.end > nx.start) { L.end = nx.start; trimmed++; }
      if (L.end - L.start >= MIN_LINE - 1e-6) out.push(L);
    }
    return { lines: out, trimmed: trimmed };
  }

  /** Sort + fix overlaps (DB.clip.fixOverlaps). Returns how many lines were trimmed. */
  function normalize(quiet) {
    if (!C) return 0;
    C.lines.forEach(function (L) { L.start = r2(L.start); L.end = r2(L.end); });
    var res = null;
    try { res = DB.clip.fixOverlaps(C.lines.map(function (L) { return { id: L.id, start: L.start, end: L.end, text: L.text, spk: L.spk, src: L.src, who: L.spk }; })); } catch (e) { res = null; }
    var ok = res && Array.isArray(res.lines) && res.lines.every(function (x) { return x && typeof x.id === 'number' && lineIndex(x.id) >= 0 && isFinite(x.start) && isFinite(x.end); });
    if (ok) {
      var byId = {};
      C.lines.forEach(function (L) { byId[L.id] = L; });
      C.lines = res.lines.map(function (x) { var L = byId[x.id]; L.start = r2(x.start); L.end = r2(x.end); return L; });
    } else {
      res = fixLocal(C.lines);
      C.lines = res.lines;
    }
    var n = (res && res.trimmed) | 0;
    if (n && !quiet) note(trimNote(n));
    return n;
  }

  function inSeg(L) {
    var a = Math.max(L.start, C.segStart), b = Math.min(L.end, C.segEnd);
    return b - a >= MIN_LINE - 1e-6;
  }

  /* ------------------------------------------------------------------ */
  /* subtitles                                                           */
  /* ------------------------------------------------------------------ */

  function readText(file) {
    if (file.text) return file.text();
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result || '')); };
      fr.onerror = function () { rej(fr.error); };
      fr.readAsText(file);
    });
  }

  function importSubs(file) {
    if (!file) return;
    if (!ready()) { note('Load a video first, then import its subtitles.', true); return; }
    if (file.size > 4 * 1024 * 1024) { note('That subtitle file is too big (over 4 MB).', true); return; }
    var tok = C.tok, name = clean(file.name, 60) || 'subtitles';
    readText(file).then(function (text) {
      if (!C || C.tok !== tok) return;
      var r = null;
      try { r = DB.clip.parseSubs(text); } catch (e) { r = null; }
      if (!r || !r.format || !Array.isArray(r.cues) || !r.cues.length) {
        note("That doesn't look like an .srt or .vtt subtitle file (no timed lines found).", true);
        return;
      }
      C.subs = r.cues;
      C.subsName = name;
      if (!C.segTouched && !C.lines.length) {
        // put the segment around the first subtitle lines
        var first = r.cues[0].start;
        for (var i = 0; i < r.cues.length; i++) if (r.cues[i].end - r.cues[i].start >= MIN_LINE) { first = r.cues[i].start; break; }
        var s0 = Math.max(0, first - 1.5);
        if (C.duration) s0 = Math.min(s0, Math.max(0, C.duration - 1));
        C.segStart = r2(s0);
        C.segEnd = r2(C.duration ? Math.min(C.duration, s0 + DEF_SEG) : s0 + DEF_SEG);
        C.segAutoEnd = null;
      }
      fillFromSubs(r.skipped | 0);
    }, function () {
      note("That subtitle file couldn't be read.", true);
    });
  }

  /** The speaker index for a subtitle speaker name. With all MAX_SPK speakers taken, a further name shares the
   *  last speaker and is listed in over (lower-case name -> name), so the caller can keep it in the line's text. */
  function speakerFor(name, over) {
    name = clean(name, MAX_NAME) || 'Speaker 1';
    var low = name.toLowerCase();
    for (var i = 0; i < C.speakers.length; i++) if (C.speakers[i].name.toLowerCase() === low) return i;
    // a default-named speaker nobody uses yet takes the name
    for (var j = 0; j < C.speakers.length; j++) {
      var used = C.lines.some(function (L) { return L.spk === j; });
      if (!used && /^Speaker \d+$/.test(C.speakers[j].name) && !/^Speaker \d+$/.test(name)) { C.speakers[j].name = name; return j; }
    }
    if (C.speakers.length < MAX_SPK) {
      C.speakers.push({ name: name, color: COLORS[C.speakers.length % COLORS.length] });
      return C.speakers.length - 1;
    }
    if (over) over[low] = name;
    return C.speakers.length - 1;
  }

  function fillFromSubs(skipped) {
    if (!C || !C.subs) return;
    var res;
    try { res = DB.clip.cuesToLines(C.subs, C.segStart, C.segEnd); } catch (e) { res = null; }
    if (!res || !Array.isArray(res.lines)) { note("Those subtitles couldn't be used.", true); return; }
    C.lines = C.lines.filter(function (L) { return L.src !== 'sub'; });
    var added = 0, over = {};
    res.lines.forEach(function (l) {
      if (C.lines.length >= MAX_LINES || !l || !isFinite(l.start) || !isFinite(l.end)) return;
      var low = (clean(l.who, MAX_NAME) || 'Speaker 1').toLowerCase(), k = speakerFor(l.who, over);
      var text = clean(l.text, MAX_TEXT);
      // a speaker that didn't fit shares the last one: keep who says it in the text
      if (over[low]) text = clean(over[low] + ': ' + text, MAX_TEXT);
      C.lines.push({ id: ++C.nextId, start: r2(l.start + C.segStart), end: r2(l.end + C.segStart), text: text, spk: k, src: 'sub' });
      added++;
    });
    C.marks = [];
    var before = C.lines.length;
    var trimmed = normalize(true);
    // counted after the overlap fix: a line overlapped by a later one and too short once trimmed is gone, not trimmed
    var gone = Math.max(0, before - C.lines.length), cut = Math.max(0, trimmed - gone);
    var kept = C.lines.filter(function (L) { return L.src === 'sub'; }).length;
    renderAll();
    var short = res.dropped | 0, bad = skipped | 0, long = Array.isArray(res.long) ? res.long.length : 0;
    var merged = Object.keys(over).length;
    var msg = kept ? 'Imported ' + kept + (kept === 1 ? ' line' : ' lines') + ' from ' + C.subsName + ' for this segment.' : 'No subtitle lines fall inside this segment (' + fmt(C.segStart) + ' to ' + fmt(C.segEnd) + ').';
    if (short) msg += ' ' + short + ' too short to dub, skipped.';
    if (long) msg += ' ' + long + ' longer than ' + LONG_LINE + ' s (flagged).';
    if (cut) msg += ' ' + trimNote(cut);
    if (gone) msg += ' ' + gone + (gone === 1 ? ' line was' : ' lines were') + ' covered by a later line and dropped.';
    if (merged) msg += ' ' + merged + ' more ' + (merged === 1 ? 'speaker' : 'speakers') + ' than fit (' + MAX_SPK + ' at most): their lines go to ' + C.speakers[C.speakers.length - 1].name + ', with the name in the text.';
    if (bad) msg += ' ' + bad + ' unreadable ' + (bad === 1 ? 'cue' : 'cues') + ' in the file skipped.';
    note(msg, !kept, true);
    $('refillSubs').hidden = true;
    saveSoon();
  }

  /* ------------------------------------------------------------------ */
  /* segment                                                             */
  /* ------------------------------------------------------------------ */

  function setSegStart(t) {
    if (!ready()) return;
    var D = maxT();
    t = U.clamp(t, 0, Math.max(0, D - 0.5));
    C.segStart = r2(t);
    if (C.segEnd - C.segStart > MAX_SEG) C.segEnd = r2(C.segStart + MAX_SEG);
    if (C.segEnd < C.segStart + 1) C.segEnd = r2(Math.min(D, C.segStart + DEF_SEG));
    segChanged('Segment starts at ' + fmt(C.segStart) + '.');
  }
  function setSegEnd(t) {
    if (!ready()) return;
    var D = maxT();
    t = U.clamp(t, Math.min(0.5, D), D);
    C.segEnd = r2(t);
    if (C.segEnd - C.segStart > MAX_SEG) C.segStart = r2(C.segEnd - MAX_SEG);
    if (C.segEnd < C.segStart + 1) C.segStart = r2(Math.max(0, C.segEnd - DEF_SEG));
    segChanged('Segment ends at ' + fmt(C.segEnd) + '.');
  }
  function segChanged(msg) {
    C.segTouched = true;
    var len = C.segEnd - C.segStart;
    if (msg) note(msg + ' Length ' + len.toFixed(1) + ' s' + (len >= MAX_SEG - 0.05 ? ' (the most a segment can be).' : '.'));
    $('refillSubs').hidden = !C.subs;
    renderSeg();
    renderLines();
    saveSoon();
  }

  /* ------------------------------------------------------------------ */
  /* building the scene                                                  */
  /* ------------------------------------------------------------------ */

  function fitRect(aspect) {
    var W = DB.W, H = DB.H;
    if (!(aspect > 0)) aspect = 16 / 9;
    if (aspect >= W / H) { var h = W / aspect; return { x: 0, y: (H - h) / 2, w: W, h: h }; }
    var w = H * aspect;
    return { x: (W - w) / 2, y: 0, w: w, h: H };
  }
  CS.fitRect = fitRect;

  /** The clip scene object for the booth (lines in scene time: 0 = segment start). */
  function buildScene() {
    var p = C.provider, s0 = C.segStart, s1 = C.segEnd, embed = p.kind !== 'file';
    var lines = [], used = {};
    C.lines.forEach(function (L) {
      var a = Math.max(L.start, s0), b = Math.min(L.end, s1);
      if (b - a < MIN_LINE - 1e-6) return;
      var text = clean(L.text, MAX_TEXT);
      lines.push({ who: 'spk' + (L.spk + 1), text: text || BLANK, blank: !text, start: r2(a - s0), end: r2(b - s0) });
      used[L.spk] = true;
    });
    var cast = {};
    C.speakers.forEach(function (sp, i) {
      if (!used[i]) return;
      var v = VOICES[i % VOICES.length];
      cast['spk' + (i + 1)] = { id: 'spk' + (i + 1), name: sp.name, color: sp.color, voice: { pitch: v.pitch, rate: v.rate, timbre: v.timbre } };
    });
    var mode = C.audioMode === 'low' && muteOnly() ? 'duck' : C.audioMode;
    var rect = fitRect(C.aspect);
    return {
      id: 'clip:' + C.key,
      title: C.title || 'Your clip',
      genre: C.featured ? 'Famous scene' : 'Your Clip',
      blurb: '',
      difficulty: 2,
      duration: r2(s1 - s0),
      order: 999,
      music: null,
      sfx: [],
      palette: ['#1c1f2b', '#ffb347', '#f4ecd8'],
      cast: cast,
      lines: lines,
      video: {
        provider: p, offset: s0, audioMode: mode, kind: p.kind, embed: embed,
        clipDuration: C.duration, label: p.label || provLabel(p.kind), featured: !!C.featured,
      },
      draw: function (c) {
        if (embed) { c.clearRect(0, 0, DB.W, DB.H); return; } // the player shows through (it sits under the canvas)
        c.fillStyle = '#000';
        c.fillRect(0, 0, DB.W, DB.H);
        try { p.drawFrame(c, rect.x, rect.y, rect.w, rect.h); } catch (e) { /* not ready */ }
      },
    };
  }

  /** Validate and open the booth. quiet: no messages (direct open from the shelf). */
  function startDubbing(quiet) {
    if (!ready()) { if (!quiet) note('Load a clip first.', true); return false; }
    endMark(true);
    normalize(true);
    var cut = autoTrimSegment();
    var sc = buildScene();
    if (!sc.lines.length) {
      if (C.segAutoEnd != null) { C.segEnd = C.segAutoEnd; C.segAutoEnd = null; renderSeg(); }
      if (!quiet) {
        var msg = C.lines.length
          ? 'None of your lines are inside the segment (' + fmt(C.segStart) + ' to ' + fmt(C.segEnd) + '). Move the segment, or mark lines inside it.'
          : 'Mark at least one line first: play the clip and hold ' + (touchUI ? 'MARK LINE' : 'M (or MARK LINE)') + ' while someone talks.';
        note(msg, true);
        $('cStartSub').textContent = C.lines.length ? 'No lines in the segment' : 'Mark a line first';
      }
      return false;
    }
    pause();
    save();
    renderSeg();
    renderLines();
    G().openClipScene(sc);
    if (cut && !quiet) G().toast('The scene ends 2 s after your last line. To change that: Edit lines, then Set end here.');
    return true;
  }

  /**
   * A segment the player never set ends 2 s after the last line in it, so the premiere doesn't turn into watching
   * the rest of the original. Re-done on every start from the first default end (lines marked later still count).
   * Returns {from, to} when it cut more than 3 s, else null.
   */
  function autoTrimSegment() {
    if (C.segTouched) return null;
    if (C.segAutoEnd == null) C.segAutoEnd = C.segEnd;
    var base = C.segAutoEnd, last = -1;
    C.lines.forEach(function (L) {
      if (Math.min(L.end, base) - Math.max(L.start, C.segStart) >= MIN_LINE - 1e-6) last = Math.max(last, Math.min(L.end, base));
    });
    if (last < 0) { C.segEnd = base; return null; }
    var end = r2(Math.min(base, last + 2));
    C.segEnd = end;
    return base - end > 3 ? { from: base, to: end } : null;
  }
  CS.start = function () { return startDubbing(false); };

  /* ------------------------------------------------------------------ */
  /* rendering                                                           */
  /* ------------------------------------------------------------------ */

  function renderAll() {
    if (!$('clipWork')) return;
    $('clipTitleIn').value = C ? C.title : '';
    renderSpeakers();
    renderSeg();
    renderLines();
    renderModes();
  }

  function renderSeg() {
    if (!C) return;
    var D = maxT();
    $('tDur').textContent = C.durUnknown ? '?:??' : fmt(C.duration);
    var len = C.segEnd - C.segStart;
    $('segStartOut').textContent = fmt(C.segStart);
    $('segEndOut').textContent = fmt(C.segEnd);
    $('segLenOut').textContent = len.toFixed(1) + ' s';
    var band = $('segBand');
    band.style.left = (100 * C.segStart / D) + '%';
    band.style.width = (100 * len / D) + '%';
    var rg = $('scrubRange');
    rg.max = String(Math.round(D * 10) / 10);
    rg.disabled = !ready();
    ['cPlay', 'cFromStart', 'cSetStart', 'cSetEnd', 'cMark', 'cUndo', 'cStart'].forEach(function (id) { $(id).disabled = !ready(); });
    $('subsBtn').classList.toggle('is-disabled', !ready());
    $('subsInput').disabled = !ready();
    renderMarks();
  }

  function renderMarks() {
    var box = $('scrubMarks');
    box.textContent = '';
    if (!C) return;
    var D = maxT();
    C.lines.forEach(function (L) {
      var m = el('i');
      m.style.left = (100 * L.start / D) + '%';
      m.style.width = Math.max(0.4, 100 * (L.end - L.start) / D) + '%';
      m.style.background = (C.speakers[L.spk] || C.speakers[0]).color;
      box.appendChild(m);
    });
  }

  function renderSpeakers() {
    var bar = $('spkBar');
    bar.textContent = '';
    if (!C) return;
    bar.appendChild(el('span', 'spk-lbl', 'Speakers'));
    C.speakers.forEach(function (sp, i) {
      var b = el('button', 'spk-name');
      b.type = 'button';
      b.style.setProperty('--sc', sp.color);
      b.appendChild(el('i'));
      b.appendChild(el('span', null, sp.name));
      b.appendChild(icon('pencil'));
      b.title = 'Rename ' + sp.name;
      b.setAttribute('aria-label', 'Rename ' + sp.name);
      b.addEventListener('click', function () { renameSpeaker(i, b); });
      bar.appendChild(b);
    });
    if (C.speakers.length < MAX_SPK) {
      var add = el('button', 'spk-add');
      add.type = 'button';
      add.appendChild(icon('plus'));
      add.appendChild(el('span', null, 'Speaker'));
      add.setAttribute('aria-label', 'Add a speaker');
      add.title = 'Add a speaker';
      add.addEventListener('click', function () {
        var n = C.speakers.length;
        C.speakers.push({ name: 'Speaker ' + (n + 1), color: COLORS[n % COLORS.length] });
        renderSpeakers();
        renderLines();
        saveSoon();
        var btns = $('spkBar').querySelectorAll('.spk-name');
        if (btns[n]) renameSpeaker(n, btns[n]);
      });
      bar.appendChild(add);
    }
  }

  function renameSpeaker(i, btn) {
    var sp = C.speakers[i];
    if (!sp) return;
    var inp = el('input', 'spk-in');
    inp.type = 'text';
    inp.maxLength = MAX_NAME;
    inp.value = sp.name;
    inp.setAttribute('aria-label', 'Speaker name');
    inp.style.setProperty('--sc', sp.color);
    var done = false;
    function commit(keep) {
      if (done) return;
      done = true;
      if (keep && C && C.speakers[i] === sp) sp.name = clean(inp.value, MAX_NAME) || sp.name;
      renderSpeakers();
      renderLines();
      saveSoon();
    }
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commit(false); }
    });
    inp.addEventListener('blur', function () { commit(true); });
    btn.replaceWith(inp);
    inp.focus();
    inp.select();
  }

  /** Rebuild the line list. opts: {reveal: id, fresh: id, focus: {id, part}} */
  function renderLines(opts) {
    opts = opts || {};
    var ol = $('clipLines');
    ol.textContent = '';
    if (!C) { $('clipFoot').textContent = ''; return; }
    var inCount = 0, outCount = 0, longCount = 0;
    C.lines.forEach(function (L, i) {
      var sp = C.speakers[L.spk] || C.speakers[0];
      var li = el('li', 'cl');
      li.setAttribute('data-id', String(L.id));
      var inside = inSeg(L), long = L.end - L.start > LONG_LINE;
      if (inside) inCount++; else outCount++;
      if (long) longCount++;
      li.classList.toggle('is-out', !inside);
      if (opts.fresh === L.id) li.classList.add('is-fresh');

      var top = el('div', 'cl-top');
      top.appendChild(el('span', 'ln-no', (i < 9 ? '0' : '') + (i + 1)));
      var chip = el('button', 'spk-chip');
      chip.type = 'button';
      chip.style.setProperty('--sc', sp.color);
      chip.appendChild(el('i'));
      chip.appendChild(el('span', null, sp.name));
      chip.setAttribute('aria-label', 'Line ' + (i + 1) + ' speaker: ' + sp.name + (C.speakers.length > 1 ? '. Tap to switch' : ''));
      chip.title = C.speakers.length > 1 ? 'Tap to switch speaker' : sp.name;
      chip.addEventListener('click', function () {
        L.spk = (L.spk + 1) % C.speakers.length;
        renderLines({ focus: { id: L.id, part: 'chip' } });
        saveSoon();
      });
      top.appendChild(chip);
      var tx = el('input', 'cl-text');
      tx.type = 'text';
      tx.maxLength = MAX_TEXT;
      tx.placeholder = 'What do they say? (optional)';
      tx.value = L.text;
      tx.setAttribute('aria-label', 'Line ' + (i + 1) + ' text');
      tx.addEventListener('input', function () { L.text = String(tx.value || '').slice(0, MAX_TEXT); saveSoon(); });
      tx.addEventListener('change', function () { L.text = clean(tx.value, MAX_TEXT); saveSoon(); });
      tx.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tx.blur(); } });
      top.appendChild(tx);
      var pv = el('button', 'cl-btn cl-play');
      pv.type = 'button';
      pv.appendChild(icon('play'));
      pv.setAttribute('aria-label', 'Preview line ' + (i + 1));
      pv.title = 'Preview this line';
      pv.addEventListener('click', function () {
        C.previewId = L.id;
        play(Math.max(0, L.start - 1), L.end + 1);
        C.previewId = L.id;
      });
      top.appendChild(pv);
      var del = el('button', 'cl-btn cl-del');
      del.type = 'button';
      del.appendChild(icon('trash'));
      del.setAttribute('aria-label', 'Delete line ' + (i + 1));
      del.title = 'Delete this line';
      del.addEventListener('click', function () {
        var k = lineIndex(L.id);
        if (k < 0) return;
        C.lines.splice(k, 1);
        var nx = C.lines[k] || C.lines[k - 1];
        renderLines(nx ? { focus: { id: nx.id, part: 'del' } } : {});
        if (!nx) $('cMark').focus({ preventScroll: true });
        saveSoon();
      });
      top.appendChild(del);
      li.appendChild(top);

      var bot = el('div', 'cl-bot');
      bot.appendChild(timeField(L, 'start', i));
      bot.appendChild(el('span', 'cl-arrow', '→'));
      bot.appendChild(timeField(L, 'end', i));
      var meta = el('span', 'cl-len', (L.end - L.start).toFixed(1) + ' s');
      bot.appendChild(meta);
      li.appendChild(bot);
      if (!inside || long) {
        var flags = el('div', 'cl-flags');
        if (!inside) flags.appendChild(el('span', 'flag-out', 'outside the segment'));
        if (long) flags.appendChild(el('span', 'flag-long', 'long line (over ' + LONG_LINE + ' s)'));
        li.appendChild(flags);
      }
      li._L = L;
      ol.appendChild(li);
    });
    if (!C.lines.length) {
      var empty = el('li', 'cl-empty');
      if (C.status !== 'ready') {
        empty.appendChild(el('b', null, C.status === 'error' ? 'No clip.' : 'Waiting for the clip…'));
      } else {
        empty.appendChild(el('b', null, 'No lines yet.'));
        empty.appendChild(el('span', null, (touchUI ? ' Play the clip and hold MARK LINE' : ' Play the clip and hold M (or MARK LINE)') + ' while someone talks. Or import subtitles.'));
      }
      ol.appendChild(empty);
    }
    var foot = inCount + (inCount === 1 ? ' line' : ' lines') + ' in the segment';
    if (outCount) foot += ', ' + outCount + ' outside';
    if (longCount) foot += ', ' + longCount + ' long';
    $('clipFoot').textContent = C.lines.length ? foot : '';
    var segLen = C.segEnd - C.segStart;
    $('cStartSub').textContent = inCount ? inCount + (inCount === 1 ? ' line' : ' lines') + ' · ' + (segLen < 60 ? segLen.toFixed(1) + ' s' : fmt(segLen)) : '';
    renderMarks();
    if (opts.reveal != null) revealRow(opts.reveal);
    if (opts.focus) {
      var row = ol.querySelector('[data-id="' + opts.focus.id + '"]');
      var sel = { chip: '.spk-chip', del: '.cl-del', sminus: '.t-start .nudge-m', splus: '.t-start .nudge-p', eminus: '.t-end .nudge-m', eplus: '.t-end .nudge-p' }[opts.focus.part];
      var tgt = row && sel && row.querySelector(sel);
      if (tgt) tgt.focus({ preventScroll: true });
    }
  }

  function revealRow(id) {
    var ol = $('clipLines'), row = ol.querySelector('[data-id="' + id + '"]');
    if (!row || ol.scrollHeight <= ol.clientHeight + 1) return;
    var y = row.offsetTop - ol.offsetTop, h = row.offsetHeight;
    if (y < ol.scrollTop) ol.scrollTop = y;
    else if (y + h > ol.scrollTop + ol.clientHeight) ol.scrollTop = y + h - ol.clientHeight;
  }

  function timeField(L, which, i) {
    var wrap = el('span', 'cl-time t-' + which);
    var lbl = which === 'start' ? 'start' : 'end';
    var minus = el('button', 'nudge nudge-m', '−');
    minus.type = 'button';
    minus.setAttribute('aria-label', 'Line ' + (i + 1) + ' ' + lbl + ' 0.1 s earlier');
    var inp = el('input', 'cl-num');
    inp.type = 'number';
    inp.step = '0.1';
    inp.min = '0';
    if (C.duration) inp.max = String(Math.round(C.duration * 10) / 10);
    inp.inputMode = 'decimal';
    inp.value = L[which].toFixed(2).replace(/0$/, '');
    inp.setAttribute('aria-label', 'Line ' + (i + 1) + ' ' + lbl + ' time in seconds');
    var plus = el('button', 'nudge nudge-p', '+');
    plus.type = 'button';
    plus.setAttribute('aria-label', 'Line ' + (i + 1) + ' ' + lbl + ' 0.1 s later');
    function setT(v, part) {
      v = fin(+v);
      if (v == null) { inp.value = L[which].toFixed(2).replace(/0$/, ''); return; }
      var D = C.duration || 1e6;
      if (which === 'start') L.start = r2(U.clamp(v, 0, L.end - MIN_LINE));
      else L.end = r2(U.clamp(v, L.start + MIN_LINE, D));
      var trimmed = normalize(true);
      if (trimmed) note(trimNote(trimmed));
      renderLines(part ? { focus: { id: L.id, part: part } } : {});
      saveSoon();
    }
    minus.addEventListener('click', function () { setT(L[which] - 0.1, which === 'start' ? 'sminus' : 'eminus'); });
    plus.addEventListener('click', function () { setT(L[which] + 0.1, which === 'start' ? 'splus' : 'eplus'); });
    inp.addEventListener('change', function () { setT(inp.value, null); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    wrap.appendChild(minus);
    wrap.appendChild(inp);
    wrap.appendChild(plus);
    return wrap;
  }

  function renderModes() {
    var radios = document.querySelectorAll('input[name="amode"]');
    var mute = muteOnly();
    for (var i = 0; i < radios.length; i++) {
      var r = radios[i];
      r.checked = !!C && r.value === C.audioMode;
      r.disabled = !ready() || (mute && r.value === 'low');
      r.parentNode.classList.toggle('is-off', mute && r.value === 'low');
    }
    var n = $('amodeNote');
    if (mute) n.textContent = "TikTok's player can only mute, not turn down: Low isn't available, and ducking mutes the original under your lines.";
    else if (C && C.audioMode === 'duck') n.textContent = 'The clip plays, but its sound fades out under each of your lines (music and noise stay in between).';
    else if (C && C.audioMode === 'low') n.textContent = 'The clip plays quietly (15 %) the whole way through.';
    else if (C && C.audioMode === 'off') n.textContent = 'Only your voices: the clip is silent.';
    else if (C && C.audioMode === 'full') n.textContent = 'Full volume: you and the original actors, together. Chaos!';
    else n.textContent = '';
  }

  /* ------------------------------------------------------------------ */
  /* per-frame (called by game.js while the setup screen is showing)     */
  /* ------------------------------------------------------------------ */

  var cv = null, cvc = null, lastPlayLbl = '', lastTally = '', lastRows = '';
  CS.frame = function () {
    if (!cv) { cv = $('clipCv'); cvc = cv.getContext('2d'); }
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var W = Math.max(2, Math.round(cv.clientWidth * dpr)), H = Math.max(2, Math.round(cv.clientHeight * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    var c = cvc;
    c.setTransform(1, 0, 0, 1, 0, 0);
    var t = curTime(), p = C && C.provider;
    if (ready() && p.playing() && t >= Math.min(C.stopAt != null ? C.stopAt : Infinity, endT())) {
      try { p.pause(); } catch (e) { /* */ }
      C.stopAt = null;
      C.previewId = null;
    }
    if (C && C.mark && ready() && C.duration && t >= endT() - 0.05) endMark(false);
    // picture
    if (isEmbed()) c.clearRect(0, 0, W, H);
    else {
      c.fillStyle = '#000';
      c.fillRect(0, 0, W, H);
    }
    c.setTransform(W / DB.W, 0, 0, H / DB.H, 0, 0);
    if (ready() && !isEmbed()) {
      var r = fitRect(C.aspect);
      try { p.drawFrame(c, r.x, r.y, r.w, r.h); } catch (e) { /* */ }
    } else if (!C) {
      drawIdle(c);
    }
    if (ready()) drawOverlay(c, t);
    if (!C) return;
    // readouts
    $('tNow').textContent = fmt(t);
    if (!C.scrubbing) {
      var rg = $('scrubRange');
      var v = String(Math.round(t * 10) / 10);
      if (rg.value !== v) rg.value = v;
    }
    var pl = playing() ? 'pause' : 'play';
    if (pl !== lastPlayLbl) {
      lastPlayLbl = pl;
      var b = $('cPlay');
      b.querySelector('.lbl').textContent = pl === 'pause' ? 'Pause' : 'Play';
      b.querySelector('use').setAttribute('href', '#i-' + pl);
      b.classList.toggle('is-active', pl === 'pause');
    }
    var tally = C.mark ? 'mark' : playing() ? 'play' : '';
    if (tally !== lastTally) {
      lastTally = tally;
      var tl = $('clipTally');
      tl.className = 'tally' + (tally === 'mark' ? ' is-rec' : tally === 'play' ? ' is-play' : '');
      $('clipTallyText').textContent = tally === 'mark' ? 'MARK' : tally === 'play' ? 'PLAY' : 'STBY';
    }
    var sl = ready() ? (C.mark ? 'MARKING · ' + fmt(t) : 'PREVIEW · ' + fmt(t)) : C.status === 'error' ? 'NO SIGNAL' : 'LOADING';
    var se = $('clipSlate');
    if (se.textContent !== sl) se.textContent = sl;
    // rows under the playhead
    var key = '';
    if (ready() && (playing() || C.mark)) C.lines.forEach(function (L) { if (t >= L.start && t < L.end) key += L.id + ','; });
    if (key !== lastRows) {
      lastRows = key;
      var rows = $('clipLines').children;
      for (var i = 0; i < rows.length; i++) {
        var L = rows[i]._L;
        rows[i].classList.toggle('is-playing', !!L && key.indexOf(L.id + ',') >= 0 && (',' + key).indexOf(',' + L.id + ',') >= 0);
      }
    }
    var live = $('scrubLive');
    if (C.mark && ready()) {
      var D = maxT();
      live.hidden = false;
      live.style.left = (100 * C.mark.t0 / D) + '%';
      live.style.width = Math.max(0.3, 100 * Math.max(0, t - REACT - C.mark.t0) / D) + '%';
    } else live.hidden = true;
  };

  function drawIdle(c) {
    c.fillStyle = '#0b0a10';
    c.fillRect(0, 0, DB.W, DB.H);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = 'rgba(244,236,216,0.35)';
    c.font = '800 22px ui-rounded, system-ui, sans-serif';
    c.fillText('NO CLIP LOADED', 320, 170);
  }

  /** Caption of the line under the playhead, and the mark in progress. */
  function drawOverlay(c, t) {
    var L = null;
    for (var i = 0; i < C.lines.length; i++) if (t >= C.lines[i].start && t < C.lines[i].end) { L = C.lines[i]; }
    c.save();
    c.textBaseline = 'middle';
    if (L) {
      var sp = C.speakers[L.spk] || C.speakers[0];
      var name = sp.name.toUpperCase() + ':', text = L.text ? ' ' + L.text : ' (line ' + (lineIndex(L.id) + 1) + ')';
      c.font = '800 17px ui-rounded, system-ui, sans-serif';
      var nw = c.measureText(name).width, tw = c.measureText(text).width;
      while (tw > 560 - nw && text.length > 4) { text = text.slice(0, -5) + '…'; tw = c.measureText(text).width; }
      var w = nw + tw + 28, x = 320 - w / 2, y = 318;
      c.fillStyle = 'rgba(12,9,16,0.74)';
      c.fillRect(x, y - 16, w, 32);
      c.textAlign = 'left';
      c.fillStyle = sp.color;
      c.fillText(name, x + 14, y);
      c.fillStyle = '#fffaf0';
      c.fillText(text, x + 14 + nw, y);
    }
    if (C.mark) {
      var sp2 = C.speakers[C.mark.spk] || C.speakers[0];
      c.font = '900 15px ui-rounded, system-ui, sans-serif';
      c.textAlign = 'center';
      var lab = '● MARKING ' + sp2.name.toUpperCase() + ' · ' + Math.max(0, t - REACT - C.mark.t0).toFixed(1) + ' s';
      var lw = c.measureText(lab).width + 24;
      c.fillStyle = 'rgba(120,8,8,0.85)';
      c.fillRect(320 - lw / 2, 46, lw, 28);
      c.fillStyle = '#fff';
      c.fillText(lab, 320, 60);
    }
    c.restore();
  }

  /* ------------------------------------------------------------------ */
  /* keyboard (called by game.js while the setup screen is showing)      */
  /* ------------------------------------------------------------------ */

  /** Returns true when the key was handled. */
  CS.key = function (e) {
    var k = e.key, tgt = e.target, tag = tgt && tgt.tagName;
    var typing = (tag === 'INPUT' && tgt.type !== 'range' && tgt.type !== 'radio' && tgt.type !== 'checkbox' && tgt.type !== 'file') || tag === 'TEXTAREA' || tag === 'SELECT' || (tgt && tgt.isContentEditable);
    if (k === 'Escape') {
      e.preventDefault();
      if (C && C.mark) { endMark(true); return true; }
      if (typing) { tgt.blur(); return true; }
      if (playing() || starting()) { pause(); return true; } // like the booth: Esc stops playback first
      G().show('reels');
      return true;
    }
    // the link that is loaded, still in its field: Space and M work the clip instead of typing into it
    if (typing && tgt.id === 'linkInput' && ready() && C.linkText != null && tgt.value === C.linkText &&
        (k === ' ' || k === 'm' || k === 'M')) typing = false;
    if (typing) return false;
    if (k === 'm' || k === 'M') {
      e.preventDefault();
      if (!e.repeat) markDown();
      return true;
    }
    if (k === ' ' || e.code === 'Space') {
      if (tag === 'BUTTON' && tgt.id === 'cMark') { e.preventDefault(); return true; }
      e.preventDefault();
      if (!e.repeat) togglePlay();
      return true;
    }
    if (k === 'Backspace') { e.preventDefault(); undoMark(); return true; }
    if (k === 'Enter') {
      if (tag === 'BUTTON' || tag === 'A' || tag === 'LABEL') return false;
      e.preventDefault();
      startDubbing(false);
      return true;
    }
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && tgt && tgt.type !== 'range' && ready()) {
      e.preventDefault();
      seekTo(curTime() + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1));
      return true;
    }
    return false;
  };
  CS.keyUp = function (e) {
    if ((e.key === 'm' || e.key === 'M') && C && C.mark) { e.preventDefault(); markUp(); return true; }
    return false;
  };

  /* ------------------------------------------------------------------ */
  /* wiring                                                              */
  /* ------------------------------------------------------------------ */

  function wire() {
    var ls = $('linkStatus');
    ls.setAttribute('data-default', ls.textContent);
    $('wayLink').addEventListener('submit', function (e) {
      e.preventDefault();
      loadLink($('linkInput').value);
    });
    $('linkInput').addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); $('linkInput').blur(); }
    });
    $('fileInput').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (f) loadFile(f);
      this.value = '';
    });
    $('subsInput').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (f) importSubs(f);
      this.value = '';
    });
    $('famousJump').addEventListener('click', function () { G().showFamous(); });
    $('clipRetry').addEventListener('click', retryLoad);
    $('clipOther').addEventListener('click', pickAnother);
    $('clipBack').addEventListener('click', function () { G().show('reels'); });
    $('refillSubs').addEventListener('click', function () { fillFromSubs(0); });

    // drag & drop anywhere on this screen
    var scr = $('scr-clip');
    scr.addEventListener('dragover', function (e) {
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') < 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      scr.classList.add('is-drop');
    });
    scr.addEventListener('dragleave', function (e) { if (e.target === scr || !scr.contains(e.relatedTarget)) scr.classList.remove('is-drop'); });
    scr.addEventListener('drop', function (e) {
      scr.classList.remove('is-drop');
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      CS.takeFiles(e.dataTransfer.files);
    });

    $('cPlay').addEventListener('click', togglePlay);
    $('cFromStart').addEventListener('click', playSegment);
    $('cSetStart').addEventListener('click', function () { setSegStart(curTime()); });
    $('cSetEnd').addEventListener('click', function () { setSegEnd(curTime()); });
    $('cUndo').addEventListener('click', undoMark);
    $('cStart').addEventListener('click', function () { startDubbing(false); });
    $('clipTitleIn').addEventListener('input', function () { if (C) { C.title = clean(this.value, MAX_TITLE); saveSoon(); } });
    $('clipTitleIn').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });

    var rg = $('scrubRange');
    rg.addEventListener('input', function () { if (!C) return; C.scrubbing = true; seekTo(+rg.value); });
    rg.addEventListener('change', function () { if (!C) return; C.scrubbing = false; seekTo(+rg.value); });
    rg.addEventListener('pointerup', function () { if (C) C.scrubbing = false; });

    var radios = document.querySelectorAll('input[name="amode"]');
    for (var i = 0; i < radios.length; i++) {
      radios[i].addEventListener('change', function (e) {
        if (!C || MODES.indexOf(e.target.value) < 0) return;
        C.audioMode = e.target.value;
        renderModes();
        saveSoon();
      });
    }

    // MARK LINE: press = line start, release = line end
    var mk = $('cMark');
    mk.addEventListener('pointerdown', function (e) {
      if (e.button != null && e.button > 0) return;
      e.preventDefault();
      try { mk.setPointerCapture(e.pointerId); } catch (err) { /* */ }
      markDown();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { mk.addEventListener(ev, function () { if (C && C.mark) markUp(); }); });
    mk.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    mk.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); markDown(); }
    });
    mk.addEventListener('keyup', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); markUp(); } });
    mk.addEventListener('click', function (e) { e.preventDefault(); });
    window.addEventListener('blur', function () { if (C && C.mark) markUp(); });
  }

  CS.debug = function () {
    if (!C) return null;
    return {
      kind: C.kind, status: C.status, key: C.key, title: C.title, duration: C.duration, aspect: C.aspect,
      segStart: C.segStart, segEnd: C.segEnd, audioMode: C.audioMode, restored: C.restored,
      speakers: C.speakers.map(function (s) { return s.name; }),
      lines: C.lines.map(function (L) { return { start: L.start, end: L.end, text: L.text, spk: L.spk, src: L.src }; }),
      time: curTime(), playing: playing(), marking: !!C.mark, error: C.lastError || null,
    };
  };
  /** Test hooks: mark a line programmatically ([t0, t1] clip time) and build the scene without opening it. */
  CS._addLine = function (t0, t1, spk, text) {
    if (!ready()) return false;
    C.lines.push({ id: ++C.nextId, start: r2(t0), end: r2(t1), text: clean(text, MAX_TEXT), spk: spk | 0, src: 'mark' });
    normalize(true);
    renderLines();
    saveSoon();
    return true;
  };
  CS._scene = function () { return ready() ? buildScene() : null; };
  CS._setSeg = function (a, b) { if (!ready()) return; C.segStart = r2(a); C.segEnd = r2(b); segChanged(''); };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
