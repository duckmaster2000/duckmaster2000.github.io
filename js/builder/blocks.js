/*
  Building blocks for the model builder.

  Shapes follow PyTorch and leave out the batch dimension:
    (F)        a vector of features
    (C, L)     channels × length
    (C, H, W)  an image: channels × height × width

  TensorFlow.js stores images channels-last, so a (C, H, W) tensor is kept as
  [H, W, C] inside the browser. Blocks that care about memory order
  (Flatten, Reshape, Concat, Softmax, LayerNorm) convert, so every block gives
  the same numbers PyTorch would.

  Each block:
    type, label, cat, help        name, palette group and one-line help
    params                        editable attributes (shown in the inspector)
    multiIn                       accepts more than one incoming connection
    infer(inShapes, p)            output shape, or throws an Error with a message
    count(inShapes, p, out)       number of trainable parameters
    summary(p, inShapes)          short text on the block
    tf(x, p, inShapes, out)       TensorFlow.js layers (x: symbolic tensor or array)
    torch(p, inShapes)            PyTorch module, e.g. "nn.ReLU()"
*/

import { seqLayers } from './tflayers.js';
import { analyze } from './graph.js';

export const CATEGORIES = [
  { id: 'io', label: 'Input', color: '#e2a65a' },
  { id: 'linear', label: 'Linear', color: '#7fa7e8' },
  { id: 'conv', label: 'Convolution', color: '#5fb8a6' },
  { id: 'pool', label: 'Pooling & resizing', color: '#93c47d' },
  { id: 'act', label: 'Activations', color: '#d98fc4' },
  { id: 'norm', label: 'Normalization', color: '#a99be6' },
  { id: 'reg', label: 'Regularization', color: '#9aaab8' },
  { id: 'shape', label: 'Reshaping', color: '#cdb47c' },
  { id: 'merge', label: 'Merge (skip connections)', color: '#68c2d6' },
  { id: 'seq', label: 'Sequences', color: '#e3a3a3' },
  { id: 'custom', label: 'My blocks', color: '#e8915c' },
];

const prod = (a) => a.reduce((x, y) => x * y, 1);
export const fmtShape = (s) => (s ? '(' + s.join(', ') + (s.length === 1 ? ',' : '') + ')' : '?');
const fmtShapeTuple = (s) => '(' + s.join(', ') + (s.length === 1 ? ',' : '') + ')';

function fail(msg) { throw new Error(msg); }

function one(inShapes) { return inShapes[0]; }

// PyTorch starts an LSTM's or GRU's weights uniform in ±1/√H (and it's much quicker than TF.js's orthogonal start).
function rnnInit(H) {
  const u = () => tf.initializers.randomUniform({ minval: -1 / Math.sqrt(H), maxval: 1 / Math.sqrt(H) });
  return { kernelInitializer: u(), recurrentInitializer: u(), biasInitializer: u() };
}

function needRank(s, ranks, what) {
  if (!ranks.includes(s.length)) {
    if (ranks.length === 1 && ranks[0] === 3) fail(`${what} needs an image shaped (C, H, W), but gets ${fmtShape(s)}.`);
    fail(`${what} can't take ${fmtShape(s)}.`);
  }
}

// PyTorch's formula for conv and pool output size.
function outSize(n, k, s, p, d) {
  return Math.floor((n + 2 * p - d * (k - 1) - 1) / s) + 1;
}

export function parseShape(text, allowMinusOne) {
  const parts = String(text).split(/[\s,×x()]+/).filter(Boolean);
  if (!parts.length) fail('Enter a shape, such as 1, 28, 28.');
  const nums = parts.map((t) => {
    const n = Number(t);
    if (!Number.isInteger(n) || (n < 1 && !(allowMinusOne && n === -1))) fail(`“${t}” isn't a valid size.`);
    return n;
  });
  if (nums.length > 3) fail('Shapes can have at most 3 dimensions (C, H, W) besides the batch.');
  if (nums.filter((n) => n === -1).length > 1) fail('Only one size can be -1.');
  return nums;
}

/* ---------------------------------------------------- layout conversions (TF.js) */

// [H,W,C] -> [C,H,W] and back. Permute dims are 1-based and leave out the batch.
const toCHW = (x) => tf.layers.permute({ dims: [3, 1, 2] }).apply(x);
const toHWC = (x) => tf.layers.permute({ dims: [2, 3, 1] }).apply(x);

// Axis inside TF.js for PyTorch's dim=1 (the channel / feature dimension).
function channelAxis(rank) {
  if (rank === 3) return -1;  // stored [N,H,W,C]
  if (rank === 2) return 1;   // stored [N,C,L]
  return -1;                  // stored [N,F]
}

function padded(x, p) {
  return p > 0 ? tf.layers.zeroPadding2d({ padding: [[p, p], [p, p]] }).apply(x) : x;
}

/* ------------------------------------------------------------------- helpers */

const int = (key, label, def, min, max, hint) => ({ key, label, type: 'int', default: def, min, max, hint });
const num = (key, label, def, min, max, step, hint) => ({ key, label, type: 'float', default: def, min, max, step, hint });
const bool = (key, label, def, hint) => ({ key, label, type: 'bool', default: def, hint });
const pick = (key, label, def, options, hint) => ({ key, label, type: 'select', default: def, options, hint });

