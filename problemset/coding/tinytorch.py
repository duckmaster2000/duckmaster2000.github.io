"""A small stand-in for PyTorch, for the coding problems that build a network by hand. (PyTorch itself doesn't run in a
browser.) It has tensors, nn.Module and the layers those problems allow, with PyTorch's names, shapes, defaults and
errors, so the same code runs with the real one. There is no autograd: these problems don't train.

What the problems forbid (comparing tensors, abs, diff, where …) isn't here, and says so when it is used.
install() makes `import torch` and `import torch.nn as nn` find it.
"""

import math
import sys
import types

import numpy as np

FORBIDDEN = {"abs", "absolute", "diff", "roll", "where", "argmax", "argmin", "max", "min", "amax", "amin", "maximum", "minimum",
             "sort", "argsort", "topk", "nonzero", "count_nonzero", "unique", "unique_consecutive", "eq", "ne", "lt", "le", "gt", "ge",
             "equal", "isclose", "allclose", "logical_and", "logical_or", "logical_not", "logical_xor", "bitwise_and", "bitwise_or",
             "bitwise_not", "bitwise_xor", "clamp", "clip", "clamp_min", "clamp_max", "relu", "sign", "sgn", "heaviside", "cumsum",
             "cumprod", "prod", "bincount", "histc", "masked_select", "masked_fill", "gather", "take", "index_select", "searchsorted",
             "bucketize", "floor", "ceil", "trunc", "frac", "sigmoid", "tanh", "exp", "log", "sqrt", "square", "pow", "unfold", "any", "all"}


class dtype:
    def __init__(self, name, np_type):
        self.name, self.np = name, np.dtype(np_type)

    def __repr__(self):
        return f"torch.{self.name}"

    @property
    def is_floating_point(self):
        return self.np.kind == "f"


float16, float32, float64 = dtype("float16", "f2"), dtype("float32", "f4"), dtype("float64", "f8")
uint8, int8, int16, int32, int64 = dtype("uint8", "u1"), dtype("int8", "i1"), dtype("int16", "i2"), dtype("int32", "i4"), dtype("int64", "i8")
bool_ = dtype("bool", "?")
_BY_NP = {d.np: d for d in (float16, float32, float64, uint8, int8, int16, int32, int64, bool_)}
_TENSOR_NAME = {"float32": "FloatTensor", "float64": "DoubleTensor", "int32": "IntTensor", "int64": "LongTensor", "bool": "BoolTensor", "float16": "HalfTensor"}

_grad = [True]          # False inside torch.no_grad()
_inside = [0]           # > 0 inside the forward of a model of the visitor's own
_layer = [0]            # > 0 inside the forward of a layer from here


class Size(tuple):
    def __repr__(self):
        return f"torch.Size({list(self)})"

    def numel(self):
        return int(np.prod(self)) if self else 1


def _not_allowed(what):
    return RuntimeError(f"{what} is not allowed in this problem. Outside the layers, only change dtype or shape, sum, and round.")


def _only_in_layers(what):
    if _inside[0] and not _layer[0]:
        raise _not_allowed(f"{what} in `forward`")


