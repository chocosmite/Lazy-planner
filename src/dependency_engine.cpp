#include "dependency_engine.hpp"

#include <unordered_map>

namespace lazy_planner {

DependencyInfo DependencyEngine::build(const std::vector<Task>& tasks) {
    const int n = static_cast<int>(tasks.size());
    DependencyInfo info;
    info.preds.assign(n, {});

    std::unordered_map<std::string, int> index;
    for (int i = 0; i < n; ++i) index[tasks[i].id] = i;

    std::vector<std::vector<int>> succs(n);
    std::vector<int> indegree(n, 0);
    for (int i = 0; i < n; ++i) {
        for (const auto& dep_id : tasks[i].dependencies) {
            auto it = index.find(dep_id);
            if (it == index.end() || it->second == i) continue;
            info.preds[i].push_back(it->second);
            succs[it->second].push_back(i);
            ++indegree[i];
        }
    }

    // Kahn's algorithm: repeatedly remove tasks with no unmet prerequisites.
    std::vector<int> queue;
    for (int i = 0; i < n; ++i) if (indegree[i] == 0) queue.push_back(i);
    for (size_t head = 0; head < queue.size(); ++head) {
        int u = queue[head];
        info.topo.push_back(u);
        for (int v : succs[u]) {
            if (--indegree[v] == 0) queue.push_back(v);
        }
    }
    info.acyclic = static_cast<int>(info.topo.size()) == n;
    return info;
}

std::vector<std::string> DependencyEngine::promote_mandatory_closure(std::vector<Task>& tasks,
                                                                     const DependencyInfo& info) {
    std::vector<std::string> promoted;
    // Walk dependants before prerequisites so mandatory status propagates through whole chains.
    for (auto it = info.topo.rbegin(); it != info.topo.rend(); ++it) {
        int i = *it;
        if (!tasks[i].mandatory) continue;
        for (int p : info.preds[i]) {
            if (!tasks[p].mandatory) {
                tasks[p].mandatory = true;
                promoted.push_back(tasks[p].id + " (required by " + tasks[i].id + ")");
            }
        }
    }
    return promoted;
}

}  // namespace lazy_planner
