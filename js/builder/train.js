/*
  Trains the model in the browser with TensorFlow.js.

  The model's last block gives one raw score (logit) per class, and the loss
  turns those into a number to minimize, as PyTorch's loss modules do.
*/
import { toTfModel } from './codegen.js';
import { batchX } from './data.js';
import { BLOCK, fmtShape } from './blocks.js';

export const OPTIMIZERS = {
  adam: { label: 'Adam', make: (lr) => tf.train.adam(lr), lr: 0.001 },
  sgd: { label: 'SGD', make: (lr) => tf.train.sgd(lr), lr: 0.05 },
  momentum: { label: 'SGD + momentum 0.9', make: (lr) => tf.train.momentum(lr, 0.9), lr: 0.01 },
  rmsprop: { label: 'RMSprop', make: (lr) => tf.train.rmsprop(lr), lr: 0.001 },
};

/*
  Classification losses. fn(y, out, opt) -> mean loss over the batch, where y is
  one-hot [N, K] and out is the model's output [N, K].
  probs: the model already ends in Softmax, so out holds probabilities.
*/
export const LOSSES = {
  ce: {
    label: 'Cross-entropy', param: { key: 'smoothing', label: 'Label smoothing', min: 0, max: 0.5, step: 0.05, def: 0 },
    help: 'The standard choice for classification: −log of the probability given to the right class.',
    fn: (y, out, o) => (o.probs
      ? tf.metrics.categoricalCrossentropy(smooth(y, o.smoothing), out).mean()
      : tf.losses.softmaxCrossEntropy(y, out, undefined, o.smoothing || 0)),
    torch: (o) => `nn.CrossEntropyLoss(${o.smoothing ? `label_smoothing=${o.smoothing}` : ''})`,
  },
  focal: {
    label: 'Focal loss', param: { key: 'gamma', label: 'Focusing γ', min: 0, max: 5, step: 0.5, def: 2 },
    help: 'Cross-entropy that counts easy, confident examples less: −(1 − p)ᵞ log p. With γ = 0 it is cross-entropy.',
    fn: (y, out, o) => {
      const logp = o.probs ? tf.log(tf.add(out, 1e-7)) : tf.logSoftmax(out);
      const logpt = tf.sum(tf.mul(logp, y), 1);
      return tf.neg(tf.mul(tf.pow(tf.sub(1, tf.exp(logpt)), o.gamma), logpt)).mean();
    },
    torch: (o) => `FocalLoss(gamma=${o.gamma})`,
  },
  bce: {
    label: 'Binary cross-entropy (one per class)',
    help: 'Treats each class as its own yes/no question, with a sigmoid on every score. Used when one sample can have several labels.',
    fn: (y, out, o) => (o.probs ? tf.losses.logLoss(y, out) : tf.losses.sigmoidCrossEntropy(y, out)),
    torch: () => 'nn.BCEWithLogitsLoss()',
    oneHot: true,
  },
  hinge: {
    label: 'Multi-class hinge (SVM)', param: { key: 'margin', label: 'Margin', min: 0.1, max: 5, step: 0.1, def: 1 },
    help: 'Wants the right class to score at least the margin above every other class; no penalty once it does.',
    fn: (y, out, o) => {
      const right = tf.sum(tf.mul(out, y), 1, true);
      const viol = tf.mul(tf.relu(tf.add(tf.sub(out, right), o.margin)), tf.sub(1, y));
      return tf.div(tf.sum(viol, 1), out.shape[1]).mean();
    },
    torch: (o) => `nn.MultiMarginLoss(${o.margin !== 1 ? `margin=${o.margin}` : ''})`,
  },
  mse: {
    label: 'Mean squared error (on one-hot)',
    help: 'Squared distance between the scores and the one-hot target. Works, but usually learns slower than cross-entropy.',
    fn: (y, out) => tf.losses.meanSquaredError(y, out),
    torch: () => 'nn.MSELoss()',
    oneHot: true,
  },
  l1: {
    label: 'Mean absolute error (on one-hot)',
    help: 'Absolute distance between the scores and the one-hot target.',
    fn: (y, out) => tf.losses.absoluteDifference(y, out),
    torch: () => 'nn.L1Loss()',
    oneHot: true,
  },
};

function smooth(y, eps) {
  return eps ? tf.add(tf.mul(y, 1 - eps), eps / y.shape[1]) : y;
}

// The loss settings from the Train tab, with defaults filled in.
export function lossOptions(t) {
  const L = LOSSES[t.loss] || LOSSES.ce;
  const o = {};
  if (L.param) o[L.param.key] = Number.isFinite(t[L.param.key]) ? t[L.param.key] : L.param.def;
  return o;
}

