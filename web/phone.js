(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var room = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  var singer = '';
  var queue = [];
  var added = {};          // videoId -> true for songs added in this visit
  var unsub = null, toastTimer = 0;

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
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2800);
  }
  function getSinger() {
    try { return (localStorage.getItem('kq-singer') || '').trim(); } catch (e) { return ''; }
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
  $('changeName').addEventListener('click', function (e) { e.preventDefault(); askName(); });

  // ---- main ----
  function startMain() {
    $('who').textContent = singer;
    $('roomCode').textContent = room;
    show('main');
    if (!unsub) {
      unsub = KQ.subscribe(room, refreshQueue);
      refreshQueue();
    } else renderQueue();
    renderResultsState();
  }
  function tab(which) {
    var s = which === 'search';
    $('paneSearch').hidden = !s;
    $('paneQueue').hidden = s;
    $('tabSearch').setAttribute('aria-selected', s);
    $('tabQueue').setAttribute('aria-selected', !s);
  }
  $('tabSearch').addEventListener('click', function () { tab('search'); });
  $('tabQueue').addEventListener('click', function () { tab('queue'); });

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
      renderResults();
    }).catch(function (err) {
      results = []; renderResults();
      msg.className = 'msg';
      var m = (err && err.message) || '';
      msg.textContent = /503/.test(m)
        ? 'Search is not set up yet (503). Ask the host to add the YouTube API key.'
        : 'Search failed' + (m ? ': ' + m : '.') + ' Try again.';
    });
  });
  function renderResultsState() { renderResults(); }
  function renderResults() {
    var ul = $('results');
    ul.textContent = '';
    results.forEach(function (r) {
      var li = el('li', 'card');
      var img = el('img');
      img.src = r.thumb || ''; img.alt = ''; img.loading = 'lazy';
      var info = el('div', 'info');
      info.appendChild(el('div', 'title', r.title));
      info.appendChild(el('div', 'sub', r.channel));
      var b = el('button', 'btn', added[r.videoId] ? 'Queued ✓' : 'Add');
      b.type = 'button';
      b.disabled = !!added[r.videoId];
      b.addEventListener('click', function () { add(r, b); });
      li.appendChild(img); li.appendChild(info); li.appendChild(b);
      ul.appendChild(li);
    });
  }
  function add(r, b) {
    b.disabled = true; b.textContent = 'Adding…';
    KQ.addSong(room, { videoId: r.videoId, title: r.title, channel: r.channel, thumb: r.thumb, singer: singer })
      .then(function (row) {
        added[r.videoId] = true;
        b.textContent = 'Queued ✓';
        return KQ.getQueue(room).then(function (q) {
          queue = q; renderQueue();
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
    KQ.getQueue(room).then(function (q) { queue = q || []; renderQueue(); }).catch(function () {});
  }
  function renderQueue() {
    var now = null, rest = [];
    queue.forEach(function (r) { if (r.status === 'playing' && !now) now = r; else rest.push(r); });
    $('qCount').textContent = queue.length;
    var nowEl = $('now');
    nowEl.hidden = !now;
    if (now) {
      nowEl.textContent = '';
      nowEl.appendChild(el('small', '', 'Now singing'));
      nowEl.appendChild(document.createTextNode(now.singer + ' – ' + now.title));
    }
    $('queueEmpty').hidden = queue.length > 0;
    var ol = $('queue');
    ol.textContent = '';
    rest.forEach(function (r, i) {
      var mine = r.singer === singer;
      var li = el('li', 'card' + (mine ? ' mine' : ''));
      var info = el('div', 'info');
      info.appendChild(el('div', 'title', r.title));
      info.appendChild(el('div', 'sub', r.singer + (mine ? ' (you)' : '')));
      li.appendChild(el('div', 'num', String(i + 1)));
      li.appendChild(info);
      if (mine) {
        var b = el('button', 'btn rm', 'Remove');
        b.type = 'button';
        b.addEventListener('click', function () {
          b.disabled = true;
          KQ.setStatus(r.id, 'removed').then(function () {
            delete added[r.video_id];
            refreshQueue(); renderResults();
          }).catch(function () { b.disabled = false; toast("Couldn't remove"); });
        });
        li.appendChild(b);
      }
      ol.appendChild(li);
    });
  }

  init();
})();
