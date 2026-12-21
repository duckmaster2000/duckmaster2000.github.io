/*
  Writes one Python script for the whole process: getting the data, the
  model, training and testing, the same way the builder does it. The script
  runs on its own, for example pasted into a single Google Colab cell.

  toTrainingScript(cfg) -> string, where cfg = {
    modelCode,       the model from toPyTorch(..., { bare: true }); defines `model`
    inShape,         the model's input shape, without the batch
    outShape,        the model's output shape
    params,          number of parameters
    endsInSoftmax,   the last block is Softmax (the outputs are probabilities)
    data: { kind: 'builtin', id, name, classes, trainImages, normalize }
        | { kind: 'images', name, classes, size, gray, testPct, normalize, givenSplit }
        | { kind: 'csv', file, classes, labelCol, label, featureCols, features, dropped, hasHeader, delim, testPct },
    testSize,        number of test samples in the builder's dataset
    train: { optimizer, lr, batchSize, epochs, limit, earlyStop, patience, loss, smoothing, gamma, margin },
    warnings,        problems the builder found, written at the top
  }
*/

const py = (s) => JSON.stringify(String(s)); // a JSON string is a valid Python string literal
const pyList = (a) => '[' + a.map(py).join(', ') + ']';
const pyNum = (n) => (Number.isInteger(n) ? String(n) : String(+n));
const comment = (s) => String(s).replace(/[\r\n]+/g, ' ');

const TORCHVISION = { mnist: 'MNIST', fashion: 'FashionMNIST', cifar10: 'CIFAR10' };

const OPTIMIZER = {
  adam: (lr) => `torch.optim.Adam(model.parameters(), lr=${lr})`,
  sgd: (lr) => `torch.optim.SGD(model.parameters(), lr=${lr})`,
  momentum: (lr) => `torch.optim.SGD(model.parameters(), lr=${lr}, momentum=0.9)`,
  rmsprop: (lr) => `torch.optim.RMSprop(model.parameters(), lr=${lr})`,
};
const OPTIMIZER_NAME = { adam: 'Adam', sgd: 'SGD', momentum: 'SGD with momentum 0.9', rmsprop: 'RMSprop' };
const LOSS_NAME = {
  ce: 'cross-entropy', focal: 'focal loss', bce: 'binary cross-entropy (one per class)',
  hinge: 'multi-class hinge', mse: 'mean squared error on one-hot targets', l1: 'mean absolute error on one-hot targets',
};

// The loss, as a compute_loss(out, y) function. y holds class numbers.
function lossCode(t, probs) {
  const s = Number(t.smoothing) || 0;
  switch (t.loss) {
    case 'focal':
      return [
        `GAMMA = ${pyNum(t.gamma)}  # focusing: 0 makes it plain cross-entropy`,
        '',
        '',
        'def compute_loss(out, y):',
        '    # Focal loss: -(1 - p)^gamma * log(p), where p is the probability of the right class.',
        probs
          ? '    logp = torch.log(out + 1e-7)  # the model ends in Softmax, so out holds probabilities'
          : '    logp = torch.log_softmax(out, dim=1)',
        '    logp_true = logp.gather(1, y[:, None]).squeeze(1)',
        '    return (-((1 - logp_true.exp()) ** GAMMA) * logp_true).mean()',
      ];
    case 'bce':
      return [
        probs
          ? 'criterion = nn.BCELoss()  # the model ends in Softmax, so out holds probabilities'
          : 'criterion = nn.BCEWithLogitsLoss()',
        '',
        '',
        'def compute_loss(out, y):',
        '    # Each class is its own yes/no question, so the targets are one-hot.',
        '    return criterion(out, F.one_hot(y, NUM_CLASSES).float())',
      ];
    case 'hinge':
      return [
        `criterion = nn.MultiMarginLoss(margin=${pyNum(t.margin)})`,
        '',
        '',
        'def compute_loss(out, y):',
        '    return criterion(out, y)',
      ];
    case 'mse':
    case 'l1':
      return [
        `criterion = nn.${t.loss === 'mse' ? 'MSELoss' : 'L1Loss'}()`,
        '',
        '',
        'def compute_loss(out, y):',
        '    # Compares the outputs with one-hot targets.',
        '    return criterion(out, F.one_hot(y, NUM_CLASSES).float())',
      ];
    default:
      if (probs) {
        return [
          `LABEL_SMOOTHING = ${pyNum(s)}`,
          '',
          '',
          'def compute_loss(out, y):',
          '    # Cross-entropy. The model ends in Softmax, so out already holds probabilities:',
          '    # the loss is -log(probability of the right class). (With nn.CrossEntropyLoss you',
          '    # would remove the Softmax, because that loss applies softmax itself.)',
          '    target = F.one_hot(y, NUM_CLASSES).float() * (1 - LABEL_SMOOTHING) + LABEL_SMOOTHING / NUM_CLASSES',
          '    return -(target * torch.log(out.clamp_min(1e-7))).sum(dim=1).mean()',
        ];
      }
      return [
        s ? `criterion = nn.CrossEntropyLoss(label_smoothing=${pyNum(s)})` : 'criterion = nn.CrossEntropyLoss()',
        '',
        '',
        'def compute_loss(out, y):',
        '    return criterion(out, y)',
      ];
  }
}

