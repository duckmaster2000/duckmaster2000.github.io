// The Problemset tab: folders and lists of problems, a page for every problem, and the problems of a lecture.
//
//   ./                     the folders
//   ?p=1001                problem 1001's page (your own problems: ?p=<id>)
//   ?folder=c-<id>         a class folder (problemset/folders.json, the same for everyone)
//   ?folder=m-<id>         one of your own folders (kept in this browser)
//   ?folder=s-<id>         a folder shared with everyone (accounts, js/account.js): Curated or Public
//   ?all  [&round=&topic=&level=&type=&q=&unsolved=1]   the whole bank, filtered
//   ?lecture=<slug>        the problems attached to a lecture, by section, then related ones  (#s<section>)
//   ?set=<id>,<id>&title=  a given list, such as the problems missed in a test
//   ?python                an editor for any Python code (ide.js)
//   ?p=1001&embed=1        only the problem, inside a lesson on the Lessons tab (js/app.js)
//
// The folders come in two parts. Curated: the class folders, and folders the moderators accepted; anyone can
// suggest one ("Suggest to add"). Public: folders people with an account added themselves ("+ Add to Public").
// Edit mode (folders and problems of one's own, which stay in this browser) is for moderators only for now; on a
// copy of the site without accounts, anyone has it.  A teacher signed in on
// the Teacher page can also change the class folders, the bank and which problems a lecture has: those changes
// are commits to the repository.

import {
  TYPES, LEVELS, ROUNDS, roundOf, SOURCES, loadBank, loadLectures, lectureManifest, allTopics, problemError,
  checkPart, partPlaceholder, isCoding, markdown, solutionHTML, progress, pageHref, pageKey, keptClassFolders, siteClassFolders, isOnline, hostOf,
} from './problems.js';
import { FREE, makeIde, fillSamples, fillSolution, solutionBox } from './ide.js';
import { editorHTML, wireEditor, readEditor, slugOf } from './editor.js';
import { wireCodingForm } from './coding-form.js';
import { BRANCH, findTeacher as askForTeacher, changeLecture as commitLecture } from './teacher.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WS_KEY = 'prep.problemset.v1';
const UI_KEY = 'prep.problemset.ui';
const LIST_KEY = 'prep.problemset.list';   // the list a problem page was opened from: its Back, Previous and Next
const DRAFT_KEY = 'prep.problemset.draft'; // a coding problem that is being written, until it is saved
const RELATED = 6;
const embed = new URLSearchParams(location.search).get('embed') === '1';

let bank = new Map();          // the published problems, by id
let classFolders = [];         // [{id, name, problems}] as published, or as the teacher is changing them
let inBuild = [];              // the class folders published with the site (problemset/folders.json)
let published = [];            // the class folders as published, for Discard
let classDirty = false;        // the teacher changed the class folders and has not published yet
let classVersion = null;       // with accounts: the version of the moderators' class folders shown (0: none yet)
let ws = { folders: [], mine: {} };
let lectures = [];
let editing = false;           // Edit mode is on: it was chosen (editChosen), and this person may edit (mayEdit)
let editChosen = false;
let teacher = null;            // {gh, repo} once a Teacher-page sign-in is found and allowed to push
let teacherChecked = false;
const cards = new Map();       // what has been typed and shown on each problem: id -> state
let showAllRelated = false;
let listShown = null;          // the list on screen: {url, title, ids}
const ACCOUNT = window.PREP_ACCOUNT || { configured: false };
let shared = [];               // folders shared with everyone: [{id, name, problems, shelf, owner, author}]
let sharedState = 'idle';      // 'idle' | 'loading' | 'ok' | 'failed'
const PROBLEM_REF = /^[a-z0-9][a-z0-9-]{0,79}$/;

