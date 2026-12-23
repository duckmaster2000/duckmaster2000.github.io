/*
  TensorFlow.js layers for the sequence blocks that TF.js doesn't have, written to behave like their PyTorch
  counterparts in the exported code (codegen.js helpers):

    SelfAttention     multi-head self-attention with an optional causal mask (nn.MultiheadAttention)
    LearnedPositions  adds a learned vector to each position of the sequence
    SeqPick           picks the first or the last step of a sequence

  Inputs are (batch, length, features), as with batch_first=True in PyTorch. Made the first time they're
  needed, since `tf` is a global the page loads before this module runs.
*/
let made = null;

export function seqLayers() {
  if (made) return made;
  const glorot = () => tf.initializers.glorotUniform({});

  class SelfAttention extends tf.layers.Layer {
    constructor(cfg) {
      super(cfg);
      this.heads = cfg.heads;
      this.causal = !!cfg.causal;
    }
    build(shape) {
      const D = shape[shape.length - 1];
      this.D = D;
      this.wq = this.addWeight('wq', [D, D], 'float32', glorot());
      this.wk = this.addWeight('wk', [D, D], 'float32', glorot());
      this.wv = this.addWeight('wv', [D, D], 'float32', glorot());
      this.wo = this.addWeight('wo', [D, D], 'float32', glorot());
      this.bq = this.addWeight('bq', [D], 'float32', tf.initializers.zeros());
      this.bk = this.addWeight('bk', [D], 'float32', tf.initializers.zeros());
      this.bv = this.addWeight('bv', [D], 'float32', tf.initializers.zeros());
      this.bo = this.addWeight('bo', [D], 'float32', tf.initializers.zeros());
      this.built = true;
    }
    computeOutputShape(shape) { return shape; }
    call(inputs) {
      return tf.tidy(() => {
        const x = Array.isArray(inputs) ? inputs[0] : inputs;
        const [B, L, D] = x.shape;
        const h = this.heads;
        const dh = D / h;
        const flat = x.reshape([B * L, D]);
        const split = (w, b) => tf.add(tf.matMul(flat, w.read()), b.read()).reshape([B, L, h, dh]).transpose([0, 2, 1, 3]);
        const q = split(this.wq, this.bq);
        const k = split(this.wk, this.bk);
        const v = split(this.wv, this.bv);
        let scores = tf.div(tf.matMul(q, k, false, true), Math.sqrt(dh));
        if (this.causal) {
          // -1e9 above the diagonal: position i sees positions 0…i only
          const future = tf.sub(1, tf.linalg.bandPart(tf.ones([L, L]), -1, 0));
          scores = tf.add(scores, tf.mul(future, -1e9));
        }
        const out = tf.matMul(tf.softmax(scores), v).transpose([0, 2, 1, 3]).reshape([B * L, D]);
        return tf.add(tf.matMul(out, this.wo.read()), this.bo.read()).reshape([B, L, D]);
      });
    }
    getConfig() { return Object.assign(super.getConfig(), { heads: this.heads, causal: this.causal }); }
    static get className() { return 'SelfAttention'; }
  }

  class LearnedPositions extends tf.layers.Layer {
    build(shape) {
      this.pos = this.addWeight('positions', [shape[1], shape[2]], 'float32', tf.initializers.randomNormal({ stddev: 0.02 }));
      this.built = true;
    }
    computeOutputShape(shape) { return shape; }
    call(inputs) {
      return tf.tidy(() => tf.add(Array.isArray(inputs) ? inputs[0] : inputs, this.pos.read()));
    }
    static get className() { return 'LearnedPositions'; }
  }

  class SeqPick extends tf.layers.Layer {
    constructor(cfg) {
      super(cfg);
      this.which = cfg.which;
    }
    computeOutputShape(shape) { return [shape[0], shape[2]]; }
    call(inputs) {
      return tf.tidy(() => {
        const x = Array.isArray(inputs) ? inputs[0] : inputs;
        const [B, L, D] = x.shape;
        return x.slice([0, this.which === 'last' ? L - 1 : 0, 0], [B, 1, D]).reshape([B, D]);
      });
    }
    getConfig() { return Object.assign(super.getConfig(), { which: this.which }); }
    static get className() { return 'SeqPick'; }
  }

  for (const C of [SelfAttention, LearnedPositions, SeqPick]) tf.serialization.registerClass(C);
  made = { SelfAttention, LearnedPositions, SeqPick };
  return made;
}
