/* Starting points. Positions are filled in by tidy(). */
import { defaultParams } from './blocks.js';
import { uid } from './graph.js';

function node(type, params) {
  return { id: uid(), type, x: 0, y: 0, params: Object.assign(defaultParams(type), params || {}) };
}

// chain(['Input'], ['Flatten'], ['Linear', { out_features: 10 }]) -> graph
function chain(...specs) {
  const nodes = specs.map(([t, p]) => node(t, p));
  const edges = nodes.slice(1).map((n, i) => ({ id: uid('e'), from: nodes[i].id, to: n.id }));
  return { nodes, edges };
}

function convBnRelu(c) {
  return [['Conv2d', { out_channels: c, kernel_size: 3, padding: 1, bias: false }], ['BatchNorm'], ['ReLU']];
}

function tinyResNet() {
  const g = chain(['Input'], ...convBnRelu(32));
  const stemOut = g.nodes.at(-1);
  const branch = chain(...convBnRelu(32), ['Conv2d', { out_channels: 32, kernel_size: 3, padding: 1, bias: false }], ['BatchNorm']);
  const tail = chain(['Add'], ['ReLU'], ['MaxPool2d'], ...convBnRelu(64), ['AdaptiveAvgPool2d'], ['Flatten'], ['Linear', { out_features: 10 }]);
  const add = tail.nodes[0];
  return {
    nodes: [...g.nodes, ...branch.nodes, ...tail.nodes],
    edges: [
      ...g.edges, ...branch.edges, ...tail.edges,
      { id: uid('e'), from: stemOut.id, to: branch.nodes[0].id },
      { id: uid('e'), from: branch.nodes.at(-1).id, to: add.id },
      { id: uid('e'), from: stemOut.id, to: add.id },
    ],
  };
}

// A small Transformer encoder for token sequences: embedding and positions, then attention and an MLP, each
// with a skip connection around it (pre-norm, as in GPT-2), then the mean over the steps.
function tinyTransformer() {
  const g = chain(['Input'], ['Embedding', { num_embeddings: 4, embedding_dim: 32 }], ['Positions']);
  const pos = g.nodes.at(-1);
  const attn = chain(['LayerNorm'], ['SelfAttention', { heads: 4 }]);
  const add1 = node('Add');
  const mlp = chain(['LayerNorm'], ['Linear', { out_features: 64 }], ['GELU'], ['Linear', { out_features: 32 }]);
  const tail = chain(['Add'], ['SeqPool', { mode: 'mean' }], ['Linear', { out_features: 2 }]);
  const add2 = tail.nodes[0];
  const e = (a, b) => ({ id: uid('e'), from: a.id, to: b.id });
  return {
    nodes: [...g.nodes, ...attn.nodes, add1, ...mlp.nodes, ...tail.nodes],
    edges: [...g.edges, ...attn.edges, ...mlp.edges, ...tail.edges,
      e(pos, attn.nodes[0]), e(attn.nodes.at(-1), add1), e(pos, add1),
      e(add1, mlp.nodes[0]), e(mlp.nodes.at(-1), add2), e(add1, add2)],
  };
}

// A ResNet basic block as a reusable block: two 3×3 convolutions and a skip connection.
export function resBlockDef() {
  const n = (id, type, params, y) => ({ id, type, x: 0, y, params: Object.assign(defaultParams(type), params || {}) });
  return {
    nodes: [
      n('in', 'Input', { match: false, shape: '32, 16, 16' }, 0),
      n('c1', 'Conv2d', { out_channels: 32, kernel_size: 3, padding: 1, bias: false }, 96),
      n('b1', 'BatchNorm', {}, 192),
      n('r1', 'ReLU', {}, 288),
      n('c2', 'Conv2d', { out_channels: 32, kernel_size: 3, padding: 1, bias: false }, 384),
      n('b2', 'BatchNorm', {}, 480),
      n('add', 'Add', {}, 576),
      n('r2', 'ReLU', {}, 672),
    ],
    edges: [
      { id: 'e1', from: 'in', to: 'c1' }, { id: 'e2', from: 'c1', to: 'b1' }, { id: 'e3', from: 'b1', to: 'r1' },
      { id: 'e4', from: 'r1', to: 'c2' }, { id: 'e5', from: 'c2', to: 'b2' }, { id: 'e6', from: 'b2', to: 'add' },
      { id: 'e7', from: 'in', to: 'add' }, { id: 'e8', from: 'add', to: 'r2' },
    ],
    inputId: 'in', outputId: 'r2', width0: 32,
  };
}
const resBlock = (width) => ['Custom', { name: 'ResBlock', ref: 'resblock', width, def: resBlockDef() }];

