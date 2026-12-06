# Tài liệu Bổ sung Phục vụ Báo cáo Đồ án Tốt nghiệp — TripMate

> **Phạm vi tài liệu:** Bổ sung số liệu kiểm thử thực tế, thống kê cơ sở dữ liệu MySQL trực tiếp, danh sách màn hình giao diện, bộ mã nguồn sơ đồ Mermaid đầy đủ và trạng thái triển khai/hướng dẫn bảo vệ đồ án.
> **Nguyên tắc đối chiếu:** Toàn bộ số liệu được trích xuất trực tiếp bằng đọc mã nguồn, kiểm tra log `.local/` và truy vấn `SELECT` chỉ đọc trên MySQL `8.4.13` (không suy đoán, không sửa mã nguồn, không thay đổi dữ liệu).

---

## 1. KIỂM THỬ THỰC TẾ

### 1.1. Danh sách các bộ test hiện có (phân biệt Test đã viết và Test đã chạy)

Hệ thống sở hữu **8 script kiểm thử chính thức** trong `scripts/` (khai báo trong [package.json](../package.json)) và **6 script kiểm tra giao diện/responsive cục bộ** trong `.local/`.

| Bộ test / Lệnh npm | File nguồn | Loại & Phạm vi | Trạng thái xác minh | Tổng | Passed | Failed | Skipped / Not Run | Ngày & Dẫn chứng log |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `npm run test:api` | [test-api.mjs](../scripts/test-api.mjs) | API Catalog chỉ đọc trên DB chính `tripmate` (8 GET endpoints) | **Đã viết & Đã chạy (PASS)** | 112 | 112 | 0 | 0 | 02/11/2026 — [main-readonly-results.json](../.local/main-readonly-results.json), [TESTING.md](TESTING.md) |
| `npm run test:disconnect` | [test-disconnect.mjs](../scripts/test-disconnect.mjs) | Kiểm tra lỗi `500 INTERNAL_ERROR` khi mất kết nối MySQL (không lộ chi tiết DB) | **Đã viết & Đã chạy (PASS)** | 10 | 10 | 0 | 0 | 02/11/2026 — [disconnect-test-results.json](../.local/disconnect-test-results.json) |
| `npm run test:migrations` | [test-migrations.mjs](../scripts/test-migrations.mjs) | Replay SQL migration từ MySQL trống (`tripmate_test_1793630576986`) | **Đã chạy cho 3 migration đầu (PASS)**; *43 bảng hiện tại: Chưa xác minh* | 35 bảng / 40 CHECK | PASS (3 migration) | 0 | Chưa chạy lại sau migration #4 | 02/11/2026 — [migration-replay.json](../.local/migration-replay.json) |
| `npm run test:business` (lượt Phase 2) | [test-business.mjs](../scripts/test-business.mjs) | Nghiệp vụ Backend Auth, Inventory, Booking, Concurrency, Payment thủ công, Trips, Admin, Catalog | **Đã chạy (PASS ở 02/11/2026)** | 92 nhóm (+112 ca catalog lồng bên trong) | 92 | 0 | 0 | 02/11/2026 — [TESTING.md](TESTING.md#L57-L174) |
| `npm run test:business` (lượt chạy lại gần nhất) | [test-business.mjs](../scripts/test-business.mjs) | Chạy lại trên `tripmate_test_1793629246917` | **Đã chạy (FAIL ngay bước 1)** | 1 (dừng sớm) | 0 | 1 | 91 nhóm sau chưa chạy | 16/11/2026 — [business-test-results.json](../.local/business-test-results.json) |
| `npm run test:homepage` | [test-homepage-v3.mjs](../scripts/test-homepage-v3.mjs) | Auth Email-first, Catalog, Availability (<=2 đồng thời), Planner Wizard, Responsive 1440/768/390px | **Đã viết & Đã chạy (PASS)** | 66 | 66 | 0 | 0 | 17/11/2026 — [homepage-v3-results.json](../.local/homepage-v3-results.json) |
| `npm run test:booking` (`BOOKING_BROWSER=1`) | [test-booking-flow.mjs](../scripts/test-booking-flow.mjs) | 15 nhóm API + 75 ca Chrome thật (1440/768/390px) cho Hotel, Restaurant, Attraction & Hủy đơn | **Đã viết & Đã chạy (PASS)** | 90 | 90 | 0 | 0 | 18/11/2026 — [booking-flow-results.json](../.local/booking-flow-results.json), [BOOKING_QA.md](BOOKING_QA.md) |
| `npm run test:payment` (lượt đầy đủ API + Browser) | [test-payment-flow.mjs](../scripts/test-payment-flow.mjs), [test-payment-browser.mjs](../scripts/test-payment-browser.mjs) | 16 nhóm API + 16 ca Chrome thật (1440/768/390px): Checkout, HMAC, Receipt, Refund, Race | **Đã viết & Đã chạy (PASS)** | 32 | 32 | 0 | 0 | 05/11/2026 — [payment-combined-results.json](../.local/payment-combined-results.json), [PAYMENT_QA.md](PAYMENT_QA.md) |
| `npm run test:payment` (lượt chạy lại API-only) | [test-payment-flow.mjs](../scripts/test-payment-flow.mjs) | 16 nhóm API thanh toán/hoàn tiền/race trên `tripmate_test_1793629246917` | **Đã chạy API (PASS)**; 16 ca browser không bật | 16 | 16 | 0 | 0 | 16/11/2026 — [payment-flow-results.json](../.local/payment-flow-results.json) |
| Kiểm tra UI Homepage / Dropdown / Icon | `.local/check-frontend.mjs`, `check-icons.mjs`, `check-redesign*.mjs` | Tương tác trang chủ (12 ca), Kiểm tra SVG/a11y icon (6 ca), Dropdown tìm kiếm 3 dịch vụ (6 ca) | **Đã viết & Đã chạy (PASS)** | 24 (12+6+6) | 24 | 0 | 0 | 02–03/11/2026 — [frontend-interactions.json](../.local/frontend-interactions.json), [results.json](../.local/icon-review/results.json), [results.json](../.local/search-dropdowns/results.json) |
| Kiểm tra tĩnh (`tsc`, `lint`, `prisma validate`, `build`) | [package.json](../package.json) | Kiểm tra TypeScript, ESLint, Prisma schema, Production Next.js build | **PASS tại các mốc QA 02–05/11**; *Bản code sau 18/11: Chưa xác minh bằng log tự động* | — | PASS (tại các mốc báo cáo) | — | — | [TESTING.md](TESTING.md), [HOMEPAGE_V3_REPORT.md](HOMEPAGE_V3_REPORT.md), [FRONTEND_QA.md](FRONTEND_QA.md) |

#### Lưu ý minh bạch về các nội dung **Chưa xác minh bằng test tự động**
- **Lượt `test:business` ngày 16/11/2026** bị dừng ở kiểm tra đầu tiên `"isolated test database retains all V1 row hashes"` ([business-test-results.json](../.local/business-test-results.json)) do snapshot hash V1 trên DB test đã khác với mốc ban đầu sau các lượt migration/test sau này; không có log `test:business` PASS mới hơn sau ngày 02/11/2026.
- **Công cụ Taste Inspector** được ghi nhận **không PASS** ở cả [HOMEPAGE_V3_REPORT.md](HOMEPAGE_V3_REPORT.md#L55) và [BOOKING_QA.md](BOOKING_QA.md#L56) do lỗi nội bộ của probe (`p.children is not iterable`), nên được kiểm chứng thay thế bằng Chrome CDP thực tế ở 3 kích thước màn hình.
- **Các phân hệ bổ sung giai đoạn sau chưa có bộ test tự động (Trạng thái: Chưa xác minh):**
  1. Luồng **OAuth 2.0** (Google, Facebook, Apple callback & liên kết `user_oauth_accounts`).
  2. Trợ lý **AI Hội thoại (`POST /api/trips/chat`)** và gọi API thực tế **Google Gemini**.
  3. Phân hệ **Đánh giá & Danh sách yêu thích** (`/api/places/[id]/reviews`, `/api/favorites`, `/api/admin/reviews`).
  4. Giao diện **Admin Console 8 tab** (`/admin`), API CRUD Địa điểm (`/api/admin/places`) và CRUD Loại phòng (`/api/admin/room-types`).
  5. **Load test / Soak test** nhiều máy chủ và **Cổng thanh toán tiền thật**.
  6. **Replay migration cho toàn bộ 43 bảng hiện tại** (do [test-migrations.mjs](../scripts/test-migrations.mjs) vẫn đang kiểm tra `tables === 35`, chưa bao gồm migration #4 `202611050001_payment_flow` và 3 bảng engagement/oauth).

---

### 1.2. Tổng hợp các tình huống kiểm thử chức năng quan trọng

1. **Xác thực, Phiên & Bảo mật (`test:business`, `test:homepage`):**
   - Đăng ký chuẩn hóa email, từ chối trùng email (`409`), từ chối gán `role: ADMIN`, không tự cấp session khi đăng ký xong.
   - Đăng nhập băm Argon2, cookie `HttpOnly` + `SameSite=Lax`, token lưu dạng SHA-256 hash trong `user_sessions`, từ chối session hết hạn, thu hồi toàn bộ session khi Admin khóa tài khoản (`DISABLED`).
   - Chống CSRF: bắt buộc `Origin === APP_ORIGIN` và `X-TripMate-CSRF: 1` cho mọi mutation; Rate limit bền vững trong MySQL chặn brute-force đăng nhập; từ chối mass assignment khi cập nhật hồ sơ.
2. **Danh mục, Tìm kiếm & Xử lý sự cố DB (`test:api`, `test:disconnect`, `frontend-interactions`):**
   - Phân trang đối chiếu chính xác từng ID với SQL, từ chối tham số không hợp lệ (`page=0`, `limit=1000`, tham số lặp, ID tràn số nguyên `2147483648` -> `400`), tìm kiếm không phân biệt hoa/thường trên `utf8mb4_bin`.
   - Khi MySQL ngắt kết nối (cổng `1`), cả 10 endpoint kiểm tra đều trả `500 INTERNAL_ERROR` chuẩn hóa, tuyệt đối không rò rỉ chuỗi kết nối hay mật khẩu DB.
3. **Đặt dịch vụ & Chống Race Condition (`test:booking`, `test:business`):**
   - Tính tiền khách sạn nhiều đêm bằng `Decimal` (không tính ngày trả phòng), kiểm tra sức chứa `max_adults`/`max_children` nhân số phòng, chặn khi thiếu giá/tồn ngày.
   - Phát hiện đổi giá qua `expectedTotal` và `expectedQuote` SHA-256 (bắt được cả trường hợp giá từng đêm đổi bù nhau khiến tổng không đổi -> `409 PRICE_CHANGED`, rollback toàn bộ).
   - **Concurrency & Idempotency:** Hai user cùng đặt phòng/bàn/vé cuối cùng chỉ có 1 thành công (`201`) và 1 bị từ chối (`409`); cùng user gửi song song cùng `Idempotency-Key` hoặc retry sau mất response/401 chỉ tạo đúng 1 đơn và giữ tồn 1 lần.
   - Nhà hàng chặn đặt chồng khung giờ, cho phép hai khung giờ sát nhau, không tạo payment cho đơn `NO_PREPAYMENT` (`0 VND`).
   - Multi-item rollback: item sau lỗi sẽ rollback toàn bộ tồn item trước và xóa sạch bản ghi đơn mới.
4. **Thanh toán, Đối chiếu HMAC & Hoàn tiền (`test:payment`):**
   - Chặn `PAYMENT_MODE=live` với adapter nội bộ, chặn thiếu `PAYMENT_EVENT_SECRET`.
   - Sáu request cùng key và sáu request key mới đồng thời trả về cùng 1 `payment_attempts`; refresh hay sửa URL `?status=failed` / `?success=true` không làm đổi trạng thái thanh toán hay tạo lần thu thứ hai.
   - Từ chối sự kiện giả mạo chữ ký HMAC hoặc sai lệch số tiền/tiền tệ/booking; sự kiện thành công được bảo vệ bất biến trước callback thất bại đến muộn.
   - **Race & Late Success:** Xác nhận thanh toán cạnh tranh với hủy booking, hoặc thành công muộn sau khi đơn đã hủy -> booking giữ nguyên `CANCELLED`, tồn không bị giữ lại, tự động sinh đúng 1 yêu cầu hoàn tiền 100%; retry hoàn tiền đồng thời không hoàn vượt số tiền đã thu.
5. **Lập kế hoạch chuyến đi & Ngân sách (`test:homepage`, `test:business`):**
   - Gợi ý lịch trình 100% từ địa điểm thật thuộc điểm đến, không trùng lặp địa điểm; lưu nguyên tử toàn bộ ngày & hoạt động trong 1 transaction; chống lưu trùng khi gửi song song nhờ `requestId`; sửa mô tả vẫn bảo toàn biên nhận idempotency.
   - Tính ngân sách bằng `DECIMAL` MySQL, đếm đúng mục thiếu `actual_cost`, phân quyền `OWNER`/`EDITOR`/`VIEWER` chặt chẽ.
6. **Responsive & Accessibility Chrome CDP (`1440×900`, `768×1024`, `390×844`):**
   - Không tràn ngang (`scrollWidth <= innerWidth`), không lỗi JavaScript runtime trên tất cả luồng tìm kiếm, auth modal, planner wizard, đặt dịch vụ, hủy đơn và thanh toán/biên nhận; giữ đúng focus bàn phím sau khi đóng dialog hủy đơn.

---

## 2. THỐNG KÊ DATABASE

*Kết quả kiểm tra trực tiếp bằng truy vấn `SELECT` chỉ đọc tại thời điểm **25/11/2026** trên MySQL **`8.4.13`**, database **`tripmate`**.*

### 2.1. Tổng quan số lượng bảng thực tế
- **Tổng số bảng vật lý (`BASE TABLE`) trong MySQL:** **43 bảng**
  - **42 bảng ứng dụng** khớp 100% với 42 models trong [prisma/schema.prisma](../prisma/schema.prisma).
  - **1 bảng hệ thống Prisma:** `_prisma_migrations` (gồm 4 bản ghi migration đã áp dụng: `0_v1_baseline`, `202611020001_phase2_business`, `202611020002_preserve_detail_indexes`, `202611050001_payment_flow`).
  - *Ghi chú cấu trúc thực tế:* 3 bảng `user_favorites`, `place_reviews`, `user_oauth_accounts` đã được đồng bộ vào `schema.prisma` và tồn tại trong MySQL `tripmate`, nhưng chưa có thư mục file SQL migration riêng trong `prisma/migrations/`.

### 2.2. Danh sách chi tiết 43 bảng và số lượng bản ghi

| STT | Tên bảng | Phân hệ | Số bản ghi | Nguồn / Tính chất dữ liệu |
| --- | --- | --- | ---: | --- |
| 1 | `_prisma_migrations` | Hệ thống Prisma | 4 | Dữ liệu hệ thống migration |
| 2 | `data_sources` | Catalog (V1) | 3 | Dữ liệu nguồn gốc (`bestprice`, `openstreetmap`, `vietnamtourism`) |
| 3 | `destinations` | Catalog (V1) | 34 | Dữ liệu điểm đến Việt Nam |
| 4 | `attraction_categories` | Catalog (V1) | 5 | Danh mục điểm tham quan |
| 5 | `amenities` | Catalog (V1) | 51 | Danh mục tiện ích |
| 6 | `places` | Catalog (V1) | 250 | Dữ liệu địa điểm thực từ 3 nguồn (có cờ fallback/demo cho trường thiếu) |
| 7 | `hotel_details` | Catalog (V1) | 50 | Chi tiết 50 khách sạn |
| 8 | `restaurant_details` | Catalog (V1) | 100 | Chi tiết 100 nhà hàng |
| 9 | `attraction_details` | Catalog (V1) | 100 | Chi tiết 100 điểm tham quan (`100/100` có `price_is_demo = 1`) |
| 10 | `place_images` | Catalog (V1) | 1,200 | Ảnh địa điểm |
| 11 | `place_contacts` | Catalog (V1) | 84 | Thông tin liên hệ địa điểm |
| 12 | `place_amenities` | Catalog (V1) | 696 | Liên kết địa điểm – tiện ích |
| 13 | `room_types` | Catalog (V1) | 287 | Hạng phòng của 50 khách sạn (`287/287` có `price_is_demo = 1`) |
| 14 | `room_images` | Catalog (V1) | 287 | Ảnh hạng phòng |
| 15 | `data_quality_issues` | Catalog (V1) | 1,859 | Nhật ký kiểm tra chất lượng dữ liệu crawl V1 |
| 16 | `users` | Auth & User | 4 | Dữ liệu tài khoản thực trên môi trường local (3 `USER`, 1 `ADMIN`) |
| 17 | `user_sessions` | Auth & User | 3 | Phiên đăng nhập đang lưu |
| 18 | `user_oauth_accounts` | Auth & User | 0 | Chưa có tài khoản liên kết OAuth trong DB chính |
| 19 | `auth_rate_limits` | Auth & User | 63 | Bộ đếm giới hạn tần suất (rate limit) |
| 20 | `user_favorites` | Engagement | 3 | Dữ liệu địa điểm yêu thích thực tế của user |
| 21 | `place_reviews` | Engagement | 1 | Dữ liệu đánh giá thực tế trong MySQL |
| 22 | `room_rates` | Tài nguyên & Tồn kho | 30 | Dữ liệu mẫu cấu hình giá 30 ngày cho 1 loại phòng |
| 23 | `room_inventory` | Tài nguyên & Tồn kho | 30 | Dữ liệu mẫu cấu hình tồn 30 ngày cho 1 loại phòng |
| 24 | `restaurant_tables` | Tài nguyên & Tồn kho | 1 | Dữ liệu mẫu 1 bàn tại 1 nhà hàng |
| 25 | `restaurant_schedules` | Tài nguyên & Tồn kho | 700 | Lịch mở cửa theo thứ (7 thứ × 100 nhà hàng) |
| 26 | `ticket_types` | Tài nguyên & Tồn kho | 100 | 100 loại vé cho 100 điểm tham quan |
| 27 | `ticket_inventory` | Tài nguyên & Tồn kho | 30 | Dữ liệu mẫu tồn vé 30 ngày cho 1 loại vé |
| 28 | `bookings` | Đặt dịch vụ | 1 | Dữ liệu đơn đặt phát sinh thực tế trên DB chính |
| 29 | `booking_items` | Đặt dịch vụ | 1 | Chi tiết dịch vụ của đơn đặt |
| 30 | `booking_status_history` | Đặt dịch vụ | 2 | Lịch sử chuyển trạng thái (`PENDING` -> `CANCELLED`) |
| 31 | `restaurant_reservations` | Đặt dịch vụ | 0 | Chưa có đặt bàn nhà hàng trong DB chính |
| 32 | `payments` | Thanh toán | 0 | Chưa phát sinh thanh toán trong DB chính |
| 33 | `payment_status_history` | Thanh toán | 0 | Trống |
| 34 | `payment_attempts` | Thanh toán | 0 | Trống |
| 35 | `payment_provider_sessions` | Thanh toán | 0 | Trống |
| 36 | `payment_events` | Thanh toán | 0 | Trống |
| 37 | `payment_refunds` | Thanh toán | 0 | Trống |
| 38 | `payment_flow_history` | Thanh toán | 0 | Trống |
| 39 | `trips` | Trip Planner | 0 | Chưa phát sinh chuyến đi lưu trên DB chính |
| 40 | `trip_days` | Trip Planner | 0 | Trống |
| 41 | `trip_items` | Trip Planner | 0 | Trống |
| 42 | `trip_members` | Trip Planner | 0 | Trống |
| 43 | `trip_bookings` | Trip Planner | 0 | Trống |

### 2.3. Tổng hợp số liệu các thực thể trọng tâm & Phân biệt Dữ liệu thực tế / Dữ liệu mẫu

- **Người dùng (`users`: 4 bản ghi):**
  - `USER` (`ACTIVE`): **3** tài khoản; `ADMIN` (`ACTIVE`): **1** tài khoản; `DISABLED`: **0**; OAuth liên kết: **0**; Phiên đang lưu (`user_sessions`): **3**.
- **Địa điểm (`places`: 250 bản ghi):**
  - Theo loại (`kind`): **50** `HOTEL`, **100** `RESTAURANT`, **100** `ATTRACTION`.
  - Theo nguồn crawl (`data_sources`): **50** từ *BestPrice* (`bestprice`), **100** từ *OpenStreetMap* (`openstreetmap`), **100** từ *Cơ sở dữ liệu Du lịch Việt Nam* (`vietnamtourism`).
  - Tọa độ GPS: **250/250** bản ghi có đủ `latitude` và `longitude`.
  - *Phân biệt dữ liệu mẫu/bổ sung trên Catalog:* **153/250** địa điểm có `description_is_generated = 1`; **235/250** có `opening_hours_is_demo = 1`; **89/250** có `address_is_fallback = 1`; **287/287** `room_types` và **100/100** `attraction_details` mang cờ `price_is_demo = 1`.
  - *Tình trạng cấu hình mở bán thực tế hiện tại:* Mới có **1/287** loại phòng được cấu hình `room_rates` (30 ngày) và `room_inventory` (30 ngày); **1/100** nhà hàng có `restaurant_tables` (1 bàn); **100/100** nhà hàng có `restaurant_schedules` (700 dòng); **100/100** điểm tham quan có `ticket_types` (100 loại vé) nhưng chỉ **1/100** loại vé có `ticket_inventory` (30 ngày).
- **Đơn đặt dịch vụ (`bookings`: 1 bản ghi):**
  - **1** đơn ở trạng thái `CANCELLED`, tổng giá trị `1.000.000,00 VND` (kèm `1` dòng `booking_items` và `2` bản ghi `booking_status_history`).
- **Thanh toán (`payments`: 0 bản ghi):**
  - Toàn bộ 7 bảng thanh toán (`payments`, `payment_attempts`, `payment_provider_sessions`, `payment_events`, `payment_refunds`, `payment_status_history`, `payment_flow_history`) đang có **0** bản ghi.
- **Kế hoạch chuyến đi (`trips`: 0 bản ghi):**
  - Toàn bộ 5 bảng Trip Planner (`trips`, `trip_days`, `trip_items`, `trip_members`, `trip_bookings`) đang có **0** bản ghi.
- **Đánh giá (`place_reviews`: 1 bản ghi) & Yêu thích (`user_favorites`: 3 bản ghi):**
  - Trong MySQL có **1** đánh giá (`status = VISIBLE`, `verified_booking = 0`) và **3** địa điểm yêu thích.
  - *Lưu ý phân biệt dữ liệu mẫu cục bộ:* Tệp [engagement-tripmate.json](../.local/engagement-tripmate.json) còn chứa 4 bản ghi đánh giá mẫu (`demo-rev-1` đến `demo-rev-4`) của cơ chế lưu tạm trước đây; các bản ghi này không nằm trong bảng `place_reviews` của MySQL.

---

## 3. DANH SÁCH GIAO DIỆN

> **Đặc điểm kiến trúc UI thực tế:** Ứng dụng có **3 route trang (`page.tsx`)** trong `src/app/` (`/`, `/services/[service]/[id]`, `/admin`). Các màn hình tài khoản, đặt chỗ, thanh toán và quản lý chuyến đi được thiết kế theo mô hình **Unified Account Hub (`<dialog>`)** trong [account-menu.tsx](../src/components/account-menu.tsx) để người dùng thao tác liền mạch không bị rời ngữ cảnh trang đang xem.

### 3.1. Phân loại màn hình theo Tác nhân (Guest, User, Admin)

#### A. Nhóm màn hình cho Khách vãng lai (Guest)
| Mã | Tên màn hình / Giao diện | URL hoặc Component nguồn | Chức năng chính |
| --- | --- | --- | --- |
| `UI-G01` | Trang chủ & Khám phá dịch vụ | `/` ([page.tsx](../src/app/page.tsx), [catalog.tsx](../src/components/catalog.tsx), [discovery-section.tsx](../src/components/discovery-section.tsx), [availability.tsx](../src/components/availability.tsx)) | Hero Hạ Long, chuyển 3 tab dịch vụ (`hotels`/`restaurants`/`attractions`), lọc điểm đến/sao/ngày/giờ/khách, kiểm tra còn chỗ trực tiếp trên thẻ kết quả (tối đa 2 request đồng thời), điểm đến nổi bật, 3 dải gợi ý, FAQ |
| `UI-G02` | Trợ lý AI Lịch trình — Hội thoại Chat | `/#planner` ([trip-planner-wizard.tsx](../src/components/trip-planner-wizard.tsx)) | Nhập mô tả tự nhiên tiếng Việt hoặc chọn pill gợi ý nhanh; AI nhớ ngữ cảnh (`ChatMemory`), hỏi làm rõ nếu thiếu thông tin, sinh timeline Sáng/Chiều/Tối kèm dự toán ngân sách |
| `UI-G03` | Trợ lý AI Lịch trình — Wizard 4 bước | `/#planner` -> nút *Tùy chỉnh 4 bước* ([trip-planner-wizard.tsx](../src/components/trip-planner-wizard.tsx)) | Chọn điểm đến & ngày (1–14 ngày), sở thích/nhịp đi/nhóm, số khách/ngân sách/mô tả; xem & chỉnh sửa trực tiếp tên/giờ/chi phí/thứ tự hoạt động |
| `UI-G04` | Chi tiết dịch vụ, Bản đồ & Đặt chỗ | `/services/[service]/[id]` ([service/page.tsx](../src/app/services/%5Bservice%5D/%5Bid%5D/page.tsx), [service-booking.tsx](../src/components/service-booking.tsx), [service-gallery.tsx](../src/components/service-gallery.tsx)) | Bento Gallery + Lightbox phóng ảnh, neo cuộn phần mục, MiniMap sidebar (`ServiceMiniMapCard`), kiểm tra phòng/bàn/vé trống theo ngày giờ, tiện ích, bản đồ lớn + 5 địa điểm lân cận (`ServiceLocationCard`), xem đánh giá cộng đồng (`ServiceReviewsSection`) |
| `UI-G05` | Hộp thoại Đăng nhập / Đăng ký (Email-first & OAuth) | Modal `<dialog>` ([auth-entry.tsx](../src/components/auth-entry.tsx)) | Nhập email kiểm tra tồn tại -> chuyển form đăng nhập hoặc mời đăng ký (email + mật khẩu 8–12 ký tự); nút đăng nhập Google, Facebook, Apple (Apple hiện thông báo đang phát triển) |
| `UI-G06` | Trang phản hồi OAuth Callback | `/api/auth/oauth/[provider]/callback` (`renderOAuthCallbackHtml` trong [oauth.ts](../src/lib/auth/oauth.ts)) | Trang HTML trung gian thông báo kết quả xác thực Google/Facebook, tự `postMessage` đóng popup hoặc chuyển hướng về `returnTo` |

#### B. Nhóm màn hình & chức năng mở rộng cho Thành viên (`USER`)
| Mã | Tên màn hình / Giao diện | URL hoặc Component nguồn | Chức năng chính |
| --- | --- | --- | --- |
| `UI-U01` | Menu tài khoản trên Header | Header (`AccountMenu` trong [account-menu.tsx](../src/components/account-menu.tsx)) | Hiển thị avatar/initials, tên, email; điều hướng nhanh vào Hồ sơ, Đơn đặt, Chuyến đi, Yêu thích, (Admin nếu có quyền) và Đăng xuất; hỗ trợ `ArrowDown`/`Escape` |
| `UI-U02` | Hồ sơ cá nhân | Account Hub `mode="account"` (`PersonalInfoView` trong [account-menu.tsx](../src/components/account-menu.tsx)) | Xem và sửa inline 9 nhóm trường: Họ tên, Tên hiển thị, Email, SĐT, Ngày sinh, Quốc tịch, Giới tính, Địa chỉ, Hộ chiếu |
| `UI-U03` | Danh sách & Chi tiết Đơn đặt dịch vụ | Account Hub `mode="bookings"` (`BookingsPopupView` trong [account-menu.tsx](../src/components/account-menu.tsx)) | Danh sách đơn phân trang; chi tiết hạng mục, `pricing_snapshot` từng đêm, chính sách hủy/giữ chỗ, lịch sử trạng thái, thông tin liên hệ |
| `UI-U04` | Thanh toán trực tuyến, Biên nhận, Hủy đơn & Hoàn tiền | Account Hub `mode="bookings"` (trong `BookingsPopupView` — [account-menu.tsx](../src/components/account-menu.tsx)) | Khởi tạo thanh toán (`POST checkout`), xác nhận/hủy/đối chiếu attempt, hiển thị biên nhận giao dịch (`pop-receipt-box`), hộp thoại hủy đơn xem trước khoản hoàn 100%, nút thử lại hoàn tiền khi `FAILED` |
| `UI-U05` | Danh sách & Chi tiết Chuyến đi (Trip Planner) | Account Hub `mode="trips"` (`TripsPopupView` trong [account-menu.tsx](../src/components/account-menu.tsx)) | Danh sách trip phân trang, tạo trip mới, sửa/xóa trip, thêm/xóa ngày, thêm/sửa/xóa/sắp xếp hoạt động, xem tổng hợp ngân sách thực chi (`budget`), quản lý thành viên (`OWNER`/`EDITOR`/`VIEWER`), liên kết booking. *(Lưu ý: component `TripRouteMap` trong [trip-route-map.tsx](../src/components/trip-route-map.tsx) đã cài đặt đầy đủ nhưng hiện chưa được nhúng vào `TripsPopupView`)* |
| `UI-U06` | Địa điểm yêu thích (Wishlist) | Account Hub `mode="favorites"` (`AccountPanel` trong [account-menu.tsx](../src/components/account-menu.tsx)) | Danh sách các khách sạn/nhà hàng/điểm tham quan đã tim, mở trang chi tiết hoặc bỏ lưu |
| `UI-U07` | Đặt chỗ, Đánh giá xác thực & Giảm 5% thành viên | `/services/[service]/[id]` ([service-booking.tsx](../src/components/service-booking.tsx), [service-reviews.tsx](../src/components/service-reviews.tsx)) | Tự áp dụng ưu đãi 5% thành viên trên báo giá; form viết/sửa/xóa đánh giá liên kết booking xác thực (`verified_booking`); tạo đơn booking & mở thẳng vào `UI-U03` |

#### C. Nhóm màn hình cho Quản trị viên (`ADMIN`)
| Mã | Tên màn hình / Giao diện | URL hoặc Component nguồn | Chức năng chính |
| --- | --- | --- | --- |
| `UI-A01` | Xem nhanh Quản trị trong Account Hub | Account Hub `mode="admin"` ([account-menu.tsx](../src/components/account-menu.tsx)) | Hiển thị KPI nhanh (Tổng người dùng, Tổng booking) và nút mở `/admin` |
| `UI-A02` | Cổng bảo vệ Quản trị | `/admin` (`AdminGate` trong [admin/page.tsx](../src/app/admin/page.tsx)) | Kiểm tra session phía server; hiển thị thông báo yêu cầu đăng nhập hoặc chặn `403` nếu không phải `ADMIN` |
| `UI-A03` | Dashboard Tổng quan vận hành | `/admin` -> Tab *Tổng quan* ([admin-console.tsx](../src/components/admin/admin-console.tsx)) | 4 KPI (Tổng tài khoản, Tổng đơn, Đơn chờ xử lý, Đã xác nhận thu VND), biểu đồ phân bố trạng thái đơn, bảng trạng thái thanh toán, thao tác nhanh |
| `UI-A04` | Quản lý Booking & Thanh toán thủ công | `/admin` -> Tab *Booking & Thanh toán* (`AdminBookingsPanel` trong [admin-bookings.tsx](../src/components/admin/admin-bookings.tsx)) | Danh sách toàn bộ booking phân trang, xem chi tiết đơn, chuyển trạng thái (`CONFIRMED`/`CANCELLED`/`COMPLETED`), ghi nhận thanh toán/hoàn tiền thủ công |
| `UI-A05` | Quản lý Địa điểm | `/admin` -> Tab *Địa điểm* (`AdminPlacesPanel` trong [admin-places.tsx](../src/components/admin/admin-places.tsx)) | Lọc/tìm kiếm, thêm/sửa/xóa địa điểm 3 loại kèm bảng detail tương ứng; nút nhảy nhanh sang cấu hình phòng/bàn/vé |
| `UI-A06` | Cấu hình Khách sạn (Phòng, Giá, Tồn) | `/admin` -> Tab *Khách sạn · Phòng & Giá* (`AdminHotelResources` trong [admin-resources.tsx](../src/components/admin/admin-resources.tsx)) | CRUD `room_types`, cấu hình & xóa `room_rates` và `room_inventory` theo ngày |
| `UI-A07` | Cấu hình Nhà hàng (Bàn & Lịch) | `/admin` -> Tab *Nhà hàng · Bàn & Lịch* (`AdminRestaurantResources` trong [admin-resources.tsx](../src/components/admin/admin-resources.tsx)) | CRUD `restaurant_tables` và cấu hình/xóa `restaurant_schedules` theo thứ `0–6` |
| `UI-A08` | Cấu hình Điểm tham quan (Vé & Tồn) | `/admin` -> Tab *Điểm tham quan · Vé* (`AdminAttractionResources` trong [admin-resources.tsx](../src/components/admin/admin-resources.tsx)) | CRUD `ticket_types` và cấu hình/xóa `ticket_inventory` theo ngày |
| `UI-A09` | Kiểm duyệt Đánh giá & Yêu thích | `/admin` -> Tab *Đánh giá & Yêu thích* (`AdminReviewsPanel` trong [admin-reviews.tsx](../src/components/admin/admin-reviews.tsx)) | KPI review/favorites, lọc theo trạng thái/loại/từ khóa, ẩn/hiện (`VISIBLE`/`HIDDEN`) hoặc xóa đánh giá |
| `UI-A10` | Quản lý Tài khoản người dùng | `/admin` -> Tab *Tài khoản* (`AdminUsersPanel` trong [admin-bookings.tsx](../src/components/admin/admin-bookings.tsx)) | Danh sách user phân trang, bật/tắt trạng thái `ACTIVE`/`DISABLED` |

---

### 3.2. Đề xuất 15 màn hình cần chụp ảnh đưa vào Báo cáo Đồ án

1. **Trang chủ & Tìm kiếm (`/`):** Toàn cảnh Hero + Thanh tìm kiếm 3 tab + Danh sách kết quả kèm badge `Availability` (còn chỗ & giá đã giảm 5%).
2. **Trợ lý AI Lịch trình — Hội thoại Chat (`/#planner`):** Khung nhập ngôn ngữ tự nhiên + thẻ `ChatMemory` + Timeline ngày Sáng/Chiều/Tối + thanh tổng kết ngân sách.
3. **Trợ lý AI Lịch trình — Wizard 4 bước (`/#planner`):** Màn hình Bước 4 cho phép chỉnh sửa trực tiếp hoạt động/chi phí và lưu lịch trình.
4. **Hộp thoại Đăng nhập / Đăng ký (`AuthEntry`):** Trạng thái email-first kèm 3 nút OAuth Google / Facebook / Apple.
5. **Trang chi tiết Khách sạn (`/services/hotels/:id`):** Bento Gallery + Sidebar `ServiceMiniMapCard` + Danh sách hạng phòng kiểm tra sức chứa & giá từng đêm.
6. **Trang chi tiết Nhà hàng / Điểm tham quan (`/services/restaurants/:id` hoặc `attractions/:id`):** Khung chọn giờ đặt bàn / chọn vé theo ngày.
7. **Bản đồ vị trí & Địa điểm lân cận (`ServiceLocationCard`):** Bản đồ Google nhúng kèm 5 địa điểm lân cận tính khoảng cách đường bộ.
8. **Đánh giá & Yêu thích (`ServiceReviewsSection`):** Biểu đồ phân bố sao, bộ lọc tiêu chí, đánh giá có huy hiệu `Đã đặt qua TripMate` và form viết đánh giá.
9. **Account Hub — Hồ sơ cá nhân (`UI-U02`):** Đầy đủ thông tin cá nhân & hộ chiếu.
10. **Account Hub — Chi tiết Đơn đặt & Chính sách hủy (`UI-U03`):** Hiển thị mã đơn, snapshot giá, lịch sử trạng thái và hộp thoại xác nhận hủy đơn.
11. **Account Hub — Thanh toán trực tuyến & Biên nhận (`UI-U04`):** Trạng thái xác nhận thanh toán và khung biên nhận `TP-...` sau khi trả tiền thành công.
12. **Account Hub — Quản lý Chuyến đi & Ngân sách (`UI-U05`):** Chi tiết ngày/hoạt động, bảng tổng hợp ngân sách thực chi và danh sách thành viên/booking liên kết.
13. **Admin Dashboard (`/admin` — `UI-A03`):** 4 KPI tổng quan, phân bố trạng thái đơn và bảng trạng thái thanh toán.
14. **Admin Cấu hình Phòng/Giá/Tồn & Kiểm duyệt Booking (`/admin` — `UI-A04`, `UI-A06`):** Giao diện vận hành thực tế của quản trị viên.
15. **Kiểm chứng Responsive Mobile (`390×844`):** 1–2 ảnh chụp trang chủ, trang đặt dịch vụ hoặc Account Hub trên khung hình điện thoại để minh họa Chương 4.

---

## 4. SƠ ĐỒ PHỤC VỤ BÁO CÁO (MÃ NGUỒN MERMAID)

### 4.1. Use Case Diagram

```mermaid
flowchart LR
    Guest["Khách vãng lai (Guest)"]
    User["Thành viên (USER)"]
    Admin["Quản trị viên (ADMIN)"]

    User -->|Kế thừa quyền| Guest

    subgraph Sys["Hệ thống TripMate"]
        direction TB
        subgraph UC_Public["Nhóm Công khai & Tìm kiếm"]
            UC1(["Tìm kiếm & lọc địa điểm theo ngày, giờ, sao, điểm đến"])
            UC2(["Xem chi tiết dịch vụ, ảnh, bản đồ & địa điểm lân cận"])
            UC3(["Kiểm tra còn chỗ & xem báo giá công khai"])
            UC4(["Nhận gợi ý lịch trình AI Chat / Wizard 4 bước"])
            UC5(["Đăng ký / Đăng nhập Email hoặc OAuth Google, Facebook"])
        end

        subgraph UC_Member["Nhóm Thành viên (USER)"]
            UC6(["Quản lý hồ sơ cá nhân & thông tin hộ chiếu"])
            UC7(["Đặt dịch vụ Hotel / Restaurant / Attraction (giảm 5%)"])
            UC8(["Thanh toán trực tuyến, xem biên nhận & thử lại hoàn tiền"])
            UC9(["Xem đơn đặt & hủy đơn trước hạn"])
            UC10(["Lưu lịch trình AI & quản lý Trip, ngày, hoạt động, ngân sách"])
            UC11(["Mời thành viên Trip (OWNER/EDITOR/VIEWER) & liên kết Booking"])
            UC12(["Lưu danh sách yêu thích & viết/sửa/xóa đánh giá"])
        end

        subgraph UC_Admin["Nhóm Quản trị (ADMIN)"]
            UC13(["Xem Dashboard thống kê hệ thống"])
            UC14(["Quản lý CRUD Địa điểm (Hotel, Restaurant, Attraction)"])
            UC15(["Cấu hình loại phòng, giá, tồn phòng, bàn, lịch, loại vé, tồn vé"])
            UC16(["Duyệt / cập nhật trạng thái Booking & Thanh toán thủ công"])
            UC17(["Kiểm duyệt đánh giá (Ẩn / Hiện / Xóa)"])
            UC18(["Quản lý trạng thái tài khoản người dùng (ACTIVE / DISABLED)"])
        end
    end

    Guest --- UC1
    Guest --- UC2
    Guest --- UC3
    Guest --- UC4
    Guest --- UC5

    User --- UC6
    User --- UC7
    User --- UC8
    User --- UC9
    User --- UC10
    User --- UC11
    User --- UC12

    Admin --- UC13
    Admin --- UC14
    Admin --- UC15
    Admin --- UC16
    Admin --- UC17
    Admin --- UC18
```

---

### 4.2. System Architecture Diagram

```mermaid
flowchart TB
    Client["Trình duyệt Client (Desktop / Tablet / Mobile)<br/>React 19.3 Client Components + SessionProvider + CSRF Header"]

    subgraph NextApp["Next.js 16.4.6 App Router (Node.js 22.22.2)"]
        Pages["Server & App Pages<br/>/, /services/[service]/[id], /admin"]
        API["74 REST API Route Files (103 HTTP Handlers)<br/>Wrapper endpoint(): Connection + Origin/CSRF + iron-session + Zod 4.6.7"]
        subgraph Services["Tầng Nghiệp vụ (src/services/)"]
            S_Auth["auth.service.ts<br/>Argon2 + RateLimit + Session"]
            S_Place["place.service.ts<br/>Catalog + LOCATE utf8mb4_bin"]
            S_Book["booking.service.ts & inventory.service.ts<br/>FOR UPDATE + QuoteToken + Decimal"]
            S_Pay["payment-flow.service.ts & refund-outbox.ts<br/>Checkout + Reconcile + Outbox"]
            S_Plan["planner.service.ts & planner-chat.service.ts<br/>Scoring + Haversine + Anti-Hallucination"]
            S_Trip["trip.service.ts & engagement.service.ts<br/>Trip RBAC + Budget + Reviews/Favorites"]
            S_Admin["admin.service.ts<br/>Dashboard + CRUD + Moderation"]
        end
        Adapters["Tầng Adapter (src/lib/)<br/>PrismaMariaDb Pool | InternalPaymentProvider HMAC | OAuth 2.0"]
    end

    subgraph External["Cơ sở dữ liệu & Dịch vụ ngoài"]
        MySQL[("MySQL 8.4.13 (tripmate)<br/>43 bảng vật lý")]
        OAuthExt["Google OAuth 2.0 & Facebook Graph v20<br/>(Apple JWKS sẵn sàng cấu hình)"]
        Gemini["Google Gemini API (gemini-2.5-flash)<br/>Tùy chọn qua GEMINI_API_KEY"]
        GMaps["Google Maps Embed iframe & Deep Links<br/>Không dùng API key trả phí"]
        PayExt["Internal Payment Adapter (Dev/HMAC)<br/>Chưa nối cổng thanh toán tiền thật"]
    end

    Client <-->|HTTPS / JSON + Cookie __Host/tripmate_session| Pages
    Client <-->|Fetch JSON + X-TripMate-CSRF: 1 + Idempotency-Key| API
    Pages --> S_Auth
    API --> S_Auth & S_Place & S_Book & S_Pay & S_Plan & S_Trip & S_Admin
    S_Auth & S_Place & S_Book & S_Pay & S_Plan & S_Trip & S_Admin --> Adapters
    Adapters <-->|SQL + Transactions| MySQL
    S_Auth <-->|OAuth Code / Profile| OAuthExt
    S_Plan <-->|REST JSON (Fallback nếu không có key)| Gemini
    Client -.->|iframe embed & dir links| GMaps
    Adapters <-->|HMAC-SHA256 Events| PayExt
```

---

### 4.3. ERD Tổng thể & ERD theo từng Phân hệ (đủ 42 Models ứng dụng)

#### A. ERD Tổng thể (Liên kết cốt lõi giữa các phân hệ)

```mermaid
erDiagram
    users ||--o{ user_sessions : "owns"
    users ||--o{ user_oauth_accounts : "links"
    users ||--o{ user_favorites : "saves"
    users ||--o{ place_reviews : "writes"
    users ||--o{ bookings : "creates"
    users ||--o{ trips : "owns"
    users ||--o{ trip_members : "joins"

    destinations ||--o{ places : "contains"
    destinations ||--o{ trips : "targets"
    places ||--o| hotel_details : "extends"
    places ||--o| restaurant_details : "extends"
    places ||--o| attraction_details : "extends"
    places ||--o{ user_favorites : "favorited_in"
    places ||--o{ place_reviews : "reviewed_in"
    places ||--o{ booking_items : "referenced_by"
    places ||--o{ trip_items : "planned_in"

    bookings ||--|{ booking_items : "contains"
    bookings ||--o| payments : "paid_by"
    bookings ||--o{ trip_bookings : "linked_to"
    bookings ||--o{ place_reviews : "verifies"

    trips ||--|{ trip_members : "has"
    trips ||--|{ trip_days : "schedules"
    trips ||--o{ trip_bookings : "links"
    trip_days ||--o{ trip_items : "contains"
```

#### B. ERD Phân hệ 1: Danh mục Địa điểm & Tài nguyên Tồn kho (Catalog & Inventory)

```mermaid
erDiagram
    data_sources ||--o{ places : "provides"
    destinations ||--o{ places : "groups"
    places ||--o{ place_images : "has"
    places ||--o{ place_contacts : "has"
    places ||--o{ place_amenities : "has"
    amenities ||--o{ place_amenities : "assigned_to"
    places ||--o{ data_quality_issues : "logs"

    places ||--o| hotel_details : "hotel_subtype"
    places ||--o| restaurant_details : "restaurant_subtype"
    places ||--o| attraction_details : "attraction_subtype"
    attraction_categories ||--o{ attraction_details : "categorizes"

    hotel_details ||--o{ room_types : "offers"
    room_types ||--o{ room_images : "shows"
    room_types ||--o{ room_rates : "priced_by_date"
    room_types ||--o{ room_inventory : "stocked_by_date"

    restaurant_details ||--o{ restaurant_tables : "has_tables"
    restaurant_details ||--o{ restaurant_schedules : "opens_by_weekday"

    attraction_details ||--o{ ticket_types : "offers"
    ticket_types ||--o{ ticket_inventory : "stocked_by_date"
```

#### C. ERD Phân hệ 2: Người dùng, Xác thực & Tương tác (Auth, Favorites & Reviews)

```mermaid
erDiagram
    users ||--o{ user_sessions : "has_sessions"
    users ||--o{ user_oauth_accounts : "has_oauth"
    users ||--o{ user_favorites : "favorites"
    places ||--o{ user_favorites : "favorited_by"
    users ||--o{ place_reviews : "authors"
    places ||--o{ place_reviews : "receives"
    bookings ||--o{ place_reviews : "verifies_optional"

    users {
        int id PK
        string email UK
        string password_hash
        enum role "USER | ADMIN"
        enum status "ACTIVE | DISABLED"
    }
    user_sessions {
        int id PK
        int user_id FK
        string token_hash UK
        datetime expires_at
    }
    user_oauth_accounts {
        int id PK
        int user_id FK
        string provider
        string provider_account_id
    }
    auth_rate_limits {
        string key PK
        int attempts
        datetime expires_at
    }
    place_reviews {
        string id PK
        int place_id FK
        int user_id FK
        int booking_id FK
        int rating
        boolean verified_booking
        enum status "VISIBLE | HIDDEN"
    }
```

#### D. ERD Phân hệ 3: Đặt dịch vụ, Thanh toán & Hoàn tiền (Booking & Payment Flow)

```mermaid
erDiagram
    users ||--o{ bookings : "places_order"
    users ||--o{ booking_status_history : "changes_booking"
    users ||--o{ payment_status_history : "changes_payment"

    bookings ||--|{ booking_items : "has_items"
    bookings ||--o{ booking_status_history : "tracks_status"
    bookings ||--o| payments : "settled_by"

    places ||--o{ booking_items : "booked_place"
    room_types ||--o{ booking_items : "booked_room"
    ticket_types ||--o{ booking_items : "booked_ticket"
    booking_items ||--o| restaurant_reservations : "reserves_table"
    restaurant_tables ||--o{ restaurant_reservations : "occupied_by"

    payments ||--o{ payment_status_history : "logs_status"
    payments ||--o{ payment_attempts : "retries_via"
    payments ||--o{ payment_provider_sessions : "provider_state"
    payments ||--o{ payment_events : "verifies_events"
    payments ||--o| payment_refunds : "refunded_by"
    payments ||--o{ payment_flow_history : "audits_flow"
```

#### E. ERD Phân hệ 4: Lập kế hoạch chuyến đi (Trip Planner)

```mermaid
erDiagram
    users ||--o{ trips : "owner"
    destinations ||--o{ trips : "destination"
    trips ||--|{ trip_members : "collaborators"
    users ||--o{ trip_members : "member_of"
    trips ||--|{ trip_days : "days"
    trip_days ||--o{ trip_items : "activities"
    places ||--o{ trip_items : "optional_place"
    trips ||--o{ trip_bookings : "links"
    bookings ||--o{ trip_bookings : "attached_to"

    trips {
        int id PK
        int owner_id FK
        int destination_id FK
        date start_date
        date end_date
        decimal estimated_budget
        enum status "DRAFT | PLANNED | COMPLETED"
    }
    trip_members {
        int trip_id PK_FK
        int user_id PK_FK
        enum role "OWNER | EDITOR | VIEWER"
    }
    trip_items {
        int id PK
        int trip_day_id FK
        int place_id FK
        int start_minute
        int end_minute
        int sort_order
        decimal estimated_cost
        decimal actual_cost
    }
```

---

### 4.4. Sequence Diagrams

#### A. Sequence Diagram: Đăng nhập (Email-first & OAuth 2.0)

```mermaid
sequenceDiagram
    autonumber
    actor U as Người dùng
    participant UI as AuthEntry Dialog
    participant API as Auth Route Handlers
    participant DB as MySQL (users / user_sessions)
    participant OAuth as Google / Facebook OAuth

    alt Luồng Email-first
        U->>UI: Nhập email & bấm Tiếp tục
        UI->>API: POST /api/auth/email { email } (CSRF)
        API->>DB: Kiểm tra rateLimit + SELECT users.id
        DB-->>API: exists: true/false
        API-->>UI: { exists }
        alt Email đã tồn tại
            U->>UI: Nhập mật khẩu & bấm Đăng nhập
            UI->>API: POST /api/auth/login { email, password }
            API->>DB: Kiểm tra rateLimit + SELECT user
            API->>API: Verify Argon2 (hoặc dummyHash)
            API->>DB: INSERT user_sessions (SHA-256 token_hash)
            API-->>UI: Set-Cookie __Host/tripmate_session (iron-session) + Profile
        else Email chưa đăng ký
            U->>UI: Bấm "Đăng ký tại đây" -> Nhập mật khẩu -> Tạo tài khoản
            UI->>API: POST /api/auth/register { email, password }
            API->>DB: Hash Argon2 & INSERT users (role = USER)
            API-->>UI: 201 Created -> Chuyển về bước đăng nhập
        end
    else Luồng OAuth 2.0 (Google / Facebook)
        U->>UI: Bấm "Tiếp tục với Google/Facebook"
        UI->>API: GET /api/auth/oauth/{provider}?mode=popup
        API-->>U: Set cookie state/nonce + 302 Redirect tới Provider
        U->>OAuth: Xác thực & cấp quyền
        OAuth-->>API: GET /api/auth/oauth/{provider}/callback?code&state
        API->>API: Verify state/nonce từ cookie
        API->>OAuth: Đổi code lấy access_token & userinfo
        API->>DB: Tìm/Tạo user + Upsert user_oauth_accounts + INSERT user_sessions
        API-->>UI: HTML postMessage("tripmate:oauth-result") + Set-Cookie session
    end
```

#### B. Sequence Diagram: Quy trình Đặt dịch vụ (Booking Atomic & Chống đổi giá)

```mermaid
sequenceDiagram
    autonumber
    actor U as Thành viên (USER)
    participant UI as ServiceBooking
    participant API as /api/hotels|restaurants|attractions/:id/availability & /api/bookings
    participant Inv as inventory.service.ts
    participant DB as MySQL (ReadCommitted Tx)

    U->>UI: Chọn ngày, giờ/số phòng/số khách
    UI->>API: GET /api/{service}/{id}/availability
    API->>Inv: hotelQuote / restaurantQuote / ticketQuote (giảm 5% nếu đã login)
    Inv-->>UI: Danh sách lựa chọn + giá + quoteToken (SHA-256)

    U->>UI: Chọn lựa chọn, nhập liên hệ & bấm Xác nhận đặt
    UI->>API: POST /api/bookings (Idempotency-Key, expectedTotal, expectedQuote)
    API->>DB: BEGIN TRANSACTION
    API->>DB: SELECT users WHERE id = actor.id FOR UPDATE
    API->>DB: Kiểm tra (user_id, idempotency_key) trong bookings
    alt Trùng key & trùng hash
        DB-->>UI: Trả về booking cũ (200/201)
    else Yêu cầu mới
        API->>API: Sort items theo resource key (chống deadlock)
        API->>Inv: holdItem(tx, item) -> FOR UPDATE room/ticket/restaurant
        Inv->>Inv: Kiểm tra sức chứa, quoteToken, tồn kho
        alt Giá đã thay đổi (lệch quoteToken hoặc expectedTotal)
            Inv-->>DB: ROLLBACK
            API-->>UI: 409 PRICE_CHANGED
        else Đủ tồn & khớp giá
            Inv->>DB: UPDATE reserved_rooms/reserved_quantity (WHERE total - reserved >= qty) / INSERT reservation
            API->>DB: INSERT bookings (PENDING), booking_items, booking_status_history
            DB-->>API: COMMIT
            API-->>UI: 201 Created + Booking & cancellation metadata
        end
    end
```

#### C. Sequence Diagram: Thanh toán trực tuyến & Hủy đơn – Hoàn tiền

```mermaid
sequenceDiagram
    autonumber
    actor U as Thành viên
    participant UI as BookingsPopupView
    participant Flow as payment-flow.service.ts
    participant Prov as InternalPaymentProvider
    participant DB as MySQL

    U->>UI: Bấm "Thanh toán trực tuyến"
    UI->>API: POST /api/bookings/{id}/checkout (Idempotency-Key)
    API->>Flow: startCheckout()
    Flow->>DB: Tx: Lock booking -> Tạo/tái sử dụng payment & payment_attempts (900s) -> COMMIT
    Flow->>Prov: createSession() (ngoài transaction booking)
    Flow-->>UI: Attempt (AWAITING_CONFIRMATION)

    U->>UI: Bấm "Xác nhận thanh toán"
    UI->>Flow: POST /api/payments/{attemptId}/confirm
    Flow->>Prov: confirm(attemptId) -> Ký sự kiện HMAC-SHA256
    Prov-->>Flow: { event, signature }
    Flow->>DB: applyPaymentEvent(): Verify HMAC -> Tx lock booking -> PAID + booking CONFIRMED
    Flow-->>UI: Hiển thị Biên nhận (TP-...)

    opt Người dùng hủy đơn sau khi đã PAID (trước hạn hủy)
        U->>UI: Bấm "Hủy đơn" -> Xác nhận
        UI->>Flow: PATCH /api/bookings/{id}/cancel -> cancelAndRefund()
        Flow->>DB: Tx: Lock booking -> Hoàn tồn kho + CANCELLED + enqueueRefund(payment_refunds PENDING) -> COMMIT
        Flow->>Prov: syncBooking() -> refund() (ngoài Tx hủy)
        Prov-->>Flow: SignedEvent (SUCCEEDED hoặc FAILED)
        Flow->>DB: applyPaymentEvent() -> Cập nhật payment REFUNDED (hoặc giữ FAILED để retry)
        Flow-->>UI: Hiển thị trạng thái CANCELLED & trạng thái hoàn tiền
    end
```

#### D. Sequence Diagram: Lập lịch trình AI (Chat & Wizard) & Lưu nguyên tử

```mermaid
sequenceDiagram
    autonumber
    actor U as Người dùng
    participant UI as TripPlannerWizard / AI Chat
    participant API as /api/trips/chat | /suggestions | /trips
    participant AI as planner-chat / planner.service
    participant Gemini as Google Gemini 2.5 Flash
    participant DB as MySQL

    U->>UI: Nhập prompt tự nhiên (hoặc chọn 4 bước Wizard)
    UI->>API: POST /api/trips/chat (hoặc /suggestions)
    API->>AI: Trích xuất ChatMemory (hoặc đọc form input)
    AI->>DB: SELECT tối đa 40 HOTEL + 40 RESTAURANT + 40 ATTRACTION theo destination_id
    alt Có GEMINI_API_KEY
        AI->>Gemini: Gửi danh sách địa điểm rút gọn + yêu cầu JSON
        Gemini-->>AI: Trả JSON lịch trình
        AI->>AI: Lọc chặt placeId có thật, bỏ trùng, kiểm tra HH:mm
    else Không có GEMINI_API_KEY hoặc lỗi/timeout
        AI->>AI: Chạy TripMate AI Engine (chấm điểm tiếng Việt + Nearest-Neighbor Haversine)
    end
    AI-->>UI: Trả ChatItinerary / Suggestion + dự toán chi phí

    U->>UI: Chỉnh sửa (nếu cần) & Bấm "Lưu lịch trình"
    UI->>API: POST /api/trips (requestId UUID + itinerary)
    API->>DB: Tx: Lock user -> Kiểm tra [TripMate-request:uuid] -> INSERT trips, OWNER, trip_days, trip_items
    DB-->>UI: 201 Created -> Mở Account Hub mục Chuyến đi
```

---

### 4.5. Activity Diagram: Quy trình Đặt dịch vụ và Hủy dịch vụ

```mermaid
flowchart TD
    Start(["Bắt đầu đặt dịch vụ"]) --> CheckAvail["Chọn ngày/giờ/số lượng & gọi API Availability"]
    CheckAvail --> IsAvail{"Còn chỗ & đủ cấu hình giá/lịch?"}
    IsAvail -- Không --> ShowUnavail["Hiển thị Chưa mở bán / Hết chỗ"] --> End1(["Kết thúc"])
    IsAvail -- Có --> SelectOpt["Chọn phòng / bàn / vé & nhập thông tin liên hệ"]
    SelectOpt --> CheckAuth{"Đã đăng nhập?"}
    CheckAuth -- Chưa --> OpenAuth["Mở modal đăng nhập (giữ nguyên state đã chọn)"] --> CheckAuth
    CheckAuth -- Rồi --> SubmitBook["Gửi POST /api/bookings kèm Idempotency-Key & quoteToken"]
    SubmitBook --> TxCheck{"Trong Transaction:<br/>Khớp Idempotency, Đủ tồn & Khớp giá?"}
    TxCheck -- "Trùng key" --> ReturnOld["Trả về đơn cũ (không trừ tồn lần 2)"] --> Created
    TxCheck -- "Đổi giá / Hết tồn" --> Rollback["Rollback & báo lỗi 409"] --> CheckAvail
    TxCheck -- "Hợp lệ" --> HoldStock["Giữ tồn kho nguyên tử & Tạo đơn PENDING"] --> Created["Hiển thị Chi tiết đơn trong Account Hub"]

    Created --> Decision{"Hành động tiếp theo?"}
    Decision -- "Thanh toán trực tuyến (nếu tổng > 0)" --> PayOnline["Tạo Checkout & Xác nhận HMAC -> PAID / CONFIRMED"]
    Decision -- "Yêu cầu hủy đơn" --> CheckDeadline{"Trước hạn hủy?<br/>(00:00 VN hoặc trước giờ bàn)"}
    CheckDeadline -- Không --> DenyCancel["Từ chối hủy (409 Conflict)"] --> End2(["Kết thúc"])
    CheckDeadline -- Có --> ReleaseStock["Tx hủy: Hoàn tồn phòng/vé hoặc hủy reservation -> CANCELLED"]
    ReleaseStock --> PaidBefore{"Đơn đã PAID trực tuyến?"}
    PaidBefore -- Không --> MarkFailPending["Nếu payment PENDING -> FAILED"] --> End2
    PaidBefore -- Có --> EnqueueRefund["Ghi payment_refunds PENDING (Outbox) -> Gọi provider hoàn 100%"]
    EnqueueRefund --> RefundOk{"Hoàn tiền thành công?"}
    RefundOk -- Có --> Refunded["Cập nhật payment REFUNDED"] --> End2
    RefundOk -- Thất bại --> KeepRefundFail["Giữ booking CANCELLED, cho phép bấm Thử lại hoàn tiền"] --> End2
```

---

## 5. TRẠNG THÁI TRIỂN KHAI & CHUẨN BỊ DEMO BẢO VỆ

### 5.1. Trạng thái triển khai hiện tại
- **Môi trường vận hành:** Dự án hiện **chỉ chạy trên môi trường Local** (Windows), **chưa triển khai (Deploy) lên môi trường Cloud/Hosting công khai**.
  - Dẫn chứng cấu hình: `APP_ORIGIN=http://localhost:3001` trong `.env.local`; không có file cấu hình triển khai cloud (`Dockerfile`, `vercel.json`, `netlify.toml`, `.github/workflows`, `ecosystem.config.*`).
  - Mã nguồn đã kết nối Git remote tại `https://github.com/WojinnLee/tripmate-web.git` (nhánh `main`).

### 5.2. Các môi trường đã kiểm chứng
- **Hệ điều hành & Runtime:** Windows PowerShell, **Node.js `v22.22.2`**, **npm `10.9.7`**.
- **Cơ sở dữ liệu:** **MySQL `8.4.13`** kết nối qua `@prisma/adapter-mariadb` (`7.10.1`).
- **Framework:** **Next.js `16.4.6`** (các báo cáo QA 02–05/11 ghi nhận `16.4.4`, sau đó đã nâng lên `^16.4.6` trong [package.json](../package.json)), **React `19.3.0`**.
- **Trình duyệt kiểm thử thực tế:** Chrome/Chromium headless qua CDP ở 3 kích thước chuẩn: Desktop **`1440×900`**, Tablet **`768×1024`**, Mobile **`390×844`**.

### 5.3. Đối chiếu các Dịch vụ bên ngoài & Mức độ tích hợp

| Dịch vụ / Thành phần | Trạng thái cấu hình hiện tại | Hoạt động thực tế | Ghi chú kỹ thuật |
| --- | --- | --- | --- |
| **MySQL 8.4.13 Local** | **Đã cấu hình & đang chạy** | Hoạt động đầy đủ | 43 bảng vật lý, dữ liệu catalog 250 địa điểm sẵn sàng |
| **Google OAuth 2.0** | **Đã cấu hình** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` có trong `.env.local`) | Code đầy đủ; *chưa có log test tự động* | Callback mặc định `${APP_ORIGIN}/api/auth/oauth/google/callback` |
| **Facebook OAuth 2.0** | **Đã cấu hình** (`FACEBOOK_CLIENT_ID`, `FACEBOOK_CLIENT_SECRET` có trong `.env.local`) | Code đầy đủ; *chưa có log test tự động* | Graph API v20.0 + `appsecret_proof` HMAC-SHA256 |
| **Google Maps (Embed & Deep Links)** | **Hoạt động trực tiếp** | Không cần API Key | Dùng `maps.google.com/maps?output=embed` + link `maps/dir/?api=1` |
| **Google Gemini AI API** | **Chưa cấu hình `GEMINI_API_KEY`** | Đang chạy **TripMate AI Engine** fallback | Code đã tích hợp `gemini-2.5-flash` ở [planner.service.ts](../src/services/planner.service.ts) & [planner-chat.service.ts](../src/services/planner-chat.service.ts) |
| **Cổng thanh toán (VNPay/MoMo/Ngân hàng)** | **Chưa kết nối cổng thật** (`PAYMENT_MODE=development`, `PAYMENT_PROVIDER=internal`) | Dùng **Internal Payment Provider** (HMAC-SHA256 bền vững trong MySQL) | Không thu thập thẻ/CVV/OTP; `PAYMENT_MODE=live` bị chặn tường minh |
| **Apple Sign In** | **Chưa cấu hình** (`APPLE_*` để trống) | UI hiện thông báo *"đang phát triển"* | Backend đã có sẵn hàm `verifyAppleIdToken` & `form_post` |
| **Dịch vụ Email / SMTP** | **Chưa tích hợp** | Không có | Chưa có gửi email xác nhận booking hay quên mật khẩu |

### 5.4. Hướng dẫn chạy ứng dụng & Chuẩn bị môi trường Demo bảo vệ đồ án

#### Bước 1: Kiểm tra đồng bộ cổng chạy với `APP_ORIGIN`
- Hiện tại file `.env.local` đang đặt `APP_ORIGIN=http://localhost:3001`.
- **Quan trọng:** Luôn khởi chạy server đúng cổng **`3001`** trùng với `APP_ORIGIN` (nếu chạy cổng `3000` mà `APP_ORIGIN` là `3001`, mọi thao tác POST/PATCH/DELETE sẽ bị chặn với lỗi `403 CSRF_REJECTED`).

#### Bước 2: Các lệnh chuẩn bị và chạy ứng dụng từ PowerShell
```powershell
Set-Location D:\Projects\TripMate\tripmate-web

# 1. Tạo bản sao lưu DB chính trước buổi bảo vệ (khuyến nghị)
npm run db:backup

# 2. Kiểm tra Prisma schema & sinh Client (nếu mới checkout)
npx prisma validate
npx prisma generate

# 3. Chạy chế độ phát triển (hoặc build production để demo mượt nhất)
npm run dev -- --port 3001

# Hoặc chạy Production Build (nhanh và ổn định hơn khi chấm đồ án):
# npm run build
# npm run start -- --port 3001
```
*(Truy cập ứng dụng tại `http://localhost:3001` và trang quản trị tại `http://localhost:3001/admin`.)*

#### Bước 3: Checklist chuẩn bị dữ liệu & môi trường trước giờ bảo vệ
1. **Kiểm tra tài nguyên mở bán trên DB chính:** Hiện tại DB chính chỉ có **1 loại phòng** (30 ngày giá/tồn), **1 bàn nhà hàng** và **1 loại vé** (30 ngày tồn) đã cấu hình đặt chỗ. Trước khi demo:
   - Đăng nhập tài khoản **Admin** hiện có trong DB (hoặc tạo mới bằng `npm run admin:create`) -> mở `/admin` -> kiểm tra ngày mở bán của Khách sạn/Nhà hàng/Điểm tham quan mẫu khớp với **ngày thực tế hôm bảo vệ** (hoặc cấu hình thêm 1–2 khách sạn/nhà hàng ở các điểm đến hay trình diễn như Hà Nội, Đà Nẵng, Hạ Long).
2. **Chuẩn bị Gemini API Key (tùy chọn nhưng nên có khi demo AI):**
   - Nếu muốn trình diễn sinh lịch trình trực tiếp bằng **Google Gemini 2.5 Flash**, thêm `GEMINI_API_KEY=<key>` vào `.env.local` và khởi động lại server. Nếu không có mạng/key, hệ thống vẫn demo ổn định nhờ **TripMate AI Engine**.
3. **Kiểm tra Redirect URI của Google/Facebook OAuth:**
   - Đảm bảo trên Google Cloud Console & Meta Developers đã khai báo đúng `http://localhost:3001/api/auth/oauth/google/callback` và `http://localhost:3001/api/auth/oauth/facebook/callback` khớp với `APP_ORIGIN`.
4. **Kịch bản trình diễn (Demo Flow) gợi ý trong 5–7 phút bảo vệ:**
   - **Bước 1 (Guest):** Tìm kiếm Khách sạn/Nhà hàng/Điểm tham quan trên `/`, chỉ ra cơ chế kiểm tra còn chỗ thực thời gian thực (`Availability`) và bản đồ vị trí + địa điểm lân cận (`ServiceLocationCard`).
   - **Bước 2 (AI Planner):** Dùng khung Chat AI gõ prompt tiếng Việt tự nhiên (hoặc Wizard 4 bước) -> cho xem lịch trình Sáng/Chiều/Tối với 100% địa điểm thật -> đăng nhập và bấm **Lưu lịch trình** -> mở trong Account Hub (`Chuyến đi của tôi`) để xem quản lý ngày/hoạt động/ngân sách/thành viên.
   - **Bước 3 (Booking & Payment):** Chọn 1 khách sạn có đủ giá/tồn -> thấy giá giảm **5% thành viên** -> xác nhận đặt -> mở `Đơn đặt dịch vụ của tôi` -> bấm **Thanh toán trực tuyến** -> **Xác nhận thanh toán** -> hiển thị **Biên nhận** (`TP-...`) và trạng thái `CONFIRMED / PAID`.
   - **Bước 4 (Hủy đơn & Hoàn tiền):** Bấm **Hủy đơn** -> xem trước số tiền hoàn 100% -> xác nhận hủy -> cho thấy tồn phòng tự động hoàn lại và trạng thái hoàn tiền `REFUNDED`.
   - **Bước 5 (Review & Wishlist):** Thả tim yêu thích và viết đánh giá có liên kết đơn đặt (`Đã đặt qua TripMate`).
   - **Bước 6 (Admin `/admin`):** Mở Dashboard tổng quan, sửa giá/tồn phòng, kiểm duyệt ẩn/hiện một đánh giá và quản lý đơn đặt.
