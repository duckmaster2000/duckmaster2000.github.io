/*
  Model builder: drag blocks into a workspace, connect them, edit them, see
  every shape, get PyTorch code and train on a dataset in the browser.

  Saved in this browser (localStorage): the model, the view and the settings.
  Uploaded datasets stay in memory only and are never sent anywhere.
*/
import { BLOCKS, BLOCK, CATEGORIES, CATEGORY, defaultParams, cleanParams, fmtShape, customGraph, CUSTOM_SCALED } from './blocks.js';
import { analyze, tidy, uid, incoming, outgoing, createsCycle, expandCustom } from './graph.js';
import { toPyTorch } from './codegen.js';
import { TEMPLATES } from './templates.js';
import { readCode, compareModels } from './pycheck.js';
import { lintTraining } from './trainlint.js';
import { CHALLENGES, CHALLENGE, KINDS, checkRules } from './challenges.js';
import { toTrainingScript } from './scriptgen.js';
import { BUILT_IN, loadBuiltIn, imagesFromFiles, parseCsv, tableFromCsv, drawSample, batchX } from './data.js';
import { Trainer, OPTIMIZERS, LOSSES, SCHEDULES, lossOptions, checkModel, ensureBackend } from './train.js';

const STORE = 'prep.builder.v1';
const CODE_STORE = 'prep.builder.code.v1';
const HISTORY_STORE = 'prep.builder.history.v1';
const CHALLENGE_STORE = 'prep.builder.challenges.v1';
const MYBLOCKS_STORE = 'prep.builder.myblocks.v1';
const NODE_W = 216;
const NODE_H = 58;
const ROW = 96;
const GRID = 8;

/* -------------------------------------------------------------------- state */

const state = {
  graph: { nodes: [], edges: [] },
  sel: null,                 // { kind: 'node' | 'edge', id }
  view: { x: 0, y: 0, z: 1 },
  tab: 'block',
  datasetId: 'mnist',
  cifarSize: 10000,
  normalize: true,
  showShapes: true,          // live shape checking on the blocks
  challenge: null,           // id of the challenge being worked on
  train: {
    optimizer: 'adam', lr: 0.001, batchSize: 64, epochs: 3, limit: 0, earlyStop: false, patience: 3,
    loss: 'ce', smoothing: 0, gamma: 2, margin: 1,
    schedule: 'constant', weightDecay: 0, clip: 0, augFlip: false, augShift: 0, warm: false,
  },
};
let an = null;                // latest analysis
const past = [];
const future = [];
const loaded = {};            // dataset id -> dataset
const loading = {};           // dataset id -> { progress, promise, error }
const uploads = [];           // uploaded dataset objects
let pendingCsv = null;        // { csv, name } while choosing the label column
const trainer = new Trainer();
let trainView = null;         // live training numbers

/* ------------------------------------------------------------------ helpers */

const $ = (sel, root) => (root || document).querySelector(sel);

function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'style' && typeof v === 'object') {
        // CSS variables (--c) need setProperty; Object.assign silently ignores them.
        for (const [prop, val] of Object.entries(v)) {
          if (prop.startsWith('--')) node.style.setProperty(prop, val);
          else node.style[prop] = val;
        }
      }
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, v);
    }
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid instanceof Node ? kid : String(kid));
  }
  return node;
}
// Like parent.replaceChildren / append, but skips null, false and empty lists.
const clean = (kids) => kids.flat(2).filter((k) => k !== null && k !== undefined && k !== false);
const fill = (parent, ...kids) => parent.replaceChildren(...clean(kids));
const add = (parent, ...kids) => parent.append(...clean(kids));

const svg = (tag, attrs) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  return n;
};

function compact(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e4) return Math.round(n / 1e3) + 'K';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}
const fmtInt = (n) => n.toLocaleString('en-US');
const pct = (v) => (v * 100).toFixed(1) + '%';

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

const nodeById = (id) => state.graph.nodes.find((n) => n.id === id);

// The selection: { kind: 'node', id }, { kind: 'edge', id }, { kind: 'nodes', ids } (several blocks) or null.
const isSelected = (id) => !!state.sel && ((state.sel.kind === 'node' && state.sel.id === id) || (state.sel.kind === 'nodes' && state.sel.ids.includes(id)));
const selectedIds = () => (!state.sel ? [] : state.sel.kind === 'node' ? [state.sel.id] : state.sel.kind === 'nodes' ? state.sel.ids.slice() : []);
// After undo or a load: drop the parts of the selection that are gone.
function checkSelection() {
  const s = state.sel;
  if (!s) return;
  if (s.kind === 'edge') { if (!state.graph.edges.some((e) => e.id === s.id)) state.sel = null; return; }
  const ids = selectedIds().filter((id) => nodeById(id));
  state.sel = !ids.length ? null : ids.length === 1 ? { kind: 'node', id: ids[0] } : { kind: 'nodes', ids };
}
// A block's name as shown: a reusable block shows its own name.
function blockLabel(node) {
  if (node.type === 'Custom' && node.params && typeof node.params.name === 'string' && node.params.name) return node.params.name;
  return BLOCK[node.type].label;
}

function datasetInfo(id) {
  return BUILT_IN.find((d) => d.id === (id || state.datasetId)) || uploads.find((d) => d.id === (id || state.datasetId)) || null;
}
function datasetShape() {
  const d = datasetInfo();
  return d ? d.shape : null;
}

/* ----------------------------------------------------------- save and undo */

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const builtIn = BUILT_IN.some((d) => d.id === state.datasetId);
      localStorage.setItem(STORE, JSON.stringify({
        v: 1, graph: state.graph, view: state.view, datasetId: builtIn ? state.datasetId : 'mnist',
        cifarSize: state.cifarSize, normalize: state.normalize, showShapes: state.showShapes, train: state.train, challenge: state.challenge,
      }));
    } catch (e) { /* storage full or blocked: the model still works for this visit */ }
  }, 250);
}

function restore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!raw || raw.v !== 1) return false;
    const g = sanitizeGraph(raw.graph);
    if (!g) return false;
    state.graph = g;
    if (raw.view && Number.isFinite(raw.view.z)) state.view = { x: +raw.view.x || 0, y: +raw.view.y || 0, z: Math.min(2, Math.max(0.25, raw.view.z)) };
    if (BUILT_IN.some((d) => d.id === raw.datasetId)) state.datasetId = raw.datasetId;
    if ([10000, 20000, 30000, 40000, 50000].includes(raw.cifarSize)) state.cifarSize = raw.cifarSize;
    state.normalize = raw.normalize !== false;
    state.showShapes = raw.showShapes !== false;
    if (CHALLENGE[raw.challenge]) state.challenge = raw.challenge;
    if (raw.train) readTrain(raw.train, state.train);
    return true;
  } catch (e) {
    return false;
  }
}

// The training settings in t that make sense, written over `into`.
function readTrain(t, into) {
  if (!t || typeof t !== 'object') return into;
  if (Object.hasOwn(OPTIMIZERS, t.optimizer)) into.optimizer = t.optimizer;
  if (t.lr > 0 && t.lr < 10) into.lr = +t.lr;
  if ([16, 32, 64, 128, 256, 512].includes(t.batchSize)) into.batchSize = t.batchSize;
  if (t.epochs >= 1 && t.epochs <= 200) into.epochs = Math.round(t.epochs);
  if ([0, 1000, 2000, 5000, 10000, 20000].includes(t.limit)) into.limit = t.limit;
  into.earlyStop = t.earlyStop === true;
  if (t.patience >= 1 && t.patience <= 20) into.patience = Math.round(t.patience);
  if (Object.hasOwn(LOSSES, t.loss)) into.loss = t.loss;
  if (Object.hasOwn(SCHEDULES, t.schedule)) into.schedule = t.schedule;
  if (t.weightDecay >= 0 && t.weightDecay <= 1) into.weightDecay = +t.weightDecay;
  if (t.clip >= 0 && t.clip <= 100) into.clip = +t.clip;
  into.augFlip = t.augFlip === true;
  if ([0, 1, 2, 3, 4].includes(t.augShift)) into.augShift = t.augShift;
  into.warm = t.warm === true;
  for (const L of Object.values(LOSSES)) {
    const q = L.param;
    if (q && Number.isFinite(t[q.key]) && t[q.key] >= q.min && t[q.key] <= q.max) into[q.key] = t[q.key];
  }
  return into;
}

// Accepts a graph from storage or a file, keeping only what makes sense.
function sanitizeGraph(g, depth = 0, idMap) {
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return null;
  const nodes = [];
  const idOf = new Map();       // a block's id in g -> its id here: a long id is shortened, and its wires follow it
  const taken = new Set();
  const at = (v) => (Number.isFinite(+v) ? Math.max(-1e5, Math.min(1e5, Math.round(+v))) : 0);   // 1e400 reads as Infinity
  for (const n of g.nodes.slice(0, 500)) {
    if (!n || !Object.hasOwn(BLOCK, n.type) || typeof n.id !== 'string' || idOf.has(n.id)) continue;   // not "constructor"
    let params = cleanParams(n.type, n.params);
    if (n.type === 'Custom') { params = sanitizeCustom(params, depth); if (!params) continue; }
    let id = n.id.slice(0, 40);
    while (taken.has(id)) id = uid();
    taken.add(id);
    idOf.set(n.id, id);
    nodes.push(Object.assign({ id, type: n.type, x: at(n.x), y: at(n.y), params }, n.frozen === true ? { frozen: true } : {}));
  }
  const out = { nodes, edges: [] };
  for (const e of g.edges.slice(0, 2000)) {
    if (!e) continue;
    const from = idOf.get(e.from);
    const to = idOf.get(e.to);
    if (from === undefined || to === undefined) continue;
    if (out.edges.some((x) => x.from === from && x.to === to)) continue;
    if (createsCycle(out, from, to)) continue;
    out.edges.push({ id: typeof e.id === 'string' ? e.id.slice(0, 40) : uid('e'), from, to });
  }
  if (idMap) for (const [k, v] of idOf) idMap.set(k, v);
  return out;
}

// A reusable block's params from storage or a file, or null if its inside doesn't make sense.
function sanitizeCustom(p, depth) {
  const d = p.def;
  if (depth > 5 || !d || typeof d !== 'object') return null;
  const idMap = new Map();
  const g = sanitizeGraph(d, depth + 1, idMap);
  if (!g || g.nodes.length < 2 || g.nodes.length > 200) return null;
  const inputId = idMap.get(d.inputId);
  const outputId = idMap.get(d.outputId);
  const inputs = g.nodes.filter((n) => n.type === 'Input');
  if (!inputId || !outputId || inputId === outputId || inputs.length !== 1 || inputs[0].id !== inputId) return null;
  const width0 = Math.round(Number(d.width0));
  if (!(width0 >= 1 && width0 <= 1000000)) return null;   // features after a Flatten can be many thousands
  return {
    width: p.width,
    name: (typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Block').slice(0, 40),
    ref: typeof p.ref === 'string' && p.ref ? p.ref.slice(0, 40) : uid('b'),
    def: { nodes: g.nodes, edges: g.edges, inputId, outputId, width0 },
  };
}

const snapshot = () => JSON.stringify(state.graph);

function checkpoint() {
  past.push(snapshot());
  if (past.length > 150) past.shift();
  future.length = 0;
  updateUndoButtons();
}
function undo() {
  if (!past.length) return;
  future.push(snapshot());
  state.graph = JSON.parse(past.pop());
  checkSelection();
  changed(true);
}
function redo() {
  if (!future.length) return;
  past.push(snapshot());
  state.graph = JSON.parse(future.pop());
  checkSelection();
  changed(true);
}
function updateUndoButtons() {
  $('#undo-btn').disabled = !past.length;
  $('#redo-btn').disabled = !future.length;
}

// Call after the graph changes. rebuildInspector: also redo the form fields.
function changed(rebuildInspector) {
  an = analyze(state.graph, datasetShape());
  renderNodes();
  renderWires();
  renderStatus();
  if (rebuildInspector) renderInspector(); else renderInspectorInfo();
  if (state.tab === 'train') renderTrainChecks();
  renderChallenge();
  updateUndoButtons();
  save();
}

/* ---------------------------------------------------------------- palette */

function renderPalette() {
  const list = $('#palette-list');
  const q = $('#block-search').value.trim().toLowerCase();
  list.replaceChildren();
  const mine = myBlocks.filter((b) => !q || b.name.toLowerCase().includes(q) || 'my blocks'.includes(q));
  if (mine.length) {
    const color = CATEGORY.custom.color;
    list.append(el('div', { class: 'pal-group' },
      el('h3', { text: 'My blocks' }),
      mine.map((b) => el('div', { class: 'chip-row' },
        el('button', {
          type: 'button', class: 'chip', title: `${b.name}: ${b.def.nodes.length - 1} blocks, made at width ${b.def.width0}`,
          onpointerdown: (e) => startPaletteDrag(e, mySpec(b)),
          onclick: () => {
            if (suppressClick) { suppressClick = false; return; }
            addBlock(mySpec(b));
          },
        }, el('span', { class: 'dot', style: { background: color } }), b.name),
        el('button', { type: 'button', class: 'chip-x', title: `Remove ${b.name} from My blocks (models that use it keep it)`, 'aria-label': `Remove ${b.name}`, text: '×', onclick: () => removeMyBlock(b.ref) }))),
    ));
  }
  for (const cat of CATEGORIES) {
    const items = BLOCKS.filter((b) => b.cat === cat.id && b.type !== 'Custom' && (!q || b.label.toLowerCase().includes(q) || b.type.toLowerCase().includes(q) || cat.label.toLowerCase().includes(q)));
    if (!items.length) continue;
    list.append(el('div', { class: 'pal-group' },
      el('h3', { text: cat.label }),
      items.map((b) => el('button', {
        type: 'button', class: 'chip', title: b.help, 'data-type': b.type,
        onpointerdown: (e) => startPaletteDrag(e, b.type),
        onclick: (e) => {
          if (suppressClick) { suppressClick = false; return; }
          addBlock(b.type);
        },
      }, el('span', { class: 'dot', style: { background: cat.color } }), b.label)),
    ));
  }
  if (!list.children.length) list.append(el('p', { class: 'palette-tip', text: 'No block by that name.' }));
}

/* --------------------------------------------------------------- workspace */

const ws = () => $('#workspace');

function applyView() {
  $('#world').style.transform = `translate(${state.view.x}px, ${state.view.y}px) scale(${state.view.z})`;
  ws().style.backgroundPosition = `${state.view.x}px ${state.view.y}px`;
  ws().style.backgroundSize = `${20 * state.view.z}px ${20 * state.view.z}px`;
}

function toWorld(cx, cy) {
  const r = ws().getBoundingClientRect();
  return { x: (cx - r.left - state.view.x) / state.view.z, y: (cy - r.top - state.view.y) / state.view.z };
}

function nodeSummary(node) {
  const def = BLOCK[node.type];
  const p = cleanParams(node.type, node.params);
  if (node.type === 'Input') {
    const d = datasetInfo();
    return p.match && d ? d.name : 'custom shape';
  }
  // With shape checking off, leave out sizes the builder worked out (like a Linear's in_features).
  try { return def.summary ? def.summary(p, state.showShapes ? an.inShapes[node.id] : null) : ''; } catch (e) { return ''; }
}

function renderNodes() {
  const box = $('#nodes');
  box.replaceChildren();
  for (const node of state.graph.nodes) {
    const def = BLOCK[node.type];
    const status = shownStatus(node.id);
    const sel = isSelected(node.id);
    let shapeText;
    let title = def.help;
    if (!state.showShapes && status !== 'loose') {
      shapeText = node.type === 'Input' && an.shapes[node.id] ? fmtShape(an.shapes[node.id]) : 'shape: ?';
    } else if (status === 'ok') {
      const params = an.params[node.id];
      shapeText = fmtShape(an.shapes[node.id]) + (params ? `  ·  ${compact(params)} params` : '');
    } else if (status === 'error') {
      shapeText = '⚠ ' + an.errors[node.id];
      title = an.errors[node.id];
    } else if (status === 'blocked') {
      shapeText = 'Waiting on the block above';
    } else {
      shapeText = node.type === 'Input' ? 'No Input' : 'Not connected to the Input';
    }
    const elNode = el('div', {
      class: `node ${status}${state.showShapes ? '' : ' hidden-shapes'}${sel ? ' sel' : ''}${def.multiIn ? ' many' : ''}${def.noInput ? ' no-in' : ''}${node.frozen ? ' frozen' : ''}`,
      'data-id': node.id,
      title,
      style: { left: node.x - NODE_W / 2 + 'px', top: node.y + 'px', '--c': CATEGORY[def.cat].color },
    },
    el('span', { class: 'port in', 'data-port': 'in', title: def.multiIn ? 'Inputs: connect two or more blocks here' : 'Input' }),
    el('div', { class: 'node-top' }, el('span', { class: 'node-title', text: blockLabel(node) }), node.frozen ? el('span', { class: 'node-frozen', title: 'Frozen: its weights don\u2019t change while training', text: '❄' }) : null, el('span', { class: 'node-sum', text: nodeSummary(node) })),
    el('div', { class: 'node-shape', text: shapeText }),
    el('span', { class: 'port out', 'data-port': 'out', title: 'Output: drag to another block to connect' }));
    box.append(elNode);
  }
  $('#ws-empty').hidden = state.graph.nodes.length > 0;
}

// A block's status as shown: with shape checking off, shape problems aren't flagged.
function shownStatus(id) {
  const s = an.status[id];
  return !state.showShapes && (s === 'error' || s === 'blocked') ? 'ok' : s;
}

function wirePath(x1, y1, x2, y2) {
  // A wire that skips over blocks in the same column bends out to the side, so it isn't hidden.
  if (y2 - y1 > ROW * 1.5 && Math.abs(x2 - x1) < NODE_W) {
    const xo = Math.max(x1, x2) + NODE_W / 2 + 28;
    return `M${x1},${y1} C${x1},${y1 + 28} ${xo},${y1 + 10} ${xo},${y1 + 48} L${xo},${y2 - 48} C${xo},${y2 - 10} ${x2},${y2 - 28} ${x2},${y2}`;
  }
  const dy = Math.max(30, Math.abs(y2 - y1) / 2);
  return `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}`;
}
function edgeEnds(e) {
  const a = nodeById(e.from);
  const b = nodeById(e.to);
  if (!a || !b) return null;
  // Spread the ends of several wires into one Add / Concat.
  const ins = incoming(state.graph, b.id);
  const k = ins.findIndex((x) => x.id === e.id);
  const spread = ins.length > 1 ? (k - (ins.length - 1) / 2) * 10 : 0;
  return [a.x, a.y + NODE_H, b.x + spread, b.y];
}

function renderWires(hintEdge) {
  const s = $('#wires');
  s.replaceChildren();
  const selNode = state.sel && state.sel.kind === 'node' ? state.sel.id : null;
  for (const e of state.graph.edges) {
    const ends = edgeEnds(e);
    if (!ends) continue;
    const d = wirePath(...ends);
    const on = (state.sel && state.sel.kind === 'edge' && state.sel.id === e.id) || e.from === selNode || e.to === selNode;
    const loose = an.status[e.from] === 'loose';
    const err = shownStatus(e.from) === 'error';
    s.append(svg('path', { class: 'wire-hit', d, 'data-edge': e.id }));
    s.append(svg('path', { class: `wire${on ? ' on' : ''}${loose ? ' dim' : ''}${err ? ' err' : ''}${hintEdge === e.id ? ' drop-hint' : ''}`, d }));
  }
}

function renderStatus() {
  const box = $('#model-status');
  if (!state.showShapes) {
    const conn = an.problems.filter((t) => !/problem/.test(t));
    box.textContent = conn.length ? conn[0] : `Shape checking is off · ${an.order.length} blocks`;
    return;
  }
  if (!an.outputId || an.order.some((id) => an.status[id] === 'error')) {
    box.replaceChildren(el('span', { class: 'bad', text: an.problems[0] || 'Not finished' }));
  } else {
    box.textContent = `${fmtShape(an.shapes[an.inputId])} → ${fmtShape(an.shapes[an.outputId])} · ${fmtInt(an.total)} parameters`;
  }
}

function fitView() {
  const nodes = state.graph.nodes;
  const r = ws().getBoundingClientRect();
  if (!nodes.length) { state.view = { x: r.width / 2, y: 60, z: 1 }; applyView(); return; }
  const minX = Math.min(...nodes.map((n) => n.x - NODE_W / 2));
  const maxX = Math.max(...nodes.map((n) => n.x + NODE_W / 2));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxY = Math.max(...nodes.map((n) => n.y + NODE_H));
  const pad = 40;
  // Leave room on the right for the challenge card, when there's space for both.
  const card = $('#chal-card');
  const beside = card && !card.hidden ? card.offsetWidth + 24 : 0;
  const reserve = beside && (r.width > 760 || r.width - beside >= (maxX - minX) * 0.8 + 40) ? beside : 0;
  const w = r.width - reserve;
  // Fit, but never so small that the text can't be read; tall models then start at the top.
  const z = Math.min(1.1, Math.max(0.8, Math.min((w - pad * 2) / (maxX - minX), (r.height - pad * 2) / (maxY - minY))));
  state.view = { z, x: w / 2 - ((minX + maxX) / 2) * z, y: Math.max(pad, r.height / 2 - ((minY + maxY) / 2) * z) };
  if ((maxY - minY) * z > r.height - pad * 2) state.view.y = pad - minY * z;
  applyView();
  save();
}

function zoomAt(factor, cx, cy) {
  const r = ws().getBoundingClientRect();
  const px = cx === undefined ? r.width / 2 : cx - r.left;
  const py = cy === undefined ? r.height / 2 : cy - r.top;
  const z = Math.min(2, Math.max(0.25, state.view.z * factor));
  const k = z / state.view.z;
  state.view.x = px - (px - state.view.x) * k;
  state.view.y = py - (py - state.view.y) * k;
  state.view.z = z;
  applyView();
  save();
}

// Pan so a node is in view.
function reveal(node) {
  const r = ws().getBoundingClientRect();
  const z = state.view.z;
  const sx = node.x * z + state.view.x;
  const sy = node.y * z + state.view.y;
  const m = 40;
  if (sx < m + NODE_W / 2 * z) state.view.x += m + NODE_W / 2 * z - sx;
  if (sx > r.width - m - NODE_W / 2 * z) state.view.x -= sx - (r.width - m - NODE_W / 2 * z);
  if (sy < m) state.view.y += m - sy;
  if (sy + NODE_H * z > r.height - m) state.view.y -= sy + NODE_H * z - (r.height - m);
  applyView();
}

function select(sel) {
  state.sel = sel;
  if (sel && state.tab !== 'block' && state.tab !== 'code') showTab('block');
  renderNodes();
  renderWires();
  renderInspector();
}

/* ------------------------------------------------------------ graph edits */

function descendants(id) {
  const out = new Set();
  const stack = [id];
  while (stack.length) {
    const n = stack.pop();
    if (out.has(n)) continue;
    out.add(n);
    for (const e of outgoing(state.graph, n)) stack.push(e.to);
  }
  return out;
}

// Moves the blocks from `id` downward by `dy`, if they'd overlap the new block.
function makeRoomBelow(id, newNode) {
  const below = descendants(id);
  const first = nodeById(id);
  if (first.y - newNode.y >= ROW) return;
  const dy = ROW - (first.y - newNode.y);
  for (const n of state.graph.nodes) if (below.has(n.id)) n.y += dy;
}

// spec: a block type, or { type, params, label } for one of My blocks.
const specType = (spec) => (typeof spec === 'string' ? spec : spec.type);
function newNode(spec, x, y) {
  const type = specType(spec);
  const params = typeof spec === 'string' ? defaultParams(type) : Object.assign(defaultParams(type), JSON.parse(JSON.stringify(spec.params)));
  return { id: uid(), type, x: Math.round(x / GRID) * GRID, y: Math.round(y / GRID) * GRID, params };
}

function connect(from, to, quiet) {
  const a = nodeById(from);
  const b = nodeById(to);
  if (!a || !b || from === to) return false;
  if (BLOCK[b.type].noInput) { if (!quiet) toast('The Input block has no inputs. Connect from its bottom dot instead.'); return false; }
  if (state.graph.edges.some((e) => e.from === from && e.to === to)) return false;
  if (createsCycle(state.graph, from, to)) { if (!quiet) toast('That connection would make a loop.'); return false; }
  if (!BLOCK[b.type].multiIn) state.graph.edges = state.graph.edges.filter((e) => e.to !== to);
  state.graph.edges.push({ id: uid('e'), from, to });
  return true;
}

// Click on a palette block: add it below the selected block and wire it in.
function addBlock(spec) {
  const type = specType(spec);
  if (type === 'Input' && state.graph.nodes.some((n) => n.type === 'Input')) {
    toast('The model already has an Input.');
    return;
  }
  checkpoint();
  let anchor = state.sel && state.sel.kind === 'node' ? nodeById(state.sel.id) : null;
  if (!anchor && an && an.outputs.length === 1) anchor = nodeById(an.outputs[0]);
  let node;
  if (anchor && type !== 'Input') {
    const outs = outgoing(state.graph, anchor.id);
    if (outs.length === 1) {
      node = newNode(spec, anchor.x, anchor.y + ROW);
      state.graph.nodes.push(node);
      const child = outs[0].to;
      makeRoomBelow(child, node);
      state.graph.edges = state.graph.edges.filter((e) => e !== outs[0]);
      connect(anchor.id, node.id, true);
      connect(node.id, child, true);
    } else {
      node = newNode(spec, anchor.x + (outs.length ? NODE_W + 30 : 0), anchor.y + ROW);
      state.graph.nodes.push(node);
      connect(anchor.id, node.id, true);
    }
  } else {
    const r = ws().getBoundingClientRect();
    const c = toWorld(r.left + r.width / 2, r.top + 80);
    node = newNode(spec, c.x, c.y);
    state.graph.nodes.push(node);
  }
  state.sel = { kind: 'node', id: node.id };
  changed(true);
  reveal(node);
  flash(node.id);
}

function flash(id) {
  const n = $(`.node[data-id="${id}"]`);
  if (n) n.classList.add('flash');
}

// Drop from the palette at a point in the workspace. Dropping on a wire inserts the block there.
function dropBlock(spec, wx, wy, edgeId) {
  const type = specType(spec);
  if (type === 'Input' && state.graph.nodes.some((n) => n.type === 'Input')) {
    toast('The model already has an Input.');
    return;
  }
  checkpoint();
  const node = newNode(spec, wx, wy - NODE_H / 2);
  const snap = edgeId ? null : findSnap(node);
  state.graph.nodes.push(node);
  if (edgeId && !BLOCK[type].noInput) insertIntoEdge(node, edgeId);
  else if (snap) applySnap(snap, node);
  state.sel = { kind: 'node', id: node.id };
  changed(true);
  flash(node.id);
}

// Puts a block into the middle of a connection, below the block the wire comes from.
function insertIntoEdge(node, edgeId) {
  const edge = state.graph.edges.find((e) => e.id === edgeId);
  if (!edge) return;
  const a = nodeById(edge.from);
  node.x = a.x;
  node.y = a.y + ROW;
  state.graph.edges = state.graph.edges.filter((e) => e !== edge);
  makeRoomBelow(edge.to, node);
  connect(edge.from, node.id, true);
  connect(node.id, edge.to, true);
}

// Deleting a block joins the block above it to the blocks below it.
function deleteNode(id) {
  const node = nodeById(id);
  if (!node) return;
  checkpoint();
  const ins = incoming(state.graph, id).map((e) => e.from);
  const outs = outgoing(state.graph, id).map((e) => e.to);
  state.graph.edges = state.graph.edges.filter((e) => e.from !== id && e.to !== id);
  state.graph.nodes = state.graph.nodes.filter((n) => n.id !== id);
  if (ins.length === 1) for (const o of outs) connect(ins[0], o, true);
  state.sel = null;
  changed(true);
}

function deleteNodes(ids) {
  checkpoint();
  for (const id of ids) {
    if (!nodeById(id)) continue;
    const ins = incoming(state.graph, id).map((e) => e.from);
    const outs = outgoing(state.graph, id).map((e) => e.to);
    state.graph.edges = state.graph.edges.filter((e) => e.from !== id && e.to !== id);
    state.graph.nodes = state.graph.nodes.filter((n) => n.id !== id);
    if (ins.length === 1) for (const o of outs) connect(ins[0], o, true);
  }
  state.sel = null;
  changed(true);
}

function deleteEdge(id) {
  checkpoint();
  state.graph.edges = state.graph.edges.filter((e) => e.id !== id);
  state.sel = null;
  changed(true);
}

function duplicateNode(id) {
  const node = nodeById(id);
  if (!node || node.type === 'Input') return;
  checkpoint();
  const copy = { id: uid(), type: node.type, x: node.x + NODE_W + 30, y: node.y, params: JSON.parse(JSON.stringify(node.params)) };
  state.graph.nodes.push(copy);
  state.sel = { kind: 'node', id: copy.id };
  changed(true);
}

/* ------------------------------------------------------ reusable blocks */

/*
  My blocks: reusable blocks made from a selection, kept in this browser as
  [{ ref, name, def }]. Each use in a model is a Custom block carrying its own
  copy of the def, so a saved model or a shared file still works without the
  library. Making a block with a name already in the library replaces it, and
  updates the copies in the open model.
*/
let myBlocks = [];

function loadMyBlocks() {
  try {
    const raw = JSON.parse(localStorage.getItem(MYBLOCKS_STORE) || '[]');
    myBlocks = (Array.isArray(raw) ? raw : []).slice(0, 100).map((b) => {
      if (!b || typeof b !== 'object') return null;
      const p = sanitizeCustom({ width: 32, name: b.name, ref: b.ref, def: b.def }, 0);
      return p ? { ref: p.ref, name: p.name, def: p.def } : null;
    }).filter(Boolean);
  } catch (e) {
    myBlocks = [];
  }
}
function saveMyBlocks() {
  try { localStorage.setItem(MYBLOCKS_STORE, JSON.stringify(myBlocks)); } catch (e) { /* storage full: the blocks still work in this model */ }
}
const mySpec = (b) => ({ type: 'Custom', label: b.name, params: { name: b.name, ref: b.ref, def: b.def, width: b.def.width0 } });

// Adds a block to the library (or replaces the one with that name).
function saveMyBlock(name, def, ref, announce) {
  const old = myBlocks.find((b) => b.name.toLowerCase() === name.toLowerCase() || b.ref === ref);
  const entry = { ref: old ? old.ref : ref, name, def: JSON.parse(JSON.stringify(def)) };
  if (old) myBlocks[myBlocks.indexOf(old)] = entry; else myBlocks.push(entry);
  saveMyBlocks();
  renderPalette();
  if (announce) { toast(`${name} is in My blocks.`); renderInspector(); }
  return entry;
}
function removeMyBlock(ref) {
  const b = myBlocks.find((x) => x.ref === ref);
  if (!b) return;
  myBlocks = myBlocks.filter((x) => x !== b);
  saveMyBlocks();
  renderPalette();
  if (state.tab === 'block') renderInspector();
  toast(`Removed ${b.name} from My blocks. Models that use it still have it.`);
}

function customHelp(node) {
  const p = cleanParams('Custom', node.params);
  const n = p.def ? p.def.nodes.length - 1 : 0;
  return `Your reusable block: ${n} blocks inside, made at width ${p.def ? p.def.width0 : '?'}. Width scales every Conv2d and Linear inside, so the same block works at 32, 64 or 128 channels. To change what’s inside, unpack it, edit the blocks, then make a reusable block with the same name: that updates it everywhere in this model.`;
}

// Why the selected blocks can't become one block, or what goes in and out.
function selectionPlan(ids) {
  const set = new Set(ids);
  const nodes = ids.map(nodeById).filter(Boolean);
  if (nodes.length < 2) return { error: 'Select at least two blocks.' };
  if (nodes.some((n) => n.type === 'Input')) return { error: 'Leave the Input block out: a reusable block takes the tensor that flows into it.' };
  const inEdges = state.graph.edges.filter((e) => set.has(e.to) && !set.has(e.from));
  const outEdges = state.graph.edges.filter((e) => set.has(e.from) && !set.has(e.to));
  const sources = [...new Set(inEdges.map((e) => e.from))];
  if (sources.length !== 1) return { error: sources.length ? 'Blocks from more than one place feed into the selection. A reusable block takes one input.' : 'Connect the selected blocks to the block above them first.' };
  const outs = [...new Set(outEdges.map((e) => e.from))];
  let output;
  if (outs.length > 1) return { error: 'More than one of the selected blocks feeds blocks outside it. A reusable block gives one output.' };
  if (outs.length === 1) output = outs[0];
  else {
    const sinks = ids.filter((id) => !state.graph.edges.some((e) => e.from === id && set.has(e.to)));
    if (sinks.length !== 1) return { error: 'The selection ends in more than one block. A reusable block gives one output.' };
    output = sinks[0];
  }
  // Every selected block must lead to the output, or it would be left out.
  const reach = new Set([output]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of state.graph.edges) if (set.has(e.from) && reach.has(e.to) && !reach.has(e.from)) { reach.add(e.from); grew = true; }
  }
  if (ids.some((id) => !reach.has(id))) return { error: 'Some selected blocks don’t lead to the block’s output. Select a connected piece of the model.' };
  if (ids.some((id) => an.status[id] !== 'ok')) return { error: 'Fix the shape problems in the selection first, so the block’s width is known.' };
  const outShape = an.shapes[output];
  return { source: sources[0], output, inEdges, outEdges, width0: outShape[0], inShape: an.shapes[sources[0]] };
}

