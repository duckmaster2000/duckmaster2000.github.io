// On a phone the site's tabs can be wider than the screen and scroll sideways. Keep the current tab in view,
// and fade the edge that has more tabs behind it.
(function () {
  var nav = document.querySelector('.site-nav, .site-tabs, .bh-nav');
  if (!nav) return;

  function edges() {
    var more = nav.scrollWidth - nav.clientWidth;
    nav.classList.toggle('more-left', more > 1 && nav.scrollLeft > 1);
    nav.classList.toggle('more-right', more > 1 && nav.scrollLeft < more - 1);
  }

  // Bring the current tab out from under the 32px fade. Again once the web fonts are in, as they change the tabs' widths,
  // and when the window gets narrower or wider (a phone turned): not when only its height changes, as a phone's
  // browser does while its address bar slides away, so tabs scrolled by hand stay where they are.
  var width = nav.clientWidth;
  function reveal() {
    var current = nav.querySelector('[aria-current="page"]');
    width = nav.clientWidth;
    if (current && nav.scrollWidth > nav.clientWidth) {
      var tab = current.getBoundingClientRect(), box = nav.getBoundingClientRect();
      if (tab.right - box.right > -36) nav.scrollLeft += tab.right - box.right + 36;
      else if (tab.left - box.left < 36) nav.scrollLeft += tab.left - box.left - 36;
    }
    edges();
  }
  // scrolled as it was on the page before, so the tabs stay where they were tapped
  var KEY = 'prep.nav.x';
  try { nav.scrollLeft = Number(sessionStorage.getItem(KEY)) || 0; } catch (e) { /* storage blocked: from the start */ }
  window.addEventListener('pagehide', function () {
    try { sessionStorage.setItem(KEY, String(Math.round(nav.scrollLeft))); } catch (e) { /* not important */ }
  });
  nav.addEventListener('scroll', edges, { passive: true });
  window.addEventListener('resize', function () { if (nav.clientWidth !== width) reveal(); else edges(); });
  reveal();
  edges();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(reveal);
})();
