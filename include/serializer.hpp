#pragma once

#include "json.hpp"
#include "model.hpp"

#include <string>

namespace lazy_planner {

class Serializer {
public:
    static JsonValue to_json(const SolverOutput& output);
    static std::string serialize(const SolverOutput& output, int indent = 2);
};

}  // namespace lazy_planner
