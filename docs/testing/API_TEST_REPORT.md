# BÁO CÁO KIỂM THỬ API & CHẤT LƯỢNG DỮ LIỆU (API TEST REPORT)

**Môi trường API:** Next.js 16.4.6 (`next start` production build) kết nối MySQL 8.4.13 (`tripmate_test_1795547738399`)  
**Cơ sở dữ liệu đối chiếu chất lượng dữ liệu:** `tripmate` (đọc chỉ-đọc, 0 chỉnh sửa)

---

## 1. Tổng hợp các đợt kiểm thử API đã chạy

| Bộ kiểm thử | Lệnh / Script | Kết quả thực tế | Ghi chú kỹ thuật |
|---|---|---|---|
| API Disconnect Resilience | `npm run test:disconnect` | **10 PASS, 0 FAIL** | Kiểm tra xử lý lỗi an toàn khi mất kết nối MySQL trên 10 endpoint public/auth |
| Places Catalog API | `npm run test:api` | **20 PASS, 1 FAIL** | Pass các test phân trang, lọc, validation; fail ở #21 do so sánh chuỗi `16.463` vs `16.4630000` (`BUG-005`) |
| Business Logic Integration | `npm run test:business` | **45 PASS, 1 FAIL** | Pass toàn bộ Auth, CSRF, Hotel & Restaurant booking/race/cancel; fail ở #46 do giá vé DB `40000` vs `100000` (`BUG-005`) |
| AI Planner API + Gemini | `npm run test:ai` | **35 PASS, 0 FAIL** | Pass gọi Gemini thật (`gemini-3.1-flash-lite`), local protocol mock (401/429/503/timeout/bad JSON), fallback & lưu DB |
| Homepage API & Trip Flows | `npm run test:homepage` | **PASS (exit 0)** | Pass register/login/CSRF/suggestions/idempotency/atomic save/reorder |
| Deep QA API & Security | `qa-api-security.mjs` | **19 PASS, 0 FAIL** *(sau khi sửa `BUG-001`)* | Trước sửa: 18 PASS, 1 FAIL (`QA-A04`). Bao phủ OAuth, Booking (Hotel/Restaurant/Attraction), Payment, Trips, Reviews, Favorites, Admin RBAC & CRUD, Security |

---

## 2. Kết quả kiểm thử từng nhóm API

### 2.1 Auth & OAuth (`/api/auth/*`, `/api/users/me`)
- `POST /api/auth/email`: Phân biệt email tồn tại (`exists: true/false`).
- `POST /api/auth/register`: Trả `201`, chuẩn hóa email (trim + lowercase), từ chối trùng (`409`), từ chối gán `role: "ADMIN"` (`400`), kiểm tra độ dài mật khẩu (8–12 ký tự).
- `POST /api/auth/login` & `/api/auth/logout` & `/api/auth/me`: Hash Argon2id + timing defense cho user không tồn tại; session token SHA-256 trong `user_sessions`; cookie `HttpOnly`, `SameSite=Lax`, `Cache-Control: no-store`.
- `PATCH /api/users/me`: Cập nhật `fullName`, `phone`, `avatarUrl` (chặn `javascript:` trả `400`), chặn mass assignment (`role` -> `400`).
- `GET /api/auth/oauth/providers`: Trả `google: true`, `facebook: true`, `apple: false`.
- `GET /api/auth/oauth/google` & `facebook`: Redirect `302` với state/nonce cookie `HttpOnly`, sanitize `returnTo=//evil.example` về `/`.
- `GET /api/auth/oauth/apple`: Trả HTML thông báo đang phát triển (`400`) khi chưa cấu hình env Apple.
- `GET /api/auth/oauth/[provider]/callback`: Từ chối state thiếu/sai; đã vá lỗi `BUG-001` Reflected XSS tại `error_description`.
- **Chưa triển khai:** Đổi mật khẩu, quên mật khẩu.

### 2.2 Places & Search (`/api/places`, `/api/hotels`, `/api/restaurants`, `/api/attractions`, `/api/destinations`)
- Phân trang (`page`, `limit`), lọc theo `kind`, `stars` (1..5), `categoryId`, `destinationId`, `search`, `city`, `region` hoạt động chính xác, không phân biệt hoa/thường trên cột `utf8mb4_bin`.
- Từ chối nghiêm ngặt tham số sai (`400 INVALID_INPUT`), lặp query key (`400`), ID không tồn tại hoặc sai loại dịch vụ (`404 NOT_FOUND`).
- **Chưa triển khai:** Tham số sắp xếp (`?sort=price` bị từ chối `400`).

### 2.3 Booking & Availability (`/api/hotels/*/availability`, `/api/restaurants/*/availability`, `/api/attractions/*/availability`, `/api/bookings*`)
- **Khách sạn:** Tính giá từng đêm từ `room_rates` cộng chính xác đến 2 chữ số thập phân (`1200000.25 + 1500000.75 = 2700001`), áp dụng giảm giá thành viên 5% (`2565000.95`), kiểm tra sức chứa (`max_adults`, `max_children`), kiểm tra thay đổi giá (`expectedTotal` lệch -> `409`).
- **Nhà hàng:** Kiểm tra khung giờ trong `restaurant_schedules`, chặn đặt trùng giờ (`409`), cho phép đặt khung giờ liền kề (`201`), tổng tiền 0đ (`noPrepayment`).
- **Điểm tham quan:** Kiểm tra tồn kho `ticket_inventory` theo ngày, chặn vượt tồn kho (`409`).
- **Chống race condition & toàn vẹn giao dịch:** Gửi đồng thời 2 request cho cùng 1 phòng/bàn/vé cuối cùng luôn trả đúng `[201, 409]`; booking nhiều item lỗi ở item sau rollback sạch item trước; trùng `Idempotency-Key` trả lại đơn cũ (cùng payload) hoặc từ chối `409` (khác payload); hủy đơn giải phóng tồn kho đúng 1 lần.