let backendReady = null;
export function ensureBackend() {
  if (!backendReady) {
    backendReady = (async () => {
      try { await tf.setBackend('webgl'); } catch (e) { /* falls through */ }
      await tf.ready();
      return tf.getBackend();
    })();
  }
  return backendReady;
}

// Checks before training. Returns a list of { level: 'error' | 'warn', text }.
export function checkModel(graph, an, ds, lossKey) {
  const out = [];
  if (!an.outputId) { out.push({ level: 'error', text: an.problems[0] || 'Finish the model first.' }); return out; }
  if (an.order.some((id) => an.status[id] !== 'ok')) out.push({ level: 'error', text: 'Fix the blocks marked in red first.' });
  if (!ds) { out.push({ level: 'error', text: 'Choose a dataset in the Data tab.' }); return out; }
  const inShape = an.shapes[an.inputId];
  if (inShape.join() !== ds.shape.join()) {
    out.push({ level: 'error', text: `The Input is ${fmtShape(inShape)} but ${ds.name} samples are ${fmtShape(ds.shape)}. Tick “Match the dataset” on the Input block.` });
  }
  const o = an.shapes[an.outputId];
  const K = ds.classes.length;
  if (o && (o.length !== 1 || o[0] !== K)) {
    out.push({ level: 'error', text: `The output is ${fmtShape(o)} but ${ds.name} has ${K} classes, so the last block should give (${K},). Set the last Linear to ${K} out features.` });
  }
  // Token numbers need an Embedding that has room for every token.
  if (ds.tokens) {
    const first = graph.nodes.find((n) => an.order[1] === n.id);
    const emb = graph.nodes.filter((n) => n.type === 'Embedding' && an.status[n.id] === 'ok');
    if (!first || first.type !== 'Embedding') out.push({ level: 'warn', text: `${ds.name} gives token numbers (0 to ${ds.tokens - 1}), and the first block treats them as amounts. Start with an Embedding block, which gives each token its own learned vector.` });
    for (const n of emb) if (n.params.num_embeddings < ds.tokens) out.push({ level: 'error', text: `The Embedding has room for ${n.params.num_embeddings} tokens, but ${ds.name} uses ${ds.tokens}. Set Number of tokens to at least ${ds.tokens}.` });
  }
  const last = graph.nodes.find((n) => n.id === an.outputId);
  const loss = lossKey || 'ce';
  if (last && last.type === 'Softmax' && (loss === 'ce' || loss === 'focal')) {
    out.push({ level: 'warn', text: 'The model ends in Softmax. PyTorch’s CrossEntropyLoss applies softmax itself, so in PyTorch you’d remove it. Here it trains on the probabilities as they are.' });
  } else if (last && last.type === 'Softmax') {
    out.push({ level: 'warn', text: `The model ends in Softmax, so ${LOSSES[loss].label.toLowerCase()} sees probabilities instead of raw scores. That works, but you’d usually remove the Softmax.` });
  } else if (last && last.type === 'Sigmoid' && loss === 'bce') {
    out.push({ level: 'warn', text: 'The model ends in Sigmoid, but BCEWithLogitsLoss applies the sigmoid itself. Remove the Sigmoid block.' });
  } else if (last && ['ReLU', 'Sigmoid', 'Tanh', 'Softplus', 'GELU', 'SiLU', 'ELU', 'LeakyReLU'].includes(last.type)) {
    out.push({ level: 'warn', text: `The model ends in ${BLOCK[last.type].label}. The last layer usually gives raw scores (logits), so the final Linear normally has no activation after it.` });
  }
  return out;
}

function shuffled(n, limit) {
  const a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[i] = i;
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return limit && limit < n ? a.subarray(0, limit) : a;
}

// The learning rate at step s of T: constant, cosine down to 0, a short warm-up then cosine, or ×0.1 at 50% and 75%.
export const SCHEDULES = {
  constant: { label: 'Constant', at: () => 1 },
  cosine: { label: 'Cosine decay to 0', at: (s, T) => 0.5 * (1 + Math.cos(Math.PI * Math.min(1, s / T))) },
  warmup: { label: 'Warm-up (5%), then cosine', at: (s, T) => { const w = Math.max(1, Math.round(T * 0.05)); return s < w ? (s + 1) / w : 0.5 * (1 + Math.cos(Math.PI * Math.min(1, (s - w) / Math.max(1, T - w)))); } },
  step: { label: '×0.1 at 50% and 75%', at: (s, T) => (s >= 0.75 * T ? 0.01 : s >= 0.5 * T ? 0.1 : 1) },
};
function setRate(opt, lr) {
  if (typeof opt.setLearningRate === 'function') opt.setLearningRate(lr);   // SGD and momentum keep it as a scalar
  else opt.learningRate = lr;
}

