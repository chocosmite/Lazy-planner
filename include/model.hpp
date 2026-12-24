#pragma once

#include <optional>
#include <string>
#include <vector>

namespace lazy_planner {

constexpr int HORIZON_DAYS = 7;
constexpr int MINUTES_PER_DAY = 1440;
constexpr int HORIZON_MINUTES = HORIZON_DAYS * MINUTES_PER_DAY;  // 10080

enum class PlanningMode {
    Lazy,
    Normal,
    Tryhard
};

enum class Worker {
    Self,
    Human,
    Bot
};

enum class Objective {
    Score,    // maximize score only; hiring is not used
    MinCost,  // maximize score - cost_weight * cost
    Fastest   // maximize score - cost_weight * cost - time_weight * finish_hours
};

enum class SolverStatus {
    Optimal,
    Feasible,
    Infeasible,
    Timeout,
    InvalidInput
};

// Break policy: minimum idle minutes between two consecutive scheduled tasks.
// Applies task-to-task only; busy events are fixed commitments and add no extra buffer.
inline int break_minutes(PlanningMode mode) {
    switch (mode) {
        case PlanningMode::Lazy: return 20;
        case PlanningMode::Normal: return 10;
        case PlanningMode::Tryhard: return 5;
    }
    return 10;
}

inline std::string to_string(PlanningMode mode) {
    switch (mode) {
        case PlanningMode::Lazy: return "lazy";
        case PlanningMode::Normal: return "normal";
        case PlanningMode::Tryhard: return "tryhard";
    }
    return "normal";
}

inline std::string to_string(Worker w) {
    switch (w) {
        case Worker::Self: return "self";
        case Worker::Human: return "human";
        case Worker::Bot: return "bot";
    }
    return "self";
}

inline std::string to_string(Objective o) {
    switch (o) {
        case Objective::Score: return "score";
        case Objective::MinCost: return "min_cost";
        case Objective::Fastest: return "fastest";
    }
    return "score";
}

inline std::string to_string(SolverStatus status) {
    switch (status) {
        case SolverStatus::Optimal: return "OPTIMAL";
        case SolverStatus::Feasible: return "FEASIBLE";
        case SolverStatus::Infeasible: return "INFEASIBLE";
        case SolverStatus::Timeout: return "TIMEOUT";
        case SolverStatus::InvalidInput: return "INVALID_INPUT";
    }
    return "UNKNOWN";
}

struct Interval {
    int start = 0;
    int end = 0;

