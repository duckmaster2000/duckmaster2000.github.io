// The code editor of the coding problems: CodeMirror 6 (MIT licence, https://codemirror.net), set up for Python and
// bundled into one file, js/vendor/codemirror.min.js, which is what the site loads. After changing this file:
//
//   npm install @codemirror/state @codemirror/view @codemirror/commands @codemirror/language @codemirror/lang-python \
//     @codemirror/autocomplete @codemirror/search @lezer/highlight esbuild
//   npx esbuild problemset/coding/code-editor.js --bundle --minify --format=esm --legal-comments=eof \
//     --outfile=js/vendor/codemirror.min.js
//
// and put the licence back at the top of that file.
import { EditorState, StateEffect, StateField, Prec } from '@codemirror/state';
import {
  EditorView, Decoration, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars,
  drawSelection, dropCursor,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting, indentUnit, indentOnInput, bracketMatching } from '@codemirror/language';
import { python, pythonLanguage } from '@codemirror/lang-python';
import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags as t, classHighlighter, highlightCode } from '@lezer/highlight';

// The colours are the page's own (problemset.css), so the editor follows the light and the dark mode.
const colours = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--code-keyword)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--code-text)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--code-number)' },
  { tag: [t.comment, t.lineComment], color: 'var(--muted)' },
  { tag: [t.function(t.definition(t.variableName)), t.definition(t.className), t.className], color: 'var(--code-name)' },
]);

const look = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)', backgroundColor: 'var(--bg-sunken)', fontSize: 'var(--code-size)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55', overflow: 'auto' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--ink)' },
  '.cm-line': { padding: '0 14px 0 8px' },
  '.cm-gutters': { backgroundColor: 'var(--bg-sunken)', color: 'var(--faint)', border: '0' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 12px', minWidth: '34px' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--ink) 4%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ink-2)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ink)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 28%, transparent)' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'transparent', outline: '1px solid var(--line-strong)' },
  '.cm-badLine': { backgroundColor: 'color-mix(in srgb, var(--danger) 18%, transparent)' },
  '.cm-tooltip': { backgroundColor: 'var(--bg-raised)', border: '1px solid var(--line-strong)', borderRadius: '4px', color: 'var(--ink)' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--mono)', fontSize: '0.8rem' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent-soft)', color: 'var(--ink)' },
  '.cm-panels': { backgroundColor: 'var(--bg-raised)', color: 'var(--ink)', borderColor: 'var(--line)' },
  '.cm-textfield': { backgroundColor: 'var(--bg)', border: '1px solid var(--line-strong)', color: 'var(--ink)' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--bg)', border: '1px solid var(--line-strong)', color: 'var(--ink)' },
});

const setBad = StateEffect.define();
const bad = StateField.define({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setBad)) continue;
      const lines = [...new Set(e.value)].filter(n => n >= 1 && n <= tr.state.doc.lines).sort((a, b) => a - b);
      marks = Decoration.set(lines.map(n => Decoration.line({ class: 'cm-badLine' }).range(tr.state.doc.line(n).from)));
    }
    return marks;
  },
  provide: f => EditorView.decorations.from(f),
});

// run, check: what Ctrl/Cmd-Enter and Ctrl/Cmd-Shift-Enter do.  changed: called after every edit.
export function createEditor({ parent, doc, label, run, check, changed }) {
  const does = f => () => { f(); return true; };
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        Prec.highest(keymap.of([{ key: 'Mod-Enter', run: does(run), shift: does(check) }])),
        lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), highlightSpecialChars(), history(),
        drawSelection(), dropCursor(), indentUnit.of('    '), EditorState.tabSize.of(4), indentOnInput(), bracketMatching(),
        closeBrackets(), autocompletion({ icons: false }), highlightSelectionMatches(),
        syntaxHighlighting(colours), python(), look, bad,
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
        EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
        EditorView.updateListener.of(u => { if (u.docChanged) changed(); }),
      ],
    }),
  });
  return {
    text: () => view.state.doc.toString(),
    replace(text) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } }); },
    undo: () => undo(view),
    // The lines (from 1) an error or a rule is about; [] takes the marks away.
    mark(lines, show = false) {
      const effects = [setBad.of(lines)];
      const n = lines[0];
      if (show && n >= 1 && n <= view.state.doc.lines) effects.push(EditorView.scrollIntoView(view.state.doc.line(n).from, { y: 'nearest', yMargin: 40 }));
      view.dispatch({ effects });
    },
    focus: () => view.focus(),
    measure: () => view.requestMeasure(),
  };
}

// Python as HTML, with the class names of classHighlighter (tok-keyword, tok-string, …).
export function pythonHTML(code) {
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  let out = '';
  highlightCode(code, pythonLanguage.parser.parse(code), classHighlighter,
    (text, classes) => { out += classes ? `<span class="${classes}">${esc(text)}</span>` : esc(text); }, () => { out += '\n'; });
  return out;
}
