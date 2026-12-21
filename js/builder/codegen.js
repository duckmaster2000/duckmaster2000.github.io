/*
  Turns the graph into PyTorch code, and into a TensorFlow.js model for training.
*/
import { BLOCK, cleanParams, fmtShape } from './blocks.js';
import { incoming, outgoing } from './graph.js';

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

export function toPyTorch(graph, an, opts) {
  // showShapes: false leaves out the shape comments. training: extra lines (loss, optimizer)
  // and helper classes they need, from the Train tab. bare: only the model (and any helper
  // class it uses), with no imports or example lines, for the full training script.
  const o = Object.assign({ className: 'Net', datasetShape: null, showShapes: true, training: null, bare: false }, opts);
  if (!an.outputId) return '# Finish the model first: ' + an.problems.join(' ');
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const order = an.order;
  const usesReshape = order.some((id) => byId[id].type === 'Reshape');
  const isChain = order.every((id, i) => {
    const ins = incoming(graph, id).filter((e) => order.includes(e.from));
    const outs = outgoing(graph, id).filter((e) => order.includes(e.to));
    return (i === 0 ? ins.length === 0 : ins.length === 1 && ins[0].from === order[i - 1]) && outs.length <= 1;
  });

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
  const moduleExpr = (id) => {
    const n = byId[id];
    return BLOCK[n.type].torch(paramsFor(n, o.datasetShape), an.inShapes[id], an.shapes[id]);
  };
  const shapeComment = (id) => (o.showShapes ? `# -> ${fmtShape(an.shapes[id])}` : '');

  const lines = head.slice();
  if (isChain) {
    const body = order.slice(1).map((id) => {
      const expr = moduleExpr(id) + ',';
      return o.showShapes ? `    ${expr.padEnd(44)} ${shapeComment(id)}` : `    ${expr}`;
    });
    lines.push('', `model = nn.Sequential(`, ...body, ')');
  } else {
    const names = {};
    const counts = {};
    for (const id of order.slice(1)) {
      const t = byId[id].type;
      if (t === 'Add' || t === 'Concat') continue;
      const base = SHORT[t] || t.toLowerCase();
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
      if (names[id]) init.push(`        self.${names[id]} = ${moduleExpr(id)}`);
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
      const inIds = incoming(graph, id).filter((e) => e.from in pos).map((e) => e.from);
      const ins = inIds.map((f) => vars[f]);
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
      fwd.push(o.showShapes ? `        ${(v + ' = ' + expr).padEnd(40)} ${shapeComment(id)}` : `        ${v} = ${expr}`);
    });
    fwd.push(`        return ${vars[an.outputId]}`);
    lines.push(
      '',
      `class ${o.className}(nn.Module):`,
      '    def __init__(self):',
      '        super().__init__()',
      ...(init.length ? init : ['        pass']),
      '',
      '    def forward(self, x):',
      `        ${'# x: (N, ' + inShape.join(', ') + ')'}`,
      ...fwd,
      '',
      '',
      `model = ${o.className}()`,
    );

  }

  if (o.bare) {
    // No blank lines at the start: the caller places this under its own heading.
    while (lines.length && lines[0] === '') lines.shift();
    return lines.join('\n');
  }
  const sample = '(' + ['8'].concat(inShape).join(', ') + ')';
  lines.push(
    '',
    `x = torch.randn${sample}  # a batch of 8`,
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
  for (const id of an.order.slice(1)) {
    const node = byId[id];
    const def = BLOCK[node.type];
    const ins = incoming(graph, id).filter((e) => e.from in sym).map((e) => sym[e.from]);
    const x = def.multiIn ? ins : ins[0];
    sym[id] = def.tf(x, paramsFor(node, datasetShape), an.inShapes[id], an.shapes[id]);
  }
  return tf.model({ inputs: input, outputs: sym[an.outputId] });
}
