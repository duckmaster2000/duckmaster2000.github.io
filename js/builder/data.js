/*
  Datasets for the model builder.

  Built-in datasets live in /datasets in this repository:
    mnist/, fashion-mnist/   the original IDX files, gzipped
    cifar10/                 train_1..5.png and test.png: 10,000 images each,
                             one image per row (32×32×3 pixels, row by row);
                             train_labels.bin, test_labels.bin: one byte per image

  Every dataset becomes the same object:
    { id, name, kind: 'image' | 'table', shape, classes, train, test, mean, std }
  train / test = { x, y, n }. Image pixels are kept as bytes (0–255), stored
  [H, W, C] per image; table rows are numbers already standardized.
*/

import { GENERATED } from './synthetic.js';

export const BUILT_IN = [
  {
    id: 'mnist', name: 'MNIST', shape: [1, 28, 28], note: 'Handwritten digits 0–9. 60,000 training and 10,000 test images.',
    classes: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    load: (p) => loadIdx('datasets/mnist/', p),
  },
  {
    id: 'fashion', name: 'Fashion-MNIST', shape: [1, 28, 28], note: 'Clothing in 10 classes, same format as MNIST and harder.',
    classes: ['T-shirt', 'Trouser', 'Pullover', 'Dress', 'Coat', 'Sandal', 'Shirt', 'Sneaker', 'Bag', 'Ankle boot'],
    load: (p) => loadIdx('datasets/fashion-mnist/', p),
  },
  {
    id: 'cifar10', name: 'CIFAR-10', shape: [3, 32, 32], note: 'Small colour photos in 10 classes. 50,000 training and 10,000 test images.',
    classes: ['airplane', 'automobile', 'bird', 'cat', 'deer', 'dog', 'frog', 'horse', 'ship', 'truck'],
    load: (p, opts) => loadCifar('datasets/cifar10/', p, opts),
    sizes: [10000, 20000, 30000, 40000, 50000],
  },
  // Made in the browser (synthetic.js): points to classify, and sequences of tokens.
  ...GENERATED.map((g) => Object.assign({}, g, {
    generated: true,
    load: async () => Object.assign({ kind: 'table', mean: null, std: null }, g.make()),
  })),
];

/* ---------------------------------------------------------------- download */

// The messages are shown to the visitor as they are, so a lost connection is said in words, not as the
// browser's "Failed to fetch".
async function fetchBytes(url, onBytes) {
  let res;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new Error(`Couldn't download ${url}: the website could not be reached. Check the internet connection and try again.`);
  }
  if (!res.ok) throw new Error(`Couldn't download ${url} (${res.status}).`);
  const stopped = () => new Error(`The download of ${url} stopped part way. Check the internet connection and try again.`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !onBytes) {
    try { return new Uint8Array(await res.arrayBuffer()); } catch (e) { throw stopped(); }
  }
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    let part;
    try { part = await reader.read(); } catch (e) { throw stopped(); }
    const { done, value } = part;
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(got, total);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// What arrived is not the file asked for: a Wi-Fi sign-in page answers every address with its own page, and a
// damaged copy can come from a cache on the way.
const notTheFile = (url) => new Error(`Couldn't read ${url}: what arrived isn't the dataset file (a Wi-Fi sign-in page or a damaged download can do this). Reload the page and try again.`);

async function gunzip(bytes, url) {
  // Some servers already decompress .gz files on the way; then there's nothing to do.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser can\u2019t unpack the dataset. Try a recent Chrome, Edge, Firefox or Safari.');
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (e) {
    throw notTheFile(url);
  }
}

// An IDX file of unsigned bytes with `dims` dimensions, whose data is exactly as long as its shape says.
function parseIdx(bytes, url, dims) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 + 4 * dims || v.getUint32(0) !== (0x0800 | dims)) throw notTheFile(url);
  const shape = [];
  for (let i = 0; i < dims; i++) shape.push(v.getUint32(4 + 4 * i));
  const data = bytes.subarray(4 + 4 * dims);
  if (data.length !== shape.reduce((a, b) => a * b, 1)) throw notTheFile(url);
  return { shape, data };
}

// Several downloads reporting into one progress bar.
function progressSplitter(report, parts) {
  const got = new Array(parts).fill(0);
  const tot = new Array(parts).fill(0);
  return (i) => (g, t) => {
    got[i] = g; tot[i] = t;
    const T = tot.reduce((a, b) => a + b, 0);
    if (report && T) report(got.reduce((a, b) => a + b, 0) / T);
  };
}

