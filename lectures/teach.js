// The teacher page: upload a lecture, follow its render, and manage the lectures on the website.
// Everything happens through GitHub: an upload is a commit to the repository, which starts the Lectures
// workflow (.github/workflows/lectures.yml); this page then follows that run.

import { GitHub, GitHubError } from './github.js';
import { inspectLecture, unpackBundle, readMeta, planUpload, exportLecture, exportable, readTemplate, fillTemplate, lectureClass,
         slugify, LECTURES_DIR, SLUG_RE } from './lecture-file.js';
import { loadBank, allTopics, LEVELS, ROUNDS, roundOf } from '../problemset/problems.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const BRANCH = 'main';                 // the workflow publishes from main only
const QUALITIES = [['l', '480p'], ['m', '720p'], ['h', '1080p'], ['p', '1440p']];
const QUALITY_NAME = { l: '480p', m: '720p', h: '1080p', p: '1440p' };
const QUALITY_KEY = { '480p': 'l', '720p': 'm', '1080p': 'h', '1440p': 'p' };
const POLL_MS = 4000;

let gh = null;
let me = null;
let repoFiles = [];      // every file in the repository: [{path, sha}]
let lectures = [];       // [{slug, meta, problem}]
let status = {};         // the website's status.json: what each lecture's last render did
let statusRead = false;  // was status.json read? (if not, nothing is known about what is on the website)
let watch = null;        // the run this page is following
let pollTimer = 0;
let picked = null;       // {info, files, name} of the chosen lecture file, or {template} for a new lecture
let slugTyped = false;   // the folder name was typed, so a new title no longer changes it

// ------------------------------------------------------------------------------------------- helpers
const store = {
  get(k) { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; } },
  // Where it was kept: 'local', 'session' (asked for, or because this browser would not keep it longer: its
  // storage is full or switched off) or '' (not at all).
  set(k, v, keep = true) {
    if (keep) {
      try { localStorage.setItem(k, v); return 'local'; } catch { /* full or off */ }
      try { localStorage.removeItem(k); } catch { /* off */ }   // an older value there would be read first
    }
    try { sessionStorage.setItem(k, v); return 'session'; } catch { return ''; }
  },
  drop(k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch { /* off */ } },
  kept(k) { try { return localStorage.getItem(k) !== null; } catch { return false; } },
};

function say(id, text, kind = '') {
  const el = $(id);
  el.textContent = text || '';
  el.className = `message ${kind}`;
  el.hidden = !text;
}

const qualityKey = q => QUALITY_KEY[q] || q || 'm';

