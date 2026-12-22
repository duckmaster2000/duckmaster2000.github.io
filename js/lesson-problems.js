// The practice problems under a Manim lecture on the Lessons tab (js/app.js makes the box and calls mount).
//
// A lecture's own problems come from the website (lectures/rendered/index.json, from its meta.json).  In Developer
// mode, "Add problems" adds more from the bank: to this lesson, saved with the lessons in this browser; or, for a
// teacher signed in on the Teacher page, to the lecture itself, for every student (a commit to meta.json).

import { LEVELS, loadBank, loadLectures, allTopics, progress, pageKey } from '../problemset/problems.js';
import { findTeacher, changeLecture } from '../problemset/teacher.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pageOf = p => `problemset/?p=${encodeURIComponent(pageKey(p))}`;

let data = null;   // Promise of {bank: Map id -> problem, lectures: [...]}
function load() {
  if (!data) {
    data = Promise.all([loadBank(), loadLectures()])
      .then(([b, lectures]) => ({ bank: new Map(b.problems.map(p => [p.id, p])), lectures }))
      .catch(err => { data = null; throw err; });
  }
  return data;
}

const manifests = new Map();
function manifest(slug) {
  if (!manifests.has(slug)) {
    const got = fetch(new URL(`../lectures/rendered/${encodeURIComponent(slug)}/manifest.json`, import.meta.url), { cache: 'no-cache' })
      .catch(() => { if (manifests.get(slug) === got) manifests.delete(slug); return null; })   // offline: ask again next time
      .then(r => (r && r.ok ? r.json() : null)).catch(() => null);
    manifests.set(slug, got);
  }
  return manifests.get(slug);
}

function where(man, section) {
  if (section === null || section === undefined) return 'with the whole lecture';
  const b = man && man.beats.find(x => x.index === section);
  return b ? `after “${b.title}”` : `after section ${section + 1}`;
}

function mark(id) {
  const s = progress.get(id);
  if (!s) return '';
  if (s.state === 'solved') return '<span class="lp-mark solved" title="Solved">✓</span>';
  if (s.state === 'shown') return '<span class="lp-mark" title="Answer seen">○</span>';
  return '<span class="lp-mark" title="Tried, not solved yet">–</span>';
}

// ------------------------------------------------------------------------------------------------ the list
async function mount(box, api) {
  box.innerHTML = '<p class="lp-quiet">Loading the practice problems…</p>';
  let d;
  try {
    d = await load();
  } catch (err) {
    // loadBank says what went wrong in a whole sentence: offline, an error from the website, or a damaged bank
    box.innerHTML = `<p class="lp-quiet">The practice problems couldn’t be loaded. ${esc(err.message)}</p>`;
    return;
  }
  const man = await manifest(api.item.lecture);
  const teacher = api.dev ? await findTeacher() : null;
  draw(box, api, d, man, teacher);
}

function rows(api, d, man) {
  const lec = d.lectures.find(l => l.slug === api.item.lecture);
  const own = (lec && lec.problems ? lec.problems : []).filter(x => d.bank.has(x.id))
    .map(x => ({ p: d.bank.get(x.id), note: where(man, x.section), fromLecture: true }));
  const seen = new Set(own.map(r => r.p.id));
  const added = (api.item.problems || []).filter(id => d.bank.has(id) && !seen.has(id))
    .map(id => ({ p: d.bank.get(id), note: 'added to this lesson', fromLecture: false }));
  return { lec, list: [...own, ...added], added: added.length };
}