// ------------------------------------------------------------------------------------------- storage
const store = {
  get(k) { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};

// What can't be read is left out, but not lost: before the next save writes over it, the saved text is kept
// aside under WS_KEY + '.unreadable' (a damaged copy, or a problem that a newer version of the page checks more
// strictly), as the Lessons tab does with its workspace.
function loadWorkspace() {
  const text = store.get(WS_KEY);
  let raw = null;
  let dropped = false;
  try { raw = JSON.parse(text || 'null'); } catch { dropped = true; }
  const out = { folders: [], mine: {} };
  if (raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) { dropped = true; raw = null; }
  if (raw) {
    for (const [id, p] of Object.entries(raw.mine && typeof raw.mine === 'object' ? raw.mine : {})) {
      if (id.startsWith('my-') && p && p.number === undefined && !problemError(p, id)) out.mine[id] = p;
      else dropped = true;
    }
    for (const f of Array.isArray(raw.folders) ? raw.folders : []) {
      if (!f || typeof f.id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(f.id) || typeof f.name !== 'string') { dropped = true; continue; }
      const problems = Array.isArray(f.problems) ? f.problems : [];
      if (problems.some(x => typeof x !== 'string')) dropped = true;
      out.folders.push({ id: f.id, name: f.name.slice(0, 80), problems: problems.filter(x => typeof x === 'string') });
    }
  }
  if (dropped) store.set(WS_KEY + '.unreadable', text);
  return out;
}

const NOT_SAVED = 'This browser would not save the change (its storage is full or switched off).';

// False when the browser wouldn't keep it; the warning is shown at once.
function saveWorkspace() {
  if (store.set(WS_KEY, JSON.stringify(ws))) return true;
  flash(NOT_SAVED, 'bad');
  return false;
}

// The message after a change, which must not cover the warning when the browser didn't keep the change.
function flashSaved(kept, text, kind = 'good') {
  flash(kept ? text : `${text} ${NOT_SAVED}`, kept ? kind : 'bad');
}

// ws.mine is a plain object: an id from the address such as "toString" must not find its built-in methods
const isMine = id => Object.prototype.hasOwnProperty.call(ws.mine, id);
const get = id => (isMine(id) ? ws.mine[id] : bank.get(id)) || null;
const byNumber = (a, b) => (a.number || Infinity) - (b.number || Infinity) || a.title.localeCompare(b.title);
const allProblems = () => [...bank.values(), ...Object.values(ws.mine)].sort(byNumber);
const fromKey = key => (/^\d+$/.test(key) ? [...bank.values()].find(p => p.number === Number(key)) : get(key)) || null;

// --------------------------------------------------------------------------------------------- teacher
// The Teacher page keeps its sign-in (lectures.token, lectures.repo); a teacher can change what everyone sees.
async function findTeacher() {
  if (teacherChecked) return teacher;
  teacher = await askForTeacher();
  teacherChecked = true;
  return teacher;
}

const mayEdit = () => !embed && (!ACCOUNT.configured || !!ACCOUNT.moderator);
const setEditing = () => { editing = editChosen && mayEdit(); };

// The class folders: the moderators', with accounts; else those of a teacher signed in on the Teacher page.
const keepsClass = () => (ACCOUNT.configured ? !!ACCOUNT.moderator : !!teacher);
const canEditClass = () => editing && keepsClass();
const canEditProblem = id => editing && (isMine(id) || !!teacher);

// ------------------------------------------------------------------------------------------- helpers
// A one-line message under the page title.  It survives the re-render that usually follows a change, and goes
// with the next action or page.
let flashMsg = null;
// Added to a card's note when progress.set() couldn't save, so nobody expects the mark to be there next time.
const NOT_KEPT = ' This browser isn’t saving your progress (its storage is full or switched off), so this won’t be remembered.';

function flash(text, kind = '') {
  flashMsg = text ? { text, kind } : null;
  showFlash();
}

function showFlash() {
  const el = document.querySelector('.ps-flash');
  if (!el) return;
  el.textContent = flashMsg ? flashMsg.text : '';
  el.className = `ps-flash message ${flashMsg ? flashMsg.kind : ''}`;
  el.hidden = !flashMsg;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

function solvedCount(ids) {
  const all = progress.all();
  return ids.filter(id => all[id] && all[id].state === 'solved').length;
}

function countLine(ids) {
  const s = solvedCount(ids);
  return `${plural(ids.length, 'problem')}${s ? ` · ${s} solved` : ''}`;
}

function findFolder(ref) {
  const kind = String(ref || '').slice(0, 2);
  const id = String(ref || '').slice(2);
  if (kind === 'c-') { const f = classFolders.find(x => x.id === id); return f && { folder: f, kind: 'class', ref }; }
  if (kind === 'm-') { const f = ws.folders.find(x => x.id === id); return f && { folder: f, kind: 'mine', ref }; }
  if (kind === 's-') { const f = shared.find(x => x.id === id); return f && { folder: f, kind: 'shared', ref }; }
  return null;
}

const folderEditable = kind => editing && (kind === 'mine' || (kind === 'class' && keepsClass()));

function uniqueId(base, taken) {
  let id = base || 'folder';
  for (let k = 2; taken.has(id); k++) id = `${base}-${k}`;
  return id;
}

function nav(search) {
  history.pushState(null, '', search || location.pathname);
  flashMsg = null;
  showAllRelated = false;
  render();
  window.scrollTo(0, 0);
}

// A problem on another site has no place in a mock test (test.js leaves it out).
const testable = list => list.filter(p => !isOnline(p));

function testLink(ids, title) {
  const q = new URLSearchParams({ set: ids.join(','), title });
  return `test.html?${q}`;
}

const manifest = lectureManifest;

// ------------------------------------------------------------------------------------------- chrome
function mode() {
  if (!mayEdit()) return '';
  return `<span class="mode-switch" role="group" aria-label="Mode">
      <button type="button" data-act="mode" data-mode="practise" aria-pressed="${!editing}">Practise</button>
      <button type="button" data-act="mode" data-mode="edit" aria-pressed="${editing}">Edit</button>
    </span>`;
}

function editBar() {
  if (!editing) return '';
  let text;
  if (!teacherChecked) text = 'Edit mode. Checking for a teacher sign-in…';
  else if (keepsClass() && ACCOUNT.configured) text = `Edit mode. Class folders change for everyone when you press Publish. Your own folders save in this browser.${teacher ? ` Bank problems and lectures change for everyone too (${esc(teacher.repo)}).` : ' To change the bank or a lecture’s problems, sign in on the <a href="../lectures/teach.html">Teacher page</a>, then come back.'}`;
  else if (teacher) text = `Edit mode, as a teacher of ${esc(teacher.repo)}. Your own folders save in this browser; class folders, bank problems and lectures change for everyone.`;
  else text = 'Edit mode. Your folders and problems are saved in this browser only. To change the class folders, the bank or a lecture’s problems, sign in on the <a href="../lectures/teach.html">Teacher page</a>, then come back.';
  return `<div class="ps-editbar">
      <p>${text}</p>
      ${classDirty ? '<div class="row"><span class="dirty">Class folders changed</span><button type="button" class="btn-quiet" data-act="discard-class">Discard</button><button type="button" class="btn" data-act="publish-class">Publish</button></div>' : ''}
    </div>`;
}

const flashLine = '<p class="ps-flash message" hidden></p>';

function titleRow(title, count, actions, back = '<a class="back-link" href="./" data-nav>← Problemset</a>') {
  return `${back}
    <div class="folder-title-row">
      <h1 class="folder-title" tabindex="-1">${title}</h1>
      <span class="folder-title-count" id="shown-count">${count}</span>
      <span class="folder-actions">${actions}${mode()}</span>
    </div>
    ${editBar()}
    ${flashLine}`;
}

function tool(label, title, act, data = {}, disabled = false) {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button type="button" class="tool" title="${esc(title)}" aria-label="${esc(title)}" data-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
}

// --------------------------------------------------------------------------------------------- home
function folderCard(f, kind, i, list) {
  const ref = `${kind === 'class' ? 'c' : kind === 'shared' ? 's' : 'm'}-${f.id}`;
  const titles = f.problems.map(get).filter(Boolean).map(p => p.title);
  const editable = folderEditable(kind);
  if (kind === 'shared') {
    return `<div class="folder-card is-shared">
      <a class="folder-open" href="?folder=${esc(ref)}" data-nav>
        <span class="folder-card-name">${esc(f.name)}</span>
        <span class="folder-card-count">${esc(countLine(f.problems.filter(get)))}${f.author ? ` · @${esc(f.author)}` : ''}</span>
        ${titles.length ? `<span class="folder-card-items" aria-hidden="true">${titles.slice(0, 3).map(t => `<span>${esc(t)}</span>`).join('')}${titles.length > 3 ? `<span class="more">and ${titles.length - 3} more</span>` : ''}</span>` : ''}
      </a>
      ${(editing || !mayEdit()) && canRemove(f) ? `<span class="tools">${tool('Remove', `Take “${f.name}” down`, 'remove-shared', { ref })}</span>` : ''}
    </div>`;
  }
  return `<div class="folder-card">
      <a class="folder-open" href="?folder=${esc(ref)}" data-nav>
        <span class="folder-card-name">${esc(f.name)}</span>
        <span class="folder-card-count">${esc(countLine(f.problems.filter(get)))}</span>
        ${titles.length ? `<span class="folder-card-items" aria-hidden="true">${titles.slice(0, 3).map(t => `<span>${esc(t)}</span>`).join('')}${titles.length > 3 ? `<span class="more">and ${titles.length - 3} more</span>` : ''}</span>` : ''}
      </a>
      ${editable ? `<span class="tools">
        ${tool('+', `Add problems to “${f.name}”`, 'add', { ref })}
        ${tool('Edit', `Rename or delete “${f.name}”`, 'folder-dialog', { ref })}
        ${tool('←', `Move “${f.name}” earlier`, 'move-folder', { ref, by: -1 }, i === 0)}
        ${tool('→', `Move “${f.name}” later`, 'move-folder', { ref, by: 1 }, i === list.length - 1)}
      </span>` : ''}
    </div>`;
}

function homeView() {
  document.title = 'Problemset · Oly Prep';
  const all = allProblems();
  const withProblems = lectures.filter(l => (l.problems || []).length);
  const mine = ws.folders;
  return `<div class="ps-head">
      <div class="ps-head-text"><h1>Problemset</h1><p>Olympiad-style problems with hints and worked answers. Every problem has a number and a page of its own. Open a folder to practise, or make a mock test from any mix of lectures and topics.</p></div>
      <div class="ps-tools"><a class="btn" href="test.html">Make a mock test</a><a class="btn-quiet bordered" href="?python" data-nav>Python editor</a>${mode()}</div>
    </div>
    ${editBar()}
    ${flashLine}
    <form class="goto" id="goto" role="search">
      <label for="goto-n">Go to problem</label>
      <input id="goto-n" name="n" type="text" inputmode="numeric" autocomplete="off" placeholder="e.g. 1001" size="8">
      <button type="submit" class="btn-quiet bordered">Open</button>
      <span class="message bad" id="goto-msg" hidden></span>
    </form>
    <div class="folder-grid">
      <div class="folder-card all-card">
        <a class="folder-open" href="?all" data-nav>
          <span class="folder-card-name">All problems</span>
          <span class="folder-card-count">${esc(countLine(all.map(p => p.id)))}</span>
          <span class="folder-card-items" aria-hidden="true"><span>${plural(allTopics(all).length, 'topic')}</span><span>Search and filter by round, topic, level and type</span></span>
        </a>
      </div>
    </div>
    <section class="ps-shelf" aria-labelledby="shelf-curated">
      <div class="ps-shelf-head">
        <h2 class="ps-sub" id="shelf-curated">Curated</h2>
        <button type="button" class="btn-quiet bordered" data-act="suggest">Suggest to add</button>
      </div>
      ${(() => {
        const extra = sharedIn('curated');
        const cards = classFolders.map((f, i) => folderCard(f, 'class', i, classFolders)).join('') + extra.map(f => folderCard(f, 'shared')).join('');
        const tile = canEditClass() ? '<button type="button" class="folder-new" data-act="folder-dialog" data-kind="class"><span class="plus" aria-hidden="true">+</span>New class folder</button>' : '';
        return cards || tile ? `<div class="folder-grid">${cards}${tile}</div>` : '<p class="ps-quiet">Nothing here yet.</p>';
      })()}
    </section>
    <section class="ps-shelf" aria-labelledby="shelf-public">
      <div class="ps-shelf-head">
        <h2 class="ps-sub" id="shelf-public">Public</h2>
        <button type="button" class="btn-quiet bordered" data-act="add-public">+ Add to Public</button>
      </div>
      ${(() => {
        const pub = sharedIn('public');
        if (pub.length) return `<div class="folder-grid">${pub.map(f => folderCard(f, 'shared')).join('')}</div>`;
        const why = !ACCOUNT.configured ? 'Folders shared by anyone will show here once accounts are set up on this site.'
          : sharedState === 'loading' || sharedState === 'idle' ? 'Loading…'
          : sharedState === 'failed' ? 'The shared folders couldn’t be loaded. Check your connection, then reload the page.'
          : 'Nothing here yet. Add the first folder.';
        return `<p class="ps-quiet">${esc(why)}</p>`;
      })()}
    </section>
    ${mine.length || mayEdit() ? '<h2 class="ps-sub">Your folders</h2>' : ''}
    ${!mine.length && !mayEdit() ? '' : mine.length || editing ? `<div class="folder-grid">
      ${mine.map((f, i) => folderCard(f, 'mine', i, mine)).join('')}
      ${editing ? '<button type="button" class="folder-new" data-act="folder-dialog" data-kind="mine"><span class="plus" aria-hidden="true">+</span>New folder</button>' : ''}
    </div>` : `<p class="ps-quiet">Collect problems in folders of your own: switch to <button type="button" class="linkish" data-act="mode" data-mode="edit">Edit</button>. They are kept in this browser.</p>`}
    ${withProblems.length ? `<h2 class="ps-sub">From the lectures</h2>
    <ul class="ps-lectures">${withProblems.map(l => `<li><a href="?lecture=${esc(l.slug)}" data-nav>${esc(l.title)}</a><span>${esc(countLine(l.problems.map(x => x.id).filter(get)))}</span></li>`).join('')}</ul>` : ''}`;
}

// ------------------------------------------------------------------------------------------- tables
function markHTML(id) {
  const s = progress.get(id);
  if (!s) return '';
  if (s.state === 'solved') return '<span class="prob-mark solved" title="Solved">✓</span>';
  if (s.state === 'shown') return '<span class="prob-mark shown" title="Answer seen">○</span>';
  return '<span class="prob-mark tried" title="Tried, not solved yet">–</span>';
}

// ctx: {ref, editable} when the table is a folder; {lecture} when it is a lecture's
function probRow(p, ctx, i, n) {
  const href = esc(pageHref(p));
  const s = progress.get(p.id);
  const tools = !editing ? '' : [
    ctx.editable && tool('↑', 'Move up', 'move-problem', { id: p.id, by: -1 }, i === 0),
    ctx.editable && tool('↓', 'Move down', 'move-problem', { id: p.id, by: 1 }, i === n - 1),
    canEditProblem(p.id) && tool('Edit', `Edit “${p.title}”`, 'edit-problem', { id: p.id }),
    !ctx.editable && !ctx.lecture && tool('Add to…', `Add “${p.title}” to a folder or a lecture`, 'add-to', { id: p.id }),
    ctx.editable && tool('Remove', `Take “${p.title}” out of this folder`, 'remove-problem', { id: p.id }),
    ctx.lecture && teacher && tool('Remove', `Take “${p.title}” out of this lecture`, 'remove-from-lecture', { id: p.id, slug: ctx.lecture }),
  ].filter(Boolean).join('');
  return `<tr data-id="${esc(p.id)}"${s && s.state === 'solved' ? ' class="solved"' : ''}>
      <td class="c-num"><a href="${href}" data-nav>${p.number || '<span class="tag" title="Your own, kept in this browser">Yours</span>'}</a></td>
      <td class="c-name"><a href="${href}" data-nav>${esc(p.title)}</a>${isOnline(p) ? ` <span class="tag" title="On ${esc(hostOf(p.link))}">Online</span>` : ''}<span class="tags">${esc(ROUNDS[roundOf(p)])} · ${p.topics.map(esc).join(', ')}</span></td>
      <td class="c-level"><span class="level l${p.difficulty}">${esc(LEVELS[p.difficulty])}</span></td>
      <td class="c-mark">${markHTML(p.id)}</td>
      ${editing ? `<td class="c-tools">${tools}</td>` : ''}
    </tr>`;
}

function probTable(list, ctx = {}) {
  return `<table class="ps-table">
      <thead><tr><th class="c-num" scope="col">#</th><th class="c-name" scope="col">Name</th><th class="c-level" scope="col">Difficulty</th><th class="c-mark" scope="col"><span class="sr">Solved</span></th>${editing ? '<th class="c-tools" scope="col"><span class="sr">Edit</span></th>' : ''}</tr></thead>
      <tbody>${list.map((p, i) => probRow(p, ctx, i, list.length)).join('')}</tbody>
    </table>`;
}

// ------------------------------------------------------------------------------------------- views
function folderView(ref) {
  const found = findFolder(ref);
  if (!found) {
    if (String(ref).startsWith('s-') && (sharedState === 'idle' || sharedState === 'loading')) {
      return `<a class="back-link" href="./" data-nav>← Problemset</a><p class="ps-quiet">Loading…</p>`;
    }
    return `<a class="back-link" href="./" data-nav>← Problemset</a><p class="notice">There is no such folder here. It may have been renamed, taken down, or made in another browser.</p>`;
  }
  const { folder, kind } = found;
  document.title = `${folder.name} · Problemset`;
  const list = folder.problems.map(get).filter(Boolean);
  const editable = folderEditable(kind);
  listShown = { title: folder.name, ids: list.map(p => p.id) };
  const whose = kind === 'class' ? '' : kind === 'shared'
    ? ` · ${folder.shelf === 'curated' ? 'Curated' : 'Public'}${folder.author ? `, from @${esc(folder.author)}` : ''}` : ' · yours';
  return `${titleRow(esc(folder.name), `${esc(countLine(list.map(p => p.id)))}${whose}`,
      `${kind === 'shared' && canRemove(folder) ? `<button type="button" class="btn-quiet" data-act="remove-shared" data-ref="${esc(ref)}">Take down</button>` : ''}
      ${editable ? `<button type="button" class="btn-quiet" data-act="folder-dialog" data-ref="${esc(ref)}">Rename or delete</button>
      <button type="button" class="btn-quiet bordered" data-act="add" data-ref="${esc(ref)}">Add problems</button>` : ''}
      ${testable(list).length ? `<a class="btn-quiet bordered" href="${esc(testLink(testable(list).map(p => p.id), folder.name))}">Test yourself</a>` : ''}`)}
    ${list.length ? probTable(list, { ref, editable }) : `<p class="ps-quiet">${editable ? 'Empty. Use “Add problems”.' : 'This folder is empty.'}</p>`}`;
}

function filtered(q) {
  const text = (q.get('q') || '').trim().toLowerCase();
  const topic = q.get('topic') || '';
  const level = Number(q.get('level')) || 0;
  const round = Number(q.get('round')) || 0;
  const type = q.get('type') || '';
  const unsolved = q.get('unsolved') === '1';
  const done = progress.all();
  return allProblems().filter(p => (!topic || p.topics.includes(topic))
    && (!round || roundOf(p) === round)
    && (!level || p.difficulty === level)
    && (!type || p.type === type)
    && (!unsolved || !(done[p.id] && done[p.id].state === 'solved'))
    && (!text || String(p.number) === text || `${p.title}\n${p.statement}\n${p.topics.join(' ')}`.toLowerCase().includes(text)));
}

// The heading of the filtered list: the topic, else the round, else all problems.
function listTitle(q) {
  const topic = q.get('topic') || '';
  const round = Object.hasOwn(ROUNDS, q.get('round') || '') ? ROUNDS[q.get('round')] : '';
  if (topic) return `${cap(topic)}${round ? ` · ${round}` : ''}`;
  return round ? `${round} problems` : 'All problems';
}

function allView(q) {
  const topic = q.get('topic') || '';
  const title = listTitle(q);
  document.title = `${title} · Problemset`;
  const all = allProblems();
  const list = filtered(q);
  const ids = list.map(p => p.id);
  listShown = { title, ids };
  return `${titleRow(esc(title), list.length === all.length ? esc(countLine(ids)) : `${list.length} of ${all.length} problems`,
      `<a class="btn-quiet bordered" id="test-these" href="${esc(testLink(testable(list).map(p => p.id), title === 'All problems' ? 'Practice test' : title))}"${testable(list).length ? '' : ' hidden'}>Test yourself on these</a>`)}
    <form class="filters" id="filters" role="search">
      <input type="search" name="q" value="${esc(q.get('q') || '')}" placeholder="Search by name, text or number" aria-label="Search problems">
      <select name="round" aria-label="Round"><option value="">Every round</option>${Object.entries(ROUNDS).map(([k, v]) => `<option value="${k}"${k === q.get('round') ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <select name="topic" aria-label="Topic"><option value="">Every topic</option>${allTopics(all).map(t => `<option${t === topic ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <select name="level" aria-label="Difficulty"><option value="">Any difficulty</option>${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}"${k === q.get('level') ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <select name="type" aria-label="Type"><option value="">Any type</option>${Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${k === q.get('type') ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" name="unsolved" value="1"${q.get('unsolved') === '1' ? ' checked' : ''}> Not solved yet</label>
    </form>
    <div id="results">${list.length ? probTable(list) : '<p class="ps-quiet">No problem matches. Try fewer filters.</p>'}</div>`;
}

function applyFilters() {
  const q = new URLSearchParams();
  q.set('all', '');
  for (const [k, v] of new FormData($('filters'))) if (v) q.set(k, v);
  history.replaceState(null, '', `?${q.toString().replace('all=', 'all')}`);
  const list = filtered(q);
  const total = allProblems().length;
  const title = listTitle(q);
  listShown = { url: location.search, title, ids: list.map(p => p.id) };
  saveList();
  $('results').innerHTML = list.length ? probTable(list) : '<p class="ps-quiet">No problem matches. Try fewer filters.</p>';
  $('shown-count').textContent = list.length === total ? countLine(list.map(p => p.id)) : `${list.length} of ${total} problems`;
  $('test-these').hidden = !testable(list).length;
  $('test-these').href = testLink(testable(list).map(p => p.id), title === 'All problems' ? 'Practice test' : title);
  document.querySelector('.folder-title').textContent = title;
  document.title = `${title} · Problemset`;
}

function lectureView(slug, man) {
  const l = lectures.find(x => x.slug === slug);
  if (!l) return `<a class="back-link" href="./" data-nav>← Problemset</a><p class="notice">There is no such lecture on the website. <a href="../lectures/">See all lectures</a>.</p>`;
  document.title = `${l.title} · Problemset`;
  const attached = (l.problems || []).filter(x => get(x.id));
  const beats = new Map(((man && man.beats) || []).map(b => [b.index, b]));
  const groups = new Map();
  for (const a of attached) {
    const key = a.section ?? 'all';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(get(a.id));
  }
  const keys = [...groups.keys()].filter(k => k !== 'all').sort((a, b) => a - b);
  if (groups.has('all')) keys.push('all');
  const ids = new Set(attached.map(a => a.id));
  const topics = new Set(attached.flatMap(a => get(a.id).topics));
  const related = allProblems().filter(p => !ids.has(p.id))
    .map(p => ({ p, n: p.topics.filter(t => topics.has(t)).length }))
    .filter(x => x.n).sort((a, b) => b.n - a.n || a.p.difficulty - b.p.difficulty || byNumber(a.p, b.p))
    .map(x => x.p);
  const shownRelated = showAllRelated ? related : related.slice(0, RELATED);
  const sections = keys.map(k => {
    const b = k === 'all' ? null : beats.get(k);
    const title = k === 'all' ? 'For the whole lecture' : b ? `After “${esc(b.title)}”` : `After section ${k + 1}`;
    return `<section class="ps-group" id="s${k === 'all' ? 'all' : k}">
        <div class="ps-group-head"><h2>${title}</h2>${b ? `<a href="../lectures/?lecture=${esc(slug)}&amp;slide=${b.slide}">Watch this part</a>` : ''}</div>
        ${probTable(groups.get(k), { lecture: slug })}
      </section>`;
  }).join('');
  listShown = { title: l.title, ids: [...keys.flatMap(k => groups.get(k).map(p => p.id)), ...shownRelated.map(p => p.id)] };
  const teacherAdds = editing && teacher;
  return `${titleRow(esc(l.title), esc(countLine([...ids])),
      `${teacherAdds ? `<button type="button" class="btn-quiet bordered" data-act="lecture-add" data-slug="${esc(slug)}">Add problems</button>` : ''}
      ${ids.size ? `<a class="btn-quiet bordered" href="test.html?lecture=${esc(slug)}">Test yourself</a>` : ''}`,
      `<a class="back-link" href="../lectures/?lecture=${esc(slug)}">← Back to the lecture</a>`)}
    ${sections || `<p class="ps-quiet">No problems are attached to this lecture yet.${editing && !teacher ? ' Teachers can add them once signed in on the Teacher page.' : teacherAdds ? ' Use “Add problems”.' : ''}</p>`}
    ${related.length ? `<section class="ps-group" id="related">
        <div class="ps-group-head"><h2>Related, from the bank</h2><span>Same topics: ${esc([...topics].join(', '))}</span></div>
        ${probTable(shownRelated)}
        ${related.length > shownRelated.length ? `<button type="button" class="btn-quiet bordered more-btn" data-act="more-related">Show ${related.length - shownRelated.length} more</button>` : ''}
      </section>` : ''}`;
}

// A list given in the address, e.g. the problems missed in a test: ?set=<id>,<id>&title=...
// Each problem once; those taken out of the bank since the link was made are left out, and the page says so
// (as the test page does with the same link).
function setView(q) {
  const asked = [...new Set((q.get('set') || '').split(',').filter(Boolean))];
  const list = asked.map(get).filter(Boolean);
  const missing = asked.length - list.length;
  const title = (q.get('title') || 'Problems').slice(0, 120);
  document.title = `${title} · Problemset`;
  listShown = { title, ids: list.map(p => p.id) };
  const leftOut = missing ? `<p class="ps-quiet">${missing === 1 ? 'One problem of this list is' : `${missing} problems of this list are`} no longer in the bank and ${missing === 1 ? 'is' : 'are'} left out.</p>` : '';
  return `${titleRow(esc(title), esc(countLine(list.map(p => p.id))),
      testable(list).length ? `<a class="btn-quiet bordered" href="${esc(testLink(testable(list).map(p => p.id), title))}">Test yourself</a>` : '')}
    ${list.length ? probTable(list) + leftOut : '<p class="ps-quiet">None of these problems are in the bank any more.</p>'}`;
}

// --------------------------------------------------------------------------------------- one problem
function cardState(id) {
  if (!cards.has(id)) cards.set(id, { values: [], verdicts: [], hints: 0, shown: false, note: '', noteKind: '', written: '' });
  return cards.get(id);
}

function partInput(p, part, k, st) {
  const v = st.values[k] ?? '';
  const verdict = st.verdicts[k];
  const tag = verdict === 'right' ? '<span class="verdict right">Right</span>'
    : verdict === 'wrong' ? '<span class="verdict wrong">Not right</span>'
    : verdict === 'unreadable' ? '<span class="verdict wrong">Can’t read this</span>' : '';
  const name = `a-${p.id}-${k}`;
  if (part.kind === 'choice') {
    return `<fieldset class="part part-choice"><legend>${esc(part.label)} ${tag}</legend>
      ${part.options.map((o, j) => `<label class="opt"><input type="radio" name="${esc(name)}" value="${j}" data-part="${k}"${String(v) === String(j) ? ' checked' : ''}><span>${markdown(o).replace(/^<p>|<\/p>$/g, '')}</span></label>`).join('')}
    </fieldset>`;
  }
  return `<div class="part">
      <label for="${esc(name)}">${esc(part.label)}</label>
      <input id="${esc(name)}" type="text" inputmode="${part.kind === 'text' ? 'text' : 'decimal'}" autocomplete="off" spellcheck="false" data-part="${k}" value="${esc(v)}" placeholder="${esc(partPlaceholder(part))}"${verdict ? ` class="${verdict === 'right' ? 'is-right' : 'is-wrong'}"` : ''}>
      ${tag}
    </div>`;
}

// The statement, the answer boxes, and what has been shown: hints, then the answer.
function bodyHTML(p) {
  if (isCoding(p)) return codingHTML(p);
  const st = cardState(p.id);
  const parts = p.answer.parts || [];
  const hints = p.hints || [];
  const self = !parts.length;
  // on another site, with nothing to check or compare here: open it there, then say whether it was solved
  const away = isOnline(p) && self && !(p.answer.text || '').trim();
  const hasSolution = !away || !!(p.explanation || '').trim();
  const selfMark = (question, no) => `<div class="self-mark"><span>${question}</span>
      <button type="button" class="btn-quiet bordered" data-act="self" data-id="${esc(p.id)}" data-ok="1">Yes</button>
      <button type="button" class="btn-quiet bordered" data-act="self" data-id="${esc(p.id)}" data-ok="0">${no}</button></div>`;
  return `${isOnline(p) ? `<p class="prob-online"><a class="btn" href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">Open the problem ↗</a>
      <span>on ${esc(hostOf(p.link))}</span></p>` : ''}
    ${p.statement.trim() ? `<div class="md statement">${markdown(p.statement)}</div>` : ''}
    <form class="answer" data-id="${esc(p.id)}" autocomplete="off">
      ${away ? '' : self ? `<label class="part part-written"><span>Your answer <small>(only for you: compare it with the model answer)</small></span>
        <textarea rows="5" data-written="1">${esc(st.written)}</textarea></label>` : parts.map((part, k) => partInput(p, part, k, st)).join('')}
      <div class="prob-actions">
        ${self ? '' : '<button type="submit" class="btn">Check</button>'}
        ${st.hints < hints.length ? `<button type="button" class="btn-quiet bordered" data-act="hint" data-id="${esc(p.id)}">${hints.length > 1 ? `Hint ${st.hints + 1} of ${hints.length}` : 'Hint'}</button>` : ''}
        ${st.shown || !hasSolution ? '' : `<button type="button" class="btn-quiet" data-act="solution" data-id="${esc(p.id)}">${away ? 'Show the explanation' : self ? 'Show the model answer' : 'Show the answer'}</button>`}
      </div>
      ${away && !st.marked ? selfMark('Did you solve it?', 'Not yet') : ''}
      <p class="feedback ${st.noteKind}" role="status">${esc(st.note)}</p>
    </form>
    ${st.hints ? `<ol class="hints">${hints.slice(0, st.hints).map((h, k) => `<li><span class="n">Hint ${k + 1}</span><div class="md">${markdown(h)}</div></li>`).join('')}</ol>` : ''}
    ${st.shown ? solutionHTML(p) + (self && !away && !st.marked ? selfMark('Did you have it?', 'Not quite') : '') : ''}`;
}

// A coding problem has its editor beside the statement (ide.js); here are the samples, the hints and the answer.
function codingHTML(p) {
  const st = cardState(p.id);
  const hints = p.hints || [];
  return `<div class="md statement">${markdown(p.statement)}</div>
    <div class="samples" data-samples="${esc(p.id)}"></div>
    <div class="prob-actions">
      ${st.hints < hints.length ? `<button type="button" class="btn-quiet bordered" data-act="hint" data-id="${esc(p.id)}">${hints.length > 1 ? `Hint ${st.hints + 1} of ${hints.length}` : 'Hint'}</button>` : ''}
      ${st.shown ? '' : `<button type="button" class="btn-quiet" data-act="solution" data-id="${esc(p.id)}">Show the answer</button>`}
    </div>
    ${st.note ? `<p class="feedback" role="status">${esc(st.note)}</p>` : ''}
    ${st.hints ? `<ol class="hints">${hints.slice(0, st.hints).map((h, k) => `<li><span class="n">Hint ${k + 1}</span><div class="md">${markdown(h)}</div></li>`).join('')}</ol>` : ''}
    ${st.shown ? solutionBox(p) : ''}`;
}

// The parts of a coding problem's page that are made after it is drawn. The editor stays the same one when the page is
// drawn again (signing in, Edit), with the code, the results and a running program.
let ide = null;
function fillCoding(body) {
  for (const box of (body || document).querySelectorAll('[data-samples]')) fillSamples(get(box.dataset.samples), box);
  for (const box of (body || document).querySelectorAll('[data-solution]')) fillSolution(get(box.dataset.solution), box);
}
function placeIde() {
  const place = document.querySelector('[data-ide-for]');
  const id = place ? place.dataset.ideFor : null;
  document.body.classList.toggle('code-page', !!place);
  if (ide && ide.id !== id) { ide.close(); ide = null; }
  if (!place) return;
  if (!ide) ide = makeIde(id === FREE.id ? FREE : get(id), { changed: () => { const at = document.querySelector(`[data-progress="${CSS.escape(id)}"]`); if (at) at.innerHTML = progressHTML(id); } });
  place.replaceWith(ide.el);
  ide.measure();
}

// Any code, without a problem.
function pythonView() {
  document.title = 'Python editor · Oly Prep';
  return `<div class="pp-top"><a class="back-link" href="./" data-nav>← Problemset</a></div>
    <h1 class="pp-title">Python editor</h1>
    <p class="free-note">Your code runs in this browser and is kept in it. You can import NumPy, pandas, SciPy, scikit-learn and PyTorch. The first run with PyTorch downloads about 40 MB.</p>
    <div class="free-code"><div data-ide-for="${FREE.id}"></div></div>`;
}

function progressHTML(id) {
  const s = progress.get(id);
  if (!s) return 'Not tried yet';
  if (s.state === 'solved') return '<span class="good-text">✓ Solved</span>';
  if (s.state === 'shown') return 'Answer seen, not solved';
  return 'Tried, not solved yet';
}

function refreshCard(id, focus) {
  const p = get(id);
  const body = document.querySelector(`[data-body="${CSS.escape(id)}"]`);
  if (!p || !body) return;
  if (isCoding(p)) {
    // only what changed: the samples stay, with an opened file
    const samples = body.querySelector('[data-samples]');
    body.innerHTML = bodyHTML(p);
    if (samples) body.querySelector('[data-samples]').replaceWith(samples);
    const answer = body.querySelector('[data-solution]');
    if (answer) fillSolution(p, answer);
  } else body.innerHTML = bodyHTML(p);
  const prog = document.querySelector(`[data-progress="${CSS.escape(id)}"]`);
  if (prog) prog.innerHTML = progressHTML(id);
  if (focus) {
    const target = body.querySelector(focus);
    if (target) target.focus({ preventScroll: true });
  }
}

// The list the page was opened from, for Back, Previous and Next; else the whole bank.
function saveList() {
  if (!listShown) return;
  try { sessionStorage.setItem(LIST_KEY, JSON.stringify({ url: location.search || './', ...listShown })); } catch { /* off */ }
}

function listFor(id) {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(LIST_KEY) || 'null'); } catch { /* none */ }
  if (saved && Array.isArray(saved.ids) && saved.ids.includes(id)) return { ...saved, ids: saved.ids.filter(get) };
  return { url: '?all', title: 'All problems', ids: allProblems().map(p => p.id) };
}

function sectionTitle(man, section) {
  if (section === null || section === undefined) return 'the whole lecture';
  const b = man && man.beats.find(x => x.index === section);
  return b ? `after “${b.title}”` : `after section ${section + 1}`;
}

async function problemView(key) {
  const p = fromKey(key);
  if (!p) {
    return `<a class="back-link" href="./" data-nav>← Problemset</a>
      <p class="notice">There is no problem ${/^\d+$/.test(key) ? esc(key) : 'like that'} here. ${isMine(key) ? '' : 'It may be in another browser, or not on the website yet.'} <a href="?all" data-nav>See all problems</a>.</p>`;
  }
  document.title = `${p.number ? `${p.number}. ` : ''}${p.title} · Problemset`;
  const list = listFor(p.id);
  const i = list.ids.indexOf(p.id);
  const prev = i > 0 ? get(list.ids[i - 1]) : null;
  const next = i >= 0 && i < list.ids.length - 1 ? get(list.ids[i + 1]) : null;
  const inLectures = lectures.flatMap(l => (l.problems || []).filter(x => x.id === p.id).map(x => ({ l, section: x.section })));
  const mans = await Promise.all(inLectures.map(x => manifest(x.l.slug)));
  const inFolders = [...classFolders.map(f => ({ f, ref: `c-${f.id}` })), ...ws.folders.map(f => ({ f, ref: `m-${f.id}`, mine: true }))]
    .filter(t => t.f.problems.includes(p.id));
  const facts = [esc(ROUNDS[roundOf(p)]), `<span class="level l${p.difficulty}">${esc(LEVELS[p.difficulty])}</span>`, isOnline(p) && !p.statement && !(p.answer?.parts || []).length ? 'Online' : esc(TYPES[p.type])];
  if (isMine(p.id)) facts.push('<span class="tag">Yours</span>');
  else if (p.status !== 'approved') facts.push('<span class="tag" title="The answer has not been checked by a teacher yet">Answer not checked yet</span>');
  const step = (q, dir) => (q ? `<a class="pp-step" href="${esc(pageHref(q))}" data-nav data-step="${dir}" title="${esc(q.title)}">${dir < 0 ? '← ' : ''}${dir < 0 ? 'Previous' : 'Next'}${q.number ? ` <span>${q.number}</span>` : ''}${dir > 0 ? ' →' : ''}</a>` : '');
  return `<div class="pp-top">
      <a class="back-link" href="${esc(list.url)}" data-nav>← ${esc(list.title)}</a>
      <span class="pp-steps">${step(prev, -1)}${i >= 0 ? `<span class="pp-where">${i + 1} of ${list.ids.length}</span>` : ''}${step(next, 1)}</span>
      ${mode()}
    </div>
    ${editBar()}
    ${flashLine}
    <div class="pp${isCoding(p) ? ' pp-code' : ''}">
      <article class="pp-main">
        <h1 class="pp-title" tabindex="-1">${p.number ? `<span class="pp-num">${p.number}.</span> ` : ''}${esc(p.title)}</h1>
        <div class="prob-facts">${facts.join('<span class="sep">·</span>')}</div>
        <div data-body="${esc(p.id)}">${bodyHTML(p)}</div>
      </article>
      ${isCoding(p) ? `<div data-ide-for="${esc(p.id)}"></div>` : ''}
      <aside class="pp-side" aria-label="About this problem">
        <section><h2>Your progress</h2><p data-progress="${esc(p.id)}">${progressHTML(p.id)}</p></section>
        <section><h2>Topics</h2><p class="pp-topics">${p.topics.map(t => `<a href="?all&amp;topic=${encodeURIComponent(t)}" data-nav>${esc(t)}</a>`).join('')}</p></section>
        <section><h2>Source</h2><p>${esc(SOURCES[p.source])}${p.origin ? `<br><span class="faint">${esc(p.origin)}</span>` : ''}${isMine(p.id) ? '<br><span class="faint">Kept in this browser only</span>' : p.status === 'approved' ? '<br><span class="faint">Answer checked by a teacher</span>' : ''}</p></section>
        <section><h2>In lectures</h2>
          ${inLectures.length ? `<ul class="pp-list">${inLectures.map((x, k) => {
            const b = mans[k] && x.section !== null && mans[k].beats.find(y => y.index === x.section);
            return `<li><a href="../lectures/?lecture=${esc(x.l.slug)}${b ? `&amp;slide=${b.slide}` : ''}">${esc(x.l.title)}</a><span>${esc(sectionTitle(mans[k], x.section))}</span>
              ${editing && teacher ? `<button type="button" class="btn-quiet danger small" data-act="remove-from-lecture" data-id="${esc(p.id)}" data-slug="${esc(x.l.slug)}">Remove</button>` : ''}</li>`;
          }).join('')}</ul>` : '<p class="faint">Not in a lecture.</p>'}
          ${editing ? (teacher && !isMine(p.id) ? `<button type="button" class="btn-quiet bordered small" data-act="lecture-dialog" data-id="${esc(p.id)}">Add to a lecture</button>`
            : isMine(p.id) ? '<p class="help">Only problems in the bank can go into a lecture.</p>'
            : '<p class="help">Teachers can add it to a lecture after signing in on the <a href="../lectures/teach.html">Teacher page</a>.</p>') : ''}
        </section>
        <section><h2>In folders</h2>
          ${inFolders.length ? `<ul class="pp-list">${inFolders.map(t => `<li><a href="?folder=${esc(t.ref)}" data-nav>${esc(t.f.name)}</a>${t.mine ? '<span>yours</span>' : ''}</li>`).join('')}</ul>` : '<p class="faint">Not in a folder.</p>'}
          ${editing ? `<button type="button" class="btn-quiet bordered small" data-act="add-to" data-id="${esc(p.id)}" data-only="folders">Add to a folder</button>` : ''}
        </section>
        ${canEditProblem(p.id) ? `<section><button type="button" class="btn-quiet bordered" data-act="edit-problem" data-id="${esc(p.id)}">Edit this problem</button></section>` : ''}
      </aside>
    </div>`;
}

function check(id) {
  const p = get(id);
  const st = cardState(id);
  const parts = p.answer.parts;
  const results = parts.map((part, k) => checkPart(part, st.values[k]));
  st.verdicts = results;
  const right = results.filter(r => r === 'right').length;
  const unread = results.findIndex(r => r === 'unreadable');
  if (results.every(r => r === 'empty')) {
    st.note = parts.length > 1 ? 'Fill in the answers first.' : 'Type an answer first.';
    st.noteKind = '';
  } else if (right === parts.length) {
    st.note = parts.length > 1 ? 'All right.' : 'Right.';
    st.noteKind = 'good';
    if (!progress.set(id, 'solved')) st.note += NOT_KEPT;
  } else if (unread >= 0) {
    st.note = parts[unread].kind === 'vector'
      ? `“${parts[unread].label}”: type the numbers separated by commas, like 2, 4, 6.`
      : `“${parts[unread].label}”: type a number, like 0.25, 1/4 or sqrt(2).`;
    st.noteKind = 'bad';
  } else {
    const empty = results.filter(r => r === 'empty').length;
    st.note = parts.length === 1 ? 'Not right yet. Try again, or take a hint.'
      : `${right} of ${parts.length} right${empty ? `, ${empty} not answered` : ''}.`;
    st.noteKind = 'bad';
    if (results.includes('wrong') && !progress.set(id, 'tried')) st.note += NOT_KEPT;
  }
  refreshCard(id, 'button[type="submit"]');
}

// ------------------------------------------------------------------------------------------- render
async function render() {
  const q = new URLSearchParams(location.search);
  // an old link to an opened problem (#p-<id>) goes to its page
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash.startsWith('p-') && get(hash.slice(2))) {
    history.replaceState(null, '', pageHref(get(hash.slice(2))));
    return render();
  }
  // a bank problem's page is at its number, also when it was opened by its id
  if (q.has('p')) {
    const p = fromKey(q.get('p'));
    if (p && pageKey(p) !== q.get('p')) {
      history.replaceState(null, '', pageHref(p) + (embed ? '&embed=1' : ''));
      return render();
    }
  }
  listShown = null;
  let html;
  if (q.has('p')) html = await problemView(q.get('p'));
  else if (q.has('lecture')) {
    // a lecture that isn't on the website has no manifest to ask for (asking only puts a 404 in the console)
    const slug = q.get('lecture');
    html = lectureView(slug, lectures.some(l => l.slug === slug) ? await manifest(slug) : null);
  }
  else if (q.has('python')) html = pythonView();
  else if (q.has('folder')) html = folderView(q.get('folder'));
  else if (q.has('set')) html = setView(q);
  else if (q.has('all') || q.has('topic')) html = allView(q);
  else html = homeView();
  $('app').innerHTML = html;
  placeIde();
  fillCoding();
  showFlash();
  saveList();
  if (hash && document.getElementById(hash)) document.getElementById(hash).scrollIntoView({ block: 'start' });
}

// -------------------------------------------------------------------------------------------- dialogs
function dialog(html, onReady) {
  const d = $('dialog');
  d.innerHTML = html;
  if (!d.open) d.showModal();
  if (onReady) onReady(d);
  const first = d.querySelector('[autofocus], input:not([type=hidden]), textarea, select, button.btn');
  if (first) first.focus();
}

function closeDialog() {
  const d = $('dialog');
  if (d.open) d.close();
}

function folderDialog(ref, kind) {
  const found = ref ? findFolder(ref) : null;
  const name = found ? found.folder.name : '';
  const where = (found ? found.kind : kind) === 'class' ? 'class folder' : 'folder';
  dialog(`<form class="dialog-body" id="folder-form">
      <h2 id="dialog-title">${found ? `Rename or delete “${esc(name)}”` : `New ${where}`}</h2>
      <label class="field"><span>Name</span><input name="name" type="text" maxlength="80" value="${esc(name)}" required autofocus></label>
      ${(found ? found.kind : kind) === 'class' ? '<p class="help">Class folders change for everyone when you publish.</p>' : ''}
      <p class="message bad" id="folder-msg" hidden></p>
      <div class="dialog-actions">
        ${found ? `<button type="button" class="btn-quiet danger push-left" id="delete-folder">Delete folder</button>` : ''}
        <button type="button" class="btn-quiet" data-close>Cancel</button>
        <button type="submit" class="btn">${found ? 'Save' : 'Make folder'}</button>
      </div>
    </form>`, d => {
    d.querySelector('#folder-form').addEventListener('submit', e => {
      e.preventDefault();
      const value = e.target.name.value.trim();
      if (!value) { const m = $('folder-msg'); m.textContent = 'Give the folder a name.'; m.hidden = false; return; }
      if (found) {
        found.folder.name = value;
        changed(found.kind);
      } else {
        const list = kind === 'class' ? classFolders : ws.folders;
        list.push({ id: uniqueId(slugOf(value) || 'folder', new Set(list.map(f => f.id))), name: value, problems: [] });
        changed(kind);
      }
      closeDialog();
      render();
    });
    const del = d.querySelector('#delete-folder');
    if (del) {
      del.addEventListener('click', () => {
        if (del.dataset.sure !== '1') {
          del.dataset.sure = '1';
          del.textContent = `Delete “${name}”? Click again`;
          return;
        }
        const list = found.kind === 'class' ? classFolders : ws.folders;
        list.splice(list.indexOf(found.folder), 1);
        const kept = changed(found.kind);
        closeDialog();
        if (new URLSearchParams(location.search).get('folder') === ref) nav('');
        else render();
        flashSaved(kept, `Deleted “${name}”. Its problems are still in the bank.`, '');
      });
    }
  });
}

// ----------------------------------------------------------------------- Curated and Public (accounts)
const sharedIn = shelf => shared.filter(f => f.shelf === shelf);
const canRemove = f => !!(ACCOUNT.user && (f.owner === ACCOUNT.user.id || ACCOUNT.moderator));

// The folders shared with everyone, from the account service. Only problems of the bank are kept: a folder
// names them by id, and a problem written in someone's browser has no page for anyone else.
async function loadShared() {
  if (!ACCOUNT.configured || embed) return;
  sharedState = 'loading';
  try {
    const rows = await ACCOUNT.listShared('problemset');
    shared = rows.filter(r => r && r.folder && typeof r.folder.name === 'string').map(r => ({
      id: String(r.id),
      name: r.folder.name.slice(0, 80) || 'Untitled folder',
      problems: (Array.isArray(r.folder.problems) ? r.folder.problems : []).filter(x => typeof x === 'string' && PROBLEM_REF.test(x)),
      shelf: r.shelf === 'curated' ? 'curated' : 'public',
      owner: r.owner || null,
      author: r.author || '',
    }));
    sharedState = 'ok';
  } catch {
    sharedState = 'failed';
  }
  const q = new URLSearchParams(location.search);
  if (!q.has('p') && !q.has('lecture') && !q.has('set') && !q.has('all')) render();   // pages that show them
}

// What of a folder can be shared: its problems from the bank, in order.
function bankOnly(ids) {
  const kept = ids.filter(id => bank.has(id));
  return { kept, left: ids.length - kept.length };
}

function message(d, text, kind = 'bad') {
  const m = d.querySelector('.dialog-msg');
  m.textContent = text;
  m.className = `message dialog-msg ${kind}`;
  m.hidden = !text;
}

// Curated: a message to the moderators, with one of your folders if you like. Needs an account, so they can
// reply.
function suggestDialog() {
  if (!ACCOUNT.configured) { flash('Accounts aren’t set up on this site yet, so suggestions can’t be sent.', 'bad'); return; }
  if (!ACCOUNT.user) {
    if (ACCOUNT.signIn) ACCOUNT.signIn('Sign in to send a suggestion to the moderators.');
    return;
  }
  const mine = ws.folders.filter(f => f.problems.length);
  dialog(`<form class="dialog-body" id="suggest-form">
      <h2 id="dialog-title">Suggest a folder for Curated</h2>
      <p class="help">The moderators read every suggestion. It goes with your name, so they can reply.</p>
      <label class="field"><span>Your folder <em>optional</em></span>
        <select name="folder"><option value="">None, just a message</option>${mine.map((f, i) => `<option value="${esc(f.id)}"${i === 0 ? ' selected' : ''}>${esc(f.name)} (${plural(f.problems.length, 'problem')})</option>`).join('')}</select>
      </label>
      <label class="field"><span>Message</span><textarea name="message" rows="4" maxlength="4000" placeholder="What should be added, and why?"></textarea></label>
      <p class="message dialog-msg" hidden></p>
      <div class="dialog-actions">
        <button type="button" class="btn-quiet" data-close>Cancel</button>
        <button type="submit" class="btn">Send</button>
      </div>
    </form>`, d => {
    d.querySelector('#suggest-form').addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.target;
      const f = ws.folders.find(x => x.id === form.folder.value);
      const text = form.message.value.trim();
      if (!f && !text) { message(d, 'Write a message, or choose one of your folders.'); return; }
      let folder = null;
      let note = '';
      if (f) {
        const { kept, left } = bankOnly(f.problems);
        if (!kept.length) { message(d, 'That folder has only problems you wrote, and those stay in this browser. Choose another, or describe it in the message.'); return; }
        folder = { name: f.name, problems: kept };
        if (left) note = ` ${plural(left, 'problem')} you wrote ${left === 1 ? 'was' : 'were'} left out: they stay in this browser.`;
      }
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      button.textContent = 'Sending…';
      try {
        await ACCOUNT.suggest({ kind: 'curated', space: 'problemset', target: '', folder, message: text });
        closeDialog();
        flash(`Sent to the moderators.${note}`, 'good');
      } catch (err) {
        message(d, err.message);
        button.disabled = false;
        button.textContent = 'Send';
      }
    });
  });
}