### 2.4 Payment Flow (`/api/bookings/[id]/checkout`, `/api/payments/[id]/*`, `/api/bookings/[id]/refunds/retry`)
- `GET /api/bookings/[id]/checkout`: Tính đúng `outstandingAmount`, `paidAmount`, `canPay`, `noPrepayment`.
- `POST /api/bookings/[id]/checkout`: Tạo phiên thanh toán `payment_attempts` + `payment_provider_sessions` có chữ ký HMAC-SHA256; idempotent với `Idempotency-Key`; chặn đơn 0đ hoặc đơn đã `PAID` (`409`).
- `POST /api/payments/[id]/confirm`, `/cancel`, `/reconcile`: Xác nhận chuyển `PAID` + `CONFIRMED` + mã `TP-...`; hủy chuyển `CANCELLED`; thất bại chuyển `FAILED`; hết hạn chuyển `EXPIRED`.
- Hủy đơn đã `PAID` sinh bản ghi `payment_refunds` bền vững; gọi `/refunds/retry` khi thành công chuyển `payment.status = REFUNDED`.

### 2.5 AI Planner & Trips (`/api/trips*`)
- `GET /api/trips/suggestions` & `POST /api/trips/chat`: Đã kiểm chứng cả **Gemini API thật** (`gemini-3.1-flash-lite`), **local protocol mock** (401, 429, 503, timeout, empty, invalid JSON, hallucinated placeId) và **TripMate AI Engine fallback**.
- `POST/GET/PATCH/DELETE /api/trips*`: Tạo chuyến đi, thêm/sửa/xóa/sắp xếp hoạt động ngày, tính ngân sách `/budget`, liên kết booking `/bookings`, phân quyền thành viên (`OWNER` > `EDITOR` > `VIEWER`), xóa chuyến đi.

### 2.6 Engagement & Admin (`/api/favorites`, `/api/places/[id]/reviews`, `/api/admin/*`)
- Toggle yêu thích, gửi/xem đánh giá địa điểm, kiểm duyệt ẩn/hiện review từ Admin.
- Toàn bộ 13 nhóm API `/api/admin/*` kiểm tra thành công CRUD địa điểm, bật/tắt user (user bị khóa login trả `401`), dashboard thống kê, quản lý đơn hàng/thanh toán và kiểm duyệt review.

---

## 3. Kiểm toán chất lượng dữ liệu trên Database chính (`tripmate`)

Kết quả đọc chỉ-đọc trực tiếp trên `tripmate`:

| Chỉ số kiểm toán | Giá trị thực tế | Đánh giá |
|---|---|---|
| Tổng số địa điểm (`places`) | **250** (50 Hotel, 100 Restaurant, 100 Attraction) | Đủ 34 tỉnh/điểm đến (`destinations = 34`) |
| Địa điểm thiếu địa chỉ / mô tả / giờ mở cửa / tọa độ / ảnh | **0 / 250** (0%) | Không bị null/rỗng các trường hiển thị cốt lõi |
| Tọa độ nằm ngoài lãnh thổ Việt Nam (lat 8–24, lng 102–110) | **0 / 250** (0%) | Toàn bộ tọa độ hợp lệ trên bản đồ |
| Địa điểm dùng dữ liệu sinh/fallback/demo | Địa chỉ fallback: **89/250**; Mô tả sinh: **153/250**; Giờ mở cửa demo: **235/250** | Cần lưu ý trong báo cáo đồ án đây là dữ liệu đã được làm sạch/bổ sung phục vụ học tập |
| Giá phòng (`room_types`) & Giá vé (`attraction_details`) | `room_types`: **287/287** (`price_is_demo=1`); `attraction_details`: **100/100** (`price_is_demo=1`) | 100% có giá tham khảo, không có null |
| Khách sạn thiếu `star_rating` (`hotel_details`) | **14 / 50** (28%) | Một số khách sạn không có thông tin số sao từ nguồn crawl |
| Dữ liệu tồn kho đặt chỗ thực tế trên DB chính | `room_inventory = 30`, `room_rates = 30`, `restaurant_tables = 1`, `restaurant_schedules = 700`, `ticket_types = 100`, `ticket_inventory = 30` | Chỉ một phần nhỏ dịch vụ được mở tồn kho đặt chỗ trực tiếp (phòng/bàn/tồn vé mẫu); các dịch vụ còn lại cần Admin cấu hình thêm tồn kho nếu muốn mở bán đồng loạt |
| Hình ảnh (`place_images`) | **1.092** REMOTE + **108** LOCAL (tổng 1.200 ảnh) | Không có địa điểm nào thiếu ảnh |
| Nhật ký `data_quality_issues` (lịch sử làm sạch) | `WARNING`: `MISSING_COORDINATES` (150), `AMBIGUOUS_OPENING_HOURS` (85), `UNCONFIRMED_RATING_SCALE` (50), `UNASSIGNED_DESTINATION` (45), `AMBIGUOUS_CONTACT` (40), `MISSING_IMAGE` (13), `RATING_ABOVE_FIVE` (9), `SOURCE_KIND_REVIEW` (2) | Ghi nhận vết dữ liệu gốc trước khi pipeline làm sạch/bổ sung hoàn tất |