function draw(box, api, d, man, teacher, message = null) {
  const { lec, list, added } = rows(api, d, man);
  const ids = list.map(r => r.p.id);
  const title = lec ? lec.title : api.item.title;
  const practise = !list.length ? ''
    : added ? `problemset/?set=${ids.map(encodeURIComponent).join(',')}&title=${encodeURIComponent(title)}`
      : `problemset/?lecture=${encodeURIComponent(api.item.lecture)}`;
  box.innerHTML = `<div class="lp-head">
      <h3>Practice problems</h3>
      ${list.length ? `<span class="lp-count">${plural(list.length, 'problem')}</span>` : ''}
      ${practise ? `<a class="lp-link" href="${esc(practise)}">Practise them on the Problemset tab</a>` : ''}
      ${api.dev ? '<button type="button" class="btn-quiet bordered lp-add" data-lp="add">Add problems</button>' : ''}
    </div>
    ${message ? `<p class="lp-message ${message.kind || ''}" role="status">${esc(message.text)}</p>` : ''}
    ${list.length ? `<table class="lp-table"><tbody>${list.map(r => `<tr data-id="${esc(r.p.id)}">
        <td class="lp-n"><a href="${esc(pageOf(r.p))}">${r.p.number || ''}</a></td>
        <td class="lp-t"><a href="${esc(pageOf(r.p))}">${esc(r.p.title)}</a><span>${esc(r.note)}</span></td>
        <td class="lp-lv">${esc(LEVELS[r.p.difficulty])}</td>
        <td class="lp-m">${mark(r.p.id)}</td>
        ${api.dev ? `<td class="lp-x">${!r.fromLecture || teacher ? `<button type="button" class="btn-quiet danger" data-lp="remove" data-id="${esc(r.p.id)}" data-lecture="${r.fromLecture ? '1' : ''}">Remove</button>` : ''}</td>` : ''}
      </tr>`).join('')}</tbody></table>`
    : `<p class="lp-quiet">No practice problems for this lecture yet.${api.dev ? ' Add some from the problem bank with “Add problems”.' : ''}</p>`}
    ${api.dev && list.length > added && !teacher ? '<p class="lp-quiet lp-note">The lecture’s own problems are changed by a teacher signed in on the <a href="lectures/teach.html">Teacher page</a>.</p>' : ''}`;

  box.onclick = async e => {
    const b = e.target.closest('[data-lp]');
    if (!b || b.disabled) return;
    if (b.dataset.lp === 'add') {
      pick(api, d, man, teacher, lec, msg => draw(box, api, d, man, teacher, msg));
      return;
    }
    const id = b.dataset.id;
    const p = d.bank.get(id);
    if (!b.dataset.lecture) {
      draw(box, api, d, man, teacher, api.setProblems(api.item.problems.filter(x => x !== id))
        ? { text: `Took ${p.number}, “${p.title}”, out of this lesson.` }
        : { text: 'This browser would not save the change.', kind: 'bad' });
      return;
    }
    if (b.dataset.sure !== '1') {
      b.dataset.sure = '1';
      b.textContent = 'Remove for everyone? Click again';
      return;
    }
    b.disabled = true;
    try {
      lec.problems = await changeLecture(teacher, lec.slug, l => l.filter(x => x.id !== id), `Practice problems for: ${lec.title}`);
    } catch (err) {
      draw(box, api, d, man, teacher, { text: err.message, kind: 'bad' });
      return;
    }
    draw(box, api, d, man, teacher, { text: `Took ${p.number}, “${p.title}”, out of the lecture. The website shows it in a minute or two.` });
  };
}