// Public: a folder for everyone, at once, under your username. Needs an account.
function publicDialog() {
  if (!ACCOUNT.configured) { flash('Accounts aren’t set up on this site yet, so nothing can be shared.', 'bad'); return; }
  if (!ACCOUNT.user) {
    if (ACCOUNT.signIn) ACCOUNT.signIn('Sign in to add a folder to Public: it shows there with your username.');
    return;
  }
  const mine = ws.folders.filter(f => f.problems.some(id => bank.has(id)));
  dialog(`<div class="dialog-body wide">
      <h2 id="dialog-title">Add a folder to Public</h2>
      <p class="help">Everyone sees it at once, with your username. Only problems from the bank can be shared.</p>
      <label class="field"><span>Name</span><input id="pub-name" type="text" maxlength="80" required autofocus></label>
      ${mine.length ? `<label class="field"><span>Start from one of your folders <em>optional</em></span>
        <select id="pub-from"><option value="">None</option>${mine.map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select>
      </label>` : ''}
      <div class="picker"></div>
      <p class="message dialog-msg" hidden></p>
      <div class="dialog-actions">
        <button type="button" class="btn-quiet" data-close>Cancel</button>
        <button type="button" class="btn" id="pub-add" disabled>Add to Public</button>
      </div>
    </div>`, d => {
    const button = d.querySelector('#pub-add');
    const name = d.querySelector('#pub-name');
    const sync = () => {
      button.disabled = !chosen.size || !name.value.trim();
      button.textContent = chosen.size ? `Add ${plural(chosen.size, 'problem')} to Public` : 'Add to Public';
    };
    const chosen = picker(d, [...bank.values()].sort(byNumber), new Set(), sync);
    name.addEventListener('input', sync);
    const from = d.querySelector('#pub-from');
    if (from) {
      from.addEventListener('change', () => {
        const f = ws.folders.find(x => x.id === from.value);
        chosen.clear();
        if (f) {
          bankOnly(f.problems).kept.forEach(id => chosen.add(id));
          if (!name.value.trim()) name.value = f.name;
        }
        d.querySelector('.pick-q').dispatchEvent(new Event('input'));   // redraw the ticks
        sync();
      });
    }
    button.addEventListener('click', async () => {
      const value = name.value.trim();
      if (!value || !chosen.size) return;
      const problems = [...bank.values()].sort(byNumber).map(p => p.id).filter(id => chosen.has(id));
      button.disabled = true;
      button.textContent = 'Adding…';
      try {
        await ACCOUNT.publish('problemset', { name: value.slice(0, 80), problems });
        closeDialog();
        flash(`Added “${value}” to Public.`, 'good');
        await loadShared();
      } catch (err) {
        message(d, err.message);
        sync();
      }
    });
  });
}

async function removeShared(ref, button) {
  const found = findFolder(ref);
  if (!found || found.kind !== 'shared') return;
  if (!window.confirm(`Take “${found.folder.name}” down? It disappears for everyone.`)) return;
  if (button) button.disabled = true;
  try {
    await ACCOUNT.removeShared(found.folder.id);
    if (new URLSearchParams(location.search).get('folder') === ref) nav('');
    flash(`Took “${found.folder.name}” down.`, 'good');
  } catch (err) {
    flash(err.message, 'bad');
    if (button) button.disabled = false;
  }
  await loadShared();
}

// False when the browser wouldn't keep the change (class folders are kept until they are published).
function changed(kind) {
  if (kind !== 'class') return saveWorkspace();
  classDirty = true;
  return true;
}

// A searchable list of problems to tick.  have: ids already there.  Returns the chosen ids, live.
function picker(d, pool, have, onChange) {
  const chosen = new Set();
  const topics = allTopics(pool);
  d.querySelector('.picker').innerHTML = `<div class="filters compact">
      <input type="search" class="pick-q" placeholder="Search by name or number" aria-label="Search">
      <select class="pick-round" aria-label="Round"><option value="">Every round</option>${Object.entries(ROUNDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <select class="pick-topic" aria-label="Topic"><option value="">Every topic</option>${topics.map(t => `<option>${esc(t)}</option>`).join('')}</select>
      <select class="pick-level" aria-label="Difficulty"><option value="">Any difficulty</option>${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    </div>
    <ul class="pick-list" id="pick-list"></ul>`;
  const draw = () => {
    const q = d.querySelector('.pick-q').value.trim().toLowerCase();
    const t = d.querySelector('.pick-topic').value;
    const lv = Number(d.querySelector('.pick-level').value) || 0;
    const r = Number(d.querySelector('.pick-round').value) || 0;
    const list = pool.filter(p => (!t || p.topics.includes(t)) && (!lv || p.difficulty === lv) && (!r || roundOf(p) === r)
      && (!q || String(p.number) === q || `${p.title}\n${p.statement}`.toLowerCase().includes(q)));
    d.querySelector('#pick-list').innerHTML = list.map(p => {
      const there = have.has(p.id);
      return `<li><label class="pick${there ? ' has' : ''}">
        <input type="checkbox" value="${esc(p.id)}"${there || chosen.has(p.id) ? ' checked' : ''}${there ? ' disabled' : ''}>
        <span class="pick-title">${p.number ? `<span class="pick-num">${p.number}</span>` : ''}${esc(p.title)}${isMine(p.id) ? ' <span class="tag">Yours</span>' : ''}</span>
        <span class="pick-meta">${there ? 'Already here' : `${esc(ROUNDS[roundOf(p)])} · ${esc(LEVELS[p.difficulty])} · ${esc(p.topics.join(', '))}`}</span>
      </label></li>`;
    }).join('') || '<li class="ps-quiet">Nothing matches.</li>';
  };
  draw();
  for (const sel of ['.pick-q', '.pick-round', '.pick-topic', '.pick-level']) d.querySelector(sel).addEventListener('input', draw);
  d.querySelector('#pick-list').addEventListener('change', e => {
    if (e.target.checked) chosen.add(e.target.value); else chosen.delete(e.target.value);
    onChange(chosen);
  });
  return chosen;
}

function addDialog(ref) {
  const found = findFolder(ref);
  if (!found) return;
  const { folder, kind } = found;
  const canWrite = kind === 'mine' || !!teacher;
  dialog(`<div class="dialog-body wide">
      <h2 id="dialog-title">Add to “${esc(folder.name)}”</h2>
      ${canWrite ? `<div class="segmented add-switch" role="radiogroup" aria-label="How">
        <label><input type="radio" name="how" value="bank" checked><span>From the bank</span></label>
        <label><input type="radio" name="how" value="new"><span>Write a new problem</span></label>
      </div>` : ''}
      <div id="pick">
        <div class="picker"></div>
        <div class="dialog-actions">
          <button type="button" class="btn-quiet" data-close>Cancel</button>
          <button type="button" class="btn" id="pick-add" disabled>Add</button>
        </div>
      </div>
      <div id="write" hidden></div>
    </div>`, d => {
    const button = d.querySelector('#pick-add');
    const chosen = picker(d, kind === 'class' ? [...bank.values()].sort(byNumber) : allProblems(), new Set(folder.problems), set => {
      button.disabled = !set.size;
      button.textContent = set.size ? `Add ${plural(set.size, 'problem')}` : 'Add';
    });
    button.addEventListener('click', () => {
      folder.problems.push(...[...chosen].filter(id => !folder.problems.includes(id)));
      const kept = changed(kind);
      closeDialog();
      render();
      flashSaved(kept, `Added ${plural(chosen.size, 'problem')}.${kind === 'class' ? ' Publish to show them to everyone.' : ''}`, 'good');
    });
    const sw = d.querySelector('.add-switch');
    if (sw) {
      sw.addEventListener('change', e => {
        const writing = e.target.value === 'new';
        d.querySelector('#pick').hidden = writing;
        d.querySelector('#write').hidden = !writing;
        if (writing && !d.querySelector('#write form')) {
          mountEditor(d.querySelector('#write'), null, { into: found, toBank: kind === 'class', choose: kind === 'mine' && !!teacher });
        }
      });
    }
  });
}

// Add one problem to a folder, or (teachers) to a lecture.
function addToDialog(id, onlyFolders) {
  const p = get(id);
  const targets = [
    ...ws.folders.map(f => ({ f, kind: 'mine', ref: `m-${f.id}` })),
    ...(keepsClass() && !isMine(id) ? classFolders.map(f => ({ f, kind: 'class', ref: `c-${f.id}` })) : []),
  ];
  const lectureLine = onlyFolders ? '' : teacher && !isMine(id)
    ? '<div class="dialog-sub"><h3>A lecture</h3><button type="button" class="btn-quiet bordered" id="to-lecture">Add to a lecture…</button></div>'
    : isMine(id) ? '' : '<div class="dialog-sub"><h3>A lecture</h3><p class="help">Teachers can add problems to lectures after signing in on the <a href="../lectures/teach.html">Teacher page</a>.</p></div>';
  dialog(`<div class="dialog-body">
      <h2 id="dialog-title">Add “${esc(p.title)}”</h2>
      <div class="dialog-sub"><h3>A folder</h3>
      ${targets.length ? `<ul class="target-list">${targets.map(t => `<li><button type="button" class="target" data-ref="${esc(t.ref)}"${t.f.problems.includes(id) ? ' disabled' : ''}>
        <span>${esc(t.f.name)}</span><span class="pick-meta">${t.f.problems.includes(id) ? 'Already there' : t.kind === 'class' ? 'Class folder' : plural(t.f.problems.length, 'problem')}</span></button></li>`).join('')}</ul>`
      : '<p class="help">You have no folders yet.</p>'}
        <button type="button" class="btn-quiet" id="new-for" style="margin-top:8px">+ New folder with it</button>
      </div>
      ${lectureLine}
      <div class="dialog-actions"><button type="button" class="btn-quiet" data-close>Close</button></div>
    </div>`, d => {
    d.querySelectorAll('.target').forEach(b => b.addEventListener('click', () => {
      const found = findFolder(b.dataset.ref);
      found.folder.problems.push(id);
      const kept = changed(found.kind);
      closeDialog();
      render();
      flashSaved(kept, `Added to “${found.folder.name}”.${found.kind === 'class' ? ' Publish to show it to everyone.' : ''}`);
    }));
    d.querySelector('#new-for').addEventListener('click', () => {
      const name = `My folder ${ws.folders.length + 1}`;
      ws.folders.push({ id: uniqueId(slugOf(name), new Set(ws.folders.map(f => f.id))), name, problems: [id] });
      const kept = saveWorkspace();
      closeDialog();
      render();
      flashSaved(kept, `Added to a new folder, “${name}”. Rename it from the Problemset page.`);
    });
    const toLecture = d.querySelector('#to-lecture');
    if (toLecture) toLecture.addEventListener('click', () => lectureDialog([id]));
  });
}

// ------------------------------------------------------------------------------------------ lectures
// Change a lecture's problems (meta.json, in the repository) and show the change here at once.
async function changeLecture(slug, change, message) {
  const problems = await commitLecture(teacher, slug, change, message);
  const l = lectures.find(x => x.slug === slug);
  if (l) l.problems = problems.filter(x => get(x.id));
}

function sectionOptions(man, selected = null) {
  return `<option value=""${selected === null ? ' selected' : ''}>With the whole lecture</option>${((man && man.beats) || [])
    .map(b => `<option value="${b.index}"${b.index === selected ? ' selected' : ''}>After “${esc(b.title)}”</option>`).join('')}`;
}

// Add problems (ids) to a lecture of the teacher's choice, pinned to a section.
function lectureDialog(ids, slug = null) {
  const first = get(ids[0]);
  const choices = lectures;
  if (!choices.length) { flash('There are no lectures on the website yet.', 'bad'); closeDialog(); return; }
  dialog(`<form class="dialog-body" id="lecture-form">
      <h2 id="dialog-title">${ids.length === 1 ? `Add “${esc(first.title)}” to a lecture` : `Add ${plural(ids.length, 'problem')} to a lecture`}</h2>
      <label class="field"><span>Lecture</span><select name="lecture" class="plain">${choices.map(l => `<option value="${esc(l.slug)}"${l.slug === slug ? ' selected' : ''}>${esc(l.title)}</option>`).join('')}</select></label>
      <label class="field"><span>Where students meet it</span><select name="section" class="plain"><option value="">With the whole lecture</option></select>
        <small>The player offers a section’s problems when the student reaches its end; all of them are on the lecture’s practice page.</small></label>
      <p class="message bad" id="lecture-msg" hidden></p>
      <div class="dialog-actions">
        <button type="button" class="btn-quiet" data-close>Cancel</button>
        <button type="submit" class="btn">Add to the lecture</button>
      </div>
    </form>`, d => {
    const form = d.querySelector('#lecture-form');
    const fill = async () => {
      const s = form.lecture.value;
      const already = ((lectures.find(l => l.slug === s) || {}).problems || []).find(x => x.id === ids[0]);
      form.section.innerHTML = sectionOptions(await manifest(s), already ? already.section : null);
    };
    fill();
    form.lecture.addEventListener('change', fill);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const s = form.lecture.value;
      const section = form.section.value === '' ? null : Number(form.section.value);
      const button = form.querySelector('button[type=submit]');
      const msg = $('lecture-msg');
      button.disabled = true;
      msg.hidden = true;
      const l = lectures.find(x => x.slug === s);
      try {
        await changeLecture(s, list => [...list.filter(x => !ids.includes(x.id)), ...ids.map(id => ({ id, section }))],
          `Practice problems for: ${l.title}`);
      } catch (err) {
        msg.textContent = err.message;
        msg.hidden = false;
        button.disabled = false;
        return;
      }
      closeDialog();
      await render();
      const where = section === null ? '' : `, ${sectionTitle(await manifest(s), section)}`;
      flash(`Added to “${l.title}”${where}. The website shows it in a minute or two.`, 'good');
    });
  });
}

