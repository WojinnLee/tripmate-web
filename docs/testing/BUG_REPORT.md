# BÁO CÁO LỖI PHÁT HIỆN VÀ KHẮC PHỤC (BUG REPORT)

**Tổng số vấn đề ghi nhận:** 5 (`HIGH`: 1, `MEDIUM`: 1, `LOW`: 3)  
- **Đã sửa và kiểm chứng lại (FIXED):** 4 (`BUG-001`, `BUG-002` trên DB kiểm thử cô lập, `BUG-003`, `BUG-005`)  
- **Đã đánh giá / theo dõi (EVALUATED / OPEN):** 1 (`BUG-004` – phụ thuộc CLI Prisma `effect`)  

*(Chi tiết đợt khắc phục và kiểm thử hồi quy xem thêm tại [POST_FIX_REPORT.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/POST_FIX_REPORT.md)).*

---

## BUG-001: Reflected XSS tại trang HTML OAuth Callback (`error_description`)

1. **Mã lỗi:** `BUG-001` (Mức độ: **HIGH** – Bảo mật)
2. **Nhóm chức năng:** A. Tài khoản & xác thực / J. Bảo mật
3. **Mô tả lỗi:** Khi nhà cung cấp OAuth (hoặc kẻ tấn công giả lập liên kết callback) trả về tham số `error` khác `access_denied` (ví dụ `error=server_error`) kèm `error_description` chứa chuỗi `</script><script>alert(1)</script>`, hàm `renderOAuthCallbackHtml` đưa thẳng chuỗi `JSON.stringify(...)` vào bên trong thẻ `<script>` mà không escape ký tự `<`, `>`, `&`, cho phép thoát khỏi thẻ `<script>` và thực thi mã JavaScript phản xạ (Reflected XSS).
4. **Các bước tái hiện:**
   1. Gửi `GET /api/auth/oauth/google/callback?error=server_error&error_description=%3C%2Fscript%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E`.
   2. Kiểm tra nội dung HTML trả về.
