#include "scheduler.hpp"

#include "alns.hpp"
#include "dependency_engine.hpp"
#include "interval_manager.hpp"
#include "score_engine.hpp"
#include "search.hpp"
#include "validator.hpp"

#include <algorithm>
#include <chrono>
#include <map>
#include <sstream>

namespace lazy_planner {

namespace {

int effective_es(const Task& t) {
    return std::max(0, t.earliest_start.value_or(0));
}

int effective_dl(const Task& t) {
    return std::min(HORIZON_MINUTES, t.deadline.value_or(HORIZON_MINUTES));
}

// Spreads the user's own tasks across each usable work window (the free stretch between busy events) so the gaps
// grow and the tasks fill the window instead of bunching at its start. Only gaps grow: order, minimum gap,
// deadlines, busy events and dependents' start times are all respected, so the plan stays valid. The final window
// that holds own tasks is left alone, so the finish time (and every objective term) is unchanged.
void spread_in_windows(SolverOutput& out, const ProblemInput& input) {
    const int gap = effective_break(input);
    std::vector<std::pair<int, int>> busy;
    for (const auto& b : input.busy_events) busy.emplace_back(std::max(0, b.start), std::min(HORIZON_MINUTES, b.end));
    std::sort(busy.begin(), busy.end());

    auto window_of = [&](int start, int end) {
        int ws = 0, we = HORIZON_MINUTES;
        for (const auto& b : busy) {
            if (b.second <= start) ws = std::max(ws, b.second);
            else if (b.first >= end) { we = std::min(we, b.first); }
        }
        return std::make_pair(ws, we);
    };

    std::map<std::string, const Task*> task_by_id;
    for (const auto& t : input.tasks) task_by_id[t.id] = &t;

    std::vector<int> own;
    for (size_t i = 0; i < out.scheduled_tasks.size(); ++i)
        if (out.scheduled_tasks[i].worker == Worker::Self) own.push_back(static_cast<int>(i));
    if (own.size() < 2) return;

    std::map<int, std::vector<int>> groups;  // window end -> own tasks (already in start order)
    std::map<int, int> window_start;
    for (int idx : own) {
        const auto& st = out.scheduled_tasks[idx];
        auto w = window_of(st.start, st.end);
        groups[w.second].push_back(idx);
        window_start[w.second] = w.first;
    }
    const int last_window = groups.rbegin()->first;

    for (auto& [wend, members] : groups) {
        if (wend == last_window || members.size() < 2) continue;
        const int n = static_cast<int>(members.size());
        std::vector<int> max_start(n);
        for (int k = n - 1; k >= 0; --k) {
            const auto& st = out.scheduled_tasks[members[k]];
            const int d = st.end - st.start;
            int bound = (k == n - 1) ? wend - d : max_start[k + 1] - gap - d;
            auto it = task_by_id.find(st.id);
            if (it != task_by_id.end()) bound = std::min(bound, effective_dl(*it->second) - d);
            for (const auto& other : out.scheduled_tasks) {
                auto ot = task_by_id.find(other.id);
                if (ot == task_by_id.end()) continue;
                const auto& deps = ot->second->dependencies;
                if (std::find(deps.begin(), deps.end(), st.id) != deps.end()) bound = std::min(bound, other.start - d);
            }
            max_start[k] = std::max(bound, st.start);
        }
        int total = 0;
        for (int idx : members) total += out.scheduled_tasks[idx].end - out.scheduled_tasks[idx].start;
        const int first_start = std::max(window_start[wend], out.scheduled_tasks[members[0]].start);
        const int span = wend - first_start - total;
        const int step = span > 0 ? span / (n - 1) : 0;
        int cursor = first_start, prev_end = 0;
        for (int k = 0; k < n; ++k) {
            auto& st = out.scheduled_tasks[members[k]];
            const int d = st.end - st.start;
            int target = std::min(cursor, max_start[k]);
            target = std::max({target, st.start, k == 0 ? 0 : prev_end + gap});
            target = std::min(target, max_start[k]);
            st.start = target;
            st.end = target + d;
            prev_end = st.end;
            cursor = st.end + std::max(gap, step);
        }
    }
    std::sort(out.scheduled_tasks.begin(), out.scheduled_tasks.end(), [](const ScheduledTask& a, const ScheduledTask& b) {
        if (a.start != b.start) return a.start < b.start;
        return a.id < b.id;
    });
}

bool can_ever_fit_horizon(const Task& t, std::string& reason_out) {
    int es = effective_es(t);
    int dl = effective_dl(t);
    if (dl <= 0 || es >= HORIZON_MINUTES) {
        reason_out = "WINDOW_OUT_OF_HORIZON";
        return false;
    }
    if (es + t.duration_minutes > dl) {
        reason_out = "WINDOW_TOO_SMALL_IN_HORIZON";
        return false;
    }
    return true;
}

std::string fmt2(double v) {
    std::ostringstream oss;
    oss.setf(std::ios::fixed);
    oss.precision(2);
    oss << v;
    return oss.str();
}

void finish(SolverOutput& out, const ProblemInput& input, std::chrono::steady_clock::time_point t_start) {
    std::vector<std::string> val_errors;
    out.validator_passed = SolutionValidator::validate(input, out, val_errors);
    if (!out.validator_passed) {
        for (const auto& e : val_errors) out.errors.push_back(e);
        out.diagnostics.push_back("Internal error: generated schedule failed independent validation.");
    }
    auto t_end = std::chrono::steady_clock::now();
    out.solver_runtime_ms = std::chrono::duration_cast<std::chrono::milliseconds>(t_end - t_start).count();
}

}  // namespace

SolverOutput Solver::solve(const ProblemInput& original) {
    auto t_start = std::chrono::steady_clock::now();

    SolverOutput out;
    out.week_start = original.week_start;

    // Work on a copy: dependency closure may promote prerequisites to mandatory.
    ProblemInput input = original;
    const int n = static_cast<int>(input.tasks.size());

    IntervalManager busy(input.busy_events);
    out.available_minutes = busy.total_available_minutes();

    // 1. Dependency graph + closure.
    DependencyInfo deps = DependencyEngine::build(input.tasks);
    if (!deps.acyclic) {
        out.status = SolverStatus::InvalidInput;
        out.mandatory_satisfied = false;
        out.errors.push_back("Dependency graph contains a cycle (must be a DAG)");
        return out;
    }
    for (const auto& p : DependencyEngine::promote_mandatory_closure(input.tasks, deps)) {
        out.warnings.push_back("Prerequisite promoted to mandatory: " + p);
    }

    out.break_minutes_used = effective_break(input);

    // Hiring is only used by the cost/finish objectives and only for tasks that allow a human or a bot.
    bool hire_enabled = false;
    if (input.objective != Objective::Score) {
        for (const Task& t : input.tasks) if (cheapest_hire(input, t) != Worker::Self) { hire_enabled = true; break; }
    }

    // 2. Tasks that can never be placed, found prerequisites-first so impossibility propagates to dependants.
    std::vector<std::string> impossible(n);
    for (int i : deps.topo) {
        const Task& t = input.tasks[i];
        std::string reason;
        const bool can_hire = hire_enabled && cheapest_hire(input, t) != Worker::Self;
        if (!can_ever_fit_horizon(t, reason)) {
            impossible[i] = reason;
        } else if (!can_hire && !busy.find_earliest_slot(effective_es(t), effective_dl(t), t.duration_minutes)) {
            impossible[i] = t.mandatory ? "NO_FEASIBLE_SLOT_FOR_MANDATORY" : "NO_FEASIBLE_SLOT";
        } else {
            for (int p : deps.preds[i]) {
                if (!impossible[p].empty()) { impossible[i] = "DEPENDENCY_UNSCHEDULABLE"; break; }
            }
        }
    }

    std::vector<int> bad_mandatory;
    for (int i = 0; i < n; ++i) {
        if (input.tasks[i].mandatory && !impossible[i].empty()) bad_mandatory.push_back(i);
    }
    // When no schedule can keep every mandatory task, the solver does not give up: it builds the most valuable
    // plan it can ("best effort") and reports exactly which mandatory tasks had to be left out.
    bool relaxed = !bad_mandatory.empty();
    bool proven_infeasible = relaxed;

    // 3. Branch & Bound (+ ALNS) over the tasks that can individually be placed.
    std::vector<int> to_search;  // search index -> task index
    std::vector<int> search_index(n, -1);
    for (int i = 0; i < n; ++i) {
        if (impossible[i].empty()) { search_index[i] = static_cast<int>(to_search.size()); to_search.push_back(i); }
    }

    double total_real_score = 0.0;
    for (const Task& t : input.tasks) total_real_score += ScoreEngine::task_score(t.priority, t.duration_minutes);

    std::vector<SearchTask> stasks;
    SearchResult sr;
    bool alns_ran = false;
    AlnsResult alns_res;
    double bb_value = 0.0;

    auto run_pipeline = [&](bool relax, int budget_ms) {
        auto p_start = std::chrono::steady_clock::now();
        stasks.clear();
        stasks.reserve(to_search.size());
        for (int i : to_search) {
            const Task& t = input.tasks[i];
            SearchTask st;
            st.duration = t.duration_minutes;
            st.score = ScoreEngine::task_score(t.priority, t.duration_minutes);
            // Relaxed mode: mandatory tasks are no longer hard, but each one is worth more than every optional task
            // together, so the search keeps as many of them as it can before it cares about anything else.
            // A locked task is pinned by the user, so it outranks every ordinary mandatory task.
            if (relax && t.mandatory) st.score += (t.locked ? static_cast<double>(n + 1) : 1.0) * (1.0 + total_real_score);
            st.earliest_start = effective_es(t);
            st.deadline = effective_dl(t);
            st.required = t.mandatory && !relax;
            if (hire_enabled) {
                Worker w = cheapest_hire(input, t);
                st.hire_worker = w == Worker::Human ? 1 : w == Worker::Bot ? 2 : 0;
                st.hire_cost = hire_rate(input, w) * t.duration_minutes / 60.0;
                Worker o = other_hire(input, t);
                st.alt_worker = o == Worker::Human ? 1 : o == Worker::Bot ? 2 : 0;
                st.alt_cost = hire_rate(input, o) * t.duration_minutes / 60.0;
            }
            for (int p : deps.preds[i]) st.preds.push_back(search_index[p]);  // preds are placeable: dependants of impossible tasks are impossible
            stasks.push_back(std::move(st));
        }

        SearchOptions sopt;
        sopt.gap_minutes = effective_break(input);
        sopt.hire_enabled = hire_enabled;
        sopt.cost_weight = input.cost_weight;
        sopt.time_weight = input.time_weight;
        sopt.max_workers[1] = input.max_humans;
        sopt.max_workers[2] = input.max_bots;
        // With ALNS enabled, Branch & Bound keeps 60% of the budget; ALNS spends the rest only if the proof did not finish.
        sopt.time_limit_ms = input.use_alns ? std::max(1, budget_ms * 6 / 10) : budget_ms;

        sr = SearchEngine::run(stasks, busy, sopt);
        out.nodes_explored += sr.nodes;
        bb_value = sr.score;
        alns_ran = false;
        if (sr.found && !sr.complete && input.use_alns && !stasks.empty()) {
            auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - p_start).count();
            int remaining = budget_ms - static_cast<int>(elapsed);
            if (remaining > 20) {
                alns_ran = true;
                alns_res = Alns::run(stasks, busy, sopt, sr.placements, remaining, input.alns_seed);
                if (alns_res.value > sr.score + 1e-9) {
                    sr.placements = alns_res.placements;
                    sr.score = alns_res.value;
                }
            }
        }
    };

