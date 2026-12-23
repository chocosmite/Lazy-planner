#include "score_engine.hpp"

#include <cmath>

namespace lazy_planner {

double ScoreEngine::task_score(int priority, int duration_minutes) {
    if (priority <= 0 || duration_minutes <= 0) return 0.0;
    return static_cast<double>(priority) * std::sqrt(static_cast<double>(duration_minutes) / 30.0);
}

}  // namespace lazy_planner