    int length() const { return end - start; }
    bool overlaps(const Interval& other) const {
        return start < other.end && other.start < end;
    }
};

struct BusyEvent {
    std::string id;
    std::string title;
    std::string type;
    int start = 0;
    int end = 0;
};

struct Task {
    std::string id;
    std::string title;
    int duration_minutes = 0;
    int priority = 1;
    bool mandatory = false;
    std::optional<int> earliest_start;
    std::optional<int> deadline;
    std::vector<std::string> dependencies;
    bool hire_human = false;  // may be delegated to a hired human
    bool hire_bot = false;    // may be delegated to a bot
    bool locked = false;      // pinned to its start time (fixed_start): mandatory, own time, cannot move
};

struct ProblemInput {
    std::string week_start;
    PlanningMode mode = PlanningMode::Normal;
    int mandatory_priority_threshold = 0;  // 0 means disabled; 1-5 promotes tasks with priority >= threshold
    int time_limit_ms = 5000;
    bool use_alns = true;               // improve a time-limited Branch & Bound result with ALNS
    unsigned alns_seed = 12345;
    std::optional<int> break_override;  // explicit break minutes (0-240); replaces the mode preset
    Objective objective = Objective::Score;
    double cost_weight = 0.0;           // score points charged per cost unit
    double time_weight = 0.0;           // score points charged per hour until the last task finishes
    double human_rate = 12.0;           // cost units per hour of hired human work
    double bot_rate = 4.0;              // cost units per hour of bot work
    int max_humans = -1;                // most hired humans working at the same time; -1 = no limit, 0 = none
    int max_bots = -1;                  // same for bots
    std::vector<BusyEvent> busy_events;
    std::vector<Task> tasks;
};

struct ScheduledTask {
    std::string id;
    std::string title;
    int start = 0;
    int end = 0;
    bool mandatory = false;
    int priority = 1;
    double score = 0.0;
    Worker worker = Worker::Self;
    double cost = 0.0;
    // Which hired individual does the task ("human-1", "bot-2"); empty for the user's own tasks. Each individual
    // works on one task at a time, so tasks sharing an id never overlap.
    std::string worker_id;
};

// Summary of one hired individual: their own timeline is the scheduled tasks that carry their id.
struct HiredWorker {
    std::string id;
    Worker type = Worker::Human;
    int tasks = 0;
    int minutes = 0;
    double cost = 0.0;
};

struct UnscheduledTask {
    std::string id;
    std::string title;
    bool mandatory = false;
    int priority = 1;
    std::string reason;
};

struct SolverOutput {
    SolverStatus status = SolverStatus::InvalidInput;
    std::string week_start;
    double score = 0.0;
    double total_cost = 0.0;
    double objective_value = 0.0;
    int finish_minute = 0;      // end of the last scheduled task (self or hired)
    int hired_minutes = 0;
    int break_minutes_used = 0;
    double mandatory_score = 0.0;
    double optional_score = 0.0;
    int total_scheduled_minutes = 0;
    int available_minutes = 0;
    double time_utilization = 0.0;
    long long solver_runtime_ms = 0;
    long long nodes_explored = 0;
    bool mandatory_satisfied = true;
    bool validator_passed = false;
    bool best_effort = false;   // no schedule satisfies every mandatory task: this is the most valuable partial plan
    std::vector<ScheduledTask> scheduled_tasks;
    std::vector<HiredWorker> hired_workers;  // one entry per hired individual, each with its own timeline
    std::vector<UnscheduledTask> unscheduled_tasks;
    std::vector<std::string> errors;
    std::vector<std::string> warnings;
    std::vector<std::string> diagnostics;
};

// Gap actually enforced between consecutive tasks of the user: the explicit override, else the mode preset.
inline int effective_break(const ProblemInput& input) {
    return input.break_override.has_value() ? *input.break_override : break_minutes(input.mode);
}

inline double hire_rate(const ProblemInput& input, Worker w) {
    return w == Worker::Human ? input.human_rate : w == Worker::Bot ? input.bot_rate : 0.0;
}

// Most individuals of this kind that may work at the same time (-1 = no limit).
inline int hire_cap(const ProblemInput& input, Worker w) {
    return w == Worker::Human ? input.max_humans : w == Worker::Bot ? input.max_bots : 0;
}

// A worker kind is usable for a task when the task allows it and the team limit is not zero.
inline bool hire_allowed(const ProblemInput& input, const Task& t, Worker w) {
    if (w == Worker::Human) return t.hire_human && input.max_humans != 0;
    if (w == Worker::Bot) return t.hire_bot && input.max_bots != 0;
    return false;
}

// Cheapest allowed worker for a task; Worker::Self means "cannot be hired".
inline Worker cheapest_hire(const ProblemInput& input, const Task& t) {
    const bool h = hire_allowed(input, t, Worker::Human), b = hire_allowed(input, t, Worker::Bot);
    if (h && b) return input.bot_rate <= input.human_rate ? Worker::Bot : Worker::Human;
    if (b) return Worker::Bot;
    if (h) return Worker::Human;
    return Worker::Self;
}

// The other usable worker kind when a task allows both (the one that is not the cheapest), else Worker::Self.
inline Worker other_hire(const ProblemInput& input, const Task& t) {
    const Worker first = cheapest_hire(input, t);
    if (first == Worker::Self) return Worker::Self;
    const Worker second = first == Worker::Human ? Worker::Bot : Worker::Human;
    return hire_allowed(input, t, second) ? second : Worker::Self;
}

}  // namespace lazy_planner
