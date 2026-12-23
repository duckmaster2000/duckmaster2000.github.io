/*
  Checks the training code a student writes after the model, by reading it
  (nothing runs in the browser): the mistakes that make PyTorch training run
  without errors but go wrong.

  lintTraining(src, info) -> { present, items: [{ ok, line, text }] }
    info: { lastLayer, hasDropoutOrNorm }  from the model the code builds
    present: false when the code has no training at all (then items is empty)
    ok: true (done right), false (a mistake), null (a note worth knowing)

  It works on lines and indentation, which is enough for the usual shape of a
  training script: an optimizer, a loop over epochs and batches, an
  evaluation under torch.no_grad().
*/

// The code's lines without comments and string contents, with their indentation.
function codeLines(src) {
  const out = [];
  const raw = src.replace(/\r/g, '').replace(/\t/g, '    ').split('\n');
  let inDoc = null;
  raw.forEach((line, i) => {
    let text = '';
    let q = null;
    for (let k = 0; k < line.length; k++) {
      const c = line[k];
      if (inDoc) {
        if (line.startsWith(inDoc, k)) { k += 2; inDoc = null; }
        continue;
      }
      if (q) {
        if (c === '\\') { k++; continue; }
        if (c === q) { q = null; text += c; }
        continue;
      }
      if (line.startsWith('"""', k) || line.startsWith("'''", k)) { inDoc = line.slice(k, k + 3); k += 2; continue; }
      if (c === '#') break;
      if (c === '"' || c === "'") { q = c; text += c; continue; }
      text += c;
    }
    if (!text.trim()) return;
    out.push({ n: i + 1, indent: text.match(/^ */)[0].length, text: text.trim() });
  });
  return out;
}

// The lines inside the block that starts at lines[i] (more indented, up to the first line that isn't).
function blockEnd(lines, i) {
  let j = i + 1;
  while (j < lines.length && lines[j].indent > lines[i].indent) j++;
  return j;
}

// The loops (for / while) around line index i, innermost first.
function loopsAround(lines, i) {
  const out = [];
  let indent = lines[i].indent;
  for (let k = i - 1; k >= 0 && indent > 0; k--) {
    if (lines[k].indent < indent) {
      if (/^(for|while)\b/.test(lines[k].text)) out.push(k);
      indent = lines[k].indent;
    }
  }
  return out;
}

const within = (lines, start, i) => i > start && i < blockEnd(lines, start);