// On a lecture's page: tick problems from the bank, then choose the lecture section.
function lectureAddDialog(slug) {
  const l = lectures.find(x => x.slug === slug);
  dialog(`<div class="dialog-body wide">
      <h2 id="dialog-title">Add problems to “${esc(l.title)}”</h2>
      <div class="picker"></div>
      <div class="dialog-actions">
        <button type="button" class="btn-quiet" data-close>Cancel</button>
        <button type="button" class="btn" id="pick-add" disabled>Next: choose the section</button>
      </div>
    </div>`, d => {
    const button = d.querySelector('#pick-add');
    const chosen = picker(d, [...bank.values()].sort(byNumber), new Set((l.problems || []).map(x => x.id)), set => {
      button.disabled = !set.size;
    });
    button.addEventListener('click', () => lectureDialog([...chosen], slug));
  });
}

async function removeFromLecture(id, slug, button) {
  const l = lectures.find(x => x.slug === slug);
  if (button.dataset.sure !== '1') {
    button.dataset.sure = '1';
    button.textContent = 'Remove? Click again';
    return;
  }
  button.disabled = true;
  try {
    await changeLecture(slug, list => list.filter(x => x.id !== id), `Practice problems for: ${l.title}`);
  } catch (err) {
    button.disabled = false;
    flash(err.message, 'bad');
    return;
  }
  await render();
  flash(`Took “${get(id).title}” out of “${l.title}”. The website shows it in a minute or two.`);
}

