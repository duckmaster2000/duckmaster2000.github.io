// The problem bank, shared by the practice page, the test page and the teacher page.
//
// A problem (problems/<id>.json; format in problems/README.md) has a Markdown statement with \( \) and \[ \]
// maths, and an answer made of parts that can be checked (number, vector, choice, text) and/or a model answer.
// The website gets every problem in one file, problems/bank.json, built when the site is published, together with
// the class folders of the Problemset tab (problemset/folders.json).

export const TYPES = { number: 'Number', choice: 'Multiple choice', code: 'Code output', formula: 'Formula', explain: 'Explain why', program: 'Coding' };
export const SOURCES = { 'hand-written': 'Hand-written', olympiad: 'Past olympiad', ai: 'AI-written' };
export const LEVELS = { 1: 'Warm-up', 2: 'Easy', 3: 'Medium', 4: 'Hard', 5: 'Very hard' };
// The USAAIO round a problem prepares for.  A problem without "round" is a Round 1 problem.
export const ROUNDS = { 1: 'Round 1', 2: 'Round 2', 3: 'Round 3' };
export const roundOf = p => p.round ?? 1;
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
// A problem can live on another site (Codeforces, Kaggle, a past exam): "link" is its address there. Then its own
// text and answers are optional, and students mark it solved themselves.
export const LINK_RE = /^https?:\/\/[^\s"'<>]{3,}$/i;
export const isOnline = p => typeof p.link === 'string' && LINK_RE.test(p.link);
export const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'another site'; } };
// Rough minutes a problem takes, by difficulty: used to fit a test into a time limit.
export const MINUTES = { 1: 2, 2: 3, 3: 5, 4: 8, 5: 12 };
// A coding problem takes three times as long.
export const minutesFor = p => MINUTES[p.difficulty] * (isCoding(p) ? 3 : 1);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------------------------------- loading
// Throws an Error whose message is a whole sentence for the visitor: no connection, an HTTP error, or a damaged file.
export async function loadBank(url = new URL('../problems/bank.json', import.meta.url)) {
  let r;
  try {
    r = await fetch(url, { cache: 'no-cache' });
  } catch {
    throw new Error('The problem bank could not be loaded. Check the internet connection, then reload the page.');
  }
  if (!r.ok) throw new Error(`The problem bank could not be loaded (error ${r.status}). Try again later.`);
  let data;
  try {
    data = await r.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('not an object');
    for (const k of ['problems', 'folders']) if (data[k] !== undefined && !Array.isArray(data[k])) throw new TypeError(`${k} is not a list`);
  } catch {
    throw new Error('The problem bank is damaged and could not be read.');
  }
  const problems = (data.problems || []).filter(p => !problemError(p));
  const known = new Set(problems.map(p => p.id));
  const folders = (data.folders || []).filter(f => f && typeof f.id === 'string' && typeof f.name === 'string')
    .map(f => ({ id: f.id, name: f.name, problems: (f.problems || []).filter(id => known.has(id)) }));
  return { problems, folders, updated: data.updated || '' };
}

// With accounts set up, the moderators keep the class folders in the database (js/account.js, loadSite), so a change
// shows for everyone at once; until they change them there, the ones published with the site show. The last copy
// seen is kept here for the next page.
const CLASS_KEY = 'prep.site.v1.problemset';
function tidyFolders(raw, known) {
  if (!raw || !Array.isArray(raw.folders)) return null;
  const seen = new Set();
  return raw.folders.filter(f => f && typeof f.id === 'string' && /^[\w-]{1,80}$/.test(f.id) && typeof f.name === 'string' && f.name.trim()
    && !seen.has(f.id) && seen.add(f.id))
    .map(f => ({ id: f.id, name: f.name.trim().slice(0, 80), problems: [...new Set((Array.isArray(f.problems) ? f.problems : []).filter(id => known.has(id)))] }));
}
export function keptClassFolders(known) {
  if (!(window.PREP_ACCOUNT && window.PREP_ACCOUNT.configured)) return null;
  try { return tidyFolders(JSON.parse(localStorage.getItem(CLASS_KEY) || 'null'), known); } catch { return null; }
}
// Resolves with { version, folders }: folders null when the moderators haven't changed them (version 0).
export async function siteClassFolders(known) {
  await window.PREP_ACCOUNT.ready;
  const row = await window.PREP_ACCOUNT.loadSite('problemset');
  const folders = row ? tidyFolders(row.workspace, known) : null;
  try {
    if (folders) localStorage.setItem(CLASS_KEY, JSON.stringify({ folders })); else localStorage.removeItem(CLASS_KEY);
  } catch { /* asked for again on the next page */ }
  return { version: row ? row.version : 0, folders };
}