async function loadIdx(base, report) {
  const files = ['train-images-idx3-ubyte.gz', 'train-labels-idx1-ubyte.gz', 't10k-images-idx3-ubyte.gz', 't10k-labels-idx1-ubyte.gz'];
  const part = progressSplitter(report, files.length);
  const raw = await Promise.all(files.map((f, i) => fetchBytes(base + f, part(i))));
  const [xi, yi, xt, yt] = await Promise.all(raw.map((b, i) => gunzip(b, base + files[i])));
  const trainX = parseIdx(xi, base + files[0], 3);
  const trainY = parseIdx(yi, base + files[1], 1);
  const testX = parseIdx(xt, base + files[2], 3);
  const testY = parseIdx(yt, base + files[3], 1);
  // one label per image
  if (trainY.shape[0] !== trainX.shape[0]) throw notTheFile(base + files[1]);
  if (testY.shape[0] !== testX.shape[0]) throw notTheFile(base + files[3]);
  return {
    kind: 'image',
    train: { x: trainX.data, y: trainY.data, n: trainX.shape[0] },
    test: { x: testX.data, y: testY.data, n: testX.shape[0] },
  };
}

async function decodeRows(blob) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const rgba = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  const out = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4) {
    out[j++] = rgba[i]; out[j++] = rgba[i + 1]; out[j++] = rgba[i + 2];
  }
  bmp.close && bmp.close();
  return out;
}

const cifarCache = {};
async function loadCifar(base, report, opts) {
  const n = Math.min(50000, Math.max(10000, (opts && opts.size) || 10000));
  const chunks = Math.ceil(n / 10000);
  const names = [];
  for (let i = 1; i <= chunks; i++) names.push('train_' + i + '.png');
  names.push('test.png');
  const part = progressSplitter(report, names.length + 2);
  const images = await Promise.all(names.map(async (f, i) => {
    if (cifarCache[f]) { part(i)(1, 1); return cifarCache[f]; }
    const bytes = await fetchBytes(base + f, part(i));
    let rows;
    try { rows = await decodeRows(new Blob([bytes], { type: 'image/png' })); } catch (e) { throw notTheFile(base + f); }
    if (rows.length !== 10000 * 3072) throw notTheFile(base + f);   // 10,000 images of 32×32×3
    return (cifarCache[f] = rows);
  }));
  const [trainY, testY] = await Promise.all([
    fetchBytes(base + 'train_labels.bin', part(names.length)),
    fetchBytes(base + 'test_labels.bin', part(names.length + 1)),
  ]);
  if (trainY.length !== 50000) throw notTheFile(base + 'train_labels.bin');   // one byte per image
  if (testY.length !== 10000) throw notTheFile(base + 'test_labels.bin');
  const D = 3072;
  const trainX = new Uint8Array(n * D);
  for (let i = 0; i < chunks; i++) trainX.set(images[i].subarray(0, Math.min(10000, n - i * 10000) * D), i * 10000 * D);
  return {
    kind: 'image',
    train: { x: trainX, y: trainY.subarray(0, n), n },
    test: { x: images[chunks], y: testY, n: 10000 },
  };
}

/* ------------------------------------------------------------ statistics */

// Per-channel mean and std of the pixels, on 0–1, from up to 5,000 images.
export function channelStats(ds) {
  const C = ds.shape[0];
  const D = ds.shape[0] * ds.shape[1] * ds.shape[2];
  const n = Math.min(ds.train.n, 5000);
  const sum = new Float64Array(C);
  const sq = new Float64Array(C);
  const x = ds.train.x;
  for (let i = 0; i < n * D; i++) {
    const v = x[i] / 255;
    const c = i % C;
    sum[c] += v; sq[c] += v * v;
  }
  const per = n * D / C;
  const mean = Array.from(sum, (s) => s / per);
  const std = mean.map((m, c) => Math.sqrt(Math.max(sq[c] / per - m * m, 1e-6)));
  return { mean, std };
}

export async function loadBuiltIn(info, report, opts) {
  const data = await info.load(report, opts);
  const ds = Object.assign({ id: info.id, name: info.name, shape: info.shape, classes: info.classes, builtIn: true }, data);
  if (info.generated) Object.assign(ds, { generated: true, tokens: info.tokens || 0, points: !!info.points, symbols: info.symbols || null });
  if (ds.kind === 'image') Object.assign(ds, channelStats(ds));
  return ds;
}

/* ---------------------------------------------------------------- uploads */

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;

