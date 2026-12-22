// The lecture list, and the player for one lecture (?lecture=<slug>, plus &embed=1 inside a lesson).
//
// A rendered lecture is one short clip per slide (rendered/<slug>/clips/<quality>/NNN.mp4) and a manifest.
// Only the clip on screen and the next one are loaded.  "pos" is the number of slides played: at rest the
// screen shows the last frame of clip pos-1 (or the first frame of clip 0).  Next plays clip pos; Back
// returns to the state before the current slide (a web page cannot play a clip backwards smoothly).

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SLUG_RE = /^[a-z][a-z0-9_]*$/;
const params = new URLSearchParams(location.search);
const slug = params.get('lecture');
const embed = params.get('embed') === '1';   // shown inside a lesson: only the player, no page around it

// A failed fetch throws an Error whose status is the HTTP status, or 0 when the server could not be reached.
async function getJSON(url) {
  let r;
  try {
    r = await fetch(url, { cache: 'no-cache' });
  } catch {
    throw Object.assign(new Error(`${url}: could not be reached`), { status: 0 });
  }
  if (!r.ok) throw Object.assign(new Error(`${url}: ${r.status}`), { status: r.status });
  return r.json();
}

// Why `what` did not load, in words: no connection, an HTTP error, or a file that is not JSON.
function loadProblem(e, what) {
  if (e.status === 0) return 'The website could not be reached. Check the internet connection, then reload the page.';
  if (e.status) return `${what} could not be loaded (error ${e.status}). Try again later.`;
  return `${what} is damaged and could not be read.`;
}

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* storage switched off */ }
  return null;
}

function notice(html) {
  $('notice').innerHTML = html;
  $('notice').hidden = false;
}

// rendered/index.json as a list of lectures: a damaged one (not a list, or entries without a proper folder name)
// is tidied, so it can't stop the page.
function lectureList(raw) {
  return (Array.isArray(raw) ? raw : []).filter(l => l && typeof l === 'object' && typeof l.slug === 'string' && SLUG_RE.test(l.slug));
}

function facts(l) {
  const parts = [typeof l.author === 'string' ? l.author : '', Number.isInteger(l.slides) ? `${l.slides} slide${l.slides === 1 ? '' : 's'}` : ''];
  if (Number.isFinite(l.minutes) && l.minutes > 0) parts.push(l.minutes < 1 ? 'under 1 min' : `${Math.round(l.minutes)} min`);
  return parts.filter(Boolean).map(esc).join(' · ');
}

async function catalogue() {
  let list = [];
  try {
    list = lectureList(await getJSON('rendered/index.json'));
  } catch (e) {
    if (e.status !== 404) {   // 404: nothing published yet
      notice(esc(loadProblem(e, 'The list of lectures')));
      return;
    }
  }
  $('catalogue').hidden = false;
  if (!list.length) {
    $('empty').hidden = false;
    return;
  }
  $('grid').innerHTML = list.map(l => `
    <a class="lecture-card" href="?lecture=${encodeURIComponent(l.slug)}">
      <div class="thumb"><img src="${esc(typeof l.thumb === 'string' ? l.thumb : '')}" alt="" loading="lazy"></div>
      <h2>${esc(typeof l.title === 'string' && l.title ? l.title : l.slug)}</h2>
      <div class="facts">${facts(l)}</div>
      ${typeof l.description === 'string' && l.description ? `<p class="about">${esc(l.description)}</p>` : ''}
    </a>`).join('');
}

// --------------------------------------------------------------------------------------------- player
let M;                      // the manifest
let n = 0;                  // number of slides
let variant;                // '720p' ...
let pos = 0;
let gen = 0;                // every navigation bumps this; work for an older one stops
let shown = $('v0');
let spare = $('v1');
let beats = new Map();
let pinned = new Map();     // section (beat index) -> number of practice problems pinned to it
let loadingTimer = 0;
let lastPointer = 'mouse';

