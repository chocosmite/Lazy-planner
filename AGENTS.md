ĐẶC TẢ LAZY PLANNER

# 1. Tổng quan dự án

Lazy Planner là ứng dụng lập kế hoạch công việc theo tuần, hỗ trợ người dùng đưa các công việc cần hoàn thành vào quỹ thời gian còn khả dụng, có xét lịch bận cố định, thời lượng, độ ưu tiên, deadline, thời điểm bắt đầu sớm nhất và quan hệ phụ thuộc. Hệ thống lựa chọn và sắp xếp các công việc để tối đa hóa điểm kế hoạch, đồng thời bảo đảm các ràng buộc bắt buộc.

Định hướng kỹ thuật của dự án là xây dựng custom scheduling solver bằng C++17, chạy độc lập qua CLI ở giai đoạn đầu, không gọi dịch vụ/API solver bên ngoài. Giao diện trực quan được tích hợp sau khi solver đạt các tiêu chí kiểm thử và ổn định.

# 2. Problem Definition

## 2.1. Mô tả bài toán

Cho một planning horizon gồm 7 ngày. Trong horizon có các khoảng thời gian bận cố định (busy events) và một tập task. Mỗi task có thời lượng cố định, độ ưu tiên, có thể có deadline, earliest start và dependency. Các task được lập lịch phải nằm trong horizon, không xung đột với busy events hoặc task khác, đồng thời tuân thủ các ràng buộc được khai báo. Một số task được xác định Mandatory và phải được xếp. Các task Optional được chọn hoặc loại khỏi lịch tùy theo lợi ích score và khả năng bố trí.

## 2.2. Mô hình hóa

Horizon được biểu diễn bằng các đơn vị phút tính từ đầu tuần. Mỗi task i có duration d_i, start s_i, end e_i=s_i+d_i và biến lựa chọn z_i∈{0,1}. Với task Mandatory, z_i=1. Với task Optional, z_i có thể bằng 0 hoặc 1. Solver tìm tập lựa chọn và các vị trí thời gian thỏa hard constraints, tối đa hóa objective score.

## 2.3. Objective đề xuất

Score cơ sở cho task i: S_i = p_i × sqrt(d_i / 30), trong đó p_i là priority (1–5), d_i là duration tính bằng phút.

Objective MVP: maximize Σ S_i z_i đối với tập Optional Tasks. Mandatory Tasks được ràng buộc phải xếp; score của chúng có thể được báo cáo riêng hoặc cộng vào tổng score báo cáo, nhưng không dùng để đánh đổi việc bỏ Mandatory.

Score formula là đề xuất ban đầu và cần được kiểm thử về tính hợp lý, độ nhạy với thời lượng/priority và khả năng giải thích cho người dùng.

# 3. Input – Processing – Output (IPO)

## 3.1. Input

| Input | Thuộc tính / định dạng | Mô tả |

| --- | --- | --- |

| Planning horizon | Tuần 7 ngày; ngày bắt đầu tuần | Khoảng thời gian solver lập lịch. |

| Busy events | ID, title, start, end, loại | Khoảng thời gian cố định không thể sử dụng. |

| Task | ID, title, duration, priority | Task cần cân nhắc lập lịch. |

| Mandatory | Boolean / policy-derived | Task bắt buộc phải thực hiện. |

| Deadline | Datetime; optional | Thời điểm task phải hoàn tất; e_i ≤ DL_i. |

| Earliest start | Datetime; optional | Task không được bắt đầu trước mốc này. |

| Dependency | Danh sách predecessor IDs; optional | Task phụ thuộc cần được hoàn thành trước task sau. |

| Planning mode | Lazy / Normal / Tryhard | Chọn cấu hình nghỉ giữa các task. |

| Solver configuration | Time limit, search settings; optional | Tham số vận hành solver, có thể đặt mặc định. |

## 3.2. Input validation

- ID phải duy nhất; duration phải dương; priority nằm trong miền 1–5.

- Datetime phải hợp lệ và nằm trong/được xử lý so với planning horizon.

- Busy event có start < end; các busy event có thể được chuẩn hóa hoặc kiểm tra overlap.

- Dependency ID phải tồn tại; không cho dependency tự tham chiếu.

- Dependency graph phải là DAG; chu trình được báo lỗi.

- Deadline phải tương thích với earliest start và duration nếu các dữ liệu đó đủ để xác định mâu thuẫn.

- Các task Mandatory và prerequisite của chúng phải được xác định trước khi search.

## 3.3. Processing

1. Parse input và chuẩn hóa thời gian thành integer minutes.

1. Validate cấu trúc, miền giá trị, IDs và dependency graph.

