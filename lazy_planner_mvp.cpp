#include <algorithm>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <optional>
#include <queue>
#include <sstream>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace lazy_planner {

constexpr int HORIZON_DAYS = 7;
constexpr int MINUTES_PER_DAY = 1440;
constexpr int HORIZON_MINUTES = HORIZON_DAYS * MINUTES_PER_DAY;  // 10080

enum class PlanningMode { Lazy, Normal, Tryhard };

enum class SolverStatus { Optimal, Feasible, Infeasible, Timeout, InvalidInput };

inline std::string to_string(PlanningMode mode) {
    switch (mode) {
        case PlanningMode::Lazy: return "lazy";
        case PlanningMode::Normal: return "normal";
        case PlanningMode::Tryhard: return "tryhard";
    }
    return "normal";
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
};

struct ProblemInput {
    std::string week_start;
    PlanningMode mode = PlanningMode::Normal;
    int mandatory_priority_threshold = 0;
    int time_limit_ms = 5000;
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
    double mandatory_score = 0.0;
    double optional_score = 0.0;
    int total_scheduled_minutes = 0;
    int available_minutes = 0;
    double time_utilization = 0.0;
    long long solver_runtime_ms = 0;
    bool mandatory_satisfied = true;
    bool validator_passed = false;
    std::vector<ScheduledTask> scheduled_tasks;
    std::vector<UnscheduledTask> unscheduled_tasks;
    std::vector<std::string> errors;
    std::vector<std::string> warnings;
    std::vector<std::string> diagnostics;
};

class JsonParseError : public std::runtime_error {
public:
    explicit JsonParseError(const std::string& msg) : std::runtime_error(msg) {}
};

class JsonValue {
public:
    enum class Type { Null, Bool, Int, Double, String, Array, Object };
    using ArrayType = std::vector<JsonValue>;
    using ObjectType = std::vector<std::pair<std::string, JsonValue>>;

    JsonValue() : type_(Type::Null) {}
    JsonValue(std::nullptr_t) : type_(Type::Null) {}
    JsonValue(bool b) : type_(Type::Bool), bool_val_(b) {}
    JsonValue(int i) : type_(Type::Int), int_val_(i) {}
    JsonValue(int64_t i) : type_(Type::Int), int_val_(i) {}
    JsonValue(double d) : type_(Type::Double), double_val_(d) {}
    JsonValue(const char* s) : type_(Type::String), str_val_(s ? s : "") {}
    JsonValue(std::string s) : type_(Type::String), str_val_(std::move(s)) {}
    JsonValue(ArrayType a) : type_(Type::Array), arr_val_(std::move(a)) {}
    JsonValue(ObjectType o) : type_(Type::Object), obj_val_(std::move(o)) {}

    static JsonValue make_array() { return JsonValue(ArrayType{}); }
    static JsonValue make_object() { return JsonValue(ObjectType{}); }

    Type type() const { return type_; }
    bool is_null() const { return type_ == Type::Null; }
    bool is_bool() const { return type_ == Type::Bool; }
    bool is_int() const { return type_ == Type::Int; }
    bool is_number() const { return type_ == Type::Int || type_ == Type::Double; }
    bool is_string() const { return type_ == Type::String; }
    bool is_array() const { return type_ == Type::Array; }
    bool is_object() const { return type_ == Type::Object; }

    bool as_bool() const {
        if (type_ != Type::Bool) throw JsonParseError("Expected boolean");
        return bool_val_;
    }
    int64_t as_int() const {
        if (type_ != Type::Int) throw JsonParseError("Expected integer");
        return int_val_;
    }
    double as_double() const {
        if (type_ == Type::Double) return double_val_;
        if (type_ == Type::Int) return static_cast<double>(int_val_);
        throw JsonParseError("Expected number");
    }
    const std::string& as_string() const {
        if (type_ != Type::String) throw JsonParseError("Expected string");
        return str_val_;
    }
    const ArrayType& as_array() const {
        if (type_ != Type::Array) throw JsonParseError("Expected array");
        return arr_val_;
    }
    ArrayType& as_array() {
        if (type_ != Type::Array) throw JsonParseError("Expected array");
        return arr_val_;
    }
    const ObjectType& as_object() const {
        if (type_ != Type::Object) throw JsonParseError("Expected object");
        return obj_val_;
    }
    ObjectType& as_object() {
        if (type_ != Type::Object) throw JsonParseError("Expected object");
        return obj_val_;
    }

    bool contains(const std::string& key) const { return find(key) != nullptr; }
    const JsonValue* find(const std::string& key) const {
        if (type_ != Type::Object) return nullptr;
        for (const auto& kv : obj_val_) {
            if (kv.first == key) return &kv.second;
        }
        return nullptr;
    }

    void set(const std::string& key, JsonValue val) {
        if (type_ != Type::Object) {
            type_ = Type::Object;
            obj_val_.clear();
        }
        for (auto& kv : obj_val_) {
            if (kv.first == key) {
                kv.second = std::move(val);
                return;
            }
        }
        obj_val_.emplace_back(key, std::move(val));
    }

    void push_back(JsonValue val) {
        if (type_ != Type::Array) {
            type_ = Type::Array;
            arr_val_.clear();
        }
        arr_val_.push_back(std::move(val));
    }

    std::string dump(int indent = 2) const {
        std::string out;
        dump_to(out, indent, 0);
        return out;
    }

