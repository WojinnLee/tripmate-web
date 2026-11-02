# Báo cáo bàn giao Backend TripMate Phase 2

Ngày 02/11/2026 (Asia/Saigon). Đã triển khai và kiểm tra trên codebase hiện có; không commit hoặc push. Phạm vi là Backend, frontend chưa nối API mới.

## 1. Database và dữ liệu V1

- MySQL thực tế 8.4.13, Next.js 16.4.4, Prisma Client/CLI 7.10.1, Node.js 22.22.2, npm 10.9.7.
- 14 bảng V1 được bảo toàn; thêm 20 bảng nghiệp vụ, tổng 34 bảng ứng dụng. Có thêm bảng hệ thống _prisma_migrations nên MySQL có 35 bảng vật lý.
- Bảng mới: users, user_sessions, auth_rate_limits, room_inventory, room_rates, restaurant_tables, restaurant_schedules, restaurant_reservations, ticket_types, ticket_inventory, bookings, booking_items, booking_status_history, payments, payment_status_history, trips, trip_members, trip_days, trip_items, trip_bookings.
- Ba FK ghép hotel_details/restaurant_details/attraction_details.[place_id, kind] → places.[id, kind] vẫn tồn tại. PK/FK V1 không đổi.
- Booking tái sử dụng room_types.id và places.id; vé gắn attraction_details, bàn/lịch gắn restaurant_details. Booking item liên kết booking/place/room/ticket; reservation gắn một item và một bàn. Payment unique booking_id; history có actor FK users.
- Trip thuộc owner users, có thành viên/ngày/hoạt động. Trip_members và trip_bookings dùng composite PK cho quan hệ N–N; ngày unique theo trip/date và trip/day_number.
- 14 bảng V1 khớp hoàn toàn số dòng và SHA-256 nội dung trước/sau migration, seed và test. Places vẫn 250 = 50 HOTEL + 100 RESTAURANT + 100 ATTRACTION. Không chỉnh dữ liệu crawl để qua test.

## 2. Backup và migration

Backup toàn bộ đầu tiên: `backups/tripmate-2026-11-02T14-17-53-417Z.sql`, khoảng 1,07 MB. Backup đã được kiểm checksum, restore sang MySQL test và đối chiếu từng bảng. Có backup đầy đủ bổ sung trước bước bảo toàn index, lưu trong backups/. Các bản backup và .local được gitignore.

| Migration | Database chính | Kiểm tra riêng |
|---|---|---|
| 0_v1_baseline | Đánh dấu applied; không chạy CREATE lại trên V1 có dữ liệu | SQL thật đã chạy trên database trống |
| 202611020001_phase2_business | Đã áp dụng, thêm 20 bảng/FK/CHECK/index | Đã chạy trên clone V1 và database trống |
| 202611020002_preserve_detail_indexes | Đã áp dụng, chỉ tạo index còn thiếu | Đã chạy trên clone và database trống |

Ba unique index [place_id, kind] của các bảng detail dư thừa về tính duy nhất vì place_id đã là PK; chúng đáp ứng quan hệ 1–1 ghép của Prisma, không đổi dữ liệu. MySQL có thể tự bỏ index FK ngầm khi unique tương đương xuất hiện, nên migration thứ ba bảo toàn index có tên rõ ràng. Prisma diff trên test và chính hiện không có khác biệt. Tổng CHECK thực tế: 40, gồm V1 và các quy tắc nghiệp vụ mới.

Không migrate reset, db push, truncate, drop bảng, đổi remote, git reset hoặc force push. Không ghi fixture test lên database chính. Thao tác ghi chính chỉ gồm migration bổ sung đã backup/kiểm tra và seed demo có nguồn gốc rõ ràng.

## 3. API đã triển khai

Có 53 mẫu URL với 69 HTTP handlers, trong đó 8 GET catalog cũ và 61 handler Phase 2 trên 45 mẫu URL mới.

