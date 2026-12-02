/* DUB BOOTH scene: The Toll of Grumblebridge — a fairy tale. The toll is a compliment.
 * Sir Pip's compliments are terrible. Old Grumble is moved to tears anyway. Pure function of t. */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;

  var DUR = 30.5;
  var DECK = 206;            // top of the bridge: Sir Pip's feet
  var WATER = 262;           // far edge of the river
  var ARCH_X = 300, ARCH_RX = 150, ARCH_RY = 42;
  var TX = 480, TY = 340;    // Grumble's waterline (he stands in the river, in front of the bridge)
  var PIP_X = 200;

  var T_RISE0 = 0.9, T_RISE1 = 1.65;  // Grumble surges up out of the river
  var T_SLAM = 1.9;                    // ...and slams his arm down across the bridge (thud)
  var T_TEAR0 = 15.0, T_TEAR = 15.45;  // one enormous tear lands on Sir Pip (splash)
  var T_SWOON = 26.15, T_BIG = 26.75;  // he swoons backwards into the river (splash)
  var T_FEET = 27.3;                   // ...big feet, indeed
  var T_WALK = 28.0;

  var SKIN = '#8fae6b', SKIN_D = '#7a9a59', BELLY = '#a9c585', MOSS = '#5a7c40';
  var TEAR = '#a9ddff';

  var SHOTS = [
    { t: 0.0, z: 1.0, x: 320, y: 180, cut: true },
    { t: 2.05, z: 1.0, x: 320, y: 180 },
    { t: 2.35, z: 1.6, x: 450, y: 140, cut: true },  // HALT!
    { t: 5.0, z: 1.72, x: 452, y: 136 },
    { t: 5.4, z: 2.1, x: 222, y: 160, cut: true },   // Sir Pip offers his fortune
    { t: 8.6, z: 2.25, x: 218, y: 158 },
    { t: 8.9, z: 1.75, x: 470, y: 156, cut: true },  // Grumble, coy
    { t: 10.2, z: 1.75, x: 470, y: 156 },
    { t: 11.6, z: 2.15, x: 478, y: 140 },            // ...a COMPLIMENT.
    { t: 12.05, z: 1.3, x: 340, y: 176, cut: true }, // two-shot: the compliment
    { t: 14.9, z: 1.38, x: 330, y: 176 },
    { t: 16.05, z: 1.85, x: 474, y: 152, cut: true },// Grumble, moved
    { t: 19.5, z: 2.0, x: 476, y: 146 },
    { t: 19.75, z: 2.05, x: 222, y: 160, cut: true },// Sir Pip, on a roll
    { t: 21.2, z: 2.05, x: 222, y: 160 },
    { t: 22.4, z: 2.45, x: 214, y: 152 },            // WET CABBAGE!
    { t: 22.8, z: 1.25, x: 432, y: 170, cut: true }, // Grumble bawls
    { t: 26.0, z: 1.35, x: 440, y: 166 },
    { t: 26.1, z: 1.0, x: 320, y: 180, cut: true },  // wide: the swoon
    { t: 28.1, z: 1.0, x: 320, y: 180 },
    { t: 30.5, z: 1.3, x: 300, y: 196 },
  ];

  /* ---------------- little helpers ---------------- */

  function rot(px, py, cx, cy, a) {
    var c = Math.cos(a), s = Math.sin(a), dx = px - cx, dy = py - cy;
    return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  }

  function drop(ctx, x, y, r, ang, fill) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang || 0);
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.9);
    ctx.quadraticCurveTo(r * 1.1, -r * 0.3, r, r * 0.2);
    ctx.arc(0, r * 0.2, r, 0, Math.PI);
    ctx.quadraticCurveTo(-r * 1.1, -r * 0.3, 0, -r * 1.9);
    ctx.closePath();
    K.fillInk(ctx, fill || TEAR, Math.max(1.2, r * 0.35));
    ctx.restore();
  }

  function heart(ctx, x, y, r, a) {
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.arc(-r * 0.5, 0, r * 0.55, Math.PI, 0);
    ctx.arc(r * 0.5, 0, r * 0.55, Math.PI, 0);
    ctx.lineTo(0, r * 1.15);
    ctx.closePath();
    K.fillInk(ctx, '#ff6f8e', 2);
    ctx.restore();
  }

  /* ---------------- the set ---------------- */

  function backHillY(x) {
    return 172 - 46 * Math.exp(-Math.pow((x - 110) / 95, 2)) - 10 * Math.sin(x / 61) - 8 * Math.exp(-Math.pow((x - 560) / 80, 2));
  }

  function sky(ctx, t) {
    K.vgrad(ctx, 0, 0, 640, 240, ['#86bfe6', '#c4e2ee', '#ffe4b3']);
    var g = ctx.createRadialGradient(270, 70, 10, 270, 70, 130);
    g.addColorStop(0, 'rgba(255,248,220,0.75)');
    g.addColorStop(1, 'rgba(255,248,220,0)');
    ctx.fillStyle = g;
    ctx.fillRect(140, 0, 260, 200);
    // drifting clouds
    ctx.fillStyle = 'rgba(255,252,244,0.92)';
    [[40, 46, 1], [330, 30, 0.8], [560, 64, 1.1]].forEach(function (c, i) {
      var x = ((c[0] + t * (5 + i * 2)) % 760) - 60, y = c[1], s = c[2];
      ctx.beginPath();
      ctx.arc(x, y, 16 * s, 0, Math.PI * 2);
      ctx.arc(x + 20 * s, y - 8 * s, 20 * s, 0, Math.PI * 2);
      ctx.arc(x + 42 * s, y, 15 * s, 0, Math.PI * 2);
      ctx.rect(x, y, 42 * s, 15 * s);
      ctx.fill();
    });
  }

  function castle(ctx, t) {
    var bx = 110, by = backHillY(110) + 6;
    ctx.fillStyle = '#8f95bb';
    ctx.strokeStyle = '#7a80a8';
    // keep + towers
    ctx.fillRect(bx - 22, by - 40, 44, 40);
    ctx.fillRect(bx - 36, by - 54, 16, 54);
    ctx.fillRect(bx + 20, by - 62, 16, 62);
    for (var c = 0; c < 4; c++) ctx.fillRect(bx - 22 + c * 12, by - 46, 7, 7);
    ctx.fillStyle = '#7d82ab';
    ctx.beginPath();
    ctx.moveTo(bx - 39, by - 54); ctx.lineTo(bx - 28, by - 74); ctx.lineTo(bx - 17, by - 54);
    ctx.moveTo(bx + 17, by - 62); ctx.lineTo(bx + 28, by - 86); ctx.lineTo(bx + 39, by - 62);
    ctx.fill();
    ctx.fillStyle = '#6f7499';
    ctx.fillRect(bx - 5, by - 16, 10, 16);
    ctx.fillRect(bx - 31, by - 40, 5, 7);
    ctx.fillRect(bx + 25, by - 48, 5, 7);
    // pennant
    ctx.strokeStyle = '#6f7499';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(bx + 28, by - 86); ctx.lineTo(bx + 28, by - 100); ctx.stroke();
    var w = Math.sin(t * 6) * 3;
    ctx.fillStyle = '#e07c7c';
    ctx.beginPath();
    ctx.moveTo(bx + 28, by - 100);
    ctx.quadraticCurveTo(bx + 36, by - 98 + w, bx + 44, by - 95 + w * 0.5);
    ctx.quadraticCurveTo(bx + 36, by - 93 + w, bx + 28, by - 92);
    ctx.fill();
  }

  function hills(ctx, t) {
    ctx.fillStyle = '#a7c99c';
    ctx.beginPath();
    ctx.moveTo(0, 240);
    for (var x = 0; x <= 640; x += 20) ctx.lineTo(x, backHillY(x));
    ctx.lineTo(640, 240);
    ctx.closePath();
    ctx.fill();
    castle(ctx, t);
    ctx.fillStyle = '#7fb36b';
    ctx.beginPath();
    ctx.moveTo(0, 240);
    for (var x2 = 0; x2 <= 640; x2 += 20) ctx.lineTo(x2, 192 - 12 * Math.sin(x2 / 90 + 1.2) - 6 * Math.sin(x2 / 37));
    ctx.lineTo(640, 240);
    ctx.closePath();
    ctx.fill();
    // round storybook trees
    [[40, 188], [176, 184], [236, 190], [590, 182]].forEach(function (p, i) {
      ctx.fillStyle = '#5e8f4f';
      ctx.fillRect(p[0] - 2, p[1] - 4, 4, 10);
      K.ellipse(ctx, p[0], p[1] - 12, 10 + (i % 2) * 3, 12 + (i % 2) * 3);
      ctx.fillStyle = '#6a9d58';
      ctx.fill();
    });
  }

  function river(ctx, t) {
    K.vgrad(ctx, 0, WATER - 4, 640, 364 - WATER, ['#6fb3d6', '#4b93c0', '#2f6e9c']);
    // reflection of the bridge: a soft darker band
    ctx.fillStyle = 'rgba(40,70,90,0.22)';
    ctx.fillRect(0, WATER + 2, 640, 26);
    // shimmer
    ctx.strokeStyle = 'rgba(235,250,255,0.75)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (var i = 0; i < 36; i++) {
      var y = WATER + 8 + U.rand1(i, 201) * 92;
      var sp = 6 + U.rand1(i, 202) * 10;
      var x = ((U.rand1(i, 203) * 680 + t * sp) % 680) - 20;
      var len = 5 + U.rand1(i, 204) * 16 * (0.6 + (y - WATER) / 120);
      var a = 0.25 + 0.6 * Math.max(0, Math.sin(t * (1.5 + U.rand1(i, 205) * 2) + i));
      ctx.globalAlpha = a;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // lily pads
    [[70, 318, 0], [126, 338, 2], [220, 352, 4]].forEach(function (p) {
      var bob = Math.sin(t * 1.3 + p[2]) * 1.5;
      ctx.beginPath();
      ctx.ellipse(p[0], p[1] + bob, 17, 6, 0, 0.35, Math.PI * 2 - 0.1);
      ctx.lineTo(p[0], p[1] + bob);
      ctx.closePath();
      K.fillInk(ctx, '#6aa84f', 2);
    });
    K.ellipse(ctx, 132, 334 + Math.sin(t * 1.3 + 2) * 1.5, 5, 3.5);
    K.fillInk(ctx, '#ffb3c6', 1.6);
  }

  function bridge(ctx, t) {
    var x0 = -10, x1 = 650, top = DECK, bot = WATER + 6;
    // rear parapet (behind Sir Pip)
    ctx.fillStyle = '#c9b89b';
    ctx.fillRect(x0, top - 18, x1 - x0, 14);
    ctx.strokeStyle = 'rgba(90,70,50,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var px = 0; px < 650; px += 34) { ctx.moveTo(px, top - 18); ctx.lineTo(px, top - 4); }
    ctx.moveTo(x0, top - 18); ctx.lineTo(x1, top - 18);
    ctx.stroke();
    // under the arch
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ARCH_X, bot, ARCH_RX, ARCH_RY, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    K.vgrad(ctx, ARCH_X - ARCH_RX, bot - ARCH_RY, ARCH_RX * 2, ARCH_RY, ['#2c3e48', '#3f6a80']);
    ctx.strokeStyle = 'rgba(190,230,250,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var w = 0; w < 6; w++) {
      var wx = ARCH_X - 120 + w * 44 + Math.sin(t * 2 + w) * 6;
      ctx.moveTo(wx, bot - 6); ctx.lineTo(wx + 16, bot - 6);
    }
    ctx.stroke();
    ctx.restore();
    // face with the arch cut out
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, top, x1 - x0, bot - top);
    ctx.moveTo(ARCH_X - ARCH_RX, bot);
    ctx.ellipse(ARCH_X, bot, ARCH_RX, ARCH_RY, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#d2c2a6';
    ctx.fill('evenodd');
    ctx.clip('evenodd');
    ctx.strokeStyle = 'rgba(110,88,62,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var row = 0, y = top + 12; y < bot; y += 12, row++) {
      ctx.moveTo(x0, y); ctx.lineTo(x1, y);
      for (var x = (row % 2) * 18; x < 650; x += 36) { ctx.moveTo(x, y); ctx.lineTo(x, y + 12); }
    }
    ctx.stroke();
    ctx.restore();
    // voussoirs
    ctx.save();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#bfae90';
    ctx.beginPath();
    ctx.ellipse(ARCH_X, bot, ARCH_RX + 6, ARCH_RY + 6, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(110,88,62,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var v = 1; v < 14; v++) {
      var a = Math.PI + (v / 14) * Math.PI;
      ctx.moveTo(ARCH_X + Math.cos(a) * ARCH_RX, bot + Math.sin(a) * ARCH_RY);
      ctx.lineTo(ARCH_X + Math.cos(a) * (ARCH_RX + 12), bot + Math.sin(a) * (ARCH_RY + 12));
    }
    ctx.stroke();
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(ARCH_X, bot, ARCH_RX, ARCH_RY, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // coping along the top (Sir Pip walks on this)
    ctx.fillStyle = '#e2d5bc';
    ctx.fillRect(x0, top - 4, x1 - x0, 9);
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x0, top - 4); ctx.lineTo(x1, top - 4); ctx.moveTo(x0, top + 5); ctx.lineTo(x1, top + 5); ctx.stroke();
    // toll sign at the near end
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(62, top - 62, 5, 58);
    ctx.save();
    ctx.translate(64, top - 58);
    ctx.rotate(-0.06);
    K.roundRect(ctx, -26, -14, 52, 24, 3);
    K.fillInk(ctx, '#c08a4e', 2.5);
    ctx.fillStyle = '#3b2412';
    ctx.font = '900 13px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TOLL', 0, -1);
    ctx.restore();
    // grassy near bank + reeds
    ctx.fillStyle = '#76a861';
    ctx.beginPath();
    ctx.moveTo(0, 226); ctx.quadraticCurveTo(70, 236, 110, 278); ctx.lineTo(0, 290);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#4f7a3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var r = 0; r < 7; r++) {
      var rx = 10 + r * 13, ry = 262 + r * 3, sw = Math.sin(t * 1.8 + r) * 3;
      ctx.moveTo(rx, ry); ctx.quadraticCurveTo(rx + sw * 0.5, ry - 18, rx + sw, ry - 34);
    }
    ctx.stroke();
    ctx.fillStyle = '#7a4f2a';
    for (var c = 0; c < 7; c += 2) {
      var cx = 10 + c * 13 + Math.sin(t * 1.8 + c) * 3, cy = 262 + c * 3 - 34;
      K.roundRect(ctx, cx - 2.5, cy - 4, 5, 10, 2.5);
      ctx.fill();
    }
  }

  /* ---------------- Old Grumble ---------------- */

  // Hand targets in Grumble's local space (origin = waterline centre, unrotated).
  var DECK_HAND = [-198, -136];
  var ARMS = [
    [0.0, -160, -240, 118, -58],
    [1.72, -160, -240, 118, -58],
    [T_SLAM, DECK_HAND[0], DECK_HAND[1], 118, -58],
    [8.75, DECK_HAND[0], DECK_HAND[1], 118, -58],
    [9.05, -28, -104, 28, -104],        // bashful: fingers together
    [11.75, -28, -104, 28, -104],
    [12.05, DECK_HAND[0], DECK_HAND[1], 118, -58],
    [15.6, DECK_HAND[0], DECK_HAND[1], 118, -58],
    [15.95, DECK_HAND[0], DECK_HAND[1], 40, -118], // hand on heart
    [22.85, DECK_HAND[0], DECK_HAND[1], 40, -118],
    [23.15, -158, -244, 158, -244],     // bawling, arms flung up
    [30.5, -158, -244, 158, -244],
  ];

  function armsAt(t) {
    var a = ARMS[0], b = ARMS[ARMS.length - 1];
    for (var i = 0; i < ARMS.length - 1; i++) {
      if (t >= ARMS[i][0] && t < ARMS[i + 1][0]) { a = ARMS[i]; b = ARMS[i + 1]; break; }
    }
    var k = t >= b[0] ? 1 : U.easeInOut(U.invLerp(a[0], b[0], t));
    if (a[0] === 1.72) k = U.easeIn(U.invLerp(a[0], b[0], t)); // the slam is a hard snap
    return [U.lerp(a[1], b[1], k), U.lerp(a[2], b[2], k), U.lerp(a[3], b[3], k), U.lerp(a[4], b[4], k)];
  }

  function trollState(t) {
    var st = { sink: 0 };
    var rise = U.easeOutBack(U.clamp(U.invLerp(T_RISE0, T_RISE1, t)));
    st.off = (1 - rise) * 345 + Math.sin(t * 1.6) * 2.5;
    st.rot = -0.06 * U.ramp(t, 11.9, 12.5) * (1 - U.ramp(t, 15.4, 16.0));
    st.headRot = -0.16 * U.ramp(t, 11.9, 12.5) * (1 - U.ramp(t, 15.4, 16.0)) + 0.1 * U.ramp(t, 9.0, 9.4) * (1 - U.ramp(t, 11.6, 12.0));
    if (t > 23.0 && t < T_SWOON) st.headRot += -0.08 + Math.sin(t * 5) * 0.06;
    if (t > T_SWOON) {
      var k = U.easeIn(U.clamp(U.invLerp(T_SWOON, T_BIG, t)));
      st.rot = k * 1.55;
      st.off += k * 80;
      // Sink straight down as he tips, so the cut-off base of his body stays under the water line
      // instead of showing as a square-ended slab once he's nearly horizontal.
      st.sink = 130 * Math.pow(k, 1.5);
      st.headRot = -0.2 * k;
    }
    st.mood = t < 8.9 ? 'stern' : t < 11.8 ? 'bashful' : t < 14.85 ? 'listen' : t < 23.0 ? 'moved' : t < T_SWOON ? 'bawl' : 'swoon';
    st.arms = armsAt(t);
    if (st.mood === 'bashful') { st.arms[0] += Math.sin(t * 9) * 5; st.arms[2] -= Math.sin(t * 9) * 5; }
    if (t > 23.15) {
      st.arms[0] += Math.sin(t * 7) * 12; st.arms[1] += Math.cos(t * 7) * 8;
      st.arms[2] -= Math.sin(t * 7 + 1) * 12; st.arms[3] += Math.cos(t * 7 + 1) * 8;
    }
    return st;
  }

  /** Map a point in Grumble's local space to the set. onHead = it moves with the head tilt. */
  function trollToWorld(lx, ly, st, onHead) {
    var p = onHead ? rot(lx, ly, 0, -160, st.headRot) : { x: lx, y: ly };
    p.y += st.off;
    p = rot(p.x, p.y, 0, 0, st.rot);
    return { x: TX + p.x, y: TY + st.sink + p.y };
  }

  function trollHand(ctx, x, y, ang, side, flat, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    if (flat) ctx.scale(1, 0.8);
    var wig = Math.sin(t * 6) * 0.08;
    for (var i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(18, (i - 1) * 13);
      ctx.rotate((i - 1) * 0.22 + wig * (i - 1));
      K.ellipse(ctx, 12, 0, 15, 8);
      K.fillInk(ctx, SKIN, 3);
      ctx.restore();
    }
    K.ellipse(ctx, 6, side * 20, 12, 8, side * 0.6);
    K.fillInk(ctx, SKIN, 3);
    K.ellipse(ctx, 0, 0, 25, 24);
    K.fillInk(ctx, SKIN, 3.5);
    ctx.restore();
  }

  function trollArm(ctx, sx, sy, hx, hy, side, t, flat) {
    var L = 62;
    var dx = hx - sx, dy = hy - sy, d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    if (d > 2 * L - 1) { hx = sx + (dx / d) * (2 * L - 1); hy = sy + (dy / d) * (2 * L - 1); d = 2 * L - 1; dx = hx - sx; dy = hy - sy; }
    var h = Math.sqrt(Math.max(0, L * L - (d * d) / 4));
    var px = -dy / d, py = dx / d;
    if (px * side + py * 0.6 < 0) { px = -px; py = -py; }
    var ex = sx + dx / 2 + px * h, ey = sy + dy / 2 + py * h;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 46;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.strokeStyle = SKIN;
    ctx.lineWidth = 39;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,90,40,0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ex, ey, 6, 0, Math.PI * 2); ctx.stroke();
    trollHand(ctx, hx, hy, Math.atan2(hy - ey, hx - ex), side, flat, t);
  }

  function drawTroll(ctx, t, m, st) {
    if (t > T_BIG + 0.15) return;
    var mood = st.mood;
    var moved = mood === 'moved', shut = mood === 'bawl' || mood === 'swoon';
    var jaw = U.clamp(m) * 30;
    if (moved && m < 0.05) jaw = 3 + Math.sin(t * 31) * 2; // trembling lip
    if (mood === 'swoon') jaw = 10;

    ctx.save();
    ctx.translate(TX, TY);
    ctx.beginPath();
    ctx.rect(-400, -500, 800, 500);
    ctx.clip();
    ctx.translate(0, st.sink);
    ctx.rotate(st.rot);
    ctx.translate(0, st.off);

    // body
    ctx.beginPath();
    ctx.moveTo(-124, 30);
    ctx.bezierCurveTo(-132, -60, -130, -128, -96, -152);
    ctx.bezierCurveTo(-60, -178, 60, -178, 96, -152);
    ctx.bezierCurveTo(130, -128, 132, -60, 124, 30);
    ctx.closePath();
    K.fillInk(ctx, SKIN, 4);
    K.ellipse(ctx, 0, -46, 74, 60);
    ctx.fillStyle = BELLY; ctx.fill();
    ctx.fillStyle = 'rgba(70,100,50,0.35)';
    K.ellipse(ctx, -70, -100, 9, 6); ctx.fill();
    K.ellipse(ctx, 84, -64, 7, 5); ctx.fill();
    K.ellipse(ctx, 30, -20, 6, 4); ctx.fill();
    // ragged vest
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      ctx.moveTo(sd * 100, -146);
      ctx.bezierCurveTo(sd * 122, -110, sd * 124, -40, sd * 118, 10);
      ctx.lineTo(sd * 84, 4); ctx.lineTo(sd * 76, 14); ctx.lineTo(sd * 66, 2);
      ctx.bezierCurveTo(sd * 60, -60, sd * 52, -120, sd * 44, -164);
      ctx.closePath();
      K.fillInk(ctx, '#8c6a48', 3);
      ctx.strokeStyle = 'rgba(50,30,15,0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(sd * 54, -150); ctx.bezierCurveTo(sd * 62, -100, sd * 70, -50, sd * 74, -4);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // arms
    // the hand on the bridge stays planted while the body bobs and leans
    var A = st.arms;
    var dd = Math.sqrt(Math.pow(A[0] - DECK_HAND[0], 2) + Math.pow(A[1] - DECK_HAND[1], 2));
    var wDeck = 1 - U.clamp(dd / 40);
    var dl = rot(DECK_HAND[0], DECK_HAND[1] - st.sink, 0, 0, -st.rot);
    dl.y -= st.off;
    trollArm(ctx, -100, -140, U.lerp(A[0], dl.x, wDeck), U.lerp(A[1], dl.y, wDeck), -1, t, dd < 6);
    trollArm(ctx, 100, -140, A[2], A[3], 1, t, false);

    // head (tilts around the neck)
    ctx.translate(0, -160);
    ctx.rotate(st.headRot);
    ctx.translate(0, 160);
    // ears + horns behind the head
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      ctx.moveTo(sd * 70, -244);
      ctx.quadraticCurveTo(sd * 112, -262, sd * 122, -276 + Math.sin(t * 2 + sd) * 3);
      ctx.quadraticCurveTo(sd * 104, -228, sd * 74, -206);
      ctx.closePath();
      K.fillInk(ctx, SKIN_D, 3.5);
      ctx.beginPath();
      ctx.moveTo(sd * 30, -276);
      ctx.quadraticCurveTo(sd * 40, -300, sd * 54, -306);
      ctx.quadraticCurveTo(sd * 50, -288, sd * 52, -268);
      ctx.closePath();
      K.fillInk(ctx, '#eadfc4', 3);
    });
    K.ellipse(ctx, 0, -222, 84, 66);
    K.fillInk(ctx, SKIN, 4);
    // mossy tuft
    ctx.beginPath();
    ctx.moveTo(-34, -280);
    for (var k = 0; k <= 6; k++) {
      var tx = -34 + k * 11.3;
      ctx.lineTo(tx + 5, -300 - (k % 2) * 8 + Math.sin(t * 2.5 + k) * 1.5);
      ctx.lineTo(tx + 11.3, -284);
    }
    ctx.quadraticCurveTo(0, -270, -34, -280);
    ctx.closePath();
    K.fillInk(ctx, MOSS, 3);

    // mouth cavity, teeth, tongue
    ctx.beginPath();
    ctx.moveTo(-50, -180);
    ctx.quadraticCurveTo(0, -188, 50, -180);
    ctx.lineTo(46, -180 + jaw);
    ctx.quadraticCurveTo(0, -188 + jaw * 1.7, -46, -180 + jaw);
    ctx.closePath();
    K.fillInk(ctx, '#3b1220', 3);
    if (jaw > 6) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#d9607a';
      K.ellipse(ctx, 0, -172 + jaw, 28, 10); ctx.fill();
      ctx.fillStyle = '#f6efdc';
      for (var tt = -1; tt <= 1; tt++) ctx.fillRect(tt * 18 - 6, -188, 12, 11);
      ctx.restore();
    }
    // lower jaw (big underbite) + tusks: all of it drops with the mouth
    ctx.beginPath();
    ctx.moveTo(-68, -184 + jaw);
    ctx.quadraticCurveTo(-72, -140 + jaw, 0, -136 + jaw);
    ctx.quadraticCurveTo(72, -140 + jaw, 68, -184 + jaw);
    ctx.quadraticCurveTo(0, -168 + jaw, -68, -184 + jaw);
    ctx.closePath();
    K.fillInk(ctx, SKIN_D, 4);
    ctx.fillStyle = 'rgba(60,90,40,0.35)';
    K.ellipse(ctx, -20, -150 + jaw, 3, 2); ctx.fill();
    K.ellipse(ctx, 24, -146 + jaw, 3, 2); ctx.fill();
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      ctx.moveTo(sd * 32, -176 + jaw);
      ctx.quadraticCurveTo(sd * 32, -198 + jaw, sd * 46, -212 + jaw);
      ctx.quadraticCurveTo(sd * 50, -194 + jaw, sd * 48, -176 + jaw);
      ctx.closePath();
      K.fillInk(ctx, '#f3ead0', 3);
    });

    // potato nose
    K.ellipse(ctx, 0, -205, 25, 20);
    K.fillInk(ctx, SKIN_D, 3.5);
    ctx.fillStyle = 'rgba(40,60,30,0.6)';
    K.ellipse(ctx, -8, -196, 4, 3); ctx.fill();
    K.ellipse(ctx, 8, -196, 4, 3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    K.ellipse(ctx, -8, -213, 6, 4, -0.4); ctx.fill();

    // eyes
    var blink = K.blink(t, 33);
    var lookX = mood === 'listen' ? -4 : mood === 'bashful' ? -3 : 0;
    var lookY = mood === 'bashful' ? 4 : 0;
    [-1, 1].forEach(function (sd) {
      var ex = sd * 31, ey = -236;
      if (shut) {
        ctx.strokeStyle = K.INK;
        ctx.lineWidth = 4;
        ctx.beginPath();
        if (mood === 'swoon') { ctx.moveTo(ex - 12, ey + 2); ctx.quadraticCurveTo(ex, ey - 10, ex + 12, ey + 2); }
        else { ctx.moveTo(ex - 12 * sd, ey - 6); ctx.lineTo(ex + 8 * sd, ey); ctx.lineTo(ex - 12 * sd, ey + 6); }
        ctx.stroke();
        return;
      }
      var big = moved ? 1.15 : 1;
      K.ellipse(ctx, ex, ey, 15 * big, 16 * big);
      K.fillInk(ctx, '#fff6d8', 3);
      var pr = moved ? 9 : mood === 'stern' ? 5 : 6.5;
      K.ellipse(ctx, ex + lookX, ey + lookY, pr, pr + 0.5);
      ctx.fillStyle = K.INK; ctx.fill();
      if (moved) {
        ctx.fillStyle = '#fff';
        K.ellipse(ctx, ex + lookX - 3, ey - 3, 3, 3); ctx.fill();
        K.ellipse(ctx, ex + lookX + 3, ey + 3, 1.6, 1.6); ctx.fill();
        ctx.strokeStyle = 'rgba(120,200,255,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(ex, ey, 15 * big - 2, 16 * big - 2, 0, 0.2, Math.PI - 0.2); ctx.stroke();
      }
      var lid = Math.max(mood === 'stern' ? 0.35 : 0, blink);
      if (lid > 0.02) {
        ctx.save();
        K.ellipse(ctx, ex, ey, 15 * big + 1, 16 * big + 1);
        ctx.clip();
        ctx.fillStyle = SKIN_D;
        ctx.fillRect(ex - 18, ey - 18, 36, 36 * lid);
        ctx.strokeStyle = K.INK; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(ex - 18, ey - 18 + 36 * lid); ctx.lineTo(ex + 18, ey - 18 + 36 * lid); ctx.stroke();
        ctx.restore();
      }
    });
    // brows: inner end (towards the nose) drops when stern, rises when touched
    var inner = { stern: 12, bashful: -8, listen: -10, moved: -14, bawl: -16, swoon: -10 }[mood];
    var outer = { stern: -6, bashful: 2, listen: -10, moved: 4, bawl: 6, swoon: -2 }[mood];
    ctx.strokeStyle = '#3f5a2c';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      var lift = mood === 'listen' && sd === 1 ? -6 : 0;
      ctx.beginPath();
      ctx.moveTo(sd * 52, -262 + outer + lift);
      ctx.lineTo(sd * 14, -262 + inner + lift);
      ctx.stroke();
    });
    // blush
    if (mood !== 'stern') {
      ctx.fillStyle = 'rgba(240,110,130,' + (mood === 'listen' ? 0.25 : 0.5) + ')';
      K.ellipse(ctx, -56, -204, 15, 8); ctx.fill();
      K.ellipse(ctx, 56, -204, 15, 8); ctx.fill();
    }
    // tear streams down the cheeks
    if (moved || mood === 'bawl') {
      ctx.strokeStyle = 'rgba(150,215,255,0.9)';
      ctx.lineWidth = 6;
      [-1, 1].forEach(function (sd) {
        ctx.beginPath();
        ctx.moveTo(sd * 34, -222);
        ctx.quadraticCurveTo(sd * (44 + Math.sin(t * 3 + sd) * 3), -200, sd * 52, -178);
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  /* ---------------- props & effects ---------------- */

  function crown(ctx, x, y, k, size) {
    if (k <= 0 || k >= 1) return;
    var h = size * Math.sin(Math.PI * Math.min(1, k * 1.25));
    for (var j = -3; j <= 3; j++) {
      var bx = x + j * size * 0.1, tx = x + j * size * 0.24;
      var th = h * (1 - Math.abs(j) * 0.17), w = size * 0.09 * (1 - Math.abs(j) * 0.12);
      ctx.beginPath();
      ctx.moveTo(bx - w, y);
      ctx.quadraticCurveTo(tx - w * 0.6, y - th * 0.5, tx, y - th);
      ctx.quadraticCurveTo(tx + w * 0.6, y - th * 0.5, bx + w, y);
      ctx.closePath();
      K.fillInk(ctx, '#d4efff', 2.5);
    }
    K.ellipse(ctx, x, y, size * 0.85 * (0.5 + k), size * 0.12);
    K.fillInk(ctx, '#e8f7ff', 2.5);
  }

  function spray(ctx, t, t0, x, y, n, vx, vy, seed, r) {
    var d = t - t0;
    if (d < 0 || d > 1.4) return;
    for (var i = 0; i < n; i++) {
      var a = (U.rand1(i, seed) - 0.5) * 2;
      var px = x + a * vx * d;
      var py = y + (-vy * (0.6 + 0.6 * U.rand1(i, seed + 1))) * d + 900 * d * d;
      if (py > 360) continue;
      drop(ctx, px, py, r * (0.7 + 0.6 * U.rand1(i, seed + 2)), Math.atan2(900 * d - vy, a * vx) - Math.PI / 2);
    }
  }

  function bigFeet(ctx, t) {
    if (t < T_FEET) return;
    var up = U.easeOutBack(U.clamp((t - T_FEET) / 0.35));
    [[418, -0.16], [520, 0.16]].forEach(function (f, i) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 640, 342);
      ctx.clip();
      ctx.translate(f[0], 342 + (1 - up) * 120);
      ctx.rotate(f[1] + Math.sin(t * 3 + i) * 0.05);
      K.roundRect(ctx, -17, -64, 34, 76, 12);
      K.fillInk(ctx, SKIN, 3.5);
      for (var k = 0; k < 5; k++) {
        var tx = -30 + k * 15, wig = Math.sin(t * 9 + k * 0.9 + i) * 3;
        K.ellipse(ctx, tx, -138 + Math.abs(k - 2) * 6 + wig, 8.5 - Math.abs(k - 2) * 0.6, 10);
        K.fillInk(ctx, SKIN, 3);
      }
      // the sole: broad at the ball, narrow at the heel
      ctx.beginPath();
      ctx.moveTo(-20, -52);
      ctx.quadraticCurveTo(-46, -96, -36, -126);
      ctx.quadraticCurveTo(0, -146, 36, -126);
      ctx.quadraticCurveTo(46, -96, 20, -52);
      ctx.quadraticCurveTo(0, -40, -20, -52);
      ctx.closePath();
      K.fillInk(ctx, SKIN, 4);
      ctx.fillStyle = '#bcd298';
      K.ellipse(ctx, 0, -114, 26, 15); ctx.fill();
      K.ellipse(ctx, 0, -62, 13, 9); ctx.fill();
      ctx.restore();
    });
    // ripples where the feet stick out
    ctx.strokeStyle = 'rgba(235,250,255,0.7)';
    ctx.lineWidth = 2;
    for (var r = 0; r < 2; r++) {
      var ph = ((t - T_FEET) * 0.8 + r * 0.5) % 1;
      ctx.globalAlpha = 1 - ph;
      K.ellipse(ctx, 469, 342, 70 + ph * 80, 6 + ph * 6);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function pipState(t) {
    var x = t < 1.6 ? U.lerp(56, PIP_X, U.invLerp(0, 1.6, t)) : PIP_X;
    var bounce = t < 1.6 ? Math.abs(Math.sin(t * 9)) * 4 : 0;
    if (t > T_WALK) {
      var wk = U.clamp((t - T_WALK) / 2.4);
      x = PIP_X + U.smooth(wk) * 120;
      bounce = Math.abs(Math.sin((t - T_WALK) * 9)) * 4;
    }
    var hop = 16 * U.pulse(t, T_SLAM, T_SLAM + 0.45) + 12 * U.pulse(t, T_TEAR, T_TEAR + 0.4) + 14 * U.pulse(t, T_BIG, T_BIG + 0.45);
    var pose = 'idle', mood = 'happy', eyes = 'normal';
    if (t < T_SLAM) { pose = 'idle'; mood = 'happy'; }
    else if (t < 2.4) { pose = 'up'; mood = 'shock'; }
    else if (t < 5.4) { pose = 'clutch'; mood = 'shock'; }
    else if (t < 8.4) { pose = 'hold'; mood = t > 7.0 ? 'happy' : 'neutral'; }
    else if (t < 10.6) { pose = 'idle'; mood = 'neutral'; }
    else if (t < 12.1) { pose = 'shrug'; mood = 'shock'; }
    else if (t < T_TEAR) { pose = 'point'; mood = t > 13.9 ? 'happy' : 'neutral'; eyes = t < 13.9 ? 'narrow' : 'normal'; }
    else if (t < 16.1) { pose = 'up'; mood = 'shock'; }
    else if (t < 19.9) { pose = 'idle'; mood = 'smug'; }
    else if (t < 22.6) { pose = t < 21.0 ? 'hips' : 'point'; mood = 'happy'; }
    else if (t < T_BIG) { pose = 'shrug'; mood = 'shock'; }
    else if (t < T_BIG + 0.9) { pose = 'up'; mood = 'shock'; }
    else if (t < T_WALK) { pose = 'shrug'; mood = 'sad'; }
    else { pose = 'idle'; mood = 'smug'; }
    var wet = t > T_TEAR ? (t > T_BIG + 0.35 ? 2 : 1) : 0;
    return { x: x, y: DECK - bounce - hop, pose: pose, mood: mood, eyes: eyes, wet: wet };
  }

  function drawPip(ctx, t, m) {
    var p = pipState(t);
    var sc = 0.56;
    K.shadow(ctx, p.x, DECK + 1, 40, 0.25);
    if (p.wet) {
      ctx.fillStyle = 'rgba(120,190,235,0.55)';
      K.ellipse(ctx, p.x, DECK + 1, 22 + p.wet * 8, 3); ctx.fill();
    }
    var a = K.character(ctx, {
      x: p.x, y: p.y, scale: sc, facing: 1, t: t, seed: 14,
      skin: '#f6d1b6', body: '#b9c6d3', legs: '#8f9dad', shoes: '#56606e', head: 'round',
      hair: { style: 'bob', color: '#d9822b' }, eyes: p.eyes, mood: p.mood, mouth: m, pose: p.pose,
      acc: ['helmet', 'badge', 'blush'], accColor: '#d3dbe4',
    });
    // red plume on the helmet (droops when soaked)
    var bx = p.x - 2 * sc, by = p.y - 176 * sc;
    var droop = p.wet === 2 ? 22 : p.wet === 1 ? 8 : 0;
    var sw = Math.sin(t * 5) * 2;
    ctx.beginPath();
    ctx.moveTo(bx, by + 2);
    ctx.quadraticCurveTo(bx - 4, by - 20 + droop * 0.6, bx - 20 + sw, by - 18 + droop);
    ctx.quadraticCurveTo(bx - 8, by - 8 + droop * 0.4, bx + 3, by + 2);
    ctx.closePath();
    K.fillInk(ctx, '#e2483d', 2);
    // props: a button and a grape
    if (p.pose === 'hold') {
      var hx = a.hand.x, hy = a.hand.y;
      K.ellipse(ctx, hx + 1, hy - 8, 6, 6);
      K.fillInk(ctx, '#a0663a', 1.8);
      ctx.fillStyle = K.INK;
      for (var i = 0; i < 4; i++) { K.ellipse(ctx, hx + 1 + (i % 2 ? 1.8 : -1.8), hy - 8 + (i < 2 ? -1.8 : 1.8), 0.9, 0.9); ctx.fill(); }
      K.ellipse(ctx, hx + 10, hy - 4, 4.5, 4.5);
      K.fillInk(ctx, '#8e44ad', 1.8);
      ctx.strokeStyle = '#4f7a3c'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(hx + 10, hy - 8); ctx.lineTo(hx + 12, hy - 12); ctx.stroke();
    }
    // dripping wet
    if (p.wet) {
      for (var d = 0; d < 2 + p.wet * 2; d++) {
        var per = 0.7 + U.rand1(d, 301) * 0.4;
        var ph = ((t + U.rand1(d, 302)) % per) / per;
        var dx = p.x - 16 + U.rand1(d, 303) * 32;
        ctx.globalAlpha = 1 - ph * 0.6;
        drop(ctx, dx, p.y - 90 * sc + U.rand1(d, 304) * 40 * sc + ph * ph * 50, 2.2, 0, TEAR);
      }
      ctx.globalAlpha = 1;
    }
    // a fish landed on his helmet
    if (t > T_BIG + 0.65) {
      var fk = U.easeOutBack(U.clamp((t - T_BIG - 0.65) / 0.25));
      var flop = Math.sin(t * 14) * 0.35 * (t < T_BIG + 2.2 ? 1 : 0.3);
      ctx.save();
      ctx.translate(bx + 2, by - 4 - (1 - fk) * 60);
      ctx.rotate(flop);
      K.ellipse(ctx, 0, 0, 10, 5);
      K.fillInk(ctx, '#ff9f45', 2);
      ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(-17, -6); ctx.lineTo(-17, 6); ctx.closePath();
      K.fillInk(ctx, '#ff9f45', 2);
      ctx.fillStyle = K.INK;
      K.ellipse(ctx, 5, -1, 1.3, 1.3); ctx.fill();
      ctx.restore();
    }
    return a;
  }

  /* ---------------- the scene ---------------- */

  DB.registerScene({
    id: 'trolltoll',
    title: 'The Toll of Grumblebridge',
    genre: 'Fantasy',
    blurb: "The toll isn't gold. It's a compliment. Sir Pip is terrible at compliments.",
    difficulty: 2,
    duration: DUR,
    order: 5,
    music: 'fantasy',
    palette: ['#7fb36b', '#4b93c0', '#e2483d'],
    cast: {
      grumble: { name: 'Grumble', color: '#a8e86f', voice: { pitch: 70, rate: 4.8, timbre: 'gruff' } },
      pip: { name: 'Sir Pip', color: '#ffd166', voice: { pitch: 275, rate: 7.6, timbre: 'bright' } },
    },
    lines: [
      { who: 'grumble', text: 'HALT! None shall cross without paying the TOLL!', start: 2.4, end: 4.8 },
      { who: 'pip', text: 'I-I have gold! Well... a button. And a grape.', start: 5.6, end: 8.3 },
      { who: 'grumble', text: 'No gold. The toll is... a COMPLIMENT.', start: 9.1, end: 11.5 },
      { who: 'pip', text: 'Um... you have very... very... BIG feet?', start: 12.3, end: 15.0 },
      { who: 'grumble', text: "Nobody's ever... noticed my feet before.", start: 16.3, end: 19.2 },
      { who: 'pip', text: 'And your breath smells like... a WET CABBAGE!', start: 20.0, end: 22.4 },
      { who: 'grumble', text: "That's the NICEST thing anyone's EVER said!", start: 23.2, end: 25.9 },
    ],
    sfx: [
      { t: T_RISE0 + 0.05, type: 'splash' }, // he bursts out of the river
      { t: T_SLAM, type: 'thud' },
      { t: T_TEAR, type: 'splash' },
      { t: T_BIG, type: 'splash' },
      { t: T_FEET, type: 'boing' },
    ],
    draw: function (ctx, t, s) {
      t = U.clamp(t, 0, DUR);
      var mouth = (s && s.mouth) || {};
      var st = trollState(t);
      var sh1 = K.shake(t, T_SLAM, 0.4, 7), sh2 = K.shake(t, T_BIG, 0.6, 8);

      ctx.save();
      K.applyCamera(ctx, K.cameraAt(SHOTS, t), { x: sh1.x + sh2.x, y: sh1.y + sh2.y });

      sky(ctx, t);
      hills(ctx, t);
      river(ctx, t);
      bridge(ctx, t);
      drawPip(ctx, t, mouth.pip || 0);

      // dust off the bridge when the arm slams down
      if (t > T_SLAM && t < T_SLAM + 0.7) {
        var dk = (t - T_SLAM) / 0.7;
        ctx.fillStyle = 'rgba(230,215,185,' + (1 - dk) * 0.8 + ')';
        for (var i = 0; i < 6; i++) {
          K.ellipse(ctx, 282 + (i - 2.5) * 18 * (1 + dk * 2), DECK - 6 - dk * 16 - (i % 2) * 6, 8 + dk * 10, 6 + dk * 6);
          ctx.fill();
        }
      }

      // something big is down there...
      if (t < T_RISE0 + 0.1) {
        ctx.strokeStyle = 'rgba(235,250,255,0.85)';
        ctx.lineWidth = 2;
        for (var b = 0; b < 7; b++) {
          var bp = ((t * 1.4 + U.rand1(b, 601)) % 1);
          var bxx = TX - 60 + U.rand1(b, 602) * 120;
          K.ellipse(ctx, bxx, TY - 4 - bp * 10, 3 + bp * 5, 1.5 + bp * 2.5);
          ctx.globalAlpha = 1 - bp;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      drawTroll(ctx, t, mouth.grumble || 0, st);
      // ripples round his waist
      if (t > T_RISE0 && t < T_BIG) {
        ctx.strokeStyle = 'rgba(235,250,255,0.75)';
        ctx.lineWidth = 2.5;
        for (var r = 0; r < 3; r++) {
          var ph = (t * 0.6 + r / 3) % 1;
          ctx.globalAlpha = (1 - ph) * U.ramp(t, T_RISE0, T_RISE0 + 0.4);
          K.ellipse(ctx, TX, TY + 2, 128 + ph * 70, 7 + ph * 8);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      crown(ctx, TX, TY, U.clamp((t - T_RISE0) / 0.8), 110);

      // the single enormous tear: eye -> arc -> SPLOOSH on Sir Pip
      if (t > T_TEAR0 - 0.4 && t < T_TEAR) {
        var eye = trollToWorld(-31, -222, st, true);
        var grow = U.clamp((t - (T_TEAR0 - 0.4)) / 0.4);
        if (t < T_TEAR0) drop(ctx, eye.x, eye.y + grow * 6, 3 + grow * 6, 0);
        else {
          var k = U.invLerp(T_TEAR0, T_TEAR, t);
          var tx = U.lerp(eye.x, PIP_X + 14, k), ty = U.lerp(eye.y + 6, DECK - 30, k) - Math.sin(k * Math.PI) * 50;
          drop(ctx, tx, ty, 9, -1.1 + k * 0.6);
        }
      }
      crown(ctx, PIP_X + 10, DECK + 2, U.clamp((t - T_TEAR) / 0.5), 58);
      spray(ctx, t, T_TEAR, PIP_X + 10, DECK - 4, 10, 120, 220, 401, 3);

      // bawling: two fountains of tears
      if (t > 23.1 && t < T_SWOON + 0.2) {
        var amt = U.ramp(t, 23.1, 23.5) * (1 - U.ramp(t, T_SWOON - 0.1, T_SWOON + 0.2));
        [-1, 1].forEach(function (sd) {
          var e = trollToWorld(sd * 31, -236, st, true);
          for (var i2 = 0; i2 < 11; i2++) {
            var ph2 = (t * 1.5 + i2 / 11) % 1;
            var fx = e.x + sd * ph2 * 175, fy = e.y - 70 * ph2 + 300 * ph2 * ph2;
            ctx.globalAlpha = amt;
            drop(ctx, fx, fy, 4 + 2 * (1 - ph2), Math.atan2(-70 + 600 * ph2, sd * 175) - Math.PI / 2);
          }
        });
        ctx.globalAlpha = 1;
      }
      // swooning hearts
      if (t > T_SWOON - 0.3 && t < T_BIG + 0.2) {
        for (var h = 0; h < 3; h++) {
          var hp = trollToWorld(-40 + h * 40, -300, st, true);
          heart(ctx, hp.x, hp.y - ((t * 40 + h * 13) % 30), 8, 1);
        }
      }

      // the big one
      crown(ctx, 560, 344, U.clamp((t - T_BIG) / 0.9), 230);
      spray(ctx, t, T_BIG, 560, 300, 16, 420, 560, 451, 6);
      if (t > T_BIG + 0.3 && t < T_BIG + 1.6) {
        var rk = t - T_BIG - 0.3;
        for (var d = 0; d < 26; d++) {
          var dx = U.rand1(d, 501) * 640;
          var dy = -20 - U.rand1(d, 502) * 260 + rk * 520;
          if (dy > -10 && dy < 370) drop(ctx, dx, dy, 3 + U.rand1(d, 503) * 2, 0);
        }
      }
      bigFeet(ctx, t);

      K.sfxWord(ctx, t, T_SLAM, 0.8, 'THOOM!', 316, 132, '#ffd23f', -0.12);
      K.burst(ctx, 282, DECK - 4, 36, U.pulse(t, T_SLAM, T_SLAM + 0.5));
      K.sfxWord(ctx, t, T_TEAR, 0.9, 'SPLOSH!', PIP_X + 44, 76, '#bfe8ff', 0.1);
      K.sfxWord(ctx, t, T_BIG, 0.85, 'KER-SPLOOSH!', 430, 96, '#bfe8ff', -0.08);
      K.sfxWord(ctx, t, T_FEET, 0.8, 'BOING!', 470, 214, '#ffd23f', 0.12);
      ctx.restore();

      K.vignette(ctx, 0.28);
      K.letterbox(ctx, U.ramp(t, 28.8, 30.0));
      if (t > 29.5) {
        ctx.fillStyle = 'rgba(0,0,0,' + U.ramp(t, 29.5, 30.5) * 0.85 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
    },
  });
})();
