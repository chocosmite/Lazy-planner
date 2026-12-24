#include "alns.hpp"
#include "dependency_engine.hpp"
#include "interval_manager.hpp"
#include "json.hpp"
#include "model.hpp"
#include "scheduler.hpp"
#include "score_engine.hpp"
#include "serializer.hpp"
#include "time_engine.hpp"
#include "validator.hpp"

#include <algorithm>
#include <cmath>
#include <map>
#include <optional>
#include <random>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

using namespace lazy_planner;

namespace {

int tests_run = 0;
int tests_failed = 0;

#define ASSERT_TRUE(cond)                                                                         \
    do {                                                                                          \
        if (!(cond)) {                                                                            \
            std::ostringstream oss;                                                               \
            oss << "Assertion failed: " #cond " at " << __FILE__ << ":" << __LINE__;             \
            throw std::runtime_error(oss.str());                                                  \
        }                                                                                         \
    } while (0)

#define ASSERT_EQ(a, b)                                                                           \
    do {                                                                                          \
        if (!((a) == (b))) {                                                                      \
            std::ostringstream oss;                                                               \
            oss << "Assertion failed: " #a " == " #b " at " << __FILE__ << ":" << __LINE__;      \
            throw std::runtime_error(oss.str());                                                  \
        }                                                                                         \
    } while (0)

#define ASSERT_NEAR(a, b, eps)                                                                    \
    do {                                                                                          \
        if (std::fabs((a) - (b)) > (eps)) {                                                       \
            std::ostringstream oss;                                                               \
            oss << "Assertion failed: |" #a " - " #b "| <= " #eps " at " << __FILE__ << ":"      \
                << __LINE__;                                                                      \
            throw std::runtime_error(oss.str());                                                  \
        }                                                                                         \
    } while (0)

template <typename Fn>
void run_test(const std::string& name, Fn fn) {
    ++tests_run;
    try {
        fn();
        std::cout << "[PASS] " << name << "\n";
    } catch (const std::exception& e) {
        ++tests_failed;
        std::cerr << "[FAIL] " << name << ": " << e.what() << "\n";
    }
}

SolverOutput parse_and_solve(const std::string& json_str) {
    JsonValue root = JsonValue::parse(json_str);
    ProblemInput input;
    std::vector<std::string> errors, warnings;
    if (!InputParserAndValidator::parse_and_validate(root, input, errors, warnings)) {
        SolverOutput out;
        out.status = SolverStatus::InvalidInput;
        out.errors = errors;
        out.warnings = warnings;
        return out;
    }
    return Solver::solve(input);
}

void test_time_engine() {
    Date d;
    ASSERT_TRUE(TimeEngine::parse_date("2024-02-29", d));  // leap year
    ASSERT_TRUE(!TimeEngine::parse_date("2025-02-29", d)); // non-leap year
    ASSERT_TRUE(!TimeEngine::parse_date("2026-13-01", d)); // invalid month

    int mins = 0;
    ASSERT_TRUE(TimeEngine::parse_datetime_to_minutes("2026-12-07", "2026-12-07T00:00", mins));
    ASSERT_EQ(mins, 0);
    ASSERT_TRUE(TimeEngine::parse_datetime_to_minutes("2026-12-07", "2026-12-08T13:30", mins));
    ASSERT_EQ(mins, 1440 + 13 * 60 + 30);
    ASSERT_EQ(TimeEngine::minutes_to_datetime("2026-12-07", mins), "2026-12-08T13:30");

    ASSERT_TRUE(TimeEngine::parse_datetime_to_minutes("2026-12-07", "2026-12-14T00:00", mins));
    ASSERT_EQ(mins, HORIZON_MINUTES);
}

void test_score_formula() {
    ASSERT_NEAR(ScoreEngine::task_score(5, 30), 5.0, 1e-6);
    ASSERT_NEAR(ScoreEngine::task_score(5, 120), 10.0, 1e-6);
    ASSERT_NEAR(ScoreEngine::task_score(3, 60), 3.0 * std::sqrt(2.0), 1e-6);
}

void test_appendix_a() {
    std::string input = R"({
      "week_start": "2026-12-07",
      "mode": "lazy",
      "busy_events": [
        {
          "id": "busy-1",
          "title": "Class",
          "start": "2026-12-07T08:00",
          "end": "2026-12-07T11:00"
        }
      ],
      "tasks": [
        {
          "id": "task-1",
          "title": "Project work",
          "duration_minutes": 120,
          "priority": 5,
          "mandatory": true,
          "earliest_start": "2026-12-07T13:00",
          "deadline": "2026-12-08T18:00",
          "dependencies": []
        }
      ]
    })";
    SolverOutput out = parse_and_solve(input);
    ASSERT_TRUE(out.status == SolverStatus::Optimal);
    ASSERT_TRUE(out.mandatory_satisfied);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 1u);
    ASSERT_EQ(out.scheduled_tasks[0].id, "task-1");
    ASSERT_EQ(TimeEngine::minutes_to_datetime("2026-12-07", out.scheduled_tasks[0].start), "2026-12-07T13:00");
    ASSERT_EQ(TimeEngine::minutes_to_datetime("2026-12-07", out.scheduled_tasks[0].end), "2026-12-07T15:00");
    ASSERT_EQ(out.total_scheduled_minutes, 120);
}

void test_input_validation_errors() {
    // Missing week_start
    ASSERT_TRUE(parse_and_solve(R"({"tasks":[]})").status == SolverStatus::InvalidInput);

    // Negative duration
    ASSERT_TRUE(parse_and_solve(R"({
      "week_start": "2026-12-07",
      "tasks": [{"id":"t1","duration_minutes":-10,"priority":3}]
    })").status == SolverStatus::InvalidInput);

    // Invalid priority
    ASSERT_TRUE(parse_and_solve(R"({
      "week_start": "2026-12-07",
      "tasks": [{"id":"t1","duration_minutes":30,"priority":6}]
    })").status == SolverStatus::InvalidInput);

    // Duplicate task ID
    ASSERT_TRUE(parse_and_solve(R"({
      "week_start": "2026-12-07",
      "tasks": [
        {"id":"t1","duration_minutes":30,"priority":3},
        {"id":"t1","duration_minutes":60,"priority":4}
      ]
    })").status == SolverStatus::InvalidInput);

    // Busy event start >= end
    ASSERT_TRUE(parse_and_solve(R"({
      "week_start": "2026-12-07",
      "busy_events": [{"id":"b1","start":"2026-12-07T10:00","end":"2026-12-07T09:00"}],
      "tasks": []
    })").status == SolverStatus::InvalidInput);

    // earliest_start + duration > deadline
    ASSERT_TRUE(parse_and_solve(R"({
      "week_start": "2026-12-07",
      "tasks": [{
        "id":"t1","duration_minutes":120,"priority":3,
        "earliest_start":"2026-12-07T10:00","deadline":"2026-12-07T11:00"
      }]
    })").status == SolverStatus::InvalidInput);

    // Dependency cycle
    ASSERT_TRUE(parse_and_solve(R"({
      "week_start": "2026-12-07",
      "tasks": [
        {"id":"t1","duration_minutes":30,"priority":3,"dependencies":["t2"]},
        {"id":"t2","duration_minutes":30,"priority":3,"dependencies":["t1"]}
      ]
    })").status == SolverStatus::InvalidInput);
}

void test_adjacent_busy_and_horizon_boundary() {
    std::string input = R"({
      "week_start": "2026-12-07",
      "busy_events": [
        {"id":"b1","start":"2026-12-07T00:00","end":"2026-12-07T08:00"},
        {"id":"b2","start":"2026-12-07T09:00","end":"2026-12-14T00:00"}
      ],
      "tasks": [
        {"id":"t-exact","duration_minutes":60,"priority":5,"mandatory":true}
      ]
    })";
    SolverOutput out = parse_and_solve(input);
    ASSERT_TRUE(out.status == SolverStatus::Optimal);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 1u);
    ASSERT_EQ(out.scheduled_tasks[0].start, 480);
    ASSERT_EQ(out.scheduled_tasks[0].end, 540);
}

void test_mandatory_infeasible() {
    std::string input = R"({
      "week_start": "2026-12-07",
      "busy_events": [
        {"id":"b1","start":"2026-12-07T08:00","end":"2026-12-07T12:00"}
      ],
      "tasks": [
        {
          "id":"m1","duration_minutes":180,"priority":5,"mandatory":true,
          "earliest_start":"2026-12-07T08:00","deadline":"2026-12-07T13:00"
        }
      ]
    })";
    SolverOutput out = parse_and_solve(input);
    ASSERT_TRUE(out.status == SolverStatus::Infeasible);
    ASSERT_TRUE(!out.mandatory_satisfied);
    ASSERT_EQ(out.scheduled_tasks.size(), 0u);
    ASSERT_EQ(out.unscheduled_tasks.size(), 1u);
    ASSERT_EQ(out.unscheduled_tasks[0].id, "m1");
}

