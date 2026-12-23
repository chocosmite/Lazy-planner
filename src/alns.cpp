#include "alns.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <numeric>
#include <random>

namespace lazy_planner {

namespace {

constexpr double EPS = 1e-9;

struct Dec {
    int task;
    int worker;  // 0 = the user, otherwise the task's hire_worker
};
using Seq = std::vector<Dec>;

struct Eval {
    bool ok = false;
    double value = 0.0;
    std::vector<Placement> placements;
};

class AlnsImpl {
public:
    AlnsImpl(const std::vector<SearchTask>& tasks, const IntervalManager& busy, const SearchOptions& opt, unsigned seed)
        : T_(tasks), busy_(busy), opt_(opt), n_(static_cast<int>(tasks.size())), rng_(seed) {
        succ_.assign(n_, {});
        for (int i = 0; i < n_; ++i)
            for (int p : T_[i].preds) succ_[p].push_back(i);
    }

    AlnsResult run(const std::vector<Placement>& start, int time_limit_ms) {
        using clock = std::chrono::steady_clock;
        const auto t0 = clock::now();
        const auto limit = std::chrono::milliseconds(time_limit_ms);
        auto elapsed_frac = [&]() {
            return std::min(1.0, std::chrono::duration<double>(clock::now() - t0).count() * 1000.0 / std::max(1, time_limit_ms));
        };

        Seq cur;
        for (const auto& p : start) cur.push_back({p.task, p.worker});
        Eval cur_eval = decode(cur);

        AlnsResult res;
        res.placements = start;
        res.value = res.start_value = evaluate_placements(T_, start, opt_);
        if (!cur_eval.ok || n_ == 0) return res;  // not a schedule this decoder reproduces: leave it untouched
        res.value = cur_eval.value;
        res.start_value = cur_eval.value;
        res.placements = cur_eval.placements;

        Seq best = cur;
        double best_val = cur_eval.value;
        double cur_val = cur_eval.value;

        const bool has_hire = opt_.hire_enabled && std::any_of(T_.begin(), T_.end(), [](const SearchTask& t) { return t.hire_worker != 0; });
        const int n_destroy = has_hire ? 5 : 4;
        const int n_repair = 3;
        std::vector<double> dw(n_destroy, 1.0), rw(n_repair, 1.0);
        std::vector<double> dscore(n_destroy, 0.0), rscore(n_repair, 0.0);
        std::vector<int> duse(n_destroy, 0), ruse(n_repair, 0);
        const double temp0 = std::max(0.05 * std::abs(cur_val), 0.5);
        const double reaction = 0.3;

        while (clock::now() - t0 < limit) {
            ++res.iterations;
            int d = roulette(dw), r = roulette(rw);
            ++duse[d];
            ++ruse[r];

            Seq partial = destroy(d, cur, cur_eval);
            Seq cand;
            if (!repair(r, partial, cand, t0, limit)) continue;
            Eval ev = decode(cand);
            if (!ev.ok) continue;

            double sigma = 0.0;
            const double temp = temp0 * std::pow(0.001, elapsed_frac());
            if (ev.value > best_val + EPS) {
                best_val = ev.value;
                best = cand;
                ++res.improvements;
                sigma = 33.0;
                cur = cand; cur_eval = ev; cur_val = ev.value;
            } else if (ev.value > cur_val + EPS) {
                sigma = 9.0;
                cur = cand; cur_eval = ev; cur_val = ev.value;
            } else if (ev.value >= cur_val - EPS) {
                cur = cand; cur_eval = ev; cur_val = ev.value;  // equal-value move: drift across the plateau
            } else if (uniform() < std::exp((ev.value - cur_val) / temp)) {
                sigma = 3.0;
                cur = cand; cur_eval = ev; cur_val = ev.value;
            }
            dscore[d] += sigma;
            rscore[r] += sigma;

            if (res.iterations % 40 == 0) {  // end of a segment: move the weights toward what worked
                for (int k = 0; k < n_destroy; ++k) {
                    if (duse[k]) dw[k] = (1 - reaction) * dw[k] + reaction * dscore[k] / duse[k];
                    dw[k] = std::max(dw[k], 0.1);
                    dscore[k] = 0; duse[k] = 0;
                }
                for (int k = 0; k < n_repair; ++k) {
                    if (ruse[k]) rw[k] = (1 - reaction) * rw[k] + reaction * rscore[k] / ruse[k];
                    rw[k] = std::max(rw[k], 0.1);
                    rscore[k] = 0; ruse[k] = 0;
                }
            }
        }

        Eval fin = decode(best);
        if (fin.ok && fin.value >= res.value - EPS) {
            res.placements = fin.placements;
            res.value = fin.value;
        }
        return res;
    }

private:
    const std::vector<SearchTask>& T_;
    const IntervalManager& busy_;
    SearchOptions opt_;
    int n_;
    std::mt19937 rng_;
    std::vector<std::vector<int>> succ_;