function renderMultiInspector(pane) {
  const ids = state.sel.ids;
  const plan = selectionPlan(ids);
  const nodes = ids.map(nodeById).filter(Boolean);
  const guess = nodes.some((n) => n.type === 'Add') && nodes.some((n) => n.type === 'Conv2d') ? 'ResBlock' : 'MyBlock';
  let name = guess;
  for (let i = 2; myBlocks.some((b) => b.name === name) && guess === 'MyBlock'; i++) name = guess + i;
  const input = el('input', { type: 'text', id: 'f-block-name', value: name, maxlength: 40, spellcheck: 'false', autocomplete: 'off' });
  const total = nodes.reduce((t, n) => t + (an.status[n.id] === 'ok' ? an.params[n.id] || 0 : 0), 0);
  add(pane,
    el('h2', { class: 'p-title', text: `${nodes.length} blocks selected` }),
    el('p', { class: 'p-help', text: 'Shift+click a block to add or remove it. Drag any of them to move them together.' }),
    el('div', { class: 'p-section' },
      el('h3', { text: 'Make a reusable block' }),
      el('p', { class: 'p-help', text: 'Turns the selection into one block you can add again from My blocks, at any width. Good for a ResNet block: Conv, BatchNorm, ReLU, Conv, BatchNorm, then Add the input back.' }),
      plan.error ? el('p', { class: 'callout', text: plan.error }) : [
        el('dl', { class: 'facts' },
          el('dt', { text: 'In' }), el('dd', { text: fmtShape(plan.inShape) }),
          el('dt', { text: 'Out' }), el('dd', { text: fmtShape(an.shapes[plan.output]) }),
          el('dt', { text: 'Parameters' }), el('dd', { text: fmtInt(total) })),
        el('label', { class: 'field', for: 'f-block-name' }, el('span', { class: 'field-label', text: 'Name' }), input,
          el('small', { class: 'field-hint', text: 'Using a name that’s already in My blocks replaces that block.' })),
        el('div', { class: 'p-row' }, el('button', { type: 'button', class: 'btn', onclick: () => makeReusable(ids, input.value), text: 'Make reusable block' })),
      ]),
    el('div', { class: 'p-section p-row' },
      el('button', { type: 'button', class: 'btn-quiet bordered danger', onclick: () => deleteNodes(ids), text: `Delete ${nodes.length} blocks` })),
  );
}

// Replaces the selected blocks with one reusable block, and adds it to My blocks.
function makeReusable(ids, rawName) {
  const name = String(rawName || '').trim().slice(0, 40);
  if (!/[A-Za-z]/.test(name)) { toast('Give the block a name with a letter in it.'); return; }
  const plan = selectionPlan(ids);
  if (plan.error) { toast(plan.error); return; }
  const set = new Set(ids);
  const nodes = ids.map(nodeById);
  const top = Math.min(...nodes.map((n) => n.y));
  const bottom = Math.max(...nodes.map((n) => n.y));
  const x0 = nodes.reduce((t, n) => t + n.x, 0) / nodes.length;
  const first = nodes.reduce((a, b) => (b.y < a.y ? b : a));
  // The def: an Input, copies of the blocks, the wires between them (in order), and the wires from the source.
  const def = {
    nodes: [{ id: 'in', type: 'Input', x: 0, y: -ROW, params: Object.assign(defaultParams('Input'), { match: false, shape: plan.inShape.join(', ') }) }],
    edges: [],
    inputId: 'in', outputId: plan.output, width0: plan.width0,
  };
  for (const n of nodes) def.nodes.push({ id: n.id, type: n.type, x: Math.round(n.x - x0), y: n.y - top, params: JSON.parse(JSON.stringify(n.params)) });
  for (const e of state.graph.edges) {
    if (set.has(e.to) && set.has(e.from)) def.edges.push({ id: e.id, from: e.from, to: e.to });
    else if (set.has(e.to)) def.edges.push({ id: e.id, from: 'in', to: e.to });
  }
  const existing = myBlocks.find((b) => b.name.toLowerCase() === name.toLowerCase());
  checkpoint();
  const entry = saveMyBlock(name, def, existing ? existing.ref : uid('b'), false);
  const node = { id: uid(), type: 'Custom', x: first.x, y: first.y, params: { width: plan.width0, name: entry.name, ref: entry.ref, def: JSON.parse(JSON.stringify(def)) } };
  // Rewire in place, so blocks with several inputs (Add, Concat) keep their order.
  let fed = false;
  const edges = [];
  for (const e of state.graph.edges) {
    if (set.has(e.from) && set.has(e.to)) continue;
    if (set.has(e.to)) { if (!fed) { edges.push({ id: e.id, from: e.from, to: node.id }); fed = true; } continue; }
    if (set.has(e.from)) { edges.push({ id: e.id, from: node.id, to: e.to }); continue; }
    edges.push(e);
  }
  state.graph.edges = edges;
  state.graph.nodes = state.graph.nodes.filter((n) => !set.has(n.id));
  state.graph.nodes.push(node);
  // Close the gap the blocks leave.
  const gap = bottom - top;
  if (gap > 0) for (const n of state.graph.nodes) if (n.y > bottom) n.y -= gap;
  // Other copies of a block with this name in the model get the new inside.
  let updated = 0;
  for (const n of state.graph.nodes) {
    if (n.type === 'Custom' && n !== node && n.params.ref === entry.ref) { n.params.def = JSON.parse(JSON.stringify(def)); n.params.name = entry.name; updated++; }
  }
  state.sel = { kind: 'node', id: node.id };
  changed(true);
  flash(node.id);
  toast(existing ? `Updated ${name}${updated ? ` and the ${updated} other use${updated > 1 ? 's' : ''} in this model` : ''}.` : `Made ${name}. Add it again from My blocks on the left.`);
}

// Puts a reusable block's blocks back into the model, at its width.
function unpackNode(id) {
  const node = nodeById(id);
  if (!node || node.type !== 'Custom') return;
  const p = cleanParams('Custom', node.params);
  const g = customGraph(p, null);
  checkpoint();
  const map = {};
  const inner = g.nodes.filter((n) => n.id !== p.def.inputId);
  const minY = Math.min(...inner.map((n) => n.y));
  const height = Math.max(...inner.map((n) => n.y)) - minY;
  for (const n of inner) map[n.id] = uid();
  // Make room: what's below the block moves down by the blocks' height.
  for (const n of state.graph.nodes) if (n.y > node.y) n.y += height;
  const src = state.graph.edges.find((e) => e.to === id);
  const edges = [];
  for (const e of state.graph.edges) {
    if (e.to === id) continue;
    edges.push(e.from === id ? { id: e.id, from: map[p.def.outputId], to: e.to } : e);
  }
  for (const e of g.edges) {
    if (e.from === p.def.inputId) { if (src) edges.push({ id: uid('e'), from: src.from, to: map[e.to] }); }
    else edges.push({ id: uid('e'), from: map[e.from], to: map[e.to] });
  }
  state.graph.edges = edges;
  state.graph.nodes = state.graph.nodes.filter((n) => n.id !== id);
  for (const n of inner) {
    state.graph.nodes.push({ id: map[n.id], type: n.type, x: Math.round((node.x + n.x) / GRID) * GRID, y: Math.round((node.y + n.y - minY) / GRID) * GRID, params: JSON.parse(JSON.stringify(n.params)) });
  }
  const ids = inner.map((n) => map[n.id]);
  state.sel = { kind: 'nodes', ids };
  changed(true);
}

function loadTemplate(id) {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return;
  const hadModel = state.graph.nodes.length > 1;
  checkpoint();
  state.graph = t.make();
  state.sel = null;
  // A template's reusable blocks go into My blocks too, so they can be added again.
  for (const n of state.graph.nodes) {
    if (n.type === 'Custom' && !myBlocks.some((b) => b.ref === n.params.ref || b.name === n.params.name)) saveMyBlock(n.params.name, n.params.def, n.params.ref, false);
  }
  an = analyze(state.graph, datasetShape());
  tidy(state.graph, an);
  changed(true);
  fitView();
  toast(hadModel ? `Loaded ${t.name}. Undo brings back your model.` : `Loaded ${t.name}.`);
}

/* ------------------------------------------------------- pointer handling */

let suppressClick = false;
let drag = null;

function startPaletteDrag(e, spec) {
  if (e.button !== 0) return;
  const type = specType(spec);
  e.preventDefault(); // no text selection while dragging
  const sx = e.clientX;
  const sy = e.clientY;
  let ghost = null;
  let hintEdge = null;
  const def = BLOCK[type];
  const move = (ev) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      ghost = el('div', { class: 'drag-ghost', text: typeof spec === 'string' ? def.label : spec.label, style: { '--c': CATEGORY[def.cat].color } });
      document.body.append(ghost);
    }
    ghost.style.left = ev.clientX + 'px';
    ghost.style.top = ev.clientY + 'px';
    const over = overWorkspace(ev);
    ws().classList.toggle('drop-target', over);
    const w = toWorld(ev.clientX, ev.clientY);
    const h = over && !def.noInput ? edgeNear(w) : null;
    if (h !== hintEdge) { hintEdge = h; renderWires(h); }
    const v = { id: null, type, x: Math.round(w.x / GRID) * GRID, y: Math.round((w.y - NODE_H / 2) / GRID) * GRID };
    showSnap(over && !h ? findSnap(v) : null, v);
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (!ghost) return;
    ghost.remove();
    showSnap(null);
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    ws().classList.remove('drop-target');
    if (ev.type === 'pointerup' && overWorkspace(ev)) {
      const w = toWorld(ev.clientX, ev.clientY);
      dropBlock(spec, w.x, w.y, hintEdge);
    } else if (hintEdge) renderWires();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function overWorkspace(ev) {
  const r = ws().getBoundingClientRect();
  return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
}

// The wire closest to a point (in world units), if it's within a few pixels.
function edgeNear(p) {
  let best = null;
  let bestD = 16 / state.view.z;
  for (const path of document.querySelectorAll('#wires .wire-hit')) {
    const len = path.getTotalLength();
    const steps = Math.max(12, Math.ceil(len / 12));
    for (let i = 1; i < steps; i++) {
      const q = path.getPointAtLength((len * i) / steps);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) { bestD = d; best = path.dataset.edge; }
    }
  }
  return best;
}

/*
  Snapping: when a dragged block's top dot comes close to a free bottom dot of
  another block (or its bottom dot to a free top dot), they connect on release.
  v = { id (null for a block not added yet), type, x, y }.
*/
const SNAP_PX = 44;

