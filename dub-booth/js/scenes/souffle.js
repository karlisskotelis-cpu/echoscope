/* DUB BOOTH scene: Souffle or Die - a live TV cook-off, a fiery chef, a nervous contestant
 * and a souffle with far too much ambition. */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;

  var DUR = 27.5;
  var T_DING = 7.5;    // clock hits zero, oven timer dings
  var T_DOOR = 7.95;   // oven door bangs open
  var T_LAUNCH = 8.05; // ramekin springs out of the oven...
  var T_LAND = 8.4;    // ...lands on the stove and the souffle towers up (boing)
  var T_POP = 23.0;    // "FOREVER!" - it pops
  var T_SIZZLE = 23.7; // the puddle sizzles on the hot stove

  var SX = 320, STOVE_Y = 228, FLOOR_Y = 312;
  var CHEF_X = 168, TESS_X = 474;
  var COL_H = 150; // souffle column height above the ramekin rim when fully risen

  var SHOTS = [
    { t: 0.0, z: 1.0, x: 320, y: 180, cut: true },
    { t: 2.25, z: 1.1, x: 320, y: 176 },
    { t: 2.3, z: 1.75, x: 196, y: 160, cut: true },  // chef: "Five seconds left!"
    { t: 4.25, z: 1.95, x: 192, y: 152 },             // push in on SOUFFLE?!
    { t: 4.7, z: 1.8, x: 420, y: 210, cut: true },    // Tess at the oven: her face and the rising souffle in the oven window
    { t: 7.2, z: 1.85, x: 410, y: 210 },
    { t: 7.45, z: 1.3, x: 320, y: 205, cut: true },   // DING: the oven
    { t: 8.38, z: 1.3, x: 320, y: 200 },
    { t: 8.4, z: 1.0, x: 320, y: 180, cut: true },    // BOING: full wide for the tower
    { t: 9.55, z: 1.0, x: 320, y: 180 },
    { t: 9.6, z: 2.0, x: 205, y: 150, cut: true },    // chef close-up: speechless
    { t: 12.3, z: 2.2, x: 200, y: 146 },
    { t: 12.55, z: 1.7, x: 440, y: 160, cut: true },  // Tess: "Did I win?!"
    { t: 15.1, z: 1.78, x: 446, y: 156 },
    { t: 15.45, z: 1.3, x: 248, y: 168, cut: true },  // chef: "Call EVERYONE!"
    { t: 18.1, z: 1.36, x: 252, y: 166 },
    { t: 18.45, z: 1.55, x: 404, y: 158, cut: true }, // Tess names it
    { t: 20.95, z: 1.62, x: 400, y: 156 },
    { t: 21.05, z: 1.15, x: 300, y: 172, cut: true }, // chef's grand finale, slow push
    { t: 22.98, z: 1.45, x: 296, y: 150 },
    { t: 23.0, z: 1.0, x: 320, y: 180, cut: true },   // POP: wide
    { t: 24.35, z: 1.0, x: 320, y: 180 },
    { t: 24.4, z: 2.15, x: 200, y: 150, cut: true },  // chef, deadpan
    { t: 25.6, z: 2.25, x: 198, y: 150 },
    { t: 25.65, z: 1.0, x: 320, y: 180, cut: true },  // final wide: AWWW
    { t: DUR, z: 1.06, x: 320, y: 186 },
  ];

  function pick(t, keys) {
    var v = keys[0][1];
    for (var i = 0; i < keys.length; i++) if (t >= keys[i][0]) v = keys[i][1];
    return v;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* ---------------- the souffle ---------------- */

  function souffleState(t) {
    if (t < T_LAUNCH) {
      // inside the oven, rising behind the glass
      var g = U.easeIn(U.clamp(t / T_DING));
      return { x: SX, y: 297, sc: 0.62, h: 6 + 30 * g + 8 * U.ramp(t, T_DING, T_DOOR), sway: 0, rot: 0, inside: true };
    }
    if (t < T_LAND) {
      var k = U.invLerp(T_LAUNCH, T_LAND, t);
      return {
        x: SX, y: U.lerp(297, STOVE_Y, k) - Math.sin(Math.PI * k) * 52, sc: U.lerp(0.62, 1, k),
        h: U.lerp(44, 60, k), sway: 0, rot: Math.sin(Math.PI * k) * 0.3, inside: false,
      };
    }
    var u = Math.min(t, T_POP) - T_LAND;
    var spring = 1 - Math.exp(-5 * u) * Math.cos(12 * u);
    var h = U.lerp(60, COL_H, spring) * (1 + 0.02 * Math.sin(t * 2.4) * U.clamp(u - 0.8));
    var sway = 16 * Math.exp(-3 * u) * Math.sin(9 * u) + 3 * Math.sin(t * 1.6);
    if (t >= T_POP) {
      var c = U.easeIn(U.clamp((t - T_POP) / 0.3));
      h = U.lerp(h, 0, c);
      sway = sway * (1 - c) + (U.noise1(t * 30, 4) - 0.5) * 10 * (1 - c);
    }
    return { x: SX, y: STOVE_Y, sc: 1, h: h, sway: sway, rot: 0, inside: false, flat: U.ramp(t, T_POP + 0.22, T_POP + 0.5) };
  }

  function ramekin(ctx) {
    K.roundRect(ctx, -30, -26, 60, 26, 4);
    K.fillInk(ctx, '#fbfbf6', 2.5);
    ctx.strokeStyle = 'rgba(120,120,140,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var fx = -24; fx <= 24; fx += 8) { ctx.moveTo(fx, -22); ctx.lineTo(fx, -4); }
    ctx.stroke();
  }

  function souffle(ctx, st, t) {
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.rotate(st.rot);
    ctx.scale(st.sc, st.sc);
    ramekin(ctx);
    var h = st.h, sw = st.sway, top = -28 - h;
    var wB = 33, wT = 33 + Math.min(13, h * 0.09);
    var dome = Math.min(16, 5 + h * 0.2);
    var capTop = top - dome - 3;
    if (h > 1) {
      var n = Math.max(1, Math.round(h / 22));
      var edge = function (f, side) { return side * U.lerp(wB, wT, f) + sw * f * f; };
      var yAt = function (f) { return U.lerp(-28, top, f); };
      // the golden column, puffy scalloped sides
      ctx.beginPath();
      ctx.moveTo(-28, -22);
      ctx.lineTo(edge(0, -1), -28);
      var i, f0, f1, fm;
      for (i = 0; i < n; i++) {
        f0 = i / n; f1 = (i + 1) / n; fm = (f0 + f1) / 2;
        ctx.quadraticCurveTo(edge(fm, -1) - 6, yAt(fm), edge(f1, -1), yAt(f1));
      }
      ctx.lineTo(edge(1, 1), top);
      for (i = n - 1; i >= 0; i--) {
        f0 = i / n; f1 = (i + 1) / n; fm = (f0 + f1) / 2;
        ctx.quadraticCurveTo(edge(fm, 1) + 6, yAt(fm), edge(f0, 1), yAt(f0));
      }
      ctx.lineTo(28, -22);
      ctx.closePath();
      var g = ctx.createLinearGradient(0, top, 0, -26);
      g.addColorStop(0, '#f1b545');
      g.addColorStop(1, '#fde49a');
      K.fillInk(ctx, g, 3);
      // ridges between the puffs
      ctx.strokeStyle = 'rgba(196,118,32,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (i = 1; i < n; i++) {
        f0 = i / n;
        ctx.moveTo(edge(f0, -1) + 3, yAt(f0));
        ctx.quadraticCurveTo(sw * f0 * f0, yAt(f0) + 6, edge(f0, 1) - 3, yAt(f0));
      }
      ctx.stroke();
      // highlight
      if (h > 20) {
        ctx.strokeStyle = 'rgba(255,255,240,0.65)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(edge(0.06, -1) + 9, yAt(0.06));
        ctx.quadraticCurveTo(edge(0.5, -1) + 7, yAt(0.5), edge(0.92, -1) + 9, yAt(0.92));
        ctx.stroke();
      }
      // crusty brown mushroom cap, overhanging the column
      var cw = wT + 7, cx = sw;
      ctx.beginPath();
      ctx.moveTo(cx - cw, top + 8);
      ctx.bezierCurveTo(cx - cw - 2, top - dome * 0.8, cx - cw * 0.5, capTop, cx, capTop);
      ctx.bezierCurveTo(cx + cw * 0.5, capTop, cx + cw + 2, top - dome * 0.8, cx + cw, top + 8);
      for (var k = 1; k <= 8; k++) {
        var xa = cx + cw - (2 * cw) * (k - 0.5) / 8, xb = cx + cw - (2 * cw) * k / 8;
        ctx.quadraticCurveTo(xa, top + 15 + (k % 3) * 2, xb, top + 8);
      }
      ctx.closePath();
      K.fillInk(ctx, '#c97a2e', 2.5);
      ctx.strokeStyle = 'rgba(255,214,150,0.7)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - cw * 0.6, top - dome * 0.25);
      ctx.quadraticCurveTo(cx - cw * 0.3, capTop + 3, cx + cw * 0.05, capTop + 3);
      ctx.moveTo(cx + cw * 0.25, top - dome * 0.4);
      ctx.lineTo(cx + cw * 0.45, top - dome * 0.15);
      ctx.stroke();
    }
    if (st.flat > 0) {
      // the sad, deflated remains drooping over the rim
      var fl = st.flat;
      ctx.beginPath();
      ctx.moveTo(-34, -24);
      ctx.quadraticCurveTo(-18, -31 - 2 * fl, 0, -29);
      ctx.quadraticCurveTo(18, -31, 34, -24);
      ctx.lineTo(33, -24 + 9 * fl); ctx.quadraticCurveTo(30, -12 * fl - 16, 26, -20);
      ctx.lineTo(4, -20); ctx.lineTo(2, -24 + 12 * fl); ctx.quadraticCurveTo(-2, -26 + 12 * fl, -4, -20);
      ctx.lineTo(-24, -20); ctx.lineTo(-27, -24 + 7 * fl); ctx.quadraticCurveTo(-32, -20 + 7 * fl, -34, -24);
      ctx.closePath();
      K.fillInk(ctx, '#d9a441', 2.5);
    }
    // rim drawn last so the souffle seems to grow from inside the dish
    if (h < 4 && !(st.flat > 0)) {
      K.ellipse(ctx, 0, -26, 30, 4.5);
      K.fillInk(ctx, '#ffffff', 2);
    }
    ctx.restore();
    return { top: st.y + (h > 1 ? capTop : -30) * st.sc };
  }

  function popCrumbs(ctx, t) {
    var dt = t - T_POP;
    if (dt < 0 || dt > 1.1) return;
    var r = U.rng(77);
    ctx.save();
    ctx.globalAlpha = 1 - U.smooth(U.clamp((dt - 0.6) / 0.5));
    for (var i = 0; i < 16; i++) {
      var a = -Math.PI * (0.1 + 0.8 * r()), sp = 140 + r() * 220, sz = 4 + r() * 6;
      var x = SX + Math.cos(a) * sp * dt, y = 80 + Math.sin(a) * sp * dt + 420 * dt * dt;
      K.ellipse(ctx, x, y, sz, sz * 0.8, r() * 3);
      K.fillInk(ctx, i % 3 ? '#f8cf63' : '#c9772c', 1.8);
    }
    ctx.restore();
  }

  function steamWisps(ctx, t, x, y, n, amt, seed) {
    if (amt <= 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (var i = 0; i < n; i++) {
      var ph = (t * 0.9 + U.rand1(i, seed)) % 1;
      var sx = x + (i - (n - 1) / 2) * 16;
      ctx.globalAlpha = Math.sin(Math.PI * ph) * amt;
      ctx.beginPath();
      ctx.moveTo(sx, y - ph * 34);
      ctx.quadraticCurveTo(sx + Math.sin(t * 3 + i) * 8, y - 14 - ph * 34, sx, y - 28 - ph * 34);
      ctx.strokeStyle = 'rgba(70,90,110,0.45)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
  }

  function sparkle(ctx, x, y, r, a) {
    if (a <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#fffbe0';
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
    ctx.restore();
  }

  /* ---------------- the set ---------------- */

  function rafters(ctx, t, flash) {
    ctx.fillStyle = '#1a1424';
    ctx.fillRect(0, 0, 640, 40);
    // truss
    ctx.strokeStyle = '#4a4458';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 6); ctx.lineTo(640, 6); ctx.moveTo(0, 18); ctx.lineTo(640, 18);
    for (var x = 0; x < 640; x += 16) { ctx.moveTo(x, 6); ctx.lineTo(x + 8, 18); ctx.lineTo(x + 16, 6); }
    ctx.stroke();
    // light cans
    [70, 232, 408, 570].forEach(function (lx, i) {
      ctx.save();
      ctx.translate(lx, 20);
      ctx.rotate((i < 2 ? -1 : 1) * 0.25);
      K.roundRect(ctx, -11, -4, 22, 22, 4);
      K.fillInk(ctx, '#2c2836', 2.5);
      K.ellipse(ctx, 0, 18, 10, 4);
      K.fillInk(ctx, flash > 0.2 ? '#ffffff' : '#fff2c4', 2);
      ctx.restore();
    });
  }

  function lightCones(ctx, t, flash) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,246,214,' + (0.07 + 0.16 * flash) + ')';
    [70, 232, 408, 570].forEach(function (lx, i) {
      var d = i < 2 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(lx - 8, 36); ctx.lineTo(lx + 8, 36);
      ctx.lineTo(lx + d * 60 + 80, 312); ctx.lineTo(lx + d * 60 - 80, 312);
      ctx.closePath();
      ctx.fill();
    });
    ctx.restore();
  }

  function wall(ctx) {
    K.vgrad(ctx, 0, 36, 640, 116, ['#8fe0cc', '#a9e9d8']);
    // backsplash tiles
    ctx.fillStyle = '#f7f2e4';
    ctx.fillRect(0, 152, 640, 80);
    ctx.strokeStyle = 'rgba(80,150,140,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var x = 0; x <= 640; x += 22) { ctx.moveTo(x, 152); ctx.lineTo(x, 230); }
    for (var y = 174; y < 230; y += 22) { ctx.moveTo(0, y); ctx.lineTo(640, y); }
    ctx.stroke();
    // red stripe trim
    ctx.fillStyle = '#e63946';
    ctx.fillRect(0, 146, 640, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 149, 640, 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, 36, 640, 4);
  }

  function showSign(ctx, t) {
    var x = 16, y = 46, w = 124, h = 62;
    K.roundRect(ctx, x, y, w, h, 10);
    K.fillInk(ctx, '#e63946', 3);
    // chasing marquee bulbs
    var n = 0, step = Math.floor(t * 8);
    for (var bx = x + 8; bx <= x + w - 6; bx += 13) {
      [y + 5, y + h - 5].forEach(function (by, row) {
        var on = (n + step + row) % 3 === 0;
        ctx.fillStyle = on ? '#fff6b0' : '#9e2430';
        K.ellipse(ctx, bx, by, 2.6, 2.6); ctx.fill();
        n++;
      });
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = '900 21px ui-rounded, system-ui, sans-serif';
    ctx.lineWidth = 5; ctx.strokeStyle = K.INK;
    ctx.strokeText('SOUFFL\u00c9', x + w / 2, y + 25);
    ctx.fillStyle = '#ffd166';
    ctx.fillText('SOUFFL\u00c9', x + w / 2, y + 25);
    ctx.font = '900 14px ui-rounded, system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeText('OR DIE!', x + w / 2, y + 45);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('OR DIE!', x + w / 2, y + 45);
  }

  function countdownClock(ctx, t) {
    var x = 246, y = 46, w = 148, h = 62;
    K.roundRect(ctx, x, y, w, h, 9);
    K.fillInk(ctx, '#262833', 3);
    ctx.fillStyle = '#0c0d12';
    K.roundRect(ctx, x + 8, y + 16, w - 16, h - 22, 4);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.font = '800 9px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('T I M E   L E F T', x + w / 2, y + 9);
    var rem = Math.max(0, T_DING - t);
    var n = Math.floor(rem * 10 + 1e-6);
    var str = pad2(Math.floor(n / 10)) + '.' + (n % 10);
    var cy = y + 37;
    ctx.font = '800 32px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(255,70,60,0.13)';
    ctx.fillText('88.8', x + w / 2, cy + 1);
    var on = rem > 0 || Math.floor((t - T_DING) * 3) % 2 === 0;
    if (on) {
      ctx.fillStyle = rem < 3 ? '#ff4b3e' : '#ffb020';
      ctx.fillText(str, x + w / 2, cy + 1);
    }
  }

  function applauseSign(ctx, t) {
    var x = 498, y = 50, w = 128, h = 34;
    var lit = t > T_LAND + 0.25 && t < T_POP + 0.05;
    var aww = t > T_POP + 0.75;
    var on = lit ? 0.8 + 0.2 * Math.sin(t * 12) : aww ? 0.85 + 0.15 * Math.sin(t * 3) : 0;
    if (on > 0) {
      ctx.fillStyle = aww ? 'rgba(110,170,255,0.28)' : 'rgba(255,70,70,0.3)';
      K.roundRect(ctx, x - 7, y - 7, w + 14, h + 14, 12); ctx.fill();
    }
    K.roundRect(ctx, x, y, w, h, 6);
    K.fillInk(ctx, '#2a2230', 3);
    ctx.font = '900 17px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = on > 0 ? (aww ? 'rgba(150,200,255,' + on + ')' : 'rgba(255,90,80,' + on + ')') : '#4d3d48';
    ctx.fillText(aww ? 'AWWW...' : 'APPLAUSE', x + w / 2, y + h / 2 + 1);
  }

  function panRail(ctx, t) {
    ctx.strokeStyle = '#7d6a5a';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(14, 122); ctx.lineTo(126, 122); ctx.stroke();
    [[30, 15], [66, 19], [104, 13]].forEach(function (p, i) {
      var sw = Math.sin(t * 1.3 + i) * 0.04;
      ctx.save();
      ctx.translate(p[0], 122);
      ctx.rotate(sw);
      ctx.strokeStyle = K.INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 8); ctx.stroke();
      K.roundRect(ctx, -3, 6, 6, 18, 3); K.fillInk(ctx, '#6b4a33', 2);
      K.ellipse(ctx, 0, 24 + p[1], p[1], p[1]); K.fillInk(ctx, '#d98b4a', 2.5);
      K.ellipse(ctx, -p[1] * 0.3, 20 + p[1], p[1] * 0.35, p[1] * 0.5); ctx.fillStyle = 'rgba(255,230,190,0.5)'; ctx.fill();
      ctx.restore();
    });
  }

  function shelf(ctx) {
    ctx.fillStyle = '#b5835a';
    K.roundRect(ctx, 520, 128, 110, 8, 2); K.fillInk(ctx, '#b5835a', 2.5);
    var jars = [[534, 22, '#ffd166'], [556, 28, '#e63946'], [580, 20, '#7bc96f'], [602, 26, '#f4a261']];
    jars.forEach(function (j) {
      K.roundRect(ctx, j[0] - 9, 128 - j[1], 18, j[1], 4); K.fillInk(ctx, 'rgba(255,255,255,0.75)', 2);
      K.roundRect(ctx, j[0] - 7, 128 - j[1] * 0.7, 14, j[1] * 0.7 - 2, 3); ctx.fillStyle = j[2]; ctx.fill();
      K.roundRect(ctx, j[0] - 9, 124 - j[1], 18, 5, 2); K.fillInk(ctx, '#5a4636', 1.5);
    });
  }

  function counters(ctx) {
    [[0, 258], [382, 640]].forEach(function (c) {
      var x0 = c[0], x1 = c[1];
      K.vgrad(ctx, x0, 234, x1 - x0, 74, ['#ffd166', '#f6b93b']);
      ctx.strokeStyle = 'rgba(120,70,0,0.35)'; ctx.lineWidth = 2;
      for (var dx = x0 + 6; dx + 54 <= x1; dx += 62) {
        K.roundRect(ctx, dx, 242, 54, 58, 5); ctx.stroke();
        K.roundRect(ctx, dx + 21, 250, 12, 4, 2); K.fillInk(ctx, '#e63946', 1.5);
      }
      K.roundRect(ctx, x0 - 4, 222, x1 - x0 + 8, 13, 3);
      K.fillInk(ctx, '#f8f6f0', 3);
      ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fillRect(x0, 231, x1 - x0, 3);
    });
  }

  function counterProps(ctx, t) {
    // stand mixer
    K.roundRect(ctx, 40, 188, 22, 34, 6); K.fillInk(ctx, '#e63946', 2.5);
    ctx.beginPath(); ctx.moveTo(40, 192); ctx.quadraticCurveTo(46, 174, 82, 178); ctx.lineTo(84, 192); ctx.lineTo(62, 194); ctx.closePath();
    K.fillInk(ctx, '#e63946', 2.5);
    ctx.beginPath(); ctx.moveTo(62, 208); ctx.lineTo(92, 208); ctx.lineTo(87, 222); ctx.lineTo(67, 222); ctx.closePath();
    K.fillInk(ctx, '#d7dbe2', 2.5);
    // mixing bowl with a whisk
    ctx.beginPath(); ctx.moveTo(96, 206); ctx.quadraticCurveTo(114, 230, 132, 206); ctx.closePath();
    K.fillInk(ctx, '#6ec3f4', 2.5);
    ctx.strokeStyle = '#9aa1ad'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(118, 208); ctx.lineTo(104, 184); ctx.stroke();
    K.ellipse(ctx, 116, 204, 4, 7, -0.5); ctx.stroke();
    // egg carton + eggshells (the casualties)
    K.roundRect(ctx, 398, 210, 46, 13, 3); K.fillInk(ctx, '#d9c39a', 2.5);
    for (var e = 0; e < 3; e++) { K.ellipse(ctx, 408 + e * 13, 209, 5, 6.5); K.fillInk(ctx, '#fff8ec', 1.8); }
    // flour bag
    ctx.beginPath(); ctx.moveTo(586, 222); ctx.lineTo(590, 184); ctx.lineTo(596, 180); ctx.lineTo(624, 180); ctx.lineTo(628, 186); ctx.lineTo(630, 222); ctx.closePath();
    K.fillInk(ctx, '#f3ead7', 2.5);
    ctx.fillStyle = '#e63946'; ctx.font = '900 9px ui-rounded, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('FLOUR', 608, 203);
    // cutting board + a sad lemon
    K.roundRect(ctx, 520, 214, 44, 8, 3); K.fillInk(ctx, '#c58b55', 2);
    K.ellipse(ctx, 538, 207, 9, 7); K.fillInk(ctx, '#ffe066', 2);
  }

  function floor(ctx) {
    ctx.fillStyle = '#efe9dc';
    ctx.fillRect(0, 306, 640, 54);
    ctx.fillStyle = '#2f2a3a';
    for (var row = 0; row < 3; row++) {
      for (var col = 0; col < 22; col++) {
        if ((row + col) % 2) ctx.fillRect(col * 30 - (row * 6), 306 + row * 18, 30, 18);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, 306, 640, 4);
  }

  /* ---------------- the oven ---------------- */

  function doorOpen(t) {
    if (t < T_DOOR) return 0;
    var k = U.clamp((t - T_DOOR) / 0.12);
    return k + Math.sin(U.clamp((t - T_DOOR - 0.12) / 0.3) * Math.PI) * -0.08 * (t > T_DOOR + 0.12 ? 1 : 0);
  }

  function range(ctx, t, st) {
    var x0 = 258, x1 = 382;
    var rattle = t > T_DING && t < T_DOOR ? (U.noise1(t * 45, 9) - 0.5) * 3 : 0;
    // backguard with knobs
    K.roundRect(ctx, x0 + 6, 198, x1 - x0 - 12, 26, 4);
    K.fillInk(ctx, '#d7dbe2', 2.5);
    for (var k = 0; k < 4; k++) {
      K.ellipse(ctx, x0 + 26 + k * 24, 211, 6, 6);
      K.fillInk(ctx, '#2b2d36', 2);
    }
    // stovetop
    K.roundRect(ctx, x0 - 2, 222, x1 - x0 + 4, 12, 3);
    K.fillInk(ctx, '#2b2d36', 3);
    var hot = U.ramp(t, T_LAND, T_LAND + 0.6) * (1 - U.ramp(t, T_SIZZLE + 1.2, T_SIZZLE + 3));
    if (hot > 0) {
      ctx.fillStyle = 'rgba(255,90,40,' + 0.55 * hot + ')';
      ctx.fillRect(SX - 34, 224, 68, 3);
    }
    // body
    K.roundRect(ctx, x0, 234, x1 - x0, 74, 5);
    K.fillInk(ctx, '#e63946', 3);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x0 + 6, 238, 6, 64);
    var open = doorOpen(t);
    var glowK = 0.75 + 0.25 * U.noise1(t * 4, 3) + (t > T_DING && t < T_DOOR + 0.5 ? 0.5 : 0);
    if (open > 0) {
      // cavity
      ctx.save();
      K.roundRect(ctx, x0 + 10, 244, x1 - x0 - 20, 58, 4);
      ctx.fillStyle = '#1d1210'; ctx.fill();
      ctx.clip();
      var g = ctx.createRadialGradient(SX, 290, 4, SX, 290, 70);
      g.addColorStop(0, 'rgba(255,160,60,' + 0.85 * glowK + ')');
      g.addColorStop(1, 'rgba(255,110,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, 240, x1 - x0, 66);
      ctx.strokeStyle = '#ff5a2a'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x0 + 16, 298); ctx.lineTo(x1 - 16, 298); ctx.stroke();
      ctx.strokeStyle = '#6a6a72'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x0 + 12, 280); ctx.lineTo(x1 - 12, 280); ctx.stroke();
      if (st.inside) souffle(ctx, st, t);
      ctx.restore();
      // the open door, swung down towards us
      var dk = U.clamp(open, 0, 1.1);
      var hFace = 56 * Math.max(0, Math.cos(dk * Math.PI / 2));
      if (hFace > 1) {
        K.roundRect(ctx, x0 + 6, 300 - hFace, x1 - x0 - 12, hFace, 3);
        K.fillInk(ctx, '#d62f3d', 2.5);
      }
      ctx.beginPath();
      ctx.moveTo(x0 + 6, 300); ctx.lineTo(x1 - 6, 300);
      ctx.lineTo(x1 + 2, 300 + 13 * Math.sin(dk * Math.PI / 2)); ctx.lineTo(x0 - 2, 300 + 13 * Math.sin(dk * Math.PI / 2));
      ctx.closePath();
      K.fillInk(ctx, '#5b5e6b', 2.5);
    } else {
      // closed door with a glowing window
      ctx.save();
      ctx.translate(rattle, 0);
      K.roundRect(ctx, x0 + 6, 244, x1 - x0 - 12, 58, 4);
      K.fillInk(ctx, '#d62f3d', 2.5);
      K.roundRect(ctx, x0 + 20, 260, x1 - x0 - 40, 32, 5);
      ctx.fillStyle = '#2a1410'; ctx.fill();
      ctx.save();
      ctx.clip();
      var wg = ctx.createRadialGradient(SX, 286, 4, SX, 286, 60);
      wg.addColorStop(0, 'rgba(255,175,70,' + glowK + ')');
      wg.addColorStop(1, 'rgba(255,100,40,0.25)');
      ctx.fillStyle = wg;
      ctx.fillRect(x0, 256, x1 - x0, 40);
      souffle(ctx, st, t);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.moveTo(x0 + 30, 260); ctx.lineTo(x0 + 44, 260); ctx.lineTo(x0 + 32, 292); ctx.lineTo(x0 + 18, 292); ctx.closePath(); ctx.fill();
      ctx.restore();
      K.roundRect(ctx, x0 + 20, 260, x1 - x0 - 40, 32, 5);
      ctx.lineWidth = 2.5; ctx.strokeStyle = K.INK; ctx.stroke();
      // handle
      K.roundRect(ctx, x0 + 22, 249, x1 - x0 - 44, 6, 3);
      K.fillInk(ctx, '#e8ebf0', 2);
      ctx.restore();
      if (t > T_DING) {
        // light leaking out round the rattling door
        var a = 0.5 + 0.5 * Math.sin(t * 50);
        ctx.strokeStyle = 'rgba(255,220,120,' + a + ')';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (var i = 0; i < 6; i++) {
          var ang = -Math.PI * (0.15 + i * 0.14);
          ctx.moveTo(SX + Math.cos(ang) * 74, 272 + Math.sin(ang) * 40);
          ctx.lineTo(SX + Math.cos(ang) * 92, 272 + Math.sin(ang) * 52);
        }
        ctx.stroke();
      }
    }
  }

  /* ---------------- little character FX ---------------- */

  function tears(ctx, t, head, sc, f, amt) {
    if (amt <= 0) return;
    ctx.save();
    ctx.fillStyle = '#8fd3ff';
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 1.5;
    for (var side = -1; side <= 1; side += 2) {
      var ex = head.x + f * side * 10 * sc, ey = head.y - 2 * sc;
      for (var i = 0; i < 5; i++) {
        var p = (t * 1.7 + i / 5) % 1;
        var dir = side * f;
        var x = ex + dir * p * 26, y = ey + 4 + p * p * 46 - p * 10;
        ctx.globalAlpha = amt * (1 - p * 0.6);
        K.ellipse(ctx, x, y, 3.2, 4.2);
        ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function sweat(ctx, t, head, f, amt) {
    if (amt <= 0) return;
    ctx.save();
    ctx.fillStyle = '#bfe9ff';
    ctx.strokeStyle = K.INK;
    ctx.lineWidth = 1.5;
    for (var i = 0; i < 2; i++) {
      var p = (t * 1.3 + i * 0.5) % 1;
      var x = head.x - f * (24 + p * 16), y = head.y - 26 + p * p * 30 - p * 8 + i * 8;
      ctx.globalAlpha = amt * (1 - p);
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.quadraticCurveTo(x + 4, y, x, y + 3);
      ctx.quadraticCurveTo(x - 4, y, x, y - 6);
      ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  function fumes(ctx, t, head, amt) {
    if (amt <= 0) return;
    ctx.save();
    for (var i = 0; i < 4; i++) {
      var p = (t * 1.8 + i * 0.25) % 1;
      var side = i % 2 ? 1 : -1;
      var x = head.x + side * (34 + p * 14), y = head.y - 4 - p * 34;
      ctx.globalAlpha = amt * Math.sin(Math.PI * p) * 0.85;
      K.ellipse(ctx, x, y, 6 + p * 8, 5 + p * 6);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- the scene ---------------- */

  DB.registerScene({
    id: 'souffle',
    title: 'Souffl\u00e9 or Die',
    genre: 'Cooking Show',
    blurb: 'Five seconds on the clock. One souffl\u00e9. It rises. Oh, how it rises.',
    difficulty: 3,
    duration: DUR,
    order: 6,
    music: 'cooking',
    palette: ['#8fe0cc', '#e63946', '#f8cf63'],
    cast: {
      chef: { name: 'Chef Blaze', color: '#ff8a5c', voice: { pitch: 104, rate: 8.4, timbre: 'gruff' } },
      tess: { name: 'Tess', color: '#7fd8ff', voice: { pitch: 262, rate: 9.0, timbre: 'bright' } },
    },
    lines: [
      { who: 'chef', text: 'Five seconds left! WHERE is my SOUFFL\u00c9?!', start: 2.4, end: 4.15 },
      { who: 'tess', text: "C-c-coming, Chef! It's rising! It's RISING!", start: 4.95, end: 7.05 },
      { who: 'chef', text: "I... I have no words. It's MAGNIFICENT.", start: 9.8, end: 11.95 },
      { who: 'tess', text: 'Is that good?! Did I win?! Can I call my MOM?!', start: 12.75, end: 14.85 },
      { who: 'chef', text: 'Call EVERYONE! Ring the bells! Alert the PRESS!', start: 15.65, end: 17.85 },
      { who: 'tess', text: "I'm gonna name him Gerald! Hi, Gerald!", start: 18.65, end: 20.65 },
      { who: 'chef', text: 'Gerald... will stand tall... FOREVER!', start: 21.25, end: 23.35 },
    ],
    sfx: [
      { t: T_DING, type: 'ding' },
      { t: T_LAND, type: 'boing' },
      { t: T_POP, type: 'pop' },
      { t: T_SIZZLE, type: 'sizzle' },
    ],
    draw: function (ctx, t, s) {
      t = U.clamp(t, 0, DUR);
      var mouth = (s && s.mouth) || {};
      var flash = t > T_DING ? Math.max(0, 1 - (t - T_DING) / 0.5) : 0;
      flash = Math.max(flash, t > T_LAND ? Math.max(0, 1 - (t - T_LAND) / 0.6) * 0.8 : 0);
      var sh1 = K.shake(t, T_LAND, 0.55, 7), sh2 = K.shake(t, T_POP, 0.45, 6);
      var st = souffleState(t);

      ctx.save();
      K.applyCamera(ctx, K.cameraAt(SHOTS, t), { x: sh1.x + sh2.x, y: sh1.y + sh2.y });

      rafters(ctx, t, flash);
      wall(ctx);
      lightCones(ctx, t, flash);
      showSign(ctx, t);
      countdownClock(ctx, t);
      applauseSign(ctx, t);
      panRail(ctx, t);
      shelf(ctx);
      floor(ctx);
      counters(ctx);
      counterProps(ctx, t);
      range(ctx, t, st);

      // the souffle, once it has left the oven
      var sTop = STOVE_Y - 200;
      if (!st.inside) {
        sTop = souffle(ctx, st, t).top;
        steamWisps(ctx, t, SX, STOVE_Y - 30, 3, U.ramp(t, T_SIZZLE - 0.1, T_SIZZLE + 0.4) * (1 - U.ramp(t, 26.2, 27.4)), 31);
        if (t > T_LAND + 0.9 && t < T_POP) {
          for (var i = 0; i < 5; i++) {
            var ph = (t * 0.7 + U.rand1(i, 12)) % 1;
            var yy = U.lerp(STOVE_Y - 30, sTop + 10, U.rand1(i + 20, 12));
            sparkle(ctx, SX + (U.rand1(i + 40, 12) - 0.5) * 120, yy, 5 + 5 * Math.sin(Math.PI * ph), Math.sin(Math.PI * ph));
          }
        }
      }
      popCrumbs(ctx, t);

      // Chef Blaze (left, facing the oven)
      var chefMood = pick(t, [[0, 'angry'], [T_DING, 'shock'], [9.6, 'sad'], [11.15, 'happy'], [T_POP, 'shock'], [23.75, 'neutral'], [25.0, 'sad']]);
      var chefPose = pick(t, [[0, 'hips'], [2.4, 'point'], [4.4, 'hips'], [T_DING, 'up'], [9.2, 'idle'], [9.6, 'clutch'], [15.5, 'wave'], [16.45, 'point'], [17.15, 'wave'], [18.1, 'clutch'], [21.2, 'point'], [T_POP, 'up'], [23.6, 'idle'], [24.95, 'facepalm']]);
      var chefEyes = pick(t, [[0, 'normal'], [T_DING, 'wide'], [9.6, 'normal'], [T_POP, 'wide'], [23.75, 'sleepy']]);
      var chefLean = t > 2.4 && t < 4.4 ? 0.09 : t > T_DING && t < 9.2 ? -0.08 : t > T_POP && t < 23.6 ? -0.1 : 0;
      var angry = t < T_DING;
      K.shadow(ctx, CHEF_X, FLOOR_Y + 2, 76);
      var chef = K.character(ctx, {
        x: CHEF_X, y: FLOOR_Y + K.bob(t, 2, 0.8), scale: 1.08, facing: 1, t: t, seed: 21,
        skin: angry ? '#f39a80' : '#efbf98', body: '#fbfbf5', legs: '#2b2b33', head: 'square',
        hair: { style: 'slick', color: '#2a2a30' }, mood: chefMood, mouth: mouth.chef || 0,
        pose: chefPose, eyes: chefEyes, lean: chefLean, acc: ['chef-hat', 'mustache', 'scarf'], accColor: '#e63946',
        tilt: t > 9.6 && t < 12 ? -0.06 : 0, look: t < 2.3 ? 0.6 : t > 9.6 && t < 15.5 ? 0.5 : 0,
        blink: t > 23.75 && t < 24.9 ? 0 : undefined,
      });
      fumes(ctx, t, chef.head, angry ? U.ramp(t, 1.2, 2.4) : 0);
      tears(ctx, t, chef.head, 1.08, 1, U.ramp(t, 10.1, 10.6) * (1 - U.ramp(t, 14.6, 15.4)));

      // Tess, the contestant (right, facing the oven)
      var tessMood = pick(t, [[0, 'sad'], [6.0, 'happy'], [T_DING, 'shock'], [9.3, 'happy'], [T_POP, 'shock'], [24.0, 'sad']]);
      var tessPose = pick(t, [[0, 'clutch'], [4.95, 'point'], [T_DING, 'up'], [9.3, 'clutch'], [12.75, 'shrug'], [14.9, 'clutch'], [19.7, 'wave'], [20.9, 'clutch'], [T_POP, 'up'], [23.8, 'clutch']]);
      var jitter = t < T_DING ? (U.noise1(t * 30, 5) - 0.5) * 2.6 : 0;
      var hop = 0;
      if (t > T_LAND && t < T_LAND + 0.4) hop = Math.sin(Math.PI * (t - T_LAND) / 0.4) * 22;
      if (t > 12.75 && t < 14.85) hop = Math.abs(Math.sin((t - 12.75) * 6)) * 9;
      if (t > T_POP && t < T_POP + 0.35) hop = Math.sin(Math.PI * (t - T_POP) / 0.35) * 14;
      K.shadow(ctx, TESS_X, FLOOR_Y + 2, 68 - hop);
      var tess = K.character(ctx, {
        x: TESS_X + jitter, y: FLOOR_Y - hop + K.bob(t, 5, 0.8), scale: 1.0, facing: -1, t: t, seed: 34,
        skin: '#f6d3b8', body: '#5bc0eb', legs: '#3d405b', head: 'round',
        hair: { style: 'curly', color: '#e0703a' }, mood: tessMood, mouth: mouth.tess || 0,
        pose: tessPose, acc: ['apron', 'glasses', 'blush'], look: t > 18.5 && t < 21 ? 0.6 : 0,
        tilt: t > 18.6 && t < 20.7 ? 0.08 : 0,
      });
      sweat(ctx, t, tess.head, -1, 1 - U.ramp(t, T_DING, T_DING + 0.4) + U.ramp(t, 24.0, 24.4));
      tears(ctx, t, tess.head, 1.0, -1, U.ramp(t, 24.6, 25.2) * 0.8);

      // comic FX
      K.burst(ctx, SX, 270, 50, U.pulse(t, T_DING - 0.05, T_DING + 0.6), '#ffffff');
      K.burst(ctx, SX, 40, 60, U.pulse(t, T_LAND, T_LAND + 0.8));
      K.burst(ctx, SX, 90, 56, U.pulse(t, T_POP, T_POP + 0.6));
      ctx.restore();

      // sound words in screen space so they read the same at every zoom
      K.sfxWord(ctx, t, T_DING, 0.8, 'DING!', 320, 120, '#fff3a6', -0.12);
      K.sfxWord(ctx, t, T_LAND, 0.95, 'BOING!', 448, 28, '#ffd23f', 0.1); // upper wall, clear of the clock and APPLAUSE sign
      K.sfxWord(ctx, t, T_POP, 0.66, 'POP!', 322, 150, '#ffffff', -0.1); // where the souffle was, below the clock
      K.sfxWord(ctx, t, T_SIZZLE, 0.68, 'SSSSSS...', 330, 160, '#cfe9ff', 0.05);

      if (flash > 0) {
        ctx.fillStyle = 'rgba(255,250,225,' + flash * 0.35 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
      K.vignette(ctx, 0.28);
      K.letterbox(ctx, U.ramp(t, 25.7, 26.6));
      if (t > 26.4) {
        ctx.fillStyle = 'rgba(0,0,0,' + U.ramp(t, 26.4, DUR) * 0.9 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
    },
  });
})();
