#include "serializer.hpp"

#include "time_engine.hpp"

#include <cmath>

namespace lazy_planner {

namespace {

double round2(double v) {
    return std::round(v * 100.0) / 100.0;
}

}  // namespace



JsonValue Serializer::to_json(const SolverOutput& output) {
    JsonValue root = JsonValue::make_object();
    root.set("status", to_string(output.status));
    root.set("score", round2(output.score));
    root.set("mandatory_score", round2(output.mandatory_score));
    root.set("optional_score", round2(output.optional_score));
    root.set("mandatory_satisfied", output.mandatory_satisfied);
    root.set("validator_passed", output.validator_passed);
    root.set("best_effort", output.best_effort);

    JsonValue sched_arr = JsonValue::make_array();
    for (const auto& st : output.scheduled_tasks) {
        JsonValue item = JsonValue::make_object();
        item.set("id", st.id);
        if (!st.title.empty()) item.set("title", st.title);
        item.set("start", TimeEngine::minutes_to_datetime(output.week_start, st.start));
        item.set("end", TimeEngine::minutes_to_datetime(output.week_start, st.end));
        item.set("duration_minutes", st.end - st.start);
        item.set("priority", st.priority);
        item.set("mandatory", st.mandatory);
        item.set("score", round2(st.score));
        item.set("worker", to_string(st.worker));
        item.set("cost", round2(st.cost));
        if (!st.worker_id.empty()) item.set("worker_id", st.worker_id);
        sched_arr.push_back(std::move(item));
    }
    root.set("scheduled_tasks", std::move(sched_arr));

    JsonValue unsched_arr = JsonValue::make_array();
    for (const auto& ut : output.unscheduled_tasks) {
        JsonValue item = JsonValue::make_object();
        item.set("id", ut.id);
        if (!ut.title.empty()) item.set("title", ut.title);
        item.set("priority", ut.priority);
        item.set("mandatory", ut.mandatory);
        item.set("reason", ut.reason);
        unsched_arr.push_back(std::move(item));
    }
    root.set("unscheduled_tasks", std::move(unsched_arr));

    JsonValue workers_arr = JsonValue::make_array();
    for (const auto& w : output.hired_workers) {
        JsonValue item = JsonValue::make_object();
        item.set("id", w.id);
        item.set("type", to_string(w.type));
        item.set("tasks", w.tasks);
        item.set("minutes", w.minutes);
        item.set("cost", round2(w.cost));
        workers_arr.push_back(std::move(item));
    }
    root.set("hired_workers", std::move(workers_arr));

    root.set("total_cost", round2(output.total_cost));
    root.set("objective_value", round2(output.objective_value));
    root.set("hired_minutes", output.hired_minutes);
    root.set("finish_minute", output.finish_minute);
    root.set("break_minutes", output.break_minutes_used);
    root.set("total_scheduled_minutes", output.total_scheduled_minutes);
    root.set("available_minutes", output.available_minutes);
    root.set("time_utilization", round2(output.time_utilization));
    root.set("solver_runtime_ms", static_cast<int64_t>(output.solver_runtime_ms));
    root.set("nodes_explored", static_cast<int64_t>(output.nodes_explored));

    if (!output.errors.empty()) {
        JsonValue err_arr = JsonValue::make_array();
        for (const auto& e : output.errors) err_arr.push_back(e);
        root.set("errors", std::move(err_arr));
    }

    if (!output.warnings.empty()) {
        JsonValue warn_arr = JsonValue::make_array();
        for (const auto& w : output.warnings) warn_arr.push_back(w);
        root.set("warnings", std::move(warn_arr));
    }

    if (!output.diagnostics.empty()) {
        JsonValue diag_arr = JsonValue::make_array();
        for (const auto& d : output.diagnostics) diag_arr.push_back(d);
        root.set("diagnostics", std::move(diag_arr));
    }

    return root;
}

std::string Serializer::serialize(const SolverOutput& output, int indent) {
    return to_json(output).dump(indent);
}

}  // namespace lazy_planner
