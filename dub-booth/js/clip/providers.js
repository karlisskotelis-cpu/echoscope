/* DUB BOOTH — clip providers: one interface for a local video file, a YouTube embed and a TikTok embed (clip-core).
 *
 * We never download, proxy, scrape or store anyone's videos. YouTube and TikTok clips play only inside the platforms'
 * own official embed players (YouTube IFrame Player API, TikTok embed player v1), loaded on demand. A local file is
 * read straight from the player's device through a blob: URL and never leaves it.
 *
 * DB.clip.envProblem(kind)            -> null | plain message (e.g. YouTube/TikTok opened from file://)
 * DB.clip.sourceKey(source, duration) -> 'yt:<id>' | 'tt:<id>' | 'file:<hash of name|size|round(duration)>'
 * DB.clip.createProvider(source, hooks) -> provider
 *   source: {kind:'file', file} | {kind:'youtube', id, shorts?, vertical?} | {kind:'tiktok', id}
 *   hooks:  {onError(code, message), onState(state)}; state: loading | ready | playing | paused | buffering | ended.
 *           Errors that happen while load() is pending reject load() (they are not also sent to onError);
 *           errors after that go to onError.
 * provider: kind, label, canCapture, audioControl ('level' | 'mute'), vertical, aspect, duration, mediaEl (file)
 *   load() -> Promise<{duration, aspect}>  (rejects with Error{code, message}; file duration may be null = unknown)
 *   mount(hostEl) / unmount()  hostEl: position:relative box covering the monitor picture. Embeds put their iframe
 *                              there (pointer-events:none, pillarboxed when vertical). mount() may come before or
 *                              after load(); moving a live player keeps it running where the browser supports
 *                              Element.moveBefore, else the embed is rebuilt in place and re-seeked.
 *   seek(t) -> Promise   play() -> Promise (resolves once playing)   pause()   playing() -> bool
 *   time() -> clip seconds (interpolated, monotonic while playing)   setAudio(0..1)   setRate(r) (file only)
 *   drawFrame(ctx, x, y, w, h) -> bool (file draws letterboxed; embeds return false)   destroy()
 * DB.clip._cfg holds the timeouts (tests shorten them).
 */
