# BÁO CÁO TRIỂN KHAI 3 CHỨC NĂNG CÒN THIẾU TRIPMATE

**Ngày hoàn thành:** 25/11/2026  
**Phiên bản hệ thống:** `tripmate-web` v0.1.0  
**Phạm vi triển khai:**
- **TC-A10 – Đổi mật khẩu (Change Password)**
- **TC-A11 – Quên mật khẩu / Đặt lại mật khẩu (Forgot Password / Reset Password)**
- **TC-B08 – Sắp xếp kết quả tìm kiếm (Search Sorting)**

---

## 1. Tổng quan 3 chức năng đã triển khai

1. **TC-A10 – Đổi mật khẩu (`Change Password`):**
   - Tích hợp đầy đủ khu vực **Cài đặt & Bảo mật** trong menu tài khoản và liên kết **Đổi mật khẩu** tại trang **Thông tin cá nhân**.
   - Hỗ trợ hiện/ẩn mật khẩu cho cả 3 ô nhập, thanh đo độ mạnh mật khẩu theo thời gian thực (`Yếu` / `Trung bình` / `Khá` / `Mạnh`), danh sách 5 tiêu chí chính sách mật khẩu, kiểm tra hợp lệ phía client lẫn backend Zod `strictObject`, xác minh mật khẩu hiện tại bằng `@node-rs/argon2`, ghi nhận `password_changed_at`, xoay vòng session hiện tại và thu hồi toàn bộ session cũ trong cùng transaction.
   - Tài khoản đăng nhập qua OAuth chưa thiết lập mật khẩu (`has_password = false`) được nhận diện đúng và hướng dẫn tiếp tục đăng nhập qua Google/Facebook thay vì hiển thị form đổi mật khẩu sai ngữ cảnh.

