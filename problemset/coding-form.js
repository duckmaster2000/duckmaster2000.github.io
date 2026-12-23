// The part of the problem form (editor.js) that is for a coding problem: its starter code, its solution and its tests,
// with a button that tries them.  A problem is only saved once its solution passes its tests and its starter code
// doesn't; trying it also gives the samples that its page shows.

import { loadEditor, execute, allPassed, resultHTML, importedPackages, problemFile } from './ide.js';
import { writeChecks, readChecks, definedNames } from './coding/checks.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const names = text => [...new Set(text.split(',').map(s => s.trim()).filter(Boolean))];

const FIRST = {
  starter: `import numpy as np


def scale(x, factor):
    # Your code
    return result
`,
  solution: `import numpy as np


def scale(x, factor):
    return np.asarray(x) * factor
`,
};
const FIRST_TESTS = { fn: 'scale', imports: ['numpy'], ban: [], tests: [
  { name: 'Three numbers', sample: true, inputs: 'np.array([1.0, 2.0, 3.0]), factor=2' },
  { name: 'A factor of zero', sample: false, inputs: 'np.array([4.0, -1.0]), factor=0' },
] };
const PYTHON_HELP = 'What can be used here is at the top of problemset/coding/grader.py in the repository.';

const testRow = (t = { name: '', sample: false, inputs: '' }) => `<li class="part-edit code-test">
    <div class="part-edit-top">
      <input class="p-label c-name" type="text" placeholder="What it tries, e.g. An empty list" value="${esc(t.name)}" aria-label="What the test tries">
      <label class="check"><input type="checkbox" class="c-sample"${t.sample ? ' checked' : ''}> Sample</label>
      <button type="button" class="btn-quiet danger" data-code="remove-test">Remove</button>
    </div>
    <textarea class="c-inputs" rows="${Math.min(8, Math.max(1, t.inputs.split('\n').length))}" spellcheck="false" autocapitalize="off" placeholder="Inputs, e.g. np.array([1, 2, 3]), k=2" aria-label="Inputs">${esc(t.inputs)}</textarea>
  </li>`;

export function codingFormHTML(p) {
  const code = (p && p.code) || {};
  const files = [...(code.files || []), ...(code.hidden || [])];
  return `<div class="code-form" hidden>
    <p class="code-note code-loading">Loading the code…</p>
    <div class="code-parts" hidden>
      <div class="field"><span class="field-label">Starter code</span><div class="code-box" data-box="starter"></div>
        <small>What students start with. Keep the name and the inputs of the function, and leave the rest to them.</small></div>
      <div class="field"><span class="field-label">Solution</span><div class="code-box" data-box="solution"></div>
        <small>The tests compare a student’s answers with what this gives. “Show the answer” shows it.</small></div>
      <div class="field">
        <span class="field-label">Tests</span>
        <div class="segmented" role="radiogroup" aria-label="How the tests are written">
          <label><input type="radio" name="tests-as" value="inputs" checked><span>Inputs</span></label>
          <label><input type="radio" name="tests-as" value="python"><span>Python</span></label>
        </div>
        <div class="tests-inputs">
          <label class="fn-line">Each test calls <select class="plain" name="fn" aria-label="The function to test"></select> with these inputs:</label>
          <ol class="part-list test-list"></ol>
          <div class="row"><button type="button" class="btn-quiet bordered" data-code="add-test">Add a test</button>
          <small>Write the inputs as in a call. Samples are shown on the page; the other tests only run.</small></div>
          <div class="cols code-rules">
            <label class="field"><span>Students may import</span><input name="imports" type="text" value="" spellcheck="false" autocapitalize="off"><small>Such as numpy, pandas, math. Empty: anything.</small></label>
            <label class="field"><span>Not allowed</span><input name="ban" type="text" value="" placeholder="e.g. np.linalg, sort, @" spellcheck="false" autocapitalize="off"><small>Functions they must do without. Separate with commas.</small></label>
          </div>
        </div>
        <div class="tests-python" hidden><div class="code-box" data-box="checks"></div><small>${PYTHON_HELP}</small></div>
      </div>
      <label class="field"><span>Seconds a program may take</span><input name="seconds" type="number" min="1" max="300" value="${esc(code.seconds || 10)}"></label>
      ${files.length ? `<p class="help">Data files, kept as they are: ${files.map(esc).join(', ')}.</p>` : ''}
      <div class="row"><button type="button" class="btn-quiet bordered" data-code="try">Try it</button><button type="button" class="btn-quiet bordered" data-code="stop" hidden>Stop</button>
        <span class="message try-state" role="status">Runs the tests on your solution and on the starter code.</span></div>
      <div class="try-results" hidden></div>
    </div>
  </div>`;
}