function activation(type, label, help, tfName, torchExpr, extra) {
  return Object.assign({
    type, label, cat: 'act', help,
    params: [],
    infer: (s) => one(s).slice(),
    tf: (x) => tf.layers.activation({ activation: tfName }).apply(x),
    torch: () => torchExpr,
  }, extra || {});
}

/* -------------------------------------------------------------------- blocks */

export const BLOCKS = [
  {
    type: 'Input', label: 'Input', cat: 'io',
    help: 'Where the data enters. One sample, without the batch dimension.',
    params: [
      bool('match', 'Match the dataset', true, 'Use the shape of the dataset chosen in the Data tab.'),
      { key: 'shape', label: 'Shape', type: 'shape', default: '1, 28, 28', hint: '(C, H, W) for images, or (F) for features.' },
    ],
    noInput: true,
    infer: (_s, p) => parseShape(p.shape, false),
    summary: () => '',
  },

  /* Linear */
  {
    type: 'Linear', label: 'Linear', cat: 'linear',
    help: 'Fully connected layer: y = xWᵀ + b, applied to the last dimension.',
    params: [int('out_features', 'Out features', 128, 1, 65536), bool('bias', 'Bias', true)],
    infer(s, p) {
      const x = one(s);
      if (x.length === 3) fail(`Linear works on features, but gets the image ${fmtShape(x)}. Add a Flatten before it.`);
      return x.slice(0, -1).concat([p.out_features]);
    },
    count: (s, p) => one(s).at(-1) * p.out_features + (p.bias ? p.out_features : 0),
    summary: (p, s) => (s ? `${s[0].at(-1)} → ${p.out_features}` : `→ ${p.out_features}`),
    tf: (x, p) => tf.layers.dense({ units: p.out_features, useBias: p.bias }).apply(x),
    torch: (p, s) => `nn.Linear(${one(s).at(-1)}, ${p.out_features}${p.bias ? '' : ', bias=False'})`,
  },

  /* Convolution */
  {
    type: 'Conv2d', label: 'Conv2d', cat: 'conv',
    help: 'Slides learned k×k filters over the image. Out size = ⌊(H + 2p − d(k−1) − 1)/s⌋ + 1.',
    params: [
      int('out_channels', 'Out channels', 32, 1, 4096),
      int('kernel_size', 'Kernel size', 3, 1, 31),
      int('stride', 'Stride', 1, 1, 16),
      int('padding', 'Padding', 1, 0, 32, 'Zeros added on every side. With stride 1, padding = (k − 1)/2 keeps H and W.'),
      int('dilation', 'Dilation', 1, 1, 16),
      bool('bias', 'Bias', true),
    ],
    infer(s, p) {
      const x = one(s);
      needRank(x, [3], 'Conv2d');
      if (p.stride > 1 && p.dilation > 1) fail('Use stride 1 or dilation 1 here: the browser can\u2019t run both above 1.');
      const h = outSize(x[1], p.kernel_size, p.stride, p.padding, p.dilation);
      const w = outSize(x[2], p.kernel_size, p.stride, p.padding, p.dilation);
      if (h < 1 || w < 1) fail(`The input is ${x[1]}×${x[2]}, too small for a ${p.kernel_size}×${p.kernel_size} kernel here.`);
      return [p.out_channels, h, w];
    },
    count: (s, p) => one(s)[0] * p.out_channels * p.kernel_size ** 2 + (p.bias ? p.out_channels : 0),
    summary: (p, s) => `${s ? s[0][0] + ' → ' : ''}${p.out_channels} · ${p.kernel_size}×${p.kernel_size}` +
      (p.stride !== 1 ? ` s${p.stride}` : '') + (p.padding ? ` p${p.padding}` : '') + (p.dilation !== 1 ? ` d${p.dilation}` : ''),
    tf: (x, p) => tf.layers.conv2d({
      filters: p.out_channels, kernelSize: p.kernel_size, strides: p.stride, padding: 'valid',
      dilationRate: p.dilation, useBias: p.bias,
    }).apply(padded(x, p.padding)),
    torch(p, s) {
      let a = `nn.Conv2d(${one(s)[0]}, ${p.out_channels}, kernel_size=${p.kernel_size}`;
      if (p.stride !== 1) a += `, stride=${p.stride}`;
      if (p.padding) a += `, padding=${p.padding}`;
      if (p.dilation !== 1) a += `, dilation=${p.dilation}`;
      if (!p.bias) a += ', bias=False';
      return a + ')';
    },
  },

  {
    type: 'ConvTranspose2d', label: 'ConvTranspose2d', cat: 'conv',
    help: 'A learned upsampling: spreads each pixel out through a k×k filter. Out size = (H − 1)·s − 2p + k + output_padding.',
    params: [
      int('out_channels', 'Out channels', 16, 1, 4096),
      int('kernel_size', 'Kernel size', 2, 1, 31),
      int('stride', 'Stride', 2, 1, 16),
      int('padding', 'Padding', 0, 0, 32, 'Trims this many pixels from every side of the output.'),
      int('output_padding', 'Output padding', 0, 0, 15, 'Adds rows and columns on the bottom and right. Must be smaller than the stride.'),
      bool('bias', 'Bias', true),
    ],
    infer(s, p) {
      const x = one(s);
      needRank(x, [3], 'ConvTranspose2d');
      if (p.output_padding >= p.stride) fail(`Output padding (${p.output_padding}) must be smaller than the stride (${p.stride}).`);
      const size = (n) => (n - 1) * p.stride - 2 * p.padding + p.kernel_size + p.output_padding;
      const h = size(x[1]);
      const w = size(x[2]);
      if (h < 1 || w < 1) fail(`Padding ${p.padding} trims away the whole ${x[1]}×${x[2]} output.`);
      return [p.out_channels, h, w];
    },
    count: (s, p) => one(s)[0] * p.out_channels * p.kernel_size ** 2 + (p.bias ? p.out_channels : 0),
    summary: (p, s) => `${s ? s[0][0] + ' → ' : ''}${p.out_channels} · ${p.kernel_size}×${p.kernel_size}` +
      (p.stride !== 1 ? ` s${p.stride}` : '') + (p.padding ? ` p${p.padding}` : '') + (p.output_padding ? ` op${p.output_padding}` : ''),
    tf(x, p, s, out) {
      // TF.js gives the full output (or a little more when k < s); then trim or pad to PyTorch's size.
      const [, H, W] = one(s);
      let y = tf.layers.conv2dTranspose({
        filters: p.out_channels, kernelSize: p.kernel_size, strides: p.stride, padding: 'valid', useBias: p.bias,
      }).apply(x);
      const fullH = H * p.stride + Math.max(p.kernel_size - p.stride, 0);
      const fullW = W * p.stride + Math.max(p.kernel_size - p.stride, 0);
      const cutBottom = fullH - p.padding - out[1];
      const cutRight = fullW - p.padding - out[2];
      if (p.padding || cutBottom > 0 || cutRight > 0) {
        y = tf.layers.cropping2D({ cropping: [[p.padding, Math.max(cutBottom, 0)], [p.padding, Math.max(cutRight, 0)]] }).apply(y);
      }
      if (cutBottom < 0 || cutRight < 0) {
        y = tf.layers.zeroPadding2d({ padding: [[0, Math.max(-cutBottom, 0)], [0, Math.max(-cutRight, 0)]] }).apply(y);
      }
      return y;
    },
    torch(p, s) {
      let a = `nn.ConvTranspose2d(${one(s)[0]}, ${p.out_channels}, kernel_size=${p.kernel_size}`;
      if (p.stride !== 1) a += `, stride=${p.stride}`;
      if (p.padding) a += `, padding=${p.padding}`;
      if (p.output_padding) a += `, output_padding=${p.output_padding}`;
      if (!p.bias) a += ', bias=False';
      return a + ')';
    },
  },

  /* Pooling & resizing */
  {
    type: 'MaxPool2d', label: 'MaxPool2d', cat: 'pool',
    help: 'Keeps the largest value in each k×k window.',
    params: [int('kernel_size', 'Kernel size', 2, 1, 16), int('stride', 'Stride', 0, 0, 16, '0 means the same as the kernel size.'), int('padding', 'Padding', 0, 0, 8)],
    infer: (s, p) => poolShape(one(s), p, 'MaxPool2d'),
    summary: poolSummary,
    tf: (x, p) => tf.layers.maxPooling2d({ poolSize: p.kernel_size, strides: p.stride || p.kernel_size, padding: 'valid' }).apply(padded(x, p.padding)),
    torch: (p) => poolTorch('MaxPool2d', p),
  },
  {
    type: 'AvgPool2d', label: 'AvgPool2d', cat: 'pool',
    help: 'Averages each k×k window.',
    params: [int('kernel_size', 'Kernel size', 2, 1, 16), int('stride', 'Stride', 0, 0, 16, '0 means the same as the kernel size.'), int('padding', 'Padding', 0, 0, 8)],
    infer: (s, p) => poolShape(one(s), p, 'AvgPool2d'),
    summary: poolSummary,
    tf: (x, p) => tf.layers.averagePooling2d({ poolSize: p.kernel_size, strides: p.stride || p.kernel_size, padding: 'valid' }).apply(padded(x, p.padding)),
    torch: (p) => poolTorch('AvgPool2d', p),
  },
  {
    type: 'AdaptiveAvgPool2d', label: 'AdaptiveAvgPool2d', cat: 'pool',
    help: 'Averages each channel over the whole image, giving (C, 1, 1). Often followed by Flatten.',
    params: [],
    infer(s) { const x = one(s); needRank(x, [3], 'AdaptiveAvgPool2d'); return [x[0], 1, 1]; },
    summary: () => 'output 1×1',
    tf: (x, _p, _s, out) => tf.layers.reshape({ targetShape: [1, 1, out[0]] }).apply(tf.layers.globalAveragePooling2d({}).apply(x)),
    torch: () => 'nn.AdaptiveAvgPool2d(1)',
  },
  {
    type: 'AdaptiveMaxPool2d', label: 'AdaptiveMaxPool2d', cat: 'pool',
    help: 'Takes the largest value of each channel over the whole image, giving (C, 1, 1).',
    params: [],
    infer(s) { const x = one(s); needRank(x, [3], 'AdaptiveMaxPool2d'); return [x[0], 1, 1]; },
    summary: () => 'output 1×1',
    tf: (x, _p, _s, out) => tf.layers.reshape({ targetShape: [1, 1, out[0]] }).apply(tf.layers.globalMaxPooling2d({}).apply(x)),
    torch: () => 'nn.AdaptiveMaxPool2d(1)',
  },
  {
    type: 'Upsample', label: 'Upsample', cat: 'pool',
    help: 'Makes the image larger by repeating (nearest) or blending (bilinear) pixels.',
    params: [int('scale_factor', 'Scale factor', 2, 1, 8), pick('mode', 'Mode', 'nearest', ['nearest', 'bilinear'])],
    infer(s, p) { const x = one(s); needRank(x, [3], 'Upsample'); return [x[0], x[1] * p.scale_factor, x[2] * p.scale_factor]; },
    summary: (p) => `×${p.scale_factor} ${p.mode}`,
    tf: (x, p) => tf.layers.upSampling2d({ size: [p.scale_factor, p.scale_factor], interpolation: p.mode }).apply(x),
    torch: (p) => `nn.Upsample(scale_factor=${p.scale_factor}, mode='${p.mode}')`,
  },

  /* Activations */
  activation('ReLU', 'ReLU', 'max(0, x). The default choice.', 'relu', 'nn.ReLU()'),
  {
    type: 'LeakyReLU', label: 'LeakyReLU', cat: 'act',
    help: 'Like ReLU, but negative inputs keep a small slope.',
    params: [num('negative_slope', 'Negative slope', 0.01, 0, 1, 0.01)],
    infer: (s) => one(s).slice(),
    summary: (p) => `slope ${p.negative_slope}`,
    tf: (x, p) => tf.layers.leakyReLU({ alpha: p.negative_slope }).apply(x),
    torch: (p) => (p.negative_slope === 0.01 ? 'nn.LeakyReLU()' : `nn.LeakyReLU(${p.negative_slope})`),
  },
  {
    type: 'ELU', label: 'ELU', cat: 'act',
    help: 'x for x > 0, α(eˣ − 1) otherwise.',
    params: [num('alpha', 'Alpha', 1, 0, 10, 0.1)],
    infer: (s) => one(s).slice(),
    summary: (p) => (p.alpha === 1 ? '' : `α ${p.alpha}`),
    tf: (x, p) => tf.layers.elu({ alpha: p.alpha }).apply(x),
    torch: (p) => (p.alpha === 1 ? 'nn.ELU()' : `nn.ELU(alpha=${p.alpha})`),
  },
  activation('GELU', 'GELU', 'x · Φ(x). Common in transformers.', 'gelu', 'nn.GELU()'),
  activation('SiLU', 'SiLU (Swish)', 'x · sigmoid(x).', 'swish', 'nn.SiLU()'),
  activation('Sigmoid', 'Sigmoid', '1 / (1 + e⁻ˣ). Squashes to (0, 1).', 'sigmoid', 'nn.Sigmoid()'),
  activation('Tanh', 'Tanh', 'Squashes to (−1, 1).', 'tanh', 'nn.Tanh()'),
  activation('Softplus', 'Softplus', 'log(1 + eˣ), a smooth ReLU.', 'softplus', 'nn.Softplus()'),
  {
    type: 'Softmax', label: 'Softmax', cat: 'act',
    help: 'Turns scores into probabilities over dim 1. Leave it out before CrossEntropyLoss, which applies it for you.',
    params: [],
    infer: (s) => one(s).slice(),
    summary: () => 'dim=1',
    tf: (x, _p, s) => tf.layers.softmax({ axis: channelAxis(one(s).length) }).apply(x),
    torch: () => 'nn.Softmax(dim=1)',
  },

  /* Normalization */
  {
    type: 'BatchNorm', label: 'BatchNorm', cat: 'norm',
    help: 'Normalizes each channel over the batch. BatchNorm2d for images, BatchNorm1d for features.',
    params: [num('momentum', 'Momentum', 0.1, 0, 1, 0.01, 'PyTorch convention: weight of the newest batch in the running mean.'), num('eps', 'Epsilon', 1e-5, 0, 0.1, 0.00001)],
    infer: (s) => one(s).slice(),
    count: (s) => 2 * one(s)[0],
    summary: (_p, s) => (s ? (one(s).length === 3 ? '2d' : '1d') + ` · ${one(s)[0]}` : ''),
    tf: (x, p, s) => tf.layers.batchNormalization({ axis: channelAxis(one(s).length), momentum: 1 - p.momentum, epsilon: p.eps }).apply(x),
    torch(p, s) {
      const x = one(s);
      let extra = '';
      if (p.eps !== 1e-5) extra += `, eps=${p.eps}`;
      if (p.momentum !== 0.1) extra += `, momentum=${p.momentum}`;
      return `nn.BatchNorm${x.length === 3 ? '2d' : '1d'}(${x[0]}${extra})`;
    },
  },
  {
    type: 'LayerNorm', label: 'LayerNorm', cat: 'norm',
    help: 'Normalizes each sample on its own, over the last dimension or the whole shape.',
    params: [pick('over', 'Normalize over', 'last', [['last', 'Last dimension'], ['all', 'Whole shape']]), num('eps', 'Epsilon', 1e-5, 0, 0.1, 0.00001)],
    infer: (s) => one(s).slice(),
    count: (s, p) => 2 * (p.over === 'all' ? prod(one(s)) : one(s).at(-1)),
    summary: (p) => (p.over === 'all' ? 'whole shape' : 'last dim'),
    tf(x, p, s) {
      const r = one(s).length;
      let axis;
      if (p.over === 'all') axis = r === 1 ? -1 : r === 2 ? [1, 2] : [1, 2, 3];
      else axis = r === 3 ? 2 : -1; // PyTorch's last dim of (C,H,W) is W, stored at axis 2
      return tf.layers.layerNormalization({ axis, epsilon: p.eps }).apply(x);
    },
    torch(p, s) {
      const x = one(s);
      const shape = p.over === 'all' ? (x.length === 1 ? String(x[0]) : fmtShapeTuple(x)) : String(x.at(-1));
      return `nn.LayerNorm(${shape}${p.eps !== 1e-5 ? `, eps=${p.eps}` : ''})`;
    },
  },

  {
    type: 'GroupNorm', label: 'GroupNorm', cat: 'norm',
    help: 'Splits the channels into groups and normalizes each group within each sample. Works with any batch size.',
    params: [int('num_groups', 'Groups', 8, 1, 1024, 'The number of channels must divide evenly by this.'), num('eps', 'Epsilon', 1e-5, 0, 0.1, 0.00001)],
    infer(s, p) {
      const x = one(s);
      if (x[0] % p.num_groups) fail(`${x[0]} channels can't be split into ${p.num_groups} equal groups. Pick a number that divides ${x[0]}.`);
      return x.slice();
    },
    count: (s) => 2 * one(s)[0],
    summary: (p, s) => `${p.num_groups} groups` + (s ? ` · ${one(s)[0]}` : ''),
    tf: (x, p, s) => groupNormLayer({ groups: p.num_groups, channels: one(s)[0], rank: one(s).length, eps: p.eps }).apply(x),
    torch: (p, s) => `nn.GroupNorm(${p.num_groups}, ${one(s)[0]}${p.eps !== 1e-5 ? `, eps=${p.eps}` : ''})`,
  },

  /* Regularization */
  {
    type: 'Dropout', label: 'Dropout', cat: 'reg',
    help: 'While training, zeroes each value with probability p and scales the rest by 1/(1−p). Does nothing at test time.',
    params: [num('p', 'p (drop probability)', 0.5, 0, 0.95, 0.05)],
    infer: (s) => one(s).slice(),
    summary: (p) => `p = ${p.p}`,
    tf: (x, p) => tf.layers.dropout({ rate: p.p }).apply(x),
    torch: (p) => (p.p === 0.5 ? 'nn.Dropout()' : `nn.Dropout(${p.p})`),
  },

  /* Reshaping */
  {
    type: 'Flatten', label: 'Flatten', cat: 'shape',
    help: 'Turns (C, H, W) into one long vector of C·H·W features.',
    params: [],
    infer: (s) => [prod(one(s))],
    summary: () => '',
    tf(x, _p, s) {
      const r = one(s).length;
      if (r === 1) return x;
      return tf.layers.flatten().apply(r === 3 ? toCHW(x) : x);
    },
    torch: () => 'nn.Flatten()',
  },
  {
    type: 'Reshape', label: 'Reshape', cat: 'shape',
    help: 'Changes the shape without changing the values. Use -1 for one size to work it out.',
    params: [{ key: 'shape', label: 'New shape', type: 'shape', default: '1, 28, 28', allowMinusOne: true, hint: 'Without the batch, e.g. 16, 7, 7 or -1.' }],
    infer(s, p) {
      const x = one(s);
      const want = parseShape(p.shape, true);
      const total = prod(x);
      const known = prod(want.filter((n) => n !== -1));
      if (want.includes(-1)) {
        if (total % known) fail(`Can't reshape ${total} values into ${fmtShape(want)}.`);
        return want.map((n) => (n === -1 ? total / known : n));
      }
      if (known !== total) fail(`${fmtShape(x)} has ${total} values, but ${fmtShape(want)} needs ${known}.`);
      return want;
    },
    summary: (p) => p.shape,
    tf(x, _p, s, out) {
      let y = one(s).length === 3 ? toCHW(x) : x;
      y = tf.layers.reshape({ targetShape: out }).apply(y);
      return out.length === 3 ? toHWC(y) : y;
    },
    torch: (_p, _s, out) => `Reshape${fmtShapeTuple(out)}`,
  },

  /* Sequences: a sequence is (L, D), L steps of D features; tokens are (L,) numbers */
  {
    type: 'Embedding', label: 'Embedding', cat: 'seq',
    help: 'Turns each token number into a learned vector: (L,) tokens become (L, D). Use it right after the Input of a sequence dataset.',
    params: [int('num_embeddings', 'Number of tokens', 16, 1, 100000, 'How many different tokens there can be (the vocabulary). Every token number must be smaller.'),
      int('embedding_dim', 'Vector size', 32, 1, 4096)],
    infer(s, p) {
      const x = one(s);
      if (x.length !== 1) fail(`Embedding takes a sequence of token numbers (L,), but gets ${fmtShape(x)}. Put it right after the Input of a sequence dataset.`);
      return [x[0], p.embedding_dim];
    },
    count: (_s, p) => p.num_embeddings * p.embedding_dim,
    summary: (p) => `${p.num_embeddings} → ${p.embedding_dim}`,
    tf: (x, p) => tf.layers.embedding({ inputDim: p.num_embeddings, outputDim: p.embedding_dim, embeddingsInitializer: tf.initializers.randomNormal({ stddev: 1 }) }).apply(x),
    torch: (p) => `nn.Embedding(${p.num_embeddings}, ${p.embedding_dim})`,
  },
  {
    type: 'Positions', label: 'Positions', cat: 'seq',
    help: 'Adds a learned vector for each position, so the blocks after it know where in the sequence each step is. Attention needs this; an LSTM doesn’t.',
    params: [],
    infer(s) { const x = one(s); if (x.length !== 2) fail(`Positions works on a sequence (L, D), but gets ${fmtShape(x)}.`); return x.slice(); },
    count: (s) => one(s)[0] * one(s)[1],
    summary: (_p, s) => (s ? `${one(s)[0]} positions` : ''),
    tf: (x) => new (seqLayers().LearnedPositions)({}).apply(x),
    torch: (_p, s) => `LearnedPositions(${one(s)[0]}, ${one(s)[1]})`,
    helper: 'LearnedPositions',
  },
  {
    type: 'SelfAttention', label: 'SelfAttention', cat: 'seq',
    help: 'Multi-head self-attention: every step looks at every other step and takes a weighted mix of them. Causal: each step sees only itself and earlier steps, as in a language model.',
    params: [int('heads', 'Heads', 4, 1, 64, 'The features are split into this many heads; it must divide them.'), bool('causal', 'Causal (no looking ahead)', false)],
    infer(s, p) {
      const x = one(s);
      if (x.length !== 2) fail(`SelfAttention works on a sequence (L, D), but gets ${fmtShape(x)}.`);
      if (x[1] % p.heads) fail(`${p.heads} heads don’t divide ${x[1]} features. Pick a number of heads that does.`);
      return x.slice();
    },
    count: (s) => 4 * one(s)[1] * one(s)[1] + 4 * one(s)[1],
    summary: (p) => `${p.heads} head${p.heads === 1 ? '' : 's'}${p.causal ? ' · causal' : ''}`,
    tf: (x, p) => new (seqLayers().SelfAttention)({ heads: p.heads, causal: p.causal }).apply(x),
    torch: (p, s) => `SelfAttention(${one(s)[1]}, ${p.heads}${p.causal ? ', causal=True' : ''})`,
    helper: 'SelfAttention',
  },
  {
    type: 'LSTM', label: 'LSTM', cat: 'seq',
    help: 'A recurrent layer that reads the sequence step by step, keeping a memory. Gives its output at every step, (L, H); pool or take the last step after it.',
    params: [int('hidden_size', 'Hidden size', 64, 1, 2048)],
    infer(s, p) { const x = one(s); if (x.length !== 2) fail(`LSTM reads a sequence (L, F), but gets ${fmtShape(x)}.${x.length === 1 ? ' Put an Embedding before it.' : ''}`); return [x[0], p.hidden_size]; },
    count: (s, p) => 4 * p.hidden_size * (one(s)[1] + p.hidden_size + 2),
    summary: (p) => `→ ${p.hidden_size}`,
    tf: (x, p) => tf.layers.lstm(Object.assign({ units: p.hidden_size, returnSequences: true }, rnnInit(p.hidden_size))).apply(x),
    torch: (p, s) => `SeqLSTM(${one(s)[1]}, ${p.hidden_size})`,
    helper: 'SeqLSTM',
  },
  {
    type: 'GRU', label: 'GRU', cat: 'seq',
    help: 'Like an LSTM with fewer gates: often as good, and a little faster. Gives its output at every step, (L, H).',
    params: [int('hidden_size', 'Hidden size', 64, 1, 2048)],
    infer(s, p) { const x = one(s); if (x.length !== 2) fail(`GRU reads a sequence (L, F), but gets ${fmtShape(x)}.${x.length === 1 ? ' Put an Embedding before it.' : ''}`); return [x[0], p.hidden_size]; },
    count: (s, p) => 3 * p.hidden_size * (one(s)[1] + p.hidden_size + 2),
    summary: (p) => `→ ${p.hidden_size}`,
    tf: (x, p) => tf.layers.gru(Object.assign({ units: p.hidden_size, returnSequences: true }, rnnInit(p.hidden_size))).apply(x),
    torch: (p, s) => `SeqGRU(${one(s)[1]}, ${p.hidden_size})`,
    helper: 'SeqGRU',
  },
  {
    type: 'SeqPool', label: 'SeqPool', cat: 'seq',
    help: 'Turns a sequence (L, D) into one vector (D): the mean or the max over the steps, or just the first or the last step.',
    params: [pick('mode', 'Keep', 'mean', [['mean', 'Mean over the steps'], ['max', 'Max over the steps'], ['last', 'The last step'], ['first', 'The first step']])],
    infer(s) { const x = one(s); if (x.length !== 2) fail(`SeqPool works on a sequence (L, D), but gets ${fmtShape(x)}.`); return [x[1]]; },
    summary: (p) => p.mode,
    tf(x, p) {
      if (p.mode === 'mean') return tf.layers.globalAveragePooling1d({}).apply(x);
      if (p.mode === 'max') return tf.layers.globalMaxPooling1d({}).apply(x);
      return new (seqLayers().SeqPick)({ which: p.mode }).apply(x);
    },
    torch: (p) => `SeqPool("${p.mode}")`,
    helper: 'SeqPool',
  },

  /* Merge */
  {
    type: 'Add', label: 'Add', cat: 'merge', multiIn: true,
    help: 'Adds its inputs element by element, as in a residual (skip) connection. Shapes must match.',
    params: [],
    infer(s) {
      if (s.length < 2) fail('Connect two or more blocks into Add.');
      const a = fmtShape(s[0]);
      for (const x of s) if (fmtShape(x) !== a) fail(`Add needs matching shapes, but gets ${s.map(fmtShape).join(' and ')}.`);
      return s[0].slice();
    },
    summary: (_p, s) => (s ? `${s.length} inputs` : ''),
    tf: (xs) => tf.layers.add().apply(xs),
  },
  {
    type: 'Concat', label: 'Concat', cat: 'merge', multiIn: true,
    help: 'Joins its inputs along the channel / feature dimension (dim 1).',
    params: [],
    infer(s) {
      if (s.length < 2) fail('Connect two or more blocks into Concat.');
      const r = s[0].length;
      for (const x of s) {
        if (x.length !== r || x.slice(1).join() !== s[0].slice(1).join()) {
          fail(`Concat joins along dim 1, so the other sizes must match: ${s.map(fmtShape).join(', ')}.`);
        }
      }
      const out = s[0].slice();
      out[0] = s.reduce((t, x) => t + x[0], 0);
      return out;
    },
    summary: (_p, s) => (s ? `${s.length} inputs` : ''),
    tf: (xs, _p, s) => tf.layers.concatenate({ axis: channelAxis(s[0].length) }).apply(xs),
  },
];

