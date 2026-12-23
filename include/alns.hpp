#pragma once

#include "search.hpp"

#include <vector>

namespace lazy_planner {

struct AlnsResult {
    std::vector<Placement> placements;  // best schedule found (never worse than the starting one)
    double value = 0.0;                 // its objective value
    double start_value = 0.0;           // objective value of the schedule ALNS started from
    long long iterations = 0;
    long long improvements = 0;         // times a new overall best was found
};

// Adaptive Large Neighborhood Search. Improves a valid schedule by repeatedly destroying a part of it and repairing it,
// choosing the destroy/repair operators adaptively from their past success. It gives no optimality proof.
class Alns {
public:
    static AlnsResult run(const std::vector<SearchTask>& tasks,
                          const IntervalManager& busy,
                          const SearchOptions& options,
                          const std::vector<Placement>& start,
                          int time_limit_ms,
                          unsigned seed);
};

}  // namespace lazy_planner
