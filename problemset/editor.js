// The form for writing or changing a problem, used on the Problemset tab. A coding problem's code is coding-form.js.

import { TYPES, SOURCES, LEVELS, ROUNDS, LINK_RE, roundOf, parseNumber, parseVector, problemError, markdown } from './problems.js';
import { codingFormHTML } from './coding-form.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KINDS = { number: 'Number', vector: 'List of numbers', choice: 'Multiple choice', text: 'Word or phrase' };
const fmt = v => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(10))));

function kindFields(part) {
  const tol = part.tolerance ?? 0.001;
  switch (part.kind) {
    case 'vector':
      return `<input class="p-values" type="text" placeholder="The numbers, e.g. 2, 4, 6" value="${esc((part.values || []).map(fmt).join(', '))}" aria-label="The numbers">
        <input class="p-tol" type="text" value="${esc(fmt(tol))}" aria-label="Allowed error" title="Allowed error, either way">`;
    case 'choice': {
      const options = part.options || [];
      return `<textarea class="p-options" rows="3" placeholder="One option per line" aria-label="Options">${esc(options.join('\n'))}</textarea>
        <select class="p-correct" aria-label="The right option">${options.map((o, k) =>
          `<option value="${k}"${k === part.correct ? ' selected' : ''}>Right: ${esc(o.slice(0, 40))}</option>`).join('') || '<option value="">Right: (add options)</option>'}</select>`;
    }
    case 'text':
      return `<input class="p-accept" type="text" placeholder="Accepted answers, separated by |" value="${esc((part.accept || []).join(' | '))}" aria-label="Accepted answers">`;
    default:
      return `<input class="p-value" type="text" placeholder="The answer, e.g. 2/3" value="${part.value === undefined ? '' : esc(fmt(part.value))}" aria-label="The answer">
        <input class="p-tol" type="text" value="${esc(fmt(tol))}" aria-label="Allowed error" title="Allowed error, either way">
        <label class="check" title="Accept 42%, 42 or 0.42"><input class="p-pct" type="checkbox"${part.percent ? ' checked' : ''}> Percent</label>`;
  }
}

