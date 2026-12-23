/*
  Datasets made in the browser, the same every time (a fixed random seed):

    spirals    3 interleaved spiral arms, points (x, y)            needs a hidden layer
    moons      2 half-moons, points (x, y)                         a curved boundary
    brackets   16 brackets, ( or ): balanced or not?               order matters: LSTM or attention
    majority   20 tokens from 8: which one appears most often?     order doesn't matter: pooling works

  Points are tables of 2 features. Sequences are tables of token numbers (0, 1, …), which an Embedding block
  turns into vectors; `tokens` is how many different tokens there are.
*/

// A small, fast generator with a seed (mulberry32), and normal numbers from it.
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  next.int = (n) => Math.floor(next() * n);
  return next;
}

function pack(rows, labels, F) {
  const x = new Float32Array(rows.length * F);
  rows.forEach((r, i) => x.set(r, i * F));
  return { x, y: Uint16Array.from(labels), n: rows.length };
}

// Shuffles rows and labels together.
function shuffle(rows, labels, r) {
  for (let i = rows.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [rows[i], rows[j]] = [rows[j], rows[i]];
    [labels[i], labels[j]] = [labels[j], labels[i]];
  }
}

function spirals(n, r) {
  const rows = [];
  const labels = [];
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const angle = k * 4 + t * 4 + r.normal() * 0.2;
      rows.push([t * Math.sin(angle), t * Math.cos(angle)]);
      labels.push(k);
    }
  }
  shuffle(rows, labels, r);
  return { rows, labels };
}

function moons(n, r) {
  const rows = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const k = i % 2;
    const t = Math.PI * r();
    const p = k === 0 ? [Math.cos(t), Math.sin(t)] : [1 - Math.cos(t), 0.5 - Math.sin(t)];
    rows.push([p[0] + r.normal() * 0.12, p[1] + r.normal() * 0.12]);
    labels.push(k);
  }
  shuffle(rows, labels, r);
  return { rows, labels };
}

const balanced = (s) => {
  let depth = 0;
  for (const c of s) { depth += c === 0 ? 1 : -1; if (depth < 0) return false; }
  return depth === 0;
};
// As many ( as ), in a random order: balanced or not, half and half. Counting alone can't tell them apart.
function brackets(n, r, L = 16) {
  const rows = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const want = i % 2;
    for (;;) {
      const s = Array.from({ length: L }, (_, j) => (j < L / 2 ? 0 : 1));
      for (let j = L - 1; j > 0; j--) { const k = r.int(j + 1); [s[j], s[k]] = [s[k], s[j]]; }
      if (Number(balanced(s)) === want) { rows.push(s); labels.push(want); break; }
    }
  }
  shuffle(rows, labels, r);
  return { rows, labels };
}

// 20 tokens from 0–7; the label is the one that appears most often (only sequences with one clear winner).
function majority(n, r, L = 20, V = 8) {
  const rows = [];
  const labels = [];
  while (rows.length < n) {
    const s = Array.from({ length: L }, () => r.int(V));
    const count = new Array(V).fill(0);
    for (const t of s) count[t]++;
    const top = Math.max(...count);
    if (count.filter((c) => c === top).length !== 1) continue;
    rows.push(s);
    labels.push(count.indexOf(top));
  }
  return { rows, labels };
}

function make(gen, nTrain, nTest, F, seed) {
  const r = rng(seed);
  const train = gen(nTrain, r);
  const test = gen(nTest, r);
  return { train: pack(train.rows, train.labels, F), test: pack(test.rows, test.labels, F) };
}

export const GENERATED = [
  {
    id: 'spirals', name: 'Spirals', shape: [2], classes: ['arm 1', 'arm 2', 'arm 3'], points: true,
    note: 'Three spiral arms of points (x, y). No straight line separates them: it takes a hidden layer.',
    make: () => make((n, r) => spirals(n, r), 1000, 300, 2, 1),
  },
  {
    id: 'moons', name: 'Two moons', shape: [2], classes: ['upper', 'lower'], points: true,
    note: 'Two interlocking half-moons of points (x, y), with noise. A curved boundary.',
    make: () => make((n, r) => moons(n, r), 2000, 600, 2, 2),
  },
  {
    id: 'brackets', name: 'Brackets', shape: [16], classes: ['unbalanced', 'balanced'], tokens: 2, symbols: ['(', ')'],
    note: 'Sixteen brackets, always eight ( and eight ): are they balanced? Order is everything. Try Embedding, then an LSTM or attention.',
    make: () => make((n, r) => brackets(n, r), 8000, 2000, 16, 3),
  },
  {
    id: 'majority', name: 'Most common token', shape: [20], classes: ['0', '1', '2', '3', '4', '5', '6', '7'], tokens: 8,
    note: 'Twenty tokens from 0 to 7: which appears most often? Order doesn’t matter, so averaging over the sequence works.',
    make: () => make((n, r) => majority(n, r), 8000, 2000, 20, 4),
  },
];

// The same datasets in Python (numpy), for the training script: defines X_train, y_train, X_test, y_test.
export const PYTHON = {
  spirals: [
    'def spirals(n):',
    '    X, y = [], []',
    '    for k in range(3):',
    '        t = np.arange(n) / n',
    '        angle = k * 4 + t * 4 + rng.normal(size=n) * 0.2',
    '        X.append(np.c_[t * np.sin(angle), t * np.cos(angle)])',
    '        y.append(np.full(n, k))',
    '    return np.concatenate(X), np.concatenate(y)',
    '',
    'X_train, y_train = spirals(1000)',
    'X_test, y_test = spirals(300)',
  ],
  moons: [
    'def moons(n):',
    '    k = np.arange(n) % 2',
    '    t = np.pi * rng.random(n)',
    '    X = np.where(k[:, None] == 0, np.c_[np.cos(t), np.sin(t)], np.c_[1 - np.cos(t), 0.5 - np.sin(t)])',
    '    return X + rng.normal(size=(n, 2)) * 0.12, k',
    '',
    'X_train, y_train = moons(2000)',
    'X_test, y_test = moons(600)',
  ],
  brackets: [
    'def balanced(s):',
    '    depth = np.cumsum(np.where(s == 0, 1, -1))',
    '    return depth.min() >= 0 and depth[-1] == 0',
    '',
    'def brackets(n, length=16):',
    '    X, y = [], []',
    '    for i in range(n):',
    '        while True:  # 0 is "(", 1 is ")": always eight of each',
    '            s = rng.permutation(np.repeat([0, 1], length // 2))',
    '            if balanced(s) == i % 2:',
    '                X.append(s)',
    '                y.append(i % 2)',
    '                break',
    '    return np.array(X), np.array(y)',
    '',
    'X_train, y_train = brackets(8000)',
    'X_test, y_test = brackets(2000)',
  ],
  majority: [
    'def majority(n, length=20, tokens=8):',
    '    X, y = [], []',
    '    while len(X) < n:',
    '        s = rng.integers(0, tokens, length)',
    '        count = np.bincount(s, minlength=tokens)',
    '        if (count == count.max()).sum() == 1:  # one clear winner',
    '            X.append(s)',
    '            y.append(count.argmax())',
    '    return np.array(X), np.array(y)',
    '',
    'X_train, y_train = majority(8000)',
    'X_test, y_test = majority(2000)',
  ],
};
