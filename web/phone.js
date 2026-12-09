(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var room = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  var singer = '';
  var queue = [];
  var added = {};          // videoId -> true for songs added in this visit
  var unsub = null, toastTimer = 0, current = 'home', filter = 'all', seen = null;
  var TABS = { home: 0, queue: 1, me: 3 };

  // ---- no-zoom (iOS ignores user-scalable=no) ----
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (t) {
    document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false });
  });
  var lastTouch = 0;
  document.addEventListener('touchend', function (e) {
    var now = Date.now();
    if (now - lastTouch < 300 && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault();
    lastTouch = now;
  }, { passive: false });

  function show(id) {
    ['scan', 'name', 'main'].forEach(function (s) { $(s).hidden = s !== id; });
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2800);
  }
  function getSinger() {
    try { return (localStorage.getItem('kq-singer') || '').trim(); } catch (e) { return ''; }
  }
  function initial(s) { return (Array.from(s)[0] || '?').toUpperCase(); }
  function stagger(container) {
    Array.prototype.forEach.call(container.children, function (c, i) { c.style.setProperty('--i', i); });
    container.classList.remove('go');
    void container.offsetWidth;
    container.classList.add('go');
  }

  // ---- entry ----
  function init() {
    if (!room) return showScan('');
    if (!/^[A-Z0-9]{6}$/.test(room)) return showScan('That room code looks wrong.');
    KQ.roomExists(room).then(function (ok) {
      if (!ok) return showScan('Room ' + room + ' was not found.');
      singer = getSinger();
      singer ? startMain() : askName();
    }).catch(function () { showScan('Could not reach the server. Check your connection.'); });
  }
  function showScan(msg) {
    $('codeMsg').textContent = msg;
    show('scan');
  }
  $('codeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var c = $('codeInput').value.trim().toUpperCase();
    if (c.length !== 6) { $('codeMsg').textContent = 'Codes are 6 characters.'; return; }
    location.search = '?room=' + encodeURIComponent(c);
  });

  function askName() {
    $('nameInput').value = singer;
    $('nameCancel').hidden = !singer;
    show('name');
  }
  $('nameForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var n = $('nameInput').value.trim().slice(0, 30);
    if (!n) { $('nameInput').focus(); return; }
    singer = n;
    try { localStorage.setItem('kq-singer', n); } catch (err) {}
    startMain();
  });
  $('nameCancel').addEventListener('click', function () { show('main'); });
  $('changeName').addEventListener('click', askName);

  // ---- main ----
  function startMain() {
    $('roomCode').textContent = room;
    show('main');
    renderMe();
    go(current);
    if (!unsub) {
      unsub = KQ.subscribe(room, refreshQueue);
      refreshQueue();
    } else renderAll();
  }
  function go(which, focusSearch) {
    current = which;
    ['home', 'search', 'queue', 'me'].forEach(function (v) {
      $('view' + v.charAt(0).toUpperCase() + v.slice(1)).hidden = v !== which;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === which);
    });
    var pill = $('tabPill');
    pill.style.opacity = which in TABS ? '1' : '0';
    if (which in TABS) pill.style.transform = 'translateX(' + TABS[which] * 100 + '%)';
    var v = $('view' + which.charAt(0).toUpperCase() + which.slice(1));
    v.scrollTop = 0;
    stagger(v);
    seen = null; // re-entering queue view: animate rows as new only on this render
    renderAll();
    if (focusSearch) $('q').focus();
  }
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.addEventListener('click', function () { go(b.getAttribute('data-tab')); });
  });
  $('plusBtn').addEventListener('click', function () { go('search', true); });
  $('ctaGo').addEventListener('click', function () { go('search', true); });
  $('avatarBtn').addEventListener('click', function () { go('me'); });
  $('fAll').addEventListener('click', function () { setFilter('all'); });
  $('fMine').addEventListener('click', function () { setFilter('mine'); });
  function setFilter(f) {
    filter = f; seen = null;
    $('fAll').setAttribute('aria-pressed', f === 'all');
    $('fMine').setAttribute('aria-pressed', f === 'mine');
    renderQueue();
  }

  function renderMe() {
    $('avatarBtn').textContent = initial(singer);
    $('meAvatar').textContent = initial(singer);
    $('meName').textContent = singer;
    $('meRoom').textContent = 'Room ' + room;
  }
  function renderAll() { renderHome(); renderQueue(); }

  // ---- home ----
  function renderHome() {
    var h = new Date().getHours();
    $('greet').textContent = 'Good ' + (h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening') + ',';
    $('who').textContent = singer;
    var now = null, waiting = 0, mine = 0;
    queue.forEach(function (r) {
      if (r.status === 'playing' && !now) now = r; else waiting++;
      if (r.singer === singer) mine++;
    });
    $('ctaSub').textContent = 'Room ' + room + ' · ' + waiting + ' in line';
    $('statQueue').textContent = queue.length;
    $('statMine').textContent = '★ ' + mine;
    var th = $('nowThumb');
    th.hidden = !now;
    if (now) { th.src = now.thumb || ''; }
    $('nowTitle').textContent = now ? now.title : 'Nothing playing yet';
    $('nowSinger').textContent = now ? now.singer : 'Be the first to sing';
    document.querySelector('.bar-track').style.visibility = now ? '' : 'hidden';
  }

  // ---- search ----
  var results = [];
  $('searchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var q = $('q').value.trim();
    var msg = $('searchMsg');
    if (q.length < 2) { msg.className = 'msg'; msg.textContent = 'Type at least 2 characters.'; return; }
    $('q').blur();
    msg.className = 'msg note'; msg.textContent = 'Searching…';
    KQ.search(q).then(function (r) {
      results = r || [];
      msg.textContent = results.length ? '' : 'No results. Try different words.';
      renderResults(true);
    }).catch(function (err) {
      results = []; renderResults();
      msg.className = 'msg';
      var m = (err && err.message) || '';
      msg.textContent = /503/.test(m)
        ? 'Search is not set up yet (503). Ask the host to add the YouTube API key.'
        : 'Search failed' + (m ? ': ' + m : '.') + ' Try again.';
    });
  });
  function renderResults(animate) {
    var ul = $('results');
    ul.textContent = '';
    results.forEach(function (r, i) {
      var li = el('li', 'item');
      li.style.setProperty('--i', i);
      var img = el('img');
      img.src = r.thumb || ''; img.alt = ''; img.loading = 'lazy';
      var info = el('div', 'info');
      info.appendChild(el('div', 'label', r.channel));
      info.appendChild(el('div', 'title', r.title));
      var b = el('button', 'add' + (added[r.videoId] ? ' done' : ''), added[r.videoId] ? 'Queued ✓' : 'Add');
      b.type = 'button';
      b.disabled = !!added[r.videoId];
      b.addEventListener('click', function () { add(r, b); });
      li.appendChild(img); li.appendChild(info); li.appendChild(b);
      ul.appendChild(li);
    });
    if (animate) { ul.classList.remove('go'); void ul.offsetWidth; ul.classList.add('go'); }
  }
  function add(r, b) {
    b.disabled = true; b.textContent = 'Adding…';
    KQ.addSong(room, { videoId: r.videoId, title: r.title, channel: r.channel, thumb: r.thumb, singer: singer })
      .then(function (row) {
        added[r.videoId] = true;
        b.textContent = 'Queued ✓';
        b.classList.add('done');
        return KQ.getQueue(room).then(function (q) {
          queue = q; renderAll();
          var n = 0;
          for (var i = 0; i < q.length; i++) {
            if (q[i].status === 'queued') n++;
            if (row && q[i].id === row.id) break;
          }
          toast(n <= 1 ? "You're up next!" : "Added! You're #" + n + ' in line');
        });
      }).catch(function (err) {
        b.disabled = false; b.textContent = 'Add';
        toast("Couldn't add: " + ((err && err.message) || 'error'));
      });
  }

  // ---- queue ----
  function refreshQueue() {
    KQ.getQueue(room).then(function (q) { queue = q || []; renderAll(); }).catch(function () {});
  }
  function renderQueue() {
    var n = queue.length;
    $('qSub').textContent = n + (n === 1 ? ' song' : ' songs');
    var ol = $('queue');
    ol.textContent = '';
    var newSeen = {}, pos = 0, shown = 0;
    queue.forEach(function (r) {
      var playing = r.status === 'playing';
      if (!playing) pos++;
      newSeen[r.id] = true;
      var mine = r.singer === singer;
      if (filter === 'mine' && !mine) return;
      shown++;
      var li = el('li', 'item' + (playing ? ' dark' : '') + (seen && !seen[r.id] ? ' in' : ''));
      li.appendChild(playing ? el('span', 'now-pill', 'NOW') : el('div', 'num', String(pos)));
      var info = el('div', 'info');
      info.appendChild(el('div', 'label', r.singer + (mine ? ' · You' : '')));
      info.appendChild(el('div', 'title', r.title));
      li.appendChild(info);
      if (mine && !playing) {
        var b = el('button', 'rm', 'Remove');
        b.type = 'button';
        b.addEventListener('click', function () {
          b.disabled = true;
          KQ.setStatus(r.id, 'removed').then(function () {
            delete added[r.video_id];
            li.classList.add('out');
            setTimeout(refreshQueue, 220);
            renderResults();
          }).catch(function () { b.disabled = false; toast("Couldn't remove"); });
        });
        li.appendChild(b);
      }
      ol.appendChild(li);
    });
    seen = newSeen;
    var empty = $('queueEmpty');
    empty.hidden = shown > 0;
    empty.textContent = filter === 'mine' ? "You haven't added a song yet." : 'Nobody in line yet. Add a song!';
  }

  init();
})();