export const TEMPLATES = [
  {
    id: 'mlp', name: 'MLP', note: 'Two linear layers. Try it on MNIST.', dataset: 'mnist',
    make: () => chain(['Input'], ['Flatten'], ['Linear', { out_features: 128 }], ['ReLU'], ['Dropout', { p: 0.2 }], ['Linear', { out_features: 10 }]),
  },
  {
    id: 'lenet', name: 'LeNet-5', note: 'The classic small CNN for digits.', dataset: 'mnist',
    make: () => chain(
      ['Input'],
      ['Conv2d', { out_channels: 6, kernel_size: 5, padding: 2 }], ['ReLU'], ['MaxPool2d'],
      ['Conv2d', { out_channels: 16, kernel_size: 5, padding: 0 }], ['ReLU'], ['MaxPool2d'],
      ['Flatten'], ['Linear', { out_features: 120 }], ['ReLU'], ['Linear', { out_features: 84 }], ['ReLU'],
      ['Linear', { out_features: 10 }],
    ),
  },
  {
    id: 'cnn', name: 'CNN for CIFAR-10', note: 'Conv, BatchNorm and ReLU blocks, then pooling.', dataset: 'cifar10',
    make: () => chain(
      ['Input'], ...convBnRelu(32), ...convBnRelu(32), ['MaxPool2d'],
      ...convBnRelu(64), ...convBnRelu(64), ['MaxPool2d'], ['Dropout', { p: 0.25 }],
      ['Flatten'], ['Linear', { out_features: 256 }], ['ReLU'], ['Dropout', { p: 0.5 }], ['Linear', { out_features: 10 }],
    ),
  },
  {
    id: 'resnet', name: 'Residual block', note: 'A skip connection joined with Add, as in ResNet.', dataset: 'cifar10',
    make: tinyResNet,
  },
  {
    id: 'resnet-blocks', name: 'Mini ResNet', note: 'A reusable ResBlock, used three times at two widths.', dataset: 'cifar10',
    make: () => chain(
      ['Input'], ...convBnRelu(32), resBlock(32), resBlock(32), ['MaxPool2d'],
      ...convBnRelu(64), resBlock(64), ['AdaptiveAvgPool2d'], ['Flatten'], ['Linear', { out_features: 10 }],
    ),
  },
  {
    id: 'spiral-mlp', name: 'MLP for points', note: 'Two hidden layers bend the boundary around the spiral arms.', dataset: 'spirals',
    make: () => chain(['Input'], ['Linear', { out_features: 64 }], ['ReLU'], ['Linear', { out_features: 64 }], ['ReLU'], ['Linear', { out_features: 3 }]),
  },
  {
    id: 'lstm', name: 'LSTM for sequences', note: 'Embedding, an LSTM, then its last step. Try it on Brackets.', dataset: 'brackets',
    make: () => chain(['Input'], ['Embedding', { num_embeddings: 4, embedding_dim: 16 }], ['LSTM', { hidden_size: 32 }], ['SeqPool', { mode: 'last' }], ['Linear', { out_features: 2 }]),
  },
  {
    id: 'transformer', name: 'Tiny Transformer', note: 'Attention and an MLP, each with a skip connection. Try it on Brackets.', dataset: 'brackets',
    make: tinyTransformer,
  },
  {
    id: 'empty', name: 'Empty', note: 'Just the Input.', dataset: null,
    make: () => chain(['Input']),
  },
];
