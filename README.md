# TripMate — Travel Booking and Trip Planning System

## Thanh toán và hoàn tiền — 05/11/2026

Từ chi tiết booking chọn **Thanh toán**: kiểm tra đơn và phương thức tại `/bookings/:id/payment`, tiếp tục tới `/payments/:attemptId` để xác nhận, xem kết quả và in/xem lại biên nhận. Phiên, kết quả và lịch sử nằm trong MySQL; refresh/Back không tạo lần thu mới. Đơn không yêu cầu trả trước không đi qua bước thu tiền. Hủy hợp lệ sau thanh toán trực tuyến tạo yêu cầu hoàn toàn bộ khoản đã thu; trạng thái hủy đơn tách biệt kết quả hoàn tiền.

Provider hiện tại là adapter nội bộ phục vụ phát triển, **chưa có mạng thanh toán hoặc giao dịch tiền thật**. `PAYMENT_MODE=live` không hoạt động với adapter này. Cấu hình explicit development, secret riêng, migration thêm năm bảng, trạng thái, API, công cụ kiểm thử và các điều kiện còn thiếu trước khi nhận tiền thật được ghi trong [PAYMENTS.md](docs/PAYMENTS.md). Không thu thập thông tin thẻ, ngân hàng hoặc OTP. Không chạy file 02/bulk seed. Xem [PAYMENT_QA.md](docs/PAYMENT_QA.md) cho bằng chứng kiểm tra đợt thanh toán.

## Đặt dịch vụ và quản lý đơn — 05/11/2026

Từ danh mục hoặc dải khám phá, chọn **Xem chi tiết và đặt** để mở `/services/hotels/:id`, `/services/restaurants/:id` hoặc `/services/attractions/:id`. Chọn ngày/số lượng, kiểm tra còn chỗ, chọn phòng/bàn/vé, nhập liên hệ, xem lại giá và điều kiện hủy, đăng nhập rồi xác nhận. Thành công chuyển đến `/bookings/:id`; `/bookings` và menu tài khoản cho phép xem danh sách/chi tiết, lịch sử và hủy đơn hợp lệ. Trạng thái đơn tách biệt thanh toán; không tạo giao dịch thanh toán trong luồng này.

Tận dụng API booking/availability hiện có, không thêm schema/migration. Bổ sung kiểm tra sức chứa phòng theo `max_adults/max_children`, quote token phát hiện giá đổi (kể cả giá từng đêm đổi nhưng tổng không đổi), và metadata hạn hủy từ server. Retry giữ cùng body/idempotency key, kể cả khi cần đăng nhập lại; không đổi tài khoản để gửi lại yêu cầu chưa rõ kết quả. Bản nhập/yêu cầu chưa lưu chỉ được giữ trong trang hiện tại; sau refresh cần kiểm tra danh sách đơn trước khi tạo yêu cầu mới.

Không chạy `02_booking_demo_optional.sql` hoặc seed thêm vào database đang dùng. Kiểm tra chỉ đọc ngày 05/11 ghi nhận 287 loại phòng, 1 loại có bảng giá, 30 dòng tồn phòng, 1 bàn, 700 lịch nhà hàng, 100 loại vé và 30 dòng tồn vé. Những địa điểm/ngày chưa đủ cấu hình hiển thị chưa mở bán/chưa có lịch; giá tham khảo không dùng thay giá đặt. Khi có đủ giá/tồn theo ngày hoặc bàn/lịch, luồng đặt hoạt động ngay, không cần chạy file 02 để sử dụng tính năng.

Quy tắc giá/hủy ở [BOOKING_RULES.md](docs/BOOKING_RULES.md); hợp đồng API ở [API.md](docs/API.md); kiểm tra trọng tâm và lệnh chạy ở [BOOKING_QA.md](docs/BOOKING_QA.md). Không cần chạy lại toàn bộ test hệ thống để kiểm tra đợt này.

Backend Phase 2 dùng Next.js App Router 16.4.4, TypeScript, Prisma 7.10.1 và MySQL 8.4.13 qua @prisma/adapter-mariadb. Có Auth, inventory/pricing, ba loại booking, payment nội bộ/thu tại dịch vụ, Trip Planner và Admin API. Tổng 53 mẫu URL với 69 HTTP handlers, giữ nguyên tám GET catalog Phase 1.

## Chạy trên Windows PowerShell

Dùng Node.js 22.22.2 và npm 10.9.7. Giữ nguyên `.env` local đã kết nối thành công. Các biến cần có: DATABASE_URL cho Prisma CLI; DATABASE_HOST, DATABASE_PORT, DATABASE_USER, DATABASE_PASSWORD, DATABASE_NAME cho runtime. Hai cấu hình phải trỏ cùng database; không ghi secret vào source code.