// Weights that weight decay shrinks: the matrices, not biases, norms' scales and shifts, or learned positions.
const DECAYED = /(kernel|embeddings|recurrent_kernel|\/w[qkvo])/;

// Random left-right flips and shifts of a batch of images (laid out [N, H, W, C]), in place. Shifted-in pixels are 0.
function augment(x, n, H, W, C, flip, shift) {
  const img = new Float32Array(H * W * C);
  const D = H * W * C;
  for (let k = 0; k < n; k++) {
    const f = flip && Math.random() < 0.5;
    const dx = shift ? Math.floor(Math.random() * (2 * shift + 1)) - shift : 0;
    const dy = shift ? Math.floor(Math.random() * (2 * shift + 1)) - shift : 0;
    if (!f && !dx && !dy) continue;
    img.set(x.subarray(k * D, k * D + D));
    for (let i = 0; i < H; i++) {
      for (let j = 0; j < W; j++) {
        const si = i - dy;
        let sj = j - dx;
        if (f) sj = W - 1 - sj;
        const o = k * D + (i * W + j) * C;
        if (si < 0 || si >= H || sj < 0 || sj >= W) { for (let c = 0; c < C; c++) x[o + c] = 0; continue; }
        const q = (si * W + sj) * C;
        for (let c = 0; c < C; c++) x[o + c] = img[q + c];
      }
    }
  }
}

// The TF.js layers that make each block: from its output back to the tensors coming into it.
export function blockLayers(model, graph, an) {
  const sym = model.builderSym || {};
  const out = {};
  for (const id of an.order) {
    if (!sym[id] || id === an.inputId) continue;
    const stop = new Set(graph.edges.filter((e) => e.to === id).map((e) => sym[e.from]).filter(Boolean));
    const seen = new Set();
    const walk = (t) => {
      if (!t || stop.has(t) || !t.sourceLayer || seen.has(t.sourceLayer)) return;
      const layer = t.sourceLayer;
      if (layer.getClassName() === 'InputLayer') return;
      seen.add(layer);
      const node = layer.inboundNodes[t.nodeIndex || 0];
      for (const inp of (node && node.inputTensors) || []) walk(inp);
    };
    walk(sym[id]);
    out[id] = [...seen];
  }
  return out;
}
// What a block is, for matching it with a block of an earlier run: its kind, settings and input.
const blockKey = (graph, an, id) => {
  const n = graph.nodes.find((x) => x.id === id);
  return n ? JSON.stringify([n.type, n.params, an.inShapes[id]]) : '';
};

function xShape(ds, n) {
  const s = ds.shape;
  return s.length === 3 ? [n, s[1], s[2], s[0]] : [n].concat(s);
}

export class Trainer {
  constructor() { this.running = false; this.stopRequested = false; this.model = null; }

  stop() { this.stopRequested = true; }

  dispose() {
    if (this.model) { this.model.dispose(); this.model = null; }
  }

