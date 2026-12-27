**Tiếng Việt** · [English](README.en.md)

# Lazy Planner

Lazy Planner lập kế hoạch cho cả tuần của bạn. Bạn liệt kê các việc muốn làm, những khoảng thời gian bận và khoảng nghỉ
mong muốn giữa các việc. Một bộ giải lập lịch tự cài đặt sẽ chọn việc nào nên làm và xếp chúng lên trục thời gian 7 ngày
sao cho điểm của kế hoạch cao nhất mà không vi phạm bất kỳ quy tắc nào.

- **Solver:** bộ giải C++17 tự viết, không dùng bộ giải hay API bên ngoài. Có thể chạy độc lập như một công cụ dòng lệnh.
- **Backend:** dịch vụ Express + TypeScript nhỏ, chạy solver và trả về JSON của nó.
- **Frontend:** ứng dụng React gồm soạn thảo công việc, biểu đồ Gantt, theo dõi hằng ngày, lịch sử kế hoạch, các bộ công
  việc đã lưu và những kịch bản kiểm thử dựng sẵn.

Đặc tả sản phẩm đầy đủ (tiếng Việt) nằm ở [AGENTS.md](AGENTS.md).

## Tính năng

### Lập lịch

- **Khung 7 ngày** với các khoảng bận cố định; công việc không thể chia nhỏ. Tuần lập kế hoạch bắt đầu từ **ngày mai** theo
  đồng hồ thật và có thể bắt đầu vào bất kỳ thứ nào.
- **Thuộc tính công việc:** thời lượng, độ ưu tiên 1–5, bắt buộc hoặc tùy chọn, thời điểm bắt đầu sớm nhất và hạn chót
  (tùy chọn), và quan hệ phụ thuộc (một việc chỉ bắt đầu sau khi các việc tiên quyết kết thúc). Chu trình phụ thuộc bị từ chối.
- **Khoảng bận theo ngày hoặc theo thứ:** khoảng bận có thể là một lần vào một ngày cụ thể, hoặc **lặp hằng tuần** vào các
  thứ đã chọn (ngày thường, cuối tuần, mọi ngày), kể cả khoảng bận qua đêm.
- **Điểm:** `priority × sqrt(duration / 30)` cho mỗi việc. Solver tối đa hóa tổng điểm các việc xếp được.
- **Việc bắt buộc không bao giờ bị bỏ âm thầm.** Ngưỡng bắt buộc có thể nâng mọi việc từ một mức ưu tiên trở lên, và các
  việc tiên quyết của việc bắt buộc cũng được nâng theo.
- **Khoảng cách giữa các việc chỉnh được:** các mức có sẵn Lazy (20 phút), Normal (10 phút), Hard (5 phút), hoặc bất kỳ giá
  trị nào từ 0 đến 240 phút.

### Thuê người và bot

- Đánh dấu một việc **"Can be hired out"** cho người, bot, hoặc cả hai.
- Việc thuê ngoài tốn `đơn giá giờ × thời lượng` (mặc định: người 12/giờ, bot 4/giờ, chỉnh được) và bỏ qua lịch bận của bạn.
- **Từng cá thể:** người được thuê là các cá thể riêng (`human-1`, `human-2`, `bot-1`, …). Họ làm song song, mỗi người
  một việc một lúc và có dòng thời gian riêng. Solver chỉ thuê số cá thể tối thiểu cần thiết.
- **Giới hạn đội:** giới hạn số người và số bot làm cùng lúc (để trống = không giới hạn, 0 = không dùng). Việc cho phép cả
  hai loại sẽ chuyển sang loại còn lại khi một loại đã đầy hoặc bằng 0; việc sẽ chờ một cá thể rảnh khi đội đang bận.