// A lecture's manifest (its sections and their slides), or null when it can't be had; asked for once a page.
// When the connection or the website failed (offline, an error 500) it is asked for again next time, so the
// section titles come back with the connection; a lecture without one (404) or a damaged one is not.
const manifests = new Map();
export function lectureManifest(slug) {
  if (!manifests.has(slug)) {
    const again = () => { if (manifests.get(slug) === got) manifests.delete(slug); return null; };
    const got = fetch(new URL(`../lectures/rendered/${encodeURIComponent(slug)}/manifest.json`, import.meta.url), { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : r.status >= 500 ? again() : null), again)
      .catch(() => null);
    manifests.set(slug, got);
  }
  return manifests.get(slug);
}

// The lectures on the Lectures page, or [] when the list can't be had.  A damaged list (not a list, or entries
// without a name) is tidied as the Lessons tab tidies it, so it can't stop the page that reads it.
export async function loadLectures(url = new URL('../lectures/rendered/index.json', import.meta.url)) {
  let list;
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    list = r.ok ? await r.json() : [];
  } catch {
    return [];
  }
  return (Array.isArray(list) ? list : [])
    .filter(l => l && typeof l === 'object' && typeof l.slug === 'string' && /^[a-z][a-z0-9_]*$/.test(l.slug))
    .map(l => ({
      ...l,
      title: typeof l.title === 'string' && l.title ? l.title : l.slug,
      problems: (Array.isArray(l.problems) ? l.problems : [])
        .filter(x => x && typeof x.id === 'string')
        .map(x => ({ id: x.id, section: Number.isInteger(x.section) && x.section >= 0 ? x.section : null })),
    }));
}

export function allTopics(problems) {
  const n = new Map();
  for (const p of problems) for (const t of p.topics) n.set(t, (n.get(t) || 0) + 1);
  return [...n.keys()].sort((a, b) => a.localeCompare(b));
}

export const checkable = p => (p.answer.parts || []).length > 0;
// A coding problem: an editor and tests (ide.js), with its files in problems/code/<id>/. One's own, kept in this
// browser, has them with it: code.sources = {starter, solution, checks, samples}.
export const isCoding = p => p.type === 'program';

// A problem's page, from inside problemset/: ?p=1001 for the bank's problems, ?p=<id> for your own.
export const pageKey = p => (p.number ? String(p.number) : p.id);
export const pageHref = p => `./?p=${encodeURIComponent(pageKey(p))}`;

// -------------------------------------------------------------------------------------- the format
// The same rules as problem_error() in .github/lectures/site.py: a problem that fails here is left off the site.
const isNum = v => typeof v === 'number' && Number.isFinite(v);

