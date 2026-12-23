/*
  Turns the graph into PyTorch code, and into a TensorFlow.js model for training.
*/
import { BLOCK, cleanParams, fmtShape, customAnalysis, className } from './blocks.js';
import { incoming, outgoing, expandCustom } from './graph.js';

const SHORT = {
  Linear: 'fc', Conv2d: 'conv', MaxPool2d: 'pool', AvgPool2d: 'pool', AdaptiveAvgPool2d: 'gap',
  AdaptiveMaxPool2d: 'gmp', Upsample: 'up', BatchNorm: 'bn', LayerNorm: 'ln', Dropout: 'drop',
  Flatten: 'flatten', Reshape: 'reshape', Softmax: 'softmax',
};

function paramsFor(node, datasetShape) {
  const p = cleanParams(node.type, node.params);
  if (node.type === 'Input' && p.match && datasetShape) p.shape = datasetShape.join(', ');
  return p;
}


function chain(graph, order) {
  return order.every((id, i) => {
    const ins = incoming(graph, id).filter((e) => order.includes(e.from));
    const outs = outgoing(graph, id).filter((e) => order.includes(e.to));
    return (i === 0 ? ins.length === 0 : ins.length === 1 && ins[0].from === order[i - 1]) && outs.length <= 1;
  });
}

const shapeComment = (an, id, o) => (o.showShapes ? `# -> ${fmtShape(an.shapes[id])}` : '');

// The PyTorch module for a block. A reusable block becomes a class of its own (see planCustom).
function moduleExpr(node, an, id, ctx) {
  const p = paramsFor(node, ctx.o.datasetShape);
  if (node.type !== 'Custom') return BLOCK[node.type].torch(p, an.inShapes[id], an.shapes[id]);
  const inShape = an.inShapes[id][0];
  const plan = planCustom(p, inShape, ctx);
  if (plan.args) return `${plan.name}(${plan.args(inShape[0], p.width).join(', ')})`;
  return `${plan.byConfig[configKey(p, inShape)]}()`;
}

const defKey = (p) => JSON.stringify([p.name, p.def]);
const configKey = (p, inShape) => JSON.stringify([p.width, inShape]);

// Every use of a reusable block in the model (and inside other blocks): { p, inShape }.
function customUses(graph, an, out, depth = 0) {
  if (depth > 6) return out;
  for (const id of an.order) {
    const n = graph.nodes.find((x) => x.id === id);
    if (n.type !== 'Custom' || an.status[id] !== 'ok') continue;
    const p = cleanParams('Custom', n.params);
    const inShape = an.inShapes[id][0];
    out.push({ p, inShape });
    const { graph: g, an: a } = customAnalysis(p, inShape);
    customUses(g, a, out, depth + 1);
  }
  return out;
}