5. **Kết quả mong đợi:** Tất cả dữ liệu nhúng vào HTML và `<script>` phải được escape (`\u003c`, `\u003e`, `&lt;`, `&gt;`), tuyệt đối không xuất hiện thẻ `<script>` thô do người dùng kiểm soát.
6. **Kết quả thực tế (trước khi sửa):** `qa-api-security.mjs` `[QA-A04]` phát hiện chuỗi `</script><script>alert(1)</script>` xuất hiện nguyên văn trong HTML response (`var data = {"type":"tripmate:oauth-result",...}</script><script>alert(1)</script>...`). Ngoài ra thuộc tính `href=${safeRedirectUrl}` cũng thiếu HTML-attribute escaping đầy đủ.
7. **Nguyên nhân:** `JSON.stringify` chuẩn của JavaScript không escape `<`, `>`, `&`, và phần render `<a href=${safeRedirectUrl}>` chỉ escape `<`, `>` ở `<p>` mà bỏ qua `href` và inline `<script>`.
8. **File và vị trí code liên quan:**
   - [src/lib/auth/oauth.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/auth/oauth.ts#L705-L805)
   - [src/app/api/auth/oauth/[provider]/callback/route.ts](file:///d:/Projects/TripMate/tripmate-web/src/app/api/auth/oauth/[provider]/callback/route.ts#L56-L60)
9. **Cách khắc phục:**
   - Thêm hàm `escapeHtml()` (escape `&`, `<`, `>`, `"`, `'`) cho `<title>`, `<h1>`, `<p>`, và thuộc tính `href="..."`.
   - Thêm hàm `safeJsonForScript()` thay thế `<`, `>`, `&`, `\u2028`, `\u2029` bằng chuỗi unicode escape `\u003c`, `\u003e`, `\u0026` cho mọi JSON nhúng trong `<script>`.
   - Giới hạn độ dài `params.errorDescription` tối đa 200 ký tự tại callback route.
10. **Trạng thái sau khi sửa:** **FIXED & VERIFIED** (`tsc`, `eslint`, `next build` PASS; chạy lại `qa-api-security.mjs` `[QA-A04]` -> **PASS**).

---

## BUG-002: Lệch đồng bộ Migration Prisma (`prisma/migrations` vs `prisma/schema.prisma`)

1. **Mã lỗi:** `BUG-002` (Mức độ: **MEDIUM** – Hạ tầng DB / Triển khai)
2. **Nhóm chức năng:** J. Kỹ thuật & Migration
3. **Mô tả lỗi:** Khi chạy `npm run test:migrations` trên một MySQL database trống hoàn toàn, `prisma migrate deploy` chỉ tạo đến migration `202611050001_payment_flow` (35 bảng), thiếu 3 bảng (`user_favorites`, `place_reviews`, `user_oauth_accounts`) và 8 cột mới trên bảng `users` (`address`, `date_of_birth`, `display_name`, `gender`, `nationality`, `passport_country`, `passport_expiry`, `passport_number`) đang có trong `prisma/schema.prisma` và đang tồn tại thực tế trên `tripmate` & `tripmate_test_1795547738399`.
4. **Các bước tái hiện:** Chạy `npm run test:migrations`.
5. **Kết quả mong đợi:** `prisma migrate deploy` tái tạo đầy đủ 42 bảng khớp 100% `prisma/schema.prisma`, `prisma migrate diff --exit-code` trả 0.
6. **Kết quả thực tế:** `test:migrations` thoát mã 1 với lỗi drift (`[+] Added tables: user_favorites, place_reviews, user_oauth_accounts` và `[+] Added column` trên `users`).
7. **Nguyên nhân:** Các bảng/cột của giai đoạn Engagement & OAuth/Profile được đồng bộ trực tiếp vào DB (qua `db push` hoặc SQL thủ công) nhưng chưa tạo thư mục migration tương ứng trong `prisma/migrations/`. Ngoài ra `scripts/test-migrations.mjs` dòng 22 đang hardcode kiểm tra `Number(tables.n) !== 35`.
8. **File và vị trí code liên quan:**
   - [prisma/migrations](file:///d:/Projects/TripMate/tripmate-web/prisma/migrations)
   - [prisma/schema.prisma](file:///d:/Projects/TripMate/tripmate-web/prisma/schema.prisma#L286-L358)
   - [scripts/test-migrations.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-migrations.mjs#L16-L24)
9. **Cách khắc phục đề xuất (không chạy phá DB):** Tạo file SQL migration mới (ví dụ `202611250001_engagement_oauth_profile`) bằng `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, kiểm duyệt thủ công, sau đó đánh dấu đã áp dụng trên DB hiện tại bằng `prisma migrate resolve --applied` và cập nhật số lượng bảng mong đợi trong `scripts/test-migrations.mjs` lên 42. *(Không thực hiện trong đợt kiểm thử này để tuân thủ quy tắc an toàn không sửa cấu trúc migration/DB chính).*
10. **Trạng thái sau khi sửa:** **FIXED & VERIFIED (trên DB kiểm thử cô lập)** — Đã tạo [202611250001_engagement_oauth_profile/migration.sql](file:///d:/Projects/TripMate/tripmate-web/prisma/migrations/202611250001_engagement_oauth_profile/migration.sql) (chỉ bổ sung `ALTER TABLE`/`CREATE TABLE`, không `DROP`) và cập nhật [scripts/test-migrations.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-migrations.mjs). Chạy lại `npm run test:migrations` trên DB mới `tripmate_test_1795554627292` → **PASS** (đủ 5 migrations, 43 base tables / 42 bảng ứng dụng, 0 Prisma drift, `prisma migrate status` up to date). Database chính `tripmate` không bị thay đổi.

---

## BUG-003: Component bản đồ tuyến đường `TripRouteMap` chưa được gắn vào giao diện chuyến đi

1. **Mã lỗi:** `BUG-003` (Mức độ: **LOW** – Tính năng / UI)
2. **Nhóm chức năng:** F. Lịch trình & quản lý chuyến đi
3. **Mô tả lỗi:** Hệ thống đã xây dựng đầy đủ component `TripRouteMap` (hiển thị bản đồ tọa độ các chặng, ước tính khoảng cách Haversine và thời gian di chuyển, nhúng Google Maps) nhưng chưa được import hay hiển thị ở bất kỳ màn hình nào (trong `account-menu.tsx` mới chỉ dùng nút liên kết ngoài Google Maps cho từng hoạt động).
4. **Các bước tái hiện:** Mở chi tiết chuyến đi có các địa điểm gắn tọa độ trong mục "Chuyến đi của tôi", tìm `.trip-route-map` hoặc search `TripRouteMap` trong `src/`.
5. **Kết quả mong đợi:** Hoặc hiển thị `TripRouteMap` trong trang chi tiết chuyến đi, hoặc ghi nhận rõ phạm vi hiện tại chỉ mở Google Maps từng điểm.
6. **Kết quả thực tế:** `Select-String` toàn bộ `src/` cho thấy `TripRouteMap` chỉ được export tại `src/components/trip-route-map.tsx` và không có nơi gọi.
7. **Nguyên nhân:** Có thể component được chuẩn bị cho bản mở rộng giao diện chuyến đi nhưng chưa nối vào modal chi tiết chuyến đi trong `account-menu.tsx`.
8. **File và vị trí code liên quan:**
   - [src/components/trip-route-map.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/trip-route-map.tsx#L103)
   - [src/components/account-menu.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/account-menu.tsx#L2646)
9. **Cách khắc phục đề xuất:** Sau giai đoạn kiểm thử, tích hợp `<TripRouteMap days={trip.days} destinationName={trip.destination?.name} />` vào phần tổng quan chi tiết chuyến đi trong `account-menu.tsx`. *(Không chỉnh sửa UI lớn trong quá trình kiểm thử theo đúng quy tắc an toàn).*
10. **Trạng thái sau khi sửa:** **FIXED & VERIFIED** — Đã tích hợp `<TripRouteMap />` vào màn hình chi tiết chuyến đi trong [src/components/account-menu.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/account-menu.tsx#L2718-L2725) kèm CSS tối ưu kích thước modal tại [src/components/account-menu.css](file:///d:/Projects/TripMate/tripmate-web/src/components/account-menu.css#L1961-L2015). Kiểm chứng `next build` PASS và Chrome CDP (`qa-ui-responsive.mjs` `[UI-TRIP-MAP]`, `[UI-TRIP-MAP-768]`, `[UI-TRIP-MAP-390]`) đạt **PASS** với `0px` tràn ngang.

---

## BUG-004: Cảnh báo bảo mật phụ thuộc `effect <=3.22.0` từ chuỗi Prisma CLI (`npm audit`)

1. **Mã lỗi:** `BUG-004` (Mức độ: **LOW** – Phụ thuộc build/CLI)
2. **Nhóm chức năng:** J. Kỹ thuật & Bảo mật
3. **Mô tả lỗi:** Chạy `npm audit --omit=dev` báo 3 lỗ hổng mức `high` (`ReDoS in Schema.TemplateLiteral compiled regex`, advisory `GHSA-7589-6fvf-x4pw`) trong gói `effect <=3.22.0`.
4. **Các bước tái hiện:** Chạy `npm audit --omit=dev --audit-level=moderate`.
5. **Kết quả mong đợi:** Không có cảnh báo lỗ hổng mức High.
6. **Kết quả thực tế:** Exit code 1 với 3 cảnh báo high qua chuỗi `prisma -> @prisma/config -> effect`.
7. **Nguyên nhân:** Phụ thuộc nội bộ của `prisma@7.10.1` (công cụ CLI/schema config). Lưu ý Next.js production runtime chỉ dùng `@prisma/client` + `@prisma/adapter-mariadb`, không chạy `Schema.TemplateLiteral` của `effect` với input người dùng.
8. **File và vị trí code liên quan:**
   - [package.json](file:///d:/Projects/TripMate/tripmate-web/package.json#L48)
   - [package-lock.json](file:///d:/Projects/TripMate/tripmate-web/package-lock.json)
9. **Cách khắc phục đề xuất:** Theo dõi bản vá của Prisma 7.x nâng `@prisma/config` / `effect` (không chạy `npm audit fix --force` vì sẽ hạ cấp xuống `prisma@6.12.0` gây breaking change).
10. **Trạng thái sau khi sửa:** **EVALUATED / OPEN (rủi ro runtime thấp)** — Đã xác minh `prisma@7.10.1` (bản 7.x stable mới nhất) dùng `effect@3.20.0`; bản vá `effect@3.22.1` mới chỉ có trong `prisma@7.11.0-dev.4` (dev) và `8.0.0-rc.35` (RC). Giữ nguyên dependency ổn định và theo dõi nâng cấp lên `prisma@7.11.0` stable.

---

## BUG-005: Một số script kiểm thử tự động có sẵn bị lệch điều kiện giả định so với dữ liệu hiện tại

1. **Mã lỗi:** `BUG-005` (Mức độ: **LOW** – Bảo trì Test Script)
2. **Nhóm chức năng:** B, C, D (Automation Test Scripts)
3. **Mô tả lỗi:** Bốn script kiểm thử viết từ các giai đoạn trước bị lỗi điều kiện giả định khi chạy trên bản snapshot dữ liệu mới nhất:
   - `scripts/test-api.mjs` (dòng 85–86): So sánh chuỗi nghiêm ngặt `data.latitude === sample.latitude` (`'16.463'` từ Prisma Decimal vs `'16.4630000'` từ driver `mariadb`).
   - `scripts/test-business.mjs` (dòng 264): Giả định giá vé mặc định của điểm tham quan #1 là `100.000 VND` (`2 * 100.000 = 200.000`), nhưng DB đã seed sẵn giá `40.000 VND` (`2 * 40.000 = 80.000`) và `seed-business.ts --demo` dùng `upsert(..., update: {})`.
   - `scripts/test-booking-flow.mjs` (dòng 95–96) và `scripts/test-payment-flow.mjs` (dòng 122–123): Yêu cầu tìm nhà hàng chưa có `restaurant_schedules`, trong khi DB hiện tại đã có đủ 700 lịch (7 ngày × 100 nhà hàng).
4. **Các bước tái hiện:** Chạy `npm run test:api`, `npm run test:business`, `npm run test:booking`, `npm run test:payment`.
5. **Kết quả mong đợi:** Các script chạy thông suốt trên dữ liệu snapshot hiện tại.
6. **Kết quả thực tế:** `test:api` dừng ở test #21; `test:business` dừng ở test #46; `test:booking` và `test:payment` dừng ở bước thiết lập fixture. *(Lưu ý: Toàn bộ nghiệp vụ tương ứng đã được kiểm thử thay thế đầy đủ qua `qa-api-security.mjs` và `qa-ui-responsive.mjs`).*
7. **Nguyên nhân:** Dữ liệu DB được làm giàu thêm lịch nhà hàng và giá vé thực tế sau khi các script test cũ được viết.
8. **File và vị trí code liên quan:**
   - [scripts/test-api.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-api.mjs#L85-L86)
   - [scripts/test-business.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-business.mjs#L264)
   - [scripts/test-booking-flow.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-booking-flow.mjs#L95-L96)
   - [scripts/test-payment-flow.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-payment-flow.mjs#L122-L123)
9. **Cách khắc phục đề xuất:** Cập nhật so sánh `Number(...)` cho tọa độ trong `test-api.mjs`, đọc động giá `ticket_types` trong `test-business.mjs`, và tái sử dụng lịch có sẵn hoặc tạo bản ghi nhà hàng test tạm trong `test-booking-flow.mjs` / `test-payment-flow.mjs`.
10. **Trạng thái sau khi sửa:** **FIXED & VERIFIED** — Đã cập nhật cả 4 script trong `scripts/` để đọc động dữ liệu và tự tạo/dọn sạch fixture nhà hàng cô lập trên DB test. Chạy lại toàn bộ 4 bộ kiểm thử sau sửa: `test:api` (**109 PASS, 3 NOT RUN**), `test:business` (**92 PASS, 0 FAIL**), `test:booking` (**15 PASS, 0 FAIL**), `test:payment` (**16 PASS, 0 FAIL**).