1. Xác định Mandatory theo chính sách: manual mandatory hoặc priority đạt ngưỡng cấu hình. Người dùng có thể override nếu phạm vi UI cho phép.

1. Dependency closure: prerequisite của task Mandatory được xem là cần thiết để bảo đảm tính hợp lệ, trừ khi dependency policy được thiết kế khác.

1. Tạo biểu diễn intervals cho busy events và tasks; xây dựng feasibility checker.

1. Tạo lịch ban đầu bằng greedy heuristic.

1. Tối ưu lịch bằng search (định hướng Branch & Bound) và các kỹ thuật pruning; kiểm soát bằng giới hạn runtime.

1. Áp dụng quy tắc break theo planning mode khi được bật.

1. Validate độc lập nghiệm cuối, tính score, phân loại task chưa xếp và chuẩn bị output.

## 3.4. Output

| Output | Chi tiết |

| --- | --- |

| Solver status | OPTIMAL, FEASIBLE, INFEASIBLE, UNKNOWN/TIMEOUT, INVALID_INPUT hoặc status tương đương. |

| Schedule | Danh sách task đã xếp; start, end, ID, thông tin task. |

| Unscheduled tasks | Danh sách Optional Tasks không được chọn và lý do nếu có thể xác định. |

| Mandatory status | Tình trạng đáp ứng Mandatory; nếu không khả thi, thông báo và chẩn đoán. |

| Score | Score tổng; có thể tách Mandatory contribution và Optional contribution. |

| Time utilization | Tổng phút task được xếp và các chỉ số utilization phù hợp. |

| Solver metrics | Runtime, số trạng thái/nodes đã khám phá (nếu triển khai), best score và bound (nếu có). |

| Diagnostics | Validation warnings, infeasibility explanation ở mức khả năng solver hỗ trợ. |

# 4. Scope dự án

## 4.1. In-scope cho Solver MVP

- Planning horizon 7 ngày.

- Busy events cố định.

- Task duration cố định; task không được split.

- Priority 1–5.

- Mandatory và Optional tasks.

- Deadline optional.

- Earliest start optional.

- Task không overlap với task khác hoặc busy event.

- Greedy initial scheduler.

- Score evaluation.

- CLI input/output JSON.

- Báo lỗi input và unscheduled tasks.

## 4.2. In-scope cho Solver v1.0

- Dependency graph và precedence.

- Mandatory dependency closure.

- Lazy / Normal / Tryhard modes.

- Break constraints giữa các task theo cấu hình mode.

- Branch & Bound hoặc search strategy đã đánh giá.

- Solver status và giới hạn runtime.

- Independent solution validator.

- Test suite, benchmark và documentation.

- Interface contract ổn định để tích hợp UI.

# 5. Hard constraints

| Constraint | Định nghĩa |

| --- | --- |

| Horizon | Task được xếp phải nằm trong 7-day planning horizon. |

| Busy events | Không task nào overlap với busy event. |

| Task duration | Task được xếp có duration cố định; e_i=s_i+d_i. |

| Non-overlap | Các task đã xếp không overlap. |

| Earliest start | Nếu khai báo ES_i, s_i≥ES_i. |

| Deadline | Nếu khai báo DL_i, e_i≤DL_i. |

| Mandatory | Mọi Mandatory Task phải được xếp; nếu không thể, solver báo infeasible hoặc kết quả không đáp ứng mandatory, không âm thầm bỏ. |

| Dependency | Nếu task B được xếp, prerequisite A phải được xếp và e_A ≤ s_B. |

| Dependency closure | Prerequisite cần thiết của Mandatory task được yêu cầu phải xếp. |

| Break policy | Break giữa các task được áp dụng theo mode/cấu hình; chi tiết cách định nghĩa phải được chốt và test. |

Trong MVP, các ràng buộc được kiểm tra bằng feasibility checker. Ở v1.0, search engine phải dùng cùng một quy tắc feasibility, và validator độc lập phải xác minh nghiệm cuối.

# 6. Planning Modes

| Mode | Break đề xuất | Ý nghĩa |

| --- | --- | --- |

| Lazy | 20 phút | Khoảng nghỉ mặc định dài hơn giữa các task liên tiếp. |

| Normal | 10 phút | Cấu hình cân bằng. |

| Tryhard | 5 phút | Khoảng nghỉ mặc định ngắn hơn. |

Các khoảng break là cấu hình sản phẩm ban đầu, không phải khuyến nghị sức khỏe. Break policy cần xác định rõ có áp dụng giữa task-task hay cả sau busy events, và có thể điều chỉnh sau kiểm thử.

# 7. Solver Architecture & Implementation

## 7.1. Định hướng

