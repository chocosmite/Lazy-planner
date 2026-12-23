#pragma once

#include "model.hpp"

#include <string>
#include <vector>

namespace lazy_planner {

struct DependencyInfo {
    std::vector<std::vector<int>> preds;  // preds[i] = indices of tasks that must finish before task i
    std::vector<int> topo;                // predecessors-first order; shorter than task count iff a cycle exists
    bool acyclic = true;
};

class DependencyEngine {
public:
    // Unknown IDs are ignored (the input validator rejects them before solving).
    static DependencyInfo build(const std::vector<Task>& tasks);

    // Dependency closure: every prerequisite of a mandatory task becomes mandatory.
    // Returns "pre -> dependant" descriptions of the tasks that were promoted.
    static std::vector<std::string> promote_mandatory_closure(std::vector<Task>& tasks, const DependencyInfo& info);
};

}  // namespace lazy_planner
