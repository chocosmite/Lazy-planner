#include "search.hpp"

#include <algorithm>
#include <chrono>
#include <numeric>
#include <string>
#include <unordered_map>

namespace lazy_planner {

namespace {

constexpr double EPS = 1e-9;
constexpr size_t MEMO_LIMIT = 2'000'000;
constexpr size_t MEMO_LIMIT_HIRE = 300'000;  // entries also store per-task end times

struct MemoEntry {
    int cursor;
    double add;      // score - cost_weight * cost so far
    int finish;      // latest end of any placed task
    std::vector<int> ends;  // end of every placed task (only kept when hiring is enabled)
};

// Search model
// ------------
// The user's own tasks form a sequence in start-time order: each is placed at the earliest free slot that is
// >= max(earliest_start, previous end + gap, end of every placed prerequisite) and ends by its deadline.
// Hired tasks (human/bot) run in parallel with unlimited capacity: they ignore busy events and breaks and are
// placed at max(earliest_start, end of prerequisites). Left-shifting any feasible schedule into this form never
// hurts, so the DFS below is exhaustive.
//
// Objective (maximized): score - cost_weight * cost - time_weight * finish_hours, finish = latest end of any task.
class Search {
public:
    Search(const std::vector<SearchTask>& tasks, const IntervalManager& busy, const SearchOptions& opt)
        : T_(tasks), busy_(busy), opt_(opt), gap_(opt.gap_minutes), n_(static_cast<int>(tasks.size())) {
        deadline_ = std::chrono::steady_clock::now() + std::chrono::milliseconds(opt.time_limit_ms);
        placed_.assign(n_, 0);
        end_.assign(n_, 0);

        free_prefix_.assign(HORIZON_MINUTES + 1, 0);
        std::vector<char> is_busy(HORIZON_MINUTES, 0);
        for (const auto& iv : busy_.busy_intervals())
            for (int m = iv.start; m < iv.end; ++m) is_busy[m] = 1;
        for (int m = 0; m < HORIZON_MINUTES; ++m) free_prefix_[m + 1] = free_prefix_[m] + (is_busy[m] ? 0 : 1);

        for (int m = 0; m < HORIZON_MINUTES;) {
            if (is_busy[m]) { ++m; continue; }
            int e = m;
            while (e < HORIZON_MINUTES && !is_busy[e]) ++e;
            windows_.push_back({m, e});
            m = e;
        }
        for (int i = 0; i < n_; ++i) levels_.push_back(std::min(HORIZON_MINUTES, T_[i].deadline));
        levels_.push_back(HORIZON_MINUTES);
        std::sort(levels_.begin(), levels_.end());
        levels_.erase(std::unique(levels_.begin(), levels_.end()), levels_.end());
        level_of_.resize(n_);
        for (int i = 0; i < n_; ++i)
            level_of_[i] = static_cast<int>(std::lower_bound(levels_.begin(), levels_.end(), std::min(HORIZON_MINUTES, T_[i].deadline)) - levels_.begin());

        density_order_.resize(n_);
        std::iota(density_order_.begin(), density_order_.end(), 0);
        std::sort(density_order_.begin(), density_order_.end(), [&](int a, int b) {
            double da = T_[a].score / T_[a].duration, db = T_[b].score / T_[b].duration;
            if (da != db) return da > db;
            return a < b;
        });

        for (int i = 0; i < n_; ++i) {
            total_score_ += T_[i].score;
            if (T_[i].required) ++unplaced_required_;
        }
    }

    SearchResult run() {
        dfs(-1);
        SearchResult r;
        r.found = have_best_;
        r.complete = !timed_out_;
        r.score = have_best_ ? best_ : 0.0;
        r.placements = best_path_;
        r.nodes = nodes_;
        r.greedy_found = greedy_found_;
        r.greedy_score = greedy_score_;
        return r;
    }

private:
    struct Item {
        double v;  // extra value when the task takes the user's own time
        double d;  // minutes
        int level;
    };

    const std::vector<SearchTask>& T_;
    const IntervalManager& busy_;
    SearchOptions opt_;
    int gap_;
    int n_;
    std::chrono::steady_clock::time_point deadline_;

    // Scratch buffers for upper_bound (reused to avoid allocating at every node).
    std::vector<Item> sc_items_, sc_req_;
    std::vector<int> sc_wins_, sc_order_;
    std::vector<double> sc_slack_;

