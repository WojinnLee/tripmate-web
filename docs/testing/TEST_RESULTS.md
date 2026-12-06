# KẾT QUẢ KIỂM THỬ CHI TIẾT (TEST RESULTS)

**Ngày cập nhật sau cùng:** 25/11/2026  
**Database kiểm thử ghi:** `tripmate_test_1795600770485` (cô lập hoàn toàn)  
**Database chính (`tripmate`):** Migration bổ sung `202611250002_password_security` đã áp dụng an toàn; toàn vẹn 14/14 bảng V1 (`npm run db:verify-v1` PASS, 0 thay đổi SHA-256).

---

## 1. Tổng hợp kết quả theo nhóm chức năng

| Nhóm chức năng | Tổng TC | PASS | FAIL | BLOCKED | NOT IMPLEMENTED | Tỷ lệ PASS (`PASS/Tổng`) |
|---|---:|---:|---:|---:|---:|---:|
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

---

## 2. Chi tiết từng Test Case

### Nhóm A: Tài khoản và xác thực
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-A01 | **PASS** | `test:business`, `test:homepage`, `qa-api-security.mjs` `[QA-A01]` |
| TC-A02 | **PASS** | `test:business` (chuẩn hóa chữ hoa/khoảng trắng, 409 duplicate) |
| TC-A03 | **PASS** | `test:business` (HttpOnly, SameSite=Lax, SHA-256 `token_hash` trong DB) |
| TC-A04 | **PASS** | `test:business` (thông báo lỗi 401 đồng nhất) |
| TC-A05 | **PASS** | `test:business`, `test:homepage` (logout thu hồi cookie & session DB) |
| TC-A06 | **PASS** | `test:homepage` (`session refresh`), `qa-ui-responsive.mjs` |
| TC-A07 | **PASS** | `test:business` (401 cho `/api/auth/me`, `/api/bookings`, `/api/trips`, `/api/admin/dashboard`) |
| TC-A08 | **PASS** | `test:business`, `qa-api-security.mjs` `[QA-H01]`, `qa-ui-responsive.mjs` `[UI-ADMIN-DENY-USER]` |
| TC-A09 | **PASS** | `test:business` (`PATCH /api/users/me` cập nhật tên/SĐT, chặn gửi `role: "ADMIN"` 400) |
| TC-A10 | **PASS** | `scripts/test-change-password.mjs` (10/10 PASS), `scripts/test-features-ui.mjs` (1440/768/390, 0px overflow) |
| TC-A11 | **PASS** | `scripts/test-forgot-password.mjs` (11/11 PASS qua SMTP TCP thực tế), `scripts/test-features-ui.mjs` (1440/768/390) |
| TC-A12 | **BLOCKED** | `[QA-A02]`/`[QA-A03]` PASS khởi tạo redirect 302 + state cookie Google/Facebook; luồng đăng nhập end-to-end với tài khoản Google/Facebook thật bị chặn do yêu cầu tương tác/2FA ngoài |
| TC-A13 | **BLOCKED** | `[QA-A02]` xác nhận `apple.configured=false` (thiếu env Apple) và trả HTML báo đang phát triển (400) |
| TC-A14 | **PASS** | Phát hiện `BUG-001` (Reflected XSS ở `error_description`) -> Đã sửa và kiểm tra lại PASS tại `[QA-A04]` |

### Nhóm B: Tìm kiếm và khám phá dịch vụ
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-B01 | **PASS** | `test:api` (`hotels` defaults/total), `qa-ui-responsive.mjs` `[UI-SEARCH-*]` |
| TC-B02 | **PASS** | `test:api` (`restaurants` defaults/total) |
| TC-B03 | **PASS** | `test:api` (`attractions` defaults/total) |
| TC-B04 | **PASS** | `test:api` (`search`, `city`, `region`, `destinationId` khớp SQL) |
| TC-B05 | **PASS** | `test:api` (`places kind=...`, `attractions categoryId=...`) |
| TC-B06 | **PASS** | `test:api` (`hotel stars count`, từ chối `stars=0/6/abc` 400) |
| TC-B07 | **PASS** | `test:api` (phân trang `page=2&limit=3`, vượt trang cuối, từ chối tham số sai) |
| TC-B08 | **PASS** | `scripts/test-search-sorting.mjs` (24/24 PASS cho `hotels`, `restaurants`, `attractions`, `places`), `scripts/test-features-ui.mjs` |
| TC-B09 | **PASS** | `[QA-B01]` (`/api/destinations?service=hotels` trả 5 điểm đến), `DestinationChoice` hoạt động |
| TC-B10 | **PASS** | `[UI-DETAIL-1440/768/390]`, `[UI-DETAIL-REST-ATTR]` |
| TC-B11 | **PASS** | `test:api` (`TRIPMATE_NO_MATCH_9702`), `[UI-SEARCH-EMPTY]` |
| TC-B12 | **PASS** | `test:api` (`abc/0/-1/2147483648` -> 400, `2147483647` -> 404, sai loại -> 404) |
| TC-B13 | **PASS** | `[QA-B01]`, `audit-db.mjs`: 250/250 địa điểm có tọa độ hợp lệ trong phạm vi Việt Nam |
| TC-B14 | **PASS** | Data Quality Audit trên DB chính `tripmate` (xem mục riêng trong `API_TEST_REPORT.md`) |

