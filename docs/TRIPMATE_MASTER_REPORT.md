# Tài liệu Kỹ thuật Tổng hợp Phục vụ Báo cáo Đồ án Tốt nghiệp — TripMate

> **Phạm vi & Nguyên tắc:** Đây là tài liệu hợp nhất đầy đủ, cập nhật mới nhất theo mã nguồn thực tế (`tripmate-web` v0.1.0), tệp cấu hình, nhật ký kiểm thử và dữ liệu MySQL `8.4.13` tại thời điểm **26/11/2026**. Mọi số liệu được đối chiếu trực tiếp từ mã nguồn và truy vấn `SELECT` chỉ đọc; tuyệt đối không suy đoán và không để lộ thông tin bảo mật.

---

# PHẦN 1: TỔNG QUAN NGHIỆP VỤ & CÁC PHÂN HỆ CHỨC NĂNG ĐÃ HOÀN THIỆN

## 1.1. Tác nhân hệ thống (Actors) & Cơ chế Xác thực – Phân quyền

### A. Danh sách Tác nhân (Actors)
Hệ thống phân cấp quyền theo `UserRole` (`USER`, `ADMIN`), trạng thái `UserStatus` (`ACTIVE`, `DISABLED`), và vai trò cục bộ trên từng chuyến đi `TripRole` (`OWNER`, `EDITOR`, `VIEWER`):

1. **Khách vãng lai (Guest / Unauthenticated User):**
   - Tìm kiếm, lọc, sắp xếp (`sort`) và xem chi tiết dịch vụ du lịch (Khách sạn, Nhà hàng, Điểm tham quan), xem bộ sưu tập ảnh, vị trí bản đồ và đánh giá công khai.
   - Kiểm tra tình trạng còn chỗ (`Availability`) và báo giá công khai theo ngày/giờ/số khách.
   - Sử dụng **Trợ lý AI Lịch trình** (Chat AI & Wizard 4 bước) để nhận gợi ý lịch trình mẫu (cần đăng nhập để lưu vào CSDL).
   - Đăng ký tài khoản mới, đăng nhập (Email/Password hoặc OAuth Google/Facebook), và sử dụng quy trình **Quên mật khẩu / Đặt lại mật khẩu** qua email SMTP (`/forgot-password`, `/reset-password`).
2. **Thành viên đã đăng nhập (`USER`):**
   - Toàn quyền của Guest và tự động hưởng **ưu đãi thành viên giảm 5%** (`MEMBER_DISCOUNT_PERCENT = 5` trong [member-discount.ts](../src/lib/member-discount.ts)) khi tính báo giá phòng khách sạn và vé tham quan.
   - Quản lý hồ sơ cá nhân mở rộng (tên hiển thị, ngày sinh, quốc tịch, giới tính, địa chỉ, thông tin hộ chiếu) và bảo mật tài khoản (**Đổi mật khẩu**).
   - Đặt dịch vụ (Booking), xem chi tiết đơn, thanh toán trực tuyến qua adapter nội bộ, xem biên nhận, hủy đơn hợp lệ và thử lại hoàn tiền.
   - Quản lý Danh sách yêu thích (`user_favorites`) và viết/sửa/xóa Đánh giá (`place_reviews`) có đối chiếu `verified_booking`.
   - Sử dụng **Trip Planner** theo 3 vai trò cục bộ trong `trip_members`:
     - `OWNER`: Toàn quyền CRUD chuyến đi, xóa chuyến đi, mời/đổi vai trò/xóa thành viên (`EDITOR`/`VIEWER`), quản lý ngày/hoạt động/ngân sách/liên kết booking.
     - `EDITOR`: Sửa thông tin chuyến đi, thêm/sửa/xóa ngày và hoạt động, sắp xếp thứ tự hoạt động, liên kết/gỡ booking của chính mình.
     - `VIEWER`: Chỉ đọc chi tiết lịch trình, bản đồ lộ trình, thành viên, ngân sách và tóm tắt booking liên kết (không lộ thông tin liên hệ chủ đơn).
3. **Quản trị viên (`ADMIN`):**
   - Chỉ được tạo qua CLI script an toàn [create-admin.ts](../scripts/create-admin.ts) (`npm run admin:create`); `/api/auth/register` luôn gán cứng `role = USER` và từ chối mọi trường `role`/`status`.
   - Truy cập `/admin` (bảo vệ bởi Server Component `AdminGate` tại [admin/page.tsx](../src/app/admin/page.tsx) và API `endpoint("admin", ...)`).
   - Quản trị toàn hệ thống: Dashboard thống kê, CRUD Địa điểm (`places`), cấu hình tài nguyên 3 loại dịch vụ (Loại phòng, Giá phòng, Tồn phòng, Bàn, Lịch nhà hàng, Loại vé, Tồn vé), xử lý trạng thái Booking & Payment thủ công, kiểm duyệt Review (ẩn/hiện/xóa), khóa/mở tài khoản `USER` (`ACTIVE`/`DISABLED`).
   - **Cô lập quyền riêng tư:** `ADMIN` không tự có quyền đọc Trip cá nhân của người dùng nếu không là thành viên của Trip đó; không được tự vô hiệu hóa chính mình hoặc thao tác lên tài khoản `ADMIN` khác qua API quản lý user.

### B. Cơ chế Authentication & Authorization thực tế
Triển khai tại [session.ts](../src/lib/auth/session.ts), [oauth.ts](../src/lib/auth/oauth.ts), [password-policy.ts](../src/lib/password-policy.ts), [mail.ts](../src/lib/mail.ts), [auth.service.ts](../src/services/auth.service.ts) và [endpoint.ts](../src/lib/api/endpoint.ts):

- **Băm mật khẩu & Chính sách mật khẩu:**
  - Dùng `@node-rs/argon2` (`2.2.2`) với `{ memoryCost: 19456, timeCost: 2, parallelism: 1 }`. Khi đăng nhập với email không tồn tại hoặc tài khoản OAuth-only (`has_password = false`), server vẫn chạy `verify(dummyHash, password)` để chống dò tài khoản qua thời gian phản hồi (Timing Attack).
  - Chính sách mật khẩu mới ([password-policy.ts](../src/lib/password-policy.ts)) áp dụng cho Đổi mật khẩu & Đặt lại mật khẩu: `8–64` ký tự, bắt buộc ít nhất 1 chữ hoa (`A–Z`), 1 chữ thường (`a–z`), 1 chữ số (`0–9`), không chứa khoảng trắng. (`registerSchema` vẫn giữ `8–12` ký tự để tương thích ngược bộ test đăng ký).
- **Quản lý Session (Stateful DB Session + Encrypted Cookie):**
  - Thư viện `iron-session` (`9.0.1`) mã hóa cookie bằng `SESSION_SECRET` (`>= 32` ký tự).
  - `createSession(userId)` sinh token ngẫu nhiên 32 byte (`randomBytes(32).toString("hex")`), lưu **SHA-256 hash** (`token_hash`) vào bảng MySQL `user_sessions` (TTL 7 ngày = `604800` giây), mã hóa `{ token }` đặt vào cookie `tripmate_session` (`__Host-tripmate_session` khi `NODE_ENV=production`) với cờ `httpOnly: true`, `sameSite: "lax"`, `path: "/"`, `secure: NODE_ENV === "production"`.
  - Khi xác thực (`currentUser()`): giải mã cookie -> băm SHA-256 -> tra cứu `user_sessions` -> kiểm tra `expires_at > now` và `user.status === "ACTIVE"`. Khi Admin khóa tài khoản, Đổi mật khẩu hoặc Đặt lại mật khẩu, toàn bộ session cũ trong DB bị thu hồi ngay.
- **OAuth 2.0 tự triển khai ([oauth.ts](../src/lib/auth/oauth.ts)):**
  - Hỗ trợ **Google**, **Facebook** (Graph API v20.0 + `appsecret_proof` HMAC-SHA256) và **Apple Sign In** (JWT client secret ký `ES256`, xác minh `id_token` bằng JWKS `RSA-SHA256`, `response_mode=form_post`).
  - Chống CSRF OAuth bằng `state` + `nonce` mã hóa qua `iron-session` (TTL 10 phút), hỗ trợ cả **Popup** (`postMessage`) và **Full-page Redirect**. Liên kết tài khoản qua `user_oauth_accounts`. Đã vá lỗi Reflected XSS (`BUG-001`) bằng `safeJsonForScript()`, `escapeHtml()` và giới hạn độ dài `errorDescription`.
- **Chống CSRF, Giới hạn Payload & Rate Limiting:**
  - Mọi request ghi (`POST`, `PUT`, `PATCH`, `DELETE`) qua `endpoint()` đều gọi `requireSameOrigin`: bắt buộc `Origin === APP_ORIGIN`, header `X-TripMate-CSRF: 1` và từ chối `Sec-Fetch-Site === "cross-site"`. Giới hạn JSON body tối đa `64 KiB`, phản hồi gắn `Cache-Control: private, no-store`.
  - Rate Limiting bền vững trong bảng MySQL `auth_rate_limits`: `email-discovery` (300 global / 20 email), `register` (100 global / 5 email), `login` (300 global / 10 email), `oauth-login` (300 global / 25 email), `change-password` (200 global / 60 IP / 5 user), `forgot-password` (200 global / 15 IP / 3 email), `reset-password/verify` (40 IP), `reset-password` (20 IP), AI Planner (theo phút).

---

## 1.2. Chi tiết từng Phân hệ Chức năng đã hoàn thiện

### 1. Quản lý tài khoản, Hồ sơ cá nhân & Bảo mật
- **Đăng nhập / Đăng ký Email-first ([auth-entry.tsx](../src/components/auth-entry.tsx)):** Nhập email -> `POST /api/auth/email` -> nếu có tài khoản hiện form mật khẩu (kèm link *Quên mật khẩu?*) -> nếu chưa có hiện lời mời *Đăng ký tại đây* -> chuyển sang form tạo mật khẩu. Hỗ trợ nút Google/Facebook/Apple.
- **Đổi mật khẩu (`AccountSecurity` — [account-security.tsx](../src/components/account-security.tsx)):** Tích hợp trong mục *Cài đặt & Bảo mật* của Account Hub, có thanh đo độ mạnh mật khẩu theo thời gian thực (`Yếu`/`Trung bình`/`Khá`/`Mạnh`), 5 tiêu chí kiểm tra trực tiếp, xoay vòng session hiện tại và thu hồi tất cả session thiết bị khác qua `POST /api/auth/change-password`. Tài khoản OAuth-only (`has_password = false`) hiển thị hướng dẫn dùng Google/Facebook thay vì form mật khẩu cũ.
- **Quên mật khẩu & Đặt lại mật khẩu ([forgot-password/page.tsx](../src/app/forgot-password/page.tsx), [reset-password/page.tsx](../src/app/reset-password/page.tsx), [mail.ts](../src/lib/mail.ts)):** Gửi email HTML thực tế qua `nodemailer` (SMTP cấu hình trong `.env.local`), sinh token 256-bit, chỉ lưu SHA-256 `token_hash` vào `password_reset_tokens` (TTL cấu hình `15–30` phút), dùng 1 lần nguyên tử, tự xóa `?token=` khỏi URL trình duyệt bằng `window.history.replaceState`, phản hồi đồng nhất chống user enumeration.
- **Hồ sơ cá nhân (`PersonalInfoView` trong [account-menu.tsx](../src/components/account-menu.tsx)):** Xem và chỉnh sửa inline qua `GET/PATCH /api/users/me`: Họ tên, Tên hiển thị, SĐT, Avatar (HTTPS), Ngày sinh, Quốc tịch, Giới tính, Địa chỉ, Số/Quốc gia/Ngày hết hạn Hộ chiếu.

### 2. Tìm kiếm, Lọc, Sắp xếp & Xem chi tiết Dịch vụ du lịch
- **3 loại hình dịch vụ thực tế trong CSDL (`ServiceType` / `places.kind`):**
  1. **Khách sạn (`HOTEL`):** `hotel_details` (hạng sao, check-in/out, số phòng/tầng), `room_types` (diện tích, `max_adults`/`max_children`, giường, view, `room_images`), `room_rates`, `room_inventory`.
  2. **Nhà hàng (`RESTAURANT`):** `restaurant_details` (ẩm thực `cuisine_text`, chi phí trung bình/người), `restaurant_tables` (mã bàn, sức chứa, trạng thái), `restaurant_schedules` (lịch theo thứ `0–6`).
  3. **Điểm tham quan (`ATTRACTION`):** `attraction_details` (`attraction_categories`, giá vé tham khảo, `wikidata_id`), `ticket_types`, `ticket_inventory`.
  *(Hệ thống hiện không có phân hệ Tour trọn gói hoặc Phương tiện vận chuyển riêng biệt.)*
- **Tìm kiếm, Lọc & Sắp xếp ([catalog.tsx](../src/components/catalog.tsx), [place.service.ts](../src/services/place.service.ts), [rating.ts](../src/lib/rating.ts)):**
  - Bộ lọc đặc thù 3 tab (điểm đến tải động từ `/api/destinations?service=...` hỗ trợ gõ không dấu, khoảng ngày tối đa 31 đêm, số phòng/người lớn/trẻ em, hạng sao 1–5, giờ đặt bàn, số vé, danh mục).
  - Tìm kiếm không phân biệt hoa/thường trên cột `utf8mb4_bin` bằng `LOCATE(LOWER(...), LOWER(...))`.
  - **Sắp xếp 6 tiêu chí (`sort`) thực thi hoàn toàn tại MySQL:**
    - `recommended` (*Đề xuất*): Bayesian rating score -> số đánh giá -> hạng sao -> có ảnh -> `id ASC`.
    - `price_asc` / `price_desc` (*Giá thấp->cao / cao->thấp*): Dựa trên giá đại diện `representative_price` (khách sạn lấy giá phòng từ hôm nay VN/bất kỳ/reference; nhà hàng lấy chi phí TB/người; tham quan lấy vé `ACTIVE` thấp nhất); giá `NULL` luôn xếp cuối.
    - `rating_desc` (*Đánh giá cao nhất*): Tính từ `place_reviews` `VISIBLE` (fallback `source_rating` đã chuẩn hóa `[0, 5]` qua `clampRatingToFive`) kết hợp công thức **Bayesian smoothing** `((rating * n) + (3.5 * 3)) / (n + 3)`.
    - `name_asc` (*Tên A–Z*): Collation tiếng Việt chuẩn `utf8mb4_vi_0900_ai_ci`.
    - `newest` (*Mới nhất*): `crawled_at DESC, id DESC`.
  - Kiểm tra còn chỗ trực tiếp trên danh sách kết quả qua `useAvailability` ([availability.tsx](../src/components/availability.tsx)) với hàng đợi tối đa **2 request đồng thời**.
- **Chi tiết dịch vụ `/services/[service]/[id]` ([service-booking.tsx](../src/components/service-booking.tsx), [service-gallery.tsx](../src/components/service-gallery.tsx)):** Bento Gallery + Lightbox, neo cuộn phần mục, MiniMap, bảng chọn phòng/bàn/vé theo ngày giờ, tiện ích, liên hệ, bản đồ lớn + địa điểm lân cận, đánh giá cộng đồng.

### 3. Quy trình Đặt dịch vụ (Booking) & Trạng thái đơn
- **Luồng đặt:** Kiểm tra `availability` -> nhận giá (đã giảm 5% thành viên nếu đăng nhập) & `quoteToken` SHA-256 -> chọn phòng/bàn/vé -> nhập liên hệ -> gửi `POST /api/bookings` kèm `Idempotency-Key`, `expectedQuote`, `expectedTotal`.
- **Trạng thái `BookingStatus`:**
  - `PENDING` (*Chờ xử lý*): Khởi tạo khi đặt đơn, tồn kho đã được giữ.
  - `CONFIRMED` (*Đã xác nhận*): Admin xác nhận hoặc thanh toán online `SUCCEEDED`.
  - `CANCELLED` (*Đã hủy*): Chủ đơn hoặc Admin hủy **trước hạn hủy** (00:00 giờ VN ngày nhận phòng/vé, hoặc trước `start_minute` giờ bàn; nhiều dịch vụ lấy mốc sớm nhất). Tự hoàn trả tồn phòng/vé hoặc hủy `restaurant_reservations`.
  - `COMPLETED` (*Hoàn tất*): Chỉ Admin chuyển từ `CONFIRMED` sau khi hết thời gian sử dụng mọi dịch vụ và (nếu `total_amount > 0`) đã có payment `PAID`.
