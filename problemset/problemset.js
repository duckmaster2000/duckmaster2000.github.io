// The Problemset tab: folders of problems, practice with hints and answers, and the problems of a lecture.
//
//   ./                     the folders
//   ?folder=c-<id>         a class folder (problemset/folders.json, the same for everyone)
//   ?folder=m-<id>         one of your own folders (kept in this browser)
//   ?all  [&round=&topic=&level=&type=&q=]   the whole bank, filtered
//   ?lecture=<slug>        the problems attached to a lecture, by section, and related ones
//   ?set=<id>,<id>&title=  a given list, such as the problems missed in a test
//   #p-<id>                opens that problem
//
// Anyone can make folders and write problems of their own; they stay in this browser.  A teacher signed in on
// the Teacher page can also change the class folders and the bank: those changes are commits to the repository.

import {
  TYPES, LEVELS, ROUNDS, roundOf, SOURCES, loadBank, loadLectures, allTopics, problemError,
  checkPart, partPlaceholder, markdown, solutionHTML, progress,
} from './problems.js';
import { editorHTML, wireEditor, readEditor, slugOf } from './editor.js';
import { GitHub } from '../lectures/github.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WS_KEY = 'prep.problemset.v1';
const UI_KEY = 'prep.problemset.ui';
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const BRANCH = 'main';
const RELATED = 6;

let bank = new Map();          // the published problems
let classFolders = [];         // [{id, name, problems}] as published, or as the teacher is changing them
let classDirty = false;        // the teacher changed the class folders and has not published yet
let ws = { folders: [], mine: {} };
let lectures = [];
let editing = false;
let teacher = null;            // {gh, repo} once a Teacher-page sign-in is found and allowed to push
let teacherChecked = false;
const cards = new Map();       // what has been typed and shown on each problem: id -> state
let open = new Set();          // problems shown open in this view
let showAllRelated = false;

// ------------------------------------------------------------------------------------------- storage
const store = {
  get(k) { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};

function loadWorkspace() {
  let raw = null;
  try { raw = JSON.parse(store.get(WS_KEY) || 'null'); } catch { /* start empty */ }
  const out = { folders: [], mine: {} };
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, p] of Object.entries(raw.mine || {})) {
    if (id.startsWith('my-') && !problemError(p, id)) out.mine[id] = p;
  }
  for (const f of Array.isArray(raw.folders) ? raw.folders : []) {
    if (!f || typeof f.id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(f.id) || typeof f.name !== 'string') continue;
    out.folders.push({ id: f.id, name: f.name.slice(0, 80), problems: (Array.isArray(f.problems) ? f.problems : []).filter(x => typeof x === 'string') });
  }
  return out;
}

function saveWorkspace() {
  if (!store.set(WS_KEY, JSON.stringify(ws))) flash('This browser would not save the change (its storage is full or switched off).', 'bad');
}

const get = id => ws.mine[id] || bank.get(id) || null;
const isMine = id => Object.prototype.hasOwnProperty.call(ws.mine, id);
const allProblems = () => [...bank.values(), ...Object.values(ws.mine)];

// --------------------------------------------------------------------------------------------- teacher
// The Teacher page keeps its sign-in (lectures.token, lectures.repo); a teacher can change what everyone sees.
async function findTeacher() {
  if (teacherChecked) return teacher;
  teacherChecked = true;
  const token = store.get('lectures.token');
  const m = /^([\w.-]+)\/([\w.-]+)$/.exec(store.get('lectures.repo') || '');
  if (!token || !m) return null;
  const api = LOCAL ? (store.get('lectures.api') || 'https://api.github.com') : 'https://api.github.com';
  const gh = new GitHub({ token, owner: m[1], repo: m[2], api });
  try {
    const r = await gh.repository();
    if (r.permissions && r.permissions.push) teacher = { gh, repo: `${m[1]}/${m[2]}` };
  } catch { /* not signed in any more: own folders only */ }
  return teacher;
}

const canEditClass = () => editing && !!teacher;

// ------------------------------------------------------------------------------------------- helpers
// A one-line message under the page title.  It survives the re-render that usually follows a change, and goes
// with the next action or page.
let flashMsg = null;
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
  return null;
}

const folderEditable = kind => editing && (kind === 'mine' || (kind === 'class' && !!teacher));

function uniqueId(base, taken) {
  let id = base || 'folder';
  for (let k = 2; taken.has(id); k++) id = `${base}-${k}`;
  return id;
}

function nav(search) {
  history.pushState(null, '', search || location.pathname);
  open = new Set();
  flashMsg = null;
  showAllRelated = false;
  render();
  window.scrollTo(0, 0);
}

function testLink(ids, title) {
  const q = new URLSearchParams({ set: ids.join(','), title });
  return `test.html?${q}`;
}