    unsigned rnd(unsigned bound) { return bound == 0 ? 0 : static_cast<unsigned>(rng_() % bound); }
    double uniform() { return static_cast<double>(rng_() & 0xFFFFFF) / static_cast<double>(0x1000000); }

    int roulette(const std::vector<double>& w) {
        double total = std::accumulate(w.begin(), w.end(), 0.0);
        double x = uniform() * total;
        for (size_t k = 0; k < w.size(); ++k) {
            x -= w[k];
            if (x <= 0) return static_cast<int>(k);
        }
        return static_cast<int>(w.size()) - 1;
    }

    // Replays a sequence with the same placement rules as the exact search; fails if anything is infeasible.
    Eval decode(const Seq& s) const {
        Eval ev;
        std::vector<int> end(n_, -1);
        HireTimeline hires;
        int cursor = -1, finish = 0, required_in = 0, required_total = 0;
        double score = 0.0, cost = 0.0;
        ev.placements.reserve(s.size());
        for (const auto& d : s) {
            const SearchTask& t = T_[d.task];
            if (end[d.task] >= 0) return ev;  // duplicate
            int ready = 0;
            for (int p : t.preds) {
                if (end[p] < 0) return ev;  // prerequisite not placed before it
                ready = std::max(ready, end[p]);
            }
            int start;
            if (d.worker == 0) {
                int min_start = std::max({t.earliest_start, ready, cursor < 0 ? 0 : cursor + opt_.gap_minutes});
                auto slot = busy_.find_earliest_slot(min_start, t.deadline, t.duration);
                if (!slot) return ev;
                start = *slot;
                cursor = start + t.duration;
            } else {
                if (!opt_.hire_enabled || !can_hire_with(t, d.worker)) return ev;
                start = hires.earliest(d.worker, std::max(t.earliest_start, ready), t.duration, opt_.max_workers[d.worker]);
                if (start + t.duration > t.deadline) return ev;
                hires.add(d.worker, start, start + t.duration);
                cost += hire_cost_for(t, d.worker);
            }
            end[d.task] = start + t.duration;
            finish = std::max(finish, end[d.task]);
            score += t.score;
            if (t.required) ++required_in;
            ev.placements.push_back({d.task, start, d.worker});
        }
        for (const auto& t : T_) if (t.required) ++required_total;
        if (required_in != required_total) return ev;
        ev.ok = true;
        ev.value = score - opt_.cost_weight * cost - opt_.time_weight * finish / 60.0;
        return ev;
    }

