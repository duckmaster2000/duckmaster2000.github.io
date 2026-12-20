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
const { inspectLecture, unpackBundle, planUpload, slugify, LectureFileProblem, LECTURES_DIR } =
  await import(join(REPO, 'lectures', 'lecture-file.js'));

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

  await test('a damaged export is refused', async () => {
    const text = readFileSync(exportLecture(ENGINE, 'gradient_descent_intro'), 'utf8');
    const broken = text.replace(/^PAYLOAD = \(\n    '(.)/m, "PAYLOAD = (\n    'A$1");
    await assert.rejects(unpackBundle(inspectLecture('x.lecture.py', broken)), /damaged/);
  });

  console.log(`\n${passed} passed`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