// files: [{ file, path }] where path is like "pets/cat/1.jpg".
export async function imagesFromFiles(files, opts, report) {
  const size = opts.size;
  const C = opts.color === 'rgb' ? 3 : 1;
  const list = files.filter((f) => IMAGE_EXT.test(f.path));
  if (!list.length) throw new Error('No images found. Choose a folder with one subfolder of images per class.');

  // The class is the folder an image is in. A train/ and test/ (or val/) level is used as the split.
  const items = list.map(({ file, path }) => {
    const parts = path.split('/').filter(Boolean);
    const dirs = parts.slice(0, -1);
    const cls = dirs.at(-1);
    const splitDir = dirs.slice(0, -1).map((d) => d.toLowerCase()).find((d) => /^(train|training|test|testing|val|valid|validation)$/.test(d));
    return { file, cls, split: splitDir ? (/^train/.test(splitDir) ? 'train' : 'test') : null };
  });
  if (items.some((it) => !it.cls)) throw new Error('Put each class in its own folder, for example pets/cat/… and pets/dog/….');
  const classes = [...new Set(items.map((it) => it.cls))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (classes.length < 2) throw new Error(`Found one class (“${classes[0]}”). Use a folder with at least two class folders inside.`);
  if (items.length > 30000) throw new Error(`That's ${items.length.toLocaleString()} images. Use 30,000 or fewer so they fit in the browser.`);

  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const D = size * size * C;
  const X = new Uint8Array(items.length * D);
  const Y = new Uint8Array(items.length);
  let skipped = 0;
  let k = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let bmp;
    try { bmp = await createImageBitmap(it.file); } catch (e) { skipped++; it.bad = true; continue; }
    // Crop the middle square, then scale.
    const s = Math.min(bmp.width, bmp.height);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
    bmp.close && bmp.close();
    const px = ctx.getImageData(0, 0, size, size).data;
    const o = k * D;
    for (let p = 0, j = 0; p < px.length; p += 4) {
      if (C === 3) { X[o + j++] = px[p]; X[o + j++] = px[p + 1]; X[o + j++] = px[p + 2]; }
      else X[o + j++] = Math.round(0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]);
    }
    Y[k] = classes.indexOf(it.cls);
    it.row = k++;
    if (report && i % 50 === 0) { report(i / items.length); await new Promise((r) => setTimeout(r)); }
  }
  const good = items.filter((it) => !it.bad);
  const split = splitRows(good, opts.testPct, (it) => it.split);
  const pickRows = (rows) => {
    const x = new Uint8Array(rows.length * D);
    const y = new Uint8Array(rows.length);
    rows.forEach((it, i) => { x.set(X.subarray(it.row * D, it.row * D + D), i * D); y[i] = Y[it.row]; });
    return { x, y, n: rows.length };
  };
  const ds = {
    id: 'upload-' + Date.now(), name: opts.name || 'My images', kind: 'image', shape: [C, size, size], classes,
    train: pickRows(split.train), test: pickRows(split.test), skipped,
    // How the images were read, so the Python script can do the same.
    source: { kind: 'images', name: opts.name || 'my_images', size, gray: C === 1, testPct: opts.testPct, givenSplit: split.given },
  };
  Object.assign(ds, channelStats(ds));
  return ds;
}

// Shuffled train/test split. Keeps a split the files already have.
function splitRows(rows, testPct, given) {
  if (rows.some((r) => given(r) === 'test') && rows.some((r) => given(r) === 'train')) {
    return { train: rows.filter((r) => given(r) !== 'test'), test: rows.filter((r) => given(r) === 'test'), given: true };
  }
  const shuffled = rows.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const nTest = Math.max(1, Math.round(shuffled.length * testPct / 100));
  return { test: shuffled.slice(0, nTest), train: shuffled.slice(nTest) };
}

