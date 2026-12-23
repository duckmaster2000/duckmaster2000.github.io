/*
  Writes one short Python script for the whole process: the data, the model,
  training and testing. Only what's needed to run it: no statistics, plots,
  history or shape checks. Paste it into one Google Colab cell and run it.

  toTrainingScript(cfg) -> string, where cfg = {
    modelCode,       the model from toPyTorch(..., { bare: true }); defines `model`
    endsInSoftmax,   the last block is Softmax (the outputs are probabilities)
    data: { kind: 'builtin', id, classes, trainImages, normalize }
        | { kind: 'images', name, classes, size, gray, testPct, normalize, givenSplit }
        | { kind: 'csv', file, classes, labelCol, featureCols, hasHeader, delim, testPct },
    train: { optimizer, lr, batchSize, epochs, limit, earlyStop, patience, loss, smoothing, gamma, margin },
  }
*/

import { PYTHON } from './synthetic.js';

const py = (s) => JSON.stringify(String(s)); // a JSON string is a valid Python string literal
const num = (n) => String(+n);

const TORCHVISION = { mnist: 'MNIST', fashion: 'FashionMNIST', cifar10: 'CIFAR10' };

// Per-channel mean and std of each training set (pixels from 0 to 1).
const NORMALIZE = {
  mnist: '(0.1307,), (0.3081,)',
  fashion: '(0.2860,), (0.3530,)',
  cifar10: '(0.4914, 0.4822, 0.4465), (0.2470, 0.2435, 0.2616)',
};

const OPTIMIZER = {
  adam: (lr, wd) => (wd ? `torch.optim.AdamW(model.parameters(), lr=${lr}, weight_decay=${wd})` : `torch.optim.Adam(model.parameters(), lr=${lr})`),
  sgd: (lr, wd) => `torch.optim.SGD(model.parameters(), lr=${lr}${wd ? `, weight_decay=${wd}` : ''})`,
  momentum: (lr, wd) => `torch.optim.SGD(model.parameters(), lr=${lr}, momentum=0.9${wd ? `, weight_decay=${wd}` : ''})`,
  rmsprop: (lr, wd) => `torch.optim.RMSprop(model.parameters(), lr=${lr}${wd ? `, weight_decay=${wd}` : ''})`,
};

// The learning-rate schedule, stepped once per batch, as in the builder.
function scheduleLines(t) {
  const T = `${t.epochs} * len(train_loader)`;
  switch (t.schedule) {
    case 'cosine': return [`scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=${T})`];
    case 'step': return [`steps = ${T}`, 'scheduler = torch.optim.lr_scheduler.MultiStepLR(optimizer, milestones=[steps // 2, steps * 3 // 4], gamma=0.1)'];
    case 'warmup': return [
      `steps = ${T}`,
      'warm = max(1, round(steps * 0.05))',
      'scheduler = torch.optim.lr_scheduler.LambdaLR(optimizer, lambda s: (s + 1) / warm if s < warm else 0.5 * (1 + math.cos(math.pi * min(1, (s - warm) / max(1, steps - warm)))))',
    ];
    default: return [];
  }
}