const clipUrl = i => `rendered/${slug}/${M.variants[variant].dir}/${String(i).padStart(3, '0')}.mp4`;

function qualities() {
  return Object.keys(M.variants).sort((a, b) => M.variants[b].height - M.variants[a].height);
}

function pickQuality() {
  const all = qualities();
  const saved = store('lectures.quality');
  if (all.includes(saved)) return saved;
  return all.filter(q => M.variants[q].height >= 720).pop() || all[0];
}

function load(v, i) {
  const url = clipUrl(i);
  // A clip that failed (the connection dropped) is asked for again: its error never comes a second time.
  if (v.dataset.url !== url || v.error) {
    v.dataset.url = url;
    v.src = url;
  }
}

function whenData(v) {          // resolves true once a frame can be shown, false if the clip cannot load
  if (v.readyState >= 2) return Promise.resolve(true);
  return new Promise(resolve => {
    const done = ok => {
      v.removeEventListener('loadeddata', yes);
      v.removeEventListener('error', no);
      resolve(ok);
    };
    const yes = () => done(true);
    const no = () => done(false);
    v.addEventListener('loadeddata', yes);
    v.addEventListener('error', no);
  });
}

function seek(v, t) {
  if (Math.abs(v.currentTime - t) < 0.002 && !v.seeking) return Promise.resolve();
  return new Promise(resolve => {
    v.addEventListener('seeked', resolve, { once: true });
    v.currentTime = t;
  });
}

const endOf = v => Math.max(0, v.duration - 0.5 / M.variants[variant].fps);

// The last frame of the clip in v.  A server that cannot answer range requests (python -m http.server, for
// one) makes the seek land on 0; then the clip is run through quickly instead.
async function toEnd(v) {
  await seek(v, endOf(v));
  if (v.duration - v.currentTime < 0.1 || v.ended) return;
  v.playbackRate = 16;
  const ended = new Promise(resolve => v.addEventListener('ended', resolve, { once: true }));
  try { await v.play(); } catch { return; }
  await ended;
  v.playbackRate = 1;
}

function busy(on, g) {
  clearTimeout(loadingTimer);
  if (on) {
    loadingTimer = setTimeout(() => { if (g === gen) $('loading').hidden = false; }, 350);
  } else {
    $('loading').hidden = true;
    $('loading').textContent = 'Loading…';
  }
}

function failed() {
  clearTimeout(loadingTimer);
  $('loading').textContent = 'This slide could not be loaded. Check the connection and try again.';
  $('loading').hidden = false;
}

function swap() {
  [shown, spare] = [spare, shown];
  shown.classList.remove('spare');
  spare.classList.add('spare');
  spare.pause();
}

function preload() {
  if (pos >= n) return;
  if (shown.dataset.url !== clipUrl(pos)) load(spare, pos);
}

function update() {
  $('fill').style.width = `${(pos / n) * 100}%`;
  const slide = M.slides[Math.max(0, pos - 1)];
  const beat = beats.get(slide.beat);
  $('where').innerHTML = `${beat ? `<b>${esc(beat.title)}</b> · ` : ''}slide ${Math.max(pos, 1)} of ${n}`;
  $('prev').disabled = pos === 0;
  $('next').disabled = pos >= n;
  // At the end of a section that has practice problems, offer them.
  const count = beat ? pinned.get(beat.index) || 0 : 0;
  const ending = pos > 0 && (pos === n || M.slides[pos].beat !== slide.beat);
  $('practice-chip').hidden = !(count && ending);
  if (count && ending) {
    $('practice-chip').href = `../problemset/?lecture=${encodeURIComponent(slug)}#s${beat.index}`;
    $('practice-chip').textContent = `Practise this part: ${count} problem${count === 1 ? '' : 's'}`;
  }
  history.replaceState(null, '', `?lecture=${encodeURIComponent(slug)}${embed ? '&embed=1' : ''}${pos ? `&slide=${pos}` : ''}`);
}

