# KẾ HOẠCH KIỂM THỬ TỔNG THỂ HỆ THỐNG TRIPMATE (TEST PLAN)

**Phiên bản tài liệu:** 1.0  
**Ngày lập:** 25/11/2026  
**Hệ thống kiểm thử:** TripMate Web Platform (`tripmate-web`)  
**Mục tiêu:** Đánh giá toàn diện chất lượng chức năng, nghiệp vụ, API, cơ sở dữ liệu, giao diện người dùng (UI/UX & Responsive), bảo mật và khả năng sẵn sàng build production của hệ thống TripMate phục vụ báo cáo đồ án tốt nghiệp.

---

## 1. Phạm vi kiểm thử (Scope)

### 1.1 Trong phạm vi (In-Scope)
Kiểm thử toàn bộ 10 nhóm chức năng từ giao diện trình duyệt, API HTTP, service layer, cơ sở dữ liệu đến cấu hình triển khai:
- **Nhóm A – Tài khoản và xác thực:** Đăng ký, đăng nhập/đăng xuất email, kiểm tra session cookie (`iron-session` / DB `user_sessions`), phân quyền USER/ADMIN, cập nhật hồ sơ, OAuth (Google, Facebook, Apple), kiểm tra tính năng đổi/quên mật khẩu (xác nhận trạng thái triển khai), bảo mật API khi thiếu session.
- **Nhóm B – Tìm kiếm và khám phá dịch vụ:** Tìm kiếm khách sạn, nhà hàng, địa điểm tham quan; lọc theo tên/khu vực/điểm đến/số sao/danh mục; phân trang; gợi ý tìm kiếm; trang chi tiết dịch vụ; trường hợp rỗng/lỗi; kiểm tra chất lượng dữ liệu DB (giá, địa chỉ, ảnh, tọa độ, giờ mở cửa).
- **Nhóm C – Đặt dịch vụ và quản lý đơn hàng:** Đặt phòng khách sạn, đặt bàn nhà hàng, đặt vé tham quan; kiểm tra ngày/sức chứa/tồn chỗ; tính giá thập phân (`Decimal`); giữ lựa chọn khi đăng nhập giữa chừng; danh sách/chi tiết/lịch sử trạng thái đơn; hủy đơn theo chính sách; phát hiện thay đổi giá; chống race condition đồng thời; idempotency; rollback transaction.
- **Nhóm D – Thanh toán:** Khởi tạo thanh toán, hiển thị tổng tiền và thông tin đơn, chọn phương thức, thanh toán thành công/thất bại/hủy/hết hạn/reconcile, idempotency chống tạo giao dịch trùng, xử lý tải lại trang giữa chừng, hoàn tiền (`payment_refunds`), tính nhất quán giữa `bookings` và `payments`, kiểm tra nhãn giao diện không để lộ chữ "demo"/"mô phỏng".
- **Nhóm E – AI Travel Planner (Gemini):** Tạo gợi ý lịch trình (`/api/trips/suggestions`), chat AI đa lượt (`/api/trips/chat`), kiểm tra dữ liệu đầu vào, JSON schema validation, xác thực `placeId` và giá từ DB, kiểm tra trùng giờ, lưu & đọc lại lịch trình, quyền sở hữu, idempotency `requestId`, kiểm thử gọi Gemini thật (khi key/quota khả dụng), kiểm thử lỗi Gemini bằng local protocol mock (thiếu key, key sai, timeout, 429 quota, JSON rỗng/sai, lỗi 500) và fallback nội bộ (`TRIPMATE_AI`).
- **Nhóm F – Lịch trình và quản lý chuyến đi:** Tạo/sửa/xóa chuyến đi, thêm/sửa/xóa/sắp xếp địa điểm theo ngày, tính ngân sách (`estimated_cost` / `actual_cost` / `bookings`), liên kết/hủy liên kết booking, phân quyền thành viên (`OWNER`/`EDITOR`/`VIEWER`), bản đồ tuyến đường (`TripRouteMap`).
- **Nhóm G – Trang cá nhân và chức năng người dùng:** Hồ sơ cá nhân, ảnh đại diện (`avatarUrl`), danh sách đơn hàng, danh sách chuyến đi, danh sách yêu thích (`/api/favorites`), đánh giá & nhận xét (`/api/places/[id]/reviews`), trạng thái rỗng khi user chưa có dữ liệu.
- **Nhóm H – Admin Console (`/admin`):** Bảo vệ route `/admin` và `/api/admin/*`, dashboard thống kê, quản lý người dùng (bật/tắt trạng thái), quản lý địa điểm (khách sạn, nhà hàng, điểm tham quan), quản lý phòng/giá/tồn kho, bàn/lịch nhà hàng, vé/tồn vé, quản lý đơn hàng & cập nhật trạng thái thanh toán, kiểm duyệt đánh giá.
- **Nhóm I – UI/UX và Responsive:** Kiểm tra bằng trình duyệt thực tế (headless Chrome qua CDP) trên 3 kích thước viewport: Desktop (`1440×900`), Tablet (`768×1024`), Mobile (`390×844`) cho tất cả màn hình chính, kèm chụp screenshot minh chứng.
- **Nhóm J – API, Kỹ thuật & Bảo mật:** TypeScript (`tsc --noEmit`), ESLint, Prisma validate, Migration check, `npm audit`, Production `next build`, HTTP status code, input validation, AuthN/AuthZ, IDOR, SQL Injection, XSS, CSRF (`Origin` + `X-TripMate-CSRF`), Rate Limiting, chống rò rỉ secret, chống thao túng giá và trạng thái thanh toán.