```powershell
Set-Location D:\Projects\TripMate\tripmate-web
npm ci
npx prisma validate
npx prisma generate
npx tsc --noEmit
npm run lint
npm run build
npm run start -- --port 3100
```

Prisma CLI tự đọc `prisma.config.ts` (được đổi tên từ `prisma7.config.ts`, giữ nguyên nội dung). `generate` chỉ tạo client, không đổi schema/data MySQL. Sau khi checkout mới, chạy `prisma generate` trước kiểm tra TypeScript/build vì client được gitignore.

Mở cửa sổ PowerShell thứ hai:

```powershell
Set-Location D:\Projects\TripMate\tripmate-web
$env:API_BASE_URL = 'http://localhost:3100'
npm run test:api
Invoke-RestMethod 'http://localhost:3100/api/places?page=1&limit=10'
Invoke-RestMethod 'http://localhost:3100/api/hotels?stars=4'
Invoke-RestMethod 'http://localhost:3100/api/restaurants?search=Pho'
Invoke-RestMethod 'http://localhost:3100/api/attractions?page=2&limit=10'
```

Để phát triển, dùng `npm run dev`; đặt API_BASE_URL theo cổng Next.js hiển thị nếu chạy script test. Dừng server bằng Ctrl+C.

## API và tổ chức code

- GET `/api/places`, `/api/places/:id`.
- GET `/api/hotels`, `/api/hotels/:id`.
- GET `/api/restaurants`, `/api/restaurants/:id`.
- GET `/api/attractions`, `/api/attractions/:id`.

Route Handlers mỏng gọi `src/lib/api/place-handlers.ts` để kiểm tra input và trả HTTP response. `src/services/place.service.ts` dùng chung các truy vấn vì mọi loại đều dựa trên bảng places. Pagination, JSON serialization và error response được tách trong `src/lib/api`. Giữ Prisma singleton hiện có. Giữ nguyên cacheComponents; `connection()` đảm bảo truy vấn chạy khi nhận request.

API `/api/places` cũ đã được mở rộng theo yêu cầu: `total` chuyển vào `pagination.total` và biểu diễn tổng số sau lọc, thay vì số bản ghi trên trang. Client đang đọc `total` ở cấp ngoài cần cập nhật. Toàn bộ scalar địa điểm vẫn được trả về.

Xem [tài liệu API](docs/API.md) để biết query parameters, kiểu dữ liệu và response; xem [kết quả kiểm thử](docs/TESTING.md).

## Database Phase 2

Đã xác minh ngày 02/11/2026: 14 bảng V1 + 20 bảng nghiệp vụ = 34 bảng ứng dụng; cộng `_prisma_migrations` là 35 bảng vật lý. 250 địa điểm (50 HOTEL, 100 RESTAURANT, 100 ATTRACTION) và dữ liệu 14 bảng V1 còn nguyên theo số dòng/SHA-256. PK/FK V1 và ba FK ghép [place_id, kind] được giữ.

`0_v1_baseline` chứa DDL V1 thật gồm CHECK/FK; trên database có V1 chỉ đánh dấu applied. `202611020001_phase2_business` thêm bảng/FK/CHECK và ba unique index cho quan hệ Prisma. `202611020002_preserve_detail_indexes` bảo toàn ba index FK MySQL có thể tự bỏ khi thêm unique tương đương. Cả ba đã ghi nhận trên tripmate; hai migration bổ sung đã chạy trên database chính. Cả ba SQL đã replay từ database test trống, không còn Prisma drift.

## Biến môi trường Phase 2

`.env` được giữ nguyên. `.env.local` đã được tạo local với SESSION_SECRET ngẫu nhiên và APP_ORIGIN=http://localhost:3100, được gitignore. Secret cần ít nhất 32 ký tự và riêng cho từng môi trường; APP_ORIGIN phải đúng origin. Công cụ migration đối chiếu server_uuid qua kết nối CLI/runtime.

Checkout mới có thể tạo `.env.local` bằng lệnh không in secret, từ chối ghi đè file đã có:

```powershell
node --input-type=module -e "import {randomBytes} from 'node:crypto'; import {writeFileSync} from 'node:fs'; writeFileSync('.env.local', 'SESSION_SECRET='+randomBytes(48).toString('base64url')+'\nAPP_ORIGIN=http://localhost:3100\n', {flag:'wx'});"
npm run dev -- --port 3100
```

Ví dụ session trong [POWERSHELL.md](docs/POWERSHELL.md) dùng dev server. Production cần HTTPS/reverse proxy và APP_ORIGIN HTTPS cho cookie Secure. Không deploy trong phiên này. Mutation Phase 2 cần Origin=APP_ORIGIN và X-TripMate-CSRF=1; dữ liệu riêng cần session cookie. Booking cần thêm Idempotency-Key, giữ nguyên khi retry.

