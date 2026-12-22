// Accounts (Supabase, set in js/accounts-config.js). Everyone signs up with their real name, a username,
// their email and a password, and signs in before using the site. Also: the account button in the header,
// and for moderators the list of suggestions to accept or decline.
//
// Loaded in <head> without defer on every page, after js/accounts-config.js, so a page never shows before
// it is known who is signed in. Pages use window.PREP_ACCOUNT (below); js/app.js shows the shared folders.
// While accounts aren't configured nothing here runs and the site works as before.
(function () {
  'use strict';

  var CFG = window.PREP_ACCOUNTS || {};
  var configured = !!(CFG.url && CFG.anonKey);
  var embed = /[?&]embed=1(&|$)/.test(location.search);       // a page shown inside a lesson: its lesson is signed in
  var LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.min.js';
  var KNOWN = 'prep.account.known';                            // this browser has signed in before: start on Sign in
  var root = document.documentElement;

  var client = null;
  var state = { user: null, profile: null, moderator: false };
  var listeners = [];
  var markReady;
  var ready = new Promise(function (resolve) { markReady = resolve; });

  function emit(what) {
    listeners.forEach(function (fn) { try { fn(what); } catch (e) { /* one page's handler doesn't stop the rest */ } });
  }

  // Supabase answers { data, error }: the data, or a readable error.
  function result(promise) {
    return Promise.resolve(promise).then(function (r) {
      if (r && r.error) throw new Error(friendly(r.error));
      return r ? r.data : null;
    }, function (e) { throw new Error(friendly(e)); });
  }
  function friendly(err) {
    var m = (err && (err.message || err.error_description)) || String(err || '');
    if (/failed to fetch|network|load failed|networkerror/i.test(m)) return 'Couldn’t reach the account service. Check your connection and try again.';
    if (/invalid login credentials/i.test(m)) return 'That email and password don’t match an account.';
    if (/email not confirmed/i.test(m)) return 'Confirm your email first: open the link we sent you, then sign in.';
    if (/already (been )?registered|already exists/i.test(m)) return 'There’s already an account with this email. Sign in instead.';
    if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute, then try again.';
    if (/database error saving new user/i.test(m)) return 'The account couldn’t be made: that username may have just been taken. Try another.';
    // the database's own checks (supabase/schema.sql), for what got past the ones on the page
    if (/duplicate key.*username/i.test(m)) return 'That username is taken. Try another.';
    if (/check constraint "\w*_folder_check"|payload too large|entity too large/i.test(m)) return 'That folder is too big to send (the limit is about 2 MB). Split it into smaller folders and try again.';
    if (/row-level security|permission denied/i.test(m)) return 'You aren’t allowed to do that.';
    if (/jwt|not authenticated|session/i.test(m)) return 'You’ve been signed out. Sign in again.';
    return m || 'Something went wrong. Try again.';
  }
  function needClient() {
    if (!client || !state.user) return Promise.reject(new Error(configured ? 'Sign in first.' : 'Accounts aren’t set up on this site yet.'));
    return Promise.resolve(client);
  }

  /* ------------------------------------------------------------------ what pages use */

  window.PREP_ACCOUNT = {
    configured: configured,
    ready: ready,
    get user() { return state.user; },
    get profile() { return state.profile; },
    get moderator() { return state.moderator; },
    on: function (fn) { listeners.push(fn); },

    // The Curated and Public folders of the Lessons or Teaching tab, oldest first.
    listShared: function (space) {
      return needClient().then(function (c) {
        return result(c.from('shared_folders').select('id, space, shelf, folder, owner, author, created_at')
          .eq('space', space).order('created_at', { ascending: true }));
      }).then(function (rows) { return rows || []; });
    },
    // One of your folders, into Public of the Lessons or Teaching tab, for everyone signed in to see.
    publish: function (space, folder) {
      return needClient().then(function (c) {
        return result(c.from('shared_folders').insert({ space: space, shelf: 'public', folder: folder }));
      }).then(function () { emit('shared'); });
    },
    // Asks for the rows it removed: the database's rules make a delete it doesn't allow remove nothing, not fail.
    removeShared: function (id) {
      return needClient().then(function (c) {
        return result(c.from('shared_folders').delete().eq('id', id).select('id'));
      }).then(function (rows) {
        emit('shared');            // either way: what is there now
        if (!rows || !rows.length) throw new Error('Nothing was taken down: it may be gone already, or only the person who shared it and moderators can.');
      });
    },
    // { kind: 'curated' | 'change' | 'public', space: 'lessons' | 'teaching', target, folder, message }
    suggest: function (s) {
      return needClient().then(function (c) {
        return result(c.from('suggestions').insert({
          kind: s.kind, space: s.space, target: s.target || '', folder: s.folder || null, message: s.message || ''
        }));
      });
    },
    signOut: signOut
  };

  if (!configured || embed) { markReady(); return; }

  /* ------------------------------------------------------------------ start */

  root.classList.add('acct-pending');                       // hides the page until it's known who is signed in
  try {                                                     // its first request then needn't set up the connection
    var early = document.createElement('link');
    early.rel = 'preconnect';
    early.href = new URL(CFG.url).origin;
    early.crossOrigin = 'anonymous';
    document.head.appendChild(early);
  } catch (e) { /* not a URL: createClient says so below */ }
  var style = document.createElement('style');
  style.textContent = 'html.acct-pending body{visibility:hidden}html.acct-pending .acct-gate{visibility:visible}';
  document.head.appendChild(style);

  function loadLibrary() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = LIB;
      s.crossOrigin = 'anonymous';
      s.onload = function () { window.supabase && window.supabase.createClient ? resolve() : reject(new Error('network')); };
      s.onerror = function () { reject(new Error('network')); };
      document.head.appendChild(s);
    });
  }

  // in the order asked, so a later change (an answer from Supabase) never runs before an earlier one still waiting
  var waiting = [];
  function whenBody(fn) {
    if (document.body && !waiting.length) { fn(); return; }
    waiting.push(fn);
    if (waiting.length === 1) {
      document.addEventListener('DOMContentLoaded', function () {
        var fns = waiting;
        waiting = [];
        fns.forEach(function (f) { f(); });
      });
    }
  }

  loadLibrary().then(function () {
    client = window.supabase.createClient(CFG.url, CFG.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' }
    });
    client.auth.onAuthStateChange(function (event, session) {
      // Supabase asks not to call it again from inside this handler: later.
      setTimeout(function () { authChanged(event, session); }, 0);
    });
    return result(client.auth.getSession());
  }).then(function (data) {
    var session = data && data.session;
    if (!session) return whenBody(function () { showGate(); });
    if (recovering) return whenBody(function () { showGate('reset'); });   // came from a reset link: a new password first
    return signedIn(session.user);
  }).catch(function (e) {
    if (state.user) return;     // shown already, as this browser last knew the account
    whenBody(function () { showGate('offline', e.message); });
  });

  var recovering = /(^|[#&])type=recovery(&|$)/.test(location.hash);
  function authChanged(event, session) {
    if (event === 'PASSWORD_RECOVERY') { recovering = true; whenBody(function () { showGate('reset'); }); return; }
    if (event === 'SIGNED_OUT') {
      if (!state.user) return;
      state.user = null; state.profile = null; state.moderator = false;
      forget();
      removeHeaderButton();
      root.classList.add('acct-pending');
      whenBody(function () { showGate('signin'); });
      emit('auth');
      return;
    }
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session && !state.user && !recovering) signedIn(session.user);
  }

  // This browser's last signed-in profile, so a page can show as soon as Supabase finds the session here, without
  // waiting on two requests to its server first. They are still made, at the same time; what they answer wins.
  var ME = 'prep.account.me';
  function remembered(user) {
    try {
      var m = JSON.parse(localStorage.getItem(ME) || 'null');
      var p = m && m.profile;
      if (m && m.id === user.id && p && typeof p.full_name === 'string' && typeof p.username === 'string') return m;
    } catch (e) { /* none, or unreadable */ }
    return null;
  }
  function remember() {
    try { localStorage.setItem(ME, JSON.stringify({ id: state.user.id, profile: state.profile, moderator: state.moderator })); } catch (e) { /* not important */ }
  }
  function forget() {
    try { localStorage.removeItem(ME); } catch (e) { /* not important */ }
  }

  function show() {
    whenBody(function () {
      closeGate();
      root.classList.remove('acct-pending');
      addHeaderButton();
      markReady();
      emit('auth');
      if (state.moderator) countOpen();
    });
  }

  var signingIn = null;
  function signedIn(user) {
    if (signingIn) return signingIn;
    var known = !state.user && remembered(user);
    if (known) {
      state.user = user; state.profile = known.profile; state.moderator = known.moderator === true;
      show();
    }
    signingIn = Promise.all([
      result(client.from('profiles').select('full_name, username, role').eq('id', user.id).maybeSingle()),
      result(client.rpc('is_moderator')).catch(function () { return null; })
    ]).then(function (answers) {
      var profile = answers[0];
      if (!profile) {             // an account from before the database was set up: ask for the rest
        forget();
        state.profile = null; state.moderator = false;
        whenBody(function () { removeHeaderButton(); root.classList.add('acct-pending'); showGate('profile'); });
        state.user = user;
        return;
      }
      // couldn't ask: as this browser last knew (or not a moderator)
      var mod = answers[1] === null ? !!(known && known.moderator === true) : answers[1] === true;
      var renamed = !known || JSON.stringify(known.profile) !== JSON.stringify(profile);
      var promoted = !known || state.moderator !== mod;
      state.user = user;
      state.profile = profile;
      state.moderator = mod;
      remember();
      try { localStorage.setItem(KNOWN, '1'); } catch (e) { /* not important */ }
      if (!known) return show();
      // shown already: only what changed
      whenBody(function () {
        if (renamed) { removeHeaderButton(); addHeaderButton(); }
        if (promoted) { emit('auth'); if (mod) countOpen(); else showCount(); }
      });
    }).catch(function (e) {
      // shown already and only the connection failed: stay; it is checked again on the next page
      if (known && /^Couldn’t reach the account service/.test(e.message)) return;
      whenBody(function () { root.classList.add('acct-pending'); showGate('offline', e.message); });
    }).then(function () { signingIn = null; });
    return signingIn;
  }

  function signOut() {
    if (!client) return Promise.resolve();
    return result(client.auth.signOut()).catch(function () { /* signed out here anyway */ }).then(function () {
      authChanged('SIGNED_OUT', null);
    });
  }

  /* ------------------------------------------------------------------ small DOM helper */

  function el(tag, props) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : String(c));
    }
    return node;
  }

  /* ------------------------------------------------------------------ the sign-in screen */

  var gate = null;
  var NAME = /^\S+(\s+\S+)+$/;
  var USERNAME = /^[a-z0-9_]{3,20}$/;
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var here = function () { return location.href.split('#')[0]; };

  function closeGate() {
    if (gate) { gate.remove(); gate = null; }
  }

  function field(label, input, hint) {
    return el('label', { class: 'acct-field' },
      el('span', { class: 'acct-label', text: label }),
      input,
      hint ? el('span', { class: 'acct-hint', text: hint }) : null);
  }

  // mode: 'signup', 'signin', 'forgot', 'reset' (a new password, from the emailed link), 'profile' (name and
  // username for an account that has none), 'check' (look in your email), 'offline'.
  function showGate(mode, message) {
    if (!mode) {
      var known = false;
      try { known = localStorage.getItem(KNOWN) === '1'; } catch (e) { /* no storage */ }
      mode = known ? 'signin' : 'signup';
    }
    closeGate();
    root.classList.add('acct-pending');      // the page behind stays hidden (and out of reach of Tab) until signed in
    var box = el('div', { class: 'acct-box' });
    gate = el('div', { class: 'acct-gate', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'acct-title' }, box);
    document.body.appendChild(gate);
    box.append(el('p', { class: 'acct-brand', text: 'USAAIO Prep' }));

    if (mode === 'check' || mode === 'offline') {
      box.append(
        el('h1', { id: 'acct-title', class: 'acct-title', text: mode === 'check' ? 'Check your email' : 'Can’t sign in right now' }),
        el('p', { class: 'acct-lead', text: message }),
        el('button', {
          type: 'button', class: 'acct-submit',
          onclick: function () { if (mode === 'offline') location.reload(); else showGate('signin'); }
        }, mode === 'check' ? 'Back to sign in' : 'Try again'));
      box.querySelector('button').focus();
      // couldn't reach the account service: try again by itself once the connection is back
      if (mode === 'offline') {
        var shown = gate;
        window.addEventListener('online', function () { if (gate === shown) location.reload(); }, { once: true });
      }
      return;
    }

    var titles = {
      signup: 'Create your account', signin: 'Sign in', forgot: 'Reset your password',
      reset: 'Choose a new password', profile: 'Finish your account'
    };
    box.append(el('h1', { id: 'acct-title', class: 'acct-title', text: titles[mode] }));
    if (mode === 'signup') box.append(el('p', { class: 'acct-lead', text: 'Everyone who uses USAAIO Prep has an account. Moderators see your name and email; everyone else sees your username.' }));
    if (mode === 'forgot') box.append(el('p', { class: 'acct-lead', text: 'We’ll email you a link to choose a new one.' }));

    if (mode === 'signup' || mode === 'signin') {
      box.append(el('div', { class: 'acct-switch', role: 'group', 'aria-label': 'Account' },
        el('button', { type: 'button', 'aria-pressed': String(mode === 'signup'), onclick: function () { showGate('signup'); } }, 'Create account'),
        el('button', { type: 'button', 'aria-pressed': String(mode === 'signin'), onclick: function () { showGate('signin'); } }, 'Sign in')));
    }

    var form = el('form', { class: 'acct-form', novalidate: true });
    var inputs = {};
    function input(name, type, extra) {
      inputs[name] = el('input', Object.assign({ name: name, type: type, required: true }, extra || {}));
      return inputs[name];
    }
    if (mode === 'signup' || mode === 'profile') {
      form.append(
        field('Full name', input('full_name', 'text', { autocomplete: 'name', maxlength: '80' }), 'Your real first and last name.'),
        field('Username', input('username', 'text', { autocomplete: 'username', maxlength: '20', autocapitalize: 'none', spellcheck: 'false' }), '3 to 20 lowercase letters, numbers or _. Shown on what you share.'));
      inputs.role = el('select', { name: 'role', required: true },
        el('option', { value: '', text: 'Choose one' }),
        el('option', { value: 'student', text: 'Student' }),
        el('option', { value: 'teacher', text: 'Teacher or coach' }),
        el('option', { value: 'other', text: 'Something else' }));
      form.append(field('I am a', inputs.role));
    }
    if (mode === 'signup' || mode === 'signin' || mode === 'forgot') {
      form.append(field('Email', input('email', 'email', { autocomplete: 'email', maxlength: '254' })));
    }
    if (mode === 'signup' || mode === 'signin' || mode === 'reset') {
      form.append(field(mode === 'reset' ? 'New password' : 'Password',
        input('password', 'password', { autocomplete: mode === 'signin' ? 'current-password' : 'new-password', minlength: '8', maxlength: '72' }),
        mode === 'signin' ? null : 'At least 8 characters.'));
    }
    var error = el('p', { class: 'acct-error', role: 'alert', hidden: true });
    var submitLabels = { signup: 'Create account', signin: 'Sign in', forgot: 'Send the link', reset: 'Save password', profile: 'Save' };
    var submit = el('button', { type: 'submit', class: 'acct-submit', text: submitLabels[mode] });
    form.append(error, submit);
    box.append(form);

    if (mode === 'signin') box.append(el('button', { type: 'button', class: 'acct-link', onclick: function () { showGate('forgot'); } }, 'Forgot your password?'));
    if (mode === 'forgot') box.append(el('button', { type: 'button', class: 'acct-link', onclick: function () { showGate('signin'); } }, 'Back to sign in'));
    if (mode === 'profile') box.append(el('button', { type: 'button', class: 'acct-link', onclick: signOut }, 'Sign out'));

    if (message) { error.textContent = message; error.hidden = false; }
    var first = form.querySelector('input, select');
    if (first) first.focus();

    function fail(text, input) {
      error.textContent = text;
      error.hidden = false;
      submit.disabled = false;
      submit.textContent = submitLabels[mode];
      if (input) input.focus();
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (submit.disabled) return;
      error.hidden = true;
      var v = {};
      Object.keys(inputs).forEach(function (k) { v[k] = inputs[k].value.trim(); });
      if (v.full_name !== undefined) v.full_name = v.full_name.replace(/\s+/g, ' ');
      if (v.username !== undefined) v.username = v.username.toLowerCase();

      if (inputs.full_name && (v.full_name.length < 3 || !NAME.test(v.full_name))) return fail('Enter your first and last name.', inputs.full_name);
      if (inputs.username && !USERNAME.test(v.username)) return fail('A username is 3 to 20 lowercase letters, numbers or _.', inputs.username);
      if (inputs.role && !v.role) return fail('Choose what describes you.', inputs.role);
      if (inputs.email && !EMAIL.test(v.email)) return fail('Enter your email address.', inputs.email);
      if (inputs.password && mode !== 'signin' && inputs.password.value.length < 8) return fail('A password needs at least 8 characters.', inputs.password);
      if (inputs.password && !inputs.password.value) return fail('Enter your password.', inputs.password);
      if (!client) return fail('Couldn’t reach the account service. Reload the page and try again.');

      submit.disabled = true;
      submit.textContent = 'One moment…';
      var go;
      if (mode === 'signup' || mode === 'profile') {
        go = result(client.rpc('username_taken', { name: v.username })).then(function (taken) {
          if (taken) throw new Error('That username is taken. Try another.');
          if (mode === 'profile') {
            return result(client.from('profiles').insert({ id: state.user.id, full_name: v.full_name, username: v.username, role: v.role }))
              .then(function () { var u = state.user; state.user = null; return signedIn(u); });
          }
          return result(client.auth.signUp({
            email: v.email,
            password: inputs.password.value,
            options: { data: { full_name: v.full_name, username: v.username, role: v.role }, emailRedirectTo: here() }
          })).then(function (data) {
            // With email confirmation on, an address that already has an account gets an answer without identities.
            if (data && data.user && Array.isArray(data.user.identities) && !data.user.identities.length) {
              throw new Error('There’s already an account with this email. Sign in instead.');
            }
            if (data && data.session) return signedIn(data.session.user);
            // there is an account now (to confirm): coming back, this browser starts at Sign in
            try { localStorage.setItem(KNOWN, '1'); } catch (e) { /* not important */ }
            showGate('check', 'We sent a link to ' + v.email + '. Open it to confirm your address; then you’re signed in. (It can take a minute, and may land in spam.)');
          });
        });
      } else if (mode === 'signin') {
        go = result(client.auth.signInWithPassword({ email: v.email, password: inputs.password.value }))
          .then(function (data) { return signedIn(data.user || (data.session && data.session.user)); });
      } else if (mode === 'forgot') {
        go = result(client.auth.resetPasswordForEmail(v.email, { redirectTo: here() })).then(function () {
          showGate('check', 'If there’s an account for ' + v.email + ', we sent it a link to choose a new password.');
        });
      } else if (mode === 'reset') {
        go = result(client.auth.updateUser({ password: inputs.password.value })).then(function (data) {
          recovering = false;
          return signedIn(data.user);
        });
      }
      go.catch(function (err) { if (gate && gate.contains(form)) fail(err.message); });
    });
  }

  /* ------------------------------------------------------------------ the account button */

  var button = null, menu = null, countBadge = null, openCount = 0;

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/);
    var a = Array.from(parts[0] || '?')[0] || '?';
    var b = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : '';
    return (a + (b || '')).toUpperCase();
  }

  function removeHeaderButton() {
    closeMenu();
    if (button) { button.remove(); button = null; }
  }

  function addHeaderButton() {
    if (button || !state.profile) return;
    var after = document.querySelector('.theme-toggle') || document.querySelector('.site-nav, .site-tabs, .bh-nav');
    if (!after) {
      // signed in before the header was parsed (a slow script above it): once the page is all there
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addHeaderButton);
      return;
    }
    button = el('button', {
      type: 'button', class: 'acct-button', 'aria-haspopup': 'true', 'aria-expanded': 'false',
      'aria-label': 'Account: ' + state.profile.full_name, title: state.profile.full_name,
      onclick: function (e) { e.stopPropagation(); menu ? closeMenu() : openMenu(); }
    }, el('span', { class: 'acct-initials', text: initials(state.profile.full_name) }));
    countBadge = el('span', { class: 'acct-badge', hidden: true });
    button.append(countBadge);
    after.insertAdjacentElement('afterend', button);
    showCount();
  }
  // theme.js adds its button when the page is parsed; keep ours after it
  document.addEventListener('DOMContentLoaded', function () {
    if (button && document.querySelector('.theme-toggle') && button.previousElementSibling !== document.querySelector('.theme-toggle')) {
      document.querySelector('.theme-toggle').insertAdjacentElement('afterend', button);
    }
  });

  function showCount() {
    if (!countBadge) return;
    countBadge.hidden = !(state.moderator && openCount);
    countBadge.textContent = openCount > 9 ? '9+' : String(openCount);
  }
  function refreshCount() {
    return listSuggestions().then(function (rows) { openCount = rows.length; showCount(); return rows; }, function () { return []; });
  }
  // the badge, on every page: only the ids, not the folders the suggestions carry
  function countOpen() {
    return needClient().then(function (c) {
      return result(c.from('suggestions').select('id').eq('status', 'open'));
    }).then(function (rows) { openCount = (rows || []).length; showCount(); }, function () { /* the badge waits for the next page */ });
  }

  function closeMenu() {
    if (!menu) return;
    menu.remove();
    menu = null;
    if (button) button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', outside, true);
    document.removeEventListener('keydown', escape, true);
    window.removeEventListener('resize', closeMenu);
  }
  function outside(e) { if (menu && !menu.contains(e.target) && e.target !== button && !button.contains(e.target)) closeMenu(); }
  function escape(e) { if (e.key === 'Escape') { closeMenu(); if (button) button.focus(); e.stopPropagation(); } }

  var ROLES = { student: 'Student', teacher: 'Teacher or coach', other: '' };
  function openMenu() {
    var p = state.profile;
    var r = button.getBoundingClientRect();
    menu = el('div', { class: 'acct-menu', role: 'menu' },
      el('div', { class: 'acct-who' },
        el('strong', { text: p.full_name }),
        el('span', { text: '@' + p.username + (ROLES[p.role] ? ' · ' + ROLES[p.role] : '') }),
        el('span', { class: 'acct-email', text: state.user.email || '' })),
      state.moderator && el('button', { type: 'button', role: 'menuitem', onclick: function () { closeMenu(); openSuggestions(); } },
        'Suggestions' + (openCount ? ' (' + openCount + ')' : '')),
      el('button', { type: 'button', role: 'menuitem', onclick: function () { closeMenu(); signOut(); } }, 'Sign out'));
    document.body.appendChild(menu);
    var w = menu.offsetWidth;
    menu.style.top = Math.round(r.bottom + 8) + 'px';
    menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(r.right - w))) + 'px';
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', closeMenu);     // placed under the button once: a new size would leave it behind
    var first = menu.querySelector('button');
    if (first) first.focus();
  }

  /* ------------------------------------------------------------------ moderators: the suggestions */

  function listSuggestions() {
    return needClient().then(function (c) {
      return result(c.from('suggestions').select('*').eq('status', 'open').order('created_at', { ascending: true }));
    }).then(function (rows) { return rows || []; });
  }

  // Accepting a suggested folder puts a copy of it in Curated (or Public) under its author's name. If the copy
  // went in but marking the suggestion failed, pressing Accept again only marks it: the copy isn't added twice.
  // Accepting a suggested folder copies it in, then marks the suggestion. If the marking failed after the copy
  // went in, Accept again only marks it, and Decline first takes that copy down again.
  function resolve(s, accept) {
    return needClient().then(function (c) {
      var first = accept && s.folder && s.kind !== 'change' && !s.added
        ? result(c.from('shared_folders').insert({ space: s.space, shelf: s.kind === 'public' ? 'public' : 'curated', folder: s.folder, owner: s.author }).select('id'))
          .then(function (rows) { s.added = (rows && rows[0] && rows[0].id) || true; emit('shared'); })
        : !accept && typeof s.added === 'string'
          ? result(c.from('shared_folders').delete().eq('id', s.added).select('id'))   // nothing left (taken down already) is fine
            .then(function () { s.added = false; emit('shared'); })
          : Promise.resolve();
      return first.then(function () {
        // the rows it changed: one the database's rules don't let you change is left as it was, without an error
        return result(c.from('suggestions').update({ status: accept ? 'accepted' : 'declined' }).eq('id', s.id).select('id'));
      }).then(function (rows) {
        if (!rows || !rows.length) throw new Error('This suggestion couldn’t be marked: your account may no longer be a moderator. Reload the page to see.');
      });
    });
  }

  var KIND = { curated: 'For Curated', change: 'A change to Curated', public: 'For Public' };
  var SPACE = { lessons: 'Lessons', teaching: 'Teaching' };

  function when(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function openSuggestions() {
    var dialog = el('dialog', { class: 'acct-dialog', 'aria-labelledby': 'acct-sugg-title' });
    var list = el('div', { class: 'acct-sugg-list' }, el('p', { class: 'acct-quiet', text: 'Loading…' }));
    dialog.append(
      el('div', { class: 'acct-dialog-head' },
        el('h2', { id: 'acct-sugg-title', text: 'Suggestions' }),
        el('button', { type: 'button', class: 'acct-close', 'aria-label': 'Close', onclick: function () { dialog.close(); } }, '×')),
      list);
    dialog.addEventListener('close', function () { dialog.remove(); });
    document.body.appendChild(dialog);
    dialog.showModal();

    listSuggestions().then(function (rows) {
      openCount = rows.length;
      showCount();
      list.replaceChildren();
      if (!rows.length) { list.append(el('p', { class: 'acct-quiet', text: 'Nothing waiting. New suggestions show up here.' })); return; }
      rows.forEach(function (s) { list.append(card(s)); });
    }, function (err) {
      // not "nothing waiting": there may well be some
      list.replaceChildren(el('p', { class: 'acct-quiet', role: 'alert', text: 'The suggestions couldn’t be loaded. ' + err.message }));
    });

    function card(s) {
      var items = s.folder && Array.isArray(s.folder.items) ? s.folder.items : [];
      var status = el('p', { class: 'acct-error', role: 'alert', hidden: true });
      var acceptLabel = s.kind === 'change' || !s.folder ? 'Mark done' : (s.kind === 'public' ? 'Add to Public' : 'Add to Curated');
      var node = el('article', { class: 'acct-sugg' },
        el('p', { class: 'acct-sugg-kind', text: KIND[s.kind] + ' · ' + SPACE[s.space] + (s.target ? ' · “' + s.target + '”' : '') }),
        el('p', { class: 'acct-sugg-from', text: [s.author_name + ' (@' + s.author_username + ')', s.author_email, when(s.created_at)].filter(Boolean).join(' · ') }),
        s.message && el('p', { class: 'acct-sugg-message', text: s.message }),
        s.folder && el('details', { class: 'acct-sugg-folder' },
          el('summary', { text: (s.folder.name || 'Untitled folder') + ' · ' + items.length + (items.length === 1 ? ' item' : ' items') }),
          el('ul', {}, items.slice(0, 50).map(function (it) { return el('li', { text: (it && it.title) || 'Untitled' }); }))),
        status);
      var buttons = el('div', { class: 'acct-sugg-actions' });
      [[acceptLabel, true], ['Decline', false]].forEach(function (b) {
        buttons.append(el('button', {
          type: 'button', class: b[1] ? 'acct-submit acct-small' : 'acct-plain',
          onclick: function () {
            buttons.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
            status.hidden = true;
            resolve(s, b[1]).then(function () {
              node.remove();
              openCount = Math.max(0, openCount - 1);
              showCount();
              if (!list.querySelector('.acct-sugg')) list.append(el('p', { class: 'acct-quiet', text: 'Nothing waiting. New suggestions show up here.' }));
            }, function (err) {
              status.textContent = err.message;
              status.hidden = false;
              buttons.querySelectorAll('button').forEach(function (x) { x.disabled = false; });
            });
          }
        }, b[0]));
      });
      node.append(buttons);
      return node;
    }
  }
})();