void test_optional_selection_competing() {
    // Only 130 minutes free in the entire week [08:00, 10:10] on day 1 (two 60-min tasks + the 10-min normal-mode break fit exactly)
    std::string input = R"({
      "week_start": "2026-12-07",
      "busy_events": [
        {"id":"b1","start":"2026-12-07T00:00","end":"2026-12-07T08:00"},
        {"id":"b2","start":"2026-12-07T10:10","end":"2026-12-14T00:00"}
      ],
      "tasks": [
        {"id":"low","duration_minutes":120,"priority":1,"mandatory":false},
        {"id":"high1","duration_minutes":60,"priority":5,"mandatory":false},
        {"id":"high2","duration_minutes":60,"priority":4,"mandatory":false}
      ]
    })";
    SolverOutput out = parse_and_solve(input);
    ASSERT_TRUE(out.status == SolverStatus::Optimal);  // search completed: proven optimal
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);
    ASSERT_EQ(out.unscheduled_tasks.size(), 1u);
    ASSERT_EQ(out.unscheduled_tasks[0].id, "low");
    ASSERT_EQ(out.unscheduled_tasks[0].reason, "NOT_SELECTED");
}

void test_independent_validator_catches_violations() {
    ProblemInput input;
    input.week_start = "2026-12-07";
    input.busy_events.push_back(BusyEvent{"b1", "Busy", "", 100, 200});
    input.tasks.push_back(Task{"t1", "Task 1", 60, 5, true, std::nullopt, std::nullopt, {}});

    SolverOutput bad;
    bad.status = SolverStatus::Optimal;
    bad.scheduled_tasks.push_back(ScheduledTask{"t1", "Task 1", 150, 210, true, 5, 5.0});

    std::vector<std::string> errors;
    ASSERT_TRUE(!SolutionValidator::validate(input, bad, errors));
    ASSERT_TRUE(!errors.empty());
}

Task make_task(const std::string& id, int dur, int prio, bool mandatory,
               std::optional<int> es = std::nullopt, std::optional<int> dl = std::nullopt,
               std::vector<std::string> deps = {}) {
    return Task{id, id, dur, prio, mandatory, es, dl, std::move(deps)};
}

// Everything is busy except [0, free_end) so tasks must fit in a small window.
std::vector<BusyEvent> only_free_window(int free_end) {
    return {BusyEvent{"wall", "", "", free_end, HORIZON_MINUTES}};
}

void test_break_policy() {
    // 125 free minutes: two 60-min tasks need 130 with the 10-min normal break, so only the better one fits.
    ProblemInput in;
    in.mode = PlanningMode::Normal;
    in.busy_events = only_free_window(125);
    in.tasks = {make_task("a", 60, 5, false), make_task("b", 60, 4, false)};
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.status == SolverStatus::Optimal);
    ASSERT_EQ(out.scheduled_tasks.size(), 1u);
    ASSERT_EQ(out.scheduled_tasks[0].id, "a");
    ASSERT_TRUE(out.validator_passed);

    // Tryhard (5 min) fits both in 125 minutes.
    in.mode = PlanningMode::Tryhard;
    out = Solver::solve(in);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);
    ASSERT_EQ(out.scheduled_tasks[1].start - out.scheduled_tasks[0].end, 5);
    ASSERT_TRUE(out.validator_passed);
}

void test_dependencies() {
    ProblemInput in;
    in.busy_events = only_free_window(600);
    // 'b' has the higher score but needs 'a' first.
    in.tasks = {make_task("a", 30, 1, false), make_task("b", 60, 5, false, std::nullopt, std::nullopt, {"a"})};
    SolverOutput out = Solver::solve(in);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);
    ASSERT_EQ(out.scheduled_tasks[0].id, "a");
    ASSERT_EQ(out.scheduled_tasks[1].id, "b");
    ASSERT_TRUE(out.scheduled_tasks[0].end <= out.scheduled_tasks[1].start);
    ASSERT_TRUE(out.validator_passed);

    // Only 70 free minutes with a 5-min break: a(30)+5+b(60)=95 does not fit, and b cannot run without a.
    in.busy_events = only_free_window(70);
    in.mode = PlanningMode::Tryhard;
    out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    for (const auto& st : out.scheduled_tasks) {
        if (st.id == "b") ASSERT_EQ(out.scheduled_tasks.size(), 2u);  // b only ever appears together with a
    }
}

void test_dependency_closure() {
    ProblemInput in;
    in.busy_events = only_free_window(600);
    in.tasks = {make_task("pre", 30, 1, false), make_task("main", 60, 5, true, std::nullopt, std::nullopt, {"pre"})};
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.mandatory_satisfied);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);
    ASSERT_TRUE(out.scheduled_tasks[0].mandatory);  // promoted by closure
    ASSERT_TRUE(!out.warnings.empty());

    // If the prerequisite cannot fit, the mandatory task is infeasible (not silently dropped).
    in.busy_events = only_free_window(70);
    in.mode = PlanningMode::Lazy;  // 20-min break: 30 + 20 + 60 = 110 > 70
    out = Solver::solve(in);
    ASSERT_TRUE(out.status == SolverStatus::Infeasible);
    ASSERT_TRUE(!out.mandatory_satisfied);
}

void test_dependency_unschedulable() {
    ProblemInput in;
    in.tasks = {make_task("pre", 60, 3, false, 100, 120),  // window smaller than duration
                make_task("dep", 30, 5, false, std::nullopt, std::nullopt, {"pre"})};
    SolverOutput out = Solver::solve(in);
    ASSERT_EQ(out.scheduled_tasks.size(), 0u);
    ASSERT_EQ(out.unscheduled_tasks.size(), 2u);
    bool saw = false;
    for (const auto& u : out.unscheduled_tasks) if (u.id == "dep") saw = (u.reason == "DEPENDENCY_UNSCHEDULABLE");
    ASSERT_TRUE(saw);
}

void test_validator_break_dependency() {
    ProblemInput in;
    in.mode = PlanningMode::Normal;
    in.tasks = {make_task("a", 60, 3, false), make_task("b", 60, 3, false, std::nullopt, std::nullopt, {"a"})};
    std::vector<std::string> errors;

    SolverOutput tight;
    tight.status = SolverStatus::Feasible;
    tight.scheduled_tasks = {ScheduledTask{"a", "a", 0, 60, false, 3, 1}, ScheduledTask{"b", "b", 62, 122, false, 3, 1}};
    ASSERT_TRUE(!SolutionValidator::validate(in, tight, errors));  // 2-minute gap < 10

    SolverOutput wrong_order;
    wrong_order.status = SolverStatus::Feasible;
    wrong_order.scheduled_tasks = {ScheduledTask{"b", "b", 0, 60, false, 3, 1}, ScheduledTask{"a", "a", 100, 160, false, 3, 1}};
    ASSERT_TRUE(!SolutionValidator::validate(in, wrong_order, errors));

    SolverOutput missing_pre;
    missing_pre.status = SolverStatus::Feasible;
    missing_pre.scheduled_tasks = {ScheduledTask{"b", "b", 0, 60, false, 3, 1}};
    ASSERT_TRUE(!SolutionValidator::validate(in, missing_pre, errors));

    SolverOutput good;
    good.status = SolverStatus::Feasible;
    good.scheduled_tasks = {ScheduledTask{"a", "a", 0, 60, false, 3, 1}, ScheduledTask{"b", "b", 70, 130, false, 3, 1}};
    ASSERT_TRUE(SolutionValidator::validate(in, good, errors));
}

void test_time_limit_feasible() {
    // Many optional tasks in a small window: hard to prove optimal in 1 ms. A time-limited stop must be
    // reported FEASIBLE (never OPTIMAL) and still pass the validator.
    ProblemInput in;
    in.time_limit_ms = 1;
    in.busy_events = only_free_window(1500);
    for (int i = 0; i < 40; ++i) in.tasks.push_back(make_task("t" + std::to_string(i), 20 + (i * 7) % 50, 1 + i % 5, false));
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.status == SolverStatus::Feasible || out.status == SolverStatus::Optimal);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_TRUE(out.scheduled_tasks.size() > 0u);
}

// ---- Independent oracle: enumerate every subset and every ordering, placing with a minute-by-minute scan. ----
struct OracleCtx {
    const ProblemInput* in;
    int gap;
    double best = -1.0;
};

int oracle_slot(const ProblemInput& in, int min_start, int dl, int dur) {
    for (int s = min_start; s + dur <= dl; ++s) {
        bool ok = s >= 0;
        for (const auto& b : in.busy_events) {
            if (s < b.end && b.start < s + dur) { ok = false; s = std::max(s, b.end - 1); break; }
        }
        if (ok) return s;
    }
    return -1;
}