function dataCode(d, testSize) {
  const L = [];
  if (d.kind === 'builtin') {
    const cls = TORCHVISION[d.id];
    L.push(
      'import torchvision',
      'from torchvision import transforms',
      '',
      `CLASSES = ${pyList(d.classes)}`,
      `NORMALIZE = ${d.normalize ? 'True' : 'False'}  # scale each channel to mean 0, std 1`,
    );
    if (d.id === 'cifar10') L.push(`TRAIN_IMAGES = ${d.trainImages}  # the builder used the first ${d.trainImages.toLocaleString('en-US')} of the 50,000 training images`);
    L.push(
      '',
      '',
      'def channel_stats(dataset, n=5000):',
      '    """Mean and std of each channel over the first n images, with pixels from 0 to 1."""',
      '    loader = DataLoader(Subset(dataset, range(min(n, len(dataset)))), batch_size=500)',
      '    sums, squares, count = 0.0, 0.0, 0',
      '    for x, _ in loader:',
      '        x = x.double()',
      '        sums = sums + x.sum(dim=(0, 2, 3))',
      '        squares = squares + (x ** 2).sum(dim=(0, 2, 3))',
      '        count += x.shape[0] * x.shape[2] * x.shape[3]',
      '    mean = sums / count',
      '    std = (squares / count - mean ** 2).clamp_min(1e-6).sqrt()',
      '    return mean.tolist(), std.tolist()',
      '',
      '',
      `# Downloads ${d.name} into ./data the first time.`,
      `train_raw = torchvision.datasets.${cls}("data", train=True, download=True, transform=transforms.ToTensor())`,
    );
    if (d.id === 'cifar10') L.push('train_raw = Subset(train_raw, range(TRAIN_IMAGES))');
    L.push(
      'if NORMALIZE:',
      '    MEAN, STD = channel_stats(train_raw)',
      '    print("Channel mean", [round(m, 4) for m in MEAN], "std", [round(s, 4) for s in STD])',
      '    transform = transforms.Compose([transforms.ToTensor(), transforms.Normalize(MEAN, STD)])',
      'else:',
      '    MEAN, STD = [0.0] * len(train_raw[0][0]), [1.0] * len(train_raw[0][0])',
      '    transform = transforms.ToTensor()',
      '',
      `train_set = torchvision.datasets.${cls}("data", train=True, download=True, transform=transform)`,
    );
    if (d.id === 'cifar10') L.push('train_set = Subset(train_set, range(TRAIN_IMAGES))');
    L.push(`test_set = torchvision.datasets.${cls}("data", train=False, download=True, transform=transform)`);
    L.push('IS_IMAGES = True');
    L.push('LOADER_WORKERS = 2');
    return L;
  }

  // Your own data: in Colab, the script asks you to upload the file.
  L.push(
    '',
    'def get_file(name):',
    '    """The path to your data file. In Colab, asks you to upload it if it isn\'t there yet."""',
    '    if os.path.exists(name):',
    '        return name',
    '    try:',
    '        from google.colab import files',
    '    except ImportError:',
    '        raise FileNotFoundError(f"Put {name} next to this script, or set DATA_FILE to where it is.")',
    '    print(f"Upload {name}:")',
    '    uploaded = files.upload()',
    '    if not uploaded:',
    '        raise FileNotFoundError("No file was uploaded.")',
    '    return next(iter(uploaded))',
    '',
    '',
    'def natural_key(text):',
    '    """Sorts names the way the builder does: "class2" before "class10"."""',
    '    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\\d+)", text)]',
    '',
    '',
    'def split_rows(n, given=None):',
    '    """Train and test row numbers. Uses a train/test split the files already have."""',
    '    if given and "train" in given and "test" in given:',
    '        return [i for i in range(n) if given[i] != "test"], [i for i in range(n) if given[i] == "test"]',
    '    order = torch.randperm(n, generator=torch.Generator().manual_seed(SEED)).tolist()',
    '    n_test = max(1, int(n * TEST_PERCENT / 100 + 0.5))',
    '    return order[n_test:], order[:n_test]',
    '',
  );

  if (d.kind === 'images') {
    L.push(
      'import shutil',
      'import zipfile',
      '',
      'from PIL import Image',
      '',
      `DATA_FILE = ${py(d.name + '.zip')}  # a .zip of your folder, with one subfolder of images per class`,
      `IMAGE_SIZE = ${d.size}  # images are cropped to a square from the middle, then resized`,
      `GRAYSCALE = ${d.gray ? 'True' : 'False'}`,
      `TEST_PERCENT = ${d.testPct}  # used when the folder has no train/ and test/ subfolders`,
      `NORMALIZE = ${d.normalize ? 'True' : 'False'}  # scale each channel to mean 0, std 1`,
      'IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp")',
      'SPLIT_FOLDERS = {"train", "training", "test", "testing", "val", "valid", "validation"}',
      '',
      '',
      'def load_image(path):',
      '    img = Image.open(path)',
      '    img.seek(0)  # the first frame of an animated image',
      '    img = img.convert("RGBA")',
      '    img = Image.alpha_composite(Image.new("RGBA", img.size, (0, 0, 0, 255)), img).convert("RGB")',
      '    side = min(img.size)',
      '    left, top = (img.width - side) // 2, (img.height - side) // 2',
      '    img = img.crop((left, top, left + side, top + side)).resize((IMAGE_SIZE, IMAGE_SIZE), Image.BILINEAR)',
      '    if GRAYSCALE:',
      '        img = img.convert("L")',
      '    return np.asarray(img, dtype=np.uint8)',
      '',
      '',
      'path = get_file(DATA_FILE)',
      'if os.path.isdir(path):',
      '    folder = path',
      'else:',
      '    folder = "uploaded_images"',
      '    shutil.rmtree(folder, ignore_errors=True)',
      '    with zipfile.ZipFile(path) as z:',
      '        z.extractall(folder)',
      '',
      '# The class of an image is the folder it is in.',
      'items = []  # (path, class, "train" / "test" / None)',
      'for root, dirs, names in os.walk(folder):',
      '    dirs[:] = sorted(d for d in dirs if d != "__MACOSX" and not d.startswith("."))',
      '    for name in sorted(names):',
      '        if name.startswith(".") or not name.lower().endswith(IMAGE_EXTENSIONS):',
      '            continue',
      '        parts = os.path.relpath(root, folder).split(os.sep)',
      '        parts = [p for p in parts if p != "."]',
      '        if not parts:',
      '            raise ValueError("Put each class in its own folder, for example pets/cat/... and pets/dog/...")',
      '        split = next((("train" if p.lower().startswith("train") else "test") for p in parts[:-1] if p.lower() in SPLIT_FOLDERS), None)',
      '        items.append((os.path.join(root, name), parts[-1], split))',
      'CLASSES = sorted({cls for _, cls, _ in items}, key=natural_key)',
      'if len(CLASSES) < 2:',
      '    raise ValueError(f"Found {len(CLASSES)} class folder(s). Use a folder with at least two class folders inside.")',
      '',
      'images, labels, given = [], [], []',
      'for path_, cls, split in items:',
      '    try:',
      '        images.append(load_image(path_))',
      '    except Exception as err:',
      '        print("Skipped", path_, "-", err)',
      '        continue',
      '    labels.append(CLASSES.index(cls))',
      '    given.append(split)',
      'X = torch.from_numpy(np.stack(images)).float() / 255',
      'X = X.unsqueeze(1) if GRAYSCALE else X.permute(0, 3, 1, 2)  # (N, C, H, W)',
      'y = torch.tensor(labels)',
      'print(f"{len(X)} images in {len(CLASSES)} classes: {CLASSES}")',
      '',
      'train_rows, test_rows = split_rows(len(X), given)',
      'X_train, y_train, X_test, y_test = X[train_rows], y[train_rows], X[test_rows], y[test_rows]',
      'if NORMALIZE:',
      '    sample = X_train[:5000].double()',
      '    MEAN = sample.mean(dim=(0, 2, 3))',
      '    STD = sample.var(dim=(0, 2, 3), unbiased=False).clamp_min(1e-6).sqrt()',
      '    X_train = ((X_train - MEAN[None, :, None, None]) / STD[None, :, None, None]).float()',
      '    X_test = ((X_test - MEAN[None, :, None, None]) / STD[None, :, None, None]).float()',
      '    MEAN, STD = MEAN.tolist(), STD.tolist()',
      'else:',
      '    MEAN, STD = [0.0] * X.shape[1], [1.0] * X.shape[1]',
      'train_set = TensorDataset(X_train, y_train)',
      'test_set = TensorDataset(X_test, y_test)',
      'IS_IMAGES = True',
      'LOADER_WORKERS = 0',
    );
    return L;
  }

  // CSV: one row per sample.
  const featNote = d.dropped && d.dropped.length ? `  # left out, not numbers: ${comment(d.dropped.join(', '))}` : '';
  L.push(
    'import warnings',
    '',
    'import pandas as pd',
    '',
    `DATA_FILE = ${py(d.file)}`,
    `LABEL_COLUMN = ${d.labelCol}  # ${comment(d.label)} (columns count from 0)`,
    `FEATURE_COLUMNS = [${d.featureCols.join(', ')}]${featNote}`,
    `HAS_HEADER = ${d.hasHeader ? 'True' : 'False'}  # the first row holds column names`,
    `SEPARATOR = ${py(d.delim)}`,
    `TEST_PERCENT = ${d.testPct}`,
    '',
    'path = get_file(DATA_FILE)',
    'df = pd.read_csv(path, sep=SEPARATOR, header=0 if HAS_HEADER else None, dtype=str,',
    '                 keep_default_na=False, skip_blank_lines=True)',
    'df = df[df.apply(lambda row: any(str(v).strip() for v in row), axis=1)]  # drop empty rows',
    'labels = df.iloc[:, LABEL_COLUMN].astype(str).str.strip()',
    'CLASSES = sorted(labels.unique(), key=natural_key)',
    'class_number = {name: i for i, name in enumerate(CLASSES)}',
    'y = torch.tensor([class_number[v] for v in labels])',
    'features = df.iloc[:, FEATURE_COLUMNS].apply(lambda col: pd.to_numeric(col.str.strip(), errors="coerce"))',
    'features = features.to_numpy(dtype=np.float64)',
    'print(f"{len(df)} rows, {features.shape[1]} features, {len(CLASSES)} classes: {CLASSES[:20]}")',
    '',
    '# Standardize each feature with the training rows: mean 0, std 1. Blanks become 0 (the mean).',
    'train_rows, test_rows = split_rows(len(df))',
    'with warnings.catch_warnings():',
    '    warnings.simplefilter("ignore", category=RuntimeWarning)  # a column with only blanks',
    '    mean = np.nanmean(features[train_rows], axis=0)',
    '    std = np.nanstd(features[train_rows], axis=0)',
    'mean = np.nan_to_num(mean, nan=0.0)',
    'std = np.where(np.isnan(std) | (std == 0), 1.0, std)',
    'X = np.nan_to_num((features - mean) / std, nan=0.0)',
    'X = torch.tensor(X, dtype=torch.float32)',
    'train_set = TensorDataset(X[train_rows], y[train_rows])',
    'test_set = TensorDataset(X[test_rows], y[test_rows])',
    'IS_IMAGES = False',
    'LOADER_WORKERS = 0',
  );
  return L;
}