export function lintTraining(src, info = {}) {
  const lines = codeLines(src);
  const find = (re) => lines.map((l, i) => (re.test(l.text) ? i : -1)).filter((i) => i >= 0);
  const items = [];
  const at = (i) => (i >= 0 && lines[i] ? lines[i].n : null);
  const add = (ok, text, i = -1) => items.push({ ok, text, line: at(i) });

  // The optimizers and schedulers the code makes.
  const opts = new Set();
  const optLines = [];
  for (const [i, l] of lines.entries()) {
    const m = l.text.match(/^(\w+)\s*=\s*(?:torch\.)?optim\.(\w+)\s*\(/);
    if (m && !/lr_scheduler/.test(l.text)) { opts.add(m[1]); optLines.push(i); }
  }
  const isSched = (name) => /sched/i.test(name);
  const backward = find(/\.backward\s*\(/);
  const steps = lines.map((l, i) => {
    const m = l.text.match(/\b(\w+)\.step\s*\(/);
    if (!m || isSched(m[1])) return -1;
    if (opts.size && !opts.has(m[1])) return -1;
    return i;
  }).filter((i) => i >= 0);
  const zero = find(/\.zero_grad\s*\(/);
  const evals = find(/\.eval\s*\(\s*\)/);
  const trains = find(/\.train\s*\(\s*(True)?\s*\)/);
  const noGrad = find(/^with\b.*\btorch\.(no_grad|inference_mode)\s*\(/);
  const usesCE = /\bCrossEntropyLoss\s*\(|\bcross_entropy\s*\(/.test(src);
  const usesBCELogits = /BCEWithLogitsLoss|binary_cross_entropy_with_logits/.test(src);
  const usesBCE = /\bBCELoss\s*\(|\bbinary_cross_entropy\s*\(/.test(src);

  const present = backward.length > 0 || opts.size > 0 || steps.length > 0;
  if (!present) return { present, items };

  // The loss for the model's output.
  if (usesCE && info.lastLayer === 'Softmax') {
    add(false, 'The model ends in a Softmax, and CrossEntropyLoss applies log-softmax itself: the scores get squashed twice, so the loss can\u2019t get small and training is slow. Remove the Softmax from the model; CrossEntropyLoss wants the raw scores (logits).');
  } else if (usesBCELogits && info.lastLayer === 'Sigmoid') {
    add(false, 'The model ends in a Sigmoid, and BCEWithLogitsLoss applies the sigmoid itself. Remove the Sigmoid, or use BCELoss.');
  } else if (usesBCE && info.lastLayer && info.lastLayer !== 'Sigmoid') {
    add(false, 'BCELoss expects probabilities between 0 and 1, but the model doesn\u2019t end in a Sigmoid. Use BCEWithLogitsLoss for raw scores (it is also more stable).');
  } else if (usesCE || usesBCE || usesBCELogits) {
    add(true, 'The loss fits what the model gives out.');
  }

  // The optimizer: made once, before the loop.
  for (const i of optLines) {
    if (loopsAround(lines, i).length) add(false, 'The optimizer is made inside a loop, so it starts over every time: Adam and momentum forget what they learned. Make it once, before the loop.', i);
  }

  // Each training step: clear, backward, step, in that order.
  if (!backward.length) add(false, 'There is no loss.backward(), so no gradients are computed and nothing learns.');
  else add(true, 'Computes the gradients with loss.backward().', backward[0]);
  if (backward.length && !steps.length) add(false, 'There is no optimizer.step() after loss.backward(): the gradients are computed but the weights never change.', backward[0]);
  else if (steps.length) add(true, 'Updates the weights with optimizer.step().', steps[0]);
  if (backward.length && !zero.length) {
    add(false, 'Nothing clears the gradients (optimizer.zero_grad()). PyTorch adds each backward pass to the gradients already there, so every step uses the sum of all the batches so far.', backward[0]);
  } else if (backward.length) {
    let order = null;
    for (const b of backward) {
      const loop = loopsAround(lines, b)[0];
      if (loop === undefined) continue;
      const inLoop = (i) => within(lines, loop, i);
      const z = zero.filter(inLoop);
      const s = steps.filter(inLoop);
      if (!z.length) { order = [false, 'optimizer.zero_grad() isn\u2019t inside the loop that calls loss.backward(), so the gradients still pile up from batch to batch. Call it once per step.', zero[0]]; break; }
      if (s.some((i) => i < b) && !s.some((i) => i > b)) { order = [false, 'optimizer.step() comes before loss.backward(), so each step uses the gradients of the previous batch. Call backward() first.', s[0]]; break; }
      if (z.some((i) => i > b) && s.some((i) => i > b) && z.some((i) => i > b && s.some((k) => k > i))) {
        order = [false, 'optimizer.zero_grad() comes between loss.backward() and optimizer.step(), so it wipes the gradients just before they are used. Clear them before backward() (or after step()).', z.find((i) => i > b)];
        break;
      }
    }
    add(...(order || [true, 'Clears the gradients once per step.', zero[0]]));
  }
  for (const b of backward) {
    const g = noGrad.find((w) => within(lines, w, b));
    if (g !== undefined) add(false, 'loss.backward() is inside torch.no_grad(): no graph was recorded there, so there is nothing to differentiate. Only evaluation goes under no_grad.', g);
  }

  // Evaluation: eval mode, no gradients, and back to train mode.
  // (a no_grad block with backward() in it is the mistake above, not an evaluation)
  const evalBlocks = noGrad.filter((w) => !backward.some((b) => within(lines, w, b)));
  if (evalBlocks.length || evals.length) {
    if (!evals.length) {
      add(info.hasDropoutOrNorm ? false : null, info.hasDropoutOrNorm
        ? 'The evaluation runs in training mode: Dropout keeps dropping units at random and BatchNorm keeps changing its running statistics. Call model.eval() before evaluating.'
        : 'Call model.eval() before evaluating. This model has no Dropout or BatchNorm, so it changes nothing yet, but it will as soon as one is added.', evalBlocks[0]);
    } else add(true, 'Evaluates in evaluation mode (model.eval()).', evals[0]);
    if (!evalBlocks.length) add(null, 'Evaluate inside `with torch.no_grad():`, so PyTorch doesn\u2019t record a graph for gradients nobody needs: it saves memory and time.', evals[0]);
    else add(true, 'Evaluates without tracking gradients (torch.no_grad()).', evalBlocks[0]);
    // model.eval() inside the epoch loop, but no model.train() before the next epoch's training
    for (const e of evals) {
      const loop = loopsAround(lines, e).find((l) => backward.some((b) => within(lines, l, b)));
      if (loop === undefined) continue;
      const tr = trains.filter((i) => within(lines, loop, i));
      if (!tr.length) add(false, 'model.eval() is called inside the training loop, but model.train() never switches back: from the second epoch on the model trains in evaluation mode. Call model.train() at the start of each epoch.', e);
      else add(true, 'Switches back to model.train() for training.', tr[0]);
      break;
    }
  }

  // Common slips.
  for (const [i, l] of lines.entries()) {
    if (/\+=\s*loss\b(?!\s*\.\s*(item|detach))/.test(l.text) && !/\bitem\s*\(/.test(l.text)) {
      add(null, 'Adding up the loss tensor keeps every batch\u2019s graph in memory. Add loss.item() instead.', i);
    }
    if (/\bargmax\s*\(\s*(dim\s*=\s*)?0\s*\)/.test(l.text) || /\bargmax\s*\(\s*\w+\s*,\s*(dim\s*=\s*)?0\s*\)/.test(l.text)) {
      add(false, 'argmax over dim 0 picks, for each class, the example with the highest score. The classes are along dim 1: argmax(dim=1).', i);
    }
  }
  return { present, items };
}