void oracle_rec(OracleCtx& c, std::vector<char>& used, int cursor, double score,
                const std::vector<bool>& in_subset, int placed_count, int subset_size) {
    if (placed_count == subset_size) { c.best = std::max(c.best, score); return; }
    const auto& tasks = c.in->tasks;
    for (int i = 0; i < static_cast<int>(tasks.size()); ++i) {
        if (!in_subset[i] || used[i]) continue;
        bool ready = true;
        for (const auto& d : tasks[i].dependencies)
            for (int j = 0; j < static_cast<int>(tasks.size()); ++j)
                if (tasks[j].id == d && !used[j]) ready = false;
        if (!ready) continue;
        int min_start = std::max(tasks[i].earliest_start.value_or(0), cursor < 0 ? 0 : cursor + c.gap);
        int dl = std::min(HORIZON_MINUTES, tasks[i].deadline.value_or(HORIZON_MINUTES));
        int s = oracle_slot(*c.in, min_start, dl, tasks[i].duration_minutes);
        if (s < 0) continue;
        used[i] = 1;
        oracle_rec(c, used, s + tasks[i].duration_minutes,
                   score + ScoreEngine::task_score(tasks[i].priority, tasks[i].duration_minutes), in_subset,
                   placed_count + 1, subset_size);
        used[i] = 0;
    }
}

double oracle_best(const ProblemInput& in) {
    const int n = static_cast<int>(in.tasks.size());
    OracleCtx c{&in, break_minutes(in.mode)};
    for (int mask = 0; mask < (1 << n); ++mask) {
        std::vector<bool> sub(n);
        bool valid = true;
        int size = 0;
        for (int i = 0; i < n; ++i) {
            sub[i] = (mask >> i) & 1;
            if (sub[i]) ++size;
            if (in.tasks[i].mandatory && !sub[i]) valid = false;
        }
        if (!valid) continue;
        for (int i = 0; i < n && valid; ++i) {  // a chosen task needs its prerequisites chosen
            if (!sub[i]) continue;
            for (const auto& d : in.tasks[i].dependencies)
                for (int j = 0; j < n; ++j) if (in.tasks[j].id == d && !sub[j]) valid = false;
        }
        if (!valid) continue;
        std::vector<char> used(n, 0);
        oracle_rec(c, used, -1, 0.0, sub, 0, size);
    }
    return c.best;
}