// ------------------------------------------------------------------------------------------- chrome
function head(title, lead, extra = '') {
  return `<div class="ps-head">
      <div class="ps-head-text"><h1>${esc(title)}</h1>${lead ? `<p>${lead}</p>` : ''}</div>
      <div class="ps-tools">${extra}
        <div class="mode-switch" role="group" aria-label="Mode">
          <button type="button" data-act="mode" data-mode="practise" aria-pressed="${!editing}">Practise</button>
          <button type="button" data-act="mode" data-mode="edit" aria-pressed="${editing}">Edit</button>
        </div>
      </div>
    </div>
    ${editBar()}
    <p class="ps-flash message" hidden></p>`;
}

function editBar() {
  if (!editing) return '';
  let text;
  if (!teacherChecked) text = 'Edit mode. Checking for a teacher sign-in…';
  else if (teacher) text = `Edit mode, as a teacher of ${esc(teacher.repo)}. Your own folders save in this browser; class folders and bank problems change for everyone when you publish.`;
  else text = 'Edit mode. Your folders and problems are saved in this browser only. To change the class folders or the bank, sign in on the <a href="../lectures/teach.html">Teacher page</a>.';
  return `<div class="ps-editbar">
      <p>${text}</p>
      ${classDirty ? '<div class="row"><span class="dirty">Class folders changed</span><button type="button" class="btn-quiet" data-act="discard-class">Discard</button><button type="button" class="btn" data-act="publish-class">Publish</button></div>' : ''}
    </div>`;
}

function tool(label, title, act, data = {}, disabled = false) {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button type="button" class="tool" title="${esc(title)}" aria-label="${esc(title)}" data-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
}

