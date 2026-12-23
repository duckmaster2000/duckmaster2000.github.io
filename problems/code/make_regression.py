"""Makes the data of the regression projects: <id>/files/train.json (400 examples), valid.json (100) and
<id>/hidden/test.json (200). Everything in them is made up. The same seeds always give the same files.

    python3 problems/code/make_regression.py            write them all again
"""

import json
import random
from math import cos, exp, log, sin
from pathlib import Path

HERE = Path(__file__).parent


def bend(x):
    k = 1.15
    return 0.5 * x + 0.06 * x * x if x < k else 0.5 * k + 0.06 * k * k - 1.9 * (x - k) + 0.16 * (x - k) ** 2


def four(r):
    z = r.gauss(0, 1)
    return [50 + 12 * z, r.uniform(0, 1), 0.8 * (50 + 12 * z) + r.gauss(0, 2.5), r.uniform(-900, 900)]


def five(r):
    a = r.gauss(0, 1)
    return [a, r.gauss(0, 3), 0.9 * a + r.gauss(0, 0.35), r.uniform(-5, 5), r.gauss(0, 10)]


def six(r):
    return [1000 * exp(r.gauss(0, 0.9)), r.uniform(0, 1), r.gauss(200, 40), r.uniform(0, 0.002), r.gauss(0, 1), r.gauss(52000, 9000)]


# id: (an input, its target without noise, the size of the noise there)
PROBLEMS = {
    "regress-smooth-curve": (lambda r: r.uniform(-3, 3), lambda x: 1.1 * x + 0.45 * x * x + 0.9 * sin(3.4 * x + 0.5), lambda x: 0.2),
    "regress-changing-trend": (lambda r: r.uniform(-4, 5), bend, lambda x: 0.2),
    "regress-four-features": (four, lambda x: 1.2 * (x[0] - 50) / 12 + 2.4 * (x[0] - 50) / 12 * (2 * x[1] - 1) + 1.8 * cos(5 * x[1]), lambda x: 0.35),
    "regress-saturating-response": (lambda r: exp(r.gauss(1.5, 1.2)), lambda x: 1.5 + 9 * x ** 1.7 / (x ** 1.7 + 6 ** 1.7), lambda x: 0.3),
    "regress-uneven-noise": (lambda r: [r.uniform(-2, 2), r.uniform(-2, 2), r.uniform(0, 1)], lambda x: 2.4 * sin(1.5 * x[0]) + 0.9 * x[1] ** 2 - 1.1 * x[0] * x[1], lambda x: 0.1 + 0.8 * x[2]),
    "regress-periodic-trend": (lambda r: r.uniform(0, 10), lambda x: 0.35 * x + 2 * sin(2.1 * x + 0.6) + 0.9 * sin(6.7 * x + 1.9), lambda x: 0.25),
    "regress-two-decays": (lambda r: r.choice([r.uniform(0, 3), r.uniform(0, 30)]), lambda x: 0.5 + 5 * exp(-x / 0.6) + 3 * exp(-x / 8), lambda x: 0.12),
    "regress-five-features": (five, lambda x: 2 * sin(1.3 * x[0]) + 0.16 * x[1] ** 2 + 0.55 * x[0] * x[3] - 0.12 * x[1] * x[3], lambda x: 0.45),
    "regress-local-bump": (lambda r: r.uniform(-5, 5), lambda x: 0.06 * x * x + 0.15 * x + 3.2 * exp(-((x - 1.7) / 0.55) ** 2), lambda x: 0.2),
    "regress-spatial-surface": (lambda r: [r.uniform(-2, 2), r.uniform(-2, 2)], lambda x: 1.3 * sin(2.2 * x[0]) + 0.5 * x[1] ** 2 + 1.2 * sin(x[0] * x[1]), lambda x: 0.2),
    "regress-mixed-scales": (six, lambda x: 1.8 * log(x[0] / 1000) + 1.6 * sin(5 * x[1]) + 1.5 * (x[2] - 200) / 40 * (2 * x[1] - 1) + 0.1 * x[4], lambda x: 0.4),
    "regress-many-frequencies": (lambda r: r.uniform(0, 12), lambda x: 0.05 * (x - 5) ** 2 + 1.6 * sin(1.3 * x + 0.4) + 1.2 * sin(3.9 * x + 2) + 0.9 * sin(8.3 * x + 1), lambda x: 0.4),
}


def short(v):
    return [short(w) for w in v] if isinstance(v, list) else float(f"{v:.6g}")


def main():
    for k, (name, (make, target, noise)) in enumerate(PROBLEMS.items()):
        r = random.Random(500 + k)
        for file, n in (("files/train.json", 400), ("files/valid.json", 100), ("hidden/test.json", 200)):
            x = [short(make(r)) for _ in range(n)]
            y = [short(target(v) + r.gauss(0, noise(v))) for v in x]
            to = HERE / name / file
            to.parent.mkdir(parents=True, exist_ok=True)
            to.write_text(json.dumps({"x": x, "y": y}) + "\n", encoding="utf-8")
    print(f"{len(PROBLEMS)} problems written")


if __name__ == "__main__":
    main()
