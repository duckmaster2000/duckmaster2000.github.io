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
    // The header is placed from the window's edges, not the page's, so a page with a scrollbar and one without
    // have their tabs at the same place.
    '@media (min-width:641px){' +
      ':root .site-header,:root .bh{overflow-x:clip}' +
      ':root .header-row,:root .bh-row,:root .site-header>div:not(.header-row){width:min(100vw,1000px);margin-left:max(0px,calc(50vw - 500px));margin-right:0}' +
    '}',
    // From one page to the next: the header stays, the line slides to the new tab and the page fades.
    // (Browsers without this just open the page.)
    '@media (prefers-reduced-motion:no-preference){' +
      '@view-transition{navigation:auto}' +
      ':root .site-header,:root .bh{view-transition-name:site-header}' +
      ':root .site-nav a[aria-current="page"]::after,:root .bh-nav a[aria-current="page"]::after,:root .site-tabs [aria-current="page"]>.active-bar{view-transition-name:site-tab-line}' +
      '::view-transition{pointer-events:none}' +
      '::view-transition-group(*),::view-transition-old(*),::view-transition-new(*){animation-duration:.18s;animation-timing-function:ease-out}' +
      '::view-transition-old(root){animation-duration:.08s}' +               // the old page first, so the two texts don't overlap
      '::view-transition-new(root){animation-duration:.16s;animation-delay:.05s}' +
      '::view-transition-group(site-header){z-index:1}' +
      '::view-transition-group(site-tab-line){z-index:2;animation-duration:.24s;animation-timing-function:cubic-bezier(.3,.7,.2,1)}' +
    '}',
    // Christmas: snowy hills along the bottom (pages scroll clear of them; the Model builder stops above them)
    ':root[data-scheme="christmas"]{--xmas-h:clamp(84px,9.4vw,150px)}',
    ':root[data-scheme="christmas"]:has(.bld){--xmas-h:clamp(64px,6.2vw,104px)}',   // the Model builder keeps more room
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
    if (button || !nav || EMBED || document.body.classList.contains('embed')) return;   // a page shown inside a lesson has no header
    button = el('button', {
      type: 'button', class: 'theme-toggle', 'aria-label': 'Colours', title: 'Colours',
      'aria-haspopup': 'dialog', 'aria-expanded': 'false'
    });
    button.innerHTML = PALETTE;
    button.addEventListener('click', function () {
      if (menu && !menu.hidden) close(true); else open();
    });
    nav.insertAdjacentElement('afterend', button);
    document.dispatchEvent(new Event('headerready'));   // js/account.js puts its button after this one
  }
  // As soon as the tabs are parsed, before they are first drawn: added later, the button would push them aside.
  var EMBED = /[?&]embed=1(&|$)/.test(location.search);
  if (document.querySelector('.site-nav, .site-tabs, .bh-nav') || document.readyState !== 'loading') addButton();
  else {
    var watch = new MutationObserver(function () {
      if (!document.querySelector('.site-nav, .site-tabs, .bh-nav')) return;
      watch.disconnect();
      addButton();
    });
    watch.observe(root, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', function () { watch.disconnect(); addButton(); });
  }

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

  // A cozy snowy village along the bottom: rolling hills, a cottage with smoke and string lights, a decorated
  // tree with presents, a lamp post, a smaller gingerbread house, a snowman, gingerbread men, candy canes and
  // pines, placed unevenly so it feels like a scene rather than a row. Drawn wide (1600 x 150) and cut to the
  // window from the middle.
  function sceneSvg() {
    var out = [];
    var seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    var C = { red: '#d33a3f', green: '#2f7d4a', gold: '#f0c24f', blue: '#6f9fe0', cream: '#fff6df', ginger: '#b46d36', gingerDark: '#93542a' };
    var bulbs = [C.red, C.gold, '#5fbf72', C.blue, '#f08fb8'];

    var pine = function (x, y, s, fill, snowy) {
      var g = '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
        '<rect x="-3.5" y="-8" width="7" height="9" fill="#6b4226"/>' +
        '<path d="M0 -76 L13 -54 H7 L20 -33 H11 L27 -8 H-27 L-11 -33 H-20 L-7 -54 H-13 Z" fill="' + fill + '"/>';
      if (snowy) g += '<path d="M-7 -54 q7 4 14 0 M-11 -33 q11 5 22 0 M-27 -8 q27 6 54 0" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" opacity=".92"/>';
      return g + '</g>';
    };
    var bigTree = function (x, y, s) {
      var g = '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
        '<rect x="-5" y="-10" width="10" height="11" fill="#6b4226"/>' +
        '<path d="M0 -104 L17 -78 H9 L27 -52 H15 L36 -24 H21 L44 -8 H-44 L-21 -24 H-36 L-15 -52 H-27 L-9 -78 H-17 Z" fill="#2d7346"/>' +
        '<path d="M-9 -78 q9 5 18 0 M-15 -52 q15 6 30 0 M-21 -24 q21 7 42 0 M-44 -8 q44 8 88 0" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" opacity=".9"/>' +
        '<path d="M-12 -70 Q2 -62 14 -72 M-24 -44 Q0 -32 26 -46 M-34 -18 Q-4 -6 36 -20" stroke="' + C.gold + '" stroke-width="1.6" fill="none" opacity=".85"/>';
      var orn = [[-6, -66, C.red], [8, -58, C.blue], [-16, -40, C.gold], [14, -36, C.red], [2, -46, '#f08fb8'], [-26, -16, C.blue], [-6, -22, C.red], [22, -14, C.gold], [32, -12, '#5fbf72'], [-38, -11, C.gold]];
      orn.forEach(function (o) { g += '<circle cx="' + o[0] + '" cy="' + o[1] + '" r="3.2" fill="' + o[2] + '"/><circle cx="' + (o[0] - 1) + '" cy="' + (o[1] - 1) + '" r="1" fill="#fff" opacity=".7"/>'; });
      g += '<circle cx="0" cy="-106" r="13" fill="url(#xm-glow)"/>' +
        '<path d="M0 -115 l2.6 5.6 6 .6 -4.5 4 1.3 6 -5.4 -3.1 -5.4 3.1 1.3 -6 -4.5 -4 6 -.6 Z" fill="' + C.gold + '"/>';
      return g + '</g>';
    };
    var present = function (x, y, w, h, box, ribbon) {
      return '<g><rect x="' + x + '" y="' + (y - h) + '" width="' + w + '" height="' + h + '" rx="1.5" fill="' + box + '"/>' +
        '<rect x="' + (x + w / 2 - 2) + '" y="' + (y - h) + '" width="4" height="' + h + '" fill="' + ribbon + '"/>' +
        '<rect x="' + x + '" y="' + (y - h / 2 - 2) + '" width="' + w + '" height="4" fill="' + ribbon + '" opacity=".9"/>' +
        '<path d="M' + (x + w / 2) + ' ' + (y - h) + ' c-8 -7 -11 1 0 0 c8 -7 11 1 0 0" stroke="' + ribbon + '" stroke-width="2.6" fill="none"/></g>';
    };
    var cane = function (x, y, h, flip, tilt) {
      var d = 'M0 0 V' + (-h) + ' a8 8 0 0 ' + (flip ? 0 : 1) + ' ' + (flip ? -16 : 16) + ' 0 v5';
      return '<g transform="translate(' + x + ' ' + y + ') rotate(' + (tilt || 0) + ')" fill="none">' +
        '<path d="' + d + '" stroke="#fff" stroke-width="6.5" stroke-linecap="round"/>' +
        '<path d="' + d + '" stroke="' + C.red + '" stroke-width="6.5" stroke-dasharray="4.5 4.5"/></g>';
    };
    var man = function (x, y, s, tilt, wave) {
      var arms = wave
        ? '<path d="M-7 -28 h14 l10 -12 a4 4 0 0 1 6 5 l-9 14 v9 l8 15 a4.5 4.5 0 0 1 -8 4 l-8 -13 l-8 13 a4.5 4.5 0 0 1 -8 -4 l8 -15 v-9 l-11 3 a4 4 0 0 1 -2 -7 Z" fill="' + C.ginger + '"/>'
        : '<path d="M-7 -28 h14 l14 6 a4 4 0 0 1 -2 7 l-11 -3 v10 l8 15 a4.5 4.5 0 0 1 -8 4 l-8 -13 l-8 13 a4.5 4.5 0 0 1 -8 -4 l8 -15 v-10 l-11 3 a4 4 0 0 1 -2 -7 Z" fill="' + C.ginger + '"/>';
      return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ') rotate(' + (tilt || 0) + ')">' +
        '<circle cx="0" cy="-37" r="9.5" fill="' + C.ginger + '"/>' + arms +
        '<circle cx="-3.2" cy="-39" r="1.5" fill="#3a2414"/><circle cx="3.2" cy="-39" r="1.5" fill="#3a2414"/>' +
        '<path d="M-3.5 -34 q3.5 3 7 0" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round"/>' +
        '<circle cx="0" cy="-21" r="1.7" fill="' + C.red + '"/><circle cx="0" cy="-14" r="1.7" fill="' + C.green + '"/>' +
        '<path d="M5 5 l4 -1 M-5 5 l-4 -1" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></g>';
    };
    var lights = function (x1, y1, x2, y2, sag, n) {
      var g = '<path d="M' + x1 + ' ' + y1 + ' Q' + (x1 + x2) / 2 + ' ' + ((y1 + y2) / 2 + sag) + ' ' + x2 + ' ' + y2 + '" stroke="#2a2a2a" stroke-width="1" fill="none" opacity=".6"/>';
      for (var i = 1; i < n; i++) {
        var t = i / n;
        var bx = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * (x1 + x2) / 2 + t * t * x2;
        var by = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * ((y1 + y2) / 2 + sag) + t * t * y2;
        var col = bulbs[i % bulbs.length];
        g += '<circle cx="' + bx.toFixed(1) + '" cy="' + (by + 2.5).toFixed(1) + '" r="5" fill="' + col + '" opacity=".25"/><circle cx="' + bx.toFixed(1) + '" cy="' + (by + 2.5).toFixed(1) + '" r="2.2" fill="' + col + '"/>';
      }
      return g;
    };
    var window_ = function (x, y, w, h) {
      return '<rect x="' + (x - 6) + '" y="' + (y - 6) + '" width="' + (w + 12) + '" height="' + (h + 12) + '" rx="6" fill="url(#xm-warm)"/>' +
        '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2" fill="#ffd77a" stroke="#fff" stroke-width="2.4"/>' +
        '<path d="M' + (x + w / 2) + ' ' + y + ' v' + h + ' M' + x + ' ' + (y + h / 2) + ' h' + w + '" stroke="#c98b3a" stroke-width="1.3"/>';
    };

    // the cottage: gingerbread walls, a snowy roof with lights, a chimney with smoke, a wreath on the door
    var cottage = function (x, y) {
      var w = 96, h = 54;
      var g = '<g>' +
        '<rect x="' + (x + 62) + '" y="' + (y - h - 32) + '" width="13" height="26" fill="' + C.gingerDark + '"/>' +
        '<path d="M' + (x + 60) + ' ' + (y - h - 32) + ' h17" stroke="#fff" stroke-width="5" stroke-linecap="round"/>';
      // smoke curling up from the chimney
      [[70, 8, 4.5], [75, 17, 5.5], [70, 27, 6.5], [77, 37, 7.5]].forEach(function (p, i) {
        g += '<circle cx="' + (x + p[0]) + '" cy="' + (y - h - 32 - p[1]) + '" r="' + p[2] + '" fill="#dfe6ee" opacity="' + (0.75 - i * 0.14).toFixed(2) + '"/>';
      });
      g += '<rect x="' + x + '" y="' + (y - h) + '" width="' + w + '" height="' + h + '" fill="' + C.ginger + '"/>' +
        '<path d="M' + (x - 10) + ' ' + (y - h + 2) + ' L' + (x + w / 2) + ' ' + (y - h - 44) + ' L' + (x + w + 10) + ' ' + (y - h + 2) + ' Z" fill="' + C.gingerDark + '"/>' +
        // a thick, lumpy layer of snow on the roof
        '<path d="M' + (x - 12) + ' ' + (y - h + 3) + ' L' + (x + w / 2) + ' ' + (y - h - 47) + ' L' + (x + w + 12) + ' ' + (y - h + 3) +
          ' q-4 6 -10 2 q-6 7 -13 1 q-6 5 -11 -1 L' + (x + w / 2) + ' ' + (y - h - 36) + ' L' + (x + 4) + ' ' + (y - h + 2) + ' q-6 6 -11 1 Z" fill="#fff"/>' +
        lights(x - 8, y - h + 6, x + w + 8, y - h + 6, 9, 11) +
        window_(x + 10, y - h + 14, 18, 16) + window_(x + w - 28, y - h + 14, 18, 16) +
        '<rect x="' + (x + w / 2 - 11) + '" y="' + (y - 32) + '" width="22" height="32" rx="11" fill="#5b3518"/>' +
        '<circle cx="' + (x + w / 2) + '" cy="' + (y - 21) + '" r="7.5" fill="none" stroke="' + C.green + '" stroke-width="4"/>' +
        '<circle cx="' + (x + w / 2) + '" cy="' + (y - 14) + '" r="2" fill="' + C.red + '"/>' +
        '<path d="M' + (x + 2) + ' ' + (y - 4) + ' h' + (w - 4) + '" stroke="#fff" stroke-width="3" stroke-dasharray="5 5" stroke-linecap="round"/>' +
        '</g>';
      return g;
    };
    // a smaller gingerbread house with pink icing and gumdrops
    var gingerHouse = function (x, y) {
      var w = 58, h = 36;
      var g = '<g><rect x="' + x + '" y="' + (y - h) + '" width="' + w + '" height="' + h + '" fill="#a9622e"/>' +
        '<path d="M' + (x - 7) + ' ' + (y - h + 1) + ' L' + (x + w / 2) + ' ' + (y - h - 30) + ' L' + (x + w + 7) + ' ' + (y - h + 1) + ' Z" fill="#8a4f24" stroke="#f6b5cf" stroke-width="4" stroke-linejoin="round"/>';
      for (var i = 0; i < 5; i++) g += '<circle cx="' + (x - 4 + i * (w + 8) / 4) + '" cy="' + (y - h + 2) + '" r="4" fill="#f6b5cf"/>';
      [[x + w / 2 - 9, y - h - 13, C.red], [x + w / 2, y - h - 19, '#5fbf72'], [x + w / 2 + 9, y - h - 13, C.gold]].forEach(function (d) {
        g += '<path d="M' + (d[0] - 3.5) + ' ' + (d[1] + 2) + ' a3.5 3.5 0 0 1 7 0 Z" fill="' + d[2] + '"/>';
      });
      g += window_(x + 7, y - h + 9, 12, 11) +
        '<rect x="' + (x + w - 21) + '" y="' + (y - 22) + '" width="14" height="22" rx="7" fill="#5b3518"/>' +
        '<path d="M' + (x + 2) + ' ' + (y - 3) + ' h' + (w - 4) + '" stroke="#f6b5cf" stroke-width="2.5" stroke-dasharray="3 4" stroke-linecap="round"/></g>';
      return g;
    };
    var lamp = function (x, y) {
      return '<g><circle cx="' + x + '" cy="' + (y - 70) + '" r="30" fill="url(#xm-warm)"/>' +
        '<rect x="' + (x - 2) + '" y="' + (y - 66) + '" width="4" height="66" fill="#2f3a3f"/>' +
        '<path d="M' + (x - 8) + ' ' + (y - 64) + ' h16 l-3 -12 h-10 Z" fill="#ffe08a" stroke="#2f3a3f" stroke-width="2"/>' +
        '<path d="M' + (x - 9) + ' ' + (y - 76) + ' h18 l-9 -7 Z" fill="#2f3a3f"/>' +
        '<path d="M' + (x - 10) + ' ' + (y - 79) + ' q10 -6 20 0" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>' +
        '<path d="M' + (x - 2) + ' ' + (y - 50) + ' q-9 3 -12 10 M' + (x + 2) + ' ' + (y - 50) + ' q9 3 12 10" stroke="' + C.red + '" stroke-width="3" fill="none" stroke-linecap="round"/></g>';
    };
    var snowman = function (x, y) {
      return '<g><ellipse cx="' + x + '" cy="' + (y - 14) + '" rx="17" ry="15" fill="#fff" stroke="#c7d6e6" stroke-width="1.5"/>' +
        '<circle cx="' + x + '" cy="' + (y - 38) + '" r="12" fill="#fff" stroke="#c7d6e6" stroke-width="1.5"/>' +
        '<circle cx="' + x + '" cy="' + (y - 58) + '" r="9" fill="#fff" stroke="#c7d6e6" stroke-width="1.5"/>' +
        '<rect x="' + (x - 8) + '" y="' + (y - 78) + '" width="16" height="12" rx="1.5" fill="#2b2b2b"/><rect x="' + (x - 11) + '" y="' + (y - 67) + '" width="22" height="3" rx="1.5" fill="#2b2b2b"/>' +
        '<rect x="' + (x - 8) + '" y="' + (y - 71) + '" width="16" height="3" fill="' + C.red + '"/>' +
        '<circle cx="' + (x - 3) + '" cy="' + (y - 60) + '" r="1.3" fill="#2b2b2b"/><circle cx="' + (x + 3) + '" cy="' + (y - 60) + '" r="1.3" fill="#2b2b2b"/>' +
        '<path d="M' + x + ' ' + (y - 57) + ' l9 2 -9 1.5 Z" fill="#f08a2c"/>' +
        '<path d="M' + (x - 10) + ' ' + (y - 49) + ' q10 5 20 0 l-1 4 q-9 3 -18 0 Z M' + (x + 5) + ' ' + (y - 47) + ' l3 13 h-5 l-2 -12" fill="' + C.green + '"/>' +
        '<circle cx="' + x + '" cy="' + (y - 40) + '" r="1.5" fill="#2b2b2b"/><circle cx="' + x + '" cy="' + (y - 33) + '" r="1.5" fill="#2b2b2b"/>' +
        '<path d="M' + (x - 12) + ' ' + (y - 40) + ' l-16 -10 m8 5 l-3 -7 M' + (x + 12) + ' ' + (y - 40) + ' l15 -12 m-7 5 l5 -6" stroke="#6b4226" stroke-width="2" fill="none" stroke-linecap="round"/></g>';
    };
    var fence = function (x, y, n) {
      var g = '<g>';
      for (var i = 0; i < n; i++) {
        var px = x + i * 22, py = y + Math.round(rnd() * 4);
        g += '<path d="M' + (px - 3.5) + ' ' + py + ' v-24 l3.5 -4 3.5 4 v24 Z" fill="#8b5a33"/><path d="M' + (px - 4) + ' ' + (py - 26) + ' l4 -4.5 4 4.5" stroke="#fff" stroke-width="3" fill="none" stroke-linejoin="round"/>';
      }
      g += '<path d="M' + (x - 4) + ' ' + (y - 16) + ' h' + ((n - 1) * 22 + 8) + ' M' + (x - 4) + ' ' + (y - 7) + ' h' + ((n - 1) * 22 + 8) + '" stroke="#8b5a33" stroke-width="3"/></g>';
      return g;
    };

    out.push('<defs>' +
      '<radialGradient id="xm-warm"><stop offset="0" stop-color="#ffd27a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="xm-glow"><stop offset="0" stop-color="#fff1b0" stop-opacity=".9"/><stop offset="1" stop-color="#fff1b0" stop-opacity="0"/></radialGradient>' +
      '</defs>');
    // far hills with a forest of small pines
    out.push('<path d="M0 92 C90 70 170 62 260 74 C340 84 380 60 470 52 C560 44 640 70 720 78 C820 88 880 58 990 56 C1100 54 1150 84 1240 80 C1330 76 1400 50 1490 56 C1540 60 1575 70 1600 66 V150 H0 Z" fill="#c4d3e3"/>');
    [[30, 86, .3], [52, 82, .38], [300, 76, .3], [318, 79, .24], [610, 66, .34], [632, 70, .26], [960, 60, .32], [978, 62, .25], [1010, 60, .36],
     [1210, 80, .28], [1440, 58, .3], [1462, 56, .38], [1486, 58, .26], [1560, 66, .3]].forEach(function (p) { out.push(pine(p[0], p[1], p[2], '#9db3c9', false)); });
    // middle hills
    out.push('<path d="M0 116 C120 100 210 104 300 112 C380 119 450 96 560 98 C690 100 740 118 860 116 C960 114 1010 96 1120 98 C1230 100 1290 118 1390 114 C1470 111 1540 100 1600 104 V150 H0 Z" fill="#dce6f0"/>');

    // left: a lone pine, a candy cane, a gingerbread man on his way to the cottage
    out.push(pine(46, 122, 0.95, '#2b7044', true), pine(92, 118, 0.6, '#347d4d', true));
    out.push(cane(150, 128, 36, false, -8));
    out.push(man(212, 126, 0.95, -7, false));
    // the cottage, with its big tree and presents
    out.push(cottage(268, 126));
    out.push(bigTree(440, 128, 1.0));
    out.push(present(404, 132, 20, 16, C.red, C.gold), present(422, 134, 16, 12, C.blue, '#fff'), present(462, 133, 22, 19, C.green, C.red), present(482, 134, 13, 10, C.gold, C.red));
    out.push(man(520, 128, 0.78, 6, true));
    // middle: the lamp post, a couple of candy canes leaning together, a fence
    out.push(lamp(640, 130));
    out.push(cane(705, 130, 34, false, 10), cane(716, 131, 26, true, -12));
    out.push(fence(770, 132, 5));
    out.push(man(900, 128, 1.05, -3, true), man(940, 131, 0.72, 8, false));
    // right: the gingerbread house among pines, presents in the snow, a snowman
    out.push(pine(1010, 122, 0.8, '#2f7a48', true));
    out.push(gingerHouse(1040, 126));
    out.push(present(1104, 130, 16, 13, '#f08fb8', '#fff'), present(1118, 131, 11, 9, C.blue, C.gold));
    out.push(pine(1160, 124, 1.05, '#27683f', true), pine(1196, 120, 0.7, '#34804f', true));
    out.push(cane(1240, 128, 40, true, 6));
    out.push(man(1300, 128, 0.9, 4, false));
    out.push(snowman(1380, 130));
    out.push(bigTree(1470, 126, 0.72));
    out.push(present(1440, 130, 17, 13, C.gold, C.red), present(1490, 131, 15, 12, C.red, '#fff'));
    out.push(cane(1560, 128, 30, false, -5));
    // the near drift, lumpy, with a few sparkles
    out.push('<path d="M0 134 C70 128 120 136 190 133 C260 130 300 140 380 138 C470 136 520 128 600 132 C680 136 730 142 820 138 C900 135 960 128 1050 133 C1130 138 1200 140 1290 135 C1370 131 1440 140 1520 137 C1560 135 1585 132 1600 133 V150 H0 Z" fill="#f5f9fd"/>');
    out.push('<path d="M0 134 C70 128 120 136 190 133 C260 130 300 140 380 138 C470 136 520 128 600 132 C680 136 730 142 820 138 C900 135 960 128 1050 133 C1130 138 1200 140 1290 135 C1370 131 1440 140 1520 137 C1560 135 1585 132 1600 133" fill="none" stroke="#c9d8e7" stroke-width="1.6"/>');
    for (var i = 0; i < 40; i++) out.push('<circle cx="' + (rnd() * 1600).toFixed(0) + '" cy="' + (138 + rnd() * 10).toFixed(1) + '" r="' + (0.6 + rnd() * 1.1).toFixed(1) + '" fill="' + (rnd() < 0.5 ? '#fff' : '#bcd3ec') + '"/>');
    return '<svg viewBox="0 0 1600 150" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">' + out.join('') + '</svg>';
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
