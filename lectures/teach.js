// The teacher page: upload a lecture, follow its render, and manage the lectures on the website.
// Everything happens through GitHub: an upload is a commit to the repository, which starts the Lectures
// workflow (.github/workflows/lectures.yml); this page then follows that run.

import { GitHub, GitHubError } from './github.js';
import { inspectLecture, unpackBundle, planUpload, LECTURES_DIR, SLUG_RE } from './lecture-file.js';
import { loadBank, allTopics, LEVELS } from '../problemset/problems.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const BRANCH = 'main';                 // the workflow publishes from main only
const QUALITIES = [['l', '480p'], ['m', '720p'], ['h', '1080p']];
const QUALITY_NAME = { l: '480p', m: '720p', h: '1080p', p: '1440p' };
const QUALITY_KEY = { '480p': 'l', '720p': 'm', '1080p': 'h', '1440p': 'p' };
const POLL_MS = 4000;

let gh = null;
let me = null;
let repoFiles = [];      // every file in the repository: [{path, sha}]
let lectures = [];       // [{slug, meta, problem}]
let status = {};         // the website's status.json: what each lecture's last render did
let watch = null;        // the run this page is following
let pollTimer = 0;
let picked = null;       // {info, files, name} of the chosen lecture file

// ------------------------------------------------------------------------------------------- helpers
const store = {
  get(k) { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; } },
  set(k, v, keep = true) { try { (keep ? localStorage : sessionStorage).setItem(k, v); } catch { /* off */ } },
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
    store.drop('lectures.token');
    store.set('lectures.token', token, keep);
    store.set('lectures.repo', repoFull.trim());
    if (LOCAL) store.set('lectures.api', api);
    $('token').value = '';
    say('access-msg', '');
    showSignedIn(repoFull.trim());
    checkSetup();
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

// Warn about the one-time GitHub settings the website needs.
async function checkSetup() {
  const problems = [];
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
      return { slug, meta: {}, problem: 'Its meta.json cannot be read.' };
    }
  }));
  lectures.sort((a, b) => String(a.meta.title || a.slug).localeCompare(String(b.meta.title || b.slug)));
}

