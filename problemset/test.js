// Mock tests: make one from the bank, take it against the clock, and see what to work on.
//
//   test.html                          the form that makes a test (?lecture=<slug> or ?topic=<t> fills it in)
//   test.html?set=<id>,<id>&title=&time=<minutes>   a fixed test; the same link gives a class the same test
//   ...&print=1 / &print=key           the test on paper, or its answer key
//
// While a test runs there are no hints and nothing is checked: answers are marked when it is finished. A coding problem
// has its editor in the test (ide.js), where Run tries the samples; when the test is finished every test is run on its
// code, and the part of them that passes is the mark.

import {
  TYPES, LEVELS, ROUNDS, roundOf, MINUTES, minutesFor, loadBank, loadLectures, lectureManifest, allTopics, checkable, isCoding, checkPart,
  partPlaceholder, markdown, solutionHTML, progress, rng, shuffle, pageHref, keptClassFolders, siteClassFolders, problemError,
} from './problems.js';
import { makeIde, fillSamples, fillSolution, fillCode, solutionBox, problemFile, execute, resultHTML } from './ide.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CURRENT = 'prep.test.current';   // the test being taken
const HISTORY = 'prep.tests.v1';       // finished tests: [{at, title, ids, score, total}]
const FORM = 'prep.test.form';         // the last choices in the form
const RECENT_TESTS = 3;                // "no repeats": leave out the problems of the last three tests
const KINDS = { any: 'Any kind', text: 'Without coding', code: 'Only coding' };
const WEAK = 0.6;                      // a topic scored under 60% is worth practising

let published = [];                     // the problems of the bank
let bank = new Map();                   // those and the ones written in this browser, by id
let classFolders = [];
let lectures = [];
let made = null;                       // the test the form just made: {title, ids, time}
let run = null;                        // the test being taken (saved as CURRENT)
let tick = 0;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const minutesOf = ids => ids.reduce((t, id) => t + minutesFor(bank.get(id)), 0);
const clock = ms => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
}
// Storage full or switched off: the test still runs, but leaving the page would lose it, so that is said (once).
let unsavedSaid = false;
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    if (key !== FORM && !unsavedSaid) {
      unsavedSaid = true;
      $('notice').textContent = 'This browser isn’t saving your test (its storage is full or switched off), so leaving or reloading the page will lose it.';
      $('notice').hidden = false;
    }
  }
}
function forget(key) {
  try { localStorage.removeItem(key); } catch { /* off */ }
}

// The test left running, as saved. A copy that can't be used (damaged, or from another version of the page) is
// mended where it can be and otherwise ignored, so it never stops the page from opening.
function savedRun() {
  const r = read(CURRENT, null);
  if (!r || typeof r !== 'object' || typeof r.key !== 'string' || !Array.isArray(r.ids) || !r.ids.length
      || !r.ids.every(id => typeof id === 'string')) return null;
  const only = (o, ok) => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).filter(([k, v]) => ok(v, k)));
  // a written answer is text, an answer in parts a list of them
  const fits = (v, id) => bank.has(id) && ((bank.get(id).answer.parts || []).length ? Array.isArray(v) : typeof v === 'string');
  const when = v => (Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    ...r,
    title: typeof r.title === 'string' ? r.title : '',
    time: when(r.time),
    started: when(r.started) || Date.now(),
    finished: when(r.finished),
    current: Number.isInteger(r.current) && r.current >= 0 && r.current < r.ids.length ? r.current : 0,
    answers: only(r.answers, fits),
    spent: only(r.spent, v => Number.isFinite(v) && v >= 0),
    marks: only(r.marks, v => [0, 0.5, 1].includes(v)),
    code: only(r.code, goodCode),
    flagged: Array.isArray(r.flagged) ? r.flagged.filter(x => typeof x === 'string') : [],
  };
}

// How a coding problem's tests went, as kept: { passed, total, allowed, turn: what came out }
const goodCode = c => !!c && typeof c === 'object' && Number.isInteger(c.passed) && Number.isInteger(c.total) && c.total > 0 && c.passed >= 0 && c.passed <= c.total
  && !!c.turn && typeof c.turn === 'object' && Array.isArray(c.turn.done);

// Finished tests, oldest first; anything in the list that isn't one is left out.
function pastTests() {
  const h = read(HISTORY, []);
  return Array.isArray(h) ? h.filter(t => t && typeof t === 'object' && Array.isArray(t.ids)) : [];
}

// The last choices in the form, as saved. A value of the wrong kind (a damaged copy, or one from another version
// of the page) is left out, so the form opens with its usual choice there.
function savedForm() {
  const f = read(FORM, {});
  if (!f || typeof f !== 'object' || Array.isArray(f)) return {};
  const level = v => (Number.isInteger(v) && Object.hasOwn(LEVELS, v) ? v : undefined);
  const number = v => (Number.isFinite(v) && v > 0 ? v : undefined);
  return {
    cover: ['lectures', 'topics', 'folders', 'all'].includes(f.cover) ? f.cover : undefined,
    chosen: Array.isArray(f.chosen) ? f.chosen.filter(x => typeof x === 'string') : [],
    by: f.by === 'time' ? 'time' : 'count',
    round: Number.isInteger(f.round) && Object.hasOwn(ROUNDS, f.round) ? f.round : 0,
    kind: Object.hasOwn(KINDS, f.kind) ? f.kind : 'any',
    count: number(f.count),
    minutes: number(f.minutes),
    min: level(f.min),
    max: level(f.max),
    olympiad: f.olympiad === true,
    unreviewed: f.unreviewed !== false,
    fresh: f.fresh !== false,
  };
}

// The problems written in this browser: a test has them when its folder or its address does.
function ownProblems() {
  const { mine } = read('prep.problemset.v1', {});
  return Object.entries(mine && typeof mine === 'object' ? mine : {}).filter(([id, p]) => id.startsWith('my-') && p && !p.link && !problemError(p, id)).map(([, p]) => p);
}

function ownFolders() {
  const ws = read('prep.problemset.v1', {});
  return (Array.isArray(ws.folders) ? ws.folders : []).filter(f => f && typeof f.name === 'string' && Array.isArray(f.problems));
}

function testURL({ ids, title, time }, extra = {}) {
  const q = new URLSearchParams({ set: ids.join(','), title });
  if (time) q.set('time', String(time));
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return `test.html?${q}`;
}

