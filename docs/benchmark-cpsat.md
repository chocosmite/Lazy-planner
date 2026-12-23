# Comparison with a state-of-the-art solver (Google OR-Tools CP-SAT)

Identical generated weeks (see `scripts/lib/instances.mjs`), normal mode (10 min gap), **5000 ms** wall-clock for every solver, 3 seeds per size. The same objective is computed for both: score − cost weight × cost − finish weight × finish hours (higher is better).
- **Lazy Planner**: the default pipeline (greedy → Branch & Bound → ALNS), single thread, custom C++17.
- **CP-SAT 1 thread / 8 threads**: a reference model with optional intervals (`NoOverlap`), run by `scripts/cpsat_reference.py`. Reference only, never part of the product.
- **Bound** is CP-SAT's best proven upper bound at the deadline; the gap column is how far Lazy Planner's plan is below it (0% would be proven optimal).
- Every CP-SAT plan is re-checked against the hard rules; any violation would be listed below.

## Best score (own time only)

| Tasks | Lazy Planner | CP-SAT 1 thr | CP-SAT 8 thr | vs CP-SAT 1 thr | vs CP-SAT 8 thr | CP-SAT bound | Gap to bound (ours / CP-SAT 8) | Proven optimal (ours / CP-SAT 8) |
|---:|---:|---:|---:|---:|---:|---:|:---:|:---:|
| 20 | 160.3 | 160.3 | 160.3 | +0.0% | +0.0% | 160.3 | 0.0% / 0.0% | 3/3 / 3/3 |
| 30 | 218.5 | 202.3 | 217.3 | +8.0% | +0.6% | 223.6 | 2.3% / 2.8% | 0/3 / 0/3 |
| 45 | 282.5 | 259.0 | 271.1 | +9.0% | +4.2% | 294.0 | 3.9% / 7.8% | 0/3 / 0/3 |
| 60 | 323.4 | 267.3 | 313.8 | +21.0% | +3.0% | 338.7 | 4.5% / 7.4% | 0/3 / 0/3 |

## Minimize cost (hiring)

| Tasks | Lazy Planner | CP-SAT 1 thr | CP-SAT 8 thr | vs CP-SAT 1 thr | vs CP-SAT 8 thr | CP-SAT bound | Gap to bound (ours / CP-SAT 8) | Proven optimal (ours / CP-SAT 8) |
|---:|---:|---:|---:|---:|---:|---:|:---:|:---:|
| 20 | 160.3 | 160.3 | 160.3 | +0.0% | +0.0% | 160.3 | 0.0% / 0.0% | 2/3 / 3/3 |
| 30 | 219.4 | 203.3 | 216.5 | +7.9% | +1.3% | 223.6 | 1.9% / 3.2% | 0/3 / 0/3 |
| 45 | 283.4 | 260.1 | 277.1 | +9.0% | +2.2% | 294.4 | 3.7% / 5.9% | 0/3 / 0/3 |
| 60 | 325.3 | 292.8 | 319.9 | +11.1% | +1.7% | 339.0 | 4.0% / 5.6% | 0/3 / 0/3 |

## Fastest completion (hiring)

| Tasks | Lazy Planner | CP-SAT 1 thr | CP-SAT 8 thr | vs CP-SAT 1 thr | vs CP-SAT 8 thr | CP-SAT bound | Gap to bound (ours / CP-SAT 8) | Proven optimal (ours / CP-SAT 8) |
|---:|---:|---:|---:|---:|---:|---:|:---:|:---:|
| 20 | 100.7 | 49.5 | 100.7 | +103.4% | 0.0% | 100.6 | 0.0% / 0.0% | 0/3 / 3/3 |
| 30 | 144.2 | 74.4 | 143.1 | +93.7% | +0.8% | 214.6 | 32.8% / 33.3% | 0/3 / 0/3 |
| 45 | 197.4 | 109.4 | 160.3 | +80.3% | +23.1% | 300.2 | 34.3% / 46.6% | 0/3 / 0/3 |
| 60 | 246.4 | 196.0 | 179.4 | +25.7% | +37.3% | 338.4 | 27.2% / 47.0% | 0/3 / 0/3 |

All CP-SAT plans passed the hard-rule re-check, so the reference model is equivalent to the product rules.
