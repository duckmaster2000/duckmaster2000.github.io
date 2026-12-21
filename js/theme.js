// Light or dark colours. The site is dark unless light was chosen with the button in the header; the choice is
// kept in this browser. This file is loaded in <head> without defer, so a page never shows the other colours first.
(function () {
  var KEY = 'prep.theme';
  var root = document.documentElement;
  var SUN = '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 1.8v2.1M10 16.1v2.1M1.8 10h2.1M16.1 10h2.1M4.2 4.2l1.5 1.5M14.3 14.3l1.5 1.5M4.2 15.8l1.5-1.5M14.3 5.7l1.5-1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  var MOON = '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><path d="M16.2 12.6A6.8 6.8 0 0 1 7.4 3.8a6.8 6.8 0 1 0 8.8 8.8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';

  function chosen() {
    try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }
  function apply(theme) {
    if (theme === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
  }
  apply(chosen());

  var button = null;
  function label() {
    if (!button) return;
    var light = root.getAttribute('data-theme') === 'light';
    // the button shows where it goes: the moon back to dark, the sun to light
    button.innerHTML = light ? MOON : SUN;
    button.setAttribute('aria-label', light ? 'Use dark colours' : 'Use light colours');
    button.title = light ? 'Dark colours' : 'Light colours';
  }
  function changed() {
    label();
    window.dispatchEvent(new Event('themechange'));   // for what is drawn on a canvas (the Model builder's charts)
  }

  // Another tab, or the lesson around an embedded page, changed it.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY && e.key !== null) return;
    apply(chosen());
    changed();
  });

  function addButton() {
    var nav = document.querySelector('.site-nav, .site-tabs, .bh-nav');
    if (!nav || document.body.classList.contains('embed')) return;   // a page shown inside a lesson has no header
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-toggle';
    button.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      apply(next);
      try {
        if (next === 'light') localStorage.setItem(KEY, 'light');
        else localStorage.removeItem(KEY);
      } catch (e) { /* storage off: it lasts until the page is left */ }
      changed();
    });
    nav.insertAdjacentElement('afterend', button);
    label();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton);
  else addButton();
})();
