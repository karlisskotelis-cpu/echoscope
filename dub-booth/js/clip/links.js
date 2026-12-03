/* DUB BOOTH — clip links: recognise a pasted YouTube or TikTok video link (clip-core).
 *
 * DB.clip.parseLink(text) ->
 *   {kind:'youtube', id:'<11 chars>', start:<seconds from t= / start=, else 0>, shorts:<bool>}
 * | {kind:'tiktok', id:'<15-20 digits>'}
 * | {error:'empty'|'tiktok-short'|'unknown', message:'<plain words for the player>'}
 *
 * Only exact, known hosts are accepted (no lookalikes such as youtube.com.evil.com, no user:pass@ tricks) and
 * only http(s) links. Nothing here touches the network: it only reads the text the player pasted.
 */
(function () {
  'use strict';
  var DB = (window.DB = window.DB || {});
  var C = (DB.clip = DB.clip || {});

  var YT_HOSTS = {
    'youtube.com': 1, 'www.youtube.com': 1, 'm.youtube.com': 1, 'music.youtube.com': 1,
    'youtu.be': 1, 'www.youtu.be': 1, 'youtube-nocookie.com': 1, 'www.youtube-nocookie.com': 1,
  };
  var TT_HOSTS = { 'tiktok.com': 1, 'www.tiktok.com': 1, 'm.tiktok.com': 1 };
  var TT_SHORT_HOSTS = { 'vm.tiktok.com': 1, 'vt.tiktok.com': 1 };

  var YT_ID = /^[A-Za-z0-9_-]{11}$/;
  var TT_ID = /^\d{15,20}$/;

  var MSG = {
    empty: 'Paste a YouTube or TikTok link first.',
    unknown: "That doesn't look like a YouTube or TikTok video link. Copy the address of one video " +
      '(from the address bar or the Share button) and paste it here.',
    ttShort: "That's a TikTok short link, which the game can't open by itself. Open it in your browser " +
      'and copy the address with /video/ in it.',
    ttProfile: "That's a TikTok profile, not a video. Open one video and copy its address (it has /video/ in it).",
    ttPhoto: "That's a TikTok photo post, not a video. Pick a video instead.",
    ytPlaylist: "That's a YouTube playlist link. Open the one video you want and copy its link.",
    ytChannel: "That's a YouTube channel or page, not a video. Open one video and copy its link.",
    ytBadId: "That YouTube link is missing its video id. Copy the video's link again (Share, then Copy).",
    badScheme: 'Only web links (http or https) can be loaded.',
  };

  function err(code, message) { return { error: code, message: message }; }

  /** Seconds from a YouTube time value: "90", "90s", "1m30s", "1h2m3s", "1:30", "01:02:03", "2m". NaN if unreadable. */
  function parseYtTime(v) {
    if (v == null) return NaN;
    v = String(v).trim().toLowerCase();
    if (!v) return NaN;
    var m;
    if ((m = /^(\d+(?:\.\d+)?)s?$/.exec(v))) return parseFloat(m[1]);
    if ((m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(v)) && (m[1] || m[2] || m[3])) {
      return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + parseFloat(m[3] || 0);
    }
    if ((m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(v))) {
      return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
    }
    return NaN;
  }

  /** Parse "a=1&b=2" into a plain object (first value wins; never throws). */
  function parseQuery(q) {
    var out = {};
    if (!q) return out;
    q = q.replace(/^[?#]/, '');
    var parts = q.split(/[&;]/);
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      var eq = parts[i].indexOf('=');
      var k = eq < 0 ? parts[i] : parts[i].slice(0, eq);
      var v = eq < 0 ? '' : parts[i].slice(eq + 1);
      try { k = decodeURIComponent(k.replace(/\+/g, ' ')); } catch (e) { /* keep raw */ }
      try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e2) { /* keep raw */ }
      if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = v;
    }
    return out;
  }

  /**
   * Split an absolute http(s) URL string into {protocol, host, path, query, hash, userinfo}.
   * Uses the browser's URL parser when present (same rules the browser itself would follow), else a strict regex.
   */
  function splitUrl(s) {
    if (typeof URL === 'function') {
      var u;
      try { u = new URL(s); } catch (e) { return null; }
      return {
        protocol: u.protocol.toLowerCase(),
        host: u.hostname.toLowerCase().replace(/\.$/, ''),
        userinfo: !!(u.username || u.password),
        path: u.pathname,
        query: u.search,
        hash: u.hash,
      };
    }
    var m = /^([a-z][a-z0-9+.-]*:)\/\/([^\/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(s);
    if (!m) return null;
    var auth = m[2], at = auth.lastIndexOf('@');
    var hostport = at >= 0 ? auth.slice(at + 1) : auth;
    var host = hostport.replace(/:\d*$/, '').toLowerCase().replace(/\.$/, '');
    if (!/^[a-z0-9.-]+$/.test(host)) return null;
    return { protocol: m[1].toLowerCase(), host: host, userinfo: at >= 0, path: m[3] || '/', query: m[4] || '', hash: m[5] || '' };
  }

  /** Pick the link out of pasted text (share sheets add words around it). */
  function pickToken(text) {
    if (!/\s/.test(text)) return text;
    var toks = text.split(/\s+/);
    for (var i = 0; i < toks.length; i++) {
      if (/^(https?:)?\/\//i.test(toks[i])) return toks[i];
    }
    for (var j = 0; j < toks.length; j++) {
      if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|tiktok\.com)(\/|$)/i.test(toks[j])) return toks[j];
    }
    return text;
  }

  function youtube(u) {
    var path = u.path.replace(/\/{2,}/g, '/');
    var q = parseQuery(u.query), h = parseQuery(u.hash);
    var segs = path.split('/').filter(function (x) { return x !== ''; });
    var id = null, shorts = false;
    if (u.host === 'youtu.be' || u.host === 'www.youtu.be') {
      id = segs[0] || null;
    } else if (segs[0] === 'watch' && segs.length <= 1) {
      id = q.v != null ? q.v : h.v != null ? h.v : null;
      if (id == null) return err('unknown', q.list ? MSG.ytPlaylist : MSG.ytBadId);
    } else if (segs[0] === 'shorts' || segs[0] === 'embed' || segs[0] === 'live' || segs[0] === 'v' || segs[0] === 'e') {
      if (segs[0] === 'embed' && (segs[1] === 'videoseries' || (!segs[1] && q.list))) return err('unknown', MSG.ytPlaylist);
      if (segs.length < 2) return err('unknown', MSG.ytBadId);
      id = segs[1];
      shorts = segs[0] === 'shorts';
    } else if (segs[0] === 'playlist') {
      return err('unknown', MSG.ytPlaylist);
    } else if (segs.length && (/^@/.test(segs[0]) || segs[0] === 'channel' || segs[0] === 'c' || segs[0] === 'user' ||
      segs[0] === 'results' || segs[0] === 'feed')) {
      return err('unknown', MSG.ytChannel);
    } else {
      return err('unknown', MSG.unknown);
    }
    if (typeof id !== 'string') return err('unknown', MSG.ytBadId);
    id = id.replace(/\.html?$/i, '');
    if (!YT_ID.test(id)) return err('unknown', MSG.ytBadId);
    var t = parseYtTime(q.t != null ? q.t : q.start != null ? q.start : h.t != null ? h.t : h.start);
    var start = isFinite(t) && t > 0 && t < 360000 ? Math.round(t * 1000) / 1000 : 0;
    return { kind: 'youtube', id: id, start: start, shorts: shorts };
  }

  function tiktok(u) {
    var segs = u.path.split('/').filter(function (x) { return x !== ''; });
    var id = null;
    if (segs.length >= 3 && /^@[^\/]+$/.test(segs[0]) && segs[1] === 'video') id = segs[2];
    else if (segs.length >= 3 && /^@/.test(segs[0]) && segs[1] === 'photo') return err('unknown', MSG.ttPhoto);
    else if (segs[0] === 'embed' && segs[1] === 'v2' && segs.length >= 3) id = segs[2];
    else if (segs[0] === 'embed' && segs.length >= 2) id = segs[1];
    else if (segs[0] === 'player' && segs[1] === 'v1' && segs.length >= 3) id = segs[2];
    else if ((segs[0] === 'v' || segs[0] === 'video') && segs.length >= 2) id = segs[1].replace(/\.html?$/i, '');
    else if (segs[0] === 't' && segs.length >= 2) return err('tiktok-short', MSG.ttShort);
    else if (segs.length >= 1 && /^@[^\/]+$/.test(segs[0])) return err('unknown', MSG.ttProfile);
    else return err('unknown', MSG.unknown);
    if (!id || !TT_ID.test(id)) return err('unknown', MSG.unknown);
    return { kind: 'tiktok', id: id };
  }

  C.parseLink = function (text) {
    try {
      if (text == null) return err('empty', MSG.empty);
      var s = String(text).replace(/[​-‍﻿]/g, '').trim();
      if (!s) return err('empty', MSG.empty);
      if (s.length > 4096) return err('unknown', MSG.unknown);
      s = pickToken(s);
      s = s.replace(/^[<("'\[]+/, '').replace(/[>)"'\],.!]+$/, '');
      if (!s) return err('empty', MSG.empty);

      // a bare id: 11 chars = YouTube video id, 15-20 digits = TikTok video id
      if (YT_ID.test(s)) return { kind: 'youtube', id: s, start: 0, shorts: false };
      if (TT_ID.test(s)) return { kind: 'tiktok', id: s };

      if (/^\/\//.test(s)) s = 'https:' + s;
      var scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
      if (scheme && scheme[1].indexOf('.') < 0 && !/^\d+$/.test(s.slice(scheme[0].length).split(/[\/?#]/)[0])) {
        if (!/^https?$/i.test(scheme[1])) return err('unknown', MSG.badScheme);
        if (!/^https?:\/\//i.test(s)) return err('unknown', MSG.unknown);
      } else {
        s = 'https://' + s;
      }
      var u = splitUrl(s);
      if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) return err('unknown', MSG.unknown);
      if (u.userinfo) return err('unknown', MSG.unknown);
      if (YT_HOSTS[u.host] === 1) return youtube(u);
      if (TT_SHORT_HOSTS[u.host] === 1) return err('tiktok-short', MSG.ttShort);
      if (TT_HOSTS[u.host] === 1) return tiktok(u);
      return err('unknown', MSG.unknown);
    } catch (e) {
      return err('unknown', MSG.unknown);
    }
  };

  C._parseYtTime = parseYtTime;
})();