// The loss as `loss_fn(out, y)`, with y holding class numbers. Also says if it needs F.
// probs: the model ends in Softmax, so out holds probabilities, not raw scores.
function lossCode(t, K, probs) {
  const s = +t.smoothing || 0;
  const oneHot = `F.one_hot(y, ${K}).float()`;
  switch (t.loss) {
    case 'focal': {
      const logp = probs ? 'torch.log(out + 1e-7)' : 'torch.log_softmax(out, dim=1)';
      return {
        F: false,
        lines: [
          'def loss_fn(out, y):',
          `    logp = ${logp}.gather(1, y[:, None]).squeeze(1)`,
          `    return (-(1 - logp.exp()) ** ${num(t.gamma)} * logp).mean()`,
        ],
      };
    }
    case 'bce':
      return {
        F: true,
        lines: [
          `bce = nn.${probs ? 'BCELoss' : 'BCEWithLogitsLoss'}()`,
          '',
          'def loss_fn(out, y):',
          `    return bce(out, ${oneHot})`,
        ],
      };
    case 'hinge':
      return { F: false, lines: [`loss_fn = nn.MultiMarginLoss(${+t.margin !== 1 ? `margin=${num(t.margin)}` : ''})`] };
    case 'mse':
    case 'l1':
      return {
        F: true,
        lines: [
          `${t.loss} = nn.${t.loss === 'mse' ? 'MSELoss' : 'L1Loss'}()`,
          '',
          'def loss_fn(out, y):',
          `    return ${t.loss}(out, ${oneHot})`,
        ],
      };
    default:
      if (!probs) return { F: false, lines: [`loss_fn = nn.CrossEntropyLoss(${s ? `label_smoothing=${num(s)}` : ''})`] };
      // Cross-entropy on probabilities: -log(probability of the right class).
      if (!s) {
        return {
          F: false,
          lines: [
            'nll = nn.NLLLoss()',
            '',
            'def loss_fn(out, y):',
            '    return nll(torch.log(out + 1e-7), y)',
          ],
        };
      }
      return {
        F: true,
        lines: [
          'def loss_fn(out, y):',
          `    target = ${oneHot} * ${num(1 - s)} + ${num(s / K)}`,
          '    return -(target * torch.log(out + 1e-7)).sum(dim=1).mean()',
        ],
      };
  }
}

// In Colab, asks for the file if it isn't there yet.
function uploadLines(file) {
  return [
    `if not os.path.exists(${py(file)}):`,
    '    from google.colab import files',
    `    files.upload()  # choose ${file.replace(/[\r\n]+/g, ' ')}`,
  ];
}

