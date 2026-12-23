/*
  Checks PyTorch code that a student types for a model.

  There is no Python in the browser, so this reads the part of Python that
  model code uses: imports, nn.Sequential(...), classes that subclass
  nn.Module (with __init__ and forward), layer and functional calls,
  x.view / x.reshape / torch.flatten / torch.cat, +, and integer arithmetic
  such as 16 * 5 * 5. It runs forward on a symbolic input and turns the
  calls into the builder's blocks, so the builder's shape rules apply.

  readCode(src, datasetShape) -> {
    graph,                  builder graph (nodes carry .line, the code line)
    an,                     analyze() result for it
    problems: [{ line, text }],  anything that would fail when run
    total,                  parameters, counting each module once
  }
  compareModels(codeResult, graph, an) -> { same, text, line }
*/
import { BLOCK, defaultParams, fmtShape, cleanParams } from './blocks.js';
import { analyze } from './graph.js';

class CodeError extends Error {
  constructor(msg, line) { super(msg); this.line = line; }
}
const fail = (msg, line) => { throw new CodeError(msg, line); };

/* -------------------------------------------------------------- lines */

// Joins lines inside brackets, drops comments and docstrings, keeps line numbers.
function logicalLines(src) {
  const raw = src.replace(/\r/g, '').replace(/\t/g, '    ').split('\n');
  const out = [];
  let buf = '';
  let start = 0;
  let indent = 0;
  let inDoc = null;
  let map = [];
  for (let i = 0; i < raw.length; i++) {
    let text = raw[i];
    if (inDoc) {
      if (text.includes(inDoc)) inDoc = null;
      continue;
    }
    if (!buf) {
      const t = text.trim();
      const m = t.match(/^[rRbBuU]?("""|''')/);
      if (m) {
        const rest = t.slice(m[0].length);
        if (!rest.includes(m[1])) inDoc = m[1];
        continue;
      }
    }
    text = stripComment(text);
    if (!buf) {
      if (!text.trim()) continue;
      start = i + 1;
      indent = text.match(/^ */)[0].length;
      map = [[0, i + 1]];
      buf = text.trim();
    } else {
      if (!text.trim()) continue;
      map.push([buf.length + 1, i + 1]);
      buf += ' ' + text.trim();
    }
    const cont = buf.endsWith('\\');
    if (cont) buf = buf.slice(0, -1);
    if (cont || depth(buf) > 0) continue;
    if (depth(buf) < 0) fail('There is a closing bracket with no opening bracket.', start);
    out.push({ text: buf, line: start, indent, map });
    buf = '';
  }
  if (buf) fail('A bracket here is never closed.', start);
  return out;
}

function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; }
    else if (c === '"' || c === "'") q = c;
    else if (c === '#') return s.slice(0, i);
  }
  return s;
}

function depth(s) {
  let d = 0;
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; }
    else if (c === '"' || c === "'") q = c;
    else if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) d--;
  }
  return d;
}

/* ---------------------------------------------------------- expressions */

const TOKEN = /\s*(?:(\d+\.\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?|\d+(?:[eE][-+]?\d+)?)|([A-Za-z_]\w*)|([rRbBfF]?'(?:[^'\\]|\\.)*'|[rRbBfF]?"(?:[^"\\]|\\.)*")|(\*\*|\/\/|==|!=|<=|>=|->|\+=|-=|\*=|[-+*/%()[\]{},.:=@<>]))/y;

// map: [[offset, line], ...] for statements that span several lines.
function lineAt(map, at, line) {
  if (!map) return line;
  let ln = line;
  for (const [off, l] of map) if (off <= at) ln = l;
  return ln;
}

function tokenize(text, line, map) {
  const toks = [];
  TOKEN.lastIndex = 0;
  let pos = 0;
  while (pos < text.length) {
    if (!text.slice(pos).trim()) break;
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(text);
    if (!m) fail(`I can't read “${text.slice(pos).trim().slice(0, 20)}”.`, line);
    pos = TOKEN.lastIndex;
    const raw = m[1] ?? m[2] ?? m[3] ?? m[4];
    const at = pos - raw.length;   // where the token starts in the line
    const ln = lineAt(map, at, line);
    if (m[1] !== undefined) toks.push({ t: 'num', v: Number(m[1]), at, ln });
    else if (m[2] !== undefined) toks.push({ t: 'name', v: m[2], at, ln });
    else if (m[3] !== undefined) toks.push({ t: 'str', v: m[3].replace(/^[rRbBfF]/, '').slice(1, -1), at, ln });
    else toks.push({ t: 'op', v: m[4], at, ln });
  }
  return toks;
}

class Parser {
  constructor(toks, line) { this.toks = toks; this.i = 0; this.line = line; }
  peek(v) { const t = this.toks[this.i]; return t && (v === undefined || t.v === v) ? t : null; }
  next() { return this.toks[this.i++]; }
  eat(v) {
    const t = this.next();
    if (!t || t.v !== v) fail(`Expected “${v}”${t ? ` but found “${t.v}”` : ' at the end of the line'}.`, t ? t.ln : this.line);
    return t;
  }
  done() { return this.i >= this.toks.length; }

  expr() { return this.additive(); }
  additive() {
    let a = this.term();
    while (this.peek('+') || this.peek('-')) {
      const op = this.next().v;
      a = { k: 'bin', op, a, b: this.term() };
    }
    return a;
  }
  term() {
    let a = this.unary();
    while (this.peek('*') || this.peek('/') || this.peek('//') || this.peek('%') || this.peek('@')) {
      const op = this.next().v;
      a = { k: 'bin', op, a, b: this.unary() };
    }
    return a;
  }
  unary() {
    if (this.peek('-')) { this.next(); return { k: 'neg', a: this.unary() }; }
    if (this.peek('+')) { this.next(); return this.unary(); }
    let a = this.postfix();
    if (this.peek('**')) { this.next(); a = { k: 'bin', op: '**', a, b: this.unary() }; }
    return a;
  }
  postfix() {
    let a = this.atom();
    for (;;) {
      if (this.peek('.')) {
        this.next();
        const n = this.next();
        if (!n || n.t !== 'name') fail('Expected a name after “.”.', this.line);
        a = { k: 'attr', obj: a, name: n.v };
      } else if (this.peek('(')) {
        const ln = this.next().ln;
        a = { k: 'call', fn: a, args: this.args(')'), ln };
      } else if (this.peek('[')) {
        this.next();
        const items = [];
        let sliced = false;
        for (;;) {
          if (this.peek(':')) { this.next(); items.push({ k: 'slice' }); sliced = true; if (!this.peek(',') && !this.peek(']')) fail('Only a plain : is supported in a slice here, as in x[:, -1].', this.line); }
          else items.push(this.expr());
          if (!this.peek(',')) break;
          this.next();
          if (this.peek(']')) break;
        }
        this.eat(']');
        a = items.length === 1 && !sliced ? { k: 'sub', obj: a, idx: items[0] } : { k: 'sub', obj: a, idx: { k: 'tuple', items }, slices: true };
      } else return a;
    }
  }
  args(close) {
    const args = [];
    while (!this.peek(close)) {
      if (this.peek('*')) { this.next(); args.push({ star: true, value: this.expr() }); }
      else if (this.toks[this.i] && this.toks[this.i].t === 'name' && this.toks[this.i + 1] && this.toks[this.i + 1].v === '=') {
        const name = this.next().v;
        this.next();
        args.push({ name, value: this.expr() });
      } else args.push({ value: this.expr() });
      if (!this.peek(',')) break;
      this.next();
    }
    this.eat(close);
    return args;
  }
  atom() {
    const t = this.next();
    if (!t) fail('This line ends too early.', this.line);
    this.lastLn = t.ln;
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'name') {
      if (t.v === 'True' || t.v === 'False') return { k: 'const', v: t.v === 'True' };
      if (t.v === 'None') return { k: 'const', v: null };
      return { k: 'name', v: t.v };
    }
    if (t.v === '(') {
      if (this.peek(')')) { this.next(); return { k: 'tuple', items: [] }; }
      const first = this.expr();
      if (this.peek(')')) { this.next(); return first; }
      const items = [first];
      while (this.peek(',')) { this.next(); if (this.peek(')')) break; items.push(this.expr()); }
      this.eat(')');
      return { k: 'tuple', items };
    }
    if (t.v === '[') {
      const items = [];
      while (!this.peek(']')) { items.push(this.expr()); if (!this.peek(',')) break; this.next(); }
      this.eat(']');
      return { k: 'list', items };
    }
    fail(`Unexpected “${t.v}”.`, t.ln);
  }
}

function parseExpr(text, line, map) {
  const p = new Parser(tokenize(text, line, map), line);
  const e = p.expr();
  if (!p.done()) {
    // a, b on the right of = (a tuple without brackets)
    if (p.peek(',')) {
      const items = [e];
      while (p.peek(',')) { p.next(); if (p.done()) break; items.push(p.expr()); }
      if (p.done()) return { k: 'tuple', items };
    }
    fail(`I can't read the part from “${p.toks[p.i].v}” on.`, p.toks[p.i].ln);
  }
  return e;
}

/* ---------------------------------------------------------- statements */

// Groups lines into blocks by indentation: [{ text, line, body: [...] }]
function nest(lines) {
  const root = [];
  const stack = [{ indent: -1, body: root }];
  for (const l of lines) {
    while (l.indent <= stack.at(-1).indent) stack.pop();
    const st = { text: l.text, line: l.line, indent: l.indent, map: l.map, body: [] };
    stack.at(-1).body.push(st);
    if (/:$/.test(l.text)) stack.push({ indent: l.indent, body: st.body });
  }
  return root;
}

/* ---------------------------------------------------------------- values */

const BATCH = { batch: true };
const ns = (name) => ({ ns: name });

// PyTorch signatures: required names, then [name, default].
const SIG = {
  Linear: ['in_features', 'out_features', ['bias', true], ['device', null], ['dtype', null]],
  Conv2d: ['in_channels', 'out_channels', 'kernel_size', ['stride', 1], ['padding', 0], ['dilation', 1], ['groups', 1], ['bias', true], ['padding_mode', 'zeros']],
  ConvTranspose2d: ['in_channels', 'out_channels', 'kernel_size', ['stride', 1], ['padding', 0], ['output_padding', 0], ['groups', 1], ['bias', true], ['dilation', 1]],
  MaxPool2d: ['kernel_size', ['stride', null], ['padding', 0], ['dilation', 1], ['return_indices', false], ['ceil_mode', false]],
  AvgPool2d: ['kernel_size', ['stride', null], ['padding', 0], ['ceil_mode', false], ['count_include_pad', true], ['divisor_override', null]],
  AdaptiveAvgPool2d: ['output_size'],
  AdaptiveMaxPool2d: ['output_size', ['return_indices', false]],
  Upsample: [['size', null], ['scale_factor', null], ['mode', 'nearest'], ['align_corners', null]],
  ReLU: [['inplace', false]],
  LeakyReLU: [['negative_slope', 0.01], ['inplace', false]],
  ELU: [['alpha', 1], ['inplace', false]],
  GELU: [['approximate', 'none']],
  SiLU: [['inplace', false]],
  Sigmoid: [],
  Tanh: [],
  Softplus: [['beta', 1], ['threshold', 20]],
  Softmax: [['dim', null]],
  BatchNorm1d: ['num_features', ['eps', 1e-5], ['momentum', 0.1], ['affine', true], ['track_running_stats', true]],
  BatchNorm2d: ['num_features', ['eps', 1e-5], ['momentum', 0.1], ['affine', true], ['track_running_stats', true]],
  LayerNorm: ['normalized_shape', ['eps', 1e-5], ['elementwise_affine', true], ['bias', true]],
  GroupNorm: ['num_groups', 'num_channels', ['eps', 1e-5], ['affine', true]],
  Dropout: [['p', 0.5], ['inplace', false]],
  Flatten: [['start_dim', 1], ['end_dim', -1]],
  Unflatten: ['dim', 'unflattened_size'],
  Identity: [],
  Embedding: ['num_embeddings', 'embedding_dim', ['padding_idx', null], ['max_norm', null], ['norm_type', 2], ['scale_grad_by_freq', false], ['sparse', false]],
  LSTM: ['input_size', 'hidden_size', ['num_layers', 1], ['bias', true], ['batch_first', false], ['dropout', 0], ['bidirectional', false], ['proj_size', 0]],
  GRU: ['input_size', 'hidden_size', ['num_layers', 1], ['bias', true], ['batch_first', false], ['dropout', 0], ['bidirectional', false]],
  MultiheadAttention: ['embed_dim', 'num_heads', ['dropout', 0], ['bias', true], ['add_bias_kv', false], ['add_zero_attn', false], ['kdim', null], ['vdim', null], ['batch_first', false]],
};

function bind(sigName, sig, args, line) {
  const out = {};
  const names = sig.map((s) => (Array.isArray(s) ? s[0] : s));
  let pos = 0;
  for (const a of args) {
    if (a.star) fail(`Write the arguments of ${sigName} out instead of using *.`, line);
    if (a.name === undefined) {
      if (pos >= names.length) fail(`${sigName} takes at most ${names.length} arguments, but gets more.`, line);
      out[names[pos++]] = a.value;
    } else {
      if (!names.includes(a.name)) fail(`${sigName} has no argument called “${a.name}”.`, line);
      if (a.name in out) fail(`${sigName} gets “${a.name}” twice.`, line);
      out[a.name] = a.value;
    }
  }
  for (const s of sig) {
    if (Array.isArray(s)) { if (!(s[0] in out)) out[s[0]] = s[1]; }
    else if (!(s in out)) fail(`${sigName} needs “${s}”.`, line);
  }
  return out;
}

const isInt = (v) => Number.isInteger(v);
function intArg(v, what, line, min = 0) {
  if (Array.isArray(v)) {
    if (v.length === 2 && v[0] === v[1]) v = v[0];
    else if (v.length === 2) fail(`${what} (${v.join(', ')}) isn't square. The builder only has square sizes, so use one number.`, line);
  }
  if (!isInt(v) || v < min) fail(`${what} should be a whole number${min ? ` of at least ${min}` : ''}, not ${show(v)}.`, line);
  return v;
}
function show(v) {
  if (v === null) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (Array.isArray(v)) return '(' + v.map(show).join(', ') + ')';
  if (typeof v === 'string') return `'${v}'`;
  if (typeof v === 'number') return String(v);
  return 'that value';
}

// A layer value: { kind: 'layer', type, params, declared, line, uid, label }
let uidCounter = 0;
function layer(type, params, line, declared, label) {
  return { kind: 'layer', type, params: Object.assign(defaultParams(type), params), declared: declared || {}, line, uid: ++uidCounter, label };
}

function makeModule(name, args, line) {
  if (!Object.hasOwn(SIG, name)) fail(`nn.${name} isn't one of the builder's blocks, so I can't check it.`, line);
  const a = bind('nn.' + name, SIG[name], args, line);
  const label = 'nn.' + name;
  switch (name) {
    case 'Linear':
      return layer('Linear', { out_features: intArg(a.out_features, 'out_features', line, 1), bias: !!a.bias }, line, { in: intArg(a.in_features, 'in_features', line, 1), what: 'in_features' }, label);
    case 'Conv2d': {
      if (a.groups !== 1) fail('Grouped convolutions (groups > 1) aren\u2019t in the builder.', line);
      if (a.padding_mode !== 'zeros') fail('Only padding_mode=\'zeros\' is in the builder.', line);
      const k = intArg(a.kernel_size, 'kernel_size', line, 1);
      const d = intArg(a.dilation, 'dilation', line, 1);
      const s = intArg(a.stride, 'stride', line, 1);
      let p = a.padding;
      if (p === 'valid') p = 0;
      else if (p === 'same') {
        if (s !== 1) fail('padding=\'same\' only works with stride 1.', line);
        if ((d * (k - 1)) % 2) fail('padding=\'same\' with an even kernel pads unevenly, which the builder can\u2019t do. Use a number.', line);
        p = (d * (k - 1)) / 2;
      } else p = intArg(p, 'padding', line);
      return layer('Conv2d', { out_channels: intArg(a.out_channels, 'out_channels', line, 1), kernel_size: k, stride: s, padding: p, dilation: d, bias: !!a.bias }, line,
        { in: intArg(a.in_channels, 'in_channels', line, 1), what: 'in_channels' }, label);
    }
    case 'ConvTranspose2d':
      if (a.groups !== 1 || a.dilation !== 1) fail('The builder\u2019s ConvTranspose2d has no groups or dilation.', line);
      return layer('ConvTranspose2d', {
        out_channels: intArg(a.out_channels, 'out_channels', line, 1), kernel_size: intArg(a.kernel_size, 'kernel_size', line, 1),
        stride: intArg(a.stride, 'stride', line, 1), padding: intArg(a.padding, 'padding', line), output_padding: intArg(a.output_padding, 'output_padding', line), bias: !!a.bias,
      }, line, { in: intArg(a.in_channels, 'in_channels', line, 1), what: 'in_channels' }, label);
    case 'MaxPool2d':
    case 'AvgPool2d': {
      if (a.ceil_mode) fail('ceil_mode=True changes the output size, and the builder doesn\u2019t have it.', line);
      if (name === 'MaxPool2d' && a.dilation !== 1) fail('Dilated pooling isn\u2019t in the builder.', line);
      const k = intArg(a.kernel_size, 'kernel_size', line, 1);
      const s = a.stride === null ? 0 : intArg(a.stride, 'stride', line, 1);
      return layer(name, { kernel_size: k, stride: s === k ? 0 : s, padding: intArg(a.padding, 'padding', line) }, line, null, label);
    }
    case 'AdaptiveAvgPool2d':
    case 'AdaptiveMaxPool2d': {
      const o = a.output_size;
      if (!(o === 1 || (Array.isArray(o) && o.length === 2 && o[0] === 1 && o[1] === 1))) fail(`The builder's ${name} only makes 1×1 outputs, so use output_size 1.`, line);
      return layer(name, {}, line, null, label);
    }
    case 'Upsample': {
      if (a.size !== null) fail('Use scale_factor instead of size: the builder\u2019s Upsample scales by a whole number.', line);
      const f = Array.isArray(a.scale_factor) && a.scale_factor[0] === a.scale_factor[1] ? a.scale_factor[0] : a.scale_factor;
      if (!isInt(f) || f < 1) fail('scale_factor should be a whole number, such as 2.', line);
      if (!['nearest', 'bilinear'].includes(a.mode)) fail('mode should be \'nearest\' or \'bilinear\'.', line);
      return layer('Upsample', { scale_factor: f, mode: a.mode }, line, null, label);
    }
    case 'ReLU': case 'GELU': case 'SiLU': case 'Sigmoid': case 'Tanh':
      return layer(name, {}, line, null, label);
    case 'Softplus':
      if (a.beta !== 1) fail('The builder\u2019s Softplus has beta = 1.', line);
      return layer('Softplus', {}, line, null, label);
    case 'LeakyReLU':
      return layer('LeakyReLU', { negative_slope: num(a.negative_slope, 'negative_slope', line) }, line, null, label);
    case 'ELU':
      return layer('ELU', { alpha: num(a.alpha, 'alpha', line) }, line, null, label);
    case 'Softmax':
      if (a.dim === null) fail('Give Softmax a dim, such as nn.Softmax(dim=1). Without one PyTorch has to guess.', line);
      return layer('Softmax', {}, line, { softmaxDim: a.dim }, label);
    case 'BatchNorm1d':
    case 'BatchNorm2d':
      return layer('BatchNorm', { momentum: num(a.momentum, 'momentum', line), eps: num(a.eps, 'eps', line) }, line,
        { in: intArg(a.num_features, 'num_features', line, 1), what: 'num_features', bn: name }, label);
    case 'LayerNorm': {
      const shape = Array.isArray(a.normalized_shape) ? a.normalized_shape : [a.normalized_shape];
      shape.forEach((v) => intArg(v, 'normalized_shape', line, 1));
      return layer('LayerNorm', { eps: num(a.eps, 'eps', line) }, line, { lnShape: shape }, label);
    }
    case 'GroupNorm':
      return layer('GroupNorm', { num_groups: intArg(a.num_groups, 'num_groups', line, 1), eps: num(a.eps, 'eps', line) }, line,
        { in: intArg(a.num_channels, 'num_channels', line, 1), what: 'num_channels' }, label);
    case 'Dropout': {
      const p = num(a.p, 'p', line);
      if (p < 0 || p >= 1) fail('Dropout p should be at least 0 and below 1.', line);
      return layer('Dropout', { p }, line, null, label);
    }
    case 'Flatten':
      if (a.start_dim !== 1 || a.end_dim !== -1) fail('Use nn.Flatten() with its defaults, which keep the batch dimension.', line);
      return layer('Flatten', {}, line, null, label);
    case 'Unflatten': {
      if (a.dim !== 1) fail('Use nn.Unflatten(1, (C, H, W)) to unflatten the features after the batch.', line);
      const shape = Array.isArray(a.unflattened_size) ? a.unflattened_size : [a.unflattened_size];
      return layer('Reshape', { shape: shape.join(', ') }, line, null, label);
    }
    case 'Identity':
      return { kind: 'identity' };
    case 'Embedding':
      if (a.padding_idx !== null || a.max_norm !== null) fail('The builder\u2019s Embedding has no padding_idx or max_norm.', line);
      return layer('Embedding', { num_embeddings: intArg(a.num_embeddings, 'num_embeddings', line, 1), embedding_dim: intArg(a.embedding_dim, 'embedding_dim', line, 1) }, line, { tokens: true }, label);
    case 'LSTM':
    case 'GRU': {
      if (a.batch_first !== true) fail(`Use ${label}(…, batch_first=True): the builder's sequences are (batch, length, features).`, line);
      if (a.num_layers !== 1) fail(`The builder's ${name} has one layer. Stack two ${name} blocks instead of num_layers=${a.num_layers}.`, line);
      if (a.bidirectional) fail(`The builder's ${name} isn't bidirectional.`, line);
      if (a.dropout || (name === 'LSTM' && a.proj_size)) fail(`The builder's ${name} has no dropout or proj_size.`, line);
      const spec = layer(name, { hidden_size: intArg(a.hidden_size, 'hidden_size', line, 1) }, line, { in: intArg(a.input_size, 'input_size', line, 1), what: 'input_size' }, label);
      spec.tupleOut = 'rnn';
      return spec;
    }
    case 'MultiheadAttention': {
      if (a.batch_first !== true) fail('Use nn.MultiheadAttention(…, batch_first=True): the builder\u2019s sequences are (batch, length, features).', line);
      if (a.kdim !== null || a.vdim !== null || a.add_bias_kv || a.add_zero_attn || !a.bias) fail('The builder\u2019s SelfAttention is the plain kind: no kdim, vdim, add_bias_kv, add_zero_attn, and with bias.', line);
      const spec = layer('SelfAttention', { heads: intArg(a.num_heads, 'num_heads', line, 1), causal: false }, line, { in: intArg(a.embed_dim, 'embed_dim', line, 1), what: 'embed_dim' }, label);
      spec.tupleOut = 'mha';
      return spec;
    }
    default:
      fail(`nn.${name} isn't one of the builder's blocks.`, line);
  }
}
function num(v, what, line) {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what} should be a number, not ${show(v)}.`, line);
  return v;
}

/* ------------------------------------------------------------ the trace */

class Trace {
  constructor(datasetShape) {
    this.nodes = [];
    this.edges = [];
    this.used = new Set();   // layer uids, to count parameters once per module
    this.datasetShape = datasetShape;
    this.input = this.node(layer('Input', { match: true }, 0, null, 'input'), []);
  }
  node(spec, inputs) {
    const id = 'c' + (this.nodes.length + 1);
    this.nodes.push({ id, type: spec.type, x: 0, y: this.nodes.length * 96, params: spec.params, line: spec.line, uid: spec.uid, declared: spec.declared, label: spec.label });
    inputs.forEach((t, i) => this.edges.push({ id: 'ce' + this.edges.length + '_' + i, from: t.node, to: id }));
    return { tensor: true, node: id };
  }
  apply(spec, x, line) {
    if (!x || !x.tensor) fail(`${spec.label || spec.type} needs a tensor, but gets ${describe(x)}.`, line);
    this.used.add(spec.uid);
    return this.node(Object.assign({}, spec, { line: spec.line || line }), [x]);
  }
}

function describe(v) {
  if (v && v.tensor) return 'a tensor';
  if (v && v.kind) return 'a module';
  if (v === BATCH) return 'the batch size';
  return show(v);
}

// Python-ish evaluation of one expression.
function evaluate(e, scope, ctx, line) {
  switch (e.k) {
    case 'num': case 'str': case 'const': return e.v;
    case 'tuple': case 'list': return e.items.map((i) => evaluate(i, scope, ctx, line));
    case 'neg': {
      const v = evaluate(e.a, scope, ctx, line);
      if (typeof v !== 'number') fail(`Can't negate ${describe(v)}.`, line);
      return -v;
    }
    case 'name': {
      // own names only: "toString" or "constructor" is not defined in Python just because every JS object has it
      if (Object.hasOwn(scope, e.v)) return scope[e.v];
      if (Object.hasOwn(ctx.globals, e.v)) return ctx.globals[e.v];
      if (['nn', 'F', 'torch'].includes(e.v)) fail(`“${e.v}” isn't imported. Add ${e.v === 'nn' ? 'import torch.nn as nn' : e.v === 'F' ? 'import torch.nn.functional as F' : 'import torch'} at the top.`, line);
      fail(`“${e.v}” isn't defined.`, line);
    }
    // falls through never
    case 'attr': {
      const o = evaluate(e.obj, scope, ctx, line);
      return getAttr(o, e.name, ctx, line);
    }
    case 'sub': {
      const o = evaluate(e.obj, scope, ctx, line);
      // The hidden state of an LSTM or GRU: h[-1] is the last step of its output.
      if (o && o.rnnState) return ctx.trace.apply(layer('SeqPool', { mode: 'last' }, line, null, 'h[-1]'), o.rnnState, line);
      if (o && o.tensor && e.slices) {
        // x[:, -1] and x[:, 0] (with any trailing :) pick a step of a sequence (N, L, D).
        const items = e.idx.items;
        const pickAt = items[1] && items[1].k !== 'slice' ? evaluate(items[1], scope, ctx, line) : null;
        if (items[0].k === 'slice' && (pickAt === -1 || pickAt === 0) && items.slice(2).every((i) => i.k === 'slice')) {
          return ctx.trace.apply(layer('SeqPool', { mode: pickAt === -1 ? 'last' : 'first' }, line, null, `x[:, ${pickAt}]`), o, line);
        }
        fail('Only x[:, -1] (the last step) and x[:, 0] (the first) are supported as slices here.', line);
      }
      const idx = evaluate(e.idx, scope, ctx, line);
      if (o && o.shapeOf) { if (idx === 0) return BATCH; fail('Only x.shape[0] (the batch size) is supported here.', line); }
      if (o && o.kind === 'seq') {
        if (!isInt(idx) || !o.items[idx < 0 ? o.items.length + idx : idx]) fail(`The Sequential has no layer ${idx}.`, line);
        return o.items[idx < 0 ? o.items.length + idx : idx];
      }
      if (Array.isArray(o) && isInt(idx)) return o[idx < 0 ? o.length + idx : idx];
      fail('I can\u2019t index that here.', line);
    }
    // falls through never
    case 'bin':
      return binop(e.op, evaluate(e.a, scope, ctx, line), evaluate(e.b, scope, ctx, line), ctx, line);
    case 'call': return call(e, scope, ctx, line);
    default: fail('I can\u2019t read this expression.', line);
  }
  return undefined;
}

function binop(op, a, b, ctx, line) {
  // x + self.positions, with self.positions = nn.Parameter(...): learned positions
  if (op === '+' && ((a && a.tensor && b && b.kind === 'param') || (b && b.tensor && a && a.kind === 'param'))) {
    return ctx.trace.apply(layer('Positions', {}, line, null, 'positions'), a.tensor ? a : b, line);
  }
  if (a && a.tensor && b && b.tensor) {
    if (op !== '+') fail(`Only + joins two tensors here (as a skip connection), not ${op}.`, line);
    return ctx.trace.node(layer('Add', {}, line, null, '+'), [a, b]);
  }
  if (typeof a === 'number' && typeof b === 'number') {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return a / b;
      case '//': return Math.floor(a / b);
      case '%': return a % b;
      case '**': return a ** b;
      default: break;
    }
  }
  fail(`Can't work out ${describe(a)} ${op} ${describe(b)}.`, line);
  return undefined;
}

function getAttr(o, name, ctx, line) {
  if (o && o.ns === 'torch' && name === 'nn') return ns('nn');
  if (o && o.ns === 'nn' && name === 'functional') return ns('F');
  if (o && o.ns) return { fn: o.ns + '.' + name };
  if (o && o.kind === 'inst') {
    if (name === 'training') return true;
    if (Object.hasOwn(o.attrs, name)) return o.attrs[name];
    if (Object.hasOwn(o.cls.methods, name)) return { method: name, inst: o };
    fail(`self.${name} is used before it is set. Define it in __init__.`, line);
  }
  if (o && o.tensor) {
    if (name === 'shape') return { shapeOf: o };
    return { tensorMethod: name, tensor: o };
  }
  if (o && o.kind === 'super') return { superInit: true };
  fail(`${describe(o)} has no “${name}”.`, line);
  return undefined;
}

function argValues(args, scope, ctx, line) {
  return args.map((a) => {
    if (a.star) {
      const v = evaluate(a.value, scope, ctx, line);
      return { star: true, value: v };
    }
    return { name: a.name, value: evaluate(a.value, scope, ctx, line) };
  });
}

function call(e, scope, ctx, stmtLine) {
  const line = e.ln || stmtLine;
  // super().__init__() and super(Net, self).__init__()
  if (e.fn.k === 'name' && e.fn.v === 'super') return { kind: 'super' };
  const fn = evaluate(e.fn, scope, ctx, line);
  if (fn && fn.superInit) return null;
  let args = argValues(e.args, scope, ctx, line);

  // nn.Sequential(...) and nn.X(...)
  if (fn && fn.fn && fn.fn.startsWith('nn.')) {
    const name = fn.fn.slice(3);
    if (name === 'Sequential') {
      const items = [];
      for (const a of args) {
        if (a.name) fail('nn.Sequential takes the layers in order, without names.', line);
        const vals = a.star ? a.value : [a.value];
        for (const v of vals) {
          if (!v || !['layer', 'seq', 'inst', 'identity'].includes(v.kind)) fail(`nn.Sequential gets ${describe(v)} where a layer should be.`, line);
          items.push(v);
        }
      }
      return { kind: 'seq', items };
    }
    if (name === 'Parameter') return { kind: 'param' };
    if (name === 'ModuleList') {
      const list = args[0] ? args[0].value : [];
      return { kind: 'list', items: list };
    }
    return makeModule(name, args, line);
  }
  // Calling a module (or Sequential, or one of your classes) on a tensor
  if (fn && fn.kind === 'layer' && fn.tupleOut === 'mha') {
    // self.attn(x, x, x): self-attention, the same tensor three times
    const pos = args.filter((a) => a.name === undefined);
    const kw = Object.fromEntries(args.filter((a) => a.name !== undefined).map((a) => [a.name, a.value]));
    if (pos.length !== 3 || !pos.every((a) => a.value === pos[0].value)) fail('Call nn.MultiheadAttention as self-attention: attn(x, x, x), with the same tensor three times.', line);
    if (kw.attn_mask !== undefined && kw.attn_mask !== null) fail('The checker can\u2019t follow an attention mask. For causal attention, use the SelfAttention class from the exported code, with causal=True.', line);
    return run(Object.assign({}, fn, { params: Object.assign({}, fn.params, { causal: !!kw.is_causal }) }), pos[0].value, ctx, line);
  }
  if (fn && ['layer', 'seq', 'inst', 'identity'].includes(fn.kind)) {
    if (args.length !== 1 || args[0].name) fail('Call a layer with one tensor, like self.conv1(x).', line);
    return run(fn, args[0].value, ctx, line);
  }
  // Your own classes: Net(), Block(16, 32)
  if (fn && fn.kind === 'class') return instantiate(fn, args, ctx, line);
  if (fn && fn.method) {
    if (fn.method === 'forward') return run(fn.inst, args[0] && args[0].value, ctx, line);
    fail(`Calling self.${fn.method}() isn't supported here.`, line);
  }
  if (fn && fn.tensorMethod) return tensorMethod(fn.tensorMethod, fn.tensor, args, ctx, line);
  if (fn && fn.fn) return functional(fn.fn, args, ctx, line);
  if (fn && fn.builtin) return fn.builtin(args, line);
  fail(`${e.fn.k === 'name' ? e.fn.v : 'That'} can't be called here.`, line);
  return undefined;
}

function run(mod, x, ctx, line) {
  if (mod.kind === 'identity') return x;
  if (mod.kind === 'layer' && mod.tupleOut === 'rnn') {
    // nn.LSTM / nn.GRU give (output, h_n), and an LSTM's h_n is (h_n, c_n)
    const out = ctx.trace.apply(mod, x, line);
    const h = { rnnState: out };
    return [out, mod.type === 'LSTM' ? [h, h] : h];
  }
  if (mod.kind === 'layer' && mod.tupleOut === 'mha') return [ctx.trace.apply(mod, x, line), null];
  if (mod.kind === 'layer') return ctx.trace.apply(mod, x, line);
  if (mod.kind === 'seq') return mod.items.reduce((t, m) => run(m, t, ctx, line), x);
  if (mod.kind === 'inst') {
    const f = mod.cls.methods.forward;
    if (!f) fail(`${mod.cls.name} has no forward method.`, mod.cls.line);
    if (ctx.depth > 20) fail('forward calls itself too many times.', line);
    ctx.depth++;
    const out = execFunction(f, mod, [{ value: x }], ctx);
    ctx.depth--;
    if (!out || !out.tensor) fail(`${mod.cls.name}.forward should return a tensor${out === undefined ? ', but it has no return' : ''}.`, f.line);
    return out;
  }
  fail('That can\u2019t be called on a tensor.', line);
  return undefined;
}

const HELPER_SIG = {
  LearnedPositions: ['length', 'dim'],
  SelfAttention: ['dim', 'heads', ['causal', false]],
  SeqLSTM: ['input_size', 'hidden_size'],
  SeqGRU: ['input_size', 'hidden_size'],
  SeqPool: [['mode', 'mean']],
};
function helperLayer(name, args, line) {
  const a = bind(name, HELPER_SIG[name], args, line);
  switch (name) {
    case 'LearnedPositions':
      return layer('Positions', {}, line, { posShape: [intArg(a.length, 'length', line, 1), intArg(a.dim, 'dim', line, 1)] }, name);
    case 'SelfAttention':
      return layer('SelfAttention', { heads: intArg(a.heads, 'heads', line, 1), causal: !!a.causal }, line, { in: intArg(a.dim, 'dim', line, 1), what: 'embed_dim' }, name);
    case 'SeqLSTM':
    case 'SeqGRU':
      return layer(name.slice(3), { hidden_size: intArg(a.hidden_size, 'hidden_size', line, 1) }, line, { in: intArg(a.input_size, 'input_size', line, 1), what: 'input_size' }, name);
    default:
      if (!['mean', 'max', 'last', 'first'].includes(a.mode)) fail('SeqPool takes "mean", "max", "last" or "first".', line);
      return layer('SeqPool', { mode: a.mode }, line, null, name);
  }
}

function instantiate(cls, args, ctx, line) {
  if (cls.builderHelper) return helperLayer(cls.builderHelper, args, line);
  if (cls.reshapeHelper) {
    // The builder's own Reshape(*shape) helper, from the exported code.
    const shape = args.map((a) => a.value);
    if (!shape.every((v) => isInt(v))) fail('Reshape takes whole numbers.', line);
    return layer('Reshape', { shape: shape.join(', ') }, line, null, 'Reshape');
  }
  if (!cls.isModule) fail(`${cls.name} should subclass nn.Module.`, cls.line);
  const inst = { kind: 'inst', cls, attrs: {} };
  const init = cls.methods.__init__;
  if (init) execFunction(init, inst, args, ctx);
  return inst;
}

// Calls a method: self, then the call's arguments ([{ name?, value }]).
function execFunction(f, self, args, ctx) {
  const scope = {};
  const params = f.params;
  if (params[0]) scope[params[0].name] = self;
  let pos = 1;
  for (const a of args) {
    if (a.name !== undefined) {
      if (!params.some((p) => p.name === a.name)) fail(`${f.name} has no argument called “${a.name}”.`, f.line);
      scope[a.name] = a.value;
    } else {
      if (pos >= params.length) fail(`${f.name} gets more arguments than it takes.`, f.line);
      scope[params[pos++].name] = a.value;
    }
  }
  for (const p of params) {
    if (!Object.hasOwn(scope, p.name)) {
      if (p.def) scope[p.name] = evaluate(p.def, {}, ctx, f.line);
      else fail(`${f.name} needs “${p.name}”.`, f.line);
    }
  }
  return execBody(f.body, scope, ctx);
}

const RETURN = Symbol('return');

function execBody(body, scope, ctx) {
  for (const st of body) {
    const r = execStatement(st, scope, ctx);
    if (r && r[RETURN]) return r.value;
  }
  return undefined;
}

function execStatement(st, scope, ctx) {
  const { text, line } = st;
  if (text === 'pass' || /^(assert|print)\b/.test(text)) return null;
  if (/^return\b/.test(text)) {
    const rest = text.slice(6).trim();
    const shift = st.map ? st.map.map(([o, l]) => [o - (text.length - rest.length), l]) : null;
    return { [RETURN]: true, value: rest ? evaluate(parseExpr(rest, line, shift), scope, ctx, line) : undefined };
  }
  if (/^(if|for|while|with|try|elif|else)\b/.test(text)) fail(`“${text.split(/\s/)[0]}” isn't supported in this checker. Write the layers out one by one.`, line);
  const asg = splitAssign(text, line);
  if (asg) {
    let value = evaluate(parseExpr(asg.value, line, shiftMap(st.map, asg.valueAt)), scope, ctx, line);
    if (asg.op) value = binop(asg.op, readTarget(asg.target, scope, ctx, line), value, ctx, line);
    assign(asg.target, value, scope, ctx, line);
    return null;
  }
  evaluate(parseExpr(text, line, st.map), scope, ctx, line);
  return null;
}

// The line map for a piece of a statement that starts at offset `from`.
function shiftMap(map, from) {
  return map ? map.map(([o, l]) => [o - from, l]) : null;
}

// "x = ...", "self.conv = ...", "x += y". Returns null if it isn't an assignment.
function splitAssign(text, line) {
  const toks = tokenize(text, line);
  let d = 0;
  for (let i = 0; i < toks.length; i++) {
    const { t, v, at } = toks[i];
    if (t !== 'op') continue;
    if ('([{'.includes(v)) d++;
    else if (')]}'.includes(v)) d--;
    else if (d === 0 && (v === '=' || v === '+=' || v === '-=' || v === '*=')) {
      const rest = text.slice(at + v.length);
      return { target: text.slice(0, at).trim(), value: rest.trim(), valueAt: at + v.length + (rest.length - rest.trimStart().length), op: v === '=' ? null : v[0] };
    } else if (d === 0 && v === ':') {
      // An annotated assignment: x: int = 3
      const eq = toks.findIndex((tk, j) => j > i && tk.v === '=');
      if (eq > 0) {
        const rest = text.slice(toks[eq].at + 1);
        return { target: text.slice(0, at).trim(), value: rest.trim(), valueAt: toks[eq].at + 1 + (rest.length - rest.trimStart().length), op: null };
      }
      return null;
    }
  }
  return null;
}

// "a, (b, c)" -> ["a", "(b, c)"]: the names of an unpacking, split at the top-level commas.
function splitTargets(target) {
  const out = [];
  let d = 0;
  let cur = '';
  for (const ch of target) {
    if (ch === '(' || ch === '[') d++;
    if (ch === ')' || ch === ']') d--;
    if (ch === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function assign(target, value, scope, ctx, line) {
  target = target.trim();
  if (/^[([].*[)\]]$/.test(target) && splitTargets(target.slice(1, -1)).length > 1) target = target.slice(1, -1);
  const parts = splitTargets(target);
  if (parts.length > 1) {
    if (!Array.isArray(value) || value.length !== parts.length) fail(`Can't unpack ${describe(value)} into ${parts.length} names.`, line);
    parts.forEach((p, i) => assign(p, value[i], scope, ctx, line));
    return;
  }
  const m = target.match(/^self\.(\w+)$/);
  if (m) {
    const self = scope.self;
    if (!self || self.kind !== 'inst') fail('self is only available inside a class method.', line);
    self.attrs[m[1]] = value;
    if (value && value.kind === 'layer' && !value.name) value.name = m[1];
    return;
  }
  if (/^\w+$/.test(target)) { scope[target] = value; return; }
  fail(`I can't assign to “${target}”.`, line);
}

function readTarget(target, scope, ctx, line) {
  return evaluate(parseExpr(target, line), scope, ctx, line);
}

/* ---------------------------------------------------- functional & methods */

// Python's int(): int(784 / 2) is the usual way to write a size worked out with /.
function pyInt(args, line) {
  if (args.length !== 1 || args[0].name !== undefined || args[0].star) fail('Give int() one value, like int(784 / 2).', line);
  const v = args[0].value;
  if (v === BATCH) return BATCH;                    // int(x.size(0))
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === 'string' && /^\s*[-+]?\d+\s*$/.test(v)) return parseInt(v, 10);
  fail(`int() can't make a whole number from ${describe(v)}.`, line);
  return undefined;
}

function bindSimple(name, names, args, line) {
  // names: ['input', 'dim', ['keepdim', false]]
  return bind(name, names, args, line);
}

const ACT_FN = {
  'F.relu': 'ReLU', 'torch.relu': 'ReLU', 'F.gelu': 'GELU', 'F.silu': 'SiLU', 'torch.sigmoid': 'Sigmoid', 'F.sigmoid': 'Sigmoid',
  'torch.tanh': 'Tanh', 'F.tanh': 'Tanh', 'F.softplus': 'Softplus',
};

function functional(name, args, ctx, line) {
  const t = ctx.trace;
  const x = args[0] && args[0].value;
  const apply = (spec) => t.apply(spec, x, line);
  if (Object.hasOwn(ACT_FN, name)) {
    const a = bindSimple(name, ['input', ['inplace', false], ['approximate', 'none'], ['beta', 1], ['threshold', 20]], args, line);
    if (a.beta !== 1) fail('The builder\u2019s Softplus has beta = 1.', line);
    return apply(layer(ACT_FN[name], {}, line, null, name));
  }
  switch (name) {
    case 'F.leaky_relu': {
      const a = bindSimple(name, ['input', ['negative_slope', 0.01], ['inplace', false]], args, line);
      return apply(layer('LeakyReLU', { negative_slope: num(a.negative_slope, 'negative_slope', line) }, line, null, name));
    }
    case 'F.elu': {
      const a = bindSimple(name, ['input', ['alpha', 1], ['inplace', false]], args, line);
      return apply(layer('ELU', { alpha: num(a.alpha, 'alpha', line) }, line, null, name));
    }
    case 'F.softmax': case 'torch.softmax': {
      const a = bindSimple(name, ['input', ['dim', null], ['dtype', null]], args, line);
      if (a.dim === null) fail('Give softmax a dim, such as F.softmax(x, dim=1).', line);
      return apply(layer('Softmax', {}, line, { softmaxDim: a.dim }, name));
    }
    case 'F.max_pool2d': case 'F.avg_pool2d': {
      const a = bindSimple(name, ['input', 'kernel_size', ['stride', null], ['padding', 0], ['dilation', 1], ['ceil_mode', false], ['return_indices', false], ['count_include_pad', true], ['divisor_override', null]], args, line);
      const spec = makeModule(name === 'F.max_pool2d' ? 'MaxPool2d' : 'AvgPool2d', [{ value: a.kernel_size }, { name: 'stride', value: a.stride }, { name: 'padding', value: a.padding }, { name: 'ceil_mode', value: a.ceil_mode }], line);
      return apply(spec);
    }
    case 'F.adaptive_avg_pool2d': case 'F.adaptive_max_pool2d': {
      const a = bindSimple(name, ['input', 'output_size', ['return_indices', false]], args, line);
      return apply(makeModule(name === 'F.adaptive_avg_pool2d' ? 'AdaptiveAvgPool2d' : 'AdaptiveMaxPool2d', [{ value: a.output_size }], line));
    }
    case 'F.dropout': {
      const a = bindSimple(name, ['input', ['p', 0.5], ['training', true], ['inplace', false]], args, line);
      return apply(makeModule('Dropout', [{ value: a.p }], line));
    }
    case 'F.interpolate': {
      const a = bindSimple(name, ['input', ['size', null], ['scale_factor', null], ['mode', 'nearest'], ['align_corners', null], ['recompute_scale_factor', null], ['antialias', false]], args, line);
      return apply(makeModule('Upsample', [{ name: 'size', value: a.size }, { name: 'scale_factor', value: a.scale_factor }, { name: 'mode', value: a.mode }], line));
    }
    case 'torch.flatten': {
      const a = bindSimple(name, ['input', ['start_dim', 0], ['end_dim', -1]], args, line);
      if (a.start_dim !== 1) fail(a.start_dim === 0 ? 'torch.flatten(x) also flattens the batch. Use torch.flatten(x, 1).' : 'Flatten from dimension 1, as in torch.flatten(x, 1).', line);
      if (a.end_dim !== -1) fail('Flatten to the end (end_dim=-1).', line);
      return apply(layer('Flatten', {}, line, null, name));
    }
    case 'torch.cat': case 'torch.concat': case 'torch.concatenate': {
      const a = bindSimple(name, ['tensors', ['dim', 0], ['out', null]], args, line);
      const list = a.tensors;
      if (!Array.isArray(list) || list.length < 2 || !list.every((v) => v && v.tensor)) fail('torch.cat takes a list of two or more tensors.', line);
      if (a.dim !== 1) fail(a.dim === 0 ? 'torch.cat with dim=0 joins along the batch. Use dim=1 to join channels or features.' : 'The builder\u2019s Concat joins along dim=1.', line);
      return t.node(layer('Concat', {}, line, null, name), list);
    }
    case 'torch.add': {
      const a = bindSimple(name, ['input', 'other'], args, line);
      return t.node(layer('Add', {}, line, null, name), [a.input, a.other]);
    }
    case 'torch.randn': case 'torch.zeros': case 'torch.ones': case 'torch.rand':
      return { tensorFactory: true };
    default:
      fail(`${name}() isn't something this checker knows.`, line);
  }
  return undefined;
}

function tensorMethod(name, x, args, ctx, line) {
  const t = ctx.trace;
  const vals = args.map((a) => a.value);
  switch (name) {
    case 'size':
      if (vals[0] === 0) return BATCH;
      fail('Only x.size(0), the batch size, is supported here.', line);
      break;
    case 'view': case 'reshape': {
      let dims = vals.length === 1 && Array.isArray(vals[0]) ? vals[0] : vals;
      if (!dims.length) fail(`${name} needs the new shape.`, line);
      // The first size is the batch: x.size(0), x.shape[0] or -1.
      if (dims[0] !== BATCH && dims[0] !== -1) fail(`The first size in x.${name}(...) should be the batch: x.size(0) or -1.`, line);
      if (dims[0] === -1 && dims.slice(1).includes(-1)) fail(`Only one size in x.${name}(...) can be -1.`, line);
      dims = dims.slice(1);
      if (!dims.length) fail(`x.${name}(-1) also flattens the batch. Use x.${name}(x.size(0), -1).`, line);
      if (!dims.every((d) => isInt(d) && (d >= 1 || d === -1))) fail(`The sizes in x.${name}(...) should be whole numbers.`, line);
      if (dims.length === 1) {
        // To one dimension, it's a flatten, but check the size if one is given.
        const spec = layer('Flatten', {}, line, dims[0] === -1 ? null : { flatSize: dims[0] }, `x.${name}`);
        return t.apply(spec, x, line);
      }
      return t.apply(layer('Reshape', { shape: dims.join(', ') }, line, null, `x.${name}`), x, line);
    }
    case 'flatten': {
      const a = bind('x.flatten', [['start_dim', 0], ['end_dim', -1]], args, line);
      if (a.start_dim === 2) fail('I can\u2019t follow x.flatten(2). Write the sizes instead: x.view(x.size(0), channels, -1).', line);
      if (a.start_dim !== 1) fail('x.flatten() also flattens the batch. Use x.flatten(1).', line);
      return t.apply(layer('Flatten', {}, line, null, 'x.flatten'), x, line);
    }
    case 'relu': return t.apply(layer('ReLU', {}, line, null, 'x.relu'), x, line);
    case 'sigmoid': return t.apply(layer('Sigmoid', {}, line, null, 'x.sigmoid'), x, line);
    case 'tanh': return t.apply(layer('Tanh', {}, line, null, 'x.tanh'), x, line);
    case 'softmax': {
      const a = bind('x.softmax', ['dim'], args, line);
      return t.apply(layer('Softmax', {}, line, { softmaxDim: a.dim }, 'x.softmax'), x, line);
    }
    case 'mean': {
      const a = bind('x.mean', [['dim', null], ['keepdim', false]], args, line);
      if (a.dim !== 1 || a.keepdim) fail('Only x.mean(dim=1), the mean over the steps of a sequence, is supported here.', line);
      return t.apply(layer('SeqPool', { mode: 'mean' }, line, null, 'x.mean'), x, line);
    }
    case 'contiguous': case 'float': case 'long': return x;
    default:
      fail(`x.${name}() isn't something this checker knows.`, line);
  }
  return undefined;
}

/* --------------------------------------------------------------- program */

function parseParams(text, line) {
  if (!text.trim()) return [];
  return text.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
    if (p.startsWith('*')) fail('*args and **kwargs aren\u2019t supported here.', line);
    const [nameType, def] = p.split('=').map((s) => s.trim());
    const name = nameType.split(':')[0].trim();
    return { name, def: def !== undefined ? parseExpr(def, line) : null };
  });
}

export function readCode(src, datasetShape) {
  uidCounter = 0;
  const problems = [];
  let graph = null;
  let an = null;
  let total = 0;
  try {
    const stmts = nest(logicalLines(src));
    const ctx = { globals: { print: { builtin: () => null }, int: { builtin: pyInt }, len: { builtin: (a) => (Array.isArray(a[0].value) ? a[0].value.length : 0) } }, trace: null, depth: 0 };
    let model = null;
    let modelLine = 0;
    const classes = [];
    for (const st of stmts) {
      const { text, line } = st;
      let m;
      if ((m = text.match(/^import\s+(.+)$/))) {
        for (const part of m[1].split(',')) {
          const [mod, alias] = part.trim().split(/\s+as\s+/);
          const name = alias || mod.split('.')[0];
          if (mod === 'torch') ctx.globals[name] = ns('torch');
          else if (mod === 'torch.nn') ctx.globals[alias || 'torch'] = alias ? ns('nn') : ns('torch');
          else if (mod === 'torch.nn.functional') ctx.globals[alias || 'torch'] = alias ? ns('F') : ns('torch');
        }
      } else if ((m = text.match(/^from\s+([\w.]+)\s+import\s+(.+)$/))) {
        for (const part of m[2].replace(/[()]/g, '').split(',')) {
          const [what, alias] = part.trim().split(/\s+as\s+/);
          const name = alias || what;
          if (m[1] === 'torch' && what === 'nn') ctx.globals[name] = ns('nn');
          else if (m[1] === 'torch.nn' && what === 'functional') ctx.globals[name] = ns('F');
          else if (m[1] === 'torch.nn' && (Object.hasOwn(SIG, what) || what === 'Sequential' || what === 'Module')) ctx.globals[name] = what === 'Module' ? { fn: 'nn.Module' } : { fn: 'nn.' + what };
        }
      } else if ((m = text.match(/^class\s+(\w+)\s*(?:\((.*)\))?\s*:$/))) {
        const base = (m[2] || '').trim();
        const cls = { kind: 'class', name: m[1], line, methods: {}, isModule: /(^|\.)Module$/.test(base) };
        // The builder's exported Reshape helper is read as a Reshape block, so its *shape isn't looked at.
        if (cls.isModule && /^(Reshape|View)$/.test(cls.name)) cls.reshapeHelper = true;
        for (const sub of cls.reshapeHelper ? [] : st.body) {
          const d = sub.text.match(/^def\s+(\w+)\s*\((.*)\)\s*(?:->.*)?:$/);
          if (d) cls.methods[d[1]] = { name: d[1], params: parseParams(d[2], sub.line), body: sub.body, line: sub.line };
        }
        // The builder's sequence helpers (codegen.js HELPERS) are read by name too.
        if (cls.isModule && Object.hasOwn(HELPER_SIG, cls.name)) cls.builderHelper = cls.name;
        if (cls.isModule && !cls.reshapeHelper && !cls.builderHelper && !cls.methods.forward) fail(`${cls.name} has no forward method.`, line);
        ctx.globals[cls.name] = cls;
        classes.push(cls);
      } else if (/^def\s/.test(text)) {
        // Top-level helper functions aren't needed for model code.
      } else if (/^(if|for|while|with|try)\b/.test(text)) {
        // e.g. if __name__ == "__main__": ... is skipped.
      } else {
        const asg = splitAssign(text, line);
        if (asg && /^\w+$/.test(asg.target)) {
          // Only module values matter at the top level; other lines (data, loss, optimizer) are skipped.
          let value;
          ctx.trace = ctx.trace || { node: () => fail('Make the model inside forward.', line) };
          try { value = evaluate(parseExpr(asg.value, line, shiftMap(st.map, asg.valueAt)), {}, Object.assign({}, ctx, { trace: { apply: () => ({}), node: () => ({}) } }), line); } catch (err) {
            if (/^(model|net|network)$/i.test(asg.target)) throw err;
            value = undefined;
          }
          ctx.globals[asg.target] = value;
          if (value && ['seq', 'inst', 'layer'].includes(value.kind) && (/^(model|net|network)$/i.test(asg.target) || !model)) {
            model = { value: asg.value, line, map: shiftMap(st.map, asg.valueAt) };
            modelLine = line;
          }
        }
      }
    }
    // Pick the model: the "model = ..." line, else the last nn.Module class.
    const trace = new Trace(datasetShape);
    ctx.trace = trace;
    let mod;
    if (model) {
      mod = evaluate(parseExpr(model.value, model.line, model.map), {}, ctx, model.line);
    } else {
      const cls = classes.filter((c) => c.isModule && !c.reshapeHelper && !c.builderHelper).at(-1);
      if (!cls) fail('I can\u2019t find a model. Write model = nn.Sequential(...), or a class that subclasses nn.Module.', 1);
      mod = instantiate(cls, [], ctx, cls.line);
      modelLine = cls.line;
    }
    const out = run(mod, trace.input, ctx, modelLine);
    if (!out || !out.tensor) fail('The model doesn\u2019t give back a tensor.', modelLine);
    graph = { nodes: trace.nodes, edges: trace.edges };
    an = analyze(graph, datasetShape);
    checkSizes(graph, an, problems);
    an = analyze(graph, datasetShape); // LayerNorm's "over" is only known once shapes are
    // Parameters count once per module, even if it's used twice.
    const counted = new Set();
    for (const id of an.order) {
      const n = graph.nodes.find((x) => x.id === id);
      if (counted.has(n.uid)) continue;
      counted.add(n.uid);
      total += an.params[id] || 0;
    }
    // A model that doesn't use every block it traced would be odd; outputs > 1 means a branch was left hanging.
    if (an.outputs.length > 1) {
      const loose = an.outputs.filter((id) => id !== out.node).map((id) => graph.nodes.find((n) => n.id === id));
      for (const n of loose) problems.push({ line: n.line, text: 'This result is never used, so it doesn\u2019t reach the output.' });
    }
    an.outputId = out.node;
  } catch (err) {
    // Anything else is the checker's own limit, not the student's mistake: say so, and keep the page working.
    if (err instanceof CodeError) {
      problems.push({ line: err.line, text: err.message });
    } else {
      problems.push({ line: 1, text: err instanceof RangeError ? 'This code is nested too deeply for the checker to follow.'
        : 'The checker couldn\u2019t follow this code. It may still be right: try it in Python.' });
      graph = null;
      an = null;
    }
  }
  return { graph, an, problems, total };
}

// Compares the sizes written in the code with the sizes that actually arrive.
function checkSizes(graph, an, problems) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  for (const id of an.order) {
    const n = byId[id];
    if (an.status[id] === 'error') {
      problems.push({ line: n.line, text: friendlyError(n, an.errors[id]) });
      continue;
    }
    if (an.status[id] !== 'ok' || !n.declared) continue;
    const s = an.inShapes[id] && an.inShapes[id][0];
    if (!s) continue;
    const d = n.declared;
    const name = n.label || n.type;
    const lastDim = ['in_features', 'input_size', 'embed_dim'].includes(d.what);
    if (lastDim && s.at(-1) !== d.in) {
      problems.push({ line: n.line, text: `${name} says ${d.what}=${d.in}, but the tensor arriving is ${fmtShape(s)}: ${s.at(-1)} features. Change ${d.in} to ${s.at(-1)}.` });
    } else if (d.what && !lastDim && s[0] !== d.in) {
      problems.push({ line: n.line, text: `${name} says ${d.what}=${d.in}, but the tensor arriving is ${fmtShape(s)}: ${s[0]} channel${s[0] === 1 ? '' : 's'}. Change ${d.in} to ${s[0]}.` });
    }
    if (d.bn === 'BatchNorm2d' && s.length !== 3) problems.push({ line: n.line, text: `BatchNorm2d needs (N, C, H, W), but gets ${fmtShape(s)}. Use BatchNorm1d.` });
    if (d.bn === 'BatchNorm1d' && s.length === 3) problems.push({ line: n.line, text: `BatchNorm1d gets the image ${fmtShape(s)}. Use BatchNorm2d.` });
    if (d.lnShape) {
      const last = [s.at(-1)];
      if (d.lnShape.join() === s.join()) n.params.over = 'all';
      else if (d.lnShape.join() === last.join()) n.params.over = 'last';
      else problems.push({ line: n.line, text: `LayerNorm(${d.lnShape.length === 1 ? d.lnShape[0] : '(' + d.lnShape.join(', ') + ')'}) doesn't match ${fmtShape(s)}. Use the last size (${s.at(-1)}) or the whole shape.` });
    }
    if (d.softmaxDim !== undefined && !(d.softmaxDim === 1 || (d.softmaxDim === -1 && s.length === 1))) {
      problems.push({ line: n.line, text: `Softmax over dim=${d.softmaxDim} doesn't give one probability per class here. Use dim=1.` });
    }
    if (d.posShape && d.posShape.join() !== s.join()) {
      problems.push({ line: n.line, text: `LearnedPositions(${d.posShape.join(', ')}) doesn't match the sequence arriving, ${fmtShape(s)}. Use LearnedPositions(${s.join(', ')}).` });
    }
    if (d.flatSize && an.shapes[id] && an.shapes[id][0] !== d.flatSize) {
      problems.push({ line: n.line, text: `The tensor has ${an.shapes[id][0]} values per sample (${fmtShape(s)}), so it can't be viewed as ${d.flatSize}. Use ${an.shapes[id][0]}, or -1.` });
    }
  }
}

function friendlyError(n, msg) {
  return `${n.label || n.type}: ${msg}`;
}

/* ------------------------------------------------------------ comparison */

// What a block is, in PyTorch terms, for comparing two models.
export function layerKey(node, an) {
  const def = BLOCK[node.type];
  if (node.type === 'Input') return 'input';
  if (node.type === 'Add') return 'add';
  if (node.type === 'Concat') return 'cat';
  const p = cleanParams(node.type, node.params);
  if (node.type === 'Reshape' && an.shapes[node.id] && an.shapes[node.id].length === 1) return 'nn.Flatten()';
  try { return def.torch(p, an.inShapes[node.id], an.shapes[node.id]); } catch (e) { return node.type; }
}

function linear(graph, an) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  // Drop no-op flattens (a Flatten on something already flat).
  return an.order.map((id) => byId[id]).filter((n) => !(n.type === 'Flatten' && an.inShapes[n.id] && an.inShapes[n.id][0].length === 1));
}

function signature(graph, an) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const memo = {};
  const skip = (n) => n.type === 'Flatten' && an.inShapes[n.id] && an.inShapes[n.id][0].length === 1;
  const sig = (id) => {
    if (memo[id]) return memo[id];
    const n = byId[id];
    const ins = graph.edges.filter((e) => e.to === id && e.from in an.shapes).map((e) => sig(e.from));
    if (skip(n)) return (memo[id] = ins[0]);
    if (n.type === 'Add') ins.sort();
    return (memo[id] = layerKey(n, an) + (ins.length ? '(' + ins.join(',') + ')' : ''));
  };
  return sig(an.outputId);
}

export function compareModels(code, graph, an) {
  const mine = linear(code.graph, code.an);
  const theirs = linear(graph, an);
  if (signature(code.graph, code.an) === signature(graph, an)) return { same: true };
  const pretty = (k) => (k === 'add' ? 'a + (skip connection)' : k === 'cat' ? 'torch.cat(..., dim=1)' : k);
  for (let i = 1; i < Math.max(mine.length, theirs.length); i++) {
    const a = theirs[i];
    const b = mine[i];
    if (!a) return { same: false, line: b.line, text: `The workspace model ends after ${theirs.length - 1} layers, but your code goes on with ${pretty(layerKey(b, code.an))}.` };
    if (!b) return { same: false, line: mine.at(-1).line, text: `Your code stops after ${mine.length - 1} layers. The workspace model goes on with ${pretty(layerKey(a, an))}.` };
    const ka = layerKey(a, an);
    const kb = layerKey(b, code.an);
    if (ka !== kb) return { same: false, line: b.line, text: `Layer ${i} should be ${pretty(ka)}, but your code has ${pretty(kb)}.` };
  }
  return { same: false, text: 'The layers are the same, but they\u2019re connected differently. Check the skip connections.' };
}
