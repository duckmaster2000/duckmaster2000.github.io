// Checks lectures/lecture-file.js against Manim Teaching's own importer (manim-teaching/app/lecture_io.py):
// the same file must give the same lecture folder.   node .github/lectures/test_lecture_file.mjs
// Needs python3.  MANIM_TEACHING=<folder> also tests an exported lecture that brings a support package.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
const ENGINE = join(REPO, 'manim-teaching');
const { inspectLecture, unpackBundle, planUpload, slugify, LectureFileProblem, LECTURES_DIR, exportLecture: exportInBrowser,
        exportable, pyRepr, readTemplate, fillTemplate, lectureClass, MAX_FILE_BYTES } = await import(join(REPO, 'lectures', 'lecture-file.js'));

const tmp = mkdtempSync(join(tmpdir(), 'lecture_file_test_'));
let passed = 0;

function py(code, ...args) {
  return execFileSync('python3', ['-c', code, ...args], { cwd: ENGINE, encoding: 'utf8' });
}

function walk(dir, root = dir, out = new Map()) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, root, out);
    else out.set(relative(root, p).split('\\').join('/'), readFileSync(p));
  }
  return out;
}

async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

// Python's import of `file` into a fresh lectures folder -> Map(path under lectures/<slug>/ -> bytes)
function pythonImport(file, slug) {
  const root = mkdtempSync(join(tmp, 'py_'));
  py(`import sys; from pathlib import Path; from app.lecture_io import import_lecture
print(import_lecture(Path(sys.argv[1]), Path(sys.argv[2]), slug=sys.argv[3]))`, root, file, slug);
  return walk(join(root, 'lectures'));
}

function exportLecture(root, slug) {
  const dest = join(tmp, `${slug}.lecture.py`);
  py(`import sys; from pathlib import Path; from app.lecture_io import export_lecture
export_lecture(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]))`, root, slug, dest);
  return dest;
}

async function compareBundle(root, slug) {
  const file = exportLecture(root, slug);
  const text = readFileSync(file, 'utf8');
  const info = inspectLecture(`${slug}.lecture.py`, text);
  assert.equal(info.kind, 'bundle');
  assert.equal(info.originalSlug, slug);
  const files = await unpackBundle(info);
  const theirs = pythonImport(file, 'renamed_copy');
  const form = { slug: 'renamed_copy', title: 'T', author: 'A', description: 'D', quality: 'h' };
  const plan = planUpload(info, files, form, new Set());
  const mine = new Map([...plan.changes].map(([p, c]) => [p.slice(LECTURES_DIR.length + 1), typeof c === 'string' ? Buffer.from(c) : Buffer.from(c)]));
  for (const [p, data] of theirs) {
    if (p.endsWith('/meta.json') || p === '__init__.py') continue;  // lectures/__init__.py is always in the repository
    assert.ok(mine.has(p), `missing ${p}`);
    assert.ok(Buffer.compare(mine.get(p), data) === 0, `different ${p}`);
  }
  const extra = [...mine.keys()].filter(p => !theirs.has(p));
  assert.deepEqual(extra, [], 'files Python would not write');
  const meta = JSON.parse(mine.get('renamed_copy/meta.json'));
  const pyMeta = JSON.parse(theirs.get('renamed_copy/meta.json'));
  for (const k of Object.keys(pyMeta)) if (!['title', 'author', 'description', 'website', 'web_quality'].includes(k)) assert.deepEqual(meta[k], pyMeta[k], k);
  assert.equal(meta.title, 'T');
  assert.equal(meta.web_quality, 'h');
  assert.equal(meta.website, true);
  return { info, files, plan };
}