/*
  How a reusable block is written in PyTorch. Ideally one class that takes its
  channels, like ResBlock(32) and ResBlock(64): numbers in its layers equal to
  the block's width become `width` (or `channels`, when the input always has
  as many channels), and numbers equal to the input channels `in_channels`.
  That class is only used if, filled in for every width and input the model
  uses, it gives exactly the layers of that use. Otherwise each use gets its own
  class (ResBlock, ResBlock2, ...).
*/
function planCustom(p, inShape, ctx) {
  const key = defKey(p);
  if (ctx.plans[key]) return ctx.plans[key];
  const uses = ctx.uses.filter((u) => defKey(u.p) === key);
  if (!uses.length) uses.push({ p, inShape });
  const configs = [];
  for (const u of uses) if (!configs.some((c) => configKey(c.p, c.inShape) === configKey(u.p, u.inShape))) configs.push(u);
  const base = className(p.name);
  const uniqueName = (b) => { let n = b; for (let i = 2; ctx.names.has(n); i++) n = b + i; ctx.names.add(n); return n; };
  const plan = { name: null, args: null, byConfig: {} };
  ctx.plans[key] = plan;

  const linesFor = (c, name, quiet) => {
    const { graph: g, an: a } = customAnalysis(c.p, c.inShape);
    const sub = Object.assign({}, a, { outputId: c.p.def.outputId });
    const o = quiet ? Object.assign({}, ctx.o, { showShapes: false }) : ctx.o;
    return classLines(g, sub, name, Object.assign({}, ctx, { o }), quiet);
  };
  // Try one class with arguments.
  const same = configs.every((c) => c.inShape[0] === c.p.width);
  const t = configs.find((c) => c.inShape[0] !== c.p.width) || configs[0];
  const tryName = base;
  if (!ctx.names.has(tryName)) {
    const sym = same ? { channels: t.p.width } : { in_channels: t.inShape[0], width: t.p.width };
    const concrete = linesFor(t, tryName, true);
    const template = concrete.map((line) => templateLine(line, sym));
    const fill = (vals) => template.map((line) => line.replace(/\b(in_channels|width|channels)\b(?!=)/g, (m) => String(vals[m])));
    const valsFor = (c) => (same ? { channels: c.p.width } : { in_channels: c.inShape[0], width: c.p.width });
    const ok = configs.every((c) => fill(valsFor(c)).join('\n') === linesFor(c, tryName, true).join('\n'));
    const usesSym = template.some((l) => /\b(in_channels|width|channels)\b/.test(l));
    if (ok && usesSym) {
      ctx.names.add(tryName);
      plan.name = tryName;
      plan.args = (inC, width) => (same ? [width] : [inC, width]);
      const params = same ? 'channels' : 'in_channels, width';
      plan.lines = template.map((l) => (l === '    def __init__(self):' ? `    def __init__(self, ${params}):` : l));
      ctx.classes.push(plan);
      return plan;
    }
  }
  // One class per way it's used.
  for (const c of configs) {
    const name = uniqueName(base);
    plan.byConfig[configKey(c.p, c.inShape)] = name;
    ctx.classes.push({ lines: linesFor(c, name, false) });
  }
  return plan;
}

// In the layer lines of __init__ (self.x = nn.Layer(...)), numbers equal to a value become its name.
function templateLine(line, sym) {
  const m = line.match(/^(\s+self\.\w+ = )(.*)$/);
  if (!m) return line;
  const rest = m[2].replace(/(?<![\w.])(\d+)(?![\w.])/g, (num, _d, off, str) => {
    if (str[off - 1] === '=' && /kernel_size=$|stride=$|padding=$|dilation=$|output_padding=$|scale_factor=$/.test(str.slice(0, off))) return num;
    const v = Number(num);
    for (const [name, val] of Object.entries(sym)) if (v === val) return name;
    return num;
  });
  return m[1] + rest;
}

// class Name(nn.Module) with __init__ and forward, for a graph that branches (or a block of yours).
function classLines(graph, an, name, ctx, quiet) {
  const o = ctx.o;
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const order = an.order;
  const names = {};
  const counts = {};
  for (const id of order.slice(1)) {
    const n = byId[id];
    if (n.type === 'Add' || n.type === 'Concat') continue;
    const base = n.type === 'Custom' ? className(cleanParams('Custom', n.params).name).toLowerCase() : SHORT[n.type] || n.type.toLowerCase();
    counts[base] = (counts[base] || 0) + 1;
    names[id] = base + counts[base];
  }
  // Drop the number when a kind of block is used once (flatten, not flatten1).
  for (const id of Object.keys(names)) {
    const base = names[id].replace(/\d+$/, '');
    if (counts[base] === 1) names[id] = base;
  }
  const init = [];
  for (const id of order.slice(1)) {
    if (names[id]) init.push(`        self.${names[id]} = ${moduleExpr(byId[id], an, id, ctx)}`);
  }
  // Variable names: reuse a name once nothing later needs the value it holds.
  const pos = Object.fromEntries(order.map((id, i) => [id, i]));
  const neededAfter = (holder, i) => outgoing(graph, holder).some((e) => e.to in pos && pos[e.to] > i);
  const vars = { [order[0]]: 'x' };
  const holder = { x: order[0] };
  const fwd = [];
  let fresh = 0;
  order.slice(1).forEach((id, k) => {
    const i = k + 1;
    const ins = incoming(graph, id).filter((e) => e.from in pos).map((e) => vars[e.from]);
    const t = byId[id].type;
    let expr;
    if (t === 'Add') expr = ins.join(' + ');
    else if (t === 'Concat') expr = `torch.cat([${ins.join(', ')}], dim=1)`;
    else expr = `self.${names[id]}(${ins[0]})`;
    const free = (v) => !(v in holder) || !neededAfter(holder[v], i);
    let v = ins.find(free) || (free('x') ? 'x' : null);
    if (!v) { do { v = fresh ? 'h' + fresh : 'h'; fresh++; } while (!free(v)); }
    vars[id] = v;
    holder[v] = id;
    fwd.push(o.showShapes ? `        ${(v + ' = ' + expr).padEnd(40)} ${shapeComment(an, id, o)}` : `        ${v} = ${expr}`);
  });
  fwd.push(`        return ${vars[an.outputId]}`);
  return [
    `class ${name}(nn.Module):`,
    '    def __init__(self):',
    '        super().__init__()',
    ...(init.length ? init : ['        pass']),
    '',
    '    def forward(self, x):',
    ...(quiet ? [] : [`        ${'# x: (N, ' + an.shapes[an.inputId].join(', ') + ')'}`]),
    ...fwd,
  ];
}

