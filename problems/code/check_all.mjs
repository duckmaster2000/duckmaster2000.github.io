// Tries every coding problem's reference solution on its own tests, in the same Python the site uses.
//
//   npm install pyodide@0.29.0 pyodide-torch@npm:pyodide@314.0.2          (anywhere: run this from that folder, or a folder inside it)
//   node .../problems/code/check_all.mjs [part of an id] [--mutants file.json] [--samples]
//
// The solution must pass every test, and the starter code must not.  --mutants: {"id": [["text", "changed"], ...]},
// ways to get a problem wrong; each changed solution must fail a test (a test that lets one through is too weak).
// --samples: writes each samples.json, which the page shows, from what the solution gives. Run it after every change to
// a solution, a sample or the data.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const grader = join(here, '../../problemset/coding');
const args = process.argv.slice(2);
const at = args.indexOf('--mutants');
const mutants = at >= 0 ? JSON.parse(readFileSync(args[at + 1], 'utf8')) : {};
const only = args[0] && !args[0].startsWith('--') ? args[0].split(',') : [''];
const ids = readdirSync(here, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(here, d.name, 'checks.py')))
  .map(d => d.name).filter(id => only.some(o => (o[0] === '=' ? id === o.slice(1) : id.includes(o)))).sort();

const meta = id => JSON.parse(readFileSync(join(here, `../${id}.json`), 'utf8'));
const packages = id => (existsSync(join(here, `../${id}.json`)) ? meta(id).code.packages : ['numpy']);
const needsTorch = id => packages(id).includes('torch');      // these run in another Python, as on the site (worker.js)

// Several at once, each in a process of its own; one that hangs (a loop that never ends) is stopped.
const jobs = Math.max(1, Math.min(6, availableParallelism() - 3, Math.ceil(ids.length / 2)));
const kinds = [ids.filter(needsTorch), ids.filter(id => !needsTorch(id))].filter(k => k.length);
if (!process.env.PART && (jobs > 1 || kinds.length > 1)) {
  const size = Math.max(1, Math.ceil(ids.length / jobs / 2));
  const left = kinds.flatMap(k => Array.from({ length: Math.ceil(k.length / size) }, (_, i) => k.slice(i * size, (i + 1) * size)));
  let bad = 0;
  const one = async () => {
    while (left.length) {
      const some = left.shift();
      await new Promise(done => {
        const child = spawn(process.execPath, [process.argv[1], some.map(id => `=${id}`).join(','), ...(at >= 0 ? args.slice(at, at + 2) : []), ...(args.includes('--samples') ? ['--samples'] : [])], { env: { ...process.env, PART: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
        child.stdout.on('data', d => process.stdout.write(d));
        const timer = setTimeout(() => { console.log(`FAIL stopped after 90 s: ${some.join(', ')}`); child.kill('SIGKILL'); }, 90000);
        child.on('exit', code => { clearTimeout(timer); if (code) bad++; done(); });
      });
    }
  };
  await Promise.all(Array.from({ length: jobs }, one));
  console.log(bad ? 'Some problems failed.' : `All ${ids.length} problems are fine.`);
  process.exit(bad ? 1 : 0);
}
const read = (id, f) => readFileSync(join(here, id, f), 'utf8');

const torch = ids.some(needsTorch);
const { loadPyodide } = createRequire(join(process.cwd(), 'x.js'))(torch ? 'pyodide-torch' : 'pyodide');
const py = await loadPyodide(existsSync('cache') && !torch ? { packageCacheDir: './cache' } : {});
await py.loadPackage([...new Set(ids.flatMap(packages)), ...(torch ? ['typing-extensions'] : [])].filter(p => p !== 'torch'), { messageCallback() {} });
if (torch) {
  const file = readFileSync(join(here, '../../js/vendor/torch/torch-2.13.0-pyodide-314.0.2.whl'));
  py.unpackArchive(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), 'wheel', { extractDir: py.runPython('import site; site.getsitepackages()[0]') });
}
py.FS.mkdirTree('/grader');
for (const f of readdirSync(grader).filter(f => f.endsWith('.py'))) py.FS.writeFile(`/grader/${f}`, readFileSync(join(grader, f), 'utf8'));
py.runPython('import sys, json; sys.path.insert(0, "/grader"); import grader');
const g = py.pyimport('grader');
const json = f => (...a) => JSON.parse(g.to_js(f(...a)));
const start = json(g.start), test = json(g.run_test);

let bad = 0;
const say = (ok, text) => { if (!ok) bad++; if (!ok || process.env.V) console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
function files(id) {
  g.fresh();
  for (const dir of ['files', 'hidden']) {
    const from = join(here, id, dir);
    if (!existsSync(from)) continue;
    const to = dir === 'files' ? '/work' : '/work/hidden';
    py.FS.mkdirTree(to);
    for (const f of readdirSync(from)) py.FS.writeFile(`${to}/${f}`, readFileSync(join(from, f)));
  }
}
function tryCode(source, n) {
  const began = start(source, false);
  if (!began.ok) return { passed: 0, first: began.error.text, results: [] };
  if (began.broken.length) return { passed: 0, first: began.broken[0].text, results: [] };
  const results = [...Array(n).keys()].map(i => test(i));
  const failed = results.find(r => !r.ok);
  return { passed: results.filter(r => r.ok).length, first: failed && `${failed.name}: ${failed.text}`, results };
}
for (const id of ids) {
  files(id);
  const { given, tests } = json(g.load)(read(id, 'checks.py'), read(id, 'solution.py'));
  const n = tests.length, samples = tests.filter(t => t.sample).length;
  say(samples >= 1, `${id}: has a sample`);
  const t0 = Date.now();
  const done = tryCode(read(id, 'solution.py'), n);
  say(done.passed === n, `${id}: the solution passes ${done.passed} of ${n} in ${Date.now() - t0} ms${done.first ? `\n       ${done.first}` : ''}`);
  if (process.env.V) for (const r of done.results.filter(r => r.ok && r.text)) console.log(`     ${id}: ${r.text}`);
  const slow = done.results.filter(r => r.seconds > 5);
  say(!slow.length, `${id}: no slow tests ${slow.map(r => `${r.name} ${r.seconds}s`)}`);
  // --samples: what the page shows before anything is run
  if (process.argv.includes('--samples') && done.passed === n) {
    writeFileSync(join(here, id, 'samples.json'), JSON.stringify({ given, samples: done.results.filter(r => r.sample).map(r => ({ name: r.name, call: r.call || '', expected: r.expected || '' })) }, null, 1) + '\n');
  }
  if (process.env.V === '2' && given) console.log(given);
  if (process.env.V === '2') for (const r of done.results.filter(r => r.sample)) console.log(`--- ${r.name}\n${r.call}\n=> ${r.expected}\n== ${r.got} ${r.text}`);
  const began = tryCode(read(id, 'starter.py'), n);
  say(began.passed < n, `${id}: the starter code doesn't pass (${began.passed})`);
  for (const [k, [from, to]] of (mutants[id] || []).entries()) {
    const src = read(id, 'solution.py');
    if (!src.includes(from)) { say(false, `${id}: mutant ${k + 1}: "${from}" is not in the solution`); continue; }
    const r = tryCode(src.replace(from, to), n);
    say(r.passed < n, `${id}: mutant ${k + 1} (${from} -> ${to}) is caught: ${r.first || 'NOTHING'}`);
  }
}
process.exit(bad ? 1 : 0);