// ------------------------------------------------------------------------------------- making a test
function formView(q) {
  document.title = 'Mock test · Problemset';
  const saved = savedForm();
  const withProblems = lectures.filter(l => (l.problems || []).length);
  const topics = allTopics(published);
  const folders = [...classFolders.map(f => ({ key: `c-${f.id}`, name: f.name, ids: f.problems.filter(id => bank.has(id)) })),
    ...ownFolders().map(f => ({ key: `m-${f.id}`, name: f.name, ids: f.problems.filter(id => bank.has(id)) }))].filter(f => f.ids.length);
  let cover = saved.cover || (withProblems.length ? 'lectures' : 'topics');
  const chosen = new Set(saved.chosen || []);
  if (q.get('lecture')) { cover = 'lectures'; chosen.clear(); chosen.add(q.get('lecture')); }
  if (q.get('topic')) { cover = 'topics'; chosen.clear(); chosen.add(q.get('topic')); }
  const topicCount = t => published.filter(p => p.topics.includes(t)).length;
  const list = (kind, items) => `<div class="choice-list" data-cover="${kind}"${cover === kind ? '' : ' hidden'}>${items.join('') || '<p class="ps-quiet">Nothing here yet.</p>'}</div>`;
  const box = (kind, value, label, n) => `<label class="check"><input type="checkbox" name="${kind}" value="${esc(value)}"${cover === kind && chosen.has(value) ? ' checked' : ''}> ${esc(label)} <small>${n}</small></label>`;
  const unchecked = published.filter(p => p.status !== 'approved').length;
  return `<a class="back-link" href="./">← Problemset</a>
    <div class="page-head"><h1>Make a mock test</h1>
      <p>Pick what it covers and how long it is. The test mixes topics, starts easy and gets harder, and leaves out problems you met in your last ${RECENT_TESTS} tests when it can.</p></div>
    <form class="test-form" id="make">
      <fieldset>
        <legend>What it covers</legend>
        <div class="segmented" role="radiogroup" aria-label="What it covers">
          ${[['lectures', 'Lectures'], ['topics', 'Topics'], ['folders', 'Folders'], ['all', 'Everything']].map(([k, t]) =>
            `<label><input type="radio" name="cover" value="${k}"${cover === k ? ' checked' : ''}><span>${t}</span></label>`).join('')}
        </div>
        <div class="cover-lists" style="margin-top:12px">
          ${list('lectures', withProblems.map(l => box('lectures', l.slug, l.title, l.problems.length)))}
          ${list('topics', topics.map(t => box('topics', t, t, topicCount(t))))}
          ${list('folders', folders.map(f => box('folders', f.key, f.name, f.ids.length)))}
          <p class="hint-line" data-cover="lectures"${cover === 'lectures' ? '' : ' hidden'}>A lecture brings its own problems first, then related ones from the bank.</p>
          <p class="hint-line" data-cover="all"${cover === 'all' ? '' : ' hidden'}>Any of the ${published.length} problems in the bank.</p>
        </div>
      </fieldset>
      <fieldset>
        <legend>Length</legend>
        <div class="row">
          <label class="check"><input type="radio" name="by" value="count"${saved.by !== 'time' ? ' checked' : ''}> <input type="number" name="count" min="1" max="60" value="${esc(saved.count || 10)}" aria-label="Number of problems"> problems</label>
          <label class="check"><input type="radio" name="by" value="time"${saved.by === 'time' ? ' checked' : ''}> <input type="number" name="minutes" min="5" max="300" step="5" value="${esc(saved.minutes || 45)}" aria-label="Minutes"> minutes</label>
        </div>
        <p class="hint-line">By time, the test is filled to fit, at ${Object.entries(MINUTES).map(([k, m]) => `${m} min`).join(', ')} a problem from warm-up to very hard and three times as long for a coding problem, and the clock counts down.</p>
      </fieldset>
      <fieldset>
        <legend>Kind of problem</legend>
        <div class="segmented" role="radiogroup" aria-label="Kind of problem">
          ${Object.entries(KINDS).map(([k, t]) => `<label><input type="radio" name="kind" value="${k}"${k === (saved.kind || 'any') ? ' checked' : ''}><span>${t}</span></label>`).join('')}
        </div>
        <p class="hint-line">A coding problem has its editor in the test. Its tests run when you finish, and each one that passes counts.</p>
      </fieldset>
      <fieldset>
        <legend>Round</legend>
        <div class="segmented" role="radiogroup" aria-label="Round">
          ${[['0', 'Any round'], ...Object.entries(ROUNDS)].map(([k, t]) =>
            `<label><input type="radio" name="round" value="${k}"${Number(k) === (Number(saved.round) || 0) ? ' checked' : ''}><span>${t}</span></label>`).join('')}
        </div>
      </fieldset>
      <fieldset>
        <legend>Difficulty</legend>
        <div class="row">
          <label class="check">From <select name="min" class="plain">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}"${Number(k) === (saved.min || 1) ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="check">to <select name="max" class="plain">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}"${Number(k) === (saved.max || 5) ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Style</legend>
        <div style="display:grid;gap:8px">
          <label class="check"><input type="checkbox" name="olympiad"${saved.olympiad ? ' checked' : ''}> Olympiad style: no warm-ups, only answers the site can mark, and a time limit</label>
          <label class="check"><input type="checkbox" name="unreviewed"${saved.unreviewed === false ? '' : ' checked'}> Include problems whose answers a teacher has not checked yet${unchecked ? ` <small>(${unchecked} of ${published.length})</small>` : ''}</label>
          <label class="check"><input type="checkbox" name="fresh"${saved.fresh === false ? '' : ' checked'}> Leave out problems from my last ${RECENT_TESTS} tests</label>
        </div>
      </fieldset>
      <p class="message bad" id="make-msg" hidden></p>
      <div class="row"><button type="submit" class="btn">Make the test</button></div>
    </form>
    <div id="made"></div>`;
}

function readForm() {
  const f = $('make');
  const all = name => [...f.querySelectorAll(`input[name="${name}"]:checked`)].map(i => i.value);
  const cover = (f.querySelector('input[name="cover"]:checked') || {}).value || 'all';
  let min = Number(f.min.value);
  let max = Number(f.max.value);
  if (min > max) [min, max] = [max, min];
  const v = {
    cover,
    chosen: cover === 'all' ? [] : all(cover),
    by: (f.querySelector('input[name="by"]:checked') || {}).value || 'count',
    count: Math.max(1, Math.min(60, Math.round(Number(f.count.value)) || 10)),
    minutes: Math.max(5, Math.min(300, Math.round(Number(f.minutes.value)) || 45)),
    round: Number((f.querySelector('input[name="round"]:checked') || {}).value) || 0,
    kind: (f.querySelector('input[name="kind"]:checked') || {}).value || 'any',
    min, max,
    olympiad: f.olympiad.checked,
    unreviewed: f.unreviewed.checked,
    fresh: f.fresh.checked,
  };
  write(FORM, v);
  return v;
}

