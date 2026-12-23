#pragma once

#include "interval_manager.hpp"

#include <utility>
#include <vector>

namespace lazy_planner {

// One schedulable task, already filtered to those that can individually fit the horizon.
struct SearchTask {
    int duration = 0;
    double score = 0.0;
    int earliest_start = 0;
    int deadline = HORIZON_MINUTES;
    bool required = false;     // mandatory (including tasks promoted by dependency closure)
    std::vector<int> preds;    // indices into the same SearchTask vector
    int hire_worker = 0;       // 0 = cannot be hired, 1 = human, 2 = bot (the cheapest allowed worker)
    double hire_cost = 0.0;    // cost of hiring that worker for the whole task
    int alt_worker = 0;        // the other allowed worker kind when the task allows both (0 = none)
    double alt_cost = 0.0;
};

inline double hire_cost_for(const SearchTask& t, int worker) {
    return worker == t.hire_worker ? t.hire_cost : worker == t.alt_worker ? t.alt_cost : 0.0;
}
inline bool can_hire_with(const SearchTask& t, int worker) {
    return worker != 0 && (worker == t.hire_worker || worker == t.alt_worker);
}

// Hired work of each kind (1 = human, 2 = bot) placed so far. With a team limit of K, a new task may only start where
// fewer than K tasks of that kind overlap it at every moment: that is exactly when K individuals can cover them all.
class HireTimeline {
public:
    // Earliest start >= base for a task of this duration; cap < 0 means no limit. Returns a very large value if cap == 0.
    int earliest(int worker, int base, int duration, int cap) const;
    void add(int worker, int start, int end) { iv_[worker].push_back({start, end}); }
    void remove_last(int worker) { iv_[worker].pop_back(); }

private:
    std::vector<std::pair<int, int>> iv_[3];
};

struct SearchOptions {
    int gap_minutes = 10;       // minimum idle time between two consecutive tasks of the user
    int time_limit_ms = 5000;
    bool hire_enabled = false;  // allow tasks with hire_worker != 0 to be delegated
    double cost_weight = 0.0;   // objective = score - cost_weight * cost - time_weight * finish_hours
    double time_weight = 0.0;
    int max_workers[3] = {-1, -1, -1};  // most hired individuals working at once, per kind (index 1 human, 2 bot); -1 = no limit
};

struct Placement {
    int task = 0;    // index into the SearchTask vector
    int start = 0;
    int worker = 0;  // 0 = the user, otherwise SearchTask::hire_worker
};

struct SearchResult {
    bool found = false;        // a schedule satisfying every required task was found
    bool complete = false;     // search space exhausted (or bound proved) => `found`/`score` is proven optimal
    double score = 0.0;        // objective value of the best schedule (equals the plain score when no weights apply)
    std::vector<Placement> placements;
    long long nodes = 0;
    bool greedy_found = false; // first greedy dive (baseline) reached a valid schedule
    double greedy_score = 0.0;
};

class SearchEngine {
public:
    // Depth-first Branch & Bound over task sequences. See search.cpp for the model and pruning rules.
    static SearchResult run(const std::vector<SearchTask>& tasks, const IntervalManager& busy, const SearchOptions& options);
};

// Objective value of a full set of placements, computed independently of the search (used by ALNS and tests).
double evaluate_placements(const std::vector<SearchTask>& tasks, const std::vector<Placement>& placements,
                           const SearchOptions& options);

}  // namespace lazy_planner
