# Benchmark: greedy vs Branch & Bound vs Branch & Bound + ALNS

Generated weeks (nights busy, about 130% of the free time in tasks, 6% mandatory, 30% with deadlines, 25% with a dependency, half hireable), 4 seeds per size, normal mode (10 min gap).
Every solver run gets the same total budget of **2000 ms**. "Greedy" is the first depth-first dive of the search, "B&B" is the exact search alone (`alns:false`), "B&B + ALNS" is the default pipeline (60% B&B, then ALNS).
Objective value = score − cost weight × cost − finish weight × finish hours (equal to the plain score for "Best score"). Higher is better.

## Best score (own time only)

| Tasks | Greedy | B&B | B&B + ALNS | ALNS vs greedy | ALNS vs B&B | Proven optimal (B&B / +ALNS) | Cost (B&B → +ALNS) | Time ms (B&B / +ALNS) |
|---:|---:|---:|---:|---:|---:|:---:|:---:|:---:|
| 20 | 160.9 | 164.6 | 164.6 | +3.7 (2.3%) | +0.0 (0.0%) | 4/4 · 4/4 | 0.0 → 0.0 | 23 / 16 |
| 30 | 186.5 | 203.9 | 219.4 | +32.9 (17.6%) | +15.5 (7.6%) | 0/4 · 0/4 | 0.0 → 0.0 | 2083 / 2001 |
| 45 | 262.2 | 272.6 | 288.2 | +26.0 (9.9%) | +15.6 (5.7%) | 0/4 · 0/4 | 0.0 → 0.0 | 2108 / 2001 |
| 60 | 281.5 | 288.7 | 308.3 | +26.8 (9.5%) | +19.6 (6.8%) | 0/4 · 0/4 | 0.0 → 0.0 | 2085 / 2001 |
| 80 | 321.8 | 327.9 | 346.1 | +24.3 (7.5%) | +18.2 (5.6%) | 0/4 · 0/4 | 0.0 → 0.0 | 2121 / 2001 |

Average over sizes: greedy 242.6, B&B 251.5, B&B + ALNS 265.3 (ALNS vs greedy 9.4%, vs B&B 5.5%).

## Fastest completion (hiring)

| Tasks | Greedy | B&B | B&B + ALNS | ALNS vs greedy | ALNS vs B&B | Proven optimal (B&B / +ALNS) | Cost (B&B → +ALNS) | Time ms (B&B / +ALNS) |
|---:|---:|---:|---:|---:|---:|:---:|:---:|:---:|
| 20 | 92.6 | 98.7 | 99.3 | +6.7 (7.2%) | +0.5 (0.6%) | 0/4 · 0/4 | 183.8 → 183.8 | 2018 / 2000 |
| 30 | 122.6 | 132.5 | 138.7 | +16.2 (13.2%) | +6.2 (4.7%) | 0/4 · 0/4 | 241.8 → 241.8 | 2015 / 2001 |
| 45 | 174.9 | 198.9 | 207.4 | +32.5 (18.6%) | +8.5 (4.3%) | 0/4 · 0/4 | 233.3 → 228.5 | 2018 / 2001 |
| 60 | 214.9 | 232.5 | 244.6 | +29.7 (13.8%) | +12.1 (5.2%) | 0/4 · 0/4 | 245.0 → 250.5 | 2025 / 2001 |
| 80 | 230.7 | 262.4 | 269.6 | +38.9 (16.9%) | +7.2 (2.7%) | 0/4 · 0/4 | 233.0 → 229.8 | 2019 / 2001 |

Average over sizes: greedy 167.1, B&B 185.0, B&B + ALNS 191.9 (ALNS vs greedy 14.8%, vs B&B 3.7%).

## Minimize cost (hiring)

| Tasks | Greedy | B&B | B&B + ALNS | ALNS vs greedy | ALNS vs B&B | Proven optimal (B&B / +ALNS) | Cost (B&B → +ALNS) | Time ms (B&B / +ALNS) |
|---:|---:|---:|---:|---:|---:|:---:|:---:|:---:|
| 20 | 115.5 | 150.8 | 164.6 | +49.1 (42.5%) | +13.9 (9.2%) | 2/4 · 2/4 | 27.8 → 0.0 | 1013 / 1002 |
| 30 | 162.0 | 171.1 | 220.3 | +58.3 (36.0%) | +49.2 (28.8%) | 0/4 · 0/4 | 101.8 → 0.0 | 2012 / 2000 |
| 45 | 238.7 | 252.5 | 290.2 | +51.5 (21.6%) | +37.7 (14.9%) | 0/4 · 0/4 | 132.5 → 15.5 | 2019 / 2001 |
| 60 | 254.7 | 260.1 | 314.5 | +59.8 (23.5%) | +54.4 (20.9%) | 0/4 · 0/4 | 151.8 → 30.5 | 2024 / 2001 |
| 80 | 298.3 | 310.1 | 345.3 | +47.0 (15.8%) | +35.2 (11.4%) | 0/4 · 0/4 | 131.8 → 40.8 | 2016 / 2002 |

Average over sizes: greedy 213.9, B&B 228.9, B&B + ALNS 267.0 (ALNS vs greedy 24.8%, vs B&B 16.6%).

## Best-effort plans (no schedule can keep every mandatory task)

Own time only (objective "score"). Weeks are generated at about 200% load with 60% mandatory tasks and kept only when the solver reports a best-effort plan (all mandatory tasks cannot fit). Before best-effort mode, every one of these returned **no schedule at all** (0 mandatory kept, score 0).
Order of value: keep as many mandatory tasks (by score) as possible, then fill the rest by score. "Mandatory kept" is the share of the mandatory score that made it into the plan.

The plan is ranked by mandatory score kept first, so that is the headline comparison; total score (mandatory + optional) is shown for reference and can differ in the other direction.

| Tasks | Cases | Mandatory tasks | Mandatory tasks kept (greedy / B&B / +ALNS) | Mandatory score kept (greedy / B&B / +ALNS) | ALNS vs greedy (mandatory score) | ALNS vs B&B (mandatory score) | Total score (greedy / B&B / +ALNS) |
|---:|---:|---:|:---:|:---:|:---:|:---:|:---:|
| 30 | 1 | 23.0 | 20.0 (87%) / 22.0 (96%) / 22.0 (96%) | 175.8 / 198.8 / 198.8 | +23.1 (13.1%) | +0.0 (0.0%) | 201.6 / 198.8 / 205.2 |
| 45 | 4 | 30.0 | 22.3 (74%) / 22.5 (75%) / 24.0 (80%) | 194.7 / 199.1 / 226.4 | +31.7 (16.3%) | +27.3 (13.7%) | 215.6 / 220.0 / 234.6 |
| 60 | 4 | 36.8 | 27.8 (76%) / 28.0 (76%) / 30.3 (82%) | 210.9 / 211.7 / 236.2 | +25.4 (12.0%) | +24.5 (11.6%) | 234.3 / 232.8 / 240.5 |
| 80 | 4 | 52.5 | 37.0 (70%) / 37.3 (71%) / 39.0 (74%) | 242.7 / 244.6 / 275.4 | +32.7 (13.5%) | +30.9 (12.6%) | 252.2 / 253.1 / 278.2 |

Average mandatory score kept over sizes: greedy 206.0, B&B 213.6, B&B + ALNS 234.2 (ALNS vs greedy 13.7%, vs B&B 9.7%). The previous behaviour kept 0 on every one of these weeks.

All schedules passed the independent validator (every hard constraint). In the first three sections every mandatory task was kept; best-effort plans deliberately leave out the mandatory tasks counted above.