class Tensor:
    __array_priority__ = 1000

    def __init__(self, a, requires_grad=False):
        self._a = np.asarray(a)
        self.requires_grad = requires_grad
        self.grad = None

    # -- what it is
    @property
    def dtype(self):
        return _BY_NP[self._a.dtype]

    @property
    def shape(self):
        return Size(self._a.shape)

    @property
    def ndim(self):
        return self._a.ndim

    @property
    def device(self):
        return "cpu"

    @property
    def data(self):
        return Tensor(self._a)

    @data.setter
    def data(self, value):
        self._a = value._a

    @property
    def T(self):
        return Tensor(self._a.T)

    def size(self, dim=None):
        return self.shape if dim is None else self._a.shape[dim]

    def dim(self):
        return self._a.ndim

    def numel(self):
        return self._a.size

    def __len__(self):
        if not self._a.ndim:
            raise TypeError("len() of a 0-d tensor")
        return len(self._a)

    def __repr__(self):
        a = self._a
        with np.printoptions(precision=4, suppress=True, threshold=200):
            body = np.array2string(a, separator=", ", prefix="tensor(")
        kind = "" if a.dtype in (np.float32, np.int64, np.bool_) else f", dtype={self.dtype}"
        return f"tensor({body}{kind}{', requires_grad=True' if self.requires_grad else ''})"

    def __format__(self, spec):
        return format(self._a.item(), spec) if self._a.ndim == 0 and spec else repr(self)

    # -- leaving torch
    def item(self):
        if self._a.size != 1:
            raise RuntimeError(f"a Tensor with {self._a.size} elements cannot be converted to Scalar")
        _only_in_layers("Reading pixel values as Python numbers (`.item()`)")
        return self._a.item()

    def tolist(self):
        _only_in_layers("Reading pixel values as Python numbers (`.tolist()`)")
        return self._a.tolist()

    def numpy(self):
        _only_in_layers("Leaving PyTorch (`.numpy()`)")
        if self.requires_grad:
            raise RuntimeError("Can't call numpy() on Tensor that requires grad. Use tensor.detach().numpy() instead.")
        return self._a

    def __array__(self, *args, **kwargs):
        _only_in_layers("Leaving PyTorch for NumPy")
        return np.asarray(self._a)

    def _python(self, f):
        if self._a.size != 1:
            raise RuntimeError("only one element tensors can be converted to Python scalars")
        _only_in_layers("Reading pixel values as Python numbers")
        return f(self._a.item())

    def __int__(self):
        return self._python(int)

    def __float__(self):
        return self._python(float)

    def __index__(self):
        return self._python(int)

    def __bool__(self):
        if self._a.size != 1:
            raise RuntimeError("Boolean value of Tensor with more than one value is ambiguous")
        _only_in_layers("A branch that depends on pixel values")
        return bool(self._a.item())

    def __iter__(self):
        if not self._a.ndim:
            raise TypeError("iteration over a 0-d tensor")
        _only_in_layers("A loop over the entries of a tensor")
        return (Tensor(x) for x in self._a)

    # -- dtype
    def _as(self, d):
        return Tensor(self._a.astype(d.np))

    def to(self, *args, dtype=None, device=None, **_):
        for a in args:
            if isinstance(a, globals()["dtype"]):
                dtype = a
            elif isinstance(a, Tensor):
                dtype = a.dtype
        return self if dtype is None or dtype is self.dtype else self._as(dtype)

    def type(self, d=None):
        return f"torch.{_TENSOR_NAME.get(self.dtype.name, self.dtype.name)}" if d is None else self.to(d)

    def type_as(self, other):
        return self.to(other.dtype)

    def float(self):
        return self.to(float32)

    def double(self):
        return self.to(float64)

    def int(self):
        return self.to(int32)

    def long(self):
        return self.to(int64)

    def cpu(self):
        return self

    def detach(self):
        return Tensor(self._a)

    def clone(self):
        return Tensor(self._a.copy())

    def contiguous(self):
        return self

    def requires_grad_(self, on=True):
        self.requires_grad = on
        return self

    # -- shape
    def reshape(self, *shape):
        shape = tuple(shape[0]) if len(shape) == 1 and isinstance(shape[0], (tuple, list)) else shape
        try:
            return Tensor(self._a.reshape(shape))
        except ValueError:
            raise RuntimeError(f"shape '{list(shape)}' is invalid for input of size {self._a.size}") from None

    view = reshape

    def flatten(self, start_dim=0, end_dim=-1):
        n = self._a.ndim
        a, b = start_dim % max(n, 1), end_dim % max(n, 1)
        s = self._a.shape
        return Tensor(self._a.reshape(s[:a] + (-1,) + s[b + 1:]))

    def unsqueeze(self, dim):
        return Tensor(np.expand_dims(self._a, dim))

    def squeeze(self, dim=None):
        if dim is None:
            return Tensor(self._a.squeeze())
        return Tensor(self._a.squeeze(dim)) if self._a.shape[dim] == 1 else self

    def permute(self, *dims):
        return Tensor(self._a.transpose(dims[0] if len(dims) == 1 and isinstance(dims[0], (tuple, list)) else dims))

    def transpose(self, a, b):
        return Tensor(self._a.swapaxes(a, b))

    def t(self):
        return Tensor(self._a.T)

    def expand(self, *shape):
        shape = tuple(shape[0]) if len(shape) == 1 and isinstance(shape[0], (tuple, list)) else shape
        lead = len(shape) - self._a.ndim
        return Tensor(np.broadcast_to(self._a, [self._a.shape[i - lead] if d == -1 else d for i, d in enumerate(shape)]))

    # -- sums and rounding
    def sum(self, dim=None, keepdim=False, *, axis=None, dtype=None):
        dim = axis if dim is None else dim
        a = self._a.sum(axis=tuple(dim) if isinstance(dim, (tuple, list)) else dim, keepdims=keepdim)
        out = dtype or (self.dtype if self.dtype.is_floating_point else int64)
        return Tensor(np.asarray(a).astype(out.np))

    def mean(self, dim=None, keepdim=False, *, axis=None):
        _only_in_layers("`mean`")
        if not self.dtype.is_floating_point:
            raise RuntimeError("mean(): could not infer output dtype. Input dtype must be either a floating point or complex dtype.")
        dim = axis if dim is None else dim
        return Tensor(np.asarray(self._a.mean(axis=tuple(dim) if isinstance(dim, (tuple, list)) else dim, keepdims=keepdim)).astype(self._a.dtype))

    def round(self):
        return Tensor(np.round(self._a))

    # -- arithmetic
    def _with(self, other, f, name, flip=False):
        _only_in_layers(f"`{name}`")
        b = other._a if isinstance(other, Tensor) else other
        if isinstance(b, np.ndarray) and not isinstance(other, Tensor):
            raise TypeError(f"unsupported operand type(s) for {name}: 'Tensor' and 'numpy.ndarray'")
        a = self._a
        if isinstance(other, Tensor) and a.ndim and b.ndim:
            pass
        elif isinstance(other, float) and a.dtype.kind != "f":
            a = a.astype("f4")
        try:
            out = f(b, a) if flip else f(a, b)
        except ValueError:
            raise RuntimeError(f"The sizes of the tensors must match: {list(a.shape)} and {list(np.shape(b))}") from None
        out = np.asarray(out)
        if a.dtype.kind == "f" and not (isinstance(other, Tensor) and b.dtype.kind == "f"):
            out = out.astype(a.dtype)
        elif out.dtype.kind == "f" and a.dtype.kind != "f" and not (isinstance(other, Tensor) and b.dtype == np.float64):
            out = out.astype("f4")
        return Tensor(out)

    def __add__(self, o):
        if _inside[0] and not _layer[0] and not (isinstance(o, Tensor)):
            raise _not_allowed("Adding a number in `forward` (use a bias)")
        _layer[0] += 1                  # adding the sums of two branches is a sum
        try:
            return self._with(o, np.add, "+")
        finally:
            _layer[0] -= 1

    def __radd__(self, o):
        return self + o if not (isinstance(o, (int, float)) and o == 0) else self

    def __sub__(self, o):
        return self._with(o, np.subtract, "-")

    def __rsub__(self, o):
        return self._with(o, np.subtract, "-", True)

    def __mul__(self, o):
        return self._with(o, np.multiply, "*")

    __rmul__ = __mul__

    def __truediv__(self, o):
        return self._with(o, np.true_divide, "/")

    def __rtruediv__(self, o):
        return self._with(o, np.true_divide, "/", True)

    def __pow__(self, o):
        return self._with(o, np.power, "**")

    def __neg__(self):
        return self._with(-1, np.multiply, "-")

    def __matmul__(self, o):
        return self._with(o, np.matmul, "@")

    def _compare(self, *_):
        raise _not_allowed("Comparing tensors")

    __eq__ = __ne__ = __lt__ = __le__ = __gt__ = __ge__ = _compare
    __hash__ = object.__hash__

    def __mod__(self, *_):
        raise _not_allowed("`%`")

    __floordiv__ = __mod__

    def __and__(self, *_):
        raise _not_allowed("`&`, `|`, `^` or `~`")

    __or__ = __xor__ = __invert__ = __and__

    def __abs__(self):
        raise _not_allowed("`abs`")

    # -- reading and writing entries
    @staticmethod
    def _index(at):
        one = lambda i: i._a if isinstance(i, Tensor) else i
        return tuple(one(i) for i in at) if isinstance(at, tuple) else one(at)

    def __getitem__(self, at):
        return Tensor(self._a[self._index(at)])

    def _writing(self):
        if self.requires_grad and _grad[0]:
            raise RuntimeError("a leaf Variable that requires grad is being used in an in-place operation. (Set weights inside `with torch.no_grad():`.)")

    def __setitem__(self, at, value):
        if self.requires_grad and _grad[0]:
            raise RuntimeError("a view of a leaf Variable that requires grad is being used in an in-place operation. (Set weights inside `with torch.no_grad():`.)")
        _only_in_layers("Writing into a tensor")
        self._a[self._index(at)] = value._a if isinstance(value, Tensor) else value

    def copy_(self, other):
        self._writing()
        other = other if isinstance(other, Tensor) else tensor(other)
        try:
            self._a[...] = other._a
        except ValueError:
            raise RuntimeError(f"output with shape {list(self._a.shape)} doesn't match the broadcast shape {list(other._a.shape)}") from None
        return self

    def fill_(self, value):
        self._writing()
        self._a[...] = value._a if isinstance(value, Tensor) else value
        return self

    def zero_(self):
        return self.fill_(0)

    def backward(self, *_, **__):
        raise RuntimeError("There is no training in this problem: set the weights by hand.")

    def __getattr__(self, name):
        if name in FORBIDDEN:
            raise _not_allowed(f"`.{name}`")
        raise AttributeError(f"'Tensor' object has no attribute '{name}' (this page has a small PyTorch, with only what the problem allows)")