(function () {
  'use strict';
  var DB = (window.DB = window.DB || {});
  var C = (DB.clip = DB.clip || {});

  var YT_API = 'https://www.youtube.com/iframe_api';
  var YT_HOST = 'https://www.youtube.com';
  var TT_ORIGIN = 'https://www.tiktok.com';
  var TT_PLAYER = 'https://www.tiktok.com/player/v1/';
  var TT_PARAMS = 'controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&' +
    'music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';

  var cfg = (C._cfg = {
    apiTimeout: 10000,    // YouTube IFrame API script
    readyTimeout: 15000,  // a YouTube player's onReady
    ttTimeout: 15000,     // TikTok startup (first time report)
    playTimeout: 8000,    // play() until actually playing
    metaTimeout: 20000,   // local file metadata
    durationWait: 5000,   // local file with an unknown (Infinity/NaN) duration
  });

  var MSG = (C.MSG = {
    needServer: 'YouTube & TikTok clips need the game to run from a local server — double-click start.bat ' +
      '(Windows) or run ./start.sh (Mac/Linux), then open http://localhost:8765',
    offline: "You seem to be offline — YouTube & TikTok clips need an internet connection. Your own video files still work.",
    noEmbeds: "This browser can't show YouTube or TikTok players.",
    noFiles: "This browser can't open video files from your device.",
    decode: "Your browser can't play this file type — try MP4 (H.264) or WebM.",
    decodeSlow: 'This file is taking too long to open — try MP4 (H.264) or WebM.',
    noFile: 'Pick a video file first.',
    playBlocked: "The browser didn't let the clip start — press play again.",
    ytOffline: "Can't reach YouTube — check your internet connection.",
    ytSlow: "YouTube's player didn't load in time — check your internet connection and try again.",
    ytNoDuration: "YouTube didn't say how long this video is — try again, or pick another clip.",
    ytPlay: "The YouTube video didn't start — check your connection and press play again.",
    yt2: "That YouTube video id isn't valid — check the link.",
    yt5: "YouTube's player couldn't play this video in this browser — try again, or pick another clip.",
    yt100: 'This video was removed or is private — try another clip.',
    ytEmbed: "This video's owner doesn't allow it to be played inside other sites — try another clip.",
    yt153: "YouTube wouldn't play this video here — run the game from the local server (start.bat or ./start.sh) and try again.",
    ytOther: "YouTube couldn't play this video — try another clip.",
    ttSlow: "TikTok's player didn't start — check your connection, or try another video (some can't be embedded).",
    ttError: "TikTok can't play this video here — it may be private, removed, or not allowed in other sites. Try another clip.",
    ttPlay: "The TikTok video didn't start — check your connection and press play again.",
    destroyed: 'This clip was closed.',
    cancelled: 'Playback was stopped.',
    badSource: 'Unknown clip source.',
  });

  var YT_ID = /^[A-Za-z0-9_-]{11}$/;
  var TT_ID = /^\d{15,20}$/;

  /* ------------------------------------------------------------------ */
  /* small helpers                                                       */
  /* ------------------------------------------------------------------ */

  function mkErr(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function callHook(hooks, name, a, b) {
    if (!hooks || typeof hooks[name] !== 'function') return;
    try { hooks[name](a, b); } catch (e) { if (window.console) console.warn('[DUB BOOTH] clip hook ' + name + ' failed', e); }
  }
  function hashStr(s) {
    if (DB.util && DB.util.hash) return DB.util.hash(s).toString(36);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(36);
  }
  function featured(id) {
    var F = DB.FEATURED || [];
    for (var i = 0; i < F.length; i++) if (F[i] && F[i].id === id) return F[i];
    return null;
  }

  /**
   * A waiter: resolves true when pred() holds (checked every 40 ms and whenever notify() runs), false on timeout,
   * and rejects if the owner reports an error or is destroyed meanwhile.
   */
  function Waiters(owner) {
    var list = [];
    this.notify = function () { list.slice().forEach(function (fn) { fn(); }); };
    this.wait = function (pred, ms) {
      return new Promise(function (resolve, reject) {
        var t0 = now(), errs = owner.errCount, iv = null, fin = false;
        function done() { fin = true; if (iv) clearInterval(iv); var i = list.indexOf(check); if (i >= 0) list.splice(i, 1); }
        function check() {
          if (fin) return;
          if (owner.destroyed) { done(); reject(mkErr('destroyed', MSG.destroyed)); return; }
          if (owner.errCount !== errs) { done(); reject(owner.lastErr); return; }
          var ok = false;
          try { ok = !!pred(); } catch (e) { ok = false; }
          if (ok) { done(); resolve(true); return; }
          if (now() - t0 >= ms) { done(); resolve(false); }
        }
        list.push(check);
        iv = setInterval(check, 40);
        check();
      });
    };
  }

  /* ------------------------------------------------------------------ */
  /* environment + keys                                                  */
  /* ------------------------------------------------------------------ */

  C.envProblem = function (kind) {
    var proto = (window.location && window.location.protocol) || '';
    if (kind === 'file') {
      if (!window.URL || typeof URL.createObjectURL !== 'function') return MSG.noFiles;
      var v = document.createElement('video');
      if (!v || typeof v.canPlayType !== 'function') return MSG.noFiles;
      return null;
    }
    if (kind === 'youtube' || kind === 'tiktok') {
      if (proto !== 'http:' && proto !== 'https:') return MSG.needServer;
      if (typeof window.postMessage !== 'function' || typeof window.addEventListener !== 'function' || typeof Promise !== 'function') return MSG.noEmbeds;
      if (window.navigator && navigator.onLine === false) return MSG.offline;
      return null;
    }
    return MSG.badSource;
  };

  C.sourceKey = function (source, duration) {
    if (!source || typeof source !== 'object') return null;
    if (source.kind === 'youtube' && YT_ID.test(String(source.id))) return 'yt:' + source.id;
    if (source.kind === 'tiktok' && TT_ID.test(String(source.id))) return 'tt:' + source.id;
    if (source.kind === 'file' && source.file) {
      var f = source.file;
      return 'file:' + hashStr(String(f.name || '') + '|' + Math.max(0, num(f.size, 0)) + '|' + Math.round(Math.max(0, num(duration, 0))));
    }
    return null;
  };

  /* ------------------------------------------------------------------ */
  /* parking lot: players that are loaded but not mounted live here      */
  /* ------------------------------------------------------------------ */

  var park = null;
  function getPark() {
    if (park && park.isConnected) return park;
    park = document.createElement('div');
    park.className = 'dbclip-park';
    park.setAttribute('aria-hidden', 'true');
    var s = park.style;
    s.position = 'fixed'; s.left = '-10000px'; s.top = '0'; s.width = '640px'; s.height = '360px';
    s.overflow = 'hidden'; s.pointerEvents = 'none';
    (document.body || document.documentElement).appendChild(park);
    return park;
  }

  /**
   * Where a local file's <video> lives: a 1x1 px, almost transparent box inside the viewport, behind the page.
   * The picture is drawn into the monitor canvas, but the browser must still think the video is on screen:
   * Chrome stops updating the frames of a video that is off screen (or fully transparent) for a moment
   * now and then, and drawImage() would then show a frozen picture for up to a quarter of a second.
   */
  var vpark = null;
  function getVideoPark() {
    if (vpark && vpark.isConnected) return vpark;
    vpark = document.createElement('div');
    vpark.className = 'dbclip-park dbclip-vpark';
    vpark.setAttribute('aria-hidden', 'true');
    vpark.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0.01;pointer-events:none;z-index:-1;';
    (document.body || document.documentElement).appendChild(vpark);
    return vpark;
  }

  /* ------------------------------------------------------------------ */
  /* local file                                                          */
  /* ------------------------------------------------------------------ */

  function fileProvider(source, hooks) {
    var file = source.file;
    var P = {
      kind: 'file', label: 'Your file', canCapture: true, audioControl: 'level',
      vertical: false, aspect: 16 / 9, duration: null, mediaEl: null,
      fileName: file && file.name ? String(file.name) : '',
    };
    var st = { destroyed: false, errCount: 0, lastErr: null };
    var video = null, url = null, gain = null, level = 1, target = null, lastT = 0, loadP = null;
    var holder = null, offs = [];

    function on(ev, fn) { video.addEventListener(ev, fn); offs.push([ev, fn]); }
    function once(events, ms) {
      var el = video; // destroy() nulls `video`; listeners must come off the element they went on
      return new Promise(function (resolve) {
        var fin = false, to = null, h = {};
        function done(name) {
          if (fin) return;
          fin = true;
          clearTimeout(to);
          events.forEach(function (e) { el.removeEventListener(e, h[e]); });
          resolve(name);
        }
        if (!el) { resolve('destroyed'); return; }
        events.forEach(function (e) { h[e] = function () { done(e); }; el.addEventListener(e, h[e]); });
        to = setTimeout(function () { done('timeout'); }, ms);
      });
    }

    function route() {
      if (gain || !video || st.destroyed) return;
      var A = DB.audio;
      if (A && typeof A.connectMedia === 'function' && A.ready && A.ready()) {
        var g = A.connectMedia(video);
        if (g) {
          gain = g;
          try { g.gain.cancelScheduledValues(0); g.gain.value = level; } catch (e) { /* */ }
          target = level;
          video.muted = false;
          video.volume = 1;
        }
      }
    }

    function fixDuration() {
      var el = video;
      return new Promise(function (resolve) {
        var fin = false;
        function finish(d) {
          if (fin) return;
          fin = true;
          clearTimeout(to);
          el.removeEventListener('durationchange', check);
          el.removeEventListener('seeked', check);
          if (st.destroyed) { resolve(d); return; }
          try { el.currentTime = 0; } catch (e) { /* */ }
          var t0 = now();
          (function settle() {
            if (st.destroyed || (!el.seeking && el.currentTime < 0.5) || now() - t0 > 1500) { resolve(d); return; }
            setTimeout(settle, 20);
          })();
        }
        function check() {
          var d = el.duration;
          if (isFinite(d) && d > 0) finish(d);
        }
        var to = setTimeout(function () { finish(null); }, cfg.durationWait);
        el.addEventListener('durationchange', check);
        el.addEventListener('seeked', check);
        try { el.currentTime = 1e9; } catch (e) { finish(null); }
      });
    }

    P.load = function () {
      if (loadP) return loadP;
      if (st.destroyed) return Promise.reject(mkErr('destroyed', MSG.destroyed));
      loadP = new Promise(function (resolve, reject) {
        var env = C.envProblem('file');
        if (env) return reject(mkErr('env', env));
        if (!file || typeof file !== 'object' || typeof file.size !== 'number') return reject(mkErr('no-file', MSG.noFile));
        callHook(hooks, 'onState', 'loading');
        video = document.createElement('video');
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.playsInline = true;
        video.preload = 'auto';
        video.muted = false;
        video.volume = 1;
        try { video.disablePictureInPicture = true; video.disableRemotePlayback = true; } catch (e) { /* */ }
        holder = document.createElement('div');
        holder.style.cssText = 'position:absolute;left:0;top:0;width:2px;height:2px;overflow:hidden;pointer-events:none;';
        holder.appendChild(video);
        getVideoPark().appendChild(holder);
        P.mediaEl = video;
        try { url = URL.createObjectURL(file); } catch (e2) { return reject(mkErr('decode', MSG.decode)); }
        var meta = once(['loadedmetadata', 'error', 'emptied'], cfg.metaTimeout);
        video.src = url;
        meta.then(function (ev) {
          if (st.destroyed || ev === 'emptied') throw mkErr('destroyed', MSG.destroyed);
          if (ev === 'error') throw mkErr('decode', MSG.decode);
          if (ev === 'timeout') throw mkErr('decode', MSG.decodeSlow);
          if (!video.videoWidth || !video.videoHeight) throw mkErr('decode', MSG.decode);
          var d = video.duration;
          return isFinite(d) && d > 0 ? d : fixDuration();
        }).then(function (d) {
          if (st.destroyed) throw mkErr('destroyed', MSG.destroyed);
          P.duration = d && d > 0 ? d : null;
          P.aspect = video.videoWidth / video.videoHeight;
          P.vertical = P.aspect < 0.9;
          if (video.readyState >= 2) return 'ok';
          return once(['loadeddata', 'error'], 4000);
        }).then(function (ev) {
          if (st.destroyed) throw mkErr('destroyed', MSG.destroyed);
          if (ev === 'error') throw mkErr('decode', MSG.decode);
          route();
          if (!gain) video.volume = level;
          on('playing', function () { callHook(hooks, 'onState', 'playing'); });
          on('pause', function () { if (!video.ended) callHook(hooks, 'onState', 'paused'); });
          on('waiting', function () { callHook(hooks, 'onState', 'buffering'); });
          on('ended', function () { callHook(hooks, 'onState', 'ended'); });
          on('error', function () {
            st.errCount++; st.lastErr = mkErr('decode', MSG.decode);
            callHook(hooks, 'onError', 'decode', MSG.decode);
          });
          callHook(hooks, 'onState', 'ready');
          resolve({ duration: P.duration, aspect: P.aspect });
        }).catch(function (e) {
          reject(e && e.code ? e : mkErr('decode', MSG.decode));
        });
      });
      return loadP;
    };

    P.mount = function () { /* frames are drawn into the monitor canvas by drawFrame() */ };
    P.unmount = function () {};

    P.seek = function (t) {
      if (!video || st.destroyed) return Promise.resolve();
      var max = P.duration ? Math.max(0, P.duration - 0.04) : Infinity;
      t = clamp(num(t, 0), 0, max);
      lastT = t;
      if (Math.abs(video.currentTime - t) < 0.0005 && !video.seeking && video.readyState >= 2) return Promise.resolve();
      var p = once(['seeked'], 2500);
      try { video.currentTime = t; } catch (e) { return Promise.resolve(); }
      return p.then(function () {});
    };

    P.play = function () {
      if (!video || st.destroyed) return Promise.reject(mkErr('destroyed', MSG.destroyed));
      route();
      var el = video;
      if (!el.paused && !el.ended) return Promise.resolve();
      var t0 = el.currentTime, p;
      try { p = el.play(); } catch (e) { return Promise.reject(mkErr('play-blocked', MSG.playBlocked)); }
      return Promise.resolve(p).then(function () {
        // first frame: a frame callback, or the media clock visibly moving (max ~300 ms)
        return new Promise(function (resolve) {
          var fin = false, start = now();
          function done() { if (!fin) { fin = true; resolve(); } }
          if (typeof el.requestVideoFrameCallback === 'function') {
            try { el.requestVideoFrameCallback(done); } catch (e) { /* */ }
          }
          (function poll() {
            if (fin) return;
            if (st.destroyed || el.currentTime > t0 + 0.001 || now() - start > 300 || el.paused) { done(); return; }
            setTimeout(poll, 8);
          })();
        });
      }, function (e) {
        // pause() before playback started: the element rejects with AbortError (a cancel, not a failure)
        if (e && e.name === 'AbortError') throw mkErr('cancelled', MSG.cancelled);
        throw mkErr('play-blocked', e && e.name === 'NotSupportedError' ? MSG.decode : MSG.playBlocked);
      });
    };

    P.pause = function () { if (video) { try { video.pause(); } catch (e) { /* */ } } };
    P.playing = function () { return !!video && !video.paused && !video.ended; };

    P.time = function () {
      if (!video) return lastT;
      var t = video.currentTime || 0;
      if (!video.paused && t < lastT && lastT - t < 0.1) t = lastT;
      lastT = t;
      return t;
    };

    P.setAudio = function (lv) {
      level = clamp(num(lv, 0), 0, 1);
      if (!video || st.destroyed) return;
      route();
      if (gain) {
        if (target === level) return;
        target = level;
        // ramp time grows with the step: a full 0 <-> 1 jump takes 70 ms (no click), while the small per-frame
        // steps of a caller's own duck envelope are followed within ~15 ms
        var g = gain.gain, t = gain.context.currentTime, from = g.value;
        try {
          g.cancelScheduledValues(t);
          g.setValueAtTime(from, t);
          g.linearRampToValueAtTime(level, t + Math.max(0.015, 0.07 * Math.abs(level - from)));
        } catch (e) { g.value = level; }
      } else {
        video.muted = false;
        video.volume = level;
      }
    };

    P.setRate = function (r) {
      if (!video) return;
      r = clamp(num(r, 1), 0.5, 2);
      if (Math.abs(video.playbackRate - r) > 1e-4) video.playbackRate = r;
    };

    P.drawFrame = function (ctx, x, y, w, h) {
      if (!video || st.destroyed || video.readyState < 2 || !video.videoWidth || !ctx) return false;
      x = num(x, 0); y = num(y, 0); w = num(w, DB.W || 640); h = num(h, DB.H || 360);
      var vw = video.videoWidth, vh = video.videoHeight, s = Math.min(w / vw, h / vh);
      var dw = vw * s, dh = vh * s;
      ctx.save();
      ctx.fillStyle = '#000';
      ctx.fillRect(x, y, w, h);
      try { ctx.drawImage(video, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); } catch (e) { ctx.restore(); return false; }
      ctx.restore();
      return true;
    };

    P.destroy = function () {
      if (st.destroyed) return;
      st.destroyed = true;
      if (video) {
        try { video.pause(); } catch (e) { /* */ }
        offs.forEach(function (o) { video.removeEventListener(o[0], o[1]); });
        if (gain && DB.audio && DB.audio.disconnectMedia) DB.audio.disconnectMedia(video);
        try { video.removeAttribute('src'); video.load(); } catch (e2) { /* */ }
      }
      if (url) { try { URL.revokeObjectURL(url); } catch (e3) { /* */ } }
      if (holder && holder.parentNode) holder.parentNode.removeChild(holder);
      url = null; gain = null; video = null; holder = null; P.mediaEl = null;
    };

    return P;
  }

  /* ------------------------------------------------------------------ */
  /* shared embed plumbing (stage, mount/unmount, clock)                 */
  /* ------------------------------------------------------------------ */

  function embedBase(kind, label, vertical, hooks) {
    var P = {
      kind: kind, label: label, canCapture: false, audioControl: kind === 'tiktok' ? 'mute' : 'level',
      vertical: !!vertical, aspect: vertical ? 9 / 16 : 16 / 9, duration: null, mediaEl: null,
    };
    var st = { destroyed: false, errCount: 0, lastErr: null, built: false };
    var stage = document.createElement('div');
    stage.className = 'dbclip-embed dbclip-' + kind;
    stage.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;overflow:hidden;background:#000;pointer-events:none;';
    var box = document.createElement('div');
    box.className = 'dbclip-embed-box';
    var ro = null;

    function layout() {
      if (P.vertical) {
        box.style.cssText = 'position:absolute;top:0;bottom:0;left:50%;height:100%;transform:translateX(-50%);' +
          'aspect-ratio:9/16;pointer-events:none;';
        var h = stage.clientHeight;
        if (h > 0) box.style.width = Math.round((h * 9) / 16) + 'px';
      } else {
        box.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;';
      }
    }
    stage.appendChild(box);
    layout();
    if (typeof window.ResizeObserver === 'function') {
      try { ro = new ResizeObserver(function () { if (P.vertical) layout(); }); ro.observe(stage); } catch (e) { ro = null; }
    }

    function styleFrame(f) {
      if (!f) return;
      f.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;border:0;display:block;pointer-events:none;';
      f.setAttribute('tabindex', '-1');
      f.setAttribute('aria-hidden', 'true');
    }

    function ensureInDom() {
      if (!stage.isConnected) getPark().appendChild(stage);
    }

    var pendingHost = null;
    P.mount = function (hostEl) {
      if (st.destroyed || !hostEl || typeof hostEl.appendChild !== 'function') return;
      pendingHost = null;
      stage.style.visibility = '';
      if (stage.parentNode === hostEl) { layout(); return; }
      var live = st.built && stage.isConnected;
      if (live && typeof hostEl.moveBefore === 'function' && hostEl.isConnected) {
        try { hostEl.moveBefore(stage, null); layout(); return; } catch (e) { /* fall through */ }
      }
      // a player is starting up and this browser can't move it without reloading it: move it once it is ready
      if (st.built && typeof P._busy === 'function' && P._busy()) { pendingHost = hostEl; return; }
      hostEl.appendChild(stage);
      layout();
      if (st.built && typeof P._rebuild === 'function') P._rebuild();
    };
    /** Called by the provider when a load / rebuild settles: carry out a deferred mount (or drop it on failure). */
    P._afterReady = function (failed) {
      var h = pendingHost;
      pendingHost = null;
      if (h && !failed && !st.destroyed) P.mount(h);
    };

    P.unmount = function () {
      pendingHost = null;
      if (st.destroyed || !stage.parentNode) return;
      var pk = getPark();
      if (stage.parentNode === pk) return;
      try { P.pause(); } catch (e) { /* */ }
      if (st.built && typeof pk.moveBefore === 'function' && stage.isConnected) {
        try { pk.moveBefore(stage, null); return; } catch (e2) { /* fall through */ }
      }
      if (!st.built) { pk.appendChild(stage); return; }
      // moving it would reload the player: leave it where it is, hidden, until the next mount()
      stage.style.visibility = 'hidden';
    };

    P.drawFrame = function () { return false; };
    P.setRate = function () {};

    /** Interpolating clock over coarse position reports: report(t) feeds it, get(playing) reads a smooth, mostly monotonic time. */
    function Clock() {
      var raw = 0, rawAt = 0, out = 0, pend = null, frozen = null, playAt = 0;
      this.report = function (v) { if (v !== raw) { raw = v; rawAt = now(); } };
      this.startPlaying = function (v) { raw = v; rawAt = now(); playAt = rawAt; frozen = null; };
      this.freeze = function (v) { frozen = v; };
      this.unfreeze = function () { frozen = null; };
      this.seekTo = function (t) { pend = { t: t, at: now() }; out = t; frozen = null; };
      this.get = function (playing) {
        var t = now(), est = raw;
        if (playing) est = raw + Math.min(1.0, (t - rawAt) / 1000);
        if (pend) {
          var near = playing ? raw >= pend.t - 0.3 && raw <= pend.t + 0.75 + Math.max(0, (t - Math.max(pend.at, playAt)) / 1000) :
            Math.abs(raw - pend.t) < 0.6;
          if (near || t - pend.at > 2500) pend = null;
          else est = pend.t + (playing ? Math.min(2.5, Math.max(0, (t - Math.max(pend.at, playAt)) / 1000)) : 0);
        }
        if (frozen != null) est = frozen;
        else if (playing && est < out && out - est < 0.3) est = out;
        out = est;
        return est;
      };
      this.last = function () { return out; };
    }

    P._st = st;
    P._stage = stage;
    P._box = box;
    P._layout = layout;
    P._styleFrame = styleFrame;
    P._ensureInDom = ensureInDom;
    P._Clock = Clock;
    P._waiters = new Waiters(st);
    P._fail = function (e, loading) {
      st.errCount++;
      st.lastErr = e;
      P._waiters.notify();
      if (!loading) callHook(hooks, 'onError', e.code, e.message);
    };
    P._destroyBase = function () {
      st.destroyed = true;
      if (ro) { try { ro.disconnect(); } catch (e) { /* */ } }
      if (stage.parentNode) stage.parentNode.removeChild(stage);
      P._waiters.notify();
    };
    return P;
  }

  /* ------------------------------------------------------------------ */
  /* YouTube (official IFrame Player API)                                */
  /* ------------------------------------------------------------------ */

  var ytApiP = null;
  function loadYTApi() {
    if (window.YT && typeof window.YT.Player === 'function' && (window.YT.loaded === 1 || window.YT.loaded === undefined)) {
      return Promise.resolve(window.YT);
    }
    if (ytApiP) return ytApiP;
    ytApiP = new Promise(function (resolve, reject) {
      var fin = false, script = null, poll = null, to = null;
      function ok() {
        return window.YT && typeof window.YT.Player === 'function' && window.YT.loaded !== 0;
      }
      function finish(err) {
        if (fin) return;
        fin = true;
        clearTimeout(to);
        clearInterval(poll);
        if (err) {
          ytApiP = null;
          if (script && script.parentNode && !(window.YT && window.YT.Player)) script.parentNode.removeChild(script);
          reject(err);
        } else resolve(window.YT);
      }
      var prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (typeof prev === 'function') { try { prev.apply(this, arguments); } catch (e) { /* not ours */ } }
        if (ok()) finish(null);
      };
      poll = setInterval(function () { if (ok()) finish(null); }, 200);
      to = setTimeout(function () { finish(mkErr('yt-offline', MSG.ytOffline)); }, cfg.apiTimeout);
      var existing = document.querySelector('script[src="' + YT_API + '"]');
      if (!existing) {
        script = document.createElement('script');
        script.src = YT_API;
        script.async = true;
        script.onerror = function () { finish(mkErr('yt-offline', MSG.ytOffline)); };
        (document.head || document.documentElement).appendChild(script);
      }
    });
    return ytApiP;
  }

  function ytError(code) {
    code = +code;
    var m = code === 2 ? MSG.yt2 : code === 5 ? MSG.yt5 : code === 100 ? MSG.yt100 :
      code === 101 || code === 150 ? MSG.ytEmbed : code === 153 ? MSG.yt153 : MSG.ytOther;
    var e = mkErr('yt-' + (isFinite(code) ? code : 'error'), m);
    e.ytCode = code;
    return e;
  }

  function youtubeProvider(source, hooks) {
    var id = String(source.id);
    var feat = featured(id);
    var vertical = !!(source.vertical || source.shorts || (feat && feat.vertical));
    var P = embedBase('youtube', 'YouTube', vertical, hooks);
    var st = P._st, W = P._waiters, clock = new P._Clock();
    var player = null, ready = false, state = -1, quiet = 0, loadP = null, loading = false, readyP = null;
    var level = 1, sentVol = null, sentMute = null, changes = 0, rebuilding = false, endBuild = null;
    var playGen = 0; // bumped by play(), pause() and destroy(): an older play() rejects with 'cancelled'
    P.videoId = id;
    P._busy = function () { return loading || rebuilding; };

    function cur() {
      if (!player || !ready) return clock.last();
      var v;
      try { v = +player.getCurrentTime(); } catch (e) { v = NaN; }
      return isFinite(v) && v >= 0 ? v : clock.last();
    }
    function emit(s) { if (s && !quiet && !loading) callHook(hooks, 'onState', s); }

    function onState(s) {
      s = +s;
      var prev = state;
      state = s;
      changes++;
      if (s === 1) clock.startPlaying(cur());
      if (s === 2 || s === 0 || s === 5 || s === -1) clock.unfreeze();
      // (pause() already said 'paused' when it asked the player to pause)
      if (!(s === 2 && prev === 2)) emit(s === 1 ? 'playing' : s === 2 ? 'paused' : s === 3 ? 'buffering' : s === 0 ? 'ended' : null);
      W.notify();
    }

    function applyAudio(force) {
      if (!player || !ready || quiet) return;
      var vol = Math.round(level * 100), mute = vol <= 0;
      try {
        if (force || mute !== sentMute) { if (mute) player.mute(); else player.unMute(); sentMute = mute; }
        if (!mute && (force || vol !== sentVol)) { player.setVolume(vol); sentVol = vol; }
      } catch (e) { /* player gone */ }
    }

    function build() {
      return loadYTApi().then(function (YT) {
        if (st.destroyed) throw mkErr('destroyed', MSG.destroyed);
        P._ensureInDom();
        while (P._box.firstChild) P._box.removeChild(P._box.firstChild);
        var holder = document.createElement('div');
        P._box.appendChild(holder);
        ready = false;
        state = -1;
        sentVol = sentMute = null;
        st.built = true;
        return new Promise(function (resolve, reject) {
          var fin = false;
          var to = setTimeout(function () { end(mkErr('yt-timeout', MSG.ytSlow)); }, cfg.readyTimeout);
          function end(err) {
            if (fin) return;
            fin = true;
            clearTimeout(to);
            if (endBuild === end) endBuild = null;
            if (err) reject(err); else resolve();
          }
          endBuild = end;
          var me;
          try {
            me = player = new YT.Player(holder, {
              width: '100%', height: '100%', videoId: id, host: YT_HOST,
              playerVars: {
                controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0, modestbranding: 1,
                cc_load_policy: 0, origin: window.location.origin, enablejsapi: 1,
              },
              events: {
                onReady: function () {
                  if (player !== me || st.destroyed) return;
                  ready = true;
                  P._styleFrame(P._box.querySelector('iframe'));
                  applyAudio(true);
                  end(null);
                  W.notify();
                },
                onStateChange: function (ev) { if (player === me) onState(ev && ev.data); },
                onError: function (ev) {
                  if (player !== me) return;
                  var e = ytError(ev && ev.data);
                  end(e);
                  P._fail(e, loading);
                },
              },
            });
          } catch (e) {
            end(mkErr('yt-5', MSG.yt5));
            return;
          }
          P._styleFrame(P._box.querySelector('iframe'));
        });
      });
    }

    function getDuration() {
      var d = 0;
      try { d = +player.getDuration(); } catch (e) { d = 0; }
      return isFinite(d) && d > 0 ? d : 0;
    }

    /** Show a still frame at t from a never-played / cued / ended player: muted play, pause, seek. */
    function primeAt(t) {
      quiet++;
      try { player.mute(); sentMute = true; player.seekTo(t, true); player.playVideo(); } catch (e) { /* */ }
      return W.wait(function () { return state === 1 || state === 2; }, 2500).then(function () {
        try { player.pauseVideo(); player.seekTo(t, true); } catch (e) { /* */ }
        return W.wait(function () { return state === 2 && Math.abs(cur() - t) < 0.6; }, 1200);
      }).then(function () {
        quiet--;
        clock.seekTo(t);
        applyAudio(true);
      }, function (e) { quiet--; throw e; });
    }

    function whenReady() {
      if (st.destroyed) return Promise.reject(mkErr('destroyed', MSG.destroyed));
      if (!readyP) return P.load().then(function () { return readyP; });
      return readyP;
    }

    P.load = function () {
      if (loadP) return loadP;
      if (st.destroyed) return Promise.reject(mkErr('destroyed', MSG.destroyed));
      loading = true;
      callHook(hooks, 'onState', 'loading');
      loadP = new Promise(function (resolve, reject) {
        var env = C.envProblem('youtube');
        if (env) { reject(mkErr('env', env)); return; }
        if (!YT_ID.test(id)) { reject(ytError(2)); return; }
        readyP = build();
        readyP.then(function () {
          // a muted priming play: shows the first frame instead of YouTube's title card, makes getDuration()
          // available for every video, and surfaces "can't be embedded / removed" errors now, not mid-dub
          return primeAt(0);
        }).then(function () {
          return W.wait(function () { return getDuration() > 0; }, 4000);
        }).then(function (has) {
          if (!has) throw mkErr('yt-duration', MSG.ytNoDuration);
          P.duration = getDuration();
          loading = false;
          callHook(hooks, 'onState', 'ready');
          resolve({ duration: P.duration, aspect: P.aspect });
          P._afterReady(false);
        }).catch(function (e) {
          loading = false;
          reject(e && e.code ? e : mkErr('yt-5', MSG.yt5));
          P._afterReady(true);
        });
      });
      return loadP;
    };

    P._rebuild = function () {
      if (st.destroyed || !st.built) return;
      var t = clock.last();
      try { if (player) player.destroy(); } catch (e) { /* */ }
      player = null;
      ready = false;
      rebuilding = true;
      readyP = build().then(function () {
        if (t > 0.05 || P.duration) return primeAt(Math.max(0, t));
      });
      readyP.then(function () { rebuilding = false; P._afterReady(false); }, function (e) {
        rebuilding = false;
        P._afterReady(true);
        if (e && e.code !== 'destroyed') callHook(hooks, 'onError', e.code, e.message);
      });
    };

    P.seek = function (t) {
      return whenReady().then(function () {
        var max = P.duration ? Math.max(0, P.duration - 0.05) : Infinity;
        t = clamp(num(t, 0), 0, max);
        clock.seekTo(t);
        if (state === 1 || state === 3) {
          try { player.seekTo(t, true); } catch (e) { /* */ }
          return W.wait(function () { var c = cur(); return c >= t - 0.3 && c < t + 1.2; }, 1500);
        }
        if (state === 2) {
          // paused: YouTube stays paused and shows the frame; done on the next state change or position report
          var c0 = changes;
          try { player.seekTo(t, true); } catch (e2) { /* */ }
          return W.wait(function () { return changes > c0 || Math.abs(cur() - t) < 0.25; }, 1200);
        }
        return primeAt(t);
      }).then(function () {}, function () { /* best effort: errors reach hooks.onError / play() */ });
    };

    P.play = function () {
      var gen = ++playGen;
      return whenReady().then(function () {
        if (gen !== playGen) throw mkErr('cancelled', MSG.cancelled);
        clock.unfreeze();
        if (state === 1) return true;
        applyAudio(true);
        try { player.playVideo(); } catch (e) { /* */ }
        return W.wait(function () { return gen !== playGen || state === 1; }, cfg.playTimeout);
      }).then(function (ok) {
        // paused (or superseded) while starting: settle now, like a media element's AbortError
        if (gen !== playGen) throw mkErr('cancelled', MSG.cancelled);
        if (!ok) throw mkErr('yt-play', MSG.ytPlay);
      });
    };

    P.pause = function () {
      playGen++;
      W.notify();
      if (!player || !ready) return;
      if (state === 1 || state === 3) clock.freeze(P.time());
      try { player.pauseVideo(); } catch (e) { /* */ }
      // stop claiming to play now, not when the player's (asynchronous) state report arrives: a quick
      // pause-then-play must not read as "still playing" (and play() must send playVideo again)
      if (state === 1 || state === 3) { state = 2; emit('paused'); }
    };

    P.playing = function () { return !!player && ready && state === 1; };

    P.time = function () {
      if (player && ready) clock.report(cur());
      return clock.get(state === 1);
    };

    P.setAudio = function (lv) {
      level = clamp(num(lv, 0), 0, 1);
      applyAudio(false);
    };

    P.destroy = function () {
      if (st.destroyed) return;
      playGen++;
      try { if (player) { player.stopVideo && player.stopVideo(); player.destroy(); } } catch (e) { /* */ }
      player = null;
      ready = false;
      P._destroyBase();
      if (endBuild) endBuild(mkErr('destroyed', MSG.destroyed));
    };

    return P;
  }

  /* ------------------------------------------------------------------ */
  /* TikTok (official embed player v1, postMessage protocol)             */
  /* ------------------------------------------------------------------ */

  function tiktokProvider(source, hooks) {
    var id = String(source.id);
    var P = embedBase('tiktok', 'TikTok', true, hooks);
    var st = P._st, W = P._waiters, clock = new P._Clock();
    var iframe = null, state = -1, ct = 0, dur = 0, ticks = 0, lastTickAt = 0, playerReady = false;
    var primed = false, loading = false, loadP = null, readyP = null, kickTimer = null, quiet = 0;
    var wantMuted = false, sentMuted = null, reportedMuted = null, pauseSentAt = 0, rebuilding = false;
    // playback evidence: a report of state 1, or a run of time reports that advance with the wall clock.
    // A time report after a seek (the player tells where it landed, also while paused) is not playback.
    var seekSentAt = 0, progRun = 0, progressAt = 0, playReportAt = 0, playGen = 0, buildFailed = false;
    P.videoId = id;
    P._busy = function () { return loading || rebuilding; };

    function send(type, value) {
      if (!iframe || !iframe.contentWindow) return;
      var msg = { type: type, 'x-tiktok-player': true };
      if (value !== undefined) msg.value = value;
      try { iframe.contentWindow.postMessage(msg, TT_ORIGIN); } catch (e) { /* frame gone */ }
    }
    function emit(s) { if (s && !quiet && !loading) callHook(hooks, 'onState', s); }

    function setState(s) {
      if (s === state) return;
      state = s;
      // (a clock frozen by pause() stays frozen until the player reports where it stopped)
      if (s === 1) clock.startPlaying(ct);
      emit(s === 1 ? 'playing' : s === 2 ? 'paused' : s === 3 ? 'buffering' : s === 0 ? 'ended' : null);
    }
    /** Recent proof that the video really moves (not just a state we assumed). */
    function moving(ms) { return now() - Math.max(progressAt, playReportAt) < ms; }

    function onMessage(ev) {
      if (ev.origin !== TT_ORIGIN) return;
      if (!iframe || ev.source !== iframe.contentWindow) return;
      var d = ev.data;
      if (typeof d === 'string') {
        if (d.length > 20000 || d.charAt(0) !== '{') return;
        try { d = JSON.parse(d); } catch (e) { return; }
      }
      if (!d || typeof d !== 'object' || d['x-tiktok-player'] !== true) return;
      var type = d.type, v = d.value;
      if (typeof type !== 'string') return;
      if (type === 'onPlayerReady') {
        playerReady = true;
        kick();
      } else if (type === 'onStateChange') {
        var s = +(v && typeof v === 'object' ? v.state : v);
        if (s === -1 || s === 0 || s === 1 || s === 2 || s === 3) {
          if (s === 1) playReportAt = now();
          else progRun = 0;
          setState(s);
        }
      } else if (type === 'onCurrentTime') {
        if (!v || typeof v !== 'object') return;
        var c = +v.currentTime, du = +v.duration;
        if (isFinite(du) && du > 0 && du < 86400) dur = du;
        if (isFinite(c) && c >= 0 && c < 86400) {
          var prev = ct, t = now(), prevAt = lastTickAt;
          ct = c;
          ticks++;
          // a report counts as playback only if it and the one before it came after the last seek, and the
          // video moved about as far as the wall clock did (a seek while paused also sends a report)
          var dc = c - prev, dt = (t - prevAt) / 1000;
          var prog = ticks > 1 && prevAt > seekSentAt && dc > 0.005 && dc < 1.6 && Math.abs(dc - dt) < 0.25 + 0.1 * dt;
          progRun = prog ? progRun + 1 : 0;
          if (progRun >= 2) {
            progressAt = t;
            // no state report but the video keeps moving: it is playing (unless we just asked it to pause)
            if (state !== 1 && t - pauseSentAt > 600) setState(1);
          }
          lastTickAt = t;
          clock.report(c);
          if (state !== 1 && state !== 3) clock.unfreeze(); // where it really stopped
        }
      } else if (type === 'onMute') {
        reportedMuted = !!(v && typeof v === 'object' ? v.muted : v);
      } else if (type === 'onError') {
        var e = mkErr('tt-error', MSG.ttError);
        P._fail(e, loading || !primed);
      } else return;
      W.notify();
    }
    window.addEventListener('message', onMessage);

    function kick() {
      if (primed || kickTimer || st.destroyed || buildFailed) return;
      (function again() {
        if (primed || st.destroyed || buildFailed) { kickTimer = null; return; }
        send('mute');
        send('play');
        kickTimer = setTimeout(again, 800);
      })();
    }

    function applyAudio(force) {
      if (!primed || quiet) return;
      if (force || wantMuted !== sentMuted) { send(wantMuted ? 'mute' : 'unMute'); sentMuted = wantMuted; }
    }

    /** Create the iframe and do the startup dance: mute + play until time arrives, then pause + seek to `start`. */
    function build(start) {
      P._ensureInDom();
      while (P._box.firstChild) P._box.removeChild(P._box.firstChild);
      primed = false; playerReady = false; state = -1; ticks = 0; dur = dur || 0; sentMuted = null;
      buildFailed = false; progRun = 0; progressAt = 0; playReportAt = 0;
      if (kickTimer) { clearTimeout(kickTimer); kickTimer = null; }
      iframe = document.createElement('iframe');
      iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media');
      iframe.setAttribute('title', 'TikTok video player');
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      P._styleFrame(iframe);
      iframe.addEventListener('load', function () { setTimeout(kick, 300); });
      iframe.src = TT_PLAYER + encodeURIComponent(id) + '?' + TT_PARAMS;
      P._box.appendChild(iframe);
      st.built = true;
      quiet++;
      var t0Ticks = ticks;
      return W.wait(function () { return ticks > t0Ticks && dur > 0; }, cfg.ttTimeout).then(function (ok) {
        if (!ok) throw mkErr('tt-timeout', MSG.ttSlow);
        primed = true;
        if (kickTimer) { clearTimeout(kickTimer); kickTimer = null; }
        pauseSentAt = seekSentAt = now();
        progRun = 0;
        send('pause');
        send('seekTo', start);
        clock.seekTo(start);
        return W.wait(function () { return state === 2 || state === -1; }, 800);
      }).then(function () {
        quiet--;
        if (state === 1 || state === 3) setState(2);
        progressAt = playReportAt = 0;
        applyAudio(true);
      }, function (e) {
        quiet--;
        // stop the startup dance: no more mute + play into a player that may still wake up later
        buildFailed = true;
        if (kickTimer) { clearTimeout(kickTimer); kickTimer = null; }
        send('pause');
        throw e;
      });
    }

    function whenReady() {
      if (st.destroyed) return Promise.reject(mkErr('destroyed', MSG.destroyed));
      if (!readyP) return P.load().then(function () { return readyP; });
      return readyP;
    }

    P.load = function () {
      if (loadP) return loadP;
      if (st.destroyed) return Promise.reject(mkErr('destroyed', MSG.destroyed));
      loading = true;
      callHook(hooks, 'onState', 'loading');
      loadP = new Promise(function (resolve, reject) {
        var env = C.envProblem('tiktok');
        if (env) { reject(mkErr('env', env)); return; }
        if (!TT_ID.test(id)) { reject(mkErr('tt-error', MSG.ttError)); return; }
        readyP = build(0);
        readyP.then(function () {
          P.duration = dur;
          loading = false;
          callHook(hooks, 'onState', 'ready');
          resolve({ duration: dur, aspect: P.aspect });
          P._afterReady(false);
        }, function (e) {
          loading = false;
          reject(e && e.code ? e : mkErr('tt-error', MSG.ttError));
          P._afterReady(true);
        });
      });
      return loadP;
    };

    P._rebuild = function () {
      if (st.destroyed || !st.built) return;
      var t = Math.max(0, clock.last());
      rebuilding = true;
      readyP = build(t);
      readyP.then(function () { rebuilding = false; P._afterReady(false); }, function (e) {
        rebuilding = false;
        P._afterReady(true);
        if (e && e.code !== 'destroyed') callHook(hooks, 'onError', e.code, e.message);
      });
    };

    P.seek = function (t) {
      return whenReady().then(function () {
        var max = dur ? Math.max(0, dur - 0.05) : Infinity;
        t = clamp(num(t, 0), 0, max);
        clock.seekTo(t);
        var n0 = ticks;
        seekSentAt = now();
        progRun = 0;
        send('seekTo', t);
        return W.wait(function () {
          return ticks > n0 && (state === 1 ? ct >= t - 0.3 && ct < t + 1.5 : Math.abs(ct - t) < 0.6);
        }, 1500);
      }).then(function () {}, function () { /* best effort: errors reach hooks.onError / play() */ });
    };

    P.play = function () {
      var gen = ++playGen, sentAt = 0;
      return whenReady().then(function () {
        if (gen !== playGen) throw mkErr('cancelled', MSG.cancelled);
        clock.unfreeze();
        // trust "playing" only with recent proof; otherwise (re)send play: harmless if it already plays
        if (state === 1 && moving(700)) return true;
        applyAudio(true);
        sentAt = now();
        send('play');
        return W.wait(function () { return gen !== playGen || playReportAt > sentAt || progressAt > sentAt; }, cfg.playTimeout);
      }).then(function (ok) {
        // paused (or superseded) while starting: settle now, like a media element's AbortError
        if (gen !== playGen) throw mkErr('cancelled', MSG.cancelled);
        if (!ok) throw mkErr('tt-play', MSG.ttPlay);
        if (state !== 1 && sentAt && progressAt > sentAt && playReportAt <= sentAt) setState(1);
      });
    };

    P.pause = function () {
      playGen++;
      if (!iframe) { W.notify(); return; }
      if (state === 1 || state === 3) clock.freeze(P.time());
      pauseSentAt = now();
      progRun = 0;
      send('pause');
      // a player that is already paused sends no state report: don't wait for one to stop believing it plays
      if (state === 1 || state === 3) setState(2);
      W.notify();
    };

    P.playing = function () { return state === 1; };

    P.time = function () { return clock.get(state === 1); };

    P.setAudio = function (lv) {
      wantMuted = clamp(num(lv, 0), 0, 1) < 0.5;
      applyAudio(false);
    };

    P.muted = function () { return reportedMuted == null ? sentMuted : reportedMuted; };

    P.destroy = function () {
      if (st.destroyed) return;
      playGen++;
      if (kickTimer) { clearTimeout(kickTimer); kickTimer = null; }
      send('pause');
      window.removeEventListener('message', onMessage);
      if (iframe) { try { iframe.src = 'about:blank'; } catch (e) { /* */ } }
      iframe = null;
      P._destroyBase();
    };

    return P;
  }

  /* ------------------------------------------------------------------ */

  C.createProvider = function (source, hooks) {
    if (!source || typeof source !== 'object') throw mkErr('bad-source', MSG.badSource);
    hooks = hooks && typeof hooks === 'object' ? hooks : {};
    if (source.kind === 'file') return fileProvider(source, hooks);
    if (source.kind === 'youtube') return youtubeProvider(source, hooks);
    if (source.kind === 'tiktok') return tiktokProvider(source, hooks);
    throw mkErr('bad-source', MSG.badSource);
  };

  C._delay = delay;
})();