// Show the state after `p` slides, without playing anything.
async function rest(p) {
  const g = ++gen;
  pos = Math.max(0, Math.min(p, n));
  update();
  const i = Math.max(0, pos - 1);
  shown.pause();
  spare.pause();
  const v = shown.dataset.url === clipUrl(i) ? shown : spare;
  load(v, i);
  busy(true, g);
  if (!await whenData(v)) { if (g === gen) failed(); return; }
  if (g !== gen) return;
  await (pos > 0 ? toEnd(v) : seek(v, 0));
  if (g !== gen) return;
  busy(false);
  if (v !== shown) swap();
  preload();
}

// Play slide `pos` (the next animation).
async function next() {
  if (pos >= n) return;
  const g = ++gen;
  const i = pos;
  pos = i + 1;
  update();
  const url = clipUrl(i);
  const v = spare.dataset.url === url ? spare : shown.dataset.url === url ? shown : spare;
  if (v !== shown) shown.pause();
  load(v, i);
  busy(true, g);
  if (!await whenData(v)) { if (g === gen) failed(); return; }
  if (g !== gen) return;
  v.playbackRate = 1;
  await seek(v, 0);
  if (g !== gen) return;
  try { await v.play(); } catch { /* the frame is still shown */ }
  if (g !== gen) { if (v === spare) v.pause(); return; }
  busy(false);
  if (v !== shown) swap();
  preload();
}

function back() {
  if (pos > 0) rest(pos - 1);
}

function jump(slide) {          // play the slide that opens a section
  pos = Math.max(0, Math.min(slide, n - 1));
  next();
}

function openSections() {
  const current = M.slides[Math.max(0, pos - 1)].beat;
  $('sections-list').innerHTML = M.beats.map((b, k) => `
    <li><button type="button" data-slide="${b.slide}"${b.index === current ? ' aria-current="true"' : ''}>
      <span class="n">${k + 1}</span><span>${esc(b.title)}</span></button></li>`).join('');
  $('sections').hidden = false;
  ($('sections-list').querySelector('[aria-current]') || $('sections-list').querySelector('button'))?.focus();
}

function closeSections() {
  $('sections').hidden = true;
}

function toggleFullscreen() {
  const el = $('player');
  if (document.fullscreenElement) document.exitFullscreen();
  else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
}

function wire() {
  $('next').addEventListener('click', () => next());
  $('prev').addEventListener('click', back);
  $('stage').addEventListener('pointerdown', e => { lastPointer = e.pointerType; });
  $('stage').addEventListener('click', e => {
    const r = $('stage').getBoundingClientRect();
    if (lastPointer === 'touch' && e.clientX < r.left + r.width / 3) back();
    else next();
  });
  $('progress').addEventListener('click', e => {
    const r = $('progress').getBoundingClientRect();
    rest(Math.round(((e.clientX - r.left) / r.width) * n));
  });
  $('sections-btn').addEventListener('click', openSections);
  $('sections-close').addEventListener('click', closeSections);
  $('sections').addEventListener('click', e => {
    const b = e.target.closest('button[data-slide]');
    if (b) { closeSections(); jump(Number(b.dataset.slide)); }
    else if (e.target === $('sections')) closeSections();
  });
  $('quality').addEventListener('change', () => {
    variant = $('quality').value;
    store('lectures.quality', variant);
    rest(pos);
    $('quality').blur();
  });
  $('full').addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    $('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
    $('player').classList.remove('idle');
  });
  let idle = 0;
  $('player').addEventListener('mousemove', () => {
    $('player').classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => { if (document.fullscreenElement) $('player').classList.add('idle'); }, 2500);
  });
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!$('sections').hidden) {
      if (e.key === 'Escape' || e.key === 'g' || e.key === 'G') { closeSections(); e.preventDefault(); }
      return;
    }
    const onControl = e.target.closest && e.target.closest('button, a, select, input');
    if (e.target.closest && e.target.closest('select, input')) return;
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(k) || ((k === ' ' || k === 'Enter') && !onControl)) next();
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) back();
    else if (k === 'Home') rest(0);
    else if (k === 'End') rest(n);
    else if (k === 'g' || k === 'G') openSections();
    else if (k === 'f' || k === 'F') toggleFullscreen();
    else return;
    e.preventDefault();
  });
}

