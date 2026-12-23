#pragma once

#include "model.hpp"

#include <optional>
#include <vector>

namespace lazy_planner {

class IntervalManager {
public:
    explicit IntervalManager(const std::vector<BusyEvent>& busy_events);

    int total_busy_minutes() const { return total_busy_minutes_; }
    int total_available_minutes() const { return HORIZON_MINUTES - total_busy_minutes_; }

    bool is_free(int start, int end) const;
    std::optional<int> find_earliest_slot(int min_start, int max_end, int duration) const;
    void add_scheduled(const Interval& interval);

    const std::vector<Interval>& busy_intervals() const { return busy_; }
    const std::vector<Interval>& scheduled_intervals() const { return scheduled_; }

private:
    std::vector<Interval> busy_;
    std::vector<Interval> scheduled_;
    std::vector<Interval> occupied_;
    int total_busy_minutes_ = 0;

    void insert_occupied(const Interval& iv);
};

}  // namespace lazy_planner
