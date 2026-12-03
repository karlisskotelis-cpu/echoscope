/* Fake YouTube IFrame Player API for tests. tests/clip-providers.js serves it with Playwright's page.route() in place of
 * https://www.youtube.com/iframe_api, so the provider's real loader, origin and code paths run without the network.
 *
 * Optional config, set on the page before the API loads: window.__ytMock = {
 *   durations: {videoId: seconds}        default 120
 *   errors: {videoId: code}              onError(code) right after onReady (embedding disabled, removed, ...)
 *   errorOnPlay: {videoId: code}         onError(code) when the video is first played
 *   errorOnPlayN: {videoId: [code, n]}   onError(code) on the n-th play (1 = first)
 *   zeroDurationUntilPlay: {videoId: 1}  getDuration() is 0 until playback has started once
 *   readyDelay: ms (60)   tick: ms between coarse getCurrentTime() updates (250)
 *   eventDelay: ms (0)    how late onStateChange / onError reach the page (the real player's postMessage latency)
 * }
 * Exposes window.__ytMock.created = [{videoId, opts, player, iframe}], and per player: .state(), .media(), .vol, .muted,
 * .calls (method names in order), .states (every state it went through, e.g. 0 = ENDED: YouTube's end screen). Behaves like the real player where it matters: seekTo() from unstarted / cued /
 * ended starts playback, seekTo() while paused stays paused, getCurrentTime() is coarse, events arrive async.
 */
(function () {
  'use strict';
  var M = (window.__ytMock = window.__ytMock || {});
  M.created = M.created || [];
  var PS = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  function cfg(name, id, dflt) { var o = M[name]; return o && Object.prototype.hasOwnProperty.call(o, id) ? o[id] : dflt; }
  function nowMs() { return performance.now(); }

  function Player(el, opts) {
    var self = this;
    opts = opts || {};
    var host = typeof el === 'string' ? document.getElementById(el) : el;
    var id = opts.videoId;
    var ev = opts.events || {};
    var dur = cfg('durations', id, 120);
    var state = -1, mediaT = 0, anchor = 0, cached = 0, played = false, destroyed = false, plays = 0;
    self.vol = 100; self.muted = false; self.calls = []; self.states = [];

    var iframe = document.createElement('iframe');
    iframe.id = (host && host.id) || 'ytmock-' + M.created.length;
    iframe.setAttribute('width', String(opts.width || 640));
    iframe.setAttribute('height', String(opts.height || 360));
    iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
    iframe.setAttribute('data-video-id', id);
    iframe.setAttribute('title', 'mock YouTube player');
    iframe.src = 'about:blank';
    if (host && host.parentNode) host.parentNode.replaceChild(iframe, host);
    M.created.push({ videoId: id, opts: opts, player: self, iframe: iframe });

    function fire(name, data) {
      setTimeout(function () {
        if (destroyed || typeof ev[name] !== 'function') return;
        ev[name]({ target: self, data: data });
      }, M.eventDelay || 0);
    }
    function media() {
      if (state === PS.PLAYING) return Math.min(dur, mediaT + (nowMs() - anchor) / 1000);
      return mediaT;
    }
    function setState(s) {
      if (s === state) return;
      if (state === PS.PLAYING) mediaT = media();
      state = s;
      self.states.push(s);
      if (s === PS.PLAYING) { anchor = nowMs(); played = true; }
      fire('onStateChange', s);
    }
    function startPlaying() {
      plays++;
      var err = cfg('errorOnPlay', id, null), nth = cfg('errorOnPlayN', id, null);
      if (err != null && !played) { fire('onError', err); return; }
      if (nth && plays === nth[1]) { fire('onError', nth[0]); return; }
      setState(PS.BUFFERING);
      setTimeout(function () { if (!destroyed && state === PS.BUFFERING) setState(PS.PLAYING); }, 120);
    }
    var tick = setInterval(function () {
      if (destroyed) return;
      var m = media();
      if (state === PS.PLAYING && m >= dur) { mediaT = dur; setState(PS.ENDED); }
      cached = media();
    }, M.tick || 250);

    self.state = function () { return state; };
    self.media = media;
    self.playVideo = function () { self.calls.push('playVideo'); if (state !== PS.PLAYING && state !== PS.BUFFERING) startPlaying(); };
    self.pauseVideo = function () {
      self.calls.push('pauseVideo');
      if (state === PS.PLAYING || state === PS.BUFFERING) { mediaT = media(); state = -99; setState(PS.PAUSED); cached = mediaT; }
    };
    self.stopVideo = function () { self.calls.push('stopVideo'); mediaT = media(); state = -99; setState(PS.CUED); };
    self.seekTo = function (s, allow) {
      self.calls.push('seekTo');
      void allow;
      s = Math.max(0, Math.min(dur, +s || 0));
      mediaT = s;
      if (state === PS.PLAYING) anchor = nowMs();
      setTimeout(function () { cached = media(); }, 40);
      if (state === -1 || state === PS.CUED || state === PS.ENDED) startPlaying();
    };
    self.getCurrentTime = function () { return cached; };
    self.getDuration = function () { return cfg('zeroDurationUntilPlay', id, 0) && !played ? 0 : dur; };
    self.getPlayerState = function () { return state; };
    self.setVolume = function (v) { self.calls.push('setVolume'); self.vol = Math.max(0, Math.min(100, Math.round(v))); };
    self.getVolume = function () { return self.vol; };
    self.mute = function () { self.calls.push('mute'); self.muted = true; };
    self.unMute = function () { self.calls.push('unMute'); self.muted = false; };
    self.isMuted = function () { return self.muted; };
    self.getIframe = function () { return iframe; };
    self.destroy = function () {
      self.calls.push('destroy');
      destroyed = true;
      clearInterval(tick);
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };

    setTimeout(function () {
      if (destroyed) return;
      if (typeof ev.onReady === 'function') ev.onReady({ target: self });
      var err = cfg('errors', id, null);
      if (err != null) setTimeout(function () { fire('onError', err); }, 30);
    }, M.readyDelay == null ? 60 : M.readyDelay);
  }

  window.YT = { Player: Player, PlayerState: PS, loaded: 1, loading: 1 };
  M.apiLoads = (M.apiLoads || 0) + 1;
  setTimeout(function () {
    if (typeof window.onYouTubeIframeAPIReady === 'function') window.onYouTubeIframeAPIReady();
  }, 30);
})();