// ------------------------------------------------------------------------------------------ editing
// The problem editor, in the dialog.  into: {folder, kind} to add a new problem to; toBank: save it to the
// bank (else in this browser); choose: let a teacher pick between the two.
// A coding problem takes a while to write: what is written is kept in this browser until it is saved.
function readDraft() {
  let d = null;
  try { d = JSON.parse(store.get(DRAFT_KEY) || 'null'); } catch { /* damaged */ }
  const text = v => (typeof v === 'string' ? v : '');
  const src = d && d.code && d.code.sources;
  if (!src || !['starter', 'solution', 'checks'].every(k => typeof src[k] === 'string')) return null;
  return {
    title: text(d.title), statement: text(d.statement), explanation: text(d.explanation), type: 'program', answer: {},
    topics: Array.isArray(d.topics) ? d.topics.filter(t => typeof t === 'string') : [],
    hints: Array.isArray(d.hints) ? d.hints.filter(t => typeof t === 'string') : [],
    difficulty: Object.hasOwn(LEVELS, d.difficulty) ? Number(d.difficulty) : 2,
    round: Object.hasOwn(ROUNDS, d.round) ? Number(d.round) : 1,
    source: 'hand-written', status: 'approved',
    code: { packages: ['numpy'], seconds: Number(d.code.seconds) || 10, sources: { ...src, samples: '' } },
  };
}
const dropDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch { /* off */ } };

