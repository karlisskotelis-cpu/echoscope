/* DUB BOOTH scene: The Sock-O-Matic 3000 - a late-night shopping-channel demo of a machine
 * that pairs your socks... and then very much keeps going. */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;

  var DUR = 27.0;
  var T_ON = 9.95;      // ding: the machine powers up
  var T_PAIR = 10.75;   // pop: the first perfect pair
  var T_RATTLE = 13.6;  // it starts to shudder
  var T_BEEP = 15.4;    // beeping (BEEP bubbles + blips)
  var T_ALARM = 16.6;   // alarm: full meltdown
  var T_WHOOSH = 17.0;  // first sock launched across the studio
  var T_ZAP = 19.45;    // sparks
  var T_HEAD = 19.65;   // a sock lands on Chaz's head
  var T_FLY = 23.9;     // one last sock... at the camera
  var T_SPLAT = 24.3;   // thwap
  var MX = 320, MY = 258; // machine base (on the desk)
  var HOST_X = 150, CO_X = 494, STAND_Y = 336;

  var SOCK_COLORS = ['#ff4d6d', '#ffd23f', '#3ddc97', '#4cc9f0', '#ffffff', '#b388ff', '#ff9f1c'];
  var STRIPES = ['#1b1420', '#ff2e63', '#3a86ff', '#ffffff', '#ffd23f'];

  var SHOTS = [
    { t: 0.0, z: 1.0, x: 320, y: 180, cut: true },
    { t: 2.25, z: 1.12, x: 300, y: 176 },
    { t: 2.3, z: 1.75, x: 183, y: 160, cut: true },  // Chaz: "Folks!"
    { t: 4.5, z: 1.95, x: 178, y: 156 },             // push in on LONELY socks
    { t: 5.0, z: 1.9, x: 474, y: 168, cut: true },   // Doreen, deadpan, dead still
    { t: 7.0, z: 1.9, x: 474, y: 168 },
    { t: 7.3, z: 1.3, x: 250, y: 180, cut: true },   // "Behold!"
    { t: 9.7, z: 1.55, x: 318, y: 186 },             // push in on the machine
    { t: 11.3, z: 1.55, x: 322, y: 186 },
    { t: 11.35, z: 1.8, x: 468, y: 170, cut: true }, // Doreen, grudgingly impressed
    { t: 13.55, z: 1.86, x: 466, y: 168 },
    { t: 13.6, z: 1.75, x: 320, y: 196, cut: true }, // uh oh: the machine shudders
    { t: 14.05, z: 1.8, x: 320, y: 194 },
    { t: 14.1, z: 1.5, x: 222, y: 176, cut: true },  // Chaz keeps selling
    { t: 16.55, z: 1.62, x: 236, y: 172 },
    { t: 16.6, z: 1.0, x: 320, y: 180, cut: true },  // ALARM: wide chaos
    { t: 19.9, z: 1.06, x: 320, y: 178 },
    { t: 20.0, z: 1.85, x: 178, y: 160, cut: true }, // Chaz, sock on head, still selling
    { t: 23.5, z: 2.05, x: 174, y: 156 },
    { t: 23.6, z: 1.0, x: 320, y: 180, cut: true },  // wide: one last sock
    { t: DUR, z: 1.0, x: 320, y: 180 },
  ];

  function pick(t, keys) {
    var v = keys[0][1];
    for (var i = 0; i < keys.length; i++) if (t >= keys[i][0]) v = keys[i][1];
    return v;
  }

  /* ---------------- socks ---------------- */

  /** A single sock: cuff up at (0,-16), heel at (0,6), toe pointing +x. */
  function sockPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-6, -16);
    ctx.lineTo(6, -16);
    ctx.lineTo(6, 2);
    ctx.quadraticCurveTo(7, 6, 13, 6);
    ctx.quadraticCurveTo(19, 7, 18, 12);
    ctx.quadraticCurveTo(17, 16.5, 9, 16);
    ctx.lineTo(0, 16);
    ctx.quadraticCurveTo(-6, 15, -6, 9);
    ctx.closePath();
  }

  function drawSock(ctx, x, y, rot, sc, color, stripe, lw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    sockPath(ctx);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = stripe;
    ctx.fillRect(-7, -13, 14, 2.6);
    ctx.fillRect(-7, -9, 14, 2.6);
    ctx.globalAlpha = 0.5;
    ctx.beginPath(); ctx.ellipse(16, 12, 5, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-1, 12, 5, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    sockPath(ctx);
    ctx.lineWidth = (lw || 2.2) / sc * (sc > 3 ? 3 : 1);
    ctx.strokeStyle = K.INK;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  function sockBall(ctx, x, y, color, stripe) {
    K.ellipse(ctx, x, y, 9, 8);
    K.fillInk(ctx, color, 2);
    ctx.strokeStyle = stripe;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 2); ctx.quadraticCurveTo(x, y + 3, x + 6, y - 2);
    ctx.stroke();
  }

  /* ---------------- the set ---------------- */

  function backdrop(ctx, t, alarm) {
    K.vgrad(ctx, 0, 0, 640, 300, ['#3d1480', '#9a1d8f', '#ff3f8e']);
    // studio floor: the desk doesn't reach the frame edges, so the corners below the wall need paint
    K.vgrad(ctx, 0, 296, 640, 64, ['#4a1250', '#22082e']);
    ctx.fillStyle = 'rgba(255,170,220,0.35)';
    ctx.fillRect(0, 296, 640, 2);
    // spinning sunburst
    ctx.save();
    ctx.translate(320, 150);
    ctx.rotate(t * (alarm > 0 ? 0.9 : 0.15));
    ctx.fillStyle = alarm > 0 ? 'rgba(255,90,60,0.2)' : 'rgba(255,214,90,0.16)';
    ctx.beginPath();
    for (var i = 0; i < 14; i++) {
      var a0 = (i / 14) * Math.PI * 2, a1 = a0 + Math.PI / 14;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a0) * 640, Math.sin(a0) * 640);
      ctx.lineTo(Math.cos(a1) * 640, Math.sin(a1) * 640);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
    // twinkles
    for (var j = 0; j < 16; j++) {
      var x = U.rand1(j, 61) * 640, y = 20 + U.rand1(j + 50, 61) * 200;
      var tw = 0.5 + 0.5 * Math.sin(t * (2 + U.rand1(j + 9, 61) * 3) + j);
      sparkle(ctx, x, y, 3 + tw * 4, 0.35 + 0.5 * tw, '#fff4c2');
    }
    neonStar(ctx, 64, 96, 30, t, 0);
    neonStar(ctx, 578, 96, 30, t, 1.7);
  }

  function sparkle(ctx, x, y, r, a, color) {
    if (a <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = color || '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
    ctx.restore();
  }

  function starPath(ctx, x, y, r0, r1, n, rot) {
    ctx.beginPath();
    for (var i = 0; i < n * 2; i++) {
      var a = rot + (i / (n * 2)) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? r0 : r1;
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
  }

  function neonStar(ctx, x, y, r, t, ph) {
    var on = 0.65 + 0.35 * Math.sin(t * 4 + ph);
    starPath(ctx, x, y, r * 0.45, r, 5, Math.sin(t * 0.8 + ph) * 0.15);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(80,255,240,' + 0.25 * on + ')';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,255,250,' + on + ')';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  function sign(ctx, t) {
    var x = 214, y = 20, w = 212, h = 44;
    K.roundRect(ctx, x, y, w, h, 10);
    K.fillInk(ctx, '#2a0b3d', 3);
    var step = Math.floor(t * 9), n = 0;
    for (var bx = x + 9; bx <= x + w - 6; bx += 12.5) {
      [y + 5, y + h - 5].forEach(function (by, row) {
        ctx.fillStyle = (n + step + row) % 3 === 0 ? '#fff6b0' : '#6b2a6e';
        K.ellipse(ctx, bx, by, 2.4, 2.4); ctx.fill();
        n++;
      });
    }
    ctx.font = '900 20px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255,230,60,0.3)';
    ctx.strokeText('TONIGHT ONLY!', x + w / 2, y + h / 2 + 1);
    ctx.fillStyle = Math.floor(t * 2) % 2 ? '#ffe14d' : '#fff7c2';
    ctx.fillText('TONIGHT ONLY!', x + w / 2, y + h / 2 + 1);
  }

  function desk(ctx) {
    // front panel
    K.roundRect(ctx, 30, 264, 580, 110, 14);
    K.fillInk(ctx, '#ff2e88', 3);
    ctx.save();
    K.roundRect(ctx, 30, 264, 580, 110, 14);
    ctx.clip();
    // zig-zag band
    ctx.fillStyle = '#ffe14d';
    ctx.beginPath();
    ctx.moveTo(30, 288);
    for (var x = 30; x <= 610; x += 20) { ctx.lineTo(x + 10, 280); ctx.lineTo(x + 20, 288); }
    ctx.lineTo(610, 300);
    for (var x2 = 610; x2 >= 30; x2 -= 20) { ctx.lineTo(x2 - 10, 308); ctx.lineTo(x2 - 20, 300); }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = K.INK; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#19c3c3';
    ctx.fillRect(30, 316, 580, 8);
    ctx.restore();
    // top surface
    K.roundRect(ctx, 22, 256, 596, 12, 5);
    K.fillInk(ctx, '#f7f4ff', 3);
  }

  function basket(ctx) {
    // a laundry basket of mismatched, lonely socks
    drawSock(ctx, 208, 230, -0.5, 1.1, '#4cc9f0', '#ffffff');
    drawSock(ctx, 232, 226, 0.4, 1.0, '#ff9f1c', '#1b1420');
    drawSock(ctx, 222, 234, 0.1, 1.05, '#b388ff', '#ffd23f');
    ctx.beginPath();
    ctx.moveTo(192, 234); ctx.lineTo(252, 234); ctx.lineTo(246, 260); ctx.lineTo(198, 260); ctx.closePath();
    K.fillInk(ctx, '#fff1d6', 2.5);
    ctx.strokeStyle = 'rgba(160,110,60,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (var i = 0; i < 5; i++) { ctx.moveTo(201 + i * 10, 237); ctx.lineTo(202 + i * 9.5, 257); }
    ctx.moveTo(195, 246); ctx.lineTo(249, 246);
    ctx.stroke();
  }

  /* ---------------- the machine ---------------- */

  function machineShake(t) {
    var amp = t < T_ON ? 0 : t < T_RATTLE ? 0.6 : t < T_ALARM ? U.lerp(1, 4, U.clamp((t - T_RATTLE) / 3)) : 5.5;
    if (t > T_SPLAT + 0.5) amp = 2;
    return {
      x: (U.noise1(t * 38, 71) - 0.5) * 2 * amp,
      y: (U.noise1(t * 41, 72) - 0.5) * amp,
      r: (U.noise1(t * 29, 73) - 0.5) * 0.02 * amp,
    };
  }

  function drumAngle(t) {
    if (t < T_ON) return 0;
    var a = Math.min(t, T_RATTLE) - T_ON;
    var ang = a * 5;
    if (t > T_RATTLE) ang += (Math.min(t, T_ALARM) - T_RATTLE) * 12;
    if (t > T_ALARM) ang += (t - T_ALARM) * 26;
    return ang;
  }

  function machine(ctx, t) {
    var sh = machineShake(t);
    var on = t >= T_ON;
    var alarm = t >= T_ALARM;
    var x = MX + sh.x, y = MY + sh.y;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sh.r);
    // feet
    K.roundRect(ctx, -50, -6, 20, 8, 3); K.fillInk(ctx, '#3a3346', 2);
    K.roundRect(ctx, 30, -6, 20, 8, 3); K.fillInk(ctx, '#3a3346', 2);
    // chute (right side)
    ctx.beginPath();
    ctx.moveTo(52, -44); ctx.lineTo(84, -26); ctx.lineTo(80, -14); ctx.lineTo(52, -26); ctx.closePath();
    K.fillInk(ctx, '#c9ced8', 2.5);
    // hopper funnel
    ctx.beginPath();
    ctx.moveTo(-26, -94); ctx.lineTo(26, -94); ctx.lineTo(44, -124); ctx.lineTo(-44, -124); ctx.closePath();
    K.fillInk(ctx, '#c9ced8', 2.5);
    K.ellipse(ctx, 0, -124, 44, 7);
    K.fillInk(ctx, '#3a3346', 2.5);
    // antenna
    ctx.strokeStyle = K.INK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-48, -92); ctx.lineTo(-58, -120); ctx.stroke();
    var bulb = on ? (Math.floor(t * (alarm ? 10 : 3)) % 2 ? '#ff4d6d' : '#ffe14d') : '#7a6a80';
    K.ellipse(ctx, -58, -122, 5, 5); K.fillInk(ctx, bulb, 2);
    // body
    K.roundRect(ctx, -58, -96, 116, 92, 16);
    K.fillInk(ctx, '#79d9e0', 3);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    K.roundRect(ctx, -50, -88, 8, 60, 4); ctx.fill();
    // red trim + nameplate
    ctx.save();
    K.roundRect(ctx, -58, -96, 116, 92, 16);
    ctx.clip();
    ctx.fillStyle = '#e63946';
    ctx.fillRect(-60, -24, 120, 22);
    ctx.restore();
    K.roundRect(ctx, -58, -96, 116, 92, 16);
    ctx.lineWidth = 3; ctx.strokeStyle = K.INK; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 10px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('SOCK-O-MATIC 3000', 0, -13);
    // porthole with tumbling socks
    var px = 6, py = -50, pr = 27;
    K.ellipse(ctx, px, py, pr + 5, pr + 5);
    K.fillInk(ctx, '#d7dbe2', 3);
    ctx.save();
    K.ellipse(ctx, px, py, pr, pr);
    ctx.fillStyle = on ? (alarm ? '#4a1030' : '#173a6a') : '#1b2a4a';
    ctx.fill();
    ctx.clip();
    if (on) {
      var ang = drumAngle(t);
      for (var i = 0; i < 3; i++) {
        var a = ang + (i * Math.PI * 2) / 3;
        drawSock(ctx, px + Math.cos(a) * 12, py + Math.sin(a) * 12, a * 1.5, 0.8, SOCK_COLORS[i * 2], STRIPES[i]);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.arc(px, py, pr - 4, Math.PI * 1.05, Math.PI * 1.55); ctx.lineTo(px, py); ctx.closePath(); ctx.fill();
    ctx.restore();
    K.ellipse(ctx, px, py, pr, pr);
    ctx.lineWidth = 2.5; ctx.strokeStyle = K.INK; ctx.stroke();
    // gauge
    var gx = -38, gy = -76;
    K.ellipse(ctx, gx, gy, 12, 12); K.fillInk(ctx, '#ffffff', 2.2);
    ctx.lineWidth = 3;
    [['#3ddc97', -2.4, -1.0], ['#ffd23f', -1.0, 0.4], ['#ff2e63', 0.4, 1.8]].forEach(function (seg) {
      ctx.strokeStyle = seg[0];
      ctx.beginPath(); ctx.arc(gx, gy, 8.5, seg[1] - Math.PI / 2, seg[2] - Math.PI / 2); ctx.stroke();
    });
    var needle = !on ? -2.3 : t < T_RATTLE ? -1.5 + Math.sin(t * 3) * 0.1 : t < T_ALARM ? U.lerp(-0.8, 1.2, U.clamp((t - T_RATTLE) / 3)) : 1.75 + (U.noise1(t * 20, 5) - 0.5) * 0.5;
    ctx.strokeStyle = K.INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.sin(needle) * 9, gy - Math.cos(needle) * 9); ctx.stroke();
    // big red button
    K.ellipse(ctx, 44, -78, 8, 8); K.fillInk(ctx, on ? '#ff2e63' : '#b02040', 2.2);
    // beacon on top of the hopper rim
    var beep = t > T_BEEP && t < T_ALARM && Math.floor((t - T_BEEP) * 7) % 2 === 0;
    var bOn = alarm || beep;
    K.roundRect(ctx, 34, -108, 18, 6, 2); K.fillInk(ctx, '#3a3346', 2);
    ctx.beginPath(); ctx.arc(43, -108, 9, Math.PI, 0); ctx.closePath();
    K.fillInk(ctx, bOn ? '#ff3b3b' : '#8a2a3a', 2.2);
    if (bOn) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      K.ellipse(ctx, 40, -112, 2.5, 3); ctx.fill();
    }
    // happy indicator lights along the top edge
    for (var l = 0; l < 4; l++) {
      var lit = on && (alarm ? Math.floor(t * 12 + l) % 2 === 0 : Math.floor(t * 4 + l) % 4 !== 0);
      K.ellipse(ctx, -18 + l * 12, -88, 3.2, 3.2);
      K.fillInk(ctx, lit ? (alarm ? '#ff3b3b' : '#a7ff83') : '#3d5c60', 1.5);
    }
    ctx.restore();
    return { x: x, y: y, hopper: { x: x, y: y - 124 }, beacon: { x: x + 43, y: y - 110 }, chute: { x: x + 84, y: y - 20 } };
  }

  function beaconBeams(ctx, t, m) {
    if (t < T_ALARM) return;
    ctx.save();
    ctx.translate(m.beacon.x, m.beacon.y);
    ctx.fillStyle = 'rgba(255,40,40,0.22)';
    for (var i = 0; i < 2; i++) {
      var a = t * 7 + i * Math.PI;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a - 0.2) * 520, Math.sin(a - 0.2) * 300);
      ctx.lineTo(Math.cos(a + 0.2) * 520, Math.sin(a + 0.2) * 300);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /* socks sucked out of the basket, into the hopper */
  function suckedSocks(ctx, t, m) {
    [[T_ON + 0.08, 208, 230, '#4cc9f0', '#ffffff'], [T_ON + 0.3, 232, 226, '#ff9f1c', '#1b1420']].forEach(function (s, i) {
      var k = U.invLerp(s[0], s[0] + 0.42, t);
      if (k <= 0 || k >= 1) return;
      var e = U.easeIn(k);
      var x = U.lerp(s[1], m.hopper.x, e), y = U.lerp(s[2], m.hopper.y + 6, e) - Math.sin(Math.PI * k) * 50;
      drawSock(ctx, x, y, k * 9 + i, U.lerp(1.1, 0.5, e), s[3], s[4]);
    });
  }

  var PAIRS = [[T_PAIR, 414, 250, '#4cc9f0'], [12.25, 430, 252, '#ff9f1c'], [13.05, 422, 238, '#b388ff']];

  function sockPile(ctx, t, m) {
    PAIRS.forEach(function (p, i) {
      if (t < p[0]) return;
      var k = U.clamp((t - p[0]) / 0.35);
      var x = U.lerp(m.chute.x, p[1], k), y = U.lerp(m.chute.y, p[2], k) - Math.sin(Math.PI * k) * 34;
      sockBall(ctx, x, y, p[3], STRIPES[i + 1]);
    });
  }

  /** Socks fired out of the hopper. layer 'back' flies behind the hosts (so their faces stay
   *  readable); every third sock is in 'front', but only during the wide chaos shot. */
  function flyingSocks(ctx, t, m, layer) {
    if (t < T_WHOOSH - 0.05) return;
    if (layer === 'front' && t > 19.95) return;
    for (var i = 0; i < 22; i++) {
      var t0 = T_WHOOSH + i * 0.3 + (U.rand1(i, 3) - 0.5) * 0.12;
      if (t0 > T_FLY - 0.3) break;
      if ((i % 3 === 0) !== (layer === 'front')) continue;
      var dt = t - t0;
      if (dt < 0 || dt > 1.8) continue;
      var dir = (i % 2 ? 1 : -1) * (U.rand1(i, 8) < 0.2 ? -1 : 1);
      if (i === 0 || layer === 'front') dir = -1; // front socks fly over (silent, panicking) Chaz, never across Doreen's line
      var vx = dir * (120 + U.rand1(i, 5) * 240), vy = -(220 + U.rand1(i, 6) * 190);
      var x = m.hopper.x + vx * dt, y = m.hopper.y + vy * dt + 340 * dt * dt;
      drawSock(ctx, x, y, dt * (7 + U.rand1(i, 7) * 6) * dir, 1.1 + U.rand1(i, 9) * 0.5,
        SOCK_COLORS[i % SOCK_COLORS.length], STRIPES[(i + 2) % STRIPES.length]);
    }
  }

  /** The scripted sock that lands on Chaz's head and stays there. */
  function headSock(ctx, t, head, m) {
    var t0 = T_HEAD - 0.45;
    if (t < t0) return;
    var tx = head.x - 2, ty = head.y - 40;
    if (t < T_HEAD) {
      var k = (t - t0) / 0.45;
      drawSock(ctx, U.lerp(m.hopper.x, tx, k), U.lerp(m.hopper.y, ty, k) - Math.sin(Math.PI * k) * 70, k * 7.85, 1.8, '#ffffff', '#ff2e63');
      return;
    }
    var d = t - T_HEAD;
    var wob = Math.sin(d * 14) * Math.exp(-d * 4) * 0.35 + Math.sin(t * 2.3) * 0.04;
    drawSock(ctx, tx, ty + Math.exp(-d * 6) * -6, Math.PI / 2 + wob, 1.8, '#ffffff', '#ff2e63');
  }

  function sparks(ctx, t, m) {
    var big = U.pulse(t, T_ZAP - 0.02, T_ZAP + 0.35);
    var small = t > T_ALARM && (Math.floor(t * 4) % 3 === 0) && ((t * 4) % 1 < 0.35) ? 0.6 : 0;
    var k = Math.max(big, small);
    if (k <= 0) return;
    var seed = Math.floor(t * 20);
    ctx.save();
    ctx.lineJoin = 'round';
    for (var i = 0; i < (big > 0 ? 6 : 2); i++) {
      var a = U.rand1(i, seed) * Math.PI * 2;
      var len = (big > 0 ? 70 : 34) * (0.6 + 0.4 * U.rand1(i + 9, seed));
      var x = m.x + Math.cos(a) * 50, y = m.y - 50 + Math.sin(a) * 40;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (var s = 1; s <= 4; s++) {
        var r = (s / 4) * len;
        ctx.lineTo(x + Math.cos(a) * r + (U.rand1(i * 7 + s, seed) - 0.5) * 16, y + Math.sin(a) * r + (U.rand1(i * 7 + s + 3, seed) - 0.5) * 16);
      }
      ctx.strokeStyle = K.INK; ctx.lineWidth = 6; ctx.globalAlpha = k; ctx.stroke();
      ctx.strokeStyle = '#fff36b'; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.restore();
  }

  function beeps(ctx, t, m) {
    if (t < T_BEEP || t > T_ALARM) return;
    var i = Math.floor((t - T_BEEP) / 0.29), ph = ((t - T_BEEP) / 0.29) % 1;
    var x = m.x + (i % 2 ? 46 : -42) + (U.rand1(i, 4) - 0.5) * 20, y = m.y - 140 - ph * 10;
    ctx.save();
    ctx.globalAlpha = 1 - ph * 0.6;
    K.roundRect(ctx, x - 20, y - 9, 40, 17, 6);
    K.fillInk(ctx, '#ffffff', 2);
    ctx.fillStyle = '#ff2e63';
    ctx.font = '900 10px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('BEEP', x, y);
    ctx.restore();
  }

  /* ---------------- broadcast graphics (screen space) ---------------- */

  function priceBadge(ctx, t) {
    if (t < T_ON + 0.1) return;
    var big = U.ramp(t, 20.0, 20.4) * (1 - U.ramp(t, 23.4, 23.7));
    var sc = U.easeOutBack(U.clamp((t - T_ON - 0.1) / 0.35)) * (1 + 0.05 * Math.sin(t * 7) + 0.22 * big);
    ctx.save();
    ctx.translate(578 - 6 * big, 262 - 8 * big);
    ctx.rotate(-0.16 + 0.07 * Math.sin(t * 3.1) + (big > 0 ? Math.sin(t * 20) * 0.03 : 0));
    ctx.scale(sc, sc);
    starPath(ctx, 0, 0, 40, 52, 16, t * 0.4);
    K.fillInk(ctx, '#ffe14d', 3);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = '900 12px ui-rounded, system-ui, sans-serif';
    ctx.fillStyle = '#c2105a';
    ctx.fillText('ONLY', 0, -17);
    ctx.font = '900 23px ui-rounded, system-ui, sans-serif';
    ctx.lineWidth = 5; ctx.strokeStyle = '#ffffff';
    ctx.strokeText('$19.99', 0, 3);
    ctx.fillStyle = '#e0115f';
    ctx.fillText('$19.99', 0, 3);
    ctx.font = '800 8px ui-rounded, system-ui, sans-serif';
    ctx.fillStyle = '#5a1040';
    ctx.fillText('+ S&H*', 0, 21);
    ctx.restore();
  }

  function ticker(ctx, t) {
    var y = 332, h = 28;
    ctx.fillStyle = K.INK;
    ctx.fillRect(0, y - 3, 640, h + 3);
    ctx.fillStyle = '#ffe14d';
    ctx.fillRect(0, y, 640, h);
    var msg = '\u2605 SOCK-O-MATIC 3000   \u2605 ONLY $19.99   \u2605 CALL 1-555-SOCK-NOW   \u2605 OPERATORS ARE STANDING BY   ';
    ctx.font = '900 15px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    var w = Math.max(200, ctx.measureText(msg).width);
    var off = (t * 95) % w;
    ctx.save();
    ctx.beginPath(); ctx.rect(108, y, 532, h); ctx.clip();
    ctx.fillStyle = '#7a0b4a';
    for (var x = 108 - off; x < 640; x += w) ctx.fillText(msg, x, y + h / 2 + 1);
    ctx.restore();
    var blink = Math.floor(t * 3) % 2;
    ctx.fillStyle = blink ? '#ff2e63' : '#c80f4e';
    ctx.beginPath();
    ctx.moveTo(0, y - 8); ctx.lineTo(112, y - 8); ctx.lineTo(102, y + h); ctx.lineTo(0, y + h); ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = K.INK; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 16px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CALL NOW!', 52, y + h / 2 - 3);
  }

  function finePrint(ctx, t) {
    var a = U.ramp(t, 20.1, 20.4) * (1 - U.ramp(t, 23.6, 23.9));
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(20,6,30,0.65)';
    ctx.fillRect(0, 313, 640, 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 9px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('*Socks may reach escape velocity. Not a toy. Not a weapon. Probably. Do not taunt the machine.', 320, 321.5);
    ctx.restore();
  }

  /** The very last sock, flying at the lens and sticking to it. */
  function lensSock(ctx, t) {
    if (t < T_FLY) return;
    if (t < T_SPLAT) {
      var k = (t - T_FLY) / (T_SPLAT - T_FLY);
      var e = k * k * k;
      drawSock(ctx, U.lerp(320, 300, k), U.lerp(110, 190, k), -0.3 + k * 4.2, U.lerp(1.4, 22, e), '#ffffff', '#ff2e63', 2.2);
      return;
    }
    var d = t - T_SPLAT;
    var squash = 1 + 0.12 * Math.exp(-d * 9) * Math.cos(d * 30);
    var slide = U.easeInOut(U.clamp((d - 0.6) / 1.5));
    ctx.save();
    ctx.translate(U.lerp(250, 570, slide), U.lerp(170, 310, slide) + Math.sin(d * 3) * 3 * (1 - slide));
    ctx.rotate(U.lerp(-0.2, 0.32, slide));
    ctx.scale(squash, 1 / squash);
    drawSock(ctx, 0, 0, 0, 24, '#ffffff', '#ff2e63', 2.2);
    // knit ribbing
    ctx.strokeStyle = 'rgba(120,110,150,0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (var x = -130; x <= 130; x += 14) { ctx.moveTo(x, -170); ctx.lineTo(x, 60); }
    ctx.stroke();
    ctx.restore();
  }

  function rightBack(ctx, t) {
    var k = U.easeOutBack(U.clamp((t - 25.0) / 0.4));
    if (k <= 0) return;
    var x = -260 + k * 280;
    ctx.save();
    ctx.translate(x, 280);
    ctx.rotate(-0.03);
    K.roundRect(ctx, 0, 0, 250, 36, 8);
    K.fillInk(ctx, '#19c3c3', 3);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 17px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText("WE'LL BE RIGHT BACK!", 125, 19);
    ctx.restore();
  }

  /* ---------------- the scene ---------------- */

  DB.registerScene({
    id: 'sockomatic',
    title: 'The Sock-O-Matic 3000',
    genre: 'Infomercial',
    blurb: 'It pairs your socks! It folds your socks! It... why is it beeping?',
    difficulty: 3,
    duration: DUR,
    order: 7,
    music: 'cooking',
    palette: ['#9a1d8f', '#ffe14d', '#79d9e0'],
    cast: {
      chaz: { name: 'Chaz', color: '#ff7ac8', voice: { pitch: 168, rate: 9.2, timbre: 'bright' } },
      doreen: { name: 'Doreen', color: '#6ff0c4', voice: { pitch: 206, rate: 7.2, timbre: 'breathy' } },
    },
    lines: [
      { who: 'chaz', text: 'Folks! Are you TIRED of LONELY socks?!', start: 2.4, end: 4.4 },
      { who: 'doreen', text: "Not really, Chaz. They're just socks.", start: 5.2, end: 6.7 },
      { who: 'chaz', text: 'Behold! The SOCK-O-MATIC 3000!', start: 7.5, end: 9.7 },
      { who: 'doreen', text: "Huh. That's... actually kinda neat.", start: 11.4, end: 13.55 },
      { who: 'chaz', text: 'It pairs! It folds! It... why is it BEEPING?', start: 14.2, end: 16.55 },
      { who: 'doreen', text: "Get DOWN! It's launching the TUBE SOCKS!", start: 17.3, end: 19.0 },
      { who: 'chaz', text: '$19.99 plus shipping, handling, emotional damages!', start: 20.2, end: 23.4 },
    ],
    sfx: [
      { t: T_ON, type: 'ding' },
      { t: T_PAIR, type: 'pop' },
      // the BEEP bubbles (one every 0.29 s from T_BEEP) get a blip each
      { t: T_BEEP, type: 'pop' },
      { t: T_BEEP + 0.29, type: 'pop' },
      { t: T_BEEP + 0.58, type: 'pop' },
      { t: T_BEEP + 0.87, type: 'pop' },
      { t: T_ALARM, type: 'alarm' },
      { t: T_WHOOSH, type: 'whoosh' },
      { t: T_ZAP, type: 'zap' },
      { t: T_FLY, type: 'whoosh' },
      { t: T_SPLAT, type: 'thud' },
    ],
    draw: function (ctx, t, s) {
      t = U.clamp(t, 0, DUR);
      var mouth = (s && s.mouth) || {};
      var alarm = t >= T_ALARM ? 1 : 0;
      var sh1 = K.shake(t, T_ALARM, 0.5, 5), sh2 = K.shake(t, T_ZAP, 0.4, 8), sh3 = K.shake(t, T_SPLAT, 0.35, 7);

      ctx.save();
      K.applyCamera(ctx, K.cameraAt(SHOTS, t), { x: sh1.x + sh2.x + sh3.x, y: sh1.y + sh2.y + sh3.y });

      backdrop(ctx, t, alarm);
      sign(ctx, t);
      if (alarm) {
        var pulse = 0.5 + 0.5 * Math.sin(t * 14);
        ctx.fillStyle = 'rgba(255,0,40,' + 0.16 * pulse + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
      var msh = machineShake(t);
      flyingSocks(ctx, t, { hopper: { x: MX + msh.x, y: MY + msh.y - 124 } }, 'back');

      // Chaz, the host (left, facing the machine)
      var chazMood = pick(t, [[0, 'happy'], [15.55, 'neutral'], [16.1, 'shock'], [19.95, 'happy']]);
      var chazPose = pick(t, [[0, 'wave'], [3.3, 'point'], [4.6, 'hips'], [7.4, 'point'], [9.9, 'hips'],
        [14.2, 'point'], [15.05, 'wave'], [15.7, 'idle'], [T_ALARM, 'up'], [19.95, 'point'], [23.5, 'wave']]);
      var chazEyes = pick(t, [[0, 'normal'], [15.6, 'wide'], [19.95, 'wide']]);
      var chazLean = t > 2.4 && t < 4.5 ? 0.06 : t > T_ALARM && t < 19.9 ? -0.09 : 0;
      var chaz = K.character(ctx, {
        x: HOST_X, y: STAND_Y + K.bob(t * 1.6, 1, 1.4), scale: 1.22, facing: 1, t: t, seed: 41,
        skin: '#f3a76d', body: '#ffd23f', legs: '#2d2a3a', head: 'square',
        hair: { style: 'slick', color: '#fbe28a' }, mood: chazMood, mouth: mouth.chaz || 0,
        pose: chazPose, eyes: chazEyes, lean: chazLean, acc: ['tie'], accColor: '#ff2e88',
        tilt: t > 19.95 && t < 23.5 ? -0.04 : 0, blink: t > 19.95 && t < 23.6 ? 0 : undefined,
      });

      // Doreen, the co-host (right, facing Chaz); ducks behind the desk when socks fly
      var duck = U.ramp(t, 17.15, 17.5) * 44;
      var doMood = pick(t, [[0, 'smug'], [5.0, 'neutral'], [12.4, 'happy'], [15.8, 'neutral'], [T_ALARM, 'shock'], [19.3, 'angry']]);
      var doPose = pick(t, [[0, 'hips'], [11.4, 'clutch'], [T_ALARM, 'up'], [19.3, 'idle']]);
      var doEyes = pick(t, [[0, 'sleepy'], [11.4, 'normal'], [T_ALARM, 'wide'], [19.3, 'narrow']]);
      K.character(ctx, {
        x: CO_X, y: STAND_Y + duck + K.bob(t, 4, 0.6), scale: 1.16, facing: -1, t: t, seed: 52,
        skin: '#9a6440', body: '#19c3c3', legs: '#2d2a3a', head: 'oval',
        hair: { style: 'bun', color: '#2b1d14' }, mood: doMood, mouth: mouth.doreen || 0,
        pose: doPose, eyes: doEyes, acc: ['earrings', 'glasses', 'pearls'],
        lean: t > 11.4 && t < 13.7 ? 0.08 : 0, look: t > 19.3 ? 0.7 : 0,
      });

      desk(ctx);
      basket(ctx);
      var m = machine(ctx, t);
      beaconBeams(ctx, t, m);
      sockPile(ctx, t, m);
      suckedSocks(ctx, t, m);
      flyingSocks(ctx, t, m, 'front');
      headSock(ctx, t, chaz.head, m);
      sparks(ctx, t, m);
      beeps(ctx, t, m);
      // Chaz's showroom smile gleam
      if (t > 0.5 && t < 1.3) sparkle(ctx, chaz.head.x + 14, chaz.head.y + 14, 9 * Math.sin(Math.PI * (t - 0.5) / 0.8), 1, '#ffffff');
      if (t > 25.55 && t < 26.35) sparkle(ctx, chaz.head.x + 14, chaz.head.y + 14, 10 * Math.sin(Math.PI * (t - 25.55) / 0.8), 1, '#ffffff');
      K.burst(ctx, m.x, m.y - 50, 70, U.pulse(t, T_ON - 0.05, T_ON + 0.6), '#fff6b0');
      ctx.restore();

      // sound words (screen space, readable at any zoom)
      K.sfxWord(ctx, t, T_ON, 0.8, 'DING!', 320, 64, '#a7ff83', -0.12);
      K.sfxWord(ctx, t, T_PAIR, 0.8, 'POP!', 470, 205, '#ffffff', 0.12);
      K.sfxWord(ctx, t, T_ALARM, 0.9, 'WEE-OO!', 516, 40, '#ff6b6b', 0.1); // clear of the TONIGHT ONLY! sign
      K.sfxWord(ctx, t, T_WHOOSH, 0.8, 'WHOOSH!', 170, 90, '#4cc9f0', -0.15);
      K.sfxWord(ctx, t, T_ZAP, 0.8, 'ZZZAP!', 330, 120, '#fff36b', -0.08);

      lensSock(ctx, t);
      K.sfxWord(ctx, t, T_SPLAT, 0.9, 'THWAP!', 330, 120, '#ff2e63', -0.1);
      var zf = U.pulse(t, T_ZAP - 0.02, T_ZAP + 0.25);
      if (zf > 0) {
        ctx.fillStyle = 'rgba(255,255,230,' + zf * 0.5 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
      priceBadge(ctx, t);
      finePrint(ctx, t);
      rightBack(ctx, t);
      ticker(ctx, t);
      if (t > 26.0) {
        ctx.fillStyle = 'rgba(0,0,0,' + U.ramp(t, 26.0, DUR) * 0.9 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
    },
  });
})();