# ------------------------------------------------------------------------------------------------ making tensors
def tensor(data, dtype=None, device=None, requires_grad=False):
    def plain(x):
        if isinstance(x, Tensor):
            return x._a
        return [plain(v) for v in x] if isinstance(x, (list, tuple)) else x
    try:
        a = np.array(plain(data))
    except ValueError:
        raise ValueError("expected sequence of equal length: every row must have as many entries") from None
    if dtype is not None:
        a = a.astype(dtype.np)
    elif a.dtype.kind == "f" and not isinstance(data, np.ndarray):
        a = a.astype("f4")
    elif a.dtype.kind in "iu" and not isinstance(data, np.ndarray):
        a = a.astype("i8")
    if a.dtype not in _BY_NP:
        raise TypeError(f"can't convert {a.dtype} to a tensor")
    return Tensor(a.copy(), requires_grad)


def _size(args):
    return tuple(args[0]) if len(args) == 1 and isinstance(args[0], (tuple, list)) else args


def zeros(*size, dtype=None, **_):
    return Tensor(np.zeros(_size(size), (dtype or float32).np))


def ones(*size, dtype=None, **_):
    return Tensor(np.ones(_size(size), (dtype or float32).np))


def full(size, value, dtype=None, **_):
    return Tensor(np.full(size, value, (dtype or (int64 if isinstance(value, int) else float32)).np))