    std::vector<int> free_prefix_;
    std::vector<std::pair<int, int>> windows_;  // maximal free stretches between busy events
    std::vector<int> levels_;                   // distinct deadlines (the last is the horizon)
    std::vector<int> level_of_;                 // index into levels_ for each task
    std::vector<int> density_order_;
    std::vector<char> placed_;
    std::vector<int> end_;
    std::vector<Placement> path_;
    HireTimeline hires_;
    int unplaced_required_ = 0;
    double cur_score_ = 0.0;
    double cur_add_ = 0.0;   // score - cost_weight * cost
    int finish_ = 0;
    double total_score_ = 0.0;

    bool have_best_ = false;
    double best_ = 0.0;
    std::vector<Placement> best_path_;
    long long nodes_ = 0;
    bool timed_out_ = false;
    bool proved_ = false;
    bool first_terminal_seen_ = false;
    bool greedy_found_ = false;
    double greedy_score_ = 0.0;

    std::unordered_map<std::string, std::vector<MemoEntry>> memo_;
    size_t memo_size_ = 0;

    double value() const { return cur_add_ - opt_.time_weight * finish_ / 60.0; }

    bool hireable(int i) const { return opt_.hire_enabled && T_[i].hire_worker != 0; }

    // End of the latest placed prerequisite (0 if none placed yet).
    int ready_time(int i) const {
        int r = 0;
        for (int p : T_[i].preds)
            if (placed_[p]) r = std::max(r, end_[p]);
        return r;
    }

    bool self_start(int i, int cursor, int ready, int& start_out) const {
        int min_start = std::max({T_[i].earliest_start, ready, cursor < 0 ? 0 : cursor + gap_});
        auto slot = busy_.find_earliest_slot(min_start, T_[i].deadline, T_[i].duration);
        if (!slot) return false;
        start_out = *slot;
        return true;
    }

    // Earliest start for hiring `worker` (1 human, 2 bot) given the team limit; false if it misses the deadline.
    bool hire_start(int i, int ready, int worker, int& start_out) const {
        if (worker == 0) return false;
        int s = hires_.earliest(worker, std::max(T_[i].earliest_start, ready), T_[i].duration, opt_.max_workers[worker]);
        if (s + T_[i].duration > T_[i].deadline) return false;
        start_out = s;
        return true;
    }

    bool dominated_or_remember(int cursor) {
        std::string key(placed_.begin(), placed_.end());
        auto& entries = memo_[key];
        const bool with_ends = opt_.hire_enabled;
        // Without a team limit, finishing hired work earlier is never worse. With a limit it can be (an earlier
        // interval may block a later hire), so then two states only dominate each other when every end is identical.
        const bool exact_ends = opt_.max_workers[1] >= 0 || opt_.max_workers[2] >= 0;
        auto ends_le = [&](const std::vector<int>& a) {  // a <= current ends, for every placed task
            for (int i = 0; i < n_; ++i)
                if (placed_[i] && (exact_ends ? a[i] != end_[i] : a[i] > end_[i])) return false;
            return true;
        };
        auto cur_le = [&](const MemoEntry& e) {  // current <= e on every dimension
            if (cursor > e.cursor || finish_ > e.finish || cur_add_ < e.add - EPS) return false;
            if (with_ends)
                for (int i = 0; i < n_; ++i)
                    if (placed_[i] && (exact_ends ? end_[i] != e.ends[i] : end_[i] > e.ends[i])) return false;
            return true;
        };
        for (const auto& e : entries) {
            if (e.cursor <= cursor && e.finish <= finish_ && e.add >= cur_add_ - EPS && (!with_ends || ends_le(e.ends))) return true;
        }
        const size_t limit = with_ends ? MEMO_LIMIT_HIRE : MEMO_LIMIT;
        if (memo_size_ < limit) {
            entries.erase(std::remove_if(entries.begin(), entries.end(), cur_le), entries.end());
            entries.push_back({cursor, cur_add_, finish_, with_ends ? end_ : std::vector<int>()});
            ++memo_size_;
        }
        return false;
    }

    // Highest cost-adjusted gain the task can have when it is hired (the cheapest allowed worker).
    double hire_gain(int i) const {
        double c = T_[i].hire_cost;
        if (T_[i].alt_worker != 0) c = std::min(c, T_[i].alt_cost);
        return T_[i].score - opt_.cost_weight * c;
    }

