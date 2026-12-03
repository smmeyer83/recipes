(function () {
  'use strict';
  var app = document.getElementById('app');
  var R = [], BY = {};
  var FACETS = [['cuisine', 'Cuisine'], ['method', 'Method'], ['protein', 'Protein'], ['course', 'Course']];
  var state = { q: '', sel: {}, k: 1, wake: false, listScroll: 0 };
  var wakeLock = null;

  // ---------- storage (check-offs) ----------
  function loadChecks(id) { try { return JSON.parse(localStorage.getItem('chk:' + id) || '{}'); } catch (e) { return {}; } }
  function saveChecks(id, c) { try { localStorage.setItem('chk:' + id, JSON.stringify(c)); } catch (e) {} }

  // ---------- helpers ----------
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function allTags(r) { var o = []; FACETS.forEach(function (f) { o = o.concat(r.tags[f[0]] || []); }); return o.concat(r.tags.other || []); }

  // ---------- scaling (only leading quantities; everything else stays as written) ----------
  var FR = { '½': 0.5, '⅓': 1 / 3, '¼': 0.25, '¾': 0.75, '⅔': 2 / 3 };
  var NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+\\s*[½⅓¼¾⅔]|\\d*\\.\\d+|\\d+|[½⅓¼¾⅔])';
  var RE = new RegExp('^(\\(?)(' + NUM + ')(\\s*[-–]\\s*(' + NUM + '))?(\\)?)(?=\\s|[a-zA-Z]|$)');
  function num(s) {
    s = s.trim(); var m;
    if ((m = s.match(/^(\d+)\s*([½⅓¼¾⅔])$/))) return +m[1] + FR[m[2]];
    if (FR[s] !== undefined) return FR[s];
    if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[1] + +m[2] / +m[3];
    if ((m = s.match(/^(\d+)\/(\d+)$/))) return +m[1] / +m[2];
    if (/^\d*\.?\d+$/.test(s)) return parseFloat(s);
    return null;
  }
  function fmt(x) {
    var w = Math.floor(x + 1e-9), f = x - w;
    var opts = [[0, ''], [1 / 6, '⅙'], [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.375, '⅜'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
    var best = opts[0];
    opts.forEach(function (o) { if (Math.abs(o[0] - f) < Math.abs(best[0] - f)) best = o; });
    if (Math.abs(best[0] - f) > 0.04) return String(Math.round(x * 100) / 100);
    var W = best[0] === 1 ? w + 1 : w;
    return ((W > 0 ? String(W) : '') + best[1]) || '0';
  }
  function scaleLine(line, k) {
    if (k === 1) return line;
    var m = line.match(RE); if (!m) return line;
    var a = num(m[2]); if (a === null) return line;
    var out = m[1] + fmt(a * k);
    if (m[4]) { var b = num(m[4]); if (b === null) return line; out += '–' + fmt(b * k); }
    return out + m[5] + line.slice(m[0].length);
  }

  // ---------- list view ----------
  function facetVals(key) {
    var c = {};
    R.forEach(function (r) { (r.tags[key] || []).forEach(function (v) { c[v] = (c[v] || 0) + 1; }); });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a] || a.localeCompare(b); });
  }
  function haystack(r) {
    var orig = []; Object.keys(r.tagsOriginal || {}).forEach(function (k) { orig = orig.concat(r.tagsOriginal[k]); });
    return [r.title].concat(r.ingredients.map(function (i) { return i.t; }), allTags(r), orig, r.notes, r.gaps).join(' ').toLowerCase();
  }
  function filtered() {
    var words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    return R.filter(function (r) {
      for (var i = 0; i < FACETS.length; i++) {
        var v = state.sel[FACETS[i][0]];
        if (v && (r.tags[FACETS[i][0]] || []).indexOf(v) < 0) return false;
      }
      return words.every(function (w) { return r._h.indexOf(w) >= 0; });
    });
  }
  function renderList() {
    releaseWake();
    var facets = FACETS.map(function (f) {
      var chips = facetVals(f[0]).map(function (v) {
        return '<button class="chip" data-facet="' + f[0] + '" data-v="' + esc(v) + '" aria-pressed="' + (state.sel[f[0]] === v) + '">' + esc(v) + '</button>';
      }).join('');
      return '<div class="facet"><span>' + f[1] + '</span><div class="chips">' + chips + '</div></div>';
    }).join('');
    app.innerHTML =
      '<div class="top" id="top"><h1>Recipes</h1><p class="sub">' + R.length + ' recipes from your Apple Notes</p>' +
      '<input class="search" id="q" type="search" placeholder="Search titles, ingredients, tags, notes" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="' + esc(state.q) + '">' +
      '<div class="facets">' + facets + '</div></div>' +
      '<div class="bar"><span id="count"></span><button class="link" id="clear">Clear</button></div>' +
      '<ul class="list" id="list"></ul>';
    fillList();
    window.scrollTo(0, state.listScroll || 0);
  }
  function fillList() {
    var l = filtered();
    document.getElementById('count').textContent = l.length + (l.length === 1 ? ' recipe' : ' recipes');
    document.getElementById('clear').style.visibility = (state.q || Object.keys(state.sel).some(function (k) { return state.sel[k]; })) ? 'visible' : 'hidden';
    document.getElementById('list').innerHTML = l.length ? l.map(function (r) {
      var meta = FACETS.map(function (f) { return (r.tags[f[0]] || []).join('/'); }).filter(Boolean).join(' · ');
      return '<li><button class="item" data-id="' + esc(r.id) + '"><div class="t">' + esc(r.title) + '</div><div class="m">' + esc(meta) + '</div>' +
        (r.serves ? '<div class="s">' + esc(r.servings) + '</div>' : '') + '</button></li>';
    }).join('') : '<li class="empty">No recipes match. Try fewer words or clear the filters.</li>';
  }

  // ---------- detail view ----------
  function groupBy(items) {
    var out = [];
    items.forEach(function (it, idx) {
      if (!out.length || out[out.length - 1].g !== it.g) out.push({ g: it.g, items: [] });
      out[out.length - 1].items.push({ t: it.t, i: idx });
    });
    return out;
  }
  function renderDetail(id) {
    var r = BY[id];
    if (!r) { location.hash = ''; return; }
    var chk = loadChecks(id);
    var k = r.serves ? state.k : 1;
    var props = [];
    if (r.servings) props.push(['Servings', r.servings]);
    Object.keys(r.times || {}).forEach(function (t) { props.push([cap(t), r.times[t]]); });
    if (r.temps && r.temps.length) props.push(['Temps', r.temps.join(', ')]);
    var h = '<div class="nav"><button class="back" id="back">‹ All recipes</button></div><div class="wrap"><h1>' + esc(r.title) + '</h1>' +
      '<div class="tags">' + esc(allTags(r).join(' · ')) + '</div>';
    if (r.twin && BY[r.twin]) {
      h += '<p class="hint">' + esc(r.twinText || '') + '</p><button class="btn" data-open="' + esc(r.twin) + '">Open ' + esc(BY[r.twin].title) + '</button>';
    }
    h += '<div class="card"><button class="switch" id="wake" role="switch" aria-checked="' + state.wake + '" style="display:none"><span>Keep screen awake while cooking</span><span class="sw"></span></button></div>';
    if (props.length) {
      h += '<div class="card">' + props.map(function (p) { return '<div class="row"><span class="k">' + esc(p[0]) + '</span><span class="v">' + esc(p[1]) + '</span></div>'; }).join('') + '</div>';
    }
    if (r.serves) {
      var lo = r.serves[0] * k, hi = r.serves[1] * k;
      h += '<h2>Scale</h2><div class="seg" id="seg">' + [[0.5, '½×'], [1, '1×'], [1.5, '1½×'], [2, '2×'], [3, '3×']].map(function (o) {
        return '<button data-k="' + o[0] + '" aria-pressed="' + (o[0] === k) + '">' + o[1] + '</button>';
      }).join('') + '</div><p class="makes">Makes about ' + fmt(lo) + (hi !== lo ? '–' + fmt(hi) : '') + ' (original: ' + esc(r.servings) + '). Scales lines that start with a number; everything else stays as written.</p>';
    }
    if (r.ingredients.length) {
      h += '<h2>Ingredients<button class="link reset" id="reset">Uncheck all</button></h2><div class="card">';
      groupBy(r.ingredients).forEach(function (g) {
        if (g.g) h += '<h3>' + esc(g.g) + '</h3>';
        h += '<ul class="checks">' + g.items.map(function (x) {
          return '<li><button class="chk" role="checkbox" aria-checked="' + !!chk['i' + x.i] + '" data-key="i' + x.i + '"><span class="box">✓</span><span class="txt">' + esc(scaleLine(x.t, k)) + '</span></button></li>';
        }).join('') + '</ul>';
      });
      h += '</div>';
    }
    if (r.steps.length) {
      h += '<h2>Steps' + (r.ingredients.length ? '' : '<button class="link reset" id="reset">Uncheck all</button>') + '</h2><div class="card">';
      var n = 0;
      groupBy(r.steps).forEach(function (g) {
        if (g.g) h += '<h3>' + esc(g.g) + '</h3>';
        h += '<ul class="checks">' + g.items.map(function (x) {
          n++;
          return '<li><button class="chk" role="checkbox" aria-checked="' + !!chk['s' + x.i] + '" data-key="s' + x.i + '"><span class="num">' + n + '</span><span class="txt">' + esc(x.t) + '</span></button></li>';
        }).join('') + '</ul>';
      });
      h += '</div>';
    }
    if (r.notes.length) h += '<h2>Notes</h2><div class="card"><ul class="notes">' + r.notes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    if (r.source) h += '<h2>Source</h2><div class="card"><a class="src" href="' + esc(r.source) + '" target="_blank" rel="noopener">' + esc(r.source) + '</a></div>';
    if (r.gaps.length) h += '<div class="import"><b>Import notes</b>' + r.gaps.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div>';
    h += '</div>';
    app.innerHTML = h;
    window.scrollTo(0, 0);
    setupWake();
  }

  // ---------- wake lock ----------
  function setupWake() {
    var b = document.getElementById('wake');
    if (!b || !('wakeLock' in navigator)) return;
    b.style.display = 'flex';
    if (state.wake) acquireWake();
  }
  function acquireWake() {
    if (!('wakeLock' in navigator)) return Promise.resolve();
    return navigator.wakeLock.request('screen').then(function (l) {
      wakeLock = l; l.addEventListener('release', function () { if (wakeLock === l) wakeLock = null; });
    }).catch(function () {
      state.wake = false; var b = document.getElementById('wake'); if (b) b.setAttribute('aria-checked', 'false');
    });
  }
  function releaseWake() { if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; } }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.wake && !wakeLock && /^#\/r\//.test(location.hash)) acquireWake();
  });

  // ---------- events ----------
  app.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.classList.contains('item')) { state.listScroll = window.scrollY; state.k = 1; location.hash = '#/r/' + t.getAttribute('data-id'); return; }
    if (t.id === 'back') { if (history.length > 1 && state.fromList) history.back(); else location.hash = ''; return; }
    if (t.hasAttribute('data-open')) { state.k = 1; location.hash = '#/r/' + t.getAttribute('data-open'); return; }
    if (t.classList.contains('chip')) {
      var f = t.getAttribute('data-facet'), v = t.getAttribute('data-v');
      state.sel[f] = state.sel[f] === v ? '' : v;
      Array.prototype.forEach.call(document.querySelectorAll('.chip[data-facet="' + f + '"]'), function (c) { c.setAttribute('aria-pressed', String(c.getAttribute('data-v') === state.sel[f])); });
      fillList(); return;
    }
    if (t.id === 'clear') { state.q = ''; state.sel = {}; document.getElementById('q').value = ''; Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (c) { c.setAttribute('aria-pressed', 'false'); }); fillList(); return; }
    var id = currentId();
    if (t.id === 'wake') {
      state.wake = !state.wake; t.setAttribute('aria-checked', String(state.wake));
      if (state.wake) acquireWake(); else releaseWake(); return;
    }
    if (t.parentNode && t.parentNode.id === 'seg') { state.k = parseFloat(t.getAttribute('data-k')); renderDetail(id); return; }
    if (t.id === 'reset') {
      saveChecks(id, {});
      Array.prototype.forEach.call(document.querySelectorAll('.chk'), function (c) { c.setAttribute('aria-checked', 'false'); }); return;
    }
    if (t.classList.contains('chk')) {
      var c = loadChecks(id), key = t.getAttribute('data-key');
      if (c[key]) delete c[key]; else c[key] = 1;
      saveChecks(id, c); t.setAttribute('aria-checked', String(!!c[key]));
    }
  });
  app.addEventListener('input', function (e) { if (e.target.id === 'q') { state.q = e.target.value; fillList(); } });
  app.addEventListener('keydown', function (e) { if (e.target.id === 'q' && e.key === 'Enter') e.target.blur(); });
  window.addEventListener('scroll', function () { var t = document.getElementById('top'); if (t) t.classList.toggle('scrolled', window.scrollY > 4); }, { passive: true });

  function currentId() { var m = location.hash.match(/^#\/r\/(.+)$/); return m ? decodeURIComponent(m[1]) : null; }
  var first = true;
  function route() {
    var id = currentId();
    state.fromList = !first && !!id;
    if (id) renderDetail(id); else renderList();
    first = false;
  }
  window.addEventListener('hashchange', function () { state.fromList = true; var id = currentId(); if (id) renderDetail(id); else renderList(); });

  // ---------- boot ----------
  fetch('recipes.json').then(function (r) { return r.json(); }).then(function (d) {
    R = d.recipes; R.forEach(function (r) { BY[r.id] = r; r._h = haystack(r); });
    route();
  }).catch(function () {
    app.innerHTML = '<div class="empty">Couldn’t load the recipes. Open the app once while online.</div>';
  });
  if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
})();