// TF.js has no GroupNorm, so here is one. Channels are last for images, at axis 1 for (C, L).
let GroupNormLayer = null;
function groupNormLayer(cfg) {
  if (!GroupNormLayer) {
    GroupNormLayer = class extends tf.layers.Layer {
      constructor(c) {
        super(c);
        Object.assign(this, { groups: c.groups, channels: c.channels, rank: c.rank, eps: c.eps });
      }
      build() {
        this.gamma = this.addWeight('gamma', [this.channels], 'float32', tf.initializers.ones());
        this.beta = this.addWeight('beta', [this.channels], 'float32', tf.initializers.zeros());
        this.built = true;
      }
      computeOutputShape(shape) { return shape; }
      call(inputs) {
        return tf.tidy(() => {
          const x = Array.isArray(inputs) ? inputs[0] : inputs;
          const G = this.groups;
          const per = this.channels / G;
          let grouped;
          let axes;
          if (this.rank === 3) { grouped = x.reshape([-1, x.shape[1], x.shape[2], G, per]); axes = [1, 2, 4]; }
          else if (this.rank === 2) { grouped = x.reshape([-1, G, per, x.shape[2]]); axes = [2, 3]; }
          else { grouped = x.reshape([-1, G, per]); axes = [2]; }
          const { mean, variance } = tf.moments(grouped, axes, true);
          const y = grouped.sub(mean).div(variance.add(this.eps).sqrt()).reshape(x.shape);
          const g = this.gamma.read();
          const b = this.beta.read();
          return this.rank === 2 ? y.mul(g.reshape([-1, 1])).add(b.reshape([-1, 1])) : y.mul(g).add(b);
        });
      }
      getConfig() {
        return Object.assign(super.getConfig(), { groups: this.groups, channels: this.channels, rank: this.rank, eps: this.eps });
      }
      static get className() { return 'BuilderGroupNorm'; }
    };
    tf.serialization.registerClass(GroupNormLayer);
  }
  return new GroupNormLayer(cfg);
}

