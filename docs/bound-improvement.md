# Tighter upper bound for Branch & Bound

The Branch & Bound upper bound (`Search::upper_bound` in `src/search.cpp`) was a fractional knapsack over the user's free
minutes. It is now tighter in four ways, all of them valid (they only ever lower the bound):

1. **Hired value is free, the rest needs your time.** A task that can be hired contributes its hired value (score minus
   weighted cost) for free; only the remainder of its score competes for your own time. This matters most for
   *Minimize cost* and *Fastest*, where the old bound counted hireable tasks at full score.
2. **Capacity nested by deadline.** Tasks due by D must fit in the free time before D.
3. **Breaks charged to every task.** Tasks sharing a free window need (tasks − 1) breaks, so
   `Σ(duration + gap) ≤ free minutes + gap × windows`. The tighter of this and the plain bound is used.
4. **A finish-time bound** for the *Fastest* objective: the chosen own time must fit in the free windows, which bounds
   the finish time from below.

## Effect (Branch & Bound alone, 4 s per run, 5 generated weeks per row)

Same instances, same machine, old bound versus new bound (`proven` = the search finished and reported `OPTIMAL`):

| Objective | Tasks | Proven (old → new) | Mean ms (old → new) |
|---|---:|:---:|:---:|
| Fastest | 12 | 1/5 → 5/5 | 3787 → 34 |
| Fastest | 14 | 0/5 → 5/5 | 4023 → 215 |
| Fastest | 16 | 0/5 → 4/5 | 4019 → 1083 |
| Fastest | 18 | 0/5 → 0/5 | 4017 → 4034 |
| Minimize cost | 14 | 4/5 → 5/5 | 805 → 1 |
| Minimize cost | 18 | 3/5 → 4/5 | 1708 → 919 |
| Minimize cost | 22 | 2/5 → 2/5 | 2424 → 2416 |
| Best score | 22 | 5/5 → 5/5 | 745 → 735 |
| Best score | 26 and 30 | 0/5 → 0/5 | about 4100 (unchanged) |

For *Best score* the old bound was already close to what this approach can show, so nothing is gained there, and weeks of
26 or more tasks still end `FEASIBLE` rather than `OPTIMAL` in every objective. The proof rate for larger weeks would
need a different kind of relaxation (for example time-indexed), not a tighter version of this one.

## Correctness check

`tests/test_solver.cpp` (brute-force oracles, hiring and team limits) still passes. In addition, 91 generated weeks of
8 to 22 tasks were solved by both Lazy Planner and CP-SAT; wherever CP-SAT proved the optimum, Lazy Planner never claimed
`OPTIMAL` with a different value and never exceeded it.
