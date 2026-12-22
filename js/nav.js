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

  // Bring the current tab out from under the 32px fade. Again once the web fonts are in, as they change the tabs' widths.
  function reveal() {
    var current = nav.querySelector('[aria-current="page"]');
    if (!current || nav.scrollWidth <= nav.clientWidth) return;
    var over = current.getBoundingClientRect().right - nav.getBoundingClientRect().right;
    if (over > -36) nav.scrollLeft += over + 36;
    edges();
  }
  nav.addEventListener('scroll', edges, { passive: true });
  window.addEventListener('resize', edges);
  reveal();
  edges();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(reveal);
})();
