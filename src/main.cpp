#include "json.hpp"
#include "model.hpp"
#include "scheduler.hpp"
#include "serializer.hpp"
#include "validator.hpp"

#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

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

}  // namespace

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
            if (i + 1 >= argc) {
                std::cerr << "Error: --input requires a path\n";
                return 2;
            }
            input_path = argv[++i];
        } else if (arg == "-o" || arg == "--output") {
            if (i + 1 >= argc) {
                std::cerr << "Error: --output requires a path\n";
                return 2;
            }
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