function findSnap(v) {
  const def = BLOCK[v.type];
  const reach = SNAP_PX / state.view.z;
  const hasIn = v.id && incoming(state.graph, v.id).length > 0;
  const hasOut = v.id && outgoing(state.graph, v.id).length > 0;
  let best = null;
  for (const o of state.graph.nodes) {
    if (o.id === v.id) continue;
    const od = BLOCK[o.type];
    // o's bottom dot -> v's top dot: v goes under o.
    if (!def.noInput && (!hasIn || def.multiIn) && !outgoing(state.graph, o.id).length) {
      const d = Math.hypot(v.x - o.x, v.y - (o.y + NODE_H));
      if (d < reach && (!best || d < best.d) && !(v.id && createsCycle(state.graph, o.id, v.id))) {
        best = { d, from: o.id, to: v.id, other: o, below: true };
      }
    }
    // v's bottom dot -> o's top dot: v goes above o.
    if (!od.noInput && (!incoming(state.graph, o.id).length || od.multiIn) && !hasOut) {
      const d = Math.hypot(v.x - o.x, v.y + NODE_H - o.y);
      if (d < reach && (!best || d < best.d) && !(v.id && createsCycle(state.graph, v.id, o.id))) {
        best = { d, from: v.id, to: o.id, other: o, below: false };
      }
    }
  }
  return best;
}

// Shows where a snap would connect: a dashed wire and a highlighted block.
function showSnap(snap, v) {
  for (const n of document.querySelectorAll('.node.snap-target')) n.classList.remove('snap-target');
  const old = $('#wires .wire.snap');
  if (old) old.remove();
  if (!snap) return;
  const o = snap.other;
  const d = snap.below ? wirePath(o.x, o.y + NODE_H, v.x, v.y) : wirePath(v.x, v.y + NODE_H, o.x, o.y);
  $('#wires').append(svg('path', { class: 'wire snap', d }));
  const t = $(`.node[data-id="${o.id}"]`);
  if (t) t.classList.add('snap-target');
}

// Connects a snapped block and lines it up under (or above) the other one.
function applySnap(snap, node) {
  const o = snap.other;
  node.x = o.x;
  node.y = snap.below ? o.y + ROW : o.y - ROW;
  if (snap.below) connect(o.id, node.id, true); else connect(node.id, o.id, true);
}

function onWorkspaceDown(e) {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  ws().focus({ preventScroll: true });
  const port = e.target.closest('.port');
  const nodeEl = e.target.closest('.node');
  const hit = e.target.closest('.wire-hit');
  if (port && nodeEl && !e.shiftKey) return startWire(e, nodeEl.dataset.id, port.dataset.port);
  if (nodeEl && e.shiftKey) { toggleSelected(nodeEl.dataset.id); return; }
  if (nodeEl) return startNodeDrag(e, nodeEl.dataset.id);
  if (hit && !e.shiftKey) { select({ kind: 'edge', id: hit.dataset.edge }); return; }
  if (e.shiftKey) return startMarquee(e);
  startPan(e);
}

// Shift+click adds a block to the selection, or takes it out.
function toggleSelected(id) {
  const ids = selectedIds();
  const i = ids.indexOf(id);
  if (i >= 0) ids.splice(i, 1); else ids.push(id);
  select(!ids.length ? null : ids.length === 1 ? { kind: 'node', id: ids[0] } : { kind: 'nodes', ids });
}

