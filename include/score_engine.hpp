#pragma once

namespace lazy_planner {

class ScoreEngine {
public:
    static double task_score(int priority, int duration_minutes);
};

}  // namespace lazy_planner
