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
    id: 'empty', name: 'Empty', note: 'Just the Input.', dataset: null,
    make: () => chain(['Input']),
  },
];
