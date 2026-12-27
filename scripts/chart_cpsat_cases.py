"""Draws docs/img/alns-vs-cpsat.png from docs/cpsat-cases.json (see scripts/collect_cpsat_cases.mjs)."""
import json, sys
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

root = Path(__file__).resolve().parent.parent
data = json.loads((root / "docs" / "cpsat-cases.json").read_text(encoding="utf8"))
recs = [r for r in data["records"] if r["cpsat"] is not None]
sizes = sorted({r["tasks"] for r in recs})
objs = [("score", "Best score"), ("min_cost", "Minimize cost"), ("fastest", "Fastest completion")]
BETTER, TIE, WORSE = "#2a7de1", "#8d96a3", "#e4572e"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10})

fig, axes = plt.subplots(2, 3, figsize=(15, 8.6), gridspec_kw={"height_ratios": [1.15, 1]})
rng = np.random.default_rng(7)
for col, (key, label) in enumerate(objs):
    rs = [r for r in recs if r["objective"] == key]
    ax = axes[0, col]
    ax.axhline(0, color="#444", lw=1)
    wins = ties = losses = 0
    for i, n in enumerate(sizes):
        pts = [r for r in rs if r["tasks"] == n]
        diffs = []
        for r in pts:
            d = (r["ours"] - r["cpsat"]) / abs(r["cpsat"]) * 100
            diffs.append(d)
            colour = TIE if abs(d) < 0.05 else (BETTER if d > 0 else WORSE)
            wins += colour == BETTER; ties += colour == TIE; losses += colour == WORSE
            ax.scatter(i + rng.uniform(-0.18, 0.18), d, s=34, color=colour, alpha=0.85, edgecolor="white", lw=0.6, zorder=3)
        if diffs:
            ax.hlines(np.mean(diffs), i - 0.3, i + 0.3, color="#111", lw=2.2, zorder=4)
    ax.set_xticks(range(len(sizes)), [str(n) for n in sizes])
    ax.set_xlabel("Tasks in the week")
    if col == 0:
        ax.set_ylabel("Lazy Planner vs CP-SAT (%)\n(above 0 = Lazy Planner better)")
    ax.set_title(f"{label}\n{wins} better · {ties} tied · {losses} worse", fontsize=11, fontweight="bold")
    ax.grid(axis="y", color="#e5e7eb", zorder=0)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)

    ax2 = axes[1, col]
    xs = np.array([r["cpsat"] for r in rs]); ys = np.array([r["ours"] for r in rs])
    lo, hi = min(xs.min(), ys.min()), max(xs.max(), ys.max())
    pad = (hi - lo) * 0.04
    ax2.plot([lo - pad, hi + pad], [lo - pad, hi + pad], color="#444", lw=1, zorder=1)
    for r in rs:
        d = (r["ours"] - r["cpsat"]) / abs(r["cpsat"]) * 100
        colour = TIE if abs(d) < 0.05 else (BETTER if d > 0 else WORSE)
        ax2.scatter(r["cpsat"], r["ours"], s=28, color=colour, alpha=0.85, edgecolor="white", lw=0.5, zorder=3)
    ax2.set_xlabel("CP-SAT objective value")
    if col == 0:
        ax2.set_ylabel("Lazy Planner objective value")
    ax2.set_title("Each dot is one week (above the line = Lazy Planner better)", fontsize=9, color="#555")
    ax2.grid(color="#e5e7eb", zorder=0)
    for s in ("top", "right"):
        ax2.spines[s].set_visible(False)

fig.suptitle(
    f"Lazy Planner (greedy → Branch & Bound → ALNS, 1 thread) vs Google CP-SAT ({data['workers']} threads), {data['limitMs']//1000} s each, {len(recs)} generated weeks",
    fontsize=13, fontweight="bold", y=0.995)
fig.text(0.5, 0.005, "Objective = score − cost weight × cost − finish weight × finish hours (higher is better). Black bars in the top row are the mean per size. Blue = Lazy Planner better, grey = within 0.05%, orange = CP-SAT better.",
         ha="center", fontsize=9, color="#555")
fig.tight_layout(rect=(0, 0.02, 1, 0.97))
out = root / "docs" / "img" / "alns-vs-cpsat.png"
fig.savefig(out, dpi=150)
print("saved", out)