export function problemError(p, id = p && p.id) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'the file must hold one JSON object';
  if (p.id !== id || !ID_RE.test(id || '')) return '“id” must be the file name, in lower case letters, digits and -';
  // the bank's problems have a number (their address on the site); problems kept in a browser do not
  if (p.number !== undefined && !(Number.isInteger(p.number) && p.number >= 1 && p.number <= 999999)) return '“number” must be a whole number from 1 to 999999';
  if (p.link !== undefined && !(typeof p.link === 'string' && p.link.length <= 500 && LINK_RE.test(p.link))) return '“link” must be the problem’s web address, starting with https://';
  const online = p.link !== undefined;
  if (typeof p.title !== 'string' || !p.title.trim()) return '“title” must be some text';
  // with a link, the problem's own text may be empty: it is on the other site
  if (typeof p.statement !== 'string' || (!online && !p.statement.trim())) return '“statement” must be some text';
  if (!Array.isArray(p.topics) || !p.topics.length || !p.topics.every(t => typeof t === 'string' && t.trim())) return 'give at least one topic';
  if (![1, 2, 3, 4, 5].includes(p.difficulty)) return 'difficulty must be a whole number from 1 to 5';
  if (p.round !== undefined && ![1, 2, 3].includes(p.round)) return 'round must be 1, 2 or 3';
  if (!Object.hasOwn(TYPES, p.type)) return `type must be one of ${Object.keys(TYPES).join(', ')}`;
  if (p.type === 'program') {
    const c = p.code;
    const names = v => Array.isArray(v) && v.every(x => typeof x === 'string' && /^[\w-]+(\.[\w-]+)*$/.test(x));
    if (!c || typeof c !== 'object' || !names(c.packages)) return 'a coding problem needs “code” with a list of “packages”';
    if (!names(c.optional ?? [])) return '“optional” in “code” must be a list of packages';
    if (!names(c.files ?? []) || !names(c.hidden ?? [])) return '“files” and “hidden” in “code” must be lists of file names';
    if ((c.sources !== undefined || id.startsWith('my-')) && !(c.sources && ['starter', 'solution', 'checks', 'samples'].every(k => typeof c.sources[k] === 'string'))) return 'a coding problem of your own needs its starter code, solution, tests and samples';
    if (c.seconds !== undefined && !(isNum(c.seconds) && c.seconds >= 1 && c.seconds <= 300)) return '“seconds” in “code” must be a number from 1 to 300';
  }
  const a = p.answer;
  if (!a || typeof a !== 'object' || !Array.isArray(a.parts ?? [])) return 'the answer must have a list of parts';
  const parts = a.parts ?? [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const bad = `answer part ${i + 1}`;
    if (!part || typeof part.label !== 'string' || !part.label.trim()) return `${bad} needs a label`;
    const tol = part.tolerance ?? 0;
    if ((part.kind === 'number' || part.kind === 'vector') && (!isNum(tol) || tol < 0)) return `${bad}: the tolerance must be a number, 0 or more`;
    if (part.kind === 'number') {
      if (!isNum(part.value)) return `${bad}: the value must be a number`;
    } else if (part.kind === 'vector') {
      if (!Array.isArray(part.values) || !part.values.length || !part.values.every(isNum)) return `${bad}: the values must be a list of numbers`;
    } else if (part.kind === 'choice') {
      if (!Array.isArray(part.options) || part.options.length < 2 || !part.options.every(o => typeof o === 'string' && o.trim())) return `${bad}: give at least two options`;
      if (!Number.isInteger(part.correct) || part.correct < 0 || part.correct >= part.options.length) return `${bad}: mark which option is right`;
    } else if (part.kind === 'text') {
      if (!Array.isArray(part.accept) || !part.accept.length || !part.accept.every(x => typeof x === 'string' && x.trim())) return `${bad}: list the accepted answers`;
    } else {
      return `${bad}: the kind must be number, vector, choice or text`;
    }
  }
  if (p.type !== 'program' && !online && !parts.length && !(typeof a.text === 'string' && a.text.trim())) return 'the answer needs parts that can be checked, or a model answer';
  if ('text' in a && typeof a.text !== 'string') return 'the model answer must be text';
  if (!Array.isArray(p.hints ?? []) || !(p.hints ?? []).every(h => typeof h === 'string' && h.trim())) return 'hints must be a list of texts';
  if (typeof (p.explanation ?? '') !== 'string') return 'the explanation must be text';
  if (!Object.hasOwn(SOURCES, p.source)) return `source must be one of ${Object.keys(SOURCES).join(', ')}`;
  if (!['approved', 'unreviewed'].includes(p.status)) return 'status must be approved or unreviewed';
  return null;
}

// ------------------------------------------------------------------------------------- checking answers
// A small calculator for typed answers: numbers, + − × ÷ ^, brackets, sqrt ln log exp sin cos tan, pi, e,
// and a trailing %.  Returns a number, or null when the text is not one.
const FUNCS = { sqrt: Math.sqrt, ln: Math.log, log: Math.log, exp: Math.exp, sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs };

export function parseNumber(raw) {
  let s = String(raw ?? '').trim().toLowerCase()
    .replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').replace(/√/g, 'sqrt')
    .replace(/,(?=\d{3}(\D|$))/g, '');               // 1,200 → 1200
  if (!s) return null;
  let percent = false;
  if (s.endsWith('%')) { percent = true; s = s.slice(0, -1); }
  const tokens = s.match(/\d*\.\d+(?:e[+-]?\d+)?|\d+(?:\.\d*)?(?:e[+-]?\d+)?|[a-z]+|[-+*/^()]|\S/g) || [];
  let i = 0;
  const peek = () => tokens[i];
  const take = () => tokens[i++];
  function primary() {
    const t = take();
    if (t === undefined) throw 0;
    if (/^[\d.]/.test(t)) { const v = Number(t); if (!Number.isFinite(v)) throw 0; return v; }
    if (t === '(') { const v = sum(); if (take() !== ')') throw 0; return v; }
    if (t === '-') return -power();
    if (t === '+') return power();
    if (t === 'pi') return Math.PI;
    if (t === 'e') return Math.E;
    if (FUNCS[t]) {
      if (peek() === '(') { take(); const v = sum(); if (take() !== ')') throw 0; return FUNCS[t](v); }
      return FUNCS[t](power());                       // ln 2
    }
    throw 0;
  }
  function power() {
    const b = primary();
    if (peek() === '^') { take(); return b ** power(); }
    return b;
  }
  function product() {
    let v = power();
    for (;;) {
      if (peek() === '*') { take(); v *= power(); }
      else if (peek() === '/') { take(); v /= power(); }
      else if (peek() !== undefined && /^([\d.]|[a-z]|\()/.test(peek())) v *= power();   // 2pi, 3sqrt(2)
      else return v;
    }
  }
  function sum() {
    let v = product();
    for (;;) {
      if (peek() === '+') { take(); v += product(); }
      else if (peek() === '-') { take(); v -= product(); }
      else return v;
    }
  }
  try {
    const v = sum();
    if (i !== tokens.length || !Number.isFinite(v)) return null;
    return percent ? v / 100 : v;
  } catch {
    return null;
  }
}

// "2, 4, 6", "(2 4 6)", "[2., 4., 6.]", "tensor([2., 4., 6.])", "torch.Size([2, 3])"
export function parseVector(raw) {
  const s = String(raw ?? '').trim().replace(/^(tensor|torch\.size|array|np\.array)\s*\(/i, '').replace(/[()[\]{}]/g, ' ').trim();
  if (!s) return null;
  const items = s.split(/\s*[,;]\s*|\s+/).filter(Boolean);
  const out = items.map(parseNumber);
  return out.every(v => v !== null) ? out : null;
}

const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.。]$/, '').replace(/^["'`]|["'`]$/g, '');
const near = (a, b, tol) => Math.abs(a - b) <= tol + 1e-9 * Math.max(1, Math.abs(b));

// value: what the student entered (text, or the chosen option's index). → 'right' | 'wrong' | 'empty' | 'unreadable'
export function checkPart(part, value) {
  if (part.kind === 'choice') {
    if (value === null || value === undefined || value === '') return 'empty';
    return Number(value) === part.correct ? 'right' : 'wrong';
  }
  if (String(value ?? '').trim() === '') return 'empty';
  if (part.kind === 'number') {
    const v = parseNumber(value);
    if (v === null) return 'unreadable';
    const tol = part.tolerance ?? 0;
    if (near(v, part.value, tol)) return 'right';
    // "73.7%" where the answer is asked for in percent, as 73.7
    if (/%\s*$/.test(String(value)) && near(v * 100, part.value, tol)) return 'right';
    // a percentage may be typed as 16.2 or 16.2 % or 0.162
    if (part.percent && (near(v / 100, part.value, tol) || near(v, part.value * 100, tol * 100))) return 'right';
    return 'wrong';
  }
  if (part.kind === 'vector') {
    const v = parseVector(value);
    if (v === null) return 'unreadable';
    const tol = part.tolerance ?? 0;
    return v.length === part.values.length && v.every((x, k) => near(x, part.values[k], tol)) ? 'right' : 'wrong';
  }
  if (part.kind === 'text') return part.accept.some(a => norm(a) === norm(value)) ? 'right' : 'wrong';
  return 'wrong';
}

// A number as the answer key shows it: to the precision the tolerance asks for, without trailing zeros.
const fmt = (v, tol = 0) => {
  if (Number.isInteger(v)) return String(v);
  if (tol > 0) {
    const places = Math.min(8, Math.max(0, Math.ceil(-Math.log10(tol))));
    return String(Number(v.toFixed(places)));
  }
  return String(Number(v.toPrecision(6)));
};

// The right answer of a part, as text for the solution.
export function partAnswer(part) {
  const tol = part.tolerance ?? 0;
  if (part.kind === 'number') return fmt(part.value, tol) + (part.percent ? ` (${fmt(part.value * 100, tol * 100)}%)` : '');
  if (part.kind === 'vector') return `(${part.values.map(v => fmt(v, tol)).join(', ')})`;
  if (part.kind === 'choice') return part.options[part.correct];
  return part.accept[0];
}

export function partPlaceholder(part) {
  if (part.kind === 'vector') return `${part.values.length} numbers, e.g. 1, 2, 3`;
  if (part.kind === 'number') return part.percent ? 'e.g. 0.42 or 42%' : 'e.g. 2/3 or 0.25';
  return '';
}

// ------------------------------------------------------------------------------------- Markdown + maths
// Enough Markdown for problems: paragraphs, headings, lists, tables, fenced and inline code, **bold**, links,
// and \( \), \[ \] maths drawn with KaTeX (window.katex) when it has loaded, else shown as written.
function tex(src, display) {
  if (window.katex) {
    try {
      return window.katex.renderToString(src, { displayMode: display, throwOnError: false, output: 'html' });
    } catch { /* drawn as text below */ }
  }
  return `<span class="tex-raw">${esc(display ? `\\[${src}\\]` : `\\(${src}\\)`)}</span>`;
}

function inline(s) {
  return s
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`);
}

export function markdown(src) {
  const keep = [];
  const hold = html => `\u0000${keep.push(html) - 1}\u0000`;
  let s = String(src ?? '').replace(/\r\n?/g, '\n');
  s = s.replace(/^```([\w+-]*)\n([\s\S]*?)\n```\s*$/gm, (_, lang, code) =>
    `\n${hold(`<pre class="code"><code${lang ? ` data-lang="${esc(lang)}"` : ''}>${esc(code)}</code></pre>`)}\n`);
  s = s.replace(/`([^`\n]+)`/g, (_, code) => hold(`<code>${esc(code)}</code>`));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => `\n${hold(`<div class="math">${tex(m.trim(), true)}</div>`)}\n`);
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => hold(tex(m.trim(), false)));
  s = esc(s);

  const out = [];
  const lines = s.split('\n');
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\u0000\d+\u0000$/.test(line.trim())) { out.push(line.trim()); i++; continue; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h4 class="md-h">${inline(h[2])}</h4>`); i++; continue; }
    if (/^\|/.test(line) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(line);
      const align = cells(lines[i + 1]).map(c => (/:$/.test(c) ? ' class="num"' : ''));
      i += 2;
      const body = [];
      while (i < lines.length && /^\|/.test(lines[i])) body.push(cells(lines[i++]));
      out.push(`<div class="table-wrap"><table><thead><tr>${head.map((c, k) => `<th${align[k] || ''}>${inline(c)}</th>`).join('')}</tr></thead>`
        + `<tbody>${body.map(r => `<tr>${r.map((c, k) => `<td${align[k] || ''}>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const li = /^\s*(?:[-*]|(\d+)\.)\s+/;
    if (li.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && li.test(lines[i])) {
        let text = lines[i++].replace(li, '');
        while (i < lines.length && lines[i].trim() && !li.test(lines[i]) && /^\s+/.test(lines[i])) text += ' ' + lines[i++].trim();
        items.push(`<li>${inline(text)}</li>`);
      }
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^\u0000\d+\u0000$/.test(lines[i].trim()) && !/^(#{1,4})\s/.test(lines[i])
           && !li.test(lines[i]) && !/^\|/.test(lines[i])) para.push(lines[i++].trim());
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    else i++;
  }
  return out.join('\n').replace(/\u0000(\d+)\u0000/g, (_, k) => keep[Number(k)]);
}

// The answer, model answer and explanation of a problem, as HTML.
export function solutionHTML(p) {
  const parts = p.answer.parts || [];
  const bare = html => html.replace(/^<p>|<\/p>$/g, '');
  return `<div class="solution">
      <h3 tabindex="-1">Answer</h3>
      ${parts.length ? `<dl class="answers">${parts.map(part => `<div><dt>${esc(part.label)}</dt><dd>${bare(markdown(partAnswer(part)))}</dd></div>`).join('')}</dl>` : ''}
      ${p.answer.text ? `<div class="md">${markdown(p.answer.text)}</div>` : ''}
      ${p.explanation ? `<h3>Why</h3><div class="md">${markdown(p.explanation)}</div>` : ''}
    </div>`;
}

// ------------------------------------------------------------------------------------------ progress
// What this browser has done with each problem: {id: {state: 'solved' | 'tried' | 'shown', at}}.
const PROGRESS = 'prep.practice.v1';

export const progress = {
  // Anything but a plain object (damaged, or written by something else) counts as no progress: a number or a
  // text would make set() throw, and a list would lose every result when written back.
  all() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(PROGRESS) || '{}'); } catch { /* damaged */ }
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  },
  get(id) { return this.all()[id] || null; },
  // False when the browser wouldn't keep it (storage full or switched off), so the page can say so.
  set(id, state) {
    const all = this.all();
    const was = all[id] && all[id].state;
    if (was === 'solved' && state !== 'solved') return true;     // solved stays solved
    all[id] = { state, at: new Date().toISOString() };
    try { localStorage.setItem(PROGRESS, JSON.stringify(all)); return true; } catch { return false; }
  },
};

// ------------------------------------------------------------------------------------------ randomness
// A small seeded generator, so a test made from a seed comes out the same again.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rand = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