export function toTrainingScript(cfg) {
  const t = cfg.train;
  const d = cfg.data;
  const limit = t.limit || 0;
  // As in the builder: with a sample limit, testing uses about as many test samples.
  const testLimit = limit ? Math.min(cfg.testSize, Math.max(1000, limit)) : 0;
  const dataName = d.kind === 'builtin' ? d.name : d.kind === 'images' ? `your images (${d.name})` : `your table (${d.file})`;
  const L = [
    '# Train a model from the USAAIO Prep model builder: data, model, training and testing.',
    '# https://hlenlaw.github.io/builder.html',
    '#',
    '# Paste all of this into one Google Colab cell and run it. Training is faster on a GPU:',
    '# Runtime > Change runtime type > T4 GPU. It also runs anywhere with Python, PyTorch,',
    `# torchvision${d.kind === 'csv' ? ', pandas' : ''} and matplotlib installed.`,
  ];
  if (d.kind !== 'builtin') {
    L.push('#', `# When it runs, it asks you to upload ${d.kind === 'images' ? py(d.name + '.zip') + ' (a .zip of your image folder)' : py(d.file)}.`);
  }
  L.push(
    '#',
    `# Data:  ${comment(dataName)}`,
    `# Model: (${cfg.inShape.join(', ')}) -> (${cfg.outShape.join(', ')}${cfg.outShape.length === 1 ? ',' : ''}), ${cfg.params.toLocaleString('en-US')} parameters`,
    `# Train: ${OPTIMIZER_NAME[t.optimizer]}, learning rate ${t.lr}, batch ${t.batchSize}, ${t.epochs} epoch${t.epochs === 1 ? '' : 's'}, ${LOSS_NAME[t.loss] || LOSS_NAME.ce}`,
  );
  if (cfg.warnings && cfg.warnings.length) {
    L.push('#', '# The builder found problems with this model, so this script may stop with an error:');
    for (const w of cfg.warnings) L.push('#   - ' + comment(w));
  }
  L.push(
    '',
    '# ---------------------------------------------------------------- 1. Setup',
    'import copy',
    'import os',
    'import random',
    'import re',
    'import time',
    '',
    'import matplotlib.pyplot as plt',
    'import numpy as np',
    'import torch',
    'import torch.nn as nn',
    'import torch.nn.functional as F',
    'from torch.utils.data import DataLoader, RandomSampler, Subset, TensorDataset',
    '',
    'SEED = 0  # change it for a different random start',
    'random.seed(SEED)',
    'np.random.seed(SEED)',
    'torch.manual_seed(SEED)',
    'device = torch.device("cuda" if torch.cuda.is_available() else "cpu")',
    'print("Running on", device)',
    '',
    '# ---------------------------------------------------------------- 2. Data',
    ...dataCode(d, cfg.testSize),
    'NUM_CLASSES = len(CLASSES)',
    'print(f"Training samples: {len(train_set)}, test samples: {len(test_set)}")',
    '',
    '# ---------------------------------------------------------------- 3. Model',
    cfg.modelCode,
    '',
    'model = model.to(device)',
    '',
    '# Check the shapes with one sample before training.',
    'with torch.no_grad():',
    '    model.eval()',
    '    sample_out = model(train_set[0][0][None].to(device))',
    'if tuple(sample_out.shape) != (1, NUM_CLASSES):',
    '    raise ValueError(f"The model gives {tuple(sample_out.shape[1:])}, but there are {NUM_CLASSES} classes. "',
    '                     f"Make the last layer give {NUM_CLASSES} outputs.")',
    'print(f"Model: {sum(p.numel() for p in model.parameters()):,} parameters")',
    '',
    '# ---------------------------------------------------------------- 4. Training',
    `EPOCHS = ${t.epochs}`,
    `BATCH_SIZE = ${t.batchSize}`,
    `LEARNING_RATE = ${t.lr}`,
    `SAMPLES_PER_EPOCH = ${limit ? limit : 'None'}  # None trains on every sample each epoch`,
    `TEST_SAMPLES = ${testLimit ? testLimit : 'None'}  # None tests on every test sample`,
    `EARLY_STOP_PATIENCE = ${t.earlyStop ? t.patience : 'None'}  # stop when the test loss hasn't improved for this many epochs`,
    '',
    `optimizer = ${OPTIMIZER[t.optimizer](t.lr).replace(`lr=${t.lr}`, 'lr=LEARNING_RATE')}`,
    ...lossCode(t, cfg.endsInSoftmax),
    '',
    '',
    'if SAMPLES_PER_EPOCH:',
    '    sampler = RandomSampler(train_set, num_samples=min(SAMPLES_PER_EPOCH, len(train_set)))',
    'else:',
    '    sampler = RandomSampler(train_set)',
    'pin = device.type == "cuda"',
    'train_loader = DataLoader(train_set, batch_size=BATCH_SIZE, sampler=sampler, num_workers=LOADER_WORKERS, pin_memory=pin)',
    'if TEST_SAMPLES:',
    '    test_set = Subset(test_set, range(min(TEST_SAMPLES, len(test_set))))',
    'test_loader = DataLoader(test_set, batch_size=500, num_workers=LOADER_WORKERS, pin_memory=pin)',
    '',
    '',
    'def evaluate():',
    '    """Loss, accuracy and confusion matrix on the test set."""',
    '    model.eval()',
    '    total_loss, correct, count = 0.0, 0, 0',
    '    confusion = torch.zeros(NUM_CLASSES, NUM_CLASSES, dtype=torch.long)',
    '    with torch.no_grad():',
    '        for x, y in test_loader:',
    '            x, y = x.to(device), y.to(device)',
    '            out = model(x)',
    '            total_loss += compute_loss(out, y).item() * len(y)',
    '            pred = out.argmax(dim=1)',
    '            correct += (pred == y).sum().item()',
    '            count += len(y)',
    '            confusion += torch.bincount((y * NUM_CLASSES + pred).cpu(), minlength=NUM_CLASSES ** 2).view(NUM_CLASSES, NUM_CLASSES)',
    '    return total_loss / count, correct / count, confusion',
    '',
    '',
    'history = []',
    'best = None  # with early stopping: the epoch with the lowest test loss',
    'epochs_without_improvement = 0',
    'start = time.time()',
    'for epoch in range(1, EPOCHS + 1):',
    '    model.train()',
    '    seen, loss_sum, correct = 0, 0.0, 0',
    '    report_every = max(1, len(train_loader) // 5)',
    '    diverged = False',
    '    for step, (x, y) in enumerate(train_loader, 1):',
    '        x, y = x.to(device), y.to(device)',
    '        out = model(x)',
    '        loss = compute_loss(out, y)',
    '        if not torch.isfinite(loss):',
    '            diverged = True',
    '            break',
    '        optimizer.zero_grad()',
    '        loss.backward()',
    '        optimizer.step()',
    '        seen += len(y)',
    '        loss_sum += loss.item() * len(y)',
    '        correct += (out.argmax(dim=1) == y).sum().item()',
    '        if step % report_every == 0:',
    '            print(f"  epoch {epoch}, batch {step}/{len(train_loader)}: loss {loss_sum / seen:.4f}")',
    '    if diverged:',
    '        print("The loss became infinite (NaN), so training stopped. Try a smaller learning rate.")',
    '        break',
    '    test_loss, test_acc, _ = evaluate()',
    '    history.append({"epoch": epoch, "train_loss": loss_sum / seen, "train_acc": correct / seen,',
    '                    "test_loss": test_loss, "test_acc": test_acc})',
    '    print(f"Epoch {epoch}/{EPOCHS}: train loss {loss_sum / seen:.4f}, train accuracy {correct / seen:.1%}, "',
    '          f"test loss {test_loss:.4f}, test accuracy {test_acc:.1%} ({time.time() - start:.0f}s)")',
    '    if EARLY_STOP_PATIENCE:',
    '        if best is None or test_loss < best["test_loss"] - 1e-4:',
    '            best = {"epoch": epoch, "test_loss": test_loss, "state": copy.deepcopy(model.state_dict())}',
    '            epochs_without_improvement = 0',
    '        else:',
    '            epochs_without_improvement += 1',
    '            if epochs_without_improvement >= EARLY_STOP_PATIENCE:',
    '                print(f"Stopping early: the test loss hasn\'t improved for {EARLY_STOP_PATIENCE} epochs.")',
    '                break',
    'if best is not None:',
    '    model.load_state_dict(best["state"])',
    '    print(f"Kept the weights from epoch {best[\'epoch\']}, which had the lowest test loss.")',
    '',
    '# ---------------------------------------------------------------- 5. Results',
    'test_loss, test_acc, confusion = evaluate()',
    'print(f"\\nTest accuracy: {test_acc:.2%} on {len(test_set)} samples (test loss {test_loss:.4f})")',
    'print("Accuracy for each class:")',
    'for i, name in enumerate(CLASSES):',
    '    total = confusion[i].sum().item()',
    '    if total:',
    '        print(f"  {name:>12}: {confusion[i, i].item() / total:.1%} of {total}")',
    '',
    'if history:',
    '    epochs = [h["epoch"] for h in history]',
    '    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10, 3.5))',
    '    ax1.plot(epochs, [h["train_loss"] for h in history], "o-", label="train")',
    '    ax1.plot(epochs, [h["test_loss"] for h in history], "o-", label="test")',
    '    ax1.set_xlabel("epoch")',
    '    ax1.set_title("Loss")',
    '    ax1.legend()',
    '    ax2.plot(epochs, [h["train_acc"] for h in history], "o-", label="train")',
    '    ax2.plot(epochs, [h["test_acc"] for h in history], "o-", label="test")',
    '    ax2.set_xlabel("epoch")',
    '    ax2.set_title("Accuracy")',
    '    ax2.legend()',
    '    plt.tight_layout()',
    '    plt.show()',
    '',
    'if NUM_CLASSES <= 20:',
    '    fig, ax = plt.subplots(figsize=(5, 5))',
    '    rates = confusion.float() / confusion.sum(dim=1, keepdim=True).clamp_min(1)',
    '    ax.imshow(rates, cmap="Blues", vmin=0, vmax=1)',
    '    ax.set_xticks(range(NUM_CLASSES), [str(c)[:10] for c in CLASSES], rotation=90)',
    '    ax.set_yticks(range(NUM_CLASSES), [str(c)[:10] for c in CLASSES])',
    '    ax.set_xlabel("predicted")',
    '    ax.set_ylabel("true")',
    '    ax.set_title("Confusion matrix (test)")',
    '    plt.tight_layout()',
    '    plt.show()',
    '',
    'if IS_IMAGES:',
    '    # Some test images with the model\'s guess: green when right, red when wrong.',
    '    model.eval()',
    '    picks = random.sample(range(len(test_set)), min(12, len(test_set)))',
    '    fig, axes = plt.subplots(2, 6, figsize=(12, 4.5))',
    '    for ax in axes.flat:',
    '        ax.axis("off")',
    '    for ax, i in zip(axes.flat, picks):',
    '        x, label = test_set[i]',
    '        with torch.no_grad():',
    '            guess = model(x[None].to(device)).argmax(dim=1).item()',
    '        img = x * torch.tensor(STD)[:, None, None] + torch.tensor(MEAN)[:, None, None]  # undo the normalizing',
    '        img = img.clamp(0, 1).permute(1, 2, 0).squeeze(-1).numpy()',
    '        ax.imshow(img, cmap="gray" if img.ndim == 2 else None)',
    '        ax.set_title(str(CLASSES[guess]), color="green" if guess == int(label) else "red")',
    '    plt.tight_layout()',
    '    plt.show()',
    '',
    'torch.save(model.state_dict(), "model.pt")',
    'print("Saved the trained weights to model.pt")',
    '',
  );
  return L.join('\n');
}
