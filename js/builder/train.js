/*
  Trains the model in the browser with TensorFlow.js.

  The loss is cross-entropy on the model's output, as with PyTorch's
  nn.CrossEntropyLoss: the last block should give one score (logit) per class.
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
export function checkModel(graph, an, ds) {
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
  const last = graph.nodes.find((n) => n.id === an.outputId);
  if (last && last.type === 'Softmax') {
    out.push({ level: 'warn', text: 'The model ends in Softmax. PyTorch’s CrossEntropyLoss applies softmax itself, so in PyTorch you’d remove it. Here it trains on the probabilities as they are.' });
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
    cfg = { graph, an, ds, optimizer, lr, batchSize, epochs, limit, testLimit, normalize,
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
    const probs = last.type === 'Softmax'
      ? model.outputs[0]
      : tf.layers.activation({ activation: 'softmax' }).apply(model.outputs[0]);
    const trainModel = tf.model({ inputs: model.inputs, outputs: probs });
    trainModel.compile({ optimizer: OPTIMIZERS[cfg.optimizer].make(cfg.lr), loss: 'categoricalCrossentropy', metrics: ['accuracy'] });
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
      const [pred, lossVals] = tf.tidy(() => {
        const xs = tf.tensor(batchX(ds, 'test', idx, normalize), xShape(ds, idx.length));
        const p = this.trainModel.predict(xs);
        const labels = tf.tensor1d(Int32Array.from(idx, (i) => ds.test.y[i]), 'int32');
        // Cross-entropy: −log of the probability given to the right class.
        const l = tf.neg(tf.log(tf.add(tf.sum(tf.mul(p, tf.oneHot(labels, K)), 1), 1e-7)));
        return [p.argMax(1), l];
      });
      const pv = await pred.data();
      const lv = await lossVals.data();
      tf.dispose([pred, lossVals]);
      for (let i = 0; i < idx.length; i++) {
        const t = ds.test.y[idx[i]];
        confusion[t][pv[i]]++;
        if (t === pv[i]) correct++;
        lossSum += lv[i];
      }
      await tf.nextFrame();
    }
    return { testAcc: correct / n, testLoss: lossSum / n, confusion, n };
  }

  // Class probabilities for some test images.
  async predict(ds, idx, normalize) {
    if (!this.trainModel) return null;
    const p = tf.tidy(() => this.trainModel.predict(tf.tensor(batchX(ds, 'test', idx, normalize), xShape(ds, idx.length))));
    const v = await p.array();
    p.dispose();
    return v;
  }
}
