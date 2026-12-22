// Colours: dark or light, and a colour scheme (the original amber, or light red, orange, yellow, green, blue,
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
    { id: 'red', name: 'Light red', h: 0, sd: 30, sl: 45, ad: [0, 85, 74], al: [0, 62, 42] },
    { id: 'orange', name: 'Orange', h: 25, sd: 32, sl: 50, ad: [25, 85, 66], al: [22, 80, 38] },
    { id: 'yellow', name: 'Yellow', h: 48, sd: 28, sl: 50, ad: [46, 85, 62], al: [40, 90, 28] },
    { id: 'green', name: 'Green', h: 140, sd: 24, sl: 35, ad: [140, 45, 62], al: [140, 55, 30] },
    { id: 'blue', name: 'Blue', h: 215, sd: 32, sl: 45, ad: [212, 80, 70], al: [215, 70, 40] },
    { id: 'purple', name: 'Purple', h: 270, sd: 28, sl: 40, ad: [268, 70, 76], al: [268, 50, 45] },
    { id: 'pink', name: 'Pink', h: 330, sd: 28, sl: 45, ad: [330, 75, 76], al: [330, 60, 40] },
    { id: 'brown', name: 'Brown', h: 28, sd: 24, sl: 28, ad: [28, 45, 62], al: [25, 45, 34] },
    { id: 'grey', name: 'Grey', h: 0, sd: 0, sl: 0, ad: [0, 0, 78], al: [0, 0, 34] }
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
    '.theme-menu button:focus-visible{outline:2px solid var(--accent,#e2a65a);outline-offset:1px}'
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
})();