// --------------------------------------------------------------------------------------------- home
function folderCard(f, kind, i, list) {
  const ref = `${kind === 'class' ? 'c' : 'm'}-${f.id}`;
  const titles = f.problems.map(get).filter(Boolean).map(p => p.title);
  const editable = folderEditable(kind);
  return `<div class="folder-card">
      <a class="folder-open" href="?folder=${esc(ref)}" data-nav>
        <span class="folder-card-name">${esc(f.name)}</span>
        <span class="folder-card-count">${esc(countLine(f.problems))}</span>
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
  document.title = 'Problemset · USAAIO Prep';
  const all = allProblems();
  const withProblems = lectures.filter(l => (l.problems || []).length);
  const mine = ws.folders;
  return `${head('Problemset', 'Olympiad-style problems with hints and worked answers. Open a folder to practise, or make a mock test from any mix of lectures and topics.',
      '<a class="btn" href="test.html">Make a mock test</a>')}
    <div class="folder-grid">
      <div class="folder-card all-card">
        <a class="folder-open" href="?all" data-nav>
          <span class="folder-card-name">All problems</span>
          <span class="folder-card-count">${esc(countLine(all.map(p => p.id)))}</span>
          <span class="folder-card-items" aria-hidden="true"><span>${plural(allTopics(all).length, 'topic')}</span><span>Search and filter by round, topic, level and type</span></span>
        </a>
      </div>
      ${classFolders.map((f, i) => folderCard(f, 'class', i, classFolders)).join('')}
      ${canEditClass() ? '<button type="button" class="folder-new" data-act="folder-dialog" data-kind="class"><span class="plus" aria-hidden="true">+</span>New class folder</button>' : ''}
    </div>
    <h2 class="ps-sub">Your folders</h2>
    ${mine.length || editing ? `<div class="folder-grid">
      ${mine.map((f, i) => folderCard(f, 'mine', i, mine)).join('')}
      ${editing ? '<button type="button" class="folder-new" data-act="folder-dialog" data-kind="mine"><span class="plus" aria-hidden="true">+</span>New folder</button>' : ''}
    </div>` : `<p class="ps-quiet">Collect problems in folders of your own: switch to <button type="button" class="linkish" data-act="mode" data-mode="edit">Edit</button>. They are kept in this browser.</p>`}
    ${withProblems.length ? `<h2 class="ps-sub">From the lectures</h2>
    <ul class="ps-lectures">${withProblems.map(l => `<li><a href="?lecture=${esc(l.slug)}" data-nav>${esc(l.title)}</a><span>${esc(countLine(l.problems.map(x => x.id).filter(get)))}</span></li>`).join('')}</ul>` : ''}`;
}

// ------------------------------------------------------------------------------------------ problems
function cardState(id) {
  if (!cards.has(id)) cards.set(id, { values: [], verdicts: [], hints: 0, shown: false, note: '', noteKind: '', written: '' });
  return cards.get(id);
}

function levelTag(p) {
  return `<span class="level l${p.difficulty}">${esc(LEVELS[p.difficulty])}</span>`;
}

function mark(id) {
  const s = progress.get(id);
  if (!s) return '<span class="prob-mark" aria-hidden="true"></span>';
  if (s.state === 'solved') return '<span class="prob-mark solved" title="Solved">✓</span>';
  if (s.state === 'shown') return '<span class="prob-mark shown" title="Answer seen">○</span>';
  return '<span class="prob-mark tried" title="Tried">·</span>';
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

function bodyHTML(p) {
  const st = cardState(p.id);
  const parts = p.answer.parts || [];
  const hints = p.hints || [];
  const facts = [esc(ROUNDS[roundOf(p)]), levelTag(p), esc(TYPES[p.type]),
    `<span>${p.topics.map(t => `<a href="?all&amp;topic=${encodeURIComponent(t)}" data-nav>${esc(t)}</a>`).join(', ')}</span>`];
  if (isMine(p.id)) facts.push('<span class="tag">Yours</span>');
  else if (p.status !== 'approved') facts.push('<span class="tag" title="The answer has not been checked by a teacher yet">Answer not checked yet</span>');
  if (p.source === 'olympiad') facts.push(esc(p.origin || SOURCES.olympiad));
  const self = !parts.length;
  return `<div class="prob-facts">${facts.join('<span class="sep">·</span>')}</div>
    <div class="md statement">${markdown(p.statement)}</div>
    <form class="answer" data-id="${esc(p.id)}" autocomplete="off">
      ${self ? `<label class="part part-written"><span>Your answer <small>(only for you: compare it with the model answer)</small></span>
        <textarea rows="4" data-written="1">${esc(st.written)}</textarea></label>` : parts.map((part, k) => partInput(p, part, k, st)).join('')}
      <div class="prob-actions">
        ${self ? '' : '<button type="submit" class="btn">Check</button>'}
        ${st.hints < hints.length ? `<button type="button" class="btn-quiet bordered" data-act="hint" data-id="${esc(p.id)}">${hints.length > 1 ? `Hint ${st.hints + 1} of ${hints.length}` : 'Hint'}</button>` : ''}
        ${st.shown ? '' : `<button type="button" class="btn-quiet" data-act="solution" data-id="${esc(p.id)}">${self ? 'Show the model answer' : 'Show the answer'}</button>`}
      </div>
      <p class="feedback ${st.noteKind}" role="status">${esc(st.note)}</p>
    </form>
    ${st.hints ? `<ol class="hints">${hints.slice(0, st.hints).map((h, k) => `<li><span class="n">Hint ${k + 1}</span><div class="md">${markdown(h)}</div></li>`).join('')}</ol>` : ''}
    ${st.shown ? solutionHTML(p) + (self && !st.marked ? `<div class="self-mark"><span>Did you have it?</span>
      <button type="button" class="btn-quiet bordered" data-act="self" data-id="${esc(p.id)}" data-ok="1">Yes</button>
      <button type="button" class="btn-quiet bordered" data-act="self" data-id="${esc(p.id)}" data-ok="0">Not quite</button></div>` : '') : ''}`;
}

// ctx: {ref, editable} when the list is a folder
function probItem(p, n, ctx = {}) {
  const isOpen = open.has(p.id);
  const canEditProblem = editing && (isMine(p.id) || !!teacher);
  const toolsHTML = editing ? [
    ctx.editable && tool('↑', 'Move up', 'move-problem', { id: p.id, by: -1 }, ctx.first),
    ctx.editable && tool('↓', 'Move down', 'move-problem', { id: p.id, by: 1 }, ctx.last),
    canEditProblem && tool('Edit', `Edit “${p.title}”`, 'edit-problem', { id: p.id }),
    !ctx.editable && tool('Add to…', `Add “${p.title}” to a folder`, 'add-to', { id: p.id }),
    ctx.editable && tool('Remove', `Take “${p.title}” out of this folder`, 'remove-problem', { id: p.id }),
  ].filter(Boolean).join('') : '';
  return `<li class="prob${isOpen ? ' is-open' : ''}" id="p-${esc(p.id)}" data-id="${esc(p.id)}">
      <div class="prob-head">
        <button type="button" class="prob-toggle" data-act="toggle" data-id="${esc(p.id)}" aria-expanded="${isOpen}" aria-controls="b-${esc(p.id)}">
          <span class="prob-n">${n}</span>
          <span class="prob-title">${esc(p.title)}</span>
          <span class="prob-round">${esc(ROUNDS[roundOf(p)])}</span>
          <span class="prob-level l${p.difficulty}">${esc(LEVELS[p.difficulty])}</span>
          ${mark(p.id)}
        </button>
        ${toolsHTML ? `<span class="tools">${toolsHTML}</span>` : ''}
      </div>
      <div class="prob-body" id="b-${esc(p.id)}"${isOpen ? '' : ' hidden'}>${isOpen ? bodyHTML(p) : ''}</div>
    </li>`;
}

function probList(list, ctx = {}, start = 1) {
  return `<ol class="probs">${list.map((p, i) => probItem(p, start + i, { ...ctx, first: i === 0, last: i === list.length - 1 })).join('')}</ol>`;
}

function refreshCard(id, focus) {
  document.querySelectorAll(`.prob[data-id="${CSS.escape(id)}"]`).forEach(li => {
    const p = get(id);
    if (!p) return;
    li.querySelector('.prob-head .prob-mark').outerHTML = mark(id);
    li.querySelector('.prob-body').innerHTML = bodyHTML(p);
    if (focus) {
      const target = li.querySelector(focus);
      if (target) target.focus({ preventScroll: true });
    }
  });
}

function toggle(id, force) {
  const li = document.querySelector(`.prob[data-id="${CSS.escape(id)}"]`);
  if (!li) return;
  const show = force ?? !open.has(id);
  if (show) open.add(id); else open.delete(id);
  li.classList.toggle('is-open', show);
  li.querySelector('.prob-toggle').setAttribute('aria-expanded', String(show));
  const body = li.querySelector('.prob-body');
  body.hidden = !show;
  body.innerHTML = show ? bodyHTML(get(id)) : '';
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
    progress.set(id, 'solved');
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
    if (results.includes('wrong')) progress.set(id, 'tried');
  }
  refreshCard(id, 'button[type="submit"]');
}

// -------------------------------------------------------------------------------------------- views
function folderView(ref) {
  const found = findFolder(ref);
  if (!found) {
    return `<a class="back-link" href="./" data-nav>← Problemset</a><p class="notice">There is no such folder here. It may have been renamed, or made in another browser.</p>`;
  }
  const { folder, kind } = found;
  document.title = `${folder.name} · Problemset`;
  const list = folder.problems.map(get).filter(Boolean);
  const editable = folderEditable(kind);
  return `<a class="back-link" href="./" data-nav>← Problemset</a>
    <div class="folder-title-row">
      <h1 class="folder-title" tabindex="-1">${esc(folder.name)}</h1>
      <span class="folder-title-count">${esc(countLine(list.map(p => p.id)))}${kind === 'class' ? '' : ' · yours'}</span>
      <span class="folder-actions">
        ${editable ? `<button type="button" class="btn-quiet" data-act="folder-dialog" data-ref="${esc(ref)}">Rename or delete</button>
        <button type="button" class="btn-quiet bordered" data-act="add" data-ref="${esc(ref)}">Add problems</button>` : ''}
        ${list.length ? `<a class="btn-quiet bordered" href="${esc(testLink(list.map(p => p.id), folder.name))}">Test yourself</a>` : ''}
        ${mode()}
      </span>
    </div>
    ${editBar()}
    <p class="ps-flash message" hidden></p>
    ${list.length ? probList(list, { ref, editable }) : `<p class="ps-quiet">${editable ? 'Empty. Use “Add problems”.' : 'This folder is empty.'}</p>`}`;
}

function mode() {
  return `<span class="mode-switch" role="group" aria-label="Mode">
      <button type="button" data-act="mode" data-mode="practise" aria-pressed="${!editing}">Practise</button>
      <button type="button" data-act="mode" data-mode="edit" aria-pressed="${editing}">Edit</button>
    </span>`;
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
    && (!text || `${p.title}\n${p.statement}\n${p.topics.join(' ')}`.toLowerCase().includes(text)))
    .sort((a, b) => roundOf(a) - roundOf(b) || a.difficulty - b.difficulty || a.title.localeCompare(b.title));
}

// The heading of the filtered list: the topic, else the round, else all problems.
function listTitle(q) {
  const topic = q.get('topic') || '';
  const round = ROUNDS[q.get('round')];
  if (topic) return `${topic[0].toUpperCase()}${topic.slice(1)}${round ? ` · ${round}` : ''}`;
  return round ? `${round} problems` : 'All problems';
}

function allView(q) {
  const topic = q.get('topic') || '';
  const title = listTitle(q);
  document.title = `${title} · Problemset`;
  const all = allProblems();
  const topics = allTopics(all);
  const list = filtered(q);
  const ids = list.map(p => p.id);
  return `<a class="back-link" href="./" data-nav>← Problemset</a>
    <div class="folder-title-row">
      <h1 class="folder-title" tabindex="-1">${esc(title)}</h1>
      <span class="folder-title-count" id="shown-count">${list.length === all.length ? esc(countLine(ids)) : `${list.length} of ${all.length} problems`}</span>
      <span class="folder-actions">
        <a class="btn-quiet bordered" id="test-these" href="${esc(testLink(ids, title === 'All problems' ? 'Practice test' : title))}"${list.length ? '' : ' hidden'}>Test yourself on these</a>
        ${mode()}
      </span>
    </div>
    ${editBar()}
    <p class="ps-flash message" hidden></p>
    <form class="filters" id="filters" role="search">
      <input type="search" name="q" value="${esc(q.get('q') || '')}" placeholder="Search problems" aria-label="Search problems">
      <select name="round" aria-label="Round"><option value="">Every round</option>${Object.entries(ROUNDS).map(([k, v]) => `<option value="${k}"${k === q.get('round') ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <select name="topic" aria-label="Topic"><option value="">Every topic</option>${topics.map(t => `<option${t === topic ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <select name="level" aria-label="Difficulty"><option value="">Any difficulty</option>${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}"${k === q.get('level') ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <select name="type" aria-label="Type"><option value="">Any type</option>${Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${k === q.get('type') ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" name="unsolved" value="1"${q.get('unsolved') === '1' ? ' checked' : ''}> Not solved yet</label>
    </form>
    <div id="results">${list.length ? probList(list) : '<p class="ps-quiet">No problem matches. Try fewer filters.</p>'}</div>`;
}

function applyFilters() {
  const form = $('filters');
  const q = new URLSearchParams();
  q.set('all', '');
  for (const [k, v] of new FormData(form)) if (v) q.set(k, v);
  history.replaceState(null, '', `?${q.toString().replace('all=', 'all')}`);
  const list = filtered(q);
  const total = allProblems().length;
  $('results').innerHTML = list.length ? probList(list) : '<p class="ps-quiet">No problem matches. Try fewer filters.</p>';
  $('shown-count').textContent = list.length === total ? countLine(list.map(p => p.id)) : `${list.length} of ${total} problems`;
  const title = listTitle(q);
  $('test-these').hidden = !list.length;
  $('test-these').href = testLink(list.map(p => p.id), title === 'All problems' ? 'Practice test' : title);
  document.querySelector('.folder-title').textContent = title;
  document.title = `${title} · Problemset`;
}

let manifests = new Map();
async function manifest(slug) {
  if (!manifests.has(slug)) {
    manifests.set(slug, fetch(`../lectures/rendered/${encodeURIComponent(slug)}/manifest.json`, { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : null)).catch(() => null));
  }
  return manifests.get(slug);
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
    .filter(x => x.n).sort((a, b) => b.n - a.n || a.p.difficulty - b.p.difficulty || a.p.title.localeCompare(b.p.title))
    .map(x => x.p);
  const shownRelated = showAllRelated ? related : related.slice(0, RELATED);
  let n = 1;
  const sections = keys.map(k => {
    const list = groups.get(k);
    const b = k === 'all' ? null : beats.get(k);
    const title = k === 'all' ? 'For the whole lecture' : b ? `After “${esc(b.title)}”` : `After section ${k + 1}`;
    const html = `<section class="ps-group" id="s${k === 'all' ? 'all' : k}">
        <div class="ps-group-head"><h2>${title}</h2>${b ? `<a href="../lectures/?lecture=${esc(slug)}&amp;slide=${b.slide}">Watch this part</a>` : ''}</div>
        ${probList(list, {}, n)}
      </section>`;
    n += list.length;
    return html;
  }).join('');
  return `<a class="back-link" href="../lectures/?lecture=${esc(slug)}">← Back to the lecture</a>
    <div class="folder-title-row">
      <h1 class="folder-title" tabindex="-1">${esc(l.title)}</h1>
      <span class="folder-title-count">${esc(countLine([...ids]))}</span>
      <span class="folder-actions">
        ${ids.size ? `<a class="btn-quiet bordered" href="test.html?lecture=${esc(slug)}">Test yourself</a>` : ''}
        ${mode()}
      </span>
    </div>
    ${editBar()}
    <p class="ps-flash message" hidden></p>
    ${sections || '<p class="ps-quiet">No problems are attached to this lecture yet. A teacher can attach them on the Teacher page.</p>'}
    ${related.length ? `<section class="ps-group" id="related">
        <div class="ps-group-head"><h2>Related, from the bank</h2><span>Same topics: ${esc([...topics].join(', '))}</span></div>
        ${probList(shownRelated, {}, n)}
        ${related.length > shownRelated.length ? `<button type="button" class="btn-quiet bordered more-btn" data-act="more-related">Show ${related.length - shownRelated.length} more</button>` : ''}
      </section>` : ''}`;
}

// A list given in the address, e.g. the problems missed in a test: ?set=<id>,<id>&title=...
function setView(q) {
  const list = (q.get('set') || '').split(',').map(get).filter(Boolean);
  const title = (q.get('title') || 'Problems').slice(0, 120);
  document.title = `${title} · Problemset`;
  return `<a class="back-link" href="./" data-nav>← Problemset</a>
    <div class="folder-title-row">
      <h1 class="folder-title" tabindex="-1">${esc(title)}</h1>
      <span class="folder-title-count">${esc(countLine(list.map(p => p.id)))}</span>
      <span class="folder-actions">
        ${list.length ? `<a class="btn-quiet bordered" href="${esc(testLink(list.map(p => p.id), title))}">Test yourself</a>` : ''}
        ${mode()}
      </span>
    </div>
    ${editBar()}
    <p class="ps-flash message" hidden></p>
    ${list.length ? probList(list) : '<p class="ps-quiet">None of these problems are in the bank any more.</p>'}`;
}

// ------------------------------------------------------------------------------------------- render
async function render() {
  const q = new URLSearchParams(location.search);
  let html;
  if (q.has('lecture')) html = lectureView(q.get('lecture'), await manifest(q.get('lecture')));
  else if (q.has('folder')) html = folderView(q.get('folder'));
  else if (q.has('set')) html = setView(q);
  else if (q.has('all') || q.has('topic')) html = allView(q);
  else html = homeView();
  $('app').innerHTML = html;
  showFlash();
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash.startsWith('p-') && get(hash.slice(2)) && document.getElementById(hash)) {
    toggle(hash.slice(2), true);
    document.getElementById(hash).scrollIntoView({ block: 'start' });
  } else if (hash && document.getElementById(hash)) {
    const section = document.getElementById(hash);
    const first = section.querySelector('.prob');
    if (first) toggle(first.dataset.id, true);
    section.scrollIntoView({ block: 'start' });
  }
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
        changed(found.kind);
        closeDialog();
        if (new URLSearchParams(location.search).get('folder') === ref) nav('');
        else render();
        flash(`Deleted “${name}”. Its problems are still in the bank.`);
      });
    }
  });
}

function changed(kind) {
  if (kind === 'class') {
    classDirty = true;
  } else {
    saveWorkspace();
  }
}

function addDialog(ref) {
  const found = findFolder(ref);
  if (!found) return;
  const { folder, kind } = found;
  const pool = kind === 'class' ? [...bank.values()] : allProblems();
  const topics = allTopics(pool);
  const canWrite = kind === 'mine' || !!teacher;
  dialog(`<div class="dialog-body wide">
      <h2 id="dialog-title">Add to “${esc(folder.name)}”</h2>
      ${canWrite ? `<div class="segmented add-switch" role="radiogroup" aria-label="How">
        <label><input type="radio" name="how" value="bank" checked><span>From the bank</span></label>
        <label><input type="radio" name="how" value="new"><span>Write a new problem</span></label>
      </div>` : ''}
      <div id="pick">
        <div class="filters compact">
          <input type="search" id="pick-q" placeholder="Search" aria-label="Search">
          <select id="pick-round" aria-label="Round"><option value="">Every round</option>${Object.entries(ROUNDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
          <select id="pick-topic" aria-label="Topic"><option value="">Every topic</option>${topics.map(t => `<option>${esc(t)}</option>`).join('')}</select>
          <select id="pick-level" aria-label="Difficulty"><option value="">Any difficulty</option>${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        </div>
        <ul class="pick-list" id="pick-list"></ul>
        <div class="dialog-actions">
          <button type="button" class="btn-quiet" data-close>Cancel</button>
          <button type="button" class="btn" id="pick-add" disabled>Add</button>
        </div>
      </div>
      <div id="write" hidden></div>
    </div>`, d => {
    const chosen = new Set();
    const inFolder = new Set(folder.problems);
    const draw = () => {
      const q = d.querySelector('#pick-q').value.trim().toLowerCase();
      const t = d.querySelector('#pick-topic').value;
      const lv = Number(d.querySelector('#pick-level').value) || 0;
      const r = Number(d.querySelector('#pick-round').value) || 0;
      const list = pool.filter(p => (!t || p.topics.includes(t)) && (!lv || p.difficulty === lv) && (!r || roundOf(p) === r)
        && (!q || `${p.title}\n${p.statement}`.toLowerCase().includes(q)))
        .sort((a, b) => roundOf(a) - roundOf(b) || a.difficulty - b.difficulty || a.title.localeCompare(b.title));
      d.querySelector('#pick-list').innerHTML = list.map(p => {
        const has = inFolder.has(p.id);
        return `<li><label class="pick${has ? ' has' : ''}">
          <input type="checkbox" value="${esc(p.id)}"${has || chosen.has(p.id) ? ' checked' : ''}${has ? ' disabled' : ''}>
          <span class="pick-title">${esc(p.title)}${isMine(p.id) ? ' <span class="tag">Yours</span>' : ''}</span>
          <span class="pick-meta">${has ? 'In this folder' : `${esc(ROUNDS[roundOf(p)])} · ${esc(LEVELS[p.difficulty])} · ${esc(p.topics.join(', '))}`}</span>
        </label></li>`;
      }).join('') || '<li class="ps-quiet">Nothing matches.</li>';
    };
    const count = () => {
      d.querySelector('#pick-add').disabled = !chosen.size;
      d.querySelector('#pick-add').textContent = chosen.size ? `Add ${plural(chosen.size, 'problem')}` : 'Add';
    };
    draw();
    count();
    for (const id of ['pick-q', 'pick-round', 'pick-topic', 'pick-level']) d.querySelector(`#${id}`).addEventListener('input', draw);
    d.querySelector('#pick-list').addEventListener('change', e => {
      if (e.target.checked) chosen.add(e.target.value); else chosen.delete(e.target.value);
      count();
    });
    d.querySelector('#pick-add').addEventListener('click', () => {
      folder.problems.push(...[...chosen].filter(id => !inFolder.has(id)));
      changed(kind);
      closeDialog();
      render();
      flash(`Added ${plural(chosen.size, 'problem')}.${kind === 'class' ? ' Publish to show them to everyone.' : ''}`, 'good');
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

function addToDialog(id) {
  const p = get(id);
  const targets = [
    ...ws.folders.map(f => ({ f, kind: 'mine', ref: `m-${f.id}` })),
    ...(teacher && !isMine(id) ? classFolders.map(f => ({ f, kind: 'class', ref: `c-${f.id}` })) : []),
  ];
  dialog(`<div class="dialog-body">
      <h2 id="dialog-title">Add “${esc(p.title)}” to a folder</h2>
      ${targets.length ? `<ul class="target-list">${targets.map(t => `<li><button type="button" class="target" data-ref="${esc(t.ref)}"${t.f.problems.includes(id) ? ' disabled' : ''}>
        <span>${esc(t.f.name)}</span><span class="pick-meta">${t.f.problems.includes(id) ? 'Already there' : t.kind === 'class' ? 'Class folder' : plural(t.f.problems.length, 'problem')}</span></button></li>`).join('')}</ul>`
      : '<p class="help">You have no folders yet.</p>'}
      <div class="dialog-actions">
        <button type="button" class="btn-quiet push-left" id="new-for">New folder</button>
        <button type="button" class="btn-quiet" data-close>Close</button>
      </div>
    </div>`, d => {
    d.querySelectorAll('.target').forEach(b => b.addEventListener('click', () => {
      const found = findFolder(b.dataset.ref);
      found.folder.problems.push(id);
      changed(found.kind);
      closeDialog();
      render();
      flash(`Added to “${found.folder.name}”.${found.kind === 'class' ? ' Publish to show it to everyone.' : ''}`, 'good');
    }));
    d.querySelector('#new-for').addEventListener('click', () => {
      const name = `My folder ${ws.folders.length + 1}`;
      ws.folders.push({ id: uniqueId(slugOf(name), new Set(ws.folders.map(f => f.id))), name, problems: [id] });
      saveWorkspace();
      closeDialog();
      render();
      flash(`Added to a new folder, “${name}”. Rename it from the Problemset page.`, 'good');
    });
  });
}

// The problem editor, in the dialog.  into: {folder, kind} to add a new problem to; toBank: save it to the
// bank (else in this browser); choose: let a teacher pick between the two.
function mountEditor(box, base, { into = null, toBank = false, choose = false } = {}) {
  box.innerHTML = editorHTML(base, { topics: allTopics(allProblems()), bank: toBank, canChooseBank: choose })
    + (base && (isMine(base.id) || teacher) ? `<div class="danger-zone"><button type="button" class="btn-quiet danger" id="delete-problem">${isMine(base.id) ? 'Delete this problem' : 'Delete from the bank'}</button></div>` : '');
  const form = box.querySelector('form');
  wireEditor(form);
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
    const { problem, bank: saveToBank, error } = readEditor(form, base, idFor);
    if (error) { say(error); return; }
    if (saveToBank) {
      const save = form.querySelector('button[type="submit"]');
      save.disabled = true;
      say('Publishing…', '');
      try {
        await teacher.gh.commit(BRANCH, new Map([[`problems/${problem.id}.json`, `${JSON.stringify(problem, null, 2)}\n`]]),
          `${base && !isMine(base.id) ? 'Change' : 'Add'} problem: ${problem.title}`);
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
    cards.delete(problem.id);
    if (into && !into.folder.problems.includes(problem.id)) {
      into.folder.problems.push(problem.id);
      changed(into.kind);
    }
    saveWorkspace();
    closeDialog();
    render();
    const later = into && into.kind === 'class' ? ' Publish the class folders to show it there.' : '';
    flash(saveToBank ? `Published “${problem.title}” to the bank. The website shows it in a minute or two.${later}` : `Saved “${problem.title}” in this browser.`, 'good');
  });
  const del = box.querySelector('#delete-problem');
  if (del) del.addEventListener('click', () => deleteProblem(base, del, say));
}

// An own problem that was published to the bank: every folder now points to the bank's copy.
function replaceMine(oldId, newId) {
  delete ws.mine[oldId];
  for (const f of ws.folders) f.problems = f.problems.map(x => (x === oldId ? newId : x));
}

async function deleteProblem(p, button, say) {
  if (isMine(p.id)) {
    if (button.dataset.sure !== '1') { button.dataset.sure = '1'; button.textContent = 'Delete it? Click again'; return; }
    delete ws.mine[p.id];
    for (const f of ws.folders) f.problems = f.problems.filter(x => x !== p.id);
    saveWorkspace();
    closeDialog();
    render();
    flash(`Deleted “${p.title}”.`);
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
    await teacher.gh.commit(BRANCH, new Map([[`problems/${p.id}.json`, null]]), `Delete problem: ${p.title}`);
  } catch (err) {
    say(err.message);
    button.disabled = false;
    return;
  }
  bank.delete(p.id);
  for (const f of ws.folders) f.problems = f.problems.filter(x => x !== p.id);
  saveWorkspace();
  closeDialog();
  render();
  flash(`Deleted “${p.title}” from the bank.`);
}

function editDialog(id) {
  const p = get(id);
  dialog(`<div class="dialog-body wide"><h2 id="dialog-title">Edit “${esc(p.title)}”</h2><div id="write"></div></div>`, d => {
    mountEditor(d.querySelector('#write'), p, { toBank: !isMine(id), choose: isMine(id) && !!teacher });
  });
}

async function publishClass() {
  const button = document.querySelector('[data-act="publish-class"]');
  if (button) button.disabled = true;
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

let published = [];

// -------------------------------------------------------------------------------------------- events
function wire() {
  const app = $('app');
  app.addEventListener('click', async e => {
    const link = e.target.closest('a[data-nav]');
    if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      e.preventDefault();
      nav(link.getAttribute('href').replace(/&amp;/g, '&'));
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const { act, id, ref } = b.dataset;
    if (!['toggle', 'hint', 'solution', 'self'].includes(act)) flashMsg = null;
    if (act === 'toggle') toggle(id);
    else if (act === 'hint') {
      cardState(id).hints++;
      refreshCard(id, '.hints li:last-child');
      const li = document.querySelector(`.prob[data-id="${CSS.escape(id)}"] .hints li:last-child`);
      if (li) { li.tabIndex = -1; li.focus({ preventScroll: false }); }
    } else if (act === 'solution') {
      const st = cardState(id);
      st.shown = true;
      if (!(progress.get(id) && progress.get(id).state === 'solved')) progress.set(id, 'shown');
      refreshCard(id, '.solution h3');
    } else if (act === 'self') {
      const st = cardState(id);
      st.marked = true;
      progress.set(id, b.dataset.ok === '1' ? 'solved' : 'tried');
      st.note = b.dataset.ok === '1' ? 'Marked as solved.' : 'Marked as tried. Come back to it later.';
      st.noteKind = b.dataset.ok === '1' ? 'good' : '';
      refreshCard(id);
    } else if (act === 'mode') {
      editing = b.dataset.mode === 'edit';
      store.set(UI_KEY, JSON.stringify({ editing }));
      render();
      if (editing && !teacherChecked) { await findTeacher(); render(); }
    } else if (act === 'more-related') {
      showAllRelated = true;
      render();
    } else if (act === 'folder-dialog') folderDialog(ref || null, b.dataset.kind);
    else if (act === 'add') addDialog(ref);
    else if (act === 'add-to') addToDialog(id);
    else if (act === 'edit-problem') editDialog(id);
    else if (act === 'move-folder') {
      const found = findFolder(ref);
      const list = found.kind === 'class' ? classFolders : ws.folders;
      const i = list.indexOf(found.folder);
      const j = i + Number(b.dataset.by);
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      changed(found.kind);
      render();
      const again = document.querySelector(`[data-act="move-folder"][data-ref="${CSS.escape(ref)}"][data-by="${b.dataset.by}"]`);
      if (again && !again.disabled) again.focus();
    } else if (act === 'move-problem' || act === 'remove-problem') {
      const found = findFolder(new URLSearchParams(location.search).get('folder'));
      if (!found) return;
      const list = found.folder.problems;
      const i = list.indexOf(id);
      if (act === 'remove-problem') {
        list.splice(i, 1);
        changed(found.kind);
        render();
        flash(`Took “${get(id).title}” out of this folder.`);
        return;
      }
      const j = i + Number(b.dataset.by);
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      changed(found.kind);
      render();
      const again = document.querySelector(`[data-act="move-problem"][data-id="${CSS.escape(id)}"][data-by="${b.dataset.by}"]`);
      if (again && !again.disabled) again.focus();
    } else if (act === 'publish-class') publishClass();
    else if (act === 'discard-class') {
      classFolders = JSON.parse(JSON.stringify(published));
      classDirty = false;
      if (!findFolder(new URLSearchParams(location.search).get('folder')) && new URLSearchParams(location.search).has('folder')) nav('');
      else render();
    }
  });
  app.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.classList.contains('answer')) check(e.target.dataset.id);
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
  window.addEventListener('popstate', () => { open = new Set(); showAllRelated = false; flashMsg = null; render(); });
  window.addEventListener('beforeunload', e => { if (classDirty) { e.preventDefault(); e.returnValue = ''; } });
}

// --------------------------------------------------------------------------------------------- start
async function start() {
  ws = loadWorkspace();
  try { editing = !!JSON.parse(store.get(UI_KEY) || '{}').editing; } catch { editing = false; }
  let data;
  try {
    [data, lectures] = await Promise.all([loadBank(), loadLectures()]);
  } catch (e) {
    $('notice').textContent = `${e.message} Check the connection and reload the page.`;
    $('notice').hidden = false;
    return;
  }
  bank = new Map(data.problems.map(p => [p.id, p]));
  classFolders = data.folders;
  published = JSON.parse(JSON.stringify(classFolders));
  wire();
  await render();
  if (editing) { await findTeacher(); render(); }
}

start();