    static JsonValue parse(const std::string& text);

private:
    Type type_ = Type::Null;
    bool bool_val_ = false;
    int64_t int_val_ = 0;
    double double_val_ = 0.0;
    std::string str_val_;
    ArrayType arr_val_;
    ObjectType obj_val_;

    static void escape_string(const std::string& s, std::string& out) {
        out.push_back('"');
        for (unsigned char c : s) {
            switch (c) {
                case '"': out += "\\\""; break;
                case '\\': out += "\\\\"; break;
                case '\b': out += "\\b"; break;
                case '\f': out += "\\f"; break;
                case '\n': out += "\\n"; break;
                case '\r': out += "\\r"; break;
                case '\t': out += "\\t"; break;
                default:
                    if (c < 0x20) {
                        char buf[8];
                        std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                        out += buf;
                    } else {
                        out.push_back(static_cast<char>(c));
                    }
                    break;
            }
        }
        out.push_back('"');
    }

    void dump_to(std::string& out, int indent, int depth) const {
        switch (type_) {
            case Type::Null: out += "null"; break;
            case Type::Bool: out += (bool_val_ ? "true" : "false"); break;
            case Type::Int: out += std::to_string(int_val_); break;
            case Type::Double: {
                std::ostringstream oss;
                oss << std::fixed << std::setprecision(2) << double_val_;
                out += oss.str();
                break;
            }
            case Type::String: escape_string(str_val_, out); break;
            case Type::Array: {
                if (arr_val_.empty()) {
                    out += "[]";
                    break;
                }
                out.push_back('[');
                for (size_t i = 0; i < arr_val_.size(); ++i) {
                    if (i > 0) out.push_back(',');
                    if (indent > 0) {
                        out.push_back('\n');
                        out.append((depth + 1) * indent, ' ');
                    }
                    arr_val_[i].dump_to(out, indent, depth + 1);
                }
                if (indent > 0) {
                    out.push_back('\n');
                    out.append(depth * indent, ' ');
                }
                out.push_back(']');
                break;
            }
            case Type::Object: {
                if (obj_val_.empty()) {
                    out += "{}";
                    break;
                }
                out.push_back('{');
                for (size_t i = 0; i < obj_val_.size(); ++i) {
                    if (i > 0) out.push_back(',');
                    if (indent > 0) {
                        out.push_back('\n');
                        out.append((depth + 1) * indent, ' ');
                    }
                    escape_string(obj_val_[i].first, out);
                    out += (indent > 0 ? ": " : ":");
                    obj_val_[i].second.dump_to(out, indent, depth + 1);
                }
                if (indent > 0) {
                    out.push_back('\n');
                    out.append(depth * indent, ' ');
                }
                out.push_back('}');
                break;
            }
        }
    }
};

namespace detail {

class JsonParser {
public:
    explicit JsonParser(const std::string& text) : s_(text), pos_(0), line_(1), col_(1) {}

    JsonValue parse_root() {
        skip_ws();
        JsonValue val = parse_value();
        skip_ws();
        if (pos_ != s_.size()) error("Unexpected trailing characters");
        return val;
    }

private:
    const std::string& s_;
    size_t pos_;
    int line_;
    int col_;

    [[noreturn]] void error(const std::string& msg) const {
        std::ostringstream oss;
        oss << "JSON parse error at line " << line_ << ", col " << col_ << ": " << msg;
        throw JsonParseError(oss.str());
    }

    char peek() const { return pos_ < s_.size() ? s_[pos_] : '\0'; }

    char get() {
        if (pos_ >= s_.size()) error("Unexpected end of input");
        char c = s_[pos_++];
        if (c == '\n') {
            ++line_;
            col_ = 1;
        } else {
            ++col_;
        }
        return c;
    }

    void skip_ws() {
        while (pos_ < s_.size()) {
            char c = s_[pos_];
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') get();
            else break;
        }
    }

    JsonValue parse_value() {
        skip_ws();
        char c = peek();
        if (c == '\0') error("Unexpected end of input");
        if (c == 'n') { expect_literal("null"); return JsonValue(nullptr); }
        if (c == 't') { expect_literal("true"); return JsonValue(true); }
        if (c == 'f') { expect_literal("false"); return JsonValue(false); }
        if (c == '"') return JsonValue(parse_string());
        if (c == '[') return parse_array();
        if (c == '{') return parse_object();
        if (c == '-' || std::isdigit(static_cast<unsigned char>(c))) return parse_number();
        error(std::string("Unexpected character '") + c + "'");
    }

    void expect_literal(const char* lit) {
        for (const char* p = lit; *p; ++p) {
            if (pos_ >= s_.size() || get() != *p) {
                error(std::string("Expected '") + lit + "'");
            }
        }
    }

