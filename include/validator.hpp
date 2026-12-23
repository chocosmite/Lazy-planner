#pragma once

#include "json.hpp"
#include "model.hpp"

#include <string>
#include <vector>

namespace lazy_planner {

class InputParserAndValidator {
public:
    static bool parse_and_validate(const JsonValue& root,
                                   ProblemInput& out,
                                   std::vector<std::string>& errors,
                                   std::vector<std::string>& warnings);
};

class SolutionValidator {
public:
    static bool validate(const ProblemInput& input,
                         const SolverOutput& output,
                         std::vector<std::string>& errors);
};

}  // namespace lazy_planner
