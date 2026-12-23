/*
  Challenges for the model builder.

  Four kinds:
    build   implement a network from its description, in blocks or in PyTorch code; checked layer by layer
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
    steps                               build challenges: the description, one part per line
    reference()                         build challenges: the graphs that count as right (more than one when the
                                        same network can be built in different ways); see matchReference
    target: { accuracy, maxEpochs }     train challenges: full test set accuracy
    hints, solution                     shown on request
*/
import { BLOCK, defaultParams, cleanParams, fmtShape } from './blocks.js';
import { uid, analyze, expandCustom } from './graph.js';
import { layerKey } from './pycheck.js';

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

// For networks that branch. draw gets add(type, params, ...from), which places a block after the blocks
// "from" and gives back its id; run(from, ...specs), which places one after another; and x, the Input's id.
function net(shape, draw) {
  const g = { nodes: [], edges: [] };
  const add = (type, params, ...from) => {
    const n = node(type, params);
    g.nodes.push(n);
    for (const f of from) g.edges.push({ id: uid('e'), from: f, to: n.id });
    return n.id;
  };
  const run = (from, ...specs) => specs.reduce((at, [t, p]) => add(t, p, at), from);
  draw({ add, run, x: add('Input', { match: false, shape }) });
  return g;
}
const conv = (out_channels, kernel_size, padding, more) => ['Conv2d', Object.assign({ out_channels, kernel_size, padding, stride: 1 }, more)];
const convT = (out_channels, kernel_size, stride, padding, more) => ['ConvTranspose2d', Object.assign({ out_channels, kernel_size, stride, padding }, more)];
const linear = (out_features) => ['Linear', { out_features }];
const noBias = { bias: false };

// A build challenge: starts from its Input alone; its rules are the shapes, the parameter count and the layers.
const build = (c) => Object.assign({
  kind: 'build',
  start: () => chain(input(c.input)),
  rules: [{ t: 'input', shape: c.input.split(', ').map(Number) }, { t: 'output', shape: c.output }, { t: 'exactParams', n: c.params }, { t: 'built' }],
}, c);

export const KINDS = [
  { id: 'build', label: 'Implement it', note: 'Build a network from its description, with blocks or in the Code tab. Every layer is checked.' },
  { id: 'fix', label: 'Fix this model', note: 'Something is wrong. Find it, fix it, and train it to the target.' },
  { id: 'budget', label: 'Accuracy on a budget', note: 'Reach the accuracy with fewer parameters than the limit.' },
  { id: 'shape', label: 'Shape puzzles', note: 'Work out the sizes. Checked at once, with no training.' },
  { id: 'code', label: 'Write the training loop', note: 'Write the model and the whole training loop in the Code tab. The loop is checked for the classic mistakes.' },
];

