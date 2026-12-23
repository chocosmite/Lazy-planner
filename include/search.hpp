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
};

struct SearchOptions {
    int gap_minutes = 10;       // minimum idle time between two consecutive tasks of the user
    int time_limit_ms = 5000;
    bool hire_enabled = false;  // allow tasks with hire_worker != 0 to be delegated
    double cost_weight = 0.0;   // objective = score - cost_weight * cost - time_weight * finish_hours
    double time_weight = 0.0;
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