def eye(n, dtype=None, **_):
    return Tensor(np.eye(n, dtype=(dtype or float32).np))


def arange(*args, dtype=None, **_):
    a = np.arange(*args)
    return Tensor(a.astype((dtype or (float32 if a.dtype.kind == "f" else int64)).np))


def zeros_like(t, dtype=None):
    return zeros(*t.shape, dtype=dtype or t.dtype)


def ones_like(t, dtype=None):
    return ones(*t.shape, dtype=dtype or t.dtype)


def randint(low, high=None, size=None, dtype=None, **_):
    if size is None:
        low, high, size = 0, low, high
    return Tensor(_random.integers(low, high, size).astype((dtype or int64).np))


def rand(*size, **_):
    return Tensor(_random.random(_size(size)).astype("f4"))


def randn(*size, **_):
    return Tensor(_random.normal(size=_size(size)).astype("f4"))


_random = np.random.default_rng(0)


def manual_seed(seed):
    global _random
    _random = np.random.default_rng(seed)


def cat(tensors, dim=0):
    return Tensor(np.concatenate([t._a for t in tensors], axis=dim))


def stack(tensors, dim=0):
    return Tensor(np.stack([t._a for t in tensors], axis=dim))


def sum_(t, *args, **kwargs):
    return t.sum(*args, **kwargs)


def round_(t):
    return t.round()


def _shape_function(name):
    return lambda t, *args, **kwargs: getattr(t, name)(*args, **kwargs)


