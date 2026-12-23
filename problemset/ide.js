// The editor, the tests and the samples of a coding problem ("type": "program", files in problems/code/<id>/), on its
// own page and in a mock test (test.js).
//
// The visitor's Python runs in their own browser (coding/worker.js). Run runs the file as it is, shows what it prints
// and tries the samples; Check runs every test. The code is kept in this browser as it is typed.
import { progress, markdown } from './problems.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const folder = id => new URL(`../problems/code/${id}/`, import.meta.url);
const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const CODE_KEY = 'prep.code.v1.';
const TEST_SECONDS = 10;

// The Python editor (?python): a page for any code, without a problem. It gets the packages that the code imports.
export const FREE = { id: 'python', free: true, code: { packages: ['numpy'], seconds: 120 } };
const FREE_START = `import numpy as np

x = np.arange(5)
print(x ** 2)
`;
const IMPORTS = { numpy: 'numpy', pandas: 'pandas', scipy: 'scipy', sklearn: 'scikit-learn', torch: 'torch', sympy: 'sympy', networkx: 'networkx' };
// What PyTorch itself imports as soon as something is trained (its optimizers do).
const TORCH_HELPERS = ['sympy'];
export function importedPackages(code) {
  const names = new Set();
  for (const m of code.matchAll(/^[ \t]*(?:from[ \t]+(\w+)|import[ \t]+([^#;\n]+))/gm)) {
    for (const part of (m[1] || m[2]).split(',')) names.add(part.trim().split(/[\s.]/)[0]);
  }
  const wanted = [...names].map(n => IMPORTS[n]).filter(Boolean);
  if (names.has('torch')) wanted.push(...TORCH_HELPERS);
  return [...new Set(wanted)].sort();
}
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');

// ------------------------------------------------------------------------------------- the problem's files
const texts = new Map();
const SOURCES = { 'starter.py': 'starter', 'solution.py': 'solution', 'checks.py': 'checks', 'samples.json': 'samples' };
export function problemFile(p, name) {
  const { id, code: { sources } } = p;
  if (sources && SOURCES[name]) return Promise.resolve(sources[SOURCES[name]]);
  const key = `${id}/${name}`;
  if (!texts.has(key)) {
    const got = fetch(new URL(name, folder(id)), { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw new Error(`error ${r.status}`);
      return r.text();
    });
    got.catch(() => texts.delete(key));       // asked for again next time
    texts.set(key, got);
  }
  return texts.get(key);
}

let editorCode = null;
export const loadEditor = () => (editorCode ||= import('../js/vendor/codemirror.min.js').catch(e => { editorCode = null; throw e; }));

// ------------------------------------------------------------------------------------- samples and data files
const pre = (text, label) => `<pre class="io" tabindex="0" aria-label="${esc(label)}">${esc(text)}</pre>`;

function samplesHTML(s) {
  return `<h2 class="code-h">${s.samples.length === 1 ? 'Sample' : 'Samples'}</h2>
    ${s.given ? pre(s.given, 'What the samples start from') : ''}
    ${s.samples.map(x => `<section class="sample-case">
      <h3>${esc(x.name)}</h3>
      ${x.call ? pre(x.call, 'The call') : ''}
      ${x.expected ? `<p class="io-label">Expected</p>${pre(x.expected, 'What is expected')}` : ''}
    </section>`).join('')}`;
}

function csvRows(text, most) {
  return text.trimEnd().split('\n').slice(0, most + 1).map(line => {
    const cells = [];
    for (const m of line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)) {
      cells.push(m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1]);
      if (!m[2]) break;
    }
    return cells;
  });
}

function previewHTML(name, text) {
  if (name.endsWith('.csv')) {
    const [head, ...rows] = csvRows(text, 8);
    const n = text.trimEnd().split('\n').length - 1;
    return `<div class="file-table" tabindex="0" role="region" aria-label="The first rows of ${esc(name)}"><table><thead><tr>${head.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${n > rows.length ? `<p class="io-label">The first ${rows.length} of ${n} rows</p>` : ''}`;
  }
  return pre(text.length > 700 ? `${text.slice(0, 700)} …` : text, `The start of ${name}`);
}

// Fills the samples and the list of data files into the statement's column.
export async function fillSamples(p, box) {
  const files = (p.code.files || []).map(f => `<details class="data-file" data-file="${esc(f)}">
      <summary>${esc(f)}</summary><div class="file-body"></div></details>`).join('');
  const filesHTML = files ? `<h2 class="code-h">Data files</h2><p class="code-note">They are next to your program: <code>open("${esc(p.code.files[0])}")</code> finds them.</p>${files}` : '';
  box.innerHTML = filesHTML;
  try {
    const s = JSON.parse(await problemFile(p, 'samples.json'));
    box.innerHTML = samplesHTML(s) + filesHTML;
  } catch {
    box.innerHTML = `<p class="code-note">The samples could not be loaded. Reload the page to try again.</p>${filesHTML}`;
  }
  for (const d of box.querySelectorAll('.data-file')) {
    d.addEventListener('toggle', async () => {
      const body = d.querySelector('.file-body');
      if (!d.open || body.dataset.done) return;
      const name = d.dataset.file;
      const url = new URL(`files/${name}`, folder(p.id));
      try {
        body.innerHTML = `${previewHTML(name, await problemFile(p, `files/${name}`))}<a class="btn-quiet bordered small" href="${esc(url)}" download="${esc(name)}">Download</a>`;
        body.dataset.done = '1';
      } catch {
        body.innerHTML = '<p class="code-note">This file could not be loaded. Close it and open it again to try again.</p>';
      }
    });
  }
}

// The reference solution, for "Show the answer".
export async function fillSolution(p, box) {
  let code;
  try { code = (await problemFile(p, 'solution.py')).trimEnd(); } catch {
    box.innerHTML = '<p class="code-note">The answer could not be loaded. Reload the page to try again.</p>';
    return;
  }
  await fillCode(code, box, 'One way to solve it');
}

// Some Python, in colour once the editor's code is here.
export async function fillCode(code, box, label) {
  const put = html => { box.innerHTML = `<pre class="code py" tabindex="0" aria-label="${esc(label)}"><code>${html}</code></pre>`; };
  if (!box.firstElementChild) put(esc(code));
  try { put((await loadEditor()).pythonHTML(code)); } catch { put(esc(code)); }
}

export const solutionBox = p => `<div class="solution code-solution">
    <h3 tabindex="-1">One way to solve it</h3>
    <div data-solution="${esc(p.id)}"></div>
    ${p.explanation ? `<h3>Why</h3><div class="md">${markdown(p.explanation)}</div>` : ''}
  </div>`;

// ------------------------------------------------------------------------------------- Python
// One worker for the page: it keeps Python, so the next problem starts at once.
const python = {
  worker: null, torch: false, has: null, tests: [], given: '', waiting: null, timer: 0,

  end() {
    clearTimeout(this.timer);
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.has = null;
    this.waiting = null;
  },

  // hear(message) gets every message of the worker until 'done' or 'failed'
  send(message, hear) {
    if (!this.worker) {
      // the Python that PyTorch runs on can only be loaded by a module
      this.worker = new Worker(new URL('./coding/worker.js', import.meta.url), { type: this.torch ? 'module' : 'classic' });
      this.worker.onmessage = e => this.waiting && this.waiting(e.data);
      this.worker.onerror = e => { e.preventDefault(); if (this.waiting) this.waiting({ is: 'failed', text: 'Python stopped with an error. Try again.' }); };
    }
    this.waiting = hear;
    this.worker.postMessage(message);
  },

  open(p, code, onState) {
    const { files = [], hidden = [], sources } = p.code;
    const imported = importedPackages(code);
    const optional = (p.code.optional || []).some(x => imported.includes(x)) ? [...p.code.optional, ...TORCH_HELPERS].filter(x => imported.includes(x)) : [];
    const packages = p.free ? imported : [...new Set([...p.code.packages, ...optional])];
    const key = [p.id, ...packages, ...(sources ? ['', sources.checks, sources.solution] : [])].join(' ');
    if (this.has === key) return Promise.resolve();
    this.has = null;
    if (this.torch !== packages.includes('torch')) { this.end(); this.torch = !this.torch; }      // another Python
    return new Promise((resolve, reject) => {
      this.send({ do: 'open', problem: { id: p.id, free: !!p.free, packages, files, hidden, sources: sources && { checks: sources.checks, solution: sources.solution } } }, m => {
        if (m.is === 'state') onState(m.text);
        else if (m.is === 'ready') { this.has = key; this.tests = m.tests; this.given = m.given || ''; this.waiting = null; resolve(); }
        else if (m.is === 'failed') { if (m.tests) this.waiting = null; else this.end(); reject(new Error(m.text)); }
      });
    });
  },
};

// Runs code: the file, then the samples (all: every test, from the one numbered `from`). One at a time.
//   state(text): what is happening, for the visitor
// → { result, stop() }.  result resolves with what came out, or with null when it was stopped:
//   { all, ran, done: [each test's result], slow: {what, seconds, test}, failed: 'why it could not run', tests, given }
export function execute(p, code, { all, from = 0, state }) {
  const turn = { all, ran: null, done: [], slow: null, failed: '', tests: [], given: '' };
  let over = false, settle;
  const result = new Promise(resolve => { settle = resolve; });
  const end = value => {
    if (over) return;
    over = true;
    clearTimeout(python.timer);
    settle(value);
  };
  (async () => {
    state('Starting…');
    try {
      await python.open(p, code, text => { if (!over) state(text); });
    } catch (e) {
      turn.failed = e.message;
      end(turn);
      return;
    }
    if (over) return;
    turn.tests = python.tests;
    turn.given = python.given;
    const n = python.tests.filter((t, i) => i >= from && (all || t.sample)).length;
    const seconds = p.code.seconds || TEST_SECONDS;
    // A program or a test that takes too long is stopped with the whole worker; the next run starts a new one.
    const limit = (s, slow) => {
      clearTimeout(python.timer);
      python.timer = setTimeout(() => {
        python.end();
        turn.slow = { ...slow, seconds: s };
        end(turn);
      }, s * 1000);
    };
    state('Running…');
    python.send({ do: 'run', code, main: !all, all, from }, m => {
      if (m.is === 'began') limit(seconds, { what: 'program' });
      else if (m.is === 'ran') { turn.ran = m.result; clearTimeout(python.timer); }
      else if (m.is === 'testing') { limit(Math.max(TEST_SECONDS, seconds / 2), { what: python.tests[m.i].name, test: m.i }); state(`Test ${turn.done.length + 1} of ${n}…`); }
      else if (m.is === 'tested') { turn.done.push(m.result); clearTimeout(python.timer); }
      else if (m.is === 'failed') { python.end(); turn.failed = m.text; end(turn); }
      else if (m.is === 'done') { python.waiting = null; end(turn); }
    });
  })();
  return {
    result,
    stop() {
      if (over) return;
      python.end();
      end(null);
    },
  };
}

// Whether the code did everything asked: it ran, kept to the rules, and passed the tests tried.
export const allPassed = turn => !turn.failed && !turn.slow && !!turn.ran && turn.ran.ok && !turn.ran.broken.length && turn.done.every(t => t.ok);

// ------------------------------------------------------------------------------------- what came out
function testHTML(t, open) {
  const label = t.ok ? '<span class="t-mark ok">✓<span class="sr"> Passed: </span></span>' : '<span class="t-mark no">✗<span class="sr"> Failed: </span></span>';
  const details = [
    t.text && `<p class="t-text${t.ok ? '' : ' no'}${t.error ? ' mono' : ''}">${t.error ? esc(t.text) : esc(t.text).replace(/`([^`\n]+)`/g, '<code>$1</code>')}</p>`,
    !t.ok && t.call && `<p class="io-label">Called</p>${pre(t.call, 'The call')}`,
    !t.ok && t.expected && `<p class="io-label">Expected</p>${pre(t.expected, 'What was expected')}`,
    !t.ok && t.got && `<p class="io-label">Your code gave</p>${pre(t.got, 'What your code gave')}`,
    !t.ok && t.output && `<p class="io-label">Printed during this test</p>${pre(t.output, 'What your code printed')}`,
  ].filter(Boolean).join('');
  if (!details) return `<li>${label}<span class="t-name">${esc(t.name)}</span></li>`;
  return `<li><details${open ? ' open' : ''}><summary>${label}<span class="t-name">${esc(t.name)}</span></summary><div class="t-body">${details}</div></details></li>`;
}

// { html, bad: the lines of the code it is about }
export function resultHTML({ all, ran, done, slow }) {
  const broken = ran ? ran.broken : [];
  const bad = [];
  let html = '';
  if (slow) {
    const where = slow.what === 'program' ? 'Your program' : `The test “${slow.what}”`;
    html += `<p class="t-text no">${esc(where)} was stopped after ${slow.seconds} seconds. Is there a loop that never ends, or one that can be replaced by a NumPy operation?</p>`;
  }
  if (ran && ran.error) {
    html += `<p class="io-label no">Error</p><pre class="io err" tabindex="0" aria-label="The error">${esc(ran.error.text)}</pre>`;
    if (ran.error.line) bad.push(ran.error.line);
  }
  if (broken.length) {
    html += `<p class="io-label no">Not allowed in this problem</p><ul class="t-rules">${broken.map(b => `<li>Line ${b.line}: ${esc(b.text).replace(/`([^`\n]+)`/g, '<code>$1</code>')}</li>`).join('')}</ul>`;
    if (!bad.length) bad.push(...broken.map(b => b.line));
  }
  if (ran && ran.output) html += `<p class="io-label">Output</p>${pre(ran.output, 'What your program printed')}`;
  if (done.length) {
    const first = done.findIndex(t => !t.ok);
    html += `<p class="io-label">${all ? 'Tests' : 'Samples'}</p><ul class="t-list">${done.map((t, i) => testHTML(t, i === first || (t.ok && !!t.text))).join('')}</ul>`;
    if (!bad.length && first >= 0 && done[first].line) bad.push(done[first].line);
  }
  return { html, bad };
}

// ------------------------------------------------------------------------------------- one problem's editor
// changed(): called when the visitor's progress with the problem changes.
// exam: in a mock test, { get(), set(code) } keeps the code with the test ('' for the starter code), Run tries the
// samples, and there is no Check: the tests run when the test is finished.
export function makeIde(p, { changed = () => {}, exam = null }) {
  const el = document.createElement('section');
  el.className = 'ide';
  el.setAttribute('aria-label', 'Your code');
  const keys = MAC ? ['⌘ Return', '⇧ ⌘ Return'] : ['Ctrl Enter', 'Ctrl Shift Enter'];
  el.innerHTML = `
    <div class="ide-bar">
      <span class="ide-file">${p.free ? 'program.py' : 'solution.py'}</span>
      <span class="ide-saved" role="status"></span>
      <button type="button" class="btn-quiet small" data-ide="reset">Reset</button>
      <button type="button" class="btn-quiet small" data-ide="download">Download</button>
    </div>
    <div class="ide-code"><p class="code-note">Loading the editor…</p></div>
    <div class="ide-actions">
      ${p.free ? `<button type="button" class="btn" data-ide="run" title="Run the file (${keys[0]})" disabled>Run</button>`
    : `<button type="button" class="btn-quiet bordered" data-ide="run" title="Run the file and try the samples (${keys[0]})" disabled>Run</button>
      ${exam ? '' : `<button type="button" class="btn" data-ide="check" title="Run every test (${keys[1]})" disabled>Check</button>`}`}
      <button type="button" class="btn-quiet bordered" data-ide="stop" hidden>Stop</button>
      <span class="ide-state" role="status"></span>
    </div>
    <div class="ide-results" tabindex="-1" hidden></div>`;
  const $ = s => el.querySelector(s);
  const button = name => $(`[data-ide="${name}"]`);
  const state = $('.ide-state'), results = $('.ide-results'), saved = $('.ide-saved');
  let editor = null, starter = '', busy = null, saving = 0, gone = false;

  // ------------------------------------------------------------------------- keeping the code
  const key = CODE_KEY + p.id;
  const kept = () => { if (exam) return exam.get() || null; try { return localStorage.getItem(key); } catch { return null; } };
  function save() {
    clearTimeout(saving);
    saving = 0;
    if (!editor) return;
    const code = editor.text();
    if (exam) { exam.set(code === starter ? '' : code); return; }
    let ok = true;
    try { if (code === starter) localStorage.removeItem(key); else localStorage.setItem(key, code); } catch { ok = false; }
    saved.textContent = ok ? '' : 'Not saved: this browser’s storage is full or switched off.';
  }
  const saveNow = () => { if (saving) save(); };
  const edited = () => {
    editor.mark([]);
    clearTimeout(saving);
    saving = setTimeout(save, 400);
  };
  const onHide = () => { if (document.visibilityState === 'hidden') saveNow(); };
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', onHide);

  async function load() {
    const box = $('.ide-code');
    try {
      const [cm, first] = await Promise.all([loadEditor(), p.free ? FREE_START : problemFile(p, 'starter.py')]);
      if (gone) return;
      starter = first;
      box.innerHTML = '';
      editor = cm.createEditor({ parent: box, doc: kept() ?? starter, label: 'Your Python code', run: () => go(false), check: () => go(!p.free && !exam), changed: edited });
      setBusy(false);
    } catch {
      box.innerHTML = '<p class="code-note">The editor could not be loaded. Check the internet connection. <button type="button" class="btn-quiet bordered small" data-ide="again">Try again</button></p>';
    }
  }

  // ------------------------------------------------------------------------- running
  function setBusy(on) {
    for (const b of el.querySelectorAll('[data-ide="run"], [data-ide="check"]')) b.disabled = on;
    button('stop').hidden = !on;
  }
  const say = (text, kind = '') => { state.textContent = text; state.className = `ide-state ${kind}`; };

  async function go(all) {
    if (busy || !editor) return;
    saveNow();
    const focused = document.activeElement;
    setBusy(true);
    editor.mark([]);
    const turn = busy = execute(p, editor.text(), { all, state: text => say(text) });
    const out = await turn.result;
    if (busy !== turn || !out) return;       // stopped, or another problem's page
    busy = null;
    setBusy(false);
    if (out.failed) { results.hidden = true; say(out.failed, 'bad'); } else show(out);
    if (focused === button('run') || focused === button('check')) focused.focus({ preventScroll: true });
  }

  function stop() {
    if (!busy) return;
    const turn = busy;
    busy = null;
    turn.stop();
    setBusy(false);
    say('Stopped.');
    button('run').focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------------- what came out
  function show(turn) {
    const { all, ran, done, slow } = turn;
    const n = turn.tests.filter(t => all || t.sample).length;
    const passed = done.filter(t => t.ok).length;
    const { html, bad } = resultHTML(turn);
    results.innerHTML = html;
    results.hidden = !html;
    results.scrollTop = 0;
    editor.mark(bad, true);

    const good = allPassed(turn);
    const kind = good ? 'good' : 'bad';
    if (slow) say('Stopped: it took too long.', kind);
    else if (!ran || !ran.ok) say(ran && ran.error && ran.error.line ? `Error in line ${ran.error.line}.` : 'Your program stopped with an error.', kind);
    else if (p.free) say(ran.output ? 'Finished.' : 'Finished. It printed nothing.');
    else if (good) say(all ? `All ${n} tests pass. Solved.` : `${n === 1 ? 'The sample passes' : n === 2 ? 'Both samples pass' : `All ${n} samples pass`}. ${exam ? 'Every test runs when you finish.' : 'Check runs every test.'}`, kind);
    else if (passed === n) say(`The ${all ? 'tests' : 'samples'} pass, but your code uses something this problem doesn’t allow.`, kind);
    else say(`${passed} of ${plural(n, all ? 'test' : 'sample')} ${passed === 1 ? 'passes' : 'pass'}.`, kind);
    if (all) {
      const ok = progress.set(p.id, good ? 'solved' : 'tried');
      if (!ok) state.textContent += ' (Not saved: this browser’s storage is full or switched off.)';
      changed();
    }
  }

  // ------------------------------------------------------------------------- the buttons
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-ide]');
    if (!b) return;
    const act = b.dataset.ide;
    if (act === 'run' || act === 'check') go(act === 'check');
    else if (act === 'stop') stop();
    else if (act === 'again') { $('.ide-code').innerHTML = '<p class="code-note">Loading the editor…</p>'; load(); }
    else if (!editor) return;
    else if (act === 'reset') {
      if (editor.text() === starter) { say(p.free ? 'Nothing has been changed.' : 'This is the starter code.'); return; }
      editor.replace(starter);
      state.className = 'ide-state';
      state.innerHTML = 'The starter code is back. <button type="button" class="btn-quiet small" data-ide="undo">Undo</button>';
    } else if (act === 'undo') { editor.undo(); say('Your code is back.'); editor.focus(); }
    else if (act === 'download') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([editor.text()], { type: 'text/x-python' }));
      a.download = p.free ? 'program.py' : `${p.id}.py`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
  });

  load();
  return {
    id: p.id,
    el,
    measure: () => editor && editor.measure(),
    save: saveNow,
    // Another problem or page: what runs is stopped, and Python stays for the next one.
    close() {
      saveNow();
      gone = true;
      if (busy) { const turn = busy; busy = null; turn.stop(); }
      window.removeEventListener('pagehide', saveNow);
      document.removeEventListener('visibilitychange', onHide);
    },
  };
}