    // Valid upper bound on the objective reachable from this node (false = the branch is infeasible).
    //  * Every task is "free" at its hired value (g) and may gain the rest (score - g) only by using the user's time.
    //  * The user's own time is a fractional knapsack. Capacity is nested by deadline (tasks due by D fit before D), and
    //    one variant also charges the break to every task: tasks sharing a free window need (tasks - 1) breaks, so
    //    sum(d + gap) <= free minutes + gap per window. Both variants are valid; the tighter one is used.
    //  * With a finish-time weight, the finish time is bounded below by how late the chosen own time must run.
    bool upper_bound(int cursor, const std::vector<char>& placeable, int finish_lb, double& out) {
        const int K = static_cast<int>(levels_.size());
        const int c0 = cursor < 0 ? 0 : std::min(HORIZON_MINUTES, cursor + gap_);
        double base = cur_add_;
        std::vector<Item>& items = sc_items_;
        std::vector<Item>& required_own = sc_req_;
        items.clear();
        required_own.clear();
        for (int i = 0; i < n_; ++i) {
            if (placed_[i] || !placeable[i]) continue;
            const bool so = placeable[i] & 1, ho = placeable[i] & 2;
            const double score = T_[i].score;
            if (T_[i].required) {
                if (!ho) {
                    base += score;
                    required_own.push_back({score, static_cast<double>(T_[i].duration), level_of_[i]});
                } else {
                    const double g = hire_gain(i);
                    base += g;
                    if (so && score - g > EPS) items.push_back({score - g, static_cast<double>(T_[i].duration), level_of_[i]});
                }
            } else {
                const double g = ho ? std::max(0.0, hire_gain(i)) : 0.0;
                base += g;
                if (so && score - g > EPS) items.push_back({score - g, static_cast<double>(T_[i].duration), level_of_[i]});
            }
        }
        std::vector<int>& wins = sc_wins_;
        wins.assign(K, 0);
        for (int k = 0; k < K; ++k)
            for (const auto& w : windows_) if (w.second > c0 && w.first < levels_[k]) ++wins[k];

        double best_ub = 1e300;
        for (int variant = 0; variant < 2; ++variant) {
            const double g = variant == 0 ? 0.0 : static_cast<double>(gap_);
            std::vector<double>& slack = sc_slack_;
            slack.resize(K);
            for (int k = 0; k < K; ++k) {
                const int D = levels_[k];
                slack[k] = (D > c0 ? free_prefix_[D] - free_prefix_[c0] : 0) + g * wins[k];
            }
            for (const auto& r : required_own)
                for (int k = r.level; k < K; ++k) slack[k] -= r.d + g;
            for (int k = 0; k < K; ++k) if (slack[k] < -EPS) return false;
            std::vector<int>& order = sc_order_;
            order.resize(items.size());
            std::iota(order.begin(), order.end(), 0);
            std::sort(order.begin(), order.end(), [&](int a, int b) { return items[a].v * (items[b].d + g) > items[b].v * (items[a].d + g); });
            double val = 0.0;
            for (int idx : order) {
                const Item& it = items[idx];
                const double w = it.d + g;
                double take = w;
                for (int k = it.level; k < K; ++k) take = std::min(take, slack[k]);
                if (take <= EPS) continue;
                val += it.v * take / w;
                for (int k = it.level; k < K; ++k) slack[k] -= take;
            }
            best_ub = std::min(best_ub, base + val - opt_.time_weight * finish_lb / 60.0);
        }

        if (opt_.time_weight > 0.0) {
            // Free capacity (break-adjusted) of the free windows after c0, in order.
            std::vector<std::pair<double, double>> win;  // (start, capacity at the window's end, counting breaks)
            std::vector<double> tops, starts;
            double acc = 0.0;
            for (const auto& w : windows_) {
                if (w.second <= c0) continue;
                const double s0 = std::max(w.first, c0);
                tops.push_back(acc + gap_ + (w.second - s0));
                starts.push_back(s0);
                acc = tops.back();
            }
            auto finish_for = [&](double y) {
                if (y <= 1e-9) return 0.0;  // no own time needed
                double prev = 0.0;
                for (size_t j = 0; j < tops.size(); ++j) {
                    if (y <= tops[j] + 1e-9) return starts[j] + std::max(0.0, y - prev - gap_);
                    prev = tops[j];
                }
                return 1e18;
            };
            double Rw = 0.0;
            for (const auto& r : required_own) Rw += r.d + gap_;
            const double total_cap = tops.empty() ? 0.0 : tops.back();
            const double xmax = total_cap - Rw;
            if (xmax < -EPS) return false;
            std::vector<int> order(items.size());
            std::iota(order.begin(), order.end(), 0);
            const double g = static_cast<double>(gap_);
            std::sort(order.begin(), order.end(), [&](int a, int b) { return items[a].v * (items[b].d + g) > items[b].v * (items[a].d + g); });
            std::vector<double> cw{0.0}, cv{0.0};
            for (int idx : order) {
                const double w = items[idx].d + g;
                if (cw.back() >= xmax) break;
                const double take = std::min(w, xmax - cw.back());
                cw.push_back(cw.back() + take);
                cv.push_back(cv.back() + items[idx].v * take / w);
            }
            auto V = [&](double x) {
                size_t j = std::upper_bound(cw.begin(), cw.end(), x) - cw.begin();
                if (j >= cw.size()) return cv.back();
                const double span = cw[j] - cw[j - 1];
                return cv[j - 1] + (span > 0 ? (cv[j] - cv[j - 1]) * (x - cw[j - 1]) / span : 0.0);
            };
            auto eval = [&](double x) {
                x = std::max(0.0, std::min(x, std::min(xmax, cw.back())));
                const double fin = std::max<double>(finish_lb, finish_for(Rw + x));
                return base + V(x) - opt_.time_weight * fin / 60.0;
            };
            double t_ub = eval(0.0);
            for (double x : cw) t_ub = std::max(t_ub, eval(x));
            double prev = 0.0;
            for (size_t j = 0; j < tops.size(); ++j) {
                t_ub = std::max(t_ub, eval(tops[j] - Rw));
                t_ub = std::max(t_ub, eval(prev + gap_ - Rw));
                prev = tops[j];
            }
            best_ub = std::min(best_ub, t_ub);
        }
        out = best_ub;
        return true;
    }