// p: the problem being changed (or a draft of a new one), or null.  changed(): called after every edit.
// → { show(on), read(), tryIt(), touched(), close() }
export function wireCodingForm(form, p, { load = null, changed = () => {} } = {}) {
  const el = form.querySelector('.code-form');
  const $ = s => el.querySelector(s);
  const state = $('.try-state'), results = $('.try-results');
  const editors = {};
  let before = null;              // the code as it was, for a problem that is changed
  let begun = null;               // loading, once
  let tried = null;               // { key, samples }: what the last good try was of
  let now = null;                 // what runs
  let failed = '';                // why the code couldn't be loaded

  const say = (text, kind = '') => { state.textContent = text; state.className = `message try-state ${kind}`; };
  const pythonTests = () => el.querySelector('[name="tests-as"]:checked').value === 'python';
  const edited = () => { fillNames(); changed(); };

  function fillNames(chosen) {
    if (!editors.solution) return;
    const select = $('[name="fn"]');
    const was = chosen ?? select.value;
    const defined = definedNames(editors.solution.text()).filter(d => d.kind === 'def').map(d => d.name);
    const key = defined.join();
    if (select.dataset.key === key && chosen === undefined) return;
    select.dataset.key = key;
    select.innerHTML = defined.map(n => `<option${n === was ? ' selected' : ''}>${esc(n)}</option>`).join('') || '<option value="">(the solution has no function yet)</option>';
  }

  function showTests(t) {
    $('.test-list').innerHTML = t.tests.map(testRow).join('');
    $('[name="imports"]').value = t.imports.join(', ');
    $('[name="ban"]').value = t.ban.join(', ');
    fillNames(t.fn);
  }

  const readTests = () => ({
    fn: $('[name="fn"]').value,
    imports: names($('[name="imports"]').value),
    ban: names($('[name="ban"]').value),
    tests: [...el.querySelectorAll('.code-test')].map((li, k) => ({
      name: li.querySelector('.c-name').value.trim() || `Test ${k + 1}`,
      sample: li.querySelector('.c-sample').checked,
      inputs: li.querySelector('.c-inputs').value.trim(),
    })),
  });
  const checks = () => (pythonTests() ? editors.checks.text() : writeChecks(readTests()));

  // The editors are made the first time the form shows them.
  function begin() {
    begun ||= (async () => {
      const own = p && p.code && p.code.sources;
      const [cm, sources] = await Promise.all([loadEditor(), own || (p && p.type === 'program' ? (load || loadPublished)(p) : { ...FIRST, checks: null })]);
      if (p && p.type === 'program') before = { ...sources, seconds: p.code.seconds || 10 };
      const make = (name, doc, label) => {
        const box = $(`[data-box="${name}"]`);
        box.innerHTML = '';
        editors[name] = cm.createEditor({ parent: box, doc, label, run: tryIt, check: tryIt, changed: edited });
      };
      $('.code-parts').hidden = false;
      $('.code-loading').hidden = true;
      make('starter', sources.starter, 'Starter code');
      make('solution', sources.solution, 'Solution');
      const t = sources.checks === null ? FIRST_TESTS : readChecks(sources.checks);
      make('checks', sources.checks ?? '', 'Tests');
      if (t) showTests(t);
      else { el.querySelector('[name="tests-as"][value="python"]').checked = true; showTests({ ...FIRST_TESTS, fn: '', tests: [] }); }
      switchTests(false);
    })().catch(e => {
      failed = `The code could not be loaded. ${e && e.message ? e.message : ''}`.trim();
      $('.code-loading').textContent = `${failed} Close this and open it again to try again.`;
      $('.code-loading').hidden = false;
      $('.code-parts').hidden = true;
    });
    return begun;
  }

  function switchTests(by) {
    const python = pythonTests();
    if (by && python) editors.checks.replace(writeChecks(readTests()));
    if (by && !python) {
      const t = readChecks(editors.checks.text());
      if (!t) {
        el.querySelector('[name="tests-as"][value="python"]').checked = true;
        say('These tests do more than call a function with inputs, so they can only be shown as Python.', 'bad');
        return;
      }
      showTests(t);
    }
    $('.tests-inputs').hidden = python;
    $('.tests-python').hidden = !python;
    if (python) editors.checks.measure();
  }

  // What the form holds, as { code, sources } or { error }.
  function read() {
    if (failed || !editors.checks) return { error: failed || 'The code is still loading.' };
    const sources = { starter: tidy(editors.starter.text()), solution: tidy(editors.solution.text()), checks: tidy(checks()) };
    if (!sources.solution.trim()) return { error: 'Write the solution.' };
    if (!sources.starter.trim()) return { error: 'Write the starter code.' };
    if (!pythonTests()) {
      const t = readTests();
      if (!t.fn) return { error: 'The solution needs a function for the tests to call. For a class, write the tests as Python.' };
      if (!t.tests.length) return { error: 'Add at least one test.' };
      if (!t.tests.some(x => x.sample)) return { error: 'Mark at least one test as a sample, so students see what is asked.' };
    }
    const seconds = Number($('[name="seconds"]').value);
    if (!(seconds >= 1 && seconds <= 300)) return { error: 'The seconds a program may take must be a number from 1 to 300.' };
    const imports = pythonTests() ? [] : readTests().imports;
    const code = { packages: [...new Set(['numpy', ...importedPackages([sources.solution, sources.starter, sources.checks, ...imports.map(m => `import ${m}`)].join('\n'))])] };
    for (const k of ['optional', 'files', 'hidden']) if (p && p.code && p.code[k]) code[k] = p.code[k];
    if (code.optional) code.packages = [...new Set([...p.code.packages, ...code.packages.filter(x => !code.optional.includes(x))])];
    if (seconds !== 10) code.seconds = seconds;
    return { code, sources };
  }
  const keyOf = r => JSON.stringify([r.sources, r.code]);

  // Whether the code differs from how it was: a problem whose words alone are changed isn't tried again.
  function touched() {
    if (!before) return !failed;
    if (!editors.checks) return false;
    return editors.starter.text() !== before.starter || editors.solution.text() !== before.solution || Number($('[name="seconds"]').value) !== before.seconds
      || (pythonTests() ? editors.checks.text() !== before.checks : checks().trimEnd() !== before.checks.trimEnd());
  }

  // Runs the tests on the solution, which must pass them all, and on the starter code, which must not.
  // Resolves with { code, sources } (with the samples), or { error }, or null when it was stopped.
  async function tryIt() {
    if (now) return null;
    const r = read();
    const wrong = (text, turn) => {
      say(text, 'bad');
      const { html } = turn ? resultHTML(turn) : { html: '' };
      results.innerHTML = html;
      results.hidden = !html;
      return { error: text };
    };
    if (r.error) return wrong(r.error);
    if (tried && tried.key === keyOf(r)) return { code: r.code, sources: { ...r.sources, samples: tried.samples } };
    const problem = { id: p && p.id ? p.id : 'new-problem', code: { ...r.code, sources: { ...r.sources, samples: '' } } };
    const busy = on => { $('[data-code="try"]').hidden = on; $('[data-code="stop"]').hidden = !on; };
    results.hidden = true;
    busy(true);
    const run = async (code, what) => {
      now = execute(problem, code, { all: true, state: text => say(`${what}: ${text}`) });
      const turn = await now.result;
      now = null;
      return turn;
    };
    const stopped = () => { busy(false); say('Stopped.'); return null; };
    const good = await run(r.sources.solution, 'Solution');
    if (!good) return stopped();
    if (good.failed) { busy(false); return wrong(good.failed); }
    if (!good.tests.length) { busy(false); return wrong('There are no tests yet.'); }
    if (!good.tests.some(t => t.sample)) { busy(false); return wrong('Mark at least one test as a sample, so students see what is asked.'); }
    if (!allPassed(good)) {
      busy(false);
      const passed = good.done.filter(t => t.ok).length;
      return wrong(good.ran && good.ran.ok && !good.slow && passed === good.tests.length ? 'The solution uses something that isn’t allowed.'
        : `The solution passes ${passed} of ${good.tests.length} tests. It must pass them all.`, good);
    }
    const start = await run(r.sources.starter, 'Starter code');
    if (!start) return stopped();
    busy(false);
    if (start.failed) return wrong(start.failed);
    if (allPassed(start)) return wrong('The starter code passes every test already, so there is nothing left to solve. Take more out of it, or add tests.');
    const samples = `${JSON.stringify({ given: good.given, samples: good.done.filter(t => t.sample).map(t => ({ name: t.name, call: t.call || '', expected: t.expected || '' })) }, null, 1)}\n`;
    tried = { key: keyOf(r), samples };
    const n = good.tests.length;
    say(`The solution passes ${n === 1 ? 'the test' : n === 2 ? 'both tests' : `all ${n} tests`}, and the starter code doesn’t. Ready to save.`, 'good');
    results.innerHTML = `<p class="io-label">What the samples show</p>${good.done.filter(t => t.sample).map(t => `<section class="sample-case"><h3>${esc(t.name)}</h3>
      ${t.call ? `<pre class="io">${esc(t.call)}</pre>` : ''}${t.expected ? `<p class="io-label">Expected</p><pre class="io">${esc(t.expected)}</pre>` : ''}</section>`).join('')}`;
    results.hidden = false;
    return { code: r.code, sources: { ...r.sources, samples } };
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('[data-code]');
    if (!b) return;
    const act = b.dataset.code;
    if (act === 'add-test') {
      $('.test-list').insertAdjacentHTML('beforeend', testRow());
      $('.test-list li:last-child .c-name').focus();
      changed();
    } else if (act === 'remove-test') { b.closest('li').remove(); changed(); }
    else if (act === 'try') tryIt();
    else if (act === 'stop' && now) now.stop();
  });
  el.addEventListener('input', changed);
  el.addEventListener('change', e => { if (e.target.name === 'tests-as') { switchTests(true); changed(); } });
  // Esc in an editor leaves the editor's own suggestions; it must not close the form with everything written in it
  el.addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.closest('.cm-editor')) e.preventDefault(); });

  return {
    show(on) { el.hidden = !on; if (on) begin(); },
    ready: () => begun,
    read, tryIt, touched,
    close() { if (now) now.stop(); },
  };
}

const tidy = text => `${text.replace(/\s+$/, '')}\n`;

async function loadPublished(p) {
  const [starter, solution, checks] = await Promise.all(['starter.py', 'solution.py', 'checks.py'].map(f => problemFile(p, f)));
  return { starter, solution, checks };
}
