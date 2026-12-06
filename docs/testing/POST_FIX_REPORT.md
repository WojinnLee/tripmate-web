# BÁO CÁO KHẮC PHỤC VÀ KIỂM THỬ HỒI QUY SAU SỬA LỖI (POST-FIX REPORT)

**Ngày thực hiện:** 25/11/2026  
**Phiên bản hệ thống:** `tripmate-web` v0.1.0  
**Báo cáo tham chiếu gốc:** [FINAL_TEST_REPORT.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/FINAL_TEST_REPORT.md), [BUG_REPORT.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/BUG_REPORT.md)

---

## 1. Danh sách vấn đề đã xử lý

| Mã lỗi | Mức độ | Vấn đề | Trạng thái sau xử lý |
|---|---|---|---|
| `BUG-002` | **MEDIUM** | Lệch đồng bộ Prisma Migration (`prisma/migrations` thiếu 3 bảng và 8 cột `users` so với `prisma/schema.prisma`) | **FIXED & VERIFIED** (trên database kiểm thử trống cô lập) |
| `BUG-005` | **LOW** | 4 script kiểm thử cũ (`test-api.mjs`, `test-business.mjs`, `test-booking-flow.mjs`, `test-payment-flow.mjs`) lỗi do giả định cứng so với dữ liệu hiện tại | **FIXED & VERIFIED** |
| `BUG-003` | **LOW** | Component `TripRouteMap` đã viết nhưng chưa tích hợp vào màn hình chi tiết chuyến đi | **FIXED & VERIFIED** |
| `BUG-004` | **LOW** | Cảnh báo `npm audit` cho `effect <=3.22.0` (`prisma → @prisma/config → effect`) | **EVALUATED / OPEN** (giữ nguyên phiên bản ổn định `7.10.1`, ghi nhận phương án nâng cấp an toàn) |

*(Ghi chú: `BUG-001` – Reflected XSS tại OAuth callback HTML đã được sửa và kiểm chứng đạt PASS từ đợt trước).*

---

## 2. Danh sách file đã thay đổi / thêm mới