def is_tensor(x):
    return isinstance(x, Tensor)


def from_numpy(a):
    return Tensor(a)


class no_grad:
    def __enter__(self):
        self.was, _grad[0] = _grad[0], False

    def __exit__(self, *_):
        _grad[0] = self.was

    def __call__(self, f):
        def g(*args, **kwargs):
            with no_grad():
                return f(*args, **kwargs)
        return g


class inference_mode(no_grad):
    pass


# --------------------------------------------------------------------------------------------------------- torch.nn
class Parameter(Tensor):
    def __init__(self, data, requires_grad=True):
        super().__init__(data._a if isinstance(data, Tensor) else data, requires_grad)
        if requires_grad and not self.dtype.is_floating_point:
            raise RuntimeError("Only Tensors of floating point and complex dtype can require gradients")

    def __repr__(self):
        return "Parameter containing:\n" + Tensor.__repr__(self)


class Module:
    training = True

    def __init__(self):
        d = object.__setattr__
        d(self, "_parameters", {})
        d(self, "_buffers", {})
        d(self, "_modules", {})

    def __setattr__(self, name, value):
        if isinstance(value, (Parameter, Module)):
            if "_modules" not in self.__dict__:
                what = "parameters" if isinstance(value, Parameter) else "module"
                raise AttributeError(f"cannot assign {what} before Module.__init__() call. (Start with `super().__init__()`.)")
            for d in (self._parameters, self._modules, self._buffers, self.__dict__):
                d.pop(name, None)
            (self._parameters if isinstance(value, Parameter) else self._modules)[name] = value
        elif name in self.__dict__.get("_parameters", {}):
            if value is not None:
                raise TypeError(f"cannot assign '{'torch.FloatTensor' if isinstance(value, Tensor) else type(value).__name__}' as parameter '{name}' (torch.nn.Parameter or None expected)")
            self._parameters[name] = None
        elif name in self.__dict__.get("_buffers", {}):
            self._buffers[name] = value
        else:
            object.__setattr__(self, name, value)

    def __getattr__(self, name):
        for d in ("_parameters", "_buffers", "_modules"):
            d = self.__dict__.get(d, {})
            if name in d:
                return d[name]
        raise AttributeError(f"'{type(self).__name__}' object has no attribute '{name}'")

    def register_buffer(self, name, value, persistent=True):
        self._buffers[name] = value

    def register_parameter(self, name, value):
        self._parameters[name] = value

    def forward(self, *_):
        raise NotImplementedError(f'Module [{type(self).__name__}] is missing the required "forward" function')

    def __call__(self, *args, **kwargs):
        counter = _layer if type(self) in LAYERS else _inside
        was = _layer[0]
        if counter is _inside:
            _layer[0] = 0
        counter[0] += 1
        try:
            return self.forward(*args, **kwargs)
        finally:
            counter[0] -= 1
            _layer[0] = was

    def children(self):
        return iter(self._modules.values())

    def named_children(self):
        return iter(self._modules.items())

    def modules(self):
        yield self
        for m in self._modules.values():
            yield from m.modules()

    def named_parameters(self, prefix=""):
        for n, p in self._parameters.items():
            if p is not None:
                yield prefix + n, p
        for n, m in self._modules.items():
            yield from m.named_parameters(prefix + n + ".")

    def parameters(self):
        return (p for _, p in self.named_parameters())

    def state_dict(self, prefix=""):
        out = {prefix + n: Tensor(p._a) for n, p in {**self._parameters, **self._buffers}.items() if p is not None}
        for n, m in self._modules.items():
            out.update(m.state_dict(prefix + n + "."))
        return out

    def load_state_dict(self, values, strict=True):
        mine = self.state_dict()
        for k, v in values.items():
            if k not in mine:
                raise RuntimeError(f"Unexpected key in state_dict: {k}")
            mine[k].copy_(v)

    def eval(self):
        return self.train(False)

    def train(self, mode=True):
        for m in self.modules():
            object.__setattr__(m, "training", mode)
        return self

    def requires_grad_(self, on=True):
        for p in self.parameters():
            p.requires_grad = on
        return self

    def to(self, *args, **kwargs):
        for m in self.modules():
            for d in (m._parameters, m._buffers):
                for p in d.values():
                    if p is not None and p.dtype.is_floating_point:
                        p._a = Tensor(p._a).to(*args, **kwargs)._a
        return self

    def double(self):
        return self.to(float64)

    def float(self):
        return self.to(float32)

    def cpu(self):
        return self

    def extra_repr(self):
        return ""

    def __repr__(self):
        inner = "".join(f"\n  ({n}): " + repr(m).replace("\n", "\n  ") for n, m in self._modules.items())
        return f"{type(self).__name__}({self.extra_repr()}{inner + chr(10) if inner else ''})"