void test_random_vs_bruteforce() {
    std::mt19937 rng(12345);
    auto rnd = [&](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    int checked = 0, infeasible = 0;
    for (int iter = 0; iter < 250; ++iter) {
        ProblemInput in;
        in.mode = static_cast<PlanningMode>(rnd(0, 2));
        int win_end = rnd(240, 900);  // short working window plus random busy blocks inside it
        in.busy_events.push_back(BusyEvent{"wall", "", "", win_end, HORIZON_MINUTES});
        int blocks = rnd(0, 3);
        for (int b = 0; b < blocks; ++b) {
            int s = rnd(0, win_end - 30);
            in.busy_events.push_back(BusyEvent{"b" + std::to_string(b), "", "", s, std::min(win_end, s + rnd(20, 120))});
        }
        int n = rnd(1, 7);
        for (int i = 0; i < n; ++i) {
            std::optional<int> es, dl;
            if (rnd(0, 2) == 0) es = rnd(0, win_end / 2);
            if (rnd(0, 2) == 0) dl = rnd(win_end / 3, win_end);
            int dur = rnd(10, 150);
            if (es && dl && *es + dur > *dl) dl.reset();
            std::vector<std::string> deps;
            if (i > 0 && rnd(0, 3) == 0) deps.push_back("t" + std::to_string(rnd(0, i - 1)));
            in.tasks.push_back(make_task("t" + std::to_string(i), dur, rnd(1, 5), rnd(0, 5) == 0, es, dl, deps));
        }
        // the solver promotes prerequisites of mandatory tasks; mirror that for the oracle
        DependencyInfo info = DependencyEngine::build(in.tasks);
        DependencyEngine::promote_mandatory_closure(in.tasks, info);

        SolverOutput out = Solver::solve(in);
        double expected = oracle_best(in);
        ASSERT_TRUE(out.validator_passed);
        if (expected < 0.0) {
            ASSERT_TRUE(out.status == SolverStatus::Infeasible);
            ++infeasible;
        } else {
            ASSERT_TRUE(out.status == SolverStatus::Optimal);
            if (std::abs(out.score - expected) > 1e-6) {
                throw std::runtime_error("iteration " + std::to_string(iter) + ": solver score " + std::to_string(out.score) +
                                         " != oracle " + std::to_string(expected));
            }
            ++checked;
        }
    }
    std::cout << "       (" << checked << " feasible + " << infeasible << " infeasible instances matched the oracle)\n";
}

// ---- Dense instances: many tasks that fill (almost) all of the free planning space. ----

// Busy 00:00-08:00 and 22:00-24:00 every day: seven free windows of 840 minutes.
std::vector<BusyEvent> nightly_busy() {
    std::vector<BusyEvent> v;
    for (int d = 0; d < HORIZON_DAYS; ++d) {
        v.push_back(BusyEvent{"night-a" + std::to_string(d), "", "", d * MINUTES_PER_DAY, d * MINUTES_PER_DAY + 480});
        v.push_back(BusyEvent{"night-b" + std::to_string(d), "", "", d * MINUTES_PER_DAY + 1320, (d + 1) * MINUTES_PER_DAY});
    }
    return v;
}

double total_task_score(const ProblemInput& in) {
    double s = 0.0;
    for (const auto& t : in.tasks) s += ScoreEngine::task_score(t.priority, t.duration_minutes);
    return s;
}

void test_dense_perfect_packing() {
    // 7 tasks per day with varied durations (25..200 min, a different mix each day), 780 task minutes per day.
    // 6 breaks of 5 min = 30 min, so 810 of 840 free minutes are used and ~30 min per day stay blank (96.4% of the day).
    // Precedence inside each day: s1<-s0, s2<-s1 (chain of 3), s4<-s3, s6<-s4 and s5 (two prerequisites).
    // Dependencies only restrict the order, so everything still fits and the only optimal answer schedules all 49.
    ProblemInput in;
    in.mode = PlanningMode::Tryhard;
    in.time_limit_ms = 8000;
    in.busy_events = nightly_busy();
    const int day_durations[7][7] = {
        {150, 45, 120, 90, 60, 180, 135},   // Mon
        {30, 105, 165, 75, 140, 95, 170},   // Tue
        {60, 60, 200, 45, 115, 130, 170},   // Wed
        {90, 35, 150, 110, 80, 190, 125},   // Thu
        {25, 125, 100, 160, 55, 145, 170},  // Fri
        {75, 180, 40, 130, 105, 70, 180},   // Sat
        {120, 85, 155, 50, 95, 175, 100},   // Sun
    };
    int id = 0;
    for (int d = 0; d < HORIZON_DAYS; ++d) {
        for (int k = 0; k < 7; ++k, ++id) {
            // each task is pinned to its day so the packing problem is really 7 independent tight windows
            const int base = id - k;  // id of this day's first task
            std::vector<std::string> deps;
            if (k == 1 || k == 2 || k == 4) deps.push_back("t" + std::to_string(id - 1));
            if (k == 6) { deps.push_back("t" + std::to_string(base + 4)); deps.push_back("t" + std::to_string(base + 5)); }
            in.tasks.push_back(make_task("t" + std::to_string(id), day_durations[d][k], 1 + (id % 5), id % 11 == 0,
                                         d * MINUTES_PER_DAY, (d + 1) * MINUTES_PER_DAY, deps));
        }
    }
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_TRUE(out.mandatory_satisfied);
    ASSERT_EQ(out.scheduled_tasks.size(), 49u);
    ASSERT_TRUE(out.unscheduled_tasks.empty());
    ASSERT_TRUE(std::abs(out.score - total_task_score(in)) < 1e-6);
    ASSERT_TRUE(out.status == SolverStatus::Optimal);
    // exactly 5460 task minutes of 5880 free; the rest is 210 break minutes plus ~30 blank minutes per day
    ASSERT_TRUE(std::abs(out.time_utilization - 5460.0 / 5880.0) < 1e-6);
    // Every dependency is honoured in the returned schedule.
    std::map<std::string, const ScheduledTask*> by_id;
    for (const auto& st : out.scheduled_tasks) by_id[st.id] = &st;
    for (const auto& task : in.tasks)
        for (const auto& dep : task.dependencies) ASSERT_TRUE(by_id[dep]->end <= by_id[task.id]->start);
    std::cout << "       (49 tasks, 35 dependency links, utilization " << out.time_utilization << ", " << out.nodes_explored << " nodes, "
              << out.solver_runtime_ms << " ms)\n";
}

void test_dense_overloaded_week() {
    // ~40% more task minutes than free minutes: the solver must choose. Whatever it chooses must be valid, keep
    // every mandatory task, use nearly all the free time, and never claim OPTIMAL unless it finished the search.
    ProblemInput in;
    in.mode = PlanningMode::Normal;
    in.time_limit_ms = 3000;
    in.busy_events = nightly_busy();
    std::mt19937 rng(2026);
    auto rnd = [&](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    const int free_minutes = IntervalManager(in.busy_events).total_available_minutes();
    int total = 0, id = 0;
    while (total < free_minutes * 14 / 10) {
        int dur = 30 * rnd(1, 6);  // 30..180
        total += dur;
        std::optional<int> dl;
        if (rnd(0, 2) == 0) dl = MINUTES_PER_DAY * rnd(2, 7);
        in.tasks.push_back(make_task("t" + std::to_string(id), dur, rnd(1, 5), id < 4, std::nullopt, dl));
        ++id;
    }
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_TRUE(out.mandatory_satisfied);
    ASSERT_TRUE(!out.unscheduled_tasks.empty());
    // Breaks (10 min per task in normal mode) cap utilization near 0.91 for ~50 tasks; 0.85 means almost no idle time is wasted.
    ASSERT_TRUE(out.time_utilization > 0.85);
    ASSERT_TRUE(out.score <= total_task_score(in) + 1e-6);
    std::cout << "       (" << in.tasks.size() << " tasks, " << out.scheduled_tasks.size() << " scheduled, utilization "
              << out.time_utilization << ", " << (out.status == SolverStatus::Optimal ? "OPTIMAL" : "FEASIBLE") << ", "
              << out.nodes_explored << " nodes)\n";
}

void test_dense_with_dependency_chains() {
    // 30 tasks in six chains of five, mixed mandatory flags, ~90% of the free week.
    ProblemInput in;
    in.mode = PlanningMode::Lazy;
    in.time_limit_ms = 3000;
    in.busy_events = nightly_busy();
    int id = 0;
    for (int chain = 0; chain < 6; ++chain) {
        for (int k = 0; k < 5; ++k, ++id) {
            std::vector<std::string> deps;
            if (k > 0) deps.push_back("t" + std::to_string(id - 1));
            in.tasks.push_back(make_task("t" + std::to_string(id), 150 + 30 * (k % 3), 1 + (id % 5),
                                         k == 4 && chain < 2, std::nullopt, std::nullopt, deps));
        }
    }
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);  // validator re-checks order, breaks, windows, busy overlaps
    ASSERT_TRUE(out.mandatory_satisfied);
    ASSERT_TRUE(out.scheduled_tasks.size() >= 10u);  // two mandatory chains alone are 10 tasks
    std::cout << "       (" << in.tasks.size() << " tasks, " << out.scheduled_tasks.size() << " scheduled, utilization "
              << out.time_utilization << ", " << out.nodes_explored << " nodes)\n";
}

void test_dense_vs_bruteforce() {
    // Few tasks but sized so they nearly fill the available window: this is where wrong pruning would show.
    std::mt19937 rng(777);
    auto rnd = [&](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    int checked = 0, infeasible = 0;
    for (int iter = 0; iter < 60; ++iter) {
        ProblemInput in;
        in.mode = static_cast<PlanningMode>(rnd(0, 2));
        int win_end = rnd(300, 600);
        in.busy_events.push_back(BusyEvent{"wall", "", "", win_end, HORIZON_MINUTES});
        int n = rnd(7, 9);
        // choose durations so the total is 85%..115% of the window
        int target = win_end * rnd(85, 115) / 100;
        std::vector<int> durs(n, 10);
        int sum = 10 * n;
        while (sum < target) { durs[rnd(0, n - 1)] += 5; sum += 5; }
        for (int i = 0; i < n; ++i) {
            std::optional<int> dl;
            if (rnd(0, 3) == 0) dl = rnd(win_end / 2, win_end);
            if (dl && durs[i] > *dl) dl.reset();
            std::vector<std::string> deps;
            if (i > 0 && rnd(0, 4) == 0) deps.push_back("t" + std::to_string(rnd(0, i - 1)));
            in.tasks.push_back(make_task("t" + std::to_string(i), durs[i], rnd(1, 5), rnd(0, 7) == 0, std::nullopt, dl, deps));
        }
        DependencyInfo info = DependencyEngine::build(in.tasks);
        DependencyEngine::promote_mandatory_closure(in.tasks, info);

        SolverOutput out = Solver::solve(in);
        double expected = oracle_best(in);
        ASSERT_TRUE(out.validator_passed);
        if (expected < 0.0) {
            ASSERT_TRUE(out.status == SolverStatus::Infeasible);
            ++infeasible;
        } else {
            ASSERT_TRUE(out.status == SolverStatus::Optimal);
            if (std::abs(out.score - expected) > 1e-6) {
                throw std::runtime_error("dense iteration " + std::to_string(iter) + ": solver " + std::to_string(out.score) +
                                         " != oracle " + std::to_string(expected));
            }
            ++checked;
        }
    }
    std::cout << "       (" << checked << " feasible + " << infeasible << " infeasible dense instances matched the oracle)\n";
}

// ---- adjustable break, hiring, objectives, ALNS ----

Task hirable(Task t, bool human, bool bot) {
    t.hire_human = human;
    t.hire_bot = bot;
    return t;
}

void test_break_override_and_parsing() {
    // 120 free minutes: two 60-min tasks fit only with a 0-minute break.
    ProblemInput in;
    in.mode = PlanningMode::Lazy;  // preset 20, replaced by the override
    in.break_override = 0;
    in.busy_events = only_free_window(120);
    in.tasks = {make_task("a", 60, 5, false), make_task("b", 60, 4, false)};
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);
    ASSERT_EQ(out.break_minutes_used, 0);

    in.break_override = 45;  // custom gap larger than every preset
    out = Solver::solve(in);
    ASSERT_EQ(out.scheduled_tasks.size(), 1u);
    ASSERT_EQ(out.break_minutes_used, 45);

    // The validator enforces the override, not the mode preset.
    SolverOutput bad = Solver::solve(in);
    bad.scheduled_tasks = {ScheduledTask{"a", "a", 0, 60, false, 5, 5.0}, ScheduledTask{"b", "b", 70, 130, false, 4, 4.0}};
    bad.status = SolverStatus::Feasible;
    std::vector<std::string> errors;
    ASSERT_TRUE(!SolutionValidator::validate(in, bad, errors));

    // JSON contract: 'break_minutes' and the 'hard' alias.
    SolverOutput j = parse_and_solve(R"({"week_start":"2026-12-07","mode":"hard","break_minutes":0,"tasks":[
        {"id":"x","duration_minutes":60,"priority":3},{"id":"y","duration_minutes":60,"priority":3}]})");
    ASSERT_TRUE(j.status != SolverStatus::InvalidInput);
    ASSERT_EQ(j.break_minutes_used, 0);
    j = parse_and_solve(R"({"week_start":"2026-12-07","break_minutes":500,"tasks":[]})");
    ASSERT_TRUE(j.status == SolverStatus::InvalidInput);
    j = parse_and_solve(R"({"week_start":"2026-12-07","mode":"hard","tasks":[]})");
    ASSERT_EQ(j.break_minutes_used, 5);
}

void test_hiring_rescues_mandatory() {
    // Two mandatory 90-minute tasks and only 100 free minutes: impossible alone, possible by hiring one.
    ProblemInput in;
    in.busy_events = only_free_window(100);
    in.tasks = {make_task("a", 90, 3, true), hirable(make_task("b", 90, 3, true), true, true)};
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.status == SolverStatus::Infeasible);  // objective 'score' never hires

    in.objective = Objective::MinCost;
    in.cost_weight = 0.5;
    out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_TRUE(out.status == SolverStatus::Optimal);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);
    for (const auto& st : out.scheduled_tasks) {
        if (st.id == "b") {
            ASSERT_TRUE(st.worker == Worker::Bot);  // the cheaper of the two allowed workers
            ASSERT_NEAR(st.cost, in.bot_rate * 90 / 60.0, 1e-9);
        } else {
            ASSERT_TRUE(st.worker == Worker::Self);
        }
    }
    ASSERT_NEAR(out.total_cost, in.bot_rate * 1.5, 1e-9);
    ASSERT_EQ(out.hired_minutes, 90);

    // Cost is proportional to time: a human costs rate x hours.
    in.tasks[1] = hirable(make_task("b", 90, 3, true), true, false);
    out = Solver::solve(in);
    ASSERT_NEAR(out.total_cost, in.human_rate * 1.5, 1e-9);
}

