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
    const std::vector<SearchTask>& T_;
    const IntervalManager& busy_;
    SearchOptions opt_;
    int gap_;
    int n_;
    std::chrono::steady_clock::time_point deadline_;

    std::vector<int> free_prefix_;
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
        std::vector<char> placeable(n_, 0);
        double ub = cur_add_;
        int required_minutes = 0;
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
            placeable[i] = 1;
            if (T_[i].required) {
                ub += T_[i].score;
                if (!hireable(i)) required_minutes += T_[i].duration;
                finish_lb = std::max(finish_lb, T_[i].earliest_start + T_[i].duration);
            } else if (hireable(i)) {
                ub += T_[i].score;  // can be taken without using the user's time; counted at full score (loose, valid)
            }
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

        // Upper bound: required tasks are certain; the user's optional tasks fill the remaining free time
        // fractionally (fractional knapsack by score density). Ignoring breaks and ordering only loosens it.
        int c0 = cursor < 0 ? 0 : std::min(HORIZON_MINUTES, cursor + gap_);
        int capacity = free_prefix_[HORIZON_MINUTES] - free_prefix_[c0] - required_minutes;
        if (capacity < 0) return;
        for (int i : density_order_) {
            if (capacity <= 0) break;
            if (placed_[i] || T_[i].required || !placeable[i] || hireable(i)) continue;
            int take = std::min(capacity, T_[i].duration);
            ub += T_[i].score * static_cast<double>(take) / T_[i].duration;
            capacity -= take;
        }
        ub -= opt_.time_weight * finish_lb / 60.0;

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