function poolShape(x, p, what) {
  needRank(x, [3], what);
  const s = p.stride || p.kernel_size;
  if (p.padding * 2 > p.kernel_size) fail('Padding can be at most half the kernel size.');
  const h = outSize(x[1], p.kernel_size, s, p.padding, 1);
  const w = outSize(x[2], p.kernel_size, s, p.padding, 1);
  if (h < 1 || w < 1) fail(`The input is ${x[1]}×${x[2]}, too small for a ${p.kernel_size}×${p.kernel_size} window.`);
  return [x[0], h, w];
}
function poolSummary(p) {
  return `${p.kernel_size}×${p.kernel_size}` + (p.stride && p.stride !== p.kernel_size ? ` s${p.stride}` : '') + (p.padding ? ` p${p.padding}` : '');
}
function poolTorch(name, p) {
  let a = `nn.${name}(${p.kernel_size}`;
  if (p.stride && p.stride !== p.kernel_size) a += `, stride=${p.stride}`;
  if (p.padding) a += `, padding=${p.padding}`;
  return a + ')';
}

/*
  A reusable block of your own ("Custom"): a small graph of blocks, kept in the
  node itself (params.def), so a saved or exported model carries it along.
    def = { nodes, edges, inputId, outputId, width0 }
  The def has one Input node (inputId) and one output block (outputId). width0
  is the channels (or features) it gave out when it was made; params.width
  scales every Conv2d, ConvTranspose2d and Linear inside by width / width0, so
  one ResNet block can be used at 32, 64 or 128 channels.
*/
export const CUSTOM_SCALED = { Conv2d: 'out_channels', ConvTranspose2d: 'out_channels', Linear: 'out_features', Custom: 'width' };

