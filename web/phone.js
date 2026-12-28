(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var room = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  var singer = '';
  var queue = [];
  var added = {};          // videoId -> true for songs added in this visit
  var unsub = null, toastTimer = 0, current = 'home', filter = 'all', seen = null;
  var TABS = { home: 0, queue: 1, me: 2 };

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
      askPhotos();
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
    $('searchBtn').classList.toggle('on', which === 'search');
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
  $('searchBtn').addEventListener('click', function () { go('search', true); });
  $('mini').addEventListener('click', function () { go('queue'); });
  $('shelfHead').addEventListener('click', function () { go('queue'); });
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

  // ---- home photos: sent by the TV in this room and kept on this phone, so they also show while the TV is off ----
  function askPhotos() {
    var got = [], done = false, saved = null;
    try { saved = JSON.parse(localStorage.getItem('kq-photos')); } catch (e) {}
    if (saved) showPhotos(saved);
    var send = KQ.link(room, function (m) {
      if (done || !m || !/^data:image\/jpeg;base64,/.test(m.photo) || !(m.of >= 1 && m.of <= 12) || !(m.i >= 0 && m.i < m.of)) return;
      got[m.i] = m.photo;
      if (Object.keys(got).length < m.of) return;
      done = true;
      try { localStorage.setItem('kq-photos', JSON.stringify(got)); } catch (e) {} // storage full or blocked: ask again next time
      if (!saved) showPhotos(got); // a newer set shows on the next open
    }, function () { if (!done) send({ wantPhotos: true }); });
  }
  function showPhotos(urls) {
    var box = $('photos'), dots = $('dots'), timer = 0;
    urls.forEach(function (u) {
      var img = el('img');
      img.alt = ''; img.src = u;
      box.appendChild(img);
      dots.appendChild(el('i'));
    });
    var at = function () { return Math.round(box.scrollLeft / (box.clientWidth || 1)); };
    var paint = function () {
      Array.prototype.forEach.call(dots.children, function (d, i) { d.className = i === at() ? 'on' : ''; });
      clearTimeout(timer); // a swipe restarts the wait
      timer = setTimeout(function () {
        if (!matchMedia('(prefers-reduced-motion:reduce)').matches) box.scrollTo({ left: (at() + 1) % urls.length * box.clientWidth, behavior: 'smooth' });
        paint();
      }, 6000);
    };
    box.addEventListener('scroll', paint, { passive: true });
    paint();
  }

  // ---- home ----
  function renderHome() {
    var h = new Date().getHours();
    $('greet').textContent = 'Good ' + (h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening') + ',';
    $('who').textContent = singer;
    var now = queue.filter(function (r) { return r.status === 'playing'; })[0];
    var next = queue.filter(function (r) { return r.status !== 'playing'; });
    $('nowThumb').hidden = !now;
    if (now) $('nowThumb').src = now.thumb || '';
    $('nowTitle').textContent = now ? now.title : 'Not Playing';
    $('nowSinger').textContent = now ? now.singer : next.length + ' in line';
    $('nowEq').hidden = !now;
    $('shelfEmpty').hidden = next.length > 0;
    var ul = $('shelf');
    ul.textContent = '';
    next.slice(0, 10).forEach(function (r) {
      var li = el('li');
      li.appendChild(art(r.thumb));
      li.appendChild(el('div', 'title', r.title));
      li.appendChild(el('div', 'sub', r.singer));
      ul.appendChild(li);
    });
  }
  function art(src) {
    var img = el('img', 'art');
    img.alt = ''; img.loading = 'lazy';
    if (src) img.src = src;
    return img;
  }

  // ---- search ----
  var results = [], typing = 0, seq = 0; // seq: a reply only counts if nothing was typed or searched since
  $('q').addEventListener('input', function () {
    var q = $('q').value.trim(), mine = ++seq;
    clearTimeout(typing);
    $('qClear').hidden = !$('q').value;
    results = []; renderResults();
    $('searchMsg').textContent = '';
    if (q.length < 2) return renderSuggest('', []);
    typing = setTimeout(function () {
      suggest(q).catch(function () { return []; }).then(function (list) {
        if (mine === seq) renderSuggest(q, list);
      });
    }, 250);
  });
  $('qClear').addEventListener('click', function () {
    $('q').value = '';
    $('q').dispatchEvent(new Event('input'));
    $('q').focus();
  });
  // Apple's public song search: free, no key, so typing never spends the YouTube quota.
  // Do not add media=music: on iPhones Apple then redirects to the Music app and the request fails.
  function suggest(q) {
    return fetch('https://itunes.apple.com/search?entity=song&limit=15&country=PH&term=' + encodeURIComponent(q))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        var had = {};
        return d.results.filter(function (r) {
          var k = (r.trackName + '|' + r.artistName).toLowerCase();
          return r.trackName && !had[k] && (had[k] = true);
        }).slice(0, 8);
      });
  }
  function renderSuggest(q, list) {
    var ul = $('suggest');
    ul.textContent = '';
    if (!q) return;
    var row = function (img, title, sub, term) {
      var li = el('li'), b = el('button', 'item'), info = el('div', 'info');
      b.type = 'button';
      info.appendChild(el('div', 'title', title));
      if (sub) info.appendChild(el('div', 'sub', sub));
      b.appendChild(img); b.appendChild(info);
      b.addEventListener('click', function () { $('q').value = term; search(); });
      li.appendChild(b); ul.appendChild(li);
    };
    row(el('span', 'art glyph'), 'Search “' + q + '”', '', q);
    list.forEach(function (r) {
      row(art(r.artworkUrl100), r.trackName, 'Song · ' + r.artistName, (r.trackName + ' ' + r.artistName).slice(0, 80));
    });
  }
  $('searchForm').addEventListener('submit', function (e) { e.preventDefault(); search(); });
  function search() {
    var q = $('q').value.trim(), msg = $('searchMsg'), mine = ++seq;
    clearTimeout(typing);
    if (q.length < 2) { msg.className = 'msg'; msg.textContent = 'Type at least 2 characters.'; return; }
    $('q').blur();
    $('qClear').hidden = false;
    renderSuggest('', []);
    results = []; renderResults();
    msg.className = 'msg note'; msg.textContent = 'Searching…';
    KQ.search(q).then(function (r) {
      if (mine !== seq) return;
      results = r || [];
      msg.textContent = results.length ? '' : 'No results. Try different words.';
      renderResults(true);
    }).catch(function (err) {
      if (mine !== seq) return;
      msg.className = 'msg';
      var m = (err && err.message) || '';
      msg.textContent = /503/.test(m)
        ? 'Search is not set up yet (503). Ask the host to add the YouTube API key.'
        : 'Search failed' + (m ? ': ' + m : '.') + ' Try again.';
    });
  }
  function setAdd(b, r, state) { // state: '' | 'busy' | 'done'
    b.className = 'add ' + state;
    b.disabled = !!state;
    b.setAttribute('aria-label', (state === 'done' ? 'Queued: ' : state ? 'Adding ' : 'Add ') + r.title);
  }
  function renderResults(animate) {
    var ul = $('results');
    ul.textContent = '';
    results.forEach(function (r, i) {
      var li = el('li', 'item');
      li.style.setProperty('--i', i);
      var info = el('div', 'info');
      info.appendChild(el('div', 'title', r.title));
      info.appendChild(el('div', 'sub', r.channel));
      var b = el('button');
      b.type = 'button';
      setAdd(b, r, added[r.videoId] ? 'done' : '');
      b.addEventListener('click', function () { add(r, b); });
      li.appendChild(art(r.thumb)); li.appendChild(info); li.appendChild(b);
      ul.appendChild(li);
    });
    if (animate) { ul.classList.remove('go'); void ul.offsetWidth; ul.classList.add('go'); }
  }
  function add(r, b) {
    setAdd(b, r, 'busy');
    KQ.addSong(room, { videoId: r.videoId, title: r.title, channel: r.channel, thumb: r.thumb, singer: singer })
      .then(function (row) {
        added[r.videoId] = true;
        setAdd(b, r, 'done');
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
        setAdd(b, r, '');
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
      var li = el('li', 'item' + (playing ? ' playing' : '') + (seen && !seen[r.id] ? ' in' : ''));
      li.appendChild(art(r.thumb));
      var info = el('div', 'info');
      info.appendChild(el('div', 'title', r.title));
      info.appendChild(el('div', 'sub', (playing ? 'Now singing · ' : pos + ' · ') + r.singer + (mine ? ' (you)' : '')));
      li.appendChild(info);
      if (mine && !playing) {
        var b = el('button', 'rm');
        b.setAttribute('aria-label', 'Remove ' + r.title);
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
