cmake_minimum_required(VERSION 3.16)
project(lazy_planner_solver VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(lazy_planner_core STATIC
    src/json.cpp
    src/time_engine.cpp
    src/interval_manager.cpp
    src/validator.cpp
    src/score_engine.cpp
    src/dependency_engine.cpp
    src/search.cpp
    src/alns.cpp
    src/scheduler.cpp
    src/serializer.cpp
)

target_include_directories(lazy_planner_core PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/include
)

if (MSVC)
    target_compile_options(lazy_planner_core PRIVATE /W4 /WX)
else()
    target_compile_options(lazy_planner_core PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_executable(lazy_planner_solver src/main.cpp)
target_link_libraries(lazy_planner_solver PRIVATE lazy_planner_core)

enable_testing()
add_executable(test_solver tests/test_solver.cpp)
target_link_libraries(test_solver PRIVATE lazy_planner_core)
add_test(NAME solver_mvp_tests COMMAND test_solver)