    struct Cand {
        int i;
        int start;
        int worker;
        int rank;       // optional tasks: 0 = free-capacity hire with positive gain, 1 = own time, 2 = hire without gain
        double key;     // larger first inside a rank
    };

    void dfs(int cursor) {
        if (timed_out_ || proved_) return;
        if ((++nodes_ & 255) == 0 && std::chrono::steady_clock::now() > deadline_) {
            timed_out_ = true;
            return;
        }
        if (dominated_or_remember(cursor)) return;

        // A schedule with every required task placed is a complete solution; record it if it improves.
        if (unplaced_required_ == 0) {
            double v = value();
            if (!have_best_ || v > best_ + EPS) {
                have_best_ = true;
                best_ = v;
                best_path_ = path_;
                // Every task scheduled and no penalty at all: nothing can beat the total score.
                if (best_ >= total_score_ - EPS) {
                    proved_ = true;
                    return;
                }
            }
        }

        std::vector<Cand> cands;
        std::vector<char> placeable(n_, 0);  // bit 1: can run on the user's time, bit 2: can be hired
        int finish_lb = finish_;

        for (int i = 0; i < n_; ++i) {
            if (placed_[i]) continue;
            const int ready = ready_time(i);  // lower bound on the start: ignores unplaced prerequisites
            int s = 0, hs = 0, hs2 = 0;
            bool self_ok = self_start(i, cursor, ready, s);
            bool hire1 = hireable(i) && hire_start(i, ready, T_[i].hire_worker, hs);
            // The other kind of worker is only worth a branch when it can start sooner (the first kind is cheapest or full).
            bool hire2 = hireable(i) && T_[i].alt_worker != 0 && hire_start(i, ready, T_[i].alt_worker, hs2) && (!hire1 || hs2 < hs);
            bool hire_ok = hire1 || hire2;
            if (!self_ok && !hire_ok) {
                if (T_[i].required) return;  // a required task can no longer meet its deadline: dead branch
                continue;
            }
            placeable[i] = static_cast<char>((self_ok ? 1 : 0) | (hire_ok ? 2 : 0));
            if (T_[i].required) finish_lb = std::max(finish_lb, T_[i].earliest_start + T_[i].duration);
            bool is_ready = true;
            for (int p : T_[i].preds) if (!placed_[p]) { is_ready = false; break; }
            if (!is_ready) continue;
            if (self_ok) cands.push_back({i, s, 0, 1, T_[i].score / T_[i].duration});
            if (hire1) {
                double gain = T_[i].score - opt_.cost_weight * T_[i].hire_cost;
                cands.push_back({i, hs, T_[i].hire_worker, gain > 0 ? 0 : 2, gain});
            }
            if (hire2) {
                double gain = T_[i].score - opt_.cost_weight * T_[i].alt_cost;
                cands.push_back({i, hs2, T_[i].alt_worker, gain > 0 ? 0 : 2, gain});
            }
        }

        double ub = 0.0;
        if (!upper_bound(cursor, placeable, finish_lb, ub)) return;  // a required task can no longer fit: dead branch

        if (cands.empty()) {
            if (!first_terminal_seen_) {  // the very first dive follows the heuristic order: the greedy baseline
                first_terminal_seen_ = true;
                greedy_found_ = unplaced_required_ == 0;
                greedy_score_ = greedy_found_ ? value() : 0.0;
            }
            return;
        }
        if (have_best_ && ub <= best_ + EPS) return;

        // Branch order: required tasks first (earliest deadline), then optional tasks (free hires, own time, other hires).
        const bool hire_first = opt_.time_weight > 0.0;
        std::sort(cands.begin(), cands.end(), [&](const Cand& a, const Cand& b) {
            const SearchTask &x = T_[a.i], &y = T_[b.i];
            if (x.required != y.required) return x.required;
            if (x.required) {
                if (x.deadline != y.deadline) return x.deadline < y.deadline;
                if (a.i != b.i) return a.i < b.i;
                return hire_first ? a.worker > b.worker : a.worker < b.worker;
            }
            if (a.rank != b.rank) return a.rank < b.rank;
            if (a.key != b.key) return a.key > b.key;
            if (a.i != b.i) return a.i < b.i;
            return a.worker < b.worker;
        });

        for (const Cand& c : cands) {
            const SearchTask& t = T_[c.i];
            const double hire_cost = hire_cost_for(t, c.worker);
            const int old_finish = finish_;
            placed_[c.i] = 1;
            end_[c.i] = c.start + t.duration;
            path_.push_back({c.i, c.start, c.worker});
            if (c.worker != 0) hires_.add(c.worker, c.start, end_[c.i]);
            if (t.required) --unplaced_required_;
            cur_score_ += t.score;
            cur_add_ += t.score - opt_.cost_weight * hire_cost;
            finish_ = std::max(finish_, end_[c.i]);

            dfs(c.worker == 0 ? c.start + t.duration : cursor);

            finish_ = old_finish;
            cur_add_ -= t.score - opt_.cost_weight * hire_cost;
            cur_score_ -= t.score;
            if (t.required) ++unplaced_required_;
            if (c.worker != 0) hires_.remove_last(c.worker);
            path_.pop_back();
            placed_[c.i] = 0;
            if (timed_out_ || proved_) return;
        }
    }
};

}  // namespace

int HireTimeline::earliest(int worker, int base, int duration, int cap) const {
    if (cap < 0) return base;
    if (cap == 0) return HORIZON_MINUTES * 4;
    const auto& iv = iv_[worker];
    std::vector<int> candidates{base};
    for (const auto& x : iv) if (x.second > base) candidates.push_back(x.second);
    std::sort(candidates.begin(), candidates.end());
    for (int s : candidates) {
        const int e = s + duration;
        std::vector<std::pair<int, int>> in_window;
        for (const auto& x : iv) if (x.first < e && x.second > s) in_window.push_back(x);
        // Most tasks of this kind running at the same moment inside the window; a new one needs a free individual.
        int peak = 0;
        auto count_at = [&](int p) {
            int c = 0;
            for (const auto& x : in_window) if (x.first <= p && p < x.second) ++c;
            return c;
        };
        peak = count_at(s);
        for (const auto& x : in_window) if (x.first > s) peak = std::max(peak, count_at(x.first));
        if (peak < cap) return s;
    }
    return HORIZON_MINUTES * 4;  // unreachable: after the last end nothing overlaps
}

SearchResult SearchEngine::run(const std::vector<SearchTask>& tasks, const IntervalManager& busy, const SearchOptions& options) {
    Search s(tasks, busy, options);
    SearchResult r = s.run();
    if (!r.found && tasks.empty()) {  // nothing to schedule is a valid, optimal, empty plan
        r.found = true;
        r.complete = true;
    }
    return r;
}

double evaluate_placements(const std::vector<SearchTask>& tasks, const std::vector<Placement>& placements,
                           const SearchOptions& options) {
    double score = 0.0, cost = 0.0;
    int finish = 0;
    for (const auto& p : placements) {
        const SearchTask& t = tasks[p.task];
        score += t.score;
        if (p.worker != 0) cost += hire_cost_for(t, p.worker);
        finish = std::max(finish, p.start + t.duration);
    }
    return score - options.cost_weight * cost - options.time_weight * finish / 60.0;
}

}  // namespace lazy_planner