// Shift+drag on the background draws a box; the blocks it touches are selected.
function startMarquee(e) {
  e.preventDefault();
  const a = toWorld(e.clientX, e.clientY);
  const before = selectedIds();
  const box = el('div', { class: 'marquee' });
  $('#world').append(box);
  let ids = before;
  const move = (ev) => {
    const b = toWorld(ev.clientX, ev.clientY);
    const x0 = Math.min(a.x, b.x); const x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y); const y1 = Math.max(a.y, b.y);
    Object.assign(box.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
    const inBox = state.graph.nodes.filter((n) => n.x + NODE_W / 2 >= x0 && n.x - NODE_W / 2 <= x1 && n.y + NODE_H >= y0 && n.y <= y1).map((n) => n.id);
    ids = [...new Set([...before, ...inBox])];
    for (const n of document.querySelectorAll('#nodes .node')) n.classList.toggle('sel', ids.includes(n.dataset.id));
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    box.remove();
    select(!ids.length ? null : ids.length === 1 ? { kind: 'node', id: ids[0] } : { kind: 'nodes', ids });
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// Dragging one of several selected blocks moves them all.
function startGroupDrag(e, ids) {
  const start = toWorld(e.clientX, e.clientY);
  const nodes = ids.map(nodeById).filter(Boolean);
  const orig = nodes.map((n) => ({ x: n.x, y: n.y }));
  let moved = false;
  let before = null;
  const move = (ev) => {
    const p = toWorld(ev.clientX, ev.clientY);
    if (!moved && Math.hypot(p.x - start.x, p.y - start.y) * state.view.z < 4) return;
    if (!moved) { moved = true; before = snapshot(); }
    const dx = Math.round((p.x - start.x) / GRID) * GRID;
    const dy = Math.round((p.y - start.y) / GRID) * GRID;
    nodes.forEach((n, i) => {
      n.x = orig[i].x + dx;
      n.y = orig[i].y + dy;
      const elNode = $(`.node[data-id="${n.id}"]`);
      if (elNode) { elNode.style.left = n.x - NODE_W / 2 + 'px'; elNode.style.top = n.y + 'px'; }
    });
    renderWires();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (moved) { past.push(before); future.length = 0; changed(false); return; }
    const t = e.target.closest('.node');
    select(t ? { kind: 'node', id: t.dataset.id } : null);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function startNodeDrag(e, id) {
  if (state.sel && state.sel.kind === 'nodes' && state.sel.ids.includes(id)) return startGroupDrag(e, state.sel.ids);
  const node = nodeById(id);
  const start = toWorld(e.clientX, e.clientY);
  const ox = node.x;
  const oy = node.y;
  let moved = false;
  let before = null;
  let snap = null;
  let hintEdge = null;
  const loose = !state.graph.edges.some((x) => x.from === id || x.to === id);
  if (!(state.sel && state.sel.kind === 'node' && state.sel.id === id)) select({ kind: 'node', id });
  const elNode = $(`.node[data-id="${id}"]`);
  const move = (ev) => {
    const p = toWorld(ev.clientX, ev.clientY);
    if (!moved && Math.hypot(p.x - start.x, p.y - start.y) * state.view.z < 4) return;
    if (!moved) { moved = true; before = snapshot(); elNode && elNode.classList.add('dragging'); }
    node.x = Math.round((ox + p.x - start.x) / GRID) * GRID;
    node.y = Math.round((oy + p.y - start.y) / GRID) * GRID;
    if (elNode) { elNode.style.left = node.x - NODE_W / 2 + 'px'; elNode.style.top = node.y + 'px'; }
    snap = findSnap(node);
    // A block with no connections can also be dropped onto a wire.
    hintEdge = !snap && loose && !BLOCK[node.type].noInput ? edgeNear({ x: node.x, y: node.y + NODE_H / 2 }) : null;
    renderWires(hintEdge);
    showSnap(snap, node);
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (moved) {
      past.push(before);
      future.length = 0;
      elNode && elNode.classList.remove('dragging');
      showSnap(null);
      if (ev.type === 'pointerup') {
        if (snap) applySnap(snap, node);
        else if (hintEdge) insertIntoEdge(node, hintEdge);
      }
      changed(true);
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function startWire(e, id, end) {
  e.preventDefault();
  const node = nodeById(id);
  const fromOut = end === 'out';
  if (!fromOut && BLOCK[node.type].noInput) return;
  const anchor = fromOut ? { x: node.x, y: node.y + NODE_H } : { x: node.x, y: node.y };
  const temp = svg('path', { class: 'wire temp' });
  $('#wires').append(temp);
  ws().classList.add('connecting');
  const srcEl = $(`.node[data-id="${id}"]`);
  srcEl && srcEl.classList.add('src');
  let target = null;
  const findTarget = (ev) => {
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const n = under && under.closest('.node');
    if (n && n.dataset.id !== id) return n.dataset.id;
    // Or the nearest port within reach.
    const p = toWorld(ev.clientX, ev.clientY);
    let best = null;
    let bestD = 36 / state.view.z;
    for (const other of state.graph.nodes) {
      if (other.id === id) continue;
      const q = fromOut ? { x: other.x, y: other.y } : { x: other.x, y: other.y + NODE_H };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) { bestD = d; best = other.id; }
    }
    return best;
  };
  const move = (ev) => {
    const p = toWorld(ev.clientX, ev.clientY);
    temp.setAttribute('d', fromOut ? wirePath(anchor.x, anchor.y, p.x, p.y) : wirePath(p.x, p.y, anchor.x, anchor.y));
    const t = findTarget(ev);
    if (t !== target) {
      const old = target && $(`.node[data-id="${target}"]`);
      old && old.classList.remove('target');
      target = t;
      const now = target && $(`.node[data-id="${target}"]`);
      now && now.classList.add('target');
    }
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    temp.remove();
    ws().classList.remove('connecting');
    if (ev.type !== 'pointerup') { renderNodes(); return; }
    const t = findTarget(ev);
    if (t) {
      const before = snapshot();
      const ok = fromOut ? connect(id, t) : connect(t, id);
      if (ok) {
        past.push(before);
        future.length = 0;
        changed(true);
        return;
      }
    }
    renderNodes();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  move(e);
}

function startPan(e) {
  const sx = e.clientX;
  const sy = e.clientY;
  const vx = state.view.x;
  const vy = state.view.y;
  let moved = false;
  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
    moved = true;
    ws().classList.add('panning');
    state.view.x = vx + ev.clientX - sx;
    state.view.y = vy + ev.clientY - sy;
    applyView();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    ws().classList.remove('panning');
    if (moved) save();
    else if (state.sel) select(null);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function onWheel(e) {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
  } else {
    state.view.x -= e.deltaX;
    state.view.y -= e.deltaY;
    applyView();
    save();
  }
}

function onKey(e) {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
  if ($('#code-dialog').open) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (!state.sel) return;
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    if (state.sel.kind === 'node') deleteNode(state.sel.id);
    else if (state.sel.kind === 'nodes') deleteNodes(state.sel.ids);
    else deleteEdge(state.sel.id);
  } else if (e.key === 'Escape') {
    select(null);
  } else if (mod && e.key.toLowerCase() === 'd' && state.sel.kind === 'node') {
    e.preventDefault();
    duplicateNode(state.sel.id);
  } else if (state.sel.kind !== 'edge' && e.key.startsWith('Arrow')) {
    e.preventDefault();
    const step = e.shiftKey ? GRID * 4 : GRID;
    checkpoint();
    for (const n of selectedIds().map(nodeById).filter(Boolean)) {
      if (e.key === 'ArrowLeft') n.x -= step;
      if (e.key === 'ArrowRight') n.x += step;
      if (e.key === 'ArrowUp') n.y -= step;
      if (e.key === 'ArrowDown') n.y += step;
    }
    changed(false);
  }
}

/* -------------------------------------------------------------- inspector */

// The tab that was open when the page was left is open again next time.
const TAB_STORE = 'prep.builder.tab';
function lastTab() {
  let tab = null;
  try { tab = localStorage.getItem(TAB_STORE); } catch (e) { /* storage blocked */ }
  return ['block', 'code', 'data', 'train'].includes(tab) ? tab : 'block';
}

// The line under the chosen tab. It slides there, except the first time and when the window changes.
let tabLine = null;
function placeTabLine(slide = true) {
  const chosen = $('#ptab-' + state.tab);
  if (!tabLine) { tabLine = el('span', { class: 'tab-line', 'aria-hidden': 'true' }); chosen.parentElement.append(tabLine); slide = false; }
  const pad = parseFloat(getComputedStyle(chosen).paddingLeft);
  tabLine.classList.toggle('moves', slide);
  tabLine.style.width = chosen.offsetWidth - 2 * pad + 'px';
  tabLine.style.transform = `translateX(${chosen.offsetLeft + pad}px)`;
}

function showTab(tab) {
  state.tab = tab;
  try { localStorage.setItem(TAB_STORE, tab); } catch (e) { /* it opens on Block next time */ }
  for (const t of ['block', 'code', 'data', 'train']) {
    $('#ptab-' + t).setAttribute('aria-selected', String(t === tab));
    $('#pane-' + t).hidden = t !== tab;
  }
  placeTabLine();
  if (tab === 'block') renderInspector();
  if (tab === 'code') renderCodePane();
  if (tab === 'data') { renderData(); ensureDataset().catch(() => {}); renderData(); }
  if (tab === 'train') renderTrain();
}

function fieldFor(node, p) {
  const value = node.params[p.key];
  const id = 'f-' + p.key;
  let pendingCheckpoint = true;
  const commit = (v) => {
    if (pendingCheckpoint) { checkpoint(); pendingCheckpoint = false; }
    node.params[p.key] = v;
    changed(false);
  };
  const reset = () => { pendingCheckpoint = true; };
  if (p.type === 'bool') {
    return el('label', { class: 'check' },
      el('input', { type: 'checkbox', id, checked: Boolean(value), onchange: (e) => { commit(e.target.checked); reset(); if (p.key === 'match') renderInspector(); } }),
      el('span', {}, p.label, p.hint ? el('small', { class: 'field-hint', text: p.hint }) : null));
  }
  let input;
  if (p.type === 'select') {
    input = el('select', { id, onchange: (e) => { commit(e.target.value); reset(); } },
      p.options.map((o) => {
        const [v, label] = Array.isArray(o) ? o : [o, o];
        return el('option', { value: v, selected: v === value, text: label });
      }));
  } else if (p.type === 'shape') {
    const disabled = node.type === 'Input' && node.params.match && datasetShape();
    input = el('input', {
      type: 'text', id, value: disabled ? datasetShape().join(', ') : value, disabled, spellcheck: 'false', autocomplete: 'off',
      oninput: (e) => commit(e.target.value), onchange: reset,
    });
  } else {
    input = el('input', {
      type: 'number', id, value, min: p.min, max: p.max, step: p.type === 'int' ? 1 : (p.step || 'any'),
      oninput: (e) => {
        const v = e.target.value === '' ? NaN : Number(e.target.value);
        if (!Number.isFinite(v)) return;
        commit(cleanParams(node.type, Object.assign({}, node.params, { [p.key]: v }))[p.key]);
      },
      onchange: (e) => { e.target.value = node.params[p.key]; reset(); },
    });
  }
  return el('label', { class: 'field', for: id },
    el('span', { class: 'field-label', text: p.label }), input,
    p.hint ? el('small', { class: 'field-hint', text: p.hint }) : null);
}

function renderInspector() {
  const pane = $('#pane-block');
  pane.replaceChildren();
  const sel = state.sel;
  if (sel && sel.kind === 'node' && nodeById(sel.id)) {
    const node = nodeById(sel.id);
    const def = BLOCK[node.type];
    const cat = CATEGORY[def.cat];
    // A reusable block with nothing inside that scales (no Conv2d or Linear) has no use for Width.
    const scales = node.type !== 'Custom' || (node.params.def && node.params.def.nodes.some((n) => CUSTOM_SCALED[n.type]));
    const params = def.params.filter((p) => p.type !== 'hidden' && (scales || p.key !== 'width'));
    const half = params.length >= 4 && params.every((p) => p.type === 'int' || p.type === 'bool');
    const fields = params.map((p) => fieldFor(node, p));
    const custom = node.type === 'Custom';
    const inLibrary = custom && myBlocks.some((b) => b.ref === node.params.ref);
    add(pane,
      el('h2', { class: 'p-title' }, el('span', { class: 'dot', style: { background: cat.color } }), blockLabel(node)),
      el('p', { class: 'p-help', text: custom ? customHelp(node) : def.help }),
      params.length ? el('div', { class: 'p-section' }, el('h3', { text: 'Attributes' }), half ? el('div', { class: 'fields-2' }, fields) : fields) : null,
      an.status[node.id] === 'ok' && an.params[node.id] > 0 ? el('label', { class: 'check p-section' },
        el('input', { type: 'checkbox', checked: !!node.frozen, onchange: (e) => { checkpoint(); if (e.target.checked) node.frozen = true; else delete node.frozen; changed(true); } }),
        el('span', {}, 'Freeze this block',
          el('small', { class: 'field-hint', text: 'Its weights stay as they are while training. Freeze the early blocks and train the rest to fine-tune a model you trained before (Train tab: Start from the last run\u2019s weights).' }))) : null,
      el('div', { class: 'p-section', id: 'insp-info' }),
      custom ? el('div', { class: 'p-section p-row' },
        el('button', { type: 'button', class: 'btn-quiet bordered', onclick: () => unpackNode(node.id), text: 'Unpack into blocks' }),
        inLibrary ? null : el('button', { type: 'button', class: 'btn-quiet bordered', onclick: () => saveMyBlock(node.params.name, node.params.def, node.params.ref, true), text: 'Add to My blocks' })) : null,
      el('div', { class: 'p-section p-row' },
        node.type !== 'Input' ? el('button', { type: 'button', class: 'btn-quiet bordered', onclick: () => duplicateNode(node.id), text: 'Duplicate' }) : null,
        el('button', { type: 'button', class: 'btn-quiet bordered danger', onclick: () => deleteNode(node.id), text: 'Delete' })),
    );
    renderInspectorInfo();
  } else if (sel && sel.kind === 'nodes') {
    renderMultiInspector(pane);
  } else if (sel && sel.kind === 'edge') {
    const e = state.graph.edges.find((x) => x.id === sel.id);
    if (!e) { state.sel = null; renderInspector(); return; }
    const a = nodeById(e.from);
    const b = nodeById(e.to);
    add(pane,
      el('h2', { class: 'p-title', text: 'Connection' }),
      el('p', { class: 'p-help', text: `${blockLabel(a)} → ${blockLabel(b)}. It carries a tensor shaped ${an.shapes[a.id] ? '(N, ' + an.shapes[a.id].join(', ') + ')' : 'not known yet'}.` }),
      el('div', { class: 'p-section p-row' }, el('button', { type: 'button', class: 'btn-quiet bordered danger', onclick: () => deleteEdge(e.id), text: 'Delete connection' })),
    );
  } else {
    renderSummary(pane);
  }
}

// The part of the inspector that changes while you type: shapes, errors, code.
function renderInspectorInfo() {
  const box = $('#insp-info');
  if (!box) {
    if (!state.sel && state.tab === 'block') renderInspector();
    return;
  }
  const node = state.sel && state.sel.kind === 'node' && nodeById(state.sel.id);
  if (!node) return;
  const def = BLOCK[node.type];
  const status = an.status[node.id];
  const ins = an.inShapes[node.id];
  if (!state.showShapes) {
    const kids = [el('p', { class: 'callout', text: 'Shape checking is off, so this block’s shapes are hidden. Work them out yourself, then switch Shape checking on in the toolbar to check.' })];
    if (status === 'loose' && node.type !== 'Input') kids.push(el('p', { class: 'callout', text: 'Not connected to the Input yet. Drag from the dot at the bottom of a block to the top of this one.' }));
    if (def.multiIn) kids.push(el('p', { class: 'callout', text: `Connect blocks into the wide dot at the top. ${incoming(state.graph, node.id).length} connected.` }));
    fill(box, kids);
    return;
  }
  const facts = el('dl', { class: 'facts' });
  const fact = (k, v) => facts.append(el('dt', { text: k }), el('dd', { text: v }));
  if (node.type === 'Input') fact('Shape', status === 'ok' ? `(N, ${an.shapes[node.id].join(', ')})` : '?');
  else {
    if (ins) ins.forEach((s, i) => fact(ins.length > 1 ? `In ${i + 1}` : 'In', fmtShape(s)));
    fact('Out', status === 'ok' ? fmtShape(an.shapes[node.id]) : '?');
    if (def.count) fact('Parameters', status === 'ok' ? fmtInt(an.params[node.id]) : '?');
  }
  const kids = [el('h3', { text: 'Shapes' }), facts];
  if (status === 'error') kids.push(el('p', { class: 'callout err', text: an.errors[node.id] }));
  if (status === 'loose' && node.type !== 'Input') kids.push(el('p', { class: 'callout', text: 'Not connected to the Input yet. Drag from the dot at the bottom of a block to the top of this one.' }));
  if (status === 'blocked') kids.push(el('p', { class: 'callout', text: an.errors[node.id] }));
  if (def.multiIn) kids.push(el('p', { class: 'callout', text: `Connect blocks into the wide dot at the top. ${incoming(state.graph, node.id).length} connected.` }));
  let code = null;
  if (status === 'ok') {
    const p = cleanParams(node.type, node.params);
    if (node.type === 'Input') code = `x = torch.randn(N, ${an.shapes[node.id].join(', ')})`;
    else if (node.type === 'Add') code = incoming(state.graph, node.id).map((_, i) => 'x' + (i + 1)).join(' + ');
    else if (node.type === 'Concat') code = `torch.cat([${incoming(state.graph, node.id).map((_, i) => 'x' + (i + 1)).join(', ')}], dim=1)`;
    else code = def.torch(p, ins, an.shapes[node.id]);
  }
  if (code) kids.push(el('h3', { text: 'PyTorch', style: { marginTop: '16px' } }), el('code', { class: 'code-line', text: code }));
  if (status === 'ok') kids.push(...learnedSection(node));
  fill(box, kids);
}

/* -------------------------------------------- inside the trained model */

/*
  After training, a Conv2d block shows the filters it learned, and any block
  whose output is an image, (C, H, W), shows its feature maps for a test image.
*/
let trained = null;       // { graph, analysis, ds, normalize, feature } from the last finished run
let sampleIdx = null;     // which test image the feature maps are for

// This block as it was trained, or null if the model has changed since.
function trainedLayer(node) {
  if (!trained || !trainer.model || !trainer.model.builderSym) return null;
  const old = trained.graph.nodes.find((n) => n.id === node.id);
  if (!old || old.type !== node.type || JSON.stringify(old.params) !== JSON.stringify(node.params)) return null;
  const a = trained.analysis;
  const now = an.inShapes[node.id] && an.inShapes[node.id][0];
  const then = a.inShapes[node.id] && a.inShapes[node.id][0];
  if (!now || !then || now.join() !== then.join() || a.status[node.id] !== 'ok') return null;
  const sym = trainer.model.builderSym[node.id];
  return sym ? { sym, shape: a.shapes[node.id] } : null;
}

function learnedSection(node) {
  const isConv = node.type === 'Conv2d';
  const out = an.shapes[node.id];
  const imageOut = out && out.length === 3 && node.type !== 'Input';
  if (!isConv && !imageOut) return [];
  const layer = trainedLayer(node);
  if (!layer) {
    if (trained) return [el('p', { class: 'callout', text: 'This block changed since the last training run (or wasn’t in it). Train again to see what it learned.' })];
    return isConv ? [el('p', { class: 'field-hint', style: { marginTop: '14px' }, text: 'After training, this shows the filters this layer learned and what it picks out in an image.' })] : [];
  }
  const kids = [];
  if (isConv) kids.push(...filterView(layer, node));
  if (trained.ds.kind === 'image') kids.push(...featureView(layer, node));
  if (node.type === 'Custom') kids.push(...insideView(trainer.model.builderInner && trainer.model.builderInner[node.id], node.id, 0));
  return kids;
}

/*
  Inside a reusable block, after training: a row of buttons, one per Conv2d (and per block that gives out an
  image), and the chosen one's filters and feature maps. Blocks inside blocks open the same way.
*/
const insidePick = {};   // a reusable block's id (with its path) -> the inner block chosen
function insideView(record, path, depth, name) {
  if (!record || depth > 4) return [];
  const { sym: syms, inner, graph, an: a } = record;
  const imageData = trained.ds.kind === 'image';
  const counts = {};
  const choices = [];
  for (const id of a.order) {
    const n = graph.nodes.find((x) => x.id === id);
    if (!n || n.type === 'Input' || a.status[id] !== 'ok' || !syms[id]) continue;
    counts[n.type] = (counts[n.type] || 0) + 1;
    const image = a.shapes[id].length === 3;
    if (n.type === 'Conv2d' || n.type === 'Custom' || (image && imageData)) {
      choices.push({ id, node: n, label: (n.type === 'Custom' ? blockLabel(n) : BLOCK[n.type].label) + ' ' + counts[n.type], shape: a.shapes[id] });
    }
  }
  // Number a type only when it's there more than once.
  for (const c of choices) if (counts[c.node.type] === 1) c.label = c.label.replace(/ 1$/, '');
  if (!choices.length) return [];
  const pickId = insidePick[path] && choices.some((c) => c.id === insidePick[path]) ? insidePick[path] : (choices.find((c) => c.node.type === 'Conv2d') || choices[0]).id;
  const chosen = choices.find((c) => c.id === pickId);
  const layer = { sym: syms[pickId], shape: chosen.shape };
  const key = `${path}/${pickId}`;
  const kids = [
    el('h3', { text: depth ? `Inside ${name}` : 'Inside this block', style: { marginTop: '18px' } }),
    el('div', { class: 'inside-pick', role: 'group', 'aria-label': 'Block inside to look at' }, choices.map((c) => el('button', {
      type: 'button', class: 'inside-btn', 'aria-pressed': String(c.id === pickId), text: c.label,
      style: { '--c': CATEGORY[BLOCK[c.node.type].cat].color },
      onclick: () => { insidePick[path] = c.id; renderInspectorInfo(); },
    }))),
  ];
  if (chosen.node.type === 'Conv2d') kids.push(...filterView(layer, chosen.node));
  if (imageData && chosen.shape.length === 3) kids.push(...featureView(layer, { id: key, type: chosen.node.type }));
  if (chosen.node.type === 'Custom') kids.push(...insideView(inner[pickId], key, depth + 1, chosen.label));
  return kids;
}

// One tile per filter; rows are output channels, columns input channels (or one colour tile for RGB input).
function filterView(layer, node) {
  const conv = layer.sym.sourceLayer;
  if (!conv || conv.getClassName() !== 'Conv2D') return [];
  const w = conv.getWeights()[0].arraySync(); // [k][k][in][out]
  const k = w.length;
  const inC = w[0][0].length;
  const outC = w[0][0][0].length;
  const rgb = inC === 3;
  const showOut = Math.min(outC, 32);
  const showIn = rgb ? 1 : Math.min(inC, 8);
  const cols = inC === 1 || rgb ? Math.min(showOut, 8) : showIn;
  const rows = inC === 1 || rgb ? Math.ceil(showOut / cols) : showOut;
  const scale = Math.max(2, Math.floor(26 / k));
  const tile = k * scale;
  const gap = 3;
  const canvas = el('canvas', { class: 'filters', width: cols * (tile + gap) - gap, height: rows * (tile + gap) - gap });
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(k, k);
  const tmp = document.createElement('canvas');
  tmp.width = k; tmp.height = k;
  const draw = (col, row, pick) => {
    // pick(y, x) -> [r, g, b] in 0..255
    for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) {
      const [r, g, b] = pick(y, x);
      const o = (y * k + x) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
    tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, col * (tile + gap), row * (tile + gap), tile, tile);
  };
  for (let o = 0; o < showOut; o++) {
    if (rgb) {
      // Each filter as a colour picture, stretched to its own range.
      let lo = Infinity, hi = -Infinity;
      for (const r of w) for (const c of r) for (let i = 0; i < 3; i++) { lo = Math.min(lo, c[i][o]); hi = Math.max(hi, c[i][o]); }
      const s = 255 / (hi - lo || 1);
      draw(o % cols, Math.floor(o / cols), (y, x) => [0, 1, 2].map((i) => (w[y][x][i][o] - lo) * s));
    } else {
      for (let i = 0; i < showIn; i++) {
        // Grey: mid-grey is 0, white positive, black negative, scaled per tile.
        let m = 0;
        for (const r of w) for (const c of r) m = Math.max(m, Math.abs(c[i][o]));
        const s = 127.5 / (m || 1);
        const col = inC === 1 ? o % cols : i;
        const row = inC === 1 ? Math.floor(o / cols) : o;
        draw(col, row, (y, x) => { const v = 127.5 + w[y][x][i][o] * s; return [v, v, v]; });
      }
    }
  }
  let note;
  if (rgb) note = `${outC} filters, each ${k}×${k} over the red, green and blue channels, shown as colour pictures.`;
  else if (inC === 1) note = `${outC} filters, each ${k}×${k}. White is a positive weight, black negative, grey near 0.`;
  else note = `Each row is one of the ${outC} output channels; each column is its ${k}×${k} weights for one of the ${inC} input channels. White is positive, black negative.`;
  if (showOut < outC || showIn < (rgb ? 1 : inC)) note += ` Showing the first ${showOut} output${showIn < inC && !rgb ? ` and ${showIn} input` : ''} channels.`;
  return [el('h3', { text: 'Learned filters', style: { marginTop: '16px' } }), canvas, el('p', { class: 'field-hint', text: note })];
}

// What each output channel of this block lights up on, for one test image.
function featureView(layer, node) {
  const ds = trained.ds;
  if (sampleIdx === null || sampleIdx >= ds.test.n) sampleIdx = Math.floor(Math.random() * ds.test.n);
  const model = trained.feature[node.id] || (trained.feature[node.id] = tf.model({ inputs: trainer.model.inputs, outputs: layer.sym }));
  const [C, H, W] = layer.shape;
  const maps = tf.tidy(() => {
    const s = ds.shape;
    const x = tf.tensor(batchX(ds, 'test', [sampleIdx], trained.normalize), [1, s[1], s[2], s[0]]);
    return model.predict(x).arraySync()[0]; // [H][W][C]
  });
  const show = Math.min(C, 32);
  const cols = Math.min(show, 8);
  const rows = Math.ceil(show / cols);
  const scale = Math.max(1, Math.floor(40 / Math.max(H, W)));
  const gap = 3;
  const canvas = el('canvas', { class: 'filters', width: cols * (W * scale + gap) - gap, height: rows * (H * scale + gap) - gap });
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const tmp = document.createElement('canvas');
  tmp.width = W; tmp.height = H;
  for (let c = 0; c < show; c++) {
    let lo = Infinity, hi = -Infinity;
    for (const r of maps) for (const v of r) { lo = Math.min(lo, v[c]); hi = Math.max(hi, v[c]); }
    const s = 255 / (hi - lo || 1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = (maps[y][x][c] - lo) * s;
      const o = (y * W + x) * 4;
      img.data[o] = v; img.data[o + 1] = v; img.data[o + 2] = v; img.data[o + 3] = 255;
    }
    tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, (c % cols) * (W * scale + gap), Math.floor(c / cols) * (H * scale + gap), W * scale, H * scale);
  }
  const pic = el('canvas', { class: 'filters sample', width: ds.shape[2], height: ds.shape[1] });
  drawSample(pic.getContext('2d'), ds, 'test', sampleIdx, 0, 0, 1);
  return [
    el('h3', { text: 'Feature maps', style: { marginTop: '16px' } }),
    el('div', { class: 'fm-head' }, pic,
      el('p', { class: 'field-hint', text: `What each of the ${C} channels coming out of this block lights up on, for this test image (a ${ds.classes[ds.test.y[sampleIdx]]}). Bright is high.` + (show < C ? ` Showing the first ${show}.` : '') })),
    canvas,
    el('button', { type: 'button', class: 'btn-quiet bordered', style: { marginTop: '8px' }, text: 'Another image', onclick: () => { sampleIdx = Math.floor(Math.random() * ds.test.n); renderInspectorInfo(); } }),
  ];
}

function renderSummary(pane) {
  const order = an.order;
  const show = state.showShapes;
  const rows = order.map((id, i) => {
    const n = nodeById(id);
    const def = BLOCK[n.type];
    const ok = an.status[id] === 'ok';
    return el('tr', { class: 'clickable' + (show && an.status[id] === 'error' ? ' bad' : ''), onclick: () => { select({ kind: 'node', id }); reveal(n); } },
      el('td', {}, el('span', { class: 'dot', style: { background: CATEGORY[def.cat].color } }), blockLabel(n)),
      show ? el('td', { class: 'mono', text: ok ? fmtShape(an.shapes[id]) : '—' }) : null,
      show ? el('td', { class: 'num', text: ok && def.count ? fmtInt(an.params[id]) : '' }) : null);
  });
  const loose = state.graph.nodes.filter((n) => an.status[n.id] === 'loose').length;
  add(pane,
    el('h2', { class: 'p-title', text: 'Model' }),
    el('p', { class: 'p-help', text: 'Click a block to edit it. Every shape leaves out the batch dimension N.' }),
    show ? null : el('p', { class: 'callout', text: 'Shape checking is off: shapes, parameter counts and shape mistakes are hidden, so you can work them out yourself. Switch it back on in the toolbar to check your answers.' }),
    an.problems.filter((t) => show || !/problem/.test(t)).map((t) => el('p', { class: 'callout err', text: t })),
    loose ? el('p', { class: 'callout', text: `${loose} block${loose > 1 ? 's aren\u2019t' : ' isn\u2019t'} connected to the Input and ${loose > 1 ? 'are' : 'is'} left out.` }) : null,
    order.length ? el('div', { class: 'p-section' },
      el('table', { class: 'summary' },
        el('thead', {}, el('tr', {}, el('th', { text: 'Layer' }), show ? el('th', { text: 'Output' }) : null, show ? el('th', { class: 'num', text: 'Params' }) : null)),
        el('tbody', {}, rows),
        show ? el('tfoot', {}, el('tr', {}, el('td', { text: 'Total' }), el('td', {}), el('td', { class: 'num', text: fmtInt(an.total) }))) : null)) : null,
    el('div', { class: 'p-section' },
      el('h3', { text: 'How to' }),
      el('ul', { class: 'p-help', style: { paddingLeft: '18px', margin: 0 } },
        el('li', { text: 'Drag blocks from the left. Drop one on a wire to insert it there.' }),
        el('li', { text: 'Click a block on the left to add it under the selected block.' }),
        el('li', { text: 'Connect blocks by dragging from the bottom dot of one to another.' }),
        el('li', { text: 'Delete removes the selected block or wire. Ctrl+Z undoes.' }),
        el('li', { text: 'Shift+click blocks, or Shift+drag a box, to select several. Then you can move them together, or make them a reusable block (like a ResNet block) that appears under My blocks.' }),
        el('li', { text: 'Scroll to move around, Ctrl+scroll or pinch to zoom.' }))),
  );
}

/* ------------------------------------------------------------------- data */

async function ensureDataset(id) {
  id = id || state.datasetId;
  if (loaded[id] && (id !== 'cifar10' || loaded[id].train.n >= state.cifarSize)) return loaded[id];
  const up = uploads.find((d) => d.id === id);
  if (up) return up;
  const info = BUILT_IN.find((d) => d.id === id);
  if (!info) return null;
  const key = id === 'cifar10' ? id + state.cifarSize : id;
  if (loading[key]) return loading[key].promise;
  const job = { progress: 0, error: null };
  loading[key] = job;
  job.promise = loadBuiltIn(info, (f) => { job.progress = f; updateProgress(); }, { size: state.cifarSize })
    .then((ds) => { loaded[id] = ds; delete loading[key]; if (state.tab === 'data') renderData(); if (state.tab === 'train') renderTrain(); return ds; })
    .catch((err) => { job.error = err.message; delete loading[key]; if (state.tab === 'data') renderData(); toast(err.message); throw err; });
  return job.promise;
}

function updateProgress() {
  for (const bar of document.querySelectorAll('[data-progress]')) {
    const job = loading[bar.dataset.progress];
    if (job) bar.firstChild.style.width = Math.round(job.progress * 100) + '%';
  }
}

function pickDataset(id) {
  state.datasetId = id;
  pendingCsv = null;
  changed(true);
  renderData();
  ensureDataset(id).catch(() => {});
}

function renderData() {
  const pane = $('#pane-data');
  const current = datasetInfo();
  const dsButton = (d, note) => el('button', {
    type: 'button', class: 'ds', 'aria-pressed': String(d.id === state.datasetId), onclick: () => pickDataset(d.id),
  }, el('span', { class: 'ds-name' }, d.name, el('small', { text: fmtShape(d.shape) })), el('span', { class: 'ds-note', text: note }));

  const details = el('div', { class: 'p-section' });
  fill(pane,
    el('h2', { class: 'p-title', text: 'Data' }),
    el('p', { class: 'p-help', text: 'Pick what to train on. The Input block takes this shape when “Match the dataset” is on.' }),
    el('div', { class: 'p-section' }, el('h3', { text: 'Built in' }), el('div', { class: 'ds-list' }, BUILT_IN.map((d) => dsButton(d, d.note)))),
    uploads.length ? el('div', { class: 'p-section' }, el('h3', { text: 'Yours' }), el('div', { class: 'ds-list' },
      uploads.map((d) => dsButton(d, `${d.classes.length} classes · ${fmtInt(d.train.n)} train · ${fmtInt(d.test.n)} test`)))) : null,
    details,
    renderUploadSection(),
  );

  if (!current) return;
  const ds = loaded[current.id] || uploads.find((d) => d.id === current.id);
  const key = current.id === 'cifar10' ? current.id + state.cifarSize : current.id;
  details.append(el('h3', { text: current.name }));
  if (current.id === 'cifar10') {
    details.append(el('label', { class: 'field' }, el('span', { class: 'field-label', text: 'Training images to load' }),
      el('select', {
        onchange: (e) => { state.cifarSize = +e.target.value; save(); renderData(); ensureDataset().catch(() => {}); },
      }, current.sizes.map((n) => el('option', { value: n, selected: n === state.cifarSize, text: `${fmtInt(n)} (${Math.round(n / 10000 * 23)} MB)` }))),
      el('small', { class: 'field-hint', text: 'Each 10,000 images is a 23 MB download. The 10,000 test images are always loaded.' })));
  }
  if (loading[key]) {
    details.append(el('p', { class: 'p-help', text: 'Downloading…' }), el('div', { class: 'progress', 'data-progress': key }, el('i')));
    updateProgress();
    return;
  }
  if (!ds || (current.id === 'cifar10' && ds.train.n < state.cifarSize)) {
    details.append(el('button', { type: 'button', class: 'btn-quiet bordered', text: 'Load ' + current.name, onclick: () => { ensureDataset().catch(() => {}); renderData(); } }));
    return;
  }
  const facts = el('dl', { class: 'facts' });
  const fact = (k, v) => facts.append(el('dt', { text: k }), el('dd', { text: v }));
  fact('Sample', fmtShape(ds.shape));
  fact('Classes', String(ds.classes.length));
  fact('Training', fmtInt(ds.train.n));
  fact('Test', fmtInt(ds.test.n));
  if (ds.skipped) fact('Skipped', fmtInt(ds.skipped) + ' unreadable');
  details.append(facts);

  if (ds.kind === 'image') {
    details.append(el('label', { class: 'check', style: { marginTop: '12px' } },
      el('input', { type: 'checkbox', checked: state.normalize, onchange: (e) => { state.normalize = e.target.checked; save(); } }),
      el('span', {}, 'Normalize each channel',
        el('small', { class: 'field-hint', text: `Pixels are scaled to 0–1, then (x − mean) / std with mean ${ds.mean.map((m) => m.toFixed(3)).join(', ')} and std ${ds.std.map((s) => s.toFixed(3)).join(', ')}, as transforms.Normalize does.` }))));
    const grid = el('div', { class: 'preds', style: { gridTemplateColumns: 'repeat(6, 1fr)', marginTop: '6px' } });
    const n = Math.min(24, ds.train.n);
    for (let k = 0; k < n; k++) {
      const i = Math.floor(Math.random() * ds.train.n);
      const c = el('canvas', { width: ds.shape[2], height: ds.shape[1] });
      drawSample(c.getContext('2d'), ds, 'train', i, 0, 0, 1);
      grid.append(el('div', { class: 'pred' }, c, el('b', { text: ds.classes[ds.train.y[i]] })));
    }
    details.append(el('div', { class: 'p-row', style: { justifyContent: 'space-between', marginTop: '10px' } },
      el('span', { class: 'p-h', style: { margin: 0 }, text: 'Random training samples' }),
      el('button', { type: 'button', class: 'btn-quiet', text: 'Shuffle', onclick: renderData })), grid);
  } else if (ds.generated) {
    details.append(el('p', { class: 'p-help', style: { marginTop: '10px' }, text: current.note }));
    if (ds.points) details.append(pointsView(ds));
    else details.append(sequencesView(ds));
  } else {
    details.append(el('p', { class: 'p-help', style: { marginTop: '10px' } },
      `Label: “${ds.label}”. ${ds.features.length} feature column${ds.features.length > 1 ? 's' : ''}, standardized to mean 0 and std 1.` +
      (ds.dropped.length ? ` Left out because they aren’t numbers: ${ds.dropped.join(', ')}.` : '')));
    details.append(el('p', { class: 'p-help', text: 'Classes: ' + ds.classes.slice(0, 20).join(', ') + (ds.classes.length > 20 ? '…' : '') }));
  }
  if (!ds.builtIn) {
    details.append(el('div', { class: 'p-row', style: { marginTop: '12px' } }, el('button', {
      type: 'button', class: 'btn-quiet bordered danger', text: 'Remove this dataset',
      onclick: () => { uploads.splice(uploads.indexOf(ds), 1); pickDataset('mnist'); },
    })));
  }
}

// The training points of a 2-feature dataset, coloured by class.
const CLASS_COLORS = ['#e2a65a', '#7fa7e8', '#93c47d', '#d98fc4', '#5fb8a6', '#e3a3a3', '#a99be6', '#cdb47c', '#68c2d6', '#9aaab8'];
function pointsView(ds) {
  const size = 280;
  const c = el('canvas', { class: 'points', width: size * 2, height: size * 2, style: { width: size + 'px', height: size + 'px' }, 'aria-label': `The ${fmtInt(ds.train.n)} training points, coloured by class` });
  const ctx = c.getContext('2d');
  const xs = ds.train.x;
  let lo = Infinity, hi = -Infinity;
  for (const v of xs) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const pad = (hi - lo) * 0.06;
  const at = (v) => ((v - lo + pad) / (hi - lo + 2 * pad)) * size * 2;
  for (let i = 0; i < ds.train.n; i++) {
    ctx.fillStyle = CLASS_COLORS[ds.train.y[i] % CLASS_COLORS.length];
    ctx.beginPath();
    ctx.arc(at(xs[2 * i]), size * 2 - at(xs[2 * i + 1]), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return el('div', { class: 'p-section' },
    el('div', { class: 'points-wrap' }, c),
    el('p', { class: 'legend' }, ds.classes.map((name, k) => el('span', {}, el('i', { style: { background: CLASS_COLORS[k] } }), name))));
}
// A few sequences of a token dataset, with their labels.
function sequencesView(ds) {
  const L = ds.shape[0];
  const rows = [];
  for (let k = 0; k < 8; k++) {
    const i = Math.floor(Math.random() * ds.train.n);
    const toks = Array.from(ds.train.x.subarray(i * L, i * L + L), (v) => (ds.symbols ? ds.symbols[v] : String(v)));
    rows.push(el('tr', {}, el('td', { class: 'seq', text: toks.join(ds.symbols ? '' : ' ') }), el('td', { text: ds.classes[ds.train.y[i]] })));
  }
  return el('div', { class: 'p-section' },
    el('p', { class: 'p-help', text: `Each sample is ${L} token numbers (from 0 to ${ds.tokens - 1}${ds.symbols ? `: ${ds.symbols.map((t, i) => `${i} is ${t}`).join(', ')}` : ''}). An Embedding block with at least ${ds.tokens} tokens turns them into vectors.` }),
    el('table', { class: 'summary seq-table' }, el('thead', {}, el('tr', {}, el('th', { text: 'Sequence' }), el('th', { text: 'Label' }))), el('tbody', {}, rows)),
    el('div', { class: 'p-row', style: { marginTop: '8px' } }, el('button', { type: 'button', class: 'btn-quiet', text: 'Shuffle', onclick: renderData })));
}

const uploadOpts = { size: 32, color: 'rgb', testPct: 20 };

function renderUploadSection() {
  const sec = el('div', { class: 'p-section' }, el('h3', { text: 'Use your own data' }));
  if (pendingCsv) {
    const { csv, name } = pendingCsv;
    const labelSel = el('select', { id: 'csv-label' }, csv.header.map((h, i) => el('option', { value: i, selected: i === csv.labelGuess, text: h })));
    const preview = el('div', { class: 'table-preview' }, el('table', {},
      el('tr', {}, csv.header.map((h) => el('th', { text: h }))),
      csv.rows.slice(0, 5).map((r) => el('tr', {}, csv.header.map((_, i) => el('td', { text: r[i] ?? '' }))))));
    sec.append(
      el('p', { class: 'p-help', text: `${name}: ${fmtInt(csv.rows.length)} rows, ${csv.header.length} columns.` }),
      el('label', { class: 'field', style: { marginTop: '10px' } }, el('span', { class: 'field-label', text: 'Which column is the label?' }), labelSel),
      preview,
      el('div', { class: 'p-row', style: { marginTop: '12px' } },
        el('button', { type: 'button', class: 'btn-small', text: 'Use this data', onclick: () => {
          try {
            const ds = tableFromCsv(csv, +labelSel.value, { testPct: uploadOpts.testPct, name, fileName: pendingCsv.fileName });
            uploads.push(ds);
            pendingCsv = null;
            pickDataset(ds.id);
            toast(`${name}: ${ds.features.length} features, ${ds.classes.length} classes.`);
          } catch (err) { toast(err.message); }
        } }),
        el('button', { type: 'button', class: 'btn-quiet', text: 'Cancel', onclick: () => { pendingCsv = null; renderData(); } })));
    return sec;
  }
  const folderInput = el('input', { type: 'file', hidden: true, webkitdirectory: true, multiple: true, onchange: (e) => {
    const files = [...e.target.files].map((f) => ({ file: f, path: f.webkitRelativePath || f.name }));
    e.target.value = '';
    useImageFiles(files);
  } });
  const csvInput = el('input', { type: 'file', hidden: true, accept: '.csv,text/csv', onchange: (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) useCsvFile(f);
  } });
  const opt = (label, node) => el('label', { class: 'field' }, el('span', { class: 'field-label', text: label }), node);
  const zone = el('div', { class: 'dropzone', text: 'Or drop a folder or a .csv file here' });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', async (e) => {
    e.preventDefault();
    zone.classList.remove('over');
    const items = [...(e.dataTransfer.items || [])];
    const entries = items.map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    const csv = [...e.dataTransfer.files].find((f) => /\.csv$/i.test(f.name));
    if (csv && !entries.some((en) => en.isDirectory)) { useCsvFile(csv); return; }
    const files = [];
    for (const en of entries) await walkEntry(en, '', files);
    useImageFiles(files);
  });
  sec.append(
    el('p', { class: 'p-help', text: 'Images: a folder with one subfolder per class (pets/cat/…, pets/dog/…). Subfolders named train and test are used as the split. Tables: a .csv with one row per sample and a label column. Your files stay in this browser.' }),
    el('div', { class: 'fields-2', style: { marginTop: '12px' } },
      opt('Image size', el('select', { onchange: (e) => { uploadOpts.size = +e.target.value; } }, [16, 28, 32, 48, 64].map((s) => el('option', { value: s, selected: s === uploadOpts.size, text: `${s} × ${s}` })))),
      opt('Colour', el('select', { onchange: (e) => { uploadOpts.color = e.target.value; } }, el('option', { value: 'rgb', selected: uploadOpts.color === 'rgb', text: 'RGB (3 channels)' }), el('option', { value: 'gray', selected: uploadOpts.color === 'gray', text: 'Grayscale (1)' })))),
    opt('Test split (%)', el('input', { type: 'number', min: 5, max: 50, value: uploadOpts.testPct, onchange: (e) => { uploadOpts.testPct = Math.min(50, Math.max(5, +e.target.value || 20)); e.target.value = uploadOpts.testPct; } })),
    el('div', { class: 'p-row' },
      el('button', { type: 'button', class: 'btn-quiet bordered', text: 'Image folder…', onclick: () => folderInput.click() }),
      el('button', { type: 'button', class: 'btn-quiet bordered', text: 'CSV file…', onclick: () => csvInput.click() }),
      folderInput, csvInput),
    zone,
    el('div', { id: 'upload-status' }),
  );
  return sec;
}

function walkEntry(entry, prefix, out) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entry.file((f) => { out.push({ file: f, path: prefix + entry.name }); resolve(); }, () => resolve());
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const all = [];
      const readMore = () => reader.readEntries(async (batch) => {
        if (!batch.length) {
          for (const child of all) await walkEntry(child, prefix + entry.name + '/', out);
          resolve();
        } else { all.push(...batch); readMore(); }
      }, () => resolve());
      readMore();
    } else resolve();
  });
}