## Backup, migration và seed

```powershell
npm run db:audit
npx prisma migrate status
npm run db:backup
npm run db:verify-v1
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
```

Backup ở `backups/`; metadata/checksum ở `.local/`, đều gitignore. MYSQLDUMP_PATH/MYSQL_PATH tùy chọn nếu client không ở C:/Program Files/MySQL/MySQL Server 8.4/bin.

Với bản V1 chưa có history: backup, restore vào test, đối chiếu schema/FK và chạy test trước. `npm run db:migrate:plan` kiểm tra backup/hash V1, cấu hình, allowlist SQL và bằng chứng test. `npm run db:migrate:apply` đánh dấu baseline rồi deploy phần bổ sung. Dừng khi drift hoặc có migration ngoài danh sách đã rà soát. Database hiện tại không cần áp dụng lại.

Với database trống, `npx prisma migrate deploy` tạo schema nhưng chưa nhập 250 địa điểm; khôi phục dữ liệu V1 từ backup/seed V1 đã kiểm tra trước khi seed nghiệp vụ. Không chạy baseline SQL trực tiếp trên database có bảng; không dùng migrate reset, db push, truncate hoặc ghi đè schema bằng db pull.

```powershell
npm run db:seed:demo
```

Seed là giá/tồn **minh họa cho đồ án**, không phải giá nhà cung cấp: 30 ngày cho một loại phòng, một bàn 4 khách/lịch hoạt động, một loại vé/tồn vé. Output ghi ID/startDate. SEED_START_DATE tùy chọn YYYY-MM-DD, mặc định sau 7 ngày. Chạy lặp không tạo trùng/ghi đè cấu hình Admin, không sửa places/giá crawl hoặc tạo Admin.

## Tạo Admin an toàn

Chưa tạo Admin trên database chính. Dùng email riêng chưa đăng ký và mật khẩu tự nhập:

```powershell
$env:ADMIN_EMAIL = Read-Host 'Email Admin mới'
$env:ADMIN_NAME = Read-Host 'Tên Admin'
$adminSecurePassword = Read-Host 'Mật khẩu Admin (12–128 ký tự)' -AsSecureString
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $adminSecurePassword).Password
try { npm run admin:create }
finally { Remove-Item Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue }
```

Lệnh từ chối email đã tồn tại, không tự nâng USER lên ADMIN/ghi đè password. Admin đăng nhập qua /api/auth/login. Register luôn tạo USER và từ chối role/status.

## Kiểm thử MySQL riêng

Không ghi fixture vào tripmate. Prepare restore backup vào database tên mới `tripmate_test_<timestamp>`, lưu tên ở `.local/test-database.json`; không ghi đè/xóa database đã có.

```powershell
npm run db:test:prepare
node scripts/with-test-db.mjs prisma migrate status
```

Nếu backup là V1 chưa có `_prisma_migrations`, đánh dấu baseline trên **test**; nếu backup có history, bỏ qua resolve:

```powershell
node scripts/with-test-db.mjs prisma migrate resolve --applied 0_v1_baseline
```

Sau đó:

```powershell
node scripts/with-test-db.mjs prisma migrate deploy
npm run build
npm run test:business
npm run test:disconnect
npm run test:migrations
```

test:business tự seed/tạo user test, mở production server 3110, chạy nghiệp vụ/concurrency cùng 112 ca catalog rồi dừng. test:disconnect dùng server 3111 với port MySQL không có dịch vụ. test:migrations tạo database trống mới để replay DDL. Không chạy đồng thời nhiều bản test cùng port/database. Nếu clone database có booking thực, cần tài nguyên/ngày test riêng trước khi dùng assertion tồn kho cố định. Các database test được giữ để kiểm tra.

Kết quả: 92 nhóm nghiệp vụ, 112 ca catalog trên test, 112 ca catalog chỉ đọc trên database chính, 10 ca mất kết nối và replay ba migration đều qua. Xem [TESTING.md](docs/TESTING.md).

## Tài liệu bàn giao

- [API.md](docs/API.md): toàn bộ route, input, quyền, HTTP và ví dụ.
- [DATABASE.md](docs/DATABASE.md), [ERD.md](docs/ERD.md): 34 bảng, cột, PK/FK/unique/index và quan hệ.
- [BOOKING_RULES.md](docs/BOOKING_RULES.md): giá, giữ/hủy tồn, concurrency, payment và planner.
- [POWERSHELL.md](docs/POWERSHELL.md): kiểm tra từng luồng bằng API.
- [PHASE2_REPORT.md](docs/PHASE2_REPORT.md): kết quả, file thay đổi, commit đề xuất, frontend tiếp theo.