2. **TC-A11 – Quên mật khẩu / Đặt lại mật khẩu (`Forgot Password / Reset Password`):**
   - Bổ sung liên kết **Quên mật khẩu?** tại luồng đăng nhập (`AuthEntry`), trang yêu cầu khôi phục [/forgot-password](file:///d:/Projects/TripMate/tripmate-web/src/app/forgot-password/page.tsx) và trang xác minh/đặt lại mật khẩu [/reset-password](file:///d:/Projects/TripMate/tripmate-web/src/app/reset-password/page.tsx).
   - Tích hợp gửi email SMTP thực tế qua `nodemailer` ([mail.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/mail.ts)) với mẫu email HTML & text đồng bộ thương hiệu TripMate.
   - Token khôi phục sinh bằng `randomBytes(32).toString("base64url")` (256-bit CSPRNG), chỉ lưu SHA-256 `token_hash` trong bảng `password_reset_tokens`, hiệu lực mặc định 20 phút (cấu hình trong khoảng 15–30 phút), dùng 1 lần (`updateMany` nguyên tử chống race condition), thu hồi token cũ khi tạo yêu cầu mới, hủy mọi session cũ sau khi đặt lại mật khẩu và phản hồi đồng nhất chống user enumeration.
   - Tài khoản OAuth-only (`has_password = false`) không tạo token đặt lại mật khẩu mà gửi email hướng dẫn đăng nhập qua nhà cung cấp OAuth tương ứng (giữ nguyên thông báo API chung).

3. **TC-B08 – Sắp xếp kết quả tìm kiếm (`Search Sorting`):**
   - Bổ sung dropdown **Sắp xếp theo** trên giao diện tìm kiếm ([catalog.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/catalog.tsx)) với 6 tùy chọn chuẩn hóa: `recommended` (Đề xuất), `price_asc` (Giá thấp đến cao), `price_desc` (Giá cao đến thấp), `rating_desc` (Đánh giá cao nhất), `name_asc` (Tên A–Z), `newest` (Mới nhất).
   - Toàn bộ logic sắp xếp và phân trang được thực thi phía backend MySQL trong [place.service.ts](file:///d:/Projects/TripMate/tripmate-web/src/services/place.service.ts) trên cả 3 nhóm dịch vụ (`hotels`, `restaurants`, `attractions`) và endpoint tổng hợp `/api/places`.
   - Đổi tiêu chí sắp xếp tự động đưa về `page=1`, giữ nguyên từ khóa, điểm đến, hạng sao và các tham số tìm kiếm khác.

---

## 2. Danh sách file đã thêm mới và chỉnh sửa

### File thêm mới
- **Database Migration:**
  - [migration.sql](file:///d:/Projects/TripMate/tripmate-web/prisma/migrations/202611250002_password_security/migration.sql)
- **Backend Libraries & API Routes:**
  - [password-policy.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/password-policy.ts)
  - [mail.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/mail.ts)
  - [route.ts](file:///d:/Projects/TripMate/tripmate-web/src/app/api/auth/change-password/route.ts) (`POST /api/auth/change-password`)
  - [route.ts](file:///d:/Projects/TripMate/tripmate-web/src/app/api/auth/forgot-password/route.ts) (`POST /api/auth/forgot-password`)
  - [route.ts](file:///d:/Projects/TripMate/tripmate-web/src/app/api/auth/reset-password/verify/route.ts) (`POST /api/auth/reset-password/verify`)
  - [route.ts](file:///d:/Projects/TripMate/tripmate-web/src/app/api/auth/reset-password/route.ts) (`POST /api/auth/reset-password`)
- **Frontend Components & Pages:**
  - [password-fields.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/password-fields.tsx)
  - [account-security.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/account-security.tsx)
  - [forgot-password-form.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/forgot-password-form.tsx)
  - [page.tsx](file:///d:/Projects/TripMate/tripmate-web/src/app/forgot-password/page.tsx)
  - [reset-password-form.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/reset-password-form.tsx)
  - [page.tsx](file:///d:/Projects/TripMate/tripmate-web/src/app/reset-password/page.tsx)
- **Test Suites & Screenshots:**
  - [test-change-password.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-change-password.mjs)
  - [test-forgot-password.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-forgot-password.mjs)
  - [test-search-sorting.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-search-sorting.mjs)
  - [test-features-ui.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-features-ui.mjs)
  - 12 ảnh chụp responsive trong [docs/testing/screenshots/](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots)

### File chỉnh sửa
- [package.json](file:///d:/Projects/TripMate/tripmate-web/package.json) & [package-lock.json](file:///d:/Projects/TripMate/tripmate-web/package-lock.json) (thêm `nodemailer`, `@types/nodemailer`)
- [schema.prisma](file:///d:/Projects/TripMate/tripmate-web/prisma/schema.prisma)
- [test-migrations.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-migrations.mjs)
- [session.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/auth/session.ts)
- [oauth.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/auth/oauth.ts)
- [business.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/validations/business.ts)
- [auth.service.ts](file:///d:/Projects/TripMate/tripmate-web/src/services/auth.service.ts)
- [business-handlers.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/api/business-handlers.ts)
- [place.service.ts](file:///d:/Projects/TripMate/tripmate-web/src/services/place.service.ts)
- [place-handlers.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/api/place-handlers.ts)
- [icon.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/ui/icon.tsx)
- [session-provider.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/session-provider.tsx)
- [auth-entry.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/auth-entry.tsx)
- [account-menu.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/account-menu.tsx)
- [account-menu.css](file:///d:/Projects/TripMate/tripmate-web/src/components/account-menu.css)
- [place-card.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/place-card.tsx)
- [catalog.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/catalog.tsx)
- [globals.css](file:///d:/Projects/TripMate/tripmate-web/src/app/globals.css)
- [TEST_CASES.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/TEST_CASES.md) & [TEST_RESULTS.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/TEST_RESULTS.md)

---

## 3. Mô tả API mới và API đã cập nhật

| Endpoint | Method | Quyền | Request | Response / Hành vi |
|---|---|---|---|---|
| `/api/auth/change-password` | `POST` | `user` (Cookie session + CSRF) | `{ currentPassword, newPassword, confirmPassword }` | Xác minh `currentPassword`, kiểm tra chính sách mật khẩu & khác mật khẩu cũ, hash Argon2id, cập nhật `password_changed_at`, xoay vòng session hiện tại và xóa toàn bộ session cũ (`{ changed, passwordChangedAt, sessionsRotated }`). |
| `/api/auth/forgot-password` | `POST` | `public` (+ CSRF) | `{ email }` | Kiểm tra cấu hình SMTP (503 nếu chưa cấu hình), rate-limit theo IP & email chuẩn hóa, gửi email reset thật (hoặc email hướng dẫn OAuth nếu `has_password = false`), luôn trả `{ accepted: true, message }` chung. |
| `/api/auth/reset-password/verify` | `POST` | `public` (+ CSRF) | `{ token }` | Hash SHA-256 để tra cứu token còn hạn, chưa dùng (`used_at IS NULL`) và chưa thu hồi (`revoked_at IS NULL`). Trả `{ valid: true, expiresAt }` hoặc 400 `INVALID_OR_EXPIRED_TOKEN`. |
| `/api/auth/reset-password` | `POST` | `public` (+ CSRF) | `{ token, newPassword, confirmPassword }` | Kiểm tra & claim token nguyên tử (`used_at = now`), thu hồi token dự phòng khác, cập nhật `password_hash`, `password_changed_at`, xóa toàn bộ `user_sessions`, xóa cookie phiên hiện tại. |
| `/api/places`, `/api/hotels`, `/api/restaurants`, `/api/attractions` | `GET` | `public` | Thêm query param `sort` (`recommended`, `price_asc`, `price_desc`, `rating_desc`, `name_asc`, `newest`) | Whitelist `sort` (400 nếu sai/lặp); mặc định giữ `p.id ASC` khi không truyền `sort` để tương thích ngược; trả thêm `representative_price` (`number \| null`). |
| `/api/users/me`, `/api/auth/login`, `/api/auth/me` | `GET`/`POST`/`PATCH` | `user`/`public` | Không đổi | Bổ sung `hasPassword`, `passwordChangedAt`, `oauthProviders` vào serialized profile (tuyệt đối không trả `password_hash`). |

---

## 4. Thay đổi Database và kiểm thử Migration

### Thay đổi Schema (`prisma/schema.prisma` & `202611250002_password_security`)
- **Bảng `users` (bổ sung 2 cột, không xóa/sửa cột cũ):**
  - `has_password BOOLEAN NOT NULL DEFAULT true`
  - `password_changed_at DATETIME(3) NULL`
- **Bảng mới `password_reset_tokens`:**
  - `id INT AUTO_INCREMENT PRIMARY KEY`
  - `user_id INT NOT NULL` (FK `fk_password_reset_user` → `users.id ON DELETE CASCADE`)
  - `token_hash CHAR(64) NOT NULL` (`UNIQUE uq_password_reset_token_hash`)
  - `expires_at DATETIME(3) NOT NULL` (`INDEX ix_password_reset_expires`)
  - `used_at DATETIME(3) NULL`, `revoked_at DATETIME(3) NULL`, `requested_ip VARCHAR(64) NULL`
  - `created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)` (`INDEX ix_password_reset_user_created`)

### Kết quả kiểm thử Migration
1. **Trên DB trống (`npm run test:migrations` → `tripmate_test_1795602384464`):**
   - Áp dụng lần lượt toàn bộ 6 migrations (`0_v1_baseline` → `202611250002_password_security`).
   - `prisma migrate diff --exit-code` → `No difference detected.`
   - `prisma migrate status` → `6 migrations found in prisma/migrations — Database schema is up to date!`
   - Đủ **44 base tables** (**43 bảng ứng dụng** + `_prisma_migrations`), đủ 10 cột bổ sung trên `users`, đủ bảng `password_reset_tokens`.
2. **Trên bản sao dữ liệu (`tripmate_test_1795600770485`):**
   - Migration bổ sung chạy thành công, dữ liệu gốc không mất, toàn bộ bảng V1 giữ nguyên SHA-256.
3. **Trên database chính `tripmate`:**
   - Thực hiện `prisma migrate resolve --applied 202611250001_engagement_oauth_profile` và `prisma migrate deploy` (chỉ chạy `202611250002_password_security`).
   - `npm run db:verify-v1`: **PASS** (14/14 bảng danh mục V1 giữ nguyên số dòng và SHA-256).
   - Toàn bộ 4 tài khoản hiện có trên `tripmate` giữ nguyên dữ liệu với `has_password = 1`.

---

## 5. Quy tắc nghiệp vụ đã triển khai

- **Chính sách mật khẩu mới (Change Password & Reset Password):** Độ dài `8–64` ký tự, bắt buộc ít nhất 1 chữ hoa (`A–Z`), 1 chữ thường (`a–z`), 1 chữ số (`0–9`), không chứa khoảng trắng. (`registerSchema` giữ nguyên quy tắc cũ `8–12` ký tự để không phá vỡ luồng kiểm thử đăng ký hiện tại).
- **Đổi mật khẩu (`TC-A10`):** Bắt buộc đăng nhập, xác minh `currentPassword` đúng, từ chối trùng `currentPassword`, từ chối tài khoản OAuth-only (`has_password = false`), không nhận `userId`/`email` từ payload client (`strictObject`), cập nhật `password_changed_at`, xoay vòng session hiện tại và thu hồi tất cả session khác của user.
- **Quên / Đặt lại mật khẩu (`TC-A11`):**
  - Thời hạn token mặc định `20 phút` (ràng buộc an toàn `15–30` phút qua `PASSWORD_RESET_TTL_MINUTES`).
  - Tạo token mới tự động thu hồi (`revoked_at`) mọi token chưa dùng trước đó của user.
  - Nếu gửi SMTP thất bại, xóa token vừa tạo và trả `503 EMAIL_DELIVERY_FAILED` (không giả lập thành công).
  - Đặt lại mật khẩu thành công đánh dấu `used_at`, thu hồi các token khác, xóa toàn bộ `user_sessions` và xóa cookie phiên hiện tại.
- **Sắp xếp tìm kiếm (`TC-B08`):**
  - **Giá đại diện:** Khách sạn dùng `COALESCE(MIN(room_rates.price >= 0 từ hôm nay VN), MIN(room_rates.price >= 0 bất kỳ), MIN(room_types.reference_price >= 0))`; Nhà hàng dùng `restaurant_details.average_cost_per_person >= 0`; Điểm tham quan dùng `COALESCE(MIN(ticket_types.price ACTIVE >= 0), attraction_details.ticket_price >= 0)`. Giá `NULL`/không hợp lệ luôn xếp cuối ở cả `price_asc` và `price_desc`.
  - **Đánh giá cao nhất (`rating_desc`):** Lấy `AVG(place_reviews.rating)` khi có review `VISIBLE`, fallback `places.source_rating` nếu có; áp dụng Bayesian smoothing `((rating * n) + (3.5 * 3)) / (n + 3)` để tránh địa điểm có 1 lượt đánh giá 5.0 vượt lên trên địa điểm có nhiều lượt đánh giá thực chất lượng cao; địa điểm chưa có đánh giá giữ `NULL` và luôn xếp sau nhóm có đánh giá.
  - **Tên A–Z (`name_asc`):** Dùng collation `utf8mb4_vi_0900_ai_ci` của MySQL 8.4 hỗ trợ chuẩn bảng chữ cái tiếng Việt có dấu.
  - **Mới nhất (`newest`):** `ORDER BY p.crawled_at DESC, p.id DESC`.
  - **Đề xuất (`recommended`):** Ưu tiên `bayesian_score DESC`, `effective_review_count DESC`, `star_rating DESC`, có ảnh đại diện (`has_image DESC`), `p.id ASC`.

---

## 6. Các biện pháp bảo mật

1. **Mã hóa mật khẩu & Token:** Mật khẩu băm bằng `@node-rs/argon2` (`memoryCost: 19456, timeCost: 2, parallelism: 1`); token khôi phục 256-bit băm bằng SHA-256 trước khi lưu DB; không lưu và không ghi token thô, URL chứa token, `password_hash` hay thông tin SMTP vào log hoặc API response.
2. **Bảo vệ URL phía Client:** Trang [/reset-password](file:///d:/Projects/TripMate/tripmate-web/src/components/reset-password-form.tsx) xóa tham số `?token=` khỏi thanh địa chỉ ngay khi mount (`window.history.replaceState`) để hạn chế rò rỉ qua browser history / Referer.
3. **Chống Brute-force & Spam (Rate Limiting DB-backed):**
   - `change-password`: 200/15 phút (global), 60/15 phút (IP), 5/15 phút (user ID).
   - `forgot-password`: 200/15 phút (global), 15/15 phút (IP), 3/15 phút (email đã chuẩn hóa).
   - `reset-password/verify`: 40/15 phút (IP); `reset-password`: 20/15 phút (IP).
4. **Chống User Enumeration & OAuth Safety:** Tài khoản không tồn tại, bị khóa hoặc OAuth-only đều nhận cùng HTTP `200` và thông điệp chung tại `/api/auth/forgot-password`; hàm `login()` luôn chạy Argon2 verify với `dummyHash` cho tài khoản không tồn tại hoặc `has_password = false`.
5. **Chống Race Condition, CSRF, SQL Injection & Mass Assignment:**
   - Claim token bằng `UPDATE ... WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()` kiểm tra `count === 1`.
   - Mọi route ghi dùng `endpoint()` kiểm tra `Origin` + `X-TripMate-CSRF: 1` + `Sec-Fetch-Site` và Zod `strictObject`.
   - Sắp xếp whitelist `PLACE_SORT_VALUES` qua `switch` tĩnh sang `Prisma.sql`, tuyệt đối không nối chuỗi người dùng vào SQL.

---

## 7. Kết quả kiểm thử từng Test Case

### TC-A10 – Đổi mật khẩu (`scripts/test-change-password.mjs`: **10/10 PASS**)
| STT | Kịch bản kiểm thử | Kết quả |
|---|---|---|
| 1 | Người dùng đăng nhập đổi mật khẩu thành công, đăng nhập bằng mật khẩu mới OK, mật khẩu cũ bị từ chối (401) | **PASS** |
| 2 | Nhập sai mật khẩu hiện tại → `400 INVALID_CURRENT_PASSWORD` | **PASS** |
| 3 | Mật khẩu mới yếu / sai chính sách (ngắn, thiếu hoa, thiếu thường, thiếu số, có khoảng trắng) → `400` | **PASS** |
| 4 | Xác nhận mật khẩu không trùng → `400` | **PASS** |
| 5 | Mật khẩu mới trùng mật khẩu hiện tại → `400` | **PASS** |
| 6 | Chưa đăng nhập gọi API → `401 UNAUTHENTICATED` | **PASS** |
| 7 | Gửi `userId` của tài khoản khác trong payload → `400`, tài khoản khác không bị đổi | **PASS** |
| 8 | Xử lý session cũ: cookie trước khi đổi & cookie thiết bị khác đều bị thu hồi (`401`), cookie xoay vòng mới hoạt động (`200`), ghi `password_changed_at` | **PASS** |
| 9 | Request liên tiếp vượt ngưỡng (lần 6) → `429 RATE_LIMITED` | **PASS** |
| 10 | Không trả `password_hash`/`token_hash`, kiểm tra CSRF (`403`), tài khoản OAuth-only bị từ chối `400 OAUTH_ONLY_ACCOUNT` | **PASS** |

### TC-A11 – Quên mật khẩu / Đặt lại mật khẩu (`scripts/test-forgot-password.mjs`: **11/11 PASS** trên SMTP TCP thực tế)
| STT | Kịch bản kiểm thử | Kết quả |
|---|---|---|
| 1 | Email đã đăng ký nhận email SMTP thực tế có thương hiệu TripMate, thời hạn 20 phút, URL `/reset-password?token=...` | **PASS** |
| 2 | Email không tồn tại trả về cùng thông báo chung và gửi 0 email | **PASS** |
| 3 | Token hợp lệ xác minh (200) và đặt lại mật khẩu thành công; đăng nhập được bằng mật khẩu mới | **PASS** |
| 4 | Token hết hạn bị từ chối (`400`) ở cả verify và reset | **PASS** |
| 5 | Token đã dùng không thể tái sử dụng (`400`), kiểm tra luôn race 2 request song song (`[200, 400]`) | **PASS** |
| 6 | Token giả mạo / sai định dạng bị từ chối (`400`) | **PASS** |
| 7 | Hai yêu cầu liên tiếp thu hồi token #1 (`400`), chỉ token #2 hợp lệ (`200`) | **PASS** |
| 8 | Rate limit theo email chuẩn hóa (lần 4) trả `429 RATE_LIMITED` | **PASS** |
| 9 | Lỗi SMTP (451) trả `503 EMAIL_DELIVERY_FAILED` và xóa token chưa dùng khỏi DB (không giả thành công) | **PASS** |
| 10 | Tài khoản OAuth-only (`has_password=false`) nhận email hướng dẫn Google và 0 token được tạo; tài khoản hybrid giữ nguyên liên kết OAuth | **PASS** |
| 11 | Session cũ bị thu hồi (`401`) sau khi đặt lại mật khẩu | **PASS** |
| 12 | DB chỉ lưu SHA-256 `token_hash` 64 ký tự, 0 token/URL plaintext xuất hiện trong log server; khi thiếu `SMTP_HOST` trả `503 EMAIL_SERVICE_UNAVAILABLE` | **PASS** |

### TC-B08 – Sắp xếp kết quả tìm kiếm (`scripts/test-search-sorting.mjs`: **24/24 PASS**)
Kiểm tra độc lập trên **Khách sạn**, **Nhà hàng**, **Điểm tham quan** và `/api/places`:
- `price_asc` và `price_desc` đơn điệu qua nhiều trang kèm tie-breaker `p.id ASC` (**PASS** cho cả 3 loại dịch vụ).
- `rating_desc` tính Bayesian damping (5 review TB 4.8 xếp trên 1 review 5.0) và địa điểm chưa có đánh giá xếp cuối với `review_average: null` (**PASS**).
- `name_asc` khớp 100% collation tiếng Việt `utf8mb4_vi_0900_ai_ci` (**PASS** cho cả 3 loại).
- `newest` khớp `crawled_at DESC, id DESC` (**PASS** cho cả 3 loại).
- `recommended` ổn định và giữ mặc định `id ASC` khi không truyền `sort` (**PASS** cho cả 3 loại).
- Kết hợp `sort` với `search`, `destinationId`, `stars`, `categoryId` và phân trang nhiều trang không trùng/đảo thứ tự (**PASS**).
- Bản ghi giá `NULL` luôn xếp cuối ở cả `price_asc` lẫn `price_desc` (**PASS** cho cả 3 loại).
- Tham số `sort` không hợp lệ / SQLi / trùng lặp → `400 INVALID_INPUT`; tìm kiếm rỗng → `200 data: []` (**PASS**).

---

## 8. Kết quả kiểm thử hồi quy toàn hệ thống

| Bộ kiểm thử / Kiểm tra | Kết quả sau chỉnh sửa cuối cùng |
|---|---|
| `npx tsc --noEmit` | **PASS** (0 lỗi) |
| `npm run lint` | **PASS** (0 lỗi, 0 cảnh báo) |
| `npx prisma validate` | **PASS** |
| `npm run build` | **PASS** (Next.js 16.4.6 Turbopack, đủ tất cả page & API routes mới) |
| `npm run test:migrations` | **PASS** (6 migrations, 43 bảng ứng dụng / 44 base tables, 0 drift) |
| `node scripts/test-change-password.mjs` | **PASS** (**10/10 PASS**) |
| `node scripts/test-forgot-password.mjs` | **PASS** (**11/11 PASS**) |
| `node scripts/test-search-sorting.mjs` | **PASS** (**24/24 PASS**) |
| `node scripts/test-features-ui.mjs` | **PASS** (**21/21 PASS**, 0px tràn ngang, 0 lỗi console trên 1440/768/390) |
| `npm run test:api` (chạy trong `test:business`) | **PASS** (**109 PASS, 3 NOT RUN**, 0 FAIL) |
| `npm run test:business` | **PASS** (**92/92 PASS**, 0 FAIL) |
| `npm run test:booking` | **PASS** (**15/15 PASS**, 0 FAIL) |
| `npm run test:payment` | **PASS** (**16/16 PASS**, 0 FAIL) |
| `npm run test:ai` | **PASS** (**35/35 PASS** ở lượt chạy xác minh hoàn chỉnh với `GEMINI_API_KEY` lẫn fallback/protocol mock; ghi nhận 2 lần chạy live trước đó gặp fallback an toàn `TRIPMATE_AI` ở bước UI do dịch vụ Gemini bên ngoài) |
| `npm run test:homepage` | **PASS** (**66/66 PASS**, 0 FAIL) |
| `npm run test:disconnect` | **PASS** (**10/10 PASS**, 0 FAIL) |
| `npm run db:verify-v1` | **PASS** (14/14 bảng V1 giữ nguyên 100% số dòng và SHA-256 trên `tripmate`) |

---

## 9. Ảnh chụp giao diện Desktop (`1440×900`), Tablet (`768×1024`) và Mobile (`390×844`)

Tất cả ảnh được chụp tự động từ bản production build (`next start`) qua Chrome CDP trong [test-features-ui.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-features-ui.mjs), xác nhận `scrollWidth === innerWidth` (`0px` tràn ngang) và `0` lỗi runtime console:

### TC-A10 – Cài đặt bảo mật & Đổi mật khẩu
- Desktop `1440×900`: [account-security-1440.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/account-security-1440.png)
- Tablet `768×1024`: [account-security-768.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/account-security-768.png)
- Mobile `390×844`: [account-security-390.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/account-security-390.png)

### TC-A11 – Quên mật khẩu & Đặt lại mật khẩu
- Quên mật khẩu (`1440 / 768 / 390`): [forgot-password-1440.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/forgot-password-1440.png), [forgot-password-768.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/forgot-password-768.png), [forgot-password-390.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/forgot-password-390.png)
- Đặt lại mật khẩu (`1440 / 768 / 390`): [reset-password-1440.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/reset-password-1440.png), [reset-password-768.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/reset-password-768.png), [reset-password-390.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/reset-password-390.png)

### TC-B08 – Sắp xếp kết quả tìm kiếm
- Desktop `1440×900`: [search-sorting-1440.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/search-sorting-1440.png)
- Tablet `768×1024`: [search-sorting-768.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/search-sorting-768.png)
- Mobile `390×844`: [search-sorting-390.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/search-sorting-390.png)

---

## 10. Các biến môi trường mới cần cấu hình

Để tính năng gửi email khôi phục mật khẩu (TC-A11) hoạt động với máy chủ SMTP thực tế trên môi trường triển khai (`.env.local`), cần cấu hình các biến sau:

| Biến môi trường | Bắt buộc | Mặc định | Mô tả |
|---|---|---|---|
| `SMTP_HOST` | Có | — | Hostname máy chủ SMTP (ví dụ `smtp.gmail.com` hoặc SMTP relay). |
| `SMTP_PORT` | Khuyến nghị | `587` | Cổng SMTP (`587` cho STARTTLS, `465` cho SMTPS). |
| `SMTP_SECURE` | Khuyến nghị | `false` | Đặt `"true"` nếu dùng TLS trực tiếp trên cổng `465`, ngược lại `"false"`. |
| `SMTP_USER` | Tùy SMTP | — | Tên đăng nhập SMTP (bắt buộc kèm `SMTP_PASS` nếu server yêu cầu xác thực). |
| `SMTP_PASS` | Tùy SMTP | — | Mật khẩu hoặc App Password SMTP (không bao giờ lưu vào source code). |
| `SMTP_FROM` | Có (nếu không có `SMTP_USER`) | `SMTP_USER` | Địa chỉ người gửi hiển thị (ví dụ `TripMate <no-reply@tripmate.vn>`). |
| `SMTP_REJECT_UNAUTHORIZED` | Tùy chọn | `true` | Đặt `"false"` chỉ khi dùng chứng chỉ tự ký nội bộ. |
| `PASSWORD_RESET_TTL_MINUTES` | Tùy chọn | `20` | Thời hạn hiệu lực link đặt lại mật khẩu (tự động giới hạn trong `15–30` phút). |

---

## 11. Các chức năng / cấu hình phụ thuộc ngoài và lý do

1. **Thông tin SMTP live trong `.env.local`:** File `.env.local` hiện tại chưa chứa thông tin tài khoản SMTP bên ngoài (`SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM`). Do đó, luồng gửi email thực tế đã được triển khai đầy đủ bằng `nodemailer` và kiểm chứng end-to-end qua **máy chủ SMTP TCP nội bộ** trong `test-forgot-password.mjs` và `test-features-ui.mjs`; khi chưa có biến môi trường SMTP, hệ thống trả về `503 EMAIL_SERVICE_UNAVAILABLE` an toàn thay vì giả lập thành công.
2. **Các mục ngoài phạm vi nhiệm vụ (giữ nguyên trạng thái từ báo cáo trước):**
   - E2E Google/Facebook OAuth live trên trình duyệt thật (cần xác thực tương tác/2FA bên thứ 3) và Apple Sign-In (thiếu credentials Apple).
   - `BUG-004` (`effect <=3.22.0` trong chuỗi CLI `prisma@7.10.1`) vẫn đang theo dõi bản Prisma stable tiếp theo.

---

## 12. Đánh giá mức độ hoàn thiện & Tiêu chí nghiệm thu

- [x] **TC-A10** hoạt động đầy đủ từ giao diện đến backend (`10/10` test API/bảo mật + UI 1440/768/390 PASS).
- [x] **TC-A11** hoạt động đầy đủ từ giao diện đến backend, gửi email SMTP thực tế qua `nodemailer` và xác minh token an toàn (`11/11` test API/SMTP/bảo mật + UI 1440/768/390 PASS).
- [x] **TC-B08** sắp xếp chính xác phía backend cho cả 3 nhóm dịch vụ và `/api/places` (`24/24` test API + UI 1440/768/390 PASS).
- [x] Không có lỗi bảo mật nghiêm trọng; không rò rỉ token/password hash/secret.
- [x] Không ảnh hưởng đến OAuth, session, phân quyền User/Admin, booking, payment và AI Travel Planner.
- [x] Không mất dữ liệu database `tripmate`; `npm run db:verify-v1` PASS (`14/14` bảng V1 giữ nguyên SHA-256).
- [x] Migration `202611250002_password_security` đã được kiểm thử trên DB trống, DB bản sao cô lập và áp dụng bổ sung an toàn lên `tripmate`.
- [x] `tsc --noEmit`, `npm run lint`, `npx prisma validate`, `npm run build` và toàn bộ các bộ kiểm thử hồi quy đều **PASS**.
- [x] Đã cập nhật [TEST_CASES.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/TEST_CASES.md), [TEST_RESULTS.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/TEST_RESULTS.md) và lập báo cáo [FEATURE_IMPLEMENTATION_REPORT.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/FEATURE_IMPLEMENTATION_REPORT.md).