    static void append_utf8(uint32_t cp, std::string& out) {
        if (cp <= 0x7F) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | ((cp >> 6) & 0x1F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | ((cp >> 12) & 0x0F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else {
            out.push_back(static_cast<char>(0xF0 | ((cp >> 18) & 0x07)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }

    uint32_t parse_hex4() {
        uint32_t val = 0;
        for (int i = 0; i < 4; ++i) {
            char c = get();
            val <<= 4;
            if (c >= '0' && c <= '9') val |= (c - '0');
            else if (c >= 'a' && c <= 'f') val |= (10 + c - 'a');
            else if (c >= 'A' && c <= 'F') val |= (10 + c - 'A');
            else error("Invalid hex digit in unicode escape");
        }
        return val;
    }

    std::string parse_string() {
        if (get() != '"') error("Expected '\"'");
        std::string out;
        while (pos_ < s_.size()) {
            char c = get();
            if (c == '"') return out;
            if (static_cast<unsigned char>(c) < 0x20) error("Unescaped control character in string");
            if (c == '\\') {
                char esc = get();
                switch (esc) {
                    case '"': out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        uint32_t cp = parse_hex4();
                        if (cp >= 0xD800 && cp <= 0xDBFF && pos_ + 1 < s_.size() &&
                            s_[pos_] == '\\' && s_[pos_ + 1] == 'u') {
                            get();
                            get();
                            uint32_t low = parse_hex4();
                            if (low >= 0xDC00 && low <= 0xDFFF) {
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                            }
                        }
                        append_utf8(cp, out);
                        break;
                    }
                    default: error("Invalid escape sequence");
                }
            } else {
                out.push_back(c);
            }
        }
        error("Unterminated string");
    }

    JsonValue parse_number() {
        size_t start = pos_;
        bool is_float = false;
        if (peek() == '-') get();
        if (!std::isdigit(static_cast<unsigned char>(peek()))) error("Invalid number");
        if (peek() == '0') get();
        else while (std::isdigit(static_cast<unsigned char>(peek()))) get();
        if (peek() == '.') {
            is_float = true;
            get();
            if (!std::isdigit(static_cast<unsigned char>(peek()))) error("Invalid fraction in number");
            while (std::isdigit(static_cast<unsigned char>(peek()))) get();
        }
        if (peek() == 'e' || peek() == 'E') {
            is_float = true;
            get();
            if (peek() == '+' || peek() == '-') get();
            if (!std::isdigit(static_cast<unsigned char>(peek()))) error("Invalid exponent in number");
            while (std::isdigit(static_cast<unsigned char>(peek()))) get();
        }
        std::string num_str = s_.substr(start, pos_ - start);
        if (!is_float) {
            char* endp = nullptr;
            long long val = std::strtoll(num_str.c_str(), &endp, 10);
            if (endp == num_str.c_str() + num_str.size()) {
                return JsonValue(static_cast<int64_t>(val));
            }
        }
        char* endp = nullptr;
        double dval = std::strtod(num_str.c_str(), &endp);
        if (endp != num_str.c_str() + num_str.size() || !std::isfinite(dval)) {
            error("Number out of range");
        }
        return JsonValue(dval);
    }

    JsonValue parse_array() {
        get();
        JsonValue arr = JsonValue::make_array();
        skip_ws();
        if (peek() == ']') { get(); return arr; }
        while (true) {
            arr.push_back(parse_value());
            skip_ws();
            char c = peek();
            if (c == ']') { get(); return arr; }
            if (c != ',') error("Expected ',' or ']' in array");
            get();
        }
    }

    JsonValue parse_object() {
        get();
        JsonValue obj = JsonValue::make_object();
        skip_ws();
        if (peek() == '}') { get(); return obj; }
        while (true) {
            skip_ws();
            if (peek() != '"') error("Expected string key in object");
            std::string key = parse_string();
            skip_ws();
            if (get() != ':') error("Expected ':' after object key");
            obj.set(key, parse_value());
            skip_ws();
            char c = peek();
            if (c == '}') { get(); return obj; }
            if (c != ',') error("Expected ',' or '}' in object");
            get();
        }
    }
};

}  // namespace detail

inline JsonValue JsonValue::parse(const std::string& text) {
    detail::JsonParser parser(text);
    return parser.parse_root();
}

struct Date {
    int year = 0;
    int month = 0;
    int day = 0;
};

class TimeEngine {
public:
    static bool is_valid_date(int y, int m, int d) {
        if (y < 1970 || y > 9999 || m < 1 || m > 12 || d < 1) return false;
        static const int days_in_month[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
        int max_d = days_in_month[m - 1];
        bool leap = (y % 4 == 0 && (y % 100 != 0 || y % 400 == 0));
        if (m == 2 && leap) max_d = 29;
        return d <= max_d;
    }

    static int64_t days_from_civil(int y, unsigned m, unsigned d) {
        y -= m <= 2;
        const int era = (y >= 0 ? y : y - 399) / 400;
        const unsigned yoe = static_cast<unsigned>(y - era * 400);
        const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
        const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        return static_cast<int64_t>(era) * 146097 + static_cast<int64_t>(doe) - 719468;
    }

    static void civil_from_days(int64_t z, int& y, unsigned& m, unsigned& d) {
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

    static bool parse_date(const std::string& date_str, Date& out_date) {
        if (date_str.size() != 10 || date_str[4] != '-' || date_str[7] != '-') return false;
        int y = 0, m = 0, d = 0;
        if (!parse_digits(date_str, 0, 4, y) ||
            !parse_digits(date_str, 5, 2, m) ||
            !parse_digits(date_str, 8, 2, d)) {
            return false;
        }
        if (!is_valid_date(y, m, d)) return false;
        out_date = Date{y, m, d};
        return true;
    }

    static bool parse_datetime_to_minutes(const std::string& week_start_str,
                                          const std::string& dt_str,
                                          int& out_minutes) {
        Date base;
        if (!parse_date(week_start_str, base)) return false;
        if (dt_str.size() != 16 && dt_str.size() != 19) return false;
        if (dt_str[10] != 'T' && dt_str[10] != ' ') return false;

        Date dt_date;
        if (!parse_date(dt_str.substr(0, 10), dt_date)) return false;
        if (dt_str[13] != ':') return false;

        int hour = 0, minute = 0;
        if (!parse_digits(dt_str, 11, 2, hour) || !parse_digits(dt_str, 14, 2, minute)) return false;
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return false;

        if (dt_str.size() == 19) {
            if (dt_str[16] != ':') return false;
            int sec = 0;
            if (!parse_digits(dt_str, 17, 2, sec) || sec < 0 || sec > 59) return false;
        }

        int64_t base_days = days_from_civil(base.year, static_cast<unsigned>(base.month), static_cast<unsigned>(base.day));
        int64_t dt_days = days_from_civil(dt_date.year, static_cast<unsigned>(dt_date.month), static_cast<unsigned>(dt_date.day));
        int64_t diff_minutes = (dt_days - base_days) * 1440 + hour * 60 + minute;
        if (diff_minutes < -1000000 || diff_minutes > 1000000) return false;

        out_minutes = static_cast<int>(diff_minutes);
        return true;
    }

    static std::string minutes_to_datetime(const std::string& week_start_str, int minutes) {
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

private:
    static bool parse_digits(const std::string& s, size_t pos, size_t len, int& out) {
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
};

class IntervalManager {
public:
    explicit IntervalManager(const std::vector<BusyEvent>& busy_events) {
        std::vector<Interval> raw;
        raw.reserve(busy_events.size());
        for (const auto& ev : busy_events) {
            int s = std::max(0, ev.start);
            int e = std::min(HORIZON_MINUTES, ev.end);
            if (s < e) raw.push_back(Interval{s, e});
        }
        busy_ = merge_intervals(std::move(raw));
        occupied_ = busy_;
        total_busy_minutes_ = 0;
        for (const auto& iv : busy_) total_busy_minutes_ += iv.length();
    }

    int total_busy_minutes() const { return total_busy_minutes_; }
    int total_available_minutes() const { return HORIZON_MINUTES - total_busy_minutes_; }

    std::optional<int> find_earliest_slot(int min_start, int max_end, int duration) const {
        if (duration <= 0) return std::nullopt;
        int s = std::max(0, min_start);
        int limit = std::min(HORIZON_MINUTES, max_end);
        if (s + duration > limit) return std::nullopt;

        for (const auto& iv : occupied_) {
            if (iv.end <= s) continue;
            if (s + duration <= iv.start) return s;
            s = std::max(s, iv.end);
            if (s + duration > limit) return std::nullopt;
        }
        if (s + duration <= limit) return s;
        return std::nullopt;
    }

    void add_scheduled(const Interval& interval) {
        scheduled_.push_back(interval);
        std::sort(scheduled_.begin(), scheduled_.end(), [](const Interval& a, const Interval& b) {
            return a.start < b.start;
        });
        occupied_.push_back(interval);
        occupied_ = merge_intervals(std::move(occupied_));
    }

private:
    std::vector<Interval> busy_;
    std::vector<Interval> scheduled_;
    std::vector<Interval> occupied_;
    int total_busy_minutes_ = 0;

    static std::vector<Interval> merge_intervals(std::vector<Interval> intervals) {
        if (intervals.empty()) return {};
        std::sort(intervals.begin(), intervals.end(), [](const Interval& a, const Interval& b) {
            return a.start != b.start ? a.start < b.start : a.end < b.end;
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
};

class ScoreEngine {
public:
    static double task_score(int priority, int duration_minutes) {
        if (priority <= 0 || duration_minutes <= 0) return 0.0;
        return static_cast<double>(priority) * std::sqrt(static_cast<double>(duration_minutes) / 30.0);
    }
};

class InputParserAndValidator {
public:
    static bool parse_and_validate(const JsonValue& root,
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

        if (const JsonValue* mode_val = root.find("mode")) {
            if (!mode_val->is_string()) {
                errors.push_back("'mode' must be a string ('lazy', 'normal', or 'tryhard')");
            } else {
                const std::string& m = mode_val->as_string();
                if (m == "lazy") out.mode = PlanningMode::Lazy;
                else if (m == "normal") out.mode = PlanningMode::Normal;
                else if (m == "tryhard") out.mode = PlanningMode::Tryhard;
                else errors.push_back("Invalid 'mode': '" + m + "'");
            }
        }

        if (const JsonValue* thresh_val = root.find("mandatory_priority_threshold")) {
            if (!thresh_val->is_int() || thresh_val->as_int() < 0 || thresh_val->as_int() > 5) {
                errors.push_back("'mandatory_priority_threshold' must be an integer between 0 and 5");
            } else {
                out.mandatory_priority_threshold = static_cast<int>(thresh_val->as_int());
            }
        }

        if (const JsonValue* tl_val = root.find("time_limit_ms")) {
            if (!tl_val->is_int() || tl_val->as_int() <= 0) {
                errors.push_back("'time_limit_ms' must be a positive integer");
            } else {
                out.time_limit_ms = static_cast<int>(tl_val->as_int());
            }
        }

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
                        if (!title_v->is_string()) errors.push_back(prefix + " 'title' must be a string");
                        else ev.title = title_v->as_string();
                    }
                    if (const JsonValue* type_v = item.find("type")) {
                        if (type_v->is_string()) ev.type = type_v->as_string();
                    }
                    const JsonValue* start_v = item.find("start");
                    const JsonValue* end_v = item.find("end");
                    if (!start_v || !start_v->is_string() || !end_v || !end_v->is_string()) {
                        errors.push_back(prefix + " ('" + ev.id + "') missing 'start' or 'end'");
                        continue;
                    }
                    if (!TimeEngine::parse_datetime_to_minutes(out.week_start, start_v->as_string(), ev.start) ||
                        !TimeEngine::parse_datetime_to_minutes(out.week_start, end_v->as_string(), ev.end)) {
                        errors.push_back(prefix + " ('" + ev.id + "') invalid datetime");
                        continue;
                    }
                    if (ev.start >= ev.end) {
                        errors.push_back(prefix + " ('" + ev.id + "') must have start < end");
                        continue;
                    }
                    if (ev.end <= 0 || ev.start >= HORIZON_MINUTES) {
                        warnings.push_back("Busy event '" + ev.id + "' lies outside the 7-day horizon");
                    } else if (ev.start < 0 || ev.end > HORIZON_MINUTES) {
                        warnings.push_back("Busy event '" + ev.id + "' extends outside the 7-day horizon and will be clipped");
                    }
                    out.busy_events.push_back(std::move(ev));
                }
            }
        }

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
                if (!title_v->is_string()) errors.push_back(prefix + " 'title' must be a string");
                else t.title = title_v->as_string();
            }
            const JsonValue* dur_v = item.find("duration_minutes");
            if (!dur_v || !dur_v->is_int() || dur_v->as_int() <= 0 || dur_v->as_int() > HORIZON_MINUTES) {
                errors.push_back(prefix + " ('" + t.id + "') invalid 'duration_minutes'");
            } else {
                t.duration_minutes = static_cast<int>(dur_v->as_int());
            }
            const JsonValue* prio_v = item.find("priority");
            if (!prio_v || !prio_v->is_int() || prio_v->as_int() < 1 || prio_v->as_int() > 5) {
                errors.push_back(prefix + " ('" + t.id + "') 'priority' must be 1..5");
            } else {
                t.priority = static_cast<int>(prio_v->as_int());
            }
            if (const JsonValue* mand_v = item.find("mandatory")) {
                if (!mand_v->is_bool()) errors.push_back(prefix + " 'mandatory' must be boolean");
                else t.mandatory = mand_v->as_bool();
            }
            if (out.mandatory_priority_threshold > 0 && t.priority >= out.mandatory_priority_threshold) {
                t.mandatory = true;
            }
            if (const JsonValue* es_v = item.find("earliest_start")) {
                if (!es_v->is_null()) {
                    int es_min = 0;
                    if (!es_v->is_string() || !TimeEngine::parse_datetime_to_minutes(out.week_start, es_v->as_string(), es_min)) {
                        errors.push_back(prefix + " ('" + t.id + "') invalid 'earliest_start'");
                    } else {
                        t.earliest_start = es_min;
                    }
                }
            }
            if (const JsonValue* dl_v = item.find("deadline")) {
                if (!dl_v->is_null()) {
                    int dl_min = 0;
                    if (!dl_v->is_string() || !TimeEngine::parse_datetime_to_minutes(out.week_start, dl_v->as_string(), dl_min)) {
                        errors.push_back(prefix + " ('" + t.id + "') invalid 'deadline'");
                    } else {
                        t.deadline = dl_min;
                    }
                }
            }
            if (t.earliest_start.has_value() && t.deadline.has_value()) {
                if (*t.earliest_start >= *t.deadline ||
                    (t.duration_minutes > 0 && *t.earliest_start + t.duration_minutes > *t.deadline)) {
                    errors.push_back("Task '" + t.id + "' has incompatible earliest_start/deadline/duration");
                }
            }
            if (const JsonValue* deps_v = item.find("dependencies")) {
                if (!deps_v->is_array()) {
                    errors.push_back(prefix + " 'dependencies' must be an array");
                } else {
                    for (const auto& d : deps_v->as_array()) {
                        if (!d.is_string() || d.as_string().empty()) {
                            errors.push_back(prefix + " dependency must be a non-empty string");
                        } else {
                            t.dependencies.push_back(d.as_string());
                        }
                    }
                }
            }
            out.tasks.push_back(std::move(t));
        }

        if (errors.empty()) check_dag(out.tasks, errors);
        return errors.empty();
    }

private:
    static bool check_dag(const std::vector<Task>& tasks, std::vector<std::string>& errors) {
        std::unordered_map<std::string, size_t> id_to_idx;
        for (size_t i = 0; i < tasks.size(); ++i) id_to_idx[tasks[i].id] = i;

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
};

class SolutionValidator {
public:
    static bool validate(const ProblemInput& input,
                         const SolverOutput& output,
                         std::vector<std::string>& errors) {
        errors.clear();
        if (output.status == SolverStatus::InvalidInput || output.status == SolverStatus::Infeasible) {
            return true;
        }

        std::unordered_map<std::string, const Task*> task_map;
        for (const auto& t : input.tasks) task_map[t.id] = &t;

        std::unordered_set<std::string> seen_ids;
        std::vector<Interval> scheduled_intervals;
        scheduled_intervals.reserve(output.scheduled_tasks.size());

        for (const auto& st : output.scheduled_tasks) {
            auto it = task_map.find(st.id);
            if (it == task_map.end()) {
                errors.push_back("Validator: unknown scheduled task '" + st.id + "'");
                continue;
            }
            if (!seen_ids.insert(st.id).second) {
                errors.push_back("Validator: duplicate scheduled task '" + st.id + "'");
                continue;
            }
            const Task* t = it->second;
            if (st.start < 0 || st.end > HORIZON_MINUTES) {
                errors.push_back("Validator: task '" + st.id + "' outside 7-day horizon");
            }
            if (st.end - st.start != t->duration_minutes) {
                errors.push_back("Validator: task '" + st.id + "' duration mismatch");
            }
            if (t->earliest_start.has_value() && st.start < *t->earliest_start) {
                errors.push_back("Validator: task '" + st.id + "' starts before earliest_start");
            }
            if (t->deadline.has_value() && st.end > *t->deadline) {
                errors.push_back("Validator: task '" + st.id + "' ends after deadline");
            }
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

        std::sort(scheduled_intervals.begin(), scheduled_intervals.end(), [](const Interval& a, const Interval& b) {
            return a.start < b.start;
        });
        for (size_t i = 1; i < scheduled_intervals.size(); ++i) {
            if (scheduled_intervals[i].start < scheduled_intervals[i - 1].end) {
                errors.push_back("Validator: overlapping scheduled tasks detected");
                break;
            }
        }
        for (const auto& t : input.tasks) {
            if (t.mandatory && seen_ids.find(t.id) == seen_ids.end()) {
                errors.push_back("Validator: mandatory task '" + t.id + "' missing from schedule");
            }
        }
        return errors.empty();
    }
};

class Solver {
public:
    static SolverOutput solve(const ProblemInput& input) {
        auto t_start = std::chrono::steady_clock::now();

        SolverOutput out;
        out.week_start = input.week_start;
        IntervalManager base_mgr(input.busy_events);
        out.available_minutes = base_mgr.total_available_minutes();

        std::vector<const Task*> mandatory_tasks;
        std::vector<const Task*> optional_tasks;
        for (const auto& t : input.tasks) {
            if (t.mandatory) mandatory_tasks.push_back(&t);
            else optional_tasks.push_back(&t);
        }

        IntervalManager after_mandatory_mgr = base_mgr;
        std::vector<ScheduledTask> mandatory_scheduled;
        std::vector<std::string> failed_mandatory_ids;
        bool mandatory_ok = true;

        if (!mandatory_tasks.empty()) {
            std::vector<const Task*> order1 = mandatory_tasks;
            std::sort(order1.begin(), order1.end(), [](const Task* a, const Task* b) {
                int dl_a = effective_dl(*a);
                int dl_b = effective_dl(*b);
                if (dl_a != dl_b) return dl_a < dl_b;
                int slack_a = (dl_a - effective_es(*a)) - a->duration_minutes;
                int slack_b = (dl_b - effective_es(*b)) - b->duration_minutes;
                if (slack_a != slack_b) return slack_a < slack_b;
                if (a->duration_minutes != b->duration_minutes) return a->duration_minutes > b->duration_minutes;
                return a->id < b->id;
            });
            mandatory_ok = try_place_mandatory(order1, base_mgr, after_mandatory_mgr, mandatory_scheduled, failed_mandatory_ids);

            if (!mandatory_ok) {
                std::vector<const Task*> order2 = mandatory_tasks;
                std::sort(order2.begin(), order2.end(), [](const Task* a, const Task* b) {
                    int slack_a = (effective_dl(*a) - effective_es(*a)) - a->duration_minutes;
                    int slack_b = (effective_dl(*b) - effective_es(*b)) - b->duration_minutes;
                    if (slack_a != slack_b) return slack_a < slack_b;
                    if (a->duration_minutes != b->duration_minutes) return a->duration_minutes > b->duration_minutes;
                    return a->id < b->id;
                });
                IntervalManager mgr2 = base_mgr;
                std::vector<ScheduledTask> sched2;
                std::vector<std::string> fail2;
                if (try_place_mandatory(order2, base_mgr, mgr2, sched2, fail2)) {
                    mandatory_ok = true;
                    after_mandatory_mgr = std::move(mgr2);
                    mandatory_scheduled = std::move(sched2);
                    failed_mandatory_ids.clear();
                } else if (fail2.size() < failed_mandatory_ids.size()) {
                    failed_mandatory_ids = std::move(fail2);
                }
            }
        }

        if (!mandatory_ok) {
            out.status = SolverStatus::Infeasible;
            out.mandatory_satisfied = false;
            out.diagnostics.push_back("Unable to schedule all mandatory tasks within constraints.");
            std::unordered_set<std::string> failed_set(failed_mandatory_ids.begin(), failed_mandatory_ids.end());
            for (const Task* t : mandatory_tasks) {
                if (failed_set.count(t->id)) {
                    std::string reason = "NO_FEASIBLE_SLOT_FOR_MANDATORY";
                    can_ever_fit_horizon(*t, reason);
                    out.unscheduled_tasks.push_back(UnscheduledTask{t->id, t->title, true, t->priority, reason});
                    out.diagnostics.push_back("Mandatory task '" + t->id + "' could not be scheduled (" + reason + ")");
                }
            }
            for (const Task* t : optional_tasks) {
                out.unscheduled_tasks.push_back(UnscheduledTask{t->id, t->title, false, t->priority, "MANDATORY_INFEASIBLE"});
            }
            auto t_end = std::chrono::steady_clock::now();
            out.solver_runtime_ms = std::chrono::duration_cast<std::chrono::milliseconds>(t_end - t_start).count();
            std::vector<std::string> val_errors;
            out.validator_passed = SolutionValidator::validate(input, out, val_errors);
            return out;
        }

        GreedyOptionalResult best_opt;
        if (!optional_tasks.empty()) {
            std::vector<const Task*> opt_density = optional_tasks;
            std::sort(opt_density.begin(), opt_density.end(), [](const Task* a, const Task* b) {
                double da = ScoreEngine::task_score(a->priority, a->duration_minutes) / a->duration_minutes;
                double db = ScoreEngine::task_score(b->priority, b->duration_minutes) / b->duration_minutes;
                if (da != db) return da > db;
                int dl_a = effective_dl(*a);
                int dl_b = effective_dl(*b);
                if (dl_a != dl_b) return dl_a < dl_b;
                return a->id < b->id;
            });
            best_opt = run_optional_greedy(opt_density, after_mandatory_mgr);

            std::vector<const Task*> opt_score = optional_tasks;
            std::sort(opt_score.begin(), opt_score.end(), [](const Task* a, const Task* b) {
                double sa = ScoreEngine::task_score(a->priority, a->duration_minutes);
                double sb = ScoreEngine::task_score(b->priority, b->duration_minutes);
                if (sa != sb) return sa > sb;
                if (a->duration_minutes != b->duration_minutes) return a->duration_minutes < b->duration_minutes;
                return a->id < b->id;
            });
            GreedyOptionalResult res_b = run_optional_greedy(opt_score, after_mandatory_mgr);
            if (res_b.optional_score > best_opt.optional_score) best_opt = std::move(res_b);

            std::vector<const Task*> opt_edf = optional_tasks;
            std::sort(opt_edf.begin(), opt_edf.end(), [](const Task* a, const Task* b) {
                int dl_a = effective_dl(*a);
                int dl_b = effective_dl(*b);
                if (dl_a != dl_b) return dl_a < dl_b;
                double sa = ScoreEngine::task_score(a->priority, a->duration_minutes);
                double sb = ScoreEngine::task_score(b->priority, b->duration_minutes);
                if (sa != sb) return sa > sb;
                return a->id < b->id;
            });
            GreedyOptionalResult res_c = run_optional_greedy(opt_edf, after_mandatory_mgr);
            if (res_c.optional_score > best_opt.optional_score) best_opt = std::move(res_c);
        } else {
            best_opt.optional_score = 0.0;
        }

        out.mandatory_satisfied = true;
        out.scheduled_tasks = std::move(mandatory_scheduled);
        out.scheduled_tasks.insert(out.scheduled_tasks.end(),
                                   best_opt.scheduled.begin(),
                                   best_opt.scheduled.end());
        std::sort(out.scheduled_tasks.begin(), out.scheduled_tasks.end(), [](const ScheduledTask& a, const ScheduledTask& b) {
            return a.start != b.start ? a.start < b.start : a.id < b.id;
        });
        out.unscheduled_tasks = std::move(best_opt.unscheduled);

        double mand_score = 0.0;
        double opt_score = 0.0;
        int total_mins = 0;
        for (const auto& st : out.scheduled_tasks) {
            total_mins += (st.end - st.start);
            if (st.mandatory) mand_score += st.score;
            else opt_score += st.score;
        }
        out.mandatory_score = mand_score;
        out.optional_score = opt_score;
        out.score = mand_score + opt_score;
        out.total_scheduled_minutes = total_mins;
        out.time_utilization = out.available_minutes > 0
                                   ? static_cast<double>(total_mins) / static_cast<double>(out.available_minutes)
                                   : 0.0;
        out.status = out.unscheduled_tasks.empty() ? SolverStatus::Optimal : SolverStatus::Feasible;

        std::vector<std::string> val_errors;
        out.validator_passed = SolutionValidator::validate(input, out, val_errors);
        if (!out.validator_passed) {
            for (const auto& e : val_errors) out.errors.push_back(e);
            out.diagnostics.push_back("Internal error: generated schedule failed independent validation.");
        }

        auto t_end = std::chrono::steady_clock::now();
        out.solver_runtime_ms = std::chrono::duration_cast<std::chrono::milliseconds>(t_end - t_start).count();
        return out;
    }

private:
    struct GreedyOptionalResult {
        double optional_score = -1.0;
        std::vector<ScheduledTask> scheduled;
        std::vector<UnscheduledTask> unscheduled;
    };

    static int effective_es(const Task& t) { return std::max(0, t.earliest_start.value_or(0)); }
    static int effective_dl(const Task& t) { return std::min(HORIZON_MINUTES, t.deadline.value_or(HORIZON_MINUTES)); }

    static bool can_ever_fit_horizon(const Task& t, std::string& reason_out) {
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

    static bool try_place_mandatory(const std::vector<const Task*>& ordered_mandatory,
                                    IntervalManager mgr,
                                    IntervalManager& out_mgr,
                                    std::vector<ScheduledTask>& out_scheduled,
                                    std::vector<std::string>& out_failed_ids) {
        out_scheduled.clear();
        out_failed_ids.clear();
        for (const Task* t : ordered_mandatory) {
            std::string reason;
            if (!can_ever_fit_horizon(*t, reason)) {
                out_failed_ids.push_back(t->id);
                continue;
            }
            auto slot = mgr.find_earliest_slot(effective_es(*t), effective_dl(*t), t->duration_minutes);
            if (!slot.has_value()) {
                out_failed_ids.push_back(t->id);
                continue;
            }
            int start = *slot;
            int end = start + t->duration_minutes;
            mgr.add_scheduled(Interval{start, end});
            out_scheduled.push_back(ScheduledTask{
                t->id, t->title, start, end, true, t->priority,
                ScoreEngine::task_score(t->priority, t->duration_minutes)
            });
        }
        if (!out_failed_ids.empty()) return false;
        out_mgr = std::move(mgr);
        return true;
    }

    static GreedyOptionalResult run_optional_greedy(const std::vector<const Task*>& ordered_optional,
                                                    IntervalManager mgr) {
        GreedyOptionalResult res;
        res.optional_score = 0.0;
        for (const Task* t : ordered_optional) {
            std::string reason;
            if (!can_ever_fit_horizon(*t, reason)) {
                res.unscheduled.push_back(UnscheduledTask{t->id, t->title, false, t->priority, reason});
                continue;
            }
            auto slot = mgr.find_earliest_slot(effective_es(*t), effective_dl(*t), t->duration_minutes);
            if (!slot.has_value()) {
                res.unscheduled.push_back(UnscheduledTask{t->id, t->title, false, t->priority, "NO_FEASIBLE_SLOT"});
                continue;
            }
            int start = *slot;
            int end = start + t->duration_minutes;
            double sc = ScoreEngine::task_score(t->priority, t->duration_minutes);
            mgr.add_scheduled(Interval{start, end});
            res.optional_score += sc;
            res.scheduled.push_back(ScheduledTask{t->id, t->title, start, end, false, t->priority, sc});
        }
        return res;
    }
};

class Serializer {
public:
    static JsonValue to_json(const SolverOutput& output) {
        JsonValue root = JsonValue::make_object();
        root.set("status", to_string(output.status));
        root.set("score", round2(output.score));
        root.set("mandatory_score", round2(output.mandatory_score));
        root.set("optional_score", round2(output.optional_score));
        root.set("mandatory_satisfied", output.mandatory_satisfied);
        root.set("validator_passed", output.validator_passed);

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

        root.set("total_scheduled_minutes", output.total_scheduled_minutes);
        root.set("available_minutes", output.available_minutes);
        root.set("time_utilization", round2(output.time_utilization));
        root.set("solver_runtime_ms", static_cast<int64_t>(output.solver_runtime_ms));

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

    static std::string serialize(const SolverOutput& output, int indent = 2) {
        return to_json(output).dump(indent);
    }

private:
    static double round2(double v) { return std::round(v * 100.0) / 100.0; }
};

}  
namespace {

void print_usage(const char* prog) {
    std::cerr << "Usage: " << prog << " [--input <path> | <path>] [--output <path>] [--compact]\n"
              << "  Reads JSON problem from <path> (or stdin if '-' or omitted) and writes JSON solution.\n";
}

bool read_all_stream(std::istream& in, std::string& out) {
    std::ostringstream oss;
    oss << in.rdbuf();
    out = oss.str();
    return !in.bad();
}

} 
int main(int argc, char* argv[]) {
    using namespace lazy_planner;

    std::string input_path;
    std::string output_path;
    int indent = 2;

    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        if (arg == "-h" || arg == "--help") {
            print_usage(argv[0]);
            return 0;
        } else if (arg == "-i" || arg == "--input") {
            if (i + 1 >= argc) { std::cerr << "Error: --input requires a path\n"; return 2; }
            input_path = argv[++i];
        } else if (arg == "-o" || arg == "--output") {
            if (i + 1 >= argc) { std::cerr << "Error: --output requires a path\n"; return 2; }
            output_path = argv[++i];
        } else if (arg == "--compact") {
            indent = 0;
        } else if (arg.rfind("-", 0) != 0 && input_path.empty()) {
            input_path = arg;
        } else if (arg == "-") {
            input_path = "-";
        } else {
            std::cerr << "Unknown argument: " << arg << "\n";
            print_usage(argv[0]);
            return 2;
        }
    }

    std::string raw_json;
    if (input_path.empty() || input_path == "-") {
        if (!read_all_stream(std::cin, raw_json)) {
            std::cerr << "Error reading from stdin\n";
            return 2;
        }
    } else {
        std::ifstream ifs(input_path, std::ios::in | std::ios::binary);
        if (!ifs) {
            std::cerr << "Error: cannot open input file '" << input_path << "'\n";
            return 2;
        }
        if (!read_all_stream(ifs, raw_json)) {
            std::cerr << "Error reading input file '" << input_path << "'\n";
            return 2;
        }
    }

    SolverOutput output;
    try {
        JsonValue root = JsonValue::parse(raw_json);
        ProblemInput problem;
        std::vector<std::string> errors;
        std::vector<std::string> warnings;
        if (!InputParserAndValidator::parse_and_validate(root, problem, errors, warnings)) {
            output.status = SolverStatus::InvalidInput;
            output.mandatory_satisfied = false;
            output.validator_passed = false;
            output.errors = std::move(errors);
            output.warnings = std::move(warnings);
        } else {
            output = Solver::solve(problem);
            output.warnings.insert(output.warnings.end(), warnings.begin(), warnings.end());
        }
    } catch (const JsonParseError& e) {
        output.status = SolverStatus::InvalidInput;
        output.mandatory_satisfied = false;
        output.validator_passed = false;
        output.errors.push_back(e.what());
    }

    std::string result_json = Serializer::serialize(output, indent) + "\n";
    if (output_path.empty() || output_path == "-") {
        std::cout << result_json;
    } else {
        std::ofstream ofs(output_path, std::ios::out | std::ios::binary);
        if (!ofs) {
            std::cerr << "Error: cannot open output file '" << output_path << "'\n";
            return 2;
        }
        ofs << result_json;
    }
    return 0;
}
