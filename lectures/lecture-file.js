// Reading a lecture file in the browser, the way Manim Teaching's app/lecture_io.py imports one:
//  * a plain .py file with a class based on BeatLecture becomes lectures/<slug>/lecture.py + meta.json
//  * an exported lecture (one .py file holding a whole lecture folder, compressed) is unpacked
// Nothing in the file is run here; it is only read.

export const LECTURES_DIR = 'manim-teaching/lectures';
export const SLUG_RE = /^[a-z][a-z0-9_]*$/;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;   // GitHub's limit for one file
const EXPORT_MARK = 'LECTURE_EXPORT_VERSION';

export class LectureFileProblem extends Error {}

export function slugify(text) {
  let s = String(text).replace(/[^0-9a-zA-Z]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
  if (!s || /^[0-9]/.test(s)) s = 'lecture_' + s;
  return s.replace(/_+$/, '');
}

function stem(filename) {
  for (const suffix of ['.lecture.py', '.py']) {
    if (filename.toLowerCase().endsWith(suffix)) return filename.slice(0, -suffix.length);
  }
  return filename;
}

// A Python string literal (as repr() writes them) -> its text.
function pyString(literal) {
  const quote = literal[0];
  let out = '';
  for (let i = 1; i < literal.length - 1; i++) {
    const c = literal[i];
    if (c !== '\\') { out += c; continue; }
    const d = literal[++i];
    const simple = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', 0: '\0' };
    if (d in simple) out += simple[d];
    else if (d === 'x') { out += String.fromCharCode(parseInt(literal.substr(i + 1, 2), 16)); i += 2; }
    else if (d === 'u') { out += String.fromCharCode(parseInt(literal.substr(i + 1, 4), 16)); i += 4; }
    else if (d === 'U') { out += String.fromCodePoint(parseInt(literal.substr(i + 1, 8), 16)); i += 8; }
    else out += '\\' + d;
  }
  if (quote !== literal[literal.length - 1]) throw new LectureFileProblem('The exported lecture is damaged.');
  return out;
}

const STRING_RE = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g;

function constant(text, name) {
  const m = new RegExp(`^${name}\\s*=\\s*('(?:[^'\\\\\\n]|\\\\.)*'|"(?:[^"\\\\\\n]|\\\\.)*")\\s*$`, 'm').exec(text);
  return m ? pyString(m[1]) : null;
}

function inspectBundle(filename, text) {
  const slug = constant(text, 'SLUG');
  const start = /^PAYLOAD\s*=\s*\(\s*$/m.exec(text);
  if (slug === null || !start) throw new LectureFileProblem('This exported lecture is incomplete (no SLUG or PAYLOAD).');
  const rest = text.slice(start.index + start[0].length);
  const end = /^\)\s*$/m.exec(rest);
  if (!end) throw new LectureFileProblem('This exported lecture is incomplete (its PAYLOAD does not end).');
  const payload = (rest.slice(0, end.index).match(STRING_RE) || []).map(pyString).join('');
  const scenesLine = /^SCENES\s*=\s*\[(.*)\]\s*$/m.exec(text);
  const scenes = scenesLine ? (scenesLine[1].match(STRING_RE) || []).map(pyString) : [];
  return {
    kind: 'bundle',
    slug: slugify(slug),
    originalSlug: slug,
    title: constant(text, 'TITLE') || slug,
    author: constant(text, 'AUTHOR') || '',
    scenes,
    payload,
  };
}

// Where the module docstring ends (line index after it), or 0 when there is none.
function docstringEnd(lines) {
  let i = 0;
  while (i < lines.length && (/^\s*$/.test(lines[i]) || /^\s*#/.test(lines[i]))) i++;
  if (i >= lines.length) return { end: 0, first: '' };
  const m = /^\s*([rRuU]?)("""|''')([\s\S]*)$/.exec(lines[i]);
  if (!m) return { end: 0, first: '' };
  const q = m[2];
  const body = [];
  let line = m[3];
  for (let k = i; k < lines.length; k++) {
    const at = line.indexOf(q);
    if (at >= 0) {
      body.push(line.slice(0, at));
      return { end: k + 1, first: body.map(s => s.trim()).find(Boolean) || '' };
    }
    body.push(line);
    line = lines[k + 1] ?? '';
  }
  return { end: 0, first: '' };
}

const LECTURE_BASE = b => {
  const name = b.trim().split('.').pop();
  return name === 'BeatLecture' || name === 'InteractiveScene' || name.endsWith('Lecture');
};

function inspectSingle(filename, text) {
  const classes = [];
  for (const m of text.matchAll(/^class\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:/gm)) {
    if (m[2].split(',').some(LECTURE_BASE)) classes.push(m[1]);
  }
  if (!classes.length) {
    throw new LectureFileProblem(
      'No lecture found in this file. A lecture is a class based on BeatLecture: start from the template, ' +
      'or export the lecture from the desktop app.');
  }
  const lines = text.split(/(?<=\n)/);
  const doc = docstringEnd(lines);
  const name = stem(filename);
  const title = doc.first.replace(/^[\s=\-#]+|[\s=\-#]+$/g, '') || name.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  let body = text;
  if (!text.includes('sys.path')) {
    // lets the lecture find the shared utils/ package when it runs from lectures/<slug>/
    const boot = 'import sys\nfrom pathlib import Path\nROOT = Path(__file__).resolve().parents[2]\n' +
                 'if str(ROOT) not in sys.path:\n    sys.path.insert(0, str(ROOT))\n';
    let at = doc.end;
    lines.forEach((l, k) => { if (/^from\s+__future__\s+import\b/.test(l)) at = Math.max(at, k + 1); });
    if (at > 0 && !lines[at - 1].endsWith('\n')) lines[at - 1] += '\n';
    body = lines.slice(0, at).join('') + boot + lines.slice(at).join('');
  }
  return { kind: 'single', slug: slugify(name), title, author: '', scenes: classes.slice(0, 1), text: body };
}

// What is in this file?  -> {kind: 'single' | 'bundle', slug, title, author, scenes, ...}
export function inspectLecture(filename, text) {
  if (!filename.toLowerCase().endsWith('.py')) throw new LectureFileProblem('Choose a Python (.py) file.');
  if (new RegExp(`^${EXPORT_MARK}\\s*=`, 'm').test(text)) return inspectBundle(filename, text);
  return inspectSingle(filename, text);
}

function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function toBase64(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// The files of an exported lecture: Map("<slug>/lecture.py" -> bytes, ...), keyed relative to lectures/.
export async function unpackBundle(info) {
  const damaged = () => new LectureFileProblem('This exported lecture is damaged: its contents cannot be unpacked.');
  let json;
  try {
    const stream = new Blob([fromBase64(info.payload)]).stream().pipeThrough(new DecompressionStream('deflate'));
    json = JSON.parse(await new Response(stream).text());
  } catch {
    throw damaged();
  }
  if (!json || typeof json !== 'object' || (json.files !== undefined && (!json.files || typeof json.files !== 'object'))) throw damaged();
  const files = new Map();
  for (const [rel, b64] of Object.entries(json.files || {})) {
    const parts = rel.split('/');
    if (rel.startsWith('/') || parts.includes('..') || parts.includes('') || rel.includes('\\')) {
      throw new LectureFileProblem('This exported lecture contains unsafe file names.');
    }
    if (typeof b64 !== 'string') throw damaged();
    try { files.set(rel, fromBase64(b64)); } catch { throw damaged(); }   // atob's own words are no help
  }
  if (!files.size) throw new LectureFileProblem('This exported lecture is empty.');
  return files;
}

// A lecture's meta.json from an exported lecture, as an object: {} when it can't be read or isn't one.
export function readMeta(bytes) {
  try {
    const meta = JSON.parse(new TextDecoder().decode(bytes));
    return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : {};
  } catch {
    return {};
  }
}

// The commit that adds the lecture: {changes: Map(path -> text | bytes), replace: [folders], kept: [paths]}.
//   info     what inspectLecture() returned
//   files    for a bundle, what unpackBundle() returned
//   form     {slug, title, author, description, quality}
//   existing Set of every file path in the repository
//   current  the meta.json of the lecture this upload replaces, as it is on GitHub now ({} for a new lecture)
export function planUpload(info, files, form, existing, current = {}) {
  const dir = `${LECTURES_DIR}/${form.slug}`;
  const changes = new Map();
  const kept = [];
  let meta = {};
  if (info.kind === 'single') {
    changes.set(`${dir}/lecture.py`, info.text);
    meta = { scene: info.scenes[0] };
  } else {
    const own = info.originalSlug + '/';
    for (const [rel, data] of files) {
      if (rel.startsWith(own)) {
        const sub = rel.slice(own.length);
        if (sub === 'meta.json') {
          meta = readMeta(data);
          continue;
        }
        if (/(^|\/)__pycache__\//.test(sub) || /\.py[co]$/.test(sub)) continue;
        changes.set(`${dir}/${sub}`, data);
      } else {
        const path = `${LECTURES_DIR}/${rel}`;      // a support package shared between lectures
        if (existing.has(path)) kept.push(path);
        else changes.set(path, data);
      }
    }
    if (!changes.has(`${dir}/lecture.py`)) throw new LectureFileProblem('This exported lecture has no lecture.py.');
    if (!meta.scene && !meta.scenes) meta.scene = info.scenes[0];
  }
  if (!changes.has(`${dir}/__init__.py`)) changes.set(`${dir}/__init__.py`, '');
  const replace = [...existing].some(p => p.startsWith(dir + '/')) ? [dir] : [];
  // The practice problems are attached on the website (Teacher page, Problemset, Lessons), not in the file:
  // a new version of the lecture keeps the ones it has now.
  if (replace.length && current && Array.isArray(current.problems)) meta.problems = current.problems;
  Object.assign(meta, {
    title: form.title,
    author: form.author,
    description: form.description,
    website: true,
    web_quality: form.quality,
  });
  changes.set(`${dir}/meta.json`, JSON.stringify(meta, null, 2) + '\n');
  // GitHub refuses a file over 100 MiB: say so before anything is uploaded, not after half the files are
  const big = [...changes].filter(([, c]) => c !== null && (typeof c === 'string' ? new TextEncoder().encode(c).length : c.length) > MAX_FILE_BYTES)
    .map(([path]) => path.slice(LECTURES_DIR.length + 1));
  if (big.length) {
    throw new LectureFileProblem(`${big.join(', ')} ${big.length === 1 ? 'is' : 'are'} larger than 100 MB, GitHub's limit for one file. ` +
      'Make it smaller (a shorter clip or a smaller picture, for example) and export the lecture again.');
  }
  return { changes, replace, kept };
}

// ---------------------------------------------------------------------------------------------- export
// The same file Manim Teaching's app/lecture_io.py export_lecture() writes: the lecture folder (and the support
// packages its meta.json "requires"), compressed into one .py file that the desktop app and this page import.

// A Python string literal for `text`, as repr() would write it.
export function pyRepr(text) {
  const s = String(text);
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = quote;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '\\') out += '\\\\';
    else if (ch === quote) out += '\\' + quote;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c < 0x20 || (c >= 0x7f && c <= 0xa0) || c === 0xad) out += '\\x' + c.toString(16).padStart(2, '0');
    else if (c === 0x2028 || c === 0x2029 || c === 0xfeff) out += '\\u' + c.toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + quote;
}

// textwrap.fill(text, width), near enough: words packed greedily into lines of at most `width` characters.
function fill(text, width) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

const SKIP_PART = new Set(['__pycache__', '.git', '.ipynb_checkpoints']);

// Should a file at `rel` (inside a lecture folder) go into an export?
export function exportable(rel) {
  return !rel.split('/').some(part => SKIP_PART.has(part)) && !/\.py[co]$/.test(rel);
}

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

//   slug   the lecture's folder name
//   meta   its meta.json
//   files  Map(path relative to lectures/ -> Uint8Array): "<slug>/lecture.py", ..., and any required packages
//   name   the file name it will be saved as
export async function exportLecture(slug, meta, files, name = `${slug}.lecture.py`) {
  const listed = {};
  let nbytes = 0;
  for (const [rel, data] of files) {
    listed[rel] = toBase64(data);
    nbytes += data.length;
  }
  const b64 = toBase64(await deflate(new TextEncoder().encode(JSON.stringify({ files: listed }))));
  const payload = [];
  for (let i = 0; i < b64.length; i += 100) payload.push(`    ${pyRepr(b64.slice(i, i + 100))}`);
  // A backslash is doubled in the docstring: a title like "C:\Notes" or "\x" would otherwise make the file
  // invalid Python.  (TITLE and the rest below are proper literals already.)
  const doc = text => String(text).replaceAll('\\', '\\\\').replaceAll('"""', "'''");
  const title = doc(meta.title ?? slug);
  const scenes = Array.isArray(meta.scenes) && meta.scenes.length ? meta.scenes : [meta.scene ?? ''];
  return `#!/usr/bin/env python
"""Exported lecture: ${title}

${doc(fill(meta.description ?? '', 100))}

Contains the lecture folder  lectures/${slug}/  and the support packages it uses
(${files.size} files, ${nbytes.toLocaleString('en-US')} bytes unpacked).
It needs the lecture-player repository's utils/ package to render.

Use it
    * in the Lecture Player: Import lecture...  (this file is only parsed, never run)
    * or:  python ${name} --install [REPO_FOLDER]
"""
${EXPORT_MARK} = 1
SLUG = ${pyRepr(slug)}
TITLE = ${pyRepr(String(meta.title ?? slug))}
AUTHOR = ${pyRepr(String(meta.author ?? ''))}
SCENES = [${scenes.map(s => pyRepr(String(s))).join(', ')}]
PAYLOAD = (
${payload.join('\n')}
)


def _unpack():
    import base64, json, zlib
    return json.loads(zlib.decompress(base64.b64decode(PAYLOAD)))["files"]


def install(repo=None, overwrite=False):
    from pathlib import Path
    repo = Path(repo or Path.cwd()).resolve()
    dest = repo / "lectures" / SLUG
    if dest.exists() and not overwrite:
        raise SystemExit(f"{dest} already exists (use --overwrite)")
    import base64
    for rel, data in _unpack().items():
        p = repo / "lectures" / rel
        if p.exists() and not rel.startswith(SLUG + "/") and not overwrite:
            continue  # shared support package already installed
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(base64.b64decode(data))
    (repo / "lectures" / "__init__.py").touch()
    print("installed", dest)


if __name__ == "__main__":
    import sys
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--install" in sys.argv:
        install(args[0] if args else None, overwrite="--overwrite" in sys.argv)
    else:
        print(__doc__)
`;
}

// ------------------------------------------------------------------------------------- a new lecture
// The template is Manim Teaching's own: the TEMPLATE string in manim-teaching/tools/scaffold.py, filled in the
// way its new_lecture() does.

export function readTemplate(scaffold) {
  // Python reads a source file's line ends as \n, inside strings too (scaffold.py is kept with \r\n)
  const m = /^TEMPLATE\s*=\s*'''([\s\S]*?)'''\s*$/m.exec(String(scaffold).replace(/\r\n?/g, '\n'));
  if (!m) throw new LectureFileProblem('The template could not be found in manim-teaching/tools/scaffold.py.');
  const body = m[1];
  if (!body.includes('__CLASS__')) throw new LectureFileProblem('The template in manim-teaching/tools/scaffold.py has no __CLASS__.');
  // a ''' string: undo the escapes Python would undo (the template normally has none)
  // (pyString reads everything between its first and last character, so the quotes need no escaping)
  return body.includes('\\') ? pyString(`'${body.replace(/\\\n/g, '')}'`) : body;
}

export const lectureClass = slug => slug.split('_').map(p => p.charAt(0).toUpperCase() + p.slice(1)).join('') + 'Lecture';

// -> the text of lecture.py.  Inside Python strings the title and author are written as literals, so quotes in
// them cannot break the file.
export function fillTemplate(template, { title, slug, author }) {
  const name = author || 'Your Name';
  const literal = s => JSON.stringify(s).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const plain = s => s.replaceAll('\\', '/').replaceAll('"""', "'''");
  return template
    .replaceAll('"__TITLE__"', literal(title)).replaceAll('"__AUTHOR__"', literal(name))
    .replaceAll('__TITLE__', plain(title)).replaceAll('__RULE__', '='.repeat([...title].length))
    .replaceAll('__SLUG__', slug).replaceAll('__CLASS__', lectureClass(slug)).replaceAll('__AUTHOR__', plain(name));
}