// Inside a lesson the frame is a 16:9 picture plus the control bar: tell the frame how tall the bar is.
function fitFrame() {
  let frame = null;
  try { frame = window.frameElement; } catch { /* another site's page */ }
  if (!frame || !window.ResizeObserver) return;
  new ResizeObserver(() => {
    frame.style.setProperty('--lecture-bar', `${Math.ceil(document.querySelector('.controls').getBoundingClientRect().height)}px`);
  }).observe(document.querySelector('.controls'));
}

async function player() {
  if (!SLUG_RE.test(slug)) {
    notice('There is no such lecture. <a href="./">See all lectures</a>.');
    return;
  }
  let index = [];
  try {
    [M, index] = await Promise.all([getJSON(`rendered/${slug}/manifest.json`), getJSON('rendered/index.json').then(lectureList, () => [])]);
  } catch (e) {
    notice(`${e.status === 404 ? 'This lecture is not on the website yet.' : esc(loadProblem(e, 'This lecture'))} <a href="./">See all lectures</a>.`);
    return;
  }
  n = M.slides.length;
  beats = new Map(M.beats.map(b => [b.index, b]));
  variant = pickQuality();
  const entry = index.find(l => l.slug === slug) || {};
  document.title = `${M.title} · Lectures`;
  $('title').textContent = M.title;
  $('by').textContent = M.author || '';
  if (/^#?[0-9a-zA-Z]+$/.test(M.background || '')) $('player').style.setProperty('--stage-bg', M.background);
  const problems = (Array.isArray(entry.problems) ? entry.problems : []).filter(p => p && typeof p.id === 'string');
  for (const p of problems) if (Number.isInteger(p.section)) pinned.set(p.section, (pinned.get(p.section) || 0) + 1);
  if (problems.length) {
    $('practice').href = `../problemset/?lecture=${encodeURIComponent(slug)}`;
    $('practice').textContent = `${problems.length} practice problem${problems.length === 1 ? '' : 's'}`;
    $('practice').hidden = false;
  }
  if (embed) $('practice-chip').target = '_blank';   // inside a lesson: keep the lesson open
  if (typeof entry.source === 'string' && /^https?:\/\//.test(entry.source)) {   // a link to the code on GitHub
    $('code').href = entry.source;
    $('code').hidden = false;
  }
  for (const b of M.beats) {
    if (b.slide <= 0) continue;
    const tick = document.createElement('div');
    tick.className = 'tick';
    tick.style.left = `${(b.slide / n) * 100}%`;
    tick.title = b.title;
    $('progress').appendChild(tick);
  }
  const all = qualities();
  $('quality').innerHTML = all.map(q => `<option value="${esc(q)}"${q === variant ? ' selected' : ''}>${esc(q)}</option>`).join('');
  $('quality').hidden = all.length < 2;
  $('viewer').hidden = false;
  if (embed) fitFrame();
  wire();
  rest(Math.floor(Number(params.get('slide'))) || 0);   // a whole slide: "10.7" would name a clip that does not exist
}

if (slug) {
  document.body.classList.add('player-page');
  if (embed) {
    document.body.classList.add('embed');
    // Links in a message open in the whole window, not in the lesson's frame.
    const base = document.createElement('base');
    base.target = '_top';
    document.head.appendChild(base);
  }
  player();
} else {
  catalogue();
}