- Auth: register/login/logout/me và PATCH profile; Argon2id, iron-session + MySQL session token hash, session 7 ngày, cookie HttpOnly/SameSite/Secure production, kiểm tra role/status trực tiếp, CSRF Origin/custom header và rate limit MySQL.
- Inventory: hotel availability/rooms, room rates, restaurant availability theo bàn/khung giờ/sức chứa/lịch, attraction ticket types/availability.
- Booking: tạo nhiều dịch vụ bằng transaction, tổng giá server, snapshot, idempotency, lịch sử trạng thái, danh sách/chi tiết, hủy và hoàn tồn một lần. Race phòng/bàn/vé đã kiểm tra qua HTTP thật.
- Payment: tạo PENDING theo số tiền booking, thu tại dịch vụ/nội bộ, Admin xác nhận PAID/FAILED/REFUNDED, history và unique transaction reference. Không giả vờ thu/hoàn tiền online.
- Planner: CRUD trip, ngày, item, reorder, thành viên OWNER/EDITOR/VIEWER, ngân sách Decimal từ MySQL, liên kết booking của bản thân. Mutation khóa trip và kiểm tra quyền trong transaction.
- Admin: dashboard, danh sách/khóa tài khoản USER, danh sách/trạng thái đơn, xác nhận payment, CRUD giá/tồn phòng, bàn/lịch và vé/tồn vé. Không giảm total dưới reserved hoặc xóa lịch sử giao dịch.

Không còn endpoint bắt buộc nào trong yêu cầu Phase 2 đang để trống. Các giới hạn dưới đây là chính sách/phần chưa tích hợp, không phải trả thành công giả.

## 4. Kiểm tra từng chức năng

Chi tiết request/response, validation, quyền và HTTP ở [API.md](API.md). Lệnh chạy thực tế ở [POWERSHELL.md](POWERSHELL.md), cấu hình ở [README](../README.md).

| Luồng | Cách kiểm tra |
|---|---|
| Authentication | Register email mới, login lấy cookie, GET me, PATCH profile, logout rồi replay cookie nhận 401; duplicate 409, USER gọi Admin 403 |
| Khách sạn | Đọc availability với checkIn/checkOut/quantity, POST booking HOTEL + Idempotency-Key, kiểm tra tổng giá từng đêm và tồn giảm, hủy kiểm tra tồn hoàn |
| Nhà hàng | Availability date/startTime/endTime/guestCount, chọn tableId, POST RESTAURANT; trùng khoảng/thừa sức chứa bị 409, hủy mở lại bàn |
| Vé | Đọc tickets/availability, POST ATTRACTION đúng ticketTypeId/date/quantity; hết tồn bị 409, hủy hoàn vé |
| Payment | POST method chỉ tạo PENDING, Admin CONFIRMED booking rồi PAID với phiếu thu; hủy không tự REFUNDED; Admin ghi REFUNDED sau khi hoàn tiền thực tế |
| Planner | POST trip tự có ngày/OWNER, thêm item catalog/tùy chỉnh, PATCH note/reorder, thêm EDITOR/VIEWER, GET budget; người ngoài/VIEWER mutation bị 403 |
| Admin | Tạo Admin bằng CLI mật khẩu tự nhập, login, GET dashboard/users/bookings, PUT rates/inventory; chỉnh total dưới reserved phải 409 |

Seed trên database chính đã tạo một bộ cấu hình demo: hotelId=1, roomTypeId=1, restaurantId=51, tableId=1, attractionId=151, ticketTypeId=1. Ngày 09/11–08/12/2026, phòng 1.000.000 VND/đêm/tổng 2, bàn 4 khách 09:00–22:00/tối đa 120 phút, vé 100.000 VND/tổng 10/ngày. Đây là cấu hình đồ án, không phải báo giá/tồn nhà cung cấp. Seed chạy lặp không ghi đè cấu hình Admin, không tạo Admin mặc định.

Database chính chưa có tài khoản Admin. Dùng npm run admin:create theo README với ADMIN_EMAIL/ADMIN_NAME/ADMIN_PASSWORD nhập an toàn; không có mật khẩu cố định công khai và không tự nâng tài khoản USER đã tồn tại.

## 5. Kết quả kiểm thử

| Kiểm tra | Kết quả thực tế |
|---|---|
| Prisma validate/generate | PASS |
| TypeScript --noEmit | PASS |
| ESLint | PASS |
| Production build | PASS |
| Nghiệp vụ test MySQL riêng | 92 nhóm PASS, 0 FAIL, 0 NOT RUN |
| Regression 8 GET trên test | 112 ca PASS, 0 NOT RUN |
| Regression 8 GET trên database chính, chỉ đọc | 112 ca PASS, 0 NOT RUN |
| Mất kết nối MySQL | 10 ca PASS, gồm 8 GET cũ + availability + login |
| Replay migration trên MySQL trống | PASS, 35 bảng vật lý/40 CHECK/không drift |
| Hash dữ liệu V1 | PASS, 14 bảng giữ nguyên |

