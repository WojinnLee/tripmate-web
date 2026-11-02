# Kết quả kiểm thử Backend API — Phase 1 và Phase 2

Ngày kiểm tra: 02/11/2026 (Asia/Saigon).

Phần đầu lưu kết quả Phase 1 trước khi triển khai bảng nghiệp vụ; kết quả Phase 2 hiện tại ở cuối tài liệu.

## Môi trường

- Windows PowerShell, Node.js 22.22.2, npm 10.9.7.
- Next.js 16.4.4 production build; Prisma Client/CLI 7.10.1.
- MySQL local thực tế, kết nối qua @prisma/adapter-mariadb và đối chiếu độc lập bằng SELECT.
- Database: 14 bảng; 250 places = 50 HOTEL + 100 RESTAURANT + 100 ATTRACTION.
- Có 150 địa điểm thiếu ít nhất một tọa độ và 8 địa điểm không có ảnh. Không tạo dữ liệu kiểm thử.

## Kiểm tra bắt buộc

| Kiểm tra | Kết quả |
|---|---|
| npx tsc --noEmit | PASS |
| npm run lint | PASS |
| npx prisma validate | PASS |
| npx prisma generate | PASS |
| npm run build | PASS, đủ 8 endpoint dynamic |
| npm run test:api | PASS: 112 ca với HTTP production và MySQL thật, 0 NOT RUN |
| Mất kết nối MySQL | PASS: 8 endpoint trả 500 với error.code=INTERNAL_ERROR, không trả chi tiết kết nối |

## Nội dung kiểm thử tích hợp

- Mặc định page=1/limit=10; phân trang trang 2 so ID với SQL; tổng sau lọc và tổng trang đúng.
- page=0, limit=-1, limit=1000, số thập phân, sai kiểu, giá trị rỗng, số mũ, offset tràn, tham số lặp đều 400.
- Danh sách rỗng do search không khớp và trang vượt cuối.
- ID sai định dạng/ngoài phạm vi: 400; ID không tồn tại và ID khác loại dịch vụ: 404.
- Đủ các kind; stars, categoryId, destinationId, city, region và search đối chiếu số đếm SQL.
- Tìm kiếm khác hoa thường với collation utf8mb4_bin. Chuỗi có ký tự SQL không làm thay đổi truy vấn.
- Chi tiết từng loại, quan hệ, Decimal chuỗi, DateTime ISO, dữ liệu null.
- Địa điểm không có ảnh: thumbnail=null và place_images=[]. URL ảnh là NOT NULL trong schema, nên không tạo fixture url=null trái schema.
- Tọa độ thiếu giữ null; phòng không có giá giữ reference_price=null; không sinh tồn phòng.
- Cờ dữ liệu demo và quan hệ ảnh phòng được giữ nguyên.
- Lỗi 500 kiểm tra trên một process riêng với cổng database không có dịch vụ, không sửa .env; so khớp toàn bộ JSON lỗi ở cả 8 endpoint.

## Các vấn đề đã xử lý

- API places cũ chưa có count toàn bộ, bộ lọc, phân trang và message/error thống nhất.
- Không dùng mode=insensitive của Prisma MySQL; dùng LOWER/LOCATE với Prisma.sql ràng buộc tham số để xử lý collation binary hiện có.
- Tách serialization để giữ độ chính xác Decimal/BigInt, Date ISO và null.
- Không log object lỗi driver có nguy cơ chứa chi tiết kết nối.
- Dùng params dạng Promise theo tài liệu Next.js cài tại node_modules; giữ cacheComponents và không thêm runtime config.
- Đổi tên config Prisma để các lệnh CLI mặc định tìm đúng cấu hình.

## Giới hạn và tái chạy

Không thay đổi schema/dữ liệu MySQL; không sửa .env; không commit/push. Không thực hiện Auth, Booking, Trip Planner vì chưa có bảng. Các ca tích hợp kiểm tra ảnh và phòng hiện có, không mô phỏng mọi tổ hợp dữ liệu tương lai. Chưa kiểm thử tải lớn; bước tìm kiếm lấy danh sách ID khớp trước khi Prisma phân trang tại MySQL, phù hợp dữ liệu danh mục hiện tại.

Lệnh và hướng dẫn PowerShell ở README. Script test chỉ in nhãn ca kiểm tra và tổng hợp lỗi đã lược bỏ chi tiết kết nối. Nếu mất kết nối hoặc assertion thất bại, script trả exit code 1; nếu thiếu fixture nullable, in NOT RUN. Khi thay dữ liệu local, số lượng có thể đổi; các assertion tính tổng trực tiếp từ MySQL thay vì cố định 250.


## Phase 2 — Kết quả thực tế hiện tại

Ngày 02/11/2026, MySQL 8.4.13, Node.js 22.22.2, Prisma 7.10.1 và Next.js 16.4.4 production build. Mọi fixture Auth/Booking/Payment/Planner được ghi trên database test riêng, không ghi fixture vào tripmate.