void test_objectives_min_cost_vs_fastest() {
    ProblemInput in;
    in.busy_events = only_free_window(1000);
    in.tasks = {hirable(make_task("x", 120, 3, false), false, true), hirable(make_task("y", 120, 3, false), false, true)};

    in.objective = Objective::MinCost;
    in.cost_weight = 0.5;
    SolverOutput cheap = Solver::solve(in);
    ASSERT_TRUE(cheap.validator_passed);
    ASSERT_EQ(cheap.scheduled_tasks.size(), 2u);
    ASSERT_NEAR(cheap.total_cost, 0.0, 1e-9);  // both fit on the user's own time, so nothing is bought

    in.objective = Objective::Fastest;
    in.cost_weight = 0.05;
    in.time_weight = 1.0;
    SolverOutput fast = Solver::solve(in);
    ASSERT_TRUE(fast.validator_passed);
    ASSERT_TRUE(fast.status == SolverStatus::Optimal);
    ASSERT_TRUE(fast.total_cost > 0.0);                     // hiring runs the two tasks in parallel
    ASSERT_TRUE(fast.finish_minute < cheap.finish_minute);  // so everything finishes sooner
    ASSERT_EQ(fast.finish_minute, 120);
}

void test_hired_dependencies_and_busy_time() {
    // The prerequisite is hired and runs during the user's busy time; the dependent starts only after it ends.
    ProblemInput in;
    in.objective = Objective::Fastest;
    in.time_weight = 0.2;  // finishing at 11:00 costs 2.2 points, less than the 7.07 'main' is worth
    in.cost_weight = 0.0;
    in.busy_events = {BusyEvent{"b1", "", "", 0, 600}};  // the user is busy until 10:00 on day one
    in.tasks = {hirable(make_task("pre", 60, 2, false), true, false),
                make_task("main", 60, 5, false, std::nullopt, std::nullopt, {"pre"})};
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);
    const ScheduledTask *pre = nullptr, *main_t = nullptr;
    for (const auto& st : out.scheduled_tasks) (st.id == "pre" ? pre : main_t) = &st;
    ASSERT_TRUE(pre->worker == Worker::Human);
    ASSERT_EQ(pre->start, 0);  // free during the user's busy time
    ASSERT_TRUE(main_t->start >= pre->end);
    ASSERT_EQ(main_t->start, 600);

    // Validator: a hired task may not carry a wrong cost, and hiring needs the matching permission.
    SolverOutput bad = out;
    for (auto& st : bad.scheduled_tasks) if (st.id == "pre") st.cost += 1.0;
    std::vector<std::string> errors;
    ASSERT_TRUE(!SolutionValidator::validate(in, bad, errors));
    bad = out;
    for (auto& st : bad.scheduled_tasks) if (st.id == "pre") st.worker = Worker::Bot;
    ASSERT_TRUE(!SolutionValidator::validate(in, bad, errors));

    // JSON contract for hiring and objectives.
    SolverOutput j = parse_and_solve(R"({"week_start":"2026-12-07","objective":"min_cost","hire_rates":{"human":30,"bot":5},
        "tasks":[{"id":"x","duration_minutes":60,"priority":3,"hire":["human","bot"]}]})");
    ASSERT_TRUE(j.status != SolverStatus::InvalidInput);
    j = parse_and_solve(R"({"week_start":"2026-12-07","tasks":[{"id":"x","duration_minutes":60,"priority":3,"hire":["alien"]}]})");
    ASSERT_TRUE(j.status == SolverStatus::InvalidInput);
    j = parse_and_solve(R"({"week_start":"2026-12-07","objective":"cheapest","tasks":[]})");
    ASSERT_TRUE(j.status == SolverStatus::InvalidInput);
}

void test_alns_improves_incumbent() {
    // Build a heavy problem directly, take a deliberately short B&B incumbent, then let ALNS improve it.
    ProblemInput in;
    in.mode = PlanningMode::Normal;
    in.busy_events = nightly_busy();
    std::mt19937 rng(77);
    auto rnd = [&](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    IntervalManager busy(in.busy_events);
    std::vector<SearchTask> tasks;
    for (int i = 0; i < 70; ++i) {
        SearchTask t;
        t.duration = 15 * rnd(2, 12);
        t.score = ScoreEngine::task_score(rnd(1, 5), t.duration);
        tasks.push_back(t);
    }
    SearchOptions opt;
    opt.gap_minutes = 10;
    opt.time_limit_ms = 15;
    SearchResult sr = SearchEngine::run(tasks, busy, opt);
    ASSERT_TRUE(sr.found);
    ASSERT_TRUE(!sr.complete);

    AlnsResult ar = Alns::run(tasks, busy, opt, sr.placements, 600, 99);
    ASSERT_TRUE(ar.iterations > 0);
    ASSERT_TRUE(ar.value >= sr.score - 1e-9);  // never worse than where it started
    ASSERT_TRUE(ar.value > sr.score + 1e-6);   // and on this instance it finds real gains

    // Independent check of the improved schedule: free of busy time, non-overlapping, with the gap between tasks.
    std::vector<Placement> pl = ar.placements;
    std::sort(pl.begin(), pl.end(), [](const Placement& a, const Placement& b) { return a.start < b.start; });
    double score = 0.0;
    for (size_t i = 0; i < pl.size(); ++i) {
        ASSERT_TRUE(busy.is_free(pl[i].start, pl[i].start + tasks[pl[i].task].duration));
        if (i > 0) ASSERT_TRUE(pl[i].start >= pl[i - 1].start + tasks[pl[i - 1].task].duration + opt.gap_minutes);
        score += tasks[pl[i].task].score;
    }
    ASSERT_NEAR(score, evaluate_placements(tasks, ar.placements, opt), 1e-9);

    // End to end: the solver reports ALNS use, FEASIBLE (no proof) and a valid schedule.
    ProblemInput full = in;
    full.time_limit_ms = 800;
    for (int i = 0; i < 70; ++i) full.tasks.push_back(make_task("t" + std::to_string(i), 15 * rnd(2, 12), rnd(1, 5), false));
    SolverOutput out = Solver::solve(full);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_TRUE(out.status == SolverStatus::Feasible);
    bool mentioned = false;
    for (const auto& d : out.diagnostics) if (d.find("ALNS") != std::string::npos) mentioned = true;
    ASSERT_TRUE(mentioned);
    full.use_alns = false;
    SolverOutput plain = Solver::solve(full);
    ASSERT_TRUE(plain.validator_passed);
    for (const auto& d : plain.diagnostics) ASSERT_TRUE(d.find("ALNS") == std::string::npos);
}

void test_individual_hired_workers_with_own_timelines() {
    // The user is busy all week, so everything is hired. Six independent 2 h tasks may run at the same time, but each
    // hired individual does one task at a time and has their own timeline.
    ProblemInput in;
    in.objective = Objective::Fastest;
    in.cost_weight = 0.0;
    in.time_weight = 0.5;
    in.busy_events = {BusyEvent{"all", "", "", 0, HORIZON_MINUTES}};
    for (int k = 0; k < 6; ++k) {
        Task t = make_task("h" + std::to_string(k), 120, 3, false);
        in.tasks.push_back(hirable(t, k % 2 == 0, k % 2 == 1));  // even: human only, odd: bot only
    }
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 6u);
    int human_tasks = 0, bot_tasks = 0;
    for (const auto& st : out.scheduled_tasks) {
        ASSERT_TRUE(st.worker != Worker::Self);
        ASSERT_TRUE(st.worker_id.rfind(std::string(to_string(st.worker)) + "-", 0) == 0);
        (st.worker == Worker::Human ? human_tasks : bot_tasks)++;
    }
    ASSERT_EQ(human_tasks, 3);
    ASSERT_EQ(bot_tasks, 3);

    // Same individual => never overlapping; the summary matches the tasks one to one.
    int summed_tasks = 0, summed_minutes = 0;
    double summed_cost = 0.0;
    for (const auto& w : out.hired_workers) {
        summed_tasks += w.tasks; summed_minutes += w.minutes; summed_cost += w.cost;
        std::vector<std::pair<int, int>> own;
        for (const auto& st : out.scheduled_tasks) if (st.worker_id == w.id) own.push_back({st.start, st.end});
        ASSERT_EQ(static_cast<int>(own.size()), w.tasks);
        std::sort(own.begin(), own.end());
        for (size_t i = 1; i < own.size(); ++i) ASSERT_TRUE(own[i - 1].second <= own[i].first);
    }
    ASSERT_EQ(summed_tasks, 6);
    ASSERT_EQ(summed_minutes, out.hired_minutes);
    ASSERT_TRUE(std::abs(summed_cost - out.total_cost) < 0.011);

    // Free parallelism: all six tasks start at minute 0, so three humans and three bots work at once (the fewest
    // possible), each with a single task.
    for (const auto& st : out.scheduled_tasks) ASSERT_EQ(st.start, 0);
    ASSERT_EQ(out.hired_workers.size(), 6u);

    // Forcing sequential work (a chain) reuses one individual instead of hiring a new one per task.
    ProblemInput chain = in;
    chain.tasks.clear();
    for (int k = 0; k < 3; ++k) {
        std::vector<std::string> deps;
        if (k > 0) deps.push_back("c" + std::to_string(k - 1));
        chain.tasks.push_back(hirable(make_task("c" + std::to_string(k), 60, 3, false, std::nullopt, std::nullopt, deps), false, true));
    }
    SolverOutput c = Solver::solve(chain);
    ASSERT_TRUE(c.validator_passed);
    ASSERT_EQ(c.scheduled_tasks.size(), 3u);
    ASSERT_EQ(c.hired_workers.size(), 1u);
    ASSERT_EQ(c.hired_workers[0].id, "bot-1");
    ASSERT_EQ(c.hired_workers[0].tasks, 3);

    // The validator rejects a double-booked individual and a worker id of the wrong kind.
    SolverOutput bad = out;
    std::vector<std::string> errors;
    std::string first = bad.scheduled_tasks[0].worker_id;
    for (auto& st : bad.scheduled_tasks) if (st.worker == bad.scheduled_tasks[0].worker) st.worker_id = first;  // all share one individual
    ASSERT_TRUE(!SolutionValidator::validate(in, bad, errors));
    bad = out;
    bad.scheduled_tasks[0].worker_id = "";
    ASSERT_TRUE(!SolutionValidator::validate(in, bad, errors));

    // JSON: every hired task carries its worker id and the response lists the individuals.
    std::string json = Serializer::serialize(out, 0);
    ASSERT_TRUE(json.find("\"worker_id\":\"human-1\"") != std::string::npos);
    ASSERT_TRUE(json.find("\"hired_workers\":[") != std::string::npos);
}