export function toPyTorch(graph, an, opts) {
  // showShapes: false leaves out the shape comments. training: extra lines (loss, optimizer)
  // and helper classes they need, from the Train tab. bare: only the model (and any helper
  // class it uses), with no imports or example lines, for the full training script.
  const o = Object.assign({ className: 'Net', datasetShape: null, showShapes: true, training: null, bare: false }, opts);
  if (!an.outputId) return '# Finish the model first: ' + an.problems.join(' ');
  // A block that can't be sized (say, an LSTM on images) can't be written out either.
  const unsized = an.order.filter((id) => !an.shapes[id]);
  if (unsized.length) {
    const bad = an.order.find((id) => an.status[id] === 'error') || unsized[0];
    const node = graph.nodes.find((n) => n.id === bad);
    return `# Fix the model first. ${node ? (BLOCK[node.type] ? BLOCK[node.type].label : node.type) + ': ' : ''}${(an.errors && an.errors[bad]) || 'this block has no shape yet.'}`;
  }
  const order = an.order;
  const flatNodes = expandCustom(graph).nodes;
  const usesReshape = flatNodes.some((n) => n.type === 'Reshape');
  const helpers = Object.keys(HELPERS).filter((h) => flatNodes.some((n) => BLOCK[n.type] && BLOCK[n.type].helper === h));
  const isChain = chain(graph, order);

  const inShape = an.shapes[an.inputId];
  const head = o.bare ? [] : [
    'import torch',
    'import torch.nn as nn',
  ];
  if (!o.bare && o.training && o.training.imports) head.push(...o.training.imports);
  if (!o.bare) head.push('');
  if (!o.bare && o.training && o.training.helpers) head.push('', ...o.training.helpers);
  if (usesReshape) {
    head.push(
      '',
      'class Reshape(nn.Module):',
      '    def __init__(self, *shape):',
      '        super().__init__()',
      '        self.shape = shape',
      '',
      '    def forward(self, x):',
      '        return x.reshape(x.size(0), *self.shape)',
      '',
    );
  }
  // The sequence blocks that PyTorch has no single module for.
  for (const h of helpers) head.push('', ...HELPERS[h], '');
  // Your reusable blocks become classes, one for each way a block is used (its width and input).
  const ctx = { o, classes: [], names: new Set([o.className]), plans: {}, uses: customUses(graph, an, []) };
  const body = [];
  if (isChain) {
    const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
    const items = order.slice(1).map((id) => {
      const expr = moduleExpr(byId[id], an, id, ctx) + ',';
      return o.showShapes ? `    ${expr.padEnd(44)} ${shapeComment(an, id, o)}` : `    ${expr}`;
    });
    body.push('', `model = nn.Sequential(`, ...items, ')');
  } else {
    body.push('', ...classLines(graph, an, o.className, ctx), '', '', `model = ${o.className}()`);
  }
  const lines = head.slice();
  if (ctx.classes.length) {
    // Two blank lines around each class, as in PEP 8.
    for (const c of ctx.classes) {
      while (lines.length && lines.at(-1) === '') lines.pop();
      lines.push('', '', ...c.lines);
    }
    while (body[0] === '') body.shift();
    lines.push('', '');
  }
  lines.push(...body);

  if (o.bare) {
    // No blank lines at the start: the caller places this under its own heading.
    while (lines.length && lines[0] === '') lines.shift();
    return lines.join('\n');
  }
  const sample = '(' + ['8'].concat(inShape).join(', ') + ')';
  const first = graph.nodes.find((n) => n.id === order[1]);
  const tokens = first && first.type === 'Embedding' ? cleanParams('Embedding', first.params).num_embeddings : 0;
  lines.push(
    '',
    tokens ? `x = torch.randint(0, ${tokens}, ${sample})  # a batch of 8 sequences of token numbers` : `x = torch.randn${sample}  # a batch of 8`,
    o.showShapes ? `print(model(x).shape)  # torch.Size([8, ${an.shapes[an.outputId].join(', ')}])` : 'print(model(x).shape)',
    o.showShapes ? `print(sum(p.numel() for p in model.parameters()), "parameters")  # ${an.total.toLocaleString('en-US')}` : 'print(sum(p.numel() for p in model.parameters()), "parameters")',
  );
  if (o.training) lines.push('', ...o.training.lines);
  lines.push('');
  return lines.join('\n');
}

