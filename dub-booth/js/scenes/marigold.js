/* DUB BOOTH scene: Marigold Lane — a soap opera about soup. (Reference scene for scene authors.) */
(function () {
  'use strict';
  var DB = window.DB, U = DB.util, K = DB.kit;

  // Camera keyframes: {t, z, x, y, cut}. cut:true = hard cut at t, otherwise ease from the previous key.
  var SHOTS = [
    { t: 0.0, z: 1.0, x: 320, y: 180, cut: true },
    { t: 2.2, z: 1.0, x: 320, y: 180 },
    { t: 4.6, z: 1.35, x: 410, y: 170 },          // slow push on Vera
    { t: 5.2, z: 1.55, x: 235, y: 175, cut: true }, // cut to Desmond
    { t: 7.4, z: 1.6, x: 235, y: 172 },
    { t: 8.0, z: 1.25, x: 380, y: 175, cut: true }, // Vera erupts
    { t: 9.4, z: 1.25, x: 380, y: 175 },
    { t: 10.0, z: 1.75, x: 420, y: 160 },         // ...never any soup!
    { t: 11.05, z: 1.0, x: 320, y: 180, cut: true }, // wide: bowl drops
    { t: 12.0, z: 1.0, x: 320, y: 180 },
    { t: 12.1, z: 1.9, x: 232, y: 160, cut: true }, // Desmond shock close-up
    { t: 14.8, z: 2.0, x: 232, y: 158 },
    { t: 15.2, z: 1.5, x: 415, y: 168, cut: true }, // Vera smug
    { t: 18.8, z: 1.62, x: 415, y: 165 },
    { t: 19.1, z: 1.0, x: 320, y: 180, cut: true }, // thunder, wide
    { t: 19.9, z: 1.0, x: 320, y: 180 },
    { t: 22.0, z: 1.55, x: 150, y: 140 },         // pan to Mother's portrait
    { t: 25.0, z: 2.3, x: 130, y: 112 },
  ];

  function wallpaper(ctx, flash) {
    K.vgrad(ctx, 0, 0, 640, 252, ['#4a2140', '#5e2b50']);
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#f3c6d8';
    for (var x = 0; x < 640; x += 40) {
      ctx.fillRect(x + 18, 0, 3, 252);
      for (var y = 18; y < 252; y += 44) {
        K.ellipse(ctx, x + (y % 88 ? 0 : 20), y, 4, 6);
        ctx.fill();
      }
    }
    ctx.restore();
    // wainscot + chair rail
    K.vgrad(ctx, 0, 252, 640, 50, ['#6b3f2a', '#4d2c1d']);
    ctx.fillStyle = '#8a5a3c';
    ctx.fillRect(0, 248, 640, 6);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 2;
    for (var px = 10; px < 640; px += 80) K.roundRect(ctx, px, 262, 64, 32, 4), ctx.stroke();
    // carpet
    K.vgrad(ctx, 0, 300, 640, 60, ['#7a2e2e', '#4f1b1f']);
    if (flash > 0) {
      ctx.fillStyle = 'rgba(220,230,255,' + flash * 0.35 + ')';
      ctx.fillRect(0, 0, 640, 360);
    }
  }

  function windowView(ctx, t, flash) {
    var x = 470, y = 56, w = 124, h = 156;
    // night sky + rain
    ctx.save();
    K.roundRect(ctx, x, y, w, h, 4);
    ctx.clip();
    K.vgrad(ctx, x, y, w, h, flash > 0 ? ['#c8d6ff', '#7f8fb8'] : ['#0d1430', '#22305a']);
    ctx.fillStyle = flash > 0 ? '#6b7aa6' : '#0b0f1f';
    ctx.beginPath();
    ctx.moveTo(x, y + h); ctx.lineTo(x, y + 120); ctx.lineTo(x + 30, y + 108); ctx.lineTo(x + 55, y + 122);
    ctx.lineTo(x + 90, y + 100); ctx.lineTo(x + w, y + 116); ctx.lineTo(x + w, y + h);
    ctx.fill();
    K.rain(ctx, t, { count: 60, seed: 4, alpha: 0.8 });
    ctx.restore();
    // frame + mullions
    ctx.lineWidth = 6; ctx.strokeStyle = '#efe3cf';
    K.roundRect(ctx, x, y, w, h, 4); ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); ctx.stroke();
    ctx.fillStyle = '#efe3cf'; ctx.fillRect(x - 10, y + h, w + 20, 8);
    // velvet curtains with a slow sway
    var sway = Math.sin(t * 0.9) * 2;
    [[x - 26, 1], [x + w + 26, -1]].forEach(function (c) {
      ctx.beginPath();
      ctx.moveTo(c[0] - 18 * c[1], y - 18);
      ctx.lineTo(c[0] + 26 * c[1], y - 18);
      ctx.quadraticCurveTo(c[0] + 10 * c[1] + sway, y + 90, c[0] + 22 * c[1], y + h + 40);
      ctx.lineTo(c[0] - 18 * c[1], y + h + 40);
      ctx.closePath();
      K.fillInk(ctx, '#8e1b2c', 3);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(c[0], y - 10); ctx.quadraticCurveTo(c[0] + 6 * c[1], y + 90, c[0] + 4 * c[1], y + h + 36); ctx.stroke();
    });
    ctx.fillStyle = '#c9a24a';
    K.roundRect(ctx, x - 52, y - 24, w + 104, 8, 4); ctx.fill();
  }

  function portrait(ctx, t, glare) {
    var cx = 130, cy = 112;
    ctx.save();
    K.ellipse(ctx, cx, cy, 44, 56);
    K.fillInk(ctx, '#c9a24a', 4);
    K.ellipse(ctx, cx, cy, 35, 46);
    ctx.save();
    ctx.clip();
    K.vgrad(ctx, cx - 40, cy - 50, 80, 100, ['#3c5a46', '#1e3127']);
    // Mother: a stern bust. Her eyes slide towards Desmond as the scene darkens.
    var look = t > 20.5 ? U.clamp((t - 20.5) / 0.6) : 0;
    K.character(ctx, {
      x: cx + 2, y: cy + 112, scale: 0.78, facing: 1, t: t, seed: 99,
      skin: '#e9c3a3', body: '#2d2440', head: 'oval',
      hair: { style: 'bun', color: '#8c8c94' }, eyes: 'narrow', mood: glare ? 'angry' : 'smug',
      look: look, blink: t > 20.5 ? 0 : undefined, acc: ['pearls', 'glasses'],
    });
    ctx.restore();
    // varnish sheen
    ctx.globalAlpha = 0.12; ctx.fillStyle = '#fff';
    K.ellipse(ctx, cx - 14, cy - 22, 10, 22, 0.5); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#c9a24a';
    K.roundRect(ctx, cx - 26, cy + 60, 52, 12, 3); ctx.fill();
    ctx.fillStyle = '#3a2a10';
    ctx.font = '700 8px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MOTHER', cx, cy + 69);
  }

  function lamp(ctx, t) {
    var x = 322, glowK = 0.85 + 0.15 * U.noise1(t * 3, 2);
    var g = ctx.createRadialGradient(x, 118, 4, x, 118, 150);
    g.addColorStop(0, 'rgba(255,205,130,' + 0.45 * glowK + ')');
    g.addColorStop(1, 'rgba(255,205,130,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 160, 0, 320, 320);
    // sideboard
    K.roundRect(ctx, x - 52, 214, 104, 48, 4);
    K.fillInk(ctx, '#5a3422', 3);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.moveTo(x, 220); ctx.lineTo(x, 256); ctx.stroke();
    // lamp
    ctx.beginPath(); ctx.moveTo(x, 212); ctx.lineTo(x, 140); ctx.lineWidth = 4; ctx.strokeStyle = K.INK; ctx.stroke();
    K.ellipse(ctx, x, 212, 14, 4); K.fillInk(ctx, '#c9a24a', 2.5);
    ctx.beginPath();
    ctx.moveTo(x - 16, 104); ctx.lineTo(x + 16, 104); ctx.lineTo(x + 26, 140); ctx.lineTo(x - 26, 140); ctx.closePath();
    K.fillInk(ctx, '#f6d7a7', 3);
    // vase with a single wilting marigold
    K.roundRect(ctx, x + 22, 186, 16, 28, 6); K.fillInk(ctx, '#3d7f8e', 2.5);
    ctx.strokeStyle = '#3c6b2a'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x + 30, 188); ctx.quadraticCurveTo(x + 36, 168, x + 44, 172); ctx.stroke();
    K.ellipse(ctx, x + 46, 174, 6, 5); K.fillInk(ctx, '#ff9f1c', 2);
  }

  var HOLD_HAND = { x: 289.5, y: 210.4 }; // where Desmond's hand is in the 'hold' pose

  function bowl(ctx, t, hand) {
    var drop = 11.05, land = 11.4;
    if (t < drop) {
      // held in front, steaming
      var bx = hand.x + 10, by = hand.y - 6;
      ctx.beginPath();
      ctx.moveTo(bx - 18, by); ctx.quadraticCurveTo(bx, by + 22, bx + 18, by); ctx.closePath();
      K.fillInk(ctx, '#f4ecd8', 2.5);
      K.ellipse(ctx, bx, by, 17, 4); K.fillInk(ctx, '#d98b3a', 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
      for (var i = 0; i < 3; i++) {
        var sx = bx - 8 + i * 8, ph = t * 2 + i;
        ctx.beginPath();
        ctx.moveTo(sx, by - 6);
        ctx.quadraticCurveTo(sx + Math.sin(ph) * 5, by - 16, sx, by - 26 - (ph % 1) * 4);
        ctx.stroke();
      }
      return;
    }
    if (t < land) {
      var k = U.easeIn(U.invLerp(drop, land, t));
      var x = U.lerp(HOLD_HAND.x + 10, HOLD_HAND.x + 30, k), y = U.lerp(HOLD_HAND.y - 6, 296, k);
      ctx.save(); ctx.translate(x, y); ctx.rotate(k * 2.4);
      ctx.beginPath(); ctx.moveTo(-18, 0); ctx.quadraticCurveTo(0, 22, 18, 0); ctx.closePath();
      K.fillInk(ctx, '#f4ecd8', 2.5);
      ctx.restore();
      return;
    }
    // shards + an empty puddle (there was never any soup)
    var r = U.rng(42);
    for (var j = 0; j < 6; j++) {
      var sx2 = 262 + r() * 60, sy2 = 300 + r() * 14, rot = r() * 6;
      ctx.save(); ctx.translate(sx2, sy2); ctx.rotate(rot);
      ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(4, -4); ctx.lineTo(7, 3); ctx.closePath();
      K.fillInk(ctx, '#f4ecd8', 2);
      ctx.restore();
    }
  }

  DB.registerScene({
    id: 'marigold',
    title: 'Marigold Lane',
    genre: 'Soap Opera',
    blurb: 'A rainy night, a family secret, and a bowl of soup that may not exist.',
    difficulty: 1,
    duration: 25.0,
    order: 1,
    music: 'soap',
    palette: ['#5e2b50', '#ff9f1c', '#f3c6d8'],
    cast: {
      vera: { name: 'Vera', color: '#ff8fab', voice: { pitch: 235, rate: 6.8, timbre: 'bright' } },
      dez: { name: 'Desmond', color: '#7fb7ff', voice: { pitch: 118, rate: 6.2, timbre: 'warm' } },
    },
    lines: [
      { who: 'vera', text: 'Desmond... we need to talk.', start: 2.4, end: 4.6 },
      { who: 'dez', text: 'C-can I finish my soup first?', start: 5.4, end: 7.3 },
      { who: 'vera', text: 'There is no soup! There was never any soup!', start: 8.2, end: 11.0 },
      { who: 'dez', text: 'Then what have I been eating?!', start: 12.2, end: 14.4 },
      { who: 'vera', text: "Your mother's casserole. From 1997.", start: 15.4, end: 18.6 },
      { who: 'dez', text: "Mother... you've done it again.", start: 20.0, end: 22.6 },
    ],
    sfx: [
      { t: 11.38, type: 'crash' },
      { t: 19.15, type: 'thunder' },
    ],
    draw: function (ctx, t, s) {
      t = U.clamp(t, 0, this.duration);
      var mouth = s.mouth || {};
      var flash = t > 19.15 ? Math.max(0, 1 - (t - 19.15) / 0.5) * (0.6 + 0.4 * Math.sin((t - 19.15) * 60)) : 0;
      ctx.save();
      K.applyCamera(ctx, K.cameraAt(SHOTS, t), K.shake(t, 11.38, 0.35, 5));

      wallpaper(ctx, flash);
      windowView(ctx, t, flash);
      portrait(ctx, t, t > 20.5);
      lamp(ctx, t);

      // Desmond (left, facing right), holding his soup until the reveal
      var dezMood = t < 8 ? 'happy' : t < 11.05 ? 'neutral' : t < 19 ? 'shock' : 'sad';
      var dezPose = t < 11.05 ? 'hold' : t < 19 ? 'up' : 'clutch';
      var dezFacing = t > 20.4 ? -1 : 1; // turns to the portrait
      K.shadow(ctx, 232, 302, 70);
      var dez = K.character(ctx, {
        x: 232, y: 300, scale: 1.05, facing: dezFacing, t: t, seed: 3,
        skin: '#f0c3a0', body: '#3f6fb0', legs: '#2b2f3a', head: 'square',
        hair: { style: 'slick', color: '#3b2a20' }, mood: dezMood, mouth: mouth.dez || 0,
        pose: dezPose, eyes: t > 11.05 && t < 19 ? 'wide' : 'normal', acc: ['tie', 'mustache'], accColor: '#b03a2e',
        tilt: t > 20.4 ? -0.12 : 0,
      });
      bowl(ctx, t, dez.hand);

      // Vera (right, facing left)
      var veraMood = t < 8 ? 'sad' : t < 12 ? 'angry' : t < 19 ? 'smug' : 'shock';
      var veraPose = t < 8 ? 'clutch' : t < 11.2 ? 'point' : t < 19 ? 'hips' : 'clutch';
      K.shadow(ctx, 420, 302, 70);
      K.character(ctx, {
        x: 420, y: 300, scale: 1.05, facing: -1, t: t, seed: 8,
        skin: '#f6d0b5', body: '#c2185b', legs: '#3a1b2c', head: 'oval',
        hair: { style: 'long', color: '#e3b04b' }, mood: veraMood, mouth: mouth.vera || 0,
        pose: veraPose, acc: ['earrings', 'pearls', 'blush'],
        lean: t > 9.6 && t < 11 ? -0.08 : 0,
      });

      if (t > 9.9 && t < 11.0) K.burst(ctx, 410, 148, 44, U.pulse(t, 9.9, 11.0));
      K.sfxWord(ctx, t, 11.38, 0.9, 'CRASH!', 300, 250, '#ffd23f', -0.15);
      ctx.restore();

      if (flash > 0) {
        ctx.fillStyle = 'rgba(235,240,255,' + flash * 0.55 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
      // soap-opera soft focus + closing letterbox
      K.vignette(ctx, 0.5);
      K.letterbox(ctx, U.ramp(t, 21.5, 23.5));
      if (t > 23.2) {
        ctx.fillStyle = 'rgba(0,0,0,' + U.ramp(t, 23.2, 25) * 0.85 + ')';
        ctx.fillRect(0, 0, 640, 360);
      }
    },
  });
})();
