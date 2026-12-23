/*
  Challenges for the model builder.

  Three kinds:
    fix     a broken model (and settings) to repair, then train to a target
    budget  reach a test accuracy within a parameter (and epoch) limit
    shape   build something with exact shapes or sizes; checked at once, no training

  Every target here was checked by training reference models the way the
  builder does (same defaults and starting weights), with some margin to spare.

  A challenge:
    id, kind, level, title, brief       what to do, in a sentence or two
    dataset                             built-in dataset it uses (shape puzzles: none)
    start()                             the graph to start from
    settings                            Train tab settings to load
    rules                               checked against the model; see checkRules
    target: { accuracy, maxEpochs }     train challenges: full test set accuracy
    hints, solution                     shown on request
*/
import { BLOCK, defaultParams, cleanParams, fmtShape } from './blocks.js';
import { uid, analyze, expandCustom } from './graph.js';

function node(type, params) {
  return { id: uid(), type, x: 0, y: 0, params: Object.assign(defaultParams(type), params || {}) };
}
// chain(['Input'], ['Flatten'], ['Linear', { out_features: 10 }]) -> graph
function chain(...specs) {
  const nodes = specs.map(([t, p]) => node(t, p));
  return { nodes, edges: nodes.slice(1).map((n, i) => ({ id: uid('e'), from: nodes[i].id, to: n.id })) };
}
const input = (shape) => ['Input', { match: false, shape }];
// A graph from nodes and wires by name: graph({ a: ['Input'], b: ['ReLU'] }, [['a', 'b']]). Wires into Add keep their order.
function graph(nodes, wires) {
  const made = Object.fromEntries(Object.entries(nodes).map(([k, [t, p]]) => [k, node(t, p)]));
  return { nodes: Object.values(made), edges: wires.map(([a, b]) => ({ id: uid('e'), from: made[a].id, to: made[b].id })) };
}
const defaults = { optimizer: 'adam', lr: 0.001, batchSize: 64, epochs: 5, limit: 0, earlyStop: false, patience: 3, loss: 'ce', smoothing: 0, gamma: 2, margin: 1 };
const settings = (over) => Object.assign({}, defaults, over);

export const KINDS = [
  { id: 'fix', label: 'Fix this model', note: 'Something is wrong. Find it, fix it, and train it to the target.' },
  { id: 'budget', label: 'Accuracy on a budget', note: 'Reach the accuracy with fewer parameters than the limit.' },
  { id: 'shape', label: 'Shape puzzles', note: 'Work out the sizes. Checked at once, with no training.' },
  { id: 'code', label: 'Write the code', note: 'Read a description, as a paper would give it, and write the PyTorch in the Code tab. Checked against the model it describes.' },
];