| Kiểm tra | Kết quả |
|---|---|
| npx prisma validate | PASS |
| npx prisma generate | PASS |
| npx tsc --noEmit | PASS |
| npm run lint | PASS |
| npm run build | PASS; 53 mẫu URL API, 69 HTTP method handlers |
| npm run test:business | PASS: 92 nhóm kiểm tra, 0 FAIL, 0 NOT RUN |
| Regression catalog bên trong test:business | PASS: 112 ca, 0 NOT RUN |
| Regression catalog trên database chính, chỉ SELECT/GET | PASS: 112 ca, 0 NOT RUN |
| npm run test:disconnect | PASS: 10 ca 500 chuẩn, không lộ chi tiết kết nối |
| npm run test:migrations | PASS: replay ba migration từ MySQL trống, 35 bảng vật lý, 40 CHECK, không drift |
| Prisma migrate status/diff trên test và chính | PASS: history cập nhật, không khác biệt schema |
| V1 trước/sau migration, seed và test | PASS: 14 bảng khớp số dòng và SHA-256 từng bảng; 250 places giữ nguyên |

92 là số **nhóm kiểm tra**, nhiều nhóm có nhiều request/assertion; một nhóm gọi toàn bộ 112 ca catalog. Không cộng 92 và 112 để khẳng định 204 ca độc lập. Test thời gian hoàn tất dùng time-shift trên các fixture nghiệp vụ mới trong test DB; không sửa ngày/dữ liệu crawl V1. Cookie được kiểm tra qua HTTP Node fetch với cookie jar thủ công, không phải browser E2E.

Database nghiệp vụ test: `tripmate_test_1793629246917`. Database replay trống được tạo riêng. Các database test, log và JSON kết quả được giữ local, không vào Git. Thử nghiệm migration đầu tiên phát hiện giới hạn CHECK/FK ON UPDATE CASCADE của MySQL; đã sửa sang NO ACTION và chạy trên bản sao mới trước khi áp dụng chính. Test expiry ban đầu bị fixture raw driver ghi Date theo giờ máy; đã đổi fixture dùng UTC_TIMESTAMP và chạy lại qua. MySQL tự bỏ index FK ngầm trên database chính đã được xử lý bằng migration bảo toàn index có điều kiện; đã đối chiếu không drift.

### Các nhóm kiểm tra đã chạy