function qualityPicker(name, value) {
  return `<div class="segmented" role="radiogroup" aria-label="Quality">${QUALITIES.map(([k, label]) =>
    `<label><input type="radio" name="${name}" value="${k}"${k === value ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div>`;
}

function chosenQuality(root, name) {
  const r = root.querySelector(`input[name="${name}"]:checked`);
  return r ? r.value : 'm';
}

function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// "2026-12-20 18:54 UTC" (as status.json writes it) -> "3 h ago"
function utcAgo(text) {
  const t = Date.parse(String(text).replace(' UTC', 'Z').replace(' ', 'T'));
  return Number.isFinite(t) ? ago(new Date(t).toISOString()) : text;
}

const mb = bytes => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;

function clock(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function defaultRepo() {
  const host = location.hostname;
  if (!host.endsWith('.github.io')) return '';
  const owner = host.slice(0, -'.github.io'.length);
  const first = location.pathname.split('/').filter(Boolean)[0];
  // owner.github.io serves lectures/ at the top; a project site serves /<repo>/lectures/
  const repo = first && first !== 'lectures' && !first.includes('.') ? first : host;
  return `${owner}/${repo}`;
}

// --------------------------------------------------------------------------------------------- access
async function connect(token, repoFull, keep, quiet = false) {
  const m = /^([\w.-]+)\/([\w.-]+)$/.exec(repoFull.trim());
  if (!m) { say('access-msg', 'Enter the repository as owner/name.', 'bad'); return; }
  if (!token) { say('access-msg', 'Paste a GitHub token first.', 'bad'); return; }
  const api = LOCAL ? ($('api').value.trim() || 'https://api.github.com') : 'https://api.github.com';
  const client = new GitHub({ token, owner: m[1], repo: m[2], api });
  $('connect').disabled = true;
  if (!quiet) say('access-msg', 'Checking the token…');
  try {
    const user = await client.user();
    const repo = await client.repository();
    if (!repo.permissions || !repo.permissions.push) {
      throw new GitHubError(`${user.login} can see ${repoFull} but cannot push to it, so this page cannot change the website.`, 403);
    }
    gh = client;
    me = user;
    client.onUnauthorized = () => { if (gh === client) tokenRejected(); };
    store.drop('lectures.token');
    const kept = store.set('lectures.token', token, keep);
    store.set('lectures.repo', repoFull.trim());
    if (LOCAL) store.set('lectures.api', api);
    $('token').value = '';
    say('access-msg', '');
    showSignedIn(repoFull.trim());
    checkSetup(kept === (keep ? 'local' : 'session') ? '' : kept
      ? 'This browser could not remember the sign-in on this computer (its storage is full or switched off), so it lasts until this tab is closed.'
      : 'This browser is not keeping the sign-in (its storage is full or switched off), so it lasts until this page is reloaded or left.');
    await refresh();
    resumeWatch();
  } catch (e) {
    say('access-msg', e.message, 'bad');
  } finally {
    $('connect').disabled = false;
  }
}

function showSignedIn(repoFull) {
  $('signed-out').hidden = true;
  $('signed-in').hidden = false;
  $('who').textContent = `Signed in as ${me.login}`;
  $('where').textContent = `publishing to ${repoFull} (${BRANCH})`;
  for (const id of ['add', 'lectures', 'runs-panel']) $(id).hidden = false;
}

function disconnect() {
  store.drop('lectures.token');
  clearTimeout(pollTimer);
  gh = null;
  me = null;
  $('signed-out').hidden = false;
  $('signed-in').hidden = true;
  for (const id of ['add', 'lectures', 'runs-panel']) $(id).hidden = true;
  say('setup-msg', '');
}

// GitHub stopped accepting the token after it had been accepted (it expired or was revoked): back to the
// sign-in form, saying why, instead of every button failing with the same message.
function tokenRejected() {
  disconnect();
  say('access-msg', 'GitHub no longer accepts this token: it may have expired or been revoked. Paste a new one to carry on.', 'bad');
  $('token').focus();
}

// Warn about the one-time GitHub settings the website needs (after `first`, a warning of the page's own).
async function checkSetup(first = '') {
  const problems = first ? [first] : [];
  try {
    await gh.workflow();
  } catch (e) {
    if (e.status === 404) problems.push('The Lectures workflow is not on the main branch yet, so uploads will not be rendered. Merge the branch that adds it into main first.');
  }
  try {
    const pages = await gh.pages();
    if (pages.build_type && pages.build_type !== 'workflow') {
      problems.push('GitHub Pages still publishes straight from a branch, so rendered lectures will not appear. In the repository, open Settings → Pages and set Source to “GitHub Actions”.');
    }
  } catch (e) {
    if (e.status === 404) problems.push('GitHub Pages is not switched on for this repository. Open Settings → Pages and set Source to “GitHub Actions”.');
  }
  say('setup-msg', problems.join(' '), 'bad');
}

// ------------------------------------------------------------------------------------------- lectures
async function loadLectures() {
  repoFiles = await gh.files(BRANCH);
  const metas = repoFiles.filter(f => new RegExp(`^${LECTURES_DIR}/[^/_][^/]*/meta\\.json$`).test(f.path));
  lectures = await Promise.all(metas.map(async f => {
    const slug = f.path.split('/')[2];
    try {
      const meta = JSON.parse(await gh.text(f.sha));
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new SyntaxError('not an object');
      return { slug, meta };
    } catch (e) {
      if (e instanceof GitHubError) throw e;
      return { slug, meta: {}, problem: 'Its meta.json cannot be read.', unreadable: true };
    }
  }));
  lectures.sort((a, b) => String(a.meta.title || a.slug).localeCompare(String(b.meta.title || b.slug)));
}

async function loadStatus() {
  try {
    const r = await fetch(`status.json?t=${Date.now()}`, { cache: 'no-store' });
    status = r.ok ? (await r.json()).lectures || {} : {};
    statusRead = r.ok;
  } catch {
    status = {};
    statusRead = false;
  }
}

function stateOf(lec) {
  const st = status[lec.slug];
  if (lec.problem) return { cls: 'problem', text: 'Problem', note: lec.problem };
  if (watch && !watch.done && watch.slugs.includes(lec.slug)) return { cls: 'rendering', text: 'Rendering…' };
  if (!lec.meta.website) {
    return { cls: 'hidden', text: 'No', note: st && st.live ? 'until the website is next built' : '' };
  }
  if (!st || st.state === 'hidden') return { cls: 'waiting', text: 'Waiting to render' };
  if (st.state === 'published') return { cls: 'published', text: 'Yes', note: st.rendered_at ? `rendered ${utcAgo(st.rendered_at)}` : '', live: true };
  if (st.state === 'failed') {
    return { cls: 'failed', text: st.live ? 'Yes, older version' : 'Render failed',
             note: st.live ? 'the newest render failed' : '', error: st.error, live: st.live };
  }
  if (st.state === 'problem') return { cls: 'problem', text: 'Problem', error: st.error };
  return { cls: 'waiting', text: st.live ? 'Yes, update waiting' : 'Waiting to render', live: st.live };
}

function drawLectures() {
  // An open Edit or Problems form stays open through a redraw (a run ending, Refresh, Render again), with what
  // was typed in it. Details, errors and messages close: what they show may have changed.
  const kept = [...$('lec-rows').querySelectorAll('tr.edit-row, tr.problems-row')]
    .filter(x => !x.querySelector('.message.bad'))
    .map(x => [x.previousElementSibling && x.previousElementSibling.dataset.slug, x]);
  if (!lectures.length) {
    $('lec-rows').innerHTML = '<tr><td colspan="4" class="help">No lectures in the repository yet.</td></tr>';
    return;
  }
  $('lec-rows').innerHTML = lectures.map(lec => {
    const st = stateOf(lec);
    const title = esc(lec.meta.title || lec.slug);
    const q = qualityKey(lec.meta.web_quality);
    const onSite = Boolean(lec.meta.website) && !lec.problem;
    return `<tr data-slug="${esc(lec.slug)}">
      <td class="t">${st.live ? `<a href="./?lecture=${encodeURIComponent(lec.slug)}">${title}</a>` : title}<span class="slug">${esc(lec.slug)}</span></td>
      <td>${esc(QUALITY_NAME[q] || q)}</td>
      <td><span class="state ${st.cls}">${esc(st.text)}</span>${st.note ? `<span class="state-note">${esc(st.note)}</span>` : ''}${st.error ? '<button class="btn-quiet" type="button" data-act="error" style="padding-left:0">Show error</button>' : ''}</td>
      <td class="actions">
        <button class="btn-quiet" type="button" data-act="render"${onSite ? '' : ' disabled title="Only lectures on the website are rendered"'}>Render again</button>
        <button class="btn-quiet" type="button" data-act="details">Details</button>
        <button class="btn-quiet" type="button" data-act="edit">Edit</button>
        <button class="btn-quiet" type="button" data-act="problems">Problems${Array.isArray(lec.meta.problems) && lec.meta.problems.length ? ` (${lec.meta.problems.length})` : ''}</button>
        <button class="btn-quiet danger" type="button" data-act="delete">Delete</button>
      </td>
    </tr>`;
  }).join('');
  for (const [slug, x] of kept) {
    const row = [...$('lec-rows').querySelectorAll('tr[data-slug]')].find(r => r.dataset.slug === slug);
    if (row) { row.classList.add('editing'); row.after(x); }
  }
}

function closeExtraRows() {
  for (const r of $('lec-rows').querySelectorAll('tr.extra')) r.remove();
  for (const r of $('lec-rows').querySelectorAll('tr.editing')) r.classList.remove('editing');
}

function showError(row, lec) {
  const open = row.nextElementSibling && row.nextElementSibling.classList.contains('error-row');
  closeExtraRows();
  if (open) return;
  const extra = document.createElement('tr');
  extra.className = 'extra error-row';
  extra.innerHTML = `<td colspan="4" class="edit-cell"><pre class="log">${esc(stateOf(lec).error)}</pre></td>`;
  row.after(extra);
}

// Is the extra row under `row` the one of this kind (edit-row, problems-row, details-row)?
const shows = (row, kind) => row.classList.contains('editing') && row.nextElementSibling
  && row.nextElementSibling.classList.contains(kind);

// Edit and Problems change only their own fields, on meta.json as it is on GitHub when they save: a change made
// since this page read it (problems added from the Lessons or Problemset tab, say) is kept.
async function freshMeta(lec) {
  const path = `${LECTURES_DIR}/${lec.slug}/meta.json`;
  const f = (await gh.files(BRANCH)).find(x => x.path === path);
  if (!f) throw new Error(`${path} is not in the repository any more. Press Refresh.`);
  try {
    const meta = JSON.parse(await gh.text(f.sha));
    if (meta && typeof meta === 'object' && !Array.isArray(meta)) return meta;
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  throw new Error(`${path} on GitHub can’t be read any more, so it was left alone. Fix it on GitHub, then press Refresh.`);
}

// Edit and Problems save the whole meta.json from what was read: with an unreadable one that would replace it
// with an incomplete file (no "scene"), so they explain instead.
function refuseUnreadable(row, lec, kind) {
  row.classList.add('editing');
  const extra = document.createElement('tr');
  extra.className = `extra ${kind}`;
  const url = `https://github.com/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/edit/${BRANCH}/${LECTURES_DIR}/${lec.slug}/meta.json`;
  extra.innerHTML = `<td colspan="4" class="edit-cell"><div class="edit-box"><p class="message bad" style="margin: 0">Its meta.json can’t be read, so saving here would replace it with an incomplete one. <a href="${esc(url)}" target="_blank" rel="noopener">Fix meta.json on GitHub</a>, then press Refresh.</p></div></td>`;
  row.after(extra);
}

function showEdit(row, lec) {
  const open = shows(row, 'edit-row');
  closeExtraRows();
  if (open) return;
  if (lec.unreadable) { refuseUnreadable(row, lec, 'edit-row'); return; }
  const m = lec.meta;
  row.classList.add('editing');
  const extra = document.createElement('tr');
  extra.className = 'extra edit-row';
  extra.innerHTML = `<td colspan="4" class="edit-cell"><div class="edit-box">
    <div class="cols">
      <label class="field"><span>Title</span><input type="text" data-k="title" value="${esc(m.title || '')}"></label>
      <label class="field"><span>Author</span><input type="text" data-k="author" value="${esc(m.author || '')}"></label>
    </div>
    <label class="field"><span>Description</span><textarea rows="2" data-k="description">${esc(m.description || '')}</textarea></label>
    <div class="row" style="margin-bottom: 14px; gap: 18px">
      ${qualityPicker(`q-${lec.slug}`, qualityKey(m.web_quality))}
      <label class="check"><input type="checkbox" data-k="website"${m.website ? ' checked' : ''}> Show on the website</label>
    </div>
    <div class="row" style="margin-bottom: 12px">
      <button class="btn" type="button" data-act="save">Save</button>
      <button class="btn-quiet" type="button" data-act="cancel">Cancel</button>
      <span class="help">A new title or description needs no new render; a new quality does.</span>
    </div>
  </div></td>`;
  row.after(extra);
  extra.querySelector('input').focus();
  extra.querySelector('[data-act="cancel"]').onclick = closeExtraRows;
  extra.querySelector('[data-act="save"]').onclick = async e => {
    const get = k => extra.querySelector(`[data-k="${k}"]`);
    const edits = {
      title: get('title').value.trim() || lec.slug,
      author: get('author').value.trim(),
      description: get('description').value.trim(),
      web_quality: chosenQuality(extra, `q-${lec.slug}`),
      website: get('website').checked,
    };
    e.target.disabled = true;
    try {
      const before = await freshMeta(lec);
      const meta = { ...before, ...edits };
      const made = await gh.commit(BRANCH, new Map([[`${LECTURES_DIR}/${lec.slug}/meta.json`, JSON.stringify(meta, null, 2) + '\n']]),
        `Edit lecture details: ${meta.title}`);
      closeExtraRows();
      // a new title or description is applied without rendering; a new quality, or coming back on, renders
      const renders = meta.website && (!before.website || meta.web_quality !== qualityKey(before.web_quality));
      follow({ kind: 'push', sha: made.sha, slugs: renders ? [lec.slug] : [], label: `Updating “${meta.title}”` });
      await refresh();
    } catch (err) {
      say('lec-msg', err.message, 'bad');
      e.target.disabled = false;
    }
  };
}

// ------------------------------------------------------------------------------------- practice problems
// A lecture's meta.json lists its problems from the bank (problems/), each pinned to a section or to the whole
// lecture: "problems": [{"id": "...", "section": 3 | null}].  Students find them on the Problemset tab and at the
// end of each section in the player.  Saving needs no new render.
let bankCache = null;

async function bankProblems() {
  if (!bankCache) bankCache = loadBank(new URL('../problems/bank.json', location.href)).then(d => new Map(d.problems.map(p => [p.id, p])));
  try {
    return await bankCache;
  } catch (e) {
    bankCache = null;
    throw e;
  }
}

// The lecture's manifest.json on the website, or null.  Not asked for when status.json says the lecture is not
// on the website (asking would only log a 404), but asked for when status.json could not be read.
async function manifestOf(lec) {
  if (statusRead && !(status[lec.slug] && status[lec.slug].live)) return null;
  const r = await fetch(`rendered/${encodeURIComponent(lec.slug)}/manifest.json`, { cache: 'no-cache' });
  return r.ok ? r.json() : null;
}

async function showProblems(row, lec) {
  const open = shows(row, 'problems-row');
  closeExtraRows();
  if (open) return;
  if (lec.unreadable) { refuseUnreadable(row, lec, 'problems-row'); return; }
  row.classList.add('editing');
  const extra = document.createElement('tr');
  extra.className = 'extra problems-row';
  extra.innerHTML = '<td colspan="4" class="edit-cell"><div class="edit-box"><p class="help" style="margin: 0 0 12px">Loading the problem bank…</p></div></td>';
  row.after(extra);
  let bank;
  let current;
  let beats = [];
  try {
    // the list as it is on GitHub now, not as at the last Refresh: problems attached since (from the Problemset
    // or Lessons tab) are in it, so Save doesn't take them out
    [bank, current] = await Promise.all([bankProblems(), freshMeta(lec)]);
  } catch (e) {
    extra.querySelector('.edit-box').innerHTML = `<p class="message bad" style="margin: 0 0 12px">${esc(e.message)}</p>`;
    return;
  }
  try {
    const man = await manifestOf(lec);
    if (man) beats = man.beats || [];
  } catch { /* not rendered yet: problems can still go with the whole lecture */ }
  if (!extra.isConnected) return;
  const problemList = meta => (Array.isArray(meta.problems) ? meta.problems : [])
    .map(x => (typeof x === 'string' ? { id: x, section: null } : { id: x && x.id, section: Number.isInteger(x && x.section) ? x.section : null }))
    .filter(x => typeof x.id === 'string');
  let list = problemList(current);
  const opened = JSON.stringify(list);
  const topics = allTopics([...bank.values()]);
  extra.querySelector('td').innerHTML = `<div class="edit-box attach">
    <p class="help" style="margin: 0 0 12px">Students see these on the <a href="../problemset/?lecture=${encodeURIComponent(lec.slug)}">Problemset tab</a>, and in the player at the end of the section each one is pinned to. To write new problems, use the Problemset tab in Edit mode.${beats.length ? '' : ' Sections can be chosen once the lecture has been rendered.'}</p>
    <ol class="attached"></ol>
    <div class="attach-find">
      <input type="search" placeholder="Find a problem by name or number" aria-label="Find a problem in the bank">
      <select aria-label="Topic"><option value="">Every topic</option>${topics.map(t => `<option>${esc(t)}</option>`).join('')}</select>
    </div>
    <ul class="bank-list"></ul>
    <div class="row" style="margin: 14px 0 12px">
      <button class="btn" type="button" data-act="save-problems">Save</button>
      <button class="btn-quiet" type="button" data-act="cancel">Cancel</button>
      <span class="help">Saving needs no new render.</span>
    </div>
  </div>`;
  const box = extra.querySelector('.attach');
  const sectionPicker = (x, k) => `<select data-k="${k}" aria-label="Section">
      <option value=""${x.section === null ? ' selected' : ''}>The whole lecture</option>
      ${beats.map(b => `<option value="${b.index}"${b.index === x.section ? ' selected' : ''}>After “${esc(b.title)}”</option>`).join('')}
      ${x.section !== null && !beats.some(b => b.index === x.section) ? `<option value="${x.section}" selected>Section ${x.section + 1}</option>` : ''}
    </select>`;
  const draw = () => {
    box.querySelector('.attached').innerHTML = list.map((x, k) => {
      const p = bank.get(x.id);
      return `<li>
        <span class="t">${p ? `${p.number ? `${p.number}. ` : ''}${esc(p.title)}` : `<code>${esc(x.id)}</code> <span class="help">not on the website yet</span>`}${p ? `<span class="slug">${esc(ROUNDS[roundOf(p)])} · ${esc(LEVELS[p.difficulty])} · ${esc(p.topics.join(', '))}</span>` : ''}</span>
        ${sectionPicker(x, k)}
        <span class="moves">
          <button class="btn-quiet" type="button" data-move="${k}" data-by="-1" aria-label="Move up"${k === 0 ? ' disabled' : ''}>↑</button>
          <button class="btn-quiet" type="button" data-move="${k}" data-by="1" aria-label="Move down"${k === list.length - 1 ? ' disabled' : ''}>↓</button>
          <button class="btn-quiet danger" type="button" data-drop="${k}">Remove</button>
        </span>
      </li>`;
    }).join('') || '<li class="help">No problems yet. Find some below.</li>';
    const q = box.querySelector('.attach-find input').value.trim().toLowerCase();
    const t = box.querySelector('.attach-find select').value;
    const have = new Set(list.map(x => x.id));
    const found = [...bank.values()].filter(p => !have.has(p.id) && (!t || p.topics.includes(t))
      && (!q || String(p.number) === q || `${p.title}\n${p.statement}\n${p.topics.join(' ')}`.toLowerCase().includes(q)))
      .sort((a, b) => roundOf(a) - roundOf(b) || a.difficulty - b.difficulty || a.title.localeCompare(b.title));
    box.querySelector('.bank-list').innerHTML = found.slice(0, 40).map(p => `<li>
        <span class="t">${p.number ? `${p.number}. ` : ''}${esc(p.title)}<span class="slug">${esc(ROUNDS[roundOf(p)])} · ${esc(LEVELS[p.difficulty])} · ${esc(p.topics.join(', '))}${p.status === 'approved' ? '' : ' · answer not checked yet'}</span></span>
        <button class="btn-quiet bordered" type="button" data-add="${esc(p.id)}">Attach</button>
      </li>`).join('') + (found.length > 40 ? `<li class="help">and ${found.length - 40} more: narrow the search.</li>` : '')
      || '<li class="help">Nothing in the bank matches.</li>';
  };
  draw();
  box.querySelector('.attach-find input').addEventListener('input', draw);
  box.querySelector('.attach-find select').addEventListener('change', draw);
  box.addEventListener('change', e => {
    if (e.target.dataset.k !== undefined) list[Number(e.target.dataset.k)].section = e.target.value === '' ? null : Number(e.target.value);
  });
  box.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.add) { list.push({ id: b.dataset.add, section: null }); draw(); return; }
    if (b.dataset.drop !== undefined) { list.splice(Number(b.dataset.drop), 1); draw(); return; }
    if (b.dataset.move !== undefined) {
      const i = Number(b.dataset.move);
      const j = i + Number(b.dataset.by);
      [list[i], list[j]] = [list[j], list[i]];
      draw();
      const again = box.querySelector(`[data-move="${j}"][data-by="${b.dataset.by}"]`);
      if (again && !again.disabled) again.focus();
      return;
    }
    if (b.dataset.act === 'cancel') { closeExtraRows(); return; }
    if (b.dataset.act !== 'save-problems') return;
    b.disabled = true;
    try {
      const fresh = await freshMeta(lec);
      if (JSON.stringify(problemList(fresh)) !== opened) {
        say('lec-msg', 'This lecture’s problems were changed on GitHub since you opened them (from the Problemset or Lessons tab, or by another teacher), so yours were not saved. Press Cancel, then open Problems again to see the new list.', 'bad');
        b.disabled = false;
        return;
      }
      const meta = { ...fresh, problems: list.map(x => ({ id: x.id, section: x.section })) };
      const made = await gh.commit(BRANCH, new Map([[`${LECTURES_DIR}/${lec.slug}/meta.json`, JSON.stringify(meta, null, 2) + '\n']]),
        `Practice problems for: ${meta.title || lec.slug}`);
      closeExtraRows();
      follow({ kind: 'push', sha: made.sha, slugs: [], label: `Updating the problems of “${meta.title || lec.slug}”` });
      await refresh();
    } catch (err) {
      say('lec-msg', err.message, 'bad');
      b.disabled = false;
    }
  });
}