- **Quy tắc thuê theo từng việc:** không ai (chỉ bạn), chỉ người, chỉ bot, hoặc cả hai.
- **Mục tiêu:**
  - *Best score*: chỉ dùng thời gian của bạn, không thuê.
  - *Minimize cost*: chỉ thuê khi điểm tăng thêm xứng đáng với chi phí.
  - *Fastest completion*: thuê song song để cả tuần kết thúc sớm hơn.

  Mỗi mục tiêu là một sự đánh đổi có trọng số giữa điểm, chi phí và thời điểm hoàn thành; các trọng số có thể thay đổi.

### Chất lượng tìm kiếm và sự trung thực

- **Branch & Bound** với cắt nhánh bằng cận trên và bộ nhớ trội, sau đó là một lượt **ALNS** (Adaptive Large Neighborhood
  Search) cải thiện lịch tốt nhất khi hết thời gian. Cận trên đã được siết chặt nên các tuần nhỏ thường được chứng minh tối ưu.
- **Trạng thái trung thực:** chỉ báo `OPTIMAL` khi đã chứng minh tối ưu. Ngoài ra là `FEASIBLE` khi hết thời gian,
  `INFEASIBLE` hoặc `INVALID_INPUT`.
- **Kế hoạch best-effort:** nếu không có lịch nào giữ được mọi việc bắt buộc, solver dựng kế hoạch một phần có giá trị
  nhất, giữ nhiều việc bắt buộc nhất có thể và cảnh báo từng việc bị bỏ.
- **Bộ kiểm tra độc lập (validator)** xác nhận lại mọi nghiệm theo toàn bộ ràng buộc cứng trước khi trả về.

### Giao diện

- **Biểu đồ Gantt** có phóng to/thu nhỏ, tô vùng bận, một hàng cho bạn và một hàng cho mỗi cá thể được thuê, vạch hoàn
  thành, đường nối phụ thuộc cho việc đang chọn và **thẻ thông tin** hiện ra khi di chuột vào một khối việc.
- **Theo dõi hằng ngày (Today):** danh sách việc hôm nay, đánh dấu hoàn thành kèm số phút thực tế, danh sách việc bị trễ
  và nút lập lại kế hoạch từ thời điểm hiện tại.
- **Lập lại kế hoạch:** khóa một việc đã xếp tại vị trí hiện tại, đánh dấu việc đã xong, đặt "Plan from" để chặn quá khứ.
- **Giải thích:** mỗi việc đã xếp cho biết vì sao nằm ở đó; mỗi việc bị bỏ cho biết lý do (không đủ khoảng trống đủ dài,
  giá trị trên giờ thấp hơn, vi phạm khoảng cách hoặc hạn chót, …).
- **Tự động lưu và lịch sử:** công việc, lịch bận, cài đặt và kế hoạch gần nhất được lưu trong trình duyệt; trang History
  giữ 30 kế hoạch gần nhất, so sánh với kế hoạch trước, khôi phục dữ liệu đầu vào và xuất JSON.
- **Các bộ công việc đã lưu** (tab Tasks): lưu, nạp, đổi tên, ghi đè và xóa các bộ công việc và cài đặt có tên, lưu trong
  trình duyệt, cùng nút **Remove all**.
- **Kịch bản kiểm thử dựng sẵn** phản chiếu các bài kiểm thử của solver: tuần dày đặc, tuần quá tải, chuỗi phụ thuộc,
  thuê ngoài và các trường hợp best-effort.
- Kết quả hiển thị trạng thái, điểm chia theo bắt buộc/tùy chọn, chi phí thuê, đội được thuê, thời điểm hoàn thành, các
  việc chưa xếp kèm lý do và các cảnh báo.

## Cài đặt

### Yêu cầu

- **Node.js 20 trở lên** (kèm npm)
- **Trình biên dịch C++17**, `g++` 9 trở lên (trên Windows dùng MinGW-w64 / WinLibs; trên Linux hoặc macOS dùng GCC hoặc
  Clang). Đặt biến môi trường `CXX` nếu muốn dùng trình biên dịch khác.