1. **Migration bổ sung:**
   - [prisma/migrations/202611250001_engagement_oauth_profile/migration.sql](file:///d:/Projects/TripMate/tripmate-web/prisma/migrations/202611250001_engagement_oauth_profile/migration.sql) *(tạo mới)*
   - [scripts/test-migrations.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-migrations.mjs) *(cập nhật kiểm chứng 43 bảng cơ sở / 42 bảng ứng dụng + 3 bảng mới + 8 cột `users` + `prisma migrate status`)*
2. **Sửa script kiểm thử cũ (`BUG-005`):**
   - [scripts/test-api.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-api.mjs)
   - [scripts/test-business.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-business.mjs)
   - [scripts/test-booking-flow.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-booking-flow.mjs)
   - [scripts/test-payment-flow.mjs](file:///d:/Projects/TripMate/tripmate-web/scripts/test-payment-flow.mjs)
3. **Tích hợp bản đồ chuyến đi (`BUG-003`):**
   - [src/components/account-menu.tsx](file:///d:/Projects/TripMate/tripmate-web/src/components/account-menu.tsx)
   - [src/components/account-menu.css](file:///d:/Projects/TripMate/tripmate-web/src/components/account-menu.css)
4. **Cập nhật báo cáo:**
   - [docs/testing/BUG_REPORT.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/BUG_REPORT.md)
   - [docs/testing/POST_FIX_REPORT.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/POST_FIX_REPORT.md)
   - Ảnh minh chứng mới: [trip-detail-map-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/trip-detail-map-1440x900.png), [trip-detail-map-390x844.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/trip-detail-map-390x844.png)

---

## 3. Nội dung thay đổi chính

### 3.1. `BUG-002` — Bổ sung migration Prisma không phá hủy (`202611250001_engagement_oauth_profile`)
- Viết file migration chỉ mang tính bổ sung (`ALTER TABLE` / `CREATE TABLE` / `ADD CONSTRAINT`), không có bất kỳ lệnh `DROP TABLE`, `DROP COLUMN` hay sửa các migration cũ:
  - Thêm 8 cột nullable vào `users`: `display_name`, `date_of_birth`, `nationality`, `gender`, `address`, `passport_number`, `passport_country`, `passport_expiry`.
  - Tạo 3 bảng mới: `user_favorites`, `place_reviews`, `user_oauth_accounts` cùng đầy đủ index và foreign key khớp 100% với `prisma/schema.prisma` và cấu trúc thực tế trong MySQL.
- Cập nhật `scripts/test-migrations.mjs` để xác minh thêm `prisma migrate status`, kiểm tra đúng 43 base tables (42 bảng ứng dụng + `_prisma_migrations`), sự tồn tại của 3 bảng mới và 8 cột mới trên `users`.

### 3.2. `BUG-005` — Loại bỏ giả định cứng trong 4 script kiểm thử
- `scripts/test-api.mjs`: Thêm hàm `assertCoordEqual()` so sánh số thực với sai số `< 1e-6` (giữ nguyên kiểm tra `null === null`) thay cho so sánh chuỗi `'16.463' === '16.4630000'`.
- `scripts/test-business.mjs`: Đọc động giá vé từ `ticket_types` và giá phòng ngày 20 từ `room_rates`, tính giảm giá thành viên 5% theo đúng quy tắc làm tròn nửa lên của `src/lib/member-discount.ts`; dùng fixture nhà hàng tạm tự dọn dẹp cho bài test CRUD `restaurant-schedules` để không làm thay đổi lịch thực của nhà hàng hiện có; kiểm tra kết quả hồi quy catalog `>= 109 PASS`.
- `scripts/test-booking-flow.mjs` và `scripts/test-payment-flow.mjs`: Nếu toàn bộ nhà hàng trong DB test đã có lịch phục vụ, tự động tạo một bản ghi nhà hàng fixture cô lập (`places` + `restaurant_details` tuân thủ mọi `CHECK` constraint `ck_places_*`) cho kịch bản nhà hàng độc lập và xóa sạch chính bản ghi tạm đó trong khối `cleanup()` để snapshot danh mục V1 không đổi 100%.

### 3.3. `BUG-003` — Tích hợp `TripRouteMap` vào chi tiết chuyến đi
- Import `TripRouteMap` vào `src/components/account-menu.tsx` và gắn vào màn hình chi tiết chuyến đi (`TripsPopupView`, ngay bên dưới lịch trình các ngày và trên khối Booking liên kết), truyền đúng `days={trip.days}` và `destinationName={trip.destination?.name}`.
- Component `TripRouteMap` xử lý an toàn trường hợp thiếu tọa độ hoặc chưa có địa điểm gắn GPS (hiển thị empty state hướng dẫn rõ ràng, không tạo tọa độ giả), kế thừa trạng thái `detailLoading` của màn hình chi tiết chuyến đi.
- Thêm các rule CSS gọn trong `.pop-trip-map-wrap` (`src/components/account-menu.css`) để giới hạn chiều cao canvas bản đồ (`230px` trên desktop/tablet, `195px` trên mobile `<=720px`) và chia cột KPI vừa khít modal `820px` lẫn màn hình `390px` mà không gây tràn khung ngang.

### 3.4. `BUG-004` — Đánh giá cảnh báo `effect <=3.22.0`
- Kiểm tra bằng `npm ls effect prisma @prisma/client @prisma/adapter-mariadb --depth=4` và `npm view`:
  - Chuỗi phụ thuộc thực tế: `prisma@7.10.1` → `@prisma/config@7.10.1` → `effect@3.20.0` (nằm trong dải bị cảnh báo ReDoS `GHSA-7589-6fvf-x4pw`).
  - `prisma@7.10.1` hiện là bản ổn định mới nhất của nhánh 7.x (`dist-tag: prev`). Bản vá `effect@3.22.1` mới chỉ có ở bản thử nghiệm `prisma@7.11.0-dev.4` (`prev-dev`) hoặc `8.0.0-rc.35` (`latest` RC).
  - Rủi ro runtime thực tế rất thấp vì `effect` chỉ phục vụ `prisma` CLI / file cấu hình `prisma.config.ts`, không chạy trong Next.js server runtime hay trình duyệt với dữ liệu người dùng.
  - **Phương án an toàn:** Giữ nguyên `prisma@7.10.1` (không hạ cấp xuống `6.12.0` bằng `npm audit fix --force` và không dùng bản `-dev`/`-rc`); theo dõi và nâng cấp lên `prisma@7.11.0` ngay khi bản stable được phát hành.

---

## 4. Kết quả kiểm thử trước và sau sửa lỗi

| Bộ kiểm thử / Kiểm tra | Trước khi sửa | Sau khi sửa |
|---|---|---|
| `npx tsc --noEmit` | **PASS** (0) | **PASS** (0) |
| `npm run lint` | **PASS** (0) | **PASS** (0) |
| `npx prisma validate` | **PASS** (0) | **PASS** (0) |
| `npm run build` | **PASS** (0) | **PASS** (0) |
| `npm run test:migrations` | **FAIL** (exit 1 – lệch 3 bảng & 8 cột) | **PASS** (exit 0 – 5 migrations, 43 base tables, 0 drift) |
| `npm run test:api` | **FAIL** (20 PASS, 1 FAIL ở tọa độ) | **PASS** (**109 PASS, 3 NOT RUN**, 0 FAIL) |
| `npm run test:business` | **FAIL** (45 PASS, 1 FAIL ở giá vé) | **PASS** (**92 PASS, 0 FAIL, 0 NOT RUN**) |
| `npm run test:booking` | **FAIL** (lỗi setup thiếu nhà hàng không lịch) | **PASS** (**15 PASS, 0 FAIL**) |
| `npm run test:payment` | **FAIL** (lỗi setup thiếu nhà hàng không lịch) | **PASS** (**16 PASS, 0 FAIL**) |
| `npm run test:disconnect` | **PASS** (10/10) | **PASS** (**10/10**) |
| `npm run test:homepage` | **PASS** (66/66) | **PASS** (**66/66**) |
| `npm run test:ai` | **PASS** (35/35) | **PASS** (**35/35** ở lần chạy kiểm chứng cuối; ghi nhận 1 lần chạy giữa gặp fallback thoáng qua `TIMEOUT`/`503` từ máy chủ Gemini bên ngoài và đã fallback an toàn) |
| `qa-api-security.mjs` | **19/19 PASS** *(sau vá BUG-001)* | **PASS** (**19/19 PASS**) |
| `qa-ui-responsive.mjs` | **19/19 PASS** *(TripRouteMap chưa gắn)* | **PASS** (**21/21 PASS**, đã kiểm chứng `TripRouteMap` trên `1440×900`, `768×1024`, `390×844` với `0px` tràn ngang) |

---

## 5. Kết quả kiểm thử Migration trên Database kiểm thử riêng

- **Database kiểm thử cô lập:** `tripmate_test_1795554627292` (tạo mới từ MySQL trống hoàn toàn, tách biệt khỏi `tripmate`).
- **Kết quả chạy `npm run test:migrations`:**
  1. `prisma migrate deploy` áp dụng lần lượt đủ 5 migration:
     - `0_v1_baseline`
     - `202611020001_phase2_business`
     - `202611020002_preserve_detail_indexes`
     - `202611050001_payment_flow`
     - `202611250001_engagement_oauth_profile`
  2. `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` → **`No difference detected.`** (0 drift).
  3. `prisma migrate status` → **`5 migrations found in prisma/migrations — Database schema is up to date!`**
  4. Kiểm tra trực tiếp từ `information_schema`:
     - Tổng số `BASE TABLE`: **43** (gồm **42 bảng ứng dụng** + `_prisma_migrations`).
     - Có đủ 3 bảng: `place_reviews`, `user_favorites`, `user_oauth_accounts`.
     - Có đủ 8 cột mới trên `users`: `address`, `date_of_birth`, `display_name`, `gender`, `nationality`, `passport_country`, `passport_expiry`, `passport_number`.
     - Số `CHECK` constraint đạt chuẩn (không thiếu constraint V1/V2).

> **Lưu ý khi áp dụng lên môi trường production / database `tripmate` hiện có:** Vì database `tripmate` đã có sẵn 3 bảng và 8 cột này từ trước, **không** chạy `prisma migrate deploy` trực tiếp trước khi đánh dấu baseline migration mới. Khi cần đồng bộ lịch sử migration trên môi trường đang chạy, chỉ cần dùng lệnh an toàn không sửa bảng: `npx prisma migrate resolve --applied 202611250001_engagement_oauth_profile`. Trong phạm vi đợt này, bảng `_prisma_migrations` trên `tripmate` chưa bị chạm tới theo đúng nguyên tắc an toàn.

---

## 6. Kết quả kiểm tra hồi quy toàn hệ thống

Tất cả các luồng nghiệp vụ trọng yếu đã được chạy hồi quy trên bản build mới nhất (`next build` sau toàn bộ chỉnh sửa):
- **Xác thực & Phân quyền:** Đăng ký/đăng nhập/đăng xuất email, session `HttpOnly`, CSRF, khóa tài khoản từ Admin, chặn User thường gọi `/api/admin/*` (403) và `/admin`, bảo vệ OAuth callback XSS (`qa-api-security.mjs`, `test:homepage`, `test:business`).
- **Tìm kiếm & Chi tiết dịch vụ:** Tìm kiếm khách sạn/nhà hàng/điểm tham quan, lọc sao/danh mục/điểm đến, phân trang, tọa độ (`test:api`: 109 PASS, 3 NOT RUN do dữ liệu đầy đủ).
- **Đặt dịch vụ & Thanh toán nội bộ:** Đặt phòng/bàn/vé, kiểm tra sức chứa, tính giá thập phân, giữ chỗ nguyên tử, chống race condition đồng thời, chống trùng `Idempotency-Key`, xác nhận/hủy/thất bại/hết hạn thanh toán, hoàn tiền (`test:booking`: 15/15 PASS, `test:payment`: 16/16 PASS, `test:business`: 92/92 PASS).
- **Quản lý chuyến đi & Bản đồ `TripRouteMap`:** CRUD chuyến đi, ngân sách, phân quyền thành viên, liên kết booking, hiển thị bản đồ `TripRouteMap` với 2 điểm dừng và 1 chặng đường bộ ước tính, `pageOverflow=0px` & `dialogOverflow=0px` trên `1440×900`, `768×1024`, `390×844` (`qa-ui-responsive.mjs`: 21/21 PASS).
- **Gemini AI Travel Planner:** `npm run test:ai` đạt **35/35 PASS** (gồm Gemini live `gemini-3.1-flash-lite`, local protocol mock, fallback `TRIPMATE_AI`, lưu nguyên tử, UI 1440/768/390).
- **Chịu lỗi DB:** `npm run test:disconnect` đạt **10/10 PASS**.

---

## 7. Các vấn đề chưa xử lý và lý do

1. **`BUG-004` (`effect <=3.22.0` trong chuỗi Prisma CLI):** Chưa nâng cấp vì chưa có bản stable Prisma 7.x phát hành bản vá (`7.11.0-dev.4` đang là bản dev, `8.0.0-rc.35` đang là RC; `npm audit fix --force` sẽ hạ cấp phá cấu trúc xuống `6.12.0`).
2. **Các tính năng ngoài phạm vi ban đầu:** Đổi mật khẩu, Quên mật khẩu, Sắp xếp kết quả tìm kiếm (`NOT IMPLEMENTED`), Apple Sign-In live (`BLOCKED` thiếu credentials), thanh toán cổng thực tế (`PAYMENT_PROVIDER=internal`) — giữ nguyên theo yêu cầu không tự ý phát triển thêm tính năng mới ngoài phạm vi sửa lỗi.

---

## 8. Các rủi ro còn tồn tại

- **Phụ thuộc dịch vụ AI ngoài (Gemini API):** Trong quá trình chạy hồi quy, có 1 lần gọi live tới máy chủ Gemini bị `TIMEOUT`/`503` thoáng qua trước khi ổn định lại ở lần chạy tiếp theo (35/35 PASS). Hệ thống đã xử lý tốt bằng fallback nội bộ `TRIPMATE_AI`, không gây lỗi 500 cho người dùng.
- **Lịch sử `_prisma_migrations` trên `tripmate`:** Do tuân thủ quy tắc không ghi vào database chính `tripmate`, bản ghi `202611250001_engagement_oauth_profile` chưa được `migrate resolve` vào `_prisma_migrations` của `tripmate` (nếu sau này chạy `prisma migrate deploy` lên `tripmate`, cần chạy `npx prisma migrate resolve --applied 202611250001_engagement_oauth_profile` trước).
- **Dữ liệu mở bán mẫu trên `tripmate`:** Phần lớn địa điểm trên DB chính vẫn dùng dữ liệu tham khảo/tồn kho mẫu hạn chế như đã ghi nhận ở [API_TEST_REPORT.md](file:///d:/Projects/TripMate/tripmate-web/docs/testing/API_TEST_REPORT.md).

---

## 9. Đánh giá mức độ sẵn sàng của hệ thống

Hệ thống **TripMate** đạt mức sẵn sàng **CAO** cho mục tiêu bảo vệ và hoàn thiện báo cáo đồ án tốt nghiệp:
- Toàn bộ lỗi bảo mật (`BUG-001`), lỗi lệch migration (`BUG-002`), lỗi tích hợp bản đồ (`BUG-003`) và lỗi script test (`BUG-005`) đều đã được xử lý triệt để và kiểm chứng hồi quy vượt qua toàn bộ các suite tự động.
- Không có lỗi hồi quy nào phát sinh; production build (`next build`), TypeScript, ESLint và kiểm tra responsive trên Desktop/Tablet/Mobile đều đạt chuẩn.

---

## 10. Xác nhận trạng thái Database chính `tripmate`

- **Các thao tác trong đợt sửa lỗi & kiểm thử:** **KHÔNG** xóa, **KHÔNG** reset, **KHÔNG** chạy `db push`, **KHÔNG** seed và **KHÔNG** chạy migration lên database `tripmate`. Toàn bộ kiểm thử ghi và replay migration đều chạy trên các database cô lập (`tripmate_test_1795547738399` và `tripmate_test_1795554627292`).
- **Kết quả đối chiếu SHA-256 toàn bộ 42 bảng của `tripmate`:**
  - `npm run db:verify-v1`: **PASS** — toàn bộ 14 bảng dữ liệu danh mục V1 giữ nguyên 100% số dòng và mã băm SHA-256.
  - **38/42 bảng giữ nguyên 100% SHA-256** (gồm toàn bộ `users`, `places`, `bookings`, `payments`, `place_reviews`, `user_favorites`, `user_oauth_accounts`, `_prisma_migrations`, v.v.).
  - **Minh bạch về 4 bảng phát hiện thay đổi timestamp/row trong phiên (`trips`, `trip_days`, `trip_members`, `auth_rate_limits`):** Kiểm tra chi tiết cho thấy đây là 2 chuyến đi (`"Chuyến đi Đà Nẵng"` và `"Chuyến đi Sa Pa"` của tài khoản `owner_id = 1`, cùng `auth_rate_limits` lúc `14:17–14:18Z`) được tạo bởi tiến trình server `localhost:3001` (PID `21244`) đang chạy song song ngoài phiên test; **không có bất kỳ script kiểm thử hay công cụ sửa lỗi nào trong đợt này kết nối hay ghi vào `tripmate`**.