async function useImageFiles(files) {
  const status = $('#upload-status');
  const root = files.length ? files[0].path.split('/')[0] : 'My images';
  const bar = el('div', { class: 'progress' }, el('i'));
  status && fill(status, el('p', { class: 'p-help', style: { marginTop: '10px' }, text: `Reading ${fmtInt(files.length)} files…` }), bar);
  try {
    const ds = await imagesFromFiles(files, Object.assign({ name: root }, uploadOpts), (f) => { bar.firstChild.style.width = Math.round(f * 100) + '%'; });
    uploads.push(ds);
    pickDataset(ds.id);
    toast(`${ds.name}: ${fmtInt(ds.train.n + ds.test.n)} images in ${ds.classes.length} classes.`);
  } catch (err) {
    status && status.replaceChildren(el('p', { class: 'callout err', text: err.message }));
  }
}

async function useCsvFile(file) {
  if (file.size > 150e6) { toast('That CSV is over 150 MB. Use a smaller file.'); return; }
  try {
    const csv = parseCsv(await file.text());
    pendingCsv = { csv, name: file.name.replace(/\.csv$/i, ''), fileName: file.name };
    renderData();
  } catch (err) {
    toast(err.message);
  }
}

/* ------------------------------------------------------------------ train */

function renderTrain() {
  const pane = $('#pane-train');
  const t = state.train;
  const running = trainer.running;
  const opt = (label, node, hint) => el('label', { class: 'field' }, el('span', { class: 'field-label', text: label }), node, hint ? el('small', { class: 'field-hint', text: hint }) : null);
  const set = (k, parse) => (e) => { const v = parse(e.target.value); if (v !== null) { t[k] = v; save(); renderChallenge(); } };
  fill(pane,
    el('h2', { class: 'p-title', text: 'Train' }),
    el('p', { class: 'p-help', text: 'Trains the model in this browser. Each run starts from new random weights, unless you choose to start from the last run’s (More options).' }),
    el('div', { id: 'train-checks' }),
    el('div', { class: 'p-section' },
      el('div', { class: 'fields-2' },
        opt('Optimizer', el('select', { disabled: running, onchange: (e) => { t.optimizer = e.target.value; t.lr = OPTIMIZERS[t.optimizer].lr; save(); renderTrain(); renderChallenge(); } },
          Object.entries(OPTIMIZERS).map(([k, o]) => el('option', { value: k, selected: k === t.optimizer, text: o.label })))),
        opt('Learning rate', el('input', { type: 'number', step: 'any', min: 0.00001, max: 5, value: t.lr, disabled: running, onchange: set('lr', (v) => (+v > 0 && +v <= 5 ? +v : null)) })),
        opt('Batch size', el('select', { disabled: running, onchange: set('batchSize', Number) }, [16, 32, 64, 128, 256, 512].map((b) => el('option', { value: b, selected: b === t.batchSize, text: b })))),
        opt('Epochs', el('input', { type: 'number', min: 1, max: 200, value: t.epochs, disabled: running, onchange: set('epochs', (v) => (+v >= 1 ? Math.min(200, Math.round(+v)) : null)) }))),
      opt('Loss function', el('select', { disabled: running, onchange: (e) => { t.loss = e.target.value; save(); renderTrain(); } },
        Object.entries(LOSSES).map(([k, L]) => el('option', { value: k, selected: k === t.loss, text: L.label }))),
      LOSSES[t.loss].help),
      LOSSES[t.loss].param ? opt(LOSSES[t.loss].param.label, el('input', {
        type: 'number', min: LOSSES[t.loss].param.min, max: LOSSES[t.loss].param.max, step: LOSSES[t.loss].param.step,
        value: t[LOSSES[t.loss].param.key], disabled: running,
        onchange: (e) => {
          const q = LOSSES[t.loss].param;
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v >= q.min && v <= q.max) { t[q.key] = v; save(); } else e.target.value = t[q.key];
        },
      })) : null,
      opt('Training samples per epoch', el('select', { disabled: running, onchange: set('limit', Number) },
        [[0, 'All of them'], [20000, '20,000'], [10000, '10,000'], [5000, '5,000'], [2000, '2,000'], [1000, '1,000']].map(([v, l]) => el('option', { value: v, selected: v === t.limit, text: l }))),
      'Fewer samples train faster, which helps while you experiment. Testing then uses about as many test samples.'),
      el('label', { class: 'check' },
        el('input', { type: 'checkbox', checked: t.earlyStop, disabled: running, onchange: (e) => { t.earlyStop = e.target.checked; save(); renderTrain(); } }),
        el('span', {}, 'Stop early when it stops improving',
          el('small', { class: 'field-hint', text: 'Ends training once the test loss hasn’t gone down for a few epochs in a row, and keeps the weights from the best epoch.' }))),
      t.earlyStop ? opt('Epochs to wait without improvement', el('input', {
        type: 'number', min: 1, max: 20, value: t.patience, disabled: running,
        onchange: set('patience', (v) => (+v >= 1 ? Math.min(20, Math.round(+v)) : null)),
      }), 'Called “patience”. With more epochs to wait, a slow patch is less likely to end training too soon.') : null,
      moreOptions(running, opt, set)),
    el('div', { class: 'p-row' },
      running
        ? el('button', { type: 'button', class: 'btn danger', id: 'stop-btn', text: 'Stop training', onclick: (e) => {
          trainer.stop();
          e.target.disabled = true;
          e.target.textContent = 'Stopping…';
        } })
        : el('button', { type: 'button', class: 'btn', id: 'train-btn', text: trainView ? 'Train again' : 'Train', onclick: startTraining }),
      !running && trainView && trainView.done === 'stopped' && trainer.trainModel
        ? el('button', { type: 'button', class: 'btn-quiet bordered', text: 'Test the model as it is', onclick: testNow })
        : null,
      el('button', {
        type: 'button', class: 'btn-quiet bordered', text: 'Python script', title: 'The whole process as Python code, to run in Google Colab',
        onclick: () => showCode('script'),
      })),
    el('p', { class: 'status-line', id: 'train-status' }),
    el('div', { id: 'train-results' }),
    el('div', { id: 'train-history' }),
  );
  renderTrainChecks();
  renderTrainResults();
  renderHistory();
}

// Schedules, weight decay, clipping, augmentation and starting from the last run: open when any is in use.
function moreOptions(running, opt, set) {
  const t = state.train;
  const ds = datasetInfo();
  const images = ds && ds.shape.length === 3;
  const used = t.schedule !== 'constant' || t.weightDecay || t.clip || t.augFlip || t.augShift || t.warm;
  const frozen = state.graph.nodes.filter((n) => n.frozen).length;
  return el('details', { class: 'more-train p-section', open: !!used || moreOpen, ontoggle: (e) => { moreOpen = e.target.open; } },
    el('summary', { text: 'More options' + (used ? ' (in use)' : '') }),
    opt('Learning-rate schedule', el('select', { disabled: running, onchange: (e) => { t.schedule = e.target.value; save(); } },
      Object.entries(SCHEDULES).map(([k, v]) => el('option', { value: k, selected: k === t.schedule, text: v.label }))),
    'Changes the learning rate during training, step by step. Lowering it at the end usually gives a better final model.'),
    el('div', { class: 'fields-2' },
      opt('Weight decay', el('input', { type: 'number', min: 0, max: 1, step: 'any', value: t.weightDecay, disabled: running, onchange: set('weightDecay', (v) => (+v >= 0 && +v <= 1 ? +v : null)) }),
        'Shrinks the weights a little each step (like AdamW). 0.01 to 0.1 is common; 0 is off.'),
      opt('Gradient clipping', el('input', { type: 'number', min: 0, max: 100, step: 'any', value: t.clip, disabled: running, onchange: set('clip', (v) => (+v >= 0 && +v <= 100 ? +v : null)) }),
        'Largest total size (norm) of the gradients; 1 is common for LSTMs and Transformers. 0 is off.')),
    images ? el('div', { class: 'p-section' },
      el('span', { class: 'field-label', text: 'Data augmentation (training images only)' }),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.augFlip, disabled: running, onchange: (e) => { t.augFlip = e.target.checked; save(); } }),
        el('span', {}, 'Flip left–right at random', el('small', { class: 'field-hint', text: 'Good for photos (CIFAR-10); not for digits, where a flipped 2 isn’t a 2.' }))),
      opt('Shift by up to', el('select', { disabled: running, onchange: set('augShift', Number) }, [0, 1, 2, 3, 4].map((v) => el('option', { value: v, selected: v === t.augShift, text: v ? `${v} pixel${v > 1 ? 's' : ''}` : 'No shifting' }))),
        'Moves each image a few pixels at random, so the model learns that the object’s position doesn’t matter.')) : null,
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.warm, disabled: running, onchange: (e) => { t.warm = e.target.checked; save(); } }),
      el('span', {}, 'Start from the last run’s weights',
        el('small', { class: 'field-hint', text: 'Blocks that haven’t changed since the last run keep what they learned; new or changed ones start fresh. Train on one dataset, switch to another, change the last Linear, and fine-tune: that’s transfer learning.' +
          (frozen ? ` ${frozen} block${frozen > 1 ? 's are' : ' is'} frozen and won’t change.` : ' Freeze blocks in the Block tab to keep them as they are.') }))));
}
let moreOpen = false;

function trainChecks(ds) {
  const checks = checkModel(state.graph, an, ds, state.train.loss);
  if (!state.showShapes) {
    for (const c of checks) {
      if (c.text.startsWith('Fix the blocks marked in red')) c.text = 'Some blocks have shape mistakes. Switch on Shape checking in the toolbar to see which.';
    }
  }
  return checks;
}

function renderTrainChecks() {
  const box = $('#train-checks');
  if (!box) return;
  const ds = loaded[state.datasetId] || uploads.find((d) => d.id === state.datasetId) || datasetInfo();
  const checks = trainChecks(ds);
  box.replaceChildren(...checks.map((c) => el('p', { class: 'callout ' + (c.level === 'error' ? 'err' : 'warn'), text: c.text })));
  const btn = $('#train-btn');
  if (btn) btn.disabled = checks.some((c) => c.level === 'error');
}

async function startTraining() {
  const btn = $('#train-btn');
  btn.disabled = true;
  const status = $('#train-status');
  let ds;
  try {
    status.textContent = 'Loading the dataset…';
    ds = await ensureDataset();
  } catch (e) {
    status.textContent = 'Couldn\u2019t load the dataset: ' + e.message;
    btn.disabled = false;
    return;
  }
  const checks = trainChecks(ds);
  if (checks.some((c) => c.level === 'error')) { renderTrain(); return; }
  const backend = await ensureBackend();
  trainView = { ds, backend, batches: [], epochs: [], latest: null, done: null, best: null, epochsTotal: state.train.epochs, started: Date.now() };
  trained = null; // the last model is replaced by this run
  const graph = JSON.parse(JSON.stringify(state.graph));
  const analysis = analyze(graph, ds.shape);
  const runSettings = Object.assign({ normalize: state.normalize }, state.train);
  const runChallenge = state.challenge;
  if (runChallenge) { challengeRun = { running: true }; renderChallenge(); }
  // Smoothed with a bias-corrected moving average, so early values aren't pulled toward zero.
  let ema = 0;
  let emaAcc = 0;
  let nb = 0;
  let lastDraw = 0;
  try {
    const run = trainer.run({
      graph, an: analysis, ds, optimizer: state.train.optimizer, lr: state.train.lr, batchSize: state.train.batchSize,
      epochs: state.train.epochs, limit: state.train.limit, testLimit: testCount(ds), normalize: state.normalize,
      patience: state.train.earlyStop ? state.train.patience : 0,
      loss: state.train.loss, lossOptions: lossOptions(state.train),
      schedule: state.train.schedule, weightDecay: state.train.weightDecay, clip: state.train.clip,
      augFlip: state.train.augFlip, augShift: state.train.augShift, warm: state.train.warm,
    }, {
      warm: (copied, total) => {
        trainView.warm = { copied, total };
        toast(copied ? `Started from the last run’s weights: ${copied} of ${total} blocks with weights kept what they learned.` : 'No block matches the last run, so every block starts fresh.');
      },
      batch: (b) => {
        nb++;
        ema = ema * 0.95 + b.loss * 0.05;
        emaAcc = emaAcc * 0.95 + b.acc * 0.05;
        const fix = 1 - 0.95 ** nb;
        const x = b.epoch - 1 + b.step / b.steps;
        trainView.batches.push([x, ema / fix, emaAcc / fix]);
        trainView.latest = Object.assign({}, b, { loss: ema / fix, acc: emaAcc / fix });
        const now = performance.now();
        if (now - lastDraw > 120) { lastDraw = now; updateTrainLive(); }
      },
      testing: (epoch) => {
        const st = $('#train-status');
        if (st) st.textContent = `Epoch ${epoch} done. Checking accuracy on ${fmtInt(testCount(ds))} test samples…`;
      },
      epoch: (ev) => {
        trainView.epochs.push(ev);
        renderTrainResults();
      },
      done: (reason, best) => {
        trainView.done = reason;
        trainView.best = best;
      },
    });
    renderTrain(); // the run has started, so this shows Stop
    await run;
  } catch (err) {
    trainView.done = 'error';
    trainView.error = err.message;
  }
  recordRun(trainView, graph, analysis);
  if (trainer.model && trainer.model.builderSym && trainView.epochs.length) {
    trained = { graph, analysis, ds, normalize: runSettings.normalize, feature: {} };
    if (state.sel && state.sel.kind === 'node') renderInspectorInfo();
  }
  renderTrain();
  if (runChallenge && runChallenge === state.challenge) await checkChallengeRun(trainView, graph, analysis, runSettings);
}

// After Stop: test the weights as they are, partway through an epoch.
async function testNow(e) {
  const v = trainView;
  e.target.disabled = true;
  const st = $('#train-status');
  st.textContent = `Checking accuracy on ${fmtInt(testCount(v.ds))} test samples…`;
  const x = v.batches.length ? v.batches.at(-1)[0] : 0;
  const result = await trainer.evaluate(v.ds, state.normalize, testCount(v.ds));
  v.epochs.push(Object.assign({ epoch: x, partial: true }, result));
  v.done = 'tested';
  if (v.runId) updateRun(v);
  renderTrain();
}

// Quick runs (a sample limit is set) test on fewer images too, so each epoch stays quick.
function testCount(ds) {
  const lim = state.train.limit;
  return lim ? Math.min(ds.test.n, Math.max(1000, lim)) : ds.test.n;
}

function updateTrainLive() {
  const v = trainView;
  const status = $('#train-status');
  if (!v || !status) return;
  if (v.latest && trainer.running) {
    const b = v.latest;
    status.textContent = `Epoch ${b.epoch} of ${v.epochsTotal} · batch ${fmtInt(b.step)} of ${fmtInt(b.steps)} · ${fmtInt(Math.round(b.rate))} samples/s · ${v.backend === 'webgl' ? 'GPU (WebGL)' : v.backend.toUpperCase()}`;
  }
  const sl = $('#stat-loss');
  if (sl && v.latest) {
    sl.textContent = v.latest.loss.toFixed(3);
    $('#stat-acc').textContent = pct(v.latest.acc);
  }
  drawCharts();
}

function renderTrainResults() {
  const box = $('#train-results');
  if (!box) return;
  const v = trainView;
  if (!v) { box.replaceChildren(); return; }
  const lastEpoch = v.epochs.at(-1);
  // Once early stopping has put back the best weights, show that epoch's results.
  const kept = v.best && !trainer.running && v.done !== 'tested' ? v.epochs.find((e) => e.epoch === v.best.epoch) : null;
  const shownTest = kept || lastEpoch;
  const status = $('#train-status');
  if (!trainer.running && status) {
    if (v.done === 'error') status.textContent = 'Training stopped with an error: ' + v.error;
    else if (v.done === 'diverged') status.textContent = 'The loss became infinite (NaN), so training stopped. Try a smaller learning rate.';
    else if (v.done === 'stopped') status.textContent = `Stopped after ${v.epochs.length} full epoch${v.epochs.length === 1 ? '' : 's'}.` + (v.best ? ` Kept the weights from epoch ${v.best.epoch}, the best one.` : ' The weights are kept as they were when you stopped.');
    else if (v.done === 'tested') status.textContent = `Stopped partway, then tested the weights as they were (${pct(lastEpoch.testAcc)}).`;
    else if (v.done === 'plateau') status.textContent = `Stopped early at epoch ${v.epochs.length}: the test loss hadn’t improved for ${state.train.patience} epoch${state.train.patience === 1 ? '' : 's'}. Kept the weights from epoch ${v.best.epoch}, the best one.`;
    else if (v.done === 'finished') status.textContent = `Finished ${v.epochs.length} epoch${v.epochs.length === 1 ? '' : 's'} on ${v.ds.name}.` +
      (v.best && v.best.epoch !== v.epochs.length ? ` Kept the weights from epoch ${v.best.epoch}, which had the lowest test loss.` : '');
  }
  const kids = [
    el('div', { class: 'stats p-section' },
      el('div', { class: 'stat' }, el('b', { id: 'stat-loss', text: v.latest ? v.latest.loss.toFixed(3) : '–' }), el('span', { text: 'Train loss' })),
      el('div', { class: 'stat' }, el('b', { id: 'stat-acc', text: v.latest ? pct(v.latest.acc) : '–' }), el('span', { text: 'Train accuracy' })),
      el('div', { class: 'stat' }, el('b', { text: shownTest ? pct(shownTest.testAcc) : '–' }), el('span', { text: v.best && !trainer.running && v.done !== 'tested' ? `Test accuracy (epoch ${v.best.epoch})` : 'Test accuracy' }))),
    el('div', { class: 'p-section' }, el('h3', { text: 'Loss by epoch' }), el('canvas', { class: 'chart', id: 'chart-loss' }),
      el('div', { class: 'chart-legend' }, el('span', {}, el('i', { style: { background: '#e2a65a' } }), 'train (smoothed)'), el('span', {}, el('i', { style: { background: '#7fa7e8' } }), 'test, each epoch'))),
    el('div', { class: 'p-section' }, el('h3', { text: 'Accuracy by epoch' }), el('canvas', { class: 'chart', id: 'chart-acc' })),
  ];
  if (lastEpoch) {
    const preds = el('div', { class: 'preds', id: 'pred-grid' });
    kids.push(el('div', { class: 'p-section' },
      el('div', { class: 'p-row', style: { justifyContent: 'space-between' } }, el('span', { class: 'p-h', style: { margin: 0 }, text: 'Test predictions' }),
        el('button', { type: 'button', class: 'btn-quiet', text: 'More', onclick: () => fillPredictions(preds) })), preds));
    if (v.ds.classes.length <= 20) {
      kids.push(el('div', { class: 'p-section' }, el('h3', { text: 'Confusion matrix (test)' }), el('canvas', { class: 'confusion', id: 'confusion' }),
        el('p', { class: 'field-hint', text: 'Rows: true class. Columns: predicted. The diagonal is correct.' })));
    }
    box.replaceChildren(...kids);
    if (v.ds.kind === 'image') fillPredictions(preds); else preds.closest('.p-section').remove();
    if (v.ds.classes.length <= 20) drawConfusion($('#confusion'), shownTest.confusion, v.ds.classes);
  } else {
    box.replaceChildren(...kids);
  }
  drawCharts();
  updateTrainLive();
}

