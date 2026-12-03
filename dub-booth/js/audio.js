/* DUB BOOTH — audio engine (DB.audio).
 *
 * One AudioContext, created/resumed on a user gesture. Buses:
 *   master -> compressor -> destination (+ optional MediaStreamDestination tap for video export)
 *   musicBus, sfxBus, voiceBus (guide babble + babble preview), takeBus (your recorded takes)
 * Recording: everything that should be captured is summed into `recIn` (the mic, or the babble
 * synth in Babble mode). recIn feeds an AudioWorklet (loaded from a Blob URL so it works from
 * file://) that posts raw PCM blocks stamped with the worklet's currentTime, i.e. the same
 * AudioContext clock the game derives the scene clock from. ScriptProcessorNode is the fallback.
 * Everything musical/sfx is synthesised here; nothing is fetched.
 */
(function () {
  'use strict';
  var DB = (window.DB = window.DB || {});
  var U = DB.util;
  var A = (DB.audio = {});

  var AC = window.AudioContext || window.webkitAudioContext;
  A.supported = !!AC;
  A.ctx = null;
  A.noiseFloor = 0.004;
  A.captureKind = null; // 'worklet' | 'script' | 'none'
  A.volume = 0.8;
  A.onMicLost = null;

  var ctx = null;
  var out = null, master = null, musicBus = null, sfxBus = null, voiceBus = null, takeBus = null;
  var recIn = null, analyser = null, silentOut = null, capNode = null, streamDest = null;
  var capOn = false, capWanted = false;
  var micStream = null, micSrc = null, micConnected = false;
  var recs = [];           // active take recorders
  var tickers = [];        // objects with tick(now) called every ~25 ms (music, live babble)
  var timerId = null;
  var playing = [];        // take playback sources
  var noiseBufs = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var sfxCache = {};
  var MUSIC_BASE = 0.5;

  /* ------------------------------------------------------------------ */
  /* context + buses                                                     */
  /* ------------------------------------------------------------------ */

  function gainNode(v, c) {
    var g = (c || ctx).createGain();
    g.gain.value = v;
    return g;
  }

  /** Create (first call) and resume the AudioContext. Call from a user gesture. Returns bool. */
  A.init = function () {
    if (!AC) return false;
    if (!ctx) {
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) {
        try { ctx = new AC(); } catch (e2) { A.error = 'noaudio'; return false; }
      }
      A.ctx = ctx;
      master = gainNode(A.volume);
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12; comp.knee.value = 10; comp.ratio.value = 3.5;
      comp.attack.value = 0.004; comp.release.value = 0.22;
      master.connect(comp);
      comp.connect(ctx.destination);
      out = comp;
      musicBus = gainNode(MUSIC_BASE); musicBus.connect(master);
      sfxBus = gainNode(0.75); sfxBus.connect(master);
      voiceBus = gainNode(0.95); voiceBus.connect(master);
      takeBus = gainNode(1.0); takeBus.connect(master);
      recIn = gainNode(1.0);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      recIn.connect(analyser);
      silentOut = gainNode(0); silentOut.connect(ctx.destination);
      setupCapture();
      if (!timerId) timerId = setInterval(tick, 25);
    }
    if (ctx.state === 'suspended' && ctx.resume) {
      try { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ }
    }
    return true;
  };

  A.ready = function () { return !!ctx; };
  A.running = function () { return !!ctx && ctx.state === 'running'; };
  A.now = function () { return ctx ? ctx.currentTime : 0; };
  A.sampleRate = function () { return ctx ? ctx.sampleRate : 48000; };

  /** Output latency estimate in seconds (what you hear lags ctx.currentTime by this much). */
  A.outputLatency = function () {
    if (!ctx) return 0;
    var l = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
    return U.clamp(l, 0, 0.3);
  };

  // Smoothed clock. currentTime advances in audio-callback-sized steps; between steps we
  // extrapolate with performance.now() (capped) and never go backwards.
  var clk = { c: -1, p: 0, last: { rec: 0, play: 0 } };
  /** kind 'rec' = render clock (recording, silent visuals); 'play' = what is audible now. */
  A.clock = function (kind) {
    if (!ctx) return 0;
    var c = ctx.currentTime, p = performance.now();
    if (c !== clk.c) { clk.c = c; clk.p = p; }
    var v = c + Math.min(0.05, (p - clk.p) / 1000);
    if (kind === 'play') v -= A.outputLatency();
    var k = kind === 'play' ? 'play' : 'rec';
    var last = clk.last[k];
    if (v < last && last - v < 0.08) v = last;
    clk.last[k] = v;
    return v;
  };

  A.setVolume = function (v) {
    v = +v;
    A.volume = isFinite(v) ? U.clamp(v, 0, 1) : 0.8;
    if (master) {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(A.volume, ctx.currentTime, 0.03);
    }
  };

  /** Fade the whole mix to silence over `sec` (end of a video export). A.setVolume() restores it. */
  A.fadeMaster = function (sec) {
    if (!master) return;
    var g = master.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + Math.max(0.02, sec || 0.5));
  };

  function tick() {
    if (!ctx) return;
    var now = ctx.currentTime;
    var list = tickers.slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i].tick(now); } catch (e) { removeTicker(list[i]); }
    }
    for (var j = recs.length - 1; j >= 0; j--) {
      if (now > recs[j].c1 + 0.6) recs[j].finish(); // watchdog: blocks stopped arriving
    }
  }
  function removeTicker(t) {
    var i = tickers.indexOf(t);
    if (i >= 0) tickers.splice(i, 1);
  }

  function noiseBuffer(c) {
    c = c || ctx;
    var b = noiseBufs && noiseBufs.get(c);
    if (b) return b;
    var n = Math.floor(c.sampleRate * 2);
    b = c.createBuffer(1, n, c.sampleRate);
    var d = b.getChannelData(0), r = U.rng(1234);
    for (var i = 0; i < n; i++) d[i] = r() * 2 - 1;
    if (noiseBufs) noiseBufs.set(c, b);
    return b;
  }

  /* ------------------------------------------------------------------ */
  /* capture: AudioWorklet (Blob URL) with ScriptProcessor fallback       */
  /* ------------------------------------------------------------------ */

  var WORKLET_SRC = [
    'class DBCapture extends AudioWorkletProcessor {',
    '  constructor() { super(); this.on = false; this.n = 0; this.t = 0; this.b = new Float32Array(1024);',
    '    this.port.onmessage = (e) => { this.on = !!(e.data && e.data.on); if (!this.on) this.n = 0; }; }',
    '  process(inputs) {',
    '    if (!this.on) return true;',
    '    const ch = inputs[0] && inputs[0][0];',
    '    const len = ch ? ch.length : 128;',
    '    for (let i = 0; i < len; i++) {',
    '      if (this.n === 0) this.t = currentTime + i / sampleRate;',
    '      this.b[this.n++] = ch ? ch[i] : 0;',
    '      if (this.n === this.b.length) {',
    '        this.port.postMessage({ t: this.t, d: this.b }, [this.b.buffer]);',
    '        this.b = new Float32Array(1024); this.n = 0;',
    '      }',
    '    }',
    '    return true;',
    '  }',
    '}',
    "registerProcessor('db-capture', DBCapture);",
  ].join('\n');

  function setupCapture() {
    A.captureReady = new Promise(function (resolve) {
      var canWorklet = ctx.audioWorklet && typeof window.AudioWorkletNode === 'function' && window.Blob && window.URL && URL.createObjectURL;
      if (!canWorklet) { fallbackSPN(resolve); return; }
      var url;
      try { url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' })); } catch (e) { fallbackSPN(resolve); return; }
      var done = false;
      var guard = setTimeout(function () { if (!done) { done = true; fallbackSPN(resolve); } }, 4000);
      ctx.audioWorklet.addModule(url).then(function () {
        if (done) return;
        done = true; clearTimeout(guard);
        try {
          capNode = new AudioWorkletNode(ctx, 'db-capture', {
            numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
            channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
          });
          capNode.port.onmessage = function (e) { onBlock(e.data.t, e.data.d); };
          recIn.connect(capNode);
          capNode.connect(silentOut);
          A.captureKind = 'worklet';
          if (capWanted) arm(true);
          resolve(true);
        } catch (err) { fallbackSPN(resolve); }
      }).catch(function () {
        if (done) return;
        done = true; clearTimeout(guard);
        fallbackSPN(resolve);
      });
    });
  }

  function fallbackSPN(resolve) {
    if (!ctx.createScriptProcessor) { A.captureKind = 'none'; resolve(false); return; }
    var N = 1024;
    var spn = ctx.createScriptProcessor(N, 1, 1);
    spn.onaudioprocess = function (e) {
      if (!capOn) return;
      var d = new Float32Array(e.inputBuffer.getChannelData(0));
      // The input block was captured roughly two buffers before its output plays.
      var t = (e.playbackTime || ctx.currentTime + N / ctx.sampleRate) - (2 * N) / ctx.sampleRate;
      onBlock(t, d);
    };
    recIn.connect(spn);
    spn.connect(silentOut);
    capNode = spn;
    A.captureKind = 'script';
    if (capWanted) arm(true); // a take started while the worklet was still loading
    resolve(true);
  }

  function arm(on) {
    capWanted = on;
    if (!capNode) return;
    capOn = on;
    if (capNode.port) capNode.port.postMessage({ on: on });
  }

  function onBlock(t, d) {
    for (var i = recs.length - 1; i >= 0; i--) recs[i].add(t, d);
  }

  /** One recording between two context times. Keeps live per-20ms-frame stats for the waveform. */
  function TakeRec(c0, c1, opts, resolve) {
    var sr = ctx.sampleRate;
    this.c0 = c0; this.c1 = c1; this.sr = sr;
    this.mode = opts.mode || 'mic';
    this.n = Math.max(1, Math.ceil((c1 - c0) * sr));
    this.samples = new Float32Array(this.n);
    this.fl = Math.round(sr * 0.02);
    this.nf = Math.ceil(this.n / this.fl);
    this.sum = new Float64Array(this.nf);
    this.cnt = new Uint32Array(this.nf);
    this.peak = new Float32Array(this.nf);
    this.hi = -1;
    this.gates = [];
    this.done = false;
    this.resolve = resolve;
  }
  TakeRec.prototype.add = function (t, d) {
    if (this.done) return;
    var off = Math.round((t - this.c0) * this.sr), n = this.n, fl = this.fl, s = this.samples;
    var i0 = Math.max(0, -off), i1 = Math.min(d.length, n - off);
    for (var i = i0; i < i1; i++) {
      var j = off + i, v = d[i];
      s[j] = v;
      var f = (j / fl) | 0;
      this.sum[f] += v * v;
      this.cnt[f]++;
      var a = v < 0 ? -v : v;
      if (a > this.peak[f]) this.peak[f] = a;
    }
    if (i1 > i0) this.hi = Math.max(this.hi, ((off + i1 - 1) / fl) | 0);
    if (t + d.length / this.sr >= this.c1) this.finish();
  };
  TakeRec.prototype.frameRms = function (f) {
    var c = this.cnt[f];
    return c ? Math.sqrt(this.sum[f] / c) : 0;
  };
  TakeRec.prototype.finish = function (cancelled) {
    if (this.done) return;
    this.done = true;
    var i = recs.indexOf(this);
    if (i >= 0) recs.splice(i, 1);
    if (!recs.length) arm(false);
    if (this.babble) { this.babble.gate(false, ctx.currentTime); this.babble.stop(ctx.currentTime + 0.05); this.babble = null; }
    if (A._liveRec === this) A._liveRec = null;
    var g = this.gates;
    if (g.length && g[g.length - 1].b == null) g[g.length - 1].b = this.c1;
    if (cancelled) { this.resolve(null); return; }
    // partial = audio blocks went missing (capture not running yet, dropouts, or the tail never
    // arrived): more than ~5% of the 20 ms frames got no samples. The take can't be trusted then.
    var missing = 0;
    for (var f = 0; f < this.nf; f++) if (!this.cnt[f]) missing++;
    this.resolve({
      samples: this.samples, sampleRate: this.sr, t0Ctx: this.c0, t1Ctx: this.c1,
      gates: this.gates.slice(), mode: this.mode, partial: missing > Math.max(3, this.nf * 0.05) || this.hi < this.nf - 3, missing: missing,
    });
  };

  /**
   * Record PCM between ctx times [ctxStart, ctxEnd]. opts = {mode:'mic'|'babble', voice, seed}.
   * Returns a Promise<{samples, sampleRate, t0Ctx, gates, mode}> (null if cancelled) with extra
   * members: rec (live stats), talkDown(), talkUp(), cancel().
   */
  A.startTake = function (ctxStart, ctxEnd, opts) {
    opts = opts || {};
    var rec;
    var p = new Promise(function (resolve) { rec = new TakeRec(ctxStart, ctxEnd, opts, resolve); });
    if (A.captureKind === 'none') { rec.finish(); return p; }
    recs.push(rec);
    arm(true);
    if (rec.mode === 'babble') {
      stopPreview();
      var b = new Babble(opts.voice || {}, { seed: opts.seed, live: true });
      b.node.connect(voiceBus);
      b.node.connect(recIn);
      b.start(Math.max(ctx.currentTime, ctxStart - 0.1));
      b.stopAt = ctxEnd + 0.05;
      rec.babble = b;
      A._liveRec = rec;
      if (A.talking) { // already holding talk when the take starts
        var ga = Math.max(ctx.currentTime, ctxStart);
        b.gate(true, ga);
        rec.gates.push({ a: ga, b: null });
      }
    }
    p.rec = rec;
    p.talkDown = function () { A.talkDown(); };
    p.talkUp = function () { A.talkUp(); };
    p.cancel = function () { rec.finish(true); };
    return p;
  };

  /** Active recorder (for the live waveform), or null. */
  A.liveTake = function () { return recs.length ? recs[0] : null; };

  /* ------------------------------------------------------------------ */
  /* microphone                                                          */
  /* ------------------------------------------------------------------ */

  function classifyMicError(e) {
    var n = (e && e.name) || '';
    if (n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError') return 'denied';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'nodevice';
    if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'busy';
    return 'unknown';
  }

  /** Ask for the microphone. Resolves {ok, error, detail}. Never rejects.
   *  Overlapping calls share one pending request, so there is only ever one live mic stream. */
  var micPending = null;
  A.requestMic = function () {
    if (!A.init()) return Promise.resolve({ ok: false, error: 'noaudio' });
    if (A.hasMic()) { A.useMic(true); return Promise.resolve({ ok: true }); }
    if (micPending) return micPending;
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) {
      return Promise.resolve({ ok: false, error: window.isSecureContext === false ? 'insecure' : 'unsupported' });
    }
    var strict = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };
    var p = md.getUserMedia(strict).catch(function (e) {
      var k = classifyMicError(e);
      if (k === 'denied') throw e;
      return md.getUserMedia({ audio: true });
    }).then(function (stream) {
      if (micStream && micStream !== stream) A.dropMic(); // never leave an older stream wired in
      micStream = stream;
      micSrc = ctx.createMediaStreamSource(stream);
      micConnected = false;
      stream.getAudioTracks().forEach(function (tr) {
        tr.addEventListener('ended', function () {
          if (micStream !== stream) return;
          A.dropMic();
          if (typeof A.onMicLost === 'function') A.onMicLost();
        });
      });
      A.useMic(true);
      return A.captureReady.then(function (ok) {
        return ok ? { ok: true, capture: A.captureKind } : { ok: false, error: 'nocapture' };
      });
    }).catch(function (e) {
      return { ok: false, error: classifyMicError(e), detail: (e && (e.name + ': ' + e.message)) || String(e) };
    }).then(function (r) {
      if (micPending === p) micPending = null;
      return r;
    });
    micPending = p;
    return p;
  };

  A.hasMic = function () {
    if (!micStream) return false;
    var tr = micStream.getAudioTracks();
    return tr.length > 0 && tr[0].readyState === 'live';
  };

  /** Connect (true) or disconnect (false) the mic from the recorder/level input. */
  A.useMic = function (on) {
    if (!micSrc || !recIn) return;
    if (on && !micConnected) { micSrc.connect(recIn); micConnected = true; }
    else if (!on && micConnected) { try { micSrc.disconnect(recIn); } catch (e) { try { micSrc.disconnect(); } catch (e2) { /* */ } } micConnected = false; }
  };

  A.dropMic = function () {
    A.useMic(false);
    if (micStream) micStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* */ } });
    micStream = null; micSrc = null; micConnected = false;
  };

  var lvlBuf = null;
  /** Current input RMS (0..1) of whatever feeds the recorder (mic, or babble synth). */
  A.level = function () {
    if (!analyser) return 0;
    if (!lvlBuf) lvlBuf = new Float32Array(analyser.fftSize);
    if (analyser.getFloatTimeDomainData) analyser.getFloatTimeDomainData(lvlBuf);
    else return 0;
    var s = 0;
    for (var i = 0; i < lvlBuf.length; i++) s += lvlBuf[i] * lvlBuf[i];
    return Math.sqrt(s / lvlBuf.length);
  };

  /** Voicing threshold used by scoring: max(noiseFloor * 3, 0.012). */
  A.threshold = function () { return Math.max(A.noiseFloor * 3, 0.012); };

  /** Measure the noise floor (median RMS over `ms`). Resolves the floor (clamped). */
  A.calibrate = function (ms) {
    ms = ms || 1200;
    return new Promise(function (resolve) {
      var vals = [];
      var id = setInterval(function () { vals.push(A.level()); }, 25);
      setTimeout(function () {
        clearInterval(id);
        vals.sort(function (a, b) { return a - b; });
        var med = vals.length ? vals[(vals.length / 2) | 0] : 0.004;
        A.rawNoiseFloor = med;
        A.noiseFloor = U.clamp(med, 0.0005, 0.02);
        resolve(A.noiseFloor);
      }, ms);
    });
  };

  /* ------------------------------------------------------------------ */
  /* babble synth (guide voices + babble-mode takes)                     */
  /* ------------------------------------------------------------------ */

  // Formants (F1, F2, F3) for a, e, i, o, u, schwa.
  var VOWELS = [[800, 1150, 2800], [430, 1900, 2550], [300, 2250, 3000], [470, 820, 2600], [340, 700, 2400], [600, 1450, 2500]];
  var FGAIN = [1.0, 0.62, 0.3];

  // Per-timbre recipe. level is a makeup gain so every timbre lands near the same loudness.
  var TIMBRES = {
    warm: { wave: 'sawtooth', osc: 1, sub: [1, 0.5, 'sine'], tone: 2200, fs: 0.93, q: 6, vib: [5.2, 0.016], pVar: 0.12, consP: 0.55, cons: 0.22, body: 0.35, level: 0.95 },
    bright: { wave: 'square', osc: 1, fs: 1.16, q: 9, vib: [6.2, 0.022], pVar: 0.2, consP: 0.7, cons: 0.35, body: 0.12, level: 2.05 },
    gruff: { wave: 'sawtooth', osc: 1, sub: [0.5, 0.8, 'sawtooth'], drive: 4, growl: [31, 0.45], tone: 1700, fs: 0.8, q: 5, vib: [4.2, 0.01], pVar: 0.08, consP: 0.6, cons: 0.3, body: 0.45, level: 1.15 },
    robot: { wave: 'square', osc: 1, ring: 72, fs: 1.0, q: 13, steps: true, pVar: 0, consP: 0.45, cons: 0.25, body: 0.15, level: 2.95 },
    squeak: { wave: 'triangle', osc: 1, sub: [2, 0.25, 'sine'], fs: 1.42, q: 10, vib: [9, 0.045], pVar: 0.3, rateMul: 1.15, consP: 0.5, cons: 0.2, body: 0.1, level: 1.85 },
    breathy: { wave: 'triangle', osc: 0.28, breath: 1.4, fs: 1.05, q: 7, vib: [5, 0.014], pVar: 0.1, consP: 0.75, cons: 0.32, body: 0.08, level: 3.0 },
  };
  A.TIMBRES = TIMBRES;

  function driveCurve(k) {
    var n = 1024, c = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    return c;
  }

  /**
   * A babble voice. new Babble(voice, {seed, gain, live}). Output is `node` (connect it yourself).
   * Guide use: say(t0, t1, text). Live use: start(when) + gate(on, when) + stopAt / stop(when).
   */
  function Babble(voice, opts) {
    opts = opts || {};
    var c = opts.ctx || ctx;
    this.c = c;
    voice = voice || {};
    var tb = (this.tb = TIMBRES[voice.timbre] || TIMBRES.warm);
    this.pitch = voice.pitch || 160;
    this.rate = (voice.rate || 6.5) * (tb.rateMul || 1);
    this.rnd = U.rng(opts.seed == null ? U.hash(this.pitch + ':' + voice.timbre) : opts.seed);
    this.fs = tb.fs;
    var srcs = (this.srcs = []);

    var gate = (this.node = c.createGain());
    gate.gain.value = 0;
    var lvl = gainNode(tb.level * (opts.gain == null ? 1 : opts.gain), c);
    lvl.connect(gate);
    var vca = (this.vca = gainNode(0, c));
    vca.connect(lvl);
    var mix = gainNode(1, c);

    var osc = (this.osc = c.createOscillator());
    osc.type = tb.wave;
    osc.frequency.value = this.pitch;
    srcs.push(osc);
    var og = gainNode(tb.osc, c);
    osc.connect(og); og.connect(mix);
    if (tb.sub) {
      var sub = (this.sub = c.createOscillator());
      sub.type = tb.sub[2] || 'sine';
      sub.frequency.value = this.pitch * tb.sub[0];
      var sg = gainNode(tb.sub[1], c);
      sub.connect(sg); sg.connect(mix);
      srcs.push(sub);
    }
    if (tb.vib) {
      var lfo = c.createOscillator();
      lfo.frequency.value = tb.vib[0] * (0.9 + this.rnd() * 0.2);
      var lg = gainNode(this.pitch * tb.vib[1], c);
      lfo.connect(lg); lg.connect(osc.frequency);
      if (this.sub) { var lg2 = gainNode(this.pitch * tb.vib[1] * tb.sub[0], c); lfo.connect(lg2); lg2.connect(this.sub.frequency); }
      srcs.push(lfo);
    }
    var noise = c.createBufferSource();
    noise.buffer = noiseBuffer(c);
    noise.loop = true;
    this.noiseOffset = this.rnd() * 1.5;
    srcs.push(noise);
    if (tb.breath) { var ng = gainNode(tb.breath, c); noise.connect(ng); ng.connect(mix); }

    var chain = mix;
    if (tb.drive) { var ws = c.createWaveShaper(); ws.curve = driveCurve(tb.drive); chain.connect(ws); chain = ws; }
    if (tb.growl) {
      var gg = gainNode(1 - tb.growl[1], c);
      var gl = c.createOscillator(); gl.frequency.value = tb.growl[0];
      var gd = gainNode(tb.growl[1], c);
      gl.connect(gd); gd.connect(gg.gain);
      chain.connect(gg); chain = gg; srcs.push(gl);
    }
    if (tb.ring) {
      var rg = gainNode(0.45, c);
      var ro = c.createOscillator(); ro.type = 'sine'; ro.frequency.value = tb.ring;
      var rd = gainNode(0.55, c);
      ro.connect(rd); rd.connect(rg.gain);
      chain.connect(rg); chain = rg; srcs.push(ro);
    }
    if (tb.tone) {
      var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = tb.tone; lp.Q.value = 0.5;
      chain.connect(lp); chain = lp;
    }
    this.bp = [];
    for (var k = 0; k < 3; k++) {
      var bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = VOWELS[5][k] * this.fs;
      bp.Q.value = tb.q * (1 + k * 0.35);
      var fg = gainNode(FGAIN[k], c);
      chain.connect(bp); bp.connect(fg); fg.connect(vca);
      this.bp.push(bp);
    }
    if (tb.body) {
      var bl = c.createBiquadFilter(); bl.type = 'lowpass'; bl.frequency.value = 520 * this.fs;
      var bg = gainNode(tb.body, c);
      chain.connect(bl); bl.connect(bg); bg.connect(vca);
    }
    var cf = (this.consF = c.createBiquadFilter());
    cf.type = 'bandpass'; cf.frequency.value = 4000; cf.Q.value = 1.1;
    var cg = (this.consG = gainNode(0, c));
    noise.connect(cf); cf.connect(cg); cg.connect(lvl);

    this.started = false;
    this.stopped = false;
    this.stopAt = Infinity;
    this.next = 0;
    this.wordLeft = 0;
  }

  Babble.prototype.start = function (when) {
    if (this.started) return;
    this.started = true;
    var c = this.c;
    when = Math.max(when, c.currentTime);
    for (var i = 0; i < this.srcs.length; i++) {
      var s = this.srcs[i];
      if (s.buffer) s.start(when, this.noiseOffset); else s.start(when);
    }
    this.next = when;
    if (this.c === ctx) tickers.push(this);
  };

  Babble.prototype.stop = function (when) {
    if (this.stopped || !this.started) return;
    this.stopped = true;
    var c = this.c, self = this;
    when = Math.max(when || 0, c.currentTime);
    this.node.gain.setTargetAtTime(0, when, 0.02);
    for (var i = 0; i < this.srcs.length; i++) { try { this.srcs[i].stop(when + 0.15); } catch (e) { /* */ } }
    removeTicker(this);
    this.srcs[0].onended = function () { try { self.node.disconnect(); } catch (e) { /* */ } };
  };

  /** Open/close the output gate (live talk). */
  Babble.prototype.gate = function (on, when) {
    var g = this.node.gain;
    when = Math.max(when || 0, this.c.currentTime);
    g.cancelScheduledValues(when);
    g.setTargetAtTime(on ? 1 : 0, when, on ? 0.006 : 0.025);
  };

  /** Live mode: keep a stream of syllables scheduled ahead of time (word groups of 1-3). */
  Babble.prototype.tick = function (now) {
    if (this.stopped) return;
    var horizon = Math.min(now + 0.14, this.stopAt);
    if (this.next < now) this.next = now;
    while (this.next < horizon) {
      if (this.wordLeft <= 0) {
        this.wordLeft = 1 + ((this.rnd() * 3) | 0);
        if (this.next > now) this.next += (0.25 + this.rnd() * 0.25) / this.rate;
      }
      var dur = (0.8 + this.rnd() * 0.4) / this.rate;
      this.syl(this.next, dur, 0.72 + this.rnd() * 0.28, false, false);
      this.next += dur;
      this.wordLeft--;
    }
    if (now > this.stopAt) this.stop(now);
  };

  /** Schedule one syllable: vowel formants, pitch contour, amplitude envelope, consonant burst. */
  Babble.prototype.syl = function (t, dur, pk, rise, ex) {
    var tb = this.tb, rnd = this.rnd;
    var v = VOWELS[(rnd() * VOWELS.length) | 0];
    for (var k = 0; k < 3; k++) this.bp[k].frequency.setTargetAtTime(v[k] * this.fs, t, 0.012);
    var p0, p1;
    if (tb.steps) {
      p0 = this.pitch * [1, 1.19, 1.5, 0.84][(rnd() * 4) | 0];
      p1 = p0;
    } else {
      p0 = this.pitch * (1 + (rnd() - 0.4) * tb.pVar) * (ex ? 1.12 : 1);
      p1 = rise ? p0 * 1.3 : p0 * (0.91 + rnd() * 0.08);
    }
    var f = this.osc.frequency;
    f.setValueAtTime(p0, t);
    if (p1 !== p0) f.linearRampToValueAtTime(p1, t + dur * 0.9);
    if (this.sub) {
      var sf = this.sub.frequency, m = tb.sub[0];
      sf.setValueAtTime(p0 * m, t);
      if (p1 !== p0) sf.linearRampToValueAtTime(p1 * m, t + dur * 0.9);
    }
    var g = this.vca.gain, a = Math.min(0.02, dur * 0.15);
    pk = Math.min(1.2, pk * (ex ? 1.12 : 1));
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(pk, t + a);
    g.linearRampToValueAtTime(pk * 0.72, t + dur * 0.6);
    g.linearRampToValueAtTime(0, t + dur * 0.92);
    if (rnd() < tb.consP) {
      var cg = this.consG.gain;
      this.consF.frequency.setValueAtTime(1800 + rnd() * 4800, t);
      cg.setValueAtTime(0, t);
      cg.linearRampToValueAtTime(tb.cons * pk, t + 0.006);
      cg.linearRampToValueAtTime(0, t + Math.min(0.05, dur * 0.35));
    }
  };

  /** Guide mode: babble `text` exactly across [t0, t1] (ctx times). */
  Babble.prototype.say = function (t0, t1, text, seed) {
    var plan = A.guidePlan(text, t0, t1, seed);
    this.start(t0 - 0.03);
    this.node.gain.setValueAtTime(1, Math.max(this.c.currentTime, t0 - 0.03));
    for (var i = 0; i < plan.length; i++) {
      var s = plan[i];
      this.syl(s.t, s.dur, s.pk, s.rise, s.ex);
    }
    this.stopAt = t1 + 0.1;
    removeTicker(this); // fully pre-scheduled
    this.stop(t1 + 0.1);
  };

  function wordSyllables(w) {
    var core = w.toLowerCase().replace(/[0-9]+/g, function (m) { return ' x'.repeat(Math.max(2, m.length)); });
    var parts = core.match(/[a-z']+/g) || [];
    var n = 0;
    for (var i = 0; i < parts.length; i++) {
      var k = (parts[i].replace(/e$/, '').match(/[aeiouy]+/g) || []).length;
      n += Math.max(1, k);
    }
    return Math.max(1, Math.min(n, 6));
  }

  /**
   * Deterministic syllable plan for a line spread over [t0, t1]:
   * [{t, dur, pk, rise, ex, w (word index)}]. Used by the guide babble AND by the game for rehearse mouths.
   */
  A.guidePlan = function (text, t0, t1, seed) {
    var words = String(text || '...').split(/\s+/).filter(Boolean);
    if (!words.length) words = ['...'];
    var rnd = U.rng(seed == null ? U.hash(text) : seed);
    var info = words.map(function (w) {
      return {
        n: wordSyllables(w),
        pause: /(\.\.\.|…)$/.test(w) ? 2.4 : /[.,;:!?]$/.test(w) ? 1.5 : /-$/.test(w) ? 0.3 : 1,
        q: /\?/.test(w), ex: /!/.test(w),
      };
    });
    var units = 0;
    info.forEach(function (w, k) { units += w.n; if (k < info.length - 1) units += 0.3 * w.pause; });
    var u = (t1 - t0) / Math.max(1, units), t = t0, out = [];
    info.forEach(function (w, k) {
      for (var j = 0; j < w.n; j++) {
        var last = j === w.n - 1;
        out.push({ t: t, dur: u, pk: 0.68 + rnd() * 0.3, rise: last && w.q, ex: w.ex, w: k });
        t += u;
      }
      if (k < info.length - 1) t += 0.3 * w.pause * u;
    });
    return out;
  };

  /** Mouth openness 0..1 at time x for a guide plan (matches the babble envelope). */
  A.planMouth = function (plan, x) {
    for (var i = 0; i < plan.length; i++) {
      var s = plan[i];
      if (x >= s.t && x < s.t + s.dur) {
        var k = (x - s.t) / s.dur;
        var e = k < 0.12 ? k / 0.12 : k < 0.6 ? 1 - (k - 0.12) * 0.55 : Math.max(0, 0.74 * (1 - (k - 0.6) / 0.32));
        return U.clamp(e * s.pk);
      }
    }
    return 0;
  };

  /** Public factory: a babble controller {start(when), stop(when), gate(on,when), say(t0,t1,text), node}. */
  A.babble = function (voice, opts) {
    if (!A.init()) return null;
    return new Babble(voice, opts);
  };
  A.Babble = Babble;

  // ---- live talk (Babble mode) ----
  var preview = null;
  function stopPreview() {
    if (preview) { preview.gate(false, ctx.currentTime); preview.stop(ctx.currentTime + 0.12); preview = null; }
  }
  A.talking = false;
  /** Hold-to-talk down. During a babble take this opens the take's gate (and logs it); otherwise previews the voice. */
  A.talkDown = function (voice) {
    if (!A.init()) return;
    if (A.talking) return;
    A.talking = true;
    var now = ctx.currentTime;
    var rec = A._liveRec;
    if (rec && rec.babble && !rec.done) {
      rec.babble.gate(true, now);
      rec.gates.push({ a: now, b: null });
      return;
    }
    stopPreview();
    preview = new Babble(voice || {}, { seed: (Math.random() * 1e9) | 0, live: true });
    preview.node.connect(voiceBus);
    preview.node.connect(recIn);
    preview.start(now);
    preview.gate(true, now);
  };
  A.talkUp = function () {
    if (!A.talking) return;
    A.talking = false;
    if (!ctx) return;
    var now = ctx.currentTime;
    var rec = A._liveRec;
    if (rec && rec.babble && !rec.done) {
      rec.babble.gate(false, now);
      var g = rec.gates[rec.gates.length - 1];
      if (g && g.b == null) g.b = now;
      return;
    }
    stopPreview();
  };

  /** Schedule a rehearsal: guide babble for every line + sfx, scene time fromT at ctx time ctxStart. */
  A.scheduleGuide = function (scene, fromT, ctxStart) {
    var handles = [], srcs = [];
    if (!A.init()) return { stop: function () {} };
    scene.lines.forEach(function (L, i) {
      if (L.start < fromT - 0.01) return;
      var cast = scene.cast[L.who];
      var b = new Babble(cast ? cast.voice : {}, { seed: U.hash(scene.id + ':' + i) });
      b.node.connect(voiceBus);
      b.say(ctxStart + (L.start - fromT), ctxStart + (L.end - fromT), L.text, U.hash(scene.id + ':plan:' + i));
      handles.push(b);
    });
    (scene.sfx || []).forEach(function (fx) {
      if (fx.t < fromT) return;
      var s = A.sfx(fx.type, ctxStart + (fx.t - fromT));
      if (s) srcs.push(s);
    });
    return {
      stop: function () {
        var now = ctx.currentTime;
        handles.forEach(function (b) {
          if (!b.started) { b.started = true; b.stopped = true; return; }
          b.node.gain.cancelScheduledValues(now);
          b.node.gain.setTargetAtTime(0, now, 0.02);
          b.stopped = false; b.stop(now);
        });
        srcs.forEach(function (s) { try { s.stop(now + 0.05); } catch (e) { /* */ } });
      },
    };
  };

  /* ------------------------------------------------------------------ */
  /* music beds                                                          */
  /* ------------------------------------------------------------------ */

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  /** One synth note. o: {type, gain, a, shape:'pluck'|'pad', r, lp, lpEnd, lpTime, q, detune, vib:[rate,hz]} */
  function note(dest, t, f, dur, o) {
    var c = dest.context;
    var osc = c.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(f, t);
    if (o.detune) osc.detune.setValueAtTime(o.detune, t);
    var head = osc, extra = [];
    if (o.lp) {
      var fl = c.createBiquadFilter();
      fl.type = 'lowpass'; fl.Q.value = o.q || 0.7;
      fl.frequency.setValueAtTime(o.lp, t);
      if (o.lpEnd) fl.frequency.exponentialRampToValueAtTime(o.lpEnd, t + (o.lpTime || dur));
      osc.connect(fl); head = fl;
    }
    if (o.vib) {
      var lfo = c.createOscillator(); lfo.frequency.value = o.vib[0];
      var lg = c.createGain(); lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(o.vib[1], t + Math.min(0.3, dur * 0.6));
      lfo.connect(lg); lg.connect(osc.frequency); extra.push(lfo);
    }
    var g = c.createGain();
    head.connect(g); g.connect(dest);
    var a = o.a || 0.004, pk = o.gain || 0.1, end;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pk, t + a);
    if (o.shape === 'pad') {
      var r = o.r || 0.3;
      g.gain.setValueAtTime(pk, t + Math.max(a, dur));
      g.gain.linearRampToValueAtTime(0, t + Math.max(a, dur) + r);
      end = t + Math.max(a, dur) + r;
    } else {
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
      end = t + a + dur;
    }
    osc.start(t); osc.stop(end + 0.03);
    extra.forEach(function (x) { x.start(t); x.stop(end + 0.03); });
    osc.onended = function () { try { g.disconnect(); } catch (e) { /* */ } };
    return osc;
  }

  function noiseHit(dest, t, dur, o) {
    var c = dest.context;
    var s = c.createBufferSource();
    s.buffer = noiseBuffer(c);
    var f = c.createBiquadFilter();
    f.type = o.type || 'bandpass'; f.frequency.value = o.f || 3000; f.Q.value = o.q || 0.7;
    var g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.gain || 0.05, t + (o.a || 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, ((t * 7.31) % 1.7)); s.stop(t + dur + 0.02);
    s.onended = function () { try { g.disconnect(); } catch (e) { /* */ } };
    return s;
  }

  function organ(dest, t, f, dur, gain) {
    [[1, 1], [2, 0.5], [3, 0.28], [4, 0.16], [6, 0.06]].forEach(function (p) {
      note(dest, t, f * p[0], dur, { type: 'sine', gain: gain * p[1], a: 0.18, shape: 'pad', r: 0.45 });
    });
  }

  function addDelay(m, time, fb, wet) {
    var c = m.out.context;
    var d = c.createDelay(2.0); d.delayTime.value = time;
    var f = c.createGain(); f.gain.value = fb;
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    var w = c.createGain(); w.gain.value = wet;
    m.send = c.createGain(); m.send.gain.value = 1;
    m.send.connect(d); d.connect(lp); lp.connect(f); f.connect(d); lp.connect(w); w.connect(m.out);
    m.send.connect(m.out);
  }

  function rr(i, seed) { return U.rand1(i, seed); }

  var MUSIC = {
    // Dramatic daytime-drama organ: Dm - Bb - Gm - A, vibes answering.
    soap: {
      level: 0.85,
      bpm: 66,
      init: function (m) {
        var c = m.out.context;
        var trem = c.createGain(); trem.gain.value = 0.85;
        var lfo = c.createOscillator(); lfo.frequency.value = 5.6;
        var d = c.createGain(); d.gain.value = 0.15;
        lfo.connect(d); d.connect(trem.gain); lfo.start(); m.nodes.push(lfo);
        trem.connect(m.out);
        m.organ = trem;
      },
      step: function (m, i, t) {
        var s16 = i % 16, bar = Math.floor(i / 16) % 4, sd = m.sd;
        var CH = [[62, 65, 69], [58, 62, 65], [55, 58, 62], [57, 61, 64]];
        var ch = CH[bar];
        if (s16 === 0) {
          ch.forEach(function (n) { organ(m.organ, t, mtof(n), 16 * sd - 0.1, 0.018); });
          note(m.out, t, mtof(ch[0] - 24), 16 * sd * 0.9, { type: 'triangle', gain: 0.07, a: 0.08, shape: 'pad', r: 0.5 });
        }
        if ((s16 === 0 || s16 === 6 || s16 === 10 || (s16 === 13 && bar % 2)) && rr(i % 64, 31) < 0.8) {
          var nn = ch[(rr(i % 64, 32) * 3) | 0] + 12;
          note(m.out, t, mtof(nn), 1.3, { type: 'sine', gain: 0.035 });
          note(m.out, t, mtof(nn) * 4, 0.25, { type: 'sine', gain: 0.006 });
        }
      },
    },
    // Spacey arpeggiator over Am7 - Fmaj7 - Cmaj7 - G6, pads and a soft pulse bass.
    space: {
      level: 2.0,
      bpm: 104,
      init: function (m) { addDelay(m, 3 * m.sd, 0.38, 0.32); },
      step: function (m, i, t) {
        var s16 = i % 16, bar = Math.floor(i / 16) % 4, sd = m.sd;
        var CH = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 64]];
        var ch = CH[bar], tones = ch.concat(ch.map(function (n) { return n + 12; }));
        var PAT = [0, 1, 2, 3, 4, 3, 2, 1];
        var n = tones[PAT[s16 % 8] + (s16 >= 8 ? 1 : 0)] + 12;
        note(m.send, t, mtof(n), sd * 0.9, { type: 'sawtooth', gain: 0.016, lp: 2800, lpEnd: 450, lpTime: 0.16, q: 5 });
        if (s16 === 0 && bar % 2 === 0) {
          [ch[0] - 12, ch[2] - 12, ch[3]].forEach(function (p, k) {
            note(m.out, t, mtof(p), 32 * sd - 0.6, { type: 'sawtooth', gain: 0.009, a: 0.9, shape: 'pad', r: 1.2, lp: 900, detune: k % 2 ? 8 : -8 });
          });
        }
        if (s16 % 8 === 0) note(m.out, t, mtof(ch[0] - 24), 0.5, { type: 'sine', gain: 0.09, a: 0.01 });
        if (rr(i % 64, 77) < 0.05) note(m.send, t, mtof(ch[(rr(i, 78) * 4) | 0] + 36), 0.2, { type: 'sine', gain: 0.012 });
      },
    },
    // Gentle pastoral: soft pads, a breathy flute-ish melody in C pentatonic, the odd bird.
    nature: {
      level: 1.0,
      bpm: 80,
      init: function (m) { addDelay(m, 4 * m.sd, 0.25, 0.22); },
      step: function (m, i, t) {
        var s16 = i % 16, bar = Math.floor(i / 16) % 4, sd = m.sd, li = i % 64;
        var CH = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
        var ch = CH[bar];
        if (s16 === 0) {
          ch.forEach(function (n) { note(m.out, t, mtof(n), 16 * sd - 0.2, { type: 'sine', gain: 0.016, a: 0.6, shape: 'pad', r: 0.9 }); });
          note(m.out, t, mtof(ch[0] - 12), 16 * sd - 0.2, { type: 'triangle', gain: 0.03, a: 0.4, shape: 'pad', r: 0.8 });
        }
        if (s16 % 2 === 0) {
          var k = li / 2;
          if (rr(k, 51) < (s16 % 8 === 0 ? 0.6 : 0.3)) {
            var SC = [72, 74, 76, 79, 81, 84];
            var p = s16 % 8 === 0 ? ch[(rr(k, 53) * 3) | 0] + 12 : SC[(rr(k, 54) * SC.length) | 0];
            var len = (1 + ((rr(k, 52) * 3) | 0)) * 2 * sd;
            note(m.send, t, mtof(p), len, { type: 'sine', gain: 0.04, a: 0.06, shape: 'pad', r: 0.18, vib: [5.2, 4] });
            note(m.send, t, mtof(p) * 2, len, { type: 'sine', gain: 0.005, a: 0.08, shape: 'pad', r: 0.15 });
            noiseHit(m.out, t, 0.08, { f: 2400, q: 1.5, gain: 0.006 });
          }
        }
        if (rr(i % 128, 61) < 0.03) {
          note(m.out, t, 2900, 0.05, { type: 'sine', gain: 0.01 });
          note(m.out, t + 0.07, 3500, 0.05, { type: 'sine', gain: 0.009 });
        }
      },
    },
    // Late-night noir: walking bass, brushed snare (swung), Rhodes-ish comping.
    noir: {
      level: 1.5,
      bpm: 92,
      step: function (m, i, t) {
        var s16 = i % 16, bar = Math.floor(i / 16) % 4, sd = m.sd;
        var ROOT = [36, 41, 38, 43];
        var CH = [[60, 63, 67, 70], [56, 60, 63, 65], [56, 59, 62, 65], [55, 59, 62, 65]];
        var swing = s16 % 4 === 2 ? sd * 0.66 : 0;
        if (s16 % 4 === 0) {
          var beat = s16 / 4, r = ROOT[bar], nx = ROOT[(bar + 1) % 4];
          var walk = [r, r + (bar % 2 ? 3 : 7), r + (bar % 2 ? 7 : 10), nx + (nx > r ? -1 : 1)][beat];
          note(m.out, t, mtof(walk), 0.42, { type: 'triangle', gain: 0.15, a: 0.006, lp: 900, lpEnd: 300, lpTime: 0.4 });
        }
        if (s16 % 2 === 0) {
          var acc = s16 === 4 || s16 === 12;
          noiseHit(m.out, t + swing, acc ? 0.22 : 0.06, { f: 5200, q: 0.6, gain: acc ? 0.03 : 0.014, a: acc ? 0.03 : 0.002 });
        }
        if (s16 === 0 || (s16 === 6 && rr(i % 64, 71) < 0.7)) {
          CH[bar].forEach(function (n) {
            note(m.out, t + (s16 === 6 ? swing : 0), mtof(n), 1.4, { type: 'sine', gain: 0.022 });
            note(m.out, t + (s16 === 6 ? swing : 0), mtof(n) * 2, 0.6, { type: 'triangle', gain: 0.004 });
          });
        }
      },
    },
    // Bouncy cooking-show oom-pah with staccato melody and woodblock.
    cooking: {
      level: 2.2,
      bpm: 126,
      step: function (m, i, t) {
        var s16 = i % 16, bar = Math.floor(i / 16) % 4, sd = m.sd, li = i % 64;
        var ROOT = [36, 41, 43, 36];
        var CH = [[60, 64, 67], [60, 65, 69], [59, 62, 67], [60, 64, 67]];
        if (s16 === 0 || s16 === 8) note(m.out, t, mtof(ROOT[bar] + (s16 === 8 ? 7 : 0)), 0.16, { type: 'triangle', gain: 0.14 });
        if (s16 === 4 || s16 === 12) CH[bar].forEach(function (n) { note(m.out, t, mtof(n), 0.07, { type: 'square', gain: 0.012, lp: 2200 }); });
        if (s16 % 2 === 0) {
          var k = li / 2;
          if (rr(k, 81) < 0.55) {
            var SC = [72, 74, 76, 77, 79, 81, 83, 84];
            var p = s16 % 8 === 0 ? CH[bar][(rr(k, 82) * 3) | 0] + 12 : SC[(rr(k, 83) * SC.length) | 0];
            note(m.out, t, mtof(p), 0.1, { type: 'triangle', gain: 0.045 });
            note(m.out, t, mtof(p) * 2, 0.06, { type: 'sine', gain: 0.008 });
          }
        }
        if (s16 % 4 === 2 && rr(li, 85) < 0.7) noiseHit(m.out, t, 0.035, { f: 1900, q: 9, gain: 0.07 });
      },
    },
    // Fantasy: plucked lute arpeggios over a drone, with a bell now and then.
    fantasy: {
      level: 1.1,
      bpm: 80,
      init: function (m) { addDelay(m, 3 * m.sd, 0.3, 0.25); },
      step: function (m, i, t) {
        var s16 = i % 16, bar = Math.floor(i / 16) % 4, sd = m.sd;
        var CH = [[50, 57, 62, 65], [48, 55, 60, 64], [46, 53, 58, 62], [48, 55, 60, 64]];
        var ch = CH[bar];
        if (s16 % 2 === 0) {
          var PAT = [0, 1, 2, 3, 2, 1, 2, 3];
          var n = ch[PAT[(s16 / 2) % 8]] + 12;
          note(m.send, t, mtof(n), 0.55, { type: 'sawtooth', gain: 0.026, lp: 3400, lpEnd: 380, lpTime: 0.28, q: 2 });
        }
        if (s16 === 0 && bar % 2 === 0) {
          note(m.out, t, mtof(38), 32 * sd - 0.5, { type: 'sine', gain: 0.05, a: 0.8, shape: 'pad', r: 1 });
          note(m.out, t, mtof(45), 32 * sd - 0.5, { type: 'triangle', gain: 0.018, a: 0.8, shape: 'pad', r: 1 });
        }
        if (s16 === 0 && bar === 0) {
          note(m.send, t, mtof(86), 2.4, { type: 'sine', gain: 0.02 });
          note(m.send, t, mtof(86) * 2.76, 1.2, { type: 'sine', gain: 0.006 });
        }
      },
    },
  };
  A.MUSIC = MUSIC;

  var music = null;

  function makeMusic(style, dest) {
    var def = MUSIC[style];
    if (!def) return null;
    var c = dest.context;
    var m = { style: style, def: def, sd: 60 / def.bpm / 4, nodes: [] };
    m.out = c.createGain();
    m.out.gain.value = 1;
    m.lvl = c.createGain();
    m.lvl.gain.value = def.level || 1;
    m.out.connect(m.lvl);
    m.lvl.connect(dest);
    m.send = m.out;
    if (def.init) def.init(m);
    return m;
  }

  /** Start a looping procedural bed. Scene time sceneT plays at ctx time ctxStart. */
  A.startMusic = function (style, sceneT, ctxStart) {
    A.stopMusic();
    if (!A.init() || !MUSIC[style]) return;
    var m = makeMusic(style, musicBus);
    var now = ctx.currentTime;
    ctxStart = ctxStart == null ? now : ctxStart;
    sceneT = sceneT || 0;
    m.out.gain.setValueAtTime(0, Math.max(now, ctxStart - 0.01));
    m.out.gain.linearRampToValueAtTime(1, Math.max(now, ctxStart) + 0.5);
    var first = Math.ceil(Math.max(0, sceneT) / m.sd - 1e-6);
    m.i = first;
    m.t = ctxStart + (first * m.sd - sceneT);
    m.stopAt = Infinity;
    m.tick = function (now2) {
      while (m.t < now2 + 0.2 && m.t < m.stopAt) {
        if (m.t >= now2 - 0.02) m.def.step(m, m.i, m.t);
        m.i++; m.t += m.sd;
      }
    };
    tickers.push(m);
    m.tick(now);
    music = m;
  };

  A.stopMusic = function (when) {
    if (!music || !ctx) return;
    var m = music;
    music = null;
    var w = Math.max(when || 0, ctx.currentTime);
    m.stopAt = w;
    m.out.gain.cancelScheduledValues(w);
    m.out.gain.setTargetAtTime(0, w, 0.18);
    setTimeout(function () {
      removeTicker(m);
      m.nodes.forEach(function (n) { try { n.stop(); } catch (e) { /* */ } });
      try { m.out.disconnect(); m.lvl.disconnect(); } catch (e) { /* */ }
    }, Math.max(0, (w - ctx.currentTime) * 1000) + 1600);
    musicBus.gain.cancelScheduledValues(0);
    musicBus.gain.setValueAtTime(MUSIC_BASE, ctx.currentTime);
  };

  /** Duck the music under a voice between ctx times a and b. */
  A.duckMusic = function (a, b) {
    if (!musicBus) return;
    var g = musicBus.gain;
    g.setTargetAtTime(MUSIC_BASE * 0.45, Math.max(ctx.currentTime, a - 0.12), 0.06);
    g.setTargetAtTime(MUSIC_BASE, b, 0.25);
  };

  /* ------------------------------------------------------------------ */
  /* sfx (rendered once into buffers with plain JS DSP)                  */
  /* ------------------------------------------------------------------ */

  function svf() {
    var low = 0, band = 0;
    return function (x, fc, q, sr, mode) {
      var f = 2 * Math.sin(Math.PI * Math.min(fc, sr / 6.5) / sr);
      low += f * band;
      var high = x - low - q * band;
      band += f * high;
      return mode === 0 ? low : mode === 2 ? high : band;
    };
  }

  function normalize(d, peak) {
    var m = 0;
    for (var i = 0; i < d.length; i++) { var a = Math.abs(d[i]); if (a > m) m = a; }
    if (m > 0) { var k = (peak || 0.8) / m; for (var j = 0; j < d.length; j++) d[j] *= k; }
    var fade = Math.min(d.length, 256);
    for (var z = 0; z < fade; z++) d[d.length - 1 - z] *= z / fade;
    return d;
  }

  var GEN = {
    thud: function (sr) {
      var n = (0.5 * sr) | 0, d = new Float32Array(n), r = U.rng(1), ph = 0, lp = svf();
      for (var i = 0; i < n; i++) {
        var t = i / sr, f = 42 + 90 * Math.exp(-t * 16);
        ph += (2 * Math.PI * f) / sr;
        d[i] = Math.sin(ph) * Math.exp(-t * 8) + lp(r() * 2 - 1, 900, 1, sr, 0) * Math.exp(-t * 50) * 0.8;
      }
      return normalize(d, 0.85);
    },
    whoosh: function (sr) {
      var D = 0.75, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(2), f1 = svf(), f2 = svf();
      for (var i = 0; i < n; i++) {
        var t = i / sr, k = t / D, s = Math.sin(Math.PI * k);
        var fc = 250 + 2600 * s * s;
        var x = r() * 2 - 1;
        d[i] = (f1(x, fc, 0.8, sr, 1) + 0.5 * f2(x, fc * 1.6, 1.2, sr, 1)) * Math.pow(s, 1.6);
      }
      return normalize(d, 0.7);
    },
    crash: function (sr) {
      var D = 1.4, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(3), hp = svf(), ph = 0;
      var pings = [];
      for (var p = 0; p < 9; p++) pings.push({ f: 2100 + r() * 4600, t0: r() * 0.35, a: 0.15 + r() * 0.2, ph: 0 });
      for (var i = 0; i < n; i++) {
        var t = i / sr;
        var v = hp(r() * 2 - 1, 2600, 0.7, sr, 2) * Math.exp(-t * 4.2) * (t < 0.003 ? t / 0.003 : 1);
        ph += (2 * Math.PI * 85) / sr;
        v += Math.sin(ph) * Math.exp(-t * 22) * 0.9;
        for (var q = 0; q < pings.length; q++) {
          var P = pings[q];
          if (t >= P.t0) { P.ph += (2 * Math.PI * P.f) / sr; v += Math.sin(P.ph) * P.a * Math.exp(-(t - P.t0) * 9); }
        }
        d[i] = v;
      }
      return normalize(d, 0.8);
    },
    ding: function (sr) {
      var D = 2.0, n = (D * sr) | 0, d = new Float32Array(n);
      var P = [[1, 1, 2.2], [2.0, 0.28, 3.2], [2.76, 0.4, 4], [5.4, 0.14, 7]];
      for (var i = 0; i < n; i++) {
        var t = i / sr, v = 0;
        for (var k = 0; k < P.length; k++) v += Math.sin(2 * Math.PI * 1318.5 * P[k][0] * t) * P[k][1] * Math.exp(-t * P[k][2]);
        d[i] = v * Math.min(1, t / 0.002);
      }
      return normalize(d, 0.6);
    },
    boing: function (sr) {
      var D = 0.95, n = (D * sr) | 0, d = new Float32Array(n), ph = 0;
      for (var i = 0; i < n; i++) {
        var t = i / sr;
        var f = 150 * (1 + 0.55 * Math.exp(-t * 3.2) * Math.sin(2 * Math.PI * 9.5 * t)) * (1 + t * 0.9);
        ph += (2 * Math.PI * f) / sr;
        d[i] = (Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.15 * Math.sin(3 * ph)) * Math.exp(-t * 3) * Math.min(1, t / 0.004);
      }
      return normalize(d, 0.75);
    },
    thunder: function (sr) {
      var D = 3.4, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(5), b = 0, lp = svf(), hp = svf();
      for (var i = 0; i < n; i++) {
        var t = i / sr, w = r() * 2 - 1;
        b = b * 0.985 + w * 0.15;
        var rumble = lp(b, 160 + 120 * U.noise1(t * 3, 9), 0.9, sr, 0);
        var env = (1 - Math.exp(-t * 7)) * Math.exp(-t * 0.85) * (0.55 + 0.45 * U.noise1(t * 6, 4));
        var crack = hp(w, 1800, 0.8, sr, 2) * Math.exp(-t * 11) * (t < 0.45 ? 1 : 0) * (0.6 + 0.4 * U.noise1(t * 60, 2));
        d[i] = rumble * env * 3 + crack * 0.6;
      }
      return normalize(d, 0.9);
    },
    zap: function (sr) {
      var D = 0.42, n = (D * sr) | 0, d = new Float32Array(n), ph = 0, r = U.rng(6);
      for (var i = 0; i < n; i++) {
        var t = i / sr, f = 1700 * Math.exp(-t * 9) + 110;
        ph += f / sr;
        var saw = (ph % 1) * 2 - 1, sq = (ph * 2.01) % 1 < 0.5 ? 1 : -1;
        d[i] = (saw * 0.6 + sq * 0.3 + (r() * 2 - 1) * 0.15) * Math.exp(-t * 6.5) * Math.min(1, t / 0.002);
      }
      return normalize(d, 0.55);
    },
    pop: function (sr) {
      var D = 0.14, n = (D * sr) | 0, d = new Float32Array(n), ph = 0;
      for (var i = 0; i < n; i++) {
        var t = i / sr, f = 950 * Math.exp(-t * 32) + 240;
        ph += (2 * Math.PI * f) / sr;
        d[i] = Math.sin(ph) * Math.exp(-t * 38) * Math.min(1, t / 0.0015);
      }
      return normalize(d, 0.7);
    },
    alarm: function (sr) {
      var D = 1.35, n = (D * sr) | 0, d = new Float32Array(n), ph = 0, lp = svf();
      for (var i = 0; i < n; i++) {
        var t = i / sr, f = Math.floor(t / 0.17) % 2 ? 660 : 880;
        ph += f / sr;
        var sq = ph % 1 < 0.5 ? 1 : -1;
        d[i] = lp(sq, 2400, 0.9, sr, 0) * Math.min(1, t / 0.01) * Math.min(1, (D - t) / 0.08);
      }
      return normalize(d, 0.45);
    },
    splash: function (sr) {
      var D = 1.0, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(7), bp = svf();
      var drops = [];
      for (var k = 0; k < 9; k++) drops.push({ t0: 0.08 + r() * 0.7, f: 1100 + r() * 1600, ph: 0 });
      for (var i = 0; i < n; i++) {
        var t = i / sr;
        var v = bp(r() * 2 - 1, 1600 - 900 * Math.min(1, t / 0.6), 0.7, sr, 1) * Math.exp(-t * 4.5) * Math.min(1, t / 0.01);
        for (var q = 0; q < drops.length; q++) {
          var P = drops[q], dt = t - P.t0;
          if (dt >= 0 && dt < 0.04) { P.ph += (2 * Math.PI * P.f * (1 + dt * 12)) / sr; v += Math.sin(P.ph) * 0.25 * (1 - dt / 0.04); }
        }
        d[i] = v;
      }
      return normalize(d, 0.75);
    },
    sizzle: function (sr) {
      var D = 1.7, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(8), hp = svf();
      for (var i = 0; i < n; i++) {
        var t = i / sr, w = r() * 2 - 1;
        var crackle = r() < 0.0035 ? (r() * 2 - 1) * 3 : 0;
        var env = Math.min(1, t / 0.08) * Math.min(1, (D - t) / 0.4) * (0.6 + 0.4 * U.noise1(t * 14, 3));
        d[i] = (hp(w, 3800, 0.7, sr, 2) * 0.7 + crackle) * env;
      }
      return normalize(d, 0.5);
    },
    door: function (sr) {
      var D = 1.15, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(9), ph = 0, bp = svf(), bp2 = svf(), ph2 = 0, lp = svf();
      for (var i = 0; i < n; i++) {
        var t = i / sr, v = 0;
        if (t < 0.7) {
          var f = 38 + 30 * U.noise1(t * 5, 6);
          ph += f / sr;
          var pulse = ph % 1 < 0.08 ? 1 : 0;
          v = (bp(pulse, 820 + 200 * U.noise1(t * 3, 2), 0.06, sr, 1) * 0.5 + bp2(pulse, 1700, 0.1, sr, 1) * 0.25) * Math.min(1, t / 0.05) * Math.min(1, (0.7 - t) / 0.1);
        }
        if (t >= 0.74) {
          var u = t - 0.74;
          ph2 += (2 * Math.PI * (60 + 50 * Math.exp(-u * 20))) / sr;
          v += Math.sin(ph2) * Math.exp(-u * 9) * 1.4 + lp(r() * 2 - 1, 700, 1, sr, 0) * Math.exp(-u * 30) * 1.2;
        }
        d[i] = v;
      }
      return normalize(d, 0.8);
    },
    // ---- internal (not scene sfx) ----
    applause: function (sr) {
      var D = 4.6, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(11), b = 0, lp = svf();
      for (var c = 0; c < 340; c++) {
        var t0 = Math.pow(r(), 1.35) * (D - 0.3);
        var dens = Math.min(1, t0 / 0.35) * (t0 > 2.6 ? Math.max(0, 1 - (t0 - 2.6) / 1.7) : 1);
        if (r() > dens) continue;
        var f = 800 + r() * 1700, q = 0.9 + r() * 0.8, a = 0.4 + r() * 0.6, flt = svf();
        var start = (t0 * sr) | 0, len = (0.03 * sr) | 0;
        for (var i = 0; i < len && start + i < n; i++) {
          d[start + i] += flt(r() * 2 - 1, f, q, sr, 1) * a * Math.exp(-i / (0.006 * sr));
        }
      }
      for (var j = 0; j < n; j++) {
        var t = j / sr;
        b = b * 0.99 + (r() * 2 - 1) * 0.05;
        d[j] += lp(b, 600, 1, sr, 0) * 0.5 * Math.min(1, t / 0.4) * Math.max(0, Math.min(1, (D - t) / 1.8));
      }
      return normalize(d, 0.7);
    },
    stamp: function (sr) {
      var D = 0.22, n = (D * sr) | 0, d = new Float32Array(n), r = U.rng(12), ph = 0, bp = svf();
      for (var i = 0; i < n; i++) {
        var t = i / sr;
        ph += (2 * Math.PI * (70 + 120 * Math.exp(-t * 40))) / sr;
        d[i] = Math.sin(ph) * Math.exp(-t * 24) + bp(r() * 2 - 1, 1500, 0.8, sr, 1) * Math.exp(-t * 70) * 1.4;
      }
      return normalize(d, 0.7);
    },
    click: function (sr) {
      var n = (0.03 * sr) | 0, d = new Float32Array(n), ph = 0;
      for (var i = 0; i < n; i++) { var t = i / sr; ph += (2 * Math.PI * (1800 - t * 20000)) / sr; d[i] = Math.sin(ph) * Math.exp(-t * 220); }
      return normalize(d, 0.5);
    },
  };
  A.SFX_GEN = GEN;

  function sfxBuffer(type) {
    if (!GEN[type]) return null;
    var key = type + '@' + ctx.sampleRate;
    if (!sfxCache[key]) {
      var data = GEN[type](ctx.sampleRate);
      var b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      if (b.copyToChannel) b.copyToChannel(data, 0); else b.getChannelData(0).set(data);
      sfxCache[key] = b;
    }
    return sfxCache[key];
  }

  /** Play a synthesized one-shot. type in DB.SFX_TYPES (+ 'applause','stamp','click'). */
  A.sfx = function (type, when, gain) {
    if (!A.init()) return null;
    var b = sfxBuffer(type);
    if (!b) return null;
    var s = ctx.createBufferSource();
    s.buffer = b;
    var g = gainNode(gain == null ? 0.9 : gain);
    s.connect(g); g.connect(sfxBus);
    s.start(Math.max(ctx.currentTime, when || 0));
    s.onended = function () { try { g.disconnect(); } catch (e) { /* */ } };
    return s;
  };

  /** Warm the sfx cache (call once after init so the first premiere doesn't stutter). */
  A.prewarm = function () {
    if (!ctx) return;
    DB.SFX_TYPES.concat(['applause', 'stamp', 'click']).forEach(function (t) { sfxBuffer(t); });
  };

  A.applause = function (when) { return A.sfx('applause', when, 0.85); };
  A.stamp = function (when) { return A.sfx('stamp', when, 0.6); };
  A.click = function () { if (ctx && ctx.state === 'running' && !recs.length) A.sfx('click', 0, 0.18); };

  /** Soft countdown tick (hi = final tick). Returns the oscillator (stop() it to cancel), or null. */
  A.beep = function (when, hi) {
    if (!A.init()) return null;
    var t = Math.max(ctx.currentTime, when || 0);
    return note(sfxBus, t, hi ? 1320 : 990, 0.06, { type: 'sine', gain: 0.07, a: 0.003 });
  };

  /** "NOW SHOWING" brass sting. Returns its source nodes (stop() them to cut it short). */
  A.sting = function (when) {
    if (!A.init()) return [];
    var t = Math.max(ctx.currentTime, when || 0), nodes = [];
    var hits = [[0, [60, 64, 67], 0.22], [0.26, [62, 65, 69], 0.16], [0.42, [64, 67, 72, 76], 1.3]];
    hits.forEach(function (h) {
      h[1].forEach(function (m, k) {
        [-7, 7].forEach(function (dt) {
          nodes.push(note(sfxBus, t + h[0], mtof(m), h[2], { type: 'sawtooth', gain: 0.03, a: 0.02, shape: 'pad', r: 0.25, lp: 700, lpEnd: 2600, lpTime: 0.12, detune: dt + k }));
        });
      });
    });
    nodes.push(noiseHit(sfxBus, t + 0.42, 1.6, { type: 'highpass', f: 6000, q: 0.5, gain: 0.05, a: 0.25 }));
    nodes.push(note(sfxBus, t + 0.42, mtof(36), 1.4, { type: 'triangle', gain: 0.18, a: 0.01 }));
    return nodes;
  };

  /** Stop scheduled/playing source nodes now (sfx, beeps, sting notes). Safe on any list. */
  A.stopNodes = function (list) {
    if (!ctx || !list) return;
    var now = ctx.currentTime;
    list.forEach(function (s) { if (s) { try { s.stop(now); } catch (e) { /* */ } } });
  };

  /* ------------------------------------------------------------------ */
  /* take playback                                                       */
  /* ------------------------------------------------------------------ */

  /** Play `durSec` of a take starting `offsetSec` into it, at ctx time ctxWhen, with 30 ms fades. */
  A.playTake = function (take, ctxWhen, offsetSec, durSec, gain) {
    if (!A.init() || !take || !take.samples) return null;
    if (!take.buffer || take.buffer.sampleRate !== take.sampleRate) {
      var b = ctx.createBuffer(1, take.samples.length, take.sampleRate);
      if (b.copyToChannel) b.copyToChannel(take.samples, 0); else b.getChannelData(0).set(take.samples);
      take.buffer = b;
    }
    var buf = take.buffer, now = ctx.currentTime;
    var off = offsetSec || 0, dur = durSec == null ? buf.duration - off : durSec, when = ctxWhen;
    if (off < 0) { when -= off; dur += off; off = 0; }
    if (when < now) { var skip = now - when; off += skip; dur -= skip; when = now; }
    dur = Math.min(dur, buf.duration - off);
    if (dur <= 0.04) return null;
    var g = gainNode(0), G = gain == null ? 1 : gain, F = Math.min(0.03, dur / 3);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(G, when + F);
    g.gain.setValueAtTime(G, when + dur - F);
    g.gain.linearRampToValueAtTime(0, when + dur);
    var s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(g); g.connect(takeBus);
    s.start(when, off, dur + 0.005);
    playing.push(s);
    s.onended = function () {
      var i = playing.indexOf(s);
      if (i >= 0) playing.splice(i, 1);
      try { g.disconnect(); } catch (e) { /* */ }
    };
    return s;
  };

  A.stopTakes = function () {
    var now = ctx ? ctx.currentTime : 0;
    playing.slice().forEach(function (s) { try { s.stop(now); } catch (e) { /* */ } });
    playing = [];
  };

  /** Stop music, takes and the talk preview; cancel any recording. */
  A.stopAll = function () {
    if (!ctx) return;
    A.stopMusic();
    A.stopTakes();
    stopPreview();
    A.talking = false;
    recs.slice().forEach(function (r) { r.finish(true); });
  };

  /** A MediaStreamAudioDestinationNode fed from the master output (for video export), or null. */
  A.streamDestination = function () {
    if (!ctx || !ctx.createMediaStreamDestination) return null;
    if (!streamDest) {
      try { streamDest = ctx.createMediaStreamDestination(); out.connect(streamDest); } catch (e) { streamDest = null; }
    }
    return streamDest;
  };

  /* ------------------------------------------------------------------ */
  /* test hooks: bus taps (used by tests/smoke.js to check the mix)      */
  /* ------------------------------------------------------------------ */

  var taps = {};
  /** An AnalyserNode (fftSize 2048) tapping one bus: 'music'|'sfx'|'voice'|'take'|'master'|'input'. */
  A.debugTap = function (name) {
    if (!ctx) return null;
    if (taps[name]) return taps[name];
    var src = { music: musicBus, sfx: sfxBus, voice: voiceBus, take: takeBus, master: master, input: recIn }[name];
    if (!src) return null;
    var an = ctx.createAnalyser();
    an.fftSize = 2048;
    src.connect(an);
    taps[name] = an;
    return an;
  };
  /** Style of the music bed currently playing, or null. */
  A.musicStyle = function () { return music ? music.style : null; };

  /* ------------------------------------------------------------------ */
  /* dev helper: render something offline (used by tests to inspect DSP) */
  /* ------------------------------------------------------------------ */

  /**
   * A._renderOffline(seconds, fn) → Promise<Float32Array>. fn(octx, dest, helpers) schedules
   * nodes on the OfflineAudioContext. helpers: {Babble, music(style, seconds)}.
   */
  A._renderOffline = function (seconds, fn) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error('no OfflineAudioContext'));
    var sr = 44100, oc = new OAC(1, Math.ceil(seconds * sr), sr);
    var dest = oc.createGain(); dest.connect(oc.destination);
    fn(oc, dest, {
      babble: function (voice, opts) { opts = opts || {}; opts.ctx = oc; return new Babble(voice, opts); },
      music: function (style, secs) {
        var m = makeMusic(style, dest);
        for (var i = 0, t = 0; t < secs; i++, t += m.sd) m.def.step(m, i, t);
        m.nodes.forEach(function (n) { try { n.stop(secs); } catch (e) { /* */ } });
      },
    });
    return oc.startRendering().then(function (b) { return b.getChannelData(0); });
  };

  /* --- clip media routing (clip-core) --- */
  /* A local video clip's sound goes <video> -> MediaElementSource -> clip gain -> master, so it is mixed with the
   * takes and recorded by the export tap. A media element can only get one source node ever: keep it per element. */
  var mediaNodes = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  /** Route a media element into the master bus. Returns its GainNode (the same one on repeat calls), or null. */
  A.connectMedia = function (el) {
    if (!ctx || !master || !el || !mediaNodes) return null;
    var n = mediaNodes.get(el);
    if (!n) {
      var src;
      try { src = ctx.createMediaElementSource(el); } catch (e) { return null; }
      var g = ctx.createGain();
      g.gain.value = 1;
      src.connect(g);
      n = { src: src, gain: g, on: false };
      mediaNodes.set(el, n);
    }
    if (!n.on) {
      try { n.gain.connect(master); n.on = true; } catch (e2) { /* */ }
    }
    try { el.muted = false; } catch (e3) { /* */ }
    return n.gain;
  };
  /** Take a media element back off the master bus (its source node stays cached; the element is silent after). */
  A.disconnectMedia = function (el) {
    var n = el && mediaNodes ? mediaNodes.get(el) : null;
    if (!n || !n.on) return;
    try { n.gain.disconnect(); } catch (e) { /* */ }
    n.on = false;
  };
})();
