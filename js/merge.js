// Two moderators changed the same tab (Lessons or Teaching) at once: their changes together. js/app.js uses it
// before saving over a copy that someone else saved meanwhile.
//
//   PREP_MERGE(base, mine, theirs)   base: the copy both started from. Folders and items are told apart by id.
//
// Something only one of them changed, added, moved or deleted: as they left it. Both changed the same item, or
// the same thing about a folder: mine. One deleted what the other changed: it stays, with the change.
(function () {
  'use strict';

  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function pick(base, mine, theirs) { return same(mine, base) ? theirs : mine; }
  function byId(list) {
    var map = Object.create(null);
    list.forEach(function (x) { map[x.id] = x; });
    return map;
  }
  function ids(list) { return list.map(function (x) { return x.id; }); }

  function mergeList(base, mine, theirs, mergeOne) {
    var B = byId(base), M = byId(mine), T = byId(theirs);
    var out = Object.create(null);
    ids(mine).concat(ids(theirs)).forEach(function (id) {
      if (out[id]) return;
      if (M[id] && T[id]) out[id] = mergeOne(B[id] || T[id], M[id], T[id]);
      else if (!B[id]) out[id] = M[id] || T[id];                          // new on one side
      else if (M[id] && !same(M[id], B[id])) out[id] = M[id];             // they deleted it, I changed it
      else if (T[id] && !same(T[id], B[id])) out[id] = T[id];             // I deleted it, they changed it
    });
    // The order: mine if I moved something, else theirs. What only the other has goes after what it follows there.
    var here = function (id) { return !!out[id]; };
    var common = function (id) { return !!(B[id] && M[id]); };
    var moved = !same(ids(mine).filter(common), ids(base).filter(common));
    var first = ids(moved ? mine : theirs).filter(here), second = ids(moved ? theirs : mine).filter(here);
    second.forEach(function (id, i) {
      if (first.indexOf(id) !== -1) return;
      var at = 0;
      for (var k = i - 1; k >= 0; k--) {
        var before = first.indexOf(second[k]);
        if (before !== -1) { at = before + 1; break; }
      }
      first.splice(at, 0, id);
    });
    return first.map(function (id) { return out[id]; });
  }

  function mergeFolder(base, mine, theirs) {
    var out = {};
    Object.keys(theirs).concat(Object.keys(mine)).forEach(function (k) {
      if (k === 'items' || k in out) return;
      var v = pick(base[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    });
    out.items = mergeList(base.items, mine.items, theirs.items, pick);
    return out;
  }

  window.PREP_MERGE = function (base, mine, theirs) {
    var out = JSON.parse(JSON.stringify(theirs));
    out.name = pick(base.name, mine.name, theirs.name);
    out.additions = theirs.additions.concat(mine.additions.filter(function (k) { return theirs.additions.indexOf(k) === -1; }));
    out.folders = mergeList(base.folders, mine.folders, theirs.folders, mergeFolder);
    return JSON.parse(JSON.stringify(out));
  };
})();
