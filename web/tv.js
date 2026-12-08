/* Karaoke TV page. Data is only ever inserted with textContent. */
(function () {
  'use strict';
  var CARD_SECONDS = 6, HUD_MS = 8000, POLL_MS = 10000;
  var KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 10009, PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, FF: 417 };
  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage');

  var S = {
    room: null, queued: [], rows: [], cur: null, mode: 'idle', // idle | card | playing | paused
    cardRow: null, cardTimer: null, ignore: {}, busy: false, again: false,
    player: null, ready: false, ytState: -2, hudTimer: null, noticeTimer: null, overlay: false, press: false, startCheck: null
  };

  // ---------- scaling ----------
  function fit() { stage.style.transform = 'scale(' + (window.innerWidth / 1920) + ',' + (window.innerHeight / 1080) + ')'; }
  window.addEventListener('resize', fit); fit();

  // ---------- helpers ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function fatal(msg) { $('fatal').textContent = msg; stage.classList.add('is-fatal'); }
  function notice(msg) {
    var n = $('notice'); n.textContent = msg; n.classList.add('show');
    clearTimeout(S.noticeTimer); S.noticeTimer = setTimeout(function () { n.classList.remove('show'); }, 5000);
  }
  function setMode(m) {
    S.mode = m;
    stage.classList.remove('mode-idle', 'mode-card', 'mode-playing', 'mode-paused');
    stage.classList.add('mode-' + m);
    if (m === 'playing') showHud();
  }
  function setPress(on) { S.press = on; stage.classList.toggle('press', on); }

  // QR as an SVG path (no innerHTML)
  function renderQr(target, text) {
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), d = '', r, c, NS = 'http://www.w3.org/2000/svg';
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + c + ' ' + r + 'h1v1h-1z';
    var svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 ' + n + ' ' + n); p.setAttribute('d', d); p.setAttribute('fill', '#000');
    svg.appendChild(p); clear(target); target.appendChild(svg);
  }

  // ---------- HUD (corner QR + up-next strip) ----------
  function showHud() {
    stage.classList.add('hud');
    clearTimeout(S.hudTimer);
    S.hudTimer = setTimeout(function () { stage.classList.remove('hud'); }, HUD_MS);
  }
  function renderLists() {
    var items = $('stripItems'), strip = $('strip'), next = S.queued.slice(0, 3);
    clear(items);
    next.forEach(function (r) {
      var s = el('span'); s.appendChild(el('b', null, r.singer)); s.appendChild(document.createTextNode(' — ' + r.title)); items.appendChild(s);
    });
    strip.classList.toggle('empty', !next.length);

    var list = $('ovList'); clear(list);
    var rows = S.rows;
    rows.forEach(function (r, i) {
      var li = el('li', r.id === (S.cur && S.cur.id) ? 'now' : '');
      li.appendChild(el('span', 'n', r.id === (S.cur && S.cur.id) ? 'Now' : String(i + 1)));
      li.appendChild(el('span', 's', r.singer)); li.appendChild(el('span', 't', r.title)); list.appendChild(li);
    });
    $('ovEmpty').style.display = rows.length ? 'none' : 'block';
  }

  // ---------- queue sync ----------
  function refresh() {
    if (!S.room) return;
    if (S.busy) { S.again = true; return; }
    S.busy = true;
    KQ.getQueue(S.room).then(function (rows) {
      rows = rows.filter(function (r) { return !S.ignore[r.id]; });
      S.rows = rows;
      S.queued = rows.filter(function (r) { return r.status === 'queued'; });
      reconcile(rows);
    }).catch(function () { notice('Connection problem, retrying…'); }).then(function () {
      S.busy = false; if (S.again) { S.again = false; refresh(); }
    });
  }
  function reconcile(rows) {
    if (S.mode === 'playing' || S.mode === 'paused') {
      // current row left the queue (removed/skipped from elsewhere) -> stop it
      if (!rows.some(function (r) { return r.id === S.cur.id; })) { stopVideo(); S.cur = null; setMode('idle'); }
    }
    if (S.mode === 'idle') {
      var live = rows.filter(function (r) { return r.status === 'playing'; })[0];
      if (live) startSong(live);
      else if (S.queued.length) startCard();
    } else if (S.mode === 'card') {
      if (!S.queued.length) cancelCard(); else setCardRow(S.queued[0]);
    }
    renderLists();
    showHudIfPlaying();
  }
  function showHudIfPlaying() { if (S.mode === 'playing' || S.mode === 'paused') showHud(); }

  // ---------- between-songs card ----------
  function setCardRow(r) { S.cardRow = r; $('cardSinger').textContent = r.singer; $('cardTitle').textContent = r.title; }
  function startCard() {
    setCardRow(S.queued[0]); setMode('card');
    var left = CARD_SECONDS, bar = $('cardBar'); $('cardCount').textContent = left;
    bar.classList.remove('run'); void bar.offsetWidth; bar.classList.add('run');
    clearInterval(S.cardTimer);
    S.cardTimer = setInterval(function () {
      left--; $('cardCount').textContent = Math.max(left, 0);
      if (left <= 0) startNow();
    }, 1000);
  }
  function cancelCard() { clearInterval(S.cardTimer); S.cardRow = null; setMode('idle'); }
  function startNow() {
    var r = S.cardRow; clearInterval(S.cardTimer); S.cardRow = null;
    if (r) startSong(r); else setMode('idle');
  }

  // ---------- YouTube ----------
  var apiPromise = null;
  function loadApi() {
    if (apiPromise) return apiPromise;
    apiPromise = new Promise(function (resolve, reject) {
      window.onYouTubeIframeAPIReady = resolve;
      var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = function () { reject(new Error('yt api')); };
      document.head.appendChild(s);
    });
    return apiPromise;
  }
  function stopVideo() {
    clearTimeout(S.startCheck); setPress(false);
    try { if (S.player && S.ready) S.player.stopVideo(); } catch (e) {}
  }
  function playVideo(id) {
    setPress(false); S.ytState = -2;
    clearTimeout(S.startCheck);
    S.startCheck = setTimeout(function () {
      // still not playing/buffering after 4 s => autoplay with sound was probably blocked
      if (S.mode === 'playing' && S.ytState !== 1 && S.ytState !== 3) setPress(true);
    }, 4000);
    loadApi().then(function () {
      if (S.player && S.ready) { S.player.loadVideoById(id); return; }
      if (S.player) { S.pendingId = id; return; }
      // build the iframe ourselves so referrerpolicy is set before it loads
      var f = document.createElement('iframe');
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      f.setAttribute('allow', 'autoplay; encrypted-media; fullscreen');
      f.setAttribute('allowfullscreen', '');
      f.src = 'https://www.youtube.com/embed/' + encodeURIComponent(id) + '?enablejsapi=1&autoplay=1&controls=0&rel=0&modestbranding=1&playsinline=1&origin=' + encodeURIComponent(location.origin);
      $('playerWrap').appendChild(f);
      S.player = new YT.Player(f, { events: {
        onReady: function () { S.ready = true; if (S.pendingId) { var p = S.pendingId; S.pendingId = null; S.player.loadVideoById(p); } },
        onStateChange: onYtState, onError: onYtError, onAutoplayBlocked: function () { if (S.mode === 'playing') setPress(true); }
      } });
    }).catch(function () { notice('Could not load YouTube — skipping'); endSong('skipped'); });
  }
  function onYtState(e) {
    S.ytState = e.data;
    if (e.data === 1) setPress(false);
    if (e.data === 0) endSong('done');
    // reflect pause/play triggered by anything (including the YouTube UI)
    if (e.data === 2 && S.mode === 'playing') setMode('paused');
    else if (e.data === 1 && S.mode === 'paused') setMode('playing');
  }
  function onYtError(e) {
    notice(e.data === 100 || e.data === 101 || e.data === 150 || e.data === 153 ? 'This video can’t be played — skipping' : 'Playback error — skipping');
    endSong('skipped');
  }

  // ---------- song lifecycle ----------
  function startSong(row) {
    S.cur = row; setMode('playing'); renderLists();
    if (row.status !== 'playing') {
      row.status = 'playing';
      KQ.setStatus(row.id, 'playing').catch(function () { notice('Could not update queue'); });
    }
    playVideo(row.video_id);
  }
  function endSong(status) {
    var row = S.cur; if (!row) return;
    S.cur = null; S.ignore[row.id] = true; stopVideo(); setMode('idle');
    S.rows = S.rows.filter(function (r) { return r.id !== row.id; });
    S.queued = S.queued.filter(function (r) { return r.id !== row.id; });
    renderLists();
    KQ.setStatus(row.id, status).catch(function () { notice('Could not update queue'); }).then(refresh);
  }

  // ---------- keys ----------
  function onKey(code) {
    showHud();
    var P = S.player;
    switch (code) {
      case KEY.ENTER: case KEY.PLAYPAUSE:
        if (S.press) { setPress(false); try { P.playVideo(); } catch (e) {} }
        else if (S.mode === 'card') startNow();
        else if (S.mode === 'playing') { try { P.pauseVideo(); } catch (e) {} setMode('paused'); }
        else if (S.mode === 'paused') { try { P.playVideo(); } catch (e) {} setMode('playing'); }
        break;
      case KEY.PLAY:
        if (S.press || S.mode === 'paused') { setPress(false); try { P.playVideo(); } catch (e) {} if (S.mode === 'paused') setMode('playing'); }
        break;
      case KEY.PAUSE:
        if (S.mode === 'playing') { try { P.pauseVideo(); } catch (e) {} setMode('paused'); }
        break;
      case KEY.RIGHT: case KEY.FF:
        if (S.cur) endSong('skipped');
        else if (S.mode === 'card' && S.cardRow) { var r = S.cardRow; clearInterval(S.cardTimer); S.ignore[r.id] = true; setMode('idle'); KQ.setStatus(r.id, 'skipped').then(refresh, refresh); }
        break;
      case KEY.LEFT:
        if (S.cur) { try { P.seekTo(0, true); P.playVideo(); } catch (e) {} if (S.mode === 'paused') setMode('playing'); }
        break;
      case KEY.UP: S.overlay = true; stage.classList.add('ov-open'); break;
      case KEY.DOWN: S.overlay = false; stage.classList.remove('ov-open'); break;
      case KEY.BACK:
        if (S.overlay) { S.overlay = false; stage.classList.remove('ov-open'); }
        else if (window.parent !== window) window.parent.postMessage({ kqExit: true }, '*'); // Tizen shell exits the app
        break;
    }
  }
  window.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (k === KEY.BACK && S.overlay) e.preventDefault();
    onKey(k);
  });
  window.addEventListener('message', function (e) { // keys forwarded by the Tizen shell
    var d = e.data;
    if (d && typeof d === 'object' && typeof d.kqKey === 'number' && isFinite(d.kqKey)) onKey(d.kqKey);
  });

  // ---------- boot ----------
  function setupRoom() {
    var saved = null; try { saved = localStorage.getItem('kq-room'); } catch (e) {}
    var p = saved ? KQ.roomExists(saved).then(function (ok) { return ok ? saved : KQ.createRoom(); }) : KQ.createRoom();
    return p.then(function (code) { try { localStorage.setItem('kq-room', code); } catch (e) {} return code; });
  }
  function boot() {
    setMode('idle');
    setupRoom().then(function (code) {
      S.room = code;
      var url = KQ.phoneUrl(code);
      $('roomBig').textContent = code; $('roomSmall').textContent = code; $('urlBig').textContent = url;
      renderQr($('qrBig'), url); renderQr($('qrSmall'), url);
      KQ.subscribe(code, refresh);
      setInterval(refresh, POLL_MS); // safety net if a realtime event is missed
      refresh();
    }).catch(function (err) {
      fatal('Cannot reach the karaoke server — retrying…');
      setTimeout(function () { location.reload(); }, 8000);
    });
  }
  boot();
})();