### Chạy toàn bộ

```powershell
git clone https://github.com/chocosmite/Lazy-planner.git
cd Lazy-planner
npm run dev
```

`npm run dev` cài các phụ thuộc, biên dịch solver nếu chưa có và khởi động cả hai máy chủ:

| Thành phần | URL |
| --- | --- |
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:8787 |

Dừng cả hai bằng Ctrl+C. Nếu cổng 5173 đang bận, hãy tự chạy Vite trên cổng khác:

```powershell
cd frontend
npx vite --port 5180 --strictPort
```

### Chạy từng phần riêng

```powershell
# 1. Biên dịch solver (tạo backend/bin/lazy_planner.exe, hoặc backend/bin/lazy_planner trên Linux/macOS)
cd backend
npm install
npm run build:solver

# 2. Chạy API ở cổng 8787
npm run dev

# 3. Ở một terminal khác, chạy frontend
cd ../frontend
npm install
npm run dev
```

Frontend mặc định dùng solver thật. Để phát triển giao diện mà không cần backend, đặt `VITE_USE_MOCK=true` trong
`frontend/.env.local` (bộ lập lịch giả bỏ qua việc thuê ngoài và các mục tiêu).

### Dùng solver độc lập

Solver là một chương trình dòng lệnh thuần túy: đọc JSON và ghi JSON.

```powershell
cd backend
npm run build:solver
.\bin\lazy_planner.exe --input ..\examples\sample_week.json --compact
```

Hoặc biên dịch bằng CMake, cách này cũng dựng luôn các bài kiểm thử đơn vị:

```powershell
cmake -S . -B build -G Ninja
cmake --build build
.\build\lazy_planner_solver.exe --input examples\sample_week.json
```

Định dạng đầu vào và đầu ra nằm ở [AGENTS.md](AGENTS.md) (Phụ lục A và B), ví dụ nằm trong [examples/](examples/). Các
trường đầu vào bổ sung ngoài phụ lục:

| Trường | Ý nghĩa |
| --- | --- |
| `mode` | `lazy`, `normal`, `tryhard` (bí danh `hard`) |
| `break_minutes` | Khoảng cách giữa các việc, 0–240, ghi đè mức có sẵn của chế độ |
| `objective` | `score` (mặc định), `min_cost`, `fastest` |
| `cost_weight`, `time_weight` | Ghi đè trọng số mặc định của mục tiêu |
| `hire_rates` | `{"human": 12, "bot": 4}` đơn giá theo giờ |
| `hire_limits` | `{"human": 2, "bot": 1}` số cá thể được thuê tối đa làm cùng lúc (bỏ qua hoặc `null` = không giới hạn, `0` = không dùng) |
| `plan_start` | Không xếp việc nào trước thời điểm này (`YYYY-MM-DDTHH:mm`); dùng khi lập lại kế hoạch |
| `alns`, `seed` | Bật/tắt lượt ALNS và hạt giống ngẫu nhiên của nó |
| `hire` của việc | `["human"]`, `["bot"]` hoặc cả hai |
| `fixed_start` của việc | Khóa việc tại đúng thời điểm này, trên thời gian của bạn (được coi là bắt buộc, không thuê) |

Đầu ra bổ sung `worker`, `worker_id`, `cost`, `hired_workers`, `total_cost`, `objective_value`, `finish_minute` và
`best_effort`. Backend chuyển nguyên đầu ra của solver; xem [backend/README.md](backend/README.md) để biết API HTTP và các
biến môi trường.

## Kiểm thử và benchmark

| Lệnh | Chạy gì |
| --- | --- |
| `npm test` | Kiểm thử tích hợp backend với solver thật |
| `npm run test:scenarios` | Mọi kịch bản dựng sẵn qua solver, cùng logic giao diện (lưu/nạp, lịch bận lặp, giải thích, lịch sử, Today) |
| `npm run benchmark` | Tham lam so với Branch & Bound so với B&B + ALNS, ghi vào [docs/benchmark.md](docs/benchmark.md) |

