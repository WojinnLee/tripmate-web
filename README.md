# TripMate — Nền tảng Đặt Dịch vụ Du lịch & Lập Lịch trình AI

Ứng dụng web full-stack hỗ trợ khám phá địa điểm (khách sạn, nhà hàng, điểm tham quan), đặt chỗ kiểm soát tồn kho & chống đổi giá theo thời gian thực, thanh toán/hoàn tiền mô phỏng cho môi trường phát triển, quản lý tài khoản (Argon2, OAuth, khôi phục mật khẩu qua SMTP), lập lịch trình thông minh với Google Gemini (kèm cơ chế fallback tự động) và phân hệ quản trị Admin.

## Công nghệ sử dụng

- **Framework:** Next.js 16 (App Router, React 19, TypeScript 5)
- **Giao diện:** Tailwind CSS v4, Lucide Icons
- **Cơ sở dữ liệu & ORM:** MySQL 8.4, Prisma ORM 7 (`@prisma/adapter-mariadb`)
- **Bảo mật & Xác thực:** `iron-session` (`__Host-` cookie ở production), `@node-rs/argon2`, kiểm tra CSRF/Origin, OAuth 2.0 (Google, Facebook, Apple), Zod 4
- **Tích hợp ngoài:** Google Gemini API (AI Trip Planner), Nodemailer (SMTP)

## Cấu trúc thư mục

```text
tripmate-web/
├── prisma/             # Schema Prisma, lịch sử migrations SQL và script seed mẫu
├── public/             # Tài nguyên tĩnh (logo, hình ảnh minh họa)
├── scripts/            # Công cụ quản trị DB, tạo Admin và bộ kiểm thử tích hợp
├── src/
│   ├── app/            # Next.js App Router (Pages & mỏng hóa API Route Handlers)
│   ├── components/     # UI components dùng chung và theo nghiệp vụ
│   ├── lib/            # Prisma client, xác thực, mail, Gemini AI, thanh toán, Zod schemas
│   └── services/       # Tầng xử lý nghiệp vụ & giao dịch cơ sở dữ liệu (Transaction)
├── docs/               # Tài liệu kiến trúc, API, Database, ERD và quy tắc nghiệp vụ
└── .env.example        # Mẫu cấu hình biến môi trường
```

## Cài đặt & Chạy môi trường Local

Yêu cầu **Node.js >= 22** và **MySQL 8.4**.

```powershell
# 1. Cài đặt dependencies
npm ci

# 2. Khởi tạo biến môi trường từ file mẫu và điền thông tin kết nối MySQL + SESSION_SECRET
Copy-Item .env.example .env.local

# 3. Sinh Prisma Client (bắt buộc sau mỗi lần clone hoặc đổi schema vì client được gitignore)
npx prisma generate

# 4. Chạy migration lên database
npx prisma migrate deploy

# 5. (Tùy chọn) Seed dữ liệu giá/tồn kho mẫu phục vụ demo
npm run db:seed:demo

# 6. Chạy dev server
npm run dev
```

Tạo tài khoản Admin an toàn (không ghi mật khẩu vào lịch sử lệnh):

```powershell
$env:ADMIN_EMAIL = Read-Host 'Email Admin mới'
$env:ADMIN_NAME = Read-Host 'Tên Admin'
$sec = Read-Host 'Mật khẩu Admin (12-128 ký tự)' -AsSecureString
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $sec).Password
try { npm run admin:create } finally { Remove-Item Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue }
```

## Lưu ý trước khi Deploy Production

1. **Biến môi trường bắt buộc:**
   - `DATABASE_URL` và bộ `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME` phải trỏ cùng một MySQL 8.4 instance.
   - `APP_ORIGIN` phải khớp chính xác domain HTTPS thật (ví dụ `https://tripmate.yourdomain.com`) vì hệ thống bật cookie `__Host-` `Secure` và đối chiếu `Origin` cho mọi request thay đổi dữ liệu.
   - `SESSION_SECRET` tối thiểu 32 ký tự ngẫu nhiên, riêng biệt cho từng môi trường.
2. **Build pipeline:** Chạy `npx prisma generate` trước `npm run build` (ví dụ lệnh build: `npx prisma generate && npm run build`).
3. **Database migration:** Dùng `npx prisma migrate deploy` trên môi trường đích. Tuyệt đối không dùng `prisma migrate reset` hay `db push` lên database đang có dữ liệu.
4. **Thanh toán (`PAYMENT_MODE`):** Adapter hiện tại là cổng nội bộ phục vụ phát triển/đồ án, chưa kết nối cổng thu tiền thật. Giữ `PAYMENT_MODE=disabled` nếu mở public thực tế, hoặc xem chi tiết trong [docs/PAYMENTS.md](docs/PAYMENTS.md) khi dựng môi trường demo.
5. **AI & Email:** Nếu chưa điền `GEMINI_API_KEY`, tính năng lập lịch trình tự động chuyển sang bộ máy gợi ý nội bộ (Fallback). Tính năng quên mật khẩu yêu cầu cấu hình `SMTP_*`.

## Lệnh kiểm tra nhanh

```powershell
npx prisma validate
npx tsc --noEmit
npm run lint
npm run build
```

Các kịch bản kiểm thử tích hợp (`npm run test:api`, `npm run test:business`, `npm run test:booking`, `npm run test:payment`, `npm run test:ai`) được hướng dẫn chi tiết trong [docs/TESTING.md](docs/TESTING.md).

## Tài liệu tham khảo

- [API Contract](docs/API.md) — Danh sách đầy đủ endpoints, tham số và mã phản hồi.
- [Database Schema](docs/DATABASE.md) & [ERD](docs/ERD.md) — Chi tiết bảng, khóa ngoại và chỉ mục.
- [Booking Rules](docs/BOOKING_RULES.md) — Quy tắc giữ tồn kho, chống đổi giá, idempotency và hủy đơn.
- [Payments](docs/PAYMENTS.md) — Luồng thanh toán, hoàn tiền và cấu hình adapter.
- [Design System](docs/DESIGN_SYSTEM.md) — Quy chuẩn giao diện và hệ thống icon.