// The problems a test may use, best first: [[id, group], ...]; group is the topic it balances under.
function pool(v) {
  const ok = p => p.difficulty >= v.min && p.difficulty <= v.max
    && (!v.round || roundOf(p) === v.round)
    && (v.unreviewed || p.status === 'approved')
    && (v.kind === 'any' || isCoding(p) === (v.kind === 'code'))
    && (!v.olympiad || ((checkable(p) || isCoding(p)) && p.difficulty >= 2));
  const out = new Map();
  const add = (p, group, rank) => { if (p && ok(p) && !out.has(p.id)) out.set(p.id, { p, group, rank }); };
  if (v.cover === 'lectures') {
    const chosen = lectures.filter(l => v.chosen.includes(l.slug));
    const attached = chosen.flatMap(l => (l.problems || []).map(x => bank.get(x.id)).filter(Boolean));
    for (const p of attached) add(p, p.topics[0], 0);
    const topics = new Set(attached.flatMap(p => p.topics));
    for (const p of published) {
      const shared = p.topics.find(t => topics.has(t));
      if (shared) add(p, shared, 1);
    }
  } else if (v.cover === 'topics') {
    for (const p of published) {
      const t = p.topics.find(x => v.chosen.includes(x));
      if (t) add(p, t, 0);
    }
  } else if (v.cover === 'folders') {
    const folders = [...classFolders.map(f => ({ key: `c-${f.id}`, ids: f.problems })), ...ownFolders().map(f => ({ key: `m-${f.id}`, ids: f.problems }))];
    for (const f of folders.filter(x => v.chosen.includes(x.key))) for (const id of f.ids) add(bank.get(id), bank.get(id) && bank.get(id).topics[0], 0);
  } else {
    for (const p of published) add(p, p.topics[0], 0);
  }
  return [...out.values()];
}

// Pick from the pool: topics take turns, fresh problems before recent ones, a lecture's own before related
// ones; then easiest first.
function pick(candidates, { count, minutes, recent = new Set(), seed = Date.now() }) {
  const rand = rng(seed);
  const order = c => (recent.has(c.p.id) ? 2 : 0) + c.rank;
  const groups = new Map();
  for (const c of shuffle(candidates, rand).sort((a, b) => order(a) - order(b))) {
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group).push(c);
  }
  const turns = shuffle([...groups.keys()], rand);
  const chosen = [];
  let budget = minutes || Infinity;
  const limit = minutes ? Infinity : count;
  for (let progressMade = true; progressMade && chosen.length < limit;) {
    progressMade = false;
    for (const g of turns) {
      if (chosen.length >= limit) break;
      const list = groups.get(g);
      const k = list.findIndex(c => minutesFor(c.p) <= budget);
      if (k < 0) continue;
      const [c] = list.splice(k, 1);
      chosen.push(c);
      budget -= minutesFor(c.p);
      progressMade = true;
    }
  }
  return chosen.sort((a, b) => a.p.difficulty - b.p.difficulty).map(c => c.p.id);
}

// With a round chosen, the title names it, unless it already does (a folder called "Round 2 practice").
function titleFor(v) {
  const base = titleForCover(v);
  const round = ROUNDS[v.round];
  if (!round || base.includes(round)) return base;
  if (base.endsWith(': mock test')) return `${base.slice(0, -': mock test'.length)}: ${round} mock test`;
  return `${round} ${base[0].toLowerCase()}${base.slice(1)}`;
}

function titleForCover(v) {
  if (v.cover === 'lectures' && v.chosen.length === 1) return `${(lectures.find(l => l.slug === v.chosen[0]) || {}).title || 'Lecture'}: mock test`;
  if (v.cover === 'topics' && v.chosen.length === 1) return `${v.chosen[0][0].toUpperCase()}${v.chosen[0].slice(1)}: mock test`;
  if (v.cover === 'folders' && v.chosen.length === 1) {
    const all = [...classFolders.map(f => [`c-${f.id}`, f.name]), ...ownFolders().map(f => [`m-${f.id}`, f.name])];
    return `${(all.find(x => x[0] === v.chosen[0]) || [0, 'Folder'])[1]}: mock test`;
  }
  return v.olympiad ? 'Olympiad-style mock test' : 'Mock test';
}

function make() {
  const v = readForm();
  const say = text => { $('make-msg').textContent = text; $('make-msg').hidden = !text; };
  if (v.cover !== 'all' && !v.chosen.length) {
    say(`Choose at least one of the ${v.cover} above, or choose Everything.`);
    $('made').innerHTML = '';
    return;
  }
  const candidates = pool(v);
  if (!candidates.length) {
    say('No problem fits these choices. Choose another round or kind, widen the difficulty, or include problems whose answers are not checked yet.');
    $('made').innerHTML = '';
    return;
  }
  const recent = new Set(v.fresh ? pastTests().slice(-RECENT_TESTS).flatMap(t => t.ids || []) : []);
  const ids = pick(candidates, { count: v.by === 'count' ? v.count : 0, minutes: v.by === 'time' ? v.minutes : 0, recent });
  if (!ids.length) {
    say('No problem fits in that time. Give the test more minutes.');
    $('made').innerHTML = '';
    return;
  }
  say('');
  const est = minutesOf(ids);
  const time = v.by === 'time' ? v.minutes : v.olympiad ? Math.max(10, Math.round(est / 5) * 5) : 0;
  made = { title: titleFor(v), ids, time };
  const short = v.by === 'count' && ids.length < v.count;
  $('made').innerHTML = previewHTML(made, short ? `Only ${plural(ids.length, 'problem')} fit these choices.` : '');
  $('made').scrollIntoView({ block: 'nearest' });
}

