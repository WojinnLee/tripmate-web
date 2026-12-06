# BÁO CÁO KIỂM THỬ BẢO MẬT (SECURITY TEST REPORT)

**Phạm vi kiểm tra:** Xác thực, phân quyền RBAC, chống IDOR, SQL Injection, XSS, CSRF, Rate Limiting, chống rò rỉ secret, chống thao túng giá/trạng thái thanh toán, và kiểm tra lỗ hổng thư viện (`npm audit`).

---

## 1. Bảng tổng hợp kiểm tra bảo mật

| Hạng mục bảo mật | Phương pháp kiểm tra | Kết quả | Chi tiết bằng chứng |
|---|---|---|---|
| **Password Hashing & Timing Defense** | Code review + `test:business` | **PASS** | Argon2id (`memoryCost: 19456`, `timeCost: 2`); kiểm tra dummy hash khi user không tồn tại; thông báo lỗi 401 giống nhau chống user enumeration |
| **Session Management** | `test:business`, `[QA-A01]` | **PASS** | Cookie `HttpOnly`, `SameSite=Lax`, `Secure` (production), prefix `__Host-` (production); lưu `token_hash` SHA-256 trong `user_sessions`; hết hạn & logout thu hồi lập tức |
| **RBAC (USER vs ADMIN)** | `[QA-H01]`, `test:business`, `[UI-ADMIN-DENY-USER]` | **PASS** | 13 nhóm API `/api/admin/*` trả `401` khi ẩn danh và `403` khi là `USER`; trang `/admin` chặn render `AdminConsole`; vô hiệu hóa tài khoản (`DISABLED`) chặn đăng nhập (`401`) |
| **IDOR Protection** | `[QA-J02]`, `test:business`, `test:ai` | **PASS** | User B đọc/sửa/hủy booking, checkout, hoặc trip của User A đều bị chặn `403`/`404`; thành viên trip phân quyền chặt `OWNER` / `EDITOR` / `VIEWER` |
| **CSRF Protection** | `test:business`, `test:homepage` | **PASS** | Mọi request `POST`/`PUT`/`PATCH`/`DELETE` yêu cầu khớp `Origin` (`APP_ORIGIN`) và header `X-TripMate-CSRF: 1`, sai hoặc thiếu trả `403` |
| **SQL Injection** | `test:api`, `[QA-J01]` | **PASS** | Thử `' OR '1'='1`, `'; DROP TABLE places;--`, `UNION SELECT` vào `/api/places?search=` và `/api/auth/login` -> Prisma parameterized queries xử lý an toàn, không lỗi 500 |
| **XSS (Stored & Reflected)** | `[QA-J05]`, `[QA-A04]` | **PASS** *(sau sửa `BUG-001`)* | **Phát hiện & đã sửa `BUG-001`:** Reflected XSS tại OAuth callback HTML (`error_description` chứa `</script><script>alert(1)</script>`). Sau khi bổ sung `safeJsonForScript()` và `escapeHtml()`, kiểm tra lại `[QA-A04]` PASS. Stored XSS trong profile/review được React auto-escape |
| **OAuth Open Redirect & State/Nonce** | `[QA-A03]`, `[QA-A04]` | **PASS** | `returnTo=//evil.example` bị `sanitizeReturnTo` đưa về `/`; state & nonce được seal bằng `iron-session` trong cookie `HttpOnly`; callback sai state bị từ chối |
| **Rate Limiting** | `[QA-J03]`, `test:ai` `[AI-EDGE-08]` | **PASS** | Brute-force `/api/auth/login` kích hoạt `429 RATE_LIMITED`; burst AI endpoint kích hoạt `429` thông qua bảng `auth_rate_limits` |
| **Secret Leakage Scan** | `test:ai` `[AI-SEC-01]`, `[QA-J04]` | **PASS** | Quét SSR HTML (`/`, `/services/hotels/1`), 193 file nguồn và toàn bộ 13–29 JS client bundle chunks trong `.next/static/chunks`: **0 rò rỉ** `GEMINI_API_KEY`, `SESSION_SECRET`, `DATABASE_PASSWORD`, `PAYMENT_EVENT_SECRET`, OAuth secrets |
| **Price & Payment Tampering** | `test:business`, `[QA-C01]`, `[QA-D01]` | **PASS** | `z.strictObject` từ chối trường lạ (`amount`, `status: 'PAID'` từ client -> `400`); server luôn tính lại giá từ DB; sự kiện thanh toán nội bộ ký HMAC-SHA256 |
| **Mass Assignment** | `test:business` | **PASS** | Gửi `role: "ADMIN"` vào `/api/auth/register` hoặc `/api/users/me` bị từ chối `400` |
| **Dependency Audit (`npm audit`)** | `npm audit --omit=dev` | **FAIL (Cảnh báo)** | 3 lỗ hổng mức High trong `effect <=3.22.0` (chuỗi phụ thuộc `@prisma/config` -> `prisma` CLI) (`BUG-004`) |

---

## 2. Chi tiết lỗ hổng phát hiện & khắc phục

- **`BUG-001` (HIGH – Reflected XSS trong OAuth Callback HTML):** Đã phát hiện qua kiểm thử chủ động tại `GET /api/auth/oauth/google/callback?error=server_error&error_description=...`, đã vá triệt để tại [src/lib/auth/oauth.ts](file:///d:/Projects/TripMate/tripmate-web/src/lib/auth/oauth.ts#L705-L805) và [src/app/api/auth/oauth/[provider]/callback/route.ts](file:///d:/Projects/TripMate/tripmate-web/src/app/api/auth/oauth/[provider]/callback/route.ts#L56-L60), sau đó build lại và kiểm chứng PASS.
- **`BUG-004` (LOW – `npm audit` `effect`):** Chỉ nằm trong chuỗi công cụ CLI `prisma` (`@prisma/config`), không ảnh hưởng trực tiếp đến runtime web server hoặc trình duyệt người dùng.
