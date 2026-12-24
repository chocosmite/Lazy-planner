#include "validator.hpp"

#include "time_engine.hpp"

#include <algorithm>
#include <cmath>
#include <map>
#include <queue>
#include <unordered_map>
#include <unordered_set>

namespace lazy_planner {

namespace {

bool check_dag(const std::vector<Task>& tasks, std::vector<std::string>& errors) {
    std::unordered_map<std::string, size_t> id_to_idx;
    for (size_t i = 0; i < tasks.size(); ++i) {
        id_to_idx[tasks[i].id] = i;
    }

    std::vector<std::vector<size_t>> adj(tasks.size());
    std::vector<int> indegree(tasks.size(), 0);
    bool valid = true;

    for (size_t i = 0; i < tasks.size(); ++i) {
        for (const auto& dep_id : tasks[i].dependencies) {
            if (dep_id == tasks[i].id) {
                errors.push_back("Task '" + tasks[i].id + "' has a self-dependency");
                valid = false;
                continue;
            }
            auto it = id_to_idx.find(dep_id);
            if (it == id_to_idx.end()) {
                errors.push_back("Task '" + tasks[i].id + "' references unknown dependency '" + dep_id + "'");
                valid = false;
                continue;
            }
            adj[it->second].push_back(i);
            indegree[i]++;
        }
    }

    if (!valid) return false;

    std::queue<size_t> q;
    for (size_t i = 0; i < tasks.size(); ++i) {
        if (indegree[i] == 0) q.push(i);
    }

    size_t visited = 0;
    while (!q.empty()) {
        size_t u = q.front();
        q.pop();
        ++visited;
        for (size_t v : adj[u]) {
            if (--indegree[v] == 0) q.push(v);
        }
    }

    if (visited != tasks.size()) {
        errors.push_back("Dependency graph contains a cycle (must be a DAG)");
        return false;
    }
    return true;
}

}  // namespace

bool InputParserAndValidator::parse_and_validate(const JsonValue& root,
                                                 ProblemInput& out,
                                                 std::vector<std::string>& errors,
                                                 std::vector<std::string>& warnings) {
    errors.clear();
    warnings.clear();
    out = ProblemInput{};

    if (!root.is_object()) {
        errors.push_back("Root JSON value must be an object");
        return false;
    }

    // week_start
    const JsonValue* week_start_val = root.find("week_start");
    if (!week_start_val || !week_start_val->is_string()) {
        errors.push_back("Missing or invalid 'week_start' (expected YYYY-MM-DD string)");
        return false;
    }
    out.week_start = week_start_val->as_string();
    Date ws_date;
    if (!TimeEngine::parse_date(out.week_start, ws_date)) {
        errors.push_back("Invalid 'week_start' date format: '" + out.week_start + "' (expected YYYY-MM-DD)");
        return false;
    }

    // mode (optional, default normal)
    if (const JsonValue* mode_val = root.find("mode")) {
        if (!mode_val->is_string()) {
            errors.push_back("'mode' must be a string ('lazy', 'normal', or 'tryhard')");
        } else {
            const std::string& m = mode_val->as_string();
            if (m == "lazy") out.mode = PlanningMode::Lazy;
            else if (m == "normal") out.mode = PlanningMode::Normal;
            else if (m == "tryhard" || m == "hard") out.mode = PlanningMode::Tryhard;
            else errors.push_back("Invalid 'mode': '" + m + "' (expected 'lazy', 'normal', or 'tryhard'/'hard')");
        }
    }

    // break_minutes (optional): explicit gap between consecutive tasks, replaces the mode preset
    if (const JsonValue* br_val = root.find("break_minutes")) {
        if (!br_val->is_null()) {
            if (!br_val->is_int() || br_val->as_int() < 0 || br_val->as_int() > 240) {
                errors.push_back("'break_minutes' must be an integer between 0 and 240");
            } else {
                out.break_override = static_cast<int>(br_val->as_int());
            }
        }
    }

    // alns (optional bool, default true) and seed (optional integer)
    if (const JsonValue* alns_val = root.find("alns")) {
        if (!alns_val->is_bool()) errors.push_back("'alns' must be a boolean");
        else out.use_alns = alns_val->as_bool();
    }
    if (const JsonValue* seed_val = root.find("seed")) {
        if (!seed_val->is_int() || seed_val->as_int() < 0 || seed_val->as_int() > 4294967295LL) {
            errors.push_back("'seed' must be a non-negative integer");
        } else {
            out.alns_seed = static_cast<unsigned>(seed_val->as_int());
        }
    }

    // objective (optional, default score) and its weights
    if (const JsonValue* obj_val = root.find("objective")) {
        if (!obj_val->is_string()) {
            errors.push_back("'objective' must be a string ('score', 'min_cost', or 'fastest')");
        } else {
            const std::string& o = obj_val->as_string();
            if (o == "score") out.objective = Objective::Score;
            else if (o == "min_cost") out.objective = Objective::MinCost;
            else if (o == "fastest") out.objective = Objective::Fastest;
            else errors.push_back("Invalid 'objective': '" + o + "' (expected 'score', 'min_cost', or 'fastest')");
        }
    }
    // Preset weights per objective; explicit values below override them.
    if (out.objective == Objective::MinCost) { out.cost_weight = 0.5; out.time_weight = 0.0; }
    if (out.objective == Objective::Fastest) { out.cost_weight = 0.05; out.time_weight = 1.0; }
    auto read_number = [&](const char* key, double& target, bool allow_zero) {
        const JsonValue* v = root.find(key);
        if (!v || v->is_null()) return;
        if (!v->is_number() || v->as_double() < 0.0 || (!allow_zero && v->as_double() <= 0.0)) {
            errors.push_back(std::string("'") + key + "' must be a " + (allow_zero ? "non-negative" : "positive") + " number");
        } else {
            target = v->as_double();
        }
    };
    read_number("cost_weight", out.cost_weight, true);
    read_number("time_weight", out.time_weight, true);
    if (const JsonValue* rates = root.find("hire_rates")) {
        if (!rates->is_object()) {
            errors.push_back("'hire_rates' must be an object with optional 'human' and 'bot' numbers (cost per hour)");
        } else {
            for (const char* who : {"human", "bot"}) {
                const JsonValue* v = rates->find(who);
                if (!v || v->is_null()) continue;
                if (!v->is_number() || v->as_double() < 0.0) {
                    errors.push_back(std::string("'hire_rates.") + who + "' must be a non-negative number");
                } else {
                    (std::string(who) == "human" ? out.human_rate : out.bot_rate) = v->as_double();
                }
            }
        }
    }

    // hire_limits (optional): the most hired humans / bots that may work at the same time; absent or null = no limit.
    if (const JsonValue* limits = root.find("hire_limits")) {
        if (!limits->is_object()) {
            errors.push_back("'hire_limits' must be an object with optional 'human' and 'bot' integers (0 or more)");
        } else {
            for (const char* who : {"human", "bot"}) {
                const JsonValue* v = limits->find(who);
                if (!v || v->is_null()) continue;
                if (!v->is_int() || v->as_int() < 0 || v->as_int() > 1000) {
                    errors.push_back(std::string("'hire_limits.") + who + "' must be an integer from 0 to 1000");
                } else {
                    (std::string(who) == "human" ? out.max_humans : out.max_bots) = static_cast<int>(v->as_int());
                }
            }
        }
    }

    // mandatory_priority_threshold (optional)
    if (const JsonValue* thresh_val = root.find("mandatory_priority_threshold")) {
        if (!thresh_val->is_int()) {
            errors.push_back("'mandatory_priority_threshold' must be an integer");
        } else {
            int64_t t = thresh_val->as_int();
            if (t < 0 || t > 5) {
                errors.push_back("'mandatory_priority_threshold' must be between 0 and 5");
            } else {
                out.mandatory_priority_threshold = static_cast<int>(t);
            }
        }
    }

    // time_limit_ms (optional)
    if (const JsonValue* tl_val = root.find("time_limit_ms")) {
        if (!tl_val->is_int() || tl_val->as_int() <= 0) {
            errors.push_back("'time_limit_ms' must be a positive integer");
        } else {
            out.time_limit_ms = static_cast<int>(tl_val->as_int());
        }
    }

    // busy_events (optional)
    std::unordered_set<std::string> busy_ids;
    if (const JsonValue* busy_val = root.find("busy_events")) {
        if (!busy_val->is_array()) {
            errors.push_back("'busy_events' must be an array");
        } else {
            const auto& arr = busy_val->as_array();
            for (size_t i = 0; i < arr.size(); ++i) {
                const auto& item = arr[i];
                std::string prefix = "busy_events[" + std::to_string(i) + "]";
                if (!item.is_object()) {
                    errors.push_back(prefix + " must be an object");
                    continue;
                }
                BusyEvent ev;
                const JsonValue* id_v = item.find("id");
                if (!id_v || !id_v->is_string() || id_v->as_string().empty()) {
                    errors.push_back(prefix + " missing or empty 'id'");
                    continue;
                }
                ev.id = id_v->as_string();
                if (!busy_ids.insert(ev.id).second) {
                    errors.push_back("Duplicate busy_event id: '" + ev.id + "'");
                    continue;
                }
                if (const JsonValue* title_v = item.find("title")) {
                    if (!title_v->is_string()) {
                        errors.push_back(prefix + " ('" + ev.id + "') 'title' must be a string");
                    } else {
                        ev.title = title_v->as_string();
                    }
                }
                if (const JsonValue* type_v = item.find("type")) {
                    if (type_v->is_string()) ev.type = type_v->as_string();
                }

                const JsonValue* start_v = item.find("start");
                const JsonValue* end_v = item.find("end");
                if (!start_v || !start_v->is_string() || !end_v || !end_v->is_string()) {
                    errors.push_back(prefix + " ('" + ev.id + "') missing 'start' or 'end' datetime string");
                    continue;
                }
                if (!TimeEngine::parse_datetime_to_minutes(out.week_start, start_v->as_string(), ev.start)) {
                    errors.push_back(prefix + " ('" + ev.id + "') invalid 'start' datetime: '" + start_v->as_string() + "'");
                    continue;
                }
                if (!TimeEngine::parse_datetime_to_minutes(out.week_start, end_v->as_string(), ev.end)) {
                    errors.push_back(prefix + " ('" + ev.id + "') invalid 'end' datetime: '" + end_v->as_string() + "'");
                    continue;
                }
                if (ev.start >= ev.end) {
                    errors.push_back(prefix + " ('" + ev.id + "') must have start < end");
                    continue;
                }
                if (ev.end <= 0 || ev.start >= HORIZON_MINUTES) {
                    warnings.push_back("Busy event '" + ev.id + "' lies completely outside the 7-day horizon and will be ignored");
                } else if (ev.start < 0 || ev.end > HORIZON_MINUTES) {
                    warnings.push_back("Busy event '" + ev.id + "' extends outside the 7-day horizon and will be clipped");
                }
                out.busy_events.push_back(std::move(ev));
            }
        }
    }

    // plan_start (optional): nothing can be scheduled before this moment (re-planning from "now").
    if (const JsonValue* ps_v = root.find("plan_start")) {
        if (!ps_v->is_null()) {
            int ps_min = 0;
            if (!ps_v->is_string() || !TimeEngine::parse_datetime_to_minutes(out.week_start, ps_v->as_string(), ps_min)) {
                errors.push_back("'plan_start' must be a valid datetime string or null");
            } else if (ps_min > 0) {
                BusyEvent past;
                past.id = "plan-start";
                past.title = "Already past";
                past.type = "past";
                past.start = 0;
                past.end = std::min(ps_min, HORIZON_MINUTES);
                out.busy_events.push_back(std::move(past));
                warnings.push_back("Planning starts at '" + ps_v->as_string() + "'; earlier time is treated as unavailable");
            }
        }
    }

    // tasks (required)
    const JsonValue* tasks_val = root.find("tasks");
    if (!tasks_val || !tasks_val->is_array()) {
        errors.push_back("Missing or invalid 'tasks' (expected an array)");
        return false;
    }

    std::unordered_set<std::string> task_ids;
    const auto& tarr = tasks_val->as_array();
    for (size_t i = 0; i < tarr.size(); ++i) {
        const auto& item = tarr[i];
        std::string prefix = "tasks[" + std::to_string(i) + "]";
        if (!item.is_object()) {
            errors.push_back(prefix + " must be an object");
            continue;
        }

        Task t;
        const JsonValue* id_v = item.find("id");
        if (!id_v || !id_v->is_string() || id_v->as_string().empty()) {
            errors.push_back(prefix + " missing or empty 'id'");
            continue;
        }
        t.id = id_v->as_string();
        if (!task_ids.insert(t.id).second) {
            errors.push_back("Duplicate task id: '" + t.id + "'");
            continue;
        }

        if (const JsonValue* title_v = item.find("title")) {
            if (!title_v->is_string()) {
                errors.push_back(prefix + " ('" + t.id + "') 'title' must be a string");
            } else {
                t.title = title_v->as_string();
            }
        }

        const JsonValue* dur_v = item.find("duration_minutes");
        if (!dur_v || !dur_v->is_int() || dur_v->as_int() <= 0) {
            errors.push_back(prefix + " ('" + t.id + "') 'duration_minutes' must be a positive integer");
        } else if (dur_v->as_int() > HORIZON_MINUTES) {
            errors.push_back(prefix + " ('" + t.id + "') 'duration_minutes' exceeds 7-day horizon (10080 minutes)");
        } else {
            t.duration_minutes = static_cast<int>(dur_v->as_int());
        }

        const JsonValue* prio_v = item.find("priority");
        if (!prio_v || !prio_v->is_int() || prio_v->as_int() < 1 || prio_v->as_int() > 5) {
            errors.push_back(prefix + " ('" + t.id + "') 'priority' must be an integer between 1 and 5");
        } else {
            t.priority = static_cast<int>(prio_v->as_int());
        }

        if (const JsonValue* mand_v = item.find("mandatory")) {
            if (!mand_v->is_bool()) {
                errors.push_back(prefix + " ('" + t.id + "') 'mandatory' must be a boolean");
            } else {
                t.mandatory = mand_v->as_bool();
            }
        }
        if (out.mandatory_priority_threshold > 0 && t.priority >= out.mandatory_priority_threshold) {
            t.mandatory = true;
        }

        if (const JsonValue* es_v = item.find("earliest_start")) {
            if (!es_v->is_null()) {
                if (!es_v->is_string()) {
                    errors.push_back(prefix + " ('" + t.id + "') 'earliest_start' must be a datetime string or null");
                } else {
                    int es_min = 0;
                    if (!TimeEngine::parse_datetime_to_minutes(out.week_start, es_v->as_string(), es_min)) {
                        errors.push_back(prefix + " ('" + t.id + "') invalid 'earliest_start' datetime: '" + es_v->as_string() + "'");
                    } else {
                        t.earliest_start = es_min;
                    }
                }
            }
        }

        if (const JsonValue* dl_v = item.find("deadline")) {
            if (!dl_v->is_null()) {
                if (!dl_v->is_string()) {
                    errors.push_back(prefix + " ('" + t.id + "') 'deadline' must be a datetime string or null");
                } else {
                    int dl_min = 0;
                    if (!TimeEngine::parse_datetime_to_minutes(out.week_start, dl_v->as_string(), dl_min)) {
                        errors.push_back(prefix + " ('" + t.id + "') invalid 'deadline' datetime: '" + dl_v->as_string() + "'");
                    } else {
                        t.deadline = dl_min;
                    }
                }
            }
        }

        if (t.earliest_start.has_value() && t.deadline.has_value()) {
            if (*t.earliest_start >= *t.deadline) {
                errors.push_back("Task '" + t.id + "' has earliest_start >= deadline");
            } else if (t.duration_minutes > 0 && (*t.earliest_start + t.duration_minutes > *t.deadline)) {
                errors.push_back("Task '" + t.id + "' cannot fit between earliest_start and deadline (window < duration_minutes)");
            }
        }

        if (const JsonValue* deps_v = item.find("dependencies")) {
            if (!deps_v->is_array()) {
                errors.push_back(prefix + " ('" + t.id + "') 'dependencies' must be an array of strings");
            } else {
                for (const auto& d : deps_v->as_array()) {
                    if (!d.is_string() || d.as_string().empty()) {
                        errors.push_back(prefix + " ('" + t.id + "') dependency entry must be a non-empty string");
                    } else {
                        t.dependencies.push_back(d.as_string());
                    }
                }
            }
        }

        if (const JsonValue* hire_v = item.find("hire")) {
            if (!hire_v->is_null()) {
                if (!hire_v->is_array()) {
                    errors.push_back(prefix + " ('" + t.id + "') 'hire' must be an array of 'human' and/or 'bot'");
                } else {
                    for (const auto& w : hire_v->as_array()) {
                        if (w.is_string() && w.as_string() == "human") t.hire_human = true;
                        else if (w.is_string() && w.as_string() == "bot") t.hire_bot = true;
                        else errors.push_back(prefix + " ('" + t.id + "') 'hire' entries must be 'human' or 'bot'");
                    }
                }
            }
        }

        // fixed_start (optional): pin the task to exactly this start on the user's own time. It becomes mandatory with a
        // window of exactly its duration, so every other rule (busy events, breaks, dependencies) still applies to it.
        if (const JsonValue* fs_v = item.find("fixed_start")) {
            if (!fs_v->is_null()) {
                int fs_min = 0;
                if (!fs_v->is_string() || !TimeEngine::parse_datetime_to_minutes(out.week_start, fs_v->as_string(), fs_min)) {
                    errors.push_back(prefix + " ('" + t.id + "') 'fixed_start' must be a valid datetime string or null");
                } else if (t.duration_minutes > 0) {
                    if (t.earliest_start.has_value() && *t.earliest_start > fs_min)
                        errors.push_back("Task '" + t.id + "' is locked before its earliest_start");
                    if (t.deadline.has_value() && *t.deadline < fs_min + t.duration_minutes)
                        errors.push_back("Task '" + t.id + "' is locked so that it ends after its deadline");
                    t.earliest_start = fs_min;
                    t.deadline = fs_min + t.duration_minutes;
                    t.mandatory = true;
                    t.locked = true;
                    t.hire_human = false;
                    t.hire_bot = false;
                }
            }
        }

        out.tasks.push_back(std::move(t));
    }

    if (errors.empty()) {
        check_dag(out.tasks, errors);
    }

    return errors.empty();
}

bool SolutionValidator::validate(const ProblemInput& input,
                                 const SolverOutput& output,
                                 std::vector<std::string>& errors) {
    errors.clear();

    if (output.status == SolverStatus::InvalidInput) return true;
    // A best-effort plan (INFEASIBLE/TIMEOUT with a schedule) must still respect every hard constraint except
    // "all mandatory tasks present"; without any schedule there is nothing to check.
    const bool best_effort_status = output.status == SolverStatus::Infeasible || output.status == SolverStatus::Timeout;
    if (best_effort_status && output.scheduled_tasks.empty()) return true;

    std::unordered_map<std::string, const Task*> task_map;
    for (const auto& t : input.tasks) {
        task_map[t.id] = &t;
    }

    std::unordered_set<std::string> seen_ids;
    std::vector<Interval> scheduled_intervals;
    std::map<std::string, std::vector<std::pair<std::string, Interval>>> by_worker;
    scheduled_intervals.reserve(output.scheduled_tasks.size());

    for (const auto& st : output.scheduled_tasks) {
        auto it = task_map.find(st.id);
        if (it == task_map.end()) {
            errors.push_back("Validator: scheduled task '" + st.id + "' does not exist in input");
            continue;
        }
        if (!seen_ids.insert(st.id).second) {
            errors.push_back("Validator: task '" + st.id + "' scheduled more than once");
            continue;
        }
        const Task* t = it->second;

        if (st.start < 0 || st.end > HORIZON_MINUTES) {
            errors.push_back("Validator: task '" + st.id + "' [" + std::to_string(st.start) + ", " +
                             std::to_string(st.end) + "] violates 7-day horizon [0, " +
                             std::to_string(HORIZON_MINUTES) + "]");
        }
        if (st.end - st.start != t->duration_minutes) {
            errors.push_back("Validator: task '" + st.id + "' duration mismatch (expected " +
                             std::to_string(t->duration_minutes) + ", got " +
                             std::to_string(st.end - st.start) + ")");
        }
        if (t->earliest_start.has_value() && st.start < *t->earliest_start) {
            errors.push_back("Validator: task '" + st.id + "' starts before earliest_start");
        }
        if (t->deadline.has_value() && st.end > *t->deadline) {
            errors.push_back("Validator: task '" + st.id + "' ends after deadline");
        }

        if (st.worker != Worker::Self) {
            // Hired work runs in parallel: it ignores the user's busy events, breaks and non-overlap rule,
            // but the worker must be allowed for the task and the cost must follow the hourly rate.
            bool allowed = (st.worker == Worker::Human && t->hire_human) || (st.worker == Worker::Bot && t->hire_bot);
            if (!allowed) errors.push_back("Validator: task '" + st.id + "' hired to a worker it does not allow");
            if (input.objective == Objective::Score)
                errors.push_back("Validator: task '" + st.id + "' is hired although the objective does not use hiring");
            double expected = hire_rate(input, st.worker) * t->duration_minutes / 60.0;
            if (std::abs(st.cost - expected) > 1e-6)
                errors.push_back("Validator: task '" + st.id + "' cost does not match rate x duration");
            // Each hired individual has one timeline: the id must name the right kind of worker, and tasks that
            // share an individual must not overlap.
            if (st.worker_id.rfind(std::string(to_string(st.worker)) + "-", 0) != 0)
                errors.push_back("Validator: hired task '" + st.id + "' has no valid worker id");
            else {
                auto& list = by_worker[st.worker_id];
                for (const auto& other : list)
                    if (Interval{st.start, st.end}.overlaps(other.second))
                        errors.push_back("Validator: worker '" + st.worker_id + "' is double-booked on '" + st.id + "' and '" + other.first + "'");
                list.emplace_back(st.id, Interval{st.start, st.end});
            }
            continue;
        }
        if (std::abs(st.cost) > 1e-9) errors.push_back("Validator: self task '" + st.id + "' must not carry a cost");

        Interval iv{st.start, st.end};
        for (const auto& ev : input.busy_events) {
            int bs = std::max(0, ev.start);
            int be = std::min(HORIZON_MINUTES, ev.end);
            if (bs < be && iv.overlaps(Interval{bs, be})) {
                errors.push_back("Validator: task '" + st.id + "' overlaps busy event '" + ev.id + "'");
            }
        }
        scheduled_intervals.push_back(iv);
    }

    // The team limit: no more individuals of a kind than allowed (tasks sharing an individual were checked above).
    for (Worker kind : {Worker::Human, Worker::Bot}) {
        const int cap = hire_cap(input, kind);
        if (cap < 0) continue;
        int distinct = 0;
        for (const auto& entry : by_worker)
            if (entry.first.rfind(std::string(to_string(kind)) + "-", 0) == 0) ++distinct;
        if (distinct > cap)
            errors.push_back("Validator: " + std::to_string(distinct) + " hired " + to_string(kind) + "(s) used, the limit is " + std::to_string(cap));
    }

    std::sort(scheduled_intervals.begin(), scheduled_intervals.end(), [](const Interval& a, const Interval& b) {
        return a.start < b.start;
    });
    const int gap = effective_break(input);
    for (size_t i = 1; i < scheduled_intervals.size(); ++i) {
        if (scheduled_intervals[i].start < scheduled_intervals[i - 1].end) {
            errors.push_back("Validator: overlapping scheduled tasks detected");
            break;
        }
        if (scheduled_intervals[i].start - scheduled_intervals[i - 1].end < gap) {
            errors.push_back("Validator: break of " + std::to_string(gap) + " min between consecutive tasks is violated");
            break;
        }
    }

    // Dependencies: a scheduled task needs every prerequisite scheduled and finished before it starts.
    std::unordered_map<std::string, const ScheduledTask*> sched_map;
    for (const auto& st : output.scheduled_tasks) sched_map[st.id] = &st;
    for (const auto& st : output.scheduled_tasks) {
        auto ti = task_map.find(st.id);
        if (ti == task_map.end()) continue;
        for (const auto& dep_id : ti->second->dependencies) {
            auto di = sched_map.find(dep_id);
            if (di == sched_map.end()) {
                errors.push_back("Validator: task '" + st.id + "' is scheduled but prerequisite '" + dep_id + "' is not");
            } else if (di->second->end > st.start) {
                errors.push_back("Validator: task '" + st.id + "' starts before prerequisite '" + dep_id + "' ends");
            }
        }
    }

    for (const auto& t : input.tasks) {
        if (!best_effort_status && t.mandatory && seen_ids.find(t.id) == seen_ids.end()) {
            errors.push_back("Validator: mandatory task '" + t.id + "' is missing from schedule");
        }
    }

    return errors.empty();
}

}  // namespace lazy_planner
