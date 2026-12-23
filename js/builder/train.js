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
    const last = cfg.graph.nodes.find((n) => n.id === cfg.an.outputId);
    const L = LOSSES[cfg.loss] || LOSSES.ce;
    const opt = Object.assign({ probs: last.type === 'Softmax' }, cfg.lossOptions);
    this.lossFn = (y, out) => L.fn(y, out, opt);
    this.outputKind = opt.probs ? 'probs' : cfg.loss === 'bce' ? 'sigmoid' : 'logits';
    const trainModel = model;
    trainModel.compile({ optimizer: OPTIMIZERS[cfg.optimizer].make(cfg.lr), loss: this.lossFn, metrics: [tf.metrics.categoricalAccuracy] });
    this.trainModel = trainModel;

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
    try {
      for (let epoch = 1; epoch <= cfg.epochs; epoch++) {
        const order = shuffled(ds.train.n, cfg.limit);
        const steps = Math.ceil(order.length / B);
        for (let step = 0; step < steps; step++) {
          if (this.stopRequested) { reason = 'stopped'; break; }
          const idx = order.subarray(step * B, Math.min(order.length, (step + 1) * B));
          const xs = tf.tensor(batchX(ds, 'train', idx, cfg.normalize), xShape(ds, idx.length));
          const labels = tf.tensor1d(Int32Array.from(idx, (i) => ds.train.y[i]), 'int32');
          const ys = tf.oneHot(labels, K);
          const [loss, acc] = await trainModel.trainOnBatch(xs, ys);
          tf.dispose([xs, labels, ys]);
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
