// Python for the coding problems, in a worker of its own so that the page stays usable while it runs, and a program
// that never ends can be stopped (ide.js ends the worker).  Python is Pyodide (MPL-2.0, https://pyodide.org), which
// comes from a public server the first time and from the browser's own store after that.
//
//   in:   {do: 'open', problem: {id, packages, files, hidden, free, sources}}      gets Python and the problem ready
//                                                    (free: no problem, only the packages; sources: {checks, solution}
//                                                     of a problem that isn't on the website, or is being written)
//         {do: 'run', code, main, all, from}         runs the file, then the samples, or all the tests (from: the first)
//   out:  {is: 'state', text}  {is: 'ready', tests, given}  {is: 'failed', text, tests}   (tests: they can't be read)
//         {is: 'began'}  {is: 'ran', result}  {is: 'testing', i}  {is: 'tested', i, result}  {is: 'done'}
/* global importScripts, loadPyodide */
// PyTorch needs the Python it was compiled for (js/vendor/torch/README.md); a worker has one or the other (ide.js).
const PLAIN = 'https://cdn.jsdelivr.net/pyodide/v0.29.0/full/';
const FOR_TORCH = 'https://cdn.jsdelivr.net/pyodide/v314.0.2/full/';
const TORCH = new URL('../../js/vendor/torch/torch-2.13.0-pyodide-314.0.2.whl', self.location.href).href;
const KEPT = 'prep-python-1';       // the browser's store for PyTorch, a large file that never changes under its name
let PYTHON = PLAIN;
const MODULES = ['grader.py', 'counting.py', 'tables.py', 'projects.py'];
const NAMES = { numpy: 'NumPy', pandas: 'pandas', 'scikit-learn': 'scikit-learn', scipy: 'SciPy', torch: 'PyTorch' };

const say = message => self.postMessage(message);
let py = null, grader = null, tests = [], data = [];

class Unreachable extends Error {}

// Python's own files.  A download that stands still is started again: when a whole class opens a problem at once, some
// of them never finish.  What has come so far is shown, as the first time takes a while on a slow connection.
const STILL = 10000, TURNS = 5;
const plainFetch = self.fetch.bind(self);
let doing = '', from = 0, bytesIn = 0;
const doingNow = text => { doing = text; from = Date.now(); bytesIn = 0; say({ is: 'state', text: `${text}…` }); };
let told = 0;
function came(n) {
  bytesIn += n;
  const now = Date.now();
  if (now - from < 1500 || now - told < 300) return;
  told = now;
  say({ is: 'state', text: `${doing}… ${(bytesIn / 1e6).toFixed(1)} MB` });
}
async function steadyFetch(url, init) {
  for (let turn = 1; ; turn++) {
    const stop = new AbortController();
    let timer = 0;
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STILL); };
    try {
      wait();
      const r = await plainFetch(url, { ...init, signal: stop.signal });
      if (!r.ok) return r;
      const parts = [], reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        came(value.length);
        wait();
      }
      return new Response(new Blob(parts), { headers: { 'Content-Type': r.headers.get('Content-Type') || '' } });
    } catch (err) {
      if (turn === TURNS || navigator.onLine === false) throw err;
      await new Promise(go => setTimeout(go, 500 * turn));
    } finally { clearTimeout(timer); }
  }
}
self.fetch = (url, init) => (String(url && url.url || url).startsWith(PYTHON) ? steadyFetch(url, init) : plainFetch(url, init));

async function get(url, how) {
  let r;
  try { r = await fetch(url, { cache: 'no-cache' }); } catch { throw new Unreachable('This problem’s files could not be loaded. Check the internet connection, then try again.'); }
  if (!r.ok) throw new Unreachable(`This problem’s files could not be loaded (error ${r.status}). Reload the page, then try again.`);
  return how === 'bytes' ? new Uint8Array(await r.arrayBuffer()) : r.text();
}

async function python(torch) {
  if (py) return;
  if (torch) PYTHON = FOR_TORCH;
  doingNow('Starting Python');
  const NO_PYTHON = 'Python could not be loaded. Check the internet connection, then try again.';
  try {
    // importScripts and import() can't be stopped, so these two are fetched first and then come from the browser's store
    await Promise.all((torch ? ['pyodide.mjs', 'pyodide.asm.mjs'] : ['pyodide.js', 'pyodide.asm.js']).map(f => fetch(PYTHON + f)));
    if (torch) py = await (await import(`${PYTHON}pyodide.mjs`)).loadPyodide({ indexURL: PYTHON });
    else {
      importScripts(`${PYTHON}pyodide.js`);
      py = await loadPyodide({ indexURL: PYTHON });
    }
  } catch { throw new Unreachable(NO_PYTHON); }
  const sources = await Promise.all(MODULES.map(f => get(f)));
  await add(['numpy']);
  py.FS.mkdirTree('/grader');
  MODULES.forEach((f, i) => py.FS.writeFile(`/grader/${f}`, sources[i]));
  py.runPython('import sys; sys.path.insert(0, "/grader"); import grader');
  grader = py.pyimport('grader');
}

