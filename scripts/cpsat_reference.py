"""Reference model for the Lazy Planner problem in Google OR-Tools CP-SAT.

TEST/BENCHMARK ONLY. The product solver is custom C++17 and never calls this. Reads one JSON request on stdin:
  {"instance": <solver input>, "objective": "score|min_cost|fastest", "time_limit_s": 5, "workers": 1}
and prints {status, objective, bound, scheduled, hired, finish, runtime_s}. The objective is recomputed in floating
point from the chosen schedule, with the same formula as the C++ solver:
  score - cost_weight * cost - time_weight * finish_hours,   score_i = priority * sqrt(duration / 30).
"""
import json, math, sys
from datetime import datetime
from ortools.sat.python import cp_model

H = 7 * 1440
WEIGHTS = {"score": (0.0, 0.0), "min_cost": (0.5, 0.0), "fastest": (0.05, 1.0)}
GAPS = {"lazy": 20, "normal": 10, "tryhard": 5}
SCALE = 10000


def minutes(week_start, stamp):
    a = datetime.fromisoformat(week_start + "T00:00")
    b = datetime.fromisoformat(stamp)
    return int((b - a).total_seconds() // 60)


def main():
    req = json.load(sys.stdin)
    inst, objective = req["instance"], req["objective"]
    cw, tw = WEIGHTS[objective]
    rates = {"human": inst.get("human_rate", 12.0), "bot": inst.get("bot_rate", 4.0)}
    gap = inst.get("break_minutes", GAPS[inst.get("mode", "normal")])
    can_hire = objective != "score"
    ws = inst["week_start"]
    tasks = inst["tasks"]
    m = cp_model.CpModel()

    busy = []
    for i, b in enumerate(inst["busy_events"]):
        s, e = max(0, minutes(ws, b["start"])), min(H, minutes(ws, b["end"]))
        if e > s:
            busy.append(m.NewFixedSizeIntervalVar(s, e - s, f"busy{i}"))

    own_d, own_g = list(busy), []
    pres, start, mode_vars = {}, {}, {}
    finish = m.NewIntVar(0, H, "finish")
    terms = []
    for t in tasks:
        d = t["duration_minutes"]
        es = max(0, minutes(ws, t["earliest_start"])) if t.get("earliest_start") else 0
        dl = min(H, minutes(ws, t["deadline"])) if t.get("deadline") else H
        i = t["id"]
        if es + d > dl:
            lo, hi = 0, 0  # cannot fit anywhere
            if t.get("mandatory"):
                print(json.dumps({"status": "INFEASIBLE"})); return
        s = m.NewIntVar(es, max(es, dl - d), f"s_{i}")
        start[i] = s
        kinds = ["self"] + ([k for k in t.get("hire", []) if k in rates] if can_hire else [])
        mv = {k: m.NewBoolVar(f"{i}_{k}") for k in kinds}
        mode_vars[i] = mv
        p = m.NewBoolVar(f"p_{i}")
        pres[i] = p
        m.Add(sum(mv.values()) == p)
        if es + d > dl:
            m.Add(p == 0)
        if t.get("mandatory"):
            m.Add(p == 1)
        own_d.append(m.NewOptionalFixedSizeIntervalVar(s, d, mv["self"], f"o_{i}"))  # type: ignore
        own_g.append(m.NewOptionalFixedSizeIntervalVar(s, d + gap, mv["self"], f"g_{i}"))
        m.Add(finish >= s + d).OnlyEnforceIf(p)
        score = t["priority"] * math.sqrt(d / 30.0)
        terms.append(round(score * SCALE) * p)
        for k, v in mv.items():
            if k != "self":
                terms.append(-round(cw * rates[k] * d / 60.0 * SCALE) * v)
    m.AddNoOverlap(own_d)
    m.AddNoOverlap(own_g)
    for t in tasks:
        for dep in t.get("dependencies", []):
            if dep in start:
                dd = next(x["duration_minutes"] for x in tasks if x["id"] == dep)
                m.Add(pres[dep] >= pres[t["id"]])
                m.Add(start[dep] + dd <= start[t["id"]]).OnlyEnforceIf(pres[t["id"]])
            else:
                m.Add(pres[t["id"]] == 0)
    if tw:
        terms.append(-round(tw / 60.0 * SCALE) * finish)
    m.Maximize(sum(terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = req.get("time_limit_s", 5)
    solver.parameters.num_workers = req.get("workers", 1)
    solver.parameters.random_seed = 1
    status = solver.Solve(m)
    name = solver.StatusName(status)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        print(json.dumps({"status": name, "runtime_s": solver.WallTime()})); return
    sched, cost, score_sum, fin = [], 0.0, 0.0, 0
    hired = 0
    for t in tasks:
        i = t["id"]
        if not solver.Value(pres[i]):
            continue
        d = t["duration_minutes"]
        who = next(k for k, v in mode_vars[i].items() if solver.Value(v))
        s0 = solver.Value(start[i])
        sched.append({"id": i, "start": s0, "end": s0 + d, "who": who})
        score_sum += t["priority"] * math.sqrt(d / 30.0)
        fin = max(fin, s0 + d)
        if who != "self":
            hired += 1
            cost += rates[who] * d / 60.0
    obj = score_sum - cw * cost - tw * fin / 60.0
    print(json.dumps({"status": name, "objective": obj, "bound": solver.BestObjectiveBound() / SCALE,
                      "scheduled": len(sched), "hired": hired, "cost": cost, "finish": fin,
                      "runtime_s": solver.WallTime(), "plan": sched}))


main()