// Returns { imports: [...], lines: [...] } that define train_set and test_set.
function dataCode(d) {
  if (d.kind === 'generated') {
    // Made the same way as in the builder (synthetic.js), with numpy.
    const tokens = d.tokens && d.embedding;
    return {
      imports: ['import numpy as np'],
      utils: ['TensorDataset'],
      lines: [
        `# ${d.name}: made here, the same way the builder makes it`,
        'rng = np.random.default_rng(0)',
        '',
        ...PYTHON[d.id],
        '',
        tokens ? '# token numbers, for nn.Embedding' : '',
        `def as_set(X, y):`,
        `    return TensorDataset(torch.tensor(X, dtype=torch.${tokens ? 'long' : 'float32'}), torch.tensor(y, dtype=torch.long))`,
        '',
        'train_set = as_set(X_train, y_train)',
        'test_set = as_set(X_test, y_test)',
      ].filter((l, i, a) => l !== '' || a[i - 1] !== ''),
    };
  }
  if (d.kind === 'builtin') {
    const cls = TORCHVISION[d.id];
    const transform = d.normalize
      ? `transforms.Compose([transforms.ToTensor(), transforms.Normalize(${NORMALIZE[d.id]})])`
      : 'transforms.ToTensor()';
    // Augmentation: only the training images are flipped or shifted.
    const aug = [];
    if (d.augFlip) aug.push('transforms.RandomHorizontalFlip()');
    if (d.augShift) aug.push(`transforms.RandomCrop(${d.id === 'cifar10' ? 32 : 28}, padding=${d.augShift})`);
    const lines = [
      `transform = ${transform}`,
      ...(aug.length ? [`train_transform = transforms.Compose([${aug.join(', ')}, transform])  # random changes, training only`] : []),
      `train_set = datasets.${cls}("data", train=True, download=True, transform=${aug.length ? 'train_transform' : 'transform'})`,
      `test_set = datasets.${cls}("data", train=False, download=True, transform=transform)`,
    ];
    const subset = d.id === 'cifar10' && d.trainImages < 50000;
    if (subset) lines.push(`train_set = Subset(train_set, range(${d.trainImages}))`);
    return { imports: ['from torchvision import datasets, transforms'], utils: subset ? ['Subset'] : [], lines };
  }

  if (d.kind === 'images') {
    const zip = d.name + '.zip';
    const steps = [`transforms.Resize(${d.size})`, `transforms.CenterCrop(${d.size})`];
    if (d.gray) steps.push('transforms.Grayscale()');
    steps.push('transforms.ToTensor()');
    const split = d.givenSplit; // the folder has train/ and test/ (or val/) subfolders
    const lines = [
      ...uploadLines(zip),
      `folder = ${py(d.name + '_images')}`,
      'shutil.rmtree(folder, ignore_errors=True)  # start from just what is in the .zip',
      `zipfile.ZipFile(${py(zip)}).extractall(folder)`,
      '',
      `transform = transforms.Compose([${steps.join(', ')}])`,
      split ? 'xs, labels, is_test = [], [], []' : 'xs, labels = [], []',
      'for path in sorted(glob.glob(os.path.join(folder, "**", "*"), recursive=True)):',
      '    folders = os.path.relpath(path, folder).split(os.sep)[:-1]',
      '    if not folders or "__MACOSX" in folders or not path.lower().endswith((".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp")):',
      '        continue',
      '    try:',
      '        xs.append(transform(Image.open(path).convert("RGB")))',
      '    except OSError:',
      '        continue  # not a readable image',
      '    labels.append(folders[-1])  # the class is the folder the image is in',
    ];
    if (split) lines.push('    is_test.append(any(f.lower() in ("test", "testing", "val", "valid", "validation") for f in folders[:-1]))');
    lines.push(
      'classes = sorted(set(labels))',
      'X = torch.stack(xs)',
      'y = torch.tensor([classes.index(c) for c in labels])',
      '',
    );
    if (split) {
      lines.push(
        'test_idx = [i for i, t in enumerate(is_test) if t]',
        'train_idx = [i for i, t in enumerate(is_test) if not t]',
      );
    } else {
      lines.push(
        'perm = torch.randperm(len(X)).tolist()',
        `n_test = max(1, len(X) * ${d.testPct} // 100)`,
        'test_idx, train_idx = perm[:n_test], perm[n_test:]',
      );
    }
    if (d.normalize) {
      lines.push(
        'mean = X[train_idx].mean(dim=(0, 2, 3))[:, None, None]',
        'std = X[train_idx].std(dim=(0, 2, 3)).clamp_min(1e-6)[:, None, None]',
        'X = (X - mean) / std',
      );
    }
    lines.push(
      'train_set = TensorDataset(X[train_idx], y[train_idx])',
      'test_set = TensorDataset(X[test_idx], y[test_idx])',
    );
    return {
      imports: ['import glob', 'import os', 'import shutil', 'import zipfile', 'from PIL import Image', 'from torchvision import transforms'],
      utils: ['TensorDataset'],
      lines,
    };
  }

  // CSV: one row per sample.
  const opts = [];
  if (d.delim && d.delim !== ',') opts.push(`sep=${py(d.delim)}`);
  if (!d.hasHeader) opts.push('header=None');
  return {
    imports: ['import os', 'import pandas as pd'],
    utils: ['TensorDataset'],
    lines: [
      ...uploadLines(d.file),
      `df = pd.read_csv(${[py(d.file)].concat(opts).join(', ')})`,
      `features = df.iloc[:, [${d.featureCols.join(', ')}]].apply(pd.to_numeric, errors="coerce")`,
      `y = torch.tensor(pd.factorize(df.iloc[:, ${d.labelCol}].astype(str).str.strip())[0])`,
      '',
      'perm = torch.randperm(len(df)).tolist()',
      `n_test = max(1, len(df) * ${d.testPct} // 100)`,
      'test_idx, train_idx = perm[:n_test], perm[n_test:]',
      '# Scale each feature to mean 0, std 1 using the training rows; blanks become 0.',
      'mean, std = features.iloc[train_idx].mean(), features.iloc[train_idx].std().replace(0, 1)',
      'X = torch.tensor(((features - mean) / std).fillna(0).values, dtype=torch.float32)',
      'train_set = TensorDataset(X[train_idx], y[train_idx])',
      'test_set = TensorDataset(X[test_idx], y[test_idx])',
    ],
  };
}