try {
  await test('slug rules match Python', () => {
    for (const s of ['My Talk', 'my-talk.v2', '2nd talk', '__x__', 'Ünïcode name']) {
      const expected = py('import sys; from app.lecture_io import _slugify; print(_slugify(sys.argv[1]))', s).trim();
      assert.equal(slugify(s), expected.replace(/_+$/, ''), s);
    }
  });

  await test('the template is a single-file lecture', () => {
    const template = py(`from pathlib import Path; import ast
tree = ast.parse(Path('tools/scaffold.py').read_text())
t = next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign) and n.targets[0].id == 'TEMPLATE')
print(t.replace('__TITLE__', 'My Talk').replace('__RULE__', '=======').replace('__SLUG__', 'my_talk').replace('__CLASS__', 'MyTalkLecture').replace('__AUTHOR__', 'Me'), end='')`);
    const info = inspectLecture('my_talk.py', template);
    assert.equal(info.kind, 'single');
    assert.deepEqual(info.scenes, ['MyTalkLecture']);
    assert.equal(info.title, 'My Talk');
    assert.equal(info.text, template, 'a file that already sets sys.path is kept as it is');
  });

  await test('a bare lecture file gets the same sys.path lines as in Python', () => {
    const cases = {
      'with_doc.py': '"""Gradient tricks\n=====\n\nmore"""\nfrom __future__ import annotations\nfrom manim import *\nfrom utils.slides import BeatLecture\n\n\nclass GradLecture(BeatLecture):\n    def main(self):\n        pass\n',
      'no_doc.py': '# a comment\nfrom utils.slides import BeatLecture\nclass Plain(BeatLecture):\n    pass\n',
      'one_line_doc.py': "'''One line'''\nimport x\nclass Another(base.MyBaseLecture):\n    pass",
    };
    for (const [name, text] of Object.entries(cases)) {
      const f = join(tmp, name);
      writeFileSync(f, text);
      const theirs = JSON.parse(py(`import sys, json; from pathlib import Path; from app.lecture_io import inspect_file
i = inspect_file(Path(sys.argv[1])); print(json.dumps({k: i[k] for k in ('slug', 'title', 'scenes', 'text')}))`, f));
      const mine = inspectLecture(name, text);
      for (const k of ['slug', 'title', 'scenes', 'text']) assert.deepEqual(mine[k], theirs[k], `${name}: ${k}`);
    }
  });

  await test('files that are not lectures are refused', () => {
    assert.throws(() => inspectLecture('notes.txt', 'hello'), LectureFileProblem);
    assert.throws(() => inspectLecture('scene.py', 'from manim import *\nclass S(Scene):\n    pass\n'), /No lecture found/);
  });

  await test('an exported lecture unpacks to the same files as in Python', async () => {
    await compareBundle(ENGINE, 'linear_regression');
  });

  await test('upload plan: replacing a lecture and keeping shared packages', async () => {
    const { info, files } = await compareBundle(ENGINE, 'gradient_descent_intro');
    const existing = new Set([`${LECTURES_DIR}/gradient_descent_intro/old_helper.py`, `${LECTURES_DIR}/other/lecture.py`]);
    const plan = planUpload(info, files, { slug: 'gradient_descent_intro', title: 'x', author: '', description: '', quality: 'm' }, existing);
    assert.deepEqual(plan.replace, [`${LECTURES_DIR}/gradient_descent_intro`]);
    const fresh = planUpload(info, files, { slug: 'brand_new', title: 'x', author: '', description: '', quality: 'm' }, existing);
    assert.deepEqual(fresh.replace, []);
    // the practice problems attached on the website stay with a new version of the lecture
    const metaOf = (p, slug) => JSON.parse(p.changes.get(`${LECTURES_DIR}/${slug}/meta.json`));
    const own = metaOf(plan, 'gradient_descent_intro').problems;
    assert.equal(own.length, 3, 'the exported lecture brings its own list');
    const current = { title: 'Old', scene: 'Old', problems: [{ id: 'attached-on-the-website', section: 0 }] };
    const form = slug => ({ slug, title: 'x', author: '', description: '', quality: 'm' });
    const again = metaOf(planUpload(info, files, form('gradient_descent_intro'), existing, current), 'gradient_descent_intro');
    assert.deepEqual(again.problems, current.problems);
    assert.equal(again.title, 'x');
    assert.equal(again.scene, 'GradientDescentIntroLecture', 'only the problems are taken from the lecture it replaces');
    assert.deepEqual(metaOf(planUpload(info, files, form('gradient_descent_intro'), existing, { problems: [] }), 'gradient_descent_intro').problems, []);
    assert.deepEqual(metaOf(planUpload(info, files, form('gradient_descent_intro'), existing, { title: 'Old' }), 'gradient_descent_intro').problems, own);
    assert.deepEqual(metaOf(planUpload(info, files, form('brand_new'), existing, current), 'brand_new').problems, own, 'a new lecture keeps nothing');
    const single = inspectLecture('other.py', 'from utils.slides import BeatLecture\nclass Other(BeatLecture):\n    pass\n');
    assert.deepEqual(metaOf(planUpload(single, null, form('other'), existing, current), 'other').problems, current.problems);
    assert.equal(metaOf(planUpload(single, null, form('other'), existing), 'other').problems, undefined);
  });

  const teaching = process.env.MANIM_TEACHING;
  if (teaching && existsSync(join(teaching, 'lectures', 'zz_robot_demo'))) {
    await test('an exported lecture with a support package', async () => {
      const file = exportLecture(teaching, 'zz_robot_demo');
      const info = inspectLecture('zz_robot_demo.lecture.py', readFileSync(file, 'utf8'));
      const files = await unpackBundle(info);
      const pkg = [...files.keys()].filter(k => k.startsWith('_compression_is_intelligence/'));
      assert.ok(pkg.length > 5);
      const form = { slug: 'robot', title: 'R', author: '', description: '', quality: 'l' };
      const plan = planUpload(info, files, form, new Set());
      assert.ok(plan.changes.has(`${LECTURES_DIR}/_compression_is_intelligence/robot.py`));
      const already = new Set([`${LECTURES_DIR}/_compression_is_intelligence/robot.py`]);
      const plan2 = planUpload(info, files, form, already);
      assert.ok(!plan2.changes.has(`${LECTURES_DIR}/_compression_is_intelligence/robot.py`));
      assert.deepEqual(plan2.kept, [`${LECTURES_DIR}/_compression_is_intelligence/robot.py`]);
      const meta = JSON.parse(plan.changes.get(`${LECTURES_DIR}/robot/meta.json`));
      assert.deepEqual(meta.requires, ['_compression_is_intelligence']);
      assert.deepEqual(meta.scenes, ['RobotTest', 'PiCreatureSmiles']);
    });
  } else {
    console.log('skip an exported lecture with a support package (set MANIM_TEACHING)');
  }

  await test("a file over GitHub's 100 MB limit is refused before anything is uploaded", () => {
    const info = { kind: 'bundle', originalSlug: 'x', scenes: ['XLecture'] };
    const form = { slug: 'x', title: 'X', author: '', description: '', quality: 'm' };
    const files = size => new Map([['x/lecture.py', new TextEncoder().encode('class XLecture: pass\n')],
                                   ['x/assets/clip.mp4', new Uint8Array(size)]]);
    assert.ok(planUpload(info, files(MAX_FILE_BYTES), form, new Set()).changes.has(`${LECTURES_DIR}/x/assets/clip.mp4`), 'exactly 100 MB is fine');
    assert.throws(() => planUpload(info, files(MAX_FILE_BYTES + 1), form, new Set()),
      e => e instanceof LectureFileProblem && /^x\/assets\/clip\.mp4 is larger than 100 MB, GitHub's limit for one file\./.test(e.message));
  });

  await test('a damaged export is refused', async () => {
    const text = readFileSync(exportLecture(ENGINE, 'gradient_descent_intro'), 'utf8');
    const broken = text.replace(/^PAYLOAD = \(\n    '(.)/m, "PAYLOAD = (\n    'A$1");
    await assert.rejects(unpackBundle(inspectLecture('x.lecture.py', broken)), /damaged/);
  });

  // The teacher page's Export: the lecture's files, as the repository holds them -> one .py file
  async function browserExport(slug, meta, name) {
    const files = new Map();
    const dir = join(ENGINE, 'lectures', slug);
    for (const [rel, data] of walk(dir)) if (exportable(rel)) files.set(`${slug}/${rel}`, new Uint8Array(data));
    const text = await exportInBrowser(slug, meta || JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')), files, name);
    const file = join(tmp, name || `${slug}.lecture.py`);
    writeFileSync(file, text);
    return { file, text, files };
  }

  const strings = source => JSON.parse(execFileSync('python3', ['-c', `import sys, ast, json
tree = ast.parse(sys.stdin.read())
print(json.dumps([n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str)]))`],
    { input: source, encoding: 'utf8' }));

  await test('an export made in the browser is the one Python makes, apart from the compressed bytes', async () => {
    for (const slug of ['gradient_descent_intro', 'linear_regression']) {
      const { text } = await browserExport(slug);
      const theirs = readFileSync(exportLecture(ENGINE, slug), 'utf8');
      const strip = t => t.replace(/^PAYLOAD = \(\n[\s\S]*?\n\)$/m, 'PAYLOAD');
      assert.equal(strip(text), strip(theirs), slug);
    }
  });

  await test('Python imports an export made in the browser, and its own unpacker reads it', async () => {
    const { file, files } = await browserExport('gradient_descent_intro');
    const theirs = pythonImport(file, 'gradient_descent_intro');
    for (const [rel, data] of files) assert.ok(Buffer.compare(Buffer.from(data), theirs.get(rel)) === 0, rel);
    const unpacked = JSON.parse(py(`import runpy, sys, json
ns = runpy.run_path(sys.argv[1], run_name='exported')
print(json.dumps(sorted(ns['_unpack']())))`, file));
    assert.deepEqual(unpacked, [...files.keys()].sort());
    const again = await unpackBundle(inspectLecture('x.lecture.py', readFileSync(file, 'utf8')));
    assert.deepEqual([...again.keys()].sort(), [...files.keys()].sort());
  });

  await test('titles and descriptions with quotes, backslashes and accents survive an export', async () => {
    const meta = { title: `It's "x" \\ y """ ü — π C:\\Notes \\x \\u`, author: "O'Brien \\n",
                   description: 'Line one\nline "two" """ \\N ' + 'word '.repeat(40), scenes: ['A', "B'C"] };
    const { file, text } = await browserExport('gradient_descent_intro', meta, 'odd.lecture.py');
    strings(text);  // the file parses
    // ...without a SyntaxWarning about the backslashes in its docstring, which is the same text again
    const docstring = py(`import sys, ast, warnings
warnings.simplefilter('error')
from pathlib import Path
print(ast.get_docstring(ast.parse(Path(sys.argv[1]).read_text(encoding='utf-8')), clean=False), end='')`, file);
    assert.ok(docstring.startsWith(`Exported lecture: ${meta.title.replaceAll('"""', "'''")}\n`), docstring.slice(0, 80));
    assert.ok(docstring.includes(' \\N word'), 'the description keeps its backslash');
    const info = JSON.parse(py(`import sys, json; from pathlib import Path; from app.lecture_io import inspect_file
i = inspect_file(Path(sys.argv[1])); print(json.dumps({k: i[k] for k in ('title', 'author', 'scenes')}))`, file));
    assert.equal(info.title, meta.title);
    assert.equal(info.author, meta.author);
    assert.deepEqual(info.scenes, meta.scenes);
    const mine = inspectLecture('odd.lecture.py', text);
    assert.equal(mine.title, meta.title);
    assert.deepEqual(mine.scenes, meta.scenes);
    for (const t of ['', 'a', "'", '"', `'"`, '\\', '\t\x7f\u2028é', '😀']) {
      assert.equal(JSON.parse(py('import sys, ast, json; print(json.dumps(ast.literal_eval(sys.argv[1])))', pyRepr(t))), t, t);
      assert.equal(py('import sys; print(repr(sys.argv[1]), end="")', t), pyRepr(t), `repr of ${JSON.stringify(t)}`);
    }
  });

  await test("a new lecture from the template is the file Python's new_lecture() writes", () => {
    const template = readTemplate(readFileSync(join(ENGINE, 'tools', 'scaffold.py'), 'utf8'));
    assert.equal(template, py(`from pathlib import Path; import ast
tree = ast.parse(Path('tools/scaffold.py').read_text())
print(next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign) and n.targets[0].id == 'TEMPLATE'), end='')`));
    const made = fillTemplate(template, { title: 'Bias and Variance', slug: 'bias_variance', author: 'Ada' });
    const theirs = py(`import sys, tempfile, types; from pathlib import Path
d = Path(tempfile.mkdtemp())
paths = types.ModuleType('utils.paths'); paths.lecture_dir = lambda slug: d / slug   # the real one needs manim
sys.modules['utils'] = types.ModuleType('utils'); sys.modules['utils.paths'] = paths
import tools.scaffold as s
print((s.new_lecture('bias_variance', 'Bias and Variance', 'Ada') / 'lecture.py').read_text(), end='')`);
    assert.equal(made, theirs);
    assert.equal(lectureClass('bias_variance'), 'BiasVarianceLecture');
    const info = inspectLecture('bias_variance.py', made);
    assert.deepEqual(info.scenes, ['BiasVarianceLecture']);
    assert.equal(info.title, 'Bias and Variance');
    // quotes and backslashes in the title cannot break the Python
    const found = strings(fillTemplate(template, { title: 'The "best" C:\\N{x} fit', slug: 'odd', author: '' }));
    assert.ok(found.includes('The "best" C:\\N{x} fit'), 'the title is in the file exactly');
    assert.ok(found.includes('Your Name'), 'an empty author becomes Your Name, as in Python');
  });

  console.log(`\n${passed} passed`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