Các bài kiểm thử đơn vị của chính solver (32) nằm ở [tests/test_solver.cpp](tests/test_solver.cpp):

```powershell
g++ -std=c++17 -O2 -Iinclude (Get-ChildItem src\*.cpp | Where-Object Name -ne main.cpp).FullName tests\test_solver.cpp -o test_solver.exe
.\test_solver.exe
```

Trên các tuần benchmark sinh ngẫu nhiên (20–80 việc, 2 giây mỗi lần chạy), B&B + ALNS đạt điểm cao hơn khoảng 9% so với
thuật toán tham lam ở *Best score*, 15% ở *Fastest completion* và 25% ở *Minimize cost*. Phần lớn các bài lớn kết thúc ở
`FEASIBLE` chứ không phải `OPTIMAL`, vì ở đó chưa chứng minh được tối ưu. Báo cáo liệt kê mọi cỡ bài.

Ngoài ra solver được so sánh với bộ giải tham chiếu Google OR-Tools CP-SAT (chỉ dùng khi kiểm thử, không thuộc sản phẩm):
xem [docs/benchmark-cpsat.md](docs/benchmark-cpsat.md), và [docs/bound-improvement.md](docs/bound-improvement.md) cho tác dụng
của cận trên mới.

## Cấu trúc dự án

```
src/, include/     Solver C++17 (parser, tìm kiếm, ALNS, validator, serializer)
tests/             Kiểm thử đơn vị của solver và kiểm thử kịch bản
backend/           Cầu nối Express + TypeScript, kèm kiểm thử tích hợp
frontend/          Ứng dụng React 19 + Vite + Tailwind
scripts/           Trình chạy dev, benchmark, so sánh với CP-SAT
docs/              Báo cáo benchmark và ghi chú kết nối solver
examples/          Các tệp đầu vào mẫu
```

## Giới hạn

- Cận trên của Branch & Bound vẫn còn lỏng với tuần lớn (khoảng 26 việc trở lên), nên các tuần này hiếm khi được chứng minh
  tối ưu trong thời gian giới hạn.
- Việc thuê ngoài bỏ qua lịch bận và khoảng cách của bạn. Nếu không đặt giới hạn đội, số cá thể được thuê là không hạn chế.
- Dữ liệu (công việc, lịch sử, các bộ đã lưu) nằm trong bộ nhớ cục bộ của trình duyệt, không lưu trên máy chủ; chưa có tài
  khoản hay đồng bộ giữa các thiết bị.
- Khung giờ cho phép theo thứ cho từng việc (ví dụ "chỉ cuối tuần") chưa được hỗ trợ; việc lặp theo thứ chỉ áp dụng cho
  khoảng bận.

## Lập lại kế hoạch và giải thích

- **Khóa** một việc đã xếp (nút ổ khóa trong danh sách Scheduled) để ghim nó vào vị trí hiện tại, **Done** (nút dấu tích)
  để loại nó khỏi kế hoạch sau, và đặt **Plan from** để coi mọi thứ trước một thời điểm là không dùng được. Sau đó sinh lịch
  lại: solver giữ các việc đã khóa đúng chỗ (`fixed_start` cho từng việc, `plan_start` cho cả kế hoạch).
- Nhấp vào một việc đã xếp để xem vì sao nó nằm ở đó; việc bị bỏ luôn nêu lý do (không có khoảng trống đủ dài, giá trị
  trên giờ thấp hơn, vi phạm khoảng cách hoặc hạn chót, …).
- Xem [docs/bound-improvement.md](docs/bound-improvement.md) về cận tối ưu chặt hơn và
  [docs/benchmark-cpsat.md](docs/benchmark-cpsat.md) về so sánh với CP-SAT.