function previewHTML(t, note = '') {
  const est = minutesOf(t.ids);
  const topics = new Map();
  for (const id of t.ids) for (const x of bank.get(id).topics) topics.set(x, (topics.get(x) || 0) + 1);
  const resume = savedRun();
  const same = resume && !resume.finished && resume.key === keyOf(t);
  const url = new URL(testURL(t), location.href).href;
  return `<section class="preview-box" aria-live="polite">
      <h2>${esc(t.title)}</h2>
      <p class="facts">${plural(t.ids.length, 'problem')} · ${t.time ? `${t.time} min time limit` : `about ${est} min, no time limit`} · ${esc([...topics.keys()].slice(0, 6).join(', '))}${topics.size > 6 ? ` and ${topics.size - 6} more topics` : ''}</p>
      ${note ? `<p class="message">${esc(note)}</p>` : ''}
      <ol>${t.ids.map(id => { const p = bank.get(id); return `<li>${esc(p.title)} <span>${p.number ? `${p.number} · ` : ''}${esc(ROUNDS[roundOf(p)])} · ${esc(LEVELS[p.difficulty])}${isCoding(p) ? ' · Coding' : ''}</span></li>`; }).join('')}</ol>
      <div class="row">
        <button type="button" class="btn" data-act="start">${same ? 'Continue the test' : 'Start the test'}</button>
        ${same ? '<button type="button" class="btn-quiet bordered" data-act="restart">Start again</button>' : ''}
        ${$('make') ? '<button type="button" class="btn-quiet bordered" data-act="again">Make another</button>' : ''}
        <a class="btn-quiet" href="${esc(testURL(t, { print: '1' }))}">Print</a>
        <a class="btn-quiet" href="${esc(testURL(t, { print: 'key' }))}">Answer key</a>
      </div>
      <div class="share-line">
        <input type="text" readonly value="${esc(url)}" aria-label="Link to this test" id="share-url">
        <button type="button" class="btn-quiet bordered" data-act="copy">Copy link</button>
      </div>
      <p class="hint-line">Everyone who opens the link gets these same problems, in this order.</p>
    </section>`;
}

const keyOf = t => `${t.title}|${t.time}|${t.ids.join(',')}`;

// --------------------------------------------------------------------------------------- taking it
function start(t, fresh) {
  stopMarking();
  const saved = savedRun();
  if (!fresh && saved && !saved.finished && saved.key === keyOf(t)) {
    run = saved;
  } else {
    run = { key: keyOf(t), title: t.title, ids: t.ids, time: t.time, started: Date.now(), answers: {}, spent: {}, flagged: [], current: 0, shownAt: Date.now(), finished: 0, marks: {}, code: {} };
  }
  run.shownAt = Date.now();
  write(CURRENT, run);
  const url = new URL(testURL(t), location.href).href;
  if (url === location.href) history.replaceState(null, '', url); else history.pushState(null, '', url);
  keepSaving(true);
  draw();
  clearInterval(tick);
  tick = setInterval(onTick, 500);
}

function save() {
  if (!run) return;
  if (!run.finished) {
    if (ide) ide.save();
    const id = run.ids[run.current];
    run.spent[id] = (run.spent[id] || 0) + (Date.now() - run.shownAt);
    run.shownAt = Date.now();
  }
  write(CURRENT, run);
}

// Saved when the page goes away or into the background: a phone may close a background tab without warning,
// and beforeunload does not fire then.
const saveIfHidden = () => { if (document.visibilityState === 'hidden') save(); };
function keepSaving(on) {
  const how = on ? 'addEventListener' : 'removeEventListener';
  window[how]('pagehide', save);
  document[how]('visibilitychange', saveIfHidden);
}

const left = () => run.time * 60000 - (Date.now() - run.started);

function onTick() {
  if (!run || run.finished) { clearInterval(tick); return; }
  const el = document.querySelector('.clock');
  if (!el) return;
  if (run.time) {
    const ms = left();
    if (ms <= 0) { finish(true); return; }
    el.innerHTML = `<small>left</small>${clock(ms)}`;
    el.classList.toggle('low', ms < 60000 * Math.min(5, run.time / 6));
  } else {
    el.innerHTML = `<small>time</small>${clock(Date.now() - run.started)}`;
  }
}

function answered(id) {
  const a = run.answers[id];
  if (a === undefined) return false;
  if (typeof a === 'string') return !!a.trim();
  return a.some(x => x !== undefined && x !== null && String(x).trim() !== '');
}

function runHTML() {
  const id = run.ids[run.current];
  const p = bank.get(id);
  const n = run.ids.length;
  const a = run.answers[id];
  const parts = p.answer.parts || [];
  const coding = isCoding(p);
  const inputs = coding ? '' : parts.length ? parts.map((part, k) => {
    const v = (a || [])[k] ?? '';
    if (part.kind === 'choice') {
      return `<fieldset class="part part-choice"><legend>${esc(part.label)}</legend>
        ${part.options.map((o, j) => `<label class="opt"><input type="radio" name="t-${k}" value="${j}" data-part="${k}"${String(v) === String(j) ? ' checked' : ''}><span>${markdown(o).replace(/^<p>|<\/p>$/g, '')}</span></label>`).join('')}</fieldset>`;
    }
    return `<div class="part"><label for="t-${k}">${esc(part.label)}</label>
      <input id="t-${k}" type="text" autocomplete="off" spellcheck="false" inputmode="${part.kind === 'text' ? 'text' : 'decimal'}" data-part="${k}" value="${esc(v)}" placeholder="${esc(partPlaceholder(part))}"><span></span></div>`;
  }).join('') : `<label class="part part-written"><span>Your answer <small>(you mark it yourself at the end, against the model answer)</small></span>
      <textarea rows="7" data-written="1">${esc(typeof a === 'string' ? a : '')}</textarea></label>`;
  const flagged = run.flagged.includes(id);
  return `<div class="test-bar">
      <h1>${esc(run.title)}</h1>
      <span class="clock"></span>
      <button type="button" class="btn" data-act="finish">Finish</button>
    </div>
    <p class="message" id="finish-msg" hidden></p>
    <nav class="squares" aria-label="Problems">${run.ids.map((x, k) => `<button type="button" data-act="go" data-k="${k}" class="${answered(x) ? 'answered' : ''}${run.flagged.includes(x) ? ' flagged' : ''}"${k === run.current ? ' aria-current="true"' : ''} aria-label="Problem ${k + 1}${answered(x) ? ', answered' : ''}${run.flagged.includes(x) ? ', flagged' : ''}">${k + 1}</button>`).join('')}</nav>
    <section class="test-q" aria-labelledby="q-title">
      <h2 id="q-title" tabindex="-1">${run.current + 1}. ${esc(p.title)}</h2>
      <div class="prob-facts">${esc(ROUNDS[roundOf(p)])}<span class="sep">·</span><span class="level l${p.difficulty}">${esc(LEVELS[p.difficulty])}</span><span class="sep">·</span>${esc(TYPES[p.type])}<span class="sep">·</span>about ${minutesFor(p)} min</div>
      ${coding ? `<div class="pp pp-code">
        <div class="pp-main"><div class="md statement">${markdown(p.statement)}</div><div class="samples" data-samples="${esc(id)}"></div></div>
        <div data-ide-for="${esc(id)}"></div>
      </div>` : `<div class="md statement">${markdown(p.statement)}</div>
      <form class="answer" id="answer" autocomplete="off">${inputs}</form>`}
      <div class="test-nav">
        <button type="button" class="btn-quiet bordered" data-act="go" data-k="${run.current - 1}"${run.current === 0 ? ' disabled' : ''}>← Previous</button>
        <button type="button" class="btn-quiet" data-act="flag" aria-pressed="${flagged}">${flagged ? 'Flagged' : 'Flag to come back to'}</button>
        ${run.current < n - 1 ? `<button type="button" class="btn-quiet bordered push" data-act="go" data-k="${run.current + 1}">Next →</button>`
          : '<button type="button" class="btn push" data-act="finish">Finish the test</button>'}
      </div>
    </section>`;
}