// The def's graph at a width: the layers inside scaled, its Input set to inShape.
export function customGraph(p, inShape) {
  const def = p.def;
  const f = p.width / def.width0;
  const nodes = def.nodes.map((n) => {
    const params = Object.assign({}, n.params);
    if (n.id === def.inputId) Object.assign(params, { match: false, shape: inShape ? inShape.join(', ') : '1' });
    else if (CUSTOM_SCALED[n.type] && f !== 1) params[CUSTOM_SCALED[n.type]] = Math.max(1, Math.round(params[CUSTOM_SCALED[n.type]] * f));
    return { id: n.id, type: n.type, x: n.x || 0, y: n.y || 0, params };
  });
  return { nodes, edges: def.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })) };
}

// customGraph and its analysis, remembered: shape checks ask for the same ones often.
const customCache = new Map();
let customDepth = 0;
export function customAnalysis(p, inShape) {
  if (!p.def || !Array.isArray(p.def.nodes)) fail('This block\u2019s definition is missing.');
  const key = JSON.stringify([p.def, p.width, inShape]);
  let hit = customCache.get(key);
  if (!hit) {
    if (customDepth > 6) fail('Blocks inside blocks go too deep.');
    customDepth++;
    try {
      const graph = customGraph(p, inShape);
      hit = { graph, an: analyze(graph, null) };
    } finally {
      customDepth--;
    }
    if (customCache.size > 200) customCache.clear();
    customCache.set(key, hit);
  }
  return hit;
}