/* ------------------------------------------------------------------- CSV */

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const delim = (text.split('\n', 1)[0].match(/;/g) || []).length > (text.split('\n', 1)[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  if (rows.length < 2) throw new Error('The CSV needs at least two rows.');
  const isNum = (s) => s.trim() !== '' && Number.isFinite(Number(s));
  const hasHeader = rows[0].some((c) => !isNum(c)) && rows[1].filter(isNum).length > rows[0].filter(isNum).length;
  const width = Math.max(...rows.map((r) => r.length));
  const header = hasHeader ? rows[0].map((h, i) => h.trim() || `column ${i + 1}`) : Array.from({ length: width }, (_, i) => `column ${i + 1}`);
  while (header.length < width) header.push(`column ${header.length + 1}`);
  const body = hasHeader ? rows.slice(1) : rows;
  const guess = header.findIndex((h) => /^(label|labels|class|target|y|species|digit)$/i.test(h.trim()));
  return { header, rows: body, labelGuess: guess >= 0 ? guess : header.length - 1, hasHeader, delim };
}

export function tableFromCsv(csv, labelCol, opts) {
  const { header, rows } = csv;
  if (rows.length > 200000) throw new Error('That CSV has more than 200,000 rows. Use a smaller file.');
  const featCols = header.map((_, i) => i).filter((i) => i !== labelCol);
  const numeric = featCols.filter((i) => rows.every((r) => r[i] === undefined || r[i].trim() === '' || Number.isFinite(Number(r[i]))));
  const dropped = featCols.filter((i) => !numeric.includes(i)).map((i) => header[i]);
  if (!numeric.length) throw new Error('None of the other columns hold numbers, so there are no features to learn from.');
  const labels = rows.map((r) => String(r[labelCol] ?? '').trim());
  const classes = [...new Set(labels)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (classes.length < 2) throw new Error(`The label column “${header[labelCol]}” has one value. Pick the column with the classes.`);
  if (classes.length > 1000) throw new Error(`The label column “${header[labelCol]}” has ${classes.length} different values. Pick a column with classes.`);
  const F = numeric.length;
  // Fill blanks with the column mean, then standardize with the training rows.
  const all = rows.map((r, i) => ({ i, given: null }));
  const split = splitRows(all, opts.testPct, () => null);
  const mean = new Float64Array(F);
  const std = new Float64Array(F);
  const val = (r, j) => { const s = rows[r][numeric[j]]; return s === undefined || s.trim() === '' ? NaN : Number(s); };
  for (let j = 0; j < F; j++) {
    let s = 0, q = 0, c = 0;
    for (const { i } of split.train) { const v = val(i, j); if (!Number.isNaN(v)) { s += v; q += v * v; c++; } }
    mean[j] = c ? s / c : 0;
    std[j] = c ? Math.sqrt(Math.max(q / c - mean[j] ** 2, 0)) || 1 : 1;
  }
  const build = (part) => {
    const x = new Float32Array(part.length * F);
    const y = new Uint16Array(part.length);
    part.forEach(({ i }, k) => {
      for (let j = 0; j < F; j++) {
        const v = val(i, j);
        x[k * F + j] = Number.isNaN(v) ? 0 : (v - mean[j]) / std[j];
      }
      y[k] = classes.indexOf(labels[i]);
    });
    return { x, y, n: part.length };
  };
  return {
    id: 'upload-' + Date.now(), name: opts.name || 'My table', kind: 'table', shape: [F], classes,
    features: numeric.map((i) => header[i]), label: header[labelCol], dropped,
    train: build(split.train), test: build(split.test), mean: null, std: null,
    // How the file was read, so the Python script can do the same.
    source: {
      kind: 'csv', file: opts.fileName || (opts.name || 'my_table') + '.csv', labelCol, label: header[labelCol],
      featureCols: numeric, features: numeric.map((i) => header[i]), dropped,
      hasHeader: !!csv.hasHeader, delim: csv.delim || ',', testPct: opts.testPct,
    },
  };
}

/* ----------------------------------------------------------------- batches */

// Float32Array of normalized inputs for the given rows, laid out for TF.js.
export function batchX(ds, split, idx, normalize) {
  const part = ds[split];
  const D = ds.shape.reduce((a, b) => a * b, 1);
  const out = new Float32Array(idx.length * D);
  if (ds.kind === 'table') {
    for (let k = 0; k < idx.length; k++) out.set(part.x.subarray(idx[k] * D, idx[k] * D + D), k * D);
    return out;
  }
  const C = ds.shape[0];
  const sub = normalize ? ds.mean : new Array(C).fill(0);
  const div = normalize ? ds.std.map((s) => s * 255) : new Array(C).fill(255);
  const scale = sub.map((m, c) => 1 / div[c]);
  const offset = sub.map((m, c) => (normalize ? m / ds.std[c] : 0));
  for (let k = 0; k < idx.length; k++) {
    const src = idx[k] * D;
    const dst = k * D;
    for (let j = 0; j < D; j++) {
      const c = j % C;
      out[dst + j] = part.x[src + j] * scale[c] - offset[c];
    }
  }
  return out;
}

// Draws one image of the dataset onto a canvas context, at (x, y), scaled.
export function drawSample(ctx, ds, split, i, x, y, scale) {
  const [C, H, W] = ds.shape;
  const img = ctx.createImageData(W, H);
  const src = ds[split].x;
  const o = i * C * H * W;
  for (let p = 0; p < H * W; p++) {
    const r = src[o + p * C];
    img.data[p * 4] = r;
    img.data[p * 4 + 1] = C === 3 ? src[o + p * C + 1] : r;
    img.data[p * 4 + 2] = C === 3 ? src[o + p * C + 2] : r;
    img.data[p * 4 + 3] = 255;
  }
  if (scale === 1) { ctx.putImageData(img, x, y); return; }
  const tmp = drawSample.tmp || (drawSample.tmp = document.createElement('canvas'));
  tmp.width = W; tmp.height = H;
  tmp.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, x, y, W * scale, H * scale);
}
