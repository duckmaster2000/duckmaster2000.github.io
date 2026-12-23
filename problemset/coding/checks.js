// The tests of a coding problem as the form shows them (coding-form.js), and as the file checks.py that runs them
// (grader.py).
//
//   { fn: 'dot', imports: ['numpy'], ban: ['np.dot', '@'], tests: [{ name, sample, inputs }] }
//
// Each test calls the function fn with its inputs, written as in a call ("[1, 2], k=3"), and compares what it returns
// with what the solution returns.  Tests written in Python that do anything else can't be shown this way: readChecks
// gives null for them, and the form shows the file itself.

const TOP = `# Made with the form on the Problemset page. Each test calls the function with these inputs and compares
# what it returns with what the solution returns.
`;
const list = names => `[${names.map(n => JSON.stringify(n)).join(', ')}]`;

export function writeChecks({ fn, imports, ban, tests }) {
  const rules = [imports.length && `imports=${list(imports)}`, ban.length && `ban=${list(ban)}`].filter(Boolean).join(', ');
  return `${TOP}rules(${rules})\n${tests.map(t => {
    const inputs = t.inputs.trim();
    // on lines of their own when a line of them could end in a comment, which would hide the closing bracket
    const given = !inputs ? '' : /[\n#]/.test(inputs) ? `,\n${inputs}\n    ` : `, ${inputs}`;
    return `\n\n@${t.sample ? 'sample' : 'check'}(${JSON.stringify(t.name)})\ndef _(s):\n    same(s, ${JSON.stringify(fn)}${given})\n`;
  }).join('')}`;
}

export function readChecks(text) {
  const src = String(text).replace(/\r\n?/g, '\n');
  if (!src.startsWith(`${TOP}rules(`)) return null;
  const [head, ...blocks] = src.slice(TOP.length).split(/\n\n\n(?=@(?:sample|check)\()/);
  const names = key => {
    const m = head.match(new RegExp(`\\b${key}=(\\[.*?\\])(?:, \\w+=|\\)\\n?$)`));
    return m ? JSON.parse(m[1]) : [];
  };
  try {
    const out = { fn: '', imports: names('imports'), ban: names('ban'), tests: [] };
    for (const b of blocks) {
      const m = b.match(/^@(sample|check)\((".*")\)\ndef _\(s\):\n {4}same\(s, ("(?:[^"\\]|\\.)*")(?:, (.*)|,\n([\s\S]*)\n {4})?\)\n?$/);
      if (!m) return null;
      out.fn = JSON.parse(m[3]);
      out.tests.push({ name: JSON.parse(m[2]), sample: m[1] === 'sample', inputs: m[4] ?? m[5] ?? '' });
    }
    // only what would be written the same way again: nothing changed by hand is lost
    return writeChecks(out).trimEnd() === src.trimEnd() ? out : null;
  } catch {
    return null;
  }
}

// The names of the functions and classes a file defines, in order (not those inside others).
export const definedNames = code => [...String(code).matchAll(/^(?:async[ \t]+)?(def|class)[ \t]+(\w+)/gm)].map(m => ({ name: m[2], kind: m[1] }));