export const CHALLENGES = [
  /* ------------------------------------------------------------- build */
  build({
    id: 'build-softmax', level: 'Starter', title: 'Softmax regression',
    brief: 'The simplest digit classifier: one weight for every pixel and class, and no hidden layer.',
    input: '1, 28, 28', output: [10], params: 7850,
    steps: ['Turn the 1 × 28 × 28 image into one long vector.', 'One linear layer gives a score for each of the 10 classes.', 'Stop at the raw scores: no activation and no softmax.'],
    reference: () => [chain(input('1, 28, 28'), ['Flatten'], linear(10))],
    hints: ['A Linear layer works on a vector, so the image has to be flattened first.', '7,850 = 784 · 10 weights + 10 biases.'],
    solution: 'Flatten → Linear(10). The softmax isn’t part of the model because nn.CrossEntropyLoss applies it to the raw scores itself.',
  }),
  build({
    id: 'build-mlp', level: 'Starter', title: 'A two-hidden-layer MLP',
    brief: 'A fully connected network that narrows from 784 pixels to 10 scores.',
    input: '1, 28, 28', output: [10], params: 235146,
    steps: ['Flatten the image.', 'A hidden layer of 256 units, then ReLU.', 'A hidden layer of 128 units, then ReLU.', '10 scores, with nothing after them.'],
    reference: () => [chain(input('1, 28, 28'), ['Flatten'], linear(256), ['ReLU'], linear(128), ['ReLU'], linear(10))],
    hints: ['A hidden layer is a Linear followed by its activation.', 'Three Linear layers: 784 → 256 → 128 → 10.'],
    solution: 'Flatten → Linear(256) → ReLU → Linear(128) → ReLU → Linear(10). Most of the 235,146 parameters are in the first layer: 784 · 256 + 256 = 200,960.',
  }),
  build({
    id: 'build-cnn', level: 'Starter', title: 'A first CNN',
    brief: 'Two rounds of convolution and pooling, then a linear classifier.',
    input: '1, 28, 28', output: [10], params: 20490,
    steps: ['A 3×3 convolution with 16 channels that keeps the image 28 × 28, then ReLU, then 2×2 max pooling.', 'The same again with 32 channels.', 'Flatten, then one linear layer to 10 scores.'],
    reference: () => [chain(input('1, 28, 28'), conv(16, 3, 1), ['ReLU'], ['MaxPool2d'], conv(32, 3, 1), ['ReLU'], ['MaxPool2d'], ['Flatten'], linear(10))],
    hints: ['A 3×3 kernel takes 2 pixels off each size. Which padding gives them back?', 'After two poolings the image is 7 × 7 with 32 channels: 1,568 features.'],
    solution: 'Conv2d(16, k3, p1) → ReLU → MaxPool2d → Conv2d(32, k3, p1) → ReLU → MaxPool2d → Flatten → Linear(10). In PyTorch the last layer is nn.Linear(32 * 7 * 7, 10).',
  }),
  build({
    id: 'build-patches', level: 'Starter', title: 'Cut an image into patches',
    brief: 'The first step of a Vision Transformer: turn an image into a short sequence of patch vectors.',
    input: '3, 32, 32', output: [128, 16], params: 24704,
    steps: ['Cut the image into 8 × 8 patches that don’t overlap, and map each patch to 128 numbers with the same linear map. One convolution does both.', 'Turn the 4 × 4 grid of patches into a sequence of 16, giving (128, 16).'],
    reference: () => [chain(input('3, 32, 32'), conv(128, 8, 0, { stride: 8 }), ['Reshape', { shape: '128, 16' }])],
    hints: ['If the kernel is as wide as the stride, the windows sit side by side.', 'After the convolution the shape is (128, 4, 4). In code, write x.view(x.size(0), 128, 16).'],
    solution: 'Conv2d(128, kernel 8, stride 8, padding 0) → Reshape(128, 16). Each filter sees one whole patch, so the convolution is a linear layer on 3 · 8 · 8 = 192 values, shared by all 16 patches. A real ViT then swaps the two dimensions to get (16, 128).',
  }),
  build({
    id: 'build-lenet', level: 'Intermediate', title: 'LeNet-5',
    brief: 'The 1998 network that read handwritten checks, with its tanh activations and average pooling. It takes 32 × 32 images.',
    input: '1, 32, 32', output: [10], params: 61706,
    steps: ['C1: 6 channels, 5×5 kernel, no padding, then tanh.', 'S2: 2×2 average pooling.', 'C3: 16 channels, 5×5 kernel, no padding, then tanh.', 'S4: 2×2 average pooling.', 'C5: 120 units, each connected to everything in S4, then tanh.', 'F6: 84 units, then tanh.', 'Output: 10 scores.'],
    reference: () => {
      const top = [input('1, 32, 32'), conv(6, 5, 0), ['Tanh'], ['AvgPool2d'], conv(16, 5, 0), ['Tanh'], ['AvgPool2d']];
      const end = [linear(84), ['Tanh'], linear(10)];
      return [
        chain(...top, ['Flatten'], linear(120), ['Tanh'], ...end),
        chain(...top, conv(120, 5, 0), ['Tanh'], ['Flatten'], ...end),
        chain(...top, conv(120, 5, 0), ['Flatten'], ['Tanh'], ...end),
      ];
    },
    hints: ['Follow the sizes: 32 → 28 → 14 → 10 → 5.', 'S4 gives (16, 5, 5), so C5 is a Linear on 400 features. A 5×5 convolution with 120 channels does the same thing.'],
    solution: 'Conv2d(6, k5) → Tanh → AvgPool2d → Conv2d(16, k5) → Tanh → AvgPool2d → Flatten → Linear(120) → Tanh → Linear(84) → Tanh → Linear(10). The original differed a little: its pooling had learned weights, and C3 looked at only some of S2’s channels.',
  }),
  build({
    id: 'build-vgg', level: 'Intermediate', title: 'Two VGG blocks',
    brief: 'VGG’s idea: two small 3×3 convolutions see as much as one 5×5, with fewer parameters.',
    input: '3, 32, 32', output: [128, 8, 8], params: 260160,
    steps: ['Block 1: a 3×3 convolution with 64 channels and ReLU, twice, then 2×2 max pooling.', 'Block 2: the same with 128 channels.', 'Only the pooling changes the height and width.'],
    reference: () => [chain(input('3, 32, 32'), conv(64, 3, 1), ['ReLU'], conv(64, 3, 1), ['ReLU'], ['MaxPool2d'], conv(128, 3, 1), ['ReLU'], conv(128, 3, 1), ['ReLU'], ['MaxPool2d'])],
    hints: ['Four Conv2d in all, each with its own ReLU.', 'Padding 1 keeps the size with a 3×3 kernel: 32 → 16 → 8 comes from the pooling.'],
    solution: '[Conv2d(64, k3, p1) → ReLU] × 2 → MaxPool2d → [Conv2d(128, k3, p1) → ReLU] × 2 → MaxPool2d. With C channels in and out, two 3×3 layers have 18·C² weights and one 5×5 has 25·C², and the pair has an extra ReLU.',
  }),
  build({
    id: 'build-allconv', level: 'Intermediate', title: 'No pooling, no hidden layer',
    brief: 'An all-convolutional classifier: strides shrink the image, and the class scores are an average over positions.',
    input: '3, 32, 32', output: [10], params: 131466,
    steps: ['3×3 convolutions with 32, 64, 64 and 128 channels, each with padding 1 and a ReLU after it. The second and the fourth have stride 2.', 'A 1×1 convolution to 10 channels, one for each class, with no activation.', 'Average each channel over the whole image, then flatten to 10 scores.'],
    reference: () => [chain(input('3, 32, 32'), conv(32, 3, 1), ['ReLU'], conv(64, 3, 1, { stride: 2 }), ['ReLU'], conv(64, 3, 1), ['ReLU'], conv(128, 3, 1, { stride: 2 }), ['ReLU'], conv(10, 1, 0), ['AdaptiveAvgPool2d'], ['Flatten'])],
    hints: ['The sizes go 32 → 32 → 16 → 16 → 8, and the 1×1 convolution keeps 8.', 'AdaptiveAvgPool2d averages each channel over the whole image, whatever its size.'],
    solution: 'Conv2d(32) → ReLU → Conv2d(64, s2) → ReLU → Conv2d(64) → ReLU → Conv2d(128, s2) → ReLU → Conv2d(10, k1, p0) → AdaptiveAvgPool2d → Flatten. No layer depends on the image size, so the same weights also work on larger images.',
  }),
  build({
    id: 'build-dilated', level: 'Intermediate', title: 'See further without shrinking',
    brief: 'Dilated convolutions, used in segmentation: a wide view at full resolution, with only 3×3 kernels.',
    input: '16, 32, 32', output: [16, 32, 32], params: 6960,
    steps: ['Three 3×3 convolutions with 16 channels, each followed by ReLU.', 'Their dilations are 1, 2 and 4.', 'The image stays 32 × 32 after every one.'],
    reference: () => [chain(input('16, 32, 32'), conv(16, 3, 1), ['ReLU'], conv(16, 3, 2, { dilation: 2 }), ['ReLU'], conv(16, 3, 4, { dilation: 4 }), ['ReLU'])],
    hints: ['Dilation d spreads a 3×3 kernel over 2d + 1 pixels.', 'To keep the size, the padding has to be d · (k − 1) / 2.'],
    solution: 'Conv2d(16, k3, p1) → ReLU → Conv2d(16, k3, p2, dilation 2) → ReLU → Conv2d(16, k3, p4, dilation 4) → ReLU. Each output pixel sees 1 + 2 + 4 + 8 = 15 pixels across; three ordinary 3×3 layers would see 7 with the same number of parameters.',
  }),
  build({
    id: 'build-residual', level: 'Intermediate', title: 'A residual block',
    brief: 'The block that made very deep networks trainable: it learns a change to its input, not a whole new output.',
    input: '64, 16, 16', output: [64, 16, 16], params: 73984,
    steps: ['Main path: a 3×3 convolution with 64 channels, BatchNorm, ReLU, a second 3×3 convolution with 64 channels, BatchNorm.', 'The convolutions have no bias and keep the size.', 'Add the block’s input to the main path.', 'ReLU after the addition.'],
    reference: () => [net('64, 16, 16', ({ add, run, x }) => {
      const main = run(x, conv(64, 3, 1, noBias), ['BatchNorm'], ['ReLU'], conv(64, 3, 1, noBias), ['BatchNorm']);
      run(add('Add', {}, main, x), ['ReLU']);
    })],
    hints: ['Two wires leave the Input: one to the first Conv2d, one straight to Add.', 'In code: out = self.bn2(self.conv2(...)), then return F.relu(out + x).'],
    solution: 'Input → Conv2d → BatchNorm → ReLU → Conv2d → BatchNorm → Add ← Input, then ReLU. BatchNorm has its own shift, so a bias in the convolution before it would do nothing. During backprop the Add passes the gradient straight to the input.',
  }),
  build({
    id: 'build-fire', level: 'Intermediate', title: 'SqueezeNet’s Fire module',
    brief: 'Squeeze to a few channels first, so the 3×3 convolutions that follow are cheap.',
    input: '96, 27, 27', output: [128, 27, 27], params: 11920,
    steps: ['Squeeze: a 1×1 convolution to 16 channels, then ReLU.', 'Expand, on the squeezed result, in two parallel paths: a 1×1 convolution to 64 channels, and a 3×3 convolution to 64 channels that keeps the size.', 'ReLU after each expand convolution.', 'Join the two paths along the channels.'],
    reference: () => [
      net('96, 27, 27', ({ add, run, x }) => {
        const s = run(x, conv(16, 1, 0), ['ReLU']);
        add('Concat', {}, run(s, conv(64, 1, 0), ['ReLU']), run(s, conv(64, 3, 1), ['ReLU']));
      }),
      net('96, 27, 27', ({ add, run, x }) => {
        const s = run(x, conv(16, 1, 0), ['ReLU']);
        run(add('Concat', {}, run(s, conv(64, 1, 0)), run(s, conv(64, 3, 1))), ['ReLU']);
      }),
    ],
    hints: ['A new Conv2d block has padding 1. A 1×1 convolution needs padding 0 to keep the size.', 'Concat joins channels: 64 + 64 = 128. In code: torch.cat([a, b], dim=1).'],
    solution: 'Conv2d(16, k1) → ReLU, then Conv2d(64, k1) → ReLU and Conv2d(64, k3, p1) → ReLU side by side into Concat. That is 11,920 parameters; a single 3×3 convolution from 96 to 128 channels has 110,720.',
  }),
  build({
    id: 'build-autoencoder', level: 'Intermediate', title: 'A convolutional autoencoder',
    brief: 'Shrink a digit to a stack of 7 × 7 feature maps, then draw it again from them.',
    input: '1, 28, 28', output: [1, 28, 28], params: 6929,
    steps: ['Encoder: a 3×3 convolution with stride 2 and padding 1 to 16 channels, ReLU, then the same to 32 channels, ReLU. That gives (32, 7, 7).', 'Decoder: a transposed convolution with a 2×2 kernel and stride 2 to 16 channels, then ReLU.', 'Another one back to 1 channel, then a sigmoid, so each pixel is between 0 and 1.'],
    reference: () => [chain(input('1, 28, 28'), conv(16, 3, 1, { stride: 2 }), ['ReLU'], conv(32, 3, 1, { stride: 2 }), ['ReLU'], convT(16, 2, 2, 0), ['ReLU'], convT(1, 2, 2, 0), ['Sigmoid'])],
    hints: ['The sizes go 28 → 14 → 7 → 14 → 28.', 'Transposed convolution: (7 − 1) · 2 + 2 = 14.'],
    solution: 'Conv2d(16, k3, s2, p1) → ReLU → Conv2d(32, k3, s2, p1) → ReLU → ConvTranspose2d(16, k2, s2) → ReLU → ConvTranspose2d(1, k2, s2) → Sigmoid. The middle still holds 32 · 7 · 7 = 1,568 numbers for 784 pixels; with fewer channels there, the network would have to compress.',
  }),
  build({
    id: 'build-preact', level: 'Hard', title: 'Pre-activation residual block',
    brief: 'The 2016 version of the residual block. The order changes, and nothing touches the skip path.',
    input: '64, 16, 16', output: [64, 16, 16], params: 73984,
    steps: ['Main path: BatchNorm, ReLU, then a 3×3 convolution. Then the same three again.', 'Both convolutions have 64 channels and no bias, and keep the size.', 'Add the block’s input. The sum is the output.'],
    reference: () => [net('64, 16, 16', ({ add, run, x }) => {
      const main = run(x, ['BatchNorm'], ['ReLU'], conv(64, 3, 1, noBias), ['BatchNorm'], ['ReLU'], conv(64, 3, 1, noBias));
      add('Add', {}, main, x);
    })],
    hints: ['Same layers as the original block, moved: the normalization and ReLU come before each convolution.', 'The skip path starts at the Input, before the first BatchNorm, and there’s no ReLU after Add.'],
    solution: 'Input → BatchNorm → ReLU → Conv2d → BatchNorm → ReLU → Conv2d → Add ← Input. With no ReLU after the addition, the signal can pass through a long stack of these blocks unchanged, which helped networks of 1,000 layers train.',
  }),
  build({
    id: 'build-down', level: 'Hard', title: 'A residual block that shrinks',
    brief: 'The first block of a new ResNet stage: half the size, twice the channels, and a skip path that keeps up.',
    input: '64, 16, 16', output: [128, 8, 8], params: 230144,
    steps: ['Main path: a 3×3 convolution to 128 channels with stride 2 and padding 1, BatchNorm, ReLU, a 3×3 convolution to 128 channels that keeps the size, BatchNorm.', 'Skip path: a 1×1 convolution to 128 channels with stride 2, then BatchNorm.', 'No convolution has a bias.', 'Add the two paths, then ReLU.'],
    reference: () => [net('64, 16, 16', ({ add, run, x }) => {
      const main = run(x, conv(128, 3, 1, { stride: 2, bias: false }), ['BatchNorm'], ['ReLU'], conv(128, 3, 1, noBias), ['BatchNorm']);
      const skip = run(x, conv(128, 1, 0, { stride: 2, bias: false }), ['BatchNorm']);
      run(add('Add', {}, main, skip), ['ReLU']);
    })],
    hints: ['Both paths have to arrive at Add as (128, 8, 8).', 'The 1×1 convolution has padding 0: ⌊(16 − 1) / 2⌋ + 1 = 8.'],
    solution: 'Conv2d(128, k3, s2, p1) → BatchNorm → ReLU → Conv2d(128, k3, p1) → BatchNorm on the main path, Conv2d(128, k1, s2, p0) → BatchNorm on the skip path, then Add → ReLU. ResNet-18 starts its 128-channel stage with this block, and it has the same 230,144 parameters there.',
  }),
  build({
    id: 'build-bottleneck', level: 'Hard', title: 'ResNet-50’s bottleneck',
    brief: 'Go down to fewer channels, do the 3×3 work there, and come back up.',
    input: '256, 8, 8', output: [256, 8, 8], params: 70400,
    steps: ['A 1×1 convolution to 64 channels, BatchNorm, ReLU.', 'A 3×3 convolution with 64 channels that keeps the size, BatchNorm, ReLU.', 'A 1×1 convolution back to 256 channels, BatchNorm.', 'No convolution has a bias.', 'Add the block’s input, then ReLU.'],
    reference: () => [net('256, 8, 8', ({ add, run, x }) => {
      const main = run(x, conv(64, 1, 0, noBias), ['BatchNorm'], ['ReLU'], conv(64, 3, 1, noBias), ['BatchNorm'], ['ReLU'], conv(256, 1, 0, noBias), ['BatchNorm']);
      run(add('Add', {}, main, x), ['ReLU']);
    })],
    hints: ['Padding is 0 for the 1×1 convolutions and 1 for the 3×3.', 'The third BatchNorm has no ReLU after it: that comes after Add.'],
    solution: 'Conv2d(64, k1) → BatchNorm → ReLU → Conv2d(64, k3, p1) → BatchNorm → ReLU → Conv2d(256, k1) → BatchNorm → Add ← Input, then ReLU. It has 70,400 parameters; two 3×3 convolutions at 256 channels, with their BatchNorms, have 1,180,672.',
  }),
  build({
    id: 'build-dense', level: 'Hard', title: 'Two DenseNet layers',
    brief: 'In a dense block, each layer sees the outputs of all the layers before it.',
    input: '32, 16, 16', output: [64, 16, 16], params: 11680,
    steps: ['A dense layer is BatchNorm, ReLU, then a 3×3 convolution with 16 channels, no bias, that keeps the size.', 'Join the first layer’s output to the block’s input: 48 channels.', 'The second layer runs on those 48 channels.', 'Join its output to those 48: 64 channels.'],
    reference: () => [net('32, 16, 16', ({ add, run, x }) => {
      const layer = (from) => run(from, ['BatchNorm'], ['ReLU'], conv(16, 3, 1, noBias));
      const one = add('Concat', {}, x, layer(x));
      add('Concat', {}, one, layer(one));
    })],
    hints: ['Two Concat blocks, one after each layer.', 'The first Concat feeds two places: the second BatchNorm and the second Concat.'],
    solution: 'x₁ = Concat(x, layer₁(x)), then Concat(x₁, layer₂(x₁)). Each layer adds only 16 channels, its “growth rate”, because everything computed before is still there to use.',
  }),
  build({
    id: 'build-inception', level: 'Hard', title: 'GoogLeNet’s Inception module',
    brief: 'Why choose a kernel size? Run several side by side and join the results. This is the module called 3a.',
    input: '192, 28, 28', output: [256, 28, 28], params: 163696,
    steps: ['Path 1: a 1×1 convolution to 64 channels.', 'Path 2: a 1×1 convolution to 96, then a 3×3 to 128.', 'Path 3: a 1×1 convolution to 16, then a 5×5 to 32.', 'Path 4: 3×3 max pooling with stride 1, then a 1×1 convolution to 32.', 'ReLU after every convolution, and every path keeps 28 × 28.', 'Join the four paths along the channels.'],
    reference: () => [
      net('192, 28, 28', ({ add, run, x }) => {
        const a = run(x, conv(64, 1, 0), ['ReLU']);
        const b = run(x, conv(96, 1, 0), ['ReLU'], conv(128, 3, 1), ['ReLU']);
        const c = run(x, conv(16, 1, 0), ['ReLU'], conv(32, 5, 2), ['ReLU']);
        const d = run(x, ['MaxPool2d', { kernel_size: 3, stride: 1, padding: 1 }], conv(32, 1, 0), ['ReLU']);
        add('Concat', {}, a, b, c, d);
      }),
      net('192, 28, 28', ({ add, run, x }) => {
        const a = run(x, conv(64, 1, 0));
        const b = run(x, conv(96, 1, 0), ['ReLU'], conv(128, 3, 1));
        const c = run(x, conv(16, 1, 0), ['ReLU'], conv(32, 5, 2));
        const d = run(x, ['MaxPool2d', { kernel_size: 3, stride: 1, padding: 1 }], conv(32, 1, 0));
        run(add('Concat', {}, a, b, c, d), ['ReLU']);
      }),
    ],
    hints: ['Paddings that keep the size: 0 for 1×1, 1 for 3×3 (the pooling too), 2 for 5×5.', '64 + 128 + 32 + 32 = 256 channels.'],
    solution: 'Four paths from the Input into one Concat. The 1×1 convolutions before the 3×3 and 5×5 keep it cheap: a 5×5 straight from 192 to 32 channels has 153,632 parameters, and going through 16 channels takes 15,920.',
  }),
  build({
    id: 'build-dcgan', level: 'Hard', title: 'A DCGAN generator',
    brief: 'Draw a 32 × 32 color image from 100 random numbers.',
    input: '100, 1, 1', output: [3, 32, 32], params: 370624,
    steps: ['The noise arrives as 100 channels of one pixel. A transposed convolution with a 4×4 kernel, stride 1 and no padding makes it (128, 4, 4).', 'Transposed convolutions with 4×4 kernels that double the size each time, to 64 and then 32 channels.', 'BatchNorm, then ReLU, after each of those three.', 'One more doubling, to 3 channels, then tanh. No BatchNorm here.', 'No layer but BatchNorm has a bias.'],
    reference: () => [chain(input('100, 1, 1'), convT(128, 4, 1, 0, noBias), ['BatchNorm'], ['ReLU'], convT(64, 4, 2, 1, noBias), ['BatchNorm'], ['ReLU'], convT(32, 4, 2, 1, noBias), ['BatchNorm'], ['ReLU'], convT(3, 4, 2, 1, noBias), ['Tanh'])],
    hints: ['Out size = (H − 1) · s − 2p + k.', 'To double with a 4×4 kernel and stride 2: (H − 1) · 2 − 2p + 4 = 2H, so p = 1.'],
    solution: 'ConvTranspose2d(128, k4, s1, p0), then (64), (32) and (3) with k4, s2, p1: 1 → 4 → 8 → 16 → 32. BatchNorm → ReLU follows each one but the last, which ends in Tanh, so pixels lie between −1 and 1.',
  }),
  build({
    id: 'build-unet', level: 'Hard', title: 'A one-step U-Net',
    brief: 'For segmentation, every pixel needs an answer. Go down to see more, come back up, and reuse the detail from before.',
    input: '1, 32, 32', output: [1, 32, 32], params: 11505,
    steps: ['Down: a 3×3 convolution to 16 channels, then ReLU. Keep this result for later.', '2×2 max pooling, a 3×3 convolution to 32 channels, then ReLU.', 'Up: a transposed convolution with a 2×2 kernel and stride 2 to 16 channels.', 'Join it to the result you kept.', 'A 3×3 convolution to 16 channels, ReLU, then a 1×1 convolution to 1 score per pixel.', 'The 3×3 convolutions keep the size.'],
    reference: () => [net('1, 32, 32', ({ add, run, x }) => {
      const kept = run(x, conv(16, 3, 1), ['ReLU']);
      const up = run(kept, ['MaxPool2d'], conv(32, 3, 1), ['ReLU'], convT(16, 2, 2, 0));
      run(add('Concat', {}, up, kept), conv(16, 3, 1), ['ReLU'], conv(1, 1, 0));
    })],
    hints: ['Two wires leave the first ReLU: one to the pooling, one to Concat.', 'After Concat there are 16 + 16 = 32 channels. There’s no activation right after the transposed convolution.'],
    solution: 'Conv2d(16) → ReLU (kept) → MaxPool2d → Conv2d(32) → ReLU → ConvTranspose2d(16, k2, s2) → Concat ← kept → Conv2d(16) → ReLU → Conv2d(1, k1, p0). Pooling loses where things were; the kept result puts the exact positions back.',
  }),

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

  /* ------------------------------------------------------------- write the training loop */
  // start(): only the Input, so the workspace doesn't give the answer away; answer(): the model the description gives.
  {
    id: 'code-training-loop', kind: 'code', level: 'Intermediate', title: 'The whole training loop',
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
  Compares a model with a build challenge's reference graphs, layer by layer.

  Each block gets a signature: what it is in PyTorch terms, and the signatures of everything before it. A block
  is right if the reference has a block with the same signature, so the first one that isn't is where the two
  part. The order of the paths into Add and Concat doesn't matter.

  Returns { ok, matched, of, wrong }: how many of the reference's blocks are there, and the first block that
  isn't in it (or null). With several references, the closest one counts.
*/
function signatures(graph, an, ids) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const sig = {};     // block id -> number; equal numbers mean the same block, on the same input
  const parts = {};   // Add and Concat: the signatures they join, so a + (b + c) is a + b + c
  for (const id of an.order) {
    if (an.status[id] !== 'ok') continue;
    const n = byId[id];
    const from = graph.edges.filter((e) => e.to === id && e.from in sig).map((e) => e.from);
    const inShape = an.inShapes[id] && an.inShapes[id][0];
    if (n.type === 'Flatten' && inShape.length === 1) { sig[id] = sig[from[0]]; parts[id] = parts[from[0]]; continue; }   // changes nothing
    let what = n.type === 'Input' ? 'input ' + an.shapes[id].join() : layerKey(n, an);
    // Pooling over the whole image, however it's written.
    if ((n.type === 'AvgPool2d' || n.type === 'MaxPool2d') && inShape[1] === inShape[2]) {
      const p = cleanParams(n.type, n.params);
      if (p.kernel_size === inShape[1] && !p.padding) what = `nn.Adaptive${n.type}(1)`;
    }
    let ins = from.map((f) => sig[f]);
    if (n.type === 'Add' || n.type === 'Concat') {
      ins = from.flatMap((f) => (parts[f] && parts[f].type === n.type ? parts[f].ins : [sig[f]])).sort((a, b) => a - b);
      parts[id] = { type: n.type, ins };
    }
    const text = what + '(' + ins.join() + ')';
    if (!ids.has(text)) ids.set(text, ids.size);
    sig[id] = ids.get(text);
  }
  return sig;
}

const references = new Map();   // challenge id -> its reference graphs, made once
function matchReference(ch, graph, an) {
  if (!references.has(ch.id)) references.set(ch.id, ch.reference().map((g) => ({ g, an: analyze(g, null) })));
  const ids = new Map();
  const mine = signatures(graph, an, ids);
  let best = null;
  for (const ref of references.get(ch.id)) {
    const theirs = signatures(ref.g, ref.an, ids);
    const all = new Set(Object.values(theirs));
    const wrong = an.order.find((id) => id in mine && !all.has(mine[id])) || null;
    const got = new Set(Object.values(mine).filter((s) => all.has(s)));
    const ok = !wrong && !!an.outputId && mine[an.outputId] === theirs[ref.an.outputId];
    const res = { ok, matched: Math.max(0, got.size - 1), of: all.size - 1, wrong };   // the Input isn't counted
    if (ok) return res;
    if (!best || res.matched > best.matched || (res.matched === best.matched && !wrong && best.wrong)) best = res;
  }
  return best;
}

/*
  Checks the rules against a model. ctx = { datasetId, optimizer, showValues }.
  Returns [{ ok, text }], in order; the layers of a build challenge also give the block that's wrong (node).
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
      case 'built': {
        const m = matchReference(ch, graph, an);
        const wrong = m.wrong && graph.nodes.find((n) => n.id === m.wrong);
        let note = '';
        if (wrong && wrong.type === 'Input') note = ' (the Input is different)';
        else if (wrong && (wrong.type === 'Add' || wrong.type === 'Concat')) note = ` (first difference: what goes into ${wrong.type})`;
        else if (wrong) note = ` (first difference: ${layerKey(wrong, an)})`;
        else if (!m.ok && m.matched < m.of) note = ` (${m.matched} of ${m.of} so far)`;
        else if (!m.ok) note = an.outputs.length > 1 ? ' (connect the loose ends)' : ' (one is used in the wrong place)';
        return { ok: m.ok, text: 'Every layer as described' + note, node: m.wrong };
      }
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
