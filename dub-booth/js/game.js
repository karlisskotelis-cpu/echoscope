/* DUB BOOTH — game: screens, the take state machine, scoring, premiere, video export.
 * Boots on DOMContentLoaded. Public surface: DB.game (actions) and DB.debug (test hook).
 */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit, A = DB.audio;
  var G = (DB.game = {});

  var PRE = 2.0;    // take pre-roll (s)
  var POST = 1.0;   // take post-roll (s)
  var TAU = 0.25;   // spill tolerance (s)
  var FRAME = 0.02; // analysis frame (s)
  var INTRO = 2.6;  // premiere title card (s)
  var OUTRO = 2.6;  // premiere end card (s)

  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // touch-first device (phone/tablet): no hover, no keyboard hints
  var touchUI = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);

  var MSG = {
    denied: 'Your browser blocked the microphone. To use your voice, allow the mic for this page (click the microphone or lock icon next to the address bar), then press Try again.',
    nodevice: "We couldn't find a microphone. Plug one in (or check it's switched on), then press Try again.",
    busy: 'Your microphone seems to be busy: another app or tab may be using it. Close that, then press Try again.',
    insecure: 'Browsers only allow the microphone on secure pages: https://, http://localhost, or index.html opened straight from disk. Open the game one of those ways.',
    unsupported: "This browser can't record from a microphone here.",
    nocapture: "This browser can't capture audio from web pages (it has neither AudioWorklet nor ScriptProcessor).",
    noaudio: "This browser can't play Web Audio, so the booth can't make or record sound. Try a recent Chrome, Edge, Firefox or Safari.",
    unknown: 'Something went wrong while opening the microphone.',
  };
  var BABBLE_TIP = ' You can always play in Babble mode instead: no mic needed.';

  /* ------------------------------------------------------------------ */
  /* settings + state                                                    */
  /* ------------------------------------------------------------------ */

  /** A finite number from stored data, else the fallback (localStorage may hold anything). */
  function num(v, fallback) {
    if (v == null || v === '' || typeof v === 'boolean') return fallback;
    v = +v;
    return isFinite(v) ? v : fallback;
  }

  var settings = (function () {
    var s = U.store.get('dubbooth.settings', null);
    if (!s || typeof s !== 'object') s = {};
    return {
      mode: s.mode === 'babble' ? 'babble' : 'mic',
      syncMs: U.clamp(Math.round(num(s.syncMs, 0)), -200, 200),
      volume: U.clamp(num(s.volume, 0.8), 0, 1),
      ticks: s.ticks !== false,
      hearOriginal: s.hearOriginal === true, // clips: hear the clip's own sound during takes (headphones only)
    };
  })();
  function saveSettings() { U.store.set('dubbooth.settings', settings); }

  var S = {
    screen: 'title',
    scene: null,      // active scene def
    sess: null,       // { takes:[], attempts:[] } for the active scene
    lineIndex: 0,
    phase: 'idle',    // idle | arming | rehearse | take | analysing | listen | premiere | results
    T: null,          // transport {kind, from, to, c0, clock, line, onEnd, ended}
    rec: null,        // active recording {p, line, from, to, c0, c1, mode, attempt, off, thr, ticks, at, beeps}
    arming: null,     // pending mic request started by Record (phase 'arming')
    fx: null,         // sfx sources scheduled by a Listen
    guide: null,      // rehearsal guide handle
    plans: [],        // guide syllable plans per line (scene time)
    words: [],        // word time ranges per line
    prem: null,       // premiere runtime
    exporting: null,  // video export runtime
    lastResult: null,
    micReady: false,
    cue: null,        // clip scenes: pending seek+play before a transport starts (phase 'cueing')
  };
  var sessions = {};
  var clipScenes = {}; // clip scene objects by id (they are not in DB.scenes)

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
    var u = document.createElementNS(ns, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }

  /* ------------------------------------------------------------------ */
  /* screens                                                             */
  /* ------------------------------------------------------------------ */

  var CRUMBS = { title: '', mic: 'Mic check', reels: 'Reel shelf', booth: '', premiere: 'Premiere', clip: 'Your Clip' };
  var CS = function () { return DB.clipSetup || null; };

  function show(name) {
    var from = S.screen;
    if (from === name) return;
    if (from === 'booth') stopBooth();
    if (from === 'premiere') stopPremiere(true);
    if (from === 'mic') micCheck.active = false;
    if (from === 'clip' && CS()) CS().leave();
    if (name === 'reels' || name === 'title') leaveClip();
    S.screen = name;
    var list = document.querySelectorAll('.screen');
    for (var i = 0; i < list.length; i++) list[i].classList.toggle('is-active', list[i].getAttribute('data-screen') === name);
    $('app').setAttribute('data-screen', name);
    updateCrumb();
    hideToast();
    window.scrollTo(0, 0);
    if (name === 'reels') refreshShelf();
    if (name === 'booth') updateBooth();
    placeEmbed(); // no frame with the clip player over the wrong screen
  }
  G.show = show;
  G.screen = function () { return S.screen; };

  /** Leaving a clip (back to the shelf): its player is destroyed and blob URLs revoked. */
  function leaveClip() {
    if (S.scene && S.scene.video) {
      clipPause();
      S.T = null;
      S.cue = null;
      if (S.phase !== 'idle') S.phase = 'idle';
      S.scene = null;
    }
    if (CS()) CS().release();
  }
  function updateCrumb() {
    var c = $('crumb');
    if (S.screen === 'booth' && S.scene) {
      c.innerHTML = '';
      c.appendChild(el('b', null, S.scene.title));
      c.appendChild(el('span', null, S.scene.genre || ''));
    } else if (S.screen === 'premiere' && S.scene) {
      c.innerHTML = '';
      c.appendChild(el('b', null, 'Premiere \u00b7 ' + S.scene.title));
    } else c.textContent = CRUMBS[S.screen] || '';
  }

  /* ------------------------------------------------------------------ */
  /* toast                                                               */
  /* ------------------------------------------------------------------ */

  var toastTimer = 0;
  function toast(msg, opts) {
    opts = opts || {};
    var t = $('toast');
    t.innerHTML = '';
    t.className = 'toast' + (opts.kind ? ' toast-' + opts.kind : '');
    t.appendChild(el('span', 'toast-msg', msg));
    if (opts.action) {
      var b = el('button', 'btn btn-small btn-amber', opts.action);
      b.type = 'button';
      b.addEventListener('click', function () { hideToast(); opts.onAction(); });
      t.appendChild(b);
    }
    var x = el('button', 'icon-btn toast-x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Dismiss');
    x.appendChild(icon('close'));
    x.addEventListener('click', hideToast);
    t.appendChild(x);
    t.hidden = false;
    t.classList.remove('is-in');
    void t.offsetWidth;
    t.classList.add('is-in');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, opts.timeout || (opts.action ? 10000 : 4500));
  }
  function hideToast() { clearTimeout(toastTimer); var t = $('toast'); if (t) t.hidden = true; }

  /* ------------------------------------------------------------------ */
  /* audio unlock + mode                                                 */
  /* ------------------------------------------------------------------ */

  var primed = false;
  function ensureAudio() {
    var ok = A.init();
    if (ok && !primed) {
      primed = true;
      A.setVolume(settings.volume);
      A.useMic(settings.mode === 'mic');
      setTimeout(function () { A.prewarm(); }, 30);
    }
    return ok;
  }
  // Resume a suspended context on any gesture (autoplay policies).
  ['pointerdown', 'keydown', 'touchend'].forEach(function (ev) {
    document.addEventListener(ev, function () { if (A.ready()) A.init(); }, true);
  });

  function setMode(mode) {
    settings.mode = mode === 'babble' ? 'babble' : 'mic';
    saveSettings();
    A.useMic(settings.mode === 'mic');
    applyModeUI();
  }
  function applyModeUI() {
    var babble = settings.mode === 'babble';
    $('modeChipLabel').textContent = babble ? 'BABBLE' : 'MIC';
    $('modeChip').setAttribute('aria-label', 'Input mode: ' + (babble ? 'Babble' : 'Microphone') + '. Change in settings');
    var use = $('modeChip').querySelector('use');
    if (use) use.setAttribute('href', babble ? '#i-bubble' : '#i-mic');
    $('modeChip').classList.toggle('is-babble', babble);
    $('btnTalk').hidden = !babble;
    $('app').classList.toggle('mode-babble', babble);
    var radios = document.querySelectorAll('input[name="mode"]');
    for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === settings.mode;
    $('micAgainBtn').hidden = babble;
  }

  A.onMicLost = function () {
    if (settings.mode !== 'mic') return;
    if (S.rec) cancelTake(true);
    toast('Your microphone was disconnected. Plug it back in and run the mic check, or keep going in Babble mode.', {
      kind: 'warn', action: 'Use Babble mode', onAction: function () { setMode('babble'); },
    });
  };

  function micProblem(r) {
    var msg = (MSG[r.error] || MSG.unknown) + BABBLE_TIP;
    toast(msg, { kind: 'warn', action: 'Use Babble mode', onAction: function () { setMode('babble'); }, timeout: 14000 });
  }

  /* ------------------------------------------------------------------ */
  /* title                                                               */
  /* ------------------------------------------------------------------ */

  function enterBooth() {
    if (!ensureAudio()) {
      var f = $('fatal');
      f.textContent = MSG.noaudio;
      f.hidden = false;
      return;
    }
    if (settings.mode === 'babble') show('reels');
    else startMicCheck();
  }

  /* ------------------------------------------------------------------ */
  /* mic check                                                           */
  /* ------------------------------------------------------------------ */

  var micCheck = { active: false, step: 'allow', waiting: false, ready: false, hot: 0, peak: 0, val: 0 };

  function setMicStep(step, done) {
    micCheck.step = step;
    var order = ['allow', 'quiet', 'speak'];
    var idx = order.indexOf(step);
    var items = $('micSteps').children;
    for (var i = 0; i < items.length; i++) {
      var k = order.indexOf(items[i].getAttribute('data-step'));
      items[i].className = k < idx || (k === idx && done) ? 'is-done' : k === idx ? 'is-now' : '';
    }
  }

  function startMicCheck() {
    show('mic');
    micCheck.active = true;
    micCheck.waiting = false;
    micCheck.ready = false;
    micCheck.hot = 0;
    $('micError').hidden = true;
    $('micRetry').hidden = true;
    $('micContinue').disabled = true;
    $('micContinue').classList.remove('is-ready');
    setMicStep('allow');
    $('micStatus').textContent = 'Asking your browser for the microphone...';
    if (!ensureAudio()) { micFail({ error: 'noaudio' }); return; }
    var tok = micCheck.tok = {}; // answers meant for an earlier visit of this screen are ignored
    A.requestMic().then(function (r) {
      if (!micCheck.active || micCheck.tok !== tok) return;
      if (!r.ok) { micFail(r); return; }
      settings.mode = 'mic'; saveSettings(); applyModeUI();
      A.useMic(true);
      setMicStep('quiet');
      $('micStatus').textContent = 'Got it! Now stay quiet for a second while we measure the room...';
      return A.calibrate(1200).then(function (floor) {
        if (!micCheck.active || micCheck.tok !== tok) return;
        S.micReady = true;
        setMicStep('speak');
        var noisy = (A.rawNoiseFloor || 0) > 0.02;
        $('micStatus').textContent = noisy
          ? "It's a bit noisy in there, but that's OK. Now say something, anything!"
          : 'Now say something, anything!';
        micCheck.waiting = true;
        $('micContinue').disabled = false;
        if (A.captureKind === 'script') {
          $('micStatus').textContent += ' (Using the older audio recorder in this browser; timing may be a touch less precise.)';
        }
      });
    });
  }

  function micFail(r) {
    var e = $('micError');
    e.textContent = (MSG[r.error] || MSG.unknown) + BABBLE_TIP;
    e.hidden = false;
    $('micStatus').textContent = 'The microphone is not available.';
    $('micRetry').hidden = r.error === 'noaudio' || r.error === 'insecure' || r.error === 'nocapture' || r.error === 'unsupported';
    $('micContinue').disabled = true;
    setMicStep('allow');
    $('micSteps').children[0].className = 'is-fail';
    if (!$('micRetry').hidden) $('micRetry').focus(); else $('micBabble').focus();
  }

  function micFrame() {
    var cv = $('micMeterCv');
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    var lv = A.ready() ? A.level() : 0;
    var thr = A.threshold();
    function k(v) { return U.clamp((20 * Math.log(Math.max(v, 1e-5)) / Math.LN10 + 60) / 54); }
    micCheck.val = Math.max(k(lv), micCheck.val * 0.86);
    micCheck.peak = Math.max(micCheck.val, micCheck.peak - 0.006);
    c.clearRect(0, 0, W, H);
    var n = 32, gap = 3, sw = (W - gap * (n - 1)) / n;
    for (var i = 0; i < n; i++) {
      var on = (i + 0.5) / n <= micCheck.val;
      var hue = i < n * 0.65 ? '#ffb347' : i < n * 0.85 ? '#ff8a2a' : '#ff3b3b';
      c.fillStyle = on ? hue : 'rgba(255,255,255,0.07)';
      c.beginPath();
      if (c.roundRect) c.roundRect(i * (sw + gap), 6, sw, H - 12, 3); else c.rect(i * (sw + gap), 6, sw, H - 12);
      c.fill();
    }
    var px = U.clamp(micCheck.peak) * W;
    c.fillStyle = '#f4ecd8';
    c.fillRect(px - 1, 2, 2, H - 4);
    if (S.micReady) {
      var tx = k(thr) * W;
      c.strokeStyle = 'rgba(244,236,216,0.75)';
      c.setLineDash([3, 3]);
      c.beginPath(); c.moveTo(tx, 0); c.lineTo(tx, H); c.stroke();
      c.setLineDash([]);
    }
    if (micCheck.waiting && !micCheck.ready) {
      if (lv > thr * 1.4) micCheck.hot++; else micCheck.hot = Math.max(0, micCheck.hot - 1);
      if (micCheck.hot >= 5) {
        micCheck.ready = true;
        setMicStep('speak', true);
        $('micStatus').textContent = 'Mic ready! Sounding good.';
        var b = $('micContinue');
        b.classList.add('is-ready');
        b.focus();
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* reel shelf                                                          */
  /* ------------------------------------------------------------------ */

  var hoverReel = null;
  var thumbErr = {};

  function fitCanvas(cv, fw, fh) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var w = fw || Math.max(2, Math.round(cv.clientWidth * dpr));
    var h = fh || Math.max(2, Math.round((cv.clientWidth * dpr * 9) / 16));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return cv.getContext('2d');
  }

  function sceneState(sc, t, mode, mouthFn) {
    var mouth = {}, talking = {};
    var ids = Object.keys(sc.cast);
    for (var i = 0; i < ids.length; i++) { mouth[ids[i]] = 0; talking[ids[i]] = false; }
    var li = DB.lineAt(sc, t);
    if (li >= 0) talking[sc.lines[li].who] = true;
    if (mouthFn) mouthFn(mouth, li);
    return { mouth: mouth, talking: talking, lineIndex: li, mode: mode };
  }

  var sceneErrors = {};
  function drawScene(c2d, cw, ch, sc, t, st) {
    c2d.setTransform(1, 0, 0, 1, 0, 0);
    c2d.globalAlpha = 1;
    c2d.globalCompositeOperation = 'source-over';
    if (isEmbedScene(sc)) c2d.clearRect(0, 0, cw, ch); // the embedded player shows through from underneath
    else {
      c2d.fillStyle = '#0b0a10';
      c2d.fillRect(0, 0, cw, ch);
    }
    c2d.setTransform(cw / DB.W, 0, 0, ch / DB.H, 0, 0);
    c2d.save();
    try {
      sc.draw(c2d, t, st);
    } catch (e) {
      if (!sceneErrors[sc.id]) {
        sceneErrors[sc.id] = true;
        console.warn('[DUB BOOTH] scene "' + sc.id + '" draw error: ' + (e && e.message));
      }
    }
    c2d.restore();
    c2d.setTransform(cw / DB.W, 0, 0, ch / DB.H, 0, 0);
    c2d.globalAlpha = 1;
    c2d.globalCompositeOperation = 'source-over';
  }

  function thumbTime(sc) {
    var L = sc.lines[0];
    return L ? Math.min(sc.duration, L.start + 0.5) : sc.duration * 0.3;
  }

  function drawThumb(cv, sc, t, live) {
    var c = fitCanvas(cv);
    var plans = live ? planFor(sc) : null;
    var st = sceneState(sc, t, 'preview', function (mouth, li) {
      if (li < 0) return;
      var L = sc.lines[li];
      mouth[L.who] = plans ? A.planMouth(plans[li], t) : K.mouthFlap(t, L.start, L.end, li + 1);
    });
    drawScene(c, cv.width, cv.height, sc, t, st);
  }

  var planCache = {};
  function planFor(sc) {
    var key = sc.id + (sc.video ? '|' + clipSig(sc) + '|' + sc.lines.map(function (L) { return L.text; }).join('|') : '');
    if (!planCache[key]) {
      planCache[key] = sc.lines.map(function (L, i) { return A.guidePlan(L.text, L.start, L.end, U.hash(sc.id + ':plan:' + i)); });
    }
    return planCache[key];
  }
  /** Timing signature of a clip scene: takes recorded for one timing don't carry over to another. */
  function clipSig(sc) {
    return sc.video.offset.toFixed(2) + ':' + sc.lines.map(function (L) { return L.who + '@' + L.start.toFixed(2) + '-' + L.end.toFixed(2); }).join(',');
  }
  /** A scene by id: a registered reel, or a clip scene opened this session. */
  function sceneById(id) { return DB.getScene(id) || clipScenes[id] || null; }

  function bestFor(id) {
    var b = U.store.get('dubbooth.best.' + id, null);
    // ignore anything malformed, so a corrupt record can't block new bests or show "undefined"
    return b && typeof b === 'object' && /^[SABCD]$/.test(b.grade) && typeof b.score === 'number' && isFinite(b.score) ? b : null;
  }

  function buildShelf() {
    var shelf = $('shelf');
    shelf.innerHTML = '';
    $('shelfEmpty').hidden = DB.scenes.length > 0;
    DB.scenes.forEach(function (sc) {
      var item = el('div', 'reel-item');
      item.setAttribute('role', 'listitem');
      var b = el('button', 'reel');
      b.type = 'button';
      b.setAttribute('data-id', sc.id);
      var pal = sc.palette || [];
      b.style.setProperty('--c1', pal[0] || '#5e2b50');
      b.style.setProperty('--c2', pal[1] || '#ff9f1c');
      b.style.setProperty('--c3', pal[2] || '#f4ecd8');
      var shell = el('span', 'reel-shell');
      var win = el('span', 'reel-window');
      var cv = el('canvas', 'reel-cv');
      cv.setAttribute('aria-hidden', 'true');
      win.appendChild(cv);
      win.appendChild(el('span', 'reel-genre', sc.genre || 'Scene'));
      shell.appendChild(win);
      var label = el('span', 'reel-label');
      label.appendChild(el('span', 'reel-title', sc.title || sc.id));
      label.appendChild(el('span', 'reel-blurb', sc.blurb || ''));
      var meta = el('span', 'reel-meta');
      var pips = el('span', 'pips');
      pips.setAttribute('aria-label', 'Difficulty ' + sc.difficulty + ' of 3');
      for (var d = 1; d <= 3; d++) pips.appendChild(el('i', d <= sc.difficulty ? 'on' : ''));
      meta.appendChild(pips);
      meta.appendChild(el('span', null, sc.lines.length + (sc.lines.length === 1 ? ' line' : ' lines') + ' · ' + U.fmtTime(sc.duration)));
      label.appendChild(meta);
      var prog = el('span', 'reel-prog');
      label.appendChild(prog);
      shell.appendChild(label);
      var best = el('span', 'reel-best');
      shell.appendChild(best);
      b.appendChild(shell);
      b._sc = sc; b._cv = cv; b._best = best; b._prog = prog;
      b.addEventListener('click', function () { openScene(sc.id); });
      function enter() { if (!reduced) hoverReel = { b: b, t0: performance.now() }; }
      function leave() { if (hoverReel && hoverReel.b === b) { hoverReel = null; drawThumb(cv, sc, thumbTime(sc), false); } }
      b.addEventListener('pointerenter', enter);
      b.addEventListener('pointerleave', leave);
      b.addEventListener('focus', enter);
      b.addEventListener('blur', leave);
      item.appendChild(b);
      shelf.appendChild(item);
    });
    if (DB.clipSetup) shelf.appendChild(yourClipCard());
    buildFamous();
  }

  /** "+ Your Clip": a film can with a plus. Opens the clip setup screen. */
  function yourClipCard() {
    var item = el('div', 'reel-item');
    item.setAttribute('role', 'listitem');
    var b = el('button', 'reel-card yc-card');
    b.type = 'button';
    b.id = 'yourClipCard';
    var shell = el('span', 'reel-shell');
    var win = el('span', 'reel-window yc-window');
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), u = document.createElementNS(ns, 'use');
    svg.setAttribute('class', 'yc-can');
    svg.setAttribute('viewBox', '0 0 160 120');
    svg.setAttribute('aria-hidden', 'true');
    u.setAttribute('href', '#i-filmcan');
    svg.appendChild(u);
    win.appendChild(svg);
    win.appendChild(el('span', 'reel-genre', 'Real clips'));
    shell.appendChild(win);
    var label = el('span', 'reel-label');
    label.appendChild(el('span', 'reel-title', '+ Your Clip'));
    label.appendChild(el('span', 'reel-blurb', 'Dub a scene from any video: a file on your device, or a YouTube or TikTok link.'));
    label.appendChild(el('span', 'reel-meta', touchUI ? 'Video files stay on your device' : 'Or drop a video file on the shelf'));
    shell.appendChild(label);
    b.appendChild(shell);
    b.addEventListener('click', function () { A.click(); DB.clipSetup.open(); });
    item.appendChild(b);
    return item;
  }

  var ONLINE = /^https?:$/.test(location.protocol);
  /**
   * Famous scene thumbnails (i.ytimg.com) are requested only once the Famous scenes section is on screen (or a
   * card is focused / hovered, or the player jumps there), and only when the game runs from a server.
   */
  var thumbs = { on: false, io: null };
  function loadThumbs() {
    if (!ONLINE) return;
    thumbs.on = true;
    if (thumbs.io) { try { thumbs.io.disconnect(); } catch (e) { /* */ } thumbs.io = null; }
    var imgs = document.querySelectorAll('.fs-thumb[data-src]');
    for (var i = 0; i < imgs.length; i++) { imgs[i].src = imgs[i].getAttribute('data-src'); imgs[i].removeAttribute('data-src'); }
  }
  function watchThumbs(sec) {
    if (!ONLINE || thumbs.on || thumbs.io) return;
    if (typeof window.IntersectionObserver === 'function') {
      thumbs.io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) if (entries[i].isIntersecting && entries[i].intersectionRatio > 0) { loadThumbs(); return; }
      }, { rootMargin: '0px', threshold: [0.001, 0.01] });
      thumbs.io.observe(sec);
    } else {
      var check = function () {
        if (thumbs.on) { window.removeEventListener('scroll', check); return; }
        var r = sec.getBoundingClientRect();
        if (S.screen === 'reels' && sec.offsetParent && r.top < (window.innerHeight || 0) && r.bottom > 0) { window.removeEventListener('scroll', check); loadThumbs(); }
      };
      window.addEventListener('scroll', check, { passive: true });
    }
  }
  /** Famous scenes: official YouTube clips (DB.FEATURED). */
  function buildFamous() {
    var box = $('famousShelf'), sec = $('famous');
    if (!box || !sec) return;
    box.textContent = '';
    var list = (DB.FEATURED || []).filter(function (f) { return f && typeof f.id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(f.id); });
    sec.hidden = !list.length || !DB.clipSetup || !DB.clip;
    $('famousLocal').hidden = ONLINE;
    if ($('shelfJump')) $('shelfJump').hidden = !DB.clipSetup || !DB.clip;
    if ($('jumpFamous')) $('jumpFamous').hidden = sec.hidden;
    watchThumbs(sec);
    list.forEach(function (f) {
      var item = el('div', 'reel-item');
      item.setAttribute('role', 'listitem');
      var b = el('button', 'reel-card fs-card');
      b.type = 'button';
      b.setAttribute('data-yt', f.id);
      var shell = el('span', 'reel-shell');
      var win = el('span', 'reel-window fs-window');
      var fb = el('span', 'fs-fallback');
      fb.appendChild(el('b', null, f.source || f.title));
      fb.appendChild(el('span', null, 'via YouTube'));
      win.appendChild(fb);
      if (ONLINE && !thumbErr[f.id]) {
        var img = el('img', 'fs-thumb');
        img.alt = '';
        img.decoding = 'async';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('load', function () { win.classList.add('has-thumb'); });
        img.addEventListener('error', function () { thumbErr[f.id] = true; img.remove(); });
        var src = 'https://i.ytimg.com/vi/' + f.id + '/mqdefault.jpg';
        if (thumbs.on) img.src = src; else img.setAttribute('data-src', src);
        win.appendChild(img);
      }
      win.appendChild(el('span', 'reel-genre', f.kind === 'tv' ? 'TV' : f.kind === 'cartoon' ? 'Cartoon' : 'Movie'));
      if (f.vertical) win.appendChild(el('span', 'fs-vert', '9:16'));
      shell.appendChild(win);
      var label = el('span', 'reel-label');
      label.appendChild(el('span', 'reel-title', f.title));
      label.appendChild(el('span', 'reel-blurb', f.source || ''));
      var meta = el('span', 'reel-meta fs-meta');
      meta.appendChild(el('span', 'fs-chan', f.channel || ''));
      meta.appendChild(el('span', 'fs-via', 'via YouTube'));
      label.appendChild(meta);
      var badge = el('span', 'fs-badge');
      label.appendChild(badge);
      shell.appendChild(label);
      var best = el('span', 'reel-best');
      shell.appendChild(best);
      b.appendChild(shell);
      b._f = f; b._badge = badge; b._best = best;
      b.addEventListener('click', function () { A.click(); DB.clipSetup.openFeatured(f); });
      b.addEventListener('focus', loadThumbs);
      b.addEventListener('pointerenter', loadThumbs);
      item.appendChild(b);
      box.appendChild(item);
    });
  }

  function refreshFamous() {
    var cards = document.querySelectorAll('.fs-card');
    for (var i = 0; i < cards.length; i++) {
      var b = cards[i], f = b._f;
      if (!f) continue;
      var ready = DB.clipSetup.hasSaved('yt:' + f.id);
      b._badge.textContent = '';
      b.classList.toggle('is-locked', !ONLINE);
      if (!ONLINE) {
        // opened from the folder: YouTube's player can't run here, so no card can be dubbed yet
        b._badge.className = 'fs-badge is-locked';
        var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), u = document.createElementNS(ns, 'use');
        svg.setAttribute('class', 'i');
        svg.setAttribute('aria-hidden', 'true');
        u.setAttribute('href', '#i-lock');
        svg.appendChild(u);
        b._badge.appendChild(svg);
        b._badge.appendChild(document.createTextNode('Needs local server'));
      } else {
        b._badge.className = 'fs-badge ' + (ready ? 'is-ready' : 'is-todo');
        b._badge.textContent = ready ? 'Ready' : 'Mark lines first (1 min)';
      }
      var best = bestFor('clip:yt:' + f.id);
      b._best.hidden = !best;
      b._best.className = 'reel-best' + (best ? ' g-' + best.grade : '');
      b._best.textContent = best ? best.grade : '';
      b._best.title = best ? 'Best: ' + best.grade + ' (' + best.score + ')' : '';
      b.setAttribute('aria-label', f.title + ', ' + (f.source || '') + ', via YouTube. ' +
        (!ONLINE ? 'Needs the local server' : ready ? 'Lines ready' : 'Mark its lines first') + (best ? '. Best grade ' + best.grade : ''));
    }
  }

  /** Jump to the Famous scenes section of the shelf. */
  G.showFamous = function () {
    show('reels');
    loadThumbs();
    requestAnimationFrame(function () {
      var sec = $('famous'), first = document.querySelector('.fs-card');
      if (sec && !sec.hidden) sec.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
      if (first) first.focus({ preventScroll: true });
    });
  };

  function refreshShelf() {
    var cards = document.querySelectorAll('.reel');
    if (cards.length !== DB.scenes.length || (DB.clipSetup && !$('yourClipCard'))) { buildShelf(); cards = document.querySelectorAll('.reel'); }
    if (DB.clipSetup) refreshFamous();
    requestAnimationFrame(function () {
      for (var i = 0; i < cards.length; i++) {
        var b = cards[i], sc = b._sc;
        var best = bestFor(sc.id);
        b._best.className = 'reel-best ' + (best ? 'g-' + best.grade : 'is-new');
        b._best.textContent = best ? best.grade : 'NEW';
        b._best.title = best ? 'Best: ' + best.grade + ' (' + best.score + ')' : 'Not dubbed yet';
        var ss = sessions[sc.id], done = ss ? ss.takes.filter(Boolean).length : 0;
        b._prog.textContent = done ? done + '/' + sc.lines.length + ' lines in the can' : best ? 'Best score ' + best.score : '';
        drawThumb(b._cv, sc, thumbTime(sc), false);
      }
      if (S.screen === 'reels' && !document.activeElement.closest('.shelf')) {
        var first = document.querySelector('.reel');
        if (first) first.focus({ preventScroll: true });
      }
    });
  }

  function reelsFrame(now) {
    if (!hoverReel) return;
    var b = hoverReel.b, sc = b._sc;
    var t = (thumbTime(sc) + (now - hoverReel.t0) / 1000) % sc.duration;
    drawThumb(b._cv, sc, t, true);
  }

  /* ------------------------------------------------------------------ */
  /* booth: setup                                                        */
  /* ------------------------------------------------------------------ */

  function speakerName(sc, L) {
    var c = sc.cast[L.who];
    return c ? c.name : L.who;
  }
  function speakerColor(sc, L) {
    var c = sc.cast[L.who];
    return (c && c.color) || '#ffb347';
  }

  function wordRanges(L, plan) {
    var words = String(L.text || '').split(/\s+/).filter(Boolean);
    var r = words.map(function (w) { return { w: w, a: Infinity, b: -Infinity }; });
    plan.forEach(function (s) {
      var x = r[s.w];
      if (!x) return;
      x.a = Math.min(x.a, s.t);
      x.b = Math.max(x.b, s.t + s.dur);
    });
    r.forEach(function (x) { if (!isFinite(x.a)) { x.a = L.start; x.b = L.end; } });
    return r;
  }

  function openScene(id) {
    var sc = typeof id === 'object' && id ? id : DB.getScene(id);
    if (!sc) { toast("That reel couldn't be found."); return; }
    if (sc.video) { openClipScene(sc); return; }
    if (S.scene && S.scene.video && S.scene !== sc) leaveClip();
    ensureAudio();
    // nothing from a previous reel (a take, a Listen, a pending mic request) may outlive the switch
    if (S.screen === 'booth') stopBooth();
    else {
      if (S.rec) cancelTake(true);
      S.arming = null;
      stopFx();
    }
    S.scene = sc;
    S.sess = sessions[sc.id] || (sessions[sc.id] = { takes: sc.lines.map(function () { return null; }), attempts: sc.lines.map(function () { return 0; }) });
    S.plans = planFor(sc);
    S.words = sc.lines.map(function (L, i) { return wordRanges(L, S.plans[i]); });
    var miss = firstMissing();
    S.lineIndex = miss >= 0 ? miss : 0;
    S.phase = 'idle';
    S.T = null;
    buildLineList();
    playRow = -1;
    hideStamp();
    subCache.key = '';
    show('booth');
    updateCrumb();
    updateBooth();
    lockSubtitleHeight();
    $('monitor').focus({ preventScroll: true });
  }
  G.openScene = openScene;

  /**
   * Open a clip scene (built by js/clip/setup.js; not registered in DB.scenes). Takes from an earlier visit
   * of the same clip are kept if its timing hasn't changed.
   */
  function openClipScene(sc) {
    if (!sc || !sc.video || !sc.video.provider || !Array.isArray(sc.lines)) return;
    ensureAudio();
    if (S.screen === 'booth') stopBooth();
    else {
      if (S.rec) cancelTake(true);
      S.arming = null;
      stopFx();
    }
    S.cue = null;
    var sig = clipSig(sc), old = sessions[sc.id];
    if (old && old.sig !== sig) delete sessions[sc.id];
    sessions[sc.id] = sessions[sc.id] || { sig: sig, takes: sc.lines.map(function () { return null; }), attempts: sc.lines.map(function () { return 0; }) };
    sc.cast = sc.cast || {};
    sc.sfx = [];
    sc.music = null;
    clipScenes[sc.id] = sc;
    S.lastResult = null;
    S.scene = sc;
    S.sess = sessions[sc.id];
    S.plans = planFor(sc);
    S.words = sc.lines.map(function (L, i) { return wordRanges(L, S.plans[i]); });
    var miss = firstMissing();
    S.lineIndex = miss >= 0 ? miss : 0;
    S.phase = 'idle';
    S.T = null;
    buildLineList();
    playRow = -1;
    hideStamp();
    subCache.key = '';
    show('booth');
    updateCrumb();
    updateBooth();
    lockSubtitleHeight();
    clipStill();
    $('monitor').focus({ preventScroll: true });
  }
  G.openClipScene = openClipScene;

  function firstMissing() {
    if (!S.scene) return -1;
    for (var i = 0; i < S.scene.lines.length; i++) if (!S.sess.takes[i]) return i;
    return -1;
  }
  function allDone() { return !!S.scene && firstMissing() < 0; }

  function buildLineList() {
    var sc = S.scene, ol = $('lineList');
    ol.innerHTML = '';
    $('scriptTitle').textContent = sc.title;
    sc.lines.forEach(function (L, i) {
      var li = el('li', 'line');
      var b = el('button', 'line-btn');
      b.type = 'button';
      b.appendChild(el('span', 'ln-no', (i < 9 ? '0' : '') + (i + 1)));
      var body = el('span', 'ln-body');
      var who = el('span', 'ln-who', speakerName(sc, L).toUpperCase());
      who.style.color = K.shade(speakerColor(sc, L), -0.42);
      body.appendChild(who);
      body.appendChild(el('span', 'ln-text' + (L.blank ? ' is-blank' : ''), L.text));
      b.appendChild(body);
      var chip = el('span', 'chip-score', '');
      b.appendChild(chip);
      b.addEventListener('click', function (e) {
        selectLine(i);
        if (e.detail > 0) $('monitor').focus({ preventScroll: true });
        if (S.lineIndex === i) revealStage();
      });
      li.appendChild(b);
      li._chip = chip; li._btn = b;
      ol.appendChild(li);
    });
    if (!sc.lines.length) ol.appendChild(el('li', 'line-empty', 'This reel has no lines. Just watch the premiere!'));
  }

  function selectLine(i) {
    if (!S.scene || i < 0 || i >= S.scene.lines.length) return;
    if (S.phase === 'rehearse' || S.phase === 'listen' || S.phase === 'cueing') stopBooth();
    if (S.phase !== 'idle') return;
    S.lineIndex = i;
    hideStamp();
    updateBooth();
    revealLine(i);
    clipStill();
  }
  G.selectLine = selectLine;

  /** Keep line i visible inside the script list when the list scrolls by itself (side-by-side layout).
   *  Never scrolls the page: on stacked (phone) layouts that would push the monitor off screen. */
  function revealLine(i) {
    var ol = $('lineList'), li = ol.children[i];
    if (!li || ol.scrollHeight <= ol.clientHeight + 1) return;
    var y = li.offsetTop - ol.offsetTop, h = li.offsetHeight;
    if (y < ol.scrollTop) ol.scrollTop = y;
    else if (y + h > ol.scrollTop + ol.clientHeight) ol.scrollTop = y + h - ol.clientHeight;
  }

  /** Stacked layouts: bring the monitor back into view (e.g. after picking a line further down). */
  function revealStage() {
    var m = $('monitor'), r = m.getBoundingClientRect();
    var hdr = $('topbar').getBoundingClientRect().bottom, vh = window.innerHeight;
    var d = r.top < hdr - 1 || r.top > vh * 0.6 ? r.top - hdr - 8 : 0; // scroll delta that puts the monitor top in view
    if (settings.mode === 'babble') {
      // in Babble mode the TALK button must stay reachable: if the monitor and TALK can't both fit,
      // TALK wins (scroll just far enough that its bottom is on screen)
      var tb = $('btnTalk').getBoundingClientRect();
      if (tb.height && tb.bottom - d > vh - 6) d = tb.bottom - vh + 10;
    }
    if (Math.abs(d) > 1) window.scrollTo({ top: Math.max(0, window.scrollY + d), behavior: reduced ? 'auto' : 'smooth' });
  }

  var STAMPS = [[90, 'PERFECT SYNC', 's-perfect'], [75, 'GREAT TAKE', 's-great'], [55, 'GOOD', 's-good'], [35, 'A BIT OFF', 's-off'], [-1, 'OUT OF SYNC', 's-bad']];
  function stampFor(score, dead) {
    if (dead) return { text: 'DEAD AIR', cls: 's-dead' };
    for (var i = 0; i < STAMPS.length; i++) if (score >= STAMPS[i][0]) return { text: STAMPS[i][1], cls: STAMPS[i][2] };
    return { text: 'OUT OF SYNC', cls: 's-bad' };
  }
  function gradeFor(mean) {
    return mean >= 90 ? 'S' : mean >= 78 ? 'A' : mean >= 62 ? 'B' : mean >= 45 ? 'C' : 'D';
  }

  function setBtn(id, label, iconName, kbd, opts) {
    var b = $(id);
    opts = opts || {};
    var lbl = b.querySelector('.lbl');
    if (lbl && lbl.textContent !== label) lbl.textContent = label;
    var use = b.querySelector('use');
    if (use && iconName && use.getAttribute('href') !== '#i-' + iconName) use.setAttribute('href', '#i-' + iconName);
    var k = b.querySelector('kbd');
    if (k) { k.textContent = kbd || ''; k.hidden = !kbd; }
    b.disabled = !!opts.disabled;
    b.classList.toggle('is-active', !!opts.active);
    b.classList.toggle('is-hint', !!opts.hint);
  }

  /** Sync every booth control, chip and label with the state. */
  function updateBooth() {
    var sc = S.scene;
    if (!sc) return;
    var n = sc.lines.length, i = S.lineIndex, take = S.sess.takes[i], ph = S.phase;
    var idle = ph === 'idle', cueing = ph === 'cueing', cueKind = cueing && S.cue ? S.cue.kind : '';
    var busy = ph === 'take' || ph === 'analysing' || ph === 'arming' || cueKind === 'take';
    $('app').classList.toggle('is-recording', ph === 'take');

    if (ph === 'rehearse' || cueKind === 'rehearse') setBtn('btnRehearse', 'Stop', 'stop', 'Esc', { active: true });
    else setBtn('btnRehearse', 'Rehearse', 'play', 'P', { disabled: !idle });

    // a silent (or badly off) take is a cue to retake it, not to move on
    var dead = !!(take && take.dead), weak = !!(take && (take.dead || take.score < 35));
    if (busy) setBtn('btnRecord', 'Cancel', 'stop', 'Esc', { active: true });
    else setBtn('btnRecord', take ? 'Retake' : 'Record', take ? 'retake' : 'rec', !take || dead ? 'Enter' : 'R', { disabled: !idle || !n, hint: idle && (!take || weak) });

    if (ph === 'listen' || cueKind === 'listen') setBtn('btnListen', 'Stop', 'stop', 'Esc', { active: true });
    else setBtn('btnListen', 'Listen', 'listen', 'L', { disabled: !idle || !take });

    var hasNext = i < n - 1, done = allDone();
    // on the last line with every take in, this button is the premiere (the gold one may be below the fold on a phone)
    if (!hasNext && done && n) setBtn('btnNext', 'Premiere', 'star', dead ? '' : 'Enter', { disabled: !idle, hint: idle && !weak });
    else setBtn('btnNext', 'Next line', 'next', take && hasNext && !dead ? 'Enter' : '', { disabled: !idle || !hasNext, hint: idle && !!take && hasNext && !weak });

    var pb = $('btnPremiere');
    pb.disabled = !(idle && done);
    pb.classList.toggle('is-ready', idle && done);
    $('btnBackReels').disabled = ph === 'take' || ph === 'analysing';
    var eb = $('btnEditLines');
    eb.hidden = !sc.video;
    eb.disabled = ph === 'take' || ph === 'analysing';

    var count = 0, silent = 0;
    S.sess.takes.forEach(function (tk) { if (tk) { count++; if (tk.dead) silent++; } });
    var left = n - count;
    pb.title = done ? '' : 'Record every line to unlock the premiere';
    $('premiereSub').textContent = done || !n ? '' : left === 1 ? '1 more line to go' : left + ' more lines to go';
    var foot = '';
    if (n && done) foot = silent ? 'All ' + n + ' lines taken, ' + silent + ' silent. Retake ' + (silent === 1 ? 'it' : 'them') + ', or premiere anyway!' : 'All ' + n + ' lines in the can. Time for the premiere!';
    else if (n) foot = count + ' / ' + n + ' lines recorded' + (silent ? ' (' + silent + ' silent)' : '');
    $('scriptFoot').textContent = foot;

    var rows = $('lineList').children;
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      if (!row._chip) continue;
      var tk = S.sess.takes[r];
      row.classList.toggle('is-current', r === i);
      row.classList.toggle('has-take', !!tk);
      row._btn.disabled = !idle && !(ph === 'rehearse' || ph === 'listen' || (cueing && !busy));
      row._btn.setAttribute('aria-current', r === i ? 'true' : 'false');
      if (tk) {
        var st = stampFor(tk.score, tk.dead);
        row._chip.className = 'chip-score ' + st.cls;
        row._chip.textContent = tk.dead ? '0' : String(tk.score);
        row._chip.title = st.text;
        row._btn.setAttribute('aria-label', 'Line ' + (r + 1) + ': ' + sc.lines[r].text + '. Score ' + tk.score + ', ' + st.text);
      } else {
        row._chip.className = 'chip-score';
        row._chip.textContent = '';
        row._chip.title = 'Not recorded yet';
        row._btn.setAttribute('aria-label', 'Line ' + (r + 1) + ': ' + sc.lines[r].text + '. Not recorded yet');
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* booth: transport actions                                            */
  /* ------------------------------------------------------------------ */

  function transportTime() {
    var T = S.T;
    if (!T) return 0;
    var t = T.from + (A.clock(T.clock) - T.c0);
    if (T.mono) { // clips played by an embedded player: the scene clock never runs backwards
      if (T.last != null && t < T.last && T.last - t < 1.5) t = T.last;
      T.last = t;
    }
    return t;
  }

  /** Stop rehearse/listen/take (or a pending mic request) in the booth and go idle.
   *  keepFx: a Listen that ran to its end lets its last sfx ring out (cut when anything new starts). */
  function stopBooth(keepFx) {
    if (S.guide) { S.guide.stop(); S.guide = null; }
    if (S.rec) cancelTake(true);
    S.arming = null; // a late mic answer is ignored
    S.cue = null;    // a clip still cueing up is dropped
    if (A.ready()) { A.stopMusic(); A.stopTakes(); }
    if (keepFx !== true) stopFx();
    if (A.talking) talkUp();
    var wasClip = !!(S.T && S.T.clip);
    S.T = null;
    if (S.phase !== 'premiere') S.phase = 'idle';
    setCountdown('');
    updateBooth();
    if (S.scene && S.scene.video && S.screen === 'booth') { if (wasClip || S.phase === 'idle') clipStill(); }
  }

  /* ------------------------------------------------------------------ */
  /* clip scenes: the clip player follows the transport                   */
  /* ------------------------------------------------------------------ */

  function clipV() { return S.scene && S.scene.video && S.scene.video.provider ? S.scene.video : null; }
  function isEmbedScene(sc) { return !!(sc && sc.video && sc.video.provider && sc.video.provider.kind !== 'file'); }

  function clipPause() {
    var v = clipV();
    if (!v) return;
    try { v.provider.pause(); } catch (e) { /* */ }
    try { v.provider.setRate(1); } catch (e) { /* */ }
  }
  /** Nothing (a cue, a booth transport or a premiere) owns the clip player right now. */
  function clipUnowned() { return !S.cue && !(S.T && S.T.clip) && !(S.prem && S.prem.clip); }

  /** Idle booth: show the clip's frame at the selected line (paused). */
  function clipStill() {
    var v = clipV();
    if (!v || S.phase !== 'idle' || S.screen !== 'booth') return;
    var L = S.scene.lines[S.lineIndex];
    var t = L ? Math.min(S.scene.duration, L.start + 0.12) : 0;
    clipPause();
    try { Promise.resolve(v.provider.seek(v.offset + t)).catch(function () {}); } catch (e) { /* */ }
  }

  function timeout(p, ms, msg) {
    return new Promise(function (res, rej) {
      var tm = setTimeout(function () { var e = new Error(msg); e.code = 'timeout'; rej(e); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(tm); res(v); }, function (e) { clearTimeout(tm); rej(e); });
    });
  }

  /**
   * Seek the clip to scene time fromT, start it, and once it is really playing call then(sceneTimeNow).
   * Phase 'cueing' meanwhile (Esc / Stop cancels). kind: 'rehearse' | 'take' | 'listen'.
   */
  function clipCue(kind, fromT, level, then) {
    var v = clipV(), sc = S.scene;
    var tok = S.cue = { kind: kind, sc: sc };
    S.phase = 'cueing';
    hideStamp();
    updateBooth();
    var p = v.provider;
    clipPause();
    clipLevel(level, true);
    var start = Math.max(0, fromT);
    timeout(p.seek(v.offset + start), 5000, 'The clip took too long to get ready. Try again.')
      .catch(function (e) { if (e && e.code === 'timeout') throw e; })
      .then(function () {
        if (S.cue !== tok) throw null;
        return timeout(p.play(), 9000, 'The clip is taking too long to start. Check your connection, then try again.');
      })
      .then(function () {
        // cancelled meanwhile (cancelling already paused it): never pause a newer playback that owns the player
        if (S.cue !== tok) { if (S.scene === sc && clipUnowned()) clipPause(); return; }
        S.cue = null;
        var tv = +p.time() - v.offset;
        then(isFinite(tv) ? Math.max(0, tv) : start);
      })
      .catch(function (e) {
        if (S.cue !== tok) return; // cancelled meanwhile (an embed's play() then rejects with 'cancelled')
        S.cue = null;
        clipPause();
        if (S.phase === 'cueing') S.phase = 'idle';
        updateBooth();
        clipStill();
        toast((e && e.message) || "The clip didn't start playing. Press the button again.", { kind: 'warn' });
      });
  }

  function cancelCue(silent) {
    if (!S.cue) return;
    S.cue = null;
    if (S.phase === 'cueing') S.phase = 'idle';
    clipPause();
    updateBooth();
    clipStill();
    if (!silent) toast('Stopped.');
  }

  /** Set the clip's own sound (0..1). Embeds with a volume get the master volume applied too. */
  var clipLvl = { v: -1 };
  function clipLevel(level, force) {
    var v = clipV();
    if (!v) return;
    level = U.clamp(level);
    var p = v.provider;
    var out = p.kind !== 'file' && p.audioControl !== 'mute' ? level * settings.volume : level;
    // tiny steps inside a ramp are skipped, but the ends (silent, full) are always reached exactly: a ramp's last
    // frame can land 0.003 short of them, and the next step would be skipped as too small
    if (!force && clipLvl.p === p && (out === clipLvl.v || (Math.abs(out - clipLvl.v) < 0.004 && level > 0 && level < 1))) return;
    clipLvl.v = out;
    clipLvl.p = p;
    clipLvl.level = level;
    try { p.setAudio(out); } catch (e) { /* */ }
  }
  /** Full-volume level for a clip player: embeds that take a volume follow the master volume (files go through the mix). */
  G.clipFull = function (p) {
    return p && p.kind !== 'file' && p.audioControl !== 'mute' ? U.clamp(settings.volume) : 1;
  };

  /** Original-audio level at scene time t for Listen / Premiere, by the clip's audio mode. */
  function modeLevel(sc, t) {
    var v = sc.video, mode = v.audioMode;
    if (mode === 'low' && v.provider.audioControl === 'mute') mode = 'duck';
    if (mode === 'full') return 1;
    if (mode === 'off') return 0;
    if (mode === 'low') return 0.15;
    // duck: silent inside [start - 0.15, end + 0.15] of every line, 80 ms ramps
    var g = 1, R = 0.08, P = 0.15;
    for (var i = 0; i < sc.lines.length; i++) {
      var a = sc.lines[i].start - P, b = sc.lines[i].end + P;
      if (t >= a && t <= b) return 0;
      if (t < a && t > a - R) g = Math.min(g, (a - t) / R);
      else if (t > b && t < b + R) g = Math.min(g, (t - b) / R);
    }
    return g;
  }

  /** Embeds are paused this long before the video's own end (see clipSync). */
  var EMBED_END_GUARD = 0.25;

  /** Level for the current transport kind at scene time t. */
  function clipLevelFor(kind, sc, t) {
    if (t >= sc.duration) return 0; // never the original sound past the segment (it may hold the next line)
    if (kind === 'rehearse') return 1;
    if (kind === 'take') return settings.hearOriginal ? 0.6 : 0;
    if (kind === 'listen' || kind === 'premiere') return modeLevel(sc, t);
    return 0;
  }

  /**
   * Each frame while a clip transport runs. Files follow the audio clock (playbackRate nudges, a hard seek
   * if far off); embeds lead (the audio clock is re-anchored gently towards the player, never backwards).
   */
  function clipSync(T) {
    var v = clipV();
    if (!v || !T || !T.clip || T.clipLive !== true) return;
    var p = v.provider, ta = T.from + (A.clock(T.clock) - T.c0);
    if (ta < T.from - 0.001) return; // a take's recording hasn't started yet
    var end = T.clipEnd != null ? T.clipEnd : Infinity;
    // an embed is stopped a little before the video's own end: one that reaches it goes to ENDED and
    // YouTube shows its end screen (suggested videos) in the monitor / cinema
    if (v.embed && v.clipDuration > 0) end = Math.min(end, v.clipDuration - v.offset - EMBED_END_GUARD);
    if (ta >= end) {
      if (!T.clipStopped) { T.clipStopped = true; clipPause(); }
      return;
    }
    if (v.clipDuration && v.offset + ta >= v.clipDuration - 0.08) return; // the clip itself has ended
    var tv = +p.time() - v.offset;
    if (!isFinite(tv)) return;
    var drift = tv - ta;
    T.drift = drift;
    if (p.kind === 'file') {
      var now = performance.now();
      if (Math.abs(drift) > 0.4) {
        if (!T.lastSeek || now - T.lastSeek > 1500) {
          T.lastSeek = now;
          try { p.setRate(1); p.seek(v.offset + ta + 0.06); } catch (e) { /* */ }
        }
      } else if (Math.abs(drift) > 0.12) {
        try { p.setRate(U.clamp(1 - drift * 0.3, 0.97, 1.03)); } catch (e) { /* */ }
        T.nudging = true;
      } else if (T.nudging && Math.abs(drift) < 0.03) {
        try { p.setRate(1); } catch (e) { /* */ }
        T.nudging = false;
      }
    } else if (p.playing()) {
      // embeds: scene time follows the player
      if (Math.abs(drift) > 1.2) T.c0 -= drift;
      else T.c0 -= drift * 0.12;
    }
  }

  /** Stop the sfx a Listen scheduled (they may still be pending or ringing). */
  function stopFx() {
    if (S.fx) A.stopNodes(S.fx);
    S.fx = null;
  }

  function rehearse() {
    if (S.phase === 'rehearse' || (S.phase === 'cueing' && S.cue && S.cue.kind === 'rehearse')) { stopBooth(); return; }
    if (S.phase !== 'idle' || !S.scene) return;
    if (!ensureAudio()) { toast(MSG.noaudio); return; }
    hideStamp();
    stopFx();
    var sc = S.scene;
    if (sc.video) {
      // the clip with its own sound: the original actors are the guide
      clipCue('rehearse', 0, 1, function (tp) {
        S.phase = 'rehearse';
        S.T = {
          kind: 'rehearse', from: tp, to: sc.duration, c0: A.clock('play'), clock: 'play',
          clip: true, clipLive: true, clipEnd: sc.duration, mono: isEmbedScene(sc), onEnd: function () { stopBooth(); },
        };
        updateBooth();
      });
      return;
    }
    var c0 = A.now() + 0.12;
    S.guide = A.scheduleGuide(sc, 0, c0);
    if (sc.music) A.startMusic(sc.music, 0, c0);
    S.phase = 'rehearse';
    S.T = { kind: 'rehearse', from: 0, to: sc.duration, c0: c0, clock: 'play', onEnd: function () { stopBooth(); } };
    updateBooth();
  }
  G.rehearse = rehearse;

  function record() {
    if (S.phase !== 'idle' || !S.scene) return;
    var i = S.lineIndex, sc = S.scene, L = sc.lines[i];
    if (!L) return;
    if (!ensureAudio()) { toast(MSG.noaudio); return; }
    if (settings.mode === 'mic' && !A.hasMic()) {
      var arming = S.arming = { scene: sc, line: i };
      S.phase = 'arming';
      updateBooth();
      A.requestMic().then(function (r) {
        // ignore the answer if the player cancelled, left the booth or switched reels meanwhile
        if (S.arming !== arming) return;
        S.arming = null;
        if (S.screen !== 'booth' || S.scene !== sc || S.phase !== 'arming') return;
        S.phase = 'idle';
        updateBooth();
        if (r.ok) { A.useMic(true); S.micReady = true; if (S.lineIndex === i) record(); } else micProblem(r);
      });
      return;
    }
    if (A.captureKind === 'none') { toast(MSG.nocapture + BABBLE_TIP); return; }
    if (settings.mode === 'mic') A.useMic(true); else A.useMic(false);
    stopFx(); // no sfx during takes (mic bleed)
    hideStamp();
    hideToast(); // the player has acted on any take hint, and a toast must not sit over the TALK button
    if (sc.video) {
      // clip: cue the clip up (the pre-roll starts at 0 at the earliest: a shortened countdown), and once it
      // plays, record on the audio clock from just ahead of where the clip is
      clipCue('take', Math.max(0, L.start - PRE), settings.hearOriginal ? 0.6 : 0, function (tp) {
        if (S.screen !== 'booth' || S.scene !== sc) { clipPause(); return; }
        var c0 = A.now() + 0.12;
        beginTake(i, tp + (c0 - A.clock('rec')), L.end + POST, c0);
      });
      revealStage();
      return;
    }
    beginTake(i, L.start - PRE, L.end + POST, A.now() + 0.15);
  }
  G.record = record;

  /** Start recording line i: scene time `from` is at ctx time c0, until scene time `to`. */
  function beginTake(i, from, to, c0) {
    var sc = S.scene, L = sc.lines[i];
    var c1 = c0 + (to - from);
    var cast = sc.cast[L.who];
    var p = A.startTake(c0, c1, { mode: settings.mode, voice: cast && cast.voice, seed: U.hash(sc.id + ':take:' + i + ':' + Date.now()) });
    S.sess.attempts[i]++;
    // the 3-2-1 ticks sit at fixed times before the cue; a shortened pre-roll (clips) skips the early ones
    var ticks = [], tickAt = [];
    if (!sc.video) ticks = [[0, false], [PRE / 3, false], [(2 * PRE) / 3, true]];
    else {
      for (var k = 0; k < 3; k++) {
        var tt = L.start - PRE + (k * PRE) / 3 - from;
        if (tt >= 0.05) ticks.push([tt, k === 2]);
      }
    }
    ticks.forEach(function (x) { tickAt.push(x[0]); });
    var rec = {
      p: p, line: i, from: from, to: to, c0: c0, c1: c1, mode: settings.mode, attempt: S.sess.attempts[i],
      off: syncOff(settings.mode), thr: A.threshold(), ticks: settings.ticks, at: performance.now(), beeps: [],
      tickAt: tickAt, clip: !!sc.video, shifts: [],
    };
    S.rec = rec;
    if (settings.ticks) ticks.forEach(function (x) { rec.beeps.push(A.beep(c0 + x[0], x[1])); });
    S.phase = 'take';
    S.T = {
      kind: 'take', from: from, to: to, c0: c0, clock: 'rec', line: i,
      // the clip stops (its last frame holds) at the segment's end, even if the take's tail runs on
      clip: !!sc.video, clipLive: !!sc.video, clipEnd: sc.video ? Math.min(to, sc.duration) : to, mono: isEmbedScene(sc),
      onEnd: function () {
        if (rec.clip) clipPause();
        if (S.rec === rec) { S.phase = 'analysing'; updateBooth(); }
      },
    };
    updateBooth();
    if (!sc.video) revealStage();
    p.then(function (raw) {
      if (S.rec !== rec) return; // cancelled or superseded
      S.rec = null;
      S.T = null;
      setCountdown('');
      if (rec.clip) {
        clipPause();
        // embedded players lead the scene clock: line the take up with what was on screen during the line
        if (rec.shifts.length) {
          var sh = rec.shifts.slice().sort(function (a, b) { return a - b; })[rec.shifts.length >> 1];
          if (Math.abs(sh) < 2) rec.from += sh;
        }
      }
      if (!raw) { S.phase = 'idle'; updateBooth(); return; }
      if (raw.partial) {
        // part of the audio never arrived (e.g. the recorder was still starting up): don't score it
        if (S.sess.attempts[i] > 0) S.sess.attempts[i]--;
        S.phase = 'idle'; updateBooth();
        toast('Recording glitch: part of that take didn\'t come through. Please try it again.', { kind: 'warn' });
        return;
      }
      var take;
      try { take = analyseTake(raw, L, rec); } catch (e) {
        console.error('[DUB BOOTH] take analysis failed', e);
        S.phase = 'idle'; updateBooth();
        toast('That take could not be analysed. Please try again.');
        return;
      }
      S.sess.takes[i] = take;
      S.phase = 'idle';
      showStamp(take);
      A.stamp(A.now() + 0.08);
      updateBooth();
      if (take.dead) {
        if (take.mode === 'mic') {
          toast("We didn't hear you. Check that your mic isn't muted, or run the mic check.", { kind: 'warn', action: 'Mic check', onAction: startMicCheck });
        } else {
          toast((touchUI ? 'Hold the TALK button' : 'Hold Space or the TALK button') + ' while the line is lit to give your character a voice.');
        }
      }
      var ae = document.activeElement;
      if (!ae || ae === document.body || $('controls').contains(ae)) $('monitor').focus({ preventScroll: true });
      if (rec.clip) clipStill();
    });
  }

  function cancelTake(silent) {
    var rec = S.rec;
    if (!rec) return;
    S.rec = null;
    if (rec.p && rec.p.cancel) rec.p.cancel();
    A.stopNodes(rec.beeps); // countdown ticks still scheduled
    if (S.sess && S.sess.attempts[rec.line] > 0) S.sess.attempts[rec.line]--;
    S.T = null;
    S.phase = 'idle';
    setCountdown('');
    if (!silent) toast('Take cancelled.');
    updateBooth();
  }

  function listen() {
    if (S.phase === 'listen' || (S.phase === 'cueing' && S.cue && S.cue.kind === 'listen')) { stopBooth(); return; }
    if (S.phase !== 'idle' || !S.scene) return;
    var i = S.lineIndex, sc = S.scene, take = S.sess.takes[i];
    if (!take) return;
    if (!ensureAudio()) return;
    hideStamp();
    var L = sc.lines[i];
    if (sc.video) {
      stopFx();
      var f0 = Math.max(0, L.start - 0.9), to0 = L.end + 0.9;
      clipCue('listen', f0, modeLevel(sc, f0), function (tp) {
        var c0 = A.clock('play'), w = trimWindow(sc, i);
        A.playTake(take, c0 + (w[0] - tp), w[0] - takeT0(take), w[1] - w[0], take.playGain);
        S.phase = 'listen';
        S.T = {
          kind: 'listen', from: tp, to: Math.max(to0, tp + 0.5), c0: c0, clock: 'play', line: i, take: take,
          clip: true, clipLive: true, clipEnd: Math.min(to0, sc.duration), mono: isEmbedScene(sc), onEnd: function () { stopBooth(true); },
        };
        updateBooth();
      });
      return;
    }
    var from = Math.max(0, L.start - 0.9), to = Math.min(sc.duration, L.end + 0.9);
    var c0 = A.now() + 0.1;
    var w = trimWindow(sc, i);
    A.playTake(take, c0 + (w[0] - from), w[0] - takeT0(take), w[1] - w[0], take.playGain);
    stopFx();
    var fx = S.fx = []; // kept so stopping the Listen early also stops its sfx
    (sc.sfx || []).forEach(function (f) {
      if (f.t >= from && f.t < to) { var s = A.sfx(f.type, c0 + (f.t - from)); if (s) fx.push(s); }
    });
    S.phase = 'listen';
    S.T = { kind: 'listen', from: from, to: to, c0: c0, clock: 'play', line: i, take: take, onEnd: function () { stopBooth(true); } };
    updateBooth();
  }
  G.listen = listen;

  function nextLine() {
    if (S.phase !== 'idle' || !S.scene) return;
    if (S.lineIndex < S.scene.lines.length - 1) selectLine(S.lineIndex + 1);
    else if (allDone()) startPremiere();
  }
  G.next = nextLine;

  /** Enter: record if this line has no take yet, otherwise move on (or premiere when done). */
  function enterAction() {
    if (S.phase !== 'idle' || !S.scene) return;
    var n = S.scene.lines.length;
    if (!n) { startPremiere(); return; }
    var tk = S.sess.takes[S.lineIndex];
    if (!tk || tk.dead) { record(); return; } // a silent take gets another go before moving on
    if (allDone() && S.lineIndex === n - 1) { startPremiere(); return; }
    if (S.lineIndex < n - 1) { selectLine(S.lineIndex + 1); return; }
    var miss = firstMissing();
    if (miss >= 0) selectLine(miss); else startPremiere();
  }

  /** Stop waiting for the mic permission prompt (its answer, if it ever comes, is ignored). */
  function cancelArming() {
    if (S.phase !== 'arming') return;
    S.arming = null;
    S.phase = 'idle';
    updateBooth();
    toast('Stopped waiting for the microphone. Press Record to ask again, or switch to Babble mode in Settings.');
  }

  function escBooth() {
    if (S.phase === 'arming') { cancelArming(); return; }
    if (S.phase === 'cueing') { cancelCue(true); return; }
    if (S.phase === 'take' || S.phase === 'analysing') { cancelTake(); return; }
    if (S.phase === 'rehearse' || S.phase === 'listen') { stopBooth(); return; }
    if (S.phase === 'idle') show('reels');
  }

  function currentVoice() {
    var sc = S.scene;
    if (!sc) return { pitch: 170, rate: 6.5, timbre: 'warm' };
    var i = S.rec ? S.rec.line : S.lineIndex, L = sc.lines[i];
    var c = L && sc.cast[L.who];
    return (c && c.voice) || { pitch: 170, rate: 6.5, timbre: 'warm' };
  }

  function talkDown() {
    if (!ensureAudio()) return;
    if (A.talking) return;
    A.talkDown(currentVoice());
    $('btnTalk').classList.add('is-down');
  }
  function talkUp() {
    A.talkUp();
    $('btnTalk').classList.remove('is-down');
  }
  G.talkDown = talkDown;
  G.talkUp = talkUp;

  /* ------------------------------------------------------------------ */
  /* scoring                                                             */
  /* ------------------------------------------------------------------ */

  /** Mic sync offset (s) applied when aligning a take: mic takes only (babble is sample-exact). */
  function syncOff(mode) { return mode === 'mic' ? settings.syncMs / 1000 : 0; }

  /** Scene time of a take's first sample: the offset it was scored with, so playback, lip-sync,
   *  the tape and the score always agree (moving the slider re-scores mic takes, see rescoreTakes). */
  function takeT0(take) {
    return take.from + (take.off != null ? take.off : syncOff(take.mode));
  }

  /** Mix window for line i: [s - 0.35, e + 0.6], clipped to end >= 0.1 s before the next line. */
  function trimWindow(sc, i) {
    var L = sc.lines[i], a = L.start - 0.35, b = L.end + 0.6;
    var nx = sc.lines[i + 1];
    // up to the next line, but never into this line itself (clip lines can be back to back; the next take's
    // window starts 0.35 s early, so the two just overlap a little)
    if (nx) b = Math.max(L.end, Math.min(b, nx.start - 0.1));
    return [Math.max(0, a), Math.min(b, sc.duration)];
  }

  function analyseTake(raw, L, rec) {
    var sr = raw.sampleRate, x = raw.samples, n = x.length, mode = rec.mode;
    var fl = Math.round(sr * FRAME), nf = Math.floor(n / fl);
    var rms = new Float32Array(nf), peak = 0;
    for (var f = 0; f < nf; f++) {
      var s2 = 0, o = f * fl;
      for (var j = 0; j < fl; j++) { var v = x[o + j]; s2 += v * v; var av = v < 0 ? -v : v; if (av > peak) peak = av; }
      rms[f] = Math.sqrt(s2 / fl);
    }
    var thr = rec.thr != null ? rec.thr : A.threshold();
    var ticksOn = rec.ticks != null ? rec.ticks : settings.ticks;
    var rawV = new Uint8Array(nf);
    var off = rec.off != null ? rec.off : syncOff(mode);
    var t0 = rec.from + off; // scene time of sample 0
    if (mode === 'babble') {
      var gates = (raw.gates || []).map(function (g) { return [g.a - raw.t0Ctx, (g.b == null ? raw.t1Ctx : g.b) - raw.t0Ctx]; });
      for (f = 0; f < nf; f++) {
        var c = (f + 0.5) * FRAME;
        for (var gi = 0; gi < gates.length; gi++) if (c >= gates[gi][0] && c < gates[gi][1]) { rawV[f] = 1; break; }
      }
    } else {
      var ticks = ticksOn ? rec.tickAt || [0, PRE / 3, (2 * PRE) / 3] : [];
      for (f = 0; f < nf; f++) {
        var cc = (f + 0.5) * FRAME, masked = false;
        for (var k = 0; k < ticks.length; k++) if (cc >= ticks[k] - 0.02 && cc <= ticks[k] + 0.2) masked = true;
        rawV[f] = !masked && rms[f] > thr ? 1 : 0;
      }
    }
    // 120 ms hang-over smoothing
    var sm = new Uint8Array(nf), lastOn = -999;
    for (f = 0; f < nf; f++) { if (rawV[f]) lastOn = f; sm[f] = f - lastOn <= 6 ? 1 : 0; }

    var s = L.start, e = L.end, W = Math.max(0.05, e - s);
    var inside = 0, spillT = 0, first = -1, last = -1;
    for (f = 0; f < nf; f++) {
      var tc = t0 + (f + 0.5) * FRAME;
      if (sm[f]) {
        if (tc >= s && tc < e) inside += FRAME;
        if (tc < s - TAU || tc > e + TAU) spillT += FRAME;
      }
      if (rawV[f]) { if (first < 0) first = f; last = f; }
    }
    var take = {
      line: rec.line, mode: mode, from: rec.from, attempt: rec.attempt, off: off, thr: thr, ticks: ticksOn,
      samples: x, sampleRate: sr, frames: rms, voiced: sm, partial: !!raw.partial, tickAt: rec.tickAt || null,
    };
    if (first < 0) {
      take.score = 0; take.dead = true; take.stamp = 'DEAD AIR';
      take.coverage = 0; take.spill = 0; take.onset = 0; take.release = 0;
    } else {
      var coverage = Math.min(1, inside / W), spill = spillT / W;
      var fv = t0 + first * FRAME, lv = t0 + (last + 1) * FRAME;
      var onset = 1 - U.clamp(Math.abs(fv - s) / 0.6), release = 1 - U.clamp(Math.abs(lv - e) / 0.8);
      var score = Math.round(U.clamp(100 * (0.55 * coverage + 0.25 * onset + 0.2 * release) - 45 * spill, 0, 100));
      take.score = score; take.dead = false; take.stamp = stampFor(score).text;
      take.coverage = coverage; take.spill = spill; take.onset = onset; take.release = release;
      take.firstVoiced = fv; take.lastVoiced = lv;
    }
    // Lip-sync envelope at 100 Hz (20 ms windows), smoothed and normalised to 0..1.
    var hop = Math.round(sr * 0.01), ne = Math.ceil(n / hop), env = new Float32Array(ne), y = 0, vals = [];
    for (var q = 0; q < ne; q++) {
      var a0 = Math.max(0, q * hop - hop / 2) | 0, a1 = Math.min(n, a0 + 2 * hop), ss = 0;
      for (var z = a0; z < a1; z++) ss += x[z] * x[z];
      var r = Math.sqrt(ss / Math.max(1, a1 - a0));
      y += (r - y) * (r > y ? 0.6 : 0.22);
      env[q] = y;
      if (y > thr) vals.push(y);
    }
    vals.sort(function (p1, p2) { return p1 - p2; });
    var ref = vals.length ? vals[Math.floor(vals.length * 0.9)] : Math.max(thr * 2, 0.02);
    var floor = mode === 'mic' ? thr * 0.8 : 0.01;
    ref = Math.max(ref, floor * 2);
    for (q = 0; q < ne; q++) env[q] = Math.pow(U.clamp((env[q] - floor) / (ref - floor)), 0.75);
    take.env = env;
    take.playGain = mode === 'mic' ? U.clamp(0.5 / Math.max(peak, 1e-4), 1, 6) : 1;
    return take;
  }
  G.analyseTake = analyseTake;

  /** Re-score every mic take with the current sync offset (the slider moved). Takes are replaced,
   *  not mutated, so a premiere/Listen already playing keeps the version it scheduled. */
  function rescoreTakes() {
    var off = syncOff('mic'), changed = false;
    Object.keys(sessions).forEach(function (id) {
      var sc = sceneById(id), ss = sessions[id];
      if (!sc) return;
      ss.takes.forEach(function (tk, i) {
        if (!tk || tk.mode !== 'mic' || tk.off === off || !sc.lines[i]) return;
        if (S.rec && S.rec.line === i && S.scene === sc) return;
        var raw = { samples: tk.samples, sampleRate: tk.sampleRate, gates: [], partial: tk.partial };
        var rec = { line: i, mode: 'mic', from: tk.from, attempt: tk.attempt, off: off, thr: tk.thr, ticks: tk.ticks, tickAt: tk.tickAt || null };
        try {
          var nt = analyseTake(raw, sc.lines[i], rec);
          nt.buffer = tk.buffer; // reuse the decoded playback buffer
          ss.takes[i] = nt;
          changed = true;
        } catch (e) { /* keep the old take */ }
      });
    });
    if (changed && S.screen === 'booth') { hideStamp(); updateBooth(); }
  }
  var rescoreTimer = 0;
  function scheduleRescore() { clearTimeout(rescoreTimer); rescoreTimer = setTimeout(rescoreTakes, 150); }

  function envAt(take, t) {
    var xx = (t - takeT0(take)) * 100, env = take.env;
    if (!env || xx < 0 || xx >= env.length - 1) return 0;
    var i = xx | 0, f = xx - i;
    return env[i] * (1 - f) + env[i + 1] * f;
  }

  /* ------------------------------------------------------------------ */
  /* booth: per-frame rendering                                          */
  /* ------------------------------------------------------------------ */

  var monCtx = null, subCache = { key: '', cls: '', ps: [] }, cdCache = '';

  function setCountdown(txt) {
    if (txt === cdCache) return;
    cdCache = txt;
    var cd = $('countdown');
    cd.textContent = txt;
    cd.className = 'countdown' + (txt ? ' is-on' + (txt === 'GO' ? ' is-go' : '') : '');
    if (txt) { void cd.offsetWidth; cd.classList.add('pop'); }
  }

  function showStamp(take) {
    var st = stampFor(take.score, take.dead), e = $('stamp');
    e.innerHTML = '';
    e.appendChild(el('b', null, st.text));
    e.appendChild(el('span', null, take.dead ? 'no voice heard' : take.score + ' / 100'));
    e.className = 'stamp ' + st.cls;
    void e.offsetWidth;
    e.className = 'stamp is-in ' + st.cls;
  }
  function hideStamp() { $('stamp').className = 'stamp'; }

  function boothFrame() {
    var sc = S.scene;
    if (!sc) return;
    var T = S.T, t, kind = 'idle';
    if (T && T.clip) clipSync(T);
    if (T) {
      t = transportTime();
      if (t >= T.to && !T.ended) { T.ended = true; if (T.onEnd) T.onEnd(); }
      kind = T.kind;
      t = U.clamp(t, T.from, T.to);
    } else {
      var L0 = sc.lines[S.lineIndex];
      t = L0 ? Math.min(sc.duration, L0.start + 0.12) : 0;
    }
    T = S.T; // onEnd may have cleared it
    if (!T) kind = 'idle';

    if (sc.video) {
      // the clip's own sound for this kind of playback (ducking is evaluated every frame)
      if (T && T.clip && T.clipLive) clipLevel(clipLevelFor(kind, sc, t));
      if (kind === 'take' && S.rec && S.rec.clip && T.mono) {
        var Lr = sc.lines[T.line];
        if (Lr && t > Lr.start - 0.3 && t < Lr.end + 0.3) S.rec.shifts.push(S.rec.c0 - T.c0);
      }
    }

    // monitor
    var cv = $('monCv');
    monCtx = fitCanvas(cv);
    var modeName = kind === 'idle' ? 'preview' : kind === 'listen' ? 'premiere' : kind;
    var st = sceneState(sc, t, modeName, sc.video ? null : function (mouth, li) {
      if (kind === 'rehearse') {
        if (li >= 0) mouth[sc.lines[li].who] = A.planMouth(S.plans[li], t);
      } else if (kind === 'take') {
        if (li >= 0) mouth[sc.lines[li].who] = K.mouthFlap(t, sc.lines[li].start, sc.lines[li].end, li + 1);
      } else if (kind === 'listen') {
        var tk = T.take, w = trimWindow(sc, T.line);
        if (tk && t >= w[0] && t <= w[1]) mouth[sc.lines[T.line].who] = envAt(tk, t);
      }
    });
    drawScene(monCtx, cv.width, cv.height, sc, t, st);

    // overlays: slate, tally, countdown
    var n = sc.lines.length, i = T && T.line != null ? T.line : S.lineIndex;
    var slate;
    if (kind === 'rehearse') slate = 'REHEARSAL · ' + U.fmtTime(t) + ' / ' + U.fmtTime(sc.duration);
    else if (kind === 'listen') slate = 'PLAYBACK · TAKE ' + (S.sess.takes[i] ? S.sess.takes[i].attempt : 1) + ' · LINE ' + (i + 1) + '/' + n;
    else if (kind === 'take') slate = 'TAKE ' + (S.rec ? S.rec.attempt : 1) + ' · LINE ' + (i + 1) + '/' + n;
    else if (!n) slate = 'NO LINES';
    else {
      // idle: name the take on screen (the one the stamp is about); the next take number shows once Record is pressed
      var tk0 = S.sess.takes[i];
      slate = tk0 ? 'TAKE ' + tk0.attempt + ' · LINE ' + (i + 1) + '/' + n + (tk0.dead ? '' : ' \u2713') : 'TAKE ' + (S.sess.attempts[i] + 1) + ' · LINE ' + (i + 1) + '/' + n;
    }
    var sl = $('slate');
    if (sl.textContent !== slate) sl.textContent = slate;
    var tally = kind === 'take' || S.phase === 'analysing' ? 'rec' : kind === 'rehearse' || kind === 'listen' ? 'play' : '';
    var tl = $('tally');
    if (tl.getAttribute('data-k') !== tally) {
      tl.setAttribute('data-k', tally);
      tl.className = 'tally' + (tally ? ' is-' + tally : '');
      $('tallyText').textContent = tally === 'rec' ? 'REC' : tally === 'play' ? (kind === 'listen' || sc.video ? 'PLAY' : 'GUIDE') : 'STBY';
    }
    if (kind === 'take') {
      var L = sc.lines[T.line];
      if (t < L.start) setCountdown(String(Math.max(1, 3 - Math.floor((t - (L.start - PRE)) / (PRE / 3)))));
      else if (t < L.start + 0.45) setCountdown('GO');
      else setCountdown('');
    } else setCountdown('');
    $('busy').hidden = S.phase !== 'analysing' && S.phase !== 'arming' && S.phase !== 'cueing';

    updateSubtitle(sc, t, kind);
    drawTape(sc, t, kind);
    drawVU();
  }

  function buildSubtitle(sc, i) {
    var L = sc.lines[i], who = $('subWho'), txt = $('subText');
    txt.innerHTML = '';
    subCache.ps = [];
    if (!L) { who.textContent = ''; return; }
    who.textContent = speakerName(sc, L).toUpperCase() + ':';
    who.style.color = speakerColor(sc, L);
    S.words[i].forEach(function (w, k) {
      if (k) txt.appendChild(document.createTextNode(' '));
      var sp = el('span', 'w', w.w);
      sp.style.setProperty('--p', '0');
      txt.appendChild(sp);
      subCache.ps.push(-1);
    });
  }

  /** Give the subtitle bar the height of the scene's tallest line, so it never resizes (and shoves
   *  the tape and controls around) when the line, or its pre/live/done state, changes. */
  function lockSubtitleHeight() {
    var sc = S.scene, box = $('subtitle');
    box.style.minHeight = '';
    if (!sc || !sc.lines.length || !box.offsetWidth) return;
    var max = 0;
    for (var i = 0; i < sc.lines.length; i++) {
      buildSubtitle(sc, i);
      max = Math.max(max, box.getBoundingClientRect().height);
    }
    if (max > 0) box.style.minHeight = Math.ceil(max) + 'px';
    subCache.key = '';
  }

  /** Rehearse: highlight the line being played in the script, and keep it in view. */
  var playRow = -1;
  function markPlaying(i) {
    if (i === playRow) return;
    playRow = i;
    var rows = $('lineList').children;
    for (var r = 0; r < rows.length; r++) rows[r].classList.toggle('is-playing', r === i);
    if (i >= 0) revealLine(i);
  }

  function updateSubtitle(sc, t, kind) {
    var i = -1, cls = 'is-idle', prog = -1;
    if (kind === 'take' || kind === 'listen') {
      i = S.T.line;
      var L = sc.lines[i];
      cls = t < L.start ? 'is-pre' : t <= L.end ? 'is-live' : 'is-done';
      prog = t;
    } else if (kind === 'rehearse') {
      i = DB.lineAt(sc, t);
      if (i >= 0) { cls = 'is-live'; prog = t; } else {
        for (var k = 0; k < sc.lines.length; k++) if (sc.lines[k].start > t) { i = k; break; }
        if (i >= 0 && sc.lines[i].start - t < 2.5) cls = 'is-pre';
        else if (i < 0 && sc.lines.length) { i = sc.lines.length - 1; cls = 'is-done'; prog = t; }
        else { cls = 'is-wait'; }
      }
    } else {
      i = S.lineIndex;
    }
    markPlaying(kind === 'rehearse' ? i : -1);
    var key = sc.id + ':' + i;
    if (subCache.key !== key) { subCache.key = key; buildSubtitle(sc, i); }
    var box = $('subtitle');
    if (subCache.cls !== cls) { subCache.cls = cls; box.className = 'subtitle ' + cls; }
    if (i < 0) return;
    var ws = S.words[i], spans = $('subText').children;
    for (var j = 0; j < ws.length && j < spans.length; j++) {
      var p = prog < 0 ? 0 : U.clamp((prog - ws[j].a) / Math.max(0.01, ws[j].b - ws[j].a));
      p = Math.round(p * 100) / 100;
      if (subCache.ps[j] !== p) { subCache.ps[j] = p; spans[j].style.setProperty('--p', String(p)); }
    }
  }

  function fitCss(cv) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var W = cv.clientWidth, H = cv.clientHeight;
    var w = Math.max(2, Math.round(W * dpr)), h = Math.max(2, Math.round(H * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c: c, W: W, H: H };
  }

  function gateOpenAt(rec, ctxT) {
    var g = rec.gates;
    for (var i = g.length - 1; i >= 0; i--) if (ctxT >= g[i].a && (g[i].b == null || ctxT < g[i].b)) return true;
    return false;
  }

  function drawTape(sc, t, kind) {
    var f = fitCss($('tapeCv')), c = f.c, W = f.W, H = f.H;
    if (W < 4 || H < 4) return;
    var i = S.T && S.T.line != null ? S.T.line : S.lineIndex;
    if (kind === 'rehearse') {
      i = DB.lineAt(sc, t);
      if (i < 0) for (var k = 0; k < sc.lines.length; k++) if (sc.lines[k].start > t) { i = k; break; }
      if (i < 0) i = sc.lines.length - 1;
    }
    var L = sc.lines[i];
    // tape body
    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1a110b'); g.addColorStop(0.12, '#2a1d14'); g.addColorStop(0.88, '#2a1d14'); g.addColorStop(1, '#170f09');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,220,180,0.025)';
    for (var y = 6; y < H; y += 4) c.fillRect(0, y, W, 1);
    if (!L) return;
    var v0 = L.start - PRE - 0.15, v1 = L.end + POST + 0.15, pad = 8;
    function X(tt) { return pad + ((tt - v0) / (v1 - v0)) * (W - 2 * pad); }
    var top = 18, bot = H - 6, mid = (top + bot) / 2, half = (bot - top) / 2 - 1;

    // type scales with the tape (bigger on wide desktop tapes), never below 9 px
    var fs = Math.round(U.clamp(Math.min(H * 0.12, W / 70), 9, 13));
    var monoF = '600 ' + fs + 'px ui-monospace, Menlo, Consolas, monospace';
    var cueF = '800 ' + (fs + 1) + 'px ui-rounded, system-ui, sans-serif';

    // ruler
    c.font = monoF;
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    var cueLabel = 'CUE · ' + speakerName(sc, L).toUpperCase();
    c.font = cueF;
    var cueL0 = X(L.start) - 2, cueL1 = X(L.start) + 10 + c.measureText(cueLabel).width;
    c.font = monoF;
    for (var q = Math.ceil((v0 - L.start) * 4); q <= Math.floor((v1 - L.start) * 4); q++) {
      var tt = L.start + q / 4, x = X(tt), major = q % 4 === 0;
      if (q !== 0 && x > cueL0 && x < cueL1 + 2) continue; // keep the cue label clear of ticks
      c.fillStyle = major ? 'rgba(244,236,216,0.62)' : 'rgba(244,236,216,0.22)';
      c.fillRect(Math.round(x), major ? 3 : 7, 1, major ? 8 : 4);
      if (major && q !== 0) {
        var lab = (q > 0 ? '+' : '') + q / 4 + 's', lw = c.measureText(lab).width;
        var lx = q > 0 ? x + 4 + lw / 2 : x - 4 - lw / 2;
        var fits = lx - lw / 2 >= 2 && lx + lw / 2 <= W - 2; // narrow tapes: skip labels cut by the edge
        if (fits && (lx + lw / 2 < cueL0 || lx - lw / 2 > cueL1)) c.fillText(lab, lx, 8);
      }
    }
    c.fillStyle = 'rgba(244,236,216,0.12)';
    c.fillRect(0, top - 2, W, 1);

    // tolerance + cue block
    c.fillStyle = 'rgba(244,236,216,0.045)';
    c.fillRect(X(L.start - TAU), top, X(L.end + TAU) - X(L.start - TAU), bot - top);
    var cx0 = X(L.start), cx1 = X(L.end);
    c.fillStyle = 'rgba(244,236,216,0.15)';
    c.fillRect(cx0, top, cx1 - cx0, bot - top);
    if ((kind === 'take' || kind === 'listen' || kind === 'rehearse') && t > L.start) {
      c.fillStyle = 'rgba(255,179,71,0.14)';
      c.fillRect(cx0, top, X(Math.min(t, L.end)) - cx0, bot - top);
    }
    c.fillStyle = '#f4ecd8';
    c.fillRect(cx0, top, cx1 - cx0, 2);
    c.fillRect(cx0, bot - 2, cx1 - cx0, 2);
    c.fillRect(cx0, top, 2, bot - top);
    c.fillRect(cx1 - 2, top, 2, bot - top);
    c.font = cueF;
    c.textAlign = 'left';
    c.fillStyle = speakerColor(sc, L);
    c.fillText(cueLabel, cx0 + 6, 9);

    // countdown pips: during a take the one being counted lights up red
    var pr = Math.max(6, H * 0.075);
    [3, 2, 1].forEach(function (num, k2) {
      var a = L.start - PRE + (k2 * PRE) / 3, px = X(a);
      var on = kind === 'take' && t >= a && t < a + PRE / 3, past = kind === 'take' && t >= a + PRE / 3;
      c.fillStyle = on ? '#ff3b3b' : past ? 'rgba(255,59,59,0.35)' : 'rgba(244,236,216,0.16)';
      if (on) { c.shadowColor = '#ff3b3b'; c.shadowBlur = 10; }
      c.beginPath(); c.arc(px, bot - pr - 3, pr, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;
      c.fillStyle = on ? '#fff' : 'rgba(244,236,216,0.7)';
      c.font = '800 ' + Math.round(pr * 1.35) + 'px ui-rounded, system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText(String(num), px, bot - pr - 2.5);
    });

    // waveform
    var thr = A.threshold();
    function bar(tc, rms, voiced) {
      var x2 = X(tc - FRAME / 2), w = Math.max(1, X(tc + FRAME / 2) - x2 - 0.6);
      var h = Math.max(1, Math.min(1, Math.sqrt(rms / 0.3)) * half);
      var inTol = tc >= L.start - TAU && tc <= L.end + TAU;
      c.fillStyle = !voiced ? 'rgba(255,179,71,0.3)' : inTol ? '#ffb347' : '#ff5a3c';
      c.fillRect(x2, mid - h, w, h * 2);
    }
    var live = S.rec && S.rec.line === i && S.rec.p && S.rec.p.rec;
    if (live) {
      var R = S.rec.p.rec;
      for (var fi = 0; fi <= R.hi && fi < R.nf; fi++) {
        var rm = R.frameRms(fi);
        var v = R.mode === 'babble' ? gateOpenAt(R, R.c0 + (fi + 0.5) * FRAME) : rm > thr;
        bar(S.rec.from + S.rec.off + (fi + 0.5) * FRAME, rm, v); // same alignment as the finished take
      }
    } else if (S.sess && S.sess.takes[i]) {
      var tk = S.sess.takes[i], t0 = takeT0(tk);
      for (var fj = 0; fj < tk.frames.length; fj++) bar(t0 + (fj + 0.5) * FRAME, tk.frames[fj], tk.voiced[fj]);
    } else if (kind === 'idle' || kind === 'rehearse') {
      var babble = settings.mode === 'babble';
      var boxLbl = babble ? 'HOLD TALK HERE' : 'SPEAK HERE';
      c.fillStyle = 'rgba(244,236,216,0.62)';
      c.font = '600 ' + (fs + 1) + 'px ui-rounded, system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (cx1 - cx0 <= c.measureText(boxLbl).width + 12) boxLbl = babble ? 'HOLD HERE' : boxLbl;
      if (cx1 - cx0 > c.measureText(boxLbl).width + 12) c.fillText(boxLbl, (cx0 + cx1) / 2, mid - 9);
      var hint = babble ? 'Hit Record, then hold TALK in the box' : 'Hit Record, then speak in the box';
      if (cx0 - pad > c.measureText(hint).width + 24) {
        c.textAlign = 'right';
        c.fillText(hint + ' \u2192', cx0 - 10, mid - 9);
      }
      c.textBaseline = 'alphabetic';
    }
    c.fillStyle = 'rgba(244,236,216,0.12)';
    c.fillRect(pad, mid, W - 2 * pad, 1);

    // playhead
    if (kind === 'take' || kind === 'listen' || (kind === 'rehearse' && t >= v0 && t <= v1)) {
      var hx = Math.round(X(t)) + 0.5, col = kind === 'take' ? '#ff3b3b' : '#f4ecd8';
      c.strokeStyle = col;
      c.lineWidth = 2;
      c.shadowColor = col;
      c.shadowBlur = kind === 'take' ? 8 : 4;
      c.beginPath(); c.moveTo(hx, top - 4); c.lineTo(hx, bot); c.stroke();
      c.shadowBlur = 0;
      c.fillStyle = col;
      c.beginPath(); c.moveTo(hx - 5, top - 8); c.lineTo(hx + 5, top - 8); c.lineTo(hx, top - 2); c.closePath(); c.fill();
    }
  }

  var vu = { v: 0, pk: 0, hold: 0 };
  function drawVU() {
    var f = fitCss($('vuCv')), c = f.c, W = f.W, H = f.H;
    if (W < 2 || H < 2) return;
    var lv = A.ready() ? A.level() : 0;
    var k = U.clamp((20 * Math.log(Math.max(lv, 1e-5)) / Math.LN10 + 54) / 48);
    vu.v = Math.max(k, vu.v * 0.88);
    if (vu.v >= vu.pk) { vu.pk = vu.v; vu.hold = 40; } else if (vu.hold > 0) vu.hold--; else vu.pk = Math.max(0, vu.pk - 0.01);
    c.clearRect(0, 0, W, H);
    var n = 14, gap = 2, sh = (H - 8 - gap * (n - 1)) / n;
    for (var i = 0; i < n; i++) {
      var y = H - 4 - (i + 1) * sh - i * gap;
      var on = (i + 0.5) / n <= vu.v;
      var pk = Math.abs((i + 0.5) / n - vu.pk) < 0.5 / n;
      var col = i >= n - 2 ? '#ff3b3b' : i >= n - 5 ? '#ff8a2a' : '#ffb347';
      c.fillStyle = on || pk ? col : 'rgba(255,255,255,0.06)';
      c.globalAlpha = on ? 1 : pk ? 0.8 : 1;
      c.fillRect(4, y, W - 8, sh);
    }
    c.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ */
  /* premiere                                                            */
  /* ------------------------------------------------------------------ */

  function startPremiere(opts) {
    opts = opts || {};
    var sc = S.scene;
    if (!sc || !allDone()) return;
    if (!ensureAudio()) { toast(MSG.noaudio); return; }
    if (S.screen === 'booth') stopBooth();
    if (S.screen !== 'premiere') show('premiere');
    else stopPremiere(true, true);
    if (!opts.export) S.lastResult = null;
    $('results').hidden = true;
    $('marqueeTitle').textContent = sc.title;
    updateCrumb();
    A.setVolume(settings.volume); // undo any export fade-out
    var c0 = A.now() + 0.25, sc0 = c0 + INTRO;
    var srcs = A.sting(c0 + 0.2) || [];
    var takes = S.sess.takes.slice(), clip = null;
    if (sc.video) {
      // clip: cue it up during the title card; takes are scheduled just ahead of their lines once it plays
      var v = sc.video;
      clipPause();
      clipLevel(0, true);
      clip = { state: 'intro', sched: [], seekP: Promise.resolve().then(function () { return v.provider.seek(v.offset); }).catch(function () {}) };
    } else {
      if (sc.music) A.startMusic(sc.music, 0, sc0);
      (sc.sfx || []).forEach(function (fx) { var s = A.sfx(fx.type, sc0 + fx.t); if (s) srcs.push(s); });
      var ducks = [];
      sc.lines.forEach(function (L, i) {
        var tk = takes[i];
        if (!tk) return;
        var w = trimWindow(sc, i);
        A.playTake(tk, sc0 + w[0], w[0] - takeT0(tk), w[1] - w[0], tk.playGain);
        ducks.push([sc0 + w[0], sc0 + w[1]]);
      });
      // One duck per run of lines: back-to-back lines share a duck, otherwise line i's restore would
      // land after line i+1's duck and the music would come back up under line i+1.
      if (sc.music) mergeDucks(ducks, 0.6).forEach(function (d) { A.duckMusic(d[0], d[1]); });
    }
    S.prem = { c0: c0, sc0: sc0, endFx: false, srcs: srcs, takes: takes, export: !!opts.export, clip: clip };
    S.phase = 'premiere';
    S.T = { kind: 'premiere', from: -INTRO, to: sc.duration + OUTRO, c0: c0, clock: 'play', onEnd: premiereEnded, clip: !!clip, clipEnd: sc.duration, mono: !!clip && isEmbedScene(sc) };
    var scr = $('scr-premiere');
    scr.classList.remove('is-open');
    scr.classList.toggle('is-export', !!opts.export);
    clearTimeout(S.curtainTimer);
    S.curtainTimer = setTimeout(function () { scr.classList.add('is-open'); }, reduced ? 0 : 250);
    $('exportBadge').hidden = !opts.export;
    $('btnSkip').querySelector('kbd').textContent = 'Esc';
    $('btnSkip').firstChild.textContent = opts.export ? 'Cancel video ' : 'Skip to results ';
    $('cinema').focus && $('cinema').focus({ preventScroll: true });
  }
  G.premiere = startPremiere;

  /** Merge duck windows [a, b] (sorted) whose gap (next duck lead-in included) is under `gap` s. */
  function mergeDucks(list, gap) {
    var LEAD = 0.12, out = [];
    list.forEach(function (d) {
      var last = out[out.length - 1];
      if (last && d[0] - LEAD - last[1] < gap) last[1] = Math.max(last[1], d[1]);
      else out.push([d[0], d[1]]);
    });
    return out;
  }
  G._mergeDucks = mergeDucks;

  function stopPremiere(silent, keepExport) {
    clearTimeout(S.curtainTimer);
    if (S.prem && S.prem.clip) clipPause();
    if (S.prem) {
      S.prem.srcs.forEach(function (s) { try { s.stop(); } catch (e) { /* */ } });
      if (S.prem.applause) { try { S.prem.applause.stop(); } catch (e) { /* */ } }
    }
    if (A.ready()) { A.stopMusic(); A.stopTakes(); }
    S.T = null;
    S.prem = null;
    if (!keepExport && S.exporting && !S.exporting.finished) cancelExport(silent);
    if (S.phase === 'premiere') S.phase = 'idle';
  }

  function premiereEnded() {
    S.T = null;
    S.premFrozen = true;
    if (S.exporting && !S.exporting.finished) {
      var ex = S.exporting;
      // the applause is still at full level here: fade the mix out so the file doesn't end on a cut
      A.fadeMaster(0.5);
      setTimeout(function () { if (ex.rec.state !== 'inactive') ex.rec.stop(); }, 650);
      return;
    }
    S.phase = 'results';
    showResults();
  }

  function skipPremiere() {
    if (S.exporting && !S.exporting.finished) { cancelExport(); }
    if (S.T && S.T.kind === 'premiere') {
      stopPremiere(true);
      S.phase = 'results';
      S.premFrozen = true;
      showResults();
    }
  }

  /**
   * Premiere of a clip, every frame: start the clip when the title card ends (the scene waits at 0 until it
   * really plays), keep it in sync, set its sound per the audio mode, and schedule each take just ahead.
   */
  function premiereClip(T) {
    var pc = S.prem && S.prem.clip, v = clipV(), sc = S.scene;
    if (!pc || !v) return;
    var raw = T.from + (A.clock('play') - T.c0);
    if (pc.state === 'intro' && raw >= -0.05) {
      pc.state = 'starting';
      pc.seekP.then(function () {
        if (!S.prem || S.prem.clip !== pc) return null;
        return timeout(v.provider.play(), 9000, 'The clip is taking too long to start.');
      }).then(function () {
        if (!S.prem || S.prem.clip !== pc || pc.state !== 'starting') {
          if ((!S.prem || S.prem.clip !== pc) && S.scene === sc && clipUnowned()) clipPause();
          return;
        }
        var tv = +v.provider.time() - v.offset, T2 = S.T;
        if (!T2 || T2.kind !== 'premiere') return;
        T2.from = isFinite(tv) ? U.clamp(tv, 0, 1) : 0;
        T2.c0 = A.clock('play');
        T2.last = null;
        T2.clipLive = true;
        pc.state = 'live';
      }).catch(function (e) {
        if (!S.prem || S.prem.clip !== pc) return;
        // carry on without the picture moving: your takes still play on time
        var T2 = S.T;
        if (T2 && T2.kind === 'premiere') { T2.from = 0; T2.c0 = A.clock('play'); T2.last = null; }
        pc.state = 'dead';
        clipPause();
        toast((e && e.message) || "The clip didn't start.", { kind: 'warn' });
      });
    }
    if (pc.state === 'starting') {
      T.c0 = A.clock('play') + T.from; // hold the scene at 0 until the clip plays
      T.last = null;
      return;
    }
    if (pc.state !== 'live' && pc.state !== 'dead') return;
    clipSync(T);
    var t = transportTime();
    if (pc.state === 'live') clipLevel(t < sc.duration ? modeLevel(sc, t) : 0);
    var takes = S.prem.takes;
    for (var i = 0; i < sc.lines.length; i++) {
      var tk = takes[i];
      if (!tk || pc.sched[i]) continue;
      var w = trimWindow(sc, i);
      if (t >= w[0] - 0.6 && t < w[1] - 0.05) {
        pc.sched[i] = true;
        A.playTake(tk, T.c0 + (w[0] - T.from), w[0] - takeT0(tk), w[1] - w[0], tk.playGain);
      }
    }
  }

  function premiereState(sc, t) {
    if (sc.video) return sceneState(sc, t, 'premiere'); // real faces: no lip-sync
    var takes = (S.prem && S.prem.takes) || S.sess.takes;
    return sceneState(sc, t, 'premiere', function (mouth) {
      for (var i = 0; i < sc.lines.length; i++) {
        var L = sc.lines[i], tk = takes[i];
        var w = trimWindow(sc, i);
        if (t < w[0] - 0.05 || t > w[1] + 0.05) continue;
        var v = tk ? envAt(tk, t) : K.mouthFlap(t, L.start, L.end, i + 1);
        if (v > mouth[L.who]) mouth[L.who] = v;
      }
    });
  }

  function wrapText(c, text, maxW) {
    var words = text.split(/\s+/), lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var tryS = cur ? cur + ' ' + words[i] : words[i];
      if (c.measureText(tryS).width > maxW && cur) { lines.push(cur); cur = words[i]; } else cur = tryS;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  /** Burnt-in caption. k scales the type up when the cinema is shown small (phones); 1 for video export. */
  function drawCaption(c, sc, t, k) {
    k = k || 1;
    var li = -1;
    for (var i = 0; i < sc.lines.length; i++) {
      var Lx = sc.lines[i];
      if (t >= Lx.start - 0.08 && t <= Lx.end + 0.4) li = i;
    }
    if (li < 0) return;
    var L = sc.lines[li];
    var a = U.clamp((t - (L.start - 0.08)) / 0.12) * U.clamp((L.end + 0.4 - t) / 0.15);
    var name = speakerName(sc, L).toUpperCase() + ': ';
    c.save();
    c.globalAlpha = a;
    c.font = '800 ' + Math.round(17 * k) + 'px ui-rounded, system-ui, -apple-system, "Segoe UI", sans-serif';
    var nameW = c.measureText(name).width;
    // a clip line left without text: the booth's "(say their line!)" is a hint for you, not a caption
    var lines = wrapText(c, name + (L.blank ? '\u2026' : L.text), k > 1.2 ? 596 : 540);
    var lh = Math.round(22 * k), padY = 7 * k, padX = Math.min(14 * k, 16), boxH = lines.length * lh + 2 * padY;
    var maxW = 0;
    lines.forEach(function (s) { maxW = Math.max(maxW, c.measureText(s).width); });
    var bx = 320 - maxW / 2 - padX, by = 360 - (k > 1.2 ? 10 : 16) - boxH;
    c.fillStyle = 'rgba(12,9,16,0.74)';
    K.roundRect(c, bx, by, maxW + 2 * padX, boxH, 9);
    c.fill();
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    lines.forEach(function (s, k2) {
      var x = 320 - c.measureText(s).width / 2, y = by + padY + lh / 2 + k2 * lh;
      if (k2 === 0) {
        c.fillStyle = speakerColor(sc, L);
        c.fillText(name.trim(), x, y);
        c.fillStyle = '#fffaf0';
        c.fillText(s.slice(name.length), x + nameW, y);
      } else {
        c.fillStyle = '#fffaf0';
        c.fillText(s, x, y);
      }
    });
    c.restore();
  }

  function spacedText(c, text, x, y, spacing) {
    var w = 0, i;
    for (i = 0; i < text.length; i++) w += c.measureText(text[i]).width + (i ? spacing : 0);
    var cx = x - w / 2;
    for (i = 0; i < text.length; i++) { c.fillText(text[i], cx, y); cx += c.measureText(text[i]).width + spacing; }
  }

  function drawIntro(c, sc, k) {
    // k = seconds since the title card appeared (0..INTRO)
    var g = c.createRadialGradient(320, 150, 20, 320, 180, 420);
    g.addColorStop(0, '#5a1420'); g.addColorStop(0.6, '#2a0910'); g.addColorStop(1, '#0d0306');
    c.fillStyle = g;
    c.fillRect(0, 0, 640, 360);
    // velvet pleats
    for (var x = 0; x < 640; x += 22) {
      c.fillStyle = 'rgba(0,0,0,' + (0.12 + 0.08 * Math.sin(x * 0.7)) + ')';
      c.fillRect(x, 0, 9, 360);
    }
    // spotlight
    var sp = c.createRadialGradient(320, 175, 10, 320, 175, 250);
    sp.addColorStop(0, 'rgba(255,214,150,0.35)'); sp.addColorStop(1, 'rgba(255,214,150,0)');
    c.fillStyle = sp;
    c.fillRect(0, 0, 640, 360);
    // marquee frame with chasing bulbs
    var fx = 120, fy = 70, fw = 400, fh = 200;
    c.fillStyle = 'rgba(20,10,8,0.72)';
    K.roundRect(c, fx, fy, fw, fh, 18);
    c.fill();
    c.strokeStyle = '#c9a24a'; c.lineWidth = 3;
    c.stroke();
    var bulbs = [], per = 2 * (fw + fh), nb = 44;
    for (var b = 0; b < nb; b++) {
      var d = (b / nb) * per, bx, by;
      if (d < fw) { bx = fx + d; by = fy; } else if (d < fw + fh) { bx = fx + fw; by = fy + d - fw; } else if (d < 2 * fw + fh) { bx = fx + fw - (d - fw - fh); by = fy + fh; } else { bx = fx; by = fy + fh - (d - 2 * fw - fh); }
      bulbs.push([bx, by]);
    }
    var chase = Math.floor(k * 10);
    bulbs.forEach(function (p, idx) {
      var on = (idx + chase) % 3 !== 0;
      c.fillStyle = on ? '#ffe6a8' : '#6b4a1e';
      c.beginPath(); c.arc(p[0], p[1], 3.4, 0, Math.PI * 2); c.fill();
      if (on) { c.fillStyle = 'rgba(255,200,110,0.25)'; c.beginPath(); c.arc(p[0], p[1], 7, 0, Math.PI * 2); c.fill(); }
    });
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    var pop = U.easeOutBack(U.clamp((k - 0.1) / 0.45));
    c.save();
    c.translate(320, 112);
    c.scale(pop, pop);
    c.font = '900 20px ui-rounded, system-ui, sans-serif';
    c.fillStyle = '#ffb347';
    c.shadowColor = '#ff9f1c'; c.shadowBlur = 12;
    spacedText(c, 'NOW SHOWING', 0, 0, 5);
    c.restore();
    var ta = U.clamp((k - 0.45) / 0.4);
    c.globalAlpha = ta;
    c.font = '900 40px ui-rounded, system-ui, sans-serif';
    c.fillStyle = '#fff4dc';
    c.textAlign = 'center';
    var title = sc.title || sc.id;
    while (c.measureText(title).width > 370 && parseInt(c.font.split(' ')[1], 10) > 20) {
      c.font = '900 ' + (parseInt(c.font.split(' ')[1], 10) - 2) + 'px ui-rounded, system-ui, sans-serif';
    }
    c.fillText(title, 320, 165 + (1 - ta) * 8);
    c.font = '700 13px ui-rounded, system-ui, sans-serif';
    c.fillStyle = '#ffb347';
    c.fillText((sc.genre || '').toUpperCase(), 320, 200);
    var names = Object.keys(sc.cast).map(function (id) { return sc.cast[id].name; });
    var star = 'starring YOU as ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0] || 'everyone');
    c.font = '600 13px ui-rounded, system-ui, sans-serif';
    c.fillStyle = 'rgba(255,244,220,' + U.clamp((k - 0.9) / 0.4) + ')';
    c.globalAlpha = 1;
    if (c.measureText(star).width > 380) star = 'starring YOU in every role';
    c.fillText(star, 320, 236);
    c.globalAlpha = 1;
    var fade = U.clamp((k - (INTRO - 0.35)) / 0.35);
    if (fade > 0) { c.fillStyle = 'rgba(0,0,0,' + fade + ')'; c.fillRect(0, 0, 640, 360); }
  }

  function drawOutro(c, k) {
    var a = U.clamp(k / 0.8);
    c.fillStyle = 'rgba(8,5,10,' + a * 0.78 + ')';
    c.fillRect(0, 0, 640, 360);
    c.globalAlpha = U.clamp((k - 0.2) / 0.6);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 46px ui-rounded, system-ui, sans-serif';
    c.fillStyle = '#fff4dc';
    c.fillText('THE END', 320, 160);
    c.font = '700 14px ui-rounded, system-ui, sans-serif';
    c.fillStyle = '#ffb347';
    spacedText(c, 'DUBBED BY YOU', 320, 205, 3);
    c.globalAlpha = 1;
  }

  function drawBug(c) {
    c.save();
    c.globalAlpha = 0.55;
    c.font = '900 11px ui-rounded, system-ui, sans-serif';
    c.textAlign = 'right';
    c.textBaseline = 'alphabetic';
    var bw = c.measureText('BOOTH').width;
    c.fillStyle = '#ff6b6b';
    c.fillText('BOOTH', 630, 22);
    c.fillStyle = '#ffb347';
    c.fillText('DUB', 630 - bw - 4, 22);
    c.restore();
  }

  function premiereFrame() {
    var sc = S.scene;
    if (!sc) return;
    var T = S.T, t;
    if (T && T.clip) premiereClip(T);
    if (T) {
      t = transportTime();
      if (t >= T.to && !T.ended) { T.ended = true; T.onEnd(); }
      if (S.prem && !S.prem.endFx && t >= sc.duration - 0.02) {
        S.prem.endFx = true;
        A.stopMusic();
        S.prem.applause = A.applause(A.now() + 0.05);
      }
      if (S.exporting && !S.exporting.finished) {
        var pr = U.clamp((t + INTRO) / (sc.duration + INTRO + OUTRO));
        $('exportProg').textContent = Math.round(pr * 100) + '%';
      }
    } else t = sc.duration + OUTRO;
    var cv = $('premCv');
    var exporting = S.exporting && !S.exporting.finished;
    var c = exporting ? fitCanvas(cv, 1280, 720) : fitCanvas(cv);
    var cw = cv.width, ch = cv.height;
    if (t < 0) {
      c.setTransform(cw / DB.W, 0, 0, ch / DB.H, 0, 0);
      drawIntro(c, sc, t + INTRO);
    } else {
      var tt = Math.min(t, sc.duration);
      drawScene(c, cw, ch, sc, tt, premiereState(sc, tt));
      // keep captions readable on a small cinema (phones); the exported video keeps the standard size
      drawCaption(c, sc, tt, exporting ? 1 : U.clamp(560 / Math.max(1, cv.clientWidth), 1, 1.6));
      if (t > sc.duration) drawOutro(c, t - sc.duration);
    }
    drawBug(c);
  }

  /* ------------------------------------------------------------------ */
  /* results                                                             */
  /* ------------------------------------------------------------------ */

  /** Grade this premiere once (mean of line scores) and persist a new best. */
  function computeResults() {
    var sc = S.scene, takes = S.sess.takes;
    var scores = sc.lines.map(function (L, i) { return takes[i] ? takes[i].score : 0; });
    var mean = scores.length ? scores.reduce(function (a, b) { return a + b; }, 0) / scores.length : 100;
    var total = Math.round(mean), grade = gradeFor(mean);
    var prev = bestFor(sc.id);
    var newBest = !prev || total > prev.score;
    if (newBest) U.store.set('dubbooth.best.' + sc.id, { grade: grade, score: total, at: Date.now() });
    S.lastResult = { sceneId: sc.id, grade: grade, score: total, mean: mean, scores: scores, newBest: newBest, prev: prev };
  }

  function showResults() {
    var sc = S.scene;
    if (!sc) return;
    var takes = S.sess.takes;
    if (!S.lastResult || S.lastResult.sceneId !== sc.id) computeResults();
    var R = S.lastResult, grade = R.grade, total = R.score, newBest = R.newBest, prev = R.prev;

    var gEl = $('resGrade');
    gEl.textContent = grade;
    gEl.className = 'grade g-' + grade;
    $('resTitle').textContent = sc.title;
    $('resTotal').textContent = 'Sync score ' + total + ' / 100';
    var bestEl = $('resBest');
    if (newBest && prev) bestEl.textContent = 'New personal best! (was ' + prev.grade + ' · ' + prev.score + ')';
    else if (newBest) bestEl.textContent = 'First premiere of this reel. Saved as your best!';
    else bestEl.textContent = 'Personal best: ' + prev.grade + ' · ' + prev.score;
    bestEl.classList.toggle('is-new', newBest);
    var ol = $('resLines');
    ol.innerHTML = '';
    sc.lines.forEach(function (L, i) {
      var tk = takes[i], st = stampFor(tk ? tk.score : 0, !tk || tk.dead);
      var li = el('li');
      var who = el('span', 'rl-who', speakerName(sc, L));
      who.style.color = speakerColor(sc, L);
      li.appendChild(who);
      li.appendChild(el('span', 'rl-text', L.blank ? '\u2026' : L.text));
      var ch = el('span', 'chip-score ' + st.cls, tk && !tk.dead ? String(tk.score) : '0');
      ch.title = st.text;
      li.appendChild(ch);
      ol.appendChild(li);
    });
    var embed = isEmbedScene(sc);
    $('btnSave').hidden = !exportMime() || embed;
    // the note is rewritten for every scene (an embed's reason must not stay under another scene's Save video)
    var note = $('resNote');
    if (embed) note.textContent = "No Save video for " + (sc.video.provider.label || 'online') + " clips: the platform's player can't be recorded.";
    else if (S.lastVideo && S.lastVideo.sceneId === sc.id) savedNote(note, S.lastVideo);
    else note.textContent = '';
    var r = $('results');
    r.hidden = false;
    r.classList.remove('is-in');
    void r.offsetWidth;
    r.classList.add('is-in');
    if (A.ready()) A.stamp(A.now() + (reduced ? 0.05 : 0.45));
    setTimeout(function () { if (!r.hidden) $('btnAgain').focus({ preventScroll: true }); }, 60);
  }

  /* ------------------------------------------------------------------ */
  /* video export                                                        */
  /* ------------------------------------------------------------------ */

  function exportMime() {
    if (typeof window.MediaRecorder !== 'function') return null;
    if (!window.HTMLCanvasElement || !HTMLCanvasElement.prototype.captureStream) return null;
    if (!A.ready() || !A.ctx.createMediaStreamDestination) return null;
    var cands = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
    for (var i = 0; i < cands.length; i++) {
      try { if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(cands[i])) return cands[i]; } catch (e) { /* */ }
    }
    return null;
  }

  function saveVideo() {
    var mime = exportMime(), sc = S.scene;
    if (sc && isEmbedScene(sc)) { toast("YouTube and TikTok clips can't be saved as video: their player can't be recorded."); return; }
    if (!mime || !sc) { toast("Saving video isn't supported in this browser."); return; }
    var dest = A.streamDestination();
    if (!dest) { toast("Saving video isn't supported in this browser."); return; }
    var cv = $('premCv');
    fitCanvas(cv, 1280, 720);
    var vstream;
    try { vstream = cv.captureStream(30); } catch (e) { toast("Couldn't capture the screen for the video."); return; }
    var ms = new MediaStream(vstream.getVideoTracks().concat(dest.stream.getAudioTracks()));
    var rec;
    try { rec = new MediaRecorder(ms, { mimeType: mime, videoBitsPerSecond: 4500000, audioBitsPerSecond: 128000 }); } catch (e) {
      try { rec = new MediaRecorder(ms); } catch (e2) { toast("Couldn't start the video recorder in this browser."); return; }
    }
    var ex = { rec: rec, chunks: [], mime: rec.mimeType || mime, cancelled: false, finished: false, vstream: vstream };
    rec.ondataavailable = function (e) { if (e.data && e.data.size) ex.chunks.push(e.data); };
    rec.onstop = function () {
      ex.finished = true;
      A.setVolume(settings.volume); // undo the end-of-video fade
      vstream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) { /* */ } });
      $('exportBadge').hidden = true;
      $('scr-premiere').classList.remove('is-export');
      if (S.exporting === ex) S.exporting = null;
      if (ex.cancelled) return;
      var type = ex.mime.split(';')[0] || 'video/webm';
      var blob = new Blob(ex.chunks, { type: type });
      var ext = /mp4/.test(type) ? 'mp4' : 'webm';
      var name = 'dub-booth-' + (sc.video ? 'clip-' + String(sc.title || 'clip').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) : sc.id) + '.' + ext;
      if (S.lastVideo) { try { URL.revokeObjectURL(S.lastVideo.url); } catch (e) { /* */ } }
      var url = URL.createObjectURL(blob);
      S.lastVideo = { url: url, name: name, size: blob.size, sceneId: sc.id };
      downloadUrl(url, name);
      S.phase = 'results';
      showResults(); // (says "Saved ...", with Download again)
    };
    S.exporting = ex;
    try { rec.start(500); } catch (e) { S.exporting = null; toast("Couldn't start the video recorder in this browser."); return; }
    $('results').hidden = true;
    startPremiere({ export: true });
  }
  G.saveVideo = saveVideo;

  /** "Saved <name> (<size> MB). Download again" in the results note, for the video v = S.lastVideo. */
  function savedNote(note, v) {
    note.textContent = 'Saved ' + v.name + ' (' + (v.size / 1048576).toFixed(1) + ' MB). ';
    var a = el('a', null, 'Download again');
    a.href = v.url; a.download = v.name;
    note.appendChild(a);
  }

  function cancelExport(silent) {
    var ex = S.exporting;
    if (!ex || ex.finished) return;
    ex.cancelled = true;
    try { if (ex.rec.state !== 'inactive') ex.rec.stop(); } catch (e) { /* */ }
    A.setVolume(settings.volume);
    S.exporting = null;
    $('exportBadge').hidden = true;
    $('scr-premiere').classList.remove('is-export');
    if (!silent) toast('Video export cancelled.');
  }

  function downloadUrl(url, name) {
    var a = el('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); }, 100);
  }

  /* ------------------------------------------------------------------ */
  /* settings modal                                                      */
  /* ------------------------------------------------------------------ */

  var lastFocus = null;
  /** fromPointer: opened by a mouse/touch click, so give focus back to the stage on close. */
  function openSettings(fromPointer) {
    lastFocus = fromPointer === true ? null : document.activeElement;
    var m = $('settings');
    applyModeUI();
    $('syncRange').value = settings.syncMs;
    $('syncOut').textContent = (settings.syncMs > 0 ? '+' : '') + settings.syncMs + ' ms';
    $('volRange').value = Math.round(settings.volume * 100);
    $('volOut').textContent = Math.round(settings.volume * 100) + '%';
    $('ticksChk').checked = settings.ticks;
    $('hearChk').checked = settings.hearOriginal;
    $('resetMsg').textContent = '';
    $('resetBtn').textContent = 'Reset progress';
    $('resetBtn').removeAttribute('data-armed');
    micStatusText();
    var busy = S.phase === 'take' || S.phase === 'analysing' || S.phase === 'arming';
    var radios = document.querySelectorAll('input[name="mode"]');
    for (var i = 0; i < radios.length; i++) radios[i].disabled = busy;
    m.hidden = false;
    m.classList.remove('is-in'); void m.offsetWidth; m.classList.add('is-in');
    var checked = document.querySelector('input[name="mode"]:checked');
    (checked || $('setClose')).focus();
  }
  function closeSettings() {
    $('settings').hidden = true;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus) && lastFocus !== document.body) lastFocus.focus({ preventScroll: true });
    else if (S.screen === 'booth') $('monitor').focus({ preventScroll: true });
    else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  G.openSettings = openSettings;
  G.closeSettings = closeSettings;

  function micStatusText() {
    var s = $('setMicStatus');
    if (settings.mode === 'babble') s.textContent = 'Babble mode: hold ' + (touchUI ? 'the TALK button' : 'Space or the TALK button') + ' during a take to babble in the character\'s voice.';
    else if (A.hasMic()) s.textContent = 'Microphone connected' + (A.captureKind === 'script' ? ' (compatibility recorder).' : '.');
    else s.textContent = 'Microphone not connected yet. It will be requested when you record.';
  }

  function onModeRadio(mode) {
    if (mode === settings.mode) return;
    if (mode === 'babble') { setMode('babble'); micStatusText(); return; }
    var s = $('setMicStatus');
    s.textContent = 'Asking for the microphone...';
    if (!ensureAudio()) { s.textContent = MSG.noaudio; applyModeUI(); return; }
    A.requestMic().then(function (r) {
      if (!r.ok) {
        s.textContent = (MSG[r.error] || MSG.unknown) + ' Staying in Babble mode.';
        applyModeUI();
        return;
      }
      setMode('mic');
      if (!S.micReady) {
        s.textContent = 'Microphone connected. Measuring room noise, please stay quiet for a second...';
        A.calibrate(1200).then(function () { S.micReady = true; micStatusText(); });
      } else micStatusText();
    });
  }

  /* ------------------------------------------------------------------ */
  /* input wiring                                                        */
  /* ------------------------------------------------------------------ */

  function wire() {
    function on(id, ev, fn) { $(id).addEventListener(ev, fn); }
    // Mouse clicks on booth controls shouldn't keep focus (so Enter/R/L/P keep working).
    function tap(id, fn) {
      on(id, 'click', function (e) {
        A.click();
        fn(e);
        if (e.detail > 0 && S.screen === 'booth') $('monitor').focus({ preventScroll: true });
      });
    }
    on('enterBtn', 'click', enterBooth);
    on('brandBtn', 'click', function () {
      if (S.phase === 'take' || S.phase === 'analysing') return;
      show('title');
      $('enterBtn').focus({ preventScroll: true });
    });
    on('modeChip', 'click', function (e) { openSettings(e.detail > 0); });
    on('gearBtn', 'click', function (e) { openSettings(e.detail > 0); });
    on('micBack', 'click', function () { show('title'); $('enterBtn').focus({ preventScroll: true }); });
    on('micRetry', 'click', startMicCheck);
    on('micContinue', 'click', function () { show('reels'); });
    on('micBabble', 'click', function () { setMode('babble'); show('reels'); });
    on('reelsBack', 'click', function () { show('title'); $('enterBtn').focus({ preventScroll: true }); });
    on('jumpYourClip', 'click', function () { A.click(); if (DB.clipSetup) DB.clipSetup.open(); });
    on('jumpFamous', 'click', function () { A.click(); G.showFamous(); });

    tap('btnRehearse', rehearse);
    tap('btnRecord', function (e) {
      if (S.phase === 'arming') cancelArming();
      else if (S.phase === 'cueing') { if (S.cue && S.cue.kind === 'take') cancelCue(true); }
      else if (S.phase === 'take' || S.phase === 'analysing') {
        // the button turns into Cancel as the take starts: a double-click/tap must not cancel it
        if (e.detail > 1 || (S.rec && performance.now() - S.rec.at < 450)) return;
        cancelTake();
      } else record();
    });
    tap('btnListen', listen);
    tap('btnNext', nextLine);
    on('btnPremiere', 'click', function () { A.click(); startPremiere(); });
    on('btnBackReels', 'click', function () { show('reels'); });
    on('btnEditLines', 'click', function () {
      if (S.phase === 'take' || S.phase === 'analysing') return;
      if (CS()) CS().edit();
    });

    var talk = $('btnTalk');
    talk.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { talk.setPointerCapture(e.pointerId); } catch (err) { /* */ }
      talkDown();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { talk.addEventListener(ev, function () { if (A.talking) talkUp(); }); });
    talk.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    talk.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); talkDown(); }
    });
    talk.addEventListener('keyup', function (e) { if (e.key === 'Enter') talkUp(); });

    on('btnSkip', 'click', skipPremiere);
    on('btnAgain', 'click', function () { startPremiere(); });
    on('btnSave', 'click', function () { saveVideo(); });
    on('btnFix', 'click', function () { if (S.scene) openScene(S.scene.video ? S.scene : S.scene.id); });
    on('btnReels', 'click', function () { show('reels'); });

    // settings
    on('setClose', 'click', closeSettings);
    on('setDone', 'click', closeSettings);
    $('settings').addEventListener('click', function (e) { if (e.target === $('settings')) closeSettings(); });
    var radios = document.querySelectorAll('input[name="mode"]');
    for (var i = 0; i < radios.length; i++) radios[i].addEventListener('change', function (e) { onModeRadio(e.target.value); });
    on('syncRange', 'input', function () {
      settings.syncMs = U.clamp(Math.round(num($('syncRange').value, 0)), -200, 200);
      $('syncOut').textContent = (settings.syncMs > 0 ? '+' : '') + settings.syncMs + ' ms';
      saveSettings();
      scheduleRescore();
    });
    on('volRange', 'input', function () {
      settings.volume = +$('volRange').value / 100;
      $('volOut').textContent = Math.round(settings.volume * 100) + '%';
      A.setVolume(settings.volume);
      saveSettings();
    });
    on('ticksChk', 'change', function () { settings.ticks = $('ticksChk').checked; saveSettings(); });
    on('hearChk', 'change', function () { settings.hearOriginal = $('hearChk').checked; saveSettings(); });
    on('micAgainBtn', 'click', function () {
      closeSettings();
      if (S.phase !== 'idle' && S.phase !== 'results') stopBooth();
      startMicCheck();
    });
    on('resetBtn', 'click', function () {
      var b = $('resetBtn');
      if (!b.hasAttribute('data-armed')) {
        b.setAttribute('data-armed', '1');
        b.textContent = 'Really reset? Click again';
        $('resetMsg').textContent = 'This clears every best grade and all takes from this session.';
        return;
      }
      DB.scenes.forEach(function (sc) { U.store.remove('dubbooth.best.' + sc.id); });
      // clips' best grades too (their saved line setups stay)
      try {
        var ks = [];
        for (var q = 0; q < localStorage.length; q++) { var key = localStorage.key(q); if (key && key.indexOf('dubbooth.best.clip:') === 0) ks.push(key); }
        ks.forEach(function (key) { U.store.remove(key); });
      } catch (e) { /* storage unavailable */ }
      Object.keys(sessions).forEach(function (k) { delete sessions[k]; });
      if (S.scene) {
        S.sess = sessions[S.scene.id] = { takes: S.scene.lines.map(function () { return null; }), attempts: S.scene.lines.map(function () { return 0; }) };
        S.lineIndex = 0;
        hideStamp();
      }
      b.removeAttribute('data-armed');
      b.textContent = 'Reset progress';
      $('resetMsg').textContent = 'Progress reset.';
      if (S.screen === 'booth') updateBooth();
      if (S.screen === 'reels') refreshShelf();
      if (S.screen === 'premiere') show('reels');
    });

    // drag & drop a video (and optionally subtitles) onto the reel shelf
    var reelsScr = $('scr-reels'), veil = $('shelfDrop');
    function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; }
    reelsScr.addEventListener('dragover', function (e) {
      if (!hasFiles(e) || !CS()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      veil.hidden = false;
    });
    reelsScr.addEventListener('dragleave', function (e) { if (!e.relatedTarget || !reelsScr.contains(e.relatedTarget)) veil.hidden = true; });
    reelsScr.addEventListener('drop', function (e) {
      veil.hidden = true;
      if (!hasFiles(e) || !CS()) return;
      e.preventDefault();
      if (!CS().takeFiles(e.dataTransfer.files)) toast('Drop a video file (MP4, WebM or MOV) to dub it. You can add an .srt or .vtt subtitle file too.');
    });
    // a file dropped anywhere else must not navigate away from the game
    window.addEventListener('dragover', function (e) { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', function (e) { if (hasFiles(e)) { e.preventDefault(); veil.hidden = true; } });

    // keyboard
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', function (e) {
      if (S.screen === 'clip' && CS() && $('settings').hidden) { CS().keyUp(e); return; }
      if ((e.key === ' ' || e.code === 'Space') && S.screen === 'booth' && settings.mode === 'babble' && $('settings').hidden) {
        e.preventDefault();
        if (A.talking) talkUp();
      }
    });
    window.addEventListener('blur', function () { if (A.talking) talkUp(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden && A.talking) talkUp(); });
  }

  function onKeyDown(e) {
    var k = e.key, tgt = e.target, tag = tgt && tgt.tagName;
    var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    var onButton = tag === 'BUTTON' || tag === 'A';
    if (!$('settings').hidden) {
      if (k === 'Escape') { e.preventDefault(); closeSettings(); }
      else if (k === 'Tab') trapFocus(e, $('settings'));
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (S.screen === 'booth') {
      if ((k === ' ' || e.code === 'Space') && settings.mode === 'babble' && !typing) {
        e.preventDefault();
        if (!e.repeat) talkDown();
        return;
      }
      if (typing) return;
      switch (k) {
        case 'Enter': if (onButton) return; e.preventDefault(); enterAction(); break;
        case 'r': case 'R':
          if (S.phase === 'idle') record();
          break;
        case 'l': case 'L': listen(); break;
        case 'p': case 'P': rehearse(); break;
        case 'n': case 'N': nextLine(); break;
        case 'Escape': e.preventDefault(); escBooth(); break;
        case 'ArrowDown': if (S.phase === 'idle' && !onButton) { e.preventDefault(); selectLine(S.lineIndex + 1); } break;
        case 'ArrowUp': if (S.phase === 'idle' && !onButton) { e.preventDefault(); selectLine(S.lineIndex - 1); } break;
        default: break;
      }
      return;
    }
    if (S.screen === 'premiere') {
      if (k === 'Escape') {
        e.preventDefault();
        if (!$('results').hidden) show('reels'); else skipPremiere();
      }
      return;
    }
    if (S.screen === 'clip') {
      if (CS()) CS().key(e);
      return;
    }
    if (S.screen === 'reels') {
      if (k === 'Escape') { show('title'); $('enterBtn').focus({ preventScroll: true }); return; }
      if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowDown' || k === 'ArrowUp') {
        if (typing) return;
        var cards = Array.prototype.slice.call(document.querySelectorAll('.reel, .reel-card')).filter(function (c) { return c.offsetParent !== null; });
        var idx = cards.indexOf(document.activeElement);
        if (idx < 0) { if (cards[0]) cards[0].focus(); e.preventDefault(); return; }
        var nx = null;
        if (k === 'ArrowRight' || k === 'ArrowLeft') nx = cards[U.clamp(idx + (k === 'ArrowRight' ? 1 : -1), 0, cards.length - 1)];
        else nx = cardBelow(cards, cards[idx], k === 'ArrowDown');
        if (nx) { nx.focus(); nx.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }); e.preventDefault(); }
      }
      return;
    }
    if (S.screen === 'mic') {
      if (k === 'Escape') { micCheck.active = false; show('title'); $('enterBtn').focus({ preventScroll: true }); }
      return;
    }
    if (S.screen === 'title') {
      if (k === 'Enter' && !onButton) { e.preventDefault(); enterBooth(); }
    }
  }

  /** The card in the next row down (or up) whose centre is closest horizontally (rows span both shelves). */
  function cardBelow(cards, cur, down) {
    var r0 = cur.getBoundingClientRect(), cx = r0.left + r0.width / 2, best = null, bestRow = Infinity, bestDx = Infinity;
    cards.forEach(function (c) {
      if (c === cur) return;
      var r = c.getBoundingClientRect();
      var dy = down ? r.top - r0.bottom : r0.top - r.bottom;
      if (dy < -r0.height * 0.5) return; // same row or the wrong way
      var row = Math.round(dy / 10), dx = Math.abs(r.left + r.width / 2 - cx);
      if (row < bestRow - 2 || (Math.abs(row - bestRow) <= 2 && dx < bestDx)) { best = c; bestRow = Math.min(row, bestRow); bestDx = dx; }
    });
    return best;
  }

  function trapFocus(e, root) {
    var f = root.querySelectorAll('button:not([disabled]):not([hidden]), input:not([disabled]), a[href]');
    var list = Array.prototype.filter.call(f, function (x) { return x.offsetParent !== null; });
    if (!list.length) return;
    var first = list[0], last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ------------------------------------------------------------------ */
  /* main loop                                                           */
  /* ------------------------------------------------------------------ */

  var loopErrors = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    try {
      if (S.screen === 'booth') boothFrame();
      else if (S.screen === 'premiere') premiereFrame();
      else if (S.screen === 'mic') micFrame();
      else if (S.screen === 'reels') reelsFrame(now || performance.now());
      else if (S.screen === 'clip' && CS()) CS().frame();
      placeEmbed();
    } catch (e) {
      if (loopErrors++ < 3) console.error('[DUB BOOTH] frame error', e);
    }
  }

  /**
   * The one embed host: YouTube / TikTok players live in #embedHost, which is laid exactly over the picture
   * area of whichever monitor is showing (setup preview, booth monitor or premiere screen), under that
   * monitor's canvas (transparent for embeds) and overlays. The player is never moved in the DOM: moving an
   * iframe reloads it. Parked off screen (still sized, so the player keeps working) when no monitor shows it.
   */
  var embedPos = { key: '', target: null };
  function placeEmbed() {
    var hostEl = $('embedHost');
    if (!hostEl) return;
    var p = CS() ? CS().active() : null;
    if (p && p.kind === 'file') p = null;
    var target = null;
    if (p) {
      if (S.screen === 'clip') target = $('clipGlass');
      else if (S.screen === 'booth' && S.scene && S.scene.video && S.scene.video.provider === p) target = $('monGlass');
      else if (S.screen === 'premiere' && S.scene && S.scene.video && S.scene.video.provider === p) target = $('cinema');
    }
    var on = !!(target && target.offsetWidth && target.offsetHeight);
    var key;
    if (on) {
      var r = target.getBoundingClientRect();
      var x = r.left + window.pageXOffset, y = r.top + window.pageYOffset;
      key = x.toFixed(1) + ',' + y.toFixed(1) + ',' + r.width.toFixed(1) + ',' + r.height.toFixed(1);
      if (key !== embedPos.key) {
        hostEl.style.left = x + 'px';
        hostEl.style.top = y + 'px';
        hostEl.style.width = r.width + 'px';
        hostEl.style.height = r.height + 'px';
      }
      if (target !== embedPos.target) {
        embedPos.target = target;
        var cs = window.getComputedStyle(target);
        hostEl.style.borderRadius = cs.borderRadius;
      }
    } else {
      key = 'park';
      if (key !== embedPos.key) {
        embedPos.target = null;
        hostEl.style.left = '-10000px';
        hostEl.style.top = '0px';
        hostEl.style.width = '480px';
        hostEl.style.height = '270px';
      }
    }
    embedPos.key = key;
    if (hostEl.classList.contains('is-on') !== on) hostEl.classList.toggle('is-on', on);
    var app = $('app');
    if (app.classList.contains('has-embed') !== on) app.classList.toggle('has-embed', on);
  }

  /* ------------------------------------------------------------------ */
  /* debug / test hook                                                   */
  /* ------------------------------------------------------------------ */

  DB.debug = {
    state: function () {
      var takes = [];
      if (S.sess) S.sess.takes.forEach(function (tk, i) { if (tk) takes.push({ line: i, score: tk.score, stamp: tk.stamp }); });
      return {
        screen: S.screen,
        sceneId: S.scene ? S.scene.id : null,
        lineIndex: S.lineIndex,
        takes: takes,
        mode: settings.mode,
        recording: !!S.rec,
      };
    },
    phase: function () { return S.phase; },
    sceneTime: function () { return S.T ? transportTime() : null; },
    lastResult: function () { return S.lastResult; },
    take: function (i) {
      var tk = S.sess && S.sess.takes[i];
      return tk ? { score: tk.score, stamp: tk.stamp, coverage: tk.coverage, onset: tk.onset, release: tk.release, spill: tk.spill, mode: tk.mode, firstVoiced: tk.firstVoiced, lastVoiced: tk.lastVoiced, partial: tk.partial } : null;
    },
    settings: function () { return JSON.parse(JSON.stringify(settings)); },
    /** Clip scenes: what the clip player is doing relative to the scene clock. */
    clip: function () {
      var sc = S.scene, v = sc && sc.video;
      if (!v || !v.provider) return null;
      var p = v.provider, pt = null;
      try { pt = +p.time(); } catch (e) { /* */ }
      var st = S.T ? transportTime() : null;
      return {
        kind: p.kind, sceneId: sc.id, lines: sc.lines.map(function (L) { return { who: L.who, start: L.start, end: L.end, text: L.text }; }),
        audioMode: v.audioMode, offset: v.offset, duration: sc.duration, providerTime: pt, providerPlaying: !!(p.playing && p.playing()),
        sceneTime: st, drift: st != null && pt != null ? pt - v.offset - st : null, audioLevel: clipLvl.p === p ? clipLvl.level : null,
        phase: S.phase, premiere: S.prem && S.prem.clip ? S.prem.clip.state : null, embed: isEmbedScene(sc),
      };
    },
    clipSetup: function () { return CS() ? CS().debug() : null; },
    /** [from, to] scene time each take of the current scene plays in Listen and the premiere. */
    takeWindows: function () { var sc = S.scene; return sc ? sc.lines.map(function (L, i) { return trimWindow(sc, i); }) : null; },
    captureKind: function () { return A.captureKind; },
    exportSupported: function () { return !!exportMime(); },
  };

  /* ------------------------------------------------------------------ */
  /* boot                                                                */
  /* ------------------------------------------------------------------ */

  function boot() {
    wire();
    applyModeUI();
    buildShelf();
    G.toast = toast;
    G.ensureAudio = ensureAudio;
    G.clipError = function (msg) {
      // a clip player error during booth / premiere playback
      if (S.screen === 'booth' && (S.T || S.cue)) stopBooth();
      toast(msg, { kind: 'warn' });
    };
    if (!A.supported) {
      var f = $('fatal');
      f.textContent = MSG.noaudio;
      f.hidden = false;
    }
    if (reduced) document.documentElement.classList.add('reduced');
    if (touchUI) {
      document.documentElement.classList.add('touch');
      $('reelsHint').textContent = 'Tap a cartoon reel to dub it, or dub a real clip: your own video, a link, or a famous scene.';
    }
    window.addEventListener('resize', function () { if (S.screen === 'booth') lockSubtitleHeight(); });
    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