let hasTorch = false;
async function addTorch() {
  if (hasTorch) return;
  doingNow('Loading PyTorch');
  try {
    await py.loadPackage('typing-extensions', { messageCallback() {}, errorCallback() {} });
    let kept = null, r = null;
    try { kept = await caches.open(KEPT); r = await kept.match(TORCH); } catch { /* no store: the browser's cache has it */ }
    if (!r) {
      r = await steadyFetch(TORCH);
      if (!r.ok) throw new Error(`error ${r.status}`);
      if (kept) try { await kept.put(TORCH, r.clone()); } catch { /* full: loaded again next time */ }
    }
    py.unpackArchive(await r.arrayBuffer(), 'wheel', { extractDir: py.runPython('import site; site.getsitepackages()[0]') });
  } catch { throw new Unreachable('PyTorch could not be loaded. Check the internet connection, then try again.'); }
  say({ is: 'state', text: 'Starting PyTorch…' });
  py.runPython('import torch');
  hasTorch = true;
}

const has = name => Object.keys(py.loadedPackages).some(p => p.toLowerCase() === name);      // "Jinja2"
async function add(packages) {
  if (packages.includes('torch')) {
    await add(packages.filter(p => p !== 'torch'));
    return addTorch();
  }
  for (const name of packages.filter(p => !has(p))) {
    doingNow(`Loading ${NAMES[name] || name}`);
    try { await py.loadPackage(name, { messageCallback() {}, errorCallback() {} }); } catch { /* seen below */ }
    if (!has(name)) throw new Unreachable(`${NAMES[name] || name} could not be loaded. Check the internet connection, then try again.`);
    if (NAMES[name]) py.runPython(`import ${{ 'scikit-learn': 'sklearn' }[name] || name}`);      // not in the time of the first run
  }
}

const result = proxy => JSON.parse(grader.to_js(proxy));

function putFiles() {
  grader.fresh();
  for (const { path, bytes } of data) {
    py.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    py.FS.writeFile(path, bytes);
  }
}

async function open(p) {
  const at = new URL(`../../problems/code/${p.id}/`, self.location.href);
  await python(p.packages.includes('torch'));
  await add(p.packages);
  if (p.free) {
    data = [];
    putFiles();
    tests = result(grader.load('', '')).tests;
    say({ is: 'ready', tests });
    return;
  }
  const file = (folder, name) => get(new URL(`${folder}/${encodeURIComponent(name)}`, at), 'bytes');
  const own = p.sources;
  const [checks, solution, ...bytes] = await Promise.all([
    own ? own.checks : get(new URL('checks.py', at)), own ? own.solution : get(new URL('solution.py', at)),
    ...p.files.map(f => file('files', f)), ...p.hidden.map(f => file('hidden', f)),
  ]);
  data = [...p.files.map(f => `/work/${f}`), ...p.hidden.map(f => `/work/hidden/${f}`)].map((path, i) => ({ path, bytes: bytes[i] }));
  putFiles();
  let loaded;
  try { loaded = result(grader.load(checks, solution)); } catch (err) {
    if (!own) throw err;
    say({ is: 'failed', tests: true, text: `The tests can’t be read. ${String(err && err.message || err).trim().split('\n').pop().slice(0, 300)}` });
    return;
  }
  tests = loaded.tests;
  say({ is: 'ready', tests, given: loaded.given });
}

function run({ code, main, all, from = 0 }) {
  putFiles();
  say({ is: 'began' });
  const ran = result(grader.start(code, main));
  say({ is: 'ran', result: ran });
  if (ran.ok) {
    tests.forEach((t, i) => {
      if (i < from || (!all && !t.sample)) return;
      say({ is: 'testing', i });
      say({ is: 'tested', i, result: result(grader.run_test(i)) });
    });
  }
  say({ is: 'done' });
}

let turn = Promise.resolve();
self.onmessage = e => {
  turn = turn.then(async () => {
    try {
      if (e.data.do === 'open') await open(e.data.problem);
      else run(e.data);
    } catch (err) {
      say({ is: 'failed', text: err instanceof Unreachable ? err.message : `Python stopped with an error. Try again. (${String(err && err.message || err).trim().split('\n').pop().slice(0, 200)})` });
    }
  });
};