async function fillPredictions(grid) {
  const v = trainView;
  if (!v || !trainer.trainModel) return;
  const ds = v.ds;
  const idx = new Uint32Array(12).map(() => Math.floor(Math.random() * ds.test.n));
  const probs = await trainer.predict(ds, idx, state.normalize);
  if (!probs) return;
  grid.replaceChildren(...Array.from(idx, (i, k) => {
    const p = probs[k];
    const best = p.indexOf(Math.max(...p));
    const truth = ds.test.y[i];
    const c = el('canvas', { width: ds.shape[2], height: ds.shape[1] });
    drawSample(c.getContext('2d'), ds, 'test', i, 0, 0, 1);
    return el('div', { class: 'pred ' + (best === truth ? 'right' : 'wrong'), title: `True: ${ds.classes[truth]}` },
      c, el('b', { text: ds.classes[best] }), `${Math.round(p[best] * 100)}%`);
  }));
}

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300;
  const h = canvas.clientHeight || 150;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawCharts() {
  const v = trainView;
  if (!v) return;
  const xMax = Math.max(v.epochsTotal, 1);
  const lossCanvas = $('#chart-loss');
  const accCanvas = $('#chart-acc');
  if (lossCanvas) {
    const pts = v.batches.map(([x, l]) => [x, l]);
    const test = v.epochs.map((e) => [e.epoch, e.testLoss]);
    const yMax = Math.max(0.1, ...pts.map((p) => p[1]), ...test.map((p) => p[1]));
    lineChart(lossCanvas, [{ pts, color: '#e2a65a' }, { pts: test, color: '#7fa7e8', dots: true }], xMax, 0, yMax * 1.05, (y) => y.toFixed(y < 1 ? 2 : 1), v.best && v.best.epoch);
  }
  if (accCanvas) {
    const pts = v.batches.map(([x, , a]) => [x, a]);
    const test = v.epochs.map((e) => [e.epoch, e.testAcc]);
    lineChart(accCanvas, [{ pts, color: '#e2a65a' }, { pts: test, color: '#7fa7e8', dots: true }], xMax, 0, 1, (y) => Math.round(y * 100) + '%', v.best && v.best.epoch);
  }
}

// mark: an epoch to flag with a dashed line (the best one, under early stopping).
// A colour of the page's palette (css/builder.css), so charts follow the light or dark colours.
function cssColor(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function lineChart(canvas, series, xMax, yMin, yMax, fmt, mark) {
  const { ctx, w, h } = setupCanvas(canvas);
  const L = 38, R = 8, T = 8, B = 20;
  const X = (x) => L + (x / xMax) * (w - L - R);
  const Y = (y) => T + (1 - (y - yMin) / (yMax - yMin)) * (h - T - B);
  ctx.clearRect(0, 0, w, h);
  ctx.font = '10px ' + getComputedStyle(document.body).fontFamily;
  ctx.fillStyle = cssColor('--faint', '#66635c');
  ctx.strokeStyle = cssColor('--line', '#2b2a27');
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = yMin + (yMax - yMin) * i / 4;
    ctx.beginPath(); ctx.moveTo(L, Math.round(Y(y)) + 0.5); ctx.lineTo(w - R, Math.round(Y(y)) + 0.5); ctx.stroke();
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText(fmt(y), L - 6, Y(y));
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const stepX = Math.max(1, Math.ceil(xMax / 8));
  for (let x = 0; x <= xMax; x += stepX) ctx.fillText(String(x), X(x), h - B + 5);
  if (mark) {
    ctx.save();
    ctx.strokeStyle = cssColor('--ok', '#8fc78a');
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(Math.round(X(mark)) + 0.5, T); ctx.lineTo(Math.round(X(mark)) + 0.5, h - B); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = cssColor('--ok', '#8fc78a');
    ctx.textAlign = X(mark) > w - 40 ? 'right' : 'left'; ctx.textBaseline = 'top';
    ctx.fillText('best', X(mark) + (X(mark) > w - 40 ? -4 : 4), T + 2);
  }
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.stroke();
    if (s.dots) for (const [x, y] of s.pts) { ctx.beginPath(); ctx.arc(X(x), Y(y), 3.5, 0, Math.PI * 2); ctx.fill(); }
  }
}

function drawConfusion(canvas, m, classes) {
  const K = classes.length;
  const L = 70, T = 6;
  const cell = (canvas.clientWidth - L - 4) / K;
  canvas.style.height = Math.ceil(T + K * cell + 4) + 'px';
  const { ctx } = setupCanvas(canvas);
  ctx.font = `${Math.min(11, cell * 0.45)}px ` + getComputedStyle(document.body).fontFamily;
  for (let i = 0; i < K; i++) {
    const rowSum = m[i].reduce((a, b) => a + b, 0) || 1;
    for (let j = 0; j < K; j++) {
      const f = m[i][j] / rowSum;
      ctx.fillStyle = i === j ? `rgba(226,166,90,${0.08 + f * 0.92})` : `rgba(229,138,120,${f * 1.6})`;
      ctx.fillRect(L + j * cell + 0.5, T + i * cell + 0.5, cell - 1, cell - 1);
      if (cell > 18 && m[i][j]) {
        ctx.fillStyle = f > 0.5 ? '#121211' : cssColor('--ink-2', '#c3bfb6');
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(m[i][j]), L + (j + 0.5) * cell, T + (i + 0.5) * cell);
      }
    }
    ctx.fillStyle = cssColor('--muted', '#8e8a81');
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText(classes[i].slice(0, 11), L - 6, T + (i + 0.5) * cell);
  }
}

/* ---------------------------------------------------------- run history */

/*
  Every training run is saved (in this browser) with its model, settings and
  results, so runs can be compared and an earlier model loaded again.
*/
let history = [];
const compareSel = new Set();
const RUN_COLORS = ['#e2a65a', '#7fa7e8', '#93c47d', '#d98fc4'];

const TRAIN_DEFAULTS = JSON.stringify(state.train);
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
// Curve points [x, y…]; a y can be null (a loss that blew up, saved from NaN), which the charts already draw.
const points = (a, k) => (Array.isArray(a) ? a.filter((p) => Array.isArray(p) && p.length >= k && finite(p[0])
  && p.slice(1, k).every((y) => y === null || finite(y))) : []);

// A saved run as the history panel can draw it, or null when it's too damaged to show: one bad record
// would otherwise stop the whole panel, and Load would put its settings straight into training.
function cleanRun(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || !finite(r.time)) return null;
  const graph = sanitizeGraph(r.graph);
  const d = r.dataset;
  const res = r.result;
  if (!graph || !d || typeof d !== 'object' || typeof d.id !== 'string' || !r.settings || typeof r.settings !== 'object'
    || !res || typeof res !== 'object' || !r.curves || typeof r.curves !== 'object') return null;
  const n = finite(r.n) ? r.n : 0;
  const orNull = (x) => (finite(x) ? x : null);
  return {
    ...r, n, graph,
    name: typeof r.name === 'string' && r.name ? r.name : `Run ${n}`,
    seconds: finite(r.seconds) ? r.seconds : 0,
    params: finite(r.params) ? r.params : 0,
    arch: typeof r.arch === 'string' ? r.arch : archText(graph),
    dataset: { id: d.id, name: typeof d.name === 'string' ? d.name : d.id, train: finite(d.train) ? d.train : 0 },
    settings: Object.assign(readTrain(r.settings, JSON.parse(TRAIN_DEFAULTS)), { normalize: r.settings.normalize !== false }),
    curves: { train: points(r.curves.train, 2), test: points(r.curves.test, 3) },
    result: {
      reason: typeof res.reason === 'string' ? res.reason : null, epochs: finite(res.epochs) ? res.epochs : 0,
      testAcc: orNull(res.testAcc), testLoss: orNull(res.testLoss), bestEpoch: orNull(res.bestEpoch),
      trainLoss: orNull(res.trainLoss), trainAcc: orNull(res.trainAcc),
    },
  };
}

function loadHistory() {
  let text = null;
  try {
    text = localStorage.getItem(HISTORY_STORE);
    const raw = JSON.parse(text || '[]');
    const ids = new Set();
    history = (Array.isArray(raw) ? raw : []).map(cleanRun).filter((r) => r && !ids.has(r.id) && ids.add(r.id));
    if (!Array.isArray(raw) || history.length < raw.length) throw new Error('some runs dropped');
  } catch (e) {
    // Keep what couldn't be read aside, so the next save doesn't lose it for good.
    if (text) try { localStorage.setItem(HISTORY_STORE + '.unreadable', text); } catch (e2) { /* full or blocked */ }
  }
}
function saveHistory() {
  try { localStorage.setItem(HISTORY_STORE, JSON.stringify(history)); } catch (e) { /* full: keep it for this visit */ }
}

// A short description of a model: its main layers, and extras it uses.
function archText(graph) {
  graph = expandCustom(graph);
  const count = (t) => graph.nodes.filter((n) => n.type === t).length;
  const parts = [];
  for (const t of ['Conv2d', 'ConvTranspose2d', 'Linear']) { const c = count(t); if (c) parts.push(`${c} ${t}`); }
  const extras = ['BatchNorm', 'GroupNorm', 'LayerNorm', 'Dropout'].filter((t) => count(t));
  if (count('Add') || count('Concat')) extras.push('skip connections');
  return parts.join(', ') + (extras.length ? ' + ' + extras.join(', ') : '');
}

function settingsText(s) {
  const L = LOSSES[s.loss] || LOSSES.ce;
  const p = L.param && s[L.param.key] !== L.param.def ? ` (${L.param.label.toLowerCase()} ${s[L.param.key]})` : '';
  return `${OPTIMIZERS[s.optimizer].label} ${s.lr} · batch ${s.batchSize} · ${L.label.toLowerCase()}${p}`;
}

function recordRun(v, graph, analysis) {
  if (!v.epochs.length && !v.batches.length) return;
  const n = (history.reduce((m, r) => Math.max(m, r.n), 0) || 0) + 1;
  // Keep about 80 points of the training curve.
  const step = Math.max(1, Math.ceil(v.batches.length / 80));
  const run = {
    id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    n, name: `Run ${n}`, time: Date.now(), seconds: Math.round((Date.now() - v.started) / 1000),
    graph: JSON.parse(JSON.stringify(graph)), params: analysis.total, arch: archText(graph),
    dataset: { id: v.ds.id, name: v.ds.name, train: v.ds.train.n },
    settings: Object.assign({ normalize: state.normalize }, JSON.parse(JSON.stringify(state.train))),
    curves: {
      train: v.batches.filter((_, i) => i % step === 0 || i === v.batches.length - 1).map((b) => b.map((x) => +x.toFixed(4))),
      test: v.epochs.map((e) => [+e.epoch.toFixed(3), +e.testAcc.toFixed(4), +e.testLoss.toFixed(4)]),
    },
    result: runResult(v),
  };
  history.unshift(run);
  if (history.length > 40) history.length = 40;
  v.runId = run.id;
  saveHistory();
}

function runResult(v) {
  const kept = v.best ? v.epochs.find((e) => e.epoch === v.best.epoch) : null;
  const last = v.epochs.at(-1);
  const shown = v.done === 'tested' ? last : kept || last;
  return {
    reason: v.done, epochs: v.epochs.filter((e) => !e.partial).length,
    testAcc: shown ? +shown.testAcc.toFixed(4) : null, testLoss: shown ? +shown.testLoss.toFixed(4) : null,
    bestEpoch: v.best ? v.best.epoch : null,
    trainLoss: v.latest ? +v.latest.loss.toFixed(4) : null, trainAcc: v.latest ? +v.latest.acc.toFixed(4) : null,
  };
}

function updateRun(v) {
  const r = history.find((x) => x.id === v.runId);
  if (!r) return;
  r.result = runResult(v);
  r.curves.test = v.epochs.map((e) => [+e.epoch.toFixed(3), +e.testAcc.toFixed(4), +e.testLoss.toFixed(4)]);
  saveHistory();
}

function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

function loadRun(r) {
  if (trainer.running) { toast('Stop training before loading another model.'); return; }
  checkpoint();
  state.graph = sanitizeGraph(r.graph);
  const s = r.settings;
  for (const k of Object.keys(state.train)) if (k in s) state.train[k] = s[k];
  state.normalize = s.normalize !== false;
  if (BUILT_IN.some((d) => d.id === r.dataset.id)) {
    state.datasetId = r.dataset.id;
    if (r.dataset.id === 'cifar10' && [10000, 20000, 30000, 40000, 50000].includes(r.dataset.train)) state.cifarSize = r.dataset.train;
  } else if (!uploads.some((d) => d.id === r.dataset.id)) {
    toast(`${r.name} used your own data (${r.dataset.name}), which isn’t loaded now. Loaded the model and settings.`);
  }
  state.sel = null;
  changed(true);
  fitView();
  renderTrain();
  toast(`Loaded the model and settings from ${r.name}. Undo brings back your model.`);
}

function renderHistory() {
  const box = $('#train-history');
  if (!box) return;
  for (const id of [...compareSel]) if (!history.some((r) => r.id === id)) compareSel.delete(id);
  if (!history.length) { box.replaceChildren(); return; }
  const best = history.reduce((b, r) => (r.result.testAcc !== null && (!b || r.result.testAcc > b.result.testAcc) ? r : b), null);
  const chosen = history.filter((r) => compareSel.has(r.id));
  const colorOf = (r) => RUN_COLORS[chosen.indexOf(r)];
  const cards = history.map((r) => {
    const picked = compareSel.has(r.id);
    const res = r.result;
    const ended = { stopped: 'stopped', tested: 'stopped', plateau: 'stopped early', diverged: 'loss blew up', error: 'error' }[res.reason];
    return el('div', { class: 'run' + (picked ? ' picked' : ''), style: picked ? { '--run': colorOf(r) } : null },
      el('label', { class: 'run-pick', title: 'Compare this run' },
        el('input', {
          type: 'checkbox', checked: picked, 'aria-label': `Compare ${r.name}`,
          onchange: (e) => {
            if (e.target.checked) {
              if (compareSel.size >= RUN_COLORS.length) { e.target.checked = false; toast(`Compare up to ${RUN_COLORS.length} runs at a time.`); return; }
              compareSel.add(r.id);
            } else compareSel.delete(r.id);
            renderHistory();
          },
        })),
      el('div', { class: 'run-body' },
        el('div', { class: 'run-top' },
          el('b', { text: r.name }),
          el('span', { class: 'run-acc', text: res.testAcc !== null ? pct(res.testAcc) : '–' }),
          r === best && history.length > 1 ? el('span', { class: 'run-best', text: 'best' }) : null,
          el('span', { class: 'run-time', text: timeAgo(r.time) })),
        el('div', { class: 'run-line', text: `${r.arch || 'model'} · ${compact(r.params)} params` }),
        el('div', { class: 'run-line', text: `${r.dataset.name} · ${settingsText(r.settings)} · ${res.epochs} epoch${res.epochs === 1 ? '' : 's'}${ended ? ' (' + ended + ')' : ''}` })),
      el('div', { class: 'run-actions' },
        el('button', { type: 'button', class: 'btn-quiet', text: 'Load', title: 'Put this model and its settings back', onclick: () => loadRun(r) }),
        el('button', {
          type: 'button', class: 'btn-quiet', 'aria-label': `Delete ${r.name}`, title: 'Delete', text: '×',
          onclick: () => { history = history.filter((x) => x !== r); compareSel.delete(r.id); saveHistory(); renderHistory(); },
        })));
  });
  fill(box,
    el('div', { class: 'p-section' },
      el('div', { class: 'p-row', style: { justifyContent: 'space-between' } },
        el('span', { class: 'p-h', style: { margin: 0 }, text: `History (${history.length})` }),
        el('button', { type: 'button', class: 'btn-quiet', text: 'Clear', onclick: () => {
          if (!confirm('Delete all saved runs? This can\u2019t be undone.')) return;
          history = []; compareSel.clear(); saveHistory(); renderHistory();
        } })),
      el('p', { class: 'field-hint', style: { margin: '0 0 8px' }, text: 'Tick two or more runs to compare them. Saved in this browser.' }),
      chosen.length >= 2 ? renderComparison(chosen, colorOf) : null,
      el('div', { class: 'runs' }, cards)));
  if (chosen.length >= 2) drawComparison(chosen, colorOf);
}

function renderComparison(runs, colorOf) {
  // Only the things that differ between the chosen runs.
  const fields = [
    ['Model', (r) => r.arch],
    ['Parameters', (r) => fmtInt(r.params)],
    ['Dataset', (r) => `${r.dataset.name} (${fmtInt(r.dataset.train)})`],
    ['Optimizer', (r) => OPTIMIZERS[r.settings.optimizer].label],
    ['Learning rate', (r) => String(r.settings.lr)],
    ['Batch size', (r) => String(r.settings.batchSize)],
    ['Epochs run', (r) => String(r.result.epochs)],
    ['Samples / epoch', (r) => (r.settings.limit ? fmtInt(r.settings.limit) : 'all')],
    ['Loss', (r) => {
      const L = LOSSES[r.settings.loss] || LOSSES.ce;
      return L.label + (L.param ? ` (${r.settings[L.param.key]})` : '');
    }],
    ['Normalize', (r) => (r.settings.normalize === false ? 'off' : 'on')],
    ['Early stopping', (r) => (r.settings.earlyStop ? `wait ${r.settings.patience}` : 'off')],
    ['Layers', (r) => {
      const g = r.graph;
      return String(g.nodes.length);
    }],
  ];
  const sameModel = runs.every((r) => JSON.stringify(stripPositions(r.graph)) === JSON.stringify(stripPositions(runs[0].graph)));
  const rows = fields.filter(([label, f]) => new Set(runs.map(f)).size > 1);
  const head = el('tr', {}, el('th', {}), runs.map((r) => el('th', { style: { color: colorOf(r) }, text: r.name })));
  const resultRow = el('tr', { class: 'res' }, el('td', { text: 'Test accuracy' }), runs.map((r) => el('td', { text: r.result.testAcc !== null ? pct(r.result.testAcc) : '–' })));
  const lossRow = el('tr', {}, el('td', { text: 'Test loss' }), runs.map((r) => el('td', { text: r.result.testLoss !== null ? r.result.testLoss.toFixed(3) : '–' })));
  return el('div', { class: 'compare' },
    el('h3', { class: 'p-h', text: 'Test accuracy by epoch' }),
    el('canvas', { class: 'chart', id: 'cmp-acc' }),
    el('h3', { class: 'p-h', style: { marginTop: '10px' }, text: 'Training loss by epoch' }),
    el('canvas', { class: 'chart', id: 'cmp-loss' }),
    el('div', { class: 'chart-legend' }, runs.map((r) => el('span', {}, el('i', { style: { background: colorOf(r) } }), r.name))),
    el('h3', { class: 'p-h', style: { marginTop: '12px' }, text: 'What\u2019s different' }),
    el('div', { class: 'table-scroll' }, el('table', { class: 'summary cmp-table' },
      el('thead', {}, head),
      el('tbody', {}, resultRow, lossRow,
        rows.length ? rows.map(([label, f]) => el('tr', {}, el('td', { text: label }), runs.map((r) => el('td', { text: f(r) })))) : null))),
    !rows.length ? el('p', { class: 'field-hint', text: 'Same model and settings: the difference comes from the random starting weights and shuffling.' }) : null,
    rows.length && sameModel ? el('p', { class: 'field-hint', text: 'Same model, so the difference comes from the settings above.' }) : null,
    rows.length && !rows.some(([l]) => !['Model', 'Parameters', 'Layers'].includes(l)) && !sameModel ? el('p', { class: 'field-hint', text: 'Same settings, so the difference comes from the models.' }) : null);
}

function stripPositions(g) {
  return { nodes: g.nodes.map((n) => [n.type, n.params]), edges: g.edges.length };
}