void test_team_limits() {
    // The user is busy all week; every task is hired. Six independent 2 h human-only tasks.
    auto make = [&](int max_humans, int max_bots, bool both) {
        ProblemInput in;
        in.objective = Objective::Fastest;
        in.cost_weight = 0.0;
        in.time_weight = 0.5;
        in.max_humans = max_humans;
        in.max_bots = max_bots;
        in.busy_events = {BusyEvent{"all", "", "", 0, HORIZON_MINUTES}};
        for (int k = 0; k < 6; ++k) in.tasks.push_back(hirable(make_task("h" + std::to_string(k), 120, 3, false), true, both));
        return in;
    };
    // No limit: all six run at once.
    SolverOutput free_run = Solver::solve(make(-1, -1, false));
    ASSERT_TRUE(free_run.validator_passed);
    ASSERT_EQ(free_run.hired_workers.size(), 6u);
    ASSERT_EQ(free_run.finish_minute, 120);

    // Two humans: three rounds of two tasks.
    SolverOutput two = Solver::solve(make(2, -1, false));
    ASSERT_TRUE(two.validator_passed);
    ASSERT_EQ(two.scheduled_tasks.size(), 6u);
    ASSERT_EQ(two.hired_workers.size(), 2u);
    ASSERT_EQ(two.finish_minute, 360);
    for (const auto& w : two.hired_workers) ASSERT_EQ(w.tasks, 3);

    // One human: strictly sequential.
    SolverOutput one = Solver::solve(make(1, -1, false));
    ASSERT_TRUE(one.validator_passed);
    ASSERT_EQ(one.hired_workers.size(), 1u);
    ASSERT_EQ(one.finish_minute, 720);

    // No humans at all: human-only tasks cannot be done, nothing is hired and the optional tasks are left out.
    SolverOutput zero = Solver::solve(make(0, -1, false));
    ASSERT_TRUE(zero.validator_passed);
    ASSERT_EQ(zero.scheduled_tasks.size(), 0u);
    ASSERT_EQ(zero.hired_workers.size(), 0u);

    // Tasks that allow both kinds fall back to the other kind when one kind is capped at zero...
    SolverOutput bots_only = Solver::solve(make(0, -1, true));
    ASSERT_TRUE(bots_only.validator_passed);
    ASSERT_EQ(bots_only.scheduled_tasks.size(), 6u);
    for (const auto& st : bots_only.scheduled_tasks) ASSERT_TRUE(st.worker == Worker::Bot);

    // ...and use both kinds when each is limited: 1 human + 1 bot finish six tasks in three rounds, not six.
    SolverOutput mixed = Solver::solve(make(1, 1, true));
    ASSERT_TRUE(mixed.validator_passed);
    ASSERT_EQ(mixed.scheduled_tasks.size(), 6u);
    ASSERT_TRUE(mixed.hired_workers.size() <= 2u);
    ASSERT_EQ(mixed.finish_minute, 360);

    // The validator rejects a plan that uses more individuals than the limit.
    SolverOutput bad = free_run;
    std::vector<std::string> errors;
    ASSERT_TRUE(!SolutionValidator::validate(make(2, -1, false), bad, errors));

    // JSON contract for the limits.
    SolverOutput j = parse_and_solve(R"({"week_start":"2026-12-07","objective":"fastest","hire_limits":{"human":1,"bot":0},
        "busy_events":[{"id":"b","start":"2026-12-07T00:00","end":"2026-12-14T00:00"}],
        "tasks":[{"id":"a","duration_minutes":60,"priority":3,"hire":["human","bot"]},{"id":"b2","duration_minutes":60,"priority":3,"hire":["human","bot"]}]})");
    ASSERT_TRUE(j.validator_passed);
    ASSERT_EQ(j.hired_workers.size(), 1u);
    ASSERT_TRUE(j.hired_workers[0].type == Worker::Human);
    SolverOutput badJson = parse_and_solve(R"({"week_start":"2026-12-07","hire_limits":{"human":-1},"tasks":[]})");
    ASSERT_TRUE(badJson.status == SolverStatus::InvalidInput);
}