    // ---- destroy operators: return the sequence with some tasks (and everything depending on them) removed ----
    Seq destroy(int op, const Seq& cur, const Eval& ev) {
        const int len = static_cast<int>(cur.size());
        std::vector<char> remove(n_, 0);
        if (len > 0) {
            const int hi = std::max(2, std::min(10, len / 4 + 2));
            const int k = 2 + static_cast<int>(rnd(static_cast<unsigned>(hi - 1)));  // 2..hi
            switch (op) {
                case 0: {  // random removal
                    for (int c = 0; c < k; ++c) remove[cur[rnd(len)].task] = 1;
                    break;
                }
                case 1: {  // time window: everything the user (or a hire) does around a random moment
                    const Placement& center = ev.placements[rnd(len)];
                    const int half = 120 + static_cast<int>(rnd(360));
                    for (const auto& p : ev.placements)
                        if (p.start < center.start + half && p.start + T_[p.task].duration > center.start - half) remove[p.task] = 1;
                    break;
                }
                case 2: {  // lowest value density, with noise
                    std::vector<std::pair<double, int>> order;
                    for (const auto& d : cur)
                        order.push_back({T_[d.task].score / T_[d.task].duration * (0.7 + 0.6 * uniform()), d.task});
                    std::sort(order.begin(), order.end());
                    for (int c = 0; c < std::min<int>(k, static_cast<int>(order.size())); ++c) remove[order[c].second] = 1;
                    break;
                }
                case 3: {  // related: a random task plus the ones starting closest to it
                    const Placement& center = ev.placements[rnd(len)];
                    std::vector<std::pair<int, int>> order;
                    for (const auto& p : ev.placements) order.push_back({std::abs(p.start - center.start), p.task});
                    std::sort(order.begin(), order.end());
                    for (int c = 0; c < std::min<int>(k, static_cast<int>(order.size())); ++c) remove[order[c].second] = 1;
                    break;
                }
                default: {  // hired tasks: release some delegations so they can be done differently
                    std::vector<int> hired;
                    for (const auto& d : cur) if (d.worker != 0) hired.push_back(d.task);
                    if (hired.empty()) { remove[cur[rnd(len)].task] = 1; break; }
                    const int m = 1 + static_cast<int>(rnd(static_cast<unsigned>(hired.size())));
                    for (int c = 0; c < m; ++c) remove[hired[rnd(static_cast<unsigned>(hired.size()))]] = 1;
                    break;
                }
            }
        }
        Seq out;
        out.reserve(cur.size());
        for (const auto& d : cur) {
            bool drop = remove[d.task];
            if (!drop) for (int p : T_[d.task].preds) if (remove[p]) { drop = true; break; }  // sequence is topological
            if (drop) remove[d.task] = 1; else out.push_back(d);
        }
        return out;
    }

    // ---- repair operators ----
    struct Insertion {
        bool ok = false;
        int pos = 0;
        int worker = 0;
        double value = 0.0;
    };

    Insertion best_insertion(const Seq& seq, int task, double base_value, double* second_value) const {
        const int len = static_cast<int>(seq.size());
        int lo = 0, hi = len;
        for (int idx = 0; idx < len; ++idx) {
            int t = seq[idx].task;
            if (std::find(T_[task].preds.begin(), T_[task].preds.end(), t) != T_[task].preds.end()) lo = std::max(lo, idx + 1);
            if (std::find(succ_[task].begin(), succ_[task].end(), t) != succ_[task].end()) hi = std::min(hi, idx);
        }
        Insertion best;
        double second = -1e300;
        auto consider = [&](int pos, int worker) {
            Seq trial = seq;
            trial.insert(trial.begin() + pos, Dec{task, worker});
            Eval ev = decode_partial(trial);  // mandatory tasks still missing are handled by the repair loop
            if (!ev.ok) return;
            if (!best.ok || ev.value > best.value) {
                if (best.ok) second = std::max(second, best.value);
                best = {true, pos, worker, ev.value};
            } else {
                second = std::max(second, ev.value);
            }
        };
        for (int pos = lo; pos <= hi; ++pos) consider(pos, 0);
        if (opt_.hire_enabled && T_[task].hire_worker != 0 && lo <= hi) {
            consider(lo, T_[task].hire_worker);
            if (T_[task].alt_worker != 0) consider(lo, T_[task].alt_worker);
        }
        (void)base_value;
        if (second_value) *second_value = second;
        return best;
    }