// Builds a TensorFlow.js model from the graph. Images are stored [H, W, C] inside.
export function toTfModel(graph, an, datasetShape) {
  if (!an.outputId) throw new Error(an.problems[0] || 'The model isn\u2019t finished.');
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const inShape = an.shapes[an.inputId];
  const internal = inShape.length === 3 ? [inShape[1], inShape[2], inShape[0]] : inShape;
  const input = tf.input({ shape: internal });
  const sym = { [an.inputId]: input };
  const inner = {};
  for (const id of an.order.slice(1)) {
    const node = byId[id];
    const def = BLOCK[node.type];
    const ins = incoming(graph, id).filter((e) => e.from in sym).map((e) => sym[e.from]);
    const x = def.multiIn ? ins : ins[0];
    const record = {};
    sym[id] = def.tf(x, paramsFor(node, datasetShape), an.inShapes[id], an.shapes[id], record);
    if (record.inner) inner[id] = record.inner;
  }
  const model = tf.model({ inputs: input, outputs: sym[an.outputId] });
  model.builderSym = sym; // each block's output, to look inside the trained model (filters, feature maps)
  model.builderInner = inner; // a reusable block's insides: { sym, inner, graph, an }
  return model;
}

// Python classes for the blocks PyTorch doesn't have as one module (batch first, like the builder).
export const HELPERS = {
  LearnedPositions: [
    'class LearnedPositions(nn.Module):',
    '    def __init__(self, length, dim):',
    '        super().__init__()',
    '        self.positions = nn.Parameter(torch.randn(length, dim) * 0.02)',
    '',
    '    def forward(self, x):',
    '        return x + self.positions',
  ],
  SelfAttention: [
    'class SelfAttention(nn.Module):',
    '    def __init__(self, dim, heads, causal=False):',
    '        super().__init__()',
    '        self.attn = nn.MultiheadAttention(dim, heads, batch_first=True)',
    '        self.causal = causal',
    '',
    '    def forward(self, x):',
    '        mask = None',
    '        if self.causal:  # True above the diagonal: no looking ahead',
    '            mask = torch.triu(torch.ones(x.size(1), x.size(1), dtype=torch.bool, device=x.device), 1)',
    '        return self.attn(x, x, x, attn_mask=mask, need_weights=False)[0]',
  ],
  SeqLSTM: [
    'class SeqLSTM(nn.Module):',
    '    def __init__(self, input_size, hidden_size):',
    '        super().__init__()',
    '        self.rnn = nn.LSTM(input_size, hidden_size, batch_first=True)',
    '',
    '    def forward(self, x):',
    '        return self.rnn(x)[0]  # the output at every step',
  ],
  SeqGRU: [
    'class SeqGRU(nn.Module):',
    '    def __init__(self, input_size, hidden_size):',
    '        super().__init__()',
    '        self.rnn = nn.GRU(input_size, hidden_size, batch_first=True)',
    '',
    '    def forward(self, x):',
    '        return self.rnn(x)[0]  # the output at every step',
  ],
  SeqPool: [
    'class SeqPool(nn.Module):',
    '    def __init__(self, mode="mean"):',
    '        super().__init__()',
    '        self.mode = mode',
    '',
    '    def forward(self, x):',
    '        if self.mode == "mean":',
    '            return x.mean(dim=1)',
    '        if self.mode == "max":',
    '            return x.max(dim=1).values',
    '        return x[:, -1] if self.mode == "last" else x[:, 0]',
  ],
};
