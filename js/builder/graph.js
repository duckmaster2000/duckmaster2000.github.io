/*
  The model as a graph: nodes (blocks) and edges (connections).

    graph = { nodes: [{ id, type, x, y, params }], edges: [{ id, from, to }] }

  analyze() works out the order to run the blocks in, every block's output
  shape and parameter count, and anything that is wrong, with a message.
*/
import { BLOCK, cleanParams, fmtShape } from './blocks.js';

export function uid(prefix) {
  return (prefix || 'n') + Math.random().toString(36).slice(2, 9);
}

export function incoming(graph, id) {
  return graph.edges.filter((e) => e.to === id);
}
export function outgoing(graph, id) {
  return graph.edges.filter((e) => e.from === id);
}

// Would an edge from -> to create a loop?
export function createsCycle(graph, from, to) {
  if (from === to) return true;
  const seen = new Set();
  const stack = [to];
  while (stack.length) {
    const n = stack.pop();
    if (n === from) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const e of graph.edges) if (e.from === n) stack.push(e.to);
  }
  return false;
}

/*
  Returns {
    order: ids reachable from the Input, in run order,
    shapes: { id: shape }, inShapes: { id: [shapes] }, params: { id: count },
    errors: { id: message }, status: { id: 'ok' | 'error' | 'blocked' | 'loose' },
    inputId, outputId, outputs: [ids], total, problems: [messages for the whole model]
  }
*/
export function analyze(graph, datasetShape) {
  const res = {
    order: [], shapes: {}, inShapes: {}, params: {}, errors: {}, status: {},
    inputId: null, outputId: null, outputs: [], total: 0, problems: [],
  };
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const inputs = graph.nodes.filter((n) => n.type === 'Input');

  for (const n of graph.nodes) res.status[n.id] = 'loose';

  if (!inputs.length) {
    res.problems.push('Add an Input block to start the model.');
    return res;
  }
  res.inputId = inputs[0].id;
  for (const extra of inputs.slice(1)) {
    res.status[extra.id] = 'error';
    res.errors[extra.id] = 'A model here has one Input. Delete this one or connect from the first.';
  }

  // Everything reachable from the input, in topological order.
  const reach = new Set([res.inputId]);
  const stack = [res.inputId];
  while (stack.length) {
    const id = stack.pop();
    for (const e of outgoing(graph, id)) {
      if (byId[e.to] && !reach.has(e.to)) { reach.add(e.to); stack.push(e.to); }
    }
  }
  const indeg = {};
  for (const id of reach) indeg[id] = incoming(graph, id).filter((e) => reach.has(e.from)).length;
  const queue = [...reach].filter((id) => indeg[id] === 0);
  while (queue.length) {
    // Stable: take the top-most block first, so the order follows the picture.
    queue.sort((a, b) => byId[a].y - byId[b].y || byId[a].x - byId[b].x);
    const id = queue.shift();
    res.order.push(id);
    for (const e of outgoing(graph, id)) {
      if (reach.has(e.to) && --indeg[e.to] === 0) queue.push(e.to);
    }
  }

  for (const id of res.order) {
    const node = byId[id];
    const def = BLOCK[node.type];
    const p = cleanParams(node.type, node.params);
    const ins = incoming(graph, id).filter((e) => reach.has(e.from)).map((e) => e.from);
    if (ins.some((i) => !res.shapes[i])) {
      res.status[id] = 'blocked';
      res.errors[id] = 'Waiting for the block above it to be fixed.';
      continue;
    }
    const inShapes = ins.map((i) => res.shapes[i]);
    if (node.type === 'Input' && p.match && datasetShape) p.shape = datasetShape.join(', ');
    try {
      const out = def.infer(inShapes, p);
      if (out.some((d) => !Number.isFinite(d) || d < 1)) throw new Error(`That would give the shape ${fmtShape(out)}.`);
      res.shapes[id] = out;
      res.inShapes[id] = inShapes;
      res.params[id] = def.count ? def.count(inShapes, p, out) : 0;
      res.total += res.params[id];
      res.status[id] = 'ok';
    } catch (err) {
      res.status[id] = 'error';
      res.errors[id] = err.message;
    }
  }

  res.outputs = res.order.filter((id) => !outgoing(graph, id).some((e) => reach.has(e.to)));
  if (res.order.length === 1) {
    res.problems.push('Connect blocks below the Input to build the model.');
  } else if (res.outputs.length > 1) {
    res.problems.push(`The model has ${res.outputs.length} loose ends. Connect them so it has a single output.`);
  } else {
    res.outputId = res.outputs[0];
  }
  const broken = res.order.filter((id) => res.status[id] === 'error').length;
  if (broken) res.problems.push(broken === 1 ? 'One block has a problem.' : `${broken} blocks have problems.`);
  return res;
}

// Arrange blocks top to bottom by depth, side by side when the model branches.
export function tidy(graph, an) {
  const depth = {};
  for (const id of an.order) {
    const ins = incoming(graph, id).map((e) => e.from).filter((f) => f in depth);
    depth[id] = ins.length ? Math.max(...ins.map((f) => depth[f])) + 1 : 0;
  }
  const rows = [];
  for (const id of an.order) (rows[depth[id]] = rows[depth[id]] || []).push(id);
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const colW = 230;
  const rowH = 96;
  rows.forEach((row, r) => {
    row.sort((a, b) => byId[a].x - byId[b].x);
    row.forEach((id, i) => {
      byId[id].x = Math.round((i - (row.length - 1) / 2) * colW);
      byId[id].y = r * rowH;
    });
  });
  // Blocks that aren't connected go in a column to the right.
  let y = 0;
  const maxX = Math.max(0, ...an.order.map((id) => byId[id].x));
  for (const n of graph.nodes) {
    if (!(n.id in depth)) { n.x = maxX + colW + 40; n.y = y; y += rowH; }
  }
}