// The files of a published coding problem: as they are in the repository now, which can be newer than the website.
async function codeInRepo(p) {
  const files = await teacher.gh.files(BRANCH);
  const [starter, solution, checks] = await Promise.all(['starter.py', 'solution.py', 'checks.py'].map(name => {
    const f = files.find(x => x.path === `problems/code/${p.id}/${name}`);
    if (!f) throw new Error(`${name} is not in the repository.`);
    return teacher.gh.text(f.sha);
  }));
  return { starter, solution, checks };
}

function mountEditor(box, base, { into = null, toBank = false, choose = false } = {}) {
  const draft = base ? null : readDraft();
  box.innerHTML = (draft ? '<p class="help draft-line">Your unfinished coding problem is back. <button type="button" class="linkish" id="new-draft">Start a new one instead</button></p>' : '')
    + editorHTML(base || draft, { topics: allTopics(allProblems()), bank: toBank, canChooseBank: choose, fresh: !base })
    + (base && (isMine(base.id) || teacher) ? `<div class="danger-zone"><button type="button" class="btn-quiet danger" id="delete-problem">${isMine(base.id) ? 'Delete this problem' : 'Delete from the bank'}</button></div>` : '');
  const form = box.querySelector('form');
  wireEditor(form);
  let keeping = 0;
  const keepDraft = () => {
    clearTimeout(keeping);
    if (base || !box.isConnected || form.querySelector('[name="type"]').value !== 'program') return;
    const val = n => form.querySelector(`[name="${n}"]`).value;
    const r = coding.read();
    if (!r.sources) return;
    store.set(DRAFT_KEY, JSON.stringify({ title: val('title'), statement: val('statement'), explanation: val('explanation'), topics: val('topics').split(',').map(t => t.trim()).filter(Boolean),
      hints: val('hints').split('\n').filter(t => t.trim()), difficulty: (form.querySelector('[name="difficulty"]:checked') || {}).value, round: (form.querySelector('[name="round"]:checked') || {}).value,
      code: { seconds: r.code ? r.code.seconds : 10, sources: r.sources } }));
  };
  const written = () => { clearTimeout(keeping); keeping = setTimeout(keepDraft, 500); };
  const coding = form.querySelector('.code-form') ? wireCodingForm(form, base || draft, { load: teacher ? codeInRepo : null, changed: written }) : null;
  if (coding) {
    const type = form.querySelector('[name="type"]');
    coding.show(type.value === 'program');
    type.addEventListener('change', () => coding.show(type.value === 'program'));
    if (!base) form.addEventListener('input', written);
    $('dialog').addEventListener('close', () => { coding.close(); clearTimeout(keeping); }, { once: true });
  }
  const again = box.querySelector('#new-draft');
  if (again) again.addEventListener('click', () => { dropDraft(); clearTimeout(keeping); coding.close(); mountEditor(box, base, { into, toBank, choose }); });
  const msg = form.querySelector('.editor-msg');
  const say = (text, kind = 'bad') => { msg.textContent = text; msg.className = `message ${kind} editor-msg`; msg.hidden = !text; };
  form.querySelector('[data-edit="cancel"]').addEventListener('click', closeDialog);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const idFor = (inBank, title, b) => {
      if (b && (inBank ? !isMine(b.id) : isMine(b.id))) return b.id;
      const s = slugOf(title) || 'problem';
      if (inBank) return uniqueId(s, new Set([...bank.keys()]));
      return `my-${s.slice(0, 60)}-${Math.random().toString(36).slice(2, 6)}`;
    };
    const save = form.querySelector('button[type="submit"]');
    if (save.disabled) return;
    let code = null, files = null;         // a coding problem's code; the files to publish, when they changed
    if (coding && form.querySelector('[name="type"]').value === 'program') {
      code = base && base.code;
      const words = readEditor(form, base, idFor, { ...(coding.read().code || code || { packages: ['numpy'] }), sources: { starter: '', solution: '', checks: '', samples: '' } });
      if (words.error) { say(words.error); return; }        // before the tests are run, which can take a while
      if (!base || coding.touched() || words.bank !== !!(base && !isMine(base.id))) {
        save.disabled = true;
        say('Trying the solution on the tests…', '');
        const good = await coding.tryIt();
        save.disabled = false;
        if (!box.isConnected || !$('dialog').open) return;
        if (!good || good.error) { say(good ? `Not saved. ${good.error}` : 'Not saved, because the tests were stopped.'); return; }
        code = { ...good.code, sources: good.sources };
        files = good.sources;
      }
    }
    const { problem: read, bank: saveToBank, error } = readEditor(form, base, idFor, code);
    if (error) { say(error); return; }
    // A problem new to the bank must not take the address or number of one published since this page's
    // bank.json was built: that commit would overwrite the other problem's file.
    let newer = [];
    if (saveToBank && !(base && bank.has(base.id))) {
      save.disabled = true;
      say('Publishing…', '');
      let inRepo;
      try {
        inRepo = await repoProblems();
      } catch (err) {
        say(err.message);
        save.disabled = false;
        return;
      }
      newer = inRepo.newer;
      if (inRepo.ids.has(read.id)) read.id = uniqueId(slugOf(read.title) || 'problem', new Set([...bank.keys(), ...inRepo.ids]));
    }
    // the bank's problems are numbered: a changed one keeps its number, a new one takes the next free one
    const number = saveToBank ? (base && base.number) || Math.max(1000, ...[...bank.values(), ...newer].map(p => p.number || 0)) + 1 : undefined;
    const problem = { id: read.id, ...(number ? { number } : {}), ...read };
    if (!saveToBank) delete problem.number;
    // whether this browser's folders or problems change too (a problem published to the bank, alone, doesn't)
    const local = !saveToBank || !!(base && isMine(base.id)) || !!(into && into.kind !== 'class' && !into.folder.problems.includes(problem.id));
    if (saveToBank) {
      save.disabled = true;
      say('Publishing…', '');
      try {
        const { sources, ...rest } = problem.code || {};      // the code goes into files of its own
        await teacher.gh.commit(BRANCH, new Map([[`problems/${problem.id}.json`, `${JSON.stringify(problem.code ? { ...problem, code: rest } : problem, null, 2)}\n`],
          ...(files ? [['starter.py', files.starter], ['solution.py', files.solution], ['checks.py', files.checks], ['samples.json', files.samples]].map(([name, text]) => [`problems/code/${problem.id}/${name}`, text]) : [])]),
          `${base && !isMine(base.id) ? 'Change' : 'Add'} problem ${problem.number}: ${problem.title}`);
      } catch (err) {
        say(err.message);
        save.disabled = false;
        return;
      }
      bank.set(problem.id, problem);
      if (base && isMine(base.id)) replaceMine(base.id, problem.id);
    } else {
      ws.mine[problem.id] = problem;
    }
    if (files) {
      if (!base) dropDraft();
      if (ide && ide.id === problem.id) { ide.close(); ide = null; }      // its page shows the new starter code
    }
    cards.delete(problem.id);
    if (into && !into.folder.problems.includes(problem.id)) {
      into.folder.problems.push(problem.id);
      changed(into.kind);
    }
    const kept = saveWorkspace();
    closeDialog();
    // on the problem's own page, follow it to its new address (a problem moved into the bank gets a number)
    if (new URLSearchParams(location.search).has('p')) history.replaceState(null, '', pageHref(problem));
    await render();
    const later = into && into.kind === 'class' ? ' Publish the class folders to show it there.' : '';
    if (saveToBank) flashSaved(kept || !local, `Published problem ${problem.number}, “${problem.title}”. The website shows it in a minute or two.${later}`);
    else if (kept) flash(`Saved “${problem.title}” in this browser.`, 'good');
    else flash(`“${problem.title}” is on this page, but ${NOT_SAVED.charAt(0).toLowerCase()}${NOT_SAVED.slice(1)}`, 'bad');
  });
  const del = box.querySelector('#delete-problem');
  if (del) del.addEventListener('click', () => deleteProblem(base, del, say));
}