export const CHALLENGES = [
  /* ------------------------------------------------------------- fix */
  {
    id: 'fix-classes', kind: 'fix', level: 'Starter', title: 'Two classes?',
    brief: 'This MLP won’t even start training on MNIST. Fix it and reach 96% test accuracy in at most 3 epochs.',
    dataset: 'mnist', settings: settings({ epochs: 3 }),
    start: () => chain(['Input'], ['Flatten'], ['Linear', { out_features: 128 }], ['ReLU'], ['Linear', { out_features: 2 }]),
    rules: [{ t: 'dataset', id: 'mnist' }],
    target: { accuracy: 0.96, maxEpochs: 3 },
    hints: ['Look at the Train tab: it says what’s wrong before you train.', 'How many classes does MNIST have? The last layer gives one score per class.'],
    solution: 'MNIST has 10 digits, so the last Linear needs 10 out features, not 2. Cross-entropy expects one score per class.',
  },
  {
    id: 'fix-lr', kind: 'fix', level: 'Starter', title: 'Exploding learning rate',
    brief: 'A sensible MLP that gets 10% (chance level) on MNIST. Fix it and reach 95% in at most 2 epochs.',
    dataset: 'mnist', settings: settings({ optimizer: 'sgd', lr: 5, epochs: 2 }),
    start: () => chain(['Input'], ['Flatten'], ['Linear', { out_features: 128 }], ['ReLU'], ['Linear', { out_features: 10 }]),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'maxParams', n: 150000 }],
    target: { accuracy: 0.95, maxEpochs: 2 },
    hints: ['The model is fine. Look at the Train tab’s settings.', 'Each SGD step moves the weights by the learning rate times the gradient. What happens if the steps are huge?'],
    solution: 'The learning rate of 5 makes each step overshoot, so the loss blows up. With SGD, 0.05 reaches about 96% in 2 epochs; switching to Adam at 0.001 works too.',
  },
  {
    id: 'fix-linear', kind: 'fix', level: 'Starter', title: 'Three layers, one line',
    brief: 'Three Linear layers, but it stalls around 92% on MNIST, no better than a single layer. Fix it and reach 97% in at most 5 epochs.',
    dataset: 'mnist', settings: settings({ epochs: 5 }),
    start: () => chain(['Input'], ['Flatten'], ['Linear', { out_features: 256 }], ['Linear', { out_features: 128 }], ['Linear', { out_features: 10 }]),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'maxParams', n: 300000 }, { t: 'noTypes', types: ['Conv2d', 'ConvTranspose2d'], label: 'No convolutions' }],
    target: { accuracy: 0.97, maxEpochs: 5 },
    hints: ['What does Linear followed by Linear compute? Write it out: W₂(W₁x + b₁) + b₂.', 'Two linear maps in a row are still one linear map. Something has to bend the line between them.'],
    solution: 'Without activations, the three layers multiply out to one linear function, so the model is no stronger than logistic regression. Put a ReLU after the first two Linear layers: about 97.5%.',
  },
  {
    id: 'fix-sigmoid', kind: 'fix', level: 'Intermediate', title: 'The vanishing gradient',
    brief: 'A deep MLP of eight Sigmoid layers that never learns (about 11%). Reach 94% on MNIST in at most 3 epochs, keeping all eight hidden layers and plain SGD.',
    dataset: 'mnist', settings: settings({ optimizer: 'sgd', lr: 0.1, epochs: 3 }),
    start: () => {
      const specs = [['Input'], ['Flatten']];
      for (let i = 0; i < 8; i++) specs.push(['Linear', { out_features: 64 }], ['Sigmoid']);
      specs.push(['Linear', { out_features: 10 }]);
      return chain(...specs);
    },
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'minCount', type: 'Linear', n: 9, label: 'Keep all eight hidden Linear layers (9 Linear in all)' }, { t: 'optimizer', id: 'sgd', label: 'Optimizer: plain SGD' }],
    target: { accuracy: 0.94, maxEpochs: 3 },
    hints: ['Sigmoid’s slope is at most 0.25. Backprop multiplies one slope per layer.', '0.25 multiplied eight times is about 0.000015: the first layers barely get a gradient. Which activation has a slope of 1?'],
    solution: 'Each Sigmoid shrinks the gradient by at least 4×, so after eight layers almost nothing reaches the first ones. Swap the Sigmoids for ReLU (slope 1 for positive inputs): about 95.8% in 3 epochs. BatchNorm before each Sigmoid also helps.',
  },
  {
    id: 'fix-dropout', kind: 'fix', level: 'Starter', title: 'Too much regularization',
    brief: 'This MLP is stuck below 30% on MNIST. Reach 96% in at most 3 epochs without removing a layer.',
    dataset: 'mnist', settings: settings({ epochs: 3 }),
    start: () => chain(['Input'], ['Flatten'], ['Linear', { out_features: 256 }], ['ReLU'], ['Dropout', { p: 0.9 }], ['Linear', { out_features: 256 }], ['ReLU'], ['Dropout', { p: 0.9 }], ['Linear', { out_features: 10 }]),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'minCount', type: 'Linear', n: 3, label: 'Keep the three Linear layers' }],
    target: { accuracy: 0.96, maxEpochs: 3 },
    hints: ['Click the Dropout blocks. What does p mean?', 'With p = 0.9, nine of every ten values are zeroed while training, in two layers in a row.'],
    solution: 'Dropout with p = 0.9 throws away 90% of each layer’s outputs while training, so the network can hardly learn. Lower p to about 0.2 (or remove the Dropouts): about 97.4%.',
  },
  {
    id: 'fix-shrink', kind: 'fix', level: 'Intermediate', title: 'Nothing left to convolve',
    brief: 'This CNN doesn’t build: the image runs out of pixels. Fix it, keeping its three Conv2d layers, and reach 98% on MNIST in at most 3 epochs.',
    dataset: 'mnist', settings: settings({ epochs: 3 }),
    start: () => chain(['Input'], ['Conv2d', { out_channels: 16, kernel_size: 5, padding: 0 }], ['ReLU'], ['MaxPool2d'], ['Conv2d', { out_channels: 32, kernel_size: 5, padding: 0 }], ['ReLU'], ['MaxPool2d'], ['Conv2d', { out_channels: 64, kernel_size: 5, padding: 0 }], ['ReLU'], ['Flatten'], ['Linear', { out_features: 10 }]),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'count', type: 'Conv2d', n: 3, label: 'Keep three Conv2d layers' }, { t: 'maxParams', n: 100000 }],
    target: { accuracy: 0.98, maxEpochs: 3 },
    hints: ['Switch Shape checking on and follow the sizes down: 28 → ? → ? …', 'A 5×5 kernel with no padding takes 4 pixels off each size. What padding keeps the size the same?'],
    solution: 'With no padding the sizes go 28 → 24 → 12 → 8 → 4, and a 5×5 kernel can’t fit in 4×4. Padding 2 on each Conv2d keeps the size (28 → 28 → 14 → 14 → 7 → 7), giving about 99% in 3 epochs with 95,882 parameters.',
  },

  /* ------------------------------------------------------------- budget */
  {
    id: 'budget-mlp', kind: 'budget', level: 'Starter', title: 'MLP only',
    brief: 'Reach 97% on MNIST with no convolutions, in at most 5 epochs, with fewer than 110,000 parameters.',
    dataset: 'mnist', settings: settings({ epochs: 5 }),
    start: () => chain(['Input'], ['Flatten']),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'noTypes', types: ['Conv2d', 'ConvTranspose2d'], label: 'No convolutions' }, { t: 'maxParams', n: 110000 }],
    target: { accuracy: 0.97, maxEpochs: 5 },
    hints: ['One hidden layer is enough.', 'Flatten gives 784 features. A hidden layer of h units costs 784·h + h parameters, so h can be at most about 138.'],
    solution: 'Flatten → Linear(128) → ReLU → Linear(10) has 101,770 parameters and reaches about 97.3% in 5 epochs.',
  },
  {
    id: 'budget-tiny-cnn', kind: 'budget', level: 'Intermediate', title: 'Tiny but mighty',
    brief: 'Reach 98% on MNIST with fewer than 10,000 parameters, in at most 5 epochs.',
    dataset: 'mnist', settings: settings({ epochs: 5 }),
    start: () => chain(['Input']),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'maxParams', n: 10000 }],
    target: { accuracy: 0.98, maxEpochs: 5 },
    hints: ['A Linear layer on 784 inputs costs 7,840 parameters per 10 outputs. Convolutions share their weights, so they’re cheap.', 'Two small Conv2d layers (8 and 16 channels), each followed by ReLU and MaxPool2d, then Flatten and one Linear.'],
    solution: 'Conv2d(8, k3, p1) → ReLU → MaxPool2d → Conv2d(16, k3, p1) → ReLU → MaxPool2d → Flatten → Linear(10): 9,098 parameters, about 98.5% in 5 epochs.',
  },
  {
    id: 'budget-no-conv-tiny', kind: 'budget', level: 'Hard', title: 'Shrink the input',
    brief: 'Reach 95% on MNIST with fewer than 7,000 parameters and no convolutions, in at most 5 epochs. A single Linear layer on the 784 pixels is already over budget.',
    dataset: 'mnist', settings: settings({ epochs: 5 }),
    start: () => chain(['Input']),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'noTypes', types: ['Conv2d', 'ConvTranspose2d'], label: 'No convolutions' }, { t: 'maxParams', n: 7000 }],
    target: { accuracy: 0.95, maxEpochs: 5 },
    hints: ['A tiny hidden layer (784 → 8 → 10) only reaches about 91%. The 784 inputs are the expensive part.', 'Some blocks have no parameters but make the image smaller.'],
    solution: 'AvgPool2d(2) turns 28×28 into 14×14 for free, so Flatten gives 196 features. AvgPool2d → Flatten → Linear(32) → ReLU → Linear(10) has 6,634 parameters and reaches about 96%.',
  },
  {
    id: 'budget-one-epoch', kind: 'budget', level: 'Intermediate', title: 'One epoch',
    brief: 'Reach 97.5% on MNIST after a single epoch, with fewer than 60,000 parameters.',
    dataset: 'mnist', settings: settings({ epochs: 1 }),
    start: () => chain(['Input']),
    rules: [{ t: 'dataset', id: 'mnist' }, { t: 'maxParams', n: 60000 }],
    target: { accuracy: 0.975, maxEpochs: 1 },
    hints: ['With one pass over the data, the model has to learn fast. Convolutions help, and so does BatchNorm.', 'Conv2d(32) → BatchNorm → ReLU → MaxPool2d, then the same with 64 channels, then Flatten → Linear(10).'],
    solution: 'Conv2d(32, k3, p1) → BatchNorm → ReLU → MaxPool2d → Conv2d(64, k3, p1) → BatchNorm → ReLU → MaxPool2d → Flatten → Linear(10): 50,378 parameters, about 98.3% after one epoch. BatchNorm lets the network learn quickly from the start.',
  },
  {
    id: 'budget-fashion', kind: 'budget', level: 'Intermediate', title: 'Fashion on a budget',
    brief: 'Reach 89% on Fashion-MNIST with fewer than 30,000 parameters, in at most 5 epochs.',
    dataset: 'fashion', settings: settings({ epochs: 5 }),
    start: () => chain(['Input']),
    rules: [{ t: 'dataset', id: 'fashion' }, { t: 'maxParams', n: 30000 }],
    target: { accuracy: 0.89, maxEpochs: 5 },
    hints: ['An MLP stalls around 87–88% on Fashion-MNIST. Clothes need shapes and textures: try convolutions.', 'Two Conv2d layers (16 and 32 channels, kernel 3, padding 1), each with ReLU and MaxPool2d, then Flatten and Linear(10).'],
    solution: 'Conv2d(16) → ReLU → MaxPool2d → Conv2d(32) → ReLU → MaxPool2d → Flatten → Linear(10) has 20,490 parameters and reaches about 90% in 5 epochs. BatchNorm after each Conv2d adds a little more.',
  },
  {
    id: 'budget-cifar', kind: 'budget', level: 'Hard', title: 'CIFAR-10 in five',
    brief: 'Reach 65% on CIFAR-10 with fewer than 100,000 parameters, in at most 5 epochs. Training images help: load more in the Data tab.',
    dataset: 'cifar10', settings: settings({ epochs: 5 }),
    start: () => chain(['Input']),
    rules: [{ t: 'dataset', id: 'cifar10' }, { t: 'maxParams', n: 100000 }],
    target: { accuracy: 0.65, maxEpochs: 5 },
    hints: ['With only 10,000 training images even a good model stays near 55%. Load 50,000 in the Data tab.', 'Repeat Conv2d (padding 1) → BatchNorm → ReLU → MaxPool2d three times (32, 64, 64 channels), then Flatten → Linear(10).'],
    solution: 'Three blocks of Conv2d(k3, p1) → BatchNorm → ReLU → MaxPool2d with 32, 64 and 64 channels, then Flatten → Linear(10): 66,890 parameters, about 74% in 5 epochs on all 50,000 training images (about 67% on 20,000).',
  },

  /* ------------------------------------------------------------- shape */
  {
    id: 'shape-halve', kind: 'shape', level: 'Starter', title: 'Halve it',
    brief: 'Turn (1, 28, 28) into (8, 14, 14) with exactly one block: a Conv2d.',
    input: '1, 28, 28',
    start: () => chain(input('1, 28, 28')),
    rules: [{ t: 'input', shape: [1, 28, 28] }, { t: 'blocks', n: 1 }, { t: 'count', type: 'Conv2d', n: 1, label: 'The block is a Conv2d' }, { t: 'output', shape: [8, 14, 14] }],
    hints: ['Out size = ⌊(H + 2p − k) / s⌋ + 1.', 'Stride 2 roughly halves the size. Which padding makes a 3×3 kernel give exactly 14?'],
    solution: 'Conv2d(8, kernel 3, stride 2, padding 1): ⌊(28 + 2 − 3) / 2⌋ + 1 = 14. Kernel 4, stride 2, padding 1 and kernel 2, stride 2, padding 0 also work.',
  },
  {
    id: 'shape-same', kind: 'shape', level: 'Starter', title: 'Same size, bigger kernel',
    brief: 'Turn (3, 32, 32) into (32, 32, 32) with exactly one Conv2d whose kernel is 5×5.',
    input: '3, 32, 32',
    start: () => chain(input('3, 32, 32')),
    rules: [{ t: 'input', shape: [3, 32, 32] }, { t: 'blocks', n: 1 }, { t: 'kernel', type: 'Conv2d', k: 5, label: 'One Conv2d with a 5×5 kernel' }, { t: 'output', shape: [32, 32, 32] }],
    hints: ['With stride 1, a k×k kernel takes k − 1 pixels off each size.', 'Padding adds p on both sides.'],
    solution: 'Padding 2: 32 + 2·2 − 5 + 1 = 32. In general, padding (k − 1) / 2 keeps the size for an odd kernel with stride 1.',
  },
  {
    id: 'shape-down8', kind: 'shape', level: 'Intermediate', title: 'Down to 8×8',
    brief: 'Turn (3, 32, 32) into (64, 8, 8) using exactly two Conv2d blocks and nothing else.',
    input: '3, 32, 32',
    start: () => chain(input('3, 32, 32')),
    rules: [{ t: 'input', shape: [3, 32, 32] }, { t: 'blocks', n: 2 }, { t: 'count', type: 'Conv2d', n: 2, label: 'Two Conv2d blocks' }, { t: 'output', shape: [64, 8, 8] }],
    hints: ['32 → 8 is two halvings.', 'Each Conv2d can halve the size with stride 2.'],
    solution: 'Two Conv2d with kernel 3, stride 2, padding 1: 32 → 16 → 8, the second with 64 channels. Kernel 4, stride 4 in one of them (and stride 1, padding 1 in the other) works too.',
  },
  {
    id: 'shape-grow', kind: 'shape', level: 'Intermediate', title: 'Grow it back',
    brief: 'Turn (16, 7, 7) into (8, 28, 28) using only ConvTranspose2d blocks (at most two).',
    input: '16, 7, 7',
    start: () => chain(input('16, 7, 7')),
    rules: [{ t: 'input', shape: [16, 7, 7] }, { t: 'onlyTypes', types: ['ConvTranspose2d'], label: 'Only ConvTranspose2d blocks' }, { t: 'maxBlocks', n: 2 }, { t: 'output', shape: [8, 28, 28] }],
    hints: ['ConvTranspose2d out size = (H − 1)·s − 2p + k + output_padding.', 'Try kernel 2, stride 2: (7 − 1)·2 + 2 = 14.'],
    solution: 'Two ConvTranspose2d with kernel 2, stride 2 (7 → 14 → 28), the last with 8 channels. One block works too: kernel 4, stride 4 gives (7 − 1)·4 + 4 = 28.',
  },
  {
    id: 'shape-448', kind: 'shape', level: 'Intermediate', title: 'Exactly 448 parameters',
    brief: 'The input is (3, 32, 32). Build one Conv2d with exactly 448 parameters (bias included) whose output is still 32 × 32.',
    input: '3, 32, 32',
    start: () => chain(input('3, 32, 32')),
    rules: [{ t: 'input', shape: [3, 32, 32] }, { t: 'blocks', n: 1 }, { t: 'count', type: 'Conv2d', n: 1, label: 'One Conv2d' }, { t: 'exactParams', n: 448 }, { t: 'spatial', h: 32, w: 32, label: 'Output is 32 × 32' }],
    hints: ['A Conv2d has (in_channels · k · k + 1) · out_channels parameters when it has a bias.', 'With k = 3, each output channel costs 3·9 + 1 = 28. 448 / 28 = ?'],
    solution: '16 channels, kernel 3, padding 1: (3·3·3 + 1)·16 = 448. Kernel 1 with 112 channels also gives (3 + 1)·112 = 448.',
  },
  {
    id: 'shape-skip', kind: 'shape', level: 'Hard', title: 'Make the skip connection fit',
    brief: 'This residual model doesn’t build: the two paths into Add have different shapes. Make it build, keeping the Add with both paths, with output (10,).',
    input: '3, 32, 32',
    start: () => {
      const g = chain(input('3, 32, 32'), ['Conv2d', { out_channels: 16, kernel_size: 3, padding: 1 }], ['ReLU']);
      const stem = g.nodes.at(-1);
      const branch = chain(['Conv2d', { out_channels: 32, kernel_size: 3, stride: 2, padding: 1 }], ['BatchNorm'], ['ReLU'], ['Conv2d', { out_channels: 32, kernel_size: 3, padding: 1 }], ['BatchNorm']);
      const tail = chain(['Add'], ['ReLU'], ['AdaptiveAvgPool2d'], ['Flatten'], ['Linear', { out_features: 10 }]);
      return {
        nodes: [...g.nodes, ...branch.nodes, ...tail.nodes],
        edges: [...g.edges, ...branch.edges, ...tail.edges,
          { id: uid('e'), from: stem.id, to: branch.nodes[0].id },
          { id: uid('e'), from: branch.nodes.at(-1).id, to: tail.nodes[0].id },
          { id: uid('e'), from: stem.id, to: tail.nodes[0].id }],
      };
    },
    rules: [{ t: 'input', shape: [3, 32, 32] }, { t: 'add' }, { t: 'complete' }, { t: 'output', shape: [10] }],
    hints: ['Turn Shape checking on and compare the two shapes going into Add.', 'One path halves the size and doubles the channels. The skip path has to do the same.', 'ResNet puts a 1×1 Conv2d with stride 2 on the skip path.'],
    solution: 'The branch gives (32, 16, 16) but the skip path gives (16, 32, 32). Add a Conv2d(32, kernel 1, stride 2) on the skip path: a “projection shortcut”, as in ResNet. Making the branch keep 16 channels and stride 1 also works.',
  },

  /* ------------------------------------------------------------- write the code */
  // start(): only the Input, so the workspace doesn't give the answer away; answer(): the model the description gives.
  {
    id: 'code-mlp', kind: 'code', level: 'Starter', title: 'An MLP with dropout',
    brief: 'Write this model for MNIST as an nn.Sequential.',
    description: [
      'Flatten each 1×28×28 image to 784 numbers.',
      'A hidden layer of 256 units with ReLU, then dropout with p = 0.2.',
      'A hidden layer of 128 units with ReLU, then dropout with p = 0.2.',
      'A linear layer to the 10 classes (no softmax: the loss applies it).',
    ],
    dataset: 'mnist', start: () => chain(['Input']),
    answer: () => chain(['Input'], ['Flatten'], ['Linear', { out_features: 256 }], ['ReLU'], ['Dropout', { p: 0.2 }],
      ['Linear', { out_features: 128 }], ['ReLU'], ['Dropout', { p: 0.2 }], ['Linear', { out_features: 10 }]),
    rules: [],
    hints: ['nn.Linear needs the number of features coming in as well as going out: the first one is nn.Linear(784, 256).', 'nn.Dropout(0.2) goes after each ReLU.'],
    solution: 'nn.Sequential(nn.Flatten(), nn.Linear(784, 256), nn.ReLU(), nn.Dropout(0.2), nn.Linear(256, 128), nn.ReLU(), nn.Dropout(0.2), nn.Linear(128, 10)).',
  },
  {
    id: 'code-lenet', kind: 'code', level: 'Starter', title: 'LeNet-5, from the paper',
    brief: 'Write LeCun et al.’s LeNet-5 (1998), with today’s ReLU and max pooling, for MNIST.',
    description: [
      'C1: 6 filters of 5×5 with padding 2 (so 28×28 stays 28×28), then ReLU.',
      'S2: 2×2 max pooling.',
      'C3: 16 filters of 5×5, no padding, then ReLU.',
      'S4: 2×2 max pooling.',
      'Flatten, then fully connected layers of 120 and 84 units, each with ReLU, and 10 outputs.',
    ],
    dataset: 'mnist', start: () => chain(['Input']),
    answer: () => chain(['Input'], ['Conv2d', { out_channels: 6, kernel_size: 5, padding: 2 }], ['ReLU'], ['MaxPool2d', { kernel_size: 2 }],
      ['Conv2d', { out_channels: 16, kernel_size: 5, padding: 0 }], ['ReLU'], ['MaxPool2d', { kernel_size: 2 }], ['Flatten'],
      ['Linear', { out_features: 120 }], ['ReLU'], ['Linear', { out_features: 84 }], ['ReLU'], ['Linear', { out_features: 10 }]),
    rules: [],
    hints: ['After C3 and S4 the image is 16×5×5. How many numbers is that after Flatten?', 'The first fully connected layer is nn.Linear(16 * 5 * 5, 120).'],
    solution: 'Conv2d(1, 6, 5, padding=2), ReLU, MaxPool2d(2), Conv2d(6, 16, 5), ReLU, MaxPool2d(2), Flatten, Linear(400, 120), ReLU, Linear(120, 84), ReLU, Linear(84, 10).',
  },
  {
    id: 'code-vgg', kind: 'code', level: 'Medium', title: 'Two VGG stages',
    brief: 'Write a small VGG-style network for CIFAR-10.',
    description: [
      'Stage 1: two 3×3 convolutions with 32 filters and padding 1, each followed by ReLU, then 2×2 max pooling.',
      'Stage 2: the same with 64 filters.',
      'Flatten, then one linear layer to the 10 classes.',
    ],
    dataset: 'cifar10', start: () => chain(['Input']),
    answer: () => chain(['Input'],
      ['Conv2d', { out_channels: 32, kernel_size: 3, padding: 1 }], ['ReLU'], ['Conv2d', { out_channels: 32, kernel_size: 3, padding: 1 }], ['ReLU'], ['MaxPool2d', { kernel_size: 2 }],
      ['Conv2d', { out_channels: 64, kernel_size: 3, padding: 1 }], ['ReLU'], ['Conv2d', { out_channels: 64, kernel_size: 3, padding: 1 }], ['ReLU'], ['MaxPool2d', { kernel_size: 2 }],
      ['Flatten'], ['Linear', { out_features: 10 }]),
    rules: [],
    hints: ['CIFAR-10 images are 3×32×32: the first convolution is nn.Conv2d(3, 32, 3, padding=1).', 'Two poolings halve 32 twice: the last image is 64×8×8.'],
    solution: 'Conv2d(3, 32, 3, padding=1), ReLU, Conv2d(32, 32, 3, padding=1), ReLU, MaxPool2d(2), the same with 64, Flatten, Linear(64 * 8 * 8, 10).',
  },
  {
    id: 'code-resnet-stem', kind: 'code', level: 'Medium', title: 'The ResNet stem',
    brief: 'Write the first layers of ResNet (He et al., 2015), then a classifier, for CIFAR-10.',
    description: [
      'A 7×7 convolution with 64 filters, stride 2, padding 3 and no bias (BatchNorm comes next and has its own shift).',
      'Batch normalization, then ReLU.',
      '3×3 max pooling with stride 2 and padding 1.',
      'Global average pooling to 1×1 (nn.AdaptiveAvgPool2d), flatten, and a linear layer to the 10 classes.',
    ],
    dataset: 'cifar10', start: () => chain(['Input']),
    answer: () => chain(['Input'], ['Conv2d', { out_channels: 64, kernel_size: 7, stride: 2, padding: 3, bias: false }], ['BatchNorm'], ['ReLU'],
      ['MaxPool2d', { kernel_size: 3, stride: 2, padding: 1 }], ['AdaptiveAvgPool2d'], ['Flatten'], ['Linear', { out_features: 10 }]),
    rules: [],
    hints: ['nn.Conv2d(3, 64, kernel_size=7, stride=2, padding=3, bias=False).', 'For images the batch norm is nn.BatchNorm2d(64).'],
    solution: 'Conv2d(3, 64, 7, stride=2, padding=3, bias=False), BatchNorm2d(64), ReLU, MaxPool2d(3, stride=2, padding=1), AdaptiveAvgPool2d(1), Flatten, Linear(64, 10).',
  },
  {
    id: 'code-residual', kind: 'code', level: 'Hard', title: 'A residual block, as a class',
    brief: 'Write an nn.Module whose forward adds a shortcut, for CIFAR-10.',
    description: [
      'Stem: a 3×3 convolution from 3 to 32 channels with padding 1, BatchNorm, ReLU. Call its output x.',
      'Block: 3×3 convolution 32 → 32 with padding 1 and no bias, BatchNorm, ReLU, another such convolution, BatchNorm.',
      'Add x to the block’s output (the shortcut), then ReLU.',
      'Global average pooling to 1×1, flatten, and a linear layer to the 10 classes.',
    ],
    dataset: 'cifar10', start: () => chain(['Input']),
    answer: () => graph({
      i: ['Input'], c0: ['Conv2d', { out_channels: 32, kernel_size: 3, padding: 1 }], b0: ['BatchNorm'], r0: ['ReLU'],
      c1: ['Conv2d', { out_channels: 32, kernel_size: 3, padding: 1, bias: false }], b1: ['BatchNorm'], r1: ['ReLU'],
      c2: ['Conv2d', { out_channels: 32, kernel_size: 3, padding: 1, bias: false }], b2: ['BatchNorm'],
      add: ['Add'], r2: ['ReLU'], gap: ['AdaptiveAvgPool2d'], f: ['Flatten'], fc: ['Linear', { out_features: 10 }],
    }, [['i', 'c0'], ['c0', 'b0'], ['b0', 'r0'], ['r0', 'c1'], ['c1', 'b1'], ['b1', 'r1'], ['r1', 'c2'], ['c2', 'b2'],
      ['b2', 'add'], ['r0', 'add'], ['add', 'r2'], ['r2', 'gap'], ['gap', 'f'], ['f', 'fc']]),
    rules: [],
    starter: `import torch
import torch.nn as nn


class Net(nn.Module):
    def __init__(self):
        super().__init__()
        # the layers

    def forward(self, x):
        # the stem, the block with its shortcut, the classifier
        return x


model = Net()
`,
    hints: ['In forward: x = self.stem(x), then out = self.block(x), then out = torch.relu(out + x).', 'Make the layers in __init__ (self.conv1 = nn.Conv2d(32, 32, 3, padding=1, bias=False), …) and use them in forward.'],
    solution: 'The shortcut is just a + in forward: out = self.bn2(self.conv2(torch.relu(self.bn1(self.conv1(x))))); out = torch.relu(out + x). It works because the block keeps the shape 32×32×32.',
  },
  {
    id: 'code-autoencoder', kind: 'code', level: 'Hard', title: 'A convolutional autoencoder',
    brief: 'Write an autoencoder for MNIST: down to a small code and back up to a 1×28×28 image.',
    description: [
      'Encoder: a 3×3 convolution with 16 filters, stride 2 and padding 1, ReLU (now 16×14×14); then the same with 32 filters, ReLU (now 32×7×7).',
      'Decoder: a 3×3 transposed convolution to 16 channels with stride 2, padding 1 and output_padding 1, ReLU (back to 16×14×14); then one to 1 channel, the same way, and a Sigmoid (1×28×28, values from 0 to 1).',
    ],
    dataset: 'mnist', start: () => chain(['Input']),
    answer: () => chain(['Input'], ['Conv2d', { out_channels: 16, kernel_size: 3, stride: 2, padding: 1 }], ['ReLU'],
      ['Conv2d', { out_channels: 32, kernel_size: 3, stride: 2, padding: 1 }], ['ReLU'],
      ['ConvTranspose2d', { out_channels: 16, kernel_size: 3, stride: 2, padding: 1, output_padding: 1 }], ['ReLU'],
      ['ConvTranspose2d', { out_channels: 1, kernel_size: 3, stride: 2, padding: 1, output_padding: 1 }], ['Sigmoid']),
    rules: [],
    hints: ['nn.ConvTranspose2d(32, 16, 3, stride=2, padding=1, output_padding=1) turns 7×7 into 14×14.', 'The output size of a transposed convolution is (H − 1)·stride − 2·padding + kernel + output_padding.'],
    solution: 'Conv2d(1, 16, 3, 2, 1), ReLU, Conv2d(16, 32, 3, 2, 1), ReLU, ConvTranspose2d(32, 16, 3, 2, 1, output_padding=1), ReLU, ConvTranspose2d(16, 1, 3, 2, 1, output_padding=1), Sigmoid.',
  },
  {
    id: 'code-training-loop', kind: 'code', level: 'Medium', title: 'The whole training loop',
    brief: 'Write the model and a complete, correct training loop for MNIST. The Code tab checks the loop for the classic mistakes.',
    description: [
      'Model: Flatten, Linear to 128 with ReLU, Dropout(0.2), Linear to 10.',
      'An Adam optimizer (made once) and nn.CrossEntropyLoss.',
      'For each epoch: model.train(); for each (x, y) in train_loader: clear the gradients, forward, loss, backward, step.',
      'After each epoch: model.eval(), and under torch.no_grad() count the correct predictions on test_loader with argmax over the classes.',
    ],
    needsLoop: true,
    dataset: 'mnist', start: () => chain(['Input']),
    answer: () => chain(['Input'], ['Flatten'], ['Linear', { out_features: 128 }], ['ReLU'], ['Dropout', { p: 0.2 }], ['Linear', { out_features: 10 }]),
    rules: [],
    starter: `import torch
import torch.nn as nn

model = nn.Sequential(
    # the layers
)

# the optimizer and the loss

# train_loader and test_loader give batches (x, y)
for epoch in range(5):
    # train on every batch, then evaluate
    pass
`,
    hints: ['Inside the batch loop the order is optimizer.zero_grad(), loss = loss_fn(model(x), y), loss.backward(), optimizer.step().',
      'Evaluation leaves Dropout on unless you call model.eval(), and then the next epoch needs model.train() again.'],
    solution: 'optimizer.zero_grad() → forward → loss → loss.backward() → optimizer.step() for every batch; then model.eval() and torch.no_grad() for the test set, counting (model(x).argmax(dim=1) == y).sum().item(); model.train() at the start of the next epoch.',
    answerCode: `import torch
import torch.nn as nn

model = nn.Sequential(
    nn.Flatten(),
    nn.Linear(784, 128),
    nn.ReLU(),
    nn.Dropout(0.2),
    nn.Linear(128, 10),
)

optimizer = torch.optim.Adam(model.parameters(), lr=1e-3)
loss_fn = nn.CrossEntropyLoss()

for epoch in range(5):
    model.train()
    for x, y in train_loader:
        optimizer.zero_grad()
        loss = loss_fn(model(x), y)
        loss.backward()
        optimizer.step()

    model.eval()
    correct = 0
    with torch.no_grad():
        for x, y in test_loader:
            correct += (model(x).argmax(dim=1) == y).sum().item()
    print(epoch, correct / len(test_loader.dataset))
`,
  },
];