function pascal(name) {
  const s = String(name || '').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  return /^[A-Za-z]/.test(s) ? s : 'Block' + s;
}
export { pascal as className };

BLOCKS.push({
  type: 'Custom', label: 'My block', cat: 'custom',
  help: 'One of your reusable blocks. Width sets how many channels it gives out; the layers inside scale with it.',
  params: [
    int('width', 'Width (channels out)', 32, 1, 1000000, 'Every Conv2d and Linear inside scales by this, compared with the width it was made at.'),
    { key: 'name', type: 'hidden', default: 'Block' },
    { key: 'ref', type: 'hidden', default: null },
    { key: 'def', type: 'hidden', default: null },
  ],
  infer(s, p) {
    const { graph, an } = customAnalysis(p, one(s));
    const bad = an.order.find((id) => an.status[id] === 'error');
    if (bad) {
      const n = graph.nodes.find((x) => x.id === bad);
      fail(`Inside ${p.name}, ${BLOCK[n.type].label}: ${an.errors[bad]}`);
    }
    const out = p.def.outputId;
    if (!an.shapes[out]) fail(`Inside ${p.name}: ${an.problems[0] || 'the blocks aren\u2019t connected to its output.'}`);
    return an.shapes[out].slice();
  },
  count: (s, p) => customAnalysis(p, one(s)).an.total,
  summary: (p) => `${Math.max(0, (p.def && p.def.nodes ? p.def.nodes.length : 1) - 1)} blocks · width ${p.width}`,
  // record: filled with what's inside ({ sym, inner, graph, an }), so the page can show what each block learned
  tf(x, p, s, _out, record) {
    const { graph, an } = customAnalysis(p, one(s));
    const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
    const sym = { [an.inputId]: x };
    const inner = {};
    for (const id of an.order.slice(1)) {
      const node = byId[id];
      const def = BLOCK[node.type];
      const ins = graph.edges.filter((e) => e.to === id && e.from in sym).map((e) => sym[e.from]);
      const rec = {};
      sym[id] = def.tf(def.multiIn ? ins : ins[0], cleanParams(node.type, node.params), an.inShapes[id], an.shapes[id], rec);
      if (rec.inner) inner[id] = rec.inner;
    }
    if (record) record.inner = { sym, inner, graph, an };
    return sym[p.def.outputId];
  },
  // As the exported code writes it when one class fits every use (see codegen.js).
  torch: (p, s) => `${pascal(p.name)}(${s && s[0] && s[0][0] !== p.width ? s[0][0] + ', ' : ''}${p.width})`,
});

