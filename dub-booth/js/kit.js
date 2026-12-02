/* DUB BOOTH — drawing kit shared by all scenes.
 * Everything here is a pure function of its arguments (no hidden state), so scenes stay
 * seekable. Coordinates are in the 640x360 logical scene space.
 */
(function () {
  'use strict';
  var DB = (window.DB = window.DB || {});
  var U = DB.util;
  var K = (DB.kit = {});

  K.INK = '#1b1420';

  /* ---------------- small helpers ---------------- */

  K.roundRect = function (ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  /** Fill a rect with a vertical gradient. stops: ['#a','#b',...] or [[0,'#a'],[1,'#b']]. */
  K.vgrad = function (ctx, x, y, w, h, stops) {
    var g = ctx.createLinearGradient(0, y, 0, y + h);
    for (var i = 0; i < stops.length; i++) {
      var s = stops[i];
      if (typeof s === 'string') g.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), s);
      else g.addColorStop(s[0], s[1]);
    }
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  };

  /** Fill + ink outline the current path. */
  K.fillInk = function (ctx, fill, lw) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.lineWidth = lw || 3;
    ctx.strokeStyle = K.INK;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  };

  K.ellipse = function (ctx, x, y, rx, ry, rot) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot || 0, 0, Math.PI * 2);
  };

  /** Shade a hex colour: amt in [-1,1] (negative = darker). */
  K.shade = function (hex, amt) {
    var c = hex.replace('#', '');
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    var n = parseInt(c, 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    function f(v) {
      v = amt < 0 ? v * (1 + amt) : v + (255 - v) * amt;
      return Math.round(U.clamp(v, 0, 255));
    }
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  };

  /* ---------------- animation helpers ---------------- */

  /**
   * Scripted mouth openness for a line window [start, end] at time t (0..1).
   * Syllable-like chatter with a soft attack/release; 0 outside the window.
   */
  K.mouthFlap = function (t, start, end, seed) {
    if (t < start || t > end) return 0;
    var env = U.clamp((t - start) / 0.06) * U.clamp((end - t) / 0.08);
    var sd = seed || 1;
    var rate = 6.5 + U.rand1(3, sd) * 2.5; // syllables per second
    var ph = (t - start) * rate;
    var k = Math.floor(ph), f = ph - k;
    var peak = 0.45 + 0.55 * U.rand1(k, sd); // each syllable opens a different amount
    var shape = Math.sin(Math.PI * f);
    return U.clamp(env * peak * (0.15 + 0.85 * shape));
  };

  /** Mouth openness for a character from the engine state, with optional scripted fallback. */
  K.mouthOf = function (s, id) {
    return (s && s.mouth && s.mouth[id]) || 0;
  };

  /** Eyelid closure 0..1 (1 = shut). Blinks every few seconds, deterministic. */
  K.blink = function (t, seed) {
    var sd = seed || 7;
    var period = 2.6 + U.rand1(1, sd) * 2.4;
    var k = Math.floor((t + U.rand1(2, sd) * period) / period);
    var local = (t + U.rand1(2, sd) * period) - k * period;
    var at = period * (0.3 + 0.5 * U.rand1(k, sd));
    var d = Math.abs(local - at);
    return d < 0.07 ? 1 - d / 0.07 : 0;
  };

  /** Gentle idle bob in px. */
  K.bob = function (t, seed, amp) {
    return Math.sin(t * 2.1 + (seed || 0)) * (amp == null ? 1.2 : amp);
  };

  /** Camera shake offset {x,y} for a hit at `start` lasting `dur` seconds. */
  K.shake = function (t, start, dur, amp) {
    if (t < start || t > start + dur) return { x: 0, y: 0 };
    var k = 1 - (t - start) / dur;
    var a = (amp || 6) * k * k;
    return {
      x: (U.noise1(t * 40, 11) - 0.5) * 2 * a,
      y: (U.noise1(t * 40, 23) - 0.5) * 2 * a,
    };
  };

  /* ---------------- camera ---------------- */

  /**
   * Keyframed camera. shots = [{t, z, x, y, cut}] sorted by t; (x,y) is the point of the
   * 640x360 set shown at the frame centre, z the zoom (>= 1). cut:true = hard cut at that key,
   * otherwise eases in from the previous key. Returns {z, x, y}.
   */
  K.cameraAt = function (shots, t) {
    var a = shots[0], b = null;
    for (var i = 0; i < shots.length; i++) {
      if (shots[i].t <= t) a = shots[i];
      else { b = shots[i]; break; }
    }
    if (!b || b.cut) return { z: a.z, x: a.x, y: a.y };
    var k = U.easeInOut(U.invLerp(a.t, b.t, t));
    return { z: U.lerp(a.z, b.z, k), x: U.lerp(a.x, b.x, k), y: U.lerp(a.y, b.y, k) };
  };

  /**
   * Apply a camera (and optional shake {x,y}) to ctx. The view is clamped so it never shows
   * anything outside the 640x360 set. Call inside ctx.save()/restore().
   */
  K.applyCamera = function (ctx, cam, shake) {
    var sx = shake ? shake.x || 0 : 0, sy = shake ? shake.y || 0 : 0;
    var ax = Math.abs(sx), ay = Math.abs(sy);
    // While shaking, zoom in just enough (and keep the centre far enough from the set edges) that
    // the shaken frame still shows only the set, never the bare canvas behind it.
    var z = Math.max(1, cam.z || 1, 1 + 2 * Math.max(ax / DB.W, ay / DB.H));
    var hw = (DB.W / 2 + ax) / z, hh = (DB.H / 2 + ay) / z;
    var x = U.clamp(cam.x, hw, DB.W - hw), y = U.clamp(cam.y, hh, DB.H - hh);
    ctx.translate(DB.W / 2 + sx, DB.H / 2 + sy);
    ctx.scale(z, z);
    ctx.translate(-x, -y);
  };

  /* ---------------- atmosphere ---------------- */

  /** Diagonal rain streaks. opts: {count, angle, speed, len, color, seed, alpha} */
  K.rain = function (ctx, t, opts) {
    var o = opts || {};
    var n = o.count || 120, ang = o.angle == null ? 0.25 : o.angle, sp = o.speed || 520, len = o.len || 18;
    var sd = o.seed || 5;
    ctx.save();
    ctx.strokeStyle = o.color || 'rgba(190,210,255,0.45)';
    ctx.lineWidth = o.width || 1.2;
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    ctx.beginPath();
    var dx = Math.sin(ang), dy = Math.cos(ang);
    var span = DB.H + 80;
    for (var i = 0; i < n; i++) {
      var x0 = U.rand1(i, sd) * (DB.W + 200) - 100;
      var off = U.rand1(i + 999, sd) * span;
      var v = sp * (0.8 + 0.4 * U.rand1(i + 555, sd));
      var y = ((off + t * v) % span + span) % span - 40;
      var x = x0 + (y + 40) * (dx / dy);
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx * len, y + dy * len);
    }
    ctx.stroke();
    ctx.restore();
  };

  /** Twinkling star field. opts: {count, seed, color, h (height limit)} */
  K.stars = function (ctx, t, opts) {
    var o = opts || {};
    var n = o.count || 80, sd = o.seed || 3, h = o.h || DB.H;
    ctx.save();
    for (var i = 0; i < n; i++) {
      var x = U.rand1(i, sd) * DB.W, y = U.rand1(i + 300, sd) * h;
      var tw = 0.55 + 0.45 * Math.sin(t * (1.5 + U.rand1(i + 7, sd) * 3) + i);
      var r = 0.6 + U.rand1(i + 77, sd) * 1.3;
      ctx.globalAlpha = tw;
      ctx.fillStyle = o.color || '#fff8e7';
      ctx.fillRect(x - r / 2, y - r / 2, r, r);
    }
    ctx.restore();
  };

  /** Soft ground shadow under a character or prop. */
  K.shadow = function (ctx, x, y, w, alpha) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,' + (alpha == null ? 0.25 : alpha) + ')';
    K.ellipse(ctx, x, y, w / 2, w / 9);
    ctx.fill();
    ctx.restore();
  };

  /** Radial vignette over the whole frame. */
  K.vignette = function (ctx, strength) {
    var g = ctx.createRadialGradient(DB.W / 2, DB.H / 2, DB.H * 0.35, DB.W / 2, DB.H / 2, DB.W * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,' + (strength == null ? 0.45 : strength) + ')');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DB.W, DB.H);
  };

  /** Deterministic film-grain speckle (cheap). */
  K.grain = function (ctx, t, amount) {
    var a = amount == null ? 0.06 : amount;
    var frame = Math.floor(t * 24);
    ctx.save();
    for (var i = 0; i < 140; i++) {
      var x = U.rand1(i, frame) * DB.W, y = U.rand1(i + 500, frame) * DB.H;
      ctx.fillStyle = U.rand1(i + 900, frame) > 0.5 ? 'rgba(255,255,255,' + a + ')' : 'rgba(0,0,0,' + a + ')';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
    ctx.restore();
  };

  /** Cinematic letterbox bars, amount 0..1. */
  K.letterbox = function (ctx, amount) {
    var h = 36 * U.clamp(amount);
    if (h <= 0) return;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, DB.W, h);
    ctx.fillRect(0, DB.H - h, DB.W, h);
  };

  /** Comic "surprise" burst lines around (x,y). k = 0..1 intensity. */
  K.burst = function (ctx, x, y, r, k, color) {
    if (k <= 0) return;
    ctx.save();
    ctx.strokeStyle = color || K.INK;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.globalAlpha = U.clamp(k);
    for (var i = 0; i < 10; i++) {
      var a = (i / 10) * Math.PI * 2 + 0.2;
      var r0 = r * (0.9 + 0.15 * (i % 2)), r1 = r0 + 10 + 10 * k;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
  };

  /** Big comic sound-effect word (e.g. "THUD!"), popped in over [t0, t0+dur]. */
  K.sfxWord = function (ctx, t, t0, dur, text, x, y, color, rot) {
    if (t < t0 || t > t0 + dur) return;
    var k = (t - t0) / dur;
    var sc = U.easeOutBack(U.clamp(k * 4)) * (1 - U.smooth(U.clamp((k - 0.8) / 0.2)) * 0.2);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || -0.12);
    ctx.scale(sc, sc);
    ctx.globalAlpha = 1 - U.smooth(U.clamp((k - 0.75) / 0.25));
    ctx.font = '900 34px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = K.INK;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color || '#ffd23f';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  /* ---------------- the character puppet ---------------- */

  var POSES = {
    // [back arm upper angle, back elbow bend, front arm upper angle, front elbow bend]
    // Angles in radians, 0 = straight down, positive swings forward (towards facing).
    idle: [0.12, -0.15, -0.1, 0.2],
    point: [0.1, -0.1, 1.45, 0.05],
    shrug: [-1.0, 2.2, 1.0, -2.2],
    hips: [-0.65, 1.9, 0.65, -1.9],
    up: [2.6, 0.2, 2.9, -0.1],
    clutch: [0.1, -0.1, 0.4, 2.2], // hand on chest
    wave: [0.12, -0.15, 2.4, 0.6],
    hold: [0.6, 1.2, 0.7, 1.3], // both hands in front (holding something)
    facepalm: [0.1, -0.1, 0.5, 2.75],
  };

  function drawArm(ctx, sx, sy, a1, bend, len, sleeve, skin, wave) {
    var l1 = len * 0.5, l2 = len * 0.5;
    var a2 = a1 + bend + (wave || 0);
    var ex = sx + Math.sin(a1) * l1, ey = sy + Math.cos(a1) * l1;
    var hx = ex + Math.sin(a2) * l2, hy = ey + Math.cos(a2) * l2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 15;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.strokeStyle = sleeve;
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
    K.ellipse(ctx, hx, hy, 6.5, 6.5);
    K.fillInk(ctx, skin, 2.5);
    return { x: hx, y: hy };
  }

  function drawHair(ctx, style, color, front, hy, hr) {
    if (!style || style === 'bald') return;
    ctx.save();
    var top = hy - hr;
    if (!front) {
      if (style === 'long' || style === 'bob') {
        ctx.beginPath();
        var drop = style === 'long' ? 48 : 22;
        ctx.moveTo(-hr - 3, hy - 6);
        ctx.quadraticCurveTo(-hr - 8, hy + drop * 0.6, -hr + 2, hy + drop);
        ctx.lineTo(hr * 0.2, hy + drop - 4);
        ctx.quadraticCurveTo(-hr * 0.2, hy, -hr * 0.2, hy - 4);
        ctx.closePath();
        K.fillInk(ctx, color, 3);
      } else if (style === 'bun') {
        K.ellipse(ctx, -hr * 0.55, top + 2, 12, 11);
        K.fillInk(ctx, color, 3);
      } else if (style === 'curly') {
        for (var i = 0; i < 7; i++) {
          var a = Math.PI * (0.95 + i * 0.16);
          K.ellipse(ctx, Math.cos(a) * hr * 0.98, hy + Math.sin(a) * hr * 0.98, 10, 10);
          K.fillInk(ctx, color, 3);
        }
      }
      ctx.restore();
      return;
    }
    // front layer
    ctx.beginPath();
    if (style === 'spiky' || style === 'mohawk') {
      var n = style === 'mohawk' ? 4 : 6;
      var w = style === 'mohawk' ? hr * 0.55 : hr * 1.05;
      ctx.moveTo(-w, hy - hr * 0.45);
      for (var k = 0; k <= n; k++) {
        var x = -w + (2 * w * k) / n;
        var up = style === 'mohawk' ? 26 : 16;
        ctx.lineTo(x + w / n, top - up + (k % 2) * 6);
        ctx.lineTo(x + (2 * w) / n, top + 4);
      }
      ctx.lineTo(w, hy - hr * 0.45);
      ctx.quadraticCurveTo(0, top - 2, -w, hy - hr * 0.45);
    } else if (style === 'slick') {
      ctx.moveTo(-hr - 2, hy - 2);
      ctx.quadraticCurveTo(-hr - 2, top - 8, hr * 0.3, top - 6);
      ctx.quadraticCurveTo(hr + 6, top, hr + 2, hy - hr * 0.35);
      ctx.quadraticCurveTo(hr * 0.2, top + 10, -hr * 0.5, hy - hr * 0.2);
      ctx.closePath();
    } else if (style === 'curly') {
      for (var j = 0; j < 6; j++) {
        var b = Math.PI * (1.1 + j * 0.16);
        ctx.moveTo(Math.cos(b) * hr * 0.9 + 9, hy + Math.sin(b) * hr * 0.9);
        ctx.arc(Math.cos(b) * hr * 0.9, hy + Math.sin(b) * hr * 0.9, 9, 0, Math.PI * 2);
      }
    } else {
      // bob, long, bun, default: a swoopy fringe cap
      ctx.moveTo(-hr - 2, hy + 2);
      ctx.quadraticCurveTo(-hr - 4, top - 6, 0, top - 5);
      ctx.quadraticCurveTo(hr + 5, top - 4, hr + 2, hy - 4);
      ctx.quadraticCurveTo(hr * 0.45, top + 6, -hr * 0.1, hy - hr * 0.45);
      ctx.quadraticCurveTo(-hr * 0.5, hy - hr * 0.2, -hr * 0.6, hy + 4);
      ctx.closePath();
    }
    K.fillInk(ctx, color, 3);
    ctx.restore();
  }

  /**
   * Draw a cartoon person. Feet centre at (o.x, o.y). Facing right by default.
   * o = {
   *   x, y, scale=1, facing=1|-1, t=0, seed,
   *   skin='#f2c7a5', body='#6fa8dc', legs='#2f3640', shoes='#1b1420',
   *   head='round'|'oval'|'square'|'bean', hair={style:'bob'|'long'|'bun'|'spiky'|'slick'|'curly'|'mohawk'|'bald', color},
   *   eyes='normal'|'wide'|'sleepy'|'narrow', mood='neutral'|'happy'|'sad'|'angry'|'shock'|'smug',
   *   mouth=0..1, blink=0..1 (omit → automatic from t/seed), look=-1..1,
   *   pose='idle'|'point'|'shrug'|'hips'|'up'|'clutch'|'wave'|'hold'|'facepalm', lean=rad, tilt=rad,
   *   acc=['glasses','monocle','tie','bow','pearls','mustache','beard','fedora','chef-hat','crown','helmet','scarf','apron','badge','earrings','blush'],
   *   accColor='#c0392b'
   * }
   * Returns anchor points {head:{x,y}, hand:{x,y}} in scene coordinates (approximate).
   */
  K.character = function (ctx, o) {
    var sc = o.scale || 1, f = o.facing === -1 ? -1 : 1, t = o.t || 0, seed = o.seed || 1;
    var skin = o.skin || '#f2c7a5', body = o.body || '#6fa8dc';
    var legs = o.legs || '#2f3640', shoes = o.shoes || K.INK;
    var acc = o.acc || [];
    var has = function (a) { return acc.indexOf(a) >= 0; };
    var mood = o.mood || 'neutral';
    var mouth = U.clamp(o.mouth || 0);
    var blink = o.blink == null ? K.blink(t, seed) : o.blink;
    var breathe = Math.sin(t * 2.2 + seed) * 1.2;
    var pose = POSES[o.pose] || POSES.idle;
    var talkWave = mouth > 0.05 ? Math.sin(t * 9 + seed) * 0.08 : 0;

    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(sc * f, sc);

    // legs + shoes
    ctx.lineCap = 'round';
    [[-9, 0], [9, 0]].forEach(function (p) {
      ctx.strokeStyle = K.INK; ctx.lineWidth = 15;
      ctx.beginPath(); ctx.moveTo(p[0], -44); ctx.lineTo(p[0], -6); ctx.stroke();
      ctx.strokeStyle = legs; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(p[0], -44); ctx.lineTo(p[0], -6); ctx.stroke();
      K.ellipse(ctx, p[0] + 5, -4, 10, 6);
      K.fillInk(ctx, shoes, 2.5);
    });

    ctx.save();
    ctx.translate(0, -44);
    ctx.rotate(o.lean || 0);
    ctx.translate(0, breathe * 0.3);

    var shY = -56 + breathe * 0.4;
    // back arm (drawn behind torso)
    drawArm(ctx, -16, shY + 6, -pose[0], -pose[1], 50, K.shade(body, -0.18), skin, 0);

    // torso
    ctx.beginPath();
    ctx.moveTo(-24, shY + 4);
    ctx.quadraticCurveTo(-27, shY - 2, -18, shY - 4);
    ctx.lineTo(18, shY - 4);
    ctx.quadraticCurveTo(27, shY - 2, 24, shY + 4);
    ctx.lineTo(21, 2);
    ctx.quadraticCurveTo(0, 7, -21, 2);
    ctx.closePath();
    K.fillInk(ctx, body, 3);
    if (has('apron')) {
      K.roundRect(ctx, -14, shY + 8, 28, 50, 6);
      K.fillInk(ctx, '#fbfbf5', 2.5);
    }
    if (has('tie')) {
      ctx.beginPath();
      ctx.moveTo(0, shY - 2); ctx.lineTo(5, shY + 6); ctx.lineTo(3, shY + 36); ctx.lineTo(0, shY + 42);
      ctx.lineTo(-3, shY + 36); ctx.lineTo(-5, shY + 6); ctx.closePath();
      K.fillInk(ctx, o.accColor || '#c0392b', 2);
    }
    if (has('badge')) {
      ctx.beginPath();
      for (var bi = 0; bi < 10; bi++) {
        var ba = (bi / 10) * Math.PI * 2 - Math.PI / 2, br = bi % 2 ? 3.5 : 7.5;
        ctx.lineTo(-12 + Math.cos(ba) * br, shY + 18 + Math.sin(ba) * br);
      }
      ctx.closePath();
      K.fillInk(ctx, '#f4c542', 1.8);
    }
    if (has('scarf')) {
      K.roundRect(ctx, -20, shY - 8, 40, 11, 5);
      K.fillInk(ctx, o.accColor || '#d35400', 2.5);
      K.roundRect(ctx, 6, shY - 2, 9, 26, 4);
      K.fillInk(ctx, o.accColor || '#d35400', 2.5);
    }

    // neck
    K.roundRect(ctx, -6, shY - 12, 12, 12, 3);
    K.fillInk(ctx, skin, 2.5);
    if (has('pearls')) {
      for (var pi = 0; pi < 7; pi++) {
        K.ellipse(ctx, -12 + pi * 4, shY - 1 + Math.sin((pi / 6) * Math.PI) * 4, 2.4, 2.4);
        K.fillInk(ctx, '#fffaf0', 1.2);
      }
    }
    if (has('bow')) {
      ctx.beginPath();
      ctx.moveTo(0, shY - 2); ctx.lineTo(-9, shY - 7); ctx.lineTo(-9, shY + 3); ctx.closePath();
      ctx.moveTo(0, shY - 2); ctx.lineTo(9, shY - 7); ctx.lineTo(9, shY + 3); ctx.closePath();
      K.fillInk(ctx, o.accColor || '#c0392b', 2);
    }

    // head
    var hy = shY - 40, hr = 29;
    ctx.save();
    ctx.translate(0, hy + 26);
    ctx.rotate((o.tilt || 0) + talkWave * 0.5);
    ctx.translate(0, -(hy + 26));
    var hair = o.hair || { style: 'bob', color: '#5b3a29' };
    drawHair(ctx, hair.style, hair.color, false, hy, hr);
    var shape = o.head || 'round';
    if (shape === 'square') K.roundRect(ctx, -hr, hy - hr, hr * 2, hr * 2.05, 14);
    else if (shape === 'oval') K.ellipse(ctx, 0, hy + 1, hr * 0.92, hr * 1.12);
    else if (shape === 'bean') K.ellipse(ctx, 1, hy, hr * 1.06, hr * 0.98, -0.15);
    else K.ellipse(ctx, 0, hy, hr, hr);
    K.fillInk(ctx, skin, 3);
    // ear (back side)
    K.ellipse(ctx, -hr * 0.62, hy + 2, 5, 7);
    K.fillInk(ctx, K.shade(skin, -0.06), 2.2);
    if (has('earrings')) {
      K.ellipse(ctx, -hr * 0.62, hy + 12, 3, 3);
      K.fillInk(ctx, '#f4c542', 1.5);
    }

    var fx = 8; // features shifted toward facing for a 3/4 look
    var look = (o.look || 0) * 2.2;
    // eyes
    var eyeY = hy - 4;
    var wide = o.eyes === 'wide' || mood === 'shock';
    var ew = wide ? 6.5 : 5.2, eh = wide ? 8 : 6.5;
    var baseLid = o.eyes === 'sleepy' ? 0.45 : o.eyes === 'narrow' || mood === 'angry' ? 0.28 : 0;
    var lid = Math.max(baseLid, blink);
    [-1, 1].forEach(function (side) {
      var ex = fx + side * 10;
      K.ellipse(ctx, ex, eyeY, ew, eh);
      K.fillInk(ctx, '#ffffff', 2);
      K.ellipse(ctx, ex + look + 1, eyeY + 0.5, wide ? 2.6 : 2.9, wide ? 2.6 : 3.2);
      ctx.fillStyle = K.INK; ctx.fill();
      if (lid > 0.02) {
        ctx.save();
        K.ellipse(ctx, ex, eyeY, ew + 0.6, eh + 0.6);
        ctx.clip();
        ctx.fillStyle = K.shade(skin, -0.05);
        ctx.fillRect(ex - ew - 2, eyeY - eh - 2, ew * 2 + 4, (eh * 2 + 4) * lid);
        ctx.strokeStyle = K.INK; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(ex - ew - 2, eyeY - eh - 2 + (eh * 2 + 4) * lid); ctx.lineTo(ex + ew + 2, eyeY - eh - 2 + (eh * 2 + 4) * lid); ctx.stroke();
        ctx.restore();
      }
      // brows
      // brows: inner end (towards face centre) drops when angry, rises when sad
      var by = eyeY - eh - 5 - (mood === 'shock' ? 4 : 0);
      var inner = mood === 'angry' ? 4 : mood === 'sad' ? -4 : 0;
      var lift = mood === 'smug' && side === 1 ? -4 : 0;
      var outerX = ex + side * 7, innerX = ex - side * 7;
      ctx.strokeStyle = hair.style === 'bald' ? K.shade(skin, -0.35) : (hair.color || K.INK);
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(outerX, by - inner * 0.4 + lift);
      ctx.lineTo(innerX, by + inner * 0.6 + lift);
      ctx.stroke();
    });
    if (has('glasses') || has('monocle')) {
      ctx.strokeStyle = K.INK; ctx.lineWidth = 2.2;
      if (has('glasses')) {
        K.ellipse(ctx, fx - 10, eyeY, 8.5, 8); ctx.stroke();
        K.ellipse(ctx, fx + 10, eyeY, 8.5, 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(fx - 1.5, eyeY - 1); ctx.lineTo(fx + 1.5, eyeY - 1); ctx.stroke();
      } else {
        K.ellipse(ctx, fx + 10, eyeY, 8.5, 8.5); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(fx + 17, eyeY + 5); ctx.quadraticCurveTo(fx + 20, eyeY + 24, fx + 12, eyeY + 34); ctx.stroke();
      }
    }
    // nose
    ctx.strokeStyle = K.shade(skin, -0.3); ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(fx + 3, eyeY + 4); ctx.quadraticCurveTo(fx + 9, eyeY + 9, fx + 3, eyeY + 12); ctx.stroke();
    if (has('blush')) {
      ctx.fillStyle = 'rgba(232,90,110,0.35)';
      K.ellipse(ctx, fx - 13, eyeY + 12, 5, 3); ctx.fill();
      K.ellipse(ctx, fx + 17, eyeY + 12, 5, 3); ctx.fill();
    }
    // mouth
    var my = hy + 16, mx = fx + 3;
    if (mouth < 0.06) {
      ctx.strokeStyle = K.INK; ctx.lineWidth = 2.6;
      ctx.beginPath();
      if (mood === 'happy') { ctx.moveTo(mx - 8, my - 2); ctx.quadraticCurveTo(mx, my + 6, mx + 8, my - 2); }
      else if (mood === 'sad') { ctx.moveTo(mx - 7, my + 3); ctx.quadraticCurveTo(mx, my - 4, mx + 7, my + 3); }
      else if (mood === 'smug') { ctx.moveTo(mx - 7, my + 1); ctx.quadraticCurveTo(mx + 2, my + 3, mx + 8, my - 4); }
      else if (mood === 'shock') { K.ellipse(ctx, mx, my + 1, 4, 5); ctx.fillStyle = K.INK; ctx.fill(); }
      else if (mood === 'angry') { ctx.moveTo(mx - 7, my + 2); ctx.lineTo(mx + 7, my + 1); }
      else { ctx.moveTo(mx - 6, my + 1); ctx.quadraticCurveTo(mx, my + 2.5, mx + 6, my); }
      ctx.stroke();
    } else {
      var mw = 6 + mouth * 4 + (mood === 'happy' ? 2 : 0), mh = 2 + mouth * 9;
      K.ellipse(ctx, mx, my + mh * 0.3, mw, mh);
      K.fillInk(ctx, '#4a1622', 2.4);
      ctx.save();
      K.ellipse(ctx, mx, my + mh * 0.3, mw - 1, mh - 1);
      ctx.clip();
      if (mouth > 0.3) { ctx.fillStyle = '#fff'; ctx.fillRect(mx - mw, my + mh * 0.3 - mh, mw * 2, mh * 0.35); }
      ctx.fillStyle = '#e06b7a';
      K.ellipse(ctx, mx + 1, my + mh * 0.3 + mh * 0.75, mw * 0.7, mh * 0.5); ctx.fill();
      ctx.restore();
    }
    if (has('mustache')) {
      ctx.beginPath();
      ctx.moveTo(mx, my - 4);
      ctx.quadraticCurveTo(mx - 8, my - 7, mx - 14, my + 1);
      ctx.quadraticCurveTo(mx - 7, my - 1, mx, my - 1);
      ctx.quadraticCurveTo(mx + 7, my - 1, mx + 14, my + 1);
      ctx.quadraticCurveTo(mx + 8, my - 7, mx, my - 4);
      K.fillInk(ctx, hair.color || '#3b2a20', 1.8);
    }
    if (has('beard')) {
      ctx.beginPath();
      ctx.moveTo(-hr * 0.7, hy + 4);
      ctx.quadraticCurveTo(-hr * 0.6, hy + hr + 16, fx + 4, hy + hr + 14);
      ctx.quadraticCurveTo(hr + 4, hy + hr + 8, hr * 0.95, hy + 6);
      ctx.quadraticCurveTo(fx + 6, hy + 22 + mouth * 8, -hr * 0.7, hy + 4);
      K.fillInk(ctx, hair.color || '#6b4a2b', 2.5);
    }
    drawHair(ctx, hair.style, hair.color, true, hy, hr);
    if (has('fedora')) {
      K.ellipse(ctx, 0, hy - hr + 4, hr + 14, 6);
      K.fillInk(ctx, o.accColor || '#4a4036', 2.5);
      K.roundRect(ctx, -hr * 0.75, hy - hr - 20, hr * 1.5, 24, 8);
      K.fillInk(ctx, o.accColor || '#4a4036', 2.5);
      ctx.fillStyle = K.INK; ctx.fillRect(-hr * 0.75, hy - hr - 2, hr * 1.5, 4);
    }
    if (has('chef-hat')) {
      K.roundRect(ctx, -hr * 0.7, hy - hr - 12, hr * 1.4, 16, 3);
      K.fillInk(ctx, '#ffffff', 2.5);
      ctx.beginPath();
      ctx.arc(-hr * 0.4, hy - hr - 20, 13, Math.PI * 0.8, Math.PI * 2.1);
      ctx.arc(0, hy - hr - 30, 15, Math.PI * 1.05, Math.PI * 1.95);
      ctx.arc(hr * 0.4, hy - hr - 20, 13, Math.PI * 0.9, Math.PI * 2.2);
      ctx.closePath();
      K.fillInk(ctx, '#ffffff', 2.5);
    }
    if (has('crown')) {
      ctx.beginPath();
      ctx.moveTo(-18, hy - hr + 2); ctx.lineTo(-20, hy - hr - 18); ctx.lineTo(-9, hy - hr - 8);
      ctx.lineTo(0, hy - hr - 22); ctx.lineTo(9, hy - hr - 8); ctx.lineTo(20, hy - hr - 18); ctx.lineTo(18, hy - hr + 2);
      ctx.closePath();
      K.fillInk(ctx, '#f4c542', 2.5);
    }
    if (has('helmet')) {
      ctx.beginPath();
      ctx.arc(0, hy - 2, hr + 5, Math.PI * 1.02, Math.PI * 1.98);
      ctx.closePath();
      K.fillInk(ctx, o.accColor || '#bdc3c7', 3);
    }
    var headPt = { x: o.x + f * fx * sc, y: o.y + (-44 + hy) * sc };
    ctx.restore(); // head tilt

    // front arm
    var hand = drawArm(ctx, 16, shY + 6, pose[2], pose[3], 50, body, skin, talkWave * 3);
    ctx.restore(); // lean
    ctx.restore(); // root

    return {
      head: headPt,
      hand: { x: o.x + f * hand.x * sc, y: o.y + (-44 + hand.y) * sc },
    };
  };
})();
