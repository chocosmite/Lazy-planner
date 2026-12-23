#pragma once

#include "model.hpp"

namespace lazy_planner {

class Solver {
public:
    static SolverOutput solve(const ProblemInput& input);
};

}  // namespace lazy_planner