export const BLOCK = Object.fromEntries(BLOCKS.map((b) => [b.type, b]));
export const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export function defaultParams(type) {
  const out = {};
  for (const p of BLOCK[type].params) out[p.key] = p.default;
  return out;
}

// Coerce stored params to their declared types, filling in anything missing.
export function cleanParams(type, raw) {
  const def = BLOCK[type];
  const out = {};
  for (const p of def.params) {
    let v = raw && raw[p.key] !== undefined ? raw[p.key] : p.default;
    if (p.type === 'int') {
      v = Math.round(Number(v));
      if (!Number.isFinite(v)) v = p.default;
      v = Math.min(p.max, Math.max(p.min, v));
    } else if (p.type === 'float') {
      v = Number(v);
      if (!Number.isFinite(v)) v = p.default;
      v = Math.min(p.max, Math.max(p.min, v));
    } else if (p.type === 'bool') {
      // true or false; "false" in quotes (a hand-edited file) would be "on" to Boolean()
      v = v === true || v === 'true' ? true : v === false || v === 'false' ? false : p.default;
    } else if (p.type === 'select') {
      const keys = p.options.map((o) => (Array.isArray(o) ? o[0] : o));
      if (!keys.includes(v)) v = p.default;
    } else if (p.type === 'hidden') {
      // kept as it is (a name, an id, or a block's inside); checked when a model is opened
    } else {
      v = String(v).slice(0, 60);
    }
    out[p.key] = v;
  }
  return out;
}