// The problem files on GitHub now: {ids: every id, newer: the problems not yet in this page's bank.json,
// files: every file of the repository}.
async function repoProblems() {
  const all = await teacher.gh.files(BRANCH);
  const files = all.filter(f => /^problems\/[^/]+\.json$/.test(f.path));
  const ids = new Set(files.map(f => f.path.slice('problems/'.length, -'.json'.length)));
  const newer = [];
  for (const f of files) {
    if (bank.has(f.path.slice('problems/'.length, -'.json'.length))) continue;
    try {
      const p = JSON.parse(await teacher.gh.text(f.sha));
      if (p && Number.isInteger(p.number)) newer.push(p);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;   // a broken file has no number to avoid
    }
  }
  return { ids, newer, files: all };
}

// An own problem that was published to the bank: every folder now points to the bank's copy.
function replaceMine(oldId, newId) {
  delete ws.mine[oldId];
  for (const f of ws.folders) f.problems = f.problems.map(x => (x === oldId ? newId : x));
}

// After a delete: on the problem's page, go back to the list it was opened from.  False when the browser
// wouldn't keep the change.
function afterDelete(back) {
  const kept = saveWorkspace();
  closeDialog();
  if (new URLSearchParams(location.search).has('p')) nav(back);
  else render();
  return kept;
}

async function deleteProblem(p, button, say) {
  const back = listFor(p.id).url;
  if (isMine(p.id)) {
    if (button.dataset.sure !== '1') { button.dataset.sure = '1'; button.textContent = 'Delete it? Click again'; return; }
    delete ws.mine[p.id];
    for (const f of ws.folders) f.problems = f.problems.filter(x => x !== p.id);
    flashSaved(afterDelete(back), `Deleted “${p.title}”.`, '');
    return;
  }
  const inLectures = lectures.filter(l => (l.problems || []).some(x => x.id === p.id)).map(l => l.title);
  const inClass = classFolders.filter(f => f.problems.includes(p.id)).map(f => f.name);
  if (inLectures.length || inClass.length) {
    say(`It is still used${inLectures.length ? ` by the lecture${inLectures.length > 1 ? 's' : ''} ${inLectures.map(t => `“${t}”`).join(', ')}` : ''}${inLectures.length && inClass.length ? ' and' : ''}${inClass.length ? ` in the class folder${inClass.length > 1 ? 's' : ''} ${inClass.map(t => `“${t}”`).join(', ')}` : ''}. Take it out of those first.`);
    return;
  }
  if (button.dataset.sure !== '1') { button.dataset.sure = '1'; button.textContent = 'Delete it for everyone? Click again'; return; }
  button.disabled = true;
  try {
    const code = isCoding(p) ? (await teacher.gh.files(BRANCH)).map(f => f.path).filter(f => f.startsWith(`problems/code/${p.id}/`)) : [];
    await teacher.gh.commit(BRANCH, new Map([`problems/${p.id}.json`, ...code].map(f => [f, null])), `Delete problem ${p.number}: ${p.title}`);
  } catch (err) {
    say(err.message);
    button.disabled = false;
    return;
  }
  bank.delete(p.id);
  const local = ws.folders.some(f => f.problems.includes(p.id));
  for (const f of ws.folders) f.problems = f.problems.filter(x => x !== p.id);
  flashSaved(afterDelete(back) || !local, `Deleted problem ${p.number}, “${p.title}”, from the bank.`, '');
}

function editDialog(id) {
  const p = get(id);
  dialog(`<div class="dialog-body wide"><h2 id="dialog-title">Edit ${p.number ? `${p.number}. ` : ''}“${esc(p.title)}”</h2><div id="write"></div></div>`, d => {
    mountEditor(d.querySelector('#write'), p, { toBank: !isMine(id), choose: isMine(id) && !!teacher });
  });
}