void test_team_limits_vs_bruteforce() {
    // Human-only hired tasks with deadlines and a limit of K humans: the search must pick the same best subset as an
    // exhaustive check over every subset and every ordering on K machines.
    std::mt19937 rng(9001);
    auto rnd = [&](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    for (int iter = 0; iter < 60; ++iter) {
        ProblemInput in;
        in.objective = Objective::MinCost;
        in.cost_weight = 0.2;
        in.max_humans = rnd(1, 2);
        in.busy_events = {BusyEvent{"all", "", "", 0, HORIZON_MINUTES}};
        const int n = rnd(2, 6);
        for (int i = 0; i < n; ++i) {
            Task t = hirable(make_task("t" + std::to_string(i), 30 * rnd(1, 4), rnd(1, 5), false), true, false);
            t.deadline = t.duration_minutes + 30 * rnd(0, 6);
            in.tasks.push_back(t);
        }
        SolverOutput out = Solver::solve(in);
        ASSERT_TRUE(out.validator_passed);
        ASSERT_TRUE(out.status == SolverStatus::Optimal);

        auto feasible = [&](const std::vector<int>& subset) {
            std::vector<int> perm = subset;
            std::sort(perm.begin(), perm.end());
            do {
                std::vector<int> free_at(in.max_humans, 0);
                bool ok = true;
                for (int i : perm) {
                    auto m = std::min_element(free_at.begin(), free_at.end());
                    int end = *m + in.tasks[i].duration_minutes;
                    if (end > *in.tasks[i].deadline) { ok = false; break; }
                    *m = end;
                }
                if (ok) return true;
            } while (std::next_permutation(perm.begin(), perm.end()));
            return subset.empty();
        };
        double best = 0.0;
        for (int mask = 0; mask < (1 << n); ++mask) {
            std::vector<int> subset;
            double v = 0.0;
            for (int i = 0; i < n; ++i)
                if (mask & (1 << i)) {
                    subset.push_back(i);
                    const Task& t = in.tasks[i];
                    v += ScoreEngine::task_score(t.priority, t.duration_minutes) - in.cost_weight * hire_rate(in, Worker::Human) * t.duration_minutes / 60.0;
                }
            if (v > best + 1e-9 && feasible(subset)) best = v;
        }
        double got = out.score - in.cost_weight * out.total_cost;
        if (std::abs(got - best) > 1e-6)
            throw std::runtime_error("team limit iteration " + std::to_string(iter) + ": solver " + std::to_string(got) +
                                     " != brute force " + std::to_string(best));
        ASSERT_TRUE(static_cast<int>(out.hired_workers.size()) <= in.max_humans);
    }
}

void test_hiring_search_vs_bruteforce_small() {
    // Tiny random instances where each task may be hired or done on a short window; the search must agree with
    // an exhaustive check over "who does what" (own time uses a window too small for everything).
    std::mt19937 rng(4242);
    auto rnd = [&](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    for (int iter = 0; iter < 80; ++iter) {
        ProblemInput in;
        in.mode = PlanningMode::Tryhard;
        in.objective = Objective::MinCost;
        in.cost_weight = 0.3;
        in.busy_events = only_free_window(rnd(120, 260));
        const int n = rnd(2, 6);
        for (int i = 0; i < n; ++i)
            in.tasks.push_back(hirable(make_task("t" + std::to_string(i), 30 * rnd(1, 3), rnd(1, 5), false), rnd(0, 1), rnd(0, 1)));
        SolverOutput out = Solver::solve(in);
        ASSERT_TRUE(out.validator_passed);
        ASSERT_TRUE(out.status == SolverStatus::Optimal);

        // Brute force over 3^n assignments {skip, self, hire}; own tasks are packed in the given order with 5-minute breaks.
        const int free_end = in.busy_events[0].start;
        double best = -1e300;
        int total = 1;
        for (int i = 0; i < n; ++i) total *= 3;
        for (int code = 0; code < total; ++code) {
            std::vector<int> choice(n);
            int c = code;
            for (int i = 0; i < n; ++i) { choice[i] = c % 3; c /= 3; }
            bool ok = true;
            double score = 0.0, cost = 0.0;
            int selfs = 0, self_minutes = 0;
            for (int i = 0; i < n && ok; ++i) {
                const Task& t = in.tasks[i];
                if (choice[i] == 0) continue;
                score += ScoreEngine::task_score(t.priority, t.duration_minutes);
                if (choice[i] == 1) { ++selfs; self_minutes += t.duration_minutes; }
                else {
                    Worker w = cheapest_hire(in, t);
                    if (w == Worker::Self) ok = false; else cost += hire_rate(in, w) * t.duration_minutes / 60.0;
                }
            }
            if (!ok) continue;
            if (self_minutes + 5 * std::max(0, selfs - 1) > free_end) continue;
            best = std::max(best, score - in.cost_weight * cost);
        }
        double got = out.score - in.cost_weight * out.total_cost;
        if (std::abs(got - best) > 1e-6)
            throw std::runtime_error("hiring iteration " + std::to_string(iter) + ": solver " + std::to_string(got) +
                                     " != brute force " + std::to_string(best));
    }
}

// The 49-task week from the default scenario (varied durations, 35 dependency links) with hiring options:
// every other task allows a bot, every seventh also a human.
ProblemInput dense_week_with_hiring() {
    static const int day_durations[7][7] = {
        {150, 45, 120, 90, 60, 180, 135}, {30, 105, 165, 75, 140, 95, 170}, {60, 60, 200, 45, 115, 130, 170},
        {90, 35, 150, 110, 80, 190, 125}, {25, 125, 100, 160, 55, 145, 170}, {75, 180, 40, 130, 105, 70, 180},
        {120, 85, 155, 50, 95, 175, 100}};
    ProblemInput in;
    in.mode = PlanningMode::Tryhard;
    in.busy_events = nightly_busy();
    int id = 0;
    for (int d = 0; d < HORIZON_DAYS; ++d) {
        const int base = id;
        for (int k = 0; k < 7; ++k, ++id) {
            std::vector<std::string> deps;
            if (k == 1 || k == 2 || k == 4) deps.push_back("t" + std::to_string(id - 1));
            if (k == 6) { deps.push_back("t" + std::to_string(base + 4)); deps.push_back("t" + std::to_string(base + 5)); }
            Task t = make_task("t" + std::to_string(id), day_durations[d][k], 1 + (id % 5), id % 11 == 0,
                               d * MINUTES_PER_DAY + 8 * 60, d * MINUTES_PER_DAY + 22 * 60, deps);
            t.hire_bot = id % 7 == 3 || id % 2 == 0;
            t.hire_human = id % 7 == 3;
            in.tasks.push_back(std::move(t));
        }
    }
    return in;
}

void test_dense_week_objectives_hiring_alns() {
    // 1. Best score: hiring is never used, even though tasks allow it.
    ProblemInput in = dense_week_with_hiring();
    in.time_limit_ms = 3000;
    SolverOutput plain = Solver::solve(in);
    ASSERT_TRUE(plain.validator_passed);
    ASSERT_TRUE(plain.status == SolverStatus::Optimal);
    ASSERT_EQ(plain.scheduled_tasks.size(), 49u);
    ASSERT_NEAR(plain.total_cost, 0.0, 1e-9);
    ASSERT_EQ(plain.hired_minutes, 0);
    for (const auto& st : plain.scheduled_tasks) ASSERT_TRUE(st.worker == Worker::Self);

    // 2. Minimize cost: everything still fits on the user's time, so almost nothing is bought.
    ProblemInput cheap_in = in;
    cheap_in.objective = Objective::MinCost;
    cheap_in.cost_weight = 0.5;
    SolverOutput cheap = Solver::solve(cheap_in);
    ASSERT_TRUE(cheap.validator_passed);
    ASSERT_TRUE(cheap.mandatory_satisfied);
    ASSERT_TRUE(cheap.score >= 0.95 * plain.score);
    ASSERT_TRUE(cheap.total_cost < 10.0);

    // 3. Fastest completion: hiring in parallel must finish the week earlier than doing everything yourself.
    ProblemInput fast_in = in;
    fast_in.objective = Objective::Fastest;
    fast_in.cost_weight = 0.05;
    fast_in.time_weight = 1.0;
    SolverOutput fast = Solver::solve(fast_in);
    ASSERT_TRUE(fast.validator_passed);
    ASSERT_TRUE(fast.mandatory_satisfied);
    ASSERT_TRUE(fast.hired_minutes > 0);
    ASSERT_TRUE(fast.total_cost > 0.0);
    ASSERT_TRUE(fast.finish_minute < plain.finish_minute);
    // Every hired task is allowed to be hired, is billed rate x time, and its prerequisites end before it starts.
    std::map<std::string, const ScheduledTask*> by_id;
    for (const auto& st : fast.scheduled_tasks) by_id[st.id] = &st;
    double cost_sum = 0.0;
    for (const auto& task : fast_in.tasks) {
        auto it = by_id.find(task.id);
        if (it == by_id.end()) continue;
        const ScheduledTask& st = *it->second;
        if (st.worker == Worker::Bot) ASSERT_TRUE(task.hire_bot);
        if (st.worker == Worker::Human) ASSERT_TRUE(task.hire_human);
        cost_sum += st.cost;
        for (const auto& dep : task.dependencies) ASSERT_TRUE(by_id.at(dep)->end <= st.start);
    }
    ASSERT_NEAR(cost_sum, fast.total_cost, 1e-6);

    // 4. ALNS earns its place: with hiring the exact search cannot finish, and ALNS must clearly beat B&B alone.
    ProblemInput no_alns = fast_in;
    no_alns.use_alns = false;
    SolverOutput bb_only = Solver::solve(no_alns);
    ASSERT_TRUE(bb_only.validator_passed);
    ASSERT_TRUE(fast.status == SolverStatus::Feasible);  // no proof, so never OPTIMAL
    ASSERT_TRUE(fast.objective_value > bb_only.objective_value + 1.0);

    // 5. A custom, longer gap: the validator-checked gap holds and a full day no longer fits.
    ProblemInput gap_in = in;
    gap_in.break_override = 30;
    SolverOutput gap = Solver::solve(gap_in);
    ASSERT_TRUE(gap.validator_passed);
    ASSERT_EQ(gap.break_minutes_used, 30);
    ASSERT_TRUE(!gap.unscheduled_tasks.empty());  // 780 task minutes + 6 gaps of 30 exceed an 840 minute day
    std::vector<std::pair<int, int>> own;
    for (const auto& st : gap.scheduled_tasks) own.push_back({st.start, st.end});
    std::sort(own.begin(), own.end());
    for (size_t i = 1; i < own.size(); ++i) ASSERT_TRUE(own[i].first - own[i - 1].second >= 30);

    std::cout << "       (best score " << plain.score << " | min cost: score " << cheap.score << ", cost " << cheap.total_cost
              << " | fastest: finish " << fast.finish_minute << " vs " << plain.finish_minute << ", cost " << fast.total_cost
              << ", objective " << fast.objective_value << " vs B&B-only " << bb_only.objective_value << " | 30 min gap: "
              << gap.scheduled_tasks.size() << " scheduled)\n";
}

void test_gaps_spread_across_work_window() {
    // Window 0-300 holds two 60-min tasks; the last window (from 400) holds one. The first window's tasks are spread so
    // they fill it (gap grows, order kept); the last window is untouched so the finish time does not change.
    ProblemInput in;
    in.busy_events = {BusyEvent{"b", "", "", 300, 400}};
    Task c = make_task("c", 30, 1, true);
    c.earliest_start = 400;
    in.tasks = {make_task("a", 60, 5, true), make_task("b", 60, 5, true), c};
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 3u);
    int a_start = -1, b_end = -1, c_start = -1;
    for (const auto& t : out.scheduled_tasks) {
        if (t.id == "a") a_start = t.start;
        if (t.id == "b") b_end = t.end;
        if (t.id == "c") c_start = t.start;
    }
    ASSERT_EQ(a_start, 0);
    ASSERT_EQ(b_end, 300);
    ASSERT_EQ(c_start, 400);
}

void test_locked_tasks_and_plan_start() {
    const std::string head = "{\"week_start\":\"2026-12-07\",\"mode\":\"normal\",\"plan_start\":\"2026-12-07T09:00\",\"busy_events\":[],\"tasks\":[";
    // A locked task stays exactly where it was pinned, the others plan around it, and nothing starts before plan_start.
    SolverOutput out = parse_and_solve(head +
        "{\"id\":\"a\",\"duration_minutes\":60,\"priority\":5,\"fixed_start\":\"2026-12-07T10:00\"},"
        "{\"id\":\"b\",\"duration_minutes\":60,\"priority\":3},"
        "{\"id\":\"c\",\"duration_minutes\":60,\"priority\":2,\"mandatory\":true}]}");
    ASSERT_TRUE(out.validator_passed);
    ASSERT_TRUE(out.status != SolverStatus::InvalidInput);
    int a_start = -1, first = 1 << 30;
    for (const auto& t : out.scheduled_tasks) {
        if (t.id == "a") a_start = t.start;
        first = std::min(first, t.start);
    }
    ASSERT_EQ(a_start, 600);
    ASSERT_TRUE(first >= 540);

    // Two locked tasks that cannot coexist (no room for the break): the plan is reported as best-effort, not silent.
    SolverOutput clash = parse_and_solve(head +
        "{\"id\":\"x\",\"duration_minutes\":60,\"priority\":5,\"fixed_start\":\"2026-12-07T10:00\"},"
        "{\"id\":\"y\",\"duration_minutes\":60,\"priority\":5,\"fixed_start\":\"2026-12-07T11:00\"}]}");
    ASSERT_TRUE(clash.best_effort);
    ASSERT_TRUE(!clash.mandatory_satisfied);

    // A lock that contradicts the task's own deadline is rejected as invalid input.
    SolverOutput bad = parse_and_solve(head +
        "{\"id\":\"z\",\"duration_minutes\":60,\"priority\":5,\"deadline\":\"2026-12-07T10:30\",\"fixed_start\":\"2026-12-07T10:00\"}]}");
    ASSERT_TRUE(bad.status == SolverStatus::InvalidInput);
}

void test_best_effort_plan_when_infeasible() {
    // Two mandatory 90-minute tasks and 100 free minutes: no schedule has both, so a best-effort plan is built.
    ProblemInput in;
    in.busy_events = only_free_window(100);
    in.tasks = {make_task("a", 90, 5, true), make_task("b", 90, 2, true), make_task("c", 10, 5, false)};
    SolverOutput out = Solver::solve(in);
    ASSERT_TRUE(out.status == SolverStatus::Infeasible);  // proven: nothing can keep both
    ASSERT_TRUE(out.best_effort);
    ASSERT_TRUE(!out.mandatory_satisfied);
    ASSERT_TRUE(out.validator_passed);                    // the partial plan still obeys every hard rule
    ASSERT_EQ(out.scheduled_tasks.size(), 1u);
    ASSERT_EQ(out.scheduled_tasks[0].id, "a");           // the more valuable mandatory task is kept
    bool b_reported = false;
    for (const auto& u : out.unscheduled_tasks)
        if (u.id == "b") { b_reported = true; ASSERT_TRUE(u.mandatory); ASSERT_EQ(u.reason, "MANDATORY_NOT_FITTED"); }
    ASSERT_TRUE(b_reported);
    ASSERT_TRUE(!out.warnings.empty());
    ASSERT_TRUE(out.warnings.back().find("best-effort") != std::string::npos);
    ASSERT_TRUE(out.warnings.back().find("b") != std::string::npos);

    // A mandatory task outweighs any number of optional ones: the plan keeps mandatory tasks before optional value.
    in.tasks = {make_task("m1", 90, 1, true), make_task("m2", 90, 1, true), make_task("o", 90, 5, false)};
    out = Solver::solve(in);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 1u);
    ASSERT_TRUE(out.scheduled_tasks[0].mandatory);

    // A mandatory task that can never fit is reported with its reason; everything else is still planned.
    in.busy_events = only_free_window(600);
    in.tasks = {make_task("impossible", 120, 5, true, 0, 60), make_task("ok", 60, 3, false), make_task("dep", 30, 4, true, std::nullopt, std::nullopt, {"impossible"})};
    out = Solver::solve(in);
    ASSERT_TRUE(out.best_effort);
    ASSERT_TRUE(out.validator_passed);
    ASSERT_EQ(out.scheduled_tasks.size(), 1u);
    ASSERT_EQ(out.scheduled_tasks[0].id, "ok");
    int reasons = 0;
    for (const auto& u : out.unscheduled_tasks) {
        if (u.id == "impossible") { ++reasons; ASSERT_EQ(u.reason, "WINDOW_TOO_SMALL_IN_HORIZON"); }
        if (u.id == "dep") { ++reasons; ASSERT_EQ(u.reason, "DEPENDENCY_UNSCHEDULABLE"); }
    }
    ASSERT_EQ(reasons, 2);

    // Hiring can rescue what own time cannot, so the plan is complete (not best effort) under a hiring objective.
    in.busy_events = only_free_window(100);
    in.tasks = {make_task("a", 90, 5, true), hirable(make_task("b", 90, 2, true), false, true)};
    in.objective = Objective::MinCost;
    in.cost_weight = 0.5;
    out = Solver::solve(in);
    ASSERT_TRUE(!out.best_effort);
    ASSERT_TRUE(out.mandatory_satisfied);
    ASSERT_EQ(out.scheduled_tasks.size(), 2u);

    // A feasible problem never reports best effort.
    SolverOutput ok = parse_and_solve(R"({"week_start":"2026-12-07","tasks":[{"id":"x","duration_minutes":60,"priority":3,"mandatory":true}]})");
    ASSERT_TRUE(!ok.best_effort);
    ASSERT_TRUE(ok.status == SolverStatus::Optimal);

    // The JSON carries the flag for clients.
    std::string json = Serializer::serialize(Solver::solve([&] { ProblemInput p; p.busy_events = only_free_window(100);
        p.tasks = {make_task("a", 90, 5, true), make_task("b", 90, 2, true)}; return p; }()), 0);
    ASSERT_TRUE(json.find("\"best_effort\":true") != std::string::npos);
}

}  // namespace