- **Trạng thái giữ bàn (`ReservationStatus`):** `ACTIVE`, `CANCELLED`, `COMPLETED`.

### 4. Quy trình Thanh toán & Hoàn tiền
- **Kiến trúc Adapter ([provider.ts](../src/lib/payments/provider.ts), [internal-provider.ts](../src/lib/payments/internal-provider.ts)):** Dùng **Internal Payment Provider** ký sự kiện **HMAC-SHA256** (`PAYMENT_EVENT_SECRET`) lưu bền vững trong MySQL. **Chưa kết nối cổng thanh toán/ngân hàng tiền thật** (`PAYMENT_MODE=live` bị từ chối). Không thu thập số thẻ, CVV, OTP.
- **Phương thức (`PaymentMethod`):** `INTERNAL` (UI hiển thị `ONLINE` — "Thanh toán trực tuyến") và `PAY_AT_SERVICE` (Admin ghi nhận thủ công). Đặt bàn nhà hàng áp dụng `NO_PREPAYMENT` (`0 VND`), không tạo bản ghi payment.
- **3 lớp trạng thái độc lập:**
  - `payments.status` (`PaymentStatus`, 1-1 theo `booking_id`): `PENDING` -> `PAID` / `FAILED`; `FAILED` -> `PENDING`; `PAID` -> `REFUNDED`.
  - `payment_attempts.status`: `AWAITING_CONFIRMATION` (hết hạn mặc định `900s`) -> `PROCESSING` / `SUCCEEDED` / `FAILED` / `CANCELLED` / `EXPIRED`.
  - `payment_refunds.status` (1-1 theo `payment_id`): `PENDING` -> `PROCESSING` -> `SUCCEEDED` / `FAILED` (hỗ trợ retry an toàn tại `POST /api/bookings/:id/refunds/retry`).

### 5. Lập kế hoạch chuyến đi (Trip Planner & Google Gemini AI)
- **2 chế độ AI trên Trang chủ ([trip-planner-wizard.tsx](../src/components/trip-planner-wizard.tsx)):**
  1. **Trợ lý Hội thoại AI (`POST /api/trips/chat`, [planner-chat.service.ts](../src/services/planner-chat.service.ts)):** Trích xuất `ChatMemory` (điểm đến, số ngày 1–14, người đi cùng, ngân sách, sở thích, điều tránh), hỏi làm rõ tối đa 1 câu nếu thiếu, trả timeline Sáng/Chiều/Tối kèm dự toán.
  2. **Wizard 4 bước (`GET/POST /api/trips/suggestions`, [planner.service.ts](../src/services/planner.service.ts)):** Nhận 1–14 ngày, sở thích, nhịp đi, nhóm, ngân sách, mô tả tự nhiên -> ưu tiên các địa điểm nằm trong `user_favorites` của người dùng -> gọi Gemini AI hoặc Fallback Engine -> cho phép sửa tên/giờ/ghi chú/chi phí, đổi thứ tự trước khi lưu.
- **Tích hợp Gemini tập trung ([src/lib/ai/gemini.ts](../src/lib/ai/gemini.ts)):**
  - Kết nối thật **Google Gemini REST API `v1beta`** với model mặc định `gemini-3.1-flash-lite` (nâng cấp từ `gemini-2.5-flash` vì model cũ trả `404` với API key mới), truyền key an toàn qua header `x-goog-api-key`, kích hoạt `thinkingConfig: { thinkingLevel: "LOW" }` để giảm độ trễ xuống ~4,5–8s (dưới ngưỡng timeout 18s server / 20s client), chuỗi fallback model (`gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-3.6-flash`) khi gặp `404`/`503`.
  - Kiểm chứng đầu ra 4 lớp: giới hạn luồng đọc `256 KiB` -> `extractJsonText()` -> Zod schema -> hậu kiểm `placeId` có thật trong MySQL, chống trùng & chồng giờ, tính lại chi phí từ DB. Khi lỗi/timeout/hết quota/chưa có key -> chuyển mượt sang **TripMate AI Engine** (chấm điểm tiếng Việt + Nearest-Neighbor Haversine) kèm hiển thị minh bạch `fallbackReason`.
- **Quản lý Trip chuyên sâu (`TripsPopupView` trong [account-menu.tsx](../src/components/account-menu.tsx), [trip.service.ts](../src/services/trip.service.ts)):** CRUD chuyến đi (1–90 ngày), CRUD ngày (`trip_days`), CRUD & reorder hoạt động (`trip_items`, tối đa 500/ngày), tính ngân sách bằng `DECIMAL(14,2)` (`GET /api/trips/:id/budget` tách riêng `linkedBookingAmount`), mời/xóa thành viên (`OWNER`/`EDITOR`/`VIEWER`, tối đa 100), liên kết booking.

### 6. Tích hợp Bản đồ & Lộ trình GPS
Triển khai tại [trip-route-map.tsx](../src/components/trip-route-map.tsx) và [trip-display.ts](../src/lib/trip-display.ts) (không sử dụng Google Maps JS SDK / Places API / Routes API trả phí):
- **`TripRouteMap` (đã tích hợp trực tiếp trong màn hình chi tiết chuyến đi `TripsPopupView` tại `account-menu.tsx:L2751`):** Chiếu tọa độ GPS thực của các điểm dừng lên sơ đồ canvas 2D hiệu chỉnh theo $\cos(\text{centerLat})$, lọc theo từng ngày hoặc toàn chuyến, hiển thị KPI (số điểm có GPS, số chặng, tổng km & thời gian ước tính bằng công thức **Haversine × `1.28`** với 3 dải tốc độ `20/28/45 km/h`), nút mở Google Maps Embed & link chỉ đường toàn tuyến (`waypoints` tối đa 9 điểm trung gian).
- **`ServiceMiniMapCard` & `ServiceLocationCard`:** Nhúng Google Maps `<iframe>` (`maps.google.com/maps?q=...&output=embed`) trên trang chi tiết dịch vụ kèm danh sách 5 địa điểm lân cận cùng điểm đến từ API `/api/places` sắp xếp theo khoảng cách thực tế.

### 7. Đánh giá (Review) & Danh sách yêu thích (Wishlist / Favorites)
- **`place_reviews` ([engagement.service.ts](../src/services/engagement.service.ts), [service-reviews.tsx](../src/components/service-reviews.tsx)):** Mỗi user tối đa 1 review/place (`@@unique([place_id, user_id])`), cho phép cập nhật hoặc xóa; tự đối chiếu booking `CONFIRMED`/`COMPLETED` để gắn huy hiệu `Đã đặt qua TripMate` (`verified_booking = true`); tổng hợp điểm trung bình và phân bố 1–5 sao, lọc theo sao / từ khóa khía cạnh / đã xác thực booking.
- **`user_favorites`:** Bật/tắt yêu thích (`POST /api/favorites`) với Optimistic UI Update trong `SessionProvider`, xem & bỏ lưu trong Account Hub (`GET /api/favorites`).

### 8. Hệ thống quản trị (Admin Dashboard — `/admin`)
Triển khai tại [admin-console.tsx](../src/components/admin/admin-console.tsx) và [admin.service.ts](../src/services/admin.service.ts) gồm **8 tab vận hành:** Tổng quan (`dashboard`), Booking & Thanh toán (`AdminBookingsPanel`), Địa điểm (`AdminPlacesPanel`), Khách sạn · Phòng & Giá (`AdminHotelResources`), Nhà hàng · Bàn & Lịch (`AdminRestaurantResources`), Điểm tham quan · Vé (`AdminAttractionResources`), Đánh giá & Yêu thích (`AdminReviewsPanel`), Tài khoản (`AdminUsersPanel`).

---

# PHẦN 2: KIẾN TRÚC HỆ THỐNG, TECH STACK, CƠ SỞ DỮ LIỆU & API

## 2.1. Danh sách Dependencies & Phiên bản thực tế (`package.json`)

Trích xuất nguyên bản từ [package.json](../package.json) (môi trường thực tế: Node.js `v22.22.2`, npm `10.9.7`, MySQL `8.4.13`):

| Nhóm | Thư viện | Phiên bản thực tế | Vai trò kỹ thuật |
| --- | --- | --- | --- |
| Dependency | `next` | `^16.4.6` | Full-stack React Framework (App Router, Route Handlers, `cacheComponents`, Turbopack) |
| Dependency | `react` | `19.3.0` | Thư viện giao diện người dùng |
| Dependency | `react-dom` | `19.3.0` | DOM renderer cho React 19 |
| Dependency | `@prisma/client` | `^7.10.1` | Prisma ORM Client (output tại `src/generated/prisma`) |
| Dependency | `@prisma/adapter-mariadb` | `^7.10.1` | Driver adapter kết nối MySQL/MariaDB cho Prisma 7 (`connectionLimit: 5`) |
| Dependency | `@node-rs/argon2` | `2.2.2` | Băm & xác minh mật khẩu Argon2 (Rust binding) |
| Dependency | `iron-session` | `9.0.1` | Mã hóa/giải mã cookie phiên & OAuth state |
| Dependency | `nodemailer` | `^10.6.1` | Gửi email SMTP thực tế cho luồng Quên/Đặt lại mật khẩu |
| Dependency | `zod` | `4.6.7` | Kiểm định schema đầu vào (`strictObject`) cho API và AI output |
| Dependency | `lucide-react` | `^1.66.0` | Bộ icon SVG chuẩn hóa qua `src/components/ui/icon.tsx` |
| Dependency | `dotenv` | `^18.0.9` | Nạp biến môi trường cho CLI & scripts |
| DevDependency | `prisma` | `^7.10.1` | Prisma CLI (`validate`, `generate`, `migrate`) |
| DevDependency | `typescript` | `^5` | Kiểm tra kiểu tĩnh (`strict: true`) |
| DevDependency | `tailwindcss`, `@tailwindcss/turbopack` | `^4` | Tailwind CSS v4 & loader cho Turbopack |
| DevDependency | `eslint`, `eslint-config-next` | `^9`, `^16.4.6` | Kiểm tra chất lượng mã nguồn tĩnh |
| DevDependency | `tsx` | `4.21.0` | Thực thi trực tiếp script TypeScript |
| DevDependency | `@types/node`, `@types/nodemailer`, `@types/react`, `@types/react-dom` | `^20`, `^8.0.2`, `^19`, `^19` | Khai báo kiểu TypeScript |

## 2.2. Cây thư mục dự án (tối đa 3 cấp) & Vai trò

```text
tripmate-web/
├── config/                     # Mẫu cấu hình môi trường an toàn
│   └── payments.env.example    # Mẫu cấu hình biến môi trường payment (server-only)
├── docs/                       # Tài liệu kỹ thuật, QA, quy tắc nghiệp vụ & bộ báo cáo kiểm thử
│   └── testing/                # Bộ báo cáo kiểm thử chi tiết (TEST_PLAN, TEST_RESULTS, BUG_REPORT, screenshots/)
├── prisma/                     # Lược đồ CSDL, migration SQL & seed demo
│   ├── migrations/             # 6 migration SQL tuần tự + migration_lock.toml
│   ├── schema.prisma           # Lược đồ Prisma ORM (43 models, 11 enums)
│   └── seed-business.ts        # Script seed giá/tồn/bàn/vé minh họa (idempotent)
├── public/                     # Tài nguyên tĩnh (ảnh điểm đến, logo, ảnh fallback demo)
│   └── images/                 # Thư mục con: demo/, logo/, travel/
├── scripts/                    # 18+ script CLI vận hành DB, tạo Admin và kiểm thử tự động
├── src/                        # Mã nguồn chính Next.js Full-stack
│   ├── app/                    # App Router: trang giao diện & REST API Route Handlers
│   │   ├── admin/              # Trang quản trị /admin (Server Component kiểm tra quyền ADMIN)
│   │   ├── api/                # 78 file route.ts (107 HTTP handlers) theo domain nghiệp vụ
│   │   ├── forgot-password/    # Trang yêu cầu khôi phục mật khẩu (/forgot-password)
│   │   ├── reset-password/     # Trang đặt lại mật khẩu từ link email (/reset-password)
│   │   └── services/           # Trang chi tiết & đặt dịch vụ (/services/[service]/[id])
│   ├── components/             # React Components (Trang chủ, Auth/Security, Booking, Planner, Map, Account Hub)
│   │   ├── admin/              # 5 module giao diện quản trị (/admin)
│   │   └── ui/                 # Component cơ sở (icon.tsx)
│   ├── generated/              # Prisma Client sinh tự động (gitignore)
│   │   └── prisma/             # Mã nguồn client & types của 43 models
│   ├── lib/                    # Tiện ích cốt lõi, xác thực, AI client, mail, validation, payment adapter
│   │   ├── ai/                 # Client Google Gemini tập trung (gemini.ts)
│   │   ├── api/                # Wrapper endpoint(), chuẩn hóa JSON/lỗi, phân trang, tách handler
│   │   ├── auth/               # Session DB + Argon2 + rateLimit (session.ts) và OAuth 2.0 (oauth.ts)
│   │   ├── payments/           # Facade PaymentProvider (provider.ts) & Internal Adapter (internal-provider.ts)
│   │   └── validations/        # Schema Zod (business, planner, admin, engagement)
│   └── services/               # Tầng Business Logic & Transaction MySQL (13 file *.service.ts / helper)
├── next.config.ts              # Cấu hình Next.js 16 (images.remotePatterns, cacheComponents, Turbopack)
├── prisma.config.ts            # Cấu hình Prisma 7 (schema, migrations, seed, datasource URL)
├── package.json                # Dependencies & scripts
└── tsconfig.json               # Cấu hình TypeScript
```

## 2.3. Lược đồ Cơ sở Dữ liệu (`prisma/schema.prisma`) & Quan hệ ERD

### A. Nội dung nguyên văn file `prisma/schema.prisma`

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "mysql"
}

model amenities {
  id              Int               @id @default(autoincrement())
  code            String            @unique(map: "uq_amenities_1")
  name            String            @unique(map: "uq_amenities_2") @db.VarChar(255)
  place_amenities place_amenities[]
}

