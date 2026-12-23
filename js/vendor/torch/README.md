# PyTorch for the browser

`torch-2.13.0-pyodide-314.0.2.whl` is PyTorch 2.13.0 compiled for [Pyodide](https://pyodide.org) 314.0.2 (WebAssembly,
CPU only) by [mmtftr/pyodide-pytorch](https://github.com/mmtftr/pyodide-pytorch), release
`torch-2.13.0-pyodide-314.0.2-r7`. It is not an official PyTorch build. The file is unchanged, only renamed:

    sha256  074e99919ddc271a0e955c90dac57a0aab5569db5bcf3ae0941b75e11b8a5e69

It works with that version of Pyodide only (`problemset/coding/worker.js` names both). Its licences (BSD-3-Clause for
PyTorch, and those of what it includes) are inside the file, in `torch-*.dist-info/licenses/`.

Compared with the official `torch-2.13.0` package for macOS on 2026-12-22: 2494 files are the same, and three Python
files (`torch/__init__.py`, `torch/multiprocessing/__init__.py`, `torch/version.py`) have small changes for the browser.

What it can't do: use a graphics card, train on several threads, `torch.compile`, `torchvision` and `torchaudio`. The
full list is in the project's
[CAVEATS.md](https://github.com/mmtftr/pyodide-pytorch/blob/main/CAVEATS.md).
