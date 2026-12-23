#include "time_engine.hpp"

#include <cctype>
#include <cstdio>

namespace lazy_planner {

namespace {

bool parse_int_digits(const std::string& s, size_t pos, size_t len, int& out) {
    if (pos + len > s.size()) return false;
    int val = 0;
    for (size_t i = 0; i < len; ++i) {
        unsigned char c = static_cast<unsigned char>(s[pos + i]);
        if (!std::isdigit(c)) return false;
        val = val * 10 + (c - '0');
    }
    out = val;
    return true;
}

}  // namespace

bool TimeEngine::is_valid_date(int y, int m, int d) {
    if (y < 1970 || y > 9999 || m < 1 || m > 12 || d < 1) return false;
    static const int days_in_month[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    int max_d = days_in_month[m - 1];
    bool leap = (y % 4 == 0 && (y % 100 != 0 || y % 400 == 0));
    if (m == 2 && leap) max_d = 29;
    return d <= max_d;
}

// Howard Hinnant's civil-from-days / days-from-civil algorithm
int64_t TimeEngine::days_from_civil(int y, unsigned m, unsigned d) {
    y -= m <= 2;
    const int era = (y >= 0 ? y : y - 399) / 400;
    const unsigned yoe = static_cast<unsigned>(y - era * 400);
    const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
    const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    return static_cast<int64_t>(era) * 146097 + static_cast<int64_t>(doe) - 719468;
}

void TimeEngine::civil_from_days(int64_t z, int& y, unsigned& m, unsigned& d) {
    z += 719468;
    const int64_t era = (z >= 0 ? z : z - 146096) / 146097;
    const unsigned doe = static_cast<unsigned>(z - era * 146097);
    const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    y = static_cast<int>(yoe) + static_cast<int>(era) * 400;
    const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    const unsigned mp = (5 * doy + 2) / 153;
    d = doy - (153 * mp + 2) / 5 + 1;
    m = mp + (mp < 10 ? 3 : -9);
    y += (m <= 2);
}

bool TimeEngine::parse_date(const std::string& date_str, Date& out_date) {
    if (date_str.size() != 10) return false;
    if (date_str[4] != '-' || date_str[7] != '-') return false;
    int y = 0, m = 0, d = 0;
    if (!parse_int_digits(date_str, 0, 4, y)) return false;
    if (!parse_int_digits(date_str, 5, 2, m)) return false;
    if (!parse_int_digits(date_str, 8, 2, d)) return false;
    if (!is_valid_date(y, m, d)) return false;
    out_date = Date{y, m, d};
    return true;
}

bool TimeEngine::parse_datetime_to_minutes(const std::string& week_start_str,
                                           const std::string& dt_str,
                                           int& out_minutes) {
    Date base;
    if (!parse_date(week_start_str, base)) return false;

    // Accept "YYYY-MM-DDTHH:MM" (len 16) or "YYYY-MM-DDTHH:MM:SS" (len 19, seconds must be 00)
    if (dt_str.size() != 16 && dt_str.size() != 19) return false;
    if (dt_str[10] != 'T' && dt_str[10] != ' ') return false;

    Date dt_date;
    if (!parse_date(dt_str.substr(0, 10), dt_date)) return false;
    if (dt_str[13] != ':') return false;

    int hour = 0, minute = 0;
    if (!parse_int_digits(dt_str, 11, 2, hour)) return false;
    if (!parse_int_digits(dt_str, 14, 2, minute)) return false;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return false;

    if (dt_str.size() == 19) {
        if (dt_str[16] != ':') return false;
        int sec = 0;
        if (!parse_int_digits(dt_str, 17, 2, sec)) return false;
        if (sec < 0 || sec > 59) return false;
    }

    int64_t base_days = days_from_civil(base.year, static_cast<unsigned>(base.month), static_cast<unsigned>(base.day));
    int64_t dt_days = days_from_civil(dt_date.year, static_cast<unsigned>(dt_date.month), static_cast<unsigned>(dt_date.day));
    int64_t diff_minutes = (dt_days - base_days) * 1440 + hour * 60 + minute;
    if (diff_minutes < -1000000 || diff_minutes > 1000000) return false;

    out_minutes = static_cast<int>(diff_minutes);
    return true;
}

std::string TimeEngine::minutes_to_datetime(const std::string& week_start_str, int minutes) {
    Date base;
    if (!parse_date(week_start_str, base)) return "";
    int64_t base_days = days_from_civil(base.year, static_cast<unsigned>(base.month), static_cast<unsigned>(base.day));

    int64_t day_offset = minutes >= 0 ? (minutes / 1440) : ((minutes - 1439) / 1440);
    int rem = static_cast<int>(minutes - day_offset * 1440);
    int hour = rem / 60;
    int min = rem % 60;

    int y = 0;
    unsigned m = 0, d = 0;
    civil_from_days(base_days + day_offset, y, m, d);

    char buf[32];
    std::snprintf(buf, sizeof(buf), "%04d-%02u-%02uT%02d:%02d", y, m, d, hour, min);
    return std::string(buf);
}

}  // namespace lazy_planner