export const CHALLENGE = Object.fromEntries(CHALLENGES.map((c) => [c.id, c]));

const fmtInt = (n) => n.toLocaleString('en-US');
const sameShape = (a, b) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);

/*
  Checks the rules against a model. ctx = { datasetId, optimizer, showValues }.
  Returns [{ ok, text }], in order.
*/
export function checkRules(ch, graph, an, ctx) {
  // Count the layers inside reusable blocks too.
  const flat = expandCustom(graph);
  if (flat !== graph) { an = analyze(flat, an.inputId && an.shapes[an.inputId] ? an.shapes[an.inputId] : null); graph = flat; }
  const reach = new Set(an.order);
  const used = graph.nodes.filter((n) => reach.has(n.id) && n.type !== 'Input');
  const count = (t) => used.filter((n) => n.type === t).length;
  const outShape = an.outputId && an.status[an.outputId] === 'ok' ? an.shapes[an.outputId] : null;
  const complete = !!an.outputId && an.order.every((id) => an.status[id] === 'ok');
  const label = (t) => (BLOCK[t] ? BLOCK[t].label : t);
  // With shape checking off, don't give away the parameter count.
  const now = (v) => (ctx.showValues === false ? '' : ` (now ${v})`);
  return ch.rules.map((r) => {
    switch (r.t) {
      case 'dataset': {
        const names = { mnist: 'MNIST', fashion: 'Fashion-MNIST', cifar10: 'CIFAR-10' };
        return { ok: ctx.datasetId === r.id, text: `Dataset: ${names[r.id]}` };
      }
      case 'maxParams':
        return { ok: complete && an.total < r.n, text: `Fewer than ${fmtInt(r.n)} parameters` + (complete ? now(fmtInt(an.total)) : '') };
      case 'exactParams':
        return { ok: complete && an.total === r.n, text: `Exactly ${fmtInt(r.n)} parameters` + (complete ? now(fmtInt(an.total)) : '') };
      case 'noTypes':
        return { ok: r.types.every((t) => !count(t)), text: r.label };
      case 'onlyTypes':
        return { ok: used.length > 0 && used.every((n) => r.types.includes(n.type)), text: r.label };
      case 'count':
        return { ok: count(r.type) === r.n, text: r.label || `Exactly ${r.n} ${label(r.type)}` };
      case 'minCount':
        return { ok: count(r.type) >= r.n, text: r.label || `At least ${r.n} ${label(r.type)}` };
      case 'blocks':
        return { ok: used.length === r.n, text: `Exactly ${r.n} block${r.n === 1 ? '' : 's'} after the Input` + ` (now ${used.length})` };
      case 'maxBlocks':
        return { ok: used.length >= 1 && used.length <= r.n, text: `At most ${r.n} blocks after the Input` + ` (now ${used.length})` };
      case 'kernel': {
        const ns = used.filter((n) => n.type === r.type);
        return { ok: ns.length === 1 && cleanParams(r.type, ns[0].params).kernel_size === r.k, text: r.label };
      }
      case 'input': {
        const s = an.inputId ? an.shapes[an.inputId] : null;
        return { ok: sameShape(s, r.shape), text: `Input is ${fmtShape(r.shape)}` };
      }
      case 'output':
        return { ok: complete && sameShape(outShape, r.shape), text: `Output is ${fmtShape(r.shape)}` };
      case 'spatial':
        return { ok: complete && !!outShape && outShape.length === 3 && outShape[1] === r.h && outShape[2] === r.w, text: r.label };
      case 'complete':
        return { ok: complete, text: 'The model builds, with no red blocks' };
      case 'add': {
        const adds = used.filter((n) => n.type === 'Add' && graph.edges.filter((e) => e.to === n.id && reach.has(e.from)).length >= 2);
        return { ok: adds.length > 0, text: 'Keeps the Add, with both paths going into it' };
      }
      case 'optimizer':
        return { ok: ctx.optimizer === r.id, text: r.label };
      default:
        return { ok: false, text: 'Unknown rule' };
    }
  });
}