### 1.2 Ngoài phạm vi (Out-of-Scope / Giới hạn môi trường)
- Trừ tiền thật qua cổng thanh toán bên ngoài (VNPay/MoMo/Stripe live): Hệ thống dùng `PAYMENT_PROVIDER=internal` ở chế độ đồ án/development.
- Đăng nhập OAuth end-to-end qua tài khoản Google/Facebook/Apple thật trên trình duyệt (do yêu cầu xác thực 2FA/consent của nhà cung cấp ngoài; kiểm thử tập trung vào cấu hình provider, redirect URL, state/nonce cookie, callback error handling và XSS escaping).
- Kiểm thử trên thiết bị phần cứng di động/tablet vật lý (sử dụng giả lập viewport trên Chromium headless).
- Kiểm thử chịu tải lớn (Stress/Load test hàng nghìn RPS) lên hệ thống.

---

## 2. Quy tắc an toàn bắt buộc & Chiến lược dữ liệu

1. **Bảo vệ tuyệt đối Database chính (`tripmate`):**
   - Không chạy `prisma migrate reset`, `db push --force-reset`, không seed/sửa/xóa bất kỳ bản ghi nào trong `tripmate`.
   - Lưu snapshot SHA-256 toàn bộ 42 bảng của `tripmate` trước khi kiểm thử và đối chiếu lại sau khi hoàn tất.
2. **Sử dụng Database kiểm thử cô lập (`tripmate_test_1795547738399`):**
   - Mọi test ghi dữ liệu chạy qua `scripts/with-test-db.mjs` (`testEnvironment()`), xác minh `DATABASE() === tripmate_test_1795547738399` và không trùng `tripmate`.
   - Mỗi suite chạy trên cổng riêng (`3100`, `3110`, `3115`, `3116`, `3118`, `3120`) với check cổng rảnh trước khi chạy.
   - Mọi dữ liệu test phát sinh (user, booking, trip, review, place thử nghiệm) được dọn dẹp sau khi chạy hoặc chỉ tồn tại trong DB test cô lập.
3. **Bảo mật thông tin báo cáo:** Tuyệt đối không ghi API key, mật khẩu, session secret, database password hay token vào tài liệu báo cáo.

---

## 3. Phương pháp & Công cụ kiểm thử

| Phương pháp | Công cụ / Script áp dụng |
|---|---|
| Static Analysis & Build Check | `tsc --noEmit`, `npm run lint`, `npx prisma validate`, `npm audit`, `npm run build` |
| Database Integrity & Migration Testing | `scripts/db-tools.mjs` (`verify-v1`, snapshot SHA-256), `scripts/test-migrations.mjs`, `scripts/test-disconnect.mjs` |
| API & Integration Testing | `scripts/test-api.mjs`, `scripts/test-business.mjs`, `scripts/test-booking-flow.mjs`, `scripts/test-payment-flow.mjs`, `scripts/test-ai-planner.mjs`, `qa-api-security.mjs` |
| Browser E2E & UI/Responsive Testing | Headless Chrome qua CDP (`cdp.mjs`), `scripts/test-homepage-v3.mjs`, `scripts/test-payment-browser.mjs`, `qa-ui-responsive.mjs` |
| Security Testing | Kiểm thử chủ động qua HTTP (`qa-api-security.mjs`): AuthN/AuthZ, IDOR, SQLi, XSS, CSRF, Rate Limit, Price/Payment tampering, quét rò rỉ secret trong HTML & JS bundle |

---

## 4. Tiêu chí phân loại kết quả & mức độ lỗi

### Trạng thái Test Case
- **PASS:** Đã thực thi thực tế và đạt đúng kết quả mong đợi.
- **FAIL:** Đã thực thi thực tế nhưng sai lệch kết quả mong đợi hoặc phát sinh lỗi.
- **BLOCKED:** Có tồn tại mã nguồn/thiết kế nhưng không thể kiểm thử end-to-end do điều kiện môi trường (ví dụ thiếu secret Apple OAuth, hoặc tương tác consent OAuth bên thứ 3).
- **NOT IMPLEMENTED:** Chức năng chưa được triển khai trong hệ thống (không tự đánh dấu PASS).

### Mức độ nghiêm trọng lỗi (Severity)
- **CRITICAL:** Mất dữ liệu, sai lệch tiền/thanh toán, lộ thông tin nhạy cảm/secret, vượt quyền nghiêm trọng hoặc sập luồng cốt lõi.
- **HIGH:** Chức năng nghiệp vụ quan trọng không hoạt động hoặc gây lỗi 500/UI chặn thao tác chính.
- **MEDIUM:** Chức năng hoạt động nhưng có sai sót đáng kể về nghiệp vụ, validation, hiển thị hoặc responsive.
- **LOW:** Lỗi nhỏ về giao diện, câu chữ, trải nghiệm người dùng.

---

## 5. Lộ trình thực hiện
1. **Giai đoạn 1:** Kiểm tra môi trường, snapshot DB chính, Data Quality Audit, kiểm tra kỹ thuật & build.
2. **Giai đoạn 2:** Hoàn thiện Test Plan & Danh sách Test Case (116 test cases từ nhóm A đến J).
3. **Giai đoạn 3:** Chạy toàn bộ test suite tự động sẵn có + các kịch bản kiểm thử chuyên sâu API, OAuth, Admin, Security, UI/Responsive & chụp screenshot.
4. **Giai đoạn 4:** Tổng hợp lỗi vào `BUG_REPORT.md`, khắc phục an toàn các lỗi trong phạm vi cho phép.
5. **Giai đoạn 5:** Chạy lại build, regression test và đối chiếu SHA-256 toàn vẹn DB chính.
6. **Giai đoạn 6:** Xuất bộ 9 báo cáo tại `docs/testing/` và tổng kết nghiệm thu.