// --------------------------------------------------------------------------------------------- adding
function pick(api, d, man, teacher, lec, done) {
  let dlg = document.getElementById('lp-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'lp-dialog';
    dlg.className = 'sheet lp-sheet';
    dlg.setAttribute('aria-labelledby', 'lp-title');
    document.body.append(dlg);
  }
  const { list } = rows(api, d, man);
  const have = new Set(list.map(r => r.p.id));
  const pool = [...d.bank.values()].sort((a, b) => (a.number || 0) - (b.number || 0));
  const title = lec ? lec.title : api.item.title;
  const sections = ((man && man.beats) || []).map(b => `<option value="${b.index}">After “${esc(b.title)}”</option>`).join('');
  dlg.innerHTML = `<form novalidate>
      <h2 id="lp-title" class="sheet-title">Add practice problems</h2>
      <p class="field-hint lp-to">To “${esc(title)}”.</p>
      <div class="lp-find">
        <input type="search" name="q" placeholder="Search by name or number" aria-label="Search the problem bank" autocomplete="off">
        <select name="topic" aria-label="Topic"><option value="">Every topic</option>${allTopics(pool).map(t => `<option>${esc(t)}</option>`).join('')}</select>
      </div>
      <ul class="lp-pick"></ul>
      ${teacher && lec ? `<fieldset class="lp-where">
        <legend class="field-label">Add them to</legend>
        <label><input type="radio" name="to" value="lecture" checked><span>The lecture, for every student <em>a commit to ${esc(teacher.repo)}</em></span></label>
        <label><input type="radio" name="to" value="lesson"><span>This lesson only, in this browser</span></label>
        <label class="field lp-section"><span class="field-label">Where students meet them</span>
          <select name="section"><option value="">With the whole lecture</option>${sections}</select>
          <span class="field-hint">The player offers a section’s problems when the student reaches its end.</span></label>
      </fieldset>`
      : `<p class="field-hint">They are saved with this lesson in this browser, like the rest of the Lessons tab. To add problems to the lecture for every student, sign in on the <a href="lectures/teach.html">Teacher page</a> first.</p>`}
      <p class="form-error" role="alert" hidden></p>
      <div class="sheet-actions">
        <span class="spacer"></span>
        <button type="button" class="btn-quiet" data-close>Cancel</button>
        <button type="submit" class="btn" disabled>Add</button>
      </div>
    </form>`;
  const form = dlg.querySelector('form');
  const chosen = new Set();
  const submit = form.querySelector('button[type=submit]');
  const error = form.querySelector('.form-error');
  const fail = text => { error.textContent = text; error.hidden = !text; };
  const drawList = () => {
    const q = form.q.value.trim().toLowerCase();
    const t = form.topic.value;
    const found = pool.filter(p => (!t || p.topics.includes(t))
      && (!q || String(p.number) === q || `${p.title}\n${p.statement}\n${p.topics.join(' ')}`.toLowerCase().includes(q)));
    form.querySelector('.lp-pick').innerHTML = found.map(p => {
      const there = have.has(p.id);
      return `<li><label class="lp-option${there ? ' has' : ''}">
          <input type="checkbox" value="${esc(p.id)}"${there || chosen.has(p.id) ? ' checked' : ''}${there ? ' disabled' : ''}>
          <span class="lp-o-title"><span class="lp-o-n">${p.number || ''}</span>${esc(p.title)}</span>
          <span class="lp-o-meta">${there ? 'Already here' : `${esc(LEVELS[p.difficulty])} · ${esc(p.topics.join(', '))}`}</span>
        </label></li>`;
    }).join('') || '<li class="lp-quiet">Nothing in the bank matches.</li>';
  };
  const count = () => {
    submit.disabled = !chosen.size;
    submit.textContent = chosen.size ? `Add ${plural(chosen.size, 'problem')}` : 'Add';
  };
  drawList();
  form.q.addEventListener('input', drawList);
  form.topic.addEventListener('change', drawList);
  form.querySelector('.lp-pick').addEventListener('change', e => {
    if (e.target.checked) chosen.add(e.target.value); else chosen.delete(e.target.value);
    count();
  });
  const section = form.querySelector('.lp-section');
  if (section) form.addEventListener('change', e => { if (e.target.name === 'to') section.hidden = e.target.value !== 'lecture'; });
  form.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!chosen.size) return;
    const ids = pool.filter(p => chosen.has(p.id)).map(p => p.id);   // in number order
    fail('');
    if (form.to && form.to.value === 'lecture') {
      const at = form.section.value === '' ? null : Number(form.section.value);
      submit.disabled = true;
      submit.textContent = 'Saving…';
      try {
        lec.problems = await changeLecture(teacher, lec.slug, l => [...l.filter(x => !ids.includes(x.id)), ...ids.map(id => ({ id, section: at }))],
          `Practice problems for: ${lec.title}`);
      } catch (err) {
        fail(err.message);
        count();
        return;
      }
      // a problem now in the lecture need not stay in the lesson's own list
      if ((api.item.problems || []).some(id => ids.includes(id))) api.setProblems(api.item.problems.filter(id => !ids.includes(id)));
      dlg.close();
      done({ text: `Added ${plural(ids.length, 'problem')} to the lecture, ${where(man, at)}. The website shows ${ids.length === 1 ? 'it' : 'them'} in a minute or two.`, kind: 'good' });
      return;
    }
    const next = [...(api.item.problems || []), ...ids.filter(id => !(api.item.problems || []).includes(id))];
    // more than a lesson keeps would be cut short after saying they were all added
    if (next.length > (api.maxProblems || 100)) {
      const over = next.length - (api.maxProblems || 100);
      fail(`A lesson keeps up to ${api.maxProblems || 100} problems of its own; untick ${plural(over, 'problem')} or take some out of the lesson first.`);
      return;
    }
    if (!api.setProblems(next)) {
      fail('This browser would not save the change: its storage is full or switched off.');
      return;
    }
    dlg.close();
    done({ text: `Added ${plural(ids.length, 'problem')} to this lesson.`, kind: 'good' });
  });
  dlg.showModal();
  form.q.focus();
}

// ------------------------------------------------------------------------------------------------ start
window.LessonProblems = { mount };
for (const [box, api] of window.LessonProblemsQueue || []) if (box.isConnected) mount(box, api);
window.LessonProblemsQueue = [];
