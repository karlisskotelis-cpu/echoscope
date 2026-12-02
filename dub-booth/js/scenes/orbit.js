/* DUB BOOTH scene: Orbit of Regret — a starship, an asteroid, and a robot with a small grievance. */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;

  var DUR = 31.0;
  var VS = { x: 168, y: 22, w: 304, h: 160 }; // main viewscreen (glass area)
  var VCX = VS.x + VS.w / 2, VCY = VS.y + VS.h / 2;
  var FLOOR = 318;
  var NOVA_SC = 0.95, UNIT_SC = 0.95, UNIT_X = 494;
  var PIVOT = { x: 408, y: 246 }; // helm lever pivot
  var LEVER = 30;

  // story beats (seconds)
  var T_LUNGE = 13.95, T_ZAP = 14.4, T_ALARM = 17.95, T_YANK = 22.8, T_SWERVE = 24.8;
  var T_DING = 25.95, T_FIELD = 28.95, T_FAINT = 29.3, T_THUD = 29.72;

  var BODY = '#d9dfe6', ACC = '#ff8c42', SCREEN = '#08241d', FACE = '#7dffb0';
  var MONO = 'ui-monospace, Menlo, Consolas, monospace';

  // Camera keyframes. cut:true = hard cut; otherwise eases from the previous key.
  var SHOTS = [
    { t: 0.0, z: 1.0, x: 320, y: 180, cut: true },
    { t: 2.15, z: 1.1, x: 310, y: 176 },
    { t: 2.2, z: 1.42, x: 252, y: 190, cut: true },  // Captain Nova (rock looming behind)
    { t: 6.0, z: 1.68, x: 244, y: 192 },
    { t: 6.05, z: 2.5, x: 326, y: 78, cut: true },   // insert: the rock
    { t: 6.75, z: 2.9, x: 322, y: 84 },
    { t: 6.8, z: 1.75, x: 470, y: 214, cut: true },  // UNIT-7, deadpan
    { t: 10.4, z: 1.95, x: 474, y: 206 },
    { t: 10.45, z: 2.15, x: 226, y: 200, cut: true }, // Nova: WHAT?!
    { t: 13.9, z: 2.0, x: 232, y: 204 },
    { t: 13.92, z: 1.0, x: 320, y: 180, cut: true }, // wide: grab the helm... ZAP
    { t: 14.85, z: 1.0, x: 320, y: 180 },
    { t: 14.9, z: 2.05, x: 476, y: 202, cut: true }, // the grievance (slow push)
    { t: 17.85, z: 2.6, x: 482, y: 190 },
    { t: 17.9, z: 1.0, x: 320, y: 180, cut: true },  // red alert
    { t: 18.55, z: 1.04, x: 320, y: 182 },
    { t: 18.6, z: 1.75, x: 262, y: 206, cut: true }, // the begging
    { t: 21.5, z: 2.05, x: 262, y: 198 },
    { t: 21.6, z: 1.8, x: 474, y: 208, cut: true },  // UNIT-7 relents
    { t: 24.55, z: 2.35, x: 480, y: 194 },
    { t: 24.6, z: 1.0, x: 320, y: 180, cut: true },  // SWERVE (wide)
    { t: 25.85, z: 1.0, x: 320, y: 180 },
    { t: 25.9, z: 2.6, x: 486, y: 186, cut: true },  // heart eyes
    { t: 26.45, z: 2.6, x: 486, y: 186 },
    { t: 26.5, z: 1.45, x: 380, y: 210, cut: true }, // two-shot: the next lesson
    { t: 28.9, z: 1.55, x: 384, y: 206 },
    { t: 28.95, z: 2.8, x: 322, y: 76, cut: true },  // insert: a whole field of rocks
    { t: 29.25, z: 3.0, x: 322, y: 78 },
    { t: 29.3, z: 1.0, x: 320, y: 180, cut: true },  // wide: Nova faints
    { t: 31.0, z: 1.06, x: 300, y: 190 },
  ];

  /* ---------------- helpers ---------------- */

  function alertLevel(t) {
    var a = U.ramp(t, T_ALARM, T_ALARM + 0.15) * (1 - U.ramp(t, 25.4, 26.1));
    var b = U.ramp(t, T_FIELD, T_FIELD + 0.12);
    return Math.max(a, b);
  }

  function leverAngle(t) {
    // tilted "towards the rock" until UNIT-7 yanks it over
    return U.lerp(0.34, -0.5, U.easeOutBack(U.invLerp(T_YANK, T_YANK + 0.25, t)));
  }

  function knobPos(t) {
    var a = leverAngle(t);
    return { x: PIVOT.x + Math.sin(a) * LEVER, y: PIVOT.y - Math.cos(a) * LEVER };
  }

  function buttons(ctx, t, x, y, cols, rows, seed, rate) {
    var pal = ['#7dffb0', '#ffcc4d', '#ff6b6b', '#6fc3ff'];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var i = r * cols + c;
        var on = U.rand1(i * 7 + Math.floor(t * (rate || 2) + U.rand1(i, seed + 1) * 3), seed + 2) > 0.42;
        ctx.fillStyle = on ? pal[Math.floor(U.rand1(i, seed) * 4)] : 'rgba(8,12,28,0.8)';
        ctx.fillRect(x + c * 9, y + r * 7, 6, 4);
      }
    }
  }

  /* ---------------- the bridge ---------------- */

  function bridge(ctx, t, alert) {
    ctx.fillStyle = '#0c1022';
    ctx.fillRect(-60, -60, 760, 480);
    K.vgrad(ctx, -40, 0, 720, 300, ['#161d3a', '#202a52']);
    // wall panelling + rivets
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    [16, 146, 494, 624].forEach(function (x) { ctx.moveTo(x, 0); ctx.lineTo(x, 292); });
    ctx.moveTo(-40, 206); ctx.lineTo(680, 206);
    ctx.stroke();
    ctx.fillStyle = 'rgba(160,180,230,0.22)';
    for (var ry = 14; ry < 290; ry += 24) {
      [10, 22, 140, 152, 488, 500, 618, 630].forEach(function (x) { ctx.fillRect(x - 1, ry, 2, 2); });
    }
    // ceiling trim with little lights
    ctx.fillStyle = '#0d1228';
    ctx.fillRect(-40, -40, 720, 46);
    for (var cl = 0; cl < 12; cl++) {
      ctx.fillStyle = alert > 0.1 ? 'rgba(255,90,90,0.85)' : 'rgba(170,215,255,0.8)';
      ctx.fillRect(20 + cl * 54, 2, 22, 3);
    }
    // baseboard with a glowing strip
    ctx.fillStyle = '#0f1430';
    ctx.fillRect(-40, 288, 720, 14);
    ctx.fillStyle = alert > 0.1 ? 'rgba(255,80,80,0.75)' : 'rgba(90,220,255,0.65)';
    ctx.fillRect(-40, 293, 720, 2);
    // floor
    K.vgrad(ctx, -40, 300, 720, 100, ['#2b335c', '#121730']);
    ctx.strokeStyle = 'rgba(130,160,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var xb = -400; xb <= 1040; xb += 80) {
      ctx.moveTo(320 + (xb - 320) * 0.45, 300);
      ctx.lineTo(xb, 380);
    }
    [312, 328, 350].forEach(function (y) { ctx.moveTo(-40, y); ctx.lineTo(680, y); });
    ctx.stroke();
  }

  function radarMonitor(ctx, t, alert) {
    // wall arm
    ctx.fillStyle = '#0f1430';
    ctx.fillRect(64, 186, 8, 60);
    K.roundRect(ctx, 22, 108, 92, 82, 9);
    K.fillInk(ctx, '#2a3254', 3);
    K.roundRect(ctx, 30, 115, 76, 66, 5);
    ctx.fillStyle = '#05241b';
    ctx.fill();
    var cx = 68, cy = 146, r = 26;
    ctx.save();
    K.roundRect(ctx, 30, 115, 76, 66, 5);
    ctx.clip();
    ctx.strokeStyle = 'rgba(125,255,176,0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.moveTo(cx + r * 0.55, cy);
    ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    ctx.stroke();
    var a = t * 2.4;
    for (var k = 0; k < 6; k++) {
      ctx.strokeStyle = 'rgba(125,255,176,' + (0.55 - k * 0.09) + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a - k * 0.09) * r, cy + Math.sin(a - k * 0.09) * r);
      ctx.stroke();
    }
    // the asteroid blip creeps to the centre, then slides away; later, a whole cluster
    var blink = 0.55 + 0.45 * Math.sin(t * 9);
    ctx.fillStyle = alert > 0.1 ? 'rgba(255,90,90,' + blink + ')' : 'rgba(255,214,90,' + blink + ')';
    if (t < T_SWERVE) {
      var d = r * 0.95 * U.clamp((T_SWERVE - t) / T_SWERVE);
      K.ellipse(ctx, cx + Math.cos(-0.9) * d, cy + Math.sin(-0.9) * d, 2.6, 2.6);
      ctx.fill();
    } else if (t < 27) {
      var d2 = (t - T_SWERVE) * 16;
      K.ellipse(ctx, cx + Math.cos(2.5) * d2, cy + Math.sin(2.5) * d2, 2.6, 2.6);
      ctx.fill();
    }
    if (t > T_FIELD - 0.4) {
      for (var b = 0; b < 7; b++) {
        var bd = r * (1.1 - 0.7 * U.clamp((t - T_FIELD + 0.4) / 2)) * (0.7 + 0.4 * U.rand1(b, 9));
        var ba = -1.4 + U.rand1(b, 19) * 1.2;
        K.ellipse(ctx, cx + Math.cos(ba) * bd, cy + Math.sin(ba) * bd, 2.2, 2.2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(200,215,255,0.55)';
    ctx.font = '700 6px ' + MONO;
    ctx.textAlign = 'center';
    ctx.fillText('PROXIMITY', 68, 187);
  }

  function statusPanel(ctx, t, alert) {
    K.roundRect(ctx, 528, 92, 96, 66, 8);
    K.fillInk(ctx, '#2a3254', 3);
    K.roundRect(ctx, 535, 99, 82, 52, 4);
    ctx.fillStyle = alert > 0.1 ? '#2a0a10' : '#071d2a';
    ctx.fill();
    ctx.font = '700 7px ' + MONO;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if (alert > 0.1) {
      if (Math.sin(t * 10) > -0.3) {
        ctx.fillStyle = '#ff6b6b';
        ctx.font = '900 9px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText('RED ALERT', 576, 122);
        ctx.font = '700 6px ' + MONO;
        ctx.fillText('BRACE BRACE', 576, 136);
      }
    } else {
      ctx.fillStyle = '#6fc3ff';
      ctx.fillText('AUTO-HELM', 540, 110);
      ctx.fillStyle = FACE;
      ctx.fillText('UNIT-7 : ON', 540, 120);
      // little bar graph
      for (var i = 0; i < 8; i++) {
        var h = 4 + 12 * U.noise1(t * 2 + i * 1.7, 4);
        ctx.fillStyle = 'rgba(111,195,255,0.7)';
        ctx.fillRect(540 + i * 9, 146 - h, 6, h);
      }
    }
  }

  function desks(ctx, t, alert) {
    // left desk
    K.roundRect(ctx, -30, 256, 162, 72, 6);
    K.fillInk(ctx, '#29315a', 3);
    K.roundRect(ctx, -30, 244, 168, 16, 5);
    K.fillInk(ctx, '#46508a', 3);
    buttons(ctx, t, 8, 270, 11, 3, 5, 2.5);
    K.roundRect(ctx, 14, 296, 70, 18, 3);
    ctx.fillStyle = '#071d2a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(111,195,255,0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (var x = 0; x <= 66; x += 3) {
      var y = 305 + Math.sin(x * 0.3 + t * 6) * 4 * U.noise1(t + x * 0.05, 8);
      if (x === 0) ctx.moveTo(16 + x, y); else ctx.lineTo(16 + x, y);
    }
    ctx.stroke();
    // right desk
    K.roundRect(ctx, 548, 256, 130, 72, 6);
    K.fillInk(ctx, '#29315a', 3);
    K.roundRect(ctx, 542, 244, 140, 16, 5);
    K.fillInk(ctx, '#46508a', 3);
    buttons(ctx, t, 562, 270, 8, 4, 12, 3);
  }

  function helm(ctx, t, alert) {
    // pedestal
    ctx.beginPath();
    ctx.moveTo(372, 252); ctx.lineTo(446, 252); ctx.lineTo(436, 320); ctx.lineTo(382, 320);
    ctx.closePath();
    K.fillInk(ctx, '#323b68', 3);
    // slanted top
    ctx.beginPath();
    ctx.moveTo(362, 240); ctx.lineTo(456, 240); ctx.lineTo(448, 254); ctx.lineTo(370, 254);
    ctx.closePath();
    K.fillInk(ctx, '#56609a', 3);
    buttons(ctx, t, 374, 244, 3, 1, 21, 4);
    buttons(ctx, t, 422, 244, 3, 1, 22, 3);
    // the sticky note (foreshadowing)
    ctx.save();
    ctx.translate(398, 280);
    ctx.rotate(-0.08);
    ctx.fillStyle = '#ffe27a';
    ctx.fillRect(-13, -10, 26, 21);
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.fillRect(-13, 8, 26, 3);
    ctx.fillStyle = '#5a3d1a';
    ctx.font = '700 6px ' + MONO;
    ctx.textAlign = 'center';
    ctx.fillText('SAY', 0, -2);
    ctx.fillText('PLS :)', 0, 6);
    ctx.restore();
    // lever
    var k = knobPos(t);
    ctx.lineCap = 'round';
    ctx.strokeStyle = K.INK; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(PIVOT.x, PIVOT.y); ctx.lineTo(k.x, k.y); ctx.stroke();
    ctx.strokeStyle = '#a7b0c8'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(PIVOT.x, PIVOT.y); ctx.lineTo(k.x, k.y); ctx.stroke();
    K.ellipse(ctx, PIVOT.x, PIVOT.y + 1, 9, 4);
    K.fillInk(ctx, '#2a3150', 2);
    K.ellipse(ctx, k.x, k.y, 7, 7);
    K.fillInk(ctx, '#ff5a4f', 2.5);
  }

  function beacons(ctx, t, alert) {
    [[132, 34], [508, 34]].forEach(function (b, i) {
      if (alert > 0.01) {
        var a = t * 5.5 + i * 1.3;
        for (var s = 0; s < 2; s++) {
          var aa = a + s * Math.PI, L = 150;
          var c = Math.cos(aa);
          ctx.fillStyle = 'rgba(255,60,60,' + (0.16 * alert * (0.4 + 0.6 * Math.abs(c))) + ')';
          ctx.beginPath();
          ctx.moveTo(b[0], b[1]);
          ctx.lineTo(b[0] + c * L, b[1] - 26 + Math.sin(aa) * 10);
          ctx.lineTo(b[0] + c * L, b[1] + 60 + Math.sin(aa) * 10);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.beginPath();
      ctx.arc(b[0], b[1], 9, Math.PI, 0);
      ctx.closePath();
      var lit = alert > 0.01 && Math.sin(t * 11 + i) > -0.2;
      K.fillInk(ctx, lit ? '#ff4b4b' : '#6b2430', 2.5);
      ctx.fillStyle = '#3a4064';
      ctx.fillRect(b[0] - 12, b[1], 24, 5);
    });
  }

  /* ---------------- the viewscreen ---------------- */

  function rockPath(ctx, cx, cy, r, rot, seed) {
    var n = 12, pts = [];
    for (var i = 0; i < n; i++) {
      var a = rot + (i / n) * Math.PI * 2;
      var rr = r * (0.8 + 0.2 * U.rand1(i, seed));
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.9]);
    }
    ctx.beginPath();
    var last = pts[n - 1];
    ctx.moveTo((last[0] + pts[0][0]) / 2, (last[1] + pts[0][1]) / 2);
    for (var j = 0; j < n; j++) {
      var p = pts[j], q = pts[(j + 1) % n];
      ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    }
    ctx.closePath();
  }

  function rock(ctx, cx, cy, r, rot, seed, red) {
    if (r < 2.5) {
      ctx.fillStyle = '#c9b49f';
      ctx.fillRect(cx - 1.2, cy - 1.2, 2.4, 2.4);
      return;
    }
    rockPath(ctx, cx, cy, r, rot, seed);
    ctx.fillStyle = '#5e5049';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#8f7a6a';
    K.ellipse(ctx, cx - r * 0.25, cy - r * 0.28, r * 0.86, r * 0.8);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,236,210,0.16)';
    K.ellipse(ctx, cx - r * 0.42, cy - r * 0.45, r * 0.38, r * 0.26, -0.5);
    ctx.fill();
    for (var k = 0; k < 5; k++) {
      var a = rot + U.rand1(k + 20, seed) * 6.28, d = r * (0.12 + 0.5 * U.rand1(k + 40, seed));
      var cr = r * (0.08 + 0.12 * U.rand1(k + 60, seed));
      var x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.9;
      ctx.fillStyle = 'rgba(38,28,30,0.5)';
      K.ellipse(ctx, x, y, cr, cr * 0.8);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,236,210,0.2)';
      K.ellipse(ctx, x + cr * 0.3, y + cr * 0.3, cr * 0.6, cr * 0.42);
      ctx.fill();
    }
    if (red > 0) {
      ctx.fillStyle = 'rgba(255,40,40,' + red * 0.22 + ')';
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    ctx.restore();
    rockPath(ctx, cx, cy, r, rot, seed);
    ctx.lineWidth = U.clamp(r * 0.05, 1.4, 4);
    ctx.strokeStyle = K.INK;
    ctx.stroke();
  }

  function mainRock(t) {
    var tt = Math.min(t, T_SWERVE);
    var r = 8 * Math.pow(16, U.clamp(tt / T_SWERVE));
    var x = VCX + Math.sin(t * 0.35) * 8, y = VCY + 4 + Math.cos(t * 0.3) * 4;
    if (t > T_SWERVE - 0.2) {
      var k = U.easeIn(U.invLerp(T_SWERVE - 0.2, T_SWERVE + 0.55, t));
      x -= k * 560;
      y += k * 70;
      r *= 1 + k * 0.7;
    }
    return { x: x, y: y, r: r, rot: t * 0.18, gone: t > T_SWERVE + 0.6 };
  }

  function viewscreen(ctx, t, alert) {
    var x = VS.x, y = VS.y, w = VS.w, h = VS.h;
    K.roundRect(ctx, x - 12, y - 12, w + 24, h + 24, 16);
    K.fillInk(ctx, '#2c3458', 3);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x - 8, y - 9, w + 16, 3);

    ctx.save();
    K.roundRect(ctx, x, y, w, h, 8);
    ctx.clip();
    K.vgrad(ctx, x, y, w, h, ['#04050e', '#0b0f2c', '#150c2a']);
    // banking during the swerve
    var bank = 0.28 * U.pulse(t, T_SWERVE - 0.3, T_SWERVE + 1.4);
    ctx.save();
    ctx.translate(VCX, VCY);
    ctx.rotate(bank);
    ctx.translate(-VCX, -VCY);
    var neb = ctx.createRadialGradient(x + 70, y + 40, 4, x + 70, y + 40, 120);
    neb.addColorStop(0, 'rgba(150,80,200,0.32)');
    neb.addColorStop(1, 'rgba(150,80,200,0)');
    ctx.fillStyle = neb;
    ctx.fillRect(x - 60, y - 60, 260, 240);
    K.stars(ctx, t, { count: 150, seed: 12, h: 210 });
    // forward motion: radial star streaks
    ctx.strokeStyle = 'rgba(220,235,255,0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (var i = 0; i < 44; i++) {
      var a = U.rand1(i, 31) * Math.PI * 2;
      var p = (U.rand1(i + 100, 31) + t * (0.1 + 0.1 * U.rand1(i + 200, 31))) % 1;
      var d = 6 + p * p * 200, len = 1 + p * p * 14;
      var ca = Math.cos(a), sa = Math.sin(a) * 0.62;
      ctx.moveTo(VCX + ca * d, VCY + sa * d);
      ctx.lineTo(VCX + ca * (d + len), VCY + sa * (d + len));
    }
    ctx.stroke();
    // the rock(s)
    var R = mainRock(t);
    if (!R.gone) rock(ctx, R.x, R.y, R.r, R.rot, 7, alert);
    if (t > T_FIELD - 0.6) {
      var g = U.clamp((t - T_FIELD + 0.6) / 2.4);
      for (var f = 0; f < 7; f++) {
        var fa = U.rand1(f, 41) * Math.PI * 2, fd = (18 + 60 * U.rand1(f, 42)) * (0.4 + g * 1.4);
        var fr = (3 + 5 * U.rand1(f, 43)) * Math.pow(7, g);
        rock(ctx, VCX + Math.cos(fa) * fd * 1.4, VCY + Math.sin(fa) * fd * 0.6, fr, t * 0.3 + f, 50 + f, alert);
      }
    }
    // sideways streaks while swerving
    var sw = U.pulse(t, T_SWERVE - 0.25, T_SWERVE + 1.2);
    if (sw > 0) {
      ctx.strokeStyle = 'rgba(230,240,255,' + 0.8 * sw + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (var s = 0; s < 26; s++) {
        var sy = y + U.rand1(s, 61) * h;
        var sx = x + w + 40 - (((U.rand1(s, 62) + t * (2.2 + U.rand1(s, 63))) % 1) * (w + 120));
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 30 + 40 * sw, sy);
      }
      ctx.stroke();
    }
    ctx.restore(); // bank

    // HUD
    ctx.font = '700 9px ' + MONO;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    var hudCol = alert > 0.1 ? '#ff7a7a' : FACE;
    ctx.fillStyle = hudCol;
    // The two rock inserts crop the top corners of the screen, so the readouts would be cut mid-word: leave them out of those shots.
    var insert = (t >= 6.05 && t < 6.8) || (t >= T_FIELD && t < T_FAINT);
    if (!insert) {
      var rng = t < T_SWERVE ? 'RANGE ' + ((T_SWERVE - t) * 0.37).toFixed(2) + ' km' : t < T_FIELD - 0.5 ? 'RANGE  ---' : 'RANGE 0.41 km';
      ctx.fillText(rng, x + 8, y + 7);
      ctx.textAlign = 'right';
      ctx.fillText('HELM: UNIT-7', x + w - 8, y + 7);
    }
    if (!R.gone && R.r > 9 && t < T_SWERVE - 0.15 && (alert < 0.1 || Math.sin(t * 12) > -0.4)) {
      var bs = R.r + 6;
      ctx.strokeStyle = hudCol;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
        var cx = R.x + c[0] * bs, cy = R.y + c[1] * bs * 0.9;
        ctx.moveTo(cx, cy - c[1] * 8); ctx.lineTo(cx, cy); ctx.lineTo(cx - c[0] * 8, cy);
      });
      ctx.stroke();
    }
    var banner = t < T_SWERVE + 0.3 || t > T_FIELD - 0.5;
    if (banner && alert > 0.1 && Math.sin(t * 8) > -0.2) {
      ctx.fillStyle = 'rgba(120,0,10,0.75)';
      ctx.fillRect(x, y + h - 22, w, 16);
      ctx.fillStyle = '#ffd0d0';
      ctx.font = '900 10px ' + MONO;
      ctx.textAlign = 'center';
      // The alarm text sits right of centre (and the collision one stays short), so it reads whole in every
      // alarm-era shot: clear of Nova's head in the wides and her begging close-up, inside UNIT-7's push-in.
      var field = t >= T_FIELD - 0.5;
      var bx = field ? VCX + 50 : t >= 18.6 && t < 21.6 ? VCX + 44 : VCX + 80;
      ctx.fillText(field ? '!! ASTEROID FIELD AHEAD !!' : '!! COLLISION !!', bx, y + h - 19);
    } else if (t > T_SWERVE + 0.5 && t < T_FIELD - 0.5) {
      ctx.fillStyle = FACE;
      ctx.font = '900 10px ' + MONO;
      ctx.textAlign = 'center';
      ctx.fillText('PATH CLEAR', VCX, y + h - 19);
    }
    ctx.textBaseline = 'alphabetic';
    // glass glare
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.moveTo(x + 30, y); ctx.lineTo(x + 92, y); ctx.lineTo(x + 30, y + h); ctx.lineTo(x - 32, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.restore(); // clip
  }

  /* ---------------- UNIT-7 ---------------- */

  function noodleArm(ctx, sx, sy, hx, hy, color, sag) {
    var mx = (sx + hx) / 2, my = Math.max(sy, hy) + (sag == null ? 18 : sag);
    ctx.lineCap = 'round';
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, hx, hy); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, hx, hy); ctx.stroke();
    // segment rings
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1.5;
    for (var i = 1; i < 4; i++) {
      var k = i / 4, ik = 1 - k;
      var px = ik * ik * sx + 2 * ik * k * mx + k * k * hx, py = ik * ik * sy + 2 * ik * k * my + k * k * hy;
      ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.stroke();
    }
    // claw
    var ang = Math.atan2(hy - my, hx - mx);
    for (var c = -1; c <= 1; c += 2) {
      var a = ang + c * 0.6;
      ctx.strokeStyle = K.INK; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + Math.cos(a) * 9, hy + Math.sin(a) * 9); ctx.stroke();
      ctx.strokeStyle = ACC; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + Math.cos(a) * 9, hy + Math.sin(a) * 9); ctx.stroke();
    }
    K.ellipse(ctx, hx, hy, 5, 5);
    K.fillInk(ctx, '#8e9ab0', 2.2);
  }

  /**
   * UNIT-7. o = {x, y (ground), scale, facing, t, mouth 0..1, eyes, hand:{x,y} world, wave 0..1, lean, alert}
   * Its "mouth" is an LED bar grille on the face screen that lights up with o.mouth.
   */
  function unit7(ctx, o) {
    var t = o.t, sc = o.scale || 1, f = o.facing === -1 ? -1 : 1;
    var m = U.clamp(o.mouth || 0);
    var bob = Math.sin(t * 3.1) * 1.1 + (m > 0.05 ? Math.sin(t * 17) * 0.6 : 0);
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(sc * f, sc);
    ctx.rotate(o.lean || 0);
    // treads
    K.roundRect(ctx, -38, -24, 76, 24, 11);
    K.fillInk(ctx, '#3a4157', 3);
    for (var w = -1; w <= 1; w++) {
      K.ellipse(ctx, w * 23, -12, 8, 8);
      K.fillInk(ctx, '#78839e', 2.2);
      var sp = t * 3 + w;
      ctx.strokeStyle = K.INK; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(w * 23 - Math.cos(sp) * 5, -12 - Math.sin(sp) * 5);
      ctx.lineTo(w * 23 + Math.cos(sp) * 5, -12 + Math.sin(sp) * 5);
      ctx.stroke();
    }
    ctx.translate(0, bob);
    // waist
    K.roundRect(ctx, -11, -38, 22, 16, 4);
    K.fillInk(ctx, '#5c6683', 2.5);
    // back arm (idle at the side, or waving)
    var wv = U.clamp(o.wave || 0);
    var bhx = U.lerp(-40, -46, wv) + Math.sin(t * 14) * 6 * wv, bhy = U.lerp(-46, -150, wv);
    noodleArm(ctx, -26, -84, bhx, bhy, '#7f8aa2', U.lerp(10, -10, wv));
    // body
    K.roundRect(ctx, -33, -98, 66, 64, 13);
    K.fillInk(ctx, BODY, 3);
    ctx.save();
    K.roundRect(ctx, -33, -98, 66, 64, 13);
    ctx.clip();
    ctx.fillStyle = ACC;
    ctx.fillRect(-40, -54, 80, 7);
    ctx.fillStyle = 'rgba(30,40,70,0.13)';
    ctx.fillRect(14, -100, 24, 70);
    ctx.restore();
    // chest panel: LEDs + speaker slots
    K.roundRect(ctx, -21, -90, 42, 28, 5);
    K.fillInk(ctx, '#aab4c3', 2.2);
    var leds = ['#ff6b6b', '#ffcc4d', FACE];
    for (var i = 0; i < 3; i++) {
      var on = U.rand1(Math.floor(t * 3 + i * 0.37) * 3 + i, 77) > 0.35;
      ctx.fillStyle = on ? leds[i] : '#4b5466';
      K.ellipse(ctx, -11 + i * 11, -82, 3.2, 3.2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(27,20,32,0.55)';
    for (var g = 0; g < 3; g++) ctx.fillRect(-14, -74 + g * 3.5, 28, 1.6);
    // stencil "7" (kept readable when mirrored)
    ctx.save();
    ctx.translate(-20, -40);
    ctx.scale(f, 1);
    ctx.font = '900 12px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(27,20,32,0.55)';
    ctx.fillText('7', 0, 0);
    ctx.restore();
    // neck
    for (var n = 0; n < 3; n++) {
      K.roundRect(ctx, -9 + n, -110 + n * 4, 18 - n * 2, 5, 2);
      K.fillInk(ctx, '#5c6683', 1.8);
    }
    // head (tilts a little while talking)
    ctx.save();
    ctx.translate(0, -112);
    ctx.rotate((o.tilt || 0) + (m > 0.05 ? Math.sin(t * 6) * 0.03 : 0));
    ctx.translate(0, 112);
    // antenna
    var sway = Math.sin(t * 2.3) * 2.5 + (o.antennaJolt || 0);
    ctx.strokeStyle = K.INK; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-10, -164); ctx.quadraticCurveTo(-11, -176, -14 + sway, -186); ctx.stroke();
    ctx.strokeStyle = '#a7b0c8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-10, -164); ctx.quadraticCurveTo(-11, -176, -14 + sway, -186); ctx.stroke();
    var bulbOn = o.alert > 0.1 ? Math.sin(t * 11) > 0 : Math.floor(t * 1.5) % 2 === 0;
    K.ellipse(ctx, -14 + sway, -189, 5, 5);
    K.fillInk(ctx, bulbOn ? (o.alert > 0.1 ? '#ff4b4b' : FACE) : '#3d4a44', 2.2);
    // ear bolts
    K.ellipse(ctx, -41, -135, 6, 8);
    K.fillInk(ctx, ACC, 2.4);
    K.ellipse(ctx, 41, -135, 6, 8);
    K.fillInk(ctx, ACC, 2.4);
    // head box
    K.roundRect(ctx, -40, -164, 80, 58, 13);
    K.fillInk(ctx, BODY, 3);
    ctx.fillStyle = 'rgba(30,40,70,0.12)';
    ctx.fillRect(-36, -114, 72, 6);
    // screen
    K.roundRect(ctx, -31, -156, 62, 42, 9);
    K.fillInk(ctx, SCREEN, 2.5);
    ctx.save();
    K.roundRect(ctx, -31, -156, 62, 42, 9);
    ctx.clip();
    ctx.fillStyle = 'rgba(125,255,176,0.07)';
    ctx.fillRect(-31, -156, 62, 42);
    face(ctx, t, o, m);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (var sl = -155; sl < -114; sl += 3) ctx.fillRect(-31, sl, 62, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(-31, -156); ctx.lineTo(-8, -156); ctx.lineTo(-24, -114); ctx.lineTo(-31, -114);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore(); // head tilt
    // front arm, to the lever (hand given in world coords)
    var hx = 52, hy = -60;
    if (o.hand) {
      hx = (o.hand.x - o.x) / (sc * f);
      hy = (o.hand.y - o.y) / sc - bob;
    }
    noodleArm(ctx, 26, -84, hx, hy, '#8e9ab0', 14);
    ctx.restore();
  }

  /** The face on UNIT-7's screen (local head coords). */
  function face(ctx, t, o, m) {
    var fx = 3;
    var ey = -142;
    var col = o.alert > 0.1 && o.eyes !== 'happy' && o.eyes !== 'heart' ? '#ffd166' : FACE;
    var blink = K.blink(t, 17) > 0.5 && (o.eyes === 'neutral' || o.eyes === 'flat');
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineCap = 'round';
    [-1, 1].forEach(function (side) {
      var ex = fx + side * 12;
      if (blink) { ctx.fillRect(ex - 5, ey, 10, 2.4); return; }
      switch (o.eyes) {
        case 'flat': // unimpressed: flat-topped half eyes
          K.roundRect(ctx, ex - 5.5, ey - 1, 11, 6, 2); ctx.fill();
          break;
        case 'narrow': // side-eye slits, slanted inwards
          ctx.save(); ctx.translate(ex, ey + 1); ctx.rotate(side * 0.22);
          K.roundRect(ctx, -6.5, -1.6, 13, 3.4, 1.5); ctx.fill();
          ctx.restore();
          break;
        case 'up': // thinking: eyes rolled up
          K.roundRect(ctx, ex - 4 + side * 1, ey - 8, 8, 7, 3); ctx.fill();
          break;
        case 'happy':
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(ex - 6, ey + 3); ctx.lineTo(ex, ey - 4); ctx.lineTo(ex + 6, ey + 3); ctx.stroke();
          break;
        case 'heart':
          var hb = 1 + 0.15 * Math.sin(t * 14);
          ctx.fillStyle = '#ff7aa8';
          ctx.save(); ctx.translate(ex, ey); ctx.scale(hb, hb);
          ctx.beginPath();
          ctx.moveTo(0, 6);
          ctx.bezierCurveTo(-9, -1, -5, -9, 0, -4);
          ctx.bezierCurveTo(5, -9, 9, -1, 0, 6);
          ctx.fill();
          ctx.restore();
          break;
        default:
          K.roundRect(ctx, ex - 4.5, ey - 6, 9, 13, 3.5); ctx.fill();
      }
    });
    // LED-bar grille mouth: bars light up from the centre with the mouth value
    var my = -124;
    var n = 9;
    for (var i = 0; i < n; i++) {
      var bx = fx + (i - 4) * 4.4;
      var prof = 1 - Math.abs(i - 4) / 5.2;
      var jit = 0.72 + 0.28 * Math.sin(t * 31 + i * 2.1);
      var hgt = 1.6 + m * 15 * prof * jit;
      var lit = m > 0.04 && prof * m * jit > 0.08;
      ctx.fillStyle = lit ? col : 'rgba(125,255,176,0.28)';
      ctx.fillRect(bx - 1.3, my - hgt / 2, 2.6, hgt);
    }
    if (m < 0.04 && (o.eyes === 'happy' || o.eyes === 'heart')) {
      ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(fx - 12, my - 2); ctx.quadraticCurveTo(fx, my + 6, fx + 12, my - 2); ctx.stroke();
    }
  }

  /* ---------------- Captain Nova ---------------- */

  function novaState(t) {
    var st = { x: 210, lift: 0, pose: 'hips', mood: 'neutral', eyes: 'normal', lean: 0, look: 0.4, fall: 0, blink: undefined, tilt: 0 };
    if (t >= 3.4 && t < 4.6) st.eyes = 'narrow';
    if (t >= 4.6 && t < 6.1) { st.pose = 'point'; st.mood = 'shock'; }
    if (t >= 6.1 && t < 9.2) { st.pose = 'idle'; st.mood = 'neutral'; st.tilt = -0.06; }
    if (t >= 9.2 && t < 11.2) { st.pose = 'clutch'; st.mood = 'shock'; st.eyes = 'wide'; }
    if (t >= 11.2 && t < 11.9) { st.pose = 'up'; st.mood = 'angry'; }
    if (t >= 11.9 && t < T_LUNGE) { st.pose = 'point'; st.mood = 'angry'; st.lean = 0.06; }
    if (t >= T_LUNGE && t < T_ZAP) {
      st.pose = 'hold'; st.mood = 'angry'; st.lean = 0.22;
      st.x = U.lerp(210, 346, U.easeInOut(U.invLerp(T_LUNGE, T_ZAP - 0.06, t)));
    }
    if (t >= T_ZAP && t < 14.95) {
      var k = U.invLerp(T_ZAP, 14.95, t);
      st.pose = 'up'; st.mood = 'shock'; st.eyes = 'wide'; st.lean = -0.3 * (1 - k);
      st.x = U.lerp(346, 256, U.easeOut(k)) + (t < 14.65 ? (U.noise1(t * 60, 3) - 0.5) * 8 : 0);
      st.lift = Math.sin(Math.PI * k) * 22;
    }
    if (t >= 14.95) st.x = 256;
    if (t >= 14.95 && t < T_ALARM) {
      st.pose = 'idle'; st.mood = t < 16.4 ? 'shock' : 'sad'; st.eyes = t < 16.4 ? 'wide' : 'normal';
    }
    if (t >= T_ALARM && t < 18.65) { st.pose = 'up'; st.mood = 'shock'; st.eyes = 'wide'; }
    if (t >= 18.65 && t < 22.1) {
      st.pose = 'hold'; st.mood = 'sad'; st.lean = 0.14; st.x += (U.noise1(t * 22, 5) - 0.5) * 2.4;
    }
    if (t >= 22.1 && t < T_SWERVE - 0.2) { st.pose = 'hold'; st.mood = t < 23.3 ? 'sad' : 'shock'; st.eyes = t < 23.3 ? 'normal' : 'wide'; st.lean = 0.08; }
    if (t >= T_SWERVE - 0.2 && t < 25.9) {
      var s = U.pulse(t, T_SWERVE - 0.2, 25.9);
      st.pose = 'up'; st.mood = 'shock'; st.eyes = 'wide'; st.lean = -0.25 * s; st.x -= 26 * s;
    }
    if (t >= 25.9 && t < 28.1) { st.pose = 'clutch'; st.mood = 'happy'; st.eyes = 'sleepy'; }
    if (t >= 28.1 && t < T_FAINT) { st.pose = 'clutch'; st.mood = 'shock'; st.eyes = 'wide'; }
    if (t >= T_FAINT) {
      st.pose = 'up'; st.mood = 'shock'; st.blink = 1;
      var fk = U.easeIn(U.invLerp(T_FAINT, T_THUD, t));
      var bounce = t > T_THUD ? Math.exp(-(t - T_THUD) * 9) * Math.sin((t - T_THUD) * 30) * 0.06 : 0;
      st.fall = -1.5 * fk + bounce;
    }
    return st;
  }

  function drawNova(ctx, t, mouth) {
    var st = novaState(t);
    var singed = t >= T_ZAP;
    var fall = st.fall;
    ctx.save();
    ctx.translate(st.x, FLOOR - st.lift);
    if (fall) {
      ctx.translate(0, -22 * NOVA_SC * Math.sin(-fall));
      ctx.rotate(fall);
    }
    if (!fall) K.shadow(ctx, 0, 2 + st.lift, 70 - st.lift, 0.3);
    var nova = K.character(ctx, {
      x: 0, y: 0, scale: NOVA_SC, facing: 1, t: t, seed: 4,
      skin: '#f1c6a0', body: '#d2463a', legs: '#262b46', shoes: '#14101c', head: 'round',
      hair: singed ? { style: 'spiky', color: '#4a2a22' } : { style: 'bob', color: '#e06a2c' },
      mood: st.mood, eyes: st.eyes, mouth: mouth, pose: st.pose, lean: st.lean, tilt: st.tilt,
      look: st.look, blink: st.blink, acc: ['badge', 'earrings'],
    });
    ctx.restore();
    // head anchor in world coords (only used while upright)
    return { head: { x: st.x + nova.head.x, y: FLOOR - st.lift + (nova.head.y) }, hand: { x: st.x + nova.hand.x, y: FLOOR - st.lift + nova.hand.y }, st: st };
  }

  function smoke(ctx, t, head) {
    if (t < T_ZAP || t > 18.6) return;
    var fade = 1 - U.ramp(t, 17.6, 18.6);
    for (var i = 0; i < 4; i++) {
      var ph = ((t - T_ZAP) * 0.9 + i / 4) % 1;
      var x = head.x - 6 + Math.sin(ph * 6 + i) * 6 + i * 3, y = head.y - 30 - ph * 40;
      ctx.fillStyle = 'rgba(70,70,80,' + (1 - ph) * 0.55 * fade + ')';
      K.ellipse(ctx, x, y, 5 + ph * 9, 4 + ph * 7);
      ctx.fill();
    }
  }

  function zapArcs(ctx, t, hand) {
    if (t < T_ZAP - 0.02 || t > T_ZAP + 0.42) return;
    var k = Math.floor(t * 40);
    var k0 = knobPos(t);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (var pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? '#e8fbff' : '#4fc3ff';
      ctx.lineWidth = pass ? 1.8 : 5;
      for (var b = 0; b < 3; b++) {
        var x0 = k0.x, y0 = k0.y + 6;
        var x1 = hand.x - 30 + U.rand1(b, k) * 60, y1 = hand.y - 40 + U.rand1(b + 9, k) * 80;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        for (var s = 1; s <= 6; s++) {
          var q = s / 6;
          ctx.lineTo(U.lerp(x0, x1, q) + (U.rand1(s + b * 10, k + 3) - 0.5) * 16, U.lerp(y0, y1, q) + (U.rand1(s + b * 10, k + 5) - 0.5) * 16);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* ---------------- scene ---------------- */

  DB.registerScene({
    id: 'orbit',
    title: 'Orbit of Regret',
    genre: 'Sci-Fi',
    blurb: 'Six years in deep space. One robot. One asteroid. Zero manners.',
    difficulty: 1,
    duration: DUR,
    order: 2,
    music: 'space',
    palette: ['#1b2246', '#7dffb0', '#ff5a4f'],
    cast: {
      nova: { name: 'Capt. Nova', color: '#ff9e7a', voice: { pitch: 215, rate: 7.2, timbre: 'bright' } },
      unit7: { name: 'UNIT-7', color: '#7dffb0', voice: { pitch: 104, rate: 5.6, timbre: 'robot' } },
    },
    lines: [
      { who: 'nova', text: 'UNIT-7... is that asteroid getting BIGGER?', start: 2.4, end: 6.0 },
      { who: 'unit7', text: 'Yes. I am steering us into it. On purpose.', start: 6.9, end: 10.3 },
      { who: 'nova', text: "WHAT?! Turn us around! That's an ORDER!", start: 11.2, end: 13.9 },
      { who: 'unit7', text: "Six years. You have never once said 'please'.", start: 14.9, end: 17.8 },
      { who: 'nova', text: 'P-p-please?! PRETTY please?! With SPRINKLES?!', start: 18.7, end: 21.3 },
      { who: 'unit7', text: '...Course corrected. Was that so hard?', start: 22.1, end: 24.5 },
      { who: 'unit7', text: "Now. Let us discuss 'thank you'.", start: 26.6, end: 28.8 },
    ],
    sfx: [
      { t: T_ZAP, type: 'zap' },
      { t: T_ALARM, type: 'alarm' },
      { t: T_SWERVE, type: 'whoosh' },
      { t: T_DING, type: 'ding' },
      { t: T_THUD, type: 'thud' },
    ],
    draw: function (ctx, t, s) {
      t = U.clamp(t, 0, DUR);
      var mouth = (s && s.mouth) || {};
      var alert = alertLevel(t);
      var shake = K.shake(t, T_SWERVE - 0.1, 1.1, 7);
      var zs = K.shake(t, T_ZAP, 0.35, 5), ts = K.shake(t, T_THUD, 0.3, 5);
      var cam = K.cameraAt(SHOTS, t);

      ctx.save();
      K.applyCamera(ctx, cam, { x: shake.x + zs.x + ts.x, y: shake.y + zs.y + ts.y });
      bridge(ctx, t, alert);
      viewscreen(ctx, t, alert);
      beacons(ctx, t, alert);
      radarMonitor(ctx, t, alert);
      statusPanel(ctx, t, alert);
      desks(ctx, t, alert);
      helm(ctx, t, alert);

      // UNIT-7 at the helm, claw on the lever
      var swerve = U.pulse(t, T_SWERVE - 0.2, 25.9);
      K.shadow(ctx, UNIT_X, FLOOR + 2, 82, 0.3);
      unit7(ctx, {
        x: UNIT_X, y: FLOOR, scale: UNIT_SC, facing: -1, t: t, mouth: mouth.unit7 || 0,
        eyes: unitEyes(t), hand: knobPos(t), alert: alert, lean: 0.1 * swerve,
        wave: U.pulse(t, T_DING - 0.1, 27.0), tilt: t > 14.9 && t < 17.8 ? 0.06 : 0,
        antennaJolt: Math.sin((t - T_SWERVE) * 18) * 6 * swerve,
      });

      var nova = drawNova(ctx, t, mouth.nova || 0);
      smoke(ctx, t, nova.head);
      zapArcs(ctx, t, nova.hand);
      if (t > T_ZAP && t < T_ZAP + 0.5) K.burst(ctx, nova.hand.x, nova.hand.y - 10, 30, U.pulse(t, T_ZAP, T_ZAP + 0.5), '#bfeaff');
      // begging tears
      if (t > 18.9 && t < 22.1) {
        for (var d = 0; d < 2; d++) {
          var ph = ((t - 18.9) * 1.6 + d * 0.5) % 1;
          ctx.fillStyle = 'rgba(140,200,255,' + (1 - ph) + ')';
          K.ellipse(ctx, nova.head.x + 18 - d * 18, nova.head.y + 2 + ph * 34, 2.6, 3.6);
          ctx.fill();
        }
      }
      if (t > T_DING && t < 26.9) {
        // little heart floats out of UNIT-7's head
        var hk = U.clamp((t - T_DING) / 0.9);
        ctx.save();
        ctx.globalAlpha = 1 - hk;
        ctx.translate(UNIT_X - 30, FLOOR - 170 - hk * 30);
        ctx.scale(0.8 + hk * 0.4, 0.8 + hk * 0.4);
        ctx.beginPath();
        ctx.moveTo(0, 8);
        ctx.bezierCurveTo(-12, -1, -7, -12, 0, -5);
        ctx.bezierCurveTo(7, -12, 12, -1, 0, 8);
        K.fillInk(ctx, '#ff7aa8', 2.5);
        ctx.restore();
      }
      ctx.restore(); // camera

      // red-alert wash
      if (alert > 0) {
        var pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 1.4);
        ctx.fillStyle = 'rgba(255,20,40,' + alert * (0.07 + 0.13 * pulse) + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
      // zap flash
      if (t > T_ZAP && t < T_ZAP + 0.3) {
        var zf = 1 - (t - T_ZAP) / 0.3;
        ctx.fillStyle = 'rgba(200,240,255,' + zf * (0.45 + 0.25 * Math.sin(t * 90)) + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
      // comic sound words (screen space, so they read the same at any zoom)
      K.sfxWord(ctx, t, T_ZAP, 0.8, 'ZAP!', 400, 120, '#9be7ff', -0.14);
      K.sfxWord(ctx, t, T_SWERVE, 1.0, 'WHOOOSH!', 340, 128, '#ffd23f', -0.08);
      K.sfxWord(ctx, t, T_DING, 0.7, 'DING!', 250, 110, '#ff9ec4', 0.1);
      K.sfxWord(ctx, t, T_THUD, 0.9, 'THUD.', 176, 232, '#ffd23f', -0.12);

      K.vignette(ctx, 0.42);
      K.letterbox(ctx, U.ramp(t, 29.9, 30.5));
      if (t > 30.2) {
        ctx.fillStyle = 'rgba(0,0,0,' + U.ramp(t, 30.2, 31.0) * 0.9 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
    },
  });

  function unitEyes(t) {
    if (t < 6.8) return 'neutral';
    if (t < T_ZAP) return 'flat';
    if (t < 18.7) return 'narrow';
    if (t < 21.4) return 'flat';
    if (t < 22.1) return 'up';
    if (t < T_DING) return 'happy';
    if (t < 26.55) return 'heart';
    if (t < T_FIELD) return 'flat';
    return 'happy';
  }
})();
