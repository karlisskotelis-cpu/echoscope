/* DUB BOOTH scene: Hedgerow Diaries — a hushed nature documentary that goes badly wrong. */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;

  var DUR = 30.0;
  var T_BOING = 9.8, T_POP = 11.4, T_SCREAM = 12.4, T_LUNGE = 24.72, T_THUD = 25.1;
  var FOX = '#ea7a2c', FOX_D = '#c25e1e', CREAM = '#fff2de', SOCK = '#3b2417';
  var BAND = 281; // top of the tall grass band the fox hides in
  var SERIF = 'Georgia, "Times New Roman", serif';

  // Camera keyframes (until the camera gets knocked over; after that see fallenView()).
  var SHOTS = [
    { t: 0.0, z: 1.0, x: 320, y: 180, cut: true },
    { t: 2.3, z: 1.15, x: 360, y: 200 },
    { t: 5.8, z: 1.75, x: 392, y: 216 },          // reverent push-in on the fox
    { t: 9.5, z: 1.85, x: 386, y: 224 },
    { t: 9.55, z: 1.15, x: 356, y: 206, cut: true }, // wide: the pounce
    { t: 11.35, z: 1.18, x: 350, y: 206 },
    { t: 11.4, z: 1.9, x: 276, y: 214, cut: true },  // pop! ...stare.
    { t: 12.35, z: 2.0, x: 274, y: 214 },
    { t: 12.4, z: 2.6, x: 272, y: 228, cut: true },  // SCREAM
    { t: 14.8, z: 2.8, x: 272, y: 229 },
    { t: 14.85, z: 1.25, x: 330, y: 204, cut: true }, // rattled wide: birds bolt
    { t: 17.9, z: 1.45, x: 320, y: 214 },
    { t: 18.6, z: 1.45, x: 318, y: 222, cut: true },  // the fox advances
    { t: 21.6, z: 1.7, x: 312, y: 206 },
    { t: 22.0, z: 1.55, x: 314, y: 202, cut: true },  // the narrator snaps
    { t: 24.7, z: 1.82, x: 312, y: 206 },
    { t: 25.1, z: 1.9, x: 312, y: 206 },
  ];

  /* ---------------- helpers ---------------- */

  function hedgeTop(x) {
    return 146 + 12 * Math.sin(x * 0.018 + 0.6) + 7 * Math.sin(x * 0.051 + 2.0) + 4 * Math.sin(x * 0.13);
  }

  function handheld(t) {
    var amp = 0.9;
    amp += 4.5 * U.ramp(t, T_SCREAM, T_SCREAM + 0.1) * (1 - U.ramp(t, 14.6, 15.0));
    amp += 2.2 * U.ramp(t, 14.8, 14.9) * (1 - U.ramp(t, 16.5, 18.5));
    amp += 6.0 * U.ramp(t, 22.0, 22.15) * (1 - U.ramp(t, 24.6, 24.8));
    var fq = amp > 2 ? 22 : 1.4;
    var s1 = K.shake(t, T_SCREAM, 1.2, 10), s2 = K.shake(t, T_THUD, 0.6, 14);
    return {
      x: (U.noise1(t * fq, 5) - 0.5) * 2 * amp + s1.x + s2.x,
      y: (U.noise1(t * fq, 9) - 0.5) * 2 * amp + s1.y + s2.y,
    };
  }

  /* ---------------- the meadow ---------------- */

  function sky(ctx, t) {
    K.vgrad(ctx, -200, -200, 1040, 420, [[0, '#f08a4b'], [0.45, '#f6a75c'], [0.75, '#fbcd88'], [1, '#fde6b8']]);
    // sun + glow
    var sx = 552, sy = 134;
    var g = ctx.createRadialGradient(sx, sy, 10, sx, sy, 300);
    g.addColorStop(0, 'rgba(255,246,214,0.9)');
    g.addColorStop(0.25, 'rgba(255,214,140,0.45)');
    g.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - 300, sy - 300, 600, 410); // below that the hedge and meadow cover it
    K.ellipse(ctx, sx, sy, 30, 30);
    ctx.fillStyle = '#fff4d6';
    ctx.fill();
    // soft rays
    ctx.fillStyle = 'rgba(255,240,200,0.08)';
    ctx.beginPath();
    for (var i = 0; i < 4; i++) {
      var a = 2.3 + i * 0.4 + Math.sin(t * 0.25 + i) * 0.03;
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(a - 0.05) * 520, sy + Math.sin(a - 0.05) * 520);
      ctx.lineTo(sx + Math.cos(a + 0.05) * 520, sy + Math.sin(a + 0.05) * 520);
      ctx.closePath();
    }
    ctx.fill();
    // long peach clouds drifting
    ctx.fillStyle = 'rgba(255,214,190,0.55)';
    [[60, 62, 90], [300, 44, 120], [470, 82, 70], [-140, 90, 80]].forEach(function (c, j) {
      var x = ((c[0] + t * (3 + j)) % 980) - 160;
      K.ellipse(ctx, x, c[1], c[2], 7);
      ctx.fill();
      K.ellipse(ctx, x + c[2] * 0.4, c[1] - 5, c[2] * 0.5, 6);
      ctx.fill();
    });
    // distant tree line peeking over the hedge
    ctx.fillStyle = '#b98a7a';
    ctx.beginPath();
    ctx.moveTo(-200, 220);
    for (var x = -200; x <= 840; x += 20) ctx.lineTo(x, 138 + 10 * Math.sin(x * 0.03) + 6 * Math.sin(x * 0.11 + 1));
    ctx.lineTo(840, 220);
    ctx.closePath();
    ctx.fill();
    [[96, 118, 22], [282, 112, 26], [430, 124, 18]].forEach(function (tr) {
      ctx.fillStyle = '#a77d72';
      K.ellipse(ctx, tr[0], tr[1], tr[2], tr[2] * 0.9);
      ctx.fill();
      ctx.fillRect(tr[0] - 2, tr[1], 4, 30);
    });
  }

  function hedge(ctx, t) {
    // solid mass first so the bumpy blobs never leave gaps
    ctx.fillStyle = '#34501f';
    ctx.beginPath();
    ctx.moveTo(-200, 250);
    for (var x = -200; x <= 840; x += 12) ctx.lineTo(x, hedgeTop(x) + 12);
    ctx.lineTo(840, 250);
    ctx.closePath();
    ctx.fill();
    var sway = Math.sin(t * 0.9) * 1.2;
    var i, cx, cy, r;
    ctx.fillStyle = '#466a26';
    ctx.beginPath();
    for (i = 0; i < 64; i++) {
      cx = -200 + i * 16.5 + U.rand1(i, 4) * 6;
      r = 13 + U.rand1(i, 5) * 9;
      cy = hedgeTop(cx) + r - 2;
      ctx.moveTo(cx + r + sway, cy);
      ctx.arc(cx + sway, cy, r, 0, Math.PI * 2);
    }
    ctx.fill();
    // sunlit leaf clumps (sun is to the right)
    ctx.fillStyle = '#7f9a3a';
    ctx.beginPath();
    for (i = 0; i < 64; i++) {
      cx = -200 + i * 16.5 + U.rand1(i, 4) * 6;
      r = 13 + U.rand1(i, 5) * 9;
      cy = hedgeTop(cx) + r - 2;
      var hx = cx + r * 0.3 + sway * 1.3, hy = cy - r * 0.35;
      ctx.moveTo(hx + r * 0.5, hy);
      ctx.arc(hx, hy, r * 0.5, 0, Math.PI * 2);
    }
    ctx.fill();
    // depth: darker lower hedge
    K.vgrad(ctx, -200, 200, 1040, 50, [[0, 'rgba(30,50,20,0)'], [1, 'rgba(30,50,20,0.55)']]);
    // hawthorn blossom + berries
    for (i = 0; i < 70; i++) {
      var bx = -160 + U.rand1(i, 12) * 960;
      var by = hedgeTop(bx) + 8 + U.rand1(i, 13) * 70;
      ctx.fillStyle = i % 4 === 0 ? '#c9302c' : i % 3 ? '#fff6ea' : '#ffc9d6';
      ctx.fillRect(bx + sway, by, 3, 3);
    }
  }

  function meadow(ctx, t) {
    K.vgrad(ctx, -200, 226, 1040, 340, [[0, '#dcc35c'], [0.18, '#bdb84b'], [0.45, '#8aa33b'], [1, '#517029']]);
    // distant flowers
    for (var i = 0; i < 90; i++) {
      var x = -160 + U.rand1(i, 21) * 960, y = 236 + U.rand1(i, 22) * 52;
      var c = U.rand1(i, 23);
      ctx.fillStyle = c < 0.3 ? '#e8452f' : c < 0.6 ? '#fff8ee' : '#ffd23f';
      var rr = 1.2 + (y - 236) / 30;
      ctx.fillRect(x, y, rr, rr);
    }
    // swaying mid grass
    ctx.strokeStyle = 'rgba(80,110,30,0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (var j = 0; j < 110; j++) {
      var gx = -160 + U.rand1(j, 31) * 960, gy = 240 + U.rand1(j, 32) * 46;
      var h = 6 + (gy - 236) * 0.25;
      var sw = Math.sin(t * 1.7 + gx * 0.04) * 2.5;
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(gx + sw * 0.4, gy - h * 0.6, gx + sw, gy - h);
    }
    ctx.stroke();
  }

  function grassBand(ctx, t) {
    var sw = function (x) { return Math.sin(t * 1.6 + x * 0.035) * 4; };
    ctx.beginPath();
    ctx.moveTo(-200, 600);
    ctx.lineTo(-200, BAND + 4);
    for (var x = -200; x <= 840; x += 9) {
      var tip = BAND - 12 - 8 * U.rand1(Math.round(x), 41);
      ctx.lineTo(x + 4 + sw(x), tip);
      ctx.lineTo(x + 9, BAND + 4);
    }
    ctx.lineTo(840, 600);
    ctx.closePath();
    var g = ctx.createLinearGradient(0, BAND - 20, 0, 400);
    g.addColorStop(0, '#a9b543');
    g.addColorStop(0.35, '#78963a');
    g.addColorStop(1, '#3f5c22');
    ctx.fillStyle = g;
    ctx.fill();
    // blade highlights
    ctx.strokeStyle = 'rgba(230,226,120,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var i = 0; i < 90; i++) {
      var bx = -180 + U.rand1(i, 51) * 1000, by = BAND + 14 + U.rand1(i, 52) * 70;
      var h = 14 + U.rand1(i, 53) * 16;
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + sw(bx) * 0.3, by - h * 0.6, bx + sw(bx) * 1.2, by - h);
    }
    ctx.stroke();
    // dandelions and daisies in the near grass
    for (var d = 0; d < 26; d++) {
      var fx = -160 + U.rand1(d, 61) * 960, fy = BAND + 20 + U.rand1(d, 62) * 60;
      var s = sw(fx) * 0.8;
      ctx.strokeStyle = '#4f7426';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(fx, fy + 12); ctx.lineTo(fx + s, fy); ctx.stroke();
      ctx.fillStyle = d % 3 ? '#fffaf0' : '#ffd23f';
      K.ellipse(ctx, fx + s, fy, 3.4, 3.4);
      ctx.fill();
      ctx.fillStyle = '#f2a516';
      ctx.fillRect(fx + s - 1, fy - 1, 2, 2);
    }
  }

  function foregroundBlades(ctx, t) {
    ctx.fillStyle = 'rgba(40,62,24,0.92)';
    ctx.beginPath();
    for (var i = 0; i < 14; i++) {
      var side = i < 7 ? 0 : 1;
      var x = side ? 560 + (i - 7) * 16 : -30 + i * 14;
      var h = 70 + U.rand1(i, 71) * 60;
      var sw = Math.sin(t * 1.3 + i) * 6;
      ctx.moveTo(x - 7, 380);
      ctx.quadraticCurveTo(x - 4, 380 - h * 0.6, x + sw + (side ? -14 : 14), 380 - h);
      ctx.quadraticCurveTo(x + 4, 380 - h * 0.5, x + 7, 380);
      ctx.closePath();
    }
    ctx.fill();
  }

  function motes(ctx, t) {
    ctx.fillStyle = '#fff3c4';
    for (var i = 0; i < 40; i++) {
      var x = ((U.rand1(i, 81) * 960 + t * (6 + 6 * U.rand1(i, 82))) % 960) - 160;
      var y = 60 + U.rand1(i, 83) * 240 + Math.sin(t * 0.8 + i) * 8;
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 2 + i * 1.7);
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  function bee(ctx, t) {
    var x = 536 + Math.sin(t * 0.7) * 60 + Math.sin(t * 2.3) * 10, y = 222 + Math.sin(t * 1.9) * 22;
    var flap = Math.floor(t * 34) % 2;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    K.ellipse(ctx, x - 1, y - 5, 4, flap ? 2.5 : 4.5, -0.4);
    ctx.fill();
    K.ellipse(ctx, x, y, 5, 3.6);
    K.fillInk(ctx, '#ffcc33', 1.4);
    ctx.fillStyle = K.INK;
    ctx.fillRect(x - 1.5, y - 3.2, 1.6, 6.4);
    ctx.fillRect(x + 1.6, y - 3, 1.4, 6);
  }

  function butterfly(ctx, t) {
    // flutters near the fox, then flees the pounce
    var x = 336 + Math.sin(t * 1.3) * 26, y = 246 + Math.sin(t * 2.6) * 10;
    if (t > T_BOING) {
      var k = t - T_BOING;
      x -= k * 46;
      y -= k * 30 + Math.sin(k * 5) * 6;
    }
    if (y < -60) return;
    var w = Math.abs(Math.sin(t * 13));
    ctx.save();
    ctx.translate(x, y);
    [-1, 1].forEach(function (s) {
      ctx.save();
      ctx.scale(s * (0.25 + 0.75 * w), 1);
      K.ellipse(ctx, 5, -3, 6, 5, -0.4);
      K.fillInk(ctx, '#c7a6ff', 1.3);
      K.ellipse(ctx, 4, 4, 4, 3.4, 0.4);
      K.fillInk(ctx, '#e6d6ff', 1.3);
      ctx.restore();
    });
    ctx.fillStyle = K.INK;
    ctx.fillRect(-0.8, -5, 1.6, 10);
    ctx.restore();
  }

  // [perch x, flight direction, launch delay after the scream]
  var BIRDS = [[232, -1, 0.1], [352, 1, 0.35], [150, -1, 2.6], [440, 1, 2.8], [520, 1, 3.1], [600, 1, 3.5]];
  function birds(ctx, t) {
    for (var i = 0; i < BIRDS.length; i++) {
      var bx = BIRDS[i][0], dir = BIRDS[i][1];
      var by = hedgeTop(bx) - 3;
      var dt = t - (T_SCREAM + BIRDS[i][2]);
      var x = bx, y = by;
      ctx.save();
      if (dt > 0) {
        x += dir * (dt * 58 + dt * dt * 6);
        y -= dt * 26 + dt * dt * 3;
        if (y < -40) { ctx.restore(); continue; }
        ctx.translate(x, y);
        var fl = Math.sin(dt * 34 + i);
        ctx.strokeStyle = '#3a2b2a';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-8, -fl * 6);
        ctx.quadraticCurveTo(-3, -2, 0, 0);
        ctx.quadraticCurveTo(3, -2, 8, -fl * 6);
        ctx.stroke();
        K.ellipse(ctx, 0, 0.5, 3, 2.2);
        ctx.fillStyle = '#3a2b2a';
        ctx.fill();
      } else {
        // perched, with a little hop now and then
        var hop = Math.max(0, Math.sin(t * 3 + i * 2)) > 0.97 ? 2 : 0;
        ctx.translate(x, y - hop);
        ctx.scale(dir, 1);
        K.ellipse(ctx, 0, -4, 5, 4);
        K.fillInk(ctx, '#6b4a3a', 1.4);
        K.ellipse(ctx, 4, -8, 3, 3);
        K.fillInk(ctx, '#6b4a3a', 1.4);
        ctx.fillStyle = '#e8803a';
        ctx.fillRect(1, -5, 5, 2.4);
        ctx.fillStyle = '#ffb347';
        ctx.fillRect(6.5, -8.5, 2.5, 1.4);
      }
      ctx.restore();
    }
  }

  function leaves(ctx, t) {
    if (t < T_SCREAM) return;
    for (var i = 0; i < 12; i++) {
      var dt = t - T_SCREAM - 0.1 - U.rand1(i, 91) * 0.6;
      if (dt < 0 || dt > 6) continue;
      var x = 120 + U.rand1(i, 92) * 420 + Math.sin(dt * 2 + i) * 14;
      var y = hedgeTop(x) + 10 + dt * 26;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(dt * 3 + i);
      ctx.globalAlpha = 1 - U.ramp(dt, 4.5, 6);
      K.ellipse(ctx, 0, 0, 4, 2);
      ctx.fillStyle = i % 3 ? '#6f8f33' : '#fff3e8';
      ctx.fill();
      ctx.restore();
    }
  }

  /* ---------------- the fox ---------------- */

  function legPts(o, bodyY, t) {
    var H = [[-24, bodyY + 8], [-14, bodyY + 11], [16, bodyY + 8], [26, bodyY + 11]];
    var mode = o.legs || 'stand', out = [];
    for (var i = 0; i < 4; i++) {
      var hx = H[i][0], hy = H[i][1], back = i < 2;
      var fx = hx + (back ? -2 : 2), fy = 0;
      if (mode === 'leap') { fx = hx + (back ? -26 : 26); fy = hy + 12; }
      else if (mode === 'kick') { var k = Math.sin(t * 24 + i * 1.9); fx = hx + (back ? -8 : 8) + k * 6; fy = hy + 22 + k * 5; }
      else if (mode === 'walk') {
        var ph = (o.phase || 0) + (i === 0 || i === 3 ? 0 : Math.PI);
        fx = hx + Math.sin(ph) * 9;
        fy = -Math.max(0, Math.cos(ph)) * 6;
      } else if (mode === 'splay') { fx = hx + (back ? -11 : 11); }
      out.push([hx, hy, fx, fy]);
    }
    if (o.paw > 0) {
      var p = out[3];
      p[2] = U.lerp(p[2], p[0] + 30, o.paw);
      p[3] = U.lerp(p[3], p[1] - 16 + Math.sin(t * 12) * 3, o.paw);
    }
    return out;
  }

  function foxLeg(ctx, L, col) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 10.5;
    ctx.beginPath(); ctx.moveTo(L[0], L[1]); ctx.lineTo(L[2], L[3]); ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 6.5;
    ctx.beginPath(); ctx.moveTo(L[0], L[1]); ctx.lineTo(L[2], L[3]); ctx.stroke();
    ctx.strokeStyle = SOCK;
    ctx.beginPath(); ctx.moveTo(U.lerp(L[0], L[2], 0.5), U.lerp(L[1], L[3], 0.5)); ctx.lineTo(L[2], L[3]); ctx.stroke();
    K.ellipse(ctx, L[2] + 2, L[3] - 1, 5.5, 3.8);
    K.fillInk(ctx, SOCK, 2);
  }

  /**
   * A stylised red fox. Ground point (o.x, o.y); body seen side-on, head always turned to camera.
   * o = {x, y, scale, facing, t, mouth, mood:'calm'|'focus'|'stare'|'scream'|'angry'|'shock'|'smug',
   *      crouch, rot, legs:'stand'|'leap'|'kick'|'walk'|'splay', phase, paw, earsBack, bristle,
   *      tuft, lookX, lookY, headTilt, headScale, tailWag, bodyTilt}
   * The jaw drops open with o.mouth (0..1).
   */
  function fox(ctx, o) {
    var t = o.t, sc = o.scale || 1, f = o.facing === -1 ? -1 : 1;
    var cr = U.clamp(o.crouch || 0);
    var bodyY = -40 + cr * 12;
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(sc * f, sc);
    if (o.rot) { ctx.translate(0, bodyY); ctx.rotate(o.rot); ctx.translate(0, -bodyY); }
    var legs = legPts(o, bodyY, t);

    // tail: a big bushy brush with a white tip
    ctx.save();
    ctx.translate(-30, bodyY - 4);
    ctx.rotate(0.42 + Math.sin(t * 2.2) * 0.1 + (o.tailWag || 0) - cr * 0.2);
    tailPath(ctx);
    ctx.fillStyle = FOX;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = CREAM;
    K.ellipse(ctx, -70, -6, 15, 18);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,40,10,0.18)';
    ctx.fillRect(-80, 2, 90, 20);
    ctx.restore();
    tailPath(ctx);
    ctx.lineWidth = 2.8; ctx.strokeStyle = K.INK; ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    foxLeg(ctx, legs[0], FOX_D);
    foxLeg(ctx, legs[2], FOX_D);

    // body
    ctx.save();
    ctx.translate(0, bodyY);
    ctx.rotate(cr * 0.16 + (o.bodyTilt || 0));
    K.ellipse(ctx, 0, 0, 37, 19);
    ctx.fillStyle = FOX;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = CREAM;
    K.ellipse(ctx, 8, 15, 28, 9);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,40,10,0.15)';
    K.ellipse(ctx, -8, -16, 30, 7);
    ctx.fill();
    ctx.restore();
    K.ellipse(ctx, 0, 0, 37, 19);
    ctx.lineWidth = 2.8; ctx.strokeStyle = K.INK; ctx.stroke();
    ctx.restore();

    foxLeg(ctx, legs[1], FOX);
    foxLeg(ctx, legs[3], FOX);

    // neck + white bib
    ctx.save();
    ctx.translate(24, bodyY - 14 + cr * 6);
    ctx.rotate(0.35);
    K.ellipse(ctx, 0, 0, 14, 20);
    K.fillInk(ctx, FOX, 2.8);
    ctx.fillStyle = CREAM;
    K.ellipse(ctx, 4, 5, 8.5, 13);
    ctx.fill();
    ctx.restore();

    // head
    ctx.save();
    ctx.translate(31, bodyY - 40 + cr * 9);
    ctx.rotate(o.headTilt || 0);
    var hs = o.headScale || 1;
    ctx.scale(hs, hs);
    foxHead(ctx, t, o, f);
    ctx.restore();

    ctx.restore();
  }

  function tailPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(2, -9);
    ctx.quadraticCurveTo(-30, -30, -62, -16);
    ctx.quadraticCurveTo(-76, -8, -64, 4);
    ctx.quadraticCurveTo(-34, 16, 2, 8);
    ctx.closePath();
  }

  function facePath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-22, -12);
    ctx.quadraticCurveTo(-20, -27, 0, -27);
    ctx.quadraticCurveTo(20, -27, 22, -12);
    ctx.lineTo(33, 3);
    ctx.lineTo(22, 7);
    ctx.quadraticCurveTo(13, 20, 0, 26);
    ctx.quadraticCurveTo(-13, 20, -22, 7);
    ctx.lineTo(-33, 3);
    ctx.closePath();
  }

  function foxHead(ctx, t, o, f) {
    var m = U.clamp(o.mouth || 0), mood = o.mood || 'calm';
    var eb = o.earsBack || 0, br = o.bristle || 0;
    var i;
    // bristling ruff (when furious)
    if (br > 0) {
      ctx.beginPath();
      for (i = 0; i < 36; i++) {
        var a = (i / 36) * Math.PI * 2;
        var r = (i % 2 ? 28 : 28 + 13 * br) + Math.sin(t * 47 + i) * 2.5 * br;
        ctx.lineTo(Math.cos(a) * r * 1.2, Math.sin(a) * r + 3);
      }
      ctx.closePath();
      K.fillInk(ctx, FOX_D, 2.4);
    }
    // ears
    var tw = K.blink(t, 41) * 0.35;
    [-1, 1].forEach(function (s) {
      ctx.save();
      ctx.translate(s * 15, -15);
      ctx.rotate(s * (0.2 + eb * 0.95) + (s === 1 ? tw : 0));
      ctx.beginPath();
      ctx.moveTo(-11, 6);
      ctx.quadraticCurveTo(-9, -18, 0, -35);
      ctx.quadraticCurveTo(9, -18, 11, 6);
      ctx.closePath();
      ctx.fillStyle = FOX;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = SOCK;
      ctx.fillRect(-12, -38, 24, 15);
      ctx.restore();
      ctx.lineWidth = 2.6; ctx.strokeStyle = K.INK; ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-6, 4);
      ctx.quadraticCurveTo(-4, -10, 0, -20);
      ctx.quadraticCurveTo(4, -10, 6, 4);
      ctx.closePath();
      ctx.fillStyle = '#ffd9c0';
      ctx.fill();
      ctx.restore();
    });
    // face
    facePath(ctx);
    ctx.fillStyle = FOX;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(-34, 2);
    ctx.quadraticCurveTo(-14, -3, -6, 7);
    ctx.quadraticCurveTo(0, 3, 6, 7);
    ctx.quadraticCurveTo(14, -3, 34, 2);
    ctx.lineTo(34, 30);
    ctx.lineTo(-34, 30);
    ctx.closePath();
    ctx.fillStyle = CREAM;
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    K.ellipse(ctx, 6, -20, 12, 5, 0.2);
    ctx.fill();
    ctx.restore();
    facePath(ctx);
    ctx.lineWidth = 2.8; ctx.strokeStyle = K.INK; ctx.lineJoin = 'round';
    ctx.stroke();

    // eyes
    var ey = -6, lx = (o.lookX || 0) * f * 2.4, ly = (o.lookY || 0) * 2;
    var bl = K.blink(t, 23);
    [-1, 1].forEach(function (s) {
      var x = s * 11;
      if (mood === 'scream') {
        ctx.strokeStyle = K.INK; ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(x + s * 6, ey - 6); ctx.lineTo(x - s * 4, ey); ctx.lineTo(x + s * 6, ey + 5); ctx.stroke();
        return;
      }
      var w = 6.2, h = 7, pr = 3, lid = 0;
      if (mood === 'calm') lid = 0.5;
      if (mood === 'smug') lid = 0.55;
      if (mood === 'angry') lid = 0.35;
      if (mood === 'stare') { w = 8; h = 9.5; pr = 1.6; }
      if (mood === 'shock') { w = 8; h = 9.5; pr = 2.4; }
      if (mood === 'focus') { w = 6.5; h = 7.5; pr = 3.6; }
      if (mood !== 'stare' && mood !== 'shock') lid = Math.max(lid, bl);
      K.ellipse(ctx, x, ey, w, h);
      K.fillInk(ctx, '#ffffff', 2);
      K.ellipse(ctx, x + lx, ey + 0.8 + ly, pr, pr * 1.15);
      ctx.fillStyle = K.INK;
      ctx.fill();
      if (pr > 2) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(x + lx - pr * 0.55, ey + ly - pr * 0.5, 1.6, 1.6);
      }
      if (lid > 0.02) {
        ctx.save();
        K.ellipse(ctx, x, ey, w + 0.6, h + 0.6);
        ctx.clip();
        ctx.fillStyle = FOX_D;
        ctx.beginPath();
        var top = ey - h - 1;
        var edge = top + (h * 2 + 2) * lid;
        var inner = mood === 'angry' ? 5 : mood === 'smug' ? -1.5 : 0;
        ctx.moveTo(x - w - 2, top);
        ctx.lineTo(x + w + 2, top);
        ctx.lineTo(x + w + 2, edge + (s > 0 ? -inner : inner));
        ctx.lineTo(x - w - 2, edge + (s > 0 ? inner : -inner));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = K.INK; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - w - 2, edge + (s > 0 ? inner : -inner));
        ctx.lineTo(x + w + 2, edge + (s > 0 ? -inner : inner));
        ctx.stroke();
        ctx.restore();
      }
      // brows
      var bY = ey - h - 4 - (mood === 'shock' || mood === 'stare' ? 3 : 0);
      var tilt = mood === 'angry' ? 4 : mood === 'focus' ? 2 : mood === 'shock' ? -2 : 0;
      ctx.strokeStyle = SOCK; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + s * 6, bY - tilt * 0.3);
      ctx.lineTo(x - s * 5, bY + tilt * 0.7);
      ctx.stroke();
    });
    // whisker dots
    ctx.fillStyle = 'rgba(59,36,23,0.55)';
    [[-8, 12], [-11, 15], [8, 12], [11, 15]].forEach(function (p) { ctx.fillRect(p[0] - 0.9, p[1] - 0.9, 1.8, 1.8); });

    // mouth / jaw
    var my = 19;
    if (m < 0.06) {
      ctx.strokeStyle = K.INK; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath();
      if (mood === 'angry') {
        ctx.moveTo(-7, my + 3); ctx.lineTo(-3, my + 1); ctx.lineTo(0, my + 2.5); ctx.lineTo(3, my + 1); ctx.lineTo(7, my + 3);
      } else if (mood === 'stare') {
        ctx.moveTo(-4, my + 2); ctx.lineTo(4, my + 2);
      } else if (mood === 'shock') {
        K.ellipse(ctx, 0, my + 4, 3.5, 4.5);
        ctx.fillStyle = '#4a1622';
        ctx.fill();
      } else if (mood === 'smug') {
        ctx.moveTo(-7, my + 1); ctx.quadraticCurveTo(0, my + 5, 8, my - 2);
      } else {
        ctx.moveTo(-6, my + 1); ctx.quadraticCurveTo(-3, my + 4, 0, my + 1); ctx.quadraticCurveTo(3, my + 4, 6, my + 1);
      }
      ctx.stroke();
    } else {
      var w2 = 6 + m * 13, h2 = 4 + m * 26;
      ctx.beginPath();
      ctx.moveTo(-w2, my);
      ctx.quadraticCurveTo(-w2 * 1.08, my + h2, 0, my + h2 + 3);
      ctx.quadraticCurveTo(w2 * 1.08, my + h2, w2, my);
      ctx.quadraticCurveTo(0, my + 4, -w2, my);
      ctx.closePath();
      ctx.fillStyle = '#4a1622';
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#e06b7a';
      K.ellipse(ctx, 0, my + h2 + 1, w2 * 0.7, h2 * 0.42);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = 2.4; ctx.strokeStyle = K.INK; ctx.stroke();
      // fangs
      ctx.fillStyle = '#ffffff';
      [-1, 1].forEach(function (s) {
        ctx.beginPath();
        ctx.moveTo(s * w2 * 0.72, my + 1.5);
        ctx.lineTo(s * (w2 * 0.72 - 3.2), my + 2);
        ctx.lineTo(s * (w2 * 0.72 - 1.4), my + 2 + 3 + m * 3);
        ctx.closePath();
        ctx.fill();
      });
      // furry chin under the dropped jaw
      ctx.beginPath();
      ctx.moveTo(-w2 * 0.8, my + h2 * 0.75);
      ctx.quadraticCurveTo(0, my + h2 + 12, w2 * 0.8, my + h2 * 0.75);
      ctx.quadraticCurveTo(0, my + h2 + 5, -w2 * 0.8, my + h2 * 0.75);
      ctx.closePath();
      K.fillInk(ctx, CREAM, 2.2);
    }
    // nose (on top)
    K.ellipse(ctx, 0, 15, 5.5, 4);
    ctx.fillStyle = K.INK;
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(-2.5, 12.5, 2.2, 1.4);

    // a tuft of grass stuck on the head after the dive
    if (o.tuft) {
      ctx.save();
      ctx.translate(o.tuftX || 0, (o.tuftY || 0) - 24);
      ctx.rotate(o.tuftRot || 0);
      ctx.strokeStyle = '#4f7426'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5, 2); ctx.quadraticCurveTo(-9, -8, -12, -16);
      ctx.moveTo(0, 2); ctx.quadraticCurveTo(1, -10, -1, -20);
      ctx.moveTo(5, 2); ctx.quadraticCurveTo(9, -8, 14, -13);
      ctx.stroke();
      ctx.fillStyle = '#fffaf0';
      K.ellipse(ctx, -1, -21, 4, 4);
      ctx.fill();
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(-2.2, -22.2, 2.4, 2.4);
      ctx.restore();
    }
  }

  /** Where the fox is and what it is doing at time t (pure). */
  function foxState(t) {
    var st = {
      x: 412, y: 290, scale: 1, facing: -1, layer: 'behind', mood: 'calm', crouch: 0, rot: 0,
      legs: 'stand', phase: 0, paw: 0, earsBack: 0, bristle: 0, tuft: false, lookX: -0.6, lookY: 0,
      headTilt: 0, headScale: 1, tailWag: 0, bodyTilt: 0,
    };
    if (t < 4.9) {
      // ear tips poke out of the grass, then the fox rises, oh so gracefully
      var hide = t < 0.8 ? 150 : t < 2.4 ? U.lerp(150, 97, U.ramp(t, 0.8, 1.4)) : U.lerp(97, 0, U.ramp(t, 2.4, 4.9));
      st.y += hide;
      st.headTilt = -0.06;
      st.lookX = t < 2.4 ? 0.3 : -0.6;
    } else if (t < 6.4) {
      st.headTilt = -0.08 + Math.sin(t * 5) * 0.05 * U.pulse(t, 4.9, 6.4); // sniffing the breeze
      st.lookY = -0.3;
    } else if (t < T_BOING - 0.05) {
      // spots the butterfly... crouches... wiggles
      st.mood = 'focus';
      st.lookX = -0.9; st.lookY = 0.7;
      st.crouch = U.ramp(t, 6.8, 7.9);
      var wg = U.ramp(t, 8.3, 8.6);
      st.bodyTilt = Math.sin(t * 26) * 0.05 * wg;
      st.tailWag = Math.sin(t * 26) * 0.25 * wg;
      st.earsBack = -0.15;
    } else if (t < 10.45) {
      var k = U.invLerp(T_BOING - 0.05, 10.45, t);
      st.mood = 'focus';
      st.lookX = -0.9; st.lookY = 0.8;
      st.x = U.lerp(412, 302, k);
      st.y = U.lerp(290, 306, k) - Math.sin(Math.PI * k) * 96;
      st.rot = U.lerp(-0.55, 1.62, U.easeIn(k));
      st.legs = 'leap';
      st.earsBack = -0.2;
    } else if (t < T_POP) {
      // nose-first into the grass: legs flailing, tail wagging
      st.x = 302; st.y = 306;
      st.rot = 1.62 + Math.sin(t * 9) * 0.05;
      st.legs = 'kick';
      st.tailWag = Math.sin(t * 13) * 0.35;
      st.mood = 'shock';
    } else if (t < 14.85) {
      st.x = 300;
      st.lookX = 0; st.lookY = 0;
      st.tuft = true;
      var pk = U.invLerp(T_POP, T_POP + 0.28, t);
      st.y = 290 + 70 * (1 - U.easeOutBack(pk));
      st.mood = 'stare';
      st.earsBack = -0.25;
      if (t >= T_SCREAM) {
        // the scream: everything bristles, the tuft is launched
        var sk = U.ramp(t, T_SCREAM, T_SCREAM + 0.12);
        st.mood = 'scream';
        st.earsBack = U.lerp(-0.25, 1.05, sk);
        st.bristle = sk * (1 - U.ramp(t, 14.6, 14.85));
        st.headScale = 1 + 0.12 * sk;
        st.legs = 'splay';
        st.x += (U.noise1(t * 40, 2) - 0.5) * 3;
        st.tuftY = -(t - T_SCREAM) * 160;
        st.tuftX = (t - T_SCREAM) * 50;
        st.tuftRot = (t - T_SCREAM) * 9;
        st.tuft = t < T_SCREAM + 0.9;
      }
    } else if (t < 18.6) {
      // glaring at the lens, stalking closer
      var ak = U.ramp(t, 15.6, 17.9);
      st.layer = 'front';
      st.x = U.lerp(342, 350, ak); st.y = U.lerp(302, 314, ak); st.scale = U.lerp(1.12, 1.3, ak);
      st.mood = 'angry'; st.lookX = 0; st.earsBack = 0.6;
      if (ak > 0.01 && ak < 0.99) { st.legs = 'walk'; st.phase = t * 7; }
    } else if (t < 22.0) {
      var bk = U.ramp(t, 18.6, 21.2);
      st.layer = 'front';
      st.x = U.lerp(350, 362, bk); st.y = U.lerp(314, 334, bk); st.scale = U.lerp(1.3, 1.62, bk);
      st.mood = 'angry'; st.lookX = 0; st.earsBack = 0.6;
      if (bk > 0.01 && bk < 0.99) { st.legs = 'walk'; st.phase = t * 8; }
      st.paw = U.ramp(t, 19.3, 19.55) * (1 - U.ramp(t, 21.1, 21.4));
    } else if (t < T_LUNGE) {
      st.layer = 'front';
      st.x = 362; st.y = 334; st.scale = 1.62; st.lookX = 0;
      if (t < 23.7) {
        st.mood = 'shock'; st.earsBack = -0.45; st.bodyTilt = -0.06; st.headTilt = 0.05;
      } else {
        st.mood = 'angry'; st.earsBack = 0.85;
        st.crouch = U.ramp(t, 24.1, 24.6);
        st.tailWag = Math.sin(t * 24) * 0.3 * st.crouch;
      }
    } else if (t < T_THUD) {
      // LUNGE at the lens
      var lk = U.easeIn(U.invLerp(T_LUNGE, T_THUD, t));
      st.layer = 'top';
      st.scale = U.lerp(1.62, 4.6, lk);
      st.x = U.lerp(362, 314 + 31 * 4.6, lk);
      st.y = U.lerp(334, 212 + 78 * 4.6, lk);
      st.mood = 'angry'; st.earsBack = 0.9; st.lookX = 0;
      st.legs = 'leap'; st.rot = -0.2 * lk;
    } else {
      // after knocking the camera over: struts off towards the hedge, glancing back
      var wk = U.invLerp(25.35, 28.6, t);
      st.layer = 'behind';
      st.facing = 1;
      // starts below the lens, emerges from the tall grass and struts up to the hedge
      st.x = U.lerp(130, 420, U.clamp(wk)); st.y = U.lerp(362, 276, U.easeOut(U.clamp(wk)));
      st.scale = U.lerp(1.15, 0.66, U.clamp(wk));
      st.mood = 'smug'; st.lookX = -1; st.earsBack = 0;
      if (wk > 0 && wk < 1) { st.legs = 'walk'; st.phase = t * 9; }
      st.headTilt = t > 28.6 ? -0.12 * U.ramp(t, 28.6, 28.9) : 0;
      st.tailWag = t > 28.7 ? Math.sin((t - 28.7) * 10) * 0.3 * (1 - U.ramp(t, 29.2, 29.6)) : 0;
    }
    return st;
  }

  function foxHeadPos(st) {
    var bodyY = -40 + st.crouch * 12;
    return { x: st.x + st.facing * 31 * st.scale, y: st.y + (bodyY - 40 + st.crouch * 9) * st.scale };
  }

  /* ---------------- overlays ---------------- */

  function narratorBadge(ctx, t, m, lost) {
    var x = 14, y = 329, w = 128, h = 24;
    var jit = lost * (0.6 + m) * 2.2;
    var jx = (U.noise1(t * 30, 3) - 0.5) * 2 * jit, jy = (U.noise1(t * 30, 9) - 0.5) * 2 * jit;
    var col = lost > 0.5 ? '#ff7a5c' : '#a8dcff';
    ctx.save();
    ctx.translate(jx, jy);
    if (m > 0.02) {
      ctx.fillStyle = lost > 0.5 ? 'rgba(255,110,80,' + (0.2 + 0.4 * m) + ')' : 'rgba(168,220,255,' + (0.15 + 0.35 * m) + ')';
      K.roundRect(ctx, x - 2 - m * 4, y - 2 - m * 4, w + 4 + m * 8, h + 4 + m * 8, 14);
      ctx.fill();
    }
    K.roundRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = 'rgba(24,20,16,0.95)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = m > 0.02 ? col : 'rgba(255,230,190,0.35)';
    ctx.stroke();
    // mic icon
    var mx = x + 15, my = y + 11;
    K.roundRect(ctx, mx - 3.5, my - 8, 7, 11, 3.5);
    ctx.fillStyle = m > 0.02 ? col : '#d9c9a8';
    ctx.fill();
    ctx.strokeStyle = m > 0.02 ? col : '#d9c9a8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(mx, my - 1, 6, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.moveTo(mx, my + 5); ctx.lineTo(mx, my + 9);
    ctx.moveTo(mx - 4, my + 9); ctx.lineTo(mx + 4, my + 9);
    ctx.stroke();
    // sound arcs grow with the voice
    for (var k = 0; k < 3; k++) {
      if (m > 0.08 + k * 0.22) {
        ctx.globalAlpha = 0.5 + 0.5 * m;
        ctx.beginPath();
        ctx.arc(mx + 2, my - 2, 8 + k * 4, -0.6, 0.6);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.font = '800 11px ui-rounded, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = m > 0.02 ? '#ffffff' : 'rgba(255,240,215,0.7)';
    ctx.fillText('NARRATOR', x + 34, y + h / 2 + 0.5);
    // tiny level meter
    for (var b = 0; b < 4; b++) {
      ctx.fillStyle = m > 0.1 + b * 0.2 ? col : 'rgba(255,255,255,0.15)';
      ctx.fillRect(x + w - 22 + b * 4.5, y + 15 - b * 2.2, 3, 3 + b * 2.2);
    }
    ctx.restore();
  }

  function caption(ctx, alpha, title, sub) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.font = '700 15px ' + SERIF;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(30,20,10,0.65)';
    ctx.strokeText(title, 26, 292);
    ctx.fillStyle = '#fff6e4';
    ctx.fillText(title, 26, 292);
    ctx.fillStyle = '#ffb347';
    ctx.fillRect(26, 298, 36, 2);
    ctx.font = 'italic 13px ' + SERIF;
    ctx.strokeText(sub, 26, 315);
    ctx.fillStyle = '#fff6e4';
    ctx.fillText(sub, 26, 315);
    ctx.restore();
  }

  function lensCrack(ctx, t) {
    var cx = 186, cy = 116;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (var pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.3)';
      ctx.lineWidth = pass ? 1.4 : 3.2;
      ctx.beginPath();
      for (var i = 0; i < 9; i++) {
        var a = (i / 9) * Math.PI * 2 + U.rand1(i, 101) * 0.5;
        var len = 70 + U.rand1(i, 102) * 220;
        ctx.moveTo(cx, cy);
        for (var s = 1; s <= 5; s++) {
          var d = (len * s) / 5;
          var j = (U.rand1(i * 10 + s, 103) - 0.5) * 0.35;
          ctx.lineTo(cx + Math.cos(a + j) * d, cy + Math.sin(a + j) * d);
        }
      }
      // concentric fracture ring
      for (var r = 0; r < 2; r++) {
        var rad = 26 + r * 34;
        for (var q = 0; q < 9; q++) {
          if (U.rand1(q + r * 20, 104) < 0.35) continue;
          var a0 = (q / 9) * Math.PI * 2, a1 = ((q + 1) / 9) * Math.PI * 2;
          ctx.moveTo(cx + Math.cos(a0) * rad, cy + Math.sin(a0) * rad);
          ctx.lineTo(cx + Math.cos(a1) * (rad + 5), cy + Math.sin(a1) * (rad + 5));
        }
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    K.ellipse(ctx, cx, cy, 14, 14);
    ctx.fill();
    ctx.restore();
  }

  /** Huge out-of-focus grass right in front of the toppled camera (screen space). */
  function lensGrass(ctx, t, k) {
    if (k <= 0) return;
    ctx.save();
    ctx.globalAlpha = 0.9 * k;
    ctx.fillStyle = '#2f4a1c';
    ctx.beginPath();
    for (var i = 0; i < 9; i++) {
      var x = i < 5 ? -20 + i * 34 : 470 + (i - 5) * 46;
      var h = 120 + U.rand1(i, 111) * 110;
      var sw = Math.sin(t * 1.1 + i) * 10;
      var bend = i < 5 ? 40 : -40;
      ctx.moveTo(x - 16, 400);
      ctx.quadraticCurveTo(x - 6, 400 - h * 0.6, x + bend + sw, 400 - h);
      ctx.quadraticCurveTo(x + 8, 400 - h * 0.5, x + 16, 400);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  /* ---------------- scene ---------------- */

  DB.registerScene({
    id: 'hedgerow',
    title: 'Hedgerow Diaries',
    genre: 'Nature Doc',
    blurb: 'Golden hour. A hushed narrator. A fox that does not want to be in a documentary.',
    difficulty: 2,
    duration: DUR,
    order: 3,
    music: 'nature',
    palette: ['#f6a75c', '#466a26', '#ea7a2c'],
    cast: {
      narrator: { name: 'Narrator', color: '#a8dcff', voice: { pitch: 88, rate: 5.4, timbre: 'breathy' } },
      fox: { name: 'Fox', color: '#ff9a4a', voice: { pitch: 340, rate: 8.2, timbre: 'squeak' } },
    },
    lines: [
      { who: 'narrator', text: 'Here, in the golden hush... the elusive fox.', start: 2.4, end: 5.3 },
      { who: 'narrator', text: 'Graceful. Silent. Utterly unaware of us.', start: 6.2, end: 9.4 },
      { who: 'fox', text: 'AAAAH! A CAMERA! GET OUT OF MY BUSH!', start: 12.4, end: 14.8 },
      { who: 'narrator', text: 'The fox has... ah... noticed us.', start: 15.7, end: 17.8 },
      { who: 'fox', text: "STOP WHISPERING ABOUT ME! IT'S CREEPY!", start: 18.7, end: 21.1 },
      { who: 'narrator', text: 'I am a PROFESSIONAL, you little GREMLIN!', start: 22.0, end: 24.65 },
      { who: 'narrator', text: '...Ahem. Nature... is beautiful.', start: 26.3, end: 28.3 },
    ],
    sfx: [
      { t: T_BOING, type: 'boing' },
      { t: T_POP, type: 'pop' },
      { t: T_THUD, type: 'thud' },
    ],
    draw: function (ctx, t, s) {
      t = U.clamp(t, 0, DUR);
      var mouth = (s && s.mouth) || {};
      var st = foxState(t);
      st.t = t;
      st.mouth = mouth.fox || 0;
      var hh = handheld(t);
      var fallen = t >= T_THUD;

      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 640, 360);
      ctx.save();
      if (!fallen) {
        K.applyCamera(ctx, K.cameraAt(SHOTS, t), hh);
      } else {
        // the camera has been knocked over and lies in the grass
        var fk = U.easeOutBack(U.invLerp(T_THUD + 0.06, T_THUD + 0.55, t));
        ctx.translate(320 + hh.x, 180 + hh.y);
        ctx.rotate(-0.34 * fk);
        var z = U.lerp(1.9, 1.6, U.clamp(fk));
        ctx.scale(z, z);
        ctx.translate(-U.lerp(312, 372, U.clamp(fk)), -U.lerp(206, 232, U.clamp(fk)));
      }

      sky(ctx, t);
      hedge(ctx, t);
      birds(ctx, t);
      meadow(ctx, t);
      butterfly(ctx, t);
      if (st.layer === 'behind') fox(ctx, st);
      grassBand(ctx, t);
      if (st.layer === 'front') fox(ctx, st);
      bee(ctx, t);
      leaves(ctx, t);
      motes(ctx, t);
      foregroundBlades(ctx, t);
      if (st.layer === 'top') fox(ctx, st);

      // comic accents in world space
      var hp = foxHeadPos(st);
      if (t > T_SCREAM && t < 14.8) {
        K.burst(ctx, hp.x, hp.y, 46 * st.scale, 0.55 + 0.45 * Math.sin(t * 22), '#fff3c4');
      }
      if (t > T_POP && t < T_POP + 0.45) K.burst(ctx, hp.x, hp.y, 36, U.pulse(t, T_POP, T_POP + 0.45));
      if (t > 22.05 && t < 23.6) {
        // a startled "!" over the fox
        var ek = U.easeOutBack(U.clamp((t - 22.05) / 0.25));
        ctx.save();
        ctx.translate(hp.x + 58 * st.scale, hp.y - 26 * st.scale);
        ctx.scale(ek, ek);
        ctx.font = '900 30px ui-rounded, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 6; ctx.strokeStyle = K.INK; ctx.lineJoin = 'round';
        ctx.strokeText('!', 0, 0);
        ctx.fillStyle = '#ffd23f';
        ctx.fillText('!', 0, 0);
        ctx.restore();
      }
      ctx.restore(); // camera

      // golden-hour grade + doc framing
      ctx.fillStyle = 'rgba(255,170,80,0.07)';
      ctx.fillRect(0, 0, 640, 360);
      if (fallen) {
        lensGrass(ctx, t, U.ramp(t, T_THUD + 0.2, T_THUD + 0.6));
        lensCrack(ctx, t);
        var fl = 1 - U.clamp((t - T_THUD) / 0.35);
        if (fl > 0) {
          ctx.fillStyle = 'rgba(255,255,255,' + fl * 0.9 + ')';
          ctx.fillRect(0, 0, 640, 360);
        }
      }
      K.sfxWord(ctx, t, T_BOING, 0.9, 'BOING!', 430, 120, '#ffd23f', -0.18);
      K.sfxWord(ctx, t, T_POP, 0.7, 'POP!', 440, 112, '#ffffff', 0.14);
      K.sfxWord(ctx, t, T_THUD, 1.0, 'BONK!', 320, 150, '#ffd23f', -0.1);
      K.vignette(ctx, fallen ? 0.6 : 0.4);
      caption(ctx, U.ramp(t, 0.6, 1.3) * (1 - U.ramp(t, 5.4, 6.1)), 'THE RED FOX', 'Vulpes vulpes');
      caption(ctx, U.ramp(t, 28.5, 29.0), 'THE RED FOX', 'Vulpes vulpes (furious)');
      K.letterbox(ctx, 1);
      var lost = U.ramp(t, 21.9, 22.1) * (1 - U.ramp(t, 25.6, 26.2));
      narratorBadge(ctx, t, mouth.narrator || 0, lost);
      if (t > 29.2) {
        ctx.fillStyle = 'rgba(0,0,0,' + U.ramp(t, 29.2, 30.0) * 0.92 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
    },
  });
})();