Custom C++17 solver. Solver trước mắt là executable CLI, giao tiếp bằng JSON để tách biệt engine với frontend và backend.

## 7.2. Module đề xuất

| Module | Responsibility |

| --- | --- |

| Input Parser | Parse JSON và validate cấu trúc. |

| Time Engine | Datetime, integer-minute conversion, horizon. |

| Task Model | Task, priority, duration, mandatory, dependencies. |

| Interval Manager | Busy intervals, task intervals, conflict checks. |

| Dependency Engine | DAG validation, predecessor closure, precedence. |

| Feasibility Checker | Kiểm tra hard constraints. |

| Initial Scheduler | Greedy schedule để tạo nghiệm ban đầu. |

| Search Engine | Branching và khám phá các lựa chọn. |

| Bound & Pruning | Upper bound và loại nhánh an toàn. |

| Score Engine | Tính objective và báo cáo score. |

| Validator | Kiểm tra độc lập nghiệm. |

| Serializer | Output JSON và diagnostics. |

## 7.3. Search approach

MVP dùng greedy để chứng minh pipeline. Giai đoạn Testing & Optimization nghiên cứu Branch & Bound: xây trạng thái search, branching choices, upper bound hợp lệ, pruning, incumbent solution và runtime limit. Local Search có thể được thử như phương án cải thiện nghiệm hoặc baseline so sánh. Không tuyên bố OPTIMAL nếu chưa chứng minh được optimality; trường hợp dừng do time limit cần trả FEASIBLE hoặc status tương đương.

# 8. Development Phases & Milestones

| Phase | Thời gian đề xuất | Deliverables |

| --- | --- | --- |

| Programming MVP | 01–07/12/2026 | CLI solver, JSON, greedy, core constraints, score. |

| Testing & Optimization | 8–14/12/2026 | Test suite, benchmark, search improvement, report. |

| Solver v1.0 | 15–21/12/2026 | Dependencies, modes, reliability, stable contract, docs. |

| UI Integration | 22-28/12/2026 | Task UI, solver bridge, Gantt, end-to-end tests. |

## 8.1. MVP acceptance criteria

- CLI chạy end-to-end với input JSON.

- Core constraints được kiểm tra.

- Mandatory task không bị bỏ âm thầm.

- Có schedule hoặc status infeasible/diagnostic phù hợp.

- Có score và unscheduled list.

- Các test cơ bản pass.

## 8.2. Testing & Optimization acceptance criteria

- Unit tests cho từng constraint.

- Validator độc lập.

- Benchmark với nhiều bộ dữ liệu và kích thước.

- Đo runtime, score và feasible rate.

- Greedy baseline được ghi nhận.

- Search cải thiện kết quả trên benchmark mà không vi phạm constraint.

## 8.3. v1.0 acceptance criteria

- Dependency và planning modes được triển khai và kiểm thử.

- Status phản ánh đúng chất lượng bằng chứng (optimal/feasible/timeout).

- JSON contract và CLI ổn định.

- Documentation và benchmark report hoàn chỉnh.

- Solver có thể chạy độc lập, không cần frontend.

## 8.4. UI integration acceptance criteria

- Người dùng tạo/sửa task và busy events.

- Người dùng chọn planning mode.

- Frontend gửi input đúng schema.

- Solver response được hiển thị chính xác.

- Gantt chart hiển thị schedule và busy events.

- Unscheduled tasks và diagnostics được trình bày.

- End-to-end integration tests pass.

# 9. Testing & Evaluation

## 9.1. Test categories

| Category | Test cases |

| --- | --- |

| Input validation | Missing fields, invalid IDs, negative duration, invalid dates, invalid priority. |

| Time conflicts | Overlap busy events, task-task overlap, adjacent intervals. |

| Boundary | Task exactly fits horizon, deadline, earliest start. |

| Mandatory | Mandatory feasible, Mandatory conflict, insufficient capacity. |

| Dependency | Valid chain, missing node, self-loop, cycle, predecessor timing. |

| Optional selection | Optional task selection, rejection, competing tasks. |

| Mode | Break settings, mode differences, boundary cases. |

| Search | Timeout, incumbent, bound, pruning correctness. |

| Output | Schema, status, diagnostics, score consistency. |

## 9.2. Metrics

- Feasible rate: tỷ lệ instances có nghiệm hợp lệ.

- Mandatory completion rate: tỷ lệ instances đáp ứng tất cả mandatory khi khả thi.

- Objective score: tổng score đạt được.

- Runtime: thời gian solver.

- Optimality gap (nếu có bound đáng tin cậy): khoảng cách giữa nghiệm và bound.

- Validator pass rate: tỷ lệ nghiệm được validator chấp nhận.

