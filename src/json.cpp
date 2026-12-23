#include "json.hpp"

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <iomanip>
#include <sstream>

namespace lazy_planner {

bool JsonValue::as_bool() const {
    if (type_ != Type::Bool) throw JsonParseError("Expected boolean");
    return bool_val_;
}

int64_t JsonValue::as_int() const {
    if (type_ != Type::Int) throw JsonParseError("Expected integer");
    return int_val_;
}

double JsonValue::as_double() const {
    if (type_ == Type::Double) return double_val_;
    if (type_ == Type::Int) return static_cast<double>(int_val_);
    throw JsonParseError("Expected number");
}

const std::string& JsonValue::as_string() const {
    if (type_ != Type::String) throw JsonParseError("Expected string");
    return str_val_;
}

const JsonValue::ArrayType& JsonValue::as_array() const {
    if (type_ != Type::Array) throw JsonParseError("Expected array");
    return arr_val_;
}

JsonValue::ArrayType& JsonValue::as_array() {
    if (type_ != Type::Array) throw JsonParseError("Expected array");
    return arr_val_;
}

const JsonValue::ObjectType& JsonValue::as_object() const {
    if (type_ != Type::Object) throw JsonParseError("Expected object");
    return obj_val_;
}

JsonValue::ObjectType& JsonValue::as_object() {
    if (type_ != Type::Object) throw JsonParseError("Expected object");
    return obj_val_;
}

bool JsonValue::contains(const std::string& key) const {
    return find(key) != nullptr;
}

const JsonValue* JsonValue::find(const std::string& key) const {
    if (type_ != Type::Object) return nullptr;
    for (const auto& kv : obj_val_) {
        if (kv.first == key) return &kv.second;
    }
    return nullptr;
}

void JsonValue::set(const std::string& key, JsonValue val) {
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

void JsonValue::push_back(JsonValue val) {
    if (type_ != Type::Array) {
        type_ = Type::Array;
        arr_val_.clear();
    }
    arr_val_.push_back(std::move(val));
}

namespace {

void escape_string(const std::string& s, std::string& out) {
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

class Parser {
public:
    explicit Parser(const std::string& text) : s_(text), pos_(0), line_(1), col_(1) {}

    JsonValue parse_root() {
        skip_ws();
        JsonValue val = parse_value();
        skip_ws();
        if (pos_ != s_.size()) {
            error("Unexpected trailing characters");
        }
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
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
                get();
            } else {
                break;
            }
        }
    }

    JsonValue parse_value() {
        skip_ws();
        char c = peek();
        if (c == '\0') error("Unexpected end of input");
        if (c == 'n') return parse_null();
        if (c == 't' || c == 'f') return parse_bool();
        if (c == '"') return JsonValue(parse_string());
        if (c == '[') return parse_array();
        if (c == '{') return parse_object();
        if (c == '-' || std::isdigit(static_cast<unsigned char>(c))) return parse_number();
        error(std::string("Unexpected character '") + c + "'");
    }

    JsonValue parse_null() {
        expect_literal("null");
        return JsonValue(nullptr);
    }

    JsonValue parse_bool() {
        if (peek() == 't') {
            expect_literal("true");
            return JsonValue(true);
        }
        expect_literal("false");
        return JsonValue(false);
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
            if (static_cast<unsigned char>(c) < 0x20) {
                error("Unescaped control character in string");
            }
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
                        if (cp >= 0xD800 && cp <= 0xDBFF && pos_ + 1 < s_.size() && s_[pos_] == '\\' && s_[pos_ + 1] == 'u') {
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
        if (!std::isdigit(static_cast<unsigned char>(peek()))) {
            error("Invalid number");
        }
        if (peek() == '0') {
            get();
        } else {
            while (std::isdigit(static_cast<unsigned char>(peek()))) get();
        }
        if (peek() == '.') {
            is_float = true;
            get();
            if (!std::isdigit(static_cast<unsigned char>(peek()))) {
                error("Invalid fraction in number");
            }
            while (std::isdigit(static_cast<unsigned char>(peek()))) get();
        }
        if (peek() == 'e' || peek() == 'E') {
            is_float = true;
            get();
            if (peek() == '+' || peek() == '-') get();
            if (!std::isdigit(static_cast<unsigned char>(peek()))) {
                error("Invalid exponent in number");
            }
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
        get();  // '['
        JsonValue arr = JsonValue::make_array();
        skip_ws();
        if (peek() == ']') {
            get();
            return arr;
        }
        while (true) {
            arr.push_back(parse_value());
            skip_ws();
            char c = peek();
            if (c == ']') {
                get();
                return arr;
            }
            if (c != ',') error("Expected ',' or ']' in array");
            get();
        }
    }

    JsonValue parse_object() {
        get();  // '{'
        JsonValue obj = JsonValue::make_object();
        skip_ws();
        if (peek() == '}') {
            get();
            return obj;
        }
        while (true) {
            skip_ws();
            if (peek() != '"') error("Expected string key in object");
            std::string key = parse_string();
            skip_ws();
            if (get() != ':') error("Expected ':' after object key");
            JsonValue val = parse_value();
            obj.set(key, std::move(val));
            skip_ws();
            char c = peek();
            if (c == '}') {
                get();
                return obj;
            }
            if (c != ',') error("Expected ',' or '}' in object");
            get();
        }
    }
};

}  // namespace

JsonValue JsonValue::parse(const std::string& text) {
    Parser parser(text);
    return parser.parse_root();
}

std::string JsonValue::dump(int indent) const {
    std::string out;
    dump_to(out, indent, 0);
    return out;
}

void JsonValue::dump_to(std::string& out, int indent, int depth) const {
    switch (type_) {
        case Type::Null:
            out += "null";
            break;
        case Type::Bool:
            out += (bool_val_ ? "true" : "false");
            break;
        case Type::Int:
            out += std::to_string(int_val_);
            break;
        case Type::Double: {
            std::ostringstream oss;
            oss << std::fixed << std::setprecision(2) << double_val_;
            std::string s = oss.str();
            out += s;
            break;
        }
        case Type::String:
            escape_string(str_val_, out);
            break;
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

}  // namespace lazy_planner