int main() {
    run_test("TimeEngine parsing and formatting", test_time_engine);
    run_test("ScoreEngine formula", test_score_formula);
    run_test("Appendix A end-to-end", test_appendix_a);
    run_test("Input validation errors", test_input_validation_errors);
    run_test("Adjacent busy events & horizon boundary", test_adjacent_busy_and_horizon_boundary);
    run_test("Mandatory infeasible detection", test_mandatory_infeasible);
    run_test("Optional competing tasks selection", test_optional_selection_competing);
    run_test("Independent SolutionValidator negative test", test_independent_validator_catches_violations);

    run_test("Break policy forces a choice", test_break_policy);
    run_test("Dependencies order and require prerequisites", test_dependencies);
    run_test("Mandatory dependency closure", test_dependency_closure);
    run_test("Dependency on unschedulable task", test_dependency_unschedulable);
    run_test("Validator catches break and dependency violations", test_validator_break_dependency);
    run_test("Time limit returns FEASIBLE, never OPTIMAL", test_time_limit_feasible);
    run_test("Search matches brute-force oracle (random)", test_random_vs_bruteforce);

    run_test("Dense: 49 tasks perfectly packing the week", test_dense_perfect_packing);
    run_test("Dense: overloaded week (140% of free time)", test_dense_overloaded_week);
    run_test("Dense: dependency chains filling the week", test_dense_with_dependency_chains);
    run_test("Dense: near-full windows vs brute-force oracle", test_dense_vs_bruteforce);

    run_test("Adjustable break gap + JSON contract", test_break_override_and_parsing);
    run_test("Hiring rescues mandatory tasks, cost is rate x time", test_hiring_rescues_mandatory);
    run_test("Objectives: min cost vs fastest finish", test_objectives_min_cost_vs_fastest);
    run_test("Hired tasks: parallel time, dependencies, validator", test_hired_dependencies_and_busy_time);
    run_test("Hired individuals: own timelines, reuse, double-booking rejected", test_individual_hired_workers_with_own_timelines);
    run_test("Team limits: humans/bots capped, fallback to the other kind, validator", test_team_limits);
    run_test("Team limits vs brute force (60 random instances)", test_team_limits_vs_bruteforce);
    run_test("ALNS improves a short B&B incumbent", test_alns_improves_incumbent);
    run_test("Hiring search matches brute force (small)", test_hiring_search_vs_bruteforce_small);
    run_test("Dense week: objectives, hiring, custom gap, ALNS vs B&B", test_dense_week_objectives_hiring_alns);
    run_test("Gaps spread to fill each work window", test_gaps_spread_across_work_window);
    run_test("Locked tasks stay put; plan_start blocks the past", test_locked_tasks_and_plan_start);
    run_test("Infeasible mandatory: best-effort plan with a warning", test_best_effort_plan_when_infeasible);

    std::cout << "\nSummary: " << (tests_run - tests_failed) << "/" << tests_run << " tests passed.\n";
    return tests_failed == 0 ? 0 : 1;
}
