// Which lessons space this page shows. index.html is the Lessons tab; ?space=individual and
// ?space=teaching show the Individual and Teaching tabs: the same page, each with its own folders,
// items and recordings saved separately in the browser.
(function () {
  var SPACES = {
    lessons: { id: 'lessons', name: 'Lessons', storage: '', groups: { curated: 'Curated', public: 'Public' } },
    individual: { id: 'individual', name: 'Individual', storage: '.individual', groups: { curated: 'My lessons', public: 'My teaching materials' } },
    teaching: { id: 'teaching', name: 'Teaching', storage: '.teaching', groups: { curated: 'Curated', public: 'Public' } }
  };
  var id = null;
  try { id = new URLSearchParams(window.location.search).get('space'); } catch (e) { /* old browser: Lessons */ }
  window.PREP_SPACE = SPACES.hasOwnProperty(id) ? SPACES[id] : SPACES.lessons;
})();