def _match(x, weight, what):
    if not isinstance(x, Tensor):
        raise TypeError(f"{what}(): argument 'input' must be Tensor, not {type(x).__name__}")
    if x.dtype is not weight.dtype:
        a, b = (_TENSOR_NAME.get(t.dtype.name, t.dtype.name) for t in (x, weight))
        raise RuntimeError(f"Input type (torch.{a}) and weight type (torch.{b}) should be the same. (Turn the input into floats first.)")


class Conv1d(Module):
    def __init__(self, in_channels, out_channels, kernel_size, stride=1, padding=0, dilation=1, groups=1, bias=True, padding_mode="zeros", device=None, dtype=None):
        super().__init__()
        one = lambda v: int(v[0]) if isinstance(v, (tuple, list)) else v
        if in_channels % groups or out_channels % groups:
            raise ValueError("in_channels and out_channels must be divisible by groups")
        self.in_channels, self.out_channels, self.groups = in_channels, out_channels, groups
        self.kernel_size, self.stride, self.dilation = (one(kernel_size),), (one(stride),), (one(dilation),)
        if padding_mode != "zeros":
            raise ValueError("this page has padding_mode='zeros' only")
        reach = self.dilation[0] * (self.kernel_size[0] - 1)
        self._sides = (0, 0) if padding == "valid" else (reach // 2, reach - reach // 2) if padding == "same" else (one(padding),) * 2
        self.padding = padding if isinstance(padding, str) else (one(padding),)
        kind = (dtype or float32).np
        size = (out_channels, in_channels // groups, self.kernel_size[0])
        spread = 1 / math.sqrt(size[1] * size[2])
        self.weight = Parameter(_random.uniform(-spread, spread, size).astype(kind))
        if bias:
            self.bias = Parameter(_random.uniform(-spread, spread, out_channels).astype(kind))
        else:
            self.register_parameter("bias", None)

    def forward(self, x):
        _match(x, self.weight, "conv1d")
        a = x._a
        if a.ndim not in (2, 3):
            raise RuntimeError(f"Expected 2D (unbatched) or 3D (batched) input to conv1d, but got input of size: {list(a.shape)}")
        single = a.ndim == 2
        a = a[None] if single else a
        if a.shape[1] != self.in_channels:
            raise RuntimeError(f"Given groups={self.groups}, weight of size {list(self.weight.shape)}, expected input{list(a.shape)} to have {self.in_channels} channels, but got {a.shape[1]} channels instead")
        a = np.pad(a, ((0, 0), (0, 0), self._sides))
        k, d, st, g = self.kernel_size[0], self.dilation[0], self.stride[0], self.groups
        reach = d * (k - 1) + 1
        if a.shape[2] < reach:
            raise RuntimeError(f"Calculated padded input size per channel: ({a.shape[2]}). Kernel size: ({reach}). Kernel size can't be greater than actual input size")
        n = (a.shape[2] - reach) // st + 1
        windows = a[:, :, np.arange(n)[:, None] * st + np.arange(k)[None, :] * d]            # (B, C, n, k)
        ins, outs = self.in_channels // g, self.out_channels // g
        out = np.concatenate([np.einsum("bcnk,ock->bon", windows[:, i * ins:(i + 1) * ins], self.weight._a[i * outs:(i + 1) * outs]) for i in range(g)], axis=1)
        if self.bias is not None:
            out = out + self.bias._a[None, :, None]
        return Tensor(out[0] if single else out)

    def extra_repr(self):
        s = f"{self.in_channels}, {self.out_channels}, kernel_size={self.kernel_size}, stride={self.stride}"
        return s + (f", padding={self.padding}" if self.padding != (0,) else "") + (", bias=False" if self.bias is None else "")


class Linear(Module):
    def __init__(self, in_features, out_features, bias=True, device=None, dtype=None):
        super().__init__()
        self.in_features, self.out_features = in_features, out_features
        kind, spread = (dtype or float32).np, 1 / math.sqrt(in_features)
        self.weight = Parameter(_random.uniform(-spread, spread, (out_features, in_features)).astype(kind))
        if bias:
            self.bias = Parameter(_random.uniform(-spread, spread, out_features).astype(kind))
        else:
            self.register_parameter("bias", None)

    def forward(self, x):
        _match(x, self.weight, "linear")
        if x._a.shape[-1] != self.in_features:
            rows = int(np.prod(x._a.shape[:-1]))
            raise RuntimeError(f"mat1 and mat2 shapes cannot be multiplied ({rows}x{x._a.shape[-1]} and {self.in_features}x{self.out_features})")
        out = x._a @ self.weight._a.T
        return Tensor(out if self.bias is None else out + self.bias._a)

    def extra_repr(self):
        return f"in_features={self.in_features}, out_features={self.out_features}, bias={self.bias is not None}"


class ReLU(Module):
    def __init__(self, inplace=False):
        super().__init__()
        self.inplace = inplace

    def forward(self, x):
        return Tensor(np.maximum(x._a, 0).astype(x._a.dtype))


class Flatten(Module):
    def __init__(self, start_dim=1, end_dim=-1):
        super().__init__()
        self.start_dim, self.end_dim = start_dim, end_dim

    def forward(self, x):
        return x.flatten(self.start_dim, self.end_dim)


class Identity(Module):
    def __init__(self, *_, **__):
        super().__init__()

    def forward(self, x):
        return x


class Sequential(Module):
    def __init__(self, *layers):
        super().__init__()
        items = layers[0].items() if len(layers) == 1 and isinstance(layers[0], dict) else ((str(i), m) for i, m in enumerate(layers))
        for name, m in items:
            if not isinstance(m, Module):
                raise TypeError(f"{type(m).__name__} is not a Module subclass")
            setattr(self, name, m)

    def forward(self, x):
        for m in self._modules.values():
            x = m(x)
        return x

    def __getitem__(self, i):
        return list(self._modules.values())[i]

    def __len__(self):
        return len(self._modules)

    def __iter__(self):
        return iter(self._modules.values())


LAYERS = {Conv1d, Linear, ReLU, Flatten, Identity}


def install():
    torch, nn = types.ModuleType("torch"), types.ModuleType("torch.nn")
    here = globals()
    for n in ("float16", "float32", "float64", "uint8", "int8", "int16", "int32", "int64", "Size", "Tensor", "tensor", "zeros", "ones", "full", "eye",
              "arange", "zeros_like", "ones_like", "randint", "rand", "randn", "manual_seed", "cat", "stack", "is_tensor", "from_numpy", "no_grad",
              "inference_mode"):
        setattr(torch, n, here[n])
    torch.float, torch.double, torch.half, torch.int, torch.long, torch.short, torch.bool = float32, float64, float16, int32, int64, int16, bool_
    torch.sum, torch.round, torch.as_tensor, torch.concat = sum_, round_, tensor, cat
    for n in ("reshape", "flatten", "unsqueeze", "squeeze", "permute", "transpose", "mean"):
        setattr(torch, n, _shape_function(n))
    for n in ("Module", "Parameter", "Conv1d", "Linear", "ReLU", "Flatten", "Identity", "Sequential"):
        setattr(nn, n, here[n])
    torch.nn = nn
    torch.__version__ = "small stand-in"

    def missing(where):
        def get(name):
            if name.startswith("__"):
                raise AttributeError(name)
            if where == "torch" and name in FORBIDDEN:
                raise _not_allowed(f"`torch.{name}`")
            if where == "torch.nn":
                raise AttributeError(f"`nn.{name}` is not one of the layers this problem allows: Conv1d, Linear, ReLU, Flatten, Identity, Sequential.")
            raise AttributeError(f"module '{where}' has no attribute '{name}' (this page has a small PyTorch, with only what the problem allows)")
        return get
    torch.__getattr__, nn.__getattr__ = missing("torch"), missing("torch.nn")
    sys.modules["torch"], sys.modules["torch.nn"] = torch, nn