model attraction_categories {
  id                 Int                  @id @default(autoincrement())
  code               String               @unique(map: "uq_attraction_categories_1") @db.VarChar(50)
  name               String               @db.VarChar(255)
  attraction_details attraction_details[]
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model attraction_details {
  ticket_types          ticket_types[]
  place_id              Int                   @id
  kind                  String                @db.VarChar(20)
  category_id           Int
  original_category     String?               @db.VarChar(100)
  ticket_price          Decimal?              @db.Decimal(14, 2)
  currency              String?               @db.Char(3)
  price_is_demo         Boolean
  wikidata_id           String?               @db.VarChar(30)
  places                places                @relation(fields: [place_id, kind], references: [id, kind], onDelete: NoAction, onUpdate: NoAction, map: "fk_attraction_details_1")
  attraction_categories attraction_categories @relation(fields: [category_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_attraction_details_2")

  @@index([place_id, kind], map: "fk_attraction_details_1")
  @@index([category_id], map: "fk_attraction_details_2")
  @@unique([place_id, kind])
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model data_quality_issues {
  id         Int    @id @default(autoincrement())
  place_id   Int
  field_path String @db.VarChar(255)
  code       String @db.VarChar(80)
  severity   String @db.VarChar(10)
  message    String @db.Text
  raw_value  Json?
  places     places @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_data_quality_issues_1")

  @@index([code], map: "ix_data_quality_issues_1")
  @@index([place_id, severity], map: "ix_data_quality_issues_2")
}

model data_sources {
  id          Int      @id @default(autoincrement())
  code        String   @unique(map: "uq_data_sources_1") @db.VarChar(50)
  name        String   @db.VarChar(255)
  base_url    String   @db.Text
  attribution String?  @db.Text
  places      places[]
}

model destinations {
  trips  trips[]
  id     Int      @id @default(autoincrement())
  name   String   @db.VarChar(255)
  slug   String   @unique(map: "uq_destinations_1")
  places places[]
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model hotel_details {
  place_id         Int          @id
  kind             String       @db.VarChar(20)
  star_rating      Int?
  check_in_time    DateTime?    @db.Time(0)
  check_out_time   DateTime?    @db.Time(0)
  total_room_count Int?
  floor_count      Int?
  places           places       @relation(fields: [place_id, kind], references: [id, kind], onDelete: NoAction, onUpdate: NoAction, map: "fk_hotel_details_1")
  room_types       room_types[]

  @@index([place_id, kind], map: "fk_hotel_details_1")
  @@unique([place_id, kind])
}

model place_amenities {
  place_id   Int
  amenity_id Int
  places     places    @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_amenities_1")
  amenities  amenities @relation(fields: [amenity_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_amenities_2")

  @@id([place_id, amenity_id])
  @@index([amenity_id], map: "fk_place_amenities_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model place_contacts {
  id            Int    @id @default(autoincrement())
  place_id      Int
  contact_type  String @db.VarChar(10)
  value         String @db.VarChar(254)
  display_value String @db.VarChar(254)
  places        places @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_contacts_1")

  @@unique([place_id, contact_type, value], map: "uq_place_contacts_1")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model place_images {
  id           Int     @id @default(autoincrement())
  place_id     Int
  url          String  @db.Text
  url_hash     String  @db.Char(64)
  storage_type String  @db.VarChar(10)
  is_default   Boolean
  sort_order   Int
  places       places  @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_images_1")

  @@unique([place_id, url_hash], map: "uq_place_images_1")
  @@unique([place_id, sort_order], map: "uq_place_images_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model places {
  booking_items            booking_items[]
  trip_items               trip_items[]
  user_favorites           user_favorites[]
  place_reviews            place_reviews[]
  id                       Int                   @id @default(autoincrement())
  source_id                Int
  external_id              String                @db.VarChar(128)
  kind                     String                @db.VarChar(20)
  destination_id           Int?
  destination_origin       String                @db.VarChar(30)
  name                     String                @db.VarChar(255)
  slug                     String                @unique(map: "uq_places_1")
  description              String?               @db.Text
  description_origin       String                @db.VarChar(20)
  description_is_generated Boolean
  address_full             String?               @db.Text
  address_is_fallback      Boolean
  city_raw                 String?               @db.VarChar(255)
  province_raw             String?               @db.VarChar(255)
  district_raw             String?               @db.VarChar(255)
  latitude                 Decimal?              @db.Decimal(10, 7)
  longitude                Decimal?              @db.Decimal(10, 7)
  website                  String?               @db.Text
  opening_hours            String?               @db.Text
  opening_hours_format     String?               @db.VarChar(20)
  opening_hours_origin     String                @db.VarChar(20)
  opening_hours_is_demo    Boolean
  source_rating            Decimal?              @db.Decimal(5, 2)
  source_rating_scale      Decimal?              @db.Decimal(5, 2)
  source_review_count      Int?
  source_url               String                @db.Text
  crawled_at               DateTime
  attraction_details       attraction_details?
  data_quality_issues      data_quality_issues[]
  hotel_details            hotel_details?
  place_amenities          place_amenities[]
  place_contacts           place_contacts[]
  place_images             place_images[]
  data_sources             data_sources          @relation(fields: [source_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_places_1")
  destinations             destinations?         @relation(fields: [destination_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_places_2")
  restaurant_details       restaurant_details?

  @@unique([source_id, kind, external_id], map: "uq_places_2")
  @@unique([id, kind], map: "uq_places_3")
  @@index([destination_id], map: "fk_places_2")
  @@index([kind, destination_id], map: "ix_places_1")
  @@index([name], map: "ix_places_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model restaurant_details {
  tables                  restaurant_tables[]
  schedules               restaurant_schedules[]
  place_id                Int      @id
  kind                    String   @db.VarChar(20)
  cuisine_text            String?  @db.VarChar(255)
  average_cost_per_person Decimal? @db.Decimal(14, 2)
  currency                String?  @db.Char(3)
  places                  places   @relation(fields: [place_id, kind], references: [id, kind], onDelete: NoAction, onUpdate: NoAction, map: "fk_restaurant_details_1")

  @@index([place_id, kind], map: "fk_restaurant_details_1")
  @@unique([place_id, kind])
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model room_images {
  id           Int        @id @default(autoincrement())
  room_type_id Int
  url          String     @db.Text
  url_hash     String     @db.Char(64)
  storage_type String     @db.VarChar(10)
  is_default   Boolean
  sort_order   Int
  room_types   room_types @relation(fields: [room_type_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_room_images_1")

  @@unique([room_type_id, url_hash], map: "uq_room_images_1")
  @@unique([room_type_id, sort_order], map: "uq_room_images_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model room_types {
  inventory       room_inventory[]
  rates           room_rates[]
  booking_items   booking_items[]
  id              Int           @id @default(autoincrement())
  hotel_id        Int
  external_id     String?       @db.VarChar(128)
  name            String        @db.VarChar(255)
  slug            String        @unique(map: "uq_room_types_1")
  area_m2         Decimal?      @db.Decimal(10, 2)
  max_adults      Int?
  max_children    Int?
  bed_type        String?       @db.VarChar(255)
  view            String?       @db.VarChar(255)
  reference_price Decimal?      @db.Decimal(14, 2)
  currency        String?       @db.Char(3)
  price_is_demo   Boolean
  room_images     room_images[]
  hotel_details   hotel_details @relation(fields: [hotel_id], references: [place_id], onDelete: NoAction, onUpdate: NoAction, map: "fk_room_types_1")

  @@unique([hotel_id, name], map: "uq_room_types_2")
}

enum UserRole {
  USER
  ADMIN
}
enum UserStatus {
  ACTIVE
  DISABLED
}
enum BookingStatus {
  PENDING
  CONFIRMED
  CANCELLED
  COMPLETED
}
enum ServiceType {
  HOTEL
  RESTAURANT
  ATTRACTION
}
enum ResourceStatus {
  ACTIVE
  INACTIVE
}
enum ReservationStatus {
  ACTIVE
  CANCELLED
  COMPLETED
}
enum PaymentStatus {
  PENDING
  PAID
  FAILED
  REFUNDED
}
enum PaymentMethod {
  PAY_AT_SERVICE
  INTERNAL
}
enum TripRole {
  OWNER
  EDITOR
  VIEWER
}
enum TripStatus {
  DRAFT
  PLANNED
  COMPLETED
}
enum ReviewStatus {
  VISIBLE
  HIDDEN
}

model users {
  id               Int        @id @default(autoincrement())
  email            String     @unique @db.VarChar(254)
  password_hash    String     @db.VarChar(255)
  full_name        String     @db.VarChar(120)
  display_name     String?    @db.VarChar(80)
  phone            String?    @db.VarChar(30)
  avatar_url       String?    @db.VarChar(2048)
  date_of_birth    DateTime?  @db.Date
  nationality      String?    @db.VarChar(80)
  gender           String?    @db.VarChar(30)
  address          String?    @db.VarChar(255)
  passport_number  String?    @db.VarChar(40)
  passport_country String?    @db.VarChar(80)
  passport_expiry  DateTime?  @db.Date
  role             UserRole   @default(USER)
  status           UserStatus @default(ACTIVE)
  has_password     Boolean    @default(true)
  password_changed_at DateTime? @db.DateTime(3)
  created_at       DateTime   @default(now()) @db.DateTime(3)
  updated_at       DateTime   @updatedAt @db.DateTime(3)
  sessions         user_sessions[]
  password_reset_tokens password_reset_tokens[]
  bookings         bookings[]
  booking_history  booking_status_history[]
  payment_history  payment_status_history[]
  owned_trips      trips[]
  memberships      trip_members[]
  favorites        user_favorites[]
  reviews          place_reviews[]
  oauth_accounts   user_oauth_accounts[]
  @@index([role, status])
}

model user_favorites {
  user_id    Int
  place_id   Int
  created_at DateTime @default(now()) @db.DateTime(3)
  user       users    @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_user_favorites_user")
  place      places   @relation(fields: [place_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_user_favorites_place")
  @@id([user_id, place_id])
  @@index([place_id], map: "ix_user_favorites_place")
}

model place_reviews {
  id               String       @id @db.VarChar(36)
  place_id         Int
  user_id          Int
  booking_id       Int?
  rating           Int
  comment          String       @db.Text
  verified_booking Boolean      @default(false)
  status           ReviewStatus @default(VISIBLE)
  created_at       DateTime     @default(now()) @db.DateTime(3)
  updated_at       DateTime     @updatedAt @db.DateTime(3)
  place            places       @relation(fields: [place_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_place_reviews_place")
  user             users        @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_place_reviews_user")
  booking          bookings?    @relation(fields: [booking_id], references: [id], onDelete: SetNull, onUpdate: NoAction, map: "fk_place_reviews_booking")
  @@unique([place_id, user_id], map: "uq_place_reviews_user_place")
  @@index([place_id, status, created_at], map: "ix_place_reviews_place_status")
  @@index([user_id], map: "ix_place_reviews_user")
  @@index([booking_id], map: "ix_place_reviews_booking")
}

model user_oauth_accounts {
  id                  Int      @id @default(autoincrement())
  user_id             Int
  provider            String   @db.VarChar(20)
  provider_account_id String   @db.VarChar(191)
  email               String?  @db.VarChar(254)
  created_at          DateTime @default(now()) @db.DateTime(3)
  updated_at          DateTime @updatedAt @db.DateTime(3)
  user                users    @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_oauth_user")
  @@unique([provider, provider_account_id], map: "uq_oauth_provider_account")
  @@index([user_id], map: "ix_oauth_user")
}

model user_sessions {
  id         Int      @id @default(autoincrement())
  user_id    Int
  token_hash String   @unique @db.Char(64)
  expires_at DateTime @db.DateTime(3)
  created_at DateTime @default(now()) @db.DateTime(3)
  user       users    @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  @@index([user_id])
  @@index([expires_at])
}

model password_reset_tokens {
  id           Int       @id @default(autoincrement())
  user_id      Int
  token_hash   String    @unique(map: "uq_password_reset_token_hash") @db.Char(64)
  expires_at   DateTime  @db.DateTime(3)
  used_at      DateTime? @db.DateTime(3)
  revoked_at   DateTime? @db.DateTime(3)
  requested_ip String?   @db.VarChar(64)
  created_at   DateTime  @default(now()) @db.DateTime(3)
  user         users     @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_password_reset_user")

  @@index([user_id, created_at], map: "ix_password_reset_user_created")
  @@index([expires_at], map: "ix_password_reset_expires")
}

model auth_rate_limits {
  key        String   @id @db.Char(64)
  attempts   Int
  expires_at DateTime @db.DateTime(3)
  @@index([expires_at])
}

model room_inventory {
  id             Int        @id @default(autoincrement())
  room_type_id   Int
  inventory_date DateTime   @db.Date
  total_rooms    Int
  reserved_rooms Int        @default(0)
  updated_at     DateTime   @updatedAt @db.DateTime(3)
  room           room_types @relation(fields: [room_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([room_type_id, inventory_date])
}

model room_rates {
  id           Int        @id @default(autoincrement())
  room_type_id Int
  rate_date    DateTime   @db.Date
  price        Decimal    @db.Decimal(14, 2)
  currency     String     @default("VND") @db.Char(3)
  created_at   DateTime   @default(now()) @db.DateTime(3)
  updated_at   DateTime   @updatedAt @db.DateTime(3)
  room         room_types @relation(fields: [room_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([room_type_id, rate_date])
}

model restaurant_tables {
  id            Int                  @id @default(autoincrement())
  restaurant_id Int
  table_code    String               @db.VarChar(50)
  capacity      Int
  status        ResourceStatus       @default(ACTIVE)
  created_at    DateTime             @default(now()) @db.DateTime(3)
  updated_at    DateTime             @updatedAt @db.DateTime(3)
  restaurant    restaurant_details   @relation(fields: [restaurant_id], references: [place_id], onDelete: Restrict, onUpdate: NoAction)
  reservations  restaurant_reservations[]
  @@unique([restaurant_id, table_code])
  @@index([restaurant_id, status, capacity])
}

// One explicit local-time window per weekday. Overnight windows are unsupported.
model restaurant_schedules {
  id            Int                @id @default(autoincrement())
  restaurant_id Int
  weekday       Int
  open_minute   Int
  close_minute  Int
  max_duration  Int                @default(120)
  updated_at    DateTime           @updatedAt @db.DateTime(3)
  restaurant    restaurant_details @relation(fields: [restaurant_id], references: [place_id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([restaurant_id, weekday])
}

model ticket_types {
  id            Int                @id @default(autoincrement())
  attraction_id Int
  name          String             @db.VarChar(120)
  description   String?            @db.Text
  price         Decimal            @db.Decimal(14, 2)
  currency      String             @default("VND") @db.Char(3)
  status        ResourceStatus     @default(ACTIVE)
  created_at    DateTime           @default(now()) @db.DateTime(3)
  updated_at    DateTime           @updatedAt @db.DateTime(3)
  attraction    attraction_details @relation(fields: [attraction_id], references: [place_id], onDelete: Restrict, onUpdate: NoAction)
  inventory     ticket_inventory[]
  booking_items booking_items[]
  @@unique([attraction_id, name])
  @@index([attraction_id, status])
}

model ticket_inventory {
  id                Int          @id @default(autoincrement())
  ticket_type_id    Int
  inventory_date    DateTime     @db.Date
  total_quantity   Int
  reserved_quantity Int          @default(0)
  updated_at        DateTime     @updatedAt @db.DateTime(3)
  ticket            ticket_types @relation(fields: [ticket_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([ticket_type_id, inventory_date])
}

model bookings {
  id              Int           @id @default(autoincrement())
  booking_code    String        @unique @db.VarChar(40)
  user_id         Int
  idempotency_key String        @db.VarChar(100)
  request_hash    String        @db.Char(64)
  status          BookingStatus @default(PENDING)
  total_amount    Decimal       @db.Decimal(14, 2)
  currency        String        @default("VND") @db.Char(3)
  contact_name    String        @db.VarChar(120)
  contact_email   String        @db.VarChar(254)
  contact_phone   String        @db.VarChar(30)
  created_at      DateTime      @default(now()) @db.DateTime(3)
  updated_at      DateTime      @updatedAt @db.DateTime(3)
  user            users         @relation(fields: [user_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  items           booking_items[]
  history         booking_status_history[]
  payments        payments[]
  trip_links      trip_bookings[]
  reviews         place_reviews[]
  @@unique([user_id, idempotency_key])
  @@index([user_id, created_at])
  @@index([status, created_at])
}

model booking_items {
  id               Int         @id @default(autoincrement())
  booking_id       Int
  place_id         Int
  room_type_id     Int?
  ticket_type_id   Int?
  service_type     ServiceType
  service_name     String      @db.VarChar(255)
  option_name      String?     @db.VarChar(255)
  start_date       DateTime    @db.Date
  end_date         DateTime    @db.Date
  quantity         Int
  unit_price       Decimal     @db.Decimal(14, 2)
  subtotal         Decimal     @db.Decimal(14, 2)
  pricing_snapshot Json
  booking          bookings    @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  place            places      @relation(fields: [place_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  room             room_types? @relation(fields: [room_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  ticket           ticket_types? @relation(fields: [ticket_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  reservation      restaurant_reservations?
  @@index([booking_id])
  @@index([place_id])
  @@index([room_type_id])
  @@index([ticket_type_id])
}

model restaurant_reservations {
  id               Int                @id @default(autoincrement())
  booking_item_id  Int                @unique
  table_id         Int
  reservation_date DateTime           @db.Date
  start_minute     Int
  end_minute       Int
  guest_count      Int
  status           ReservationStatus  @default(ACTIVE)
  item             booking_items      @relation(fields: [booking_item_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  table            restaurant_tables  @relation(fields: [table_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([table_id, reservation_date, status, start_minute, end_minute])
}

model booking_status_history {
  id         Int            @id @default(autoincrement())
  booking_id Int
  old_status BookingStatus?
  new_status BookingStatus
  changed_by Int
  note       String?        @db.VarChar(500)
  created_at DateTime       @default(now()) @db.DateTime(3)
  booking    bookings       @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  actor      users          @relation(fields: [changed_by], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([booking_id, created_at])
  @@index([changed_by])
}

// One full-amount payment per booking; retries reuse it. Partial payments unsupported.
model payments {
  id                    Int           @id @default(autoincrement())
  booking_id            Int           @unique
  amount                Decimal       @db.Decimal(14, 2)
  currency              String        @db.Char(3)
  payment_method        PaymentMethod
  status                PaymentStatus @default(PENDING)
  transaction_reference String?       @unique @db.VarChar(100)
  paid_at               DateTime?     @db.DateTime(3)
  created_at            DateTime      @default(now()) @db.DateTime(3)
  updated_at            DateTime      @updatedAt @db.DateTime(3)
  booking               bookings      @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  history               payment_status_history[]
  attempts              payment_attempts[]
  provider_sessions     payment_provider_sessions[]
  events                payment_events[]
  refunds               payment_refunds[]
  flow_history          payment_flow_history[]
}

model payment_status_history {
  id         Int            @id @default(autoincrement())
  payment_id Int
  old_status PaymentStatus?
  new_status PaymentStatus
  changed_by Int
  note       String         @db.VarChar(500)
  created_at DateTime       @default(now()) @db.DateTime(3)
  payment    payments       @relation(fields: [payment_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  actor      users          @relation(fields: [changed_by], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([payment_id, created_at])
  @@index([changed_by])
}

model trips {
  id               Int        @id @default(autoincrement())
  owner_id         Int
  title            String     @db.VarChar(150)
  description      String?    @db.Text
  destination_id   Int?
  start_date       DateTime   @db.Date
  end_date         DateTime   @db.Date
  estimated_budget Decimal    @default(0) @db.Decimal(14, 2)
  currency         String     @default("VND") @db.Char(3)
  status           TripStatus @default(DRAFT)
  created_at       DateTime   @default(now()) @db.DateTime(3)
  updated_at       DateTime   @updatedAt @db.DateTime(3)
  owner            users      @relation(fields: [owner_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  destination      destinations? @relation(fields: [destination_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  members          trip_members[]
  days             trip_days[]
  bookings         trip_bookings[]
  @@index([owner_id, created_at])
  @@index([destination_id])
}

model trip_members {
  trip_id   Int
  user_id   Int
  role      TripRole
  joined_at DateTime @default(now()) @db.DateTime(3)
  trip      trips    @relation(fields: [trip_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  user      users    @relation(fields: [user_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@id([trip_id, user_id])
  @@index([user_id])
}

model trip_days {
  id         Int      @id @default(autoincrement())
  trip_id    Int
  day_number Int
  trip_date  DateTime @db.Date
  note       String?  @db.Text
  trip       trips    @relation(fields: [trip_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  items      trip_items[]
  @@unique([trip_id, day_number])
  @@unique([trip_id, trip_date])
}

model trip_items {
  id             Int      @id @default(autoincrement())
  trip_day_id    Int
  place_id       Int?
  title          String   @db.VarChar(150)
  note           String?  @db.Text
  start_minute   Int?
  end_minute     Int?
  sort_order     Int
  estimated_cost Decimal  @default(0) @db.Decimal(14, 2)
  actual_cost    Decimal? @db.Decimal(14, 2)
  created_at     DateTime @default(now()) @db.DateTime(3)
  updated_at     DateTime @updatedAt @db.DateTime(3)
  day            trip_days @relation(fields: [trip_day_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  place          places?  @relation(fields: [place_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([trip_day_id, sort_order, id])
  @@index([place_id])
}

model trip_bookings {
  trip_id    Int
  booking_id Int
  trip       trips    @relation(fields: [trip_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  booking    bookings @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@id([trip_id, booking_id])
  @@index([booking_id])
}


model payment_attempts {
  id String @id @db.Char(36)
  payment_id Int
  request_key String @db.VarChar(100)
  reference String @unique @db.VarChar(100)
  provider String @db.VarChar(30)
  status String @default("AWAITING_CONFIRMATION") @db.VarChar(30)
  amount Decimal @db.Decimal(14, 2)
  currency String @db.Char(3)
  expires_at DateTime @db.DateTime(3)
  transaction_reference String? @unique @db.VarChar(100)
  paid_at DateTime? @db.DateTime(3)
  created_at DateTime @default(now()) @db.DateTime(3)
  updated_at DateTime @updatedAt @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@unique([payment_id,request_key])
  @@index([payment_id,created_at])
}
model payment_provider_sessions {
  operation_id String @id @db.Char(36)
  payment_id Int
  kind String @db.VarChar(20)
  status String @db.VarChar(30)
  amount Decimal @db.Decimal(14, 2)
  currency String @db.Char(3)
  reference String @unique @db.VarChar(100)
  original_reference String? @db.VarChar(100)
  expires_at DateTime? @db.DateTime(3)
  transaction_reference String? @unique @db.VarChar(100)
  scenario String @default("SUCCESS") @db.VarChar(30)
  polls_remaining Int @default(0)
  version Int @default(0)
  created_at DateTime @default(now()) @db.DateTime(3)
  updated_at DateTime @updatedAt @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@index([payment_id])
}
model payment_events {
  id String @id @db.VarChar(100)
  payment_id Int
  operation_id String @db.Char(36)
  kind String @db.VarChar(20)
  payload Json
  created_at DateTime @default(now()) @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@index([payment_id])
}
model payment_refunds {
  id String @id @db.Char(36)
  payment_id Int @unique
  request_key String @db.VarChar(100)
  reference String @unique @db.VarChar(100)
  original_reference String @db.VarChar(100)
  transaction_reference String? @unique @db.VarChar(100)
  amount Decimal @db.Decimal(14, 2)
  currency String @db.Char(3)
  status String @default("PENDING") @db.VarChar(30)
  retry_count Int @default(0)
  created_at DateTime @default(now()) @db.DateTime(3)
  updated_at DateTime @updatedAt @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
}
model payment_flow_history {
  id Int @id @default(autoincrement())
  payment_id Int
  operation_id String @db.Char(36)
  kind String @db.VarChar(20)
  status String @db.VarChar(30)
  source String @db.VarChar(30)
  created_at DateTime @default(now()) @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@index([payment_id,created_at])
}
```

### B. Tóm tắt Quan hệ giữa 43 Models (cho sơ đồ ERD)
1. **Catalog (Supertype/Subtype):** `places` **1–0..1** `hotel_details`, `restaurant_details`, `attraction_details` (FK ghép `(place_id, kind)`); `destinations` **1–n** `places`; `data_sources` **1–n** `places`; `attraction_categories` **1–n** `attraction_details`; `places` **1–n** `place_images`, `place_contacts`, `data_quality_issues`; `places` **n–n** `amenities` (qua `place_amenities`).
2. **Inventory & Pricing:** `hotel_details` **1–n** `room_types` **1–n** `room_images`, `room_rates`, `room_inventory`; `restaurant_details` **1–n** `restaurant_tables`, `restaurant_schedules`; `attraction_details` **1–n** `ticket_types` **1–n** `ticket_inventory`.
3. **Users, Auth & Engagement:** `users` **1–n** `user_sessions`, `password_reset_tokens`, `user_oauth_accounts`, `place_reviews`; `users` **n–n** `places` cho yêu thích (qua `user_favorites`); `places` **1–n** `place_reviews`; `bookings` **1–n** `place_reviews` (`SetNull`). (`auth_rate_limits` đứng độc lập).
4. **Booking:** `users` **1–n** `bookings`, `booking_status_history`; `bookings` **1–n** `booking_items`, `booking_status_history`; `booking_items` **n–1** `places`, **n–0..1** `room_types`, **n–0..1** `ticket_types`, **1–0..1** `restaurant_reservations` (**n–1** `restaurant_tables`).
5. **Payment Flow:** `bookings` **1–0..1** `payments` (`booking_id` `@unique`); `payments` **1–n** `payment_status_history`, `payment_attempts`, `payment_provider_sessions`, `payment_events`, `payment_flow_history` và **1–0..1** `payment_refunds` (`payment_id` `@unique`).
6. **Trip Planner:** `users` **1–n** `trips`; `destinations` **1–n** `trips`; `trips` **n–n** `users` (qua `trip_members` có `role`); `trips` **1–n** `trip_days` **1–n** `trip_items` (**n–0..1** `places`); `trips` **n–n** `bookings` (qua `trip_bookings`).

## 2.4. Danh sách toàn bộ API Endpoints (78 Route Files / 107 HTTP Handlers)

> Hệ thống không sử dụng Next.js Server Actions (`"use server"`). Ký hiệu `[CSRF]` nghĩa là bắt buộc `Origin = APP_ORIGIN` và `X-TripMate-CSRF: 1`.

### A. Xác thực, Bảo mật mật khẩu & Hồ sơ người dùng
| Phương thức | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `POST` | `/api/auth/email` (`src/app/api/auth/email/route.ts`) | Kiểm tra email đã đăng ký chưa (`{ exists }`), rate limit DB | Public `[CSRF]` |
| `POST` | `/api/auth/register` (`src/app/api/auth/register/route.ts`) | Đăng ký tài khoản `USER` mới, hash Argon2 | Public `[CSRF]` |
| `POST` | `/api/auth/login` (`src/app/api/auth/login/route.ts`) | Đăng nhập email/mật khẩu, tạo `user_sessions` & set cookie | Public `[CSRF]` |
| `POST` | `/api/auth/logout` (`src/app/api/auth/logout/route.ts`) | Xóa session trong DB & hủy cookie phiên | Public `[CSRF]` |
| `POST` | `/api/auth/change-password` (`src/app/api/auth/change-password/route.ts`) | Đổi mật khẩu (kiểm tra `currentPassword` & chính sách 8–64 ký tự), xoay vòng session & thu hồi session cũ | User (`has_password=true`) `[CSRF]` |
| `POST` | `/api/auth/forgot-password` (`src/app/api/auth/forgot-password/route.ts`) | Sinh token 256-bit (lưu SHA-256 vào `password_reset_tokens`), gửi email SMTP `nodemailer` (chống user enumeration) | Public `[CSRF]` |
| `POST` | `/api/auth/reset-password/verify` (`src/app/api/auth/reset-password/verify/route.ts`) | Xác minh token đặt lại mật khẩu còn hạn, chưa dùng & chưa thu hồi | Public `[CSRF]` |
| `POST` | `/api/auth/reset-password` (`src/app/api/auth/reset-password/route.ts`) | Claim token nguyên tử, cập nhật mật khẩu mới & hủy toàn bộ session | Public `[CSRF]` |
| `GET` | `/api/auth/me` (`src/app/api/auth/me/route.ts`) | Lấy hồ sơ người dùng hiện tại (`hasPassword`, `passwordChangedAt`, `oauthProviders`) | User (`USER`/`ADMIN`) |
| `GET` | `/api/auth/oauth/providers` (`src/app/api/auth/oauth/providers/route.ts`) | Kiểm tra trạng thái cấu hình OAuth (Google, Apple, Facebook) | Public |
| `GET` | `/api/auth/oauth/[provider]` (`src/app/api/auth/oauth/[provider]/route.ts`) | Khởi tạo OAuth 2.0, set cookie `state`/`nonce` & redirect 302 | Public |
| `GET` | `/api/auth/oauth/[provider]/callback` (`src/app/api/auth/oauth/[provider]/callback/route.ts`) | Callback Google/Facebook: đổi token, tạo/liên kết user & session | Public |
| `POST` | `/api/auth/oauth/[provider]/callback` (`src/app/api/auth/oauth/[provider]/callback/route.ts`) | Callback `form_post` Apple Sign In, xác minh JWKS `id_token` | Public |
| `GET` | `/api/users/me` (`src/app/api/users/me/route.ts`) | Lấy hồ sơ chi tiết người dùng hiện tại | User (`USER`/`ADMIN`) |
| `PATCH` | `/api/users/me` (`src/app/api/users/me/route.ts`) | Cập nhật hồ sơ cá nhân (tên, SĐT, avatar HTTPS, ngày sinh, hộ chiếu...) | User (`USER`/`ADMIN`) `[CSRF]` |

### B. Danh mục, Lọc, Sắp xếp & Kiểm tra còn chỗ
| Phương thức | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/destinations` (`src/app/api/destinations/route.ts`) | Danh sách điểm đến có địa điểm theo `service` | Public |
| `GET` | `/api/places` (`src/app/api/places/route.ts`) | Danh sách địa điểm có lọc (`search`, `kind`, `city`, `region`, `destinationId`), **sắp xếp (`sort`)** & phân trang | Public |
| `GET` | `/api/places/[id]` (`src/app/api/places/[id]/route.ts`) | Chi tiết đầy đủ một địa điểm | Public |
| `GET` | `/api/hotels` (`src/app/api/hotels/route.ts`) | Danh sách khách sạn có lọc `stars`, **sắp xếp `sort`** & phân trang | Public |
| `GET` | `/api/hotels/[id]` (`src/app/api/hotels/[id]/route.ts`) | Chi tiết khách sạn & danh sách phòng | Public |
| `GET` | `/api/hotels/[id]/rooms` (`src/app/api/hotels/[id]/rooms/route.ts`) | Danh sách `room_types` & `room_images` | Public |
| `GET` | `/api/hotels/[id]/availability` (`src/app/api/hotels/[id]/availability/route.ts`) | Kiểm tra phòng trống, sức chứa, giá từng đêm (+ giảm 5% nếu đã login) & `quoteToken` | Public (giảm 5% nếu đã login) |
| `GET` | `/api/room-types/[id]/rates` (`src/app/api/room-types/[id]/rates/route.ts`) | Tra cứu `room_rates` theo khoảng ngày | Public |
| `GET` | `/api/restaurants` (`src/app/api/restaurants/route.ts`) | Danh sách nhà hàng có lọc, **sắp xếp `sort`** & phân trang | Public |
| `GET` | `/api/restaurants/[id]` (`src/app/api/restaurants/[id]/route.ts`) | Chi tiết nhà hàng | Public |
| `GET` | `/api/restaurants/[id]/availability` (`src/app/api/restaurants/[id]/availability/route.ts`) | Kiểm tra bàn trống theo ngày, khung giờ, số khách & lịch mở cửa | Public |
| `GET` | `/api/attractions` (`src/app/api/attractions/route.ts`) | Danh sách điểm tham quan có lọc `categoryId`, **sắp xếp `sort`** & phân trang | Public |
| `GET` | `/api/attractions/[id]` (`src/app/api/attractions/[id]/route.ts`) | Chi tiết điểm tham quan | Public |
| `GET` | `/api/attractions/[id]/tickets` (`src/app/api/attractions/[id]/tickets/route.ts`) | Danh sách loại vé đang `ACTIVE` | Public |
| `GET` | `/api/attractions/[id]/availability` (`src/app/api/attractions/[id]/availability/route.ts`) | Kiểm tra tồn vé theo ngày/số lượng (+ giảm 5% nếu đã login) & `quoteToken` | Public (giảm 5% nếu đã login) |

### C. Đánh giá & Yêu thích
| Phương thức | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/places/[id]/reviews` (`src/app/api/places/[id]/reviews/route.ts`) | Tổng hợp điểm, phân bố sao, review `VISIBLE`, lượt thích; nếu đã login trả thêm `myReview`, `isFavorited`, `eligibleBookings` | Public (mở rộng nếu đã login) |
| `POST` | `/api/places/[id]/reviews` (`src/app/api/places/[id]/reviews/route.ts`) | Tạo/cập nhật đánh giá & tự đối chiếu `verified_booking` | User `[CSRF]` |
| `DELETE` | `/api/places/[id]/reviews` (`src/app/api/places/[id]/reviews/route.ts`) | Xóa đánh giá của chính mình | User `[CSRF]` |
| `GET` | `/api/favorites` (`src/app/api/favorites/route.ts`) | Danh sách địa điểm yêu thích của người dùng hiện tại | User |
| `POST` | `/api/favorites` (`src/app/api/favorites/route.ts`) | Bật/tắt yêu thích một địa điểm | User `[CSRF]` |

### D. Đặt dịch vụ, Thanh toán & Hoàn tiền
| Phương thức | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/bookings` (`src/app/api/bookings/route.ts`) | Danh sách đơn đặt của người dùng (phân trang, kèm hạn hủy) | User |
| `POST` | `/api/bookings` (`src/app/api/bookings/route.ts`) | Tạo đơn đặt (1–10 items), khóa & giữ tồn kho, kiểm tra `quoteToken` & `Idempotency-Key` | User `[CSRF]` + `Idempotency-Key` |
| `GET` | `/api/bookings/[id]` (`src/app/api/bookings/[id]/route.ts`) | Chi tiết đơn đặt, lịch sử, thanh toán & chính sách hủy | User (Chủ đơn) / Admin |
| `PATCH` | `/api/bookings/[id]/cancel` (`src/app/api/bookings/[id]/cancel/route.ts`) | Hủy đơn hợp lệ trước hạn, hoàn tồn kho & tự khởi tạo hoàn tiền nếu đã `PAID` | User (Chủ đơn) / Admin `[CSRF]` |
| `GET` | `/api/bookings/[id]/payments` (`src/app/api/bookings/[id]/payments/route.ts`) | Xem bản ghi thanh toán tổng & `payment_status_history` | User (Chủ đơn) / Admin |
| `POST` | `/api/bookings/[id]/payments` (`src/app/api/bookings/[id]/payments/route.ts`) | Tạo yêu cầu thanh toán (`PAY_AT_SERVICE`/`INTERNAL`) hoặc thử lại từ `FAILED` | User (Chủ đơn) / Admin `[CSRF]` |
| `GET` | `/api/bookings/[id]/checkout` (`src/app/api/bookings/[id]/checkout/route.ts`) | Đồng bộ provider & lấy trạng thái checkout, attempts, refund | User (Chỉ chủ đơn) |
| `POST` | `/api/bookings/[id]/checkout` (`src/app/api/bookings/[id]/checkout/route.ts`) | Khởi tạo/tái sử dụng phiên thanh toán trực tuyến (`ONLINE`) | User (Chỉ chủ đơn) `[CSRF]` + `Idempotency-Key` |
| `POST` | `/api/bookings/[id]/refunds/retry` (`src/app/api/bookings/[id]/refunds/retry/route.ts`) | Thử lại yêu cầu hoàn tiền `FAILED` trên cùng bản ghi gốc | User (Chỉ chủ đơn) `[CSRF]` + `Idempotency-Key` |
| `GET` | `/api/payments/[id]` (`src/app/api/payments/[id]/route.ts`) | Tra cứu trạng thái `payment_attempt` (UUID) | User (Chủ đơn) |
| `POST` | `/api/payments/[id]/confirm` (`src/app/api/payments/[id]/confirm/route.ts`) | Xác nhận thanh toán, xác minh HMAC & cập nhật `PAID`/`CONFIRMED` | User (Chủ đơn) `[CSRF]` |
| `POST` | `/api/payments/[id]/cancel` (`src/app/api/payments/[id]/cancel/route.ts`) | Hủy phiên thanh toán đang mở, không hủy booking | User (Chủ đơn) `[CSRF]` |
| `POST` | `/api/payments/[id]/reconcile` (`src/app/api/payments/[id]/reconcile/route.ts`) | Đối chiếu kết quả giao dịch với provider | User (Chủ đơn) `[CSRF]` |

### E. Lập kế hoạch chuyến đi & AI Planner
| Phương thức | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/trips/suggestions` (`src/app/api/trips/suggestions/route.ts`) | Danh sách điểm đến khả dụng cho Trip Planner | Public |
| `POST` | `/api/trips/suggestions` (`src/app/api/trips/suggestions/route.ts`) | Sinh gợi ý lịch trình 1–14 ngày (Gemini AI `gemini-3.1-flash-lite` hoặc TripMate AI Engine), ưu tiên favorites nếu đã login | Public `[CSRF]` |
| `POST` | `/api/trips/chat` (`src/app/api/trips/chat/route.ts`) | Trợ lý hội thoại AI đa lượt trích xuất `ChatMemory` & sinh lịch trình | Public `[CSRF]` |
| `GET` | `/api/trips` (`src/app/api/trips/route.ts`) | Danh sách chuyến đi mà người dùng tham gia (phân trang) | User |
| `POST` | `/api/trips` (`src/app/api/trips/route.ts`) | Tạo trip thủ công (1–90 ngày) hoặc lưu nguyên tử lịch trình AI (1–14 ngày, idempotent theo `requestId`) | User `[CSRF]` |
| `GET` | `/api/trips/[id]` (`src/app/api/trips/[id]/route.ts`) | Chi tiết chuyến đi (ngày, hoạt động, GPS, thành viên, booking liên kết) | Trip Member |
| `PATCH` | `/api/trips/[id]` (`src/app/api/trips/[id]/route.ts`) | Cập nhật thông tin, ngày (dịch `day_number`), ngân sách, trạng thái | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `DELETE` | `/api/trips/[id]` (`src/app/api/trips/[id]/route.ts`) | Xóa chuyến đi | Trip `OWNER` `[CSRF]` |
| `POST` | `/api/trips/[id]/days` (`src/app/api/trips/[id]/days/route.ts`) | Thêm ngày mới vào chuyến đi | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `PATCH` | `/api/trips/[id]/days/[dayId]` (`src/app/api/trips/[id]/days/[dayId]/route.ts`) | Cập nhật ghi chú ngày | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `DELETE` | `/api/trips/[id]/days/[dayId]` (`src/app/api/trips/[id]/days/[dayId]/route.ts`) | Xóa ngày cùng hoạt động thuộc ngày | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `POST` | `/api/trips/[id]/days/[dayId]/items` (`src/app/api/trips/[id]/days/[dayId]/items/route.ts`) | Thêm hoạt động mới (tối đa 500/ngày) | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `PATCH` | `/api/trips/[id]/items/[itemId]` (`src/app/api/trips/[id]/items/[itemId]/route.ts`) | Sửa hoạt động | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `DELETE` | `/api/trips/[id]/items/[itemId]` (`src/app/api/trips/[id]/items/[itemId]/route.ts`) | Xóa hoạt động | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `PATCH` | `/api/trips/[id]/items/reorder` (`src/app/api/trips/[id]/items/reorder/route.ts`) | Sắp xếp lại toàn bộ thứ tự hoạt động trong 1 ngày | Trip `OWNER`/`EDITOR` `[CSRF]` |
| `GET` | `/api/trips/[id]/members` (`src/app/api/trips/[id]/members/route.ts`) | Danh sách thành viên chuyến đi | Trip Member |
| `POST` | `/api/trips/[id]/members` (`src/app/api/trips/[id]/members/route.ts`) | Thêm/cập nhật vai trò thành viên (`EDITOR`/`VIEWER`) | Trip `OWNER` `[CSRF]` |
| `DELETE` | `/api/trips/[id]/members/[userId]` (`src/app/api/trips/[id]/members/[userId]/route.ts`) | Xóa thành viên (không xóa `OWNER`) | Trip `OWNER` `[CSRF]` |
| `GET` | `/api/trips/[id]/budget` (`src/app/api/trips/[id]/budget/route.ts`) | Thống kê ngân sách, dự toán, thực chi, `overBudget`, `linkedBookingAmount` | Trip Member |
| `POST` | `/api/trips/[id]/bookings` (`src/app/api/trips/[id]/bookings/route.ts`) | Liên kết booking của chính mình vào chuyến đi | Trip `OWNER`/`EDITOR` + Chủ booking `[CSRF]` |
| `DELETE` | `/api/trips/[id]/bookings/[bookingId]` (`src/app/api/trips/[id]/bookings/[bookingId]/route.ts`) | Gỡ liên kết booking | Trip `OWNER`/`EDITOR` + Chủ booking `[CSRF]` |

### F. Quản trị hệ thống (Admin — tất cả yêu cầu `ADMIN`)
| Phương thức | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/admin/dashboard` (`src/app/api/admin/dashboard/route.ts`) | Thống kê tổng user, tổng booking, gom nhóm trạng thái đơn & thanh toán | Admin |
| `GET` | `/api/admin/users` (`src/app/api/admin/users/route.ts`) | Danh sách người dùng (phân trang) | Admin |
| `PATCH` | `/api/admin/users/[id]` (`src/app/api/admin/users/[id]/route.ts`) | Bật/tắt `ACTIVE`/`DISABLED` tài khoản `USER` (xóa session nếu khóa) | Admin `[CSRF]` |
| `GET` | `/api/admin/bookings` (`src/app/api/admin/bookings/route.ts`) | Danh sách toàn bộ đơn đặt (phân trang) | Admin |
| `PATCH` | `/api/admin/bookings/[id]/status` (`src/app/api/admin/bookings/[id]/status/route.ts`) | Cập nhật trạng thái booking (`CONFIRMED`/`CANCELLED`/`COMPLETED`) | Admin `[CSRF]` |
| `PATCH` | `/api/admin/bookings/[id]/payments/status` (`src/app/api/admin/bookings/[id]/payments/status/route.ts`) | Ghi nhận thanh toán/hoàn tiền thủ công | Admin `[CSRF]` |
| `GET` | `/api/admin/places/meta` (`src/app/api/admin/places/meta/route.ts`) | Lấy metadata `destinations` & `attraction_categories` | Admin |
| `GET`, `POST` | `/api/admin/places` (`src/app/api/admin/places/route.ts`) | Danh sách lọc & Tạo địa điểm mới kèm bảng detail | Admin (`POST` `[CSRF]`) |
| `PATCH`, `DELETE` | `/api/admin/places/[id]` (`src/app/api/admin/places/[id]/route.ts`) | Cập nhật hoặc xóa địa điểm | Admin `[CSRF]` |
| `GET`, `POST` | `/api/admin/room-types` (`src/app/api/admin/room-types/route.ts`) | Danh sách & Tạo loại phòng khách sạn | Admin (`POST` `[CSRF]`) |
| `PATCH`, `DELETE` | `/api/admin/room-types/[id]` (`src/app/api/admin/room-types/[id]/route.ts`) | Sửa hoặc xóa loại phòng | Admin `[CSRF]` |
| `GET`, `PUT` | `/api/admin/room-rates` (`src/app/api/admin/room-rates/route.ts`) | Danh sách & Upsert giá phòng theo ngày | Admin (`PUT` `[CSRF]`) |
| `DELETE` | `/api/admin/room-rates/[id]` (`src/app/api/admin/room-rates/[id]/route.ts`) | Xóa dòng giá phòng | Admin `[CSRF]` |
| `GET`, `PUT` | `/api/admin/room-inventory` (`src/app/api/admin/room-inventory/route.ts`) | Danh sách & Upsert tồn phòng theo ngày | Admin (`PUT` `[CSRF]`) |
| `DELETE` | `/api/admin/room-inventory/[id]` (`src/app/api/admin/room-inventory/[id]/route.ts`) | Xóa dòng tồn phòng chưa giữ | Admin `[CSRF]` |
| `GET`, `POST` | `/api/admin/restaurant-tables` (`src/app/api/admin/restaurant-tables/route.ts`) | Danh sách & Tạo bàn nhà hàng | Admin (`POST` `[CSRF]`) |
| `PATCH`, `DELETE` | `/api/admin/restaurant-tables/[id]` (`src/app/api/admin/restaurant-tables/[id]/route.ts`) | Sửa hoặc xóa bàn | Admin `[CSRF]` |
| `GET`, `PUT` | `/api/admin/restaurant-schedules` (`src/app/api/admin/restaurant-schedules/route.ts`) | Danh sách & Upsert lịch mở cửa theo thứ | Admin (`PUT` `[CSRF]`) |
| `DELETE` | `/api/admin/restaurant-schedules/[id]` (`src/app/api/admin/restaurant-schedules/[id]/route.ts`) | Xóa lịch theo thứ | Admin `[CSRF]` |
| `GET`, `POST` | `/api/admin/ticket-types` (`src/app/api/admin/ticket-types/route.ts`) | Danh sách & Tạo loại vé | Admin (`POST` `[CSRF]`) |
| `PATCH`, `DELETE` | `/api/admin/ticket-types/[id]` (`src/app/api/admin/ticket-types/[id]/route.ts`) | Sửa hoặc xóa loại vé | Admin `[CSRF]` |
| `GET`, `PUT` | `/api/admin/ticket-inventory` (`src/app/api/admin/ticket-inventory/route.ts`) | Danh sách & Upsert tồn vé theo ngày | Admin (`PUT` `[CSRF]`) |
| `DELETE` | `/api/admin/ticket-inventory/[id]` (`src/app/api/admin/ticket-inventory/[id]/route.ts`) | Xóa dòng tồn vé chưa giữ | Admin `[CSRF]` |
| `GET` | `/api/admin/reviews` (`src/app/api/admin/reviews/route.ts`) | Danh sách đánh giá + KPI kiểm duyệt | Admin |
| `PATCH`, `DELETE` | `/api/admin/reviews/[id]` (`src/app/api/admin/reviews/[id]/route.ts`) | Ẩn/hiện hoặc xóa đánh giá | Admin `[CSRF]` |

---

# PHẦN 3: THỐNG KÊ DATABASE THỰC TẾ (MYSQL 8.4.13)

*Kết quả truy vấn `SELECT` trực tiếp trên database **`tripmate`** (MySQL **`8.4.13`**) ngày **26/11/2026**:*

- **Tổng số bảng vật lý (`BASE TABLE`):** **44 bảng**, gồm **43 bảng ứng dụng** (khớp 100% 43 models trong `prisma/schema.prisma`) + **1 bảng hệ thống `_prisma_migrations`** (**6** migration đã áp dụng: `0_v1_baseline`, `202611020001_phase2_business`, `202611020002_preserve_detail_indexes`, `202611050001_payment_flow`, `202611250001_engagement_oauth_profile`, `202611250002_password_security`).

### 3.1. Số lượng bản ghi của toàn bộ 44 bảng

| STT | Tên bảng | Phân hệ | Số bản ghi | Ghi chú dữ liệu |
| --- | --- | --- | ---: | --- |
| 1 | `_prisma_migrations` | Hệ thống | 6 | 6 bản ghi migration đã hoàn tất |
| 2 | `data_sources` | Catalog (V1) | 3 | `bestprice`, `openstreetmap`, `vietnamtourism` |
| 3 | `destinations` | Catalog (V1) | 34 | Các tỉnh/thành/điểm đến Việt Nam |
| 4 | `attraction_categories` | Catalog (V1) | 5 | Danh mục điểm tham quan |
| 5 | `amenities` | Catalog (V1) | 51 | Tiện ích dịch vụ |
| 6 | `places` | Catalog (V1) | 250 | 50 HOTEL + 100 RESTAURANT + 100 ATTRACTION |
| 7 | `hotel_details` | Catalog (V1) | 50 | Chi tiết 50 khách sạn |
| 8 | `restaurant_details` | Catalog (V1) | 100 | Chi tiết 100 nhà hàng |
| 9 | `attraction_details` | Catalog (V1) | 100 | Chi tiết 100 điểm tham quan |
| 10 | `place_images` | Catalog (V1) | 1,200 | Ảnh địa điểm |
| 11 | `place_contacts` | Catalog (V1) | 84 | Liên hệ địa điểm |
| 12 | `place_amenities` | Catalog (V1) | 696 | Liên kết địa điểm – tiện ích |
| 13 | `room_types` | Catalog (V1) | 287 | Hạng phòng thuộc 50 khách sạn |
| 14 | `room_images` | Catalog (V1) | 287 | Ảnh hạng phòng |
| 15 | `data_quality_issues` | Catalog (V1) | 1,859 | Nhật ký kiểm tra chất lượng dữ liệu gốc |
| 16 | `users` | Auth & User | 4 | 3 `USER` (`ACTIVE`) + 1 `ADMIN` (`ACTIVE`) |
| 17 | `user_sessions` | Auth & User | 1 | Phiên đăng nhập đang hoạt động |
| 18 | `password_reset_tokens` | Auth & User | 2 | Token đặt lại mật khẩu (đã tạo trong thực nghiệm) |
| 19 | `user_oauth_accounts` | Auth & User | 0 | Chưa có liên kết OAuth |
| 20 | `auth_rate_limits` | Auth & User | 80 | Bộ đếm rate limit DB |
| 21 | `user_favorites` | Engagement | 3 | Lượt yêu thích thực tế |
| 22 | `place_reviews` | Engagement | 1 | Đánh giá trong MySQL (`VISIBLE`, `verified_booking=0`) |
| 23 | `room_rates` | Tài nguyên & Tồn | 30 | Dữ liệu mẫu giá 30 ngày cho 1 loại phòng |
| 24 | `room_inventory` | Tài nguyên & Tồn | 30 | Dữ liệu mẫu tồn 30 ngày cho 1 loại phòng |
| 25 | `restaurant_tables` | Tài nguyên & Tồn | 1 | Dữ liệu mẫu 1 bàn tại 1 nhà hàng |
| 26 | `restaurant_schedules` | Tài nguyên & Tồn | 700 | Lịch mở cửa 7 thứ × 100 nhà hàng |
| 27 | `ticket_types` | Tài nguyên & Tồn | 100 | 100 loại vé cho 100 điểm tham quan |
| 28 | `ticket_inventory` | Tài nguyên & Tồn | 30 | Dữ liệu mẫu tồn vé 30 ngày cho 1 loại vé |
| 29 | `bookings` | Đặt dịch vụ | 1 | 1 đơn `CANCELLED` (`1.000.000,00 VND`) |
| 30 | `booking_items` | Đặt dịch vụ | 1 | Chi tiết đơn đặt |
| 31 | `booking_status_history` | Đặt dịch vụ | 2 | Lịch sử trạng thái đơn |
| 32 | `restaurant_reservations` | Đặt dịch vụ | 0 | Trống |
| 33 | `payments` | Thanh toán | 0 | Chưa phát sinh thanh toán trên DB chính |
| 34 | `payment_status_history` | Thanh toán | 0 | Trống |
| 35 | `payment_attempts` | Thanh toán | 0 | Trống |
| 36 | `payment_provider_sessions` | Thanh toán | 0 | Trống |
| 37 | `payment_events` | Thanh toán | 0 | Trống |
| 38 | `payment_refunds` | Thanh toán | 0 | Trống |
| 39 | `payment_flow_history` | Thanh toán | 0 | Trống |
| 40 | `trips` | Trip Planner | 2 | 2 chuyến đi `DRAFT` (Đà Nẵng & Sa Pa) |
| 41 | `trip_days` | Trip Planner | 6 | 6 ngày thuộc 2 chuyến đi |
| 42 | `trip_items` | Trip Planner | 0 | Chưa có hoạt động lưu kèm |
| 43 | `trip_members` | Trip Planner | 2 | 2 bản ghi thành viên `OWNER` |
| 44 | `trip_bookings` | Trip Planner | 0 | Trống |

### 3.2. Tổng hợp trọng tâm & Phân biệt dữ liệu thực tế / dữ liệu mẫu
- **Users (`4`):** `3` `USER` (`ACTIVE`), `1` `ADMIN` (`ACTIVE`), `0` `DISABLED`, `0` OAuth.
- **Places (`250`):** `50` `HOTEL` + `100` `RESTAURANT` + `100` `ATTRACTION`. Nguồn: `bestprice` (50), `openstreetmap` (100), `vietnamtourism` (100). Độ phủ GPS: **`250/250`** có đủ `latitude`/`longitude`. Ghi nhận các cờ chất lượng hiện tại trên DB chính: `description_is_generated = 0`, `opening_hours_is_demo = 0`, `room_types.price_is_demo = 0`, `attraction_details.price_is_demo = 0`, `address_is_fallback = 89/250`.
- **Cấu hình mở bán (Dữ liệu mẫu):** Chỉ **1/287** loại phòng có `room_rates` (30 ngày: `2026-11-09` -> `2026-12-08`) và `room_inventory` (30 ngày); **1/100** nhà hàng có `restaurant_tables` (1 bàn); **100/100** nhà hàng có `restaurant_schedules` (700 dòng); **100/100** điểm tham quan có `ticket_types`, nhưng **1/100** loại vé có `ticket_inventory` (30 ngày: `2026-11-09` -> `2026-12-08`).
- **Giao dịch & Tương tác:** `bookings = 1` (`CANCELLED`, `1.000.000,00 VND`), `payments = 0`, `trips = 2` (`DRAFT`, `6` `trip_days`, `2` `trip_members`), `place_reviews = 1` (`VISIBLE`), `user_favorites = 3`.

---

# PHẦN 4: DANH SÁCH GIAO DIỆN & ĐỀ XUẤT ẢNH CHỤP BÁO CÁO

> **Kiến trúc UI thực tế:** Ứng dụng gồm **5 App Router Pages (`page.tsx`)** là `/`, `/services/[service]/[id]`, `/admin`, `/forgot-password`, `/reset-password`, kết hợp với **Unified Account Hub (`<dialog>`)** đa chế độ trong [account-menu.tsx](../src/components/account-menu.tsx).

### 4.1. Phân loại màn hình theo Tác nhân

#### A. Nhóm Khách vãng lai (Guest)
| Mã | Tên màn hình | URL / Component nguồn | Chức năng chính |
| --- | --- | --- | --- |
| `UI-G01` | Trang chủ & Tìm kiếm/Sắp xếp | `/` ([page.tsx](../src/app/page.tsx), [catalog.tsx](../src/components/catalog.tsx), [availability.tsx](../src/components/availability.tsx)) | Hero, tìm kiếm 3 tab dịch vụ, **dropdown Sắp xếp 6 tiêu chí (`sort`)**, kiểm tra còn chỗ đồng thời `<=2`, dải điểm đến & khám phá, FAQ |
| `UI-G02` | Trợ lý AI — Hội thoại Chat | `/#planner` ([trip-planner-wizard.tsx](../src/components/trip-planner-wizard.tsx)) | Chat tiếng Việt tự nhiên, `ChatMemory`, pill gợi ý nhanh, hiển thị badge `Gemini AI` hoặc Fallback, timeline Sáng/Chiều/Tối |
| `UI-G03` | Trợ lý AI — Wizard 4 bước | `/#planner` -> *Tùy chỉnh 4 bước* ([trip-planner-wizard.tsx](../src/components/trip-planner-wizard.tsx)) | Chọn điểm đến/ngày (1–14), sở thích/nhịp đi/nhóm, ngân sách/mô tả; sửa & sắp xếp trực tiếp lịch trình |
| `UI-G04` | Chi tiết dịch vụ, Bản đồ & Đặt chỗ | `/services/[service]/[id]` ([service-booking.tsx](../src/components/service-booking.tsx), [service-gallery.tsx](../src/components/service-gallery.tsx)) | Bento Gallery + Lightbox, MiniMap sidebar, kiểm tra phòng/bàn/vé trống, tiện ích, bản đồ lớn + 5 địa điểm lân cận, đánh giá cộng đồng |
| `UI-G05` | Hộp thoại Đăng nhập / Đăng ký | Modal `<dialog>` ([auth-entry.tsx](../src/components/auth-entry.tsx)) | Luồng Email-first, liên kết *Quên mật khẩu?*, nút OAuth Google / Facebook / Apple |
| `UI-G06` | Quên mật khẩu | `/forgot-password` ([forgot-password/page.tsx](../src/app/forgot-password/page.tsx), [forgot-password-form.tsx](../src/components/forgot-password-form.tsx)) | Nhập email yêu cầu gửi liên kết đặt lại mật khẩu qua SMTP |
| `UI-G07` | Đặt lại mật khẩu | `/reset-password` ([reset-password/page.tsx](../src/app/reset-password/page.tsx), [reset-password-form.tsx](../src/components/reset-password-form.tsx)) | Xác minh token, tự xóa `?token=` khỏi URL, nhập mật khẩu mới kèm thanh đo độ mạnh ([password-fields.tsx](../src/components/password-fields.tsx)) |
| `UI-G08` | Trang OAuth Callback | `/api/auth/oauth/[provider]/callback` ([oauth.ts](../src/lib/auth/oauth.ts)) | Thông báo kết quả OAuth đã chống XSS, `postMessage` đóng popup hoặc redirect |

#### B. Nhóm Thành viên (`USER`)
| Mã | Tên màn hình | URL / Component nguồn | Chức năng chính |
| --- | --- | --- | --- |
| `UI-U01` | Menu tài khoản Header | Header (`AccountMenu` trong [account-menu.tsx](../src/components/account-menu.tsx)) | Avatar/Initials, mở nhanh Hồ sơ, Bảo mật, Đơn đặt, Chuyến đi, Yêu thích, Admin (nếu có) & Đăng xuất |
| `UI-U02` | Hồ sơ cá nhân | Account Hub `mode="account"` (`PersonalInfoView`) | Sửa inline 9 nhóm trường (Họ tên, Tên hiển thị, SĐT, Ngày sinh, Quốc tịch, Giới tính, Địa chỉ, Hộ chiếu) + link nhanh sang Đổi mật khẩu |
| `UI-U03` | Cài đặt & Bảo mật (Đổi mật khẩu) | Account Hub `mode="security"` ([account-security.tsx](../src/components/account-security.tsx)) | Đổi mật khẩu hiện tại (3 ô hiện/ẩn + thanh độ mạnh + 5 tiêu chí), hiển thị trạng thái mật khẩu & thời điểm đổi gần nhất; nhận diện tài khoản OAuth-only |
| `UI-U04` | Danh sách, Chi tiết Đơn, Thanh toán & Hoàn tiền | Account Hub `mode="bookings"` (`BookingsPopupView`) | Danh sách phân trang, snapshot giá, chính sách hủy, thanh toán trực tuyến (`ONLINE`), biên nhận `TP-...`, hộp thoại hủy đơn & thử lại hoàn tiền |
| `UI-U05` | Quản lý Chuyến đi & Bản đồ `TripRouteMap` | Account Hub `mode="trips"` (`TripsPopupView` + [trip-route-map.tsx](../src/components/trip-route-map.tsx)) | Tạo/sửa/xóa trip, quản lý ngày & hoạt động, tính ngân sách thực chi, thành viên `OWNER`/`EDITOR`/`VIEWER`, liên kết booking và **bản đồ lộ trình GPS `TripRouteMap`** |
| `UI-U06` | Địa điểm yêu thích (Wishlist) | Account Hub `mode="favorites"` | Danh sách địa điểm đã tim, xem chi tiết, bỏ lưu |
| `UI-U07` | Đặt chỗ, Đánh giá xác thực & Giảm 5% | `/services/[service]/[id]` ([service-booking.tsx](../src/components/service-booking.tsx), [service-reviews.tsx](../src/components/service-reviews.tsx)) | Tự động giảm 5% thành viên, viết/sửa/xóa review gắn `verified_booking` |

#### C. Nhóm Quản trị viên (`ADMIN`)
| Mã | Tên màn hình | URL / Component nguồn | Chức năng chính |
| --- | --- | --- | --- |
| `UI-A01` | Xem nhanh Admin & Cổng bảo vệ `/admin` | Account Hub `mode="admin"` & [admin/page.tsx](../src/app/admin/page.tsx) | KPI nhanh, chặn truy cập chưa đăng nhập / không phải `ADMIN` (`403`) |
| `UI-A02` | Admin Console (8 Tab vận hành) | `/admin` ([admin-console.tsx](../src/components/admin/admin-console.tsx), [admin-places.tsx](../src/components/admin/admin-places.tsx), [admin-resources.tsx](../src/components/admin/admin-resources.tsx), [admin-bookings.tsx](../src/components/admin/admin-bookings.tsx), [admin-reviews.tsx](../src/components/admin/admin-reviews.tsx)) | (1) Dashboard KPI & biểu đồ trạng thái, (2) Booking & Thanh toán thủ công, (3) CRUD Địa điểm, (4) Phòng/Giá/Tồn KS, (5) Bàn/Lịch Nhà hàng, (6) Vé/Tồn Tham quan, (7) Kiểm duyệt Review, (8) Bật/tắt User |

### 4.2. Đề xuất 16 màn hình chụp ảnh đưa vào Báo cáo (nhiều ảnh đã có sẵn trong `docs/testing/screenshots/` và `.local/ai-planner-test/`)
1. Trang chủ (`1440×900`): `homepage-1440x900.png`.
2. Tìm kiếm & Sắp xếp 6 tiêu chí: `search-sorting-1440.png` (kèm `search-hotels-1440x900.png`).
3. Trợ lý AI Chat & Wizard 4 bước gọi Google Gemini thật: `live-gemini-chat-1440.jpg`, `live-gemini-wizard-1440.jpg`.
4. Chi tiết Khách sạn / Nhà hàng / Điểm tham quan: `service-hotel-1440x900.png`, `service-restaurant-1440x900.png`, `service-attraction-1440x900.png`.
5. Hộp thoại Đăng nhập Email-first + OAuth, Quên mật khẩu & Đặt lại mật khẩu: `forgot-password-1440.png`, `reset-password-1440.png`.
6. Hồ sơ cá nhân & Cài đặt Bảo mật (Đổi mật khẩu): `account-profile-1440x900.png`, `account-security-1440.png`.
7. Quản lý Đơn đặt, Thanh toán trực tuyến & Biên nhận: `account-bookings-1440x900.png`, `payment-checkout-1440x900.png`, `payment-receipt-1440x900.png`.
8. Chi tiết Chuyến đi kèm Bản đồ lộ trình `TripRouteMap`: `trip-detail-map-1440x900.png`.
9. Admin Console (Dashboard, Địa điểm, Booking, User): `admin-dashboard-1440x900.png`, `admin-places-1440x900.png`, `admin-bookings-1440x900.png`, `admin-users-1440x900.png`.
10. Responsive Mobile (`390×844`): `homepage-390x844.png`, `service-hotel-390x844.png`, `trip-detail-map-390x844.png`, `admin-dashboard-390x844.png`.

---

# PHẦN 5: TỔNG HỢP KỸ THUẬT, LUỒNG PHỨC TẠP & CÁC BÀI TOÁN ĐÃ XỬ LÝ

## 5.1. Các Luồng nghiệp vụ phức tạp nhất (dữ liệu vẽ Sequence & Activity Diagram)

1. **Đặt dịch vụ nguyên tử, chống Overbooking, chống đổi giá & Idempotency ([booking.service.ts](../src/services/booking.service.ts), [inventory.service.ts](../src/services/inventory.service.ts), [member-discount.ts](../src/lib/member-discount.ts)):**
   - Kiểm tra `Idempotency-Key`, tính `request_hash` SHA-256 -> Transaction `ReadCommitted` (timeout 20s, retry 2 lần khi gặp `P2034`) -> `SELECT ... FROM users FOR UPDATE` -> kiểm tra idempotency -> sort `items` theo khóa tài nguyên chống deadlock -> `FOR UPDATE` từng phòng/vé/bàn -> tính giảm 5% thành viên bằng `BigInt` (`(cents * 95n + 50n) / 100n`) -> đối chiếu `expectedQuote` & `expectedTotal` (ném `409 PRICE_CHANGED` nếu lệch) -> `UPDATE` giữ tồn có điều kiện `total - reserved >= qty` -> lưu `bookings`, `booking_items`, `pricing_snapshot`, `booking_status_history`.
2. **Thanh toán trực tuyến, Xác minh HMAC & Hàng đợi Hoàn tiền Outbox ([payment-flow.service.ts](../src/services/payment-flow.service.ts), [internal-provider.ts](../src/lib/payments/internal-provider.ts), [refund-outbox.ts](../src/services/refund-outbox.ts)):**
   - Tách lock DB khỏi lời gọi provider khi tạo phiên (`startCheckout`). Ký/xác minh sự kiện HMAC-SHA256 bằng `timingSafeEqual`, chống replay qua `payment_events.id`, quy tắc **Success is final**. Khi hủy đơn đã `PAID` (hoặc nhận `late success` sau hủy), ghi `payment_refunds` (`PENDING`) trong cùng transaction hoàn tồn kho (Transactional Outbox), gọi provider hoàn tiền sau khi commit.
3. **AI Lập lịch trình Gemini 3.1 + Fallback Engine + Lưu nguyên tử ([gemini.ts](../src/lib/ai/gemini.ts), [planner.service.ts](../src/services/planner.service.ts), [planner-chat.service.ts](../src/services/planner-chat.service.ts), [trip.service.ts](../src/services/trip.service.ts)):**
   - Tải tối đa 40 `HOTEL`/`RESTAURANT`/`ATTRACTION` + ưu tiên `user_favorites` -> gọi Gemini (`gemini-3.1-flash-lite`, `x-goog-api-key`, `thinkingLevel: "LOW"`, deadline <=18s, fallback model 404/503) -> lọc 4 lớp chống ảo giác -> fallback **TripMate AI Engine** (Nearest-Neighbor Haversine) -> lưu nguyên tử với biên nhận chống trùng `[TripMate-request:<uuid>:<sha256>]`.
4. **Đổi mật khẩu & Khôi phục mật khẩu qua SMTP ([auth.service.ts](../src/services/auth.service.ts), [mail.ts](../src/lib/mail.ts)):**
   - Xác minh `currentPassword` (Argon2) hoặc tạo token 256-bit băm SHA-256 -> thu hồi các token reset cũ -> gửi email SMTP thật (`nodemailer`, nếu lỗi xóa token và trả `503`) -> claim token nguyên tử `UPDATE ... WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()` -> cập nhật mật khẩu, `password_changed_at` và hủy toàn bộ `user_sessions`.
5. **Sắp xếp kết quả tìm kiếm 6 tiêu chí & Bản đồ Lộ trình ([place.service.ts](../src/services/place.service.ts), [trip-route-map.tsx](../src/components/trip-route-map.tsx)):**
   - Truy vấn tổng hợp giá đại diện `COALESCE(...)`, Bayesian smoothing rating `((rating * n) + (3.5 * 3)) / (n + 3)`, collation tiếng Việt `utf8mb4_vi_0900_ai_ci`, giữ giá/rating `NULL` ở cuối; kết hợp bản đồ canvas 2D hiệu chỉnh $\cos(\text{lat})$ và tính khoảng cách đường bộ Haversine × `1.28`.

## 5.2. Các Lỗi kỹ thuật & Bài toán khó đã giải quyết (dữ liệu mục 4.3.5)

1. **Race Condition, Deadlock & Overbooking đồng thời:** Sắp xếp thứ tự khóa tất định trước `SELECT ... FOR UPDATE`, `UPDATE ... WHERE total - reserved >= qty`, ràng buộc `CHECK` MySQL và retry transaction khi gặp `P2034`.
2. **Tìm kiếm & Sắp xếp tiếng Việt trên MySQL (`utf8mb4_bin`):** Dùng `LOCATE(LOWER(...), LOWER(...))` tham số hóa cho tìm kiếm không phân biệt hoa/thường và chỉ định rõ `COLLATE utf8mb4_vi_0900_ai_ci` cho sắp xếp `name_asc`; dùng whitelist `switch` tĩnh sang `Prisma.sql` chống SQL Injection.
3. **Sai số số thực, Đổi giá giữa chừng & Múi giờ Việt Nam (`UTC+07:00`):** Dùng `DECIMAL(14,2)` + `BigInt` 5% member discount; phát hiện đổi giá từng đêm qua `quoteToken` SHA-256; quy đổi mốc hủy qua `serviceInstant(date, minute) = date.getTime() + (minute - 420) * 60000`.
4. **Lỗi tích hợp Google Gemini thực tế (`404` model cũ & `20s` timeout):** Nâng cấp từ `gemini-2.5-flash` (trả `404` với key mới) lên `gemini-3.1-flash-lite` + `thinkingLevel: "LOW"`, chuỗi model dự phòng khi gặp `404`/`503`, đặt deadline server `<= 18s` (nhỏ hơn timeout 20s của `client-api.ts`) và truyền key qua header `x-goog-api-key`.
5. **Reflected XSS tại OAuth Callback (`BUG-001`) & Mất cookie Apple `form_post`:** Escape JSON (`<`, `>`, `&`, `\u2028`, `\u2029`) và HTML trong `renderOAuthCallbackHtml`; nhúng `iron-session` state trực tiếp vào tham số `state` cho Apple `form_post`.
6. **Nghẽn Pool DB, Dịch `day_number` & Next.js 16 `cacheComponents`:** Giới hạn `useAvailability` tối đa 2 request đồng thời; dịch tạm `day_number + 100000` khi cập nhật `start_date`; gọi `await connection()` trên mọi endpoint/AdminGate động; bảo toàn 3 index FK MySQL ở migration `202611020002` và đồng bộ 2 migration bổ sung `202611250001`, `202611250002`.

---

# PHẦN 6: KIỂM THỬ THỰC TẾ (CẬP NHẬT ĐẾN 26/11/2026)

### 6.1. Tổng hợp Bộ 116 Test Cases nghiệm thu ([TEST_RESULTS.md](testing/TEST_RESULTS.md))

| Nhóm chức năng | Tổng TC | PASS | FAIL | BLOCKED | NOT IMPLEMENTED | Tỷ lệ PASS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A. Tài khoản và xác thực | 14 | 12 | 0 | 2 | 0 | 85.71% |
| B. Tìm kiếm và khám phá dịch vụ | 14 | 14 | 0 | 0 | 0 | 100.00% |
| C. Đặt dịch vụ và quản lý đơn hàng | 16 | 16 | 0 | 0 | 0 | 100.00% |
| D. Thanh toán | 12 | 12 | 0 | 0 | 0 | 100.00% |
| E. AI Travel Planner – Gemini | 14 | 14 | 0 | 0 | 0 | 100.00% |
| F. Lịch trình và quản lý chuyến đi | 10 | 10 | 0 | 0 | 0 | 100.00% |
| G. Trang cá nhân và chức năng người dùng | 8 | 8 | 0 | 0 | 0 | 100.00% |
| H. Admin | 10 | 10 | 0 | 0 | 0 | 100.00% |
| I. UI/UX và Responsive | 6 | 6 | 0 | 0 | 0 | 100.00% |
| J. API, Kỹ thuật và Bảo mật | 12 | 11 | 1 | 0 | 0 | 91.67% |
| **Tổng cộng** | **116** | **113** | **1** | **2** | **0** | **97.41%** |

- **1 ca FAIL (`TC-J05` / `BUG-004`):** `npm audit --omit=dev` báo 3 lỗ hổng mức High trong `effect <=3.22.0` thuộc chuỗi phụ thuộc `prisma@7.10.1 -> @prisma/config`, chỉ dùng ở Prisma CLI / config, chưa có bản Prisma `7.x` stable vá lỗi nên giữ nguyên không hạ cấp phá cấu trúc.
- **2 ca BLOCKED:** `TC-A12` (đăng nhập E2E bằng tài khoản Google/Facebook thật cần tương tác/2FA ngoài; đã PASS bước redirect 302, state/nonce cookie và callback XSS) và `TC-A13` (Apple Sign In chưa có Apple Developer credentials).

### 6.2. Bảng kết quả toàn bộ các bộ script kiểm thử tự động đã chạy (25/11/2026)

| Bộ kiểm thử / Lệnh | File nguồn | Trạng thái & Kết quả thực tế | Dẫn chứng log / Tài liệu |
| --- | --- | --- | --- |
| `npx tsc --noEmit` | [tsconfig.json](../tsconfig.json) | **PASS** (0 lỗi) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L206) |
| `npm run lint` | [eslint.config.mjs](../eslint.config.mjs) | **PASS** (0 lỗi, 0 cảnh báo) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L207) |
| `npx prisma validate` | [schema.prisma](../prisma/schema.prisma) | **PASS** | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L208) |
| `npm run build` | [next.config.ts](../next.config.ts) | **PASS** (Next.js 16.4.6 Turbopack) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L209) |
| `npm run test:migrations` | [test-migrations.mjs](../scripts/test-migrations.mjs) | **PASS** (6 migrations, 44 base tables / 43 app tables, 40 CHECK, 0 drift) | [migration-replay.json](../.local/migration-replay.json) |
| `npm run test:business` | [test-business.mjs](../scripts/test-business.mjs) | **PASS** (`92` passed, `0` failed trên `tripmate_test_1795600770485`) | [business-test-results.json](../.local/business-test-results.json) |
| `npm run test:api` | [test-api.mjs](../scripts/test-api.mjs) | **PASS** (`109` PASS, `3` NOT RUN, `0` FAIL trong `test:business`) | [POST_FIX_REPORT.md](testing/POST_FIX_REPORT.md#L78) |
| `npm run test:booking` | [test-booking-flow.mjs](../scripts/test-booking-flow.mjs) | **PASS** (`15/15` API PASS ngày 25/11; `90/90` API+Browser PASS đợt 18/11) | [booking-flow-results.json](../.local/booking-flow-results.json), [BOOKING_QA.md](BOOKING_QA.md) |
| `npm run test:payment` | [test-payment-flow.mjs](../scripts/test-payment-flow.mjs) | **PASS** (`16/16` API PASS ngày 25/11; `32/32` API+Browser PASS đợt 05/11) | [payment-flow-results.json](../.local/payment-flow-results.json), [payment-combined-results.json](../.local/payment-combined-results.json) |
| `npm run test:ai` | [test-ai-planner.mjs](../scripts/test-ai-planner.mjs) | **PASS** (`35/35` PASS: Gemini live `gemini-3.1-flash-lite` + Mock + Fallback + Chrome 1440/768/390) | [ai-planner-results.json](../.local/ai-planner-results.json), [AI_GEMINI_IMPLEMENTATION_AND_TEST_REPORT.md](AI_GEMINI_IMPLEMENTATION_AND_TEST_REPORT.md) |
| `npm run test:homepage` | [test-homepage-v3.mjs](../scripts/test-homepage-v3.mjs) | **PASS** (`66/66` PASS: API + Chrome 1440/768/390) | [homepage-v3-results.json](../.local/homepage-v3-results.json) |
| `npm run test:disconnect` | [test-disconnect.mjs](../scripts/test-disconnect.mjs) | **PASS** (`10/10` PASS: lỗi 500 sạch khi mất DB) | [disconnect-test-results.json](../.local/disconnect-test-results.json) |
| `node scripts/test-change-password.mjs` | [test-change-password.mjs](../scripts/test-change-password.mjs) | **PASS** (`10/10` PASS: chính sách mật khẩu, xoay vòng session, OAuth-only) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L159-L171) |
| `node scripts/test-forgot-password.mjs` | [test-forgot-password.mjs](../scripts/test-forgot-password.mjs) | **PASS** (`11/11` ca / 12 mục kiểm tra qua SMTP TCP thực tế) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L173-L187) |
| `node scripts/test-search-sorting.mjs` | [test-search-sorting.mjs](../scripts/test-search-sorting.mjs) | **PASS** (`24/24` PASS trên hotels, restaurants, attractions, places) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L189-L198) |
| `node scripts/test-features-ui.mjs` | [test-features-ui.mjs](../scripts/test-features-ui.mjs) | **PASS** (`21/21` PASS trên 1440/768/390px, 0px overflow) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L214) |
| `qa-api-security.mjs` & `qa-ui-responsive.mjs` | Scripts QA bổ sung | **PASS** (`19/19` Security/API + `21/21` UI Responsive gồm `TripRouteMap`) | [POST_FIX_REPORT.md](testing/POST_FIX_REPORT.md#L85-L86) |
| `npm run db:verify-v1` | [db-tools.mjs](../scripts/db-tools.mjs) | **PASS** (14/14 bảng V1 nguyên vẹn SHA-256 trên `tripmate`) | [FEATURE_IMPLEMENTATION_REPORT.md](testing/FEATURE_IMPLEMENTATION_REPORT.md#L222) |

*(Tóm tắt các tình huống kiểm thử trọng tâm: bảo mật Argon2/CSRF/XSS/IDOR/RateLimit/No-secret-leak; race condition phòng/bàn/vé cuối cùng & idempotency retry; thanh toán HMAC/tampered URL/cancel-vs-confirm race/refund retry; Gemini live + mock 401/429/503/timeout/hallucination + fallback; đổi/quên mật khẩu SMTP thật & claim nguyên tử; sắp xếp 6 tiêu chí tiếng Việt & Bayesian; responsive `1440×900`, `768×1024`, `390×844` đạt 0px overflow và 0 lỗi JS.)*

---

# PHẦN 7: SƠ ĐỒ PHỤC VỤ BÁO CÁO (MERMAID)

### 7.1. Use Case Diagram

```mermaid
flowchart LR
    Guest["Khách vãng lai (Guest)"]
    User["Thành viên (USER)"]
    Admin["Quản trị viên (ADMIN)"]

    User -->|Kế thừa quyền| Guest

    subgraph Sys["Hệ thống TripMate"]
        direction TB
        subgraph UC_Public["Nhóm Công khai & Tìm kiếm"]
            UC1(["Tìm kiếm, lọc & sắp xếp 6 tiêu chí (Hotels / Restaurants / Attractions)"])
            UC2(["Xem chi tiết dịch vụ, ảnh, bản đồ & 5 địa điểm lân cận"])
            UC3(["Kiểm tra còn chỗ & xem báo giá công khai"])
            UC4(["Lập lịch trình AI (Chat AI & Wizard 4 bước)"])
            UC5(["Đăng ký / Đăng nhập Email-first hoặc OAuth Google, Facebook"])
            UC6(["Quên mật khẩu & Đặt lại mật khẩu qua email SMTP"])
        end

        subgraph UC_Member["Nhóm Thành viên (USER)"]
            UC7(["Quản lý hồ sơ cá nhân & Đổi mật khẩu"])
            UC8(["Đặt dịch vụ Hotel / Restaurant / Attraction (ưu đãi 5%)"])
            UC9(["Thanh toán trực tuyến, xem biên nhận & thử lại hoàn tiền"])
            UC10(["Xem đơn đặt & hủy đơn trước hạn"])
            UC11(["Lưu lịch trình AI, quản lý Trip, ngân sách & xem bản đồ TripRouteMap"])
            UC12(["Mời thành viên Trip (OWNER/EDITOR/VIEWER) & liên kết Booking"])
            UC13(["Lưu danh sách yêu thích & viết/sửa/xóa đánh giá"])
        end

        subgraph UC_Admin["Nhóm Quản trị (ADMIN)"]
            UC14(["Xem Dashboard thống kê vận hành"])
            UC15(["Quản lý CRUD Địa điểm (Hotel, Restaurant, Attraction)"])
            UC16(["Cấu hình loại phòng, giá, tồn phòng, bàn, lịch, loại vé, tồn vé"])
            UC17(["Duyệt / cập nhật trạng thái Booking & Thanh toán thủ công"])
            UC18(["Kiểm duyệt đánh giá (Ẩn / Hiện / Xóa)"])
            UC19(["Quản lý trạng thái tài khoản người dùng (ACTIVE / DISABLED)"])
        end
    end

    Guest --- UC1 & UC2 & UC3 & UC4 & UC5 & UC6
    User --- UC7 & UC8 & UC9 & UC10 & UC11 & UC12 & UC13
    Admin --- UC14 & UC15 & UC16 & UC17 & UC18 & UC19
```

### 7.2. System Architecture Diagram

```mermaid
flowchart TB
    Client["Trình duyệt Client (1440 / 768 / 390)<br/>React 19.3 + SessionProvider + CSRF X-TripMate-CSRF"]

    subgraph NextApp["Next.js 16.4.6 App Router (Node.js 22.22.2)"]
        Pages["5 App Router Pages<br/>/, /services/[service]/[id], /admin, /forgot-password, /reset-password"]
        API["78 REST API Route Files (107 HTTP Handlers)<br/>Wrapper endpoint(): Connection + Origin/CSRF + iron-session + Zod 4.6.7"]
        subgraph Services["Tầng Nghiệp vụ (src/services/)"]
            S_Auth["auth.service.ts<br/>Argon2 + Reset Token + RateLimit"]
            S_Place["place.service.ts<br/>LOCATE + Sort 6 tiêu chí + Bayesian Rating"]
            S_Book["booking.service.ts & inventory.service.ts<br/>FOR UPDATE + QuoteToken + BigInt 5%"]
            S_Pay["payment-flow.service.ts & refund-outbox.ts<br/>Checkout + Reconcile + Outbox"]
            S_Plan["planner.service.ts & planner-chat.service.ts<br/>Favorites Priority + Haversine + Anti-Hallucination"]
            S_Trip["trip.service.ts & engagement.service.ts<br/>Trip RBAC + Budget + Reviews/Favorites"]
            S_Admin["admin.service.ts<br/>Dashboard + CRUD + Moderation"]
        end
        Adapters["Tầng Adapter (src/lib/)<br/>PrismaMariaDb | Gemini Client | Nodemailer SMTP | InternalPaymentProvider HMAC | OAuth 2.0"]
    end

    subgraph External["CSDL & Dịch vụ bên ngoài"]
        MySQL[("MySQL 8.4.13 (tripmate)<br/>44 bảng vật lý")]
        Gemini["Google Gemini REST v1beta<br/>gemini-3.1-flash-lite + Model Fallback"]
        SMTP["SMTP Server (nodemailer)<br/>smtp.gmail.com:465 TLS"]
        OAuthExt["Google OAuth 2.0 & Facebook Graph v20<br/>(Apple JWKS sẵn sàng cấu hình)"]
        GMaps["Google Maps Embed & Deep Links<br/>Không dùng API Key trả phí"]
        PayExt["Internal Payment Adapter (Dev/HMAC)<br/>Chưa nối cổng thanh toán tiền thật"]
    end

    Client <-->|HTTPS / Cookie __Host/tripmate_session| Pages
    Client <-->|Fetch JSON + CSRF + Idempotency-Key| API
    Pages --> S_Auth
    API --> S_Auth & S_Place & S_Book & S_Pay & S_Plan & S_Trip & S_Admin
    S_Auth & S_Place & S_Book & S_Pay & S_Plan & S_Trip & S_Admin --> Adapters
    Adapters <-->|SQL + Transactions| MySQL
    Adapters <-->|x-goog-api-key JSON| Gemini
    Adapters <-->|SMTP TLS| SMTP
    Adapters <-->|OAuth Code / Profile| OAuthExt
    Adapters <-->|HMAC-SHA256 Events| PayExt
    Client -.->|iframe & dir links| GMaps
```

### 7.3. ERD Tổng thể & ERD theo từng Phân hệ (đủ 43 Models ứng dụng)

#### A. ERD Tổng thể

```mermaid
erDiagram
    users ||--o{ user_sessions : "owns"
    users ||--o{ password_reset_tokens : "requests"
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

#### B. ERD Phân hệ 1: Catalog & Inventory (15 Models)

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

#### C. ERD Phân hệ 2: Users, Auth, Password Security & Engagement (7 Models)

```mermaid
erDiagram
    users ||--o{ user_sessions : "has_sessions"
    users ||--o{ password_reset_tokens : "has_reset_tokens"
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
        boolean has_password
        datetime password_changed_at
        enum role "USER | ADMIN"
        enum status "ACTIVE | DISABLED"
    }
    password_reset_tokens {
        int id PK
        int user_id FK
        string token_hash UK
        datetime expires_at
        datetime used_at
        datetime revoked_at
    }
    user_sessions {
        int id PK
        int user_id FK
        string token_hash UK
        datetime expires_at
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

#### D. ERD Phân hệ 3: Booking & Payment Flow (11 Models)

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

#### E. ERD Phân hệ 4: Trip Planner (5 Models)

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
```

### 7.4. Sequence Diagrams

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
            API-->>UI: Set-Cookie __Host/tripmate_session + Profile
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
        API->>DB: Tìm/Tạo user (has_password=false nếu mới) + Upsert user_oauth_accounts + INSERT user_sessions
        API-->>UI: HTML đã thoát XSS postMessage("tripmate:oauth-result") + Set-Cookie session
    end
```

#### B. Sequence Diagram: Quên mật khẩu & Đặt lại mật khẩu qua SMTP

```mermaid
sequenceDiagram
    autonumber
    actor U as Người dùng
    participant UI as /forgot-password & /reset-password
    participant API as Auth Service (auth.service.ts)
    participant Mail as Nodemailer (mail.ts)
    participant DB as MySQL (password_reset_tokens / user_sessions)

    U->>UI: Nhập email tại /forgot-password
    UI->>API: POST /api/auth/forgot-password { email }
    API->>DB: Kiểm tra rateLimit (global/IP/email) + SELECT user
    alt Email hợp lệ & has_password = true
        API->>DB: Tx: Thu hồi token cũ + INSERT password_reset_tokens (SHA-256 token_hash, TTL 15-30p)
        API->>Mail: Gửi email chứa link /reset-password?token=...
        alt Gửi SMTP thất bại
            Mail-->>API: Error
            API->>DB: Xóa token vừa tạo
            API-->>UI: 503 EMAIL_DELIVERY_FAILED
        else Gửi SMTP thành công
            API-->>UI: 200 { accepted: true, message chung }
        end
    else Không tồn tại / Disabled / OAuth-only
        opt OAuth-only (has_password = false)
            API->>Mail: Gửi email hướng dẫn đăng nhập OAuth (0 token tạo mới)
        end
        API-->>UI: 200 { accepted: true, message chung }
    end

    U->>UI: Mở link /reset-password?token=... (UI xóa ?token= khỏi URL)
    UI->>API: POST /api/auth/reset-password/verify { token }
    API->>DB: Kiểm tra SHA-256(token) còn hạn & chưa dùng/thu hồi
    API-->>UI: { valid: true, expiresAt }

    U->>UI: Nhập mật khẩu mới (8-64 ký tự) & Xác nhận
    UI->>API: POST /api/auth/reset-password { token, newPassword, confirmPassword }
    API->>DB: Tx: Atomic claim UPDATE used_at WHERE used_at IS NULL + Update password_hash Argon2 + Delete all user_sessions
    API-->>UI: 200 Thành công & xóa cookie phiên
```

#### C. Sequence Diagram: Đặt dịch vụ (Booking Atomic & Chống đổi giá)

```mermaid
sequenceDiagram
    autonumber
    actor U as Thành viên (USER)
    participant UI as ServiceBooking
    participant API as /api/.../availability & /api/bookings
    participant Inv as inventory.service.ts
    participant DB as MySQL (ReadCommitted Tx)

    U->>UI: Chọn ngày, giờ/số phòng/số khách
    UI->>API: GET /api/{service}/{id}/availability
    API->>Inv: hotelQuote / restaurantQuote / ticketQuote (giảm 5% BigInt nếu đã login)
    Inv-->>UI: Lựa chọn + giá + quoteToken (SHA-256)

    U->>UI: Chọn lựa chọn, nhập liên hệ & Xác nhận đặt
    UI->>API: POST /api/bookings (Idempotency-Key, expectedTotal, expectedQuote)
    API->>DB: BEGIN TRANSACTION
    API->>DB: SELECT users WHERE id = actor.id FOR UPDATE
    API->>DB: Kiểm tra (user_id, idempotency_key) trong bookings
    alt Trùng key & trùng hash
        DB-->>UI: Trả về đơn cũ (không giữ tồn lần 2)
    else Yêu cầu mới
        API->>API: Sort items theo khóa tài nguyên (chống deadlock)
        API->>Inv: holdItem(tx, item) -> FOR UPDATE room/ticket/restaurant
        Inv->>Inv: Kiểm tra sức chứa, quoteToken, tồn kho
        alt Lệch giá (quoteToken / expectedTotal)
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

#### D. Sequence Diagram: Thanh toán trực tuyến & Hoàn tiền Outbox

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

    opt Hủy đơn sau khi đã PAID (trước hạn hủy)
        U->>UI: Bấm "Hủy đơn" -> Xác nhận
        UI->>Flow: PATCH /api/bookings/{id}/cancel -> cancelAndRefund()
        Flow->>DB: Tx: Lock booking -> Hoàn tồn kho + CANCELLED + enqueueRefund(payment_refunds PENDING) -> COMMIT
        Flow->>Prov: syncBooking() -> refund() (ngoài Tx hủy)
        Prov-->>Flow: SignedEvent (SUCCEEDED hoặc FAILED)
        Flow->>DB: applyPaymentEvent() -> payment REFUNDED (hoặc giữ FAILED để retry)
        Flow-->>UI: Hiển thị trạng thái CANCELLED & hoàn tiền
    end
```

#### E. Sequence Diagram: Lập lịch trình AI (Gemini 3.1 + Fallback Engine)

```mermaid
sequenceDiagram
    autonumber
    actor U as Người dùng
    participant UI as TripPlannerWizard / Chat
    participant API as /api/trips/chat | /suggestions | /trips
    participant AI as planner-chat / planner.service
    participant Gem as gemini.ts -> Gemini v1beta
    participant DB as MySQL

    U->>UI: Gửi mô tả tự nhiên hoặc cấu hình Wizard 4 bước
    UI->>API: POST /api/trips/chat (hoặc /suggestions)
    API->>AI: Kiểm tra CSRF + enforceAiRateLimit(MySQL)
    AI->>DB: SELECT 40 HOTEL/RESTAURANT/ATTRACTION + user_favorites
    AI->>Gem: requestGeminiJson() (x-goog-api-key, gemini-3.1-flash-lite, thinkingLevel LOW, <=18s)
    alt Gemini trả JSON hợp lệ
        Gem-->>AI: JSON theo responseSchema
        AI->>AI: Zod + lọc placeId có thật DB + chống trùng giờ + tính giá từ DB
    else NO_API_KEY / 401 / 429 / 503 / Timeout / Schema lỗi
        Gem-->>AI: fallbackReason
        AI->>AI: Chạy TripMate AI Engine (chấm điểm từ khóa + Nearest-Neighbor Haversine)
    end
    AI-->>UI: Lịch trình kèm source (GEMINI | TRIPMATE_AI) & fallbackReason

    U->>UI: Chỉnh sửa & bấm "Lưu lịch trình"
    UI->>API: POST /api/trips (requestId UUID + itinerary)
    API->>DB: Tx: Lock user -> Kiểm tra [TripMate-request:uuid] -> INSERT trips, OWNER, trip_days, trip_items
    DB-->>UI: 201 Created -> Mở Chi tiết Chuyến đi (kèm bản đồ TripRouteMap)
```

### 7.5. Activity Diagram: Quy trình Đặt dịch vụ & Hủy dịch vụ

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
    TxCheck -- "Hợp lệ" --> HoldStock["Giữ tồn kho nguyên tử & Tạo đơn PENDING"] --> Created["Mở Chi tiết đơn trong Account Hub"]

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

# PHẦN 8: BIẾN MÔI TRƯỜNG, TRẠNG THÁI TRIỂN KHAI & HƯỚNG DẪN DEMO BẢO VỆ

### 8.1. Biến môi trường cần thiết (đã che toàn bộ giá trị bảo mật)

> Thực tế dự án dùng `.env` (kết nối DB) và `.env.local` (bảo mật, AI, OAuth, SMTP, Payment) — tất cả là biến server-only, không dùng `NEXT_PUBLIC_`.

```dotenv
# === 1. Kết nối Cơ sở dữ liệu MySQL (.env) ===
DATABASE_URL="mysql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DATABASE_NAME>"
DATABASE_HOST="127.0.0.1"
DATABASE_PORT="3306"
DATABASE_USER="<DB_USER>"
DATABASE_PASSWORD="<DB_PASSWORD>"
DATABASE_NAME="tripmate"

# === 2. Bảo mật Phiên & Chống CSRF (.env.local) ===
SESSION_SECRET="<SECRET_MIN_32_CHARS>"
APP_ORIGIN="http://localhost:3001"

# === 3. Cấu hình Thanh toán (.env.local — theo config/payments.env.example) ===
PAYMENT_MODE="development"
PAYMENT_PROVIDER="internal"
ALLOW_INTERNAL_PAYMENT_PROVIDER="true"
PAYMENT_SESSION_SECONDS="900"
PAYMENT_EVENT_SECRET="<PAYMENT_SECRET_MIN_32_CHARS>"

# === 4. Trợ lý AI Google Gemini (.env.local) ===
GEMINI_API_KEY="<GOOGLE_GEMINI_API_KEY>"
GEMINI_MODEL="gemini-3.1-flash-lite"

# === 5. Gửi Email SMTP Quên/Đặt lại mật khẩu (.env.local) ===
SMTP_HOST="smtp.gmail.com"
SMTP_PORT="465"
SMTP_SECURE="true"
SMTP_USER="<SMTP_ACCOUNT_EMAIL>"
SMTP_PASS="<SMTP_APP_PASSWORD>"
SMTP_FROM="TripMate <no-reply@tripmate.local>"
PASSWORD_RESET_TTL_MINUTES="15"

# === 6. Đăng nhập OAuth 2.0 (.env.local) ===
GOOGLE_CLIENT_ID="<GOOGLE_OAUTH_CLIENT_ID>"
GOOGLE_CLIENT_SECRET="<GOOGLE_OAUTH_CLIENT_SECRET>"
FACEBOOK_CLIENT_ID="<FACEBOOK_APP_ID>"
FACEBOOK_CLIENT_SECRET="<FACEBOOK_APP_SECRET>"
APPLE_CLIENT_ID=""
APPLE_TEAM_ID=""
APPLE_KEY_ID=""
APPLE_PRIVATE_KEY=""
APPLE_CLIENT_SECRET=""
```

### 8.2. Cấu hình Build & Trạng thái triển khai thực tế
- **Trạng thái triển khai:** Hệ thống hiện **đang chạy trên môi trường Local (Windows)** tại `http://localhost:3001`, **chưa Deploy lên Cloud/Production công khai** (không có `Dockerfile`, `vercel.json`, `netlify.toml`, CI/CD; repo đã gắn Git remote `https://github.com/WojinnLee/tripmate-web.git`).
- **Cấu hình [next.config.ts](../next.config.ts):** Kích hoạt `cacheComponents: true`, `partialPrefetching: true`, Turbopack `@tailwindcss/turbopack` và `images.remotePatterns` cho `commons.wikimedia.org`, `upload.wikimedia.org`.
- **Đối chiếu Dịch vụ bên ngoài tại ngày 26/11/2026:**
  - **Đã cấu hình & hoạt động thực tế:** MySQL `8.4.13` Local; **Google Gemini API** (`GEMINI_API_KEY` đã cấu hình, model `gemini-3.1-flash-lite`); **SMTP Gmail** (`smtp.gmail.com:465` SSL đã cấu hình qua `nodemailer`); **Google OAuth 2.0** & **Facebook OAuth 2.0** (đã có credentials trong `.env.local`); **Google Maps Embed & Deep Links** (không cần API key).
  - **Chưa kết nối dịch vụ thật:** **Cổng thanh toán tiền thật** (chạy `PAYMENT_PROVIDER=internal` ký HMAC nội bộ, `PAYMENT_MODE=live` bị chặn) và **Apple Sign In** (chưa có Apple Developer credentials).

### 8.3. Hướng dẫn chạy ứng dụng & Chuẩn bị môi trường Demo bảo vệ đồ án
1. **Khởi chạy đúng cổng `3001` (khớp `APP_ORIGIN=http://localhost:3001` trong `.env.local` để không bị `403 CSRF_REJECTED`):**
   ```powershell
   Set-Location D:\Projects\TripMate\tripmate-web
   npm run db:backup            # Sao lưu DB chính trước giờ bảo vệ
   npx prisma validate
   npx prisma generate
   npm run build                # Hoặc dùng npm run dev -- --port 3001
   npm run start -- --port 3001
   ```
2. **Lưu ý dữ liệu mở bán cho buổi Demo:** Hiện trên DB `tripmate` có `room_rates`/`room_inventory` (1 loại phòng) và `ticket_inventory` (1 loại vé) được cấu hình cho khoảng ngày **`2026-11-09` đến `2026-12-08`**, cùng `1` bàn nhà hàng. Trước ngày bảo vệ, cần đăng nhập `/admin` (hoặc tạo Admin mới qua `npm run admin:create`) để bổ sung giá/tồn phòng và tồn vé cho đúng ngày hiện tại.
3. **Kịch bản Demo bảo vệ gợi ý (7 bước, ~7 phút):**
   - **B1 (Tìm kiếm & Sắp xếp):** Lọc điểm đến trên `/`, đổi `Sắp xếp theo` (Giá thấp->cao, Đánh giá cao nhất, Tên A–Z), xem badge còn chỗ `Availability`.
   - **B2 (AI Gemini & Bản đồ):** Chat tự nhiên trên `/#planner` gọi thật `gemini-3.1-flash-lite`, lưu lịch trình, mở trong Account Hub xem quản lý ngày/hoạt động/ngân sách và **bản đồ lộ trình `TripRouteMap`**.
   - **B3 (Đặt dịch vụ & Giảm 5%):** Mở chi tiết khách sạn/điểm tham quan, kiểm tra phòng/vé trống (giảm 5% thành viên), đặt đơn.
   - **B4 (Thanh toán & Biên nhận):** Vào `Đơn đặt dịch vụ của tôi`, bấm *Thanh toán trực tuyến* -> *Xác nhận thanh toán* -> hiện Biên nhận `TP-...` và `CONFIRMED / PAID`.
   - **B5 (Hủy đơn & Hoàn tiền):** Hủy đơn trước hạn -> xem trước khoản hoàn 100% -> xác nhận hủy -> hoàn tồn kho + `REFUNDED`.
   - **B6 (Review, Wishlist & Bảo mật):** Lưu yêu thích, viết đánh giá gắn `Đã đặt qua TripMate`, demo Đổi mật khẩu hoặc Quên mật khẩu gửi mail thật qua `smtp.gmail.com`.
   - **B7 (Admin `/admin`):** Xem Dashboard KPI, CRUD Địa điểm/Phòng/Giá/Tồn, duyệt Booking và ẩn/hiện Review.