function drawComparison(runs, colorOf) {
  const xMax = Math.max(1, ...runs.map((r) => Math.ceil(Math.max(r.settings.epochs, ...r.curves.test.map((t) => t[0]), ...r.curves.train.map((t) => t[0])))));
  const acc = $('#cmp-acc');
  const loss = $('#cmp-loss');
  if (acc) lineChart(acc, runs.map((r) => ({ pts: r.curves.test.map((t) => [t[0], t[1]]), color: colorOf(r), dots: true })), xMax, 0, 1, (y) => Math.round(y * 100) + '%');
  if (loss) {
    const yMax = Math.max(0.1, ...runs.flatMap((r) => r.curves.train.map((t) => t[1])));
    lineChart(loss, runs.map((r) => ({ pts: r.curves.train.map((t) => [t[0], t[1]]), color: colorOf(r) })), xMax, 0, yMax * 1.05, (y) => y.toFixed(y < 1 ? 2 : 1));
  }
}

/* ------------------------------------------------------------- code practice */

const STARTER_CODE = `import torch
import torch.nn as nn

model = nn.Sequential(
    
)
`;
let practiceCode = STARTER_CODE;
let lastCheck = null;   // { result, compare } from the last Check

// A "Write the code" challenge keeps its own code (CODE_STORE + '.' + its id); the usual code waits meanwhile.
const codeChallenge = () => { const ch = state.challenge && CHALLENGE[state.challenge]; return ch && ch.kind === 'code' ? ch : null; };
const codeKey = () => { const ch = codeChallenge(); return ch ? CODE_STORE + '.' + ch.id : CODE_STORE; };
const starterFor = (ch) => (ch && ch.starter) || STARTER_CODE;
let codeResult = null;   // the active code challenge: { runs, same, loopOk } from its last Check
function loadPracticeCode() {
  practiceCode = starterFor(codeChallenge());
  try { const c = localStorage.getItem(codeKey()); if (typeof c === 'string') practiceCode = c; } catch (e) { /* use the starter */ }
}
let codeSaveTimer = 0;
function savePracticeCode() {
  clearTimeout(codeSaveTimer);
  const key = codeKey();
  const code = practiceCode;
  codeSaveTimer = setTimeout(() => { try { localStorage.setItem(key, code); } catch (e) { /* ignore */ } }, 300);
}
function flushPracticeCode() {
  if (!codeSaveTimer) return;
  clearTimeout(codeSaveTimer);
  codeSaveTimer = 0;
  try { localStorage.setItem(codeKey(), practiceCode); } catch (e) { /* ignore */ }
}

function renderCodePane() {
  const pane = $('#pane-code');
  const area = el('textarea', {
    id: 'code-input', class: 'code-input', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'off',
    'aria-label': 'Your PyTorch code', 'aria-describedby': 'code-help',
  });
  area.value = practiceCode;
  const gutter = el('pre', { class: 'code-gutter', 'aria-hidden': 'true' });
  const syncGutter = () => {
    const lines = area.value.split('\n').length;
    const bad = new Set(lastCheck ? lastCheck.lines : []);
    gutter.replaceChildren(...Array.from({ length: lines }, (_, i) => el('span', { class: bad.has(i + 1) ? 'bad' : null, text: String(i + 1) + '\n' })));
    gutter.scrollTop = area.scrollTop;
  };
  let tabEscaped = false;
  area.addEventListener('input', () => { practiceCode = area.value; savePracticeCode(); syncGutter(); });
  area.addEventListener('scroll', () => { gutter.scrollTop = area.scrollTop; });
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { tabEscaped = true; return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); checkPractice(); return; }
    if (e.key === 'Tab' && !tabEscaped && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b, value } = area;
      if (e.shiftKey) {
        // Remove up to 4 spaces before the cursor's line.
        const ls = value.lastIndexOf('\n', a - 1) + 1;
        const n = value.slice(ls, ls + 4).match(/^ */)[0].length;
        if (n) { area.setRangeText('', ls, ls + n, 'preserve'); area.selectionStart = area.selectionEnd = Math.max(ls, a - n); }
      } else area.setRangeText('    ', a, b, 'end');
      area.dispatchEvent(new Event('input'));
      return;
    }
    tabEscaped = false;
    if (e.key === 'Enter' && !e.shiftKey) {
      // Keep the indentation, and indent one more level after a colon.
      const { selectionStart: a, value } = area;
      const ls = value.lastIndexOf('\n', a - 1) + 1;
      const line = value.slice(ls, a);
      let ind = line.match(/^ */)[0];
      if (/(:|[([{])\s*$/.test(line)) ind += '    ';
      e.preventDefault();
      area.setRangeText('\n' + ind, a, area.selectionEnd, 'end');
      area.dispatchEvent(new Event('input'));
    }
  });
  const task = buildTask();
  const tip = task ? null : state.showShapes
    ? el('p', { class: 'callout' }, 'For a real test, switch Shape checking off first, so the blocks don\u2019t give the sizes away. ',
      el('button', { type: 'button', class: 'link-btn', text: 'Switch it off', onclick: () => $('#shapes-btn').click() }))
    : null;
  const cch = codeChallenge();
  fill(pane,
    el('h2', { class: 'p-title', text: cch ? cch.title : 'Write the code' }),
    cch
      ? el('div', { class: 'p-help', id: 'code-help' },
        el('p', { text: cch.brief }),
        el('ul', { class: 'code-brief' }, cch.description.map((d) => el('li', { text: d }))),
        el('p', { text: 'Checked against the model this describes' + (cch.needsLoop ? ', and the training loop for the classic mistakes' : '') + '. Ctrl+Enter checks.' }))
      : el('p', { class: 'p-help', id: 'code-help', text: (task ? `Write the PyTorch code for the challenge “${task.title}”, then check it. The input is ${fmtShape(taskInput(task))}.` : 'Write the PyTorch code for the model in the workspace, then check it. Add a training loop below the model and it gets checked too.') + ' Sizes such as in_features are checked against what really arrives at each layer. Ctrl+Enter checks; Esc then Tab leaves the editor.' }),
    cch ? null : tip,
    el('div', { class: 'editor p-section' }, gutter, area),
    el('div', { class: 'p-row', style: { marginTop: '10px' } },
      el('button', { type: 'button', class: 'btn', text: 'Check', onclick: checkPractice }),
      task ? null : el('button', { type: 'button', class: 'btn-quiet bordered', text: 'Show the answer', onclick: () => (cch ? showAnswerCode(cch) : showCode('model')) }),
      el('button', { type: 'button', class: 'btn-quiet', text: 'Start over', onclick: () => {
        const start = starterFor(cch);
        if (practiceCode !== start && !confirm('Replace your code with the empty starter?')) return;
        practiceCode = start; lastCheck = null; savePracticeCode(); renderCodePane();
      } })),
    el('div', { id: 'code-results', class: 'p-section', 'aria-live': 'polite' }),
  );
  syncGutter();
  renderCheckResults();
}

function jumpToLine(n) {
  const area = $('#code-input');
  if (!area) return;
  const lines = area.value.split('\n');
  let start = 0;
  for (let i = 0; i < n - 1 && i < lines.length; i++) start += lines[i].length + 1;
  const end = start + (lines[n - 1] || '').length;
  area.focus();
  area.setSelectionRange(start, end);
  // Scroll so the line shows: roughly line height × line number.
  const lh = parseFloat(getComputedStyle(area).lineHeight) || 20;
  area.scrollTop = Math.max(0, (n - 4) * lh);
}

// What the training code needs to know about the model: its last layer, and whether eval() changes anything.
function modelInfo(result) {
  if (!result || !result.graph || !result.an || !result.an.outputId) return {};
  const byId = Object.fromEntries(result.graph.nodes.map((n) => [n.id, n]));
  const last = byId[result.an.outputId];
  return { lastLayer: last && last.type, hasDropoutOrNorm: result.graph.nodes.some((n) => n.type === 'Dropout' || n.type === 'BatchNorm') };
}

// The build challenge being worked on, if any: the Code tab then checks against it instead of the workspace.
function buildTask() {
  const ch = state.challenge && CHALLENGE[state.challenge];
  return ch && ch.kind === 'build' ? ch : null;
}
const taskInput = (ch) => ch.rules.find((r) => r.t === 'input').shape;

function checkBuildCode(ch) {
  const result = readCode(practiceCode, taskInput(ch));
  const rules = !result.problems.length && result.an
    // a layer used twice shares its weights, so its parameters count once
    ? checkRules(ch, result.graph, Object.assign({}, result.an, { total: result.total }), { datasetId: state.datasetId, optimizer: state.train.optimizer }) : null;
  const right = !!rules && rules.every((r) => r.ok);
  const lineOf = (r) => { const n = r.node && result.graph.nodes.find((x) => x.id === r.node); return n && n.line ? n.line : null; };
  const wrong = (rules || []).filter((r) => !r.ok).map((r) => ({ text: r.text, line: lineOf(r) }));
  if (right) useCodeModel(result);   // the card sees the finished model, and the challenge is solved
  lastCheck = { result, task: ch, right, wrong, lines: result.problems.concat(wrong).map((p) => p.line).filter(Boolean) };
  renderCodePane();
}

function checkPractice() {
  const task = buildTask();
  if (task) { checkBuildCode(task); return; }
  const ch = codeChallenge();
  const target = ch ? ch.answer() : null;
  const targetShape = target ? (BUILT_IN.find((d) => d.id === ch.dataset) || {}).shape : null;
  const shape = targetShape || (an && an.inputId && an.shapes[an.inputId]) || datasetShape();
  const result = readCode(practiceCode, shape);
  let compare = null;
  let wsReady;
  if (target) {
    wsReady = true;
    if (!result.problems.length && result.an) compare = compareModels(result, target, analyze(target, shape));
  } else {
    wsReady = an.outputId && !an.order.some((id) => an.status[id] !== 'ok');
    if (!result.problems.length && result.an && wsReady) {
      const flat = expandCustom(state.graph);
      compare = compareModels(result, flat, flat === state.graph ? an : analyze(flat, datasetShape()));
    }
  }
  const lint = lintTraining(practiceCode, modelInfo(result));
  const lines = result.problems.map((p) => p.line).concat(compare && !compare.same && compare.line ? [compare.line] : [],
    lint.items.filter((i) => i.ok === false && i.line).map((i) => i.line));
  lastCheck = { result, compare, wsReady, lines, lint };
  const loopOk = lint.present && !lint.items.some((i) => i.ok === false) && ['backward', 'step', 'Clears', 'eval', 'no_grad'].every((w) => lint.items.some((i) => i.ok && i.text.includes(w)));
  renderCodePane();
  if (ch) {
    codeResult = { runs: !result.problems.length && !!result.an, same: !!(compare && compare.same), loopOk };
    const ok = codeResult.runs && codeResult.same && (!ch.needsLoop || loopOk);
    if (!ok && celebrated === ch.id) celebrated = null;
    renderChallenge();   // ticks the rules, and celebrates when they all pass
    return;
  }
  const ok = !result.problems.length && compare && compare.same;
  if (ok) toast('Correct: your code builds the same model.');
}

// A code challenge's answer: the model's code (or the whole script, when it asks for the training loop too).
function showAnswerCode(ch) {
  const shape = (BUILT_IN.find((d) => d.id === ch.dataset) || {}).shape || datasetShape();
  const g = ch.answer();
  const code = ch.answerCode || toPyTorch(g, analyze(g, shape), { datasetShape: shape, showShapes: true });
  $('#code-title').textContent = 'One answer: ' + ch.title;
  $('#code-note').textContent = 'Other ways of writing the same model are just as right: the check compares the layers, not the text.';
  $('#code-text').innerHTML = highlight(code);
  $('#code-text').scrollTop = 0;
  if (!$('#code-dialog').open) $('#code-dialog').showModal();
  $('#code-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(code); toast('Copied.'); } catch (e) { toast('Couldn\u2019t copy. Select the text and copy it instead.'); }
  };
  $('#code-download').textContent = 'Download answer.py';
  $('#code-download').onclick = () => download('answer.py', code, 'text/x-python');
}

function renderCheckResults() {
  const box = $('#code-results');
  if (!box || !lastCheck) return;
  const { result, compare, wsReady, lint } = lastCheck;
  const cch = codeChallenge();
  const item = (kind, text, line) => el('div', { class: 'check-item ' + kind },
    el('span', { class: 'check-icon', 'aria-hidden': 'true', text: kind === 'ok' ? '✓' : kind === 'err' ? '✗' : '•' }),
    el('div', {},
      line ? el('button', { type: 'button', class: 'line-link', text: `Line ${line}`, onclick: () => jumpToLine(line) }) : null,
      el('span', { text })));
  const items = [];
  if (result.problems.length) {
    items.push(el('p', { class: 'check-head err', text: result.problems.length === 1 ? 'One problem to fix' : `${result.problems.length} problems to fix` }));
    for (const p of result.problems) items.push(item('err', p.text, p.line));
  } else if (lastCheck.task) {
    const { task, right, wrong } = lastCheck;
    items.push(el('p', { class: 'check-head ' + (right ? 'ok' : 'err'), text: right ? 'Correct' : 'Runs, but it doesn\u2019t fit the description yet' }));
    items.push(item('ok', `It runs: ${fmtShape(result.an.shapes[result.an.inputId])} in, ${fmtShape(result.an.shapes[result.an.outputId])} out, ${fmtInt(result.total)} parameters.`));
    if (right) items.push(item('ok', `It\u2019s \u201c${task.title}\u201d, layer for layer. The model is in the workspace.`));
    for (const w of wrong) items.push(item('err', w.text, w.line));
    if (!right) {
      items.push(el('div', { class: 'p-row', style: { marginTop: '10px' } },
        el('button', { type: 'button', class: 'btn-quiet bordered', text: 'Put my model in the workspace', onclick: () => useCodeModel(result) })));
    }
  } else {
    const out = result.an.shapes[result.an.outputId];
    items.push(el('p', { class: 'check-head ' + (compare && compare.same ? 'ok' : compare ? 'err' : ''), text: compare && compare.same ? 'Correct' : compare ? 'Runs, but it\u2019s a different model' : 'Your code runs' }));
    items.push(item('ok', `It runs: ${fmtShape(result.an.shapes[result.an.inputId])} in, ${fmtShape(out)} out, ${fmtInt(result.total)} parameters.`));
    if (!wsReady) items.push(item('note', 'Finish the model in the workspace (no red blocks) to check your code against it.'));
    else if (compare.same) items.push(item('ok', cch ? 'It builds the model described, layer for layer.' : 'It matches the model in the workspace, layer for layer.'));
    else items.push(item('err', cch ? compare.text.replace(/the workspace/g, 'the description') : compare.text, compare.line));
    if (!cch && (!compare || !compare.same)) {
      items.push(el('div', { class: 'p-row', style: { marginTop: '10px' } },
        el('button', { type: 'button', class: 'btn-quiet bordered', text: 'Put my model in the workspace', onclick: () => useCodeModel(result) })));
    }
  }
  if (lint && lint.present) {
    const bad = lint.items.filter((i) => i.ok === false).length;
    items.push(el('p', { class: 'check-head ' + (bad ? 'err' : 'ok'), style: { marginTop: '16px' }, text: bad ? `Training loop: ${bad === 1 ? 'one mistake' : `${bad} mistakes`}` : 'Training loop: no mistakes found' }));
    for (const i of lint.items) items.push(item(i.ok === true ? 'ok' : i.ok === false ? 'err' : 'note', i.text, i.line));
  } else if (cch && cch.needsLoop) {
    items.push(item('err', 'There is no training yet: an optimizer, and a loop that calls loss.backward() and optimizer.step().'));
  }
  fill(box, items);
}

// Replaces the workspace model with the one the code builds (undo brings the old one back).
function useCodeModel(result) {
  const shape = result.an.shapes[result.an.inputId];
  const ofDataset = shape.join() === (datasetShape() || []).join();   // else the Input keeps the shape the code was read with
  const solvedBefore = celebrated;
  checkpoint();
  const g = {
    nodes: result.graph.nodes.map((n) => ({ id: n.id, type: n.type, x: 0, y: 0, params: n.type === 'Input' ? Object.assign({}, n.params, { match: ofDataset && !buildTask(), shape: shape.join(', ') }) : n.params })),
    edges: result.graph.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })),
  };
  state.graph = sanitizeGraph(g);
  state.sel = null;
  an = analyze(state.graph, datasetShape());
  tidy(state.graph, an);
  changed(true);
  fitView();
  lastCheck = null;
  renderCodePane();
  if (celebrated && celebrated !== solvedBefore) return;   // this solved the challenge, which says so itself
  toast('Your code is now the workspace model. Undo brings back the old one.');
}

/* ------------------------------------------------------------- challenges */

/*
  A challenge loads a model and settings, and shows a card in the workspace
  that ticks its rules off as you edit. Train challenges are checked when a
  run ends, on the whole test set; the others are checked as you go.
  Solved challenges are remembered in this browser.
*/
let challengeRun = null;   // { running } | { acc, epochs, ok, text } for the active challenge's last run
let hintsShown = 0;
let showAnswer = false;
let cardOpen = true;
let puzzleHidShapes = false; // a shape puzzle switched shape checking off, and should switch it back on

function setShowShapes(on) {
  state.showShapes = on;
  $('#shapes-btn').setAttribute('aria-pressed', String(on));
}

function loadProgress() {
  try { const p = JSON.parse(localStorage.getItem(CHALLENGE_STORE) || '{}'); return p && typeof p === 'object' ? p : {}; } catch (e) { return {}; }
}
function saveProgress(p) {
  try { localStorage.setItem(CHALLENGE_STORE, JSON.stringify(p)); } catch (e) { /* full: it still works for this visit */ }
}
function markSolved(id, extra) {
  const p = loadProgress();
  const was = p[id] || {};
  const best = extra && Number.isFinite(extra.acc) ? Math.max(extra.acc, was.best || 0) : was.best;
  p[id] = Object.assign({}, was, { done: true, time: was.time || Date.now() }, best !== undefined ? { best } : {});
  saveProgress(p);
  updateChallengeBadge();
}

// The toolbar's Challenges button shows how many are solved.
function updateChallengeBadge() {
  const btn = $('#chal-btn');
  if (!btn) return;
  const p = loadProgress();
  const solved = CHALLENGES.filter((c) => p[c.id] && p[c.id].done).length;
  fill(btn, 'Challenges', solved ? el('span', { class: 'chal-badge', text: `✓ ${solved}/${CHALLENGES.length}` }) : null);
  btn.setAttribute('aria-label', `Challenges, ${solved} of ${CHALLENGES.length} solved`);
}

// A burst of confetti over the page, for a solved challenge. Skipped for people who ask for less motion.
function confetti() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const old = document.querySelector('canvas.confetti');
  if (old) old.remove();
  const canvas = el('canvas', { class: 'confetti', 'aria-hidden': 'true' });
  document.body.append(canvas);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth;
  const H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const colors = ['#e8a54b', '#7fa7e8', '#93c47d', '#d98fc4', '#e8915c', '#5fb8a8', '#f2d16b'];
  const parts = [];
  // Two bursts from the lower corners, aimed up and inwards, and a few pieces falling from the top.
  for (const side of [0, 1]) {
    for (let i = 0; i < 90; i++) {
      const a = (50 + Math.random() * 30) * Math.PI / 180;   // 50 to 80 degrees above the horizontal
      const speed = (12 + Math.random() * 10) * Math.sqrt(H / 800);
      parts.push({ x: side ? W + 10 : -10, y: H * 0.8, vx: (side ? -1 : 1) * Math.cos(a) * speed, vy: -Math.sin(a) * speed,
        w: 6 + Math.random() * 6, h: 3 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[(Math.random() * colors.length) | 0], round: Math.random() < 0.25 });
    }
  }
  for (let i = 0; i < 50; i++) {
    parts.push({ x: Math.random() * W, y: -20 - Math.random() * H * 0.4, vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2,
      w: 6 + Math.random() * 5, h: 3 + Math.random() * 4, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[(Math.random() * colors.length) | 0], round: Math.random() < 0.25 });
  }
  const start = performance.now();
  const LIFE = 3200;
  let last = start;
  const frame = (now) => {
    const t = now - start;
    const dt = Math.min(2, (now - last) / 16.7);
    last = now;
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = t > LIFE - 600 ? Math.max(0, (LIFE - t) / 600) : 1;
    for (const p of parts) {
      p.vy += 0.32 * dt;
      p.vx *= Math.pow(0.985, dt);
      p.vy *= Math.pow(0.985, dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += p.vr * dt;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.scale(1, Math.cos(p.r * 1.7));   // a piece of paper turning over
      ctx.fillStyle = p.c;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.h / 1.4, 0, Math.PI * 2); ctx.fill(); } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (t < LIFE) requestAnimationFrame(frame); else canvas.remove();
  };
  requestAnimationFrame(frame);
}

// Solved now: the tick, a toast and confetti, once each time a challenge is solved.
let celebrated = null;
function celebrate(ch, firstTime) {
  if (celebrated === ch.id) return;
  celebrated = ch.id;
  confetti();
  toast(firstTime ? `Challenge solved: ${ch.title}` : `Solved again: ${ch.title}`);
}

function openChallenges() {
  const p = loadProgress();
  const box = $('#chal-list');
  const solved = CHALLENGES.filter((c) => p[c.id] && p[c.id].done).length;
  fill($('#chal-count'), `${solved} of ${CHALLENGES.length} solved`,
    el('span', { class: 'chal-progress', 'aria-hidden': 'true' }, el('span', { style: { width: (100 * solved / CHALLENGES.length).toFixed(1) + '%' } })));
  fill(box, KINDS.map((k) => el('section', { class: 'chal-group' },
    el('h3', { class: 'chal-kind', text: k.label }),
    el('p', { class: 'field-hint', style: { margin: '0 0 8px' }, text: k.note }),
    CHALLENGES.filter((c) => c.kind === k.id).map((c) => {
      const done = p[c.id] && p[c.id].done;
      const active = state.challenge === c.id;
      return el('div', { class: 'chal-item' + (done ? ' done' : '') },
        el('span', { class: 'chal-check' + (done ? ' on' : ''), title: done ? 'Solved' : 'Not solved yet', 'aria-label': done ? 'Solved' : 'Not solved yet' }, done ? '✓' : ''),
        el('div', { class: 'chal-item-body' },
          el('div', { class: 'chal-item-top' },
            el('b', { text: c.title }),
            el('span', { class: 'chal-level lv-' + c.level.toLowerCase(), text: c.level }),
            done ? el('span', { class: 'chal-done', text: 'Solved' + (p[c.id].best ? ` · best ${pct(p[c.id].best)}` : '') }) : null),
          el('p', { class: 'chal-brief', text: c.brief })),
        el('button', { type: 'button', class: active ? 'btn-quiet bordered' : 'btn-small', text: active ? 'Restart' : done ? 'Try again' : 'Start', onclick: () => startChallenge(c.id) }));
    }))));
  $('#chal-dialog').showModal();
}

