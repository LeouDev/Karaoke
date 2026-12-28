// window.KQ — see CONTRACT.md. Classic script, Chrome 94-safe.
(function () {
  'use strict';
  var cfg = window.KQ_CONFIG || {};
  var mode = cfg.supabaseUrl && cfg.supabaseAnonKey ? 'supabase' : 'mock';
  var ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0 O 1 I L
  var CODE_RE = /^[A-HJ-KM-NP-Z2-9]{6}$/;
  var VID_RE = /^[A-Za-z0-9_-]{11}$/;
  var STATUSES = ['queued', 'playing', 'done', 'skipped', 'removed'];

  function randInt(n) {
    var a = new Uint32Array(1);
    window.crypto.getRandomValues(a);
    return a[0] % n; // modulo bias is irrelevant for room codes
  }
  function genCode() {
    var s = '';
    for (var i = 0; i < 6; i++) s += ALPHABET.charAt(randInt(ALPHABET.length));
    return s;
  }
  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    var h = '';
    for (var i = 0; i < 32; i++) h += randInt(16).toString(16);
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20);
  }
  function fail(msg) { return Promise.reject(new Error(msg)); }
  function checkCode(code) { return CODE_RE.test(code) ? null : 'Invalid room code'; }
  function checkSong(song) {
    if (!song || !VID_RE.test(song.videoId || '')) return 'Invalid videoId';
    var s = (song.singer || '').trim();
    if (s.length < 1 || s.length > 30) return 'Singer must be 1-30 characters';
    return null;
  }
  function songRow(code, song) {
    return {
      room: code,
      video_id: song.videoId,
      title: String(song.title || '').slice(0, 200),
      channel: String(song.channel || '').slice(0, 100),
      thumb: song.thumb || 'https://i.ytimg.com/vi/' + song.videoId + '/mqdefault.jpg',
      singer: song.singer.trim()
    };
  }

  var KQ = {
    mode: mode,
    phoneUrl: function (code) { return window.location.origin + '/?room=' + code; }
  };

  if (mode === 'supabase') {
    var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    var unwrap = function (r) { if (r.error) throw new Error(r.error.message); return r.data; };

    KQ.createRoom = function () {
      var attempt = function (n) {
        var code = genCode();
        return sb.from('rooms').insert({ code: code }).then(function (r) {
          if (!r.error) return code;
          if (r.error.code === '23505' && n < 8) return attempt(n + 1); // code collision
          throw new Error(r.error.message);
        });
      };
      return attempt(0);
    };
    KQ.roomExists = function (code) {
      if (checkCode(code)) return Promise.resolve(false);
      return sb.from('rooms').select('code').eq('code', code).limit(1).then(function (r) {
        return unwrap(r).length > 0;
      });
    };
    KQ.search = function (q) {
      return fetch('/api/search?q=' + encodeURIComponent(q)).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          if (!res.ok) throw new Error((body.error || 'Search failed') + ' (' + res.status + ')');
          return body;
        });
      });
    };
    KQ.addSong = function (code, song) {
      var err = checkCode(code) || checkSong(song);
      if (err) return fail(err);
      return sb.from('queue').insert(songRow(code, song)).select().single().then(unwrap);
    };
    KQ.getQueue = function (code) {
      return sb.from('queue').select('*').eq('room', code)
        .in('status', ['queued', 'playing']).order('created_at', { ascending: true }).then(unwrap);
    };
    KQ.subscribe = function (code, onChange) {
      var ch = sb.channel('kq-' + code + '-' + uuid())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'queue', filter: 'room=eq.' + code },
          function () { onChange(); })
        .subscribe();
      return function () { sb.removeChannel(ch); };
    };
    KQ.link = function (code, onMessage, onReady) {
      var ch = sb.channel('kq-link-' + code)
        .on('broadcast', { event: 'm' }, function (e) { onMessage(e.payload); })
        .subscribe(function (s) { if (s === 'SUBSCRIBED' && onReady) onReady(); });
      return function (data) { ch.send({ type: 'broadcast', event: 'm', payload: data }); };
    };
    KQ.setStatus = function (id, status) {
      if (STATUSES.indexOf(status) < 0) return fail('Invalid status');
      return sb.from('queue').update({ status: status }).eq('id', id).then(function (r) { unwrap(r); });
    };
  } else {
    var KEY = 'kq-mock';
    var bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel('kq') : null;
    var listeners = []; // {room, fn}
    var load = function () {
      try {
        var d = JSON.parse(window.localStorage.getItem(KEY));
        if (d && d.rooms && d.queue) return d;
      } catch (e) { /* fall through to empty */ }
      return { rooms: [], queue: [] };
    };
    var save = function (d) { window.localStorage.setItem(KEY, JSON.stringify(d)); };
    var fire = function (room) {
      listeners.slice().forEach(function (l) { if (l.room === room) l.fn(); });
    };
    var changed = function (room) { fire(room); if (bc) bc.postMessage({ room: room }); };
    if (bc) bc.onmessage = function (e) { if (e.data) fire(e.data.room); };

    KQ.createRoom = function () {
      var d = load(), code;
      do { code = genCode(); } while (d.rooms.indexOf(code) >= 0);
      d.rooms.push(code);
      save(d);
      return Promise.resolve(code);
    };
    KQ.roomExists = function (code) { return Promise.resolve(load().rooms.indexOf(code) >= 0); };
    KQ.search = function (q) {
      var out = [];
      for (var i = 0; i < 8; i++) {
        var h = 5381, src = q + '|' + i, id = '';
        for (var j = 0; j < src.length; j++) h = ((h * 33) ^ src.charCodeAt(j)) >>> 0;
        var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
        for (var k = 0; k < 11; k++) { h = (Math.imul(h, 1103515245) + 12345) >>> 0; id += chars.charAt((h >>> 8) % 64); }
        out.push({
          videoId: id,
          title: q + ' (Karaoke Version ' + (i + 1) + ')',
          channel: 'Mock Karaoke ' + (i % 3 + 1),
          thumb: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'
        });
      }
      return Promise.resolve(out);
    };
    KQ.addSong = function (code, song) {
      var err = checkCode(code) || checkSong(song);
      if (err) return fail(err);
      var d = load();
      if (d.rooms.indexOf(code) < 0) return fail('Room not found');
      var row = songRow(code, song);
      row.id = uuid();
      row.status = 'queued';
      row.created_at = new Date().toISOString();
      d.queue.push(row);
      save(d);
      changed(code);
      return Promise.resolve(row);
    };
    KQ.getQueue = function (code) {
      return Promise.resolve(load().queue.filter(function (r) {
        return r.room === code && (r.status === 'queued' || r.status === 'playing');
      })); // array order == insertion order == oldest first
    };
    KQ.subscribe = function (code, onChange) {
      var l = { room: code, fn: onChange };
      listeners.push(l);
      return function () { var i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
    };
    KQ.link = function (code, onMessage, onReady) {
      var ch = new BroadcastChannel('kq-link-' + code);
      ch.onmessage = function (e) { onMessage(e.data); };
      if (onReady) setTimeout(onReady, 0);
      return function (data) { ch.postMessage(data); };
    };
    KQ.setStatus = function (id, status) {
      if (STATUSES.indexOf(status) < 0) return fail('Invalid status');
      var d = load();
      var row = d.queue.filter(function (r) { return r.id === id; })[0];
      if (!row) return fail('Song not found');
      row.status = status;
      save(d);
      changed(row.room);
      return Promise.resolve();
    };
  }

  window.KQ = KQ;
})();
