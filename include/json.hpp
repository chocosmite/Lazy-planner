#pragma once

#include <cstdint>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace lazy_planner {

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

    bool as_bool() const;
    int64_t as_int() const;
    double as_double() const;
    const std::string& as_string() const;
    const ArrayType& as_array() const;
    ArrayType& as_array();
    const ObjectType& as_object() const;
    ObjectType& as_object();

    bool contains(const std::string& key) const;
    const JsonValue* find(const std::string& key) const;
    void set(const std::string& key, JsonValue val);
    void push_back(JsonValue val);

    std::string dump(int indent = 2) const;
    static JsonValue parse(const std::string& text);

private:
    Type type_ = Type::Null;
    bool bool_val_ = false;
    int64_t int_val_ = 0;
    double double_val_ = 0.0;
    std::string str_val_;
    ArrayType arr_val_;
    ObjectType obj_val_;

    void dump_to(std::string& out, int indent, int depth) const;
};

}  // namespace lazy_planner