92 nhóm bao gồm một nhóm gọi 112 ca regression; không cộng thành số ca độc lập. Xem [TESTING.md](TESTING.md) cho toàn bộ nhãn ca, các vấn đề đã sửa và NOT RUN: browser/frontend E2E, load nhiều máy và payment gateway. Các test ghi chỉ chạy database tripmate_test_<timestamp>, có kiểm tra DATABASE() thực tế.

## 6. File tạo/sửa trong Phase 2

File cấu hình/cốt lõi sửa: .gitignore, package.json, package-lock.json, prisma/schema.prisma, prisma.config.ts, README.md, src/lib/api/response.ts. Tái sử dụng src/lib/prisma.ts và place.service.ts, không đổi truy vấn catalog.

File mới ngoài routes:

- `prisma/seed-business.ts`
- `prisma/migrations/migration_lock.toml`
- `prisma/migrations/0_v1_baseline/migration.sql`
- `prisma/migrations/202611020001_phase2_business/migration.sql`
- `prisma/migrations/202611020002_preserve_detail_indexes/migration.sql`
- `scripts/db-tools.mjs`
- `scripts/with-test-db.mjs`
- `scripts/migrate-business.mjs`
- `scripts/create-admin.ts`
- `scripts/test-business.mjs`
- `scripts/test-disconnect.mjs`
- `scripts/test-migrations.mjs`
- `src/lib/api/errors.ts`
- `src/lib/api/endpoint.ts`
- `src/lib/api/business-handlers.ts`
- `src/lib/api/trip-handlers.ts`
- `src/lib/api/admin-handlers.ts`
- `src/lib/auth/session.ts`
- `src/lib/validations/business.ts`
- `src/lib/validations/admin.ts`
- `src/services/auth.service.ts`
- `src/services/inventory.service.ts`
- `src/services/booking.service.ts`
- `src/services/payment.service.ts`
- `src/services/trip.service.ts`
- `src/services/admin.service.ts`
- `src/services/transaction.ts`

Tài liệu tạo/cập nhật: docs/API.md, docs/TESTING.md, docs/DATABASE.md, docs/ERD.md, docs/BOOKING_RULES.md, docs/POWERSHELL.md và docs/PHASE2_REPORT.md.

45 route files mới:

- `src/app/api/admin/bookings/[id]/payments/status/route.ts`
- `src/app/api/admin/bookings/[id]/status/route.ts`
- `src/app/api/admin/bookings/route.ts`
- `src/app/api/admin/dashboard/route.ts`
- `src/app/api/admin/restaurant-schedules/[id]/route.ts`
- `src/app/api/admin/restaurant-schedules/route.ts`
- `src/app/api/admin/restaurant-tables/[id]/route.ts`
- `src/app/api/admin/restaurant-tables/route.ts`
- `src/app/api/admin/room-inventory/[id]/route.ts`
- `src/app/api/admin/room-inventory/route.ts`
- `src/app/api/admin/room-rates/[id]/route.ts`
- `src/app/api/admin/room-rates/route.ts`
- `src/app/api/admin/ticket-inventory/[id]/route.ts`
- `src/app/api/admin/ticket-inventory/route.ts`
- `src/app/api/admin/ticket-types/[id]/route.ts`
- `src/app/api/admin/ticket-types/route.ts`
- `src/app/api/admin/users/[id]/route.ts`
- `src/app/api/admin/users/route.ts`
- `src/app/api/attractions/[id]/availability/route.ts`
- `src/app/api/attractions/[id]/tickets/route.ts`
- `src/app/api/auth/login/route.ts`
- `src/app/api/auth/logout/route.ts`
- `src/app/api/auth/me/route.ts`
- `src/app/api/auth/register/route.ts`
- `src/app/api/bookings/[id]/cancel/route.ts`
- `src/app/api/bookings/[id]/payments/route.ts`
- `src/app/api/bookings/[id]/route.ts`
- `src/app/api/bookings/route.ts`
- `src/app/api/hotels/[id]/availability/route.ts`
- `src/app/api/hotels/[id]/rooms/route.ts`
- `src/app/api/restaurants/[id]/availability/route.ts`
- `src/app/api/room-types/[id]/rates/route.ts`
- `src/app/api/trips/[id]/bookings/[bookingId]/route.ts`
- `src/app/api/trips/[id]/bookings/route.ts`
- `src/app/api/trips/[id]/budget/route.ts`
- `src/app/api/trips/[id]/days/[dayId]/items/route.ts`
- `src/app/api/trips/[id]/days/[dayId]/route.ts`
- `src/app/api/trips/[id]/days/route.ts`
- `src/app/api/trips/[id]/items/[itemId]/route.ts`
- `src/app/api/trips/[id]/items/reorder/route.ts`
- `src/app/api/trips/[id]/members/[userId]/route.ts`
- `src/app/api/trips/[id]/members/route.ts`
- `src/app/api/trips/[id]/route.ts`
- `src/app/api/trips/route.ts`
- `src/app/api/users/me/route.ts`