1. PASS — isolated test database retains all V1 row hashes
2. PASS — demo seed is repeatable and preserves admin data
3. PASS — register and login four independent users
4. PASS — registration normalizes email and rejects duplicates
5. PASS — registration cannot accept ADMIN role
6. PASS — password validation and malformed JSON body
7. PASS — login wrong password and nonexistent account use generic errors
8. PASS — session cookie flags and hashed database token
9. PASS — anonymous denied /api/auth/me
10. PASS — anonymous denied /api/bookings
11. PASS — anonymous denied /api/trips
12. PASS — anonymous denied /api/admin/dashboard
13. PASS — USER cannot read admin endpoints
14. PASS — CSRF requires expected origin and custom header
15. PASS — profile update and mass assignment rejection
16. PASS — expired DB session rejected; login creates a new session
17. PASS — logout revokes replayed cookie and is idempotent
18. PASS — hotel availability requires price and rooms every night
19. PASS — hotel rooms and exact daily rates endpoints
20. PASS — hotel invalid dates/quantity: checkIn=2030-02-30&checkOut=2030-03-02
21. PASS — hotel invalid dates/quantity: checkIn=2026-11-09&checkOut=2026-11-09
22. PASS — hotel invalid dates/quantity: checkIn=2026-11-09&checkOut=2026-12-14
23. PASS — hotel invalid dates/quantity: checkIn=2026-11-09&checkOut=2026-11-11&quantity=0
24. PASS — past booking rejected
25. PASS — room cannot be booked at another hotel
26. PASS — booking requires idempotency key and rejects client price
27. PASS — hotel booking calculates total, snapshots prices, reserves all nights
28. PASS — retry booking returns same ID and no double reservation
29. PASS — other user cannot inspect or cancel booking
30. PASS — hotel sold out rejects additional rooms
31. PASS — missing daily rate rejects transaction without partial hold
32. PASS — admin cannot reduce room total below holds or delete held stock
33. PASS — changing rate does not rewrite transaction snapshot
34. PASS — cancel returns hotel inventory exactly once under concurrent retries
35. PASS — two users racing for last hotel room yield one success
36. PASS — same user racing same idempotency key produces one booking
37. PASS — restaurant availability and capacity validation
38. PASS — restaurant scheduling rejects outside hours, too long and foreign table
39. PASS — restaurant reservation does not invent food prepayment
40. PASS — restaurant overlap rejected but adjacent window allowed
41. PASS — cannot deactivate occupied table or erase its history
42. PASS — schedule update/delete cannot invalidate reservations
43. PASS — restaurant cancel frees table once
44. PASS — two users racing same table yield one reservation
45. PASS — inactive restaurant table cannot be booked
46. PASS — ticket types and availability expose configured prices
47. PASS — ticket quantity and service ownership validation
48. PASS — ticket reservation, sold out, cancel and refund stock
49. PASS — ticket race cannot oversell and admin cannot undercut holds
50. PASS — inactive ticket type cannot be booked
51. PASS — mixed hotel/restaurant/ticket booking holds and releases all services
52. PASS — multi-item failure rolls back earlier holds and booking row
53. PASS — payment request is pending with server amount; repeat is idempotent
54. PASS — payment cannot trust client PAID/amount or another owner
55. PASS — payment confirmation requires confirmed booking
56. PASS — admin confirms booking then records actual receipt once
57. PASS — refund allowed only after cancellation; cancellation does not pretend refund
58. PASS — cancelled booking cannot be resurrected; completed before service rejected
59. PASS — failed payment can retry without creating a second record
60. PASS — duplicate transaction reference is rejected atomically
61. PASS — zero-prepayment restaurant booking rejects unnecessary payment record
62. PASS — completed service keeps inventory and cannot be cancelled
63. PASS — booking listings are paginated and scoped
64. PASS — create trip persists days and OWNER membership
65. PASS — trip date validation and outsider access denied
66. PASS — OWNER adds EDITOR and VIEWER; members never leak password hashes
67. PASS — VIEWER cannot edit and EDITOR cannot manage members/delete trip
68. PASS — trip partial title update preserves budget and status
69. PASS — trip cannot add out-of-range day or shrink across existing days
70. PASS — day delete/add/note and duplicate prevention
71. PASS — add catalog place and custom activity with exact Decimal cost
72. PASS — activity note PATCH preserves estimated cost
73. PASS — activity rejects invalid time pair and another trip day
74. PASS — reorder exact day membership; reject duplicate/missing IDs
75. PASS — budget uses MySQL saved costs and reports overspend/missing actual
76. PASS — link own booking idempotently and reject another users booking
77. PASS — OWNER cannot be removed or downgraded; removed member loses access
78. PASS — delete activity and trip cascades planner data only
79. PASS — admin list/filter/pagination and USER denial: room-rates
80. PASS — admin list/filter/pagination and USER denial: room-inventory
81. PASS — admin list/filter/pagination and USER denial: restaurant-tables
82. PASS — admin list/filter/pagination and USER denial: restaurant-schedules
83. PASS — admin list/filter/pagination and USER denial: ticket-types
84. PASS — admin list/filter/pagination and USER denial: ticket-inventory
85. PASS — admin CRUD for unreferenced rate/inventory/table/schedule/ticket
86. PASS — admin rejects negative totals, precision loss and invalid relations
87. PASS — database CHECK rejects invalid inventory independently of HTTP
88. PASS — dashboard stats match database payment totals
89. PASS — admin disables user and revokes existing sessions
90. PASS — persistent login rate limit blocks brute force
91. PASS — existing 8 catalog APIs: full regression suite
92. PASS — all V1 data unchanged after write/concurrency tests

### Chạy lại

Theo README: backup → db:test:prepare → kiểm tra/đánh dấu baseline nếu cần → migrate deploy trên test → build → test:business → test:disconnect → test:migrations. Test runner từ chối database không có tên tripmate_test_<timestamp>, xác minh DATABASE() thực tế rồi mới ghi fixture. Seed được chạy hai lần và so toàn bộ snapshot để kiểm tra không ghi đè dữ liệu. Test concurrency dùng Promise.all gửi HTTP thực đến hai tài khoản/cùng tài nguyên.

Log/kết quả local: `.local/business-test-results.json`, `.local/business-test-server.log`, `.local/disconnect-test-results.json`, `.local/migration-replay.json`, `.local/main-readonly-results.json`. Các file này không vào Git vì có dữ liệu môi trường test.

### NOT RUN / ngoài phạm vi

- Kiểm thử trình duyệt/frontend E2E, UI login hoặc thanh toán: NOT RUN; Phase 2 chỉ triển khai Backend.
- Load test nhiều worker/nhiều máy, soak test và fault injection mất kết nối giữa transaction: NOT RUN. Đã chạy race HTTP cho phòng, bàn, vé và idempotency, chưa khẳng định chịu tải production.
- Payment gateway VNPay/MoMo, chuyển tiền/hoàn tiền ngân hàng, email verification, quên mật khẩu: NOT RUN, chưa tích hợp.
- Google Maps, Gemini AI, Group Chat: NOT RUN, dành giai đoạn sau.
- Chưa test mọi tổ hợp 250 địa điểm; test dùng một bộ dịch vụ có cấu hình đầy đủ và thêm tài nguyên tạm cho CRUD trên test DB.

Không commit/push. Không reset/db push/truncate dữ liệu. Các thao tác ghi trên database chính chỉ gồm migration bổ sung được backup/kiểm tra và seed nghiệp vụ demo có ghi rõ nguồn gốc; tài khoản/booking/trip test chỉ ở database riêng.
