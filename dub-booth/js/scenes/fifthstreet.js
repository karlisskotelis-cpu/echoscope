/* DUB BOOTH scene: Rain on Fifth Street — a noir. The informant's big tip: a missing rubber duck.
 * The detective takes it deadly seriously. Pure function of t (see SPEC "Scene API"). */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;

  var DUR = 29.5;
  var GROUND = 296;          // base of the back wall; wet asphalt below
  var T_THUNDER = 12.1;      // lightning + thunder between lines 3 and 4
  var T_TURN = 22.15;        // Slate turns to walk off into the rain...
  var T_DOOR = 22.7;         // ...the laundry door bangs open
  var T_SUDS = 22.95;        // a wave of suds spills out
  var T_LAND = 23.9;         // and delivers the duck to Slate's shoes
  var T_PICK = 24.35;        // Slate scoops it up
  var T_END = 26.9;          // last line done: final beat
  var DET_X = 458;
  var TW_HIDE_X = 186, TW_X = 240;
  var DOOR_X = 324, DOOR_W = 58, DOOR_Y = 206;
  var SIGN_X = 353, SIGN_Y = 136;

  var SKIN_DET = '#d7b598', SKIN_TW = '#e3c2a6';
  var COAT = '#857b68', JACKET = '#55655e';

  // Camera keyframes {t, z, x, y, cut}
  var SHOTS = [
    { t: 0.0, z: 1.0, x: 320, y: 180, cut: true },
    { t: 1.4, z: 1.0, x: 320, y: 180 },
    { t: 2.5, z: 1.6, x: 212, y: 205 },             // creep in on the trash cans
    { t: 5.2, z: 1.72, x: 206, y: 201 },
    { t: 5.75, z: 1.85, x: 458, y: 186, cut: true },  // Slate under the lit blinds
    { t: 8.5, z: 1.92, x: 460, y: 178 },
    { t: 8.95, z: 1.3, x: 330, y: 196, cut: true },  // two-shot: the photo
    { t: 9.9, z: 1.3, x: 330, y: 196 },
    { t: 11.5, z: 2.25, x: 262, y: 198 },            // push into the photo
    { t: 12.08, z: 1.0, x: 320, y: 180, cut: true }, // KRA-KOOM, wide
    { t: 12.6, z: 1.0, x: 320, y: 180 },
    { t: 12.62, z: 2.35, x: 450, y: 160, cut: true },// Slate, extreme close-up
    { t: 15.6, z: 2.65, x: 448, y: 156 },
    { t: 15.8, z: 1.8, x: 236, y: 198, cut: true },  // Twitch, frantic
    { t: 18.8, z: 1.95, x: 238, y: 194 },
    { t: 19.05, z: 1.78, x: 462, y: 190, cut: true },// Slate makes a vow
    { t: 21.95, z: 2.0, x: 456, y: 168 },
    { t: 22.05, z: 1.0, x: 320, y: 180, cut: true }, // wide: he walks off... BANG
    { t: 23.95, z: 1.0, x: 320, y: 180 },
    { t: 24.9, z: 1.45, x: 392, y: 200 },            // ease in: Slate, the duck, and Twitch
    { t: 27.0, z: 1.55, x: 396, y: 196 },
    { t: 29.5, z: 1.12, x: 330, y: 186 },            // pull back into the rain
  ];

  /* ---------------- timing helpers ---------------- */

  function flashAt(t) {
    var d = t - T_THUNDER;
    if (d < 0 || d > 1.0) return 0;
    var a = d < 0.07 ? 1 : d < 0.15 ? 0.25 : d < 0.26 ? 0.85 : 0.85 * (1 - (d - 0.26) / 0.74);
    return U.clamp(a);
  }

  /** Brightness 0..1 of each neon letter (S U D S). The U is faulty. */
  function neonLevel(t, i) {
    var cell = Math.floor(t * 16), lv = 1;
    if (i === 1) {
      if (t < T_END + 0.4 && U.noise1(t * 0.9, 41) > 0.52 && U.rand1(cell, 43) < 0.7) lv = 0.1;
    } else if (U.rand1(cell, 47 + i) < 0.025) lv = 0.45;
    if (t > T_THUNDER && t < T_THUNDER + 0.55) lv *= U.rand1(cell, 53) < 0.6 ? 0.08 : 0.8;
    if (t > T_DOOR && t < T_DOOR + 0.3) lv *= U.rand1(cell, 59) < 0.5 ? 0.2 : 1;
    return lv;
  }

  function detX(t) { return DET_X + 24 * U.ramp(t, T_TURN + 0.1, T_DOOR); }

  /* ---------------- props ---------------- */

  function duck(ctx, x, y, sc, rot, f) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.scale(sc * (f || 1), sc);
    ctx.beginPath();
    ctx.moveTo(-13, -5);
    ctx.lineTo(-20, -11);
    ctx.quadraticCurveTo(-21, 9, -2, 9);
    ctx.quadraticCurveTo(15, 9, 14, -2);
    ctx.quadraticCurveTo(6, 0, 2, -5);
    ctx.closePath();
    K.fillInk(ctx, '#ffd23f', 2.2);
    K.ellipse(ctx, 6, -11, 8, 7.5);
    K.fillInk(ctx, '#ffd23f', 2.2);
    K.ellipse(ctx, 15, -9, 5.5, 2.8);
    K.fillInk(ctx, '#ff8c1a', 1.8);
    ctx.fillStyle = K.INK;
    K.ellipse(ctx, 8, -13, 1.6, 1.9); ctx.fill();
    ctx.strokeStyle = 'rgba(160,100,0,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(-2, 5, 5, 0); ctx.stroke();
    ctx.restore();
  }

  function photo(ctx, x, y, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    K.roundRect(ctx, -17, -21, 34, 42, 2);
    K.fillInk(ctx, '#efeadc', 2);
    ctx.fillStyle = '#6f8fa3';
    ctx.fillRect(-13, -17, 26, 26);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var i = 1; i < 3; i++) {
      ctx.moveTo(-13 + i * 8.7, -17); ctx.lineTo(-13 + i * 8.7, 9);
      ctx.moveTo(-13, -17 + i * 8.7); ctx.lineTo(13, -17 + i * 8.7);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    K.ellipse(ctx, 0, 6, 12, 3); ctx.fill();
    duck(ctx, 0, 3, 0.62, 0, 1);
    ctx.fillStyle = '#3a3330';
    ctx.font = '700 7px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MR. Q', -2, 15.5);
    ctx.fillStyle = '#d9465e';
    ctx.beginPath(); ctx.arc(11.2, 14.4, 1.7, Math.PI, 0); ctx.arc(14.6, 14.4, 1.7, Math.PI, 0); ctx.lineTo(12.9, 18.4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function can(ctx, x, w, h, lidRot, lidLift) {
    var y = GROUND - h;
    ctx.beginPath();
    ctx.moveTo(x + 2, y); ctx.lineTo(x + w - 2, y); ctx.lineTo(x + w - 5, GROUND); ctx.lineTo(x + 5, GROUND);
    ctx.closePath();
    K.fillInk(ctx, '#3d4656', 2.5);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var r = 1; r < 3; r++) { ctx.moveTo(x + 4, y + (h * r) / 3); ctx.lineTo(x + w - 4, y + (h * r) / 3); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(170,190,225,0.2)';
    ctx.fillRect(x + 8, y + 4, 4, h - 8);
    ctx.save();
    ctx.translate(x + w / 2, y - 2 - lidLift);
    ctx.rotate(lidRot);
    K.roundRect(ctx, -6, -8, 12, 5, 2);
    K.fillInk(ctx, '#4a5465', 2);
    K.ellipse(ctx, 0, 0, w / 2 + 3, 5);
    K.fillInk(ctx, '#4a5465', 2.5);
    ctx.restore();
  }

  function windowBlinds(ctx, x, y, w, h, lit) {
    ctx.fillStyle = '#0b0f18';
    ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
    if (lit > 0) {
      K.vgrad(ctx, x, y, w, h, ['rgba(170,188,215,' + lit + ')', 'rgba(120,140,175,' + lit + ')']);
      ctx.fillStyle = 'rgba(14,18,28,0.75)';
      for (var by = y + 3; by < y + h; by += 6) ctx.fillRect(x, by, w, 2.2);
    } else {
      ctx.fillStyle = '#121927';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(150,170,205,0.08)';
      ctx.fillRect(x + 4, y + 4, w * 0.3, h - 8);
    }
    ctx.fillStyle = '#232a38';
    ctx.fillRect(x - 6, y + h + 2, w + 12, 5);
  }

  /* ---------------- set ---------------- */

  function sky(ctx, t, fl) {
    K.vgrad(ctx, 0, 0, 640, GROUND, fl > 0.05 ? ['#6f7fa8', '#2c3754'] : ['#070b16', '#121a2b', '#1b2436']);
    // lightning bolt in the gap over the far street
    var d = t - T_THUNDER;
    if (d >= 0 && d < 0.4 && (d < 0.08 || d > 0.15)) {
      var r = U.rng(77), x = 86, y = -4;
      var pts = [[x, y]];
      while (y < 190) { x += (r() - 0.55) * 30; y += 14 + r() * 16; pts.push([x, y]); }
      for (var pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass ? '#ffffff' : 'rgba(160,190,255,0.55)';
        ctx.lineWidth = pass ? 2.5 : 8;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.moveTo(pts[3][0], pts[3][1]);
        ctx.lineTo(pts[3][0] + 26, pts[3][1] + 22);
        ctx.lineTo(pts[3][0] + 22, pts[3][1] + 44);
        ctx.stroke();
      }
    }
    // the far street beyond the alley
    ctx.fillStyle = fl > 0.05 ? '#3a4560' : '#101725';
    ctx.fillRect(0, 128, 34, 170);
    ctx.fillRect(30, 104, 44, 194);
    ctx.fillRect(70, 150, 52, 148);
    ctx.fillStyle = 'rgba(170,195,230,0.55)';
    var wr = U.rng(12);
    for (var k = 0; k < 16; k++) {
      var wx = 4 + Math.floor(wr() * 11) * 10, wy = 116 + Math.floor(wr() * 12) * 12;
      if ((wx < 34 && wy > 132) || (wx >= 30 && wx < 70 && wy > 108) || (wx >= 70 && wy > 154)) ctx.fillRect(wx, wy, 4, 5);
    }
    // distant street lamp (cool)
    var g = ctx.createRadialGradient(60, 196, 2, 60, 196, 60);
    g.addColorStop(0, 'rgba(190,215,255,0.55)');
    g.addColorStop(1, 'rgba(190,215,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 136, 120, 120);
    ctx.fillStyle = '#0a0e17';
    ctx.fillRect(58, 198, 3, 100);
    ctx.fillStyle = '#dfe9ff';
    K.ellipse(ctx, 60, 197, 6, 3.5); ctx.fill();
    ctx.fillStyle = '#0d121d';
    ctx.fillRect(0, 250, 120, 48);
  }

  function wall(ctx, t) {
    K.vgrad(ctx, 118, 34, 522, GROUND - 34, ['#1a2130', '#263044', '#2a3448']);
    // bricks (one path)
    ctx.strokeStyle = 'rgba(8,12,20,0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (var row = 0, y = 42; y < GROUND; y += 13, row++) {
      ctx.moveTo(118, y); ctx.lineTo(640, y);
      for (var x = 118 + (row % 2 ? 0 : 14); x < 640; x += 28) { ctx.moveTo(x, y); ctx.lineTo(x, Math.min(GROUND, y + 13)); }
    }
    ctx.stroke();
    // grime streaks
    var gr = ctx.createLinearGradient(0, 40, 0, 220);
    gr.addColorStop(0, 'rgba(5,8,14,0.45)');
    gr.addColorStop(1, 'rgba(5,8,14,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(140, 40, 18, 180); ctx.fillRect(268, 40, 10, 150); ctx.fillRect(404, 40, 14, 120);
    // cornice
    ctx.fillStyle = '#0e131c';
    ctx.fillRect(110, 26, 530, 12);
    ctx.fillStyle = 'rgba(160,180,215,0.25)';
    ctx.fillRect(110, 26, 530, 2);
    // building corner + drainpipe
    ctx.fillStyle = '#121824';
    ctx.fillRect(112, 26, 10, GROUND - 26);
    ctx.fillStyle = '#2f3746';
    ctx.fillRect(126, 38, 7, GROUND - 52);
    ctx.fillRect(126, GROUND - 16, 16, 7);
    // water gushing from the pipe
    ctx.strokeStyle = 'rgba(180,205,240,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var i = 0; i < 4; i++) {
      var ph = ((t * 2.4 + i * 0.25) % 1);
      ctx.moveTo(143 + ph * 6, GROUND - 12 + ph * 16);
      ctx.lineTo(145 + ph * 6, GROUND - 8 + ph * 16);
    }
    ctx.stroke();
    // windows
    windowBlinds(ctx, 152, 62, 42, 58, 0);
    windowBlinds(ctx, 214, 62, 42, 58, 0.55);
    windowBlinds(ctx, 424, 72, 56, 74, 0.9);  // frames Slate's hat
    windowBlinds(ctx, 532, 66, 40, 56, 0);
    windowBlinds(ctx, 588, 66, 40, 56, 0.45);
    windowBlinds(ctx, 544, 196, 40, 52, 0);
  }

  function fireEscape(ctx, t, fl) {
    var x0 = 500, x1 = 640, py = 166, uy = 58;
    var metal = fl > 0.05 ? '#262d3d' : '#090c13';
    ctx.strokeStyle = metal;
    ctx.lineCap = 'butt';
    // stairs between the two landings
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(514, py); ctx.lineTo(600, uy);
    ctx.moveTo(530, py); ctx.lineTo(616, uy);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var s = 1; s < 9; s++) {
      var k = s / 9;
      ctx.moveTo(U.lerp(514, 600, k), U.lerp(py, uy, k)); ctx.lineTo(U.lerp(530, 616, k), U.lerp(py, uy, k));
    }
    // railings
    [[py, 34], [uy, 30]].forEach(function (p) {
      ctx.moveTo(x0, p[0] - p[1]); ctx.lineTo(x1, p[0] - p[1]);
      ctx.moveTo(x0, p[0] - p[1] / 2); ctx.lineTo(x1, p[0] - p[1] / 2);
      for (var x = x0; x <= x1; x += 12) { ctx.moveTo(x, p[0] - p[1]); ctx.lineTo(x, p[0]); }
    });
    // ladder
    ctx.moveTo(598, py); ctx.lineTo(598, 238);
    ctx.moveTo(616, py); ctx.lineTo(616, 238);
    for (var ly = py + 10; ly < 238; ly += 11) { ctx.moveTo(598, ly); ctx.lineTo(616, ly); }
    // braces
    ctx.moveTo(x0 + 4, py + 6); ctx.lineTo(x0 + 34, py + 40);
    ctx.stroke();
    ctx.fillStyle = metal;
    ctx.fillRect(x0 - 4, py, x1 - x0 + 4, 7);
    ctx.fillRect(x0 - 4, uy, x1 - x0 + 4, 7);
    ctx.fillStyle = 'rgba(160,185,225,0.35)';
    ctx.fillRect(x0 - 4, py, x1 - x0 + 4, 1.5);
    ctx.fillRect(x0 - 4, uy, x1 - x0 + 4, 1.5);
    // drips off the landing
    ctx.strokeStyle = 'rgba(180,205,240,0.7)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (var d = 0; d < 6; d++) {
      var per = 0.8 + U.rand1(d, 91) * 0.6;
      var ph = ((t + U.rand1(d, 92) * per) % per) / per;
      var dx = 506 + d * 22 + U.rand1(d, 93) * 8;
      var dy = py + 8 + ph * ph * (GROUND - py - 8);
      ctx.moveTo(dx, dy); ctx.lineTo(dx, dy + 5);
    }
    ctx.stroke();
  }

  function door(ctx, t) {
    var o = t < T_DOOR ? 0 : U.easeOutBack(U.clamp((t - T_DOOR) / 0.2));
    var x0 = DOOR_X, x1 = DOOR_X + DOOR_W;
    // frame + stoop
    ctx.fillStyle = '#10151f';
    ctx.fillRect(x0 - 6, DOOR_Y - 8, DOOR_W + 12, GROUND - DOOR_Y + 8);
    ctx.fillStyle = '#323a4a';
    ctx.fillRect(x0 - 12, GROUND - 5, DOOR_W + 24, 6);
    // lamp over the door
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(x0 + DOOR_W / 2 - 10, DOOR_Y - 16, 20, 6);
    if (o > 0) {
      // warm laundry light + machines + suds piled in the doorway
      K.vgrad(ctx, x0, DOOR_Y, DOOR_W, GROUND - DOOR_Y, ['#ffd58a', '#e8963c']);
      ctx.fillStyle = 'rgba(120,70,20,0.45)';
      ctx.fillRect(x0 + 6, DOOR_Y + 34, 22, 56);
      ctx.fillRect(x0 + 31, DOOR_Y + 34, 22, 56);
      ctx.fillStyle = 'rgba(255,240,210,0.8)';
      K.ellipse(ctx, x0 + 17, DOOR_Y + 56, 7, 7); ctx.fill();
      K.ellipse(ctx, x0 + 42, DOOR_Y + 56, 7, 7); ctx.fill();
      var pile = 24 + 30 * U.ramp(t, T_DOOR, T_SUDS + 0.3);
      ctx.fillStyle = '#eef3f8';
      ctx.beginPath();
      ctx.moveTo(x0, GROUND);
      for (var b = 0; b <= 6; b++) {
        var bx = x0 + (b / 6) * DOOR_W, by = GROUND - pile + Math.sin(t * 5 + b * 1.7) * 3 + (b % 2) * 6;
        ctx.lineTo(bx, by);
      }
      ctx.lineTo(x1, GROUND);
      ctx.closePath();
      ctx.fill();
      // light spilling onto the wet ground
      var lg = ctx.createLinearGradient(0, GROUND, 0, 360);
      lg.addColorStop(0, 'rgba(255,190,100,0.35)');
      lg.addColorStop(1, 'rgba(255,190,100,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(x0, GROUND); ctx.lineTo(x1, GROUND); ctx.lineTo(x1 + 40, 360); ctx.lineTo(x0 - 40, 360);
      ctx.closePath();
      ctx.fill();
    }
    // the door panel (hinged on the left, swings out towards us)
    var fx = U.lerp(x1, x0 - DOOR_W * 0.62, o);
    var bulge = 9 * o;
    ctx.beginPath();
    ctx.moveTo(x0, DOOR_Y);
    ctx.lineTo(fx, DOOR_Y - bulge);
    ctx.lineTo(fx, GROUND + bulge);
    ctx.lineTo(x0, GROUND);
    ctx.closePath();
    K.fillInk(ctx, o > 0 ? '#46536a' : '#38435a', 2.5);
    // panel details follow the swing
    var px = function (u) { return U.lerp(x0, fx, u); };
    var py = function (u, v) { return U.lerp(DOOR_Y - bulge * u, GROUND + bulge * u, v); };
    ctx.fillStyle = o > 0 ? 'rgba(255,200,120,0.35)' : 'rgba(255,190,110,0.55)';
    ctx.beginPath();
    ctx.moveTo(px(0.25), py(0.25, 0.12)); ctx.lineTo(px(0.75), py(0.75, 0.12));
    ctx.lineTo(px(0.75), py(0.75, 0.3)); ctx.lineTo(px(0.25), py(0.25, 0.3));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = K.INK; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = '#b8c2d2';
    K.ellipse(ctx, px(0.86), py(0.86, 0.55), 2.6, 2.6); ctx.fill();
  }

  function sign(ctx, t) {
    var lv = [neonLevel(t, 0), neonLevel(t, 1), neonLevel(t, 2), neonLevel(t, 3)];
    var avg = (lv[0] + lv[1] + lv[2] + lv[3]) / 4;
    var g = ctx.createRadialGradient(SIGN_X, SIGN_Y, 10, SIGN_X, SIGN_Y, 170);
    g.addColorStop(0, 'rgba(255,165,55,' + 0.34 * avg + ')');
    g.addColorStop(1, 'rgba(255,165,55,0)');
    ctx.fillStyle = g;
    ctx.fillRect(SIGN_X - 170, SIGN_Y - 110, 340, 280);
    // brackets
    ctx.strokeStyle = '#0a0d14';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(SIGN_X - 40, SIGN_Y - 28); ctx.lineTo(SIGN_X - 30, SIGN_Y - 44);
    ctx.moveTo(SIGN_X + 40, SIGN_Y - 28); ctx.lineTo(SIGN_X + 30, SIGN_Y - 44);
    ctx.stroke();
    K.roundRect(ctx, SIGN_X - 60, SIGN_Y - 27, 120, 54, 7);
    K.fillInk(ctx, '#141922', 3);
    ctx.font = '900 36px ui-rounded, system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    var letters = 'SUDS';
    for (var i = 0; i < 4; i++) {
      var x = SIGN_X - 39 + i * 26, y = SIGN_Y + 2, a = lv[i];
      if (a > 0.3) {
        ctx.strokeStyle = 'rgba(255,150,40,' + 0.22 * a + ')';
        ctx.lineWidth = 12;
        ctx.strokeText(letters[i], x, y);
        ctx.strokeStyle = 'rgba(255,175,70,' + 0.5 * a + ')';
        ctx.lineWidth = 5;
        ctx.strokeText(letters[i], x, y);
        ctx.fillStyle = '#fff0c8';
      } else {
        ctx.fillStyle = '#5b4a33';
      }
      ctx.fillText(letters[i], x, y);
    }
    // small steady sub-sign
    K.roundRect(ctx, SIGN_X - 40, SIGN_Y + 34, 80, 17, 4);
    K.fillInk(ctx, '#141922', 2);
    ctx.font = '800 10px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(255,190,100,' + (0.55 + 0.4 * avg) + ')';
    ctx.fillText('LAUNDRY 24H', SIGN_X, SIGN_Y + 43);
    return avg;
  }

  function ground(ctx, t, neon, fl) {
    K.vgrad(ctx, 0, GROUND, 640, 360 - GROUND, fl > 0.05 ? ['#4a5570', '#1f2638'] : ['#1a2131', '#0a0e16']);
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(118, GROUND - 2, 522, 4);
    // neon reflection: one soft smear per letter, broken up by ripples
    var rg = ctx.createLinearGradient(0, GROUND, 0, 360);
    rg.addColorStop(0, 'rgba(255,170,60,0.4)');
    rg.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = rg;
    for (var k = 0; k < 4; k++) {
      var lv = neonLevel(t, k);
      if (lv < 0.3) continue;
      ctx.globalAlpha = lv;
      for (var ry0 = GROUND + 3, j = 0; ry0 < 356; ry0 += 4, j++) {
        var wob = (U.noise1(t * 3 + j * 0.9, 31 + k) - 0.5) * (4 + j * 0.8);
        var w = 9 + U.noise1(j * 0.7 - t * 2, 37 + k) * 9;
        ctx.fillRect(SIGN_X - 39 + k * 26 - w / 2 + wob, ry0, w, 2.4);
      }
    }
    ctx.globalAlpha = 1;
    // cool reflections of the lit windows and the far lamp
    var cg = ctx.createLinearGradient(0, GROUND, 0, 350);
    cg.addColorStop(0, 'rgba(160,185,225,0.25)');
    cg.addColorStop(1, 'rgba(160,185,225,0)');
    ctx.fillStyle = cg;
    ctx.fillRect(430, GROUND + 3, 44, 50);
    ctx.fillRect(218, GROUND + 3, 34, 40);
    ctx.fillRect(52, GROUND + 2, 16, 56);
    // puddles
    [[250, 334, 80, 9], [560, 324, 58, 7], [96, 346, 70, 8]].forEach(function (p) {
      K.ellipse(ctx, p[0], p[1], p[2], p[3]);
      ctx.fillStyle = 'rgba(120,145,190,0.18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(170,195,235,0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    // sheen lines
    ctx.strokeStyle = 'rgba(160,185,225,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var s = 0; s < 10; s++) {
      var sy = GROUND + 8 + s * 6, sx = (U.rand1(s, 61) * 640 + t * 8) % 640;
      ctx.moveTo(sx, sy); ctx.lineTo(sx + 30 + U.rand1(s, 62) * 50, sy);
    }
    ctx.stroke();
    // rain splashes
    ctx.strokeStyle = 'rgba(190,210,245,0.5)';
    ctx.lineWidth = 1;
    for (var i = 0; i < 30; i++) {
      var per = 0.5 + U.rand1(i, 71) * 0.5;
      var ph = ((t + U.rand1(i, 72) * per) % per) / per;
      var rx = U.rand1(i, 73) * 640, ry = GROUND + 6 + U.rand1(i, 74) * 56;
      ctx.globalAlpha = 1 - ph;
      K.ellipse(ctx, rx, ry, 2 + ph * 7, 0.6 + ph * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function suds(ctx, t) {
    if (t < T_SUDS) return;
    var k = U.easeOut(U.clamp((t - T_SUDS) / (T_LAND - T_SUDS)));
    var settle = U.ramp(t, T_LAND + 0.5, T_LAND + 3.5);
    var left = DOOR_X - 8 - 50 * k, right = DOOR_X + DOOR_W + 8 + 120 * k;
    var h = (14 + 16 * k) * (1 - 0.45 * settle);
    var front = GROUND + 6 + 26 * k;
    ctx.fillStyle = '#d9e2ee';
    ctx.strokeStyle = 'rgba(30,40,60,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, GROUND);
    var n = 12;
    for (var i = 0; i <= n; i++) {
      var u = i / n;
      var x = U.lerp(left, right, u);
      var y = GROUND - h * Math.sin(Math.PI * U.clamp(u * 1.15)) + Math.sin(t * 6 + i * 1.9) * 2;
      ctx.lineTo(x, y);
    }
    ctx.quadraticCurveTo(right + 14, front - 6, right - 20, front);
    ctx.lineTo(left + 20, front);
    ctx.quadraticCurveTo(left - 12, front - 8, left, GROUND);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // bubbly crest
    for (var b = 0; b < 14; b++) {
      var bu = U.rand1(b, 81);
      var bx = U.lerp(left + 8, right - 8, bu);
      var by = GROUND - h * Math.sin(Math.PI * U.clamp(bu * 1.15)) + 2 + Math.sin(t * 5 + b) * 2;
      var br = 4 + U.rand1(b, 82) * 6 * (1 - 0.4 * settle);
      K.ellipse(ctx, bx, by, br, br);
      ctx.fill();
      ctx.stroke();
    }
    // bubbles drifting up into the rain
    ctx.strokeStyle = 'rgba(220,235,255,0.75)';
    ctx.lineWidth = 1.4;
    for (var j = 0; j < 12; j++) {
      var per = 1.4 + U.rand1(j, 85) * 1.2;
      var age = t - T_SUDS - U.rand1(j, 86) * 1.2;
      if (age < 0) continue;
      var ph = (age % per) / per;
      var x0 = U.lerp(DOOR_X - 30, DOOR_X + DOOR_W + 110, U.rand1(j, 87));
      var r = 2.5 + U.rand1(j, 88) * 4;
      K.ellipse(ctx, x0 + Math.sin(age * 3 + j) * 6, GROUND - 10 - ph * 140, r, r);
      ctx.globalAlpha = 1 - ph;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------------- characters ---------------- */

  function twitch(ctx, t, m) {
    var x = t < 5.2 ? TW_HIDE_X : U.lerp(TW_HIDE_X, TW_X, U.easeInOut(U.invLerp(5.2, 5.75, t)));
    var hop = t > 5.2 && t < 5.75 ? Math.abs(Math.sin(U.invLerp(5.2, 5.75, t) * Math.PI * 2)) * 9 : 0;
    var shift;
    if (t < 0.9) shift = 95;
    else if (t < 1.9) shift = U.lerp(95, 48, U.easeOutBack(U.invLerp(0.9, 1.25, t)));
    else shift = U.lerp(48, 0, U.easeOutBack(U.invLerp(1.9, 2.25, t)));
    var jump = 18 * U.pulse(t, T_THUNDER, T_THUNDER + 0.5) + 14 * U.pulse(t, T_DOOR, T_DOOR + 0.45);
    if (t > T_END) jump += Math.abs(Math.sin((t - T_END) * 7)) * 11 * U.ramp(t, T_END, T_END + 0.3);
    var jit = (U.noise1(t * 13, 5) - 0.5) * 3;

    var pose = 'clutch', mood = 'neutral', look = 0.5;
    if (t < 2.3) { pose = 'idle'; look = Math.sin(t * 4.5) > 0 ? -0.9 : 0.9; }
    else if (t < 4.0) pose = 'wave';
    else if (t < 5.2) { pose = 'up'; mood = 'happy'; }
    else if (t < 8.75) pose = 'clutch';
    else if (t < 11.7) { pose = 'hold'; mood = 'sad'; }
    else if (t < 12.8) { pose = 'up'; mood = 'shock'; }
    else if (t < 16.0) { pose = 'clutch'; mood = 'sad'; }
    else if (t < 17.3) { pose = 'shrug'; mood = 'sad'; }
    else if (t < 18.9) { pose = 'up'; mood = 'shock'; }
    else if (t < T_DOOR) { pose = 'clutch'; mood = 'shock'; }
    else if (t < T_LAND + 0.4) { pose = 'up'; mood = 'shock'; }
    else { pose = 'clutch'; mood = 'happy'; }

    var y = GROUND + shift - hop - jump;
    if (shift > 0.5) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 640, GROUND - 6);
      ctx.clip();
    } else {
      K.shadow(ctx, x + jit, GROUND + 2, 52, 0.35);
    }
    var a = K.character(ctx, {
      x: x + jit, y: y, scale: 0.8, facing: 1, t: t, seed: 21,
      skin: SKIN_TW, body: JACKET, legs: '#2e333c', shoes: '#15121a', head: 'bean',
      hair: { style: 'spiky', color: '#2a2a31' }, eyes: 'wide', mood: mood, mouth: m,
      pose: pose, look: look, acc: ['scarf'], accColor: '#7c6a5c',
      tilt: Math.sin(t * 3.1) * 0.04 + (mood === 'sad' ? 0.08 : 0),
    });
    if (shift > 0.5) ctx.restore();
    return a;
  }

  function slate(ctx, t, m) {
    var x = detX(t);
    var facing = -1, pose = 'idle', mood = 'neutral', eyes = 'narrow', tilt = 0, lean = 0;
    if (t < 5.9) pose = 'idle';
    else if (t < 8.6) pose = 'hips';
    else if (t < T_THUNDER) { pose = 'idle'; mood = t > 10.6 ? 'angry' : 'neutral'; tilt = 0.06; }
    else if (t < 19.3) mood = 'angry';
    else if (t < 20.4) { pose = 'hips'; mood = 'angry'; }
    else if (t < T_TURN) { pose = 'point'; mood = 'angry'; }
    else if (t < T_DOOR + 0.12) { facing = 1; mood = 'neutral'; }
    else if (t < T_PICK) { mood = 'shock'; eyes = 'wide'; tilt = t > T_LAND - 0.3 ? 0.14 : 0; }
    else { pose = 'hold'; mood = t < T_END ? 'sad' : 'happy'; eyes = 'normal'; tilt = 0.05; }
    var step = t > T_TURN + 0.1 && t < T_DOOR ? Math.abs(Math.sin((t - T_TURN) * 11)) * 3 : 0;
    var jump = 10 * U.pulse(t, T_DOOR, T_DOOR + 0.35);
    var sc = 1.12, y = GROUND - step - jump;

    K.shadow(ctx, x, GROUND + 2, 84, 0.4);
    // reflection of the coat in the wet street
    var rg = ctx.createLinearGradient(0, GROUND, 0, GROUND + 50);
    rg.addColorStop(0, 'rgba(120,112,95,0.28)');
    rg.addColorStop(1, 'rgba(120,112,95,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - 26, GROUND + 3, 52, 50);

    // trench coat skirt, behind the legs (open coat)
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc * facing, sc);
    ctx.beginPath();
    ctx.moveTo(-23, -52); ctx.lineTo(23, -52);
    ctx.lineTo(31, -14); ctx.quadraticCurveTo(0, -8, -31, -14);
    ctx.closePath();
    K.fillInk(ctx, K.shade(COAT, -0.12), 3);
    ctx.restore();

    var a = K.character(ctx, {
      x: x, y: y, scale: sc, facing: facing, t: t, seed: 5,
      skin: SKIN_DET, body: COAT, legs: '#272a31', shoes: '#141118', head: 'square',
      hair: { style: 'slick', color: '#2c2622' }, eyes: eyes, mood: mood, mouth: m,
      pose: pose, tilt: tilt, lean: lean, acc: ['fedora', 'tie'], accColor: '#34363f',
    });

    // popped collar + belt knot
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc * facing, sc);
    ctx.beginPath();
    ctx.moveTo(-6, -101); ctx.lineTo(-25, -102); ctx.lineTo(-17, -117); ctx.closePath();
    ctx.moveTo(6, -101); ctx.lineTo(25, -102); ctx.lineTo(17, -117); ctx.closePath();
    K.fillInk(ctx, K.shade(COAT, 0.08), 2.4);
    ctx.restore();

    // a drip off the hat brim (close-ups)
    var per = 0.9, ph = (t % per) / per;
    ctx.fillStyle = 'rgba(190,210,245,0.85)';
    K.ellipse(ctx, x - facing * 44 * sc, y - 184 * sc + ph * ph * 60, 1.6, 2.6);
    ctx.globalAlpha = 1 - ph;
    ctx.fill();
    ctx.globalAlpha = 1;
    return a;
  }

  function duckPos(t, hand) {
    var startX = DOOR_X + DOOR_W / 2, startY = GROUND - 26;
    var landX = detX(t) - 36, landY = GROUND + 14;
    if (t < T_LAND) {
      var k = U.invLerp(T_SUDS, T_LAND, t);
      return {
        x: U.lerp(startX, landX, U.easeOut(k)),
        y: U.lerp(startY, landY, k) - Math.abs(Math.sin(k * Math.PI * 3)) * 14 * (1 - k),
        rot: Math.sin(k * Math.PI * 6) * 0.3,
      };
    }
    var bob = { x: landX, y: landY + Math.sin(t * 6) * 1.5, rot: Math.sin(t * 4) * 0.08 };
    if (t < T_PICK) return bob;
    var hx = hand.x - 2, hy = hand.y - 10;
    var p = U.easeInOut(U.invLerp(T_PICK, T_PICK + 0.35, t));
    return { x: U.lerp(bob.x, hx, p), y: U.lerp(bob.y, hy, p) - Math.sin(p * Math.PI) * 30, rot: (1 - p) * bob.rot };
  }

  /* ---------------- the scene ---------------- */

  DB.registerScene({
    id: 'fifthstreet',
    title: 'Rain on Fifth Street',
    genre: 'Noir',
    blurb: 'One rainy night. One nervous snitch. One missing rubber duck.',
    difficulty: 2,
    duration: DUR,
    order: 4,
    music: 'noir',
    palette: ['#1a2131', '#ffb52e', '#8a9ab4'],
    cast: {
      twitch: { name: 'Twitch', color: '#8fe3ff', voice: { pitch: 300, rate: 8.4, timbre: 'squeak' } },
      slate: { name: 'Det. Slate', color: '#ffbf5e', voice: { pitch: 86, rate: 5.2, timbre: 'gruff' } },
    },
    lines: [
      { who: 'twitch', text: 'Psst! Detective! I got the tip. The BIG one.', start: 2.4, end: 5.1 },
      { who: 'slate', text: "Spill it, Twitch. Rain don't wait for nobody.", start: 5.9, end: 8.4 },
      { who: 'twitch', text: "It's M-M-Mister Quackers! He's... GONE!", start: 9.2, end: 11.5 },
      { who: 'slate', text: 'No. Not... Mister Quackers. Not like this.', start: 12.8, end: 15.2 },
      { who: 'twitch', text: 'Last seen in a bubble bath! No witnesses!', start: 16.0, end: 18.5 },
      { who: 'slate', text: 'Then we drain every tub in this city.', start: 19.3, end: 22.0 },
      { who: 'slate', text: '...Welcome home, kid. Case closed.', start: 25.0, end: 26.9 },
    ],
    sfx: [
      { t: T_THUNDER, type: 'thunder' },
      { t: T_DOOR, type: 'door' },
      { t: T_SUDS, type: 'splash' },
    ],
    draw: function (ctx, t, s) {
      t = U.clamp(t, 0, DUR);
      var mouth = (s && s.mouth) || {};
      var fl = flashAt(t);
      var sh1 = K.shake(t, T_THUNDER, 0.6, 6), sh2 = K.shake(t, T_DOOR, 0.35, 6);

      ctx.save();
      K.applyCamera(ctx, K.cameraAt(SHOTS, t), { x: sh1.x + sh2.x, y: sh1.y + sh2.y });

      sky(ctx, t, fl);
      wall(ctx, t);
      fireEscape(ctx, t, fl);
      door(ctx, t);
      var neon = sign(ctx, t);
      ground(ctx, t, neon, fl);
      suds(ctx, t);
      K.rain(ctx, t, { count: 80, angle: 0.2, speed: 460, len: 11, seed: 3, width: 1, color: 'rgba(150,172,215,0.32)' });

      // Twitch behind the trash cans, then out in the open
      var tw = twitch(ctx, t, mouth.twitch || 0);
      var lidKick = U.pulse(t, T_THUNDER, T_THUNDER + 0.45);
      can(ctx, 148, 40, 48, 0.05, 0);
      can(ctx, 182, 42, 56, -0.2 - lidKick * 0.5, lidKick * 16);

      // the photo of Mister Quackers
      if (t > 8.75 && t < 11.7) {
        var pop = U.easeOutBack(U.clamp((t - 8.75) / 0.25));
        ctx.save();
        ctx.translate(tw.hand.x + 2, tw.hand.y - 14);
        ctx.scale(pop, pop);
        photo(ctx, 0, 0, -0.08 + Math.sin(t * 9) * 0.03);
        ctx.restore();
      }

      var det = slate(ctx, t, mouth.slate || 0);
      if (t > T_SUDS) {
        var dp = duckPos(t, det.hand);
        duck(ctx, dp.x, dp.y, 1.05, dp.rot, t > T_PICK + 0.2 ? -1 : 1);
      }

      if (fl > 0) {
        ctx.fillStyle = 'rgba(225,235,255,' + fl * 0.45 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
      // comic payoffs
      K.sfxWord(ctx, t, T_THUNDER, 0.9, 'KRA-KOOM!', 196, 70, '#e8f0ff', -0.1);
      K.burst(ctx, DOOR_X + DOOR_W / 2, DOOR_Y + 40, 50, U.pulse(t, T_DOOR, T_DOOR + 0.5), '#ffd58a');
      K.sfxWord(ctx, t, T_DOOR, 0.6, 'BANG!', DOOR_X + 28, DOOR_Y - 142, '#ffb52e', -0.16); // bare brick above the SUDS sign
      K.sfxWord(ctx, t, T_SUDS + 0.15, 0.85, 'SPLOOSH!', 300, 334, '#dff3ff', -0.06);
      if (t > T_PICK + 0.35 && t < T_PICK + 1.2) {
        // a little heart pops over the reunion
        var hk = U.clamp((t - T_PICK - 0.35) / 0.85);
        ctx.save();
        ctx.globalAlpha = 1 - hk;
        ctx.translate(det.hand.x - 6, det.hand.y - 40 - hk * 24);
        ctx.scale(1 + hk * 0.3, 1 + hk * 0.3);
        ctx.fillStyle = '#ff6b81';
        ctx.beginPath();
        ctx.arc(-4, 0, 4.5, Math.PI, 0); ctx.arc(4, 0, 4.5, Math.PI, 0); ctx.lineTo(0, 10); ctx.closePath();
        K.fillInk(ctx, '#ff6b81', 2);
        ctx.restore();
      }
      ctx.restore();

      // foreground rain in screen space (constant density whatever the zoom)
      K.rain(ctx, t, { count: 110, angle: 0.2, speed: 680, len: 24, seed: 9, width: 1.3, color: 'rgba(175,195,235,0.42)' });
      K.vignette(ctx, 0.6);
      K.grain(ctx, t, 0.05);
      K.letterbox(ctx, U.ramp(t, 27.3, 28.8));
      if (t > 28.5) {
        ctx.fillStyle = 'rgba(0,0,0,' + U.ramp(t, 28.5, 29.5) * 0.9 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
    },
  });
})();