### Nhóm C: Đặt dịch vụ và quản lý đơn hàng
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-C01 | **PASS** | `test:business`, `qa-api-security.mjs` `[QA-C01]` |
| TC-C02 | **PASS** | `test:business`, `qa-api-security.mjs` `[QA-C02]` |
| TC-C03 | **PASS** | `qa-api-security.mjs` `[QA-C03]` |
| TC-C04 | **PASS** | `test:business` (quá khứ, `2030-02-30`, `checkOut <= checkIn`, >31 đêm -> 400) |
| TC-C05 | **PASS** | `test:business` (`hotel availability requires price and rooms every night`), `[QA-C01]` |
| TC-C06 | **PASS** | `test:business` (vượt `capacity` bàn), `[QA-C01]` (`adults=4` vượt `max_adults=2` -> `available=false`) |
| TC-C07 | **PASS** | `[QA-C01]` (`1200000.25 + 1500000.75 = 2700001.00`, giảm 5% thành viên = `2565000.95`) |
| TC-C08 | **PASS** | `bookingSchema` (`contactName`, `contactEmail`, `contactPhone`) + `test:business` |
| TC-C09 | **PASS** | `qa-ui-responsive.mjs` `[UI-BOOKING-LOGIN-PRESERVE]` |
| TC-C10 | **PASS** | `qa-ui-responsive.mjs` (`account-bookings-1440x900.png`) + `[QA-D01]` |
| TC-C11 | **PASS** | `test:business` + `[QA-C01]` + `[QA-D01]` |
| TC-C12 | **PASS** | `test:business` (hủy hoàn tồn kho 1 lần kể cả retry đồng thời), `[QA-C01]`..`[QA-C03]` |
| TC-C13 | **PASS** | `[QA-C01]` (`expectedTotal: "1000000.00"` -> từ chối 409 khi lệch giá DB) |
| TC-C14 | **PASS** | `test:business` (hotel & restaurant race -> `[201, 409]`), `[QA-C02]`, `[QA-C03]` (ticket race -> `[201, 409]`) |
| TC-C15 | **PASS** | `test:business` (`retry booking returns same ID`), `[QA-C03]` (cùng key + khác payload -> 409) |
| TC-C16 | **PASS** | `test:business`, `[QA-C03]` (item 2 lỗi 409 -> item 1 `reserved_rooms = 0`) |

### Nhóm D: Thanh toán
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-D01 | **PASS** | `[QA-D01]`, `[UI-PAYMENT-FLOW]` |
| TC-D02 | **PASS** | `[QA-D01]` (`PAID` + `CONFIRMED` + `TP-...`), `[UI-PAYMENT-FLOW]` |
| TC-D03 | **PASS** | `[QA-D02]` (kịch bản `FAILURE` -> `attempt.status = FAILED`) |
| TC-D04 | **PASS** | `[QA-D02]` (`/api/payments/[id]/cancel` -> `CANCELLED`) |
| TC-D05 | **PASS** | `[QA-D01]`, `[QA-D02]` (`payment_attempts`, `payment_events`, `payment_flow_history`, `payment_status_history`) |
| TC-D06 | **PASS** | `[QA-D01]` (lặp `Idempotency-Key` trả cùng `attempt.id`; đơn đã trả từ chối 409) |
| TC-D07 | **PASS** | `[QA-D01]` (từ chối đơn đã thanh toán 409), `test:business` (đơn 0đ không thu tiền trước) |
| TC-D08 | **PASS** | `[QA-D02]` (hết `expires_at` -> `/reconcile` chuyển `EXPIRED`) |
| TC-D09 | **PASS** | `[UI-PAYMENT-FLOW]` (tải lại trang giữ nguyên phiên `AWAITING_CONFIRMATION` và xác nhận thành công) |
| TC-D10 | **PASS** | `[QA-D02]` (hủy đơn đã `PAID` -> tạo `payment_refunds` -> `/refunds/retry` -> `REFUNDED`) |
| TC-D11 | **PASS** | `[QA-D01]`, `[QA-D02]` (nhất quán trạng thái và số tiền `bookings` & `payments`) |
| TC-D12 | **PASS** | `[UI-PAYMENT-FLOW]` (không chứa từ `demo`, `mô phỏng`, `giả lập` trong `.pop-payment-card`) |