async function loadStatus() {
  try {
    const r = await fetch(`status.json?t=${Date.now()}`, { cache: 'no-store' });
    status = r.ok ? (await r.json()).lectures || {} : {};
  } catch {
    status = {};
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
        <button class="btn-quiet" type="button" data-act="edit">Edit</button>
        <button class="btn-quiet" type="button" data-act="problems">Problems${Array.isArray(lec.meta.problems) && lec.meta.problems.length ? ` (${lec.meta.problems.length})` : ''}</button>
        <button class="btn-quiet danger" type="button" data-act="delete">Delete</button>
      </td>
    </tr>`;
  }).join('');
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

function showEdit(row, lec) {
  const open = row.classList.contains('editing') && !row.nextElementSibling.classList.contains('problems-row');
  closeExtraRows();
  if (open) return;
  const m = lec.meta;
  row.classList.add('editing');
  const extra = document.createElement('tr');
  extra.className = 'extra';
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
    const meta = {
      ...m,
      title: get('title').value.trim() || lec.slug,
      author: get('author').value.trim(),
      description: get('description').value.trim(),
      web_quality: chosenQuality(extra, `q-${lec.slug}`),
      website: get('website').checked,
    };
    e.target.disabled = true;
    try {
      const made = await gh.commit(BRANCH, new Map([[`${LECTURES_DIR}/${lec.slug}/meta.json`, JSON.stringify(meta, null, 2) + '\n']]),
        `Edit lecture details: ${meta.title}`);
      closeExtraRows();
      // a new title or description is applied without rendering; a new quality, or coming back on, renders
      const renders = meta.website && (!m.website || meta.web_quality !== qualityKey(m.web_quality));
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

async function showProblems(row, lec) {
  const open = row.classList.contains('editing') && row.nextElementSibling && row.nextElementSibling.classList.contains('problems-row');
  closeExtraRows();
  if (open) return;
  row.classList.add('editing');
  const extra = document.createElement('tr');
  extra.className = 'extra problems-row';
  extra.innerHTML = '<td colspan="4" class="edit-cell"><div class="edit-box"><p class="help" style="margin: 0 0 12px">Loading the problem bank…</p></div></td>';
  row.after(extra);
  let bank;
  let beats = [];
  try {
    bank = await bankProblems();
  } catch (e) {
    extra.querySelector('.edit-box').innerHTML = `<p class="message bad" style="margin: 0 0 12px">${esc(e.message)}</p>`;
    return;
  }
  try {
    const r = await fetch(`rendered/${encodeURIComponent(lec.slug)}/manifest.json`, { cache: 'no-cache' });
    if (r.ok) beats = (await r.json()).beats || [];
  } catch { /* not rendered yet: problems can still go with the whole lecture */ }
  if (!extra.isConnected) return;
  let list = (Array.isArray(lec.meta.problems) ? lec.meta.problems : [])
    .map(x => (typeof x === 'string' ? { id: x, section: null } : { id: x && x.id, section: Number.isInteger(x && x.section) ? x.section : null }))
    .filter(x => typeof x.id === 'string');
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
        <span class="t">${p ? `${p.number ? `${p.number}. ` : ''}${esc(p.title)}` : `<code>${esc(x.id)}</code> <span class="help">not on the website yet</span>`}${p ? `<span class="slug">${esc(LEVELS[p.difficulty])} · ${esc(p.topics.join(', '))}</span>` : ''}</span>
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
      .sort((a, b) => a.difficulty - b.difficulty || a.title.localeCompare(b.title));
    box.querySelector('.bank-list').innerHTML = found.slice(0, 40).map(p => `<li>
        <span class="t">${p.number ? `${p.number}. ` : ''}${esc(p.title)}<span class="slug">${esc(LEVELS[p.difficulty])} · ${esc(p.topics.join(', '))}${p.status === 'approved' ? '' : ' · answer not checked yet'}</span></span>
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
    const meta = { ...lec.meta, problems: list.map(x => ({ id: x.id, section: x.section })) };
    b.disabled = true;
    try {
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

async function renderAgain(lec) {
  try {
    await gh.dispatch(BRANCH, { lecture: lec.slug, force: 'true' });
    follow({ kind: 'dispatch', slugs: [lec.slug], label: `Rendering “${lec.meta.title || lec.slug}” again` });
    drawLectures();
  } catch (e) {
    say('lec-msg', e.message, 'bad');
  }
}

async function remove(lec) {
  const title = lec.meta.title || lec.slug;
  if (!confirm(`Delete “${title}”?\n\nThis removes ${LECTURES_DIR}/${lec.slug} from the repository and takes the lecture off the website. The repository's history keeps a copy of the code.`)) return;
  try {
    const made = await gh.commit(BRANCH, new Map(), `Delete lecture: ${title}`, { replace: [`${LECTURES_DIR}/${lec.slug}`] });
    if (made) follow({ kind: 'push', sha: made.sha, slugs: [], label: `Taking “${title}” off the website` });
    await refresh();
  } catch (e) {
    say('lec-msg', e.message, 'bad');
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
    $('runs').innerHTML = '<li><span class="what">No renders yet.</span></li>';
    return;
  }
  $('runs').innerHTML = runs.map(r => {
    const s = r.status !== 'completed' ? ['running', '•', 'running'] :
      r.conclusion === 'success' ? ['done', '✓', 'done'] :
      r.conclusion === 'cancelled' || r.conclusion === 'skipped' ? ['skipped', '–', 'stopped'] : ['failed', '✕', 'failed'];
    const manual = r.event === 'workflow_dispatch';
    const title = manual ? 'Render again' : r.display_title;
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
function follow(w) {
  watch = { since: Date.now(), done: false, ...w };
  sessionStorage.setItem('lectures.watch', JSON.stringify(watch));
  poll();
}

function resumeWatch() {
  try {
    const w = JSON.parse(sessionStorage.getItem('lectures.watch') || 'null');
    if (w && !w.done) { watch = w; poll(); }
  } catch { /* nothing to resume */ }
}

// Runs this page has already followed: never taken again for a new manual run.
function followed() {
  try { return JSON.parse(sessionStorage.getItem('lectures.followed') || '[]'); } catch { return []; }
}

function saveWatch() {
  sessionStorage.setItem('lectures.watch', JSON.stringify(watch));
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
                   && !followed().includes(r.id));
  }
  runs.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const run = runs[0];
  if (run && watch === w) {
    w.runId = run.id;
    saveWatch();
    sessionStorage.setItem('lectures.followed', JSON.stringify([...followed(), run.id].slice(-20)));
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

function drawRun(w, run, jobs, detail) {
  const box = $('run');
  box.hidden = false;
  const end = run && run.status === 'completed' ? Date.parse(run.updated_at) : Date.now();
  const start = run && run.run_started_at ? Date.parse(run.run_started_at) : w.since;
  const lines = jobs.length ? jobs.map(jobLine).join('') :
    '<li class="running"><span class="mark">•</span><span>Waiting for GitHub to start…</span><span class="t"></span></li>';
  box.innerHTML = `<div class="run-head"><b>${esc(w.label)}</b><span class="time">${clock(end - start)}</span>
      ${run ? `<a href="${esc(run.html_url)}" target="_blank" rel="noopener">Details on GitHub</a>` : ''}</div>
    <ul class="steps">${lines}</ul>${detail || ''}
    ${w.done ? '<div class="row" style="margin-top: 10px"><button class="btn-quiet bordered" type="button" id="run-close">Close</button></div>' : ''}`;
  const close = $('run-close');
  if (close) close.onclick = () => { box.hidden = true; watch = null; sessionStorage.removeItem('lectures.watch'); };
}

async function outcome(w, run, jobs) {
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
  const bad = jobs.filter(j => j.conclusion === 'failure' || j.conclusion === 'timed_out');
  let html = '';
  for (const j of bad) {
    let text = '';
    try {
      const notes = await gh.annotations(j.id);
      text = notes.filter(a => a.annotation_level === 'failure').map(a => a.message).join('\n\n');
    } catch { /* fall back to the link */ }
    const what = jobName(j).startsWith('Render') ? `${jobName(j)} failed` : `“${jobName(j)}” failed`;
    if (j.conclusion === 'timed_out') text = text || 'It ran out of time (3 hours).';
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
      drawRun(w, null, [], late ? '<p class="message bad">GitHub has not started the render after 1½ minutes. Actions may be switched off for this repository, or the Lectures workflow is not on the main branch.</p>' : '');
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
    drawRun(w, null, [], `<p class="message bad">${esc(e.message)} Trying again…</p>`);
    pollTimer = setTimeout(poll, 10000);
  }
}

// ---------------------------------------------------------------------------------------------- upload
function slugNote() {
  const slug = $('f-slug').value.trim();
  const exists = lectures.some(l => l.slug === slug) || repoFiles.some(f => f.path.startsWith(`${LECTURES_DIR}/${slug}/`));
  let text = 'Lower case letters, digits and _. It names the lecture\'s folder and its web address.';
  let bad = false;
  if (!SLUG_RE.test(slug)) { text = 'Use lower case letters, digits and _, starting with a letter.'; bad = true; }
  else if (exists) text = 'A lecture with this folder name exists: uploading replaces it.';
  $('slug-note').textContent = text;
  $('slug-note').style.color = bad ? 'var(--danger)' : exists ? 'var(--accent)' : '';
  $('upload').disabled = bad;
  $('upload').textContent = exists ? 'Replace and render' : 'Upload and render';
}

async function pick(file) {
  if (!file) return;
  picked = null;
  $('upload-form').hidden = true;
  say('add-msg', '');
  try {
    const info = inspectLecture(file.name, await file.text());
    let files = null;
    let meta = {};
    if (info.kind === 'bundle') {
      files = await unpackBundle(info);
      const m = files.get(`${info.originalSlug}/meta.json`);
      if (m) { try { meta = JSON.parse(new TextDecoder().decode(m)); } catch { meta = {}; } }
    }
    const old = (lectures.find(l => l.slug === info.slug) || {}).meta || {};
    picked = { info, files, name: file.name };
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

function cancelUpload() {
  picked = null;
  $('upload-form').hidden = true;
  $('file-what').textContent = 'or drop a .py file here';
  say('add-msg', '');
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
    const plan = planUpload(picked.info, picked.files, form, new Set(repoFiles.map(f => f.path)));
    const replacing = plan.replace.length > 0;
    if (replacing && !confirm(`Replace the lecture in ${LECTURES_DIR}/${form.slug}?\n\nIts files are replaced by this upload. The repository's history keeps the old ones.`)) {
      $('upload').disabled = false;
      return;
    }
    say('add-msg', 'Uploading…');
    const made = await gh.commit(BRANCH, plan.changes, `${replacing ? 'Update' : 'Add'} lecture: ${form.title}`, {
      replace: plan.replace,
      onProgress: (k, total) => { if (total > 3) say('add-msg', `Uploading file ${k} of ${total}…`); },
    });
    const kept = plan.kept.length ? ` It uses ${[...new Set(plan.kept.map(p => p.split('/')[2]))].join(', ')}, which the repository already has; that was left as it is.` : '';
    cancelUpload();
    say('add-msg', `Uploaded to ${LECTURES_DIR}/${form.slug}.${kept}`, 'good');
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
  $('f-slug').addEventListener('input', slugNote);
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
    if (b.dataset.act === 'render') renderAgain(lec);
    else if (b.dataset.act === 'edit') showEdit(row, lec);
    else if (b.dataset.act === 'problems') showProblems(row, lec);
    else if (b.dataset.act === 'delete') remove(lec);
    else if (b.dataset.act === 'error') showError(row, lec);
  });
  const token = store.get('lectures.token');
  if (token && $('repo').value) connect(token, $('repo').value, store.kept('lectures.token'), true);
}

start();
