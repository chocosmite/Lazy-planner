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
| 30 | 218.3 | 202.5 | 216.8 | +7.8% | +0.7% | 223.6 | 2.4% / 3.1% | 0/3 / 0/3 |
| 45 | 282.5 | 259.0 | 277.1 | +9.1% | +2.0% | 294.0 | 3.9% / 5.8% | 0/3 / 0/3 |
| 60 | 322.9 | 268.2 | 309.8 | +20.4% | +4.2% | 338.7 | 4.7% / 8.5% | 0/3 / 0/3 |

## Minimize cost (hiring)

| Tasks | Lazy Planner | CP-SAT 1 thr | CP-SAT 8 thr | vs CP-SAT 1 thr | vs CP-SAT 8 thr | CP-SAT bound | Gap to bound (ours / CP-SAT 8) | Proven optimal (ours / CP-SAT 8) |
|---:|---:|---:|---:|---:|---:|---:|:---:|:---:|
| 20 | 160.3 | 160.3 | 160.3 | +0.0% | +0.0% | 160.3 | 0.0% / 0.0% | 3/3 / 3/3 |
| 30 | 218.8 | 203.3 | 217.0 | +7.6% | +0.8% | 223.6 | 2.2% / 3.0% | 0/3 / 0/3 |
| 45 | 283.5 | 260.1 | 280.1 | +9.0% | +1.2% | 294.4 | 3.7% / 4.9% | 0/3 / 0/3 |
| 60 | 325.2 | 297.3 | 316.0 | +9.4% | +2.9% | 339.0 | 4.1% / 6.8% | 0/3 / 0/3 |

## Fastest completion (hiring)

| Tasks | Lazy Planner | CP-SAT 1 thr | CP-SAT 8 thr | vs CP-SAT 1 thr | vs CP-SAT 8 thr | CP-SAT bound | Gap to bound (ours / CP-SAT 8) | Proven optimal (ours / CP-SAT 8) |
|---:|---:|---:|---:|---:|---:|---:|:---:|:---:|
| 20 | 100.7 | 49.5 | 100.7 | +103.4% | 0.0% | 100.6 | 0.0% / 0.0% | 0/3 / 3/3 |
| 30 | 144.3 | 74.4 | 141.0 | +93.9% | +2.4% | 214.8 | 32.8% / 34.4% | 0/3 / 0/3 |
| 45 | 199.6 | 109.4 | 163.8 | +82.3% | +21.8% | 300.2 | 33.5% / 45.4% | 0/3 / 0/3 |
| 60 | 246.4 | 196.0 | 180.7 | +25.7% | +36.4% | 338.4 | 27.2% / 46.6% | 0/3 / 0/3 |

All CP-SAT plans passed the hard-rule re-check, so the reference model is equivalent to the product rules.