// The class folders as they are on GitHub now, tidied as the website build tidies them (trimmed names, no
// nameless folders, no repeated or unknown problems); null when the file can't be read.
async function classFoldersOnGitHub() {
  const { files, newer } = await repoProblems();
  const f = files.find(x => x.path === 'problemset/folders.json');
  if (!f) return [];
  let raw;
  try { raw = JSON.parse(await teacher.gh.text(f.sha)); } catch (e) { if (e instanceof SyntaxError) return null; throw e; }
  const known = new Set([...bank.keys(), ...newer.filter(p => !problemError(p)).map(p => p.id)]);
  return (Array.isArray(raw && raw.folders) ? raw.folders : [])
    .filter(x => x && typeof x.name === 'string' && x.name.trim())
    .map(x => ({ name: x.name.trim(), problems: [...new Set((Array.isArray(x.problems) ? x.problems : []).filter(id => known.has(id)))] }));
}

const sameFolders = (a, b) => a.length === b.length
  && a.every((x, i) => x.name === b[i].name.trim() && x.problems.join('\n') === b[i].problems.join('\n'));

// The moderators' class folders, from the database. Changes not published yet stay on the page.
async function loadClass() {
  if (!ACCOUNT.configured || !ACCOUNT.loadSite || embed || classDirty) return;
  let site;
  try { site = await siteClassFolders(new Set(bank.keys())); } catch { return; }    // the last ones seen stay
  if (classDirty) return;                       // changed meanwhile: from the version it was changed from
  classVersion = site.version;
  const now = site.folders || inBuild;
  if (JSON.stringify(now) === JSON.stringify(classFolders)) return;
  classFolders = JSON.parse(JSON.stringify(now));
  published = JSON.parse(JSON.stringify(now));
  const q = new URLSearchParams(location.search);
  if (!$('dialog').open && !q.has('p') && !q.has('lecture') && !q.has('set') && !q.has('all')) await render();   // pages that show them
}

async function publishForEveryone(button) {
  const fail = text => { if (button) button.disabled = false; flash(text, 'bad'); };
  const folders = classFolders.map(f => ({ id: f.id, name: f.name.trim(), problems: f.problems }));
  let version;
  try {
    // the page couldn't ask before: only over what it was changed from
    if (classVersion === null) {
      const site = await siteClassFolders(new Set(bank.keys()));
      if (!sameFolders(site.folders || inBuild, published)) version = null;
      else classVersion = site.version;
    }
    if (classVersion !== null) version = await ACCOUNT.saveSite('problemset', { folders }, classVersion);
  } catch (err) { fail(err.message); return; }
  if (typeof version !== 'number') {
    fail('Another moderator changed the class folders since this page read them, so yours were not published. Reload the page to see the new folders, then make your change again.');
    return;
  }
  classVersion = version;
  classDirty = false;
  published = JSON.parse(JSON.stringify(classFolders));
  await render();
  flash('Published. Everyone sees the new class folders now.', 'good');
}

async function publishClass() {
  const button = document.querySelector('[data-act="publish-class"]');
  if (button) button.disabled = true;
  if (ACCOUNT.configured) { await publishForEveryone(button); return; }
  // Publishing writes the whole file: if someone changed it since this page read the folders, that change
  // would be lost, so stop and say so instead.
  let now;
  try {
    now = await classFoldersOnGitHub();
  } catch (err) {
    if (button) button.disabled = false;
    flash(err.message, 'bad');
    return;
  }
  if (now && !sameFolders(now, published)) {
    if (button) button.disabled = false;
    flash('The class folders were changed on GitHub since this page read them (by another teacher, or in another tab), so yours were not published. Reload the page to see the new folders, then make your change again.', 'bad');
    return;
  }
  const text = `${JSON.stringify({ folders: classFolders.map(f => ({ name: f.name, problems: f.problems })) }, null, 2)}\n`;
  try {
    await teacher.gh.commit(BRANCH, new Map([['problemset/folders.json', text]]), 'Change the class folders of the Problemset tab');
  } catch (err) {
    if (button) button.disabled = false;
    flash(err.message, 'bad');
    return;
  }
  classDirty = false;
  published = JSON.parse(JSON.stringify(classFolders));
  render();
  flash('Published. Everyone sees the new folders once the website updates, in a minute or two.', 'good');
}

// -------------------------------------------------------------------------------------------- events
function moveIn(list, i, by) {
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  return true;
}

function wire() {
  const app = $('app');
  // On a problem page, ← and → go to the previous and next problem of the list, like its Previous and Next links;
  // not while typing in a field, with a modifier held, or when a dialog is open.
  document.addEventListener('keydown', e => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('dialog[open]')) return;
    const link = document.querySelector(`.pp-steps a[data-step="${e.key === 'ArrowLeft' ? -1 : 1}"]`);
    if (!link) return;
    e.preventDefault();
    nav(link.getAttribute('href'));
  });
  app.addEventListener('click', async e => {
    const link = e.target.closest('a[data-nav]');
    if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      e.preventDefault();
      nav(link.getAttribute('href'));
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const { act, id, ref } = b.dataset;
    if (!['hint', 'solution', 'self'].includes(act)) flashMsg = null;
    if (act === 'hint') {
      cardState(id).hints++;
      refreshCard(id);
      const li = document.querySelector(`[data-body="${CSS.escape(id)}"] .hints li:last-child`);
      if (li) { li.tabIndex = -1; li.focus(); }
    } else if (act === 'solution') {
      const st = cardState(id);
      st.shown = true;
      // "answer seen" not kept: said under the answer, once, after whatever the note said already
      if (!(progress.get(id) && progress.get(id).state === 'solved') && !progress.set(id, 'shown')
          && !(st.note || '').includes(NOT_KEPT.trim())) st.note = `${st.note || ''}${NOT_KEPT}`.trim();
      refreshCard(id, '.solution h3');
    } else if (act === 'self') {
      const st = cardState(id);
      st.marked = true;
      const kept = progress.set(id, b.dataset.ok === '1' ? 'solved' : 'tried');
      st.note = (b.dataset.ok === '1' ? 'Marked as solved.' : 'Marked as tried. Come back to it later.') + (kept ? '' : NOT_KEPT);
      st.noteKind = b.dataset.ok === '1' ? 'good' : '';
      refreshCard(id);
    } else if (act === 'mode') {
      editChosen = b.dataset.mode === 'edit';
      setEditing();
      store.set(UI_KEY, JSON.stringify({ editing: editChosen }));
      await render();
      if (editing && !teacherChecked) { await findTeacher(); render(); }
    } else if (act === 'more-related') {
      showAllRelated = true;
      render();
    } else if (act === 'folder-dialog') folderDialog(ref || null, b.dataset.kind);
    else if (act === 'suggest') suggestDialog();
    else if (act === 'add-public') publicDialog();
    else if (act === 'remove-shared') removeShared(ref, b);
    else if (act === 'add') addDialog(ref);
    else if (act === 'add-to') addToDialog(id, b.dataset.only === 'folders');
    else if (act === 'lecture-dialog') lectureDialog([id]);
    else if (act === 'lecture-add') lectureAddDialog(b.dataset.slug);
    else if (act === 'remove-from-lecture') removeFromLecture(id, b.dataset.slug, b);
    else if (act === 'edit-problem') editDialog(id);
    else if (act === 'move-folder') {
      const found = findFolder(ref);
      const list = found.kind === 'class' ? classFolders : ws.folders;
      if (!moveIn(list, list.indexOf(found.folder), Number(b.dataset.by))) return;
      changed(found.kind);
      render();
      const again = document.querySelector(`[data-act="move-folder"][data-ref="${CSS.escape(ref)}"][data-by="${b.dataset.by}"]`);
      if (again && !again.disabled) again.focus();
    } else if (act === 'move-problem' || act === 'remove-problem') {
      const found = findFolder(new URLSearchParams(location.search).get('folder'));
      if (!found) return;
      const list = found.folder.problems;
      if (act === 'remove-problem') {
        list.splice(list.indexOf(id), 1);
        const kept = changed(found.kind);
        render();
        flashSaved(kept, `Took “${get(id).title}” out of this folder.`, '');
        return;
      }
      if (!moveIn(list, list.indexOf(id), Number(b.dataset.by))) return;
      changed(found.kind);
      render();
      const again = document.querySelector(`[data-act="move-problem"][data-id="${CSS.escape(id)}"][data-by="${b.dataset.by}"]`);
      if (again && !again.disabled) again.focus();
    } else if (act === 'publish-class') publishClass();
    else if (act === 'discard-class') {
      classFolders = JSON.parse(JSON.stringify(published));
      classDirty = false;
      const q = new URLSearchParams(location.search);
      if (q.has('folder') && !findFolder(q.get('folder'))) nav('');
      else render();
    }
  });
  app.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.classList.contains('answer')) check(e.target.dataset.id);
    if (e.target.id === 'goto') {
      const key = e.target.n.value.trim().replace(/^#/, '');
      const p = key && fromKey(key);
      if (p) nav(pageHref(p));
      else { $('goto-msg').textContent = key ? `There is no problem ${key}.` : 'Type a problem’s number.'; $('goto-msg').hidden = false; }
    }
  });
  app.addEventListener('input', e => {
    const form = e.target.closest('form.answer');
    if (form) {
      const st = cardState(form.dataset.id);
      if (e.target.dataset.written) st.written = e.target.value;
      else if (e.target.dataset.part !== undefined) {
        st.values[Number(e.target.dataset.part)] = e.target.value;
        st.verdicts[Number(e.target.dataset.part)] = undefined;
      }
      return;
    }
    if (e.target.closest('#filters')) applyFilters();
  });
  app.addEventListener('change', e => {
    const form = e.target.closest('form.answer');
    if (form && e.target.type === 'radio') cardState(form.dataset.id).values[Number(e.target.dataset.part)] = e.target.value;
  });
  $('dialog').addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target === $('dialog')) closeDialog();
  });
  window.addEventListener('popstate', () => { showAllRelated = false; flashMsg = null; render(); });
  window.addEventListener('beforeunload', e => { if (classDirty) { e.preventDefault(); e.returnValue = ''; } });
}

// --------------------------------------------------------------------------------------------- start
// Inside a lesson: only the problem, with links opening in the whole window, and the lesson's frame as tall as it.
function embedded() {
  document.body.classList.add('embed');
  const base = document.createElement('base');
  base.target = '_top';
  document.head.appendChild(base);
  let frame = null;
  try { frame = window.frameElement; } catch { /* another site's page */ }
  if (!frame || !window.ResizeObserver) return;
  const main = document.querySelector('main');
  new ResizeObserver(() => { frame.style.height = `${Math.ceil(main.getBoundingClientRect().height)}px`; }).observe(main);
}

async function start() {
  ws = loadWorkspace();
  try { editChosen = !!JSON.parse(store.get(UI_KEY) || '{}').editing; } catch { editChosen = false; }
  if (embed) embedded();
  let data;
  try {
    [data, lectures] = await Promise.all([loadBank(), loadLectures()]);
  } catch (e) {
    $('notice').textContent = e.message;   // a whole sentence: see loadBank()
    $('notice').hidden = false;
    return;
  }
  bank = new Map(data.problems.map(p => [p.id, p]));
  inBuild = data.folders;
  classFolders = JSON.parse(JSON.stringify(keptClassFolders(new Set(bank.keys())) || inBuild));
  published = JSON.parse(JSON.stringify(classFolders));
  wire();
  let could = mayEdit();
  setEditing();
  await render();
  // Someone who may edit signed in, or out: the page with or without its editing.
  const followAccount = async () => {
    if (could === mayEdit()) return;
    could = mayEdit();
    if (editing && !could) closeDialog();
    setEditing();
    await render();
    if (editing && !teacherChecked) { await findTeacher(); render(); }
  };
  // Signed in or out, or a folder shared or taken down: the shared folders again.
  if (ACCOUNT.configured && ACCOUNT.on) {
    ACCOUNT.on(what => {
      if (what === 'auth') { followAccount(); if (classVersion === null) loadClass(); }
      if (what === 'auth' || what === 'shared') loadShared();
    });
    followAccount();             // signed in while the page was being drawn
    loadShared();
    loadClass();
  }
  if (editing && !teacherChecked) { await findTeacher(); render(); }
}

start();
