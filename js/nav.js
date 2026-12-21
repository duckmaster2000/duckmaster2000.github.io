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

  var current = nav.querySelector('[aria-current="page"]');
  if (current && nav.scrollWidth > nav.clientWidth) {
    var over = current.getBoundingClientRect().right - nav.getBoundingClientRect().right;
    if (over > 0) nav.scrollLeft += over + 12;
  }
  nav.addEventListener('scroll', edges, { passive: true });
  window.addEventListener('resize', edges);
  edges();
})();
