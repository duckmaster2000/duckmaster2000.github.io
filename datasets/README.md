# Datasets for the model builder

The model builder (`builder.html`) loads these files straight from this folder.

| Folder | What | Files |
| --- | --- | --- |
| `mnist/` | MNIST handwritten digits, 60,000 train + 10,000 test, 28×28 grayscale | The original IDX files, gzipped, unchanged |
| `fashion-mnist/` | Fashion-MNIST, same format as MNIST | The original IDX files, gzipped, unchanged |
| `cifar10/` | CIFAR-10, 50,000 train + 10,000 test, 32×32 colour | `train_1.png` … `train_5.png`, `test.png`: 10,000 images each, one image per row (1024 pixels = 32×32, row by row, RGB). `train_labels.bin`, `test_labels.bin`: one byte per image, 0–9, in the same order |

The builder loads only the CIFAR-10 training files you ask for (10,000 images by default).

## Sources

- **MNIST**: Yann LeCun, Corinna Cortes and Christopher J. C. Burges. Checked against the published MD5 checksums.
- **Fashion-MNIST**: Han Xiao, Kashif Rasul and Roland Vollgraf, Zalando Research, MIT License. From github.com/zalandoresearch/fashion-mnist, checksums match.
- **CIFAR-10**: Alex Krizhevsky, *Learning Multiple Layers of Features from Tiny Images*, 2009. Repacked as PNG from the `tfjs-cifar10-web` npm package; labels and images match the original batches.

`js/vendor/tf.min.js` is TensorFlow.js 4.22.0 (Apache License 2.0).