function partRow(part = { kind: 'number' }) {
  return `<li class="part-edit" data-kind="${esc(part.kind)}">
    <div class="part-edit-top">
      <input class="p-label" type="text" placeholder="Label, e.g. (a) or Precision" value="${esc(part.label || '')}" aria-label="Label">
      <select class="p-kind" aria-label="Kind of answer">${Object.entries(KINDS).map(([k, v]) =>
        `<option value="${k}"${k === part.kind ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <button type="button" class="btn-quiet danger" data-edit="remove-part">Remove</button>
    </div>
    <div class="part-edit-fields">${kindFields(part)}</div>
  </li>`;
}

// p: the problem to change, null for a new one, or a draft of a new one (fresh).  bank: also ask for source and status
// (a teacher saving to the bank).
export function editorHTML(p, { topics = [], bank = false, canChooseBank = false, fresh = !p } = {}) {
  const v = p || { title: '', statement: '', topics: [], difficulty: 2, round: 1, type: 'number', answer: { parts: [] }, hints: [], explanation: '', source: 'hand-written', status: 'approved' };
  const parts = v.answer.parts || [];
  const coding = v.type === 'program';
  return `<form class="editor" novalidate>
    <label class="field"><span>Title</span><input name="title" type="text" value="${esc(v.title)}" maxlength="120" required></label>
    <label class="field not-coding"${coding ? ' hidden' : ''}><span>Link to the problem online <em>optional</em></span>
      <input name="link" type="url" inputmode="url" value="${esc(v.link || '')}" maxlength="500" placeholder="https://codeforces.com/problemset/problem/…" autocomplete="off" spellcheck="false">
      <small>For a problem on another site (Codeforces, Kaggle, a past exam): students open it there and mark it solved themselves. With a link, the problem text and the answers below are optional.</small></label>
    <div class="field">
      <span class="field-label">Problem <button type="button" class="btn-quiet small" data-edit="preview">Preview</button></span>
      <textarea name="statement" rows="7" aria-label="Problem">${esc(v.statement)}</textarea>
      <div class="md preview" hidden></div>
      <small>Markdown: a blank line starts a paragraph, **bold**, \`code\`, - lists, | tables |. Maths goes between \\( and \\), or \\[ and \\] for a line of its own.</small>
    </div>
    <div class="cols">
      <label class="field"><span>Topics</span><input name="topics" type="text" list="topic-list" value="${esc(v.topics.join(', '))}" placeholder="e.g. optimization, probability"><small>Separate them with commas.</small></label>
      <label class="field"><span>Type</span><select name="type">${Object.entries(TYPES).filter(([k]) => fresh || (k === 'program') === coding).map(([k, t]) =>
        `<option value="${k}"${k === v.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    </div>
    <datalist id="topic-list">${topics.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    <div class="field">
      <span class="field-label">Difficulty</span>
      <div class="segmented" role="radiogroup" aria-label="Difficulty">${Object.entries(LEVELS).map(([k, t]) =>
        `<label><input type="radio" name="difficulty" value="${k}"${Number(k) === v.difficulty ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>
    </div>
    <div class="field">
      <span class="field-label">Round</span>
      <div class="segmented" role="radiogroup" aria-label="Round">${Object.entries(ROUNDS).map(([k, t]) =>
        `<label><input type="radio" name="round" value="${k}"${Number(k) === roundOf(v) ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <small>The USAAIO round the problem prepares for.</small>
    </div>
    ${fresh || coding ? codingFormHTML(p) : ''}
    <fieldset class="field parts-edit not-coding"${coding ? ' hidden' : ''}>
      <legend class="field-label">Answers the site can check</legend>
      <ol class="part-list">${parts.map(partRow).join('')}</ol>
      <div class="row"><button type="button" class="btn-quiet bordered" data-edit="add-part">Add an answer</button>
      <small>None for a proof or an explanation: the student then compares with the model answer.</small></div>
    </fieldset>
    <label class="field not-coding"${coding ? ' hidden' : ''}><span>Model answer</span><textarea name="text" rows="3">${esc(v.answer.text || '')}</textarea><small>Shown with the solution. Needed when nothing above can be checked.</small></label>
    <label class="field"><span>Hints</span><textarea name="hints" rows="3">${esc((v.hints || []).join('\n'))}</textarea><small>One per line, the gentlest first.</small></label>
    <label class="field"><span>Explanation</span><textarea name="explanation" rows="4">${esc(v.explanation || '')}</textarea><small>How to get the answer, shown after the student checks or gives up.</small></label>
    ${canChooseBank ? `<div class="field">
      <span class="field-label">Save to</span>
      <div class="segmented" role="radiogroup" aria-label="Save to">
        <label><input type="radio" name="where" value="mine"${bank ? '' : ' checked'}><span>Only me, in this browser</span></label>
        <label><input type="radio" name="where" value="bank"${bank ? ' checked' : ''}><span>The bank, for everyone</span></label>
      </div></div>` : ''}
    <div class="cols bank-only"${bank ? '' : ' hidden'}>
      <label class="field"><span>Source</span><select name="source">${Object.entries(SOURCES).map(([k, t]) =>
        `<option value="${k}"${k === v.source ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="field"><span>Checked</span><select name="status">
        <option value="approved"${v.status === 'approved' ? ' selected' : ''}>Yes: the answer is right</option>
        <option value="unreviewed"${v.status !== 'approved' ? ' selected' : ''}>Not yet</option></select></label>
    </div>
    <p class="message bad editor-msg" hidden></p>
    <div class="dialog-actions">
      <button type="button" class="btn-quiet" data-edit="cancel">Cancel</button>
      <button type="submit" class="btn">Save</button>
    </div>
  </form>`;
}

// Live behaviour of the form: parts, kinds, choice options, preview, where to save.
export function wireEditor(form) {
  form.addEventListener('click', e => {
    const b = e.target.closest('[data-edit]');
    if (!b) return;
    const act = b.dataset.edit;
    if (act === 'add-part') {
      form.querySelector('.part-list').insertAdjacentHTML('beforeend', partRow({ kind: 'number', label: '' }));
      form.querySelector('.part-list li:last-child .p-label').focus();
    } else if (act === 'remove-part') {
      b.closest('li').remove();
    } else if (act === 'preview') {
      const box = form.querySelector('.preview');
      const ta = form.querySelector('[name="statement"]');
      const on = box.hidden;
      box.hidden = !on;
      ta.hidden = on;
      if (on) box.innerHTML = markdown(ta.value) || '<p class="faint">Nothing written yet.</p>';
      b.textContent = on ? 'Write' : 'Preview';
    }
  });
  form.addEventListener('change', e => {
    if (e.target.classList.contains('p-kind')) {
      const li = e.target.closest('li');
      li.dataset.kind = e.target.value;
      li.querySelector('.part-edit-fields').innerHTML = kindFields({ kind: e.target.value });
    } else if (e.target.name === 'where') {
      form.querySelector('.bank-only').hidden = e.target.value !== 'bank';
    } else if (e.target.name === 'type') {
      form.querySelectorAll('.not-coding').forEach(x => { x.hidden = e.target.value === 'program'; });
    }
  });
  // The right option is kept by its text, so deleting or adding a line above it doesn't quietly make another
  // option the right one; while its own line is being typed in, it keeps its place.
  const optionsOf = ta => ta.value.split('\n').map(s => s.trim()).filter(Boolean);
  const before = new WeakMap();
  form.addEventListener('focusin', e => {
    if (e.target.classList.contains('p-options')) before.set(e.target, optionsOf(e.target));
  });
  form.addEventListener('input', e => {
    if (!e.target.classList.contains('p-options')) return;
    const sel = e.target.closest('li').querySelector('.p-correct');
    const was = Number(sel.value) || 0;
    const options = optionsOf(e.target);
    const right = (before.get(e.target) || [])[was];
    const moved = right === undefined || options[was] === right ? -1 : options.indexOf(right);
    const now = moved >= 0 ? moved : was;
    before.set(e.target, options);
    sel.innerHTML = options.map((o, k) => `<option value="${k}"${k === now ? ' selected' : ''}>Right: ${esc(o.slice(0, 40))}</option>`).join('')
      || '<option value="">Right: (add options)</option>';
  });
}

export const slugOf = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

// The problem the form describes, as {problem, bank} or {error}.  base: the problem being changed (its origin and
// date are kept); id(bank, title, base): the problem's id, given where it is saved; code: a coding problem's code.
export function readEditor(form, base, id, code = null) {
  const val = n => (form.querySelector(`[name="${n}"]`) || {}).value ?? '';
  const where = form.querySelector('[name="where"]:checked');
  const bank = where ? where.value === 'bank' : !form.querySelector('.bank-only').hidden;
  const coding = val('type') === 'program';
  const parts = [];
  for (const [k, li] of coding ? [] : [...form.querySelectorAll('.parts-edit .part-list > li')].entries()) {
    const label = li.querySelector('.p-label').value.trim() || (k === 0 ? 'Answer' : `Answer ${k + 1}`);
    const kind = li.dataset.kind;
    const tolText = (li.querySelector('.p-tol') || {}).value;
    const tolerance = tolText === undefined || tolText.trim() === '' ? 0 : parseNumber(tolText);
    if (tolerance === null || tolerance < 0) return { error: `“${label}”: the allowed error must be a number, 0 or more.` };
    if (kind === 'number') {
      const value = parseNumber(li.querySelector('.p-value').value);
      if (value === null) return { error: `“${label}”: write the answer as a number, like 0.25 or 1/4.` };
      const part = { label, kind, value, tolerance };
      if (li.querySelector('.p-pct').checked) part.percent = true;
      parts.push(part);
    } else if (kind === 'vector') {
      const values = parseVector(li.querySelector('.p-values').value);
      if (!values || !values.length) return { error: `“${label}”: write the numbers separated by commas.` };
      parts.push({ label, kind, values, tolerance });
    } else if (kind === 'choice') {
      const options = li.querySelector('.p-options').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (options.length < 2) return { error: `“${label}”: give at least two options, one per line.` };
      parts.push({ label, kind, options, correct: Number(li.querySelector('.p-correct').value) || 0 });
    } else {
      const accept = li.querySelector('.p-accept').value.split('|').map(s => s.trim()).filter(Boolean);
      if (!accept.length) return { error: `“${label}”: write at least one accepted answer.` };
      parts.push({ label, kind, accept });
    }
  }
  const answer = coding ? {} : { parts };
  if (!coding && val('text').trim()) answer.text = val('text').trim();
  const link = coding ? (base && base.link) || '' : val('link').trim();
  if (link && !(link.length <= 500 && LINK_RE.test(link))) return { error: 'The link must be a web address starting with https://' };
  const p = {
    id: id(bank, val('title').trim(), base),
    title: val('title').trim(),
    statement: val('statement').trim(),
    topics: [...new Set(val('topics').split(',').map(s => s.trim()).filter(Boolean))],
    difficulty: Number((form.querySelector('[name="difficulty"]:checked') || {}).value),
    round: Number((form.querySelector('[name="round"]:checked') || {}).value) || 1,
    type: val('type'),
    ...(coding ? { code } : {}),
    answer,
    hints: val('hints').split('\n').map(s => s.trim()).filter(Boolean),
    explanation: val('explanation').trim(),
    source: bank ? val('source') : (base && base.source) || 'hand-written',
    origin: (base && base.origin) || '',
    status: bank ? val('status') : 'approved',
    added: (base && base.added) || new Date().toISOString().slice(0, 10),
  };
  if (!p.origin) delete p.origin;
  if (link) p.link = link;
  if (!p.title) return { error: 'Give the problem a title.' };
  if (!p.statement && !link) return { error: coding ? 'Write the problem.' : 'Write the problem, or give its link online.' };
  if (!p.topics.length) return { error: 'Give at least one topic, so the problem can be found and mixed into tests.' };
  const err = problemError(p, p.id);
  if (err) return { error: err.charAt(0).toUpperCase() + err.slice(1) + '.' };
  return { problem: p, bank };
}
