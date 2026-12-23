#pragma once

#include <cstdint>
#include <optional>
#include <string>

namespace lazy_planner {

struct Date {
    int year = 0;
    int month = 0;
    int day = 0;

    bool operator==(const Date& other) const {
        return year == other.year && month == other.month && day == other.day;
    }
};

class TimeEngine {
public:
    static bool parse_date(const std::string& date_str, Date& out_date);
    static bool parse_datetime_to_minutes(const std::string& week_start_str,
                                          const std::string& dt_str,
                                          int& out_minutes);
    static std::string minutes_to_datetime(const std::string& week_start_str, int minutes);

    static int64_t days_from_civil(int y, unsigned m, unsigned d);
    static void civil_from_days(int64_t z, int& y, unsigned& m, unsigned& d);
    static bool is_valid_date(int y, int m, int d);
};

}  // namespace lazy_planner