### Nhóm E: AI Travel Planner – Gemini
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-E01 | **PASS** | `test:ai` `[AI-API-01]`, `[AI-API-02]` |
| TC-E02 | **PASS** | `test:ai` `[AI-CHAT-LIVE]`, `[AI-CHAT-01]` |
| TC-E03 | **PASS** | `test:ai` `[AI-API-03]`, `[AI-API-04]`, `[AI-API-05]` |
| TC-E04 | **PASS** | `test:ai` `[AI-API-06]` (JSON + markdown-fenced JSON qua Zod) |
| TC-E05 | **PASS** | `test:ai` `[AI-PROTO-02]`, `test:homepage` (100% `placeId` thuộc DB & đúng điểm đến) |
| TC-E06 | **PASS** | `test:ai` `[AI-API-06]` (giá chuẩn hóa từ DB) |
| TC-E07 | **PASS** | `test:ai` `[AI-PROTO-03]` (chuẩn hóa giờ hợp lệ, không chồng lấn) |
| TC-E08 | **PASS** | `test:ai` `[AI-API-13]`, `[AI-API-16]` |
| TC-E09 | **PASS** | `test:ai` `[AI-API-12]` |
| TC-E10 | **PASS** | `test:ai` `[AI-API-15]` (requestId đồng thời giữ nguyên 1 `tripId`) |
| TC-E11 | **PASS** | `test:ai` `[AI-API-01]`, `[AI-CHAT-LIVE]`, `[AI-UI-GEMINI-1440]` (gọi thật `gemini-3.1-flash-lite`) |
| TC-E12 | **PASS** | `test:ai` `[AI-API-11]` (`NO_API_KEY` -> `TRIPMATE_AI`), `[AI-API-08]` (`AUTH_ERROR` 401 -> fallback) |
| TC-E13 | **PASS** | `test:ai` `[AI-API-07/09/10]`, `[AI-PROTO-01]` (mock 429, timeout, 503, empty, invalid JSON) |
| TC-E14 | **PASS** | `test:ai` `[AI-UI-GEMINI-1440]`, `[AI-UI-1440/768/390]` |

### Nhóm F: Lịch trình và quản lý chuyến đi
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-F01 | **PASS** | `qa-api-security.mjs` `[QA-F01]` |
| TC-F02 | **PASS** | `test:homepage` (`description edits retain idempotency receipt`), `[QA-F01]` |
| TC-F03 | **PASS** | `[QA-F01]` (`OWNER` xóa thành công 200; `EDITOR` bị chặn 403) |
| TC-F04 | **PASS** | `[QA-F01]` (thêm/sửa/xóa hoạt động trong ngày) |
| TC-F05 | **PASS** | `test:homepage` (`reorder changes first activity`), `[QA-F01]` (`items/reorder`) |
| TC-F06 | **PASS** | `[QA-F01]` (`/budget` tính đúng `estimatedCost=1200000`) |
| TC-F07 | **PASS** | `[QA-F01]` (liên kết & gỡ liên kết booking vào trip) |
| TC-F08 | **PASS** | `[QA-F01]` (`VIEWER` 403 khi sửa, `EDITOR` 403 khi xóa trip) |
| TC-F09 | **PASS** | `test:homepage` (`back retains edited itinerary`, `browser saves real itinerary`) |
| TC-F10 | **PASS** | `[UI-TRIP-MAP]` (Google Maps place links hoạt động; ghi nhận `BUG-003` component `TripRouteMap` chưa mount) |

### Nhóm G: Trang cá nhân và chức năng người dùng
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-G01 | **PASS** | `qa-ui-responsive.mjs` (`account-profile-1440x900.png`) |
| TC-G02 | **PASS** | `test:business`, `qa-api-security.mjs` |
| TC-G03 | **PASS** | `[QA-G01]` (chấp nhận HTTPS URL, từ chối `javascript:alert(1)` 400) |
| TC-G04 | **PASS** | `qa-ui-responsive.mjs` (`account-bookings-1440x900.png`) |
| TC-G05 | **PASS** | `qa-ui-responsive.mjs` (`trip-detail-map-1440x900.png`) |
| TC-G06 | **PASS** | `[QA-G01]` (`POST/GET /api/favorites`) |
| TC-G07 | **PASS** | `[QA-G01]` (`POST/GET /api/places/[id]/reviews`) |
| TC-G08 | **PASS** | `qa-ui-responsive.mjs` `[UI-EMPTY-STATE]` (`account-empty-bookings-1440x900.png`) |