function go(k) {
  if (k < 0 || k >= run.ids.length || k === run.current) return;
  save();
  run.current = k;
  write(CURRENT, run);
  draw();
  $('q-title').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

// The editor of the coding problem on screen. It stays the same one when the page is drawn again (a flag), and its code
// is this test's answer: the code kept for the problem's own page is another.
let ide = null;
function placeIde() {
  const place = document.querySelector('[data-ide-for]');
  const id = place ? place.dataset.ideFor : null;
  if (ide && ide.id !== id) { ide.close(); ide = null; }
  if (!place) return;
  if (!ide) {
    const mine = run;
    ide = makeIde(bank.get(id), { exam: {
      get: () => (typeof mine.answers[id] === 'string' ? mine.answers[id] : ''),
      set(code) {
        if (mine.finished || run !== mine) return;
        if (code) mine.answers[id] = code; else delete mine.answers[id];
        noted(id);
      },
    } });
  }
  place.replaceWith(ide.el);
  ide.measure();
}

function finish(timeUp) {
  save();
  const unanswered = run.ids.filter(id => !answered(id)).length;
  const button = document.querySelector('.test-bar [data-act="finish"]');
  if (!timeUp && unanswered && button && button.dataset.sure !== '1') {
    document.querySelectorAll('[data-act="finish"]').forEach(b => { b.dataset.sure = '1'; b.textContent = 'Finish anyway'; });
    const msg = $('finish-msg');
    msg.textContent = `${plural(unanswered, 'problem has', 'problems have')} no answer yet. Finish anyway, or go back to them: they are the unfilled squares.`;
    msg.hidden = false;
    return;
  }
  if (ide) { ide.close(); ide = null; }
  save();
  run.finished = Date.now();
  run.timeUp = !!timeUp;
  write(CURRENT, run);
  clearInterval(tick);
  keepSaving(false);
  const hist = pastTests();
  hist.push({ at: new Date().toISOString(), title: run.title, ids: run.ids, score: score().got, total: run.ids.length });
  write(HISTORY, hist.slice(-30));
  for (const id of run.ids) {
    const r = result(id);
    if (r.auto && r.got !== null) progress.set(id, r.got === 1 ? 'solved' : 'tried');
  }
  draw();
  window.scrollTo(0, 0);
  markCode();
}

// ----------------------------------------------------------------------------------------- results
// {got (0..1, or null while a written answer is unmarked or the tests haven't run on some code), auto, verdicts}
function result(id) {
  const p = bank.get(id);
  const parts = p.answer.parts || [];
  const a = run.answers[id];
  if (isCoding(p)) {
    const c = run.code[id];
    return { got: !answered(id) ? 0 : !c ? null : c.allowed ? c.passed / c.total : 0, auto: true, verdicts: [] };
  }
  if (!parts.length) {
    const m = run.marks[id];
    return { got: m === undefined ? (answered(id) ? null : 0) : m, auto: false, verdicts: [] };
  }
  const verdicts = parts.map((part, k) => checkPart(part, (a || [])[k]));
  return { got: verdicts.filter(v => v === 'right').length / parts.length, auto: true, verdicts };
}

function score() {
  let got = 0;
  let unmarked = 0;
  for (const id of run.ids) {
    const r = result(id);
    if (r.got === null) { if (!r.auto) unmarked++; } else got += r.got;
  }
  return { got: Math.round(got * 100) / 100, unmarked };
}

// ------------------------------------------------------------------------------------ marking the code
// Every test of each coding problem with some code, one problem after the other; what is done is kept, so a page that
// is closed meanwhile carries on when the results are opened again.
let marking = null;                    // what runs now: { stop() }
let markNote = '';                     // what the results say about it
let markFailed = false;
const unrun = () => (run && run.finished ? run.ids.filter(id => isCoding(bank.get(id)) && answered(id) && !run.code[id]) : []);

function sayMarking(text) {
  markNote = text;
  const el = $('marking');
  if (el) el.textContent = text;
}

function stopMarking() {
  if (!marking) return;
  const m = marking;
  marking = null;
  m.stop();
}

async function markCode() {
  const mine = run;
  // those with PyTorch last: they need another Python, which takes a while to start
  const torch = id => (bank.get(id).code.packages.includes('torch') ? 1 : 0);
  const todo = unrun().sort((a, b) => torch(a) - torch(b));
  if (marking || !todo.length) return;
  let now = null;
  const me = marking = { stop() { if (now) now.stop(); } };
  markFailed = false;
  for (const [k, id] of todo.entries()) {
    const p = bank.get(id);
    const say = text => { if (marking === me) sayMarking(`Running the tests on your code${todo.length > 1 ? `, problem ${run.ids.indexOf(id) + 1} (${k + 1} of ${todo.length})` : ''}: ${text}`); };
    let all = null;
    // a test that is stopped for taking too long doesn't take the ones after it with it
    for (let from = 0; ;) {
      now = execute(p, mine.answers[id], { all: true, from, state: say });
      const turn = await now.result;
      if (marking !== me || !turn) return;
      if (turn.failed) {
        marking = null;
        markFailed = true;
        markNote = `Your code is not marked yet. ${turn.failed}`;
        refreshResults();
        return;
      }
      if (!all) all = { all: true, ran: turn.ran, slow: turn.slow, done: [], total: turn.tests.length };
      all.done.push(...turn.done);
      if (!turn.slow || turn.slow.test === undefined) break;
      all.done.push({ name: turn.slow.what, ok: false, text: `Stopped after ${turn.slow.seconds} seconds.` });
      all.slow = null;
      from = turn.slow.test + 1;
      if (from >= all.total) break;
    }
    const { total, ...turn } = all;
    const broken = turn.ran ? turn.ran.broken : [];
    if (turn.ran) turn.ran = { ok: turn.ran.ok, error: turn.ran.error, broken, output: '' };
    mine.code[id] = { passed: turn.done.filter(t => t.ok).length, total, allowed: !broken.length, turn };
    write(CURRENT, mine);
    rescored();
    progress.set(id, result(id).got === 1 ? 'solved' : 'tried');
    if (k < todo.length - 1) refreshResults();
  }
  marking = null;
  sayMarking('');
  refreshResults();
}

// The score kept in the list of finished tests, after a mark came later.
function rescored() {
  const hist = pastTests();
  const last = hist[hist.length - 1];
  if (last && last.ids.join() === run.ids.join()) { last.score = score().got; write(HISTORY, hist); }
}

const nice = x => (Number.isInteger(x) ? String(x) : x.toFixed(2).replace(/0$/, ''));

// The manifests of the lectures with problems, for the results' "Watch" links to a section (without one a link goes
// to the lecture's start). Those not had yet are asked for whenever the results are drawn, so a lecture missed
// while offline or while the website failed gets its section links later; true when one came.
const manifests = new Map();
let asking = false;
async function sectionLinks() {
  const missing = lectures.filter(l => (l.problems || []).length && !manifests.has(l.slug));
  if (!missing.length || asking) return false;
  asking = true;
  let more = false;
  try {
    await Promise.all(missing.map(async l => {
      const m = await lectureManifest(l.slug);
      if (m) { manifests.set(l.slug, m); more = true; }
    }));
  } finally {
    asking = false;
  }
  return more;
}
const moreSectionLinks = () => sectionLinks().then(more => { if (more && run && run.finished) refreshResults(); });

// Where a topic is taught: the lecture section a problem on it is pinned to, else the lecture.
function watchLink(topic) {
  for (const l of lectures) {
    for (const x of l.problems || []) {
      const p = bank.get(x.id);
      if (!p || !p.topics.includes(topic)) continue;
      const m = manifests.get(l.slug);
      const beat = m && x.section !== null && m.beats.find(b => b.index === x.section);
      return { href: `../lectures/?lecture=${encodeURIComponent(l.slug)}${beat ? `&slide=${beat.slide}` : ''}`, label: beat ? `Watch “${beat.title}”` : 'Watch the lecture', title: l.title };
    }
  }
  return null;
}

function resultsHTML() {
  const { got, unmarked } = score();
  const n = run.ids.length;
  const used = run.finished - run.started;
  const byTopic = new Map();
  for (const id of run.ids) {
    const r = result(id);
    for (const t of bank.get(id).topics) {
      const e = byTopic.get(t) || { n: 0, got: 0, unmarked: 0 };
      e.n++;
      if (r.got === null) e.unmarked++; else e.got += r.got;
      byTopic.set(t, e);
    }
  }
  const rows = [...byTopic.entries()].map(([t, e]) => ({ t, ...e, frac: e.n - e.unmarked ? e.got / (e.n - e.unmarked) : null }))
    .sort((a, b) => (a.frac ?? 2) - (b.frac ?? 2) || b.n - a.n);
  const missed = run.ids.filter(id => { const r = result(id); return r.got !== null && r.got < 1; });
  return `<a class="back-link" href="./">← Problemset</a>
    <div class="page-head"><h1>${esc(run.title)}</h1>
      <p>${run.timeUp ? 'Time ran out, so the test finished by itself. ' : ''}Finished ${new Date(run.finished).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.</p></div>
    <div class="score">
      <span class="big">${nice(got)}</span><span class="of">out of ${n}</span>
      <span class="pct">${Math.round((got / n) * 100)}%</span>
      <span class="of">took ${clock(used)}${run.time ? ` of ${run.time}:00` : ''}</span>
      ${unmarked ? `<span class="message">${plural(unmarked, 'written answer')} still to mark, below.</span>` : ''}
    </div>
    ${unrun().length ? `<div class="row marking"><p class="message${markFailed ? ' bad' : ''}" id="marking" role="status">${esc(markNote)}</p>${markFailed ? '<button type="button" class="btn-quiet bordered" data-act="mark-code">Try again</button>' : ''}</div>` : ''}
    <h2 class="ps-sub" style="margin-top:0">By topic</h2>
    <table class="res-table">
      <thead><tr><th>Topic</th><th class="num">Problems</th><th>Score</th></tr></thead>
      <tbody>${rows.map(r => {
        const weak = r.frac !== null && r.frac < WEAK;
        const watch = weak ? watchLink(r.t) : null;
        return `<tr${weak ? ' class="weak"' : ''}>
          <td><span class="topic">${esc(r.t)}</span>${weak ? `<span class="links"><a href="./?all&amp;topic=${encodeURIComponent(r.t)}">Practise this topic</a>${watch ? `<a href="${esc(watch.href)}" title="${esc(watch.title)}">${esc(watch.label)}</a>` : ''}</span>` : ''}</td>
          <td class="num">${r.n}</td>
          <td class="score-cell">${r.frac === null ? '<span class="faint">to mark</span>' : `<span class="bar"><i style="width:${Math.round(r.frac * 100)}%"></i></span>${Math.round(r.frac * 100)}%`}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>
    <div class="row no-print" style="margin:18px 0 0">
      ${missed.length ? `<a class="btn-quiet bordered" href="./?set=${esc(missed.join(','))}&amp;title=${encodeURIComponent(`Missed in “${run.title}”`)}">Practise ${missed.length === 1 ? 'the one' : `the ${missed.length}`} you missed</a>` : ''}
      <button type="button" class="btn-quiet bordered" data-act="retake">Take it again</button>
      <a class="btn-quiet" href="test.html">Make a new test</a>
    </div>
    <h2 class="ps-sub">Problem by problem</h2>
    <ol class="review">${run.ids.map((id, k) => reviewItem(id, k)).join('')}</ol>`;
}

function reviewItem(id, k) {
  const p = bank.get(id);
  const r = result(id);
  const parts = p.answer.parts || [];
  const a = run.answers[id];
  const c = isCoding(p) && answered(id) ? run.code[id] : null;
  const got = r.got === null ? '<span class="got">to mark</span>'
    : `<span class="got ${r.got === 1 ? 'full' : r.got === 0 ? 'none' : ''}">${c ? (c.allowed ? `${c.passed} of ${plural(c.total, 'test')}` : 'Not allowed') : parts.length > 1 ? `${Math.round(r.got * parts.length)} of ${parts.length}` : r.got === 1 ? 'Right' : r.got === 0.5 ? 'Half' : r.got === 0 ? (answered(id) ? 'Wrong' : 'No answer') : nice(r.got)}</span>`;
  const yours = isCoding(p) ? (answered(id)
    ? `<div class="code-solution your-code"><h3 class="code-h">Your code</h3><div data-code="${esc(id)}"></div></div>${c ? resultHTML(c.turn).html : ''}`
    : '<p class="code-note your-code">You left the starter code as it was.</p>')
    : parts.length
    ? `<dl class="yours">${parts.map((part, j) => {
        const v = (a || [])[j];
        const shown = part.kind === 'choice' ? (v === undefined || v === '' ? '' : part.options[Number(v)]) : v;
        return `<div><dt>${esc(part.label)}</dt><dd class="${r.verdicts[j] === 'right' ? 'right' : 'wrong'}">${shown ? esc(shown) : '<span class="faint">no answer</span>'}${r.verdicts[j] === 'right' ? ' ✓' : ''}</dd></div>`;
      }).join('')}</dl>`
    : `<div class="yours"><dl><div><dt>Your answer</dt><dd><pre>${a && a.trim() ? esc(a) : '<span class="faint">no answer</span>'}</pre></dd></div></dl>
        <div class="self-mark"><span>Compare it with the model answer below. It was</span>
          ${[[1, 'Right'], [0.5, 'Half right'], [0, 'Not right']].map(([v, t]) => `<button type="button" class="btn-quiet bordered" data-act="mark" data-id="${esc(id)}" data-v="${v}" aria-pressed="${run.marks[id] === v}">${t}</button>`).join('')}</div></div>`;
  return `<li><details${r.got === null && !r.auto ? ' open' : ''}>
      <summary><span class="prob-n">${k + 1}</span><span class="prob-title">${esc(p.title)}</span>${got}<span class="t">${clock(run.spent[id] || 0)}</span></summary>
      <div class="inner">
        <div class="md statement">${markdown(p.statement)}</div>
        ${yours}
        ${isCoding(p) ? solutionBox(p) : solutionHTML(p)}
        <p class="review-page"><a href="${esc(pageHref(p))}">Open ${p.number ? `problem ${p.number}` : 'it'} on its own page</a></p>
      </div>
    </details></li>`;
}

// ------------------------------------------------------------------------------------------ paper
function printHTML(t, key) {
  document.title = `${key ? 'Answer key · ' : ''}${t.title}`;
  return `<div class="print-page">
      <div class="print-tools"><button type="button" class="btn" onclick="print()">Print or save as PDF</button>
        <a class="btn-quiet bordered" href="${esc(testURL(t))}">Back to the test</a>
        <a class="btn-quiet" href="${esc(testURL(t, { print: key ? '1' : 'key' }))}">${key ? 'The questions' : 'The answer key'}</a></div>
      <h1>${esc(t.title)}</h1>
      <p class="print-facts">${key ? 'Answer key · ' : ''}${plural(t.ids.length, 'problem')} · ${t.time ? `${t.time} minutes` : `about ${minutesOf(t.ids)} minutes`}${key ? '' : ' · Name: ______________________'}</p>
      ${t.ids.map((id, k) => {
        const p = bank.get(id);
        const parts = p.answer.parts || [];
        return `<section class="print-q">
          <h2>${k + 1}. ${esc(p.title)}<span>${p.number ? `Problem ${p.number} · ` : ''}${esc(LEVELS[p.difficulty])}</span></h2>
          <div class="md">${markdown(p.statement)}</div>
          ${isCoding(p) ? (key ? `<div class="key">${solutionBox(p)}</div>`
              : `<div class="samples" data-samples="${esc(id)}"></div><h3 class="code-h">Starter code</h3><div class="code-solution" data-starter="${esc(id)}"></div><div class="blank"></div>`)
            : key ? `<div class="key">${solutionHTML(p)}</div>`
            : parts.length ? `<dl class="answers" style="margin-top:14px">${parts.map(part => `<div><dt>${esc(part.label)}</dt><dd>${part.kind === 'choice' ? part.options.map((o, j) => `${String.fromCharCode(65 + j)}. ${esc(o)}`).join('&nbsp;&nbsp; ') : '______________________'}</dd></div>`).join('')}</dl>`
            : '<div class="blank"></div>'}
        </section>`;
      }).join('')}
    </div>`;
}

// ------------------------------------------------------------------------------------------- views
function fixed(q) {
  const asked = [...new Set((q.get('set') || '').split(',').filter(Boolean))];
  const ids = asked.filter(id => bank.has(id));
  const time = Math.max(0, Math.min(600, Math.round(Number(q.get('time')) || 0)));
  // problems taken out of the bank since the link was made are left out, and the page says so
  return { ids, title: (q.get('title') || 'Mock test').slice(0, 120), time, missing: asked.length - ids.length };
}

// The parts of the page that are made after it is drawn: the editor, samples, and code in colour.
function fillCoding() {
  placeIde();
  const each = (name, f) => document.querySelectorAll(`[data-${name}]`).forEach(box => f(bank.get(box.dataset[name]), box));
  each('samples', fillSamples);
  each('solution', fillSolution);
  each('code', (p, box) => fillCode(run.answers[p.id], box, 'Your code'));
  each('starter', async (p, box) => {
    try { await fillCode((await problemFile(p, 'starter.py')).trimEnd(), box, 'Starter code'); } catch { box.innerHTML = '<p class="code-note">The starter code could not be loaded.</p>'; }
  });
}

function draw() {
  drawPage();
  // a test with a coding problem in it is wide all the way through, so nothing moves from one problem to the next
  document.body.classList.toggle('code-page', !!run && !run.finished && run.ids.some(id => isCoding(bank.get(id))));
  fillCoding();
}

function drawPage() {
  const q = new URLSearchParams(location.search);
  const app = $('app');
  if (run && !run.finished) {
    app.innerHTML = runHTML();
    onTick();
    return;
  }
  if (run && run.finished) {
    app.innerHTML = resultsHTML();
    moreSectionLinks();
    return;
  }
  if (q.has('set')) {
    const t = fixed(q);
    if (!t.ids.length) {
      app.innerHTML = '<a class="back-link" href="./">← Problemset</a><p class="notice">The problems of this test are no longer in the bank. <a href="test.html">Make a new test</a>.</p>';
      return;
    }
    if (q.get('print')) {
      app.innerHTML = printHTML(t, q.get('print') === 'key');
      return;
    }
    made = t;
    document.title = `${t.title} · Problemset`;
    app.innerHTML = `<a class="back-link" href="./">← Problemset</a>
      <div class="page-head"><h1>${esc(t.title)}</h1><p>Answer in any order. Nothing is marked until you finish, and there are no hints.${t.time ? ' The clock starts when you do.' : ''}${t.missing ? ` ${t.missing === 1 ? 'One problem of this test is' : `${t.missing} problems of this test are`} no longer in the bank and ${t.missing === 1 ? 'is' : 'are'} left out.` : ''}</p></div>
      ${previewHTML(t)}`;
    return;
  }
  app.innerHTML = formView(q);
}

function refreshResults() {
  const open = [...document.querySelectorAll('.review details')].map(d => d.open);
  const y = window.scrollY;
  $('app').innerHTML = resultsHTML();
  fillCoding();
  document.querySelectorAll('.review details').forEach((d, k) => { if (open[k] !== undefined) d.open = open[k]; });
  window.scrollTo(0, y);
  moreSectionLinks();
}

function wire() {
  const app = $('app');
  // While a test runs, ← and → go to the previous and next problem, like its Previous and Next buttons; not
  // while in an answer field (arrows move the cursor there, or change the choice), with a modifier, or in a dialog.
  document.addEventListener('keydown', e => {
    if (!run || run.finished || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('dialog[open]')) return;
    e.preventDefault();
    go(run.current + (e.key === 'ArrowLeft' ? -1 : 1));
  });
  app.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.id === 'make') make();
  });
  app.addEventListener('change', e => {
    if (e.target.name === 'cover') {
      document.querySelectorAll('[data-cover]').forEach(el => { el.hidden = el.dataset.cover !== e.target.value; });
    }
    if (e.target.name === 'count') app.querySelector('input[name="by"][value="count"]').checked = true;
    if (e.target.name === 'minutes') app.querySelector('input[name="by"][value="time"]').checked = true;
    if (run && !run.finished && e.target.type === 'radio' && e.target.dataset.part !== undefined) record(e.target);
  });
  app.addEventListener('input', e => {
    if (run && !run.finished && (e.target.dataset.part !== undefined || e.target.dataset.written)) record(e.target);
  });
  app.addEventListener('focusin', e => {
    if (e.target.name === 'count') app.querySelector('input[name="by"][value="count"]').checked = true;
    if (e.target.name === 'minutes') app.querySelector('input[name="by"][value="time"]').checked = true;
  });
  app.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'start') start(made, false);
    else if (act === 'restart') start(made, true);
    else if (act === 'again') make();
    else if (act === 'copy') {
      const input = $('share-url');
      try { await navigator.clipboard.writeText(input.value); b.textContent = 'Copied'; } catch { input.select(); b.textContent = 'Press ⌘C or Ctrl+C'; }
      setTimeout(() => { b.textContent = 'Copy link'; }, 2000);
    } else if (act === 'go') go(Number(b.dataset.k));
    else if (act === 'flag') {
      const id = run.ids[run.current];
      run.flagged = run.flagged.includes(id) ? run.flagged.filter(x => x !== id) : [...run.flagged, id];
      save();
      draw();
      const again = document.querySelector('[data-act="flag"]');
      if (again) again.focus();
    } else if (act === 'finish') finish(false);
    else if (act === 'mark') {
      run.marks[b.dataset.id] = Number(b.dataset.v);
      write(CURRENT, run);
      rescored();
      progress.set(b.dataset.id, Number(b.dataset.v) === 1 ? 'solved' : 'tried');
      refreshResults();
    } else if (act === 'mark-code') {
      sayMarking('');
      markCode();
      refreshResults();
    } else if (act === 'retake') {
      stopMarking();
      const t = { ids: run.ids, title: run.title, time: run.time };
      run = null;
      forget(CURRENT);
      made = t;
      history.replaceState(null, '', testURL(t));
      start(t, true);
    }
  });
  window.addEventListener('popstate', () => {
    if (run && !run.finished) { history.pushState(null, '', testURL(run)); return; }   // keep the test on screen
    stopMarking();
    run = null;
    draw();
  });
}

function record(el) {
  const id = run.ids[run.current];
  if (el.dataset.written) {
    run.answers[id] = el.value;
  } else {
    const a = Array.isArray(run.answers[id]) ? run.answers[id] : [];
    a[Number(el.dataset.part)] = el.value;
    run.answers[id] = a;
  }
  noted(id);
}

// An answer changed: kept, and shown on its square.
function noted(id) {
  write(CURRENT, run);
  const sq = document.querySelector(`.squares button[data-k="${run.ids.indexOf(id)}"]`);
  if (sq) sq.classList.toggle('answered', answered(id));
  const finishButtons = document.querySelectorAll('[data-act="finish"][data-sure="1"]');
  if (finishButtons.length) {
    finishButtons.forEach(b => { delete b.dataset.sure; b.textContent = b.closest('.test-bar') ? 'Finish' : 'Finish the test'; });
    $('finish-msg').hidden = true;
  }
}

async function main() {
  let data;
  try {
    [data, lectures] = await Promise.all([loadBank(), loadLectures()]);
  } catch (e) {
    $('notice').textContent = e.message;   // a whole sentence: see loadBank()
    $('notice').hidden = false;
    return;
  }
  // a problem on another site can't be part of a timed test here
  published = data.problems.filter(p => !p.link);
  const known = new Set(published.map(p => p.id));
  bank = new Map([...published, ...ownProblems()].map(p => [p.id, p]));
  classFolders = keptClassFolders(known) || data.folders;
  wire();
  // A test left running (the tab was closed or reloaded) carries on, if this is its address.
  const saved = savedRun();
  const q = new URLSearchParams(location.search);
  if (saved && q.has('set') && !q.get('print') && saved.key === keyOf(fixed(q)) && saved.ids.every(id => bank.has(id))) {
    run = saved;
    if (!run.finished) {
      run.shownAt = Date.now();
      keepSaving(true);
      tick = setInterval(onTick, 500);
      if (run.time && left() <= 0) { draw(); finish(true); return; }
    }
  }
  draw();
  markCode();
  // The moderators' class folders, when they changed since this browser last saw them; not under someone's hands.
  let touched = false;
  $('app').addEventListener('input', () => { touched = true; }, { once: true });
  try {
    const now = (await siteClassFolders(known)).folders || data.folders;
    if (JSON.stringify(now) === JSON.stringify(classFolders)) return;
    classFolders = now;
    if (!run && !made && !touched && !q.has('set')) draw();
  } catch { /* no accounts on this site, or no connection: the ones it has */ }
}

main();
