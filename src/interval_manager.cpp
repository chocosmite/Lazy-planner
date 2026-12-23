#include "interval_manager.hpp"

#include <algorithm>

namespace lazy_planner {

namespace {

std::vector<Interval> merge_intervals(std::vector<Interval> intervals) {
    if (intervals.empty()) return {};
    std::sort(intervals.begin(), intervals.end(), [](const Interval& a, const Interval& b) {
        if (a.start != b.start) return a.start < b.start;
        return a.end < b.end;
    });
    std::vector<Interval> merged;
    merged.push_back(intervals[0]);
    for (size_t i = 1; i < intervals.size(); ++i) {
        if (intervals[i].start <= merged.back().end) {
            merged.back().end = std::max(merged.back().end, intervals[i].end);
        } else {
            merged.push_back(intervals[i]);
        }
    }
    return merged;
}

}  // namespace

IntervalManager::IntervalManager(const std::vector<BusyEvent>& busy_events) {
    std::vector<Interval> raw;
    raw.reserve(busy_events.size());
    for (const auto& ev : busy_events) {
        int s = std::max(0, ev.start);
        int e = std::min(HORIZON_MINUTES, ev.end);
        if (s < e) {
            raw.push_back(Interval{s, e});
        }
    }
    busy_ = merge_intervals(std::move(raw));
    occupied_ = busy_;
    total_busy_minutes_ = 0;
    for (const auto& iv : busy_) {
        total_busy_minutes_ += iv.length();
    }
}

bool IntervalManager::is_free(int start, int end) const {
    if (start < 0 || end > HORIZON_MINUTES || start >= end) return false;
    Interval candidate{start, end};
    for (const auto& iv : occupied_) {
        if (iv.start >= end) break;
        if (iv.overlaps(candidate)) return false;
    }
    return true;
}

std::optional<int> IntervalManager::find_earliest_slot(int min_start, int max_end, int duration) const {
    if (duration <= 0) return std::nullopt;
    int s = std::max(0, min_start);
    int limit = std::min(HORIZON_MINUTES, max_end);
    if (s + duration > limit) return std::nullopt;

    for (const auto& iv : occupied_) {
        if (iv.end <= s) {
            continue;
        }
        if (s + duration <= iv.start) {
            return s;
        }
        s = std::max(s, iv.end);
        if (s + duration > limit) {
            return std::nullopt;
        }
    }

    if (s + duration <= limit) {
        return s;
    }
    return std::nullopt;
}

void IntervalManager::add_scheduled(const Interval& interval) {
    scheduled_.push_back(interval);
    std::sort(scheduled_.begin(), scheduled_.end(), [](const Interval& a, const Interval& b) {
        return a.start < b.start;
    });
    insert_occupied(interval);
}

void IntervalManager::insert_occupied(const Interval& iv) {
    occupied_.push_back(iv);
    occupied_ = merge_intervals(std::move(occupied_));
}

}  // namespace lazy_planner