    // Like decode(), but does not require every mandatory task to be present (used while repairing).
    Eval decode_partial(const Seq& s) const {
        Eval ev;
        std::vector<int> end(n_, -1);
        HireTimeline hires;
        int cursor = -1, finish = 0;
        double score = 0.0, cost = 0.0;
        for (const auto& d : s) {
            const SearchTask& t = T_[d.task];
            if (end[d.task] >= 0) return ev;
            int ready = 0;
            for (int p : t.preds) {
                if (end[p] < 0) return ev;
                ready = std::max(ready, end[p]);
            }
            int start;
            if (d.worker == 0) {
                int min_start = std::max({t.earliest_start, ready, cursor < 0 ? 0 : cursor + opt_.gap_minutes});
                auto slot = busy_.find_earliest_slot(min_start, t.deadline, t.duration);
                if (!slot) return ev;
                start = *slot;
                cursor = start + t.duration;
            } else {
                if (!opt_.hire_enabled || !can_hire_with(t, d.worker)) return ev;
                start = hires.earliest(d.worker, std::max(t.earliest_start, ready), t.duration, opt_.max_workers[d.worker]);
                if (start + t.duration > t.deadline) return ev;
                hires.add(d.worker, start, start + t.duration);
                cost += hire_cost_for(t, d.worker);
            }
            end[d.task] = start + t.duration;
            finish = std::max(finish, end[d.task]);
            score += t.score;
        }
        ev.ok = true;
        ev.value = score - opt_.cost_weight * cost - opt_.time_weight * finish / 60.0;
        return ev;
    }

    bool repair(int op, const Seq& partial, Seq& out, std::chrono::steady_clock::time_point t0, std::chrono::milliseconds limit) {
        out = partial;
        std::vector<char> in(n_, 0), tried(n_, 0);
        for (const auto& d : out) in[d.task] = 1;
        double cur_val = decode_partial(out).value;

        for (;;) {
            if (std::chrono::steady_clock::now() - t0 >= limit) return false;
            // Candidates: not scheduled, every prerequisite scheduled. Mandatory ones go first.
            std::vector<int> cands;
            bool any_required = false;
            for (int i = 0; i < n_; ++i) {
                if (in[i] || tried[i]) continue;
                bool ready = true;
                for (int p : T_[i].preds) if (!in[p]) { ready = false; break; }
                if (!ready) continue;
                cands.push_back(i);
                if (T_[i].required) any_required = true;
            }
            if (any_required) cands.erase(std::remove_if(cands.begin(), cands.end(), [&](int i) { return !T_[i].required; }), cands.end());
            if (cands.empty()) break;

            // Choose the order in which candidates are considered.
            if (op == 2) {  // random order
                for (int k = static_cast<int>(cands.size()) - 1; k > 0; --k) std::swap(cands[k], cands[rnd(static_cast<unsigned>(k + 1))]);
            } else {
                std::sort(cands.begin(), cands.end(), [&](int a, int b) {
                    if (T_[a].required != T_[b].required) return T_[a].required;
                    double da = T_[a].score / T_[a].duration, db = T_[b].score / T_[b].duration;
                    return da != db ? da > db : a < b;
                });
            }
            if (cands.size() > 12) cands.resize(12);

            int pick = -1;
            Insertion pick_ins;
            double pick_key = -1e300;
            for (int i : cands) {
                double second = -1e300;
                Insertion ins = best_insertion(out, i, cur_val, &second);
                if (!ins.ok) {
                    if (T_[i].required) return false;  // a mandatory task cannot be re-inserted: this neighbor is dead
                    tried[i] = 1;
                    continue;
                }
                double delta = ins.value - cur_val;
                if (!T_[i].required && delta <= EPS) { tried[i] = 1; continue; }  // not worth it
                double key = delta;
                if (op == 1) key = delta + (second > -1e299 ? (ins.value - second) : 100.0);  // regret-2: what we lose by waiting
                if (op == 2) { pick = i; pick_ins = ins; break; }                               // random: first acceptable
                if (key > pick_key) { pick_key = key; pick = i; pick_ins = ins; }
            }
            if (pick < 0) continue;  // every candidate was rejected this round; loop re-checks the remaining ones
            out.insert(out.begin() + pick_ins.pos, Dec{pick, pick_ins.worker});
            in[pick] = 1;
            cur_val = pick_ins.value;
        }
        return true;
    }
};

}  // namespace

AlnsResult Alns::run(const std::vector<SearchTask>& tasks,
                     const IntervalManager& busy,
                     const SearchOptions& options,
                     const std::vector<Placement>& start,
                     int time_limit_ms,
                     unsigned seed) {
    AlnsImpl impl(tasks, busy, options, seed);
    return impl.run(start, time_limit_ms);
}

}  // namespace lazy_planner