// ------------------------------------------------------------------------------- details, check, draft, export
// What Manim Teaching's render window does besides rendering, done by GitHub: Check builds every scene without
// rendering (mode: check), Draft renders some sections into a download (mode: draft); neither changes the website.
// Export packs the lecture into one .py file, as the desktop app's Export… does.

const sceneNames = meta => (Array.isArray(meta.scenes) && meta.scenes.length ? meta.scenes : [meta.scene]).filter(s => typeof s === 'string' && s);

// The sections of a lecture, in order: from its last render, or else read from the self.beat("Title", ...) lines
// of its lecture.py.  [] when neither says.
async function sectionsOf(lec, man) {
  if (man && Array.isArray(man.beats) && man.beats.length) return man.beats.map(b => String(b.title || ''));
  const f = repoFiles.find(x => x.path === `${LECTURES_DIR}/${lec.slug}/lecture.py`);
  if (!f || sceneNames(lec.meta).length > 1) return [];
  const code = await gh.text(f.sha);
  return [...code.matchAll(/^\s*self\.beat\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')/gm)].map(m => m[1] ?? m[2]);
}

function factsLine(lec, man) {
  const st = status[lec.slug] || {};
  const facts = [];
  const scenes = sceneNames(lec.meta);
  facts.push(scenes.length > 1 ? `${scenes.length} scenes` : scenes.length ? `scene ${scenes[0]}` : 'no scene named in meta.json');
  if (man && st.live) {
    facts.push(`${man.beats.length} section${man.beats.length === 1 ? '' : 's'}`, `${man.slides.length} slides`);
    facts.push(`${clock(1000 * man.slides.reduce((t, x) => t + (x.duration || 0), 0))} long`);
    const variants = Object.entries(man.variants || {});
    const bytes = st.bytes || variants.reduce((t, [, v]) => t + (v.bytes || 0), 0);
    if (variants.length) facts.push(`${mb(bytes)} at ${variants.map(([k]) => k).join(', ')}`);
    if (st.rendered_at) facts.push(`rendered ${utcAgo(st.rendered_at)}${st.seconds ? ` in ${Math.max(1, Math.round(st.seconds / 60))} min` : ''}`);
  } else {
    facts.push('not on the website yet');
  }
  return facts.join(' · ');
}

async function showDetails(row, lec) {
  const open = shows(row, 'details-row');
  closeExtraRows();
  if (open) return;
  row.classList.add('editing');
  const extra = document.createElement('tr');
  extra.className = 'extra details-row';
  extra.innerHTML = '<td colspan="4" class="edit-cell"><div class="edit-box"><p class="help" style="margin: 0 0 12px">Loading…</p></div></td>';
  row.after(extra);
  let man = null;
  let sections = [];
  try { man = await manifestOf(lec); } catch { /* not rendered: the facts say so */ }
  try { sections = await sectionsOf(lec, man); } catch { /* a field to type them in instead */ }
  if (!extra.isConnected) return;
  const slug = esc(lec.slug);
  const scenes = sceneNames(lec.meta);
  extra.querySelector('td').innerHTML = `<div class="edit-box tools">
    <p class="help facts">${esc(factsLine(lec, man))}</p>
    <div class="tool">
      <span class="field-label">Check</span>
      <p class="help">Runs every scene without rendering anything, to find mistakes in a minute or two instead of waiting for a whole render.</p>
      <div class="row"><button class="btn-quiet bordered" type="button" data-act="check">Check the lecture</button></div>
    </div>
    <div class="tool">
      <span class="field-label">Draft</span>
      <p class="help">Renders some ${scenes.length > 1 ? 'scenes' : 'sections'} at a low quality, to look at before the real render. The website does not change: the video is a download on GitHub, kept for 7 days.</p>
      ${scenes.length > 1 ? `<div class="row picks" role="group" aria-label="Scenes">${scenes.map(s =>
        `<label class="check"><input type="checkbox" data-scene="${esc(s)}"> ${esc(s)}</label>`).join('')}</div>` : sections.length ? `<div class="row picks" role="group" aria-label="Sections">${sections.map((t, i) =>
        `<label class="check"><input type="checkbox" data-beat="${i}"> ${i + 1}. ${esc(t || `Section ${i + 1}`)}</label>`).join('')}</div>` :
        `<label class="field"><span>Sections</span><input type="text" class="mono" data-k="beats" placeholder="e.g. 0,2" spellcheck="false" autocomplete="off"><small>Numbers separated by commas; the first section is 0.</small></label>`}
      <div class="row">
        ${qualityPicker(`dq-${slug}`, 'l')}
        <button class="btn-quiet bordered" type="button" data-act="draft">Render a draft</button>
      </div>
      <p class="help">${scenes.length > 1 ? 'With no scene ticked, every scene is drafted.' : 'With no section ticked, the whole lecture is drafted.'}</p>
    </div>
    <div class="tool">
      <span class="field-label">Export</span>
      <p class="help">One .py file with the lecture and its files, to open in the Manim Teaching desktop app (<b>Import lecture…</b>) or to upload to another copy of this site.</p>
      <div class="row"><button class="btn-quiet bordered" type="button" data-act="export">Download as one .py file</button></div>
    </div>
    <p class="message" data-msg hidden></p>
    <div class="row" style="margin: 14px 0 12px"><button class="btn-quiet" type="button" data-act="close">Close</button></div>
  </div>`;
  const box = extra.querySelector('.tools');
  const msg = (text, kind = '') => {
    const el = box.querySelector('[data-msg]');
    el.textContent = text;
    el.className = `message ${kind}`;
    el.hidden = !text;
  };
  box.addEventListener('click', async e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    e.stopPropagation();
    msg('');
    if (b.dataset.act === 'close') { closeExtraRows(); return; }
    if (b.dataset.act === 'export') { await exportOne(lec, b, msg); return; }
    const inputs = { lecture: lec.slug, mode: b.dataset.act };
    const title = lec.meta.title || lec.slug;
    let label = `Checking “${title}”`;
    if (b.dataset.act === 'draft') {
      const ticked = sel => [...box.querySelectorAll(sel)].filter(x => x.checked);
      const field = box.querySelector('[data-k="beats"]');
      let beats = ticked('[data-beat]').map(x => x.dataset.beat).join(',');
      if (field) {
        beats = field.value.replace(/\s+/g, '');
        if (beats && !/^\d{1,4}(,\d{1,4})*$/.test(beats)) { msg('Sections are numbers separated by commas, like 0,2.', 'bad'); field.focus(); return; }
      }
      const picked = ticked('[data-scene]').map(x => x.dataset.scene);
      Object.assign(inputs, { beats, scenes: picked.join(','), quality: chosenQuality(box, `dq-${lec.slug}`) });
      const part = picked.length ? `${picked.length === 1 ? 'scene' : 'scenes'} ${picked.join(', ')}` :
        beats ? `section${beats.includes(',') ? 's' : ''} ${beats.split(',').map(n => Number(n) + 1).join(', ')}` : '';
      label = `Draft of “${title}”${part ? `, ${part}` : ''}`;
    }
    b.disabled = true;
    try {
      await gh.dispatch(BRANCH, inputs);
      follow({ kind: 'dispatch', mode: inputs.mode, tool: lec.slug, slugs: [], label });
      msg(`Started. GitHub's progress is shown under “Add a lecture” at the top of the page${inputs.mode === 'draft' ? ', with the download when it is ready' : ''}.`);
      showRunBox();
    } catch (err) {
      msg(err.status === 422 && /input/i.test(err.message)
        ? 'The Lectures workflow on the main branch has no Check or Draft yet. Merge the branch that adds them into main first.'
        : err.message, 'bad');
    } finally {
      b.disabled = false;
    }
  });
}

// The lecture's folder, and the support packages its meta.json "requires", read from GitHub -> one .py file.
async function exportOne(lec, button, msg) {
  if (typeof CompressionStream === 'undefined') { msg('This browser cannot pack files. Use a recent Chrome, Edge, Firefox or Safari.', 'bad'); return; }
  button.disabled = true;
  try {
    // The lecture as it is on GitHub now, not as this page last read it: a change made since (on GitHub, or
    // problems attached from the Problemset or Lessons) is in the export.
    msg('Reading the lecture from GitHub…');
    const all = await gh.files(BRANCH);
    const metaFile = all.find(f => f.path === `${LECTURES_DIR}/${lec.slug}/meta.json`);
    const read = metaFile ? readMeta(await gh.bytes(metaFile.sha)) : {};
    const meta = Object.keys(read).length ? read : lec.meta;
    const folders = [lec.slug, ...(Array.isArray(meta.requires) ? meta.requires : [])
      .filter(p => typeof p === 'string' && /^[A-Za-z_][\w]*$/.test(p))];
    const wanted = all.filter(f => folders.some(d => f.path.startsWith(`${LECTURES_DIR}/${d}/`))
      && exportable(f.path.slice(LECTURES_DIR.length + 1).split('/').slice(1).join('/')))
      .sort((a, b) => (a.path < b.path ? -1 : 1));
    if (!wanted.some(f => f.path === `${LECTURES_DIR}/${lec.slug}/lecture.py`)) {
      msg(`${LECTURES_DIR}/${lec.slug} has no lecture.py to export.`, 'bad');
      return;
    }
    const files = new Map();
    let done = 0;
    const queue = [...wanted];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        files.set(f.path.slice(LECTURES_DIR.length + 1), await gh.bytes(f.sha));
        msg(`Reading file ${++done} of ${wanted.length}…`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, wanted.length) }, worker));
    const ordered = new Map(wanted.map(f => f.path.slice(LECTURES_DIR.length + 1)).map(rel => [rel, files.get(rel)]));
    const name = `${lec.slug}.lecture.py`;
    const text = await exportLecture(lec.slug, meta, ordered, name);
    const url = URL.createObjectURL(new Blob([text], { type: 'text/x-python' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    msg(`Saved ${name}: ${ordered.size} file${ordered.size === 1 ? '' : 's'}.`, 'good');
  } catch (e) {
    msg(e.message, 'bad');
  } finally {
    button.disabled = false;
  }
}

// The run box is at the top of the page: bring it into view when a run starts from further down.
function showRunBox() {
  const box = $('run');
  const r = box.getBoundingClientRect();
  if (r.top < 0 || r.top > innerHeight - 80) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// The button is off while GitHub is asked: a second click (a double click) would queue the same render again, to
// run after this one.
async function renderAgain(lec, button) {
  button.disabled = true;
  try {
    await gh.dispatch(BRANCH, { lecture: lec.slug, force: 'true' });
    follow({ kind: 'dispatch', slugs: [lec.slug], label: `Rendering “${lec.meta.title || lec.slug}” again` });
    drawLectures();
    showRunBox();
  } catch (e) {
    say('lec-msg', e.message, 'bad');
    button.disabled = false;
  }
}

// Off once confirmed, until the commit is made (the row then goes) or fails: a second click would ask again and
// make a second commit.
async function remove(lec, button) {
  const title = lec.meta.title || lec.slug;
  if (!confirm(`Delete “${title}”?\n\nThis removes ${LECTURES_DIR}/${lec.slug} from the repository and takes the lecture off the website. The repository's history keeps a copy of the code.`)) return;
  button.disabled = true;
  try {
    const made = await gh.commit(BRANCH, new Map(), `Delete lecture: ${title}`, { replace: [`${LECTURES_DIR}/${lec.slug}`] });
    if (made) follow({ kind: 'push', sha: made.sha, slugs: [], label: `Taking “${title}” off the website` });
    await refresh();
  } catch (e) {
    say('lec-msg', e.message, 'bad');
    button.disabled = false;
  }
}

// ----------------------------------------------------------------------------------------------- runs
async function drawRuns() {
  let runs = [];
  try {
    runs = await gh.runs({ per_page: '6' });
  } catch (e) {
    $('runs').innerHTML = `<li><span class="what">${esc(e.status === 404 ? 'The Lectures workflow is not on the main branch yet.' : e.message)}</span></li>`;
    return;
  }
  if (!runs.length) {
    $('runs').innerHTML = '<li><span class="what">Nothing has run yet.</span></li>';
    return;
  }
  $('runs').innerHTML = runs.map(r => {
    const s = r.status !== 'completed' ? ['running', '•', 'running'] :
      r.conclusion === 'success' ? ['done', '✓', 'done'] :
      r.conclusion === 'cancelled' || r.conclusion === 'skipped' ? ['skipped', '–', 'stopped'] : ['failed', '✕', 'failed'];
    const manual = r.event === 'workflow_dispatch';
    const title = manual ? (TOOL_TITLE.test(r.display_title || '') ? r.display_title : 'Render again') : r.display_title;
    const why = r.head_branch === BRANCH ? '' : `branch ${r.head_branch}`;
    return `<li class="${s[0]}"><span class="state ${s[0] === 'done' ? 'published' : s[0] === 'failed' ? 'failed' : s[0] === 'running' ? 'rendering' : 'hidden'}">${esc(s[2])}</span>
      <span class="what">${esc(title)}${why ? ` <span class="help">· ${esc(why)}</span>` : ''}</span>
      <span class="when">${esc(ago(r.created_at))}</span>
      <a href="${esc(r.html_url)}" target="_blank" rel="noopener">Details</a></li>`;
  }).join('');
}

async function refresh() {
  $('refresh').disabled = true;
  say('lec-msg', '');
  try {
    await Promise.all([loadLectures(), loadStatus()]);
    drawLectures();
    if (picked) slugNote();
    await drawRuns();
  } catch (e) {
    say('lec-msg', e.message, 'bad');
  } finally {
    $('refresh').disabled = false;
  }
}

// -------------------------------------------------------------------------------- following one run
// A check or a draft is a manual run named "Check <slug>" or "Draft of <slug>" (the workflow's run-name).
const TOOL_TITLE = /^(Check|Draft of) /;
const isTool = w => w.mode === 'check' || w.mode === 'draft';
const toolTitle = w => `${w.mode === 'check' ? 'Check' : 'Draft of'} ${w.tool}`;

function follow(w) {
  watch = { since: Date.now(), done: false, ...w };
  saveWatch();
  poll();
}

function resumeWatch() {
  try {
    const w = JSON.parse(sessionStorage.getItem('lectures.watch') || 'null');
    if (w && !w.done) { watch = w; poll(); }
  } catch { /* nothing to resume */ }
}

// Runs this page has already followed: never taken again for a new manual run. Also kept in memory, for when
// the browser's storage is switched off.
let followedHere = [];
function followed() {
  try { return JSON.parse(sessionStorage.getItem('lectures.followed') || 'null') ?? followedHere; } catch { return followedHere; }
}

// Kept for this tab only, so a reload carries on following the run. With storage switched off the run is
// still followed; only a reload forgets it.
function saveWatch() {
  store.set('lectures.watch', JSON.stringify(watch), false);
}

async function findRun(w) {
  if (w.runId) return gh.run(w.runId);
  let runs;
  if (w.kind === 'push') {
    runs = (await gh.runs({ head_sha: w.sha })).filter(r => r.event === 'push');
  } else {
    // a manual run has no commit of its own: take the first one started after the click
    runs = (await gh.runs({ event: 'workflow_dispatch', branch: BRANCH }))
      .filter(r => Date.parse(r.created_at) >= w.since - 60000 && (!me || !r.actor || r.actor.login === me.login)
                   && !followed().includes(r.id)
                   && (isTool(w) ? r.display_title === toolTitle(w) : !TOOL_TITLE.test(r.display_title || '')));
  }
  runs.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const run = runs[0];
  if (run && watch === w) {
    w.runId = run.id;
    saveWatch();
    followedHere = [...followed(), run.id].slice(-20);
    store.set('lectures.followed', JSON.stringify(followedHere), false);
  }
  return run;
}

const jobName = j => j.name.replace(/\$\{\{.*?\}\}/g, '').trim();

function jobLine(j) {
  let cls = 'queued', mark = '○', sub = '', time = '';
  if (j.status === 'completed') {
    if (j.conclusion === 'success') { cls = 'done'; mark = '✓'; }
    else if (j.conclusion === 'skipped') { cls = 'skipped'; mark = '–'; sub = jobName(j) === 'Render' ? 'nothing changed' : 'skipped'; }
    else if (j.conclusion === 'cancelled') { cls = 'skipped'; mark = '–'; sub = 'stopped'; }
    else { cls = 'failed'; mark = '✕'; }
  } else if (j.status === 'in_progress') {
    cls = 'running'; mark = '•';
    const step = (j.steps || []).find(s => s.status === 'in_progress');
    if (step) sub = step.name;
  }
  if (j.started_at && cls !== 'skipped' && cls !== 'queued') {
    time = clock((j.completed_at ? Date.parse(j.completed_at) : Date.now()) - Date.parse(j.started_at));
  }
  return `<li class="${cls}"><span class="mark">${mark}</span><span>${esc(jobName(j))}${sub ? ` <span class="sub">· ${esc(sub)}</span>` : ''}</span><span class="t">${time}</span></li>`;
}

// Close shows once the run has ended, and while it can't be followed (GitHub hasn't started it after 1½ minutes, or
// keeps failing to answer): otherwise the page would follow it for good, even after a reload.
function drawRun(w, run, jobs, detail, stuck = false) {
  const box = $('run');
  box.hidden = false;
  const end = run && run.status === 'completed' ? Date.parse(run.updated_at) : Date.now();
  const start = run && run.run_started_at ? Date.parse(run.run_started_at) : w.since;
  // a check or a draft skips the render, build and publish jobs (which wait, queued, until the plan is made):
  // only what it does is listed
  const shown = isTool(w) ? jobs.filter(j => j.conclusion !== 'skipped'
    && (TOOL_TITLE.test(jobName(j)) || !['queued', 'waiting', 'pending'].includes(j.status))) : jobs;
  const lines = shown.length ? shown.map(jobLine).join('') :
    '<li class="running"><span class="mark">•</span><span>Waiting for GitHub to start…</span><span class="t"></span></li>';
  box.innerHTML = `<div class="run-head"><b>${esc(w.label)}</b><span class="time">${clock(end - start)}</span>
      ${run ? `<a href="${esc(run.html_url)}" target="_blank" rel="noopener">Details on GitHub</a>` : ''}</div>
    <ul class="steps">${lines}</ul>${detail || ''}
    ${w.done || stuck ? '<div class="row" style="margin-top: 10px"><button class="btn-quiet bordered" type="button" id="run-close">Close</button></div>' : ''}`;
  const close = $('run-close');
  if (close) {
    close.onclick = () => {
      box.hidden = true;
      clearTimeout(pollTimer);
      const was = watch;
      watch = null;
      store.drop('lectures.watch');
      if (was && !was.done) drawLectures();   // its lectures no longer say Rendering…
    };
  }
}

async function failureNotes(jobs) {
  const out = [];
  for (const j of jobs.filter(x => x.conclusion === 'failure' || x.conclusion === 'timed_out')) {
    let text = '';
    try {
      const notes = await gh.annotations(j.id);
      text = notes.filter(a => a.annotation_level === 'failure').map(a => a.message).join('\n\n');
    } catch { /* fall back to the link */ }
    if (j.conclusion === 'timed_out') text = text || 'It ran out of time.';
    out.push({ job: j, text });
  }
  return out;
}

async function toolOutcome(w, run, jobs) {
  if (run.conclusion === 'success' && w.mode === 'check') {
    const job = jobs.find(j => jobName(j).startsWith('Check'));
    let note = null;
    try { note = job ? (await gh.annotations(job.id)).find(a => a.annotation_level === 'notice') : null; } catch { /* the plain words below */ }
    return `<p class="message good">${note ? `${esc(note.title)}. ${esc(note.message)}` : 'The lecture builds: every scene ran without an error.'}</p>`;
  }
  if (run.conclusion === 'success') {
    let art = null;
    try { art = (await gh.artifacts(run.id)).find(a => a.name === `draft-${w.tool}` && !a.expired); } catch { /* the link to the run instead */ }
    if (!art) return '<p class="message">The draft rendered, but its download could not be found here. It is under <b>Artifacts</b> on the run’s GitHub page.</p>';
    return `<p class="message good">The draft is ready: <a href="${esc(`${run.html_url}/artifacts/${art.id}`)}" target="_blank" rel="noopener">download it</a> (${mb(art.size_in_bytes)}, a .zip with the video). GitHub keeps it for 7 days, and asks you to sign in to download it.</p>`;
  }
  if (run.conclusion === 'cancelled') return '<p class="message">This run was stopped.</p>';
  const notes = (await failureNotes(jobs)).filter(n => n.text);
  const what = w.mode === 'check' ? 'The check found a problem.' : 'The draft did not render.';
  return `<p class="message bad">${what}${notes.length ? '' : ' The details are on GitHub.'}</p>${notes.map(n => `<pre class="log">${esc(n.text)}</pre>`).join('')}`;
}

async function outcome(w, run, jobs) {
  if (isTool(w)) return toolOutcome(w, run, jobs);
  const renderJobs = jobs.filter(j => jobName(j).startsWith('Render'));
  const rendered = renderJobs.some(j => j.conclusion === 'success');
  if (run.conclusion === 'success') {
    const links = w.slugs.map(s => `<a href="./?lecture=${encodeURIComponent(s)}">Open the lecture</a>`).join(' · ');
    if (w.slugs.length && !rendered) {
      return '<p class="message">Nothing needed rendering: the lecture is the same as its last render. ' +
             'Use “Render again” in the list below to render it anyway.</p>';
    }
    return `<p class="message good">Done. The website can take a minute to show the change.${links ? ` ${links}` : ''}</p>`;
  }
  if (run.conclusion === 'cancelled') {
    return '<p class="message">This run was stopped or replaced by a newer one. The newer run renders whatever is still out of date.</p>';
  }
  let html = '';
  for (const { job: j, text: said } of await failureNotes(jobs)) {
    const what = jobName(j).startsWith('Render') ? `${jobName(j)} failed` : `“${jobName(j)}” failed`;
    const text = j.conclusion === 'timed_out' && said === 'It ran out of time.' ? 'It ran out of time (3 hours).' : said;
    html += `<p class="message bad">${esc(what)}.${text ? '' : ' The details are on GitHub.'}</p>${text ? `<pre class="log">${esc(text)}</pre>` : ''}`;
  }
  if (!html) html = `<p class="message bad">The run ended without finishing (${esc(run.conclusion || 'unknown')}). The details are on GitHub.</p>`;
  if (rendered || renderJobs.some(j => j.conclusion === 'failure')) {
    html += '<p class="message">A lecture whose render fails keeps its last good version on the website.</p>';
  }
  return html;
}

// Every await below re-checks that the page still follows the same run: closing the box or starting
// another render while a request is under way must not let the old run's answer land on the new one.
async function poll() {
  clearTimeout(pollTimer);
  const w = watch;
  if (!w || !gh) return;
  try {
    const run = await findRun(w);
    if (watch !== w) return;
    if (!run) {
      const late = Date.now() - w.since > 90000;
      drawRun(w, null, [], late ? '<p class="message bad">GitHub has not started the render after 1½ minutes. Actions may be switched off for this repository, or the Lectures workflow is not on the main branch.</p>' : '', late);
      pollTimer = setTimeout(poll, POLL_MS);
      return;
    }
    const jobs = await gh.jobs(run.id);
    if (watch !== w) return;
    if (run.status === 'completed') {
      const detail = await outcome(w, run, jobs);
      if (watch !== w) return;
      w.done = true;
      saveWatch();
      drawRun(w, run, jobs, detail);
      await refresh();
      return;
    }
    drawRun(w, run, jobs, '');
    pollTimer = setTimeout(poll, POLL_MS);
  } catch (e) {
    if (watch !== w) return;
    drawRun(w, null, [], `<p class="message bad">${esc(e.message)} Trying again…</p>`, true);
    pollTimer = setTimeout(poll, 10000);
  }
}

// ---------------------------------------------------------------------------------------------- upload
function slugNote() {
  const slug = $('f-slug').value.trim();
  const make = picked && picked.template ? 'Create and render' : 'Upload and render';
  const exists = lectures.some(l => l.slug === slug) || repoFiles.some(f => f.path.startsWith(`${LECTURES_DIR}/${slug}/`));
  let text = 'Lower case letters, digits and _. It names the lecture\'s folder and its web address.';
  let bad = false;
  if (!slug) bad = true;     // nothing typed yet: no warning, but nothing to upload to either
  else if (!SLUG_RE.test(slug)) { text = 'Use lower case letters, digits and _, starting with a letter.'; bad = true; }
  else if (exists) text = 'A lecture with this folder name exists: uploading replaces it.';
  $('slug-note').textContent = text;
  $('slug-note').style.color = bad && slug ? 'var(--danger)' : exists ? 'var(--accent)' : '';
  $('upload').disabled = bad;
  $('upload').textContent = exists ? 'Replace and render' : make;
}

async function pick(file) {
  if (!file) return;
  picked = null;
  $('upload-form').hidden = true;
  say('add-msg', '');
  try {
    // anything but a .py file is refused by its name, before it is read: a video dropped by mistake is not loaded
    const info = inspectLecture(file.name, file.name.toLowerCase().endsWith('.py') ? await file.text() : '');
    let files = null;
    let meta = {};
    if (info.kind === 'bundle') {
      files = await unpackBundle(info);
      const m = files.get(`${info.originalSlug}/meta.json`);
      if (m) meta = readMeta(m);
    }
    const old = (lectures.find(l => l.slug === info.slug) || {}).meta || {};
    picked = { info, files, name: file.name };
    slugTyped = true;
    $('file-what').innerHTML = `<b>${esc(file.name)}</b> · ${info.kind === 'single'
      ? `lecture class ${esc(info.scenes[0])}` : `exported lecture, ${files.size} file${files.size === 1 ? '' : 's'}`}`;
    $('f-title').value = meta.title || info.title || old.title || '';
    $('f-slug').value = info.slug;
    $('f-author').value = meta.author || info.author || old.author || '';
    $('f-desc').value = meta.description || old.description || '';
    $('f-quality').innerHTML = qualityPicker('f-q', qualityKey(meta.web_quality || old.web_quality || 'm'));
    slugNote();
    $('upload-form').hidden = false;
    $('f-title').focus();
  } catch (e) {
    $('file-what').textContent = 'or drop a .py file here';
    say('add-msg', e.message, 'bad');
  }
  $('file').value = '';
}

// Manim Teaching's new-lecture template, read from the repository's manim-teaching/tools/scaffold.py.
async function startFromTemplate() {
  const b = $('from-template');
  b.disabled = true;
  say('add-msg', '');
  try {
    const f = repoFiles.find(x => x.path === 'manim-teaching/tools/scaffold.py');
    if (!f) throw new Error('The repository has no manim-teaching/tools/scaffold.py to take the template from.');
    picked = { template: readTemplate(await gh.text(f.sha)) };
    slugTyped = false;
    $('file-what').innerHTML = '<b>A new lecture</b> from the template, with a title page and one more section to fill in';
    for (const id of ['f-title', 'f-slug', 'f-desc']) $(id).value = '';
    $('f-author').value = (me && me.name) || '';
    $('f-quality').innerHTML = qualityPicker('f-q', 'm');
    slugNote();
    $('upload-form').hidden = false;
    $('f-title').focus();
  } catch (e) {
    say('add-msg', e.message, 'bad');
  } finally {
    b.disabled = false;
  }
}

function cancelUpload() {
  picked = null;
  $('upload-form').hidden = true;
  $('file-what').textContent = 'or drop a .py file here';
  say('add-msg', '');
}

// The meta.json of the lecture an upload replaces, as it is on GitHub now: {} when it is gone or can't be read.
async function replacedMeta(slug) {
  const path = `${LECTURES_DIR}/${slug}/meta.json`;
  const f = (await gh.files(BRANCH)).find(x => x.path === path);
  if (!f) return {};
  try {
    const meta = JSON.parse(await gh.text(f.sha));
    return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : {};
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;   // GitHub's own errors say what happened
    return {};
  }
}

async function upload() {
  if (!picked) return;
  const form = {
    slug: $('f-slug').value.trim(),
    title: $('f-title').value.trim() || $('f-slug').value.trim(),
    author: $('f-author').value.trim(),
    description: $('f-desc').value.trim(),
    quality: chosenQuality($('f-quality'), 'f-q'),
  };
  if (!SLUG_RE.test(form.slug)) return;
  $('upload').disabled = true;
  try {
    const info = picked.template
      ? { kind: 'single', scenes: [lectureClass(form.slug)], text: fillTemplate(picked.template, form) }
      : picked.info;
    const fresh = Boolean(picked.template);
    const existing = new Set(repoFiles.map(f => f.path));
    let plan = planUpload(info, picked.files, form, existing);
    const replacing = plan.replace.length > 0;
    if (replacing && !confirm(`Replace the lecture in ${LECTURES_DIR}/${form.slug}?\n\nIts files are replaced by this upload; its practice problems stay. The repository's history keeps the old ones.`)) {
      $('upload').disabled = false;
      return;
    }
    say('add-msg', 'Uploading…');
    if (replacing) plan = planUpload(info, picked.files, form, existing, await replacedMeta(form.slug));
    const made = await gh.commit(BRANCH, plan.changes, `${replacing ? 'Update' : 'Add'} lecture: ${form.title}`, {
      replace: plan.replace,
      onProgress: (k, total) => { if (total > 3) say('add-msg', `Uploading file ${k} of ${total}…`); },
    });
    const kept = plan.kept.length ? ` It uses ${[...new Set(plan.kept.map(p => p.split('/')[2]))].join(', ')}, which the repository already has; that was left as it is.` : '';
    cancelUpload();
    say('add-msg', `Uploaded to ${LECTURES_DIR}/${form.slug}.${kept}`, 'good');
    if (fresh) {
      const edit = `https://github.com/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/edit/${BRANCH}/${LECTURES_DIR}/${form.slug}/lecture.py`;
      $('add-msg').innerHTML = `Made ${esc(`${LECTURES_DIR}/${form.slug}`)} from the template. Write the lecture in <a href="${esc(edit)}" target="_blank" rel="noopener">its lecture.py on GitHub</a>; each change you commit there renders it again.`;
    }
    follow({ kind: 'push', sha: made.sha, slugs: [form.slug], label: `Rendering “${form.title}”` });
    await refresh();
  } catch (e) {
    say('add-msg', e.message, 'bad');
  } finally {
    $('upload').disabled = false;
  }
}

// ------------------------------------------------------------------------------------------------ start
function start() {
  $('repo').value = store.get('lectures.repo') || defaultRepo();
  if (LOCAL) {
    $('api-field').hidden = false;
    $('api').value = store.get('lectures.api') || '';
  }
  $('remember').checked = store.kept('lectures.token');
  $('connect').onclick = () => connect($('token').value.trim(), $('repo').value, $('remember').checked);
  $('token').addEventListener('keydown', e => { if (e.key === 'Enter') $('connect').click(); });
  $('disconnect').onclick = disconnect;
  $('refresh').onclick = refresh;
  $('choose').onclick = () => $('file').click();
  $('file').onchange = () => pick($('file').files[0]);
  $('f-slug').addEventListener('input', () => { slugTyped = true; slugNote(); });
  $('f-title').addEventListener('input', () => {
    if (!picked || !picked.template || slugTyped) return;
    const title = $('f-title').value.trim();
    $('f-slug').value = title ? slugify(title) : '';
    slugNote();
  });
  $('from-template').onclick = startFromTemplate;
  $('upload').onclick = upload;
  $('cancel-upload').onclick = cancelUpload;
  const drop = $('drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('over');
    pick(e.dataTransfer.files[0]);
  });
  $('lec-rows').addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    const row = e.target.closest('tr[data-slug]');
    if (!b || !row) return;
    const lec = lectures.find(l => l.slug === row.dataset.slug);
    if (!lec) return;
    say('lec-msg', '');
    if (b.dataset.act === 'render') renderAgain(lec, b);
    else if (b.dataset.act === 'details') showDetails(row, lec);
    else if (b.dataset.act === 'edit') showEdit(row, lec);
    else if (b.dataset.act === 'problems') showProblems(row, lec);
    else if (b.dataset.act === 'delete') remove(lec, b);
    else if (b.dataset.act === 'error') showError(row, lec);
  });
  const token = store.get('lectures.token');
  if (token && $('repo').value) connect(token, $('repo').value, store.kept('lectures.token'), true);
}

start();