  /*
    cfg = { graph, an, ds, optimizer, lr, batchSize, epochs, limit, testLimit, normalize, loss, lossOptions,
            patience }  patience: stop after this many epochs without a lower test loss (0 = off)
    on = { batch({epoch, step, steps, loss, acc, seen, rate}), epoch({epoch, testAcc, testLoss, confusion}),
           done(reason, best) }  reason: finished | stopped | plateau | diverged
                                 best: { epoch, testAcc, testLoss } when early stopping kept the best weights
  */
  async run(cfg, on) {
    // Set before the first await, so the page can show Stop straight away.
    this.running = true;
    this.stopRequested = false;
    await ensureBackend();
    // Transfer: keep the last run's weights, block by block, before that model goes.
    let kept = null;
    if (cfg.warm && this.model && this.lastRun) {
      kept = {};
      const layers = blockLayers(this.model, this.lastRun.graph, this.lastRun.an);
      for (const [id, ls] of Object.entries(layers)) {
        kept[blockKey(this.lastRun.graph, this.lastRun.an, id)] = ls.map((l) => l.getWeights().map((w) => w.clone()));
      }
    }
    this.dispose();
    const { ds } = cfg;
    const K = ds.classes.length;
    let model;
    try {
      model = toTfModel(cfg.graph, cfg.an, ds.shape);
    } catch (e) {
      this.running = false;
      throw new Error('Couldn\u2019t build this model: ' + e.message);
    }
    this.model = model;
    this.lastRun = { graph: cfg.graph, an: cfg.an };
    const layersOf = blockLayers(model, cfg.graph, cfg.an);
    // Frozen blocks keep their weights: their layers don't train.
    const frozen = new Set(cfg.graph.nodes.filter((n) => n.frozen).map((n) => n.id));
    for (const id of frozen) for (const l of layersOf[id] || []) l.trainable = false;
    let copied = 0;
    if (kept) {
      for (const [id, ls] of Object.entries(layersOf)) {
        const old = kept[blockKey(cfg.graph, cfg.an, id)];
        if (!old || old.length !== ls.length || !ls.some((l) => l.getWeights().length)) continue;
        const fits = ls.every((l, i) => l.getWeights().length === old[i].length && l.getWeights().every((w, j) => w.shape.join() === old[i][j].shape.join()));
        if (!fits) continue;
        ls.forEach((l, i) => l.setWeights(old[i]));
        copied++;
      }
      for (const ws of Object.values(kept)) tf.dispose(ws);
    }
    if (cfg.warm && on.warm) on.warm(copied, Object.keys(layersOf).filter((id) => layersOf[id].some((l) => l.getWeights().length)).length);
    const last = cfg.graph.nodes.find((n) => n.id === cfg.an.outputId);
    const L = LOSSES[cfg.loss] || LOSSES.ce;
    const opt = Object.assign({ probs: last.type === 'Softmax' }, cfg.lossOptions);
    this.lossFn = (y, out) => L.fn(y, out, opt);
    this.outputKind = opt.probs ? 'probs' : cfg.loss === 'bce' ? 'sigmoid' : 'logits';
    const trainModel = model;
    const optimizer = OPTIMIZERS[cfg.optimizer].make(cfg.lr);
    trainModel.compile({ optimizer, loss: this.lossFn, metrics: [tf.metrics.categoricalAccuracy] });
    this.trainModel = trainModel;
    const schedule = SCHEDULES[cfg.schedule] || SCHEDULES.constant;
    const decay = +cfg.weightDecay || 0;
    const clip = +cfg.clip || 0;
    const image = ds.kind === 'image' && ds.shape.length === 3;
    const aug = image && (cfg.augFlip || cfg.augShift > 0);
    const decayed = () => model.trainableWeights.filter((w) => DECAYED.test(w.originalName || w.name));
    // One step with the gradients clipped to a largest total size (norm), done by hand: trainOnBatch can't clip.
    const clippedStep = (xs, ys) => {
      let out = null;
      const vars = model.trainableWeights.map((w) => w.read());
      const { value, grads } = tf.variableGrads(() => {
        const o = model.apply(xs, { training: true });
        out = tf.keep(o);
        return this.lossFn(ys, o);
      }, vars);
      const norm = Math.sqrt(tf.tidy(() => tf.addN(Object.values(grads).map((g) => tf.sum(tf.square(g)))).dataSync()[0]));
      const scale = Number.isFinite(norm) && norm > clip ? clip / norm : 1;
      const scaled = tf.tidy(() => Object.fromEntries(Object.entries(grads).map(([k, g]) => [k, scale === 1 ? g.clone() : tf.mul(g, scale)])));
      optimizer.applyGradients(scaled);
      const loss = value.dataSync()[0];
      const acc = tf.tidy(() => tf.mean(tf.cast(tf.equal(tf.argMax(out, 1), tf.argMax(ys, 1)), 'float32')).dataSync()[0]);
      tf.dispose([value, out, ...Object.values(grads), ...Object.values(scaled)]);
      return [loss, acc];
    };

    const B = cfg.batchSize;
    let reason = 'finished';
    const t0 = performance.now();
    let seen = 0;
    let best = null;          // { epoch, testAcc, testLoss }
    let bestWeights = null;   // copies of the weights at the best epoch
    let sinceBest = 0;
    const keepBest = () => {
      if (bestWeights) tf.dispose(bestWeights);
      bestWeights = model.getWeights().map((w) => w.clone());
    };
    const stepsPerEpoch = Math.ceil(Math.min(ds.train.n, cfg.limit || ds.train.n) / B);
    const T = stepsPerEpoch * cfg.epochs;
    let s = 0;
    try {
      for (let epoch = 1; epoch <= cfg.epochs; epoch++) {
        const order = shuffled(ds.train.n, cfg.limit);
        const steps = Math.ceil(order.length / B);
        for (let step = 0; step < steps; step++) {
          if (this.stopRequested) { reason = 'stopped'; break; }
          const lrNow = cfg.lr * schedule.at(s++, T);
          setRate(optimizer, lrNow);
          const idx = order.subarray(step * B, Math.min(order.length, (step + 1) * B));
          const xb = batchX(ds, 'train', idx, cfg.normalize);
          if (aug) augment(xb, idx.length, ds.shape[1], ds.shape[2], ds.shape[0], !!cfg.augFlip, +cfg.augShift || 0);
          const xs = tf.tensor(xb, xShape(ds, idx.length));
          const labels = tf.tensor1d(Int32Array.from(idx, (i) => ds.train.y[i]), 'int32');
          const ys = tf.oneHot(labels, K);
          const [loss, acc] = clip ? clippedStep(xs, ys) : await trainModel.trainOnBatch(xs, ys);
          tf.dispose([xs, labels, ys]);
          // Decoupled weight decay (as in AdamW): shrink the weight matrices a little after each step.
          if (decay) tf.tidy(() => { for (const w of decayed()) w.write(tf.mul(w.read(), 1 - lrNow * decay)); });
          seen += idx.length;
          if (!Number.isFinite(loss)) { reason = 'diverged'; break; }
          on.batch({ epoch, step: step + 1, steps, loss, acc, seen, rate: seen / ((performance.now() - t0) / 1000) });
          if (step % 4 === 3) await tf.nextFrame();
        }
        if (reason !== 'finished') break;
        if (on.testing) on.testing(epoch);
        const result = await this.evaluate(ds, cfg.normalize, cfg.testLimit, true);
        if (!result) { reason = 'stopped'; break; }
        on.epoch(Object.assign({ epoch }, result));
        if (cfg.patience) {
          if (!best || result.testLoss < best.testLoss - 1e-4) {
            best = { epoch, testAcc: result.testAcc, testLoss: result.testLoss };
            sinceBest = 0;
            keepBest();
          } else if (++sinceBest >= cfg.patience) {
            reason = 'plateau';
            break;
          }
        }
      }
      // Early stopping keeps the weights from the epoch with the lowest test loss.
      if (bestWeights) {
        model.setWeights(bestWeights);
        tf.dispose(bestWeights);
        bestWeights = null;
      }
    } catch (e) {
      if (bestWeights) tf.dispose(bestWeights);
      this.running = false;
      throw e;
    }
    this.running = false;
    on.done(reason, best);
  }

