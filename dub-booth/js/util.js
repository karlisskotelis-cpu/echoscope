/* DUB BOOTH — shared utilities and the scene registry. Loaded first. */
(function () {
  'use strict';
  var DB = (window.DB = window.DB || {});

  DB.W = 640;
  DB.H = 360;
  DB.MUSIC_STYLES = ['soap', 'space', 'nature', 'noir', 'cooking', 'fantasy'];
  DB.SFX_TYPES = ['thud', 'whoosh', 'crash', 'ding', 'boing', 'thunder', 'zap', 'pop', 'alarm', 'splash', 'sizzle', 'door'];
  DB.TIMBRES = ['warm', 'bright', 'gruff', 'robot', 'squeak', 'breathy'];

  var U = (DB.util = {});

  U.clamp = function (v, a, b) {
    if (a === undefined) a = 0;
    if (b === undefined) b = 1;
    return v < a ? a : v > b ? b : v;
  };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };
  U.invLerp = function (a, b, v) { return b === a ? 0 : (v - a) / (b - a); };
  U.remap = function (v, a, b, c, d) { return U.lerp(c, d, U.clamp(U.invLerp(a, b, v))); };
  U.smooth = function (t) { t = U.clamp(t); return t * t * (3 - 2 * t); };
  U.easeOut = function (t) { t = U.clamp(t); return 1 - Math.pow(1 - t, 3); };
  U.easeIn = function (t) { t = U.clamp(t); return t * t * t; };
  U.easeInOut = function (t) { t = U.clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  U.easeOutBack = function (t) {
    t = U.clamp(t);
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  /** 0→1 over [a,b] with smoothstep; handy for keyframing scenes: U.ramp(t, 3, 4). */
  U.ramp = function (t, a, b) { return U.smooth(U.invLerp(a, b, t)); };
  /** Triangle pulse 0→1→0 centred in [a,b]. */
  U.pulse = function (t, a, b) {
    if (t <= a || t >= b) return 0;
    var m = (a + b) / 2;
    return t < m ? U.smooth((t - a) / (m - a)) : U.smooth((b - t) / (b - m));
  };

  /** Deterministic 32-bit hash of a string or number. */
  U.hash = function (x) {
    var s = String(x), h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15;
    return h >>> 0;
  };
  /** Seeded PRNG (mulberry32). Returns a function producing floats in [0,1). */
  U.rng = function (seed) {
    var a = (typeof seed === 'number' ? seed : U.hash(seed)) >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  /** Deterministic value in [0,1) for integer cell i and seed. */
  U.rand1 = function (i, seed) {
    return U.hash((seed || 0) * 7919 + i * 104729 + 17) / 4294967296;
  };
  /** Smooth 1-D value noise in [0,1]. Pure function of (x, seed). */
  U.noise1 = function (x, seed) {
    var i = Math.floor(x), f = x - i;
    var a = U.rand1(i, seed || 0), b = U.rand1(i + 1, seed || 0);
    return U.lerp(a, b, U.smooth(f));
  };

  U.fmtTime = function (sec) {
    sec = Math.max(0, sec);
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  };

  U.store = {
    get: function (key, fallback) {
      try {
        var v = window.localStorage.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    },
    remove: function (key) {
      try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
    },
  };

  /* ---------------- Scene registry ---------------- */

  DB.scenes = [];

  function warn(id, msg) {
    if (window.console) console.warn('[DUB BOOTH] scene "' + id + '": ' + msg);
  }

  /** Validate and register a scene definition (see SPEC "Scene API"). */
  DB.registerScene = function (def) {
    if (!def || !def.id || typeof def.draw !== 'function') {
      warn(def && def.id, 'missing id or draw(); skipped');
      return;
    }
    if (DB.scenes.some(function (s) { return s.id === def.id; })) {
      warn(def.id, 'duplicate id; skipped');
      return;
    }
    def.lines = (def.lines || []).slice().sort(function (a, b) { return a.start - b.start; });
    def.sfx = (def.sfx || []).slice().sort(function (a, b) { return a.t - b.t; });
    def.cast = def.cast || {};
    def.order = def.order == null ? 99 : def.order;
    def.difficulty = def.difficulty || 1;
    def.palette = def.palette || ['#ffb347', '#2a1d14', '#f4ecd8'];
    if (DB.MUSIC_STYLES.indexOf(def.music) < 0) def.music = null;
    for (var i = 0; i < def.lines.length; i++) {
      var L = def.lines[i];
      if (!def.cast[L.who]) warn(def.id, 'line ' + i + ' speaker "' + L.who + '" not in cast');
      if (!(L.end > L.start)) warn(def.id, 'line ' + i + ' has end <= start');
      if (i > 0 && L.start - def.lines[i - 1].end < 0.6) warn(def.id, 'line ' + i + ' starts < 0.6 s after the previous line');
    }
    if (def.lines.length && def.lines[0].start < 2.2) warn(def.id, 'first line starts before 2.2 s');
    if (def.lines.length && def.lines[def.lines.length - 1].end > def.duration - 1.2) warn(def.id, 'last line ends within 1.2 s of the end');
    for (var j = 0; j < def.sfx.length; j++) {
      if (DB.SFX_TYPES.indexOf(def.sfx[j].type) < 0) warn(def.id, 'unknown sfx type "' + def.sfx[j].type + '"');
    }
    Object.keys(def.cast).forEach(function (k) {
      var c = def.cast[k];
      c.id = k;
      c.voice = c.voice || {};
      c.voice.pitch = c.voice.pitch || 160;
      c.voice.rate = c.voice.rate || 6.5;
      if (DB.TIMBRES.indexOf(c.voice.timbre) < 0) c.voice.timbre = 'warm';
    });
    DB.scenes.push(def);
    DB.scenes.sort(function (a, b) { return a.order - b.order; });
  };

  DB.getScene = function (id) {
    for (var i = 0; i < DB.scenes.length; i++) if (DB.scenes[i].id === id) return DB.scenes[i];
    return null;
  };

  /** Index of the line active at scene time t, or -1. */
  DB.lineAt = function (scene, t) {
    for (var i = 0; i < scene.lines.length; i++) {
      var L = scene.lines[i];
      if (t >= L.start && t < L.end) return i;
    }
    return -1;
  };
})();