- Task inclusion rate: tỷ lệ Optional Tasks được xếp.

## 9.3. Baselines

So sánh Custom Solver với greedy baseline trên cùng instances. Nếu phù hợp, thêm exhaustive enumeration cho instances nhỏ làm oracle để kiểm tra tính tối ưu hoặc xác minh search. Các kết quả phải ghi rõ kích thước input, giới hạn runtime và cấu hình.

# 10. Risks & Limitations

| Risk | Mitigation |

| --- | --- |

| Search space lớn | Time limit, heuristic ordering, upper bound, pruning, benchmark. |

| Greedy bỏ lỡ nghiệm | Dùng greedy làm initial solution/baseline, không coi greedy là proof. |

| Mandatory conflict | Pre-validation, diagnostic, infeasible handling. |

| Dependency cycle | DAG validation trước search. |

| Break semantics mơ hồ | Chốt policy, test boundary cases. |

| Score khó giải thích | Công thức đơn giản, báo score components, đánh giá bằng dữ liệu. |

| UI coupling | JSON contract, CLI độc lập, integration bridge. |

# 11. Proposed Future Expansion

| Expansion | Mô tả | Priority |

| --- | --- | --- |

| Task splitting | Cho phép chia task thành các chunk; giới hạn số chunk và minimum chunk duration. | Medium |

| Time windows | Task chỉ được xếp trong một hoặc nhiều khoảng thời gian phù hợp. | Medium |

| Concurrency / resources | Cho phép task song song khi tài nguyên và điều kiện cho phép. | High |

| Calendar integration | Import/export lịch Google Calendar/Outlook. | Medium |

| Recurring tasks | Task lặp theo ngày/tuần với rule. | Medium |

| Dynamic replanning | Tái lập lịch khi task trễ, task mới hoặc busy event thay đổi. | High |

| Preference scoring | Ưu tiên buổi sáng/chiều, tránh phân mảnh thời gian, chọn ngày phù hợp. | Medium |

| Multi-objective | Cân bằng score, workload distribution, lateness risk và schedule stability. | Medium |

| Explainability | Giải thích vì sao task được chọn/bỏ, vì sao vị trí được chọn. | High |

| Persistence & history | Lưu kế hoạch, phiên bản lịch và so sánh thay đổi. | High |

| Mobile / responsive UI | Giao diện tối ưu mobile. | Medium |

| Notifications | Nhắc task và thông báo thay đổi kế hoạch. | Medium |

| Learning duration estimates | Điều chỉnh ước lượng thời lượng từ lịch sử thực tế. | Low / exploratory |

| Multi-user planning | Lịch nhóm, tài nguyên chung, phối hợp. | Low / exploratory |

# 12. Product principles

- Mandatory tasks không bị bỏ mà không có thông báo rõ ràng.

- Solver chỉ báo OPTIMAL khi có cơ sở chứng minh optimality.

- Không vi phạm hard constraints để tăng score.

- Solver phải có thể chạy độc lập và kiểm thử độc lập UI.

- UI là lớp biểu diễn và tương tác; solver là lõi quyết định lịch.

- Tính minh bạch: hiển thị status, score và task chưa xếp.

# 13. Definition of Project Success

Lazy Planner đạt mục tiêu phiên bản dự án khi người dùng có thể khai báo công việc và lịch bận của một tuần, chọn planning mode, nhận một schedule được kiểm tra tính hợp lệ, xem các task đã xếp/chưa xếp cùng score, và xem kế hoạch đó trên giao diện Gantt. Solver được triển khai bằng C++17, có test suite, benchmark và interface ổn định; việc tích hợp UI không làm thay đổi logic tối ưu cốt lõi.

# Appendix A — Example JSON Input

{
  "week_start": "2026-12-07",
  "mode": "lazy",
  "busy_events": [
    {
      "id": "busy-1",
      "title": "Class",
      "start": "2026-12-07T08:00",
      "end": "2026-12-07T11:00"
    }
  ],
  "tasks": [
    {
      "id": "task-1",
      "title": "Project work",
      "duration_minutes": 120,
      "priority": 5,
      "mandatory": true,
      "earliest_start": "2026-12-07T13:00",
      "deadline": "2026-12-08T18:00",
      "dependencies": []
    }
  ]
}

# Appendix B — Example JSON Output

{
  "status": "FEASIBLE",
  "score": 12.91,
  "scheduled_tasks": [
    {
      "id": "task-1",
      "start": "2026-12-07T13:00",
      "end": "2026-12-07T15:00"
    }
  ],
  "unscheduled_tasks": [],
  "total_scheduled_minutes": 120,
  "solver_runtime_ms": 18
}
