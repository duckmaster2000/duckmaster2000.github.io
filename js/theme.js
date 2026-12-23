// Colours: dark or light, and a colour scheme (the original amber, or red, orange, yellow, green, blue,
// purple, pink, brown or grey), chosen with the button in the header. Both choices are kept in this browser.
// Loaded in <head> without defer on every page, so a page never shows the other colours first. A scheme tints the
// backgrounds and lines and sets the accent; text keeps its colours, so it reads the same in every scheme.
(function () {
  var KEY = 'prep.theme';          // 'light', or nothing for dark
  var SCHEME_KEY = 'prep.scheme';  // one of SCHEMES' ids, or nothing for the original
  var root = document.documentElement;

  // hue; surface saturation in dark and light; accent [h, s, l] in dark and light. The accents keep at least
  // 5:1 contrast with the backgrounds of their mode, and the text at least 15:1.
  var SCHEMES = [
    { id: '', name: 'Original', swatch: '#e2a65a' },
    { id: 'red', name: 'Red', h: 0, sd: 38, sl: 55, ad: [0, 88, 73], al: [0, 66, 42] },
    { id: 'orange', name: 'Orange', h: 25, sd: 40, sl: 60, ad: [25, 90, 65], al: [22, 85, 38] },
    { id: 'yellow', name: 'Yellow', h: 48, sd: 36, sl: 60, ad: [46, 90, 61], al: [40, 95, 28] },
    { id: 'green', name: 'Green', h: 140, sd: 32, sl: 45, ad: [140, 52, 61], al: [140, 60, 30] },
    { id: 'blue', name: 'Blue', h: 215, sd: 40, sl: 55, ad: [212, 85, 69], al: [215, 75, 40] },
    { id: 'purple', name: 'Purple', h: 270, sd: 36, sl: 50, ad: [268, 76, 75], al: [268, 55, 45] },
    { id: 'pink', name: 'Pink', h: 330, sd: 36, sl: 55, ad: [330, 80, 75], al: [330, 65, 40] },
    { id: 'brown', name: 'Brown', h: 28, sd: 30, sl: 36, ad: [28, 52, 61], al: [25, 50, 34] },
    { id: 'grey', name: 'Grey', h: 0, sd: 0, sl: 0, ad: [0, 0, 78], al: [0, 0, 34] },
    // pine-green surfaces, a candy-red accent, and a snowy scene with falling snow (decorate() below)
    { id: 'christmas', name: 'Christmas', h: 150, sd: 34, sl: 30, ad: [355, 82, 68], al: [355, 72, 40], dot: 'linear-gradient(135deg, #d9343f 50%, #2f8a4e 50%)' }
  ];
  function find(id) {
    for (var i = 0; i < SCHEMES.length; i++) if (SCHEMES[i].id === id) return SCHEMES[i];
    return null;
  }

  function hsl(h, s, l, a) {
    return a === undefined ? 'hsl(' + h + ', ' + s + '%, ' + l + '%)' : 'hsla(' + h + ', ' + s + '%, ' + l + '%, ' + a + ')';
  }
  // The variables every page's CSS uses (css/app.css, css/builder.css, lectures/lectures.css,
  // problemset/problemset.css), for one scheme in one mode.
  function vars(sc, light) {
    var h = sc.h;
    var a = light ? sc.al : sc.ad;
    var s = light ? sc.sl : sc.sd;
    var v = light ? {
      '--bg': hsl(h, s, 96), '--bg-raised': hsl(h, s, 99), '--bg-sunken': hsl(h, Math.round(s * 0.7), 91),
      '--bg-hover': hsl(h, Math.round(s * 0.6), 92), '--line': hsl(h, Math.round(s * 0.55), 85),
      '--line-strong': hsl(h, Math.round(s * 0.45), 76), '--card-hover': hsl(h, s, 98),
      '--header-bg': hsl(h, s, 96, 0.88), '--header-bg-solid': hsl(h, s, 96, 0.92), '--bar-bg': hsl(h, s, 96, 0.94),
      '--accent-soft': hsl(a[0], a[1], a[2], 0.12)
    } : {
      '--bg': hsl(h, s, 7), '--bg-raised': hsl(h, s, 10), '--bg-sunken': hsl(h, s, 4.5),
      '--bg-hover': hsl(h, s, 13), '--line': hsl(h, Math.round(s * 0.8), 17),
      '--line-strong': hsl(h, Math.round(s * 0.7), 23), '--card-hover': hsl(h, s, 12),
      '--header-bg': hsl(h, s, 7, 0.88), '--header-bg-solid': hsl(h, s, 7, 0.92), '--bar-bg': hsl(h, s, 7, 0.94),
      '--accent-soft': hsl(a[0], a[1], a[2], 0.14)
    };
    v['--accent'] = hsl(a[0], a[1], a[2]);
    return Object.keys(v).map(function (k) { return k + ':' + v[k]; }).join(';');
  }

  // Written into the page once; more specific than each page's own :root rules, so it wins wherever it loads.
  var style = document.createElement('style');
  style.textContent = SCHEMES.filter(function (sc) { return sc.id; }).map(function (sc) {
    return ':root[data-scheme="' + sc.id + '"]{' + vars(sc, false) + '}' +
      ':root[data-theme="light"][data-scheme="' + sc.id + '"]{' + vars(sc, true) + '}';
  }).join('\n') + '\n' + [
    // the menu: its own look, from the page's colours
    '.theme-menu{position:fixed;z-index:1000;width:244px;padding:14px;border:1px solid var(--line-strong,#3a3935);border-radius:10px;background:var(--bg-raised,#1a1a18);color:var(--ink,#ece9e3);box-shadow:0 10px 30px rgba(0,0,0,.28);font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}',
    '.theme-menu[hidden]{display:none}',
    '.theme-menu .tm-label{margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#8e8a81)}',
    '.theme-menu .tm-label+*{margin-bottom:14px}',
    '.theme-menu .tm-seg{display:flex;gap:4px;padding:3px;border:1px solid var(--line,#2b2a27);border-radius:8px}',
    '.theme-menu .tm-seg button{flex:1;padding:5px 0;border:0;border-radius:6px;background:transparent;color:var(--muted,#8e8a81);font:inherit;cursor:pointer}',
    '.theme-menu .tm-seg button[aria-pressed="true"]{background:var(--bg-sunken,#0c0c0b);color:var(--ink,#ece9e3)}',
    '.theme-menu .tm-grid{display:grid;grid-template-columns:1fr 1fr;gap:2px;margin-bottom:0!important}',
    '.theme-menu .tm-grid button{display:flex;align-items:center;gap:8px;padding:6px 7px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--ink-2,#c3bfb6);font:inherit;text-align:left;cursor:pointer}',
    '.theme-menu .tm-grid button:hover{background:var(--bg-sunken,#0c0c0b);color:var(--ink,#ece9e3)}',
    '.theme-menu .tm-grid button[aria-pressed="true"]{border-color:var(--accent,#e2a65a);color:var(--ink,#ece9e3)}',
    '.theme-menu .tm-dot{flex:none;width:14px;height:14px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(127,127,127,.35)}',
    '.theme-menu button:focus-visible{outline:2px solid var(--accent,#e2a65a);outline-offset:1px}',
    // Wide screens: a taller header with larger type, the same on every page (each page's header is 64px otherwise)
    '@media (min-width:1280px){' +
      ':root .header-row,:root .bh-row,:root .site-header>div>div{height:74px}' +
      'html:root{--header-h:75px}' +
      ':root .brand{font-size:1.45rem}' +
      ':root .site-nav a,:root .bh-nav a,:root .site-tabs>.tab-btn,:root .site-tabs>.nav-link{padding:0 13px;font-size:.97rem}' +
      ':root .site-nav a[aria-current="page"]::after,:root .bh-nav a[aria-current="page"]::after,:root .site-tabs .active-bar{left:13px;right:13px}' +
      ':root .theme-toggle svg{width:19px;height:19px}' +
    '}',
    // Christmas: snowy hills along the bottom (pages scroll clear of them; the Model builder stops above them)
    ':root[data-scheme="christmas"]{--xmas-h:clamp(64px,7.5vw,118px)}',
    ':root[data-scheme="christmas"] body{padding-bottom:var(--xmas-h)}',
    ':root[data-scheme="christmas"] .bld{height:calc(100vh - var(--header-h) - var(--xmas-h));height:calc(100dvh - var(--header-h) - var(--xmas-h))}',
    '.xmas-scene{position:fixed;left:0;right:0;bottom:0;height:var(--xmas-h,96px);pointer-events:none;z-index:30}',
    '.xmas-scene svg{display:block;width:100%;height:100%}',
    '.xmas-snow{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:31}',
    '@media print{.xmas-scene,.xmas-snow{display:none}}'
  ].join('\n');
  document.head.appendChild(style);

  function chosenMode() {
    try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }
  function chosenScheme() {
    try { var id = localStorage.getItem(SCHEME_KEY) || ''; return find(id) ? id : ''; } catch (e) { return ''; }
  }
  function apply(mode, scheme) {
    if (mode === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    if (scheme) root.setAttribute('data-scheme', scheme);
    else root.removeAttribute('data-scheme');
    decorate();
  }
  apply(chosenMode(), chosenScheme());

  function mode() { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }
  function scheme() { return root.getAttribute('data-scheme') || ''; }

  function save(m, sc) {
    apply(m, sc);
    try {
      if (m === 'light') localStorage.setItem(KEY, 'light'); else localStorage.removeItem(KEY);
      if (sc) localStorage.setItem(SCHEME_KEY, sc); else localStorage.removeItem(SCHEME_KEY);
    } catch (e) { /* storage off: it lasts until the page is left */ }
    changed();
  }

  var button = null;
  var menu = null;
  var PALETTE = '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><path d="M10 2.2a7.8 7.8 0 1 0 0 15.6c1 0 1.6-.7 1.6-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6h1.9a3.9 3.9 0 0 0 3.9-3.9C18.2 5.2 14.5 2.2 10 2.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6.2" cy="9.6" r="1.1" fill="currentColor"/><circle cx="8.6" cy="6.2" r="1.1" fill="currentColor"/><circle cx="12.6" cy="6.4" r="1.1" fill="currentColor"/></svg>';

  function changed() {
    if (menu && !menu.hidden) fillMenu();
    window.dispatchEvent(new Event('themechange'));   // for what is drawn on a canvas (the Model builder's charts)
  }

  // Another tab, or the lesson around an embedded page, changed them.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY && e.key !== SCHEME_KEY && e.key !== null) return;
    apply(chosenMode(), chosenScheme());
    changed();
  });

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'onclick') node.addEventListener('click', attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { node.appendChild(c); });
    return node;
  }

  function fillMenu() {
    var m = mode(), sc = scheme();
    var swatch = function (s) {
      if (!s.id) return s.swatch;
      if (s.dot) return s.dot;
      return m === 'light' ? hsl(s.al[0], s.al[1], s.al[2]) : hsl(s.ad[0], s.ad[1], s.ad[2]);
    };
    menu.replaceChildren(
      el('p', { class: 'tm-label', id: 'tm-mode', text: 'Mode' }),
      el('div', { class: 'tm-seg', role: 'group', 'aria-labelledby': 'tm-mode' }, ['dark', 'light'].map(function (x) {
        return el('button', {
          type: 'button', 'aria-pressed': String(m === x), text: x === 'dark' ? 'Dark' : 'Light',
          onclick: function () { save(x, scheme()); }
        });
      })),
      el('p', { class: 'tm-label', id: 'tm-scheme', text: 'Colour' }),
      el('div', { class: 'tm-grid', role: 'group', 'aria-labelledby': 'tm-scheme' }, SCHEMES.map(function (s) {
        return el('button', {
          type: 'button', 'aria-pressed': String(sc === s.id),
          onclick: function () { save(mode(), s.id); }
        }, [el('span', { class: 'tm-dot', style: 'background:' + swatch(s) }), el('span', { text: s.name })]);
      }))
    );
  }

  function place() {
    var r = button.getBoundingClientRect();
    var w = menu.offsetWidth || 244;
    var left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.round(r.bottom + 8) + 'px';
  }

  function open() {
    if (!menu) {
      menu = el('div', { class: 'theme-menu', role: 'dialog', 'aria-label': 'Colours', hidden: '' });
      document.body.appendChild(menu);
    }
    fillMenu();
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    place();
    var first = menu.querySelector('[aria-pressed="true"]') || menu.querySelector('button');
    if (first) first.focus();
    setTimeout(function () {
      document.addEventListener('mousedown', outside, true);
      document.addEventListener('keydown', key, true);
      window.addEventListener('resize', close);
      window.addEventListener('scroll', place, true);
    }, 0);
  }
  function close(refocus) {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', key, true);
    window.removeEventListener('resize', close);
    window.removeEventListener('scroll', place, true);
    if (refocus === true) button.focus();
  }
  function outside(e) {
    if (menu.contains(e.target) || button.contains(e.target)) return;
    close();
  }
  function key(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
  }

  function addButton() {
    var nav = document.querySelector('.site-nav, .site-tabs, .bh-nav');
    if (!nav || document.body.classList.contains('embed')) return;   // a page shown inside a lesson has no header
    button = el('button', {
      type: 'button', class: 'theme-toggle', 'aria-label': 'Colours', title: 'Colours',
      'aria-haspopup': 'dialog', 'aria-expanded': 'false'
    });
    button.innerHTML = PALETTE;
    button.addEventListener('click', function () {
      if (menu && !menu.hidden) close(true); else open();
    });
    nav.insertAdjacentElement('afterend', button);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton);
  else addButton();

  /* ------------------------------------------------------------ Christmas: the scene and the snow */

  var scene = null, snow = null, snowStop = null;
  function decorate() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', decorate, { once: true }); return; }
    var on = root.getAttribute('data-scheme') === 'christmas' && window.self === window.top && !document.body.classList.contains('embed');
    if (!on) {
      if (scene) { scene.remove(); scene = null; }
      if (snowStop) { snowStop(); snowStop = null; }
      return;
    }
    if (!scene) {
      scene = document.createElement('div');
      scene.className = 'xmas-scene';
      scene.setAttribute('aria-hidden', 'true');
      scene.innerHTML = sceneSvg();
      document.body.appendChild(scene);
    }
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!snowStop && !still) snowStop = startSnow();
  }

  // Snowy hills, a gingerbread house or two, gingerbread men and candy canes. Drawn wide (1600 x 120) and
  // cut to the window, keeping the middle.
  function sceneSvg() {
    var parts = [];
    var cane = function (x, y, h, flip) {
      var d = 'M' + x + ' ' + y + ' V' + (y - h) + ' a9 9 0 0 ' + (flip ? 0 : 1) + ' ' + (flip ? -18 : 18) + ' 0 v6';
      return '<g stroke-linecap="round" fill="none">' +
        '<path d="' + d + '" stroke="#fff" stroke-width="7"/>' +
        '<path d="' + d + '" stroke="#d9343f" stroke-width="7" stroke-linecap="butt" stroke-dasharray="5 5"/></g>';
    };
    var man = function (x, y, s, tilt) {
      return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ') rotate(' + (tilt || 0) + ')">' +
        '<circle cx="0" cy="-37" r="9.5" fill="#b5703a"/>' +
        '<path d="M-7 -28 h14 l14 6 a4 4 0 0 1 -2 7 l-11 -3 v10 l8 15 a4.5 4.5 0 0 1 -8 4 l-8 -13 l-8 13 a4.5 4.5 0 0 1 -8 -4 l8 -15 v-10 l-11 3 a4 4 0 0 1 -2 -7 Z" fill="#b5703a"/>' +
        '<circle cx="-3.2" cy="-39" r="1.5" fill="#3a2414"/><circle cx="3.2" cy="-39" r="1.5" fill="#3a2414"/>' +
        '<path d="M-3.5 -34 q3.5 3 7 0" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round"/>' +
        '<circle cx="0" cy="-21" r="1.7" fill="#d9343f"/><circle cx="0" cy="-14" r="1.7" fill="#2f8a4e"/>' +
        '<path d="M15 -21 l3 -2 M-15 -21 l-3 -2 M5 5 l4 -1 M-5 5 l-4 -1" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></g>';
    };
    var house = function (x, y, w, h) {
      var roof = 'M' + (x - 8) + ' ' + (y - h) + ' L' + (x + w / 2) + ' ' + (y - h - w * 0.55) + ' L' + (x + w + 8) + ' ' + (y - h) + ' Z';
      var icing = '';
      for (var i = 0; i < 6; i++) icing += '<circle cx="' + (x - 6 + i * (w + 12) / 5) + '" cy="' + (y - h + 1) + '" r="5" fill="#fff"/>';
      var drops = '';
      var colors = ['#d9343f', '#2f8a4e', '#f2c14e', '#7fa7e8'];
      for (var j = 0; j < 4; j++) drops += '<circle cx="' + (x + w / 2 - 15 + j * 10) + '" cy="' + (y - h - w * 0.22 + Math.abs(j - 1.5) * 4) + '" r="3" fill="' + colors[j] + '"/>';
      return '<g>' +
        '<rect x="' + x + '" y="' + (y - h) + '" width="' + w + '" height="' + h + '" fill="#a8642f"/>' +
        '<path d="' + roof + '" fill="#8a4f24"/><path d="' + roof + '" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>' +
        icing + drops +
        '<rect x="' + (x + w / 2 - 9) + '" y="' + (y - 24) + '" width="18" height="24" rx="9" fill="#5b3518"/>' +
        '<rect x="' + (x + 8) + '" y="' + (y - h + 14) + '" width="15" height="15" rx="2" fill="#f6d98b" stroke="#fff" stroke-width="2.5"/>' +
        '<rect x="' + (x + w - 23) + '" y="' + (y - h + 14) + '" width="15" height="15" rx="2" fill="#f6d98b" stroke="#fff" stroke-width="2.5"/>' +
        '<path d="M' + (x + 3) + ' ' + (y - 3) + ' h' + (w - 6) + '" stroke="#fff" stroke-width="3" stroke-dasharray="4 5" stroke-linecap="round"/></g>';
    };
    var tree = function (x, y, s) {
      return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
        '<path d="M0 -70 L20 -38 H10 L26 -12 H-26 L-10 -38 H-20 Z" fill="#2a7a45"/><rect x="-4" y="-12" width="8" height="10" fill="#6b4226"/>' +
        '<path d="M-10 -38 q10 5 20 0 M-18 -14 q18 6 36 0" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".9"/></g>';
    };
    // back hills, then what stands on them, then the front drift
    parts.push('<path d="M0 70 C140 34 260 40 380 60 C520 82 610 30 760 36 C900 42 980 74 1120 62 C1260 50 1360 22 1600 48 V120 H0 Z" fill="#d6e2ee"/>');
    parts.push(tree(70, 76, 0.8), tree(1190, 68, 0.85), tree(1520, 60, 0.75));
    parts.push(house(420, 88, 66, 40), house(1300, 80, 58, 36));
    parts.push(man(250, 90, 1.05, -6), man(650, 92, 0.95, 5), man(990, 92, 1.1, -3), man(1460, 92, 0.95, 7));
    parts.push(cane(150, 110, 44, false), cane(560, 112, 38, true), cane(860, 112, 46, false), cane(1110, 110, 40, true), cane(1580, 110, 42, false));
    parts.push('<path d="M0 106 C160 96 300 102 450 108 C600 114 720 100 880 103 C1040 106 1150 114 1300 108 C1430 103 1520 99 1600 103 V120 H0 Z" fill="#f4f8fc"/>');
    parts.push('<path d="M0 106 C160 96 300 102 450 108 C600 114 720 100 880 103 C1040 106 1150 114 1300 108 C1430 103 1520 99 1600 103" fill="none" stroke="#c7d6e6" stroke-width="2"/>');
    return '<svg viewBox="0 0 1600 120" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">' + parts.join('') + '</svg>';
  }

  // A light, slow snowfall over the page. Returns a function that stops it.
  function startSnow() {
    var canvas = document.createElement('canvas');
    canvas.className = 'xmas-snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var W = 0, H = 0, flakes = [], raf = 0, last = 0;
    function size() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var want = Math.round(Math.min(110, W * H / 16000));
      while (flakes.length < want) flakes.push(flake(true));
      flakes.length = want;
    }
    function flake(anywhere) {
      return { x: Math.random() * W, y: anywhere ? Math.random() * H : -6, r: 0.8 + Math.random() * 2.2,
        v: 0.25 + Math.random() * 0.55, sway: Math.random() * Math.PI * 2, a: 0.45 + Math.random() * 0.5 };
    }
    function frame(now) {
      var dt = last ? Math.min(3, (now - last) / 16.7) : 1;
      last = now;
      ctx.clearRect(0, 0, W, H);
      var light = root.getAttribute('data-theme') === 'light';
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.v * dt * (0.6 + f.r / 4);
        f.sway += 0.012 * dt;
        f.x += Math.sin(f.sway) * 0.3 * dt;
        if (f.y > H + 6) { flakes[i] = flake(false); continue; }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = light ? 'rgba(150, 175, 205,' + f.a + ')' : 'rgba(255, 255, 255,' + f.a + ')';
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }
    size();
    window.addEventListener('resize', size);
    raf = requestAnimationFrame(frame);
    return function () {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', size);
      canvas.remove();
    };
  }
})();
