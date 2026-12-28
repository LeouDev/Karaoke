/* Karaoke TV page. Data is only ever inserted with textContent. */
(function () {
  'use strict';
  var CARD_SECONDS = 6, HUD_MS = 6000, POLL_MS = 10000, COLORS = ['#FF6A00', '#E11D48', '#7C3AED', '#0EA5E9', '#10B981', '#D97706', '#EC4899', '#6366F1'];
  var KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, BACK: 10009, PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, FF: 417 };
  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage');

  var S = {
    room: null, queued: [], rows: [], cur: null, mode: 'idle', // idle | card | playing | paused
    cardRow: null, cardTimer: null, launching: false, launchT: null, cards: {}, dockT: null, ignore: {}, busy: false, again: false,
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
    if (m === 'playing' || m === 'paused') setDock(m === 'paused' ? 'Paused' : 'Playing', true);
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

  function thumb(r, q) { return 'https://i.ytimg.com/vi/' + encodeURIComponent(r.video_id) + '/' + q + '.jpg'; }
  function hue(name) { var h = 0, i; for (i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0; return COLORS[h % COLORS.length]; }
  function avatar(name) { var a = el('div', 'av', (Array.from(name.trim())[0] || '?').toUpperCase()); a.style.background = hue(name); return a; }
  function img(cls, src) { var i = el('img', cls); i.alt = ''; i.src = src; return i; }

  // ---------- HUD (corner QR, now-singing card, floating pill bar) ----------
  function showHud() {
    stage.classList.add('hud');
    clearTimeout(S.hudTimer);
    S.hudTimer = setTimeout(function () { stage.classList.remove('hud'); }, HUD_MS);
  }
  function setDock(text, base) {
    clearTimeout(S.dockT); $('dockLabel').textContent = text;
    if (!base) S.dockT = setTimeout(function () { $('dockLabel').textContent = S.mode === 'paused' ? 'Paused' : 'Playing'; }, 1500);
  }
  function pop(id, text) {
    var b = $(id); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); setDock(text);
  }
  function fmt(t) { t = Math.max(0, Math.floor(t || 0)); var s = t % 60; return Math.floor(t / 60) + ':' + (s < 10 ? '0' : '') + s; }
  setInterval(function () {
    if (S.mode !== 'playing' || !S.player || !S.ready) return;
    try { var t = fmt(S.player.getCurrentTime()); if ($('elapsed').textContent !== t) $('elapsed').textContent = t; } catch (e) {}
  }, 1000);
  function renderNow() {
    var r = S.cur; if (!r) return;
    $('nowSinger').textContent = r.singer; $('nowTitle').textContent = r.title; $('elapsed').textContent = '0:00';
    $('nowBg').src = thumb(r, 'default');
  }
  function renderLists() {
    // singers row: unique singers in queue order, max 8 + "+N"
    var names = [], seen = {}, row = $('sgRow'), cur = S.cur && S.cur.singer;
    S.rows.forEach(function (r) { if (!seen[r.singer]) { seen[r.singer] = 1; names.push(r.singer); } });
    clear(row);
    names.slice(0, 8).forEach(function (n, i) {
      var d = el('div', 'sg' + (n === cur ? ' on' : '')); d.style.animationDelay = (i * 50) + 'ms';
      d.appendChild(avatar(n)); d.appendChild(el('span', 'dot')); d.appendChild(el('div', 'nm', n)); row.appendChild(d);
    });
    if (names.length > 8) { var m = el('div', 'sg'); m.appendChild(el('div', 'av more', '+' + (names.length - 8))); row.appendChild(m); }
    $('singers').classList.toggle('empty', !names.length);
    $('singers').classList.toggle('on-air', !!S.cur);
    $('sgCount').textContent = S.rows.length ? S.rows.length + (S.rows.length === 1 ? ' song' : ' songs') : '';

    // queue overlay
    var list = $('ovList'); clear(list);
    S.rows.forEach(function (r, i) {
      var now = !!(S.cur && r.id === S.cur.id), li = el('li', now ? 'now' : ''), tx = el('div', 'tx');
      li.appendChild(el('span', 'n', now ? 'NOW' : String(i + 1)));
      li.appendChild(img('th', thumb(r, 'mqdefault')));
      li.appendChild(avatar(r.singer));
      tx.appendChild(el('div', 's', r.singer)); tx.appendChild(el('div', 't', r.title)); li.appendChild(tx); list.appendChild(li);
    });
    $('ovCount').textContent = S.rows.length ? S.rows.length + (S.rows.length === 1 ? ' song' : ' songs') : '';
    $('ovEmpty').style.display = S.rows.length ? 'none' : 'block';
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
  }

  // ---------- between-songs card (fanned stack) ----------
  function makeCard(r) {
    var c = el('div', 'scard enter');
    c.appendChild(img('bg', thumb(r, 'default'))); c.appendChild(el('div', 'tint'));
    c.appendChild(img('th', thumb(r, 'hqdefault')));
    var p = el('span', 'pill'); p.appendChild(el('i')); p.appendChild(el('span', 'pt', 'UP NEXT')); c.appendChild(p);
    c.appendChild(el('div', 'sc-singer', r.singer)); c.appendChild(el('div', 'sc-title', r.title));
    return c;
  }
  function renderStack() {
    var stack = $('stack'), want = S.queued.slice(0, 3), keep = {}, fresh = [];
    want.forEach(function (r) { keep[r.id] = 1; });
    Object.keys(S.cards).forEach(function (id) { // leaving cards slide out to the left
      if (keep[id]) return;
      var c = S.cards[id]; delete S.cards[id]; c.className = 'scard out'; setTimeout(function () { if (c.parentNode) c.parentNode.removeChild(c); }, 600);
    });
    want.forEach(function (r, i) {
      var c = S.cards[r.id];
      if (!c) { c = S.cards[r.id] = makeCard(r); stack.appendChild(c); fresh.push(c); }
      c.setAttribute('data-pos', i);
    });
    if (fresh.length) void stack.offsetWidth; // commit the .enter state before moving to .pos-N
    want.forEach(function (r, i) {
      var c = S.cards[r.id]; c.className = 'scard pos-' + i;
      c.querySelector('.pt').textContent = i ? 'THEN' : 'UP NEXT';
    });
  }
  function clearStack() { S.cards = {}; clear($('stack')); }
  function setCardRow(r) { S.cardRow = r; renderStack(); }
  function startCard() {
    setMode('card'); clearStack(); setCardRow(S.queued[0]); runCountdown();
  }
  function runCountdown() {
    var left = CARD_SECONDS, bar = $('cardBar'); $('cardCount').textContent = left;
    bar.classList.remove('run'); void bar.offsetWidth; bar.classList.add('run');
    clearInterval(S.cardTimer);
    S.cardTimer = setInterval(function () {
      left--; $('cardCount').textContent = Math.max(left, 0);
      if (left <= 0) startNow();
    }, 1000);
  }
  function resetLaunch() { clearTimeout(S.launchT); S.launching = false; stage.classList.remove('launch'); }
  function cancelCard() { clearInterval(S.cardTimer); resetLaunch(); S.cardRow = null; clearStack(); setMode('idle'); }
  function startNow() { // front card scales up and fades into the video
    if (S.launching || !S.cardRow) return;
    clearInterval(S.cardTimer); S.launching = true; stage.classList.add('launch');
    S.launchT = setTimeout(function () {
      var r = S.cardRow; resetLaunch(); S.cardRow = null; clearStack();
      if (r) startSong(r); else setMode('idle');
    }, 320);
  }
  function skipCard() { // front card slides out, the next one rotates to the front
    var r = S.cardRow; if (!r || S.launching) return;
    S.ignore[r.id] = true;
    S.rows = S.rows.filter(function (x) { return x.id !== r.id; });
    S.queued = S.queued.filter(function (x) { return x.id !== r.id; });
    KQ.setStatus(r.id, 'skipped').then(refresh, refresh);
    renderLists();
    if (S.queued.length) { setCardRow(S.queued[0]); runCountdown(); } else cancelCard();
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
    S.cur = row; setMode('playing'); renderLists(); renderNow();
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
  // During a song the remote drives the pill bar: the first press only shows it, Left/Right move the
  // highlight, OK runs the highlighted button. Media keys (play/pause, fast-forward) still act directly.
  var DOCK = ['bPrev', 'bPlay', 'bNext', 'bList'];
  S.focus = 1;
  function setFocus(i) {
    S.focus = Math.max(0, Math.min(DOCK.length - 1, i));
    DOCK.forEach(function (id, n) { $(id).classList.toggle('focus', n === S.focus); });
  }
  function hideHud() { clearTimeout(S.hudTimer); stage.classList.remove('hud'); }
  function openOverlay(on) { S.overlay = on; stage.classList.toggle('ov-open', on); }
  function togglePlay() {
    var P = S.player;
    if (S.mode === 'playing') { pop('bPlay', 'Paused'); try { P.pauseVideo(); } catch (e) {} setMode('paused'); }
    else if (S.mode === 'paused') { pop('bPlay', 'Playing'); try { P.playVideo(); } catch (e) {} setMode('playing'); }
  }
  function runDock(id) {
    if (id === 'bPlay') togglePlay();
    else if (id === 'bNext') { pop('bNext', 'Skipped'); if (S.cur) endSong('skipped'); }
    else if (id === 'bPrev') {
      pop('bPrev', 'Restarted');
      try { S.player.seekTo(0, true); S.player.playVideo(); } catch (e) {}
      if (S.mode === 'paused') setMode('playing');
    } else if (id === 'bList') { pop('bList', 'Queue'); openOverlay(true); }
  }
  function onKey(code) {
    var P = S.player;
    if (S.press && (code === KEY.ENTER || code === KEY.PLAYPAUSE || code === KEY.PLAY)) {
      setPress(false); try { P.playVideo(); } catch (e) {} return;
    }
    if (S.mode === 'playing' || S.mode === 'paused') {
      if (code === KEY.PLAYPAUSE) { showHud(); togglePlay(); return; }
      if (code === KEY.PLAY) { showHud(); if (S.mode === 'paused') togglePlay(); return; }
      if (code === KEY.PAUSE) { showHud(); if (S.mode === 'playing') togglePlay(); return; }
      if (code === KEY.FF) { showHud(); runDock('bNext'); return; }
      if (S.overlay) {
        if (code === KEY.DOWN || code === KEY.BACK) openOverlay(false);
        showHud(); return;
      }
      if (code !== KEY.BACK) {
        var visible = stage.classList.contains('hud');
        showHud();
        if (!visible) { setFocus(1); return; } // first press only wakes the bar
        if (code === KEY.LEFT) setFocus(S.focus - 1);
        else if (code === KEY.RIGHT) setFocus(S.focus + 1);
        else if (code === KEY.ENTER) runDock(DOCK[S.focus]);
        else if (code === KEY.UP) openOverlay(true);
        else if (code === KEY.DOWN) hideHud();
        return;
      }
      if (stage.classList.contains('hud')) { hideHud(); return; }
    }
    switch (code) {
      case KEY.ENTER: case KEY.PLAYPAUSE: case KEY.PLAY:
        if (S.mode === 'card') startNow();
        break;
      case KEY.RIGHT: case KEY.FF:
        if (S.mode === 'card') skipCard();
        break;
      case KEY.UP: openOverlay(true); break;
      case KEY.DOWN: openOverlay(false); break;
      case KEY.BACK:
        if (S.overlay) openOverlay(false);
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
    if (d && e.source === window.parent && Array.isArray(d.kqPhotos)) startCarousel(d.kqPhotos);
  });

  // Idle photos live inside the TV app package, not on this public site. Without them the single hero stays.
  function startCarousel(urls) {
    urls = urls.filter(function (u) { return /^data:image\/jpeg;base64,/.test(u); });
    if (!urls.length || S.slides) return;
    var hero = document.querySelector('.idle-hero'), dots = $('dots'), at = 0;
    S.slides = urls.map(function (u) {
      dots.appendChild(document.createElement('i'));
      var img = document.createElement('img');
      img.alt = ''; img.src = u;
      return hero.appendChild(img);
    });
    function show(n) {
      S.slides.forEach(function (img, i) {
        img.className = i === n ? 'on' : i === at && n !== at ? 'out' : '';
        dots.children[i].className = i === n ? 'on' : '';
      });
      at = n;
    }
    show(0);
    if (urls.length > 1) setInterval(function () { if (S.mode === 'idle') show((at + 1) % urls.length); }, 8000);
    sharePhotos();
  }
  // Phones in the room ask for the photos; they get small copies directly, nothing is stored online.
  function sharePhotos() {
    if (!S.slides || !S.link) return;
    if (S.sharing) { S.shareAgain = true; return; } // someone joined midway: send the set once more after this
    S.sharing = true;
    var i = 0;
    (function next() {
      if (i === S.slides.length) {
        S.sharing = false;
        if (S.shareAgain) { S.shareAgain = false; sharePhotos(); }
        return;
      }
      var img = S.slides[i], c = document.createElement('canvas');
      (img.complete ? Promise.resolve() : new Promise(function (ok, no) { img.onload = ok; img.onerror = no; })).then(function () {
        c.width = 1280; c.height = 720; // about 100 KB each; one room message can carry 256 KB
        c.getContext('2d').drawImage(img, 0, 0, 1280, 720);
        S.link({ photo: c.toDataURL('image/jpeg', .7), i: i, of: S.slides.length });
      }).catch(function () {}).then(function () { i++; setTimeout(next, 250); });
    })();
  }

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
      S.link = KQ.link(code, function (m) { if (m && m.wantPhotos) sharePhotos(); }, sharePhotos);
      setInterval(refresh, POLL_MS); // safety net if a realtime event is missed
      refresh();
    }).catch(function (err) {
      fatal('Cannot reach the karaoke server — retrying…');
      setTimeout(function () { location.reload(); }, 8000);
    });
  }
  boot();
})();