function startChallenge(id) {
  const ch = CHALLENGE[id];
  if (!ch) return;
  if (trainer.running) { toast('Stop training before starting a challenge.'); return; }
  flushPracticeCode();
  checkpoint();
  state.graph = ch.start();
  state.sel = null;
  state.challenge = id;
  challengeRun = null;
  codeResult = null;
  lastCheck = null;
  loadPracticeCode();
  celebrated = null;
  hintsShown = 0;
  showAnswer = false;
  cardOpen = true;
  if (ch.dataset) state.datasetId = ch.dataset;
  if (ch.settings) Object.assign(state.train, ch.settings);
  state.normalize = true;
  // Shape puzzles hide the shapes, so the blocks don't give the answer away.
  if (ch.kind === 'shape' && state.showShapes) {
    setShowShapes(false);
    puzzleHidShapes = true;
  } else if (ch.kind !== 'shape' && puzzleHidShapes) {
    setShowShapes(true);
    puzzleHidShapes = false;
  }
  an = analyze(state.graph, datasetShape());
  tidy(state.graph, an);
  if ($('#chal-dialog').open) $('#chal-dialog').close();
  changed(true);
  fitView();
  if (state.tab === 'train') renderTrain();
  if (state.tab === 'data') renderData();
  lastCheck = null;
  if (ch.kind === 'code') showTab('code');
  else if (state.tab === 'code') renderCodePane();
  if (ch.kind === 'code') { toast(`${ch.title}: write the code in the Code tab. Your own code is kept for later.`); return; }
  toast(ch.kind === 'build' ? `${ch.title}: build it from the Input, with blocks or in the Code tab. Undo brings back your model.` : ch.kind === 'shape' ? `${ch.title}: shape checking is off for this puzzle. Undo brings back your model.` : `${ch.title}: the model and settings are loaded. Undo brings back your model.`);
}

function leaveChallenge() {
  flushPracticeCode();
  const wasCode = !!codeChallenge();
  state.challenge = null;
  challengeRun = null;
  codeResult = null;
  if (wasCode) { lastCheck = null; loadPracticeCode(); if (state.tab === 'code') renderCodePane(); }
  if (puzzleHidShapes) {
    setShowShapes(true);
    puzzleHidShapes = false;
    changed(true);
  }
  lastCheck = null;
  if (state.tab === 'code') renderCodePane();
  renderChallenge();
  save();
}

// Ticks for the card: the rules, the epoch limit and the accuracy target.
function challengeChecks(ch) {
  if (ch.kind === 'code') {
    const r = codeResult || {};
    const out = [{ ok: !!r.runs, text: 'Your code runs (Code tab, then Check)' }, { ok: !!r.same, text: 'It builds the model described' }];
    if (ch.needsLoop) out.push({ ok: !!r.loopOk, text: 'A complete training loop, with no mistakes' });
    return out;
  }
  const items = checkRules(ch, state.graph, an, { datasetId: state.datasetId, optimizer: state.train.optimizer, showValues: state.showShapes || ch.kind !== 'shape' });
  if (ch.target) {
    const maxE = ch.target.maxEpochs;
    items.push({ ok: state.train.epochs <= maxE, text: `At most ${maxE} epoch${maxE === 1 ? '' : 's'} (Train tab: ${state.train.epochs})` });
  }
  return items;
}

function renderChallenge() {
  const card = $('#chal-card');
  if (!card) return;
  const ch = state.challenge && CHALLENGE[state.challenge];
  if (!ch) { card.hidden = true; return; }
  card.hidden = false;
  const items = challengeChecks(ch);
  let solved = false;
  if (!ch.target) {
    solved = items.every((i) => i.ok);
    if (solved && celebrated !== ch.id) {
      const first = !(loadProgress()[ch.id] || {}).done;
      if (first) markSolved(ch.id);
      celebrate(ch, first);
    } else if (!solved && celebrated === ch.id) celebrated = null;   // broken again: solving it again celebrates again
  } else solved = !!(challengeRun && challengeRun.ok);
  const tick = (i) => el('li', { class: i.ok ? 'ok' : 'no' }, el('span', { class: 'chal-tick', 'aria-hidden': 'true', text: i.ok ? '✓' : '○' }), el('span', { text: i.text }));
  let result = null;
  if (ch.target) {
    const want = `Test accuracy of at least ${pct(ch.target.accuracy)} on the whole test set`;
    let line;
    if (!challengeRun) line = el('li', { class: 'no' }, el('span', { class: 'chal-tick', text: '○' }), el('span', {}, want, el('small', { text: 'Train it in the Train tab. It’s checked when training ends.' })));
    else if (challengeRun.running) line = el('li', { class: 'no' }, el('span', { class: 'chal-tick', text: '…' }), el('span', { text: challengeRun.checking ? 'Checking on the whole test set…' : 'Training…' }));
    else line = el('li', { class: challengeRun.ok ? 'ok' : 'bad' }, el('span', { class: 'chal-tick', text: challengeRun.ok ? '✓' : '✗' }), el('span', {}, want, el('small', { text: challengeRun.text })));
    result = line;
  }
  const hints = ch.hints.slice(0, hintsShown);
  fill(card,
    el('div', { class: 'chal-head' },
      el('button', { type: 'button', class: 'chal-title', 'aria-expanded': String(cardOpen), onclick: () => { cardOpen = !cardOpen; renderChallenge(); } },
        el('span', { class: 'chal-kicker', text: (KINDS.find((k) => k.id === ch.kind) || {}).label + ' · ' + ch.level }),
        el('b', {}, solved ? el('span', { class: 'chal-check on pop', 'aria-label': 'Solved' }, '✓') : null, ch.title)),
      el('button', { type: 'button', class: 'btn-quiet', title: 'Stop this challenge (keeps the model)', 'aria-label': 'Leave the challenge', text: '×', onclick: leaveChallenge })),
    cardOpen ? el('div', { class: 'chal-body' },
      solved ? el('p', { class: 'chal-solved', text: !ch.target ? 'Solved! All the rules pass.' : `Solved! ${challengeRun.text}` }) : null,
      el('p', { class: 'chal-brief', text: ch.brief }),
      ch.steps ? el('ol', { class: 'chal-steps' }, ch.steps.map((s) => el('li', { text: s }))) : null,
      ch.kind === 'code' ? el('ul', { class: 'code-brief' }, ch.description.map((d) => el('li', { text: d }))) : null,
      el('ul', { class: 'chal-rules' }, items.map(tick), result),
      hints.length ? el('ol', { class: 'chal-hints' }, hints.map((h) => el('li', { text: h }))) : null,
      showAnswer || solved ? el('p', { class: 'chal-answer' }, el('b', { text: solved ? 'How it works: ' : 'One answer: ' }), ch.solution) : null,
      el('div', { class: 'p-row' },
        hintsShown < ch.hints.length && !solved ? el('button', { type: 'button', class: 'btn-quiet bordered', text: `Hint ${hintsShown + 1} of ${ch.hints.length}`, onclick: () => { hintsShown++; renderChallenge(); } }) : null,
        !showAnswer && !solved ? el('button', { type: 'button', class: 'btn-quiet', text: 'Show an answer', onclick: () => { showAnswer = true; renderChallenge(); } }) : null,
        ch.kind === 'code' && state.tab !== 'code' ? el('button', { type: 'button', class: 'btn-quiet bordered', text: 'Open the Code tab', onclick: () => showTab('code') }) : null,
        el('button', { type: 'button', class: 'btn-quiet', text: 'All challenges', onclick: openChallenges }))) : null);
}

// After a run: checks the trained model on the whole test set against the challenge.
async function checkChallengeRun(v, graph, analysis, settings) {
  const ch = CHALLENGE[state.challenge];
  if (!ch || !ch.target) return;
  const epochs = v.epochs.filter((e) => !e.partial).length;
  const fail = (text) => { challengeRun = { ok: false, text }; renderChallenge(); };
  if (v.done === 'error') return fail('Training stopped with an error.');
  if (v.done === 'diverged') return fail('The loss blew up (NaN), so the model didn’t learn.');
  if (!epochs) return fail('Train for at least one full epoch to be checked.');
  const rules = checkRules(ch, graph, analysis, { datasetId: v.ds.id, optimizer: settings.optimizer });
  const broken = rules.filter((r) => !r.ok);
  if (broken.length) return fail(`The trained model breaks a rule: ${broken.map((r) => r.text).join('; ')}.`);
  if (settings.epochs > ch.target.maxEpochs) return fail(`It was trained for up to ${settings.epochs} epochs; the limit is ${ch.target.maxEpochs}.`);
  challengeRun = { running: true, checking: true };
  renderChallenge();
  let res;
  try {
    res = await trainer.evaluate(v.ds, settings.normalize, v.ds.test.n);
  } catch (e) {
    return fail('Couldn\u2019t check the model: ' + e.message);
  }
  if (!res) return fail('The check was stopped.');
  const acc = res.testAcc;
  const ok = acc >= ch.target.accuracy;
  const desc = `${pct(acc)} on all ${fmtInt(res.n)} test images after ${epochs} epoch${epochs === 1 ? '' : 's'}, with ${fmtInt(analysis.total)} parameters.`;
  challengeRun = { ok, acc, epochs, text: ok ? desc : `${desc} Not quite: keep going.` };
  if (ok) {
    const first = !(loadProgress()[ch.id] || {}).done;
    markSolved(ch.id, { acc });
    celebrated = null;            // every run that reaches the target is worth it
    celebrate(ch, first);
  }
  renderChallenge();
}

/* -------------------------------------------------------------- code view */

function highlight(code) {
  const esc = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/(#.*$)|('[^'\n]*'|"[^"\n]*")|\b(import|from|class|def|return|super|for|in|as|pass)\b|\b(nn\.\w+|torch\.\w+|print|sum|Reshape)\b|\b(\d+(?:\.\d+)?(?:e-?\d+)?)\b/gm,
    (m, cm, st, kw, fn, nu) => {
      if (cm) return `<span class="cm">${cm}</span>`;
      if (st) return `<span class="st">${st}</span>`;
      if (kw) return `<span class="kw">${kw}</span>`;
      if (fn) return `<span class="fn">${fn}</span>`;
      return `<span class="nu">${nu}</span>`;
    });
}

// mode: 'model' (the model, loss and optimizer) or 'script' (the whole process, to run in Colab).
let codeMode = 'model';
function showCode(mode) {
  if (mode === 'model' || mode === 'script') codeMode = mode;
  const script = codeMode === 'script';
  let code;
  let note = '';
  let file = 'model.py';
  if (!script) {
    code = toPyTorch(state.graph, an, { datasetShape: datasetShape(), showShapes: state.showShapes, training: trainingCode() });
  } else {
    const cfg = scriptConfig();
    if (cfg.error) {
      code = '# ' + cfg.error;
    } else {
      code = toTrainingScript(cfg);
      file = 'train_' + (cfg.data.kind === 'builtin' ? cfg.data.id : cfg.data.kind === 'images' ? cfg.data.name : cfg.data.file.replace(/\.csv$/i, ''))
        .toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') + '.py';
      note = 'Gets the data, builds this model and trains and tests it with the Train tab’s settings. Paste it into one Google Colab cell and run it.' +
        (cfg.data.kind === 'images' ? ` It asks you to upload ${cfg.data.name}.zip, a .zip of your image folder.` : '') +
        (cfg.data.kind === 'csv' ? ` It asks you to upload ${cfg.data.file}.` : '');
    }
  }
  $('#code-title').textContent = script ? 'Python: the whole process' : 'PyTorch code';
  $('#code-mode-model').setAttribute('aria-pressed', String(!script));
  $('#code-mode-script').setAttribute('aria-pressed', String(script));
  $('#code-note').textContent = note;
  $('#code-text').innerHTML = highlight(code);
  $('#code-text').scrollTop = 0;
  if (!$('#code-dialog').open) $('#code-dialog').showModal();
  $('#code-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(code); toast('Copied.'); } catch (e) { toast('Couldn\u2019t copy. Select the text and copy it instead.'); }
  };
  $('#code-download').textContent = 'Download ' + file;
  $('#code-download').onclick = () => download(file, code, 'text/x-python');
}

// Everything the training script needs: the model, the data and the Train tab's settings.
function scriptConfig() {
  if (!an.outputId || an.order.some((id) => an.status[id] !== 'ok')) {
    return { error: 'Finish the model first (no red blocks and one output), then the script can train it.' };
  }
  const info = datasetInfo();
  const ds = loaded[state.datasetId] || uploads.find((d) => d.id === state.datasetId) || null;
  let data;
  let testSize;
  if (info && info.generated) {
    const first = state.graph.nodes.find((n) => n.id === an.order[1]);
    data = { kind: 'generated', id: info.id, name: info.name, classes: info.classes, tokens: info.tokens || 0, embedding: !!first && first.type === 'Embedding' };
    testSize = ds ? ds.test.n : 0;
  } else if (info && BUILT_IN.includes(info)) {
    data = { kind: 'builtin', id: info.id, name: info.name, classes: info.classes, trainImages: state.cifarSize, normalize: state.normalize, augFlip: state.train.augFlip, augShift: state.train.augShift };
    testSize = 10000;
  } else if (ds && ds.source && ds.source.kind === 'images') {
    data = Object.assign({}, ds.source, { kind: 'images', classes: ds.classes, normalize: state.normalize });
    testSize = ds.test.n;
  } else if (ds && ds.source && ds.source.kind === 'csv') {
    data = Object.assign({}, ds.source, { classes: ds.classes });
    testSize = ds.test.n;
  } else {
    return { error: 'Choose a dataset in the Data tab first.' };
  }
  const last = state.graph.nodes.find((n) => n.id === an.outputId);
  const modelCode = toPyTorch(state.graph, an, { datasetShape: datasetShape(), showShapes: state.showShapes, bare: true });
  // Frozen blocks: by their place in the nn.Sequential, or named in a comment for a model written as a class.
  const frozenIds = an.order.filter((id) => (state.graph.nodes.find((n) => n.id === id) || {}).frozen);
  const sequential = /^model = nn\.Sequential\(/m.test(modelCode);
  const frozen = !frozenIds.length ? [] : sequential
    ? frozenIds.map((id) => `model[${an.order.indexOf(id) - 1}].requires_grad_(False)  # ${blockLabel(state.graph.nodes.find((n) => n.id === id))}`)
    : [`# In the builder these are frozen: ${frozenIds.map((id) => blockLabel(state.graph.nodes.find((n) => n.id === id))).join(', ')}. Call .requires_grad_(False) on those layers.`];
  return {
    modelCode,
    frozen,
    inShape: an.shapes[an.inputId],
    outShape: an.shapes[an.outputId],
    params: an.total,
    endsInSoftmax: last.type === 'Softmax',
    data,
    testSize,
    train: Object.assign({}, state.train, lossOptions(state.train)),
    warnings: trainChecks(ds || info).filter((c) => c.level === 'error').map((c) => c.text),
  };
}

// Loss and optimizer lines matching the Train tab, for the exported code.
function trainingCode() {
  const t = state.train;
  const L = LOSSES[t.loss];
  const o = lossOptions(t);
  const K = (datasetInfo() || { classes: [] }).classes.length || 10;
  const optim = {
    adam: `torch.optim.Adam(model.parameters(), lr=${t.lr})`,
    sgd: `torch.optim.SGD(model.parameters(), lr=${t.lr})`,
    momentum: `torch.optim.SGD(model.parameters(), lr=${t.lr}, momentum=0.9)`,
    rmsprop: `torch.optim.RMSprop(model.parameters(), lr=${t.lr})`,
  }[t.optimizer];
  const out = { imports: [], helpers: [], lines: ['# Loss and optimizer, as set in the Train tab', `criterion = ${L.torch(o)}`, `optimizer = ${optim}`] };
  if (L.oneHot) {
    out.imports.push('import torch.nn.functional as F');
    out.lines.push('', '# This loss compares the scores with one-hot targets:', `# loss = criterion(model(x), F.one_hot(y, ${K}).float())`);
  } else {
    out.lines.push('', '# y holds class numbers (0, 1, 2, ...):', '# loss = criterion(model(x), y)');
  }
  if (t.loss === 'focal') {
    out.helpers.push(
      'class FocalLoss(nn.Module):',
      '    # Cross-entropy that counts easy examples less: -(1 - p)^gamma * log p',
      '    def __init__(self, gamma=2.0):',
      '        super().__init__()',
      '        self.gamma = gamma',
      '',
      '    def forward(self, logits, target):',
      '        logp = torch.log_softmax(logits, dim=1).gather(1, target[:, None]).squeeze(1)',
      '        return (-(1 - logp.exp()) ** self.gamma * logp).mean()',
      '',
    );
  }
  return out;
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* -------------------------------------------------------------------- init */

function init() {
  loadMyBlocks();
  const hadSaved = restore();
  loadHistory();
  loadPracticeCode();
  if (!hadSaved) {
    state.graph = TEMPLATES.find((t) => t.id === 'lenet').make();
    an = analyze(state.graph, datasetShape());
    tidy(state.graph, an);
  }
  an = analyze(state.graph, datasetShape());

  const sel = $('#template-select');
  for (const t of TEMPLATES) sel.append(el('option', { value: t.id, text: `${t.name} — ${t.note}` }));
  sel.addEventListener('change', () => { if (sel.value) loadTemplate(sel.value); sel.value = ''; });

  $('#block-search').addEventListener('input', renderPalette);
  $('#undo-btn').addEventListener('click', undo);
  $('#redo-btn').addEventListener('click', redo);
  const shapesBtn = $('#shapes-btn');
  shapesBtn.setAttribute('aria-pressed', String(state.showShapes));
  shapesBtn.addEventListener('click', () => {
    puzzleHidShapes = false;
    state.showShapes = !state.showShapes;
    shapesBtn.setAttribute('aria-pressed', String(state.showShapes));
    changed(true);
    toast(state.showShapes ? 'Shape checking is on.' : 'Shape checking is off. Shapes and shape mistakes are hidden until you switch it back on.');
  });
  $('#chal-btn').addEventListener('click', openChallenges);
  updateChallengeBadge();
  $('#chal-dialog').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === $('#chal-dialog')) $('#chal-dialog').close(); });
  $('#tidy-btn').addEventListener('click', () => { checkpoint(); tidy(state.graph, an); changed(false); fitView(); });
  $('#fit-btn').addEventListener('click', fitView);
  $('#zoom-in').addEventListener('click', () => zoomAt(1.2));
  $('#zoom-out').addEventListener('click', () => zoomAt(1 / 1.2));
  $('#clear-btn').addEventListener('click', () => {
    if (state.graph.nodes.length <= 1) return;
    checkpoint();
    state.graph = TEMPLATES.find((t) => t.id === 'empty').make();
    state.sel = null;
    changed(true);
    fitView();
    toast('Cleared. Undo brings it back.');
  });
  $('#code-btn').addEventListener('click', () => showCode());
  $('#code-mode-model').addEventListener('click', () => showCode('model'));
  $('#code-mode-script').addEventListener('click', () => showCode('script'));
  $('#code-dialog').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === $('#code-dialog')) $('#code-dialog').close(); });

  const menu = $('#file-menu');
  const fileBtn = $('#file-btn');
  const closeMenu = () => { menu.hidden = true; fileBtn.setAttribute('aria-expanded', 'false'); };
  fileBtn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; fileBtn.setAttribute('aria-expanded', String(!menu.hidden)); });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });
  $('#export-btn').addEventListener('click', () => {
    closeMenu();
    download('model.json', JSON.stringify({ app: 'usaaio-model-builder', v: 1, graph: state.graph }, null, 2), 'application/json');
  });
  $('#import-btn').addEventListener('click', () => { closeMenu(); $('#import-file').click(); });
  $('#import-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    // A saved model is a few KB: a much larger file (a dataset chosen by mistake) is refused before it is read.
    if (f.size > 10e6) { toast(`That file is too large to be a model saved from here (${Math.round(f.size / 1e6)} MB).`); return; }
    let text;
    try { text = await f.text(); } catch (err) { toast(`${f.name} couldn\u2019t be read.`); return; }
    try {
      const raw = JSON.parse(text);
      const g = sanitizeGraph(raw.graph || raw);
      if (!g || !g.nodes.length) throw new Error('empty');
      checkpoint();
      state.graph = g;
      state.sel = null;
      changed(true);
      fitView();
      toast(`Opened ${f.name}.`);
    } catch (err) {
      toast('That file isn\u2019t a model saved from here.');
    }
  });

  for (const t of ['block', 'code', 'data', 'train']) $('#ptab-' + t).addEventListener('click', () => showTab(t));

  const w = ws();
  w.addEventListener('pointerdown', onWorkspaceDown);
  w.addEventListener('wheel', onWheel, { passive: false });
  // The workspace moves by its transform, never by scrolling (focus can scroll it by accident).
  w.addEventListener('scroll', () => { w.scrollTop = 0; w.scrollLeft = 0; });
  w.addEventListener('dblclick', (e) => { if (!e.target.closest('.node')) fitView(); });
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { placeTabLine(false); if (state.tab === 'train') drawCharts(); });
  // the light / dark button (js/theme.js): charts are drawn, so draw them again in the new colours
  window.addEventListener('themechange', () => { if (state.tab === 'train') { renderTrainResults(); renderHistory(); } });

  renderPalette();
  changed(true);
  renderChallenge();
  if (hadSaved) applyView(); else requestAnimationFrame(fitView);
  showTab(lastTab());
}

init();

// For tests and the curious: window.builder.state, .analysis()
window.builder = { startChallenge, challengeRun: () => challengeRun, trainer, state, analysis: () => an, loadTemplate, pickDataset, ensureDataset, addBlock, connect: (a, b) => { const ok = connect(a, b); changed(true); return ok; } };