    run_pipeline(relaxed, input.time_limit_ms);
    if (!sr.found && !relaxed) {
        // No schedule with every mandatory task was found (proven impossible, or the time limit ran out first).
        proven_infeasible = sr.complete;
        relaxed = true;
        auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t_start).count();
        run_pipeline(true, std::max(300, input.time_limit_ms - static_cast<int>(elapsed)));
    }

    // 4. Build output.
    std::vector<char> scheduled(n, 0);
    for (const auto& pl : sr.placements) {
        int i = to_search[pl.task];
        const Task& t = input.tasks[i];
        scheduled[i] = 1;
        Worker who = pl.worker == 1 ? Worker::Human : pl.worker == 2 ? Worker::Bot : Worker::Self;
        double cost = who == Worker::Self ? 0.0 : hire_rate(input, who) * t.duration_minutes / 60.0;
        out.scheduled_tasks.push_back(ScheduledTask{t.id, t.title, pl.start, pl.start + t.duration_minutes,
                                                    t.mandatory, t.priority,
                                                    ScoreEngine::task_score(t.priority, t.duration_minutes), who, cost, std::string()});
    }
    std::sort(out.scheduled_tasks.begin(), out.scheduled_tasks.end(), [](const ScheduledTask& a, const ScheduledTask& b) {
        if (a.start != b.start) return a.start < b.start;
        return a.id < b.id;
    });
    spread_in_windows(out, input);

    // Hired work is parallel but each individual does one task at a time: give every hired task to the lowest-numbered
    // individual of its type who is free at its start. Sweeping by start time uses the fewest individuals possible
    // (the largest number of hired tasks of one type running at once).
    {
        std::vector<int> lane_end[3];  // index 1 = human, 2 = bot
        std::vector<HiredWorker> workers[3];
        for (auto& st : out.scheduled_tasks) {
            if (st.worker == Worker::Self) continue;
            int type = st.worker == Worker::Human ? 1 : 2;
            auto& ends = lane_end[type];
            size_t lane = 0;
            while (lane < ends.size() && ends[lane] > st.start) ++lane;
            if (lane == ends.size()) {
                ends.push_back(0);
                workers[type].push_back(HiredWorker{std::string(to_string(st.worker)) + "-" + std::to_string(lane + 1), st.worker, 0, 0, 0.0});
            }
            ends[lane] = st.end;
            st.worker_id = workers[type][lane].id;
            workers[type][lane].tasks += 1;
            workers[type][lane].minutes += st.end - st.start;
            workers[type][lane].cost += st.cost;
        }
        for (int type = 1; type <= 2; ++type)
            for (auto& w : workers[type]) out.hired_workers.push_back(std::move(w));
    }

    std::vector<int> dropped_mandatory;
    for (int i = 0; i < n; ++i) {
        if (scheduled[i]) continue;
        const Task& t = input.tasks[i];
        std::string reason = impossible[i];
        if (reason.empty()) {
            if (t.mandatory) reason = "MANDATORY_NOT_FITTED";
            else {
                reason = "NOT_SELECTED";
                for (int p : deps.preds[i]) if (!scheduled[p]) { reason = "DEPENDENCY_NOT_SCHEDULED"; break; }
            }
        }
        if (t.mandatory) dropped_mandatory.push_back(i);
        out.unscheduled_tasks.push_back(UnscheduledTask{t.id, t.title, t.mandatory, t.priority, reason});
    }

    double mand_score = 0.0, opt_score = 0.0;
    int total_mins = 0;
    for (const auto& st : out.scheduled_tasks) {
        if (st.worker == Worker::Self) total_mins += st.end - st.start;  // utilization is the user's own time
        else out.hired_minutes += st.end - st.start;
        out.total_cost += st.cost;
        out.finish_minute = std::max(out.finish_minute, st.end);
        (st.mandatory ? mand_score : opt_score) += st.score;
    }
    out.mandatory_score = mand_score;
    out.optional_score = opt_score;
    out.score = mand_score + opt_score;
    out.objective_value = out.score - input.cost_weight * out.total_cost - input.time_weight * out.finish_minute / 60.0;
    out.total_scheduled_minutes = total_mins;
    out.time_utilization = out.available_minutes > 0
                               ? static_cast<double>(total_mins) / static_cast<double>(out.available_minutes)
                               : 0.0;
    out.mandatory_satisfied = dropped_mandatory.empty();

    if (out.mandatory_satisfied) {
        // OPTIMAL only when the search proved it; a time-limited stop is reported as FEASIBLE.
        out.status = sr.complete ? SolverStatus::Optimal : SolverStatus::Feasible;
    } else {
        // Best-effort plan: INFEASIBLE when it is proven that no schedule keeps every mandatory task, otherwise TIMEOUT.
        out.best_effort = true;
        out.status = proven_infeasible ? SolverStatus::Infeasible : SolverStatus::Timeout;
        int total_mandatory = 0;
        for (const Task& t : input.tasks) if (t.mandatory) ++total_mandatory;
        std::string names;
        for (int i : dropped_mandatory) names += (names.empty() ? "" : ", ") + input.tasks[i].id;
        out.warnings.push_back(
            std::string(proven_infeasible ? "No schedule can satisfy every mandatory task. "
                                           : "The time limit ran out before a schedule with every mandatory task was found. ") +
            "Showing a best-effort plan that keeps " + std::to_string(total_mandatory - static_cast<int>(dropped_mandatory.size())) +
            " of " + std::to_string(total_mandatory) + " mandatory task(s). Left out: " + names + ".");
        out.diagnostics.push_back("Best-effort plan: mandatory tasks were maximized first, then the remaining time was filled by value.");
        for (int i : dropped_mandatory) {
            const std::string& r = impossible[i].empty() ? std::string("MANDATORY_NOT_FITTED") : impossible[i];
            out.diagnostics.push_back("Mandatory task '" + input.tasks[i].id + "' could not be scheduled (" + r + ")");
        }
    }
    out.diagnostics.push_back("Branch & Bound explored " + std::to_string(out.nodes_explored) + " nodes; " +
                              (sr.complete ? (relaxed ? "search completed (best effort proven best possible)."
                                                      : "search completed (optimality proven).")
                                           : "stopped at the time limit (best schedule found so far)."));
    if (alns_ran) {
        std::string numbers = relaxed ? std::string(".")
                                      : std::string(" (objective ") + fmt2(bb_value) + " -> " + fmt2(sr.score) + ").";
        out.diagnostics.push_back("ALNS ran " + std::to_string(alns_res.iterations) + " iterations and found " +
                                  std::to_string(alns_res.improvements) + " improvements" + numbers +
                                  " It gives no optimality proof.");
    }
    if (sr.greedy_found && !relaxed) {
        out.diagnostics.push_back("Greedy baseline objective " + fmt2(sr.greedy_score) + " -> final objective " +
                                  fmt2(out.objective_value) + " (score " + fmt2(out.score) + ").");
    }
    if (hire_enabled) {
        out.diagnostics.push_back("Hiring used for " + std::to_string(std::count_if(out.scheduled_tasks.begin(), out.scheduled_tasks.end(),
                                      [](const ScheduledTask& s) { return s.worker != Worker::Self; })) +
                                  " task(s), total cost " + fmt2(out.total_cost) + ".");
    }

    finish(out, input, t_start);
    return out;
}

}  // namespace lazy_planner