`.env.local` chứa secret sinh ngẫu nhiên chỉ tồn tại local/gitignore; `.env` giữ nguyên. Generated Prisma Client nằm trong src/generated/prisma được gitignore. Source Phase 1 đã có thay đổi chưa commit trước phiên này (bao gồm việc đổi tên prisma7.config.ts và các route catalog/docs/test-api); được giữ nguyên, không quy toàn bộ diff Git là thay đổi mới của Phase 2.

## 7. Lệnh PowerShell chính

```powershell
Set-Location D:\Projects\TripMate\tripmate-web
npm ci
npx prisma validate
npx prisma generate
npx tsc --noEmit
npm run lint
npm run build
npm run dev -- --port 3100
```

Seed, migration, test riêng và tạo Admin xem README; không cần áp dụng lại migration cho database chính hiện tại. Không tự mở server lâu dài sau khi kiểm thử; các server kiểm thử đã dừng.

## 8. Commit đề xuất

Chưa commit/push. Có thể chia theo chức năng:

1. Add business database schema
2. Add authentication
3. Add pricing and inventory
4. Add booking system
5. Add payment management
6. Add trip planner
7. Add admin APIs
8. Add backend tests and documentation

Giữ AGENTS.md và block Next.js được next dev quản lý; đã kiểm tra cơ chế trong node_modules/next/dist/server/lib/generate-agent-files.js. Không đưa .env*, backups, .local, generated client hoặc secret lên Git. Chú ý phân tách các thay đổi Phase 1 đang có khi chuẩn bị commit.

## 9. Chính sách và bước frontend tiếp theo

- PENDING giữ tồn cho đến khi hủy/xử lý; chưa tự hết hạn giữ chỗ. Hủy toàn bộ đơn, chỉ trước ngày hotel/vé hoặc giờ bàn; chưa hủy từng phần.
- Một payment toàn bộ số tiền/booking, VND; không partial payment/refund. PAID và REFUNDED chỉ là ghi nhận giao dịch đã xảy ra ngoài hệ thống bởi Admin. VNPay/MoMo sẽ tích hợp sau.
- Nhà hàng một ca mỗi thứ, không qua nửa đêm; NO_PREPAYMENT, chưa tính bill ăn uống. Bảng giá V1 chỉ tham khảo; dùng cấu hình nghiệp vụ riêng.
- Planner tối đa 90 ngày, 500 hoạt động/ngày, không suy đoán di chuyển; booking total được báo riêng với activity cost để tránh đếm hai lần.
- Tiếp theo ở frontend: màn register/login/profile và xử lý session/401; chọn ngày/phòng/bàn/vé từ availability; checkout giữ Idempotency-Key khi retry và hiển thị 409; danh sách/chi tiết/hủy booking; trạng thái thanh toán; màn planner/kéo sắp xếp/mời thành viên/budget; trang Admin quản lý giá/tồn/lịch/booking và xác nhận thu/hoàn tiền.
- Frontend phải gửi X-TripMate-CSRF:1 cho mutation cùng origin, không cho người dùng tự đặt role/status/price, không hiển thị PAID khi mới tạo payment. Production cần HTTPS và APP_ORIGIN chính xác.
