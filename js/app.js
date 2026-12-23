/*
  Lessons: folders of slides, videos, web pages, Manim lectures and problems (study materials are a folder).

  Each visitor gets their own copy of the template in js/template.js:
    - lessons, folders and links  -> localStorage (small, JSON)
    - uploaded recordings (.mp4)  -> IndexedDB (large files)
  Nothing is sent anywhere; every browser keeps its own workspace.
*/
(function () {
  'use strict';

  // The space this page shows (js/space.js): Lessons, Individual or Teaching, each saved under its own keys.
  var SPACE = window.PREP_SPACE || { id: 'lessons', name: 'Lessons', storage: '', groups: { curated: 'Curated', public: 'Public' } };
  var SITE_NAME = 'Oly Prep';
  var STORE_KEY = 'prep.workspace.v1' + SPACE.storage;
  var UI_KEY = 'prep.ui.v1' + SPACE.storage;
  // The Individual tab is each person's own, and starts empty. With accounts set up it belongs to the account
  // signed in: kept in this browser under the account's id, and with the account (Supabase), so it is the same on
  // every device. Nobody signed in: no Individual tab (STORE_KEY null), only a Sign in prompt.
  var INDIVIDUAL = SPACE.id === 'individual';
  var ACCOUNTS_ON = !!(window.PREP_ACCOUNT && window.PREP_ACCOUNT.configured);
  var accountId = null;              // whose Individual tab is loaded
  var accountKnown = !ACCOUNTS_ON;   // whether we know yet if someone is signed in
  if (INDIVIDUAL && ACCOUNTS_ON) STORE_KEY = null;
  function individualKey(id) { return 'prep.workspace.v1.individual.' + id; }
  var TYPES = { slide: 'Slide', youtube: 'YouTube', video: 'Recording', link: 'Web page', manim: 'Manim', problem: 'Problem' };
  // An open folder lists all its items beside the viewer: grouped under their types, in this order, with the
  // type names as subtitles (ui.layout 'types'), or in one list, in the order the teacher gave them ('list').
  var SECTIONS = [
    { type: 'manim', name: 'Manim', one: 'lecture', many: 'lectures', add: 'Add a Manim lecture' },
    { type: 'youtube', name: 'YouTube', one: 'video', many: 'videos', add: 'Add a YouTube video' },
    { type: 'video', name: 'Recordings', one: 'recording', many: 'recordings', add: 'Add a recording' },
    { type: 'link', name: 'Web pages', one: 'page', many: 'pages', add: 'Add a web page' },
    { type: 'problem', name: 'Problems', one: 'problem', many: 'problems', add: 'Add a problem' },
    { type: 'slide', name: 'Slides', one: 'slide', many: 'slides', add: 'Add a slide' }
  ];
  // The tab's two parts, in order: folders chosen by the teacher, then folders anyone added. Their titles
  // depend on the space (Individual calls them My lessons and My teaching materials).
  var GROUPS = [
    { key: 'curated', name: SPACE.groups.curated },
    { key: 'public', name: SPACE.groups.public }
  ];
  function groupOf(folder) { return folder && folder.group === 'public' ? 'public' : 'curated'; }
  function groupFolders(key) { return ws.folders.filter(function (f) { return groupOf(f) === key; }); }

  // Accounts (js/account.js). In the Lessons and Teaching tabs, Curated and Public also show the folders shared
  // with everyone (Supabase): read from there, after this browser's own, and never saved with them.
  var ACCOUNT = window.PREP_ACCOUNT || { configured: false };
  var SHARED_SPACE = SPACE.id === 'teaching' ? 'teaching' : SPACE.id === 'lessons' ? 'lessons' : null;
  var shared = [];
  // With accounts, Lessons and Teaching show one copy to everyone: the template, or what moderators made of it
  // (Supabase, "the site's copy" below). STORE_KEY then only keeps it for the next visit. What this browser had of its
  // own before that stays where it was (OWN_KEY), and a moderator can use it for everyone.
  var SITE = !!(SHARED_SPACE && ACCOUNTS_ON && ACCOUNT.loadSite);
  var OWN_KEY = STORE_KEY;
  if (SITE) STORE_KEY = 'prep.site.v1.' + SHARED_SPACE;
  // Curated folders' pictures that moderators set for everyone (Lessons and Teaching), by the folder's name in
  // the template it came from, so renaming a copy keeps it (or by its name, for a folder made here).
  var sharedPictures = {};
  function pictureKey(folder) { return folder.origin || folder.name; }
  // What a folder's card shows: a picture set for everyone wins over this copy's own.
  function pictureOf(folder) {
    if (SHARED_SPACE && !folder.shared && Object.prototype.hasOwnProperty.call(sharedPictures, pictureKey(folder))) return sharedPictures[pictureKey(folder)];
    return { emoji: folder.emoji, image: folder.image };
  }
  function sharedIn(key) { return shared.filter(function (f) { return groupOf(f) === key; }); }
  // Lessons and Teaching: a folder someone shared with a link (?share=…), shown above the rest. Never saved here.
  var linked = [];
  // Every folder in the order shown: a linked folder, then each part's own folders, then its shared ones.
  function allFolders() {
    return GROUPS.reduce(function (all, g) { return all.concat(groupFolders(g.key), sharedIn(g.key)); }, linked.slice());
  }
  // Keep ws.folders in the order shown: every Curated folder, then every Public one.
  function orderFolders() {
    ws.folders = GROUPS.reduce(function (all, g) { return all.concat(groupFolders(g.key)); }, []);
  }
  function sectionOf(type) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].type === type) return SECTIONS[i];
    return null;
  }
  // A Manim item names a lecture that GitHub rendered onto the Lectures page (lectures/rendered/<slug>/).
  var LECTURE_SLUG = /^[a-z][a-z0-9_]{0,79}$/;
  var PROBLEM_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;    // a problem in the bank (problems/<id>.json)
  var MAX_LESSON_PROBLEMS = 100;                    // the problems a Manim lesson adds to its lecture's own
  // A folder's picture: an emoji (any short text), or an image made small and kept as a data: address, so it is
  // saved and exported with the lessons.
  var FOLDER_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/]+=*$/;
  var MAX_FOLDER_IMAGE = 600000;                 // characters of the data: address, about 450 KB
  // The whole picture it was cut from is kept beside it (imageSource, made smaller), with the part chosen
  // (imageCrop: the middle of that part as fractions of the picture, and its zoom), so the part can be chosen
  // again later. Only in this browser's (or the account's) own folders: a shared copy has the card's picture.
  var MAX_IMAGE_SOURCE = 900000;                 // characters, about 650 KB
  var SOURCE_SIZES = [1600, 1200, 900];          // the longest side tried for it, largest first
  var MAX_IMPORT_BYTES = 25 * 1024 * 1024;       // the largest picture file accepted for a folder card
  function lecturePage(slug, embed) {
    return 'lectures/?lecture=' + encodeURIComponent(slug) + (embed ? '&embed=1' : '');
  }
  // A Problem item shows a problem of the bank as on its Problemset page: answered, hinted and counted there too.
  function problemPage(id, embed) {
    return 'problemset/?p=' + encodeURIComponent(id) + (embed ? '&embed=1' : '');
  }

  /* ------------------------------------------------------------------ helpers */

  function $(sel, root) { return (root || document).querySelector(sel); }

  // el('a', { class: 'x', href: '…', onclick: fn }, child, 'text', …)
  function el(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
        else if (value === true) node.setAttribute(key, '');
        else node.setAttribute(key, value);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }
  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(node, c); }); return; }
    node.append(child instanceof Node ? child : String(child));
  }

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  // At most max UTF-16 units, cut between characters (an emoji is never cut in half).
  function shortText(value, max) {
    var out = '';
    Array.from(typeof value === 'string' ? value.trim() : '').some(function (ch) {
      if (out.length + ch.length > max) return true;
      out += ch;
      return false;
    });
    return out;
  }

  function str(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }

  // Accepts "example.com/page" as well as full addresses. Only http(s) is allowed.
  function safeUrl(raw) {
    var s = str(raw, 2000);
    if (!s) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
    try {
      var u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      if (!u.hostname || u.hostname.indexOf('.') === -1 && u.hostname !== 'localhost') return null;
      return u.href;
    } catch (e) {
      return null;
    }
  }

  function hostOf(href) {
    try { return new URL(href).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  function parseTime(t) {
    if (!t) return 0;
    if (/^\d+$/.test(t)) return Number(t);
    var m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
    if (!m) return 0;
    return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
  }

  // youtube.com/watch?v=…, youtu.be/…, /embed/…, /shorts/…, /live/…  ->  { id, start }
  function youtubeInfo(raw) {
    var href = safeUrl(raw);
    if (!href) return null;
    var u = new URL(href);
    var host = u.hostname.replace(/^(www|m|music)\./, '');
    var id = null;
    if (host === 'youtu.be') {
      id = u.pathname.slice(1).split('/')[0];
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else {
        var m = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(u.pathname);
        if (m) id = m[1];
      }
    }
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    return { id: id, start: parseTime(u.searchParams.get('t') || u.searchParams.get('start')) };
  }

  // Google Slides / Docs / Drive links are turned into their embeddable form.
  function pageEmbed(href) {
    var u = new URL(href);
    var m;
    if (u.hostname === 'docs.google.com') {
      m = /^\/presentation\/d\/e\/([^/]+)/.exec(u.pathname);
      if (m) return { src: 'https://docs.google.com/presentation/d/e/' + m[1] + '/embed', known: true };
      m = /^\/(presentation|document|spreadsheets)\/d\/([^/]+)/.exec(u.pathname);
      if (m && m[2] !== 'e') {
        return {
          src: 'https://docs.google.com/' + m[1] + '/d/' + m[2] + (m[1] === 'presentation' ? '/embed' : '/preview'),
          known: true
        };
      }
    }
    if (u.hostname === 'drive.google.com') {
      m = /^\/file\/d\/([^/]+)/.exec(u.pathname);
      if (m) return { src: 'https://drive.google.com/file/d/' + m[1] + '/preview', known: true };
    }
    return { src: href, known: false };
  }

  function formatBytes(n) {
    if (!n) return '0 MB';
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
    return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  }

  /* ------------------------------------------------------------ toast message */

  var toastTimer = null;
  function toast(message) {
    var t = $('#toast');
    t.textContent = message;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  /* ------------------------------------------------- recordings (IndexedDB) */

  var files = (function () {
    var dbPromise = null;
    function db() {
      if (!dbPromise) {
        dbPromise = new Promise(function (resolve, reject) {
          if (!window.indexedDB) { reject(new Error('IndexedDB is not available')); return; }
          var req = indexedDB.open('prep-recordings' + SPACE.storage + (accountId ? '.' + accountId : ''), 1);
          req.onupgradeneeded = function () { req.result.createObjectStore('files'); };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error); };
        });
        dbPromise.catch(function () { dbPromise = null; });
      }
      return dbPromise;
    }
    function run(mode, work) {
      return db().then(function (d) {
        return new Promise(function (resolve, reject) {
          var tx = d.transaction('files', mode);
          var req = work(tx.objectStore('files'));
          var result;
          if (req) req.onsuccess = function () { result = req.result; };
          tx.oncomplete = function () { resolve(result); };
          tx.onerror = function () { reject(tx.error); };
          tx.onabort = function () { reject(tx.error || new Error('aborted')); };
        });
      });
    }
    return {
      put: function (id, blob) { return run('readwrite', function (s) { return s.put(blob, id); }); },
      get: function (id) { return run('readonly', function (s) { return s.get(id); }); },
      remove: function (id) { return run('readwrite', function (s) { return s.delete(id); }); },
      keys: function () { return run('readonly', function (s) { return s.getAllKeys(); }); },
      // another account's Individual tab: its own recordings
      reset: function () {
        if (dbPromise) dbPromise.then(function (d) { d.close(); }, function () { /* never opened */ });
        dbPromise = null;
      }
    };
  })();

  function removeFile(id) {
    if (id) files.remove(id).catch(function () { /* already gone */ });
  }

  // Delete stored recordings that no item uses any more.
  function collectGarbage() {
    var used = {};
    ws.folders.forEach(function (f) {
      f.items.forEach(function (it) { if (it.fileId) used[it.fileId] = true; });
    });
    return files.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return !used[k]; }).map(function (k) { return files.remove(k); }));
    }).catch(function () { /* nothing stored */ });
  }

  /* --------------------------------------------------------------- workspace */

  var storageWorks = true;

  // Turns anything (template, saved copy, imported file) into a clean workspace.
  function normalize(data) {
    var seen = {};
    function id(value) {
      var s = typeof value === 'string' && /^[\w-]{1,64}$/.test(value) ? value : uid();
      while (seen[s]) s = uid();
      seen[s] = true;
      return s;
    }
    function list(value) { return Array.isArray(value) ? value : []; }

    var out = {
      version: 1,
      name: str(data && data.name, 60) || SITE_NAME,
      folders: [],
      materials: [],      // no longer used: study materials are links in a folder (below)
      // folders added to the template after this copy was made that it has been given (addTemplateFolders)
      additions: list(data && data.additions).filter(function (k) { return typeof k === 'string' && /^[\w-]{1,40}$/.test(k); })
    };

    list(data && data.folders).forEach(function (f) {
      if (!f || typeof f !== 'object') return;
      var folder = {
        id: id(f.id),
        name: str(f.name, 80) || 'Untitled folder',
        group: f.group === 'public' ? 'public' : 'curated',
        emoji: shortText(f.emoji, 16),
        image: typeof f.image === 'string' && f.image.length <= MAX_FOLDER_IMAGE && FOLDER_IMAGE.test(f.image) ? f.image : '',
        items: []
      };
      // Individual: the copies of this folder put in Public (+ Public), so a new picture reaches them too
      var published = list(f.published).filter(function (p) {
        return p && (p.space === 'lessons' || p.space === 'teaching') && typeof p.id === 'string' && /^[0-9a-f-]{36}$/i.test(p.id);
      }).slice(0, 20).map(function (p) { return { space: p.space, id: p.id }; });
      if (published.length) folder.published = published;
      // Individual: the folder's sharing link (Share), and a fingerprint of what the link last got
      if (f.shareLink && typeof f.shareLink === 'object' && typeof f.shareLink.id === 'string' && /^[0-9a-f-]{36}$/i.test(f.shareLink.id)) {
        folder.shareLink = { id: f.shareLink.id, v: typeof f.shareLink.v === 'string' ? f.shareLink.v.slice(0, 16) : '' };
      }
      // the template folder this one was copied from (its name there), which a picture set for everyone follows
      if (typeof f.origin === 'string' && f.origin.trim()) folder.origin = str(f.origin, 80);
      var source = folder.image && typeof f.imageSource === 'string' && f.imageSource.length <= MAX_IMAGE_SOURCE &&
        FOLDER_IMAGE.test(f.imageSource) ? f.imageSource : '';
      if (source) {
        var cut = f.imageCrop && typeof f.imageCrop === 'object' ? f.imageCrop : {};
        var frac = function (v) { return typeof v === 'number' && isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5; };
        folder.imageSource = source;
        folder.imageCrop = {
          cx: frac(cut.cx),
          cy: frac(cut.cy),
          zoom: typeof cut.zoom === 'number' && isFinite(cut.zoom) ? Math.min(4, Math.max(1, cut.zoom)) : 1
        };
      }
      list(f.items).forEach(function (raw) {
        if (!raw || typeof raw !== 'object' || !TYPES.hasOwnProperty(raw.type)) return;
        var item = {
          id: id(raw.id),
          type: raw.type,
          title: str(raw.title, 140) || 'Untitled',
          notes: str(raw.notes, 4000)
        };
        if (raw.type === 'slide') {
          item.body = typeof raw.body === 'string' ? raw.body.slice(0, 8000) : '';
          item.image = safeUrl(raw.image) || '';
        } else if (raw.type === 'youtube') {
          if (!youtubeInfo(raw.url)) return;
          item.url = safeUrl(raw.url);
        } else if (raw.type === 'video') {
          item.url = safeUrl(raw.url) || '';
          item.fileId = typeof raw.fileId === 'string' && /^[\w-]{1,64}$/.test(raw.fileId) ? raw.fileId : '';
          item.fileName = str(raw.fileName, 200);
          item.fileSize = typeof raw.fileSize === 'number' && raw.fileSize > 0 ? raw.fileSize : 0;
        } else if (raw.type === 'link') {
          item.url = safeUrl(raw.url);
          if (!item.url) return;
          item.embed = raw.embed === true;
        } else if (raw.type === 'manim') {
          if (typeof raw.lecture !== 'string' || !LECTURE_SLUG.test(raw.lecture)) return;
          item.lecture = raw.lecture;
          // practice problems added to this lesson (bank ids), besides the ones the lecture itself has
          item.problems = [];
          list(raw.problems).forEach(function (pid) {
            if (typeof pid === 'string' && PROBLEM_ID.test(pid) && item.problems.indexOf(pid) === -1 && item.problems.length < MAX_LESSON_PROBLEMS) item.problems.push(pid);
          });
        } else if (raw.type === 'problem') {
          if (typeof raw.problem !== 'string' || !PROBLEM_ID.test(raw.problem)) return;
          item.problem = raw.problem;
        }
        folder.items.push(item);
      });
      out.folders.push(folder);
    });

    // Study materials used to be a tab of their own. Their links now go in a "Study materials" folder (made if
    // there isn't one), so an older copy or export keeps them.
    var links = [];
    list(data && data.materials).forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      var url = safeUrl(m.url);
      if (!url) return;
      var category = str(m.category, 60);
      var note = str(m.note, 400);
      links.push({
        id: id(m.id), type: 'link', title: str(m.title, 140) || hostOf(url), url: url, embed: false,
        notes: category && note ? category + ' — ' + note : category || note
      });
    });
    if (links.length) {
      var home = out.folders.filter(function (f) { return f.name === STUDY_FOLDER; })[0];
      if (!home) {
        home = { id: id(), name: STUDY_FOLDER, group: 'curated', emoji: '📚', image: '', items: [] };
        out.folders.push(home);
      }
      links.forEach(function (it) {
        if (!home.items.some(function (x) { return x.url === it.url; })) home.items.push(it);
      });
    }

    out.folders = GROUPS.reduce(function (all, g) {
      return all.concat(out.folders.filter(function (f) { return f.group === g.key; }));
    }, []);
    return out;
  }

  var STUDY_FOLDER = 'Study materials';

  // The site's copy: the template's folders and items get the same ids in every browser, so changes made by two
  // moderators can be put together.
  function withSiteIds(f, i) {
    if (!SITE) return f;
    f.id = f.key ? 'k-' + f.key : 't' + i;
    (f.items || []).forEach(function (it, j) { it.id = f.id + '-' + j; });
    return f;
  }
  function fromTemplate() {
    var copy = JSON.parse(JSON.stringify(window.PREP_TEMPLATE || {}));
    (copy.folders || []).forEach(withSiteIds);
    var out = normalize(copy);
    out.additions = templateKeys();       // it has every folder of the template already
    out.folders.forEach(function (f) { f.origin = f.name; });
    return out;
  }
  function templateKeys() {
    return ((window.PREP_TEMPLATE || {}).folders || []).map(function (f) { return f.key; }).filter(Boolean);
  }
  // Folders added to the template later (those with a key, such as the Lectures folder): each copy made from an
  // older template gets them once, at the end of its part, unless it has a folder of that name already. A
  // copy that deleted one doesn't get it back. Returns whether anything changed.
  function addTemplateFolders(w) {
    var changed = false;
    // a copy made before folders knew where they came from: those still named as in the template
    var names = ((window.PREP_TEMPLATE || {}).folders || []).map(function (f) { return f.name; });
    w.folders.forEach(function (f) {
      if (!f.origin && names.indexOf(f.name) !== -1) { f.origin = f.name; changed = true; }
    });
    ((window.PREP_TEMPLATE || {}).folders || []).forEach(function (f) {
      if (!f.key || w.additions.indexOf(f.key) !== -1) return;
      w.additions.push(f.key);
      changed = true;
      if (w.folders.some(function (x) { return x.name === f.name; })) return;
      var copy = normalize({ folders: [withSiteIds(JSON.parse(JSON.stringify(f)), 0)] }).folders[0];
      if (copy) { copy.origin = copy.name; w.folders.push(copy); }
    });
    return changed;
  }
  // Nothing in it, for the Individual tab: only the site's name, from the template.
  function emptyWorkspace() {
    return normalize({ name: (window.PREP_TEMPLATE || {}).name, folders: [], materials: [] });
  }
  // What a space starts with: the template, or nothing for the Individual tab.
  function startingWorkspace() { return INDIVIDUAL ? emptyWorkspace() : fromTemplate(); }

  // How many folders, items and links a saved copy holds, to see whether normalize() left any out.
  function counts(data) {
    var objects = function (v) { return Array.isArray(v) ? v.filter(function (x) { return x && typeof x === 'object'; }) : []; };
    var folders = objects(data && data.folders);
    // study materials become items of a folder, so they count with the items
    return [folders.length, folders.reduce(function (n, f) { return n + objects(f.items).length; }, 0) + objects(data && data.materials).length];
  }

  function loadWorkspace() {
    if (!STORE_KEY) return emptyWorkspace();      // Individual, nobody signed in
    var raw = null;
    try { raw = localStorage.getItem(STORE_KEY); } catch (e) { storageWorks = false; }
    // A copy that can't be read, or that has parts this version of the page can't use, is kept aside instead
    // of being overwritten by the next save.
    var keepAside = function () { try { localStorage.setItem(STORE_KEY + '.unreadable', raw); } catch (e2) { /* ignore */ } };
    if (raw) {
      try {
        var data = JSON.parse(raw);
        var out = normalize(data);
        var had = counts(data), kept = counts(out);
        if (had.some(function (n, i) { return kept[i] < n; })) keepAside();
        return out;
      } catch (e) {
        keepAside();
      }
    }
    return startingWorkspace();
  }

  function save() {
    orderFolders();
    if (!STORE_KEY) return true;                  // Individual, nobody signed in: nothing of theirs to keep
    if (!storageWorks) return false;
    var wholes = SITE ? takeWholes() : null;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(ws));
      if (wholes) keepWholes(wholes);
      if (INDIVIDUAL && accountId) { queueSync(); queueLinks(); }
      if (SITE) queueSite();
      return true;
    } catch (e) {
      toast('Could not save: this browser’s storage is full or blocked.');
      return false;
    }
  }

  // For a change that drops recordings (delete, import, reset): saved, or undone if the save fails, so the
  // saved copy, which is what comes back after a reload, never loses a recording it still uses. With storage
  // blocked from the start nothing is kept anyway: the change holds for this visit, the recordings stay.
  // Returns 'saved', 'visit', or null when the change was undone (save() has said why).
  function saveOrUndo(before) {
    if (save()) return 'saved';
    if (!storageWorks) return 'visit';
    ws = JSON.parse(before.ws);
    ui = JSON.parse(before.ui);
    openId = before.openId;
    return null;
  }
  function snapshot() { return { ws: JSON.stringify(ws), ui: JSON.stringify(ui), openId: openId }; }

  function loadUI() {
    var fallback = { mode: 'presenter', layout: 'types', selected: null, last: {} };
    try {
      var saved = JSON.parse(localStorage.getItem(UI_KEY) || 'null');
      if (!saved || typeof saved !== 'object') return fallback;
      return {
        mode: saved.mode === 'developer' ? 'developer' : 'presenter',
        layout: saved.layout === 'list' ? 'list' : 'types',
        selected: typeof saved.selected === 'string' ? saved.selected : null,
        last: saved.last && typeof saved.last === 'object' ? saved.last : {}
      };
    } catch (e) {
      return fallback;
    }
  }

  function saveUI() {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) { /* not important */ }
  }

  var ws = loadWorkspace();
  var templateGrew = !INDIVIDUAL && addTemplateFolders(ws);   // saved below, once the page is set up
  var ui = loadUI();

  // Editing (adding, changing and moving folders and items). Lessons and Teaching: for now only moderators; everyone
  // else watches, and can suggest. Individual: each person signed in, their own. On a copy of the site without
  // accounts, everyone can edit, as before.
  function canEdit() {
    if (!ACCOUNTS_ON) return true;
    return INDIVIDUAL ? !!ACCOUNT.user : !!ACCOUNT.moderator;
  }
  function isDev() { return canEdit(); }

  // fi is the folder's place in ws.folders, or -1 for a shared folder.
  function findItem(itemId) {
    var folders = ws.folders.concat(shared, linked);
    for (var fi = 0; fi < folders.length; fi++) {
      var items = folders[fi].items;
      for (var ii = 0; ii < items.length; ii++) {
        if (items[ii].id === itemId) return { folder: folders[fi], fi: fi < ws.folders.length ? fi : -1, ii: ii, item: items[ii] };
      }
    }
    return null;
  }

  function findFolder(folderId) {
    for (var i = 0; i < ws.folders.length; i++) if (ws.folders[i].id === folderId) return ws.folders[i];
    for (var j = 0; j < shared.length; j++) if (shared[j].id === folderId) return shared[j];
    for (var k = 0; k < linked.length; k++) if (linked[k].id === folderId) return linked[k];
    return null;
  }

  // The Lessons tab shows either every folder as a card, or one folder open. Which folder is open lives in
  // the browser history (so Back returns to the cards, and a reload keeps the folder), not in storage.
  var openId = null;

  function openFolder() {
    return openId ? findFolder(openId) : null;
  }

  function byType() { return ui.layout !== 'list'; }

  function sectionItems(folder, type) {
    return folder.items.filter(function (it) { return it.type === type; });
  }

  // A folder's items in the order Previous and Next go through them: type by type, or the list's order.
  function sequence(folder) {
    if (!byType()) return folder.items;
    return SECTIONS.reduce(function (all, sec) { return all.concat(sectionItems(folder, sec.type)); }, []);
  }

  // The items listed beside the viewer, in order (type by type, or the list's order); null while the cards show.
  function shownItems() {
    var f = openFolder();
    return f ? sequence(f) : null;
  }

  // Among the items shown, make sure one is selected: the one seen last in this folder, else the first.
  function ensureSelection() {
    var f = openFolder();
    if (!f) { openId = null; return; }
    var shown = shownItems();
    if (!shown) return;
    var has = function (id) { return shown.some(function (it) { return it.id === id; }); };
    if (ui.selected && has(ui.selected)) return;
    var last = ui.last[f.id];
    ui.selected = last && has(last) ? last : (shown.length ? shown[0].id : null);
  }

  function itemCount(folder) {
    var n = folder.items.length;
    if (!n) return 'Empty';
    var kinds = { slide: 0, video: 0, link: 0, manim: 0, problem: 0 };
    folder.items.forEach(function (it) { kinds[it.type === 'youtube' ? 'video' : it.type]++; });
    var names = { slide: ['slide', 'slides'], video: ['video', 'videos'], link: ['web page', 'web pages'], manim: ['Manim lecture', 'Manim lectures'], problem: ['problem', 'problems'] };
    return Object.keys(kinds).filter(function (k) { return kinds[k]; }).map(function (k) {
      return kinds[k] + ' ' + names[k][kinds[k] === 1 ? 0 : 1];
    }).join(' · ');
  }

  /* -------------------------------------------------------------- rendering */

  function renderAll() {
    renderChrome();
    renderOutline();
    renderViewer();
  }

  function renderChrome() {
    document.body.setAttribute('data-mode', isDev() ? 'developer' : 'presenter');
    // The site's name, whatever older copies saved as their workspace's name.
    $('#brand-name').textContent = SITE_NAME;
    document.title = SPACE.id === 'lessons' ? SITE_NAME : SPACE.name + ' · ' + SITE_NAME;
    $('#storage-note').textContent = !storageWorks
      ? 'This browser is blocking storage, so changes will be lost when you leave.'
      : INDIVIDUAL && accountId ? 'Your Individual tab is saved to your account.'
      : INDIVIDUAL && ACCOUNTS_ON ? ''
      : SITE ? (canEdit() ? SITE_NOTES[site.state] : '')
      : canEdit() ? 'Your changes are saved in this browser only.' : '';
  }

  function toolButton(label, title, onClick, disabled) {
    return el('button', {
      type: 'button',
      class: 'tool',
      title: title,
      'aria-label': title,
      disabled: !!disabled,
      onclick: function (e) { e.stopPropagation(); onClick(); }
    }, label);
  }

  function renderOutline() {
    ensureSelection();
    var f = openFolder();
    $('#folder-grid').hidden = !!f;
    $('#folder-view').hidden = !f;
    if (f) renderFolderView(f);
    else renderFolderGrid();
  }

  // The folder cards in two parts, Curated then Public, each under its title. In Developer mode each part
  // ends with a card to add a folder to it, and its cards can be dragged or moved within it.
  function renderFolderGrid() {
    var box = $('#folder-grid');
    box.replaceChildren();
    var dev = isDev();

    // Individual, nobody signed in: it is each person's own, so there is nothing to show but how to start.
    if (INDIVIDUAL && ACCOUNTS_ON && !accountId) {
      if (!accountKnown) return;          // still finding out who is here
      box.append(el('div', { class: 'individual-signin' },
        el('h2', { class: 'folder-group-title', text: 'Your own lessons' }),
        el('p', { text: 'The Individual tab is yours alone: ' + SPACE.groups.curated + ' and ' + SPACE.groups.public +
          ', kept with your account. Sign in to start.' }),
        ACCOUNT.signIn && el('button', { type: 'button', class: 'btn', onclick: function () { ACCOUNT.signIn(); } }, 'Sign in')
      ));
      return;
    }

    var older = olderCopy();
    if (older) {
      box.append(el('div', { class: 'older-copy' },
        el('p', { text: 'This browser has its own older version of ' + SPACE.name + ', from before moderators’ changes reached everyone.' }),
        el('span', { class: 'older-copy-actions' },
          el('button', { type: 'button', class: 'btn-quiet bordered', onclick: function () { publishOlderCopy(older); } }, 'Use it for everyone'),
          el('button', { type: 'button', class: 'btn-quiet', onclick: function () { forgetOlderCopy(); renderOutline(); } }, 'Dismiss'))
      ));
    }

    function cardFace(folder, count) {
      return el('button', {
        type: 'button',
        class: 'folder-open',
        'aria-label': folder.name + ', ' + count,
        onclick: function () { showFolder(folder.id, true); }
      },
        // every card has the same picture band: the image, else the emoji, else the name's first letter
        el('span', { class: 'folder-card-pic', 'aria-hidden': 'true' },
          pictureOf(folder).image
            ? el('img', { class: 'folder-card-image', src: pictureOf(folder).image, alt: '', draggable: 'false' })
            : pictureOf(folder).emoji
              ? el('span', { class: 'folder-card-emoji', text: pictureOf(folder).emoji })
              : el('span', { class: 'folder-card-initial', text: (Array.from(folder.name)[0] || '·').toUpperCase() })),
        el('span', { class: 'folder-card-name', text: folder.name }),
        el('span', { class: 'folder-card-count', text: count })
      );
    }

    // A folder opened from a sharing link: on top, with a way to keep a copy.
    linked.forEach(function (folder) {
      box.append(el('section', { class: 'folder-group', 'aria-labelledby': 'folder-group-linked' },
        el('div', { class: 'folder-group-head' },
          el('h2', { class: 'folder-group-title', id: 'folder-group-linked', text: 'Shared with you' }),
          el('span', { class: 'folder-group-actions' },
            el('button', { type: 'button', class: 'btn-quiet bordered', onclick: function () { copyLinked(folder); } }, 'Save a copy to Individual'))),
        el('div', { class: 'folder-grid' },
          el('div', { class: 'folder-card is-shared', 'data-id': folder.id },
            cardFace(folder, itemCount(folder) + (folder.shared.author ? ' · @' + folder.shared.author : ''))))
      ));
    });

    GROUPS.forEach(function (group) {
      var folders = groupFolders(group.key);
      var others = sharedIn(group.key);
      var grid = el('div', { class: 'folder-grid', 'data-group': group.key });
      folders.forEach(function (folder, fi) {
        var count = itemCount(folder) + (folder.shareLink ? ' · shared by link' : '');
        grid.append(el('div', { class: 'folder-card', 'data-id': folder.id, 'data-drag': dev },
          cardFace(folder, count),
          dev && el('span', { class: 'tools' },
            toolButton('+', 'Add to “' + folder.name + '”', function () { openItemDialog(null, folder.id); }),
            INDIVIDUAL && toolButton('Share', 'Share “' + folder.name + '” with a link', function () { openLinkDialog(folder); }),
            toolButton('Edit', 'Rename, move or delete “' + folder.name + '”', function () { openFolderDialog(folder.id); }),
            toolButton('←', 'Move “' + folder.name + '” earlier', function () { moveFolder(folder.id, -1); }, fi === 0),
            toolButton('→', 'Move “' + folder.name + '” later', function () { moveFolder(folder.id, 1); }, fi === folders.length - 1)
          )
        ));
      });
      // shared with everyone: by whom; its owner and the moderators can take it down, and moderators change its picture
      others.forEach(function (folder) {
        var count = itemCount(folder) + (folder.shared.author ? ' · @' + folder.shared.author : '');
        grid.append(el('div', { class: 'folder-card is-shared', 'data-id': folder.id },
          cardFace(folder, count),
          canRemove(folder) && el('span', { class: 'tools' },
            dev && toolButton('Picture', 'Change the picture of “' + folder.name + '” for everyone', function () { openFolderDialog(folder.id); }),
            toolButton('Remove', 'Take “' + folder.name + '” down from ' + group.name, function () { removeShared(folder); })
          )
        ));
      });
      // Lessons and Teaching get new folders through suggestions (and + Public from Individual), not here.
      if (dev && !SHARED_SPACE) {
        grid.append(el('button', {
          type: 'button', class: 'folder-new',
          onclick: function () { openFolderDialog(null, group.key); }
        }, el('span', { 'aria-hidden': 'true', class: 'plus', text: '+' }),
          INDIVIDUAL ? (group.key === 'curated' ? 'Lesson' : 'Teaching Material') : 'New folder in ' + group.name));
      }
      var titleId = 'folder-group-' + group.key;
      box.append(el('section', { class: 'folder-group', 'aria-labelledby': titleId },
        el('div', { class: 'folder-group-head' },
          el('h2', { class: 'folder-group-title', id: titleId, text: group.name }),
          groupActions(group)
        ),
        folders.length || others.length || dev ? grid : el('p', { class: 'quiet-note grid-note', text: 'Nothing here yet.' })
      ));
      if (dev) sortable(grid, true, function (ids) { reorderGroup(group.key, ids); });
    });
  }

  /* --------------------------------------------------- sharing and suggesting (accounts) */

  // Beside each part's title. Lessons and Teaching: suggest a change to Curated, or a lesson (or teaching
  // material) for either part; suggestions go to the moderators. Individual: put one of your folders in Public
  // of the Lessons tab (My lessons) or the Teaching tab (My teaching materials), or suggest it for Curated.
  var SUGGEST_LABEL = SHARED_SPACE === 'teaching' ? 'Suggest teaching material' : 'Suggest a lesson';
  var PUBLISH_LABEL = SHARED_SPACE === 'teaching' ? 'Publish teaching material' : 'Publish lesson';
  function groupActions(group) {
    var buttons = [];
    if (SHARED_SPACE) {
      // Curated is chosen by the moderators, so there you suggest. Public is open to everyone signed in, so
      // there you publish one of your folders straight away (as + Public does in Individual).
      if (group.key === 'curated') {
        buttons.push(['Suggest a change', 'change']);
        buttons.push([SUGGEST_LABEL, 'curated']);
      } else buttons.push([PUBLISH_LABEL, 'publish']);
    } else if (SPACE.id === 'individual') {
      buttons.push(['+ Public', 'publish']);
      buttons.push(['Suggest to Curated', 'curated']);
    }
    if (!buttons.length) return null;
    return el('span', { class: 'folder-group-actions' }, buttons.map(function (b) {
      return el('button', { type: 'button', class: 'btn-quiet bordered', onclick: function () { openShareDialog(b[1], group); } }, b[0]);
    }));
  }

  var SPACE_NAMES = { lessons: 'Lessons', teaching: 'Teaching' };
  // Where an Individual part's folders go: My lessons to the Lessons tab, My teaching materials to Teaching.
  function targetSpace(group) { return SHARED_SPACE || (group.key === 'public' ? 'teaching' : 'lessons'); }

  // Your own folders for a space, from the Individual tab's copy in this browser (My lessons or My teaching).
  function individualFolders(space) {
    if (SPACE.id === 'individual') return groupFolders(space === 'teaching' ? 'public' : 'curated');
    var key = !ACCOUNTS_ON ? 'prep.workspace.v1.individual' : ACCOUNT.user ? individualKey(ACCOUNT.user.id) : null;
    if (!key) return [];
    try {
      var raw = localStorage.getItem(key);
      var data = raw ? normalize(JSON.parse(raw)) : null;
      return data ? data.folders.filter(function (f) { return groupOf(f) === (space === 'teaching' ? 'public' : 'curated'); }) : [];
    } catch (e) {
      return [];
    }
  }

  // What of a folder can be shared: everything but recordings kept in this browser (they never leave it).
  function shareable(folder) {
    var dropped = 0;
    var items = folder.items.filter(function (it) {
      if (it.type === 'video' && !it.url) { dropped++; return false; }
      return true;
    }).map(function (it) {
      var copy = JSON.parse(JSON.stringify(it));
      delete copy.fileId; delete copy.fileName; delete copy.fileSize;
      return copy;
    });
    var pic = pictureOf(folder);
    return { folder: { name: folder.name, emoji: pic.emoji, image: pic.image, items: items }, dropped: dropped };
  }

  // How many bytes the database counts for a folder (its JSON as Postgres writes it back: a space after each : and
  // , between items). It takes under 2,000,000 (supabase/schema.sql); over that, nothing is sent.
  var MAX_SHARED_BYTES = 2000000;
  function storedSize(v) {
    var commas = 0;
    (function walk(x) {
      if (Array.isArray(x)) { if (x.length) commas += x.length - 1; x.forEach(walk); }
      else if (x && typeof x === 'object') {
        var keys = Object.keys(x).filter(function (k) { return x[k] !== undefined && typeof x[k] !== 'function'; });
        if (keys.length) commas += 2 * keys.length - 1;     // a : for each key, a , between them
        keys.forEach(function (k) { walk(x[k]); });
      }
    })(v);
    return new Blob([JSON.stringify(v)]).size + commas;
  }

  function canRemove(folder) {
    return !!(folder.shared && ACCOUNT.user && (folder.shared.owner === ACCOUNT.user.id || ACCOUNT.moderator));
  }

  function removeShared(folder) {
    if (!window.confirm('Take “' + folder.name + '” down? Nobody will see it any more. Your own copy, if you have one, stays.')) return;
    ACCOUNT.removeShared(folder.shared.id).then(function () {
      toast('“' + folder.name + '” was taken down.');
    }, function (err) { toast(err.message); });
  }

  // kind: 'publish' (into Public), 'curated' or 'public' (a suggestion for that part), 'change' (to Curated).
  function openShareDialog(kind, group) {
    if (!ACCOUNT.configured) { toast('Accounts aren’t set up on this site yet, so nothing can be shared or suggested.'); return; }
    // Suggesting and publishing both need an account: Public shows who added a folder, and the moderators can
    // reply to a suggestion.
    if (!ACCOUNT.user) {
      if (ACCOUNT.signIn) {
        ACCOUNT.signIn(kind === 'publish'
          ? 'Sign in to add a folder to Public: it shows there with your username.'
          : 'Sign in to send a suggestion to the moderators.');
      } else toast('Sign in first.');
      return;
    }
    var signed = !!ACCOUNT.user;
    var space = targetSpace(group);
    var where = SPACE_NAMES[space];
    var noun = space === 'teaching' ? 'teaching material' : 'lesson';
    var inIndividual = SPACE.id === 'individual';
    var choices, none = null, needMessage = false, title, lead, submitLabel, folderLabel = 'Folder';

    if (kind === 'change') {
      choices = groupFolders('curated').concat(sharedIn('curated'));
      none = 'Curated as a whole';
      needMessage = true;
      title = 'Suggest a change to Curated';
      lead = 'Tell the moderators what to fix, add or take out. ' + (signed
        ? 'They see your name and email, so they can reply.'
        : 'You aren’t signed in, so it is sent anonymously and they can’t reply.');
      submitLabel = 'Send to moderators';
      folderLabel = 'Which folder';
    } else {
      choices = individualFolders(space).filter(function (f) { return f.items.length; });
      if (kind === 'publish') {
        title = inIndividual ? 'Add to Public in ' + where : (noun === 'lesson' ? 'Publish a lesson' : 'Publish teaching material');
        lead = 'Everyone will see a copy of the folder in ' + where + ' → Public, with your username. Your own folder stays here; changes to it later aren’t copied.';
        submitLabel = 'Add to Public';
      } else {
        title = 'Suggest ' + (noun === 'lesson' ? 'a lesson' : 'teaching material') + ' for ' + (kind === 'public' ? 'Public' : 'Curated');
        lead = 'It goes to the moderators, who can add it to ' + where + ' → ' + (kind === 'public' ? 'Public' : 'Curated') + '. ' +
          (signed ? 'They see your name and email.' : 'You aren’t signed in, so it is sent anonymously.');
        submitLabel = 'Send to moderators';
        if (!inIndividual) none = 'None: I’ll describe it below';
      }
      folderLabel = inIndividual ? 'Which folder' : 'One of your folders (from Individual)';
    }

    if (!choices.length && !none) {
      toast(inIndividual
        ? 'Make a folder with something in it under “' + group.name + '” first.'
        : 'Nothing to choose: make a folder under Individual → ' + (space === 'teaching' ? 'My teaching materials' : 'My lessons') + ' first.');
      return;
    }

    var select = el('select', { name: 'folder' },
      none && el('option', { value: '' , text: none }),
      choices.map(function (f) { return el('option', { value: f.id, text: f.name + ' (' + itemCount(f) + ')' }); }));
    // a lesson to suggest or publish: their first folder, not "None", so the folder goes with it
    if (kind !== 'change' && choices.length) select.value = choices[0].id;
    var message = el('textarea', { name: 'message', rows: '4', maxlength: '4000' });
    var error = el('p', { class: 'form-error', role: 'alert', hidden: true });
    var submit = el('button', { type: 'submit', class: 'btn', text: submitLabel });
    var dialog = el('dialog', { class: 'sheet sheet-small share-dialog', 'aria-labelledby': 'share-title' },
      el('form', { novalidate: true },
        el('h2', { class: 'sheet-title', id: 'share-title', text: title }),
        el('p', { class: 'share-lead', text: lead }),
        el('label', { class: 'field' }, el('span', { class: 'field-label', text: folderLabel }), select),
        kind !== 'publish' && el('label', { class: 'field' },
          el('span', { class: 'field-label' }, needMessage ? 'What should change' : 'Message', needMessage ? null : el('em', { text: none ? 'needed if you pick none' : 'optional' })),
          message),
        error,
        el('div', { class: 'sheet-actions' },
          el('span', { class: 'spacer' }),
          el('button', { type: 'button', class: 'btn-quiet', onclick: function () { dialog.close(); } }, 'Cancel'),
          submit)));
    dialog.addEventListener('close', function () { dialog.remove(); });
    document.body.append(dialog);
    dialog.showModal();
    select.focus();

    function fail(text, focus) {
      error.textContent = text;
      error.hidden = false;
      setBusy(dialog.querySelector('form'), false);
      submit.textContent = submitLabel;
      if (focus) focus.focus();
    }

    dialog.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      error.hidden = true;
      var chosen = null;
      choices.forEach(function (f) { if (f.id === select.value) chosen = f; });
      var text = message.value.trim();
      if (needMessage && !text) return fail('Say what should change.', message);
      if (!chosen && !text) return fail('Pick one of your folders, or describe the ' + noun + '.', message);
      var copy = null;
      if (chosen && kind !== 'change') {
        copy = shareable(chosen);
        if (!copy.folder.items.length) return fail('Nothing in “' + chosen.name + '” can be shared: recordings saved in this browser stay in it.', select);
        if (storedSize(copy.folder) >= MAX_SHARED_BYTES) return fail('That folder is too big to send (the limit is about 2 MB). Split it into smaller folders and try again.', select);
      }
      setBusy(dialog.querySelector('form'), true);
      submit.textContent = 'Sending…';
      var done = kind === 'publish'
        ? ACCOUNT.publish(space, copy.folder)
        : ACCOUNT.suggest({ kind: kind, space: space, target: kind === 'change' && chosen ? chosen.name : '', folder: copy ? copy.folder : null, message: text });
      done.then(function (newId) {
        if (kind === 'publish' && inIndividual && newId) {
          // so a new picture of this folder reaches the copy in Public too
          chosen.published = (chosen.published || []).concat({ space: space, id: String(newId) }).slice(-20);
          save();
        }
        dialog.close();
        var note = copy && copy.dropped ? ' (' + copy.dropped + (copy.dropped === 1 ? ' recording' : ' recordings') + ' saved in this browser stayed out.)' : '';
        toast(kind === 'publish' ? '“' + chosen.name + '” is in ' + where + ' → Public.' + note
          : (signed ? 'Sent to the moderators. Thank you!' : 'Sent to the moderators, anonymously. Thank you!') + note);
      }, function (err) { fail(err.message); });
    });
  }

  /* --------------------------------------------------- sharing links (Individual folders, without publishing) */

  // Share: one of your Individual folders behind a link. Anyone with the link sees it in the Lessons tab (My
  // lessons) or the Teaching tab (My teaching materials), without an account; it is listed nowhere. The link
  // follows the folder: changes made here reach it a moment later. Stop sharing deletes it.
  function linkSpace(folder) { return groupOf(folder) === 'public' ? 'teaching' : 'lessons'; }
  function linkUrl(folder) {
    var space = linkSpace(folder);
    return location.origin + location.pathname + '?' + (space === 'teaching' ? 'space=teaching&' : '') + 'share=' + folder.shareLink.id;
  }
  // A short fingerprint of what a link shows, so it is only sent again after a change.
  function fingerprint(text) {
    var h = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16) + ':' + text.length.toString(16);
  }
  function linkContent(folder) {
    var copy = shareable(folder);
    var text = JSON.stringify({ space: linkSpace(folder), folder: copy.folder });
    return { folder: copy.folder, dropped: copy.dropped, v: fingerprint(text) };
  }

  function openLinkDialog(folder) {
    if (!ACCOUNTS_ON || !ACCOUNT.createLink) { toast('Sharing links need accounts, which aren’t set up on this copy of the site.'); return; }
    if (!ACCOUNT.user) { if (ACCOUNT.signIn) ACCOUNT.signIn('Sign in to share a folder with a link.'); return; }
    var error = el('p', { class: 'form-error', role: 'alert', hidden: true });
    var body = el('div', { class: 'link-body' });
    var dialog = el('dialog', { class: 'sheet sheet-small share-dialog', 'aria-labelledby': 'link-title' },
      el('form', { novalidate: true, onsubmit: function (e) { e.preventDefault(); } },
        el('h2', { class: 'sheet-title', id: 'link-title', text: 'Share “' + folder.name + '”' }),
        body, error));
    dialog.addEventListener('close', function () { dialog.remove(); });
    document.body.append(dialog);

    function fail(err) { error.textContent = err.message || String(err); error.hidden = false; }
    function render() {
      error.hidden = true;
      var content = linkContent(folder);
      var note = content.dropped
        ? ' Recordings saved in this browser (' + content.dropped + ') stay out: use a YouTube link for those.' : '';
      if (!folder.shareLink) {
        var make = el('button', { type: 'button', class: 'btn', text: 'Create link' });
        make.addEventListener('click', function () {
          if (!content.folder.items.length) { fail(new Error('Add something to “' + folder.name + '” first.' + note)); return; }
          if (storedSize(content.folder) >= MAX_SHARED_BYTES) { fail(new Error('That folder is too big to share (the limit is about 2 MB, and pictures count most).')); return; }
          make.disabled = true;
          make.textContent = 'Making the link…';
          ACCOUNT.createLink(linkSpace(folder), content.folder).then(function (id) {
            folder.shareLink = { id: String(id), v: content.v };
            save();
            renderOutline();
            render();
            copyLink(true);
          }, function (err) { make.disabled = false; make.textContent = 'Create link'; fail(err); });
        });
        body.replaceChildren(
          el('p', { class: 'share-lead', text: 'Anyone with the link can open this folder in the ' + SPACE_NAMES[linkSpace(folder)] +
            ' tab, without an account, and save a copy. It isn’t listed anywhere, and changes you make to the folder reach the link. You can stop sharing at any time.' + note }),
          el('div', { class: 'sheet-actions' },
            el('span', { class: 'spacer' }),
            el('button', { type: 'button', class: 'btn-quiet', onclick: function () { dialog.close(); } }, 'Cancel'),
            make));
        return;
      }
      var url = linkUrl(folder);
      var field = el('input', { type: 'text', class: 'link-field', readonly: true, value: url, 'aria-label': 'Sharing link', onfocus: function (e) { e.target.select(); } });
      var stop = el('button', { type: 'button', class: 'btn-quiet danger', text: 'Stop sharing' });
      stop.addEventListener('click', function () {
        if (!window.confirm('Stop sharing “' + folder.name + '”? The link stops working. Copies people saved stay theirs.')) return;
        stop.disabled = true;
        ACCOUNT.removeLink(folder.shareLink.id).then(function () {
          delete folder.shareLink;
          save();
          renderOutline();
          renderViewer();
          dialog.close();
          toast('“' + folder.name + '” isn’t shared any more.');
        }, function (err) { stop.disabled = false; fail(err); });
      });
      body.replaceChildren(
        el('p', { class: 'share-lead', text: 'Anyone with this link can open the folder, without an account. Changes you make to it reach the link a few seconds later.' + note }),
        el('div', { class: 'link-row' }, field,
          el('button', { type: 'button', class: 'btn', onclick: function () { copyLink(false); } }, 'Copy link')),
        el('div', { class: 'sheet-actions' },
          stop,
          el('span', { class: 'spacer' }),
          el('a', { class: 'btn-quiet', href: url, target: '_blank', rel: 'noopener' }, 'Open it'),
          el('button', { type: 'button', class: 'btn-quiet bordered', onclick: function () { dialog.close(); } }, 'Done')));
    }
    function copyLink(fresh) {
      var url = linkUrl(folder);
      var done = function () { toast(fresh ? 'Link made and copied. Anyone with it can open “' + folder.name + '”.' : 'Link copied.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { var f = dialog.querySelector('.link-field'); if (f) { f.focus(); f.select(); } });
      } else {
        var f = dialog.querySelector('.link-field');
        if (f) { f.focus(); f.select(); }
      }
    }
    render();
    dialog.showModal();
    var first = dialog.querySelector('.link-field, .btn');
    if (first) first.focus();
  }

  // Each change in Individual reaches the folders' links a moment after it is saved (only what changed is sent).
  var linkTimer = null, linkWarned = false;
  function queueLinks() {
    if (!ws.folders.some(function (f) { return f.shareLink; })) return;
    clearTimeout(linkTimer);
    linkTimer = setTimeout(pushLinks, 2000);
  }
  function pushLinks() {
    linkTimer = null;
    if (!INDIVIDUAL || !accountId || !ACCOUNT.user || ACCOUNT.user.id !== accountId || !ACCOUNT.updateLink) return;
    ws.folders.forEach(function (folder) {
      if (!folder.shareLink) return;
      var content = linkContent(folder);
      if (content.v === folder.shareLink.v) return;
      var link = folder.shareLink;
      if (storedSize(content.folder) >= MAX_SHARED_BYTES) {
        if (!linkWarned) toast('“' + folder.name + '” is now too big for its sharing link (about 2 MB), so the link shows it as it was.');
        linkWarned = true;
        return;
      }
      ACCOUNT.updateLink(link.id, linkSpace(folder), content.folder).then(function () {
        if (folder.shareLink !== link) return;          // stopped sharing meanwhile
        link.v = content.v;
        save();
      }, function (err) {
        if (err && err.gone && folder.shareLink === link) {
          delete folder.shareLink;                       // stopped elsewhere (another device): forget it here too
          save();
          renderOutline();
          return;
        }
        if (!linkWarned) toast('The sharing link of “' + folder.name + '” didn’t get your change: ' + err.message + ' It is sent again with your next change.');
        linkWarned = true;
      });
    });
  }

  // Lessons and Teaching, opened with ?share=<id>: that folder, read only, above the rest.
  var LINK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function urlParam(name) {
    try { return new URLSearchParams(location.search).get(name); } catch (e) { return null; }
  }
  function folderFromLink(row, id) {
    if (!row || !row.folder || typeof row.folder !== 'object') return null;
    var f = normalize({ folders: [Object.assign({}, row.folder, { group: row.space === 'teaching' ? 'public' : 'curated' })] }).folders[0];
    if (!f) return null;
    var key = id.replace(/[^\w]/g, '').slice(0, 40);
    f.id = 'l' + key;
    f.items.forEach(function (it, i) { it.id = 'l' + key + '-' + i; });
    f.shared = { link: id, author: typeof row.author === 'string' ? row.author : '' };
    delete f.shareLink;
    delete f.published;
    return f;
  }
  function loadLinked() {
    var id = urlParam('share');
    if (!SHARED_SPACE || !id) return;
    if (!LINK_ID.test(id)) { toast('That sharing link isn’t complete. Ask for it again.'); return; }
    if (!ACCOUNT.configured || !ACCOUNT.readLink) { toast('Sharing links need accounts, which aren’t set up on this copy of the site.'); return; }
    ACCOUNT.ready.then(function () { return ACCOUNT.readLink(id); }).then(function (row) {
      var f = folderFromLink(row, id);
      if (!f) { toast('That sharing link doesn’t work any more: its owner may have stopped sharing the folder.'); return; }
      linked = [f];
      // Opened over the cards (a history entry of its own), so ← All folders comes back to this page.
      if (history.state && history.state.prepFolder === f.id) showFolder(f.id, false);
      else if (!openId) showFolder(f.id, true);
      else renderOutline();
    }, function (err) { toast('Couldn’t open the shared folder: ' + err.message); });
  }

  // Keep a copy: in the Individual tab, under My lessons or My teaching materials (after signing in, if needed).
  function copyLinked(folder) {
    location.href = location.pathname + '?space=individual&copy=' + encodeURIComponent(folder.shared.link);
  }
  var copyTaken = false;
  function takeLinkedCopy() {
    var id = urlParam('copy');
    if (!INDIVIDUAL || copyTaken || !id || !LINK_ID.test(id) || !accountId) return;
    copyTaken = true;
    var forget = function () {
      try { history.replaceState(history.state, '', location.pathname + '?space=individual'); } catch (e) { /* asked again on reload: harmless */ }
    };
    ACCOUNT.readLink(id).then(function (row) {
      forget();
      var f = folderFromLink(row, id);
      if (!f) { toast('That sharing link doesn’t work any more, so there is nothing to copy.'); return; }
      delete f.shared;
      f.id = uid();
      f.items.forEach(function (it) { it.id = uid(); });
      ws.folders.push(f);
      if (!save()) return;
      showFolder(f.id, false);
      toast('A copy of “' + f.name + '” is in ' + (groupOf(f) === 'public' ? SPACE.groups.public : SPACE.groups.curated) + '. It’s yours to change.');
    }, function (err) { forget(); toast('Couldn’t copy the shared folder: ' + err.message); });
  }

  // The shared folders of this tab, as folders of this page (normalize() cleans them like any other). Their ids
  // start with s, so they never meet this browser's own.
  var loading = null, loadAgain = false, loadFailed = false;
  function loadShared() {
    if (loading) { loadAgain = true; return loading; }      // one at a time; asked again meanwhile: once more after
    if (!SHARED_SPACE || !ACCOUNT.configured) {
      if (shared.length) { shared = []; afterShared(); }
      return Promise.resolve();
    }
    if (ACCOUNT.listFolderPictures) {
      ACCOUNT.listFolderPictures(SHARED_SPACE).then(function (rows) {
        var next = {};
        rows.forEach(function (r) {
          if (!r || typeof r.folder !== 'string') return;
          var image = typeof r.image === 'string' && r.image.length <= MAX_FOLDER_IMAGE && FOLDER_IMAGE.test(r.image) ? r.image : '';
          next[r.folder] = { emoji: shortText(r.emoji, 16), image: image };
        });
        sharedPictures = next;
        renderOutline();
        renderViewer();
      }, function () { /* the folders' own pictures show; nothing else depends on these */ });
    }
    loading = ACCOUNT.listShared(SHARED_SPACE).then(function (rows) {
      loadFailed = false;
      shared = [];
      rows.forEach(function (row) {
        if (!row || !row.folder || typeof row.id !== 'string') return;
        var f = normalize({ folders: [Object.assign({}, row.folder, { group: row.shelf === 'public' ? 'public' : 'curated' })] }).folders[0];
        if (!f) return;
        var key = row.id.replace(/[^\w]/g, '').slice(0, 40);
        f.id = 's' + key;
        f.items.forEach(function (it, i) { it.id = 's' + key + '-' + i; });
        f.shared = { id: row.id, owner: row.owner, author: typeof row.author === 'string' ? row.author : '' };
        shared.push(f);
      });
      afterShared();
    }, function (err) {
      loadFailed = true;         // tried again when the connection comes back
      toast('Couldn’t load the shared folders: ' + err.message);
    }).then(function () {
      loading = null;
      if (loadAgain) { loadAgain = false; loadShared(); }
    });
    return loading;
  }
  var restored = false;
  function afterShared() {
    // a reload with a shared folder open: open it again once it is here
    if (!restored && !openId && history.state && history.state.prepFolder && findFolder(history.state.prepFolder)) openId = history.state.prepFolder;
    restored = true;
    if (openId && !findFolder(openId)) openId = null;
    ensureSelection();
    renderOutline();
    renderViewer();
  }

  function renderFolderView(folder) {
    var dev = isDev() && !folder.shared;     // a shared folder is only watched here
    var types = byType();
    var shown = shownItems();
    var bar = $('#folder-bar');
    bar.replaceChildren(
      el('button', { type: 'button', class: 'back-link', onclick: closeFolder, title: 'All folders (Esc)' }, '← All folders'),
      el('div', { class: 'folder-title-row' },
        !pictureOf(folder).image && pictureOf(folder).emoji && el('span', { class: 'folder-title-emoji', 'aria-hidden': 'true', text: pictureOf(folder).emoji }),
        el('h2', { class: 'folder-title', text: folder.name, tabindex: '-1' }),
        el('span', { class: 'folder-title-count', text: itemCount(folder) + (folder.shared && folder.shared.author ? ' · shared by @' + folder.shared.author : '') + (folder.shareLink ? ' · shared by link' : '') }),
        el('span', { class: 'folder-actions' },
          folder.shared && folder.shared.link && el('button', { type: 'button', class: 'btn-quiet bordered', onclick: function () { copyLinked(folder); } }, 'Save a copy to Individual'),
          dev && INDIVIDUAL && el('button', { type: 'button', class: 'btn-quiet bordered', onclick: function () { openLinkDialog(folder); } }, 'Share'),
          dev && el('button', { type: 'button', class: 'btn-quiet', onclick: function () { openFolderDialog(folder.id); } }, 'Rename or delete'),
          dev && el('button', {
            type: 'button', class: 'btn-quiet bordered',
            onclick: function () { openItemDialog(null, folder.id); }
          }, 'Add to this folder'),
          el('span', { class: 'mode-switch', role: 'group', 'aria-label': 'Show the items' },
            el('button', { type: 'button', 'aria-pressed': String(types), onclick: function () { setLayout('types'); } }, 'By type'),
            el('button', { type: 'button', 'aria-pressed': String(!types), onclick: function () { setLayout('list'); } }, 'One list')
          )
        )
      )
    );

    var box = $('#lesson-outline');
    box.replaceChildren();
    if (!shown.length) {
      box.append(el('p', {
        class: 'items-empty',
        text: dev ? 'Empty. Use “Add to this folder”.' : 'This folder is empty.'
      }));
      return;
    }
    if (!types) {
      box.append(itemList(folder, folder.items));
      return;
    }
    // By type: every type that has items, its name as a subtitle and its items under it.
    SECTIONS.forEach(function (sec) {
      var items = sectionItems(folder, sec.type);
      if (!items.length) return;
      box.append(el('section', { class: 'item-group', 'aria-label': sec.name },
        el('h3', { class: 'item-group-title' },
          el('span', { text: sec.name }),
          el('span', { class: 'item-group-count', text: String(items.length) }),
          dev && toolButton('+', sec.add + ' to “' + folder.name + '”', function () { openItemDialog(null, folder.id, sec.type); })
        ),
        itemList(folder, items)
      ));
    });
  }

  // A list of items to pick from. In Developer mode each can be edited, moved up or down, or dragged; within a
  // type, moves stay inside that type.
  function itemList(folder, items) {
    var dev = isDev() && !folder.shared;
    var list = el('ol', { class: 'items' });
    items.forEach(function (item, i) {
      var selected = item.id === ui.selected;
      list.append(el('li', { class: 'item' + (selected ? ' is-selected' : ''), 'data-id': item.id, 'data-drag': dev },
        el('button', {
          type: 'button',
          class: 'item-link',
          'aria-current': selected ? 'true' : null,
          onclick: function () { select(item.id, true); }
        },
          el('span', { class: 'item-title', text: item.title })
        ),
        dev && el('span', { class: 'tools' },
          toolButton('Edit', 'Edit “' + item.title + '”', function () { openItemDialog(item.id); }),
          toolButton('↑', 'Move up', function () { moveItem(item.id, -1); }, i === 0),
          toolButton('↓', 'Move down', function () { moveItem(item.id, 1); }, i === items.length - 1)
        )
      ));
    });
    if (dev) sortable(list, false, function (ids) { reorderItems(folder, ids); });
    return list;
  }

  // Open a folder. push: add a history entry, so the browser's Back button returns to the cards.
  function showFolder(folderId, push) {
    if (!findFolder(folderId)) return;
    var wasOpen = !!openId;
    openId = folderId;
    ensureSelection();
    var state = Object.assign({}, history.state || {}, { prepFolder: folderId });
    delete state.prepSection;          // from when a folder's types opened one at a time
    delete state.prepSectionPushed;
    try {
      if (push && !wasOpen) history.pushState(state, '');
      else history.replaceState(state, '');
    } catch (e) { /* history unavailable: the folder still opens */ }
    renderOutline();
    renderViewer();
    if (!wasOpen) {
      window.scrollTo(0, 0);
      var back = $('#folder-bar .back-link');
      if (back) back.focus({ preventScroll: true });
    }
  }

  // Back to the cards: through the history when the folder was opened from them.
  function closeFolder() {
    var state = history.state;
    if (state && state.prepFolder) {
      if (state.prepSectionPushed) history.go(-2);   // an entry left by the old one-type-at-a-time view
      else history.back();
      return;
    }
    showGrid();
  }

  function showGrid() {
    var was = openId;
    openId = null;
    renderOutline();
    renderViewer();
    var card = was && document.querySelector('#folder-grid .folder-card[data-id="' + was + '"] .folder-open');
    if (card) card.focus({ preventScroll: true });
  }

  window.addEventListener('popstate', function (e) {
    var id = e.state && e.state.prepFolder;
    if (id && findFolder(id)) {
      openId = id;
      ensureSelection();
      renderOutline();
      renderViewer();
    } else if (openId) {
      showGrid();
    }
  });

  var viewerToken = 0;
  var objectUrl = null;

  function releaseObjectUrl() {
    if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
  }

  function renderViewer() {
    var box = $('#viewer');
    viewerToken++;
    releaseObjectUrl();
    box.replaceChildren();

    ensureSelection();
    var folder = openFolder();
    var items = shownItems();
    if (!folder || !items) return;     // the folder cards are showing
    var index = -1;
    for (var i = 0; i < items.length; i++) if (items[i].id === ui.selected) index = i;

    if (index === -1) {
      box.append(el('div', { class: 'viewer-empty' },
        el('p', { text: 'Nothing in this folder yet.' }),
        el('p', { class: 'quiet-note' }, isDev()
          ? 'Add a slide, a YouTube video, a recording, a web page, a Manim lecture or a problem with “Add to this folder”.'
          : INDIVIDUAL ? 'Sign in to add slides and videos.' : 'Only moderators can add to it for now.')
      ));
      return;
    }

    var item = items[index];
    var prev = neighbour(-1);
    var next = neighbour(1);
    var openLink = (item.type === 'link' || item.type === 'youtube' || (item.type === 'video' && item.url && !item.fileId))
      ? el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer', class: 'meta-link' }, 'Open in new tab ↗')
      : item.type === 'problem'
        ? el('a', { href: problemPage(item.problem), class: 'meta-link' }, 'Open on the Problemset page')
        : null;            // a Manim lecture plays here; the Lectures page isn't in the site's tabs

    // append() leaves out the parts that don't apply (false); the DOM's own box.append would show them as "false"
    append(box, [
      el('header', { class: 'viewer-head' },
        el('p', { class: 'viewer-meta' },
          el('span', { text: TYPES[item.type] }),
          el('span', { class: 'sep', 'aria-hidden': 'true', text: '/' }),
          el('span', { text: (index + 1) + ' of ' + items.length }),
          openLink
        ),
        item.type !== 'slide' && el('h2', { class: 'viewer-title', text: item.title })
      ),
      el('div', { class: 'stage stage-' + item.type }, media(item, viewerToken)),
      item.notes && el('div', { class: 'viewer-notes' }, paragraphs(item.notes)),
      el('footer', { class: 'viewer-nav' },
        el('button', {
          type: 'button', class: 'btn-quiet', disabled: !prev, onclick: function () { step(-1); },
          title: prev && prev.folder !== folder ? 'Last item of “' + prev.folder.name + '”' : null
        }, stepLabel(prev, -1)),
        el('button', {
          type: 'button', class: 'btn-quiet', disabled: !next, onclick: function () { step(1); },
          title: next && next.folder !== folder ? 'First item of “' + next.folder.name + '”' : null
        }, stepLabel(next, 1)),
        el('span', { class: 'spacer' }),
        isDev() && !folder.shared && el('button', { type: 'button', class: 'btn-quiet', onclick: function () { openItemDialog(item.id); } }, 'Edit'),
        el('button', { type: 'button', class: 'btn-quiet', onclick: toggleFullscreen, title: 'Full screen (F)' },
          isFullscreen() ? 'Exit full screen' : 'Full screen')
      ),
      item.type === 'manim' && practiceBox(item, folder)
    ]);
    fitSlides();
  }

  // What Previous (-1) and Next (1) say: where they go when it is another folder, or another type.
  function stepLabel(n, dir) {
    var cur = findItem(ui.selected);
    var other = n && n.folder !== openFolder() ? 'folder'
      : n && cur && byType() && n.item.type !== cur.item.type ? sectionOf(n.item.type).name : '';
    if (dir < 0) return other === 'folder' ? '← Previous folder' : other ? '← ' + other : '← Previous';
    return other === 'folder' ? 'Next folder →' : other ? other + ' →' : 'Next →';
  }

  // A Manim lecture's practice problems, under the player: js/lesson-problems.js fills the box.  A lesson can have
  // problems of its own besides the lecture's, saved with the lessons in this browser.
  function practiceBox(item, folder) {
    var box = el('section', { class: 'lesson-problems', 'aria-label': 'Practice problems' });
    var api = {
      item: item,
      dev: isDev() && !(folder && folder.shared),
      maxProblems: MAX_LESSON_PROBLEMS,
      // False, and undone, when the save fails. With storage blocked from the start the change holds for
      // this visit, as every other change on the tab does (the page has said nothing is kept).
      setProblems: function (ids) {
        var backup = item.problems;
        item.problems = ids.slice(0, MAX_LESSON_PROBLEMS);
        if (save() || !storageWorks) return true;
        item.problems = backup;
        return false;
      }
    };
    if (window.LessonProblems) window.LessonProblems.mount(box, api);
    else (window.LessonProblemsQueue = window.LessonProblemsQueue || []).push([box, api]);
    return box;
  }

  // Shrink a slide's text step by step until it fits its 16:9 frame.
  function fitSlides() {
    document.querySelectorAll('#viewer .slide').forEach(function (page) {
      var text = page.querySelector('.slide-text');
      var scale = 1;
      page.style.setProperty('--fit', '1');
      while (text.scrollHeight > text.clientHeight + 1 && scale > 0.5) {
        scale -= 0.05;
        page.style.setProperty('--fit', scale.toFixed(2));
      }
    });
  }

  var fitQueued = false;
  function queueFit() {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(function () { fitQueued = false; fitSlides(); });
  }

  function paragraphs(text) {
    return text.split(/\n{2,}/).map(function (block) {
      var p = el('p');
      block.split('\n').forEach(function (line, i) {
        if (i) p.append(el('br'));
        p.append(line);
      });
      return p;
    });
  }

  function media(item, token) {
    if (item.type === 'slide') return slide(item);

    if (item.type === 'youtube') {
      var yt = youtubeInfo(item.url);
      var src = 'https://www.youtube-nocookie.com/embed/' + yt.id + '?rel=0' + (yt.start ? '&start=' + yt.start : '');
      return el('iframe', {
        src: src,
        title: item.title,
        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
        allowfullscreen: true,
        referrerpolicy: 'strict-origin-when-cross-origin',
        loading: 'lazy'
      });
    }

    if (item.type === 'video') {
      var video = el('video', { controls: true, playsinline: true, preload: 'metadata' });
      if (item.fileId) {
        var holder = el('div', { class: 'stage-message' }, 'Loading recording…');
        files.get(item.fileId).then(function (blob) {
          if (token !== viewerToken) return;
          if (!blob) {
            holder.replaceChildren(missingRecording(item));
            return;
          }
          objectUrl = URL.createObjectURL(blob);
          video.src = objectUrl;
          holder.replaceWith(video);
        }).catch(function () {
          if (token === viewerToken) holder.replaceChildren(missingRecording(item));
        });
        return holder;
      }
      if (item.url) {
        video.src = item.url;
        return video;
      }
      return el('div', { class: 'stage-message' }, 'This recording has no video yet.');
    }

    if (item.type === 'manim') {
      // The Lectures page's own player, without the page around it. It keeps the arrow keys while it has focus.
      return el('iframe', {
        src: lecturePage(item.lecture, true),
        title: item.title,
        allow: 'fullscreen',
        allowfullscreen: true
      });
    }

    if (item.type === 'problem') {
      // The problem's own page without the page around it; it makes the frame as tall as the problem.
      return el('iframe', { src: problemPage(item.problem, true), title: item.title });
    }

    // web page
    if (item.embed) {
      return el('iframe', {
        src: pageEmbed(item.url).src,
        title: item.title,
        referrerpolicy: 'strict-origin-when-cross-origin',
        allowfullscreen: true,
        loading: 'lazy'
      });
    }
    return el('div', { class: 'stage-message link-card' },
      el('p', { class: 'link-host', text: hostOf(item.url) }),
      el('a', { class: 'btn', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open the page ↗')
    );
  }

  function missingRecording(item) {
    return el('div', {},
      el('p', { text: 'This recording isn’t stored in this browser.' }),
      el('p', { class: 'quiet-note' }, item.fileName
        ? '“' + item.fileName + '” was added on another device or browser. ' + (isDev() ? 'Edit the item to upload it again.' : '')
        : (isDev() ? 'Edit the item to upload it again.' : ''))
    );
  }

  /* Slide text: blank line = new paragraph, "- " bullets, "1. " numbered, **bold**, `code`. */
  function slide(item) {
    var page = el('div', { class: 'slide' + (item.image ? ' has-image' : '') });
    var text = el('div', { class: 'slide-text' }, el('h2', { class: 'slide-title', text: item.title }));
    var lines = (item.body || '').replace(/\r/g, '').split('\n');
    var block = null;
    var kind = null;

    function close() { block = null; kind = null; }
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) { close(); return; }
      var bullet = /^[-*•]\s+(.*)$/.exec(line);
      var numbered = /^\d+[.)]\s+(.*)$/.exec(line);
      if (bullet || numbered) {
        var want = bullet ? 'ul' : 'ol';
        if (kind !== want) { block = el(want); kind = want; text.append(block); }
        block.append(el('li', {}, inline((bullet || numbered)[1])));
        return;
      }
      if (kind !== 'p') { block = el('p'); kind = 'p'; text.append(block); }
      else block.append(el('br'));
      append(block, inline(line));
    });

    page.append(text);
    if (item.image) {
      page.append(el('figure', { class: 'slide-figure' },
        el('img', { src: item.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })));
    }
    return page;
  }

  function inline(text) {
    return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map(function (part) {
      if (part.length > 2 && part[0] === '`' && part[part.length - 1] === '`') return el('code', { text: part.slice(1, -1) });
      if (part.length > 4 && part.slice(0, 2) === '**' && part.slice(-2) === '**') return el('strong', { text: part.slice(2, -2) });
      return document.createTextNode(part);
    });
  }

  function select(itemId, fromOutline) {
    var at = findItem(itemId);
    if (!at) return;
    ui.selected = itemId;
    ui.last[at.folder.id] = itemId;
    saveUI();
    if (openId !== at.folder.id) {
      showFolder(at.folder.id, true);
      return;
    }
    renderOutline();
    renderViewer();
    // On narrow screens the viewer sits above the list: bring it into view.
    if (fromOutline && window.matchMedia('(max-width: 819px)').matches) {
      $('#viewer').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // Where Previous (-1) or Next (1) goes: the neighbouring item in the order shown, or past either end of the
  // folder, the nearest item of the next folder that has any.
  function neighbour(dir) {
    var f = openFolder();
    if (!f || !shownItems()) return null;
    var seq = sequence(f);
    var i = seq.findIndex(function (it) { return it.id === ui.selected; });
    if (i !== -1 && i + dir >= 0 && i + dir < seq.length) return { folder: f, item: seq[i + dir] };
    var folders = allFolders();
    var fi = folders.indexOf(f) + dir;
    while (fi >= 0 && fi < folders.length && !folders[fi].items.length) fi += dir;
    if (fi < 0 || fi >= folders.length) return null;
    var g = sequence(folders[fi]);
    return { folder: folders[fi], item: dir > 0 ? g[0] : g[g.length - 1] };
  }

  function step(dir) {
    var n = neighbour(dir);
    if (!n) return;
    if (n.folder.id !== openId) {
      ui.selected = n.item.id;
      ui.last[n.folder.id] = n.item.id;
      saveUI();
      showFolder(n.folder.id, false);
    } else {
      select(n.item.id, false);
    }
  }

  // ← or → on a card: earlier or later within its part (Curated or Public).
  function moveFolder(folderId, dir) {
    var folder = findFolder(folderId);
    if (!folder) return;
    var ids = groupFolders(groupOf(folder)).map(function (f) { return f.id; });
    var i = ids.indexOf(folderId);
    var j = i + dir;
    if (j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    reorderGroup(groupOf(folder), ids);
  }

  // One part's folders in a new order: ids, every folder of that part, from a drag or the ← → buttons.
  function reorderGroup(key, ids) {
    var mine = groupFolders(key);
    var next = ids.map(findFolder).filter(function (f) { return f && groupOf(f) === key; });
    if (next.length !== mine.length) return;
    var others = ws.folders.filter(function (f) { return groupOf(f) !== key; });
    var before = ws.folders;
    ws.folders = others.concat(next);   // save() puts the parts back in order
    if (!save() && storageWorks) ws.folders = before;   // not kept (save() has said so): back as saved
    renderOutline();
    renderViewer();
  }

  // Up and down within the item's type (by type), or the whole list. (To move an item to another folder, edit it.)
  function moveItem(itemId, dir) {
    var at = findItem(itemId);
    if (!at || at.folder.shared) return;
    var ids = (byType() ? sectionItems(at.folder, at.item.type) : at.folder.items).map(function (it) { return it.id; });
    var i = ids.indexOf(itemId);
    var j = i + dir;
    if (i === -1 || j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    reorderItems(at.folder, ids);
  }

  // Some or all of a folder's items in a new order (ids). They take the places the same items held, so
  // reordering one type's items leaves the other types where they were in the list.
  function reorderItems(folder, ids) {
    var byId = {};
    var places = [];
    folder.items.forEach(function (it, k) {
      if (ids.indexOf(it.id) !== -1) { byId[it.id] = it; places.push(k); }
    });
    if (places.length !== ids.length) return;
    var before = folder.items.slice();
    ids.forEach(function (id, k) { folder.items[places[k]] = byId[id]; });
    if (!save() && storageWorks) folder.items = before;   // not kept (save() has said so): back as saved
    renderOutline();
    renderViewer();
  }

  /* Dragging folders and items into a new order (Developer mode). A mouse drags at once; a finger first holds
     still for a moment, so a swipe still scrolls the page. Esc puts it back. The arrow buttons do the same. */
  // The click that comes with the release ending a drag opens nothing. A browser sends it right after the
  // pointerup, in the same task, so a timeout set at the release clears this after it.
  var swallowClick = false;
  document.addEventListener('click', function (e) {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  window.addEventListener('pointerup', function () {
    if (swallowClick) setTimeout(function () { swallowClick = false; }, 0);
  }, true);

  // list: the element whose [data-drag] children are dragged; grid: rows of cards (else one column);
  // onDrop(ids): their data-id values in the new order.
  function sortable(list, grid, onDrop) {
    list.addEventListener('pointerdown', function (e) {
      if (!isDev() || e.button !== 0 || !e.isPrimary) return;
      var row = e.target.closest('[data-drag]');
      if (!row || row.parentNode !== list || e.target.closest('.tools')) return;
      var pointer = e.pointerId;
      var touch = e.pointerType !== 'mouse';
      var x0 = e.clientX, y0 = e.clientY, x = x0, y = y0, dx = 0, dy = 0;
      var armed = !touch, dragging = false, ghost = null, frame = 0;
      var rows = function () {
        return Array.prototype.filter.call(list.children, function (c) { return c.hasAttribute('data-drag'); });
      };
      var idsNow = function () { return rows().map(function (r) { return r.getAttribute('data-id'); }); };
      var before = idsNow();
      var hold = touch ? setTimeout(function () { armed = true; row.classList.add('is-held'); }, 300) : 0;

      function begin() {
        dragging = true;
        var r = row.getBoundingClientRect();
        dx = x0 - r.left;
        dy = y0 - r.top;
        ghost = row.cloneNode(true);
        ghost.removeAttribute('data-drag');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.classList.remove('is-held');
        ghost.classList.add('drag-ghost');
        ghost.style.width = r.width + 'px';
        ghost.style.height = r.height + 'px';
        document.body.append(ghost);
        row.classList.add('is-dragging');
        document.documentElement.classList.add('is-sorting');
        frame = requestAnimationFrame(autoScroll);
      }
      // Put the dragged one before or after the one under the pointer.
      function follow() {
        ghost.style.transform = 'translate(' + (x - dx) + 'px, ' + (y - dy) + 'px)';
        var others = rows().filter(function (r) { return r !== row; });
        for (var i = 0; i < others.length; i++) {
          var r = others[i].getBoundingClientRect();
          if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
          var after = grid ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
          var ref = after ? others[i].nextSibling : others[i];
          if (ref !== row && row.nextSibling !== ref) list.insertBefore(row, ref);
          return;
        }
      }
      // Near the top or bottom edge, scroll: the list's own box when it scrolls, else the page.
      function autoScroll() {
        var box = list.closest('.lesson-outline');
        var scrolls = box && box.scrollHeight > box.clientHeight + 1 && getComputedStyle(box).overflowY !== 'visible';
        var top = scrolls ? box.getBoundingClientRect().top : 0;
        var bottom = scrolls ? box.getBoundingClientRect().bottom : window.innerHeight;
        var edge = 44, speed = 0;
        if (y < top + edge) speed = -Math.ceil((top + edge - y) / 4);
        else if (y > bottom - edge) speed = Math.ceil((y - bottom + edge) / 4);
        if (speed) {
          if (scrolls) box.scrollTop += speed; else window.scrollBy(0, speed);
          follow();
        }
        frame = requestAnimationFrame(autoScroll);
      }
      function move(ev) {
        if (ev.pointerId !== pointer) return;
        x = ev.clientX;
        y = ev.clientY;
        if (!dragging) {
          var far = Math.abs(x - x0) > 6 || Math.abs(y - y0) > 6;
          if (!armed) { if (far) finish(false); return; }    // a swipe before the hold: the page scrolls
          if (!far && !touch) return;
          begin();
        }
        ev.preventDefault();
        follow();
      }
      function stopScroll(ev) { if (armed) ev.preventDefault(); }
      function stopMenu(ev) { if (touch) ev.preventDefault(); }
      function key(ev) {
        if (ev.key !== 'Escape') return;
        ev.preventDefault();
        ev.stopPropagation();
        finish(true);
      }
      function up(ev) {
        if (ev.pointerId !== pointer) return;
        finish(ev.type === 'pointercancel');
        if (swallowClick) setTimeout(function () { swallowClick = false; }, 0);
      }
      function finish(cancel) {
        clearTimeout(hold);
        cancelAnimationFrame(frame);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        window.removeEventListener('touchmove', stopScroll);
        window.removeEventListener('contextmenu', stopMenu);
        window.removeEventListener('keydown', key, true);
        row.classList.remove('is-held', 'is-dragging');
        document.documentElement.classList.remove('is-sorting');
        if (ghost) ghost.remove();
        if (!dragging) return;
        swallowClick = true;                 // cleared after the release (above), whether a click comes or not
        var after = idsNow();
        if (after.join() === before.join()) return;
        onDrop(cancel ? before : after);      // cancelled: drawn again in the old order
      }
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      window.addEventListener('touchmove', stopScroll, { passive: false });
      window.addEventListener('contextmenu', stopMenu);
      window.addEventListener('keydown', key, true);
    });
  }

  // By type or one list: the same items, grouped under their types or in the teacher's order.
  function setLayout(layout) {
    if (ui.layout === layout) return;
    ui.layout = layout;
    saveUI();
    ensureSelection();
    renderOutline();
    renderViewer();
  }

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function toggleFullscreen() {
    var v = $('#viewer');
    if (isFullscreen()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else if (v.requestFullscreen) {
      v.requestFullscreen().catch(function () { toast('Full screen isn’t available here.'); });
    } else if (v.webkitRequestFullscreen) {
      v.webkitRequestFullscreen();
    } else {
      toast('Full screen isn’t available here.');
    }
  }

  /* ---------------------------------------------------------------- dialogs */

  function showError(form, message) {
    var box = $('.form-error', form);
    box.textContent = message;
    box.hidden = !message;
  }

  function openDialog(dialog) {
    showError(dialog, '');
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    var first = dialog.querySelector('[autofocus]') || dialog.querySelector('input:not([type=radio]):not([type=hidden]), textarea');
    if (first) setTimeout(function () { first.focus(); }, 0);
  }

  function closeDialog(dialog) {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  /* --- item (slide / video / page) */

  var itemDialog = $('#item-dialog');
  var itemForm = $('#item-form');
  var editingItemId = null;
  var embedTouched = false;

  function field(form, name) { return form.elements.namedItem(name); }

  function syncItemType() {
    var type = field(itemForm, 'type').value;
    itemForm.querySelectorAll('[data-for]').forEach(function (part) {
      part.hidden = part.getAttribute('data-for') !== type;
    });
  }

  function fillFolderSelect(select, chosenId) {
    select.replaceChildren();
    ws.folders.forEach(function (f) {
      select.append(el('option', { value: f.id, selected: f.id === chosenId }, f.name));
    });
    if (!SHARED_SPACE) select.append(el('option', { value: '__new' }, 'New folder…'));
    syncNewFolder();
  }

  function syncNewFolder() {
    var wantsNew = field(itemForm, 'folder').value === '__new';
    $('#new-folder-row').hidden = !wantsNew;
  }

  // type: the type to start with for a new item (from a type's +), else the open type's, else Slide.
  function openItemDialog(itemId, folderId, presetType) {
    var at = itemId ? findItem(itemId) : null;
    if (at && at.folder.shared) return;                 // shared folders are changed through a suggestion
    if (!at && SHARED_SPACE && !ws.folders.length) {    // Lessons and Teaching make no new folders here
      toast('There is no folder here to add to. Publish a lesson from one of your folders instead.');
      return;
    }
    if (folderId && findFolder(folderId) && findFolder(folderId).shared) folderId = null;
    var item = at ? at.item : null;
    editingItemId = item ? item.id : null;
    itemForm.reset();
    embedTouched = !!item;

    $('#item-dialog-title').textContent = item ? 'Edit item' : 'Add a slide or video';
    $('#item-delete').hidden = !item;

    var type = item ? item.type
      : TYPES.hasOwnProperty(presetType) ? presetType
        : 'slide';
    itemForm.querySelectorAll('input[name=type]').forEach(function (r) { r.checked = r.value === type; });

    var current = findItem(ui.selected);
    var chosenFolder = at ? at.folder.id
      : folderId || (current && !current.folder.shared ? current.folder.id : (ws.folders[0] ? ws.folders[0].id : '__new'));
    fillFolderSelect(field(itemForm, 'folder'), chosenFolder);
    if (!ws.folders.length) { field(itemForm, 'folder').value = '__new'; syncNewFolder(); }

    field(itemForm, 'title').value = item ? item.title : '';
    field(itemForm, 'notes').value = item ? item.notes : '';
    field(itemForm, 'body').value = item && item.type === 'slide' ? item.body : '';
    field(itemForm, 'image').value = item && item.type === 'slide' ? item.image : '';
    field(itemForm, 'youtube').value = item && item.type === 'youtube' ? item.url : '';
    field(itemForm, 'videoUrl').value = item && item.type === 'video' ? item.url : '';
    field(itemForm, 'link').value = item && item.type === 'link' ? item.url : '';
    field(itemForm, 'embed').checked = item && item.type === 'link' ? item.embed : false;
    fillLectureSelect(item && item.type === 'manim' ? item.lecture : '');
    fillProblemSelect(item && item.type === 'problem' ? item.problem : '');

    var current = $('#current-file');
    if (item && item.type === 'video' && item.fileId) {
      current.textContent = 'Current file: ' + (item.fileName || 'recording') + (item.fileSize ? ' (' + formatBytes(item.fileSize) + ')' : '') + '. Choose another to replace it.';
      current.hidden = false;
    } else {
      current.hidden = true;
    }

    syncItemType();
    openDialog(itemDialog);
  }

  /* The lectures on the Lectures page, for the Manim type. */
  var lectureList = null;           // null: not loaded yet
  var lectureRequest = null;
  var lectureAutoTitle = '';

  function loadLectures(fresh) {
    if (fresh) lectureRequest = null;
    if (!lectureRequest) {
      lectureRequest = fetch('lectures/rendered/index.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then(function (list) {
          lectureList = (Array.isArray(list) ? list : []).filter(function (l) {
            return l && typeof l.slug === 'string' && LECTURE_SLUG.test(l.slug);
          });
          return lectureList;
        }, function (err) {
          lectureRequest = null;    // try again next time the dialog opens
          throw err;
        });
    }
    return lectureRequest;
  }

  var lectureFill = 0;

  function fillLectureSelect(chosen) {
    var select = field(itemForm, 'lecture');
    var hint = $('#lecture-hint');
    var token = ++lectureFill;
    lectureAutoTitle = '';

    function fill(list, state) {
      select.replaceChildren();
      var known = list.some(function (l) { return l.slug === chosen; });
      if (!chosen) {
        var first = state === 'loading' ? 'Loading…' : list.length ? 'Choose a lecture…' : 'No lectures yet';
        select.append(el('option', { value: '' }, first));
      }
      list.forEach(function (l) {
        select.append(el('option', { value: l.slug, selected: l.slug === chosen }, str(l.title, 140) || l.slug));
      });
      if (chosen && !known) {
        select.append(el('option', { value: chosen, selected: true },
          state === 'ready' ? chosen + ' (not on the Lectures page)' : chosen));
      }
      select.disabled = !chosen && !list.length;
      hint.textContent = {
        loading: 'Loading the lectures…',
        failed: 'The list of lectures couldn’t be loaded. It comes from this website’s Lectures page.',
        ready: list.length
          ? 'Lectures that are on the Lectures page. New ones are uploaded on its Teacher page.'
          : 'No lectures are on the Lectures page yet. Upload one on its Teacher page, then come back.'
      }[state];
    }

    // Show the list from last time at once, and fetch it again in case a lecture was added since.
    if (lectureList) fill(lectureList, 'ready'); else fill([], 'loading');
    loadLectures(true).then(function (list) {
      if (token !== lectureFill) return;
      chosen = select.value || chosen;      // keep what was picked meanwhile
      fill(list, 'ready');
    }, function () {
      if (token === lectureFill && !lectureList) fill([], 'failed');
    });
  }

  // Fill in the title from the lecture while the title is empty or still the one filled in before.
  field(itemForm, 'lecture').addEventListener('change', function () {
    var title = field(itemForm, 'title');
    var picked = (lectureList || []).find(function (l) { return l.slug === this.value; }, this);
    if (!picked) return;
    if (!title.value.trim() || title.value === lectureAutoTitle) {
      lectureAutoTitle = str(picked.title, 140) || picked.slug;
      title.value = lectureAutoTitle;
    }
  });

  /* The problems of the bank on the Problemset page, for the Problem type. */
  var problemList = null;           // null: not loaded yet
  var problemRequest = null;
  var problemAutoTitle = '';
  var problemFill = 0;

  function loadProblems() {
    if (!problemRequest) {
      problemRequest = fetch('problems/bank.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then(function (bank) {
          problemList = (bank && Array.isArray(bank.problems) ? bank.problems : []).filter(function (p) {
            return p && typeof p.id === 'string' && PROBLEM_ID.test(p.id) && typeof p.title === 'string';
          }).sort(function (a, b) {
            return (a.number || Infinity) - (b.number || Infinity) || a.title.localeCompare(b.title);
          });
          return problemList;
        }, function (err) {
          problemRequest = null;    // try again next time the dialog opens
          throw err;
        });
    }
    return problemRequest;
  }

  function problemName(p) { return (p.number ? p.number + '. ' : '') + str(p.title, 140); }

  function fillProblemSelect(chosen) {
    var select = field(itemForm, 'problem');
    var hint = $('#problem-hint');
    var token = ++problemFill;
    problemAutoTitle = '';

    function fill(list, state) {
      select.replaceChildren();
      var known = list.some(function (p) { return p.id === chosen; });
      if (!chosen) {
        select.append(el('option', { value: '' }, state === 'loading' ? 'Loading…' : list.length ? 'Choose a problem…' : 'No problems yet'));
      }
      var groups = {};
      list.forEach(function (p) {
        var round = p.round === 2 || p.round === 3 ? p.round : 1;
        if (!groups[round]) groups[round] = el('optgroup', { label: 'Round ' + round });
        groups[round].append(el('option', { value: p.id, selected: p.id === chosen }, problemName(p)));
      });
      [1, 2, 3].forEach(function (r) { if (groups[r]) select.append(groups[r]); });
      if (chosen && !known) {
        select.append(el('option', { value: chosen, selected: true },
          state === 'ready' ? chosen + ' (not on the Problemset page)' : chosen));
      }
      select.disabled = !chosen && !list.length;
      hint.textContent = {
        loading: 'Loading the problems…',
        failed: 'The list of problems couldn’t be loaded. It comes from this website’s Problemset page.',
        ready: 'Students answer it here, with its hints and answer. It counts on the Problemset page too.'
      }[state];
    }

    if (problemList) fill(problemList, 'ready'); else fill([], 'loading');
    loadProblems().then(function (list) {
      if (token !== problemFill) return;
      chosen = select.value || chosen;      // keep what was picked meanwhile
      fill(list, 'ready');
    }, function () {
      if (token === problemFill && !problemList) fill([], 'failed');
    });
  }

  // Fill in the title from the problem while the title is empty or still the one filled in before.
  field(itemForm, 'problem').addEventListener('change', function () {
    var title = field(itemForm, 'title');
    var picked = (problemList || []).find(function (p) { return p.id === this.value; }, this);
    if (!picked) return;
    if (!title.value.trim() || title.value === problemAutoTitle) {
      problemAutoTitle = str(picked.title, 140);
      title.value = problemAutoTitle;
    }
  });

  itemForm.addEventListener('change', function (e) {
    if (e.target.name === 'type') syncItemType();
    if (e.target.name === 'folder') syncNewFolder();
    if (e.target.name === 'embed') embedTouched = true;
  });

  // Turn "show inside the page" on automatically for links we know can be embedded.
  field(itemForm, 'link').addEventListener('input', function () {
    if (embedTouched) return;
    var href = safeUrl(this.value);
    field(itemForm, 'embed').checked = !!(href && pageEmbed(href).known);
  });

  // A file that isn't a video is refused when it is chosen (Save says it too); a video fills in the title from
  // its name if that is still empty.
  function notVideo(file) { return !!(file.type && file.type.indexOf('video/') !== 0); }
  field(itemForm, 'videoFile').addEventListener('change', function () {
    var file = this.files && this.files[0];
    if (!file) return;
    if (notVideo(file)) { this.value = ''; showError(itemForm, 'Choose a video file, such as an .mp4.'); return; }
    showError(itemForm, '');
    var title = field(itemForm, 'title');
    if (!title.value.trim()) title.value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  });

  itemForm.addEventListener('submit', function (e) {
    e.preventDefault();
    saveItem().catch(function (err) {
      showError(itemForm, err && err.message ? err.message : 'Something went wrong while saving.');
      setBusy(itemForm, false);
    });
  });

  function setBusy(form, busy) {
    form.querySelectorAll('button').forEach(function (b) { b.disabled = busy; });
  }

  function saveItem() {
    var type = field(itemForm, 'type').value;
    var title = field(itemForm, 'title').value.trim();
    var notes = field(itemForm, 'notes').value.trim();
    var folderValue = field(itemForm, 'folder').value;
    var newFolderName = field(itemForm, 'newFolder').value.trim();
    var old = editingItemId ? findItem(editingItemId) : null;
    var oldItem = old ? old.item : null;

    if (!title) { showError(itemForm, 'Give it a title.'); field(itemForm, 'title').focus(); return Promise.resolve(); }
    if (folderValue === '__new' && !newFolderName) { showError(itemForm, 'Name the new folder.'); field(itemForm, 'newFolder').focus(); return Promise.resolve(); }

    var item = { id: oldItem ? oldItem.id : uid(), type: type, title: title.slice(0, 140), notes: notes.slice(0, 4000) };
    var upload = null;
    var oldFileToRemove = null;

    if (type === 'slide') {
      item.body = field(itemForm, 'body').value.slice(0, 8000);
      var imageRaw = field(itemForm, 'image').value.trim();
      item.image = imageRaw ? safeUrl(imageRaw) : '';
      if (imageRaw && !item.image) { showError(itemForm, 'The image link doesn’t look like a web address.'); return Promise.resolve(); }
    } else if (type === 'youtube') {
      var yt = field(itemForm, 'youtube').value.trim();
      if (!youtubeInfo(yt)) { showError(itemForm, 'That doesn’t look like a YouTube video link.'); field(itemForm, 'youtube').focus(); return Promise.resolve(); }
      item.url = safeUrl(yt);
    } else if (type === 'video') {
      var file = field(itemForm, 'videoFile').files[0] || null;
      var videoUrlRaw = field(itemForm, 'videoUrl').value.trim();
      var keepFile = oldItem && oldItem.type === 'video' && oldItem.fileId && !file && !videoUrlRaw;
      item.url = '';
      item.fileId = '';
      item.fileName = '';
      item.fileSize = 0;
      if (file) {
        if (notVideo(file)) { showError(itemForm, 'Choose a video file, such as an .mp4.'); return Promise.resolve(); }
        item.fileId = uid();
        item.fileName = file.name.slice(0, 200);
        item.fileSize = file.size;
        upload = file;
      } else if (videoUrlRaw) {
        item.url = safeUrl(videoUrlRaw);
        if (!item.url) { showError(itemForm, 'The video link doesn’t look like a web address.'); return Promise.resolve(); }
      } else if (keepFile) {
        item.fileId = oldItem.fileId;
        item.fileName = oldItem.fileName;
        item.fileSize = oldItem.fileSize;
      } else {
        showError(itemForm, 'Choose a video file, or paste a link to one.');
        return Promise.resolve();
      }
    } else if (type === 'link') {
      item.url = safeUrl(field(itemForm, 'link').value);
      if (!item.url) { showError(itemForm, 'That doesn’t look like a web address.'); field(itemForm, 'link').focus(); return Promise.resolve(); }
      item.embed = field(itemForm, 'embed').checked;
    } else if (type === 'manim') {
      item.lecture = field(itemForm, 'lecture').value;
      if (!LECTURE_SLUG.test(item.lecture)) { showError(itemForm, 'Choose a lecture.'); field(itemForm, 'lecture').focus(); return Promise.resolve(); }
      // the practice problems added to it stay while it shows the same lecture
      item.problems = oldItem && oldItem.type === 'manim' && oldItem.lecture === item.lecture && oldItem.problems ? oldItem.problems.slice() : [];
    } else if (type === 'problem') {
      item.problem = field(itemForm, 'problem').value;
      if (!PROBLEM_ID.test(item.problem)) { showError(itemForm, 'Choose a problem.'); field(itemForm, 'problem').focus(); return Promise.resolve(); }
    }

    if (oldItem && oldItem.fileId && oldItem.fileId !== item.fileId) oldFileToRemove = oldItem.fileId;

    setBusy(itemForm, true);
    var stored = Promise.resolve();
    if (upload) {
      showError(itemForm, '');
      $('#item-saving').hidden = false;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
      stored = files.put(item.fileId, upload).catch(function (err) {
        var full = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
        throw new Error(full
          ? 'There isn’t enough browser storage for this file. Try a smaller file, or link to it instead.'
          : 'The recording couldn’t be stored in this browser.');
      });
    }

    return stored.then(function () {
      $('#item-saving').hidden = true;
      var backup = JSON.stringify(ws);
      var folder;
      if (folderValue === '__new') {
        folder = { id: uid(), name: newFolderName.slice(0, 80), group: 'curated', items: [] };
        ws.folders.push(folder);
      } else {
        folder = findFolder(folderValue) || ws.folders[0];
      }

      var now = editingItemId ? findItem(editingItemId) : null;
      if (now && now.folder === folder) {
        folder.items[now.ii] = item;
      } else {
        if (now) now.folder.items.splice(now.ii, 1);
        folder.items.push(item);
      }
      ui.selected = item.id;
      ui.last[folder.id] = item.id;

      // With storage blocked from the start the change holds for this visit, as every other change on the tab
      // does (the page has said nothing is kept); but not a new upload, which would stay stored with no item.
      if (!save() && (storageWorks || upload)) {
        ws = JSON.parse(backup);   // undo, so a retry doesn't create duplicates
        if (upload) removeFile(item.fileId);
        throw new Error('Could not save your changes in this browser.');
      }
      if (oldFileToRemove) removeFile(oldFileToRemove);
      saveUI();
      setBusy(itemForm, false);
      closeDialog(itemDialog);
      if (openId !== folder.id) showFolder(folder.id, true);
      else { renderOutline(); renderViewer(); }
      toast(SITE && item.type === 'video' && item.fileId
        ? 'Saved, but the video file stays in this browser: others can’t play it. For everyone, use a link such as YouTube.'
        : oldItem ? 'Saved.' : 'Added to “' + folder.name + '”.');
    }, function (err) {
      $('#item-saving').hidden = true;
      throw err;
    });
  }

  $('#item-delete').addEventListener('click', function () {
    var at = editingItemId ? findItem(editingItemId) : null;
    if (!at) return;
    if (!window.confirm('Delete “' + at.item.title + '”? This can’t be undone.')) return;
    var before = snapshot();
    var shown = at.folder.id === openId && shownItems() || at.folder.items;
    var k = shown.indexOf(at.item);
    var after = k === -1 ? null : shown[k + 1] || shown[k - 1] || null;
    at.folder.items.splice(at.ii, 1);
    if (ui.selected === at.item.id) ui.selected = after ? after.id : null;
    if (ui.last[at.folder.id] === at.item.id) delete ui.last[at.folder.id];
    var kept = saveOrUndo(before);
    if (!kept) return;
    if (kept === 'saved' && at.item.fileId) removeFile(at.item.fileId);
    saveUI();
    closeDialog(itemDialog);
    renderOutline();
    renderViewer();
    toast('Deleted.');
  });

  /* --- folder */

  var folderDialog = $('#folder-dialog');
  var folderForm = $('#folder-form');
  var editingFolderId = null;

  var folderImageRemoved = false;   // "Remove image" was pressed in the open dialog
  var folderPreviewUrl = null;

  // The folder's picture is cut to the shape of its card's picture band (about 2.5 : 1 on most screens; phones trim
  // a little from the sides). The dialog shows that band: the picture is dragged to choose what shows, and zoomed
  // to show less of it. Only that part is kept.
  var PIC_ASPECT = 2.5;
  var PIC_WIDTH = 720;              // pixels across, at most: sharp on a card twice over
  var cropFrame = $('#folder-crop'), cropView = $('#folder-crop img'), cropZoom = $('#folder-crop-zoom');
  var cropWhole = $('#folder-crop-whole'), cropPicture = $('#folder-crop-whole .folder-crop-picture');
  var cropWholeView = $('#folder-crop-whole img'), cropBox = $('#folder-crop-box');
  // img: the picture, loaded; w, h: its size; cx, cy: the middle of what shows, in its pixels; zoom: 1 is all of
  // it that fits; moved: dragged or zoomed since it was shown; ready: resolves once it is loaded.
  var crop = { img: null };
  // 'whole': all of the picture, the part for the card in a box; 'band': only that part, as the card shows it
  var cropMode = 'band';
  var CROP_HINTS = {
    whole: 'Drag the box over the part to show on the card. Drag a corner to make it bigger or smaller.',
    band: 'This is what the card shows. Drag to move the picture, and zoom in or out.'
  };

  // The widest part that can show (zoom 1), in the picture's pixels.
  function cropWidest(c) { return c.w / c.h > PIC_ASPECT ? c.h * PIC_ASPECT : c.w; }
  // What shows of the picture, in its own pixels, with the middle kept where the band stays covered.
  function cropRegion(c) {
    var rw = cropWidest(c) / c.zoom, rh = rw / PIC_ASPECT;
    c.cx = Math.min(Math.max(c.cx, rw / 2), c.w - rw / 2);
    c.cy = Math.min(Math.max(c.cy, rh / 2), c.h - rh / 2);
    return { x: c.cx - rw / 2, y: c.cy - rh / 2, w: rw, h: rh };
  }
  // How many screen pixels a pixel of the picture is, in the whole view (0 while it isn't showing).
  function wholeScale(c) {
    var W = cropWhole.clientWidth;
    if (!c.img || !W) return 0;
    var maxH = Math.max(160, Math.min(300, Math.round(window.innerHeight * 0.4)));
    return Math.min(W / c.w, maxH / c.h);
  }
  function drawCrop() {
    var c = crop;
    if (!c.img) return;
    var r = cropRegion(c);
    var W = cropFrame.clientWidth;
    if (W) {
      var scale = W / r.w;
      cropView.style.width = c.w * scale + 'px';
      cropView.style.height = c.h * scale + 'px';
      cropView.style.transform = 'translate(' + (-r.x * scale) + 'px, ' + (-r.y * scale) + 'px)';
    }
    var s = wholeScale(c);
    if (s) {
      cropPicture.style.width = c.w * s + 'px';
      cropPicture.style.height = c.h * s + 'px';
      cropBox.style.width = r.w * s + 'px';
      cropBox.style.height = r.h * s + 'px';
      cropBox.style.transform = 'translate(' + r.x * s + 'px, ' + r.y * s + 'px)';
    }
  }
  if (window.ResizeObserver) {
    var cropResized = new ResizeObserver(drawCrop);
    cropResized.observe(cropFrame);
    cropResized.observe(cropWhole);
  }
  window.addEventListener('resize', drawCrop);

  function setCropMode(mode) {
    cropMode = mode;
    cropWhole.hidden = mode !== 'whole';
    cropFrame.hidden = mode !== 'band';
    $('#folder-crop-zoom-label').hidden = mode !== 'band';
    $('#folder-crop-switch').textContent = mode === 'whole' ? 'Use this part' : 'Whole picture';
    $('#folder-crop-switch').classList.toggle('bordered', mode === 'whole');
    $('#folder-crop-hint').textContent = CROP_HINTS[mode];
    drawCrop();
  }
  $('#folder-crop-switch').addEventListener('click', function () {
    setCropMode(cropMode === 'whole' ? 'band' : 'whole');
  });

  // The image shown in the dialog: one just chosen (src, with chosen true), or none. A picture just chosen
  // shows whole first, to choose the part.
  function showFolderImage(src, chosen, part) {
    if (folderPreviewUrl && src !== folderPreviewUrl) { URL.revokeObjectURL(folderPreviewUrl); folderPreviewUrl = null; }
    $('#folder-image-current').hidden = !src;
    cropZoom.value = '1';
    // src: the picture's address (a data: address for a folder's own, kept as its whole picture if it is cut again)
    // turned: rotated or flipped since (its whole picture is then made again at Save); view: the address that
    // shows it turned
    if (crop.view) URL.revokeObjectURL(crop.view);
    var c = crop = { img: null, src: src || '', chosen: !!chosen, w: 0, h: 0, cx: 0, cy: 0, zoom: 1, moved: false,
      turned: false, view: null, turns: 0, ready: null };
    cropView.removeAttribute('style');
    cropPicture.removeAttribute('style');
    cropBox.removeAttribute('style');
    if (!src) { cropView.removeAttribute('src'); cropWholeView.removeAttribute('src'); return; }
    setCropMode(chosen ? 'whole' : 'band');
    c.ready = new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        if (!img.naturalWidth || !img.naturalHeight) { reject(new Error('That image couldn’t be read. Try a PNG or JPEG.')); return; }
        c.img = img; c.w = img.naturalWidth; c.h = img.naturalHeight; c.cx = c.w / 2; c.cy = c.h / 2;
        if (part) {                     // the part chosen before
          c.cx = part.cx * c.w;
          c.cy = part.cy * c.h;
          c.zoom = part.zoom;
          cropRegion(c);
          if (crop === c) cropZoom.value = String(c.zoom);
        }
        if (crop === c) { cropView.src = src; cropWholeView.src = src; drawCrop(); }
        resolve(c);
      };
      img.onerror = function () { reject(new Error('That image couldn’t be read. Try a PNG or JPEG.')); };
      img.src = src;
    });
    c.ready.catch(function () { /* said when it is chosen, or at Save */ });
  }
  // A folder's own picture: the whole picture it was cut from, with the part chosen in its box, else (a picture
  // kept before the whole one was) the card's picture as the card shows it.
  function showOwnImage(folder) {
    var whole = folder && folder.image ? (folder.imageSource ? { source: folder.imageSource, crop: folder.imageCrop } : keptWhole(folder)) : null;
    if (whole) showFolderImage(whole.source, false, whole.crop);
    else showFolderImage(folder && folder.image);
    if (whole) setCropMode('whole');
  }

  // drag (mouse, pen or finger), the wheel or the slider to zoom, and from the keyboard: arrows move, + and − zoom
  function zoomCrop(z) {
    crop.zoom = Math.min(4, Math.max(1, z));
    crop.moved = true;
    cropZoom.value = String(crop.zoom);
    drawCrop();
  }
  // Moves what shows by dx, dy picture pixels.
  function moveCrop(dx, dy) {
    if (!crop.img) return;
    crop.cx += dx;
    crop.cy += dy;
    crop.moved = true;
    drawCrop();
  }
  function nudgeCrop(dx, dy) {           // the picture, by screen pixels in the band
    if (!crop.img || !cropFrame.clientWidth) return;
    var per = cropRegion(crop).w / cropFrame.clientWidth;
    moveCrop(-dx * per, -dy * per);
  }
  function cropKeys(e, move) {
    if (!crop.img) return;
    var step = e.shiftKey ? 40 : 10;
    var moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) move(moves[e.key][0], moves[e.key][1]);
    else if (e.key === '+' || e.key === '=') zoomCrop(crop.zoom + 0.1);
    else if (e.key === '-' || e.key === '_') zoomCrop(crop.zoom - 0.1);
    else return;
    e.preventDefault();
  }
  var cropDrag = null;
  function startCropDrag(target, e, how) {
    // focused, as a click would, but without the dialog scrolling under the pointer
    var focused = how === 'band' ? cropFrame : cropBox;
    focused.classList.add('by-pointer');            // no focus ring for a drag: it is for the keyboard
    focused.focus({ preventScroll: true });
    cropDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, how: how, target: target };
    target.setPointerCapture(e.pointerId);
    target.classList.add('is-dragging');
    e.preventDefault();
  }
  function endCropDrag(e) {
    if (!cropDrag || e.pointerId !== cropDrag.id) return;
    cropDrag.target.classList.remove('is-dragging');
    cropDrag = null;
  }

  // the band: the picture moves under it
  cropFrame.addEventListener('pointerdown', function (e) {
    if (!crop.img || e.button > 0) return;
    startCropDrag(cropFrame, e, 'band');
  });
  cropFrame.addEventListener('pointermove', function (e) {
    if (!cropDrag || e.pointerId !== cropDrag.id) return;
    nudgeCrop(e.clientX - cropDrag.x, e.clientY - cropDrag.y);
    cropDrag.x = e.clientX;
    cropDrag.y = e.clientY;
  });
  [cropFrame, cropPicture].forEach(function (el) {
    el.addEventListener('mousedown', function (e) { e.preventDefault(); });   // its focus is given in startCropDrag
  });
  [cropFrame, cropBox].forEach(function (el) {
    el.addEventListener('blur', function () { el.classList.remove('by-pointer'); });
    el.addEventListener('keydown', function () { el.classList.remove('by-pointer'); });
  });
  cropFrame.addEventListener('pointerup', endCropDrag);
  cropFrame.addEventListener('pointercancel', endCropDrag);
  cropFrame.addEventListener('wheel', function (e) {
    if (!crop.img) return;
    e.preventDefault();
    zoomCrop(crop.zoom * Math.exp(-e.deltaY * 0.002));
  }, { passive: false });
  cropFrame.addEventListener('keydown', function (e) { cropKeys(e, function (x, y) { nudgeCrop(x, y); }); });
  cropZoom.addEventListener('input', function () { if (crop.img) zoomCrop(Number(cropZoom.value)); });

  // the whole picture: the box moves over it, a corner makes it bigger or smaller (the opposite corner stays),
  // and a press outside it brings it there
  function wholePoint(e) {             // the pointer, in the picture's pixels
    var r = cropPicture.getBoundingClientRect(), s = wholeScale(crop);
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  }
  cropPicture.addEventListener('pointerdown', function (e) {
    if (!crop.img || e.button > 0 || !wholeScale(crop)) return;
    var corner = e.target.getAttribute && e.target.getAttribute('data-corner');
    if (corner) {
      var r = cropRegion(crop);
      startCropDrag(cropPicture, e, 'corner');
      cropDrag.sx = /e/.test(corner) ? 1 : -1;
      cropDrag.sy = /s/.test(corner) ? 1 : -1;
      cropDrag.ax = cropDrag.sx > 0 ? r.x : r.x + r.w;      // the corner that stays
      cropDrag.ay = cropDrag.sy > 0 ? r.y : r.y + r.h;
      return;
    }
    if (!cropBox.contains(e.target)) {
      var p = wholePoint(e);
      moveCrop(p.x - crop.cx, p.y - crop.cy);
    }
    startCropDrag(cropPicture, e, 'box');
  });
  cropPicture.addEventListener('pointermove', function (e) {
    if (!cropDrag || e.pointerId !== cropDrag.id) return;
    var d = cropDrag;
    if (d.how === 'box') {
      var s = wholeScale(crop);
      moveCrop((e.clientX - d.x) / s, (e.clientY - d.y) / s);
      d.x = e.clientX;
      d.y = e.clientY;
      return;
    }
    var c = crop, p = wholePoint(e), widest = cropWidest(c);
    var w = Math.max(d.sx * (p.x - d.ax), d.sy * (p.y - d.ay) * PIC_ASPECT);
    var room = Math.min(d.sx > 0 ? c.w - d.ax : d.ax, (d.sy > 0 ? c.h - d.ay : d.ay) * PIC_ASPECT);
    w = Math.max(widest / 4, Math.min(w, widest, room));
    c.zoom = widest / w;
    c.cx = d.ax + d.sx * w / 2;
    c.cy = d.ay + d.sy * w / PIC_ASPECT / 2;
    c.moved = true;
    cropZoom.value = String(c.zoom);
    drawCrop();
  });
  cropPicture.addEventListener('pointerup', endCropDrag);
  cropPicture.addEventListener('pointercancel', endCropDrag);
  cropBox.addEventListener('keydown', function (e) {
    cropKeys(e, function (x, y) { var s = wholeScale(crop); if (s) moveCrop(x / s, y / s); });
  });

  // The part that shows, as a picture to keep: at most PIC_WIDTH pixels across (never larger than it was), as
  // WebP where the browser can write it (else PNG, or JPEG when PNG is too large). Resolves to a data: address.
  function cutImage(c) {
    var r = cropRegion(c);
    var w = Math.max(1, Math.round(Math.min(PIC_WIDTH, r.w)));
    var h = Math.max(1, Math.round(w / PIC_ASPECT));
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(c.img, r.x, r.y, r.w, r.h, 0, 0, w, h);
    var out = canvas.toDataURL('image/webp', 0.85);
    if (out.indexOf('data:image/webp') !== 0) {
      out = canvas.toDataURL('image/png');
      if (out.length > MAX_FOLDER_IMAGE) out = canvas.toDataURL('image/jpeg', 0.85);
    }
    if (out.length > MAX_FOLDER_IMAGE || !FOLDER_IMAGE.test(out)) throw new Error('That image is too detailed to keep. Try a simpler or smaller one.');
    return out;
  }

  // The whole picture, to keep beside the part: made smaller (SOURCE_SIZES), as WebP (else JPEG). '' when even
  // the smallest is too large to keep, and then only the part is.
  function wholeImage(c) {
    for (var i = 0; i < SOURCE_SIZES.length; i++) {
      var k = Math.min(1, SOURCE_SIZES[i] / Math.max(c.w, c.h));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(c.w * k));
      canvas.height = Math.max(1, Math.round(c.h * k));
      canvas.getContext('2d').drawImage(c.img, 0, 0, canvas.width, canvas.height);
      var out = canvas.toDataURL('image/webp', 0.85);
      if (out.indexOf('data:image/webp') !== 0) out = canvas.toDataURL('image/jpeg', 0.85);
      if (out.length <= MAX_IMAGE_SOURCE && FOLDER_IMAGE.test(out)) return out;
    }
    return '';
  }
  // A quarter turn clockwise, or a flip, of the picture in the dialog. Exact: whole pixels move, none are made
  // up. The part chosen goes with the picture, and the views show it once it is drawn.
  function turnCrop(how) {
    var c = crop;
    if (!c.img) return;
    var rotate = how === 'rotate';
    var canvas = document.createElement('canvas');
    canvas.width = rotate ? c.h : c.w;
    canvas.height = rotate ? c.w : c.h;
    var x = canvas.getContext('2d');
    if (rotate) { x.translate(c.h, 0); x.rotate(Math.PI / 2); }
    else if (how === 'flip-x') { x.translate(c.w, 0); x.scale(-1, 1); }
    else { x.translate(0, c.h); x.scale(1, -1); }
    x.drawImage(c.img, 0, 0);
    var cx = c.cx, cy = c.cy, part = cropRegion(c).w;
    if (rotate) { c.cx = c.h - cy; c.cy = cx; }
    else if (how === 'flip-x') c.cx = c.w - cx;
    else c.cy = c.h - cy;
    c.img = canvas;
    c.w = canvas.width;
    c.h = canvas.height;
    c.zoom = Math.min(4, Math.max(1, cropWidest(c) / part));     // the part as large as it was, where it fits
    cropZoom.value = String(c.zoom);
    c.moved = c.turned = true;
    // what Save cuts is turned now; the views show it once it is drawn (the last turn, when several are quick)
    var turn = ++c.turns;
    canvas.toBlob(function (blob) {
      if (crop !== c || turn !== c.turns || !blob) return;
      if (c.view) URL.revokeObjectURL(c.view);
      c.view = URL.createObjectURL(blob);
      cropView.src = c.view;
      cropWholeView.src = c.view;
      drawCrop();
    }, 'image/webp', 0.9);
  }
  document.querySelectorAll('.folder-crop-tool').forEach(function (b) {
    b.addEventListener('click', function () { turnCrop(b.getAttribute('data-turn')); });
  });

  // What Save keeps of the picture in the dialog: the part, the whole picture and where the part is in it.
  function keptPicture(c) {
    var image = cutImage(c);           // (cropRegion has kept the middle inside the picture)
    var source = c.chosen || c.turned ? wholeImage(c) : c.src;
    return {
      image: image,
      source: source && source.length <= MAX_IMAGE_SOURCE && FOLDER_IMAGE.test(source) ? source : '',
      crop: { cx: c.cx / c.w, cy: c.cy / c.h, zoom: c.zoom }
    };
  }

  // group: for a new folder, the part it goes in ('curated' or 'public'); an existing folder keeps its own.
  // How the folder dialog treats the picture: 'own' (this copy's), 'everyone' (a shared folder, or a Curated
  // folder of Lessons or Teaching changed by a moderator: it changes for everyone), or 'locked' (Lessons and
  // Teaching for everyone else: only moderators change those pictures).
  var pictureMode = 'own';
  function openFolderDialog(folderId, group) {
    var folder = folderId ? findFolder(folderId) : null;
    if (!canEdit()) return;
    if (folder && folder.shared && !canRemove(folder)) return;
    editingFolderId = folder ? folder.id : null;
    folderImageRemoved = false;
    folderForm.reset();
    setBusy(folderForm, false);
    pictureMode = folder && folder.shared ? 'everyone'
      : folder && SHARED_SPACE && ACCOUNTS_ON ? (ACCOUNT.moderator ? 'everyone' : 'locked') : 'own';
    var onlyPicture = !!(folder && folder.shared);
    $('#folder-dialog-title').textContent = onlyPicture ? 'Change the picture' : folder ? 'Edit folder' : 'New folder';
    $('#folder-delete').hidden = !folder || onlyPicture;
    field(folderForm, 'name').value = folder ? folder.name : '';
    field(folderForm, 'name').disabled = onlyPicture;
    folderForm.querySelector('fieldset.type-picker').hidden = onlyPicture;
    var pic = folder ? pictureOf(folder) : { emoji: '', image: '' };
    field(folderForm, 'emoji').value = pic.emoji;
    field(folderForm, 'emoji').disabled = pictureMode === 'locked';
    field(folderForm, 'image').disabled = pictureMode === 'locked';
    $('#folder-image-hint').textContent = pictureMode === 'locked'
      ? 'Only moderators change the pictures in ' + SPACE.name + '. When they do, it changes for everyone.'
      : pictureMode === 'everyone'
        ? 'Shown on the folder’s card instead of the emoji. It changes for everyone.'
        : 'Shown on the folder’s card instead of the emoji. It’s made smaller and kept with your lessons.';
    var chosen = folder ? groupOf(folder) : (group === 'public' ? 'public' : 'curated');
    folderForm.querySelectorAll('input[name=group]').forEach(function (r) {
      r.nextElementSibling.textContent = SPACE.groups[r.value];
    });
    folderForm.querySelectorAll('input[name=group]').forEach(function (r) { r.checked = r.value === chosen; });
    // a picture set for everyone is shown as it is (its whole picture stays with whoever chose it)
    if (folder && pic.image !== folder.image) showFolderImage(pic.image || null);
    else showOwnImage(folder);
    $('#folder-image-remove').hidden = pictureMode === 'locked';
    openDialog(folderDialog);
  }

  // A file that can't be a picture is refused when it is chosen, not only at Save: the preview goes back to the
  // folder's own picture (or none), as the choice is cleared. A new preview lets the last one go.
  field(folderForm, 'image').addEventListener('change', function () {
    var file = this.files[0];
    if (!file) return;
    var problem = imageProblem(file);
    if (problem) {
      this.value = '';
      showOwnImage(!folderImageRemoved && editingFolderId ? findFolder(editingFolderId) : null);
      showError(folderForm, problem);
      return;
    }
    showError(folderForm, '');
    folderImageRemoved = false;
    var url = URL.createObjectURL(file);
    var input = this;
    showFolderImage(url, true);
    folderPreviewUrl = url;
    var shown = crop;
    shown.ready.catch(function (err) {
      if (crop !== shown) return;          // another one chosen meanwhile
      input.value = '';
      showOwnImage(!folderImageRemoved && editingFolderId ? findFolder(editingFolderId) : null);
      showError(folderForm, err.message);
    });
  });

  $('#folder-image-remove').addEventListener('click', function () {
    folderImageRemoved = true;
    field(folderForm, 'image').value = '';
    showFolderImage(null);
  });

  // Why a chosen file can't be a folder's picture, or '' when it can.
  function imageProblem(file) {
    if (!/^image\//.test(file.type)) return 'Choose an image file (PNG, JPEG, WebP or GIF).';
    if (file.size > MAX_IMPORT_BYTES) return 'That image is too large (' + formatBytes(file.size) + '). Choose one under 25 MB.';
    return '';
  }

  folderForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = field(folderForm, 'name').value.trim();
    if (!name) { showError(folderForm, 'Give the folder a name.'); return; }
    var emoji = shortText(field(folderForm, 'emoji').value, 16);
    var checked = folderForm.querySelector('input[name=group]:checked');
    var group = checked && checked.value === 'public' ? 'public' : 'curated';
    var file = field(folderForm, 'image').files[0];
    var editing = editingFolderId;
    // a new picture, or the folder's own moved or zoomed: the part that shows is kept; else the picture as it was
    var c = crop;
    var recut = !!(c.ready && (file || c.moved));
    if (file && imageProblem(file)) { showError(folderForm, imageProblem(file)); return; }
    showError(folderForm, '');
    setBusy(folderForm, true);
    var mode = pictureMode;
    (recut ? c.ready.then(keptPicture) : Promise.resolve(null)).then(function (pic) {
      var image = pic && pic.image;
      setBusy(folderForm, false);
      var backup = JSON.stringify(ws);
      var folder = editing ? findFolder(editing) : null;
      if (folder && folder.shared) { saveSharedPicture(folder, emoji, pic); return; }
      var was = folder ? pictureOf(folder) : { emoji: '', image: '' };
      if (mode === 'locked') { emoji = folder.emoji; pic = null; folderImageRemoved = false; }   // only the name and section change
      if (!folder) {
        folder = { id: uid(), name: '', group: group, emoji: '', image: '', items: [] };
        ws.folders.push(folder);
      } else if (groupOf(folder) !== group) {
        // moved to the other part: it goes at the end of it
        ws.folders = ws.folders.filter(function (f) { return f !== folder; }).concat(folder);
      }
      folder.group = group;
      folder.name = name.slice(0, 80);
      folder.emoji = emoji;
      if (pic) {
        folder.image = pic.image;
        if (pic.source) { folder.imageSource = pic.source; folder.imageCrop = pic.crop; }
        else { delete folder.imageSource; delete folder.imageCrop; }
      } else if (folderImageRemoved) {
        folder.image = '';
        delete folder.imageSource;
        delete folder.imageCrop;
      }
      var saved = save(), wholeLeftOut = false;
      if (!saved && storageWorks && pic && folder.imageSource) {
        // no room for the whole picture: the part alone, which can still be moved within itself later
        delete folder.imageSource;
        delete folder.imageCrop;
        saved = wholeLeftOut = save();
      }
      if (!saved && storageWorks) {
        ws = JSON.parse(backup);    // not kept: undone, so what shows is what is saved
        showError(folderForm, image
          ? 'There isn’t room in this browser’s storage for this image. Try a smaller one.'
          : 'Could not save your changes in this browser.');
        return;
      }
      if (wholeLeftOut) toast('Saved. There wasn’t room to keep the whole picture too, so only the part on the card was kept.');
      var now = { emoji: folder.emoji, image: folder.image };
      var changed = now.emoji !== was.emoji || now.image !== was.image;
      if (mode === 'everyone' && changed) {
        // a moderator in Lessons or Teaching: for everyone's copy of this folder
        sharedPictures[pictureKey(folder)] = now;
        ACCOUNT.setFolderPicture(SHARED_SPACE, pictureKey(folder), now.emoji, now.image).then(function () {
          toast('The picture of “' + folder.name + '” changed for everyone.');
        }, function (err) { toast('Saved here, but not for everyone: ' + err.message); });
      }
      if (INDIVIDUAL && changed && folder.published && folder.published.length) updatePublishedPictures(folder);
      showFolderImage(null);
      closeDialog(folderDialog);
      renderOutline();
      renderViewer();
    }, function (err) {
      setBusy(folderForm, false);
      showError(folderForm, err.message);
    });
  });

  // A shared folder's new picture (its owner or a moderator): for everyone at once.
  function saveSharedPicture(folder, emoji, pic) {
    var image = pic ? pic.image : folderImageRemoved ? '' : folder.image;
    setBusy(folderForm, true);
    ACCOUNT.setSharedPicture(folder.shared.id, emoji, image).then(function () {
      setBusy(folderForm, false);
      folder.emoji = emoji;
      folder.image = image;
      showFolderImage(null);
      closeDialog(folderDialog);
      renderOutline();
      renderViewer();
      toast('The picture of “' + folder.name + '” changed for everyone.');
    }, function (err) {
      setBusy(folderForm, false);
      showError(folderForm, err.message);
    });
  }

  // Individual: a folder's new picture goes to its copies in Public too. A copy that was taken down is forgotten.
  function updatePublishedPictures(folder) {
    var copies = folder.published.slice();
    Promise.all(copies.map(function (p) {
      return ACCOUNT.setSharedPicture(p.id, folder.emoji, folder.image).then(function () { return null; }, function (err) {
        return /only the person who shared it|allowed/i.test(err.message) ? p : err;
      });
    })).then(function (results) {
      var gone = results.filter(function (r) { return r && r.id; });
      var failed = results.filter(function (r) { return r instanceof Error; })[0];
      if (gone.length) {
        folder.published = folder.published.filter(function (p) { return gone.indexOf(p) === -1; });
        if (!folder.published.length) delete folder.published;
        save();
      }
      if (failed) toast('The copy in Public didn’t get the new picture: ' + failed.message);
      else if (copies.length > gone.length) toast('The copy in Public has the new picture too.');
    });
  }

  $('#folder-delete').addEventListener('click', function () {
    var folder = editingFolderId ? findFolder(editingFolderId) : null;
    if (!folder) return;
    var n = folder.items.length;
    var message = n
      ? 'Delete “' + folder.name + '” and the ' + (n === 1 ? 'item' : n + ' items') + ' in it? This can’t be undone.'
      : 'Delete the folder “' + folder.name + '”?';
    if (!window.confirm(message)) return;
    var before = snapshot();
    ws.folders = ws.folders.filter(function (f) { return f !== folder; });
    delete ui.last[folder.id];
    if (folder.shareLink && ACCOUNT.removeLink) ACCOUNT.removeLink(folder.shareLink.id).catch(function () { /* it stays, showing the folder as it was */ });
    if (!findItem(ui.selected)) ui.selected = null;
    var kept = saveOrUndo(before);
    if (!kept) return;
    if (kept === 'saved') folder.items.forEach(function (it) { if (it.fileId) removeFile(it.fileId); });
    saveUI();
    closeDialog(folderDialog);
    if (openId === folder.id) closeFolder();
    else { renderOutline(); renderViewer(); }
    toast('Folder deleted.');
  });

  /* ------------------------------------------------- the site's copy (Lessons and Teaching, with accounts) */

  // Everyone shows the copy in Supabase (or the template, while there is none). A moderator's change is saved
  // here at once and there a moment later. Until it is there it is also kept as "pending", with the copy it was
  // made from, so that one made offline, or just before leaving, is sent on the next visit. When another moderator
  // saved meanwhile, the two are put together (js/merge.js).
  var PENDING_KEY = STORE_KEY + '.pending';
  var SITE_NOTES = {
    '': 'Your changes here show for everyone.',
    saving: 'Saving for everyone…',
    saved: 'Saved. Everyone sees your changes.',
    unsent: 'Your last changes haven’t reached everyone yet. They are kept in this browser and will be sent again.'
  };
  // version, base: the copy in Supabase as last seen (0: none there; null: not known yet)
  var site = { version: null, base: null, atLoad: SITE ? canonical(ws) : null, state: '', timer: null, pushing: false, pulling: null, failed: false, warned: false, at: 0 };

  // A workspace as text, the same for the same content (the database keeps no order of keys).
  function canonical(w) { return JSON.stringify(normalize(w)); }
  function setSiteState(state) { if (site.state !== state) { site.state = state; renderChrome(); } }
  function readPending() {
    try {
      var p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
      return p && p.base && p.workspace && canEdit() && ACCOUNT.user && p.user === ACCOUNT.user.id ? p : null;
    } catch (e) { return null; }
  }
  function clearPending() { try { localStorage.removeItem(PENDING_KEY); } catch (e) { /* sent again: harmless */ } }
  function writePending() {
    var before = readPending();
    var base = site.base !== null ? JSON.parse(site.base) : before ? before.base : JSON.parse(site.atLoad);
    try { localStorage.setItem(PENDING_KEY, JSON.stringify({ user: ACCOUNT.user.id, base: base, workspace: ws })); } catch (e) { /* still sent, below */ }
  }
  function siteProblem(e) {
    site.failed = true;
    if (!canEdit()) return;             // a visitor sees the last copy this browser had
    if (site.timer || site.pushing || readPending()) setSiteState('unsent');
    if (site.warned) return;
    site.warned = true;
    toast('Your changes can’t reach everyone right now: ' + (e && e.message ? e.message : 'try again later.'));
  }

  function queueSite() {
    if (!canEdit() || !ACCOUNT.user) return;
    writePending();
    setSiteState('saving');
    clearTimeout(site.timer);
    site.timer = setTimeout(pushSite, 800);
  }
  function pushSite() {
    clearTimeout(site.timer);
    site.timer = null;
    if (!SITE || !canEdit() || site.pushing) return;        // pushing: what changed since goes right after
    if (site.version === null) { pullSite(); return; }      // it sends what is pending
    var sent = canonical(ws);
    if (sent === site.base) { clearPending(); setSiteState('saved'); return; }
    site.pushing = true;
    setSiteState('saving');
    ACCOUNT.saveSite(SHARED_SPACE, JSON.parse(sent), site.version).then(function (version) {
      site.pushing = false;
      if (typeof version !== 'number') { pullSite(); return; }      // someone else saved meanwhile
      site.failed = site.warned = false;
      if (version > site.version) { site.version = version; site.base = sent; }
      if (canonical(ws) === site.base) { clearPending(); setSiteState('saved'); return; }
      writePending();
      pushSite();
    }, function (e) {
      site.pushing = false;
      siteProblem(e);
    });
  }

  // The whole pictures that the folders' were cut from aren't in the site's copy, which everyone loads: each stays
  // in the browser that chose it, by folder, so the part can still be changed there.
  var WHOLES_KEY = STORE_KEY + '.wholes';
  function readWholes() {
    try { return JSON.parse(localStorage.getItem(WHOLES_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function keptWhole(folder) {
    var w = SITE && Object.prototype.hasOwnProperty.call(readWholes(), folder.id) ? readWholes()[folder.id] : null;
    return w && w.image === folder.image && FOLDER_IMAGE.test(w.source) ? w : null;       // the picture hasn't changed since
  }
  function takeWholes() {
    var found = {};
    ws.folders.forEach(function (f) {
      if (f.image && f.imageSource) found[f.id] = { image: f.image, source: f.imageSource, crop: f.imageCrop };
      delete f.imageSource;
      delete f.imageCrop;
    });
    return found;
  }
  function keepWholes(found) {
    var all = readWholes(), had = Object.keys(all).length, next = {};
    ws.folders.forEach(function (f) {
      var w = found[f.id] || all[f.id];
      if (w && w.image === f.image) next[f.id] = w;
    });
    if (!Object.keys(found).length && Object.keys(next).length === had) return;
    try { localStorage.setItem(WHOLES_KEY, JSON.stringify(next)); } catch (e) {
      toast('Saved. There wasn’t room to keep the whole picture too, so only the part on the card was kept.');
    }
  }

  function pullSite() {
    if (!SITE) return;
    if (site.pulling) return;
    site.pulling = ACCOUNT.loadSite(SHARED_SPACE).then(function (row) {
      site.failed = false;
      site.at = Date.now();
      var version = row && row.workspace ? row.version : 0;
      if (site.version !== null && version < site.version) return;      // asked before this page's last save
      var theirs = row && row.workspace ? normalize(row.workspace) : fromTemplate();
      addTemplateFolders(theirs);
      site.version = version;
      site.base = canonical(theirs);
      var pending = readPending();
      if (!pending) { showSite(theirs); return; }
      var both = normalize(window.PREP_MERGE(normalize(pending.base), normalize(pending.workspace), normalize(theirs)));
      showSite(both);
      if (canonical(both) === site.base) { clearPending(); setSiteState('saved'); }
      else { writePending(); pushSite(); }
    }).catch(siteProblem).then(function () { site.pulling = null; });
  }

  // The copy to show, in place of the one showing. What is open stays open, and a video playing isn't restarted
  // unless its folder changed.
  function showSite(next) {
    if (canonical(next) === canonical(ws)) {
      if (olderCopy()) renderOutline();        // it can be offered now
    } else {
      var was = JSON.stringify(openId ? findFolder(openId) : null);
      ws = next;
      if (openId && !findFolder(openId)) openId = null;
      ensureSelection();
      renderChrome();
      renderOutline();
      if (JSON.stringify(openId ? findFolder(openId) : null) !== was) renderViewer();
    }
    try { localStorage.setItem(STORE_KEY, JSON.stringify(ws)); } catch (e) { /* shown anyway */ }
  }

  if (SITE) {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { if (site.timer) pushSite(); }
      else if (Date.now() - site.at > 60000 && !document.querySelector('dialog[open]')) pullSite();     // changed meanwhile?
    });
    window.addEventListener('pagehide', function () { if (site.timer) pushSite(); });
    window.addEventListener('online', function () { if (site.failed || readPending()) pullSite(); });
  }

  // This browser's own Lessons or Teaching from before there was one for everyone, for a moderator to use, if it
  // isn't just the template.
  var older;                         // undefined: not looked for yet; null: none
  function plain(w) {
    return JSON.stringify(w.folders.map(function (f) {
      return [f.name, groupOf(f), f.emoji, f.image, f.items.map(function (it) { var c = JSON.parse(JSON.stringify(it)); delete c.id; return c; })];
    }));
  }
  function olderCopy() {
    if (!SITE || !canEdit() || site.version === null) return null;      // null: what everyone sees isn't known yet
    if (older !== undefined) return older;
    older = null;
    try {
      var raw = localStorage.getItem(OWN_KEY);
      if (raw && localStorage.getItem(OWN_KEY + '.offered') !== '1') {
        var own = normalize(JSON.parse(raw));
        addTemplateFolders(own);
        if (plain(own) !== plain(fromTemplate())) older = own;
      }
    } catch (e) { /* unreadable: nothing to offer */ }
    return older;
  }
  function forgetOlderCopy() {       // not offered again; it stays in this browser
    older = null;
    try { localStorage.setItem(OWN_KEY + '.offered', '1'); } catch (e) { /* offered again next time */ }
  }
  function publishOlderCopy(own) {
    var n = counts(own);
    if (!window.confirm('Replace what everyone sees in ' + SPACE.name + ' with this browser’s older version (' + n[0] + (n[0] === 1 ? ' folder, ' : ' folders, ') +
      n[1] + (n[1] === 1 ? ' item' : ' items') + ')? Changes moderators have made since are replaced too.')) return;
    var before = snapshot();
    ws = normalize(own);
    ensureSelection();
    if (!saveOrUndo(before)) { renderAll(); return; }
    forgetOlderCopy();
    renderAll();
  }

  /* ------------------------------------------------- following the account (sign in, sign out) */

  // Signed in or out. Without edit rights, the editing dialogs close. In the Individual tab, the account's own
  // copy replaces whatever showed: from this browser at once, then from the account.
  function followAccount() {
    if (!canEdit()) {
      [itemDialog, folderDialog].forEach(function (d) { if (d && d.open) closeDialog(d); });
    }
    if (!INDIVIDUAL || !ACCOUNTS_ON) return;
    var id = ACCOUNT.user ? ACCOUNT.user.id : null;
    if (id === accountId) return;
    flushSync();                       // the last account's changes still waiting go to it first
    accountId = id;
    STORE_KEY = id ? individualKey(id) : null;
    files.reset();
    ws = loadWorkspace();
    if (openId && !findFolder(openId)) openId = null;
    ensureSelection();
    if (id) pullIndividual();
  }

  // Saving the Individual tab to the account: a moment after each change, and when the page is left. A change
  // that hasn't reached the account yet is marked, so it is sent on the next visit if this one ends first.
  var syncTimer = null;
  var syncWarned = false;
  function unsyncedKey(key) { return key + '.unsynced'; }
  function isUnsynced() {
    try { return !!STORE_KEY && localStorage.getItem(unsyncedKey(STORE_KEY)) === '1'; } catch (e) { return false; }
  }
  function queueSync() {
    try { localStorage.setItem(unsyncedKey(STORE_KEY), '1'); } catch (e) { /* sent anyway, below */ }
    clearTimeout(syncTimer);
    syncTimer = setTimeout(pushIndividual, 1500);
  }
  function flushSync() {
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; pushIndividual(); }
  }
  function pushIndividual() {
    syncTimer = null;
    if (!INDIVIDUAL || !accountId || !ACCOUNT.user || ACCOUNT.user.id !== accountId) return;
    var key = STORE_KEY;
    var sent = JSON.stringify(ws);
    ACCOUNT.saveIndividual(JSON.parse(sent)).then(function () {
      syncWarned = false;
      // unchanged since it was sent: the account has it all
      if (key === STORE_KEY && JSON.stringify(ws) === sent) {
        try { localStorage.removeItem(unsyncedKey(key)); } catch (e) { /* sent again next time: harmless */ }
      }
    }).catch(syncProblem);
  }
  function syncProblem(e) {
    if (syncWarned) return;
    syncWarned = true;
    toast('Couldn’t save your Individual tab to your account: ' + (e && e.message ? e.message : 'try again later.') +
      ' It is kept in this browser and sent again with your next change.');
  }
  // The account's copy, once signed in. Changes made here that never reached the account win: they are sent.
  function pullIndividual() {
    var id = accountId;
    return ACCOUNT.loadIndividual().then(function (row) {
      if (id !== accountId) return;                       // signed out or switched meanwhile
      if (isUnsynced()) { pushIndividual(); return; }
      if (!row || !row.workspace) {
        if (ws.folders.length || ws.materials.length) pushIndividual();   // kept here before the account could
        return;
      }
      var theirs = normalize(row.workspace);
      if (JSON.stringify(theirs) === JSON.stringify(ws)) return;
      ws = theirs;
      try { localStorage.setItem(STORE_KEY, JSON.stringify(ws)); } catch (e) { /* shown anyway */ }
      if (openId && !findFolder(openId)) openId = null;
      ensureSelection();
      renderAll();
    }).catch(syncProblem).then(function () { if (id === accountId) takeLinkedCopy(); });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushSync(); });
  window.addEventListener('pagehide', flushSync);

  /* ------------------------------------------------------------ wiring up */

  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { closeDialog(b.closest('dialog')); });
  });

  // Clicking the dimmed backdrop closes a dialog.
  document.querySelectorAll('dialog').forEach(function (d) {
    d.addEventListener('mousedown', function (e) {
      if (e.target === d) closeDialog(d);
    });
  });



  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (name) {
    document.addEventListener(name, function () {
      var v = $('#viewer');
      v.classList.toggle('is-fullscreen', isFullscreen());
      var fsButton = v.querySelector('.viewer-nav button:last-child');
      if (fsButton) fsButton.textContent = isFullscreen() ? 'Exit full screen' : 'Full screen';
    });
  });

  // ← / → move through the lessons, F toggles full screen.
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (document.querySelector('dialog[open]')) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(t.tagName))) return;
    if (!$('#tab-1').classList.contains('active')) return;
    if (!openFolder()) return;           // the folder cards: nothing to step through
    if (e.key === 'Escape' && !isFullscreen()) {
      closeFolder();
      e.preventDefault();
    }
    else if (e.key === 'ArrowRight' || e.key === 'PageDown') { step(1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { step(-1); e.preventDefault(); }
    else if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); e.preventDefault(); }
  });

  // Another tab of the same site changed the workspace: follow along.
  window.addEventListener('storage', function (e) {
    if (e.key === STORE_KEY && e.newValue) {
      try { ws = normalize(JSON.parse(e.newValue)); renderAll(); } catch (err) { /* ignore */ }
    }
  });

  // Refit slides when the viewer changes size (window resize, full screen) and once fonts load.
  if (window.ResizeObserver) new ResizeObserver(queueFit).observe($('#viewer'));
  else window.addEventListener('resize', queueFit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueFit);

  if (!storageWorks) toast('This browser is blocking storage, so changes won’t be kept.');
  else if (STORE_KEY && !INDIVIDUAL && !SITE && (templateGrew || !localStorageHasWorkspace())) save();

  function localStorageHasWorkspace() { return localStorageHas(STORE_KEY); }
  function localStorageHas(key) {
    try { return localStorage.getItem(key) !== null; } catch (e) { return false; }
  }

  if (history.state && history.state.prepFolder && findFolder(history.state.prepFolder)) {
    openId = history.state.prepFolder;
  }
  renderAll();
  loadLinked();

  // Signed in (or out), or a folder shared or taken down: fetch the shared folders again.
  if (ACCOUNT.configured && ACCOUNT.on) {
    var heard = false;
    ACCOUNT.on(function (what) {
      if (what === 'auth') { accountKnown = true; followAccount(); renderAll(); }
      if (what === 'auth' || what === 'shared') { heard = true; renderOutline(); loadShared(); }
      if (what === 'auth') { if (!canEdit()) site.state = ''; if (SITE && (site.version === null || localStorageHas(PENDING_KEY))) pullSite(); }
    });
    ACCOUNT.ready.then(function () {          // signed in before this page was listening
      accountKnown = true;
      followAccount();
      renderAll();
      if (!heard) loadShared();
      if (site.version === null) pullSite();
    });
    window.addEventListener('online', function () { if (loadFailed) loadShared(); });
  }
})();