### Nhóm H: Admin
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-H01 | **PASS** | `test:homepage`, `[UI-ADMIN-DENY-USER]`, `[UI-ADMIN-1440/768/390]` |
| TC-H02 | **PASS** | `[QA-H02]`, `admin-dashboard-1440x900.png` |
| TC-H03 | **PASS** | `[QA-H02]` (disable user -> login 401 -> active -> login 200), `admin-users-1440x900.png` |
| TC-H04 | **PASS** | `[QA-H02]` (create/patch/delete place), `admin-places-1440x900.png` |
| TC-H05 | **PASS** | `test:business` (chặn giảm tồn phòng dưới mức đã giữ 409) |
| TC-H06 | **PASS** | `test:business` (quản lý bàn ACTIVE/INACTIVE & lịch mở cửa, chặn xóa bàn đang có đặt chỗ) |
| TC-H07 | **PASS** | `test:business` (quản lý `ticket-types` & `ticket-inventory`) |
| TC-H08 | **PASS** | `test:business` (`bookingStatusPatch`, `paymentStatusPatch` PAID/REFUNDED), `admin-bookings-1440x900.png` |
| TC-H09 | **PASS** | `[QA-H02]` (`PATCH /api/admin/reviews/[id]` ẩn/hiện review) |
| TC-H10 | **PASS** | `[QA-H01]` (13 nhóm endpoint `/api/admin/*` đều trả 401 khi ẩn danh & 403 khi USER) |

### Nhóm I: UI/UX và Responsive
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-I01 | **PASS** | `qa-ui-responsive.mjs` (`1440×900`: 0px overflow, 0 ảnh vỡ, 0 lỗi console) |
| TC-I02 | **PASS** | `qa-ui-responsive.mjs` (`768×1024`: 0px overflow, 0 ảnh vỡ, 0 lỗi console) |
| TC-I03 | **PASS** | `qa-ui-responsive.mjs` (`390×844`: 0px overflow, 0 ảnh vỡ, 0 lỗi console) |
| TC-I04 | **PASS** | `test:homepage` (keyboard nav, Escape đóng menu/modal), `qa-ui-responsive.mjs` |
| TC-I05 | **PASS** | `qa-ui-responsive.mjs` (`brokenImages=[]`, `[UI-SEARCH-EMPTY]`, `[UI-EMPTY-STATE]`) |
| TC-I06 | **PASS** | `[UI-ADMIN-1440]`, `[UI-ADMIN-768]`, `[UI-ADMIN-390]` (0px overflow, 0 lỗi console) |

### Nhóm J: API, Kỹ thuật và Bảo mật
| ID | Trạng thái | Bằng chứng thực thi |
|---|---|---|
| TC-J01 | **PASS** | `npx tsc --noEmit` -> exit 0 (cả trước và sau sửa lỗi) |
| TC-J02 | **PASS** | `npm run lint` -> exit 0 (cả trước và sau sửa lỗi) |
| TC-J03 | **PASS** | `npx prisma validate` PASS, `npm run test:migrations` PASS (6 migrations, 43 bảng ứng dụng / 44 base tables, 0 Prisma drift) |
| TC-J04 | **PASS** | `npm run build` -> exit 0 (38 static/partial pages + API routes) |
| TC-J05 | **FAIL** | `npm audit --omit=dev` báo 3 lỗ hổng mức High trong `effect <=3.22.0` (chuỗi `@prisma/config` -> `prisma` CLI) (`BUG-004`) |
| TC-J06 | **PASS** | `test:api`, `test:business`, `test:disconnect` (10/10 PASS) |
| TC-J07 | **PASS** | `test:api`, `[QA-J01]` (SQLi payloads không gây 500 hay lộ dữ liệu) |
| TC-J08 | **PASS** | `[QA-J05]`, `[QA-A04]` (đã sửa `BUG-001` và kiểm chứng lại PASS) |
| TC-J09 | **PASS** | `test:business`, `test:homepage` (403 `CSRF_FAILED` khi thiếu header/sai Origin) |
| TC-J10 | **PASS** | `[QA-J02]`, `test:business`, `test:ai` (IDOR bị từ chối 403/404) |
| TC-J11 | **PASS** | `[QA-J03]` (HTTP 429 `RATE_LIMITED`), `test:ai` `[AI-EDGE-08]` |
| TC-J12 | **PASS** | `[QA-J04]` (0 secret lộ ở SSR HTML & 13 JS chunks), `test:business` (chặn gửi `price`/`PAID` giả mạo) |