export function toTrainingScript(cfg) {
  const t = cfg.train;
  const d = cfg.data;
  const K = d.classes.length;
  const data = dataCode(d);
  const loss = lossCode(t, K, cfg.endsInSoftmax);
  const early = t.earlyStop && t.patience >= 1;
  const sampler = t.limit > 0;

  // Imports: only what this script uses. Standard library first, then the rest.
  const STD = /^import (copy|glob|math|os|shutil|zipfile)$/;
  const std = data.imports.filter((l) => STD.test(l));
  if (early) std.push('import copy');
  if (t.schedule === 'warmup') std.push('import math');
  const sched = scheduleLines(t);
  const plain = data.imports.filter((l) => /^import /.test(l) && !STD.test(l));
  plain.push('import torch', 'import torch.nn as nn');
  if (loss.F) plain.push('import torch.nn.functional as F');
  const utils = [...new Set(['DataLoader', ...data.utils, ...(sampler ? ['RandomSampler'] : [])])].sort();
  const from = data.imports.filter((l) => /^from /.test(l)).concat([`from torch.utils.data import ${utils.join(', ')}`]).sort();
  const imports = [...new Set(std)].sort();
  if (imports.length) imports.push('');
  imports.push(...plain.sort(), ...from);

  // The model, without the shape comments.
  const model = cfg.modelCode.split('\n').map((l) => l.replace(/\s+# -> .*$/, ''));

  const L = [
    ...imports,
    '',
    'device = "cuda" if torch.cuda.is_available() else "cpu"',
    '',
    '# Data',
    ...data.lines,
    '',
    sampler
      ? `train_loader = DataLoader(train_set, batch_size=${t.batchSize}, sampler=RandomSampler(train_set, num_samples=min(${t.limit}, len(train_set))))`
      : `train_loader = DataLoader(train_set, batch_size=${t.batchSize}, shuffle=True)`,
    'test_loader = DataLoader(test_set, batch_size=500)',
    '',
    '# Model',
    ...model,
    ...(cfg.frozen && cfg.frozen.length ? ['', '# Frozen blocks: their weights stay as they are', ...cfg.frozen] : []),
    ...(t.warm ? ['# The builder started from the last run\u2019s weights. Here, load them with model.load_state_dict(torch.load(...)).'] : []),
    'model.to(device)',
    '',
    '# Training',
    `optimizer = ${OPTIMIZER[t.optimizer](t.lr, +t.weightDecay || 0)}`,
    ...sched,
    ...loss.lines,
    '',
  ];
  if (early) L.push('best_loss, best_state, waited = float("inf"), None, 0');
  L.push(
    `for epoch in range(${t.epochs}):`,
    '    model.train()',
    '    for x, y in train_loader:',
    '        x, y = x.to(device), y.to(device)',
    '        loss = loss_fn(model(x), y)',
    '        optimizer.zero_grad()',
    '        loss.backward()',
    ...(+t.clip ? [`        nn.utils.clip_grad_norm_(model.parameters(), ${num(t.clip)})`] : []),
    '        optimizer.step()',
    ...(sched.length ? ['        scheduler.step()'] : []),
    '',
    '    # Testing',
    '    model.eval()',
  );
  if (early) {
    L.push(
      '    correct, test_loss = 0, 0.0',
      '    with torch.no_grad():',
      '        for x, y in test_loader:',
      '            x, y = x.to(device), y.to(device)',
      '            out = model(x)',
      '            correct += (out.argmax(1) == y).sum().item()',
      '            test_loss += loss_fn(out, y).item() * len(y)',
      '    test_loss /= len(test_set)',
      '    print(f"epoch {epoch + 1}: test loss {test_loss:.4f}, test accuracy {correct / len(test_set):.2%}")',
      '',
      `    # Early stopping: stop after ${t.patience} epoch${t.patience === 1 ? '' : 's'} without a lower test loss.`,
      '    if test_loss < best_loss - 1e-4:',
      '        best_loss, best_state, waited = test_loss, copy.deepcopy(model.state_dict()), 0',
      '    else:',
      '        waited += 1',
      `        if waited >= ${t.patience}:`,
      '            break',
      '',
      'if best_state:',
      '    model.load_state_dict(best_state)  # keep the epoch with the lowest test loss',
    );
  } else {
    L.push(
      '    correct = 0',
      '    with torch.no_grad():',
      '        for x, y in test_loader:',
      '            x, y = x.to(device), y.to(device)',
      '            correct += (model(x).argmax(1) == y).sum().item()',
      '    print(f"epoch {epoch + 1}: test accuracy {correct / len(test_set):.2%}")',
    );
  }
  L.push('');
  return L.join('\n');
}