  // Accuracy, loss and confusion matrix on the test set.
  // Returns null if Stop is pressed partway (when cancellable).
  async evaluate(ds, normalize, limit, cancellable) {
    const K = ds.classes.length;
    const n = Math.min(ds.test.n, limit || ds.test.n);
    const confusion = Array.from({ length: K }, () => new Array(K).fill(0));
    let correct = 0;
    let lossSum = 0;
    const B = 500;
    for (let s = 0; s < n; s += B) {
      if (cancellable && this.stopRequested) return null;
      const idx = new Uint32Array(Math.min(B, n - s)).map((_, i) => s + i);
      const [pred, lossVal] = tf.tidy(() => {
        const xs = tf.tensor(batchX(ds, 'test', idx, normalize), xShape(ds, idx.length));
        const out = this.trainModel.predict(xs);
        const labels = tf.tensor1d(Int32Array.from(idx, (i) => ds.test.y[i]), 'int32');
        // The same loss as in training, so the train and test curves compare.
        return [out.argMax(1), this.lossFn(tf.oneHot(labels, K), out)];
      });
      const pv = await pred.data();
      lossSum += (await lossVal.data())[0] * idx.length;
      tf.dispose([pred, lossVal]);
      for (let i = 0; i < idx.length; i++) {
        const t = ds.test.y[idx[i]];
        confusion[t][pv[i]]++;
        if (t === pv[i]) correct++;
      }
      await tf.nextFrame();
    }
    return { testAcc: correct / n, testLoss: lossSum / n, confusion, n };
  }

  // Class probabilities for some test images.
  async predict(ds, idx, normalize) {
    if (!this.trainModel) return null;
    const p = tf.tidy(() => {
      const out = this.trainModel.predict(tf.tensor(batchX(ds, 'test', idx, normalize), xShape(ds, idx.length)));
      if (this.outputKind === 'probs') return out;
      return this.outputKind === 'sigmoid' ? tf.sigmoid(out) : tf.softmax(out);
    });
    const v = await p.array();
    p.dispose();
    return v;
  }
}
