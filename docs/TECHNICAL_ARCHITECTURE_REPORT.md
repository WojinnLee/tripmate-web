# Tài liệu Kỹ thuật Tổng thể Hệ thống TripMate

> Tài liệu này được tổng hợp trực tiếp từ mã nguồn thực tế trong dự án `tripmate-web` phục vụ viết Báo cáo Đồ án Tốt nghiệp.

---

# PHẦN 1: TỔNG QUAN NGHIỆP VỤ & CÁC PHÂN HỆ CHỨC NĂNG ĐÃ HOÀN THIỆN

## 1.1. Tác nhân hệ thống (Actors) & Cơ chế Xác thực – Phân quyền (Authentication & Authorization)

### A. Danh sách Tác nhân (Actors)
Hệ thống định nghĩa 2 nhóm vai trò cấp toàn hệ thống trong enum `UserRole` (`USER`, `ADMIN`) kết hợp với trạng thái tài khoản `UserStatus` (`ACTIVE`, `DISABLED`), đồng thời mở rộng phân quyền theo ngữ cảnh chuyến đi (`TripRole`):

1. **Khách vãng lai (Guest / Unauthenticated User):**
   - Tìm kiếm, lọc, xem danh sách và chi tiết dịch vụ du lịch (Khách sạn, Nhà hàng, Điểm tham quan), xem bộ sưu tập ảnh, vị trí bản đồ và đánh giá công khai.
   - Kiểm tra tình trạng còn chỗ (Availability) và xem giá công khai theo ngày/giờ/số khách.
   - Sử dụng **Trợ lý AI Lịch trình** (cả dạng Hội thoại Chat AI và dạng Wizard 4 bước) để nhận gợi ý lịch trình mẫu (cần đăng nhập mới được lưu vào CSDL).
   - Đăng ký tài khoản mới hoặc đăng nhập (Email/Password hoặc OAuth 2.0).
2. **Người dùng đã đăng nhập (`USER` — Thành viên TripMate):**
   - Toàn bộ quyền của Guest, đồng thời tự động hưởng **ưu đãi thành viên giảm 5%** (`MEMBER_DISCOUNT_PERCENT = 5` trong [member-discount.ts](../src/lib/member-discount.ts)) khi tính báo giá phòng khách sạn và vé điểm tham quan.
   - Quản lý hồ sơ cá nhân mở rộng (tên hiển thị, ngày sinh, quốc tịch, giới tính, địa chỉ, thông tin hộ chiếu).
   - Đặt dịch vụ (Booking), quản lý danh sách/chi tiết đơn, thanh toán trực tuyến (qua internal provider), xem biên nhận, hủy đơn hợp lệ và thử lại hoàn tiền.
   - Quản lý Danh sách yêu thích (Favorites) và viết/chỉnh sửa/xóa Đánh giá (Review) kèm đối chiếu đơn hàng đã xác nhận (`verified_booking`).
   - Sử dụng **Trip Planner** với 3 cấp vai trò cục bộ trên từng chuyến đi (`TripRole` trong `trip_members`):
     - `OWNER`: Toàn quyền CRUD chuyến đi, xóa chuyến đi, mời/đổi vai trò/xóa thành viên (`EDITOR`/`VIEWER`), quản lý ngày/hoạt động/ngân sách/liên kết booking.
     - `EDITOR`: Chỉnh sửa thông tin chuyến đi, thêm/sửa/xóa ngày và hoạt động, sắp xếp lại thứ tự hoạt động, liên kết/gỡ liên kết booking của chính mình.
     - `VIEWER`: Chỉ có quyền đọc chi tiết lịch trình, thành viên, ngân sách và thông tin tóm tắt booking liên kết (không lộ thông tin liên hệ của chủ booking).
3. **Quản trị viên (`ADMIN`):**
   - Chỉ được khởi tạo qua CLI script an toàn [create-admin.ts](../scripts/create-admin.ts) (`npm run admin:create`); API `/api/auth/register` luôn gán cứng `role = USER` và từ chối mọi trường `role`/`status` gửi lên.
   - Truy cập `/admin` (bảo vệ phía server trong [admin/page.tsx](../src/app/admin/page.tsx) và API `endpoint("admin", ...)`).
   - Quản trị toàn hệ thống: Dashboard thống kê, CRUD Địa điểm (`places`), cấu hình tài nguyên dịch vụ (Loại phòng, Giá phòng theo ngày, Tồn phòng theo ngày, Bàn nhà hàng, Lịch nhà hàng theo thứ, Loại vé, Tồn vé theo ngày), duyệt/cập nhật trạng thái Booking & Payment thủ công, kiểm duyệt Review (ẩn/hiện/xóa), quản lý trạng thái người dùng (`ACTIVE`/`DISABLED`).
   - **Nguyên tắc cô lập quyền riêng tư:** `ADMIN` không tự động có quyền đọc các Trip cá nhân của User nếu không được thêm vào `trip_members`, và không được tự vô hiệu hóa chính mình hoặc khóa tài khoản `ADMIN` khác qua endpoint quản lý người dùng.

### B. Cơ chế Authentication & Authorization thực tế trong code
Toàn bộ lớp bảo mật nằm tại [session.ts](../src/lib/auth/session.ts), [oauth.ts](../src/lib/auth/oauth.ts), [auth.service.ts](../src/services/auth.service.ts) và wrapper [endpoint.ts](../src/lib/api/endpoint.ts):

- **Băm mật khẩu (Password Hashing):** Dùng `@node-rs/argon2` (`2.2.2`) với tham số `{ memoryCost: 19456, timeCost: 2, parallelism: 1 }`. Khi đăng nhập với email không tồn tại, hệ thống vẫn chạy `verify(dummyHash, password)` để chống tấn công dò email qua thời gian phản hồi (Timing Attack).
- **Quản lý Session (Stateful Database Session + Encrypted Cookie):**
  - Thư viện mã hóa cookie: `iron-session` (`9.0.1` — dùng hàm `sealData` / `unsealData` với biến môi trường `SESSION_SECRET` tối thiểu 32 ký tự).
  - Khi đăng nhập thành công (`createSession`), server sinh ngẫu nhiên 32 byte token hex (`randomBytes(32)`), lưu **SHA-256 hash** (`token_hash`) vào bảng MySQL `user_sessions` (TTL = 7 ngày = `604800` giây), sau đó mã hóa `{ token }` bằng `iron-session` và ghi vào cookie `tripmate_session` (ở `NODE_ENV=production` đổi tên thành `__Host-tripmate_session`).
  - Thuộc tính cookie: `httpOnly: true`, `sameSite: "lax"`, `path: "/"`, `secure: process.env.NODE_ENV === "production"`, `maxAge: 604800`. Không lưu token hay mật khẩu vào `localStorage`/`sessionStorage`.
  - Khi xác thực mỗi request (`currentUser()`): giải mã cookie -> băm SHA-256 -> tra cứu bảng `user_sessions` -> kiểm tra `expires_at > now` và `user.status === "ACTIVE"`. Nhờ lưu trong DB, khi Admin khóa tài khoản (`DISABLED`), toàn bộ session của user bị xóa ngay lập tức (`user_sessions.deleteMany`).
- **Đăng nhập mạng xã hội OAuth 2.0 (tự triển khai chuẩn hóa không dùng NextAuth):**
  - Hỗ trợ luồng đầy đủ trong [oauth.ts](../src/lib/auth/oauth.ts) cho **Google** (`oauth2.googleapis.com` + `openidconnect.googleapis.com/v1/userinfo`), **Facebook** (Graph API v20.0 kèm `appsecret_proof` HMAC-SHA256) và **Apple Sign In** (JWT client secret ký `ES256`, xác minh `id_token` bằng khóa công khai JWKS `RSA-SHA256` từ `appleid.apple.com/auth/keys` và hỗ trợ `response_mode=form_post`; trên UI [auth-entry.tsx](../src/components/auth-entry.tsx) nút Apple hiện hiển thị thông báo "đang phát triển").
  - Chống CSRF OAuth bằng `state` + `nonce` được mã hóa qua `iron-session` lưu trong cookie `tripmate_oauth_<provider>` (TTL 10 phút), xóa ngay sau khi xác minh. Hỗ trợ chế độ cửa sổ **Popup** (`window.opener.postMessage`) và tự fallback sang **Full-page Redirect** nếu trình duyệt chặn popup.
  - Liên kết tài khoản OAuth qua bảng `user_oauth_accounts` (`@@unique([provider, provider_account_id])`), tự động liên kết theo email trùng hoặc tạo tài khoản mới với mật khẩu Argon2 ngẫu nhiên không đoán được.
- **Chống CSRF & Bảo vệ API Mutation:**
  - Mọi phương thức ghi (`POST`, `PUT`, `PATCH`, `DELETE`) qua wrapper `endpoint()` đều gọi `requireSameOrigin(request)`: kiểm tra bắt buộc `Origin === APP_ORIGIN`, header tùy chỉnh `X-TripMate-CSRF: 1`, và từ chối nếu `Sec-Fetch-Site === "cross-site"`.
  - Giới hạn kích thước JSON body tối đa **64 KiB** (`65536` bytes), bắt buộc `Content-Type: application/json`, mọi response gắn `Cache-Control: private, no-store` và `Vary: Cookie, Origin`.
- **Rate Limiting dựa trên MySQL (`auth_rate_limits`):**
  - Cửa sổ cố định (Fixed Window, mặc định 900 giây = 15 phút), dùng `upsert` nguyên tử trong DB để bền vững khi restart server hoặc chạy nhiều worker:
    - `email-discovery`: 300 lượt toàn cục / 20 lượt theo email.
    - `register`: 100 lượt toàn cục / 5 lượt theo email.
    - `login`: 300 lượt toàn cục / 10 lượt theo email.
    - `oauth-login`: 300 lượt toàn cục / 25 lượt theo email/provider.
- **Cơ chế Phân quyền tập trung:**
  - Hàm `endpoint(access: "public" | "user" | "admin", ...)` kiểm tra tầng Route Handler, kết hợp kiểm tra sở hữu (ownership) hoặc vai trò `ADMIN` ở tầng Service (`lockedBooking`, `access` trong `trip.service.ts`, `admin(actor)` trong `admin.service.ts`).

---

## 1.2. Chi tiết từng Phân hệ Chức năng đã hoàn thiện

> **Lưu ý kiến trúc giao diện (App Router Pages vs. Unified Account Hub):**
> Dự án tổ chức 3 trang App Router chính là Trang chủ `/` ([page.tsx](../src/app/page.tsx)), Trang chi tiết dịch vụ `/services/[service]/[id]` ([page.tsx](../src/app/services/%5Bservice%5D/%5Bid%5D/page.tsx)) và Trang quản trị `/admin` ([page.tsx](../src/app/admin/page.tsx)). Toàn bộ không gian cá nhân của người dùng (Hồ sơ, Đơn đặt & Thanh toán, Chuyến đi & Lịch trình, Danh sách yêu thích) được gom thành một **Account Hub Modal (`<dialog>`)** đa chế độ trong [account-menu.tsx](../src/components/account-menu.tsx) (3.565 dòng), kích hoạt từ thanh header hoặc qua custom event `tripmate:open-account`.

### 1. Quản lý tài khoản & Hồ sơ cá nhân
- **Luồng đăng nhập / đăng ký Email-first ([auth-entry.tsx](../src/components/auth-entry.tsx)):**
  - Bước 1: Người dùng nhập email -> gọi `POST /api/auth/email` kiểm tra email đã tồn tại hay chưa.
  - Bước 2a (Đã tồn tại): Mở ô mật khẩu đăng nhập -> `POST /api/auth/login`.
  - Bước 2b (Chưa đăng ký): Hiện lời mời "Đăng ký tại đây" -> chuyển sang form tạo mật khẩu (8–12 ký tự theo `registerSchema`) -> `POST /api/auth/register` (tự gán tên mặc định `"Thành viên TripMate"`) -> chuyển về bước đăng nhập.
  - Hỗ trợ đăng nhập nhanh qua OAuth 2.0 (Google/Facebook) với cơ chế kiểm tra trạng thái cấu hình từ `/api/auth/oauth/providers`.
- **Quản lý Hồ sơ cá nhân (`PersonalInfoView` trong [account-menu.tsx](../src/components/account-menu.tsx)):**
  - Xem và chỉnh sửa trực tiếp từng trường (inline edit) qua `GET/PATCH /api/users/me`: Họ và tên (`fullName`), Tên hiển thị (`displayName`), Số điện thoại (`phone`), Ảnh đại diện (`avatarUrl` — bắt buộc HTTPS), Ngày sinh (`dateOfBirth`), Quốc tịch (`nationality`), Giới tính (`gender`: Nam / Nữ / Khác / Không muốn tiết lộ), Địa chỉ (`address`), Thông tin Hộ chiếu (`passportNumber`, `passportCountry`, `passportExpiry`).
  - `SessionProvider` ([session-provider.tsx](../src/components/session-provider.tsx)) đồng bộ trạng thái đăng nhập khi cửa sổ trình duyệt nhận focus và đồng bộ tập ID yêu thích (`favoriteIds`) toàn cục.

### 2. Tìm kiếm, lọc & xem chi tiết dịch vụ du lịch
- **Phạm vi loại hình dịch vụ thực tế trong CSDL:** Hệ thống hỗ trợ **3 loại dịch vụ du lịch** theo enum `ServiceType` / cột `places.kind`:
  1. **Lưu trú / Khách sạn (`HOTEL`)**: có bảng `hotel_details` (hạng sao `star_rating`, giờ check-in/out, số phòng, số tầng), `room_types` (diện tích `area_m2`, sức chứa `max_adults`/`max_children`, loại giường, tầm nhìn, ảnh phòng `room_images`), `room_rates`, `room_inventory`.
  2. **Ăn uống / Nhà hàng (`RESTAURANT`)**: có bảng `restaurant_details` (ẩm thực `cuisine_text`, chi phí trung bình/người), `restaurant_tables` (mã bàn, sức chứa, trạng thái), `restaurant_schedules` (lịch nhận đặt bàn theo thứ 0–6, giờ mở/đóng, thời lượng tối đa).
  3. **Điểm tham quan – Giải trí (`ATTRACTION`)**: có bảng `attraction_details` (danh mục `attraction_categories`, giá vé tham khảo, `wikidata_id`), `ticket_types`, `ticket_inventory`.
  *(Lưu ý chính xác theo code: hệ thống hiện chưa triển khai phân hệ Tour trọn gói hoặc Phương tiện vận chuyển/Vé máy bay/Xe khách riêng biệt.)*
- **Tìm kiếm & Lọc tại Trang chủ ([catalog.tsx](../src/components/catalog.tsx), [search-choices.tsx](../src/components/search-choices.tsx), [search-fields.tsx](../src/components/search-fields.tsx)):**
  - Chọn tab dịch vụ (Khách sạn / Nhà hàng / Điểm tham quan), combobox chọn Điểm đến (tải động từ `/api/destinations?service=...`, hỗ trợ gõ tìm không dấu tiếng Việt, bàn phím mũi tên/Enter/Escape).
  - Bộ lọc đặc thù:
    - Khách sạn: Khoảng ngày nhận–trả phòng (tối đa 31 đêm), số phòng (1–100), số người lớn, số trẻ em, hạng sao (1–5 sao).
    - Nhà hàng: Ngày dùng bữa, khung giờ bắt đầu–kết thúc, số lượng khách.
    - Điểm tham quan: Ngày tham quan, số lượng vé, danh mục (`categoryId`).
  - Tìm kiếm tên/khu vực không phân biệt hoa thường trên cột `utf8mb4_bin` bằng truy vấn SQL tham số hóa `LOCATE(LOWER(...), LOWER(...))` ([place.service.ts](../src/services/place.service.ts)).
  - Kiểm tra còn chỗ trực tiếp ngay trên kết quả tìm kiếm qua hook `useAvailability` ([availability.tsx](../src/components/availability.tsx)) với hàng đợi giới hạn tối đa **2 request đồng thời** để tránh làm nghẽn kết nối MySQL.
  - Dải khám phá theo điểm đến nổi bật (Hạ Long, Đà Nẵng, Huế) và 3 dải `DiscoverySection` (Khách sạn, Nhà hàng, Điểm tham quan).
- **Trang Chi tiết dịch vụ `/services/[service]/[id]` ([service-booking.tsx](../src/components/service-booking.tsx), [service-gallery.tsx](../src/components/service-gallery.tsx)):**
  - Bento Gallery hiển thị toàn bộ ảnh dịch vụ + ảnh hạng phòng (tự khử trùng URL ảnh qua `normalizeGalleryImageKey`, có Lightbox phóng to).
  - Thanh điều hướng neo dính (`IntersectionObserver`) chuyển nhanh giữa: Tổng quan, Chọn phòng/bàn/vé & Đặt chỗ, Tiện ích nổi bật (`place_amenities`), Vị trí & Địa điểm lân cận (`ServiceLocationCard` + `ServiceMiniMapCard`), Đánh giá khách hàng (`ServiceReviewsSection`).
  - Hiển thị thông tin liên hệ (`place_contacts`), giờ mở cửa, mô tả chi tiết, nguồn dữ liệu (`data_sources`).

### 3. Quy trình Đặt dịch vụ (Booking) & Quản lý trạng thái đơn đặt
- **Quy trình đặt dịch vụ ([service-booking.tsx](../src/components/service-booking.tsx), [booking.service.ts](../src/services/booking.service.ts), [inventory.service.ts](../src/services/inventory.service.ts)):**
  1. Chọn ngày/giờ/số phòng/số khách/số vé -> gọi API `availability` để nhận danh sách lựa chọn khả dụng, giá chi tiết từng đêm/vé (đã tính giảm 5% thành viên nếu đăng nhập) và mã **`quoteToken` (SHA-256)**.
  2. Chọn hạng phòng / bàn (kèm chọn khu vực chỗ ngồi mong muốn) / loại vé.
  3. Nhập thông tin liên hệ (`contactName`, `contactEmail`, `contactPhone`), xem lại báo giá, chính sách hủy và chính sách giữ chỗ.
  4. Xác nhận đặt (nếu chưa đăng nhập, mở modal đăng nhập ngay tại chỗ mà không mất dữ liệu đã chọn) -> gửi `POST /api/bookings` kèm header `Idempotency-Key`, `expectedQuote` và `expectedTotal`.
  5. Server khóa tài nguyên, đối chiếu lại tồn kho & báo giá, giữ tồn kho nguyên tử trong transaction, lưu bản chụp `pricing_snapshot` và ghi lịch sử `booking_status_history`.
- **Các trạng thái đơn đặt trong code (`enum BookingStatus`):**
  - `PENDING` (*Chờ xử lý*): Trạng thái khởi tạo ngay khi tạo đơn thành công; tồn kho đã được giữ.
  - `CONFIRMED` (*Đã xác nhận*): Chuyển từ `PENDING` khi Admin duyệt thủ công hoặc khi hệ thống xác minh thanh toán trực tuyến thành công (`SUCCEEDED`).
  - `CANCELLED` (*Đã hủy* — trạng thái kết thúc): Chuyển từ `PENDING` hoặc `CONFIRMED` khi chủ đơn hoặc Admin hủy **trước hạn hủy** (00:00 giờ VN ngày nhận phòng/ngày dùng vé, hoặc trước `start_minute` giờ đặt bàn; đơn nhiều dịch vụ lấy mốc sớm nhất). Tự động hoàn trả tồn phòng/tồn vé hoặc đổi `restaurant_reservations.status` sang `CANCELLED`.
  - `COMPLETED` (*Hoàn tất* — trạng thái kết thúc): Chỉ Admin được chuyển từ `CONFIRMED` sau khi **mọi dịch vụ đã qua thời điểm kết thúc** và (nếu `total_amount > 0`) đã có payment trạng thái `PAID`.
- **Các trạng thái giữ bàn nhà hàng (`enum ReservationStatus`):** `ACTIVE`, `CANCELLED`, `COMPLETED`.

### 4. Quy trình Thanh toán & Hoàn tiền
- **Cơ chế hiện tại:** Tích hợp theo kiến trúc **Provider Adapter Pattern** ([provider.ts](../src/lib/payments/provider.ts)), hiện cài đặt **Internal Payment Provider** ([internal-provider.ts](../src/lib/payments/internal-provider.ts)) lưu phiên bền vững trong MySQL và ký/xác minh sự kiện bằng **HMAC-SHA256** (`PAYMENT_EVENT_SECRET`). Hệ thống **chưa kết nối cổng thanh toán/ngân hàng tiền thật** (`PAYMENT_MODE=live` bị từ chối tường minh) và không thu thập số thẻ/CVV/OTP.
- **Phương thức thanh toán (`enum PaymentMethod`):**
  - `INTERNAL`: Luồng thanh toán trực tuyến qua adapter (giao diện hiển thị `ONLINE` — "Thanh toán trực tuyến").
  - `PAY_AT_SERVICE`: Thanh toán tại cơ sở (Admin ghi nhận thu/hoàn tiền thủ công kèm mã tham chiếu giao dịch).
  - *Chính sách đơn 0 đồng:* Đặt bàn nhà hàng áp dụng chính sách `NO_PREPAYMENT` (`total_amount = 0`), không tạo bản ghi payment hay phiên thu tiền.
- **Ba lớp trạng thái thanh toán tách biệt hoàn toàn với trạng thái Booking:**
  1. **Trạng thái khoản thanh toán tổng (`enum PaymentStatus` — bảng `payments`, quan hệ 1-1 theo `booking_id`):**
     - `PENDING` -> `PAID` (khi xác minh giao dịch thành công) hoặc `FAILED` (khi lần thử thất bại/hủy/hết hạn hoặc booking bị hủy trước khi thu tiền).
     - `FAILED` -> `PENDING` (khi người dùng tạo lần thanh toán mới).
     - `PAID` -> `REFUNDED` (chỉ khi xác minh hoàn 100% số tiền thành công).
  2. **Trạng thái từng lần thử thanh toán (`payment_attempts.status`):**
     - `AWAITING_CONFIRMATION` (phiên mới mở, mặc định hết hạn sau `PAYMENT_SESSION_SECONDS = 900s`) -> `PROCESSING` / `SUCCEEDED` / `FAILED` / `CANCELLED` / `EXPIRED`.
     - `PROCESSING` -> `SUCCEEDED` / `FAILED` / `CANCELLED` (khi đối chiếu `reconcile`).
  3. **Trạng thái hoàn tiền (`payment_refunds.status`):**
     - `PENDING` -> `PROCESSING` -> `SUCCEEDED` hoặc `FAILED` (cho phép gọi `POST /api/bookings/:id/refunds/retry` để thử lại an toàn trên cùng yêu cầu gốc, không hoàn gấp đôi).
- **Tính bền vững & đối soát:** Refresh/Back không tạo giao dịch trùng nhờ `Idempotency-Key` và tái sử dụng phiên `active`; kết quả thành công muộn (`late success`) sau khi booking đã bị hủy không khôi phục booking mà tự động kích hoạt hàng đợi hoàn tiền 100% (`enqueueRefund`).

### 5. Lập kế hoạch chuyến đi (Trip Planner & AI hỗ trợ)
- **Hai chế độ lập lịch trình AI trên Trang chủ ([trip-planner-wizard.tsx](../src/components/trip-planner-wizard.tsx)):**
  1. **Trợ lý Hội thoại AI (Conversational AI Chat — `POST /api/trips/chat`, [planner-chat.service.ts](../src/services/planner-chat.service.ts)):**
     - Người dùng nhập mô tả tự nhiên tiếng Việt (hoặc bấm các gợi ý nhanh như *Đà Lạt 3N2Đ*, *Đà Nẵng Biển*, *Sapa Săn Mây*, *Huế Di Sản*).
     - Hệ thống trích xuất bộ nhớ hội thoại (`ChatMemory`: điểm đến, số ngày 1–14, đối tượng đi cùng, ngân sách VND, sở thích `preferences`, điều không thích `dislikes` như "tránh chỗ đông đúc").
     - Nếu thiếu thông tin cốt lõi (điểm đến / số ngày / ngân sách), AI hỏi ngắn gọn tối đa 1 câu làm rõ (`needsClarification: true`).
     - Khi đủ thông tin, gọi **Google Gemini API** (`gemini-2.5-flash` hoặc `GEMINI_MODEL`, `responseMimeType: "application/json"`, timeout 14s) kèm danh sách địa điểm thực từ MySQL; nếu không có `GEMINI_API_KEY` hoặc lỗi mạng, tự động fallback về **TripMate AI Engine** (chấm điểm từ khóa tiếng Việt bỏ dấu + trải nghiệm bản địa + cân đối ngân sách theo ngày/bữa ăn/lưu trú).
     - Xuất lịch trình theo từng ngày (Sáng / Chiều / Tối), dự toán từng hoạt động, so sánh ngân sách (`withinBudget`) và cho phép lưu thẳng vào tài khoản thành một Trip chính thức.
  2. **Wizard Lập lịch trình 4 bước (`GET/POST /api/trips/suggestions`, [planner.service.ts](../src/services/planner.service.ts)):**
     - Bước 1: Chọn điểm đến thực trong CSDL và khoảng ngày (1–14 ngày).
     - Bước 2: Chọn tối đa 6 sở thích (Ẩm thực, Biển, Thiên nhiên, Văn hóa, Lịch sử, Nghỉ dưỡng), nhịp đi (Thư giãn / Cân bằng / Năng động), nhóm đi cùng.
     - Bước 3: Nhập số người lớn/trẻ em, ngân sách dự kiến, yêu cầu đặc biệt, mô tả tự nhiên.
     - Bước 4: Nhận lịch trình (Gemini AI hoặc TripMate AI Engine có tối ưu thứ tự tham quan theo thuật toán Nearest-Neighbor dùng khoảng cách Haversine), chỉnh sửa trực tiếp tên/giờ/ghi chú/chi phí từng hoạt động, xóa hoặc đổi thứ tự, sau đó lưu nguyên tử qua `POST /api/trips` (chống lưu trùng bằng `requestId` UUID).
- **Quản lý Chuyến đi chuyên sâu (`TripsPopupView` trong [account-menu.tsx](../src/components/account-menu.tsx), [trip.service.ts](../src/services/trip.service.ts)):**
  - Tạo chuyến đi thủ công tối đa 90 ngày (tự sinh sẵn `trip_days` và thành viên `OWNER`), sửa thông tin/trạng thái (`DRAFT`, `PLANNED`, `COMPLETED`), xóa chuyến đi.
  - Thêm/sửa ghi chú/xóa từng ngày (`trip_days`).
  - Thêm/sửa/xóa hoạt động (`trip_items`, tối đa 500 mục/ngày), gắn địa điểm thực từ danh mục TripMate hoặc hoạt động tự do, gán khung giờ, dự toán (`estimated_cost`) và chi phí thực tế (`actual_cost`), sắp xếp lại thứ tự toàn ngày (`PATCH /api/trips/:id/items/reorder`).
  - **Tính toán Ngân sách (`GET /api/trips/:id/budget`):** Cộng dồn `estimated_cost` và `actual_cost` trực tiếp trong MySQL bằng kiểu `DECIMAL(14,2)`, đếm số hoạt động chưa nhập chi phí thực tế (`missingActualCosts`), tính `remainingBudget`, cờ `overBudget`, và tách riêng tổng tiền các booking liên kết (`linkedBookingAmount`, `linkedBookingAmountIncludedInEstimatedCost: false`) để tránh tính trùng chi phí hai lần.
  - **Cộng tác nhóm (`trip_members`):** Mời thành viên bằng `userId` hoặc `email` với vai trò `EDITOR`/`VIEWER` (tối đa 100 thành viên/chuyến), cập nhật vai trò, xóa thành viên.
  - **Liên kết Booking (`trip_bookings`):** Gắn các booking chưa hủy, cùng tiền tệ `VND` và có ngày sử dụng nằm gọn trong khoảng ngày chuyến đi.

### 6. Tích hợp Bản đồ & Ước tính Lộ trình
Triển khai tại [trip-route-map.tsx](../src/components/trip-route-map.tsx) và [trip-display.ts](../src/lib/trip-display.ts). **Đặc điểm thực tế trong code:** Hệ thống **không dùng Google Maps JavaScript SDK, Places API hay Routes API trả phí** (không cần `GOOGLE_MAPS_API_KEY`), mà kết hợp 3 kỹ thuật nhẹ và không tốn hạn mức API:
1. **Sơ đồ tọa độ tương tác tự dựng (Interactive Projected Coordinate Canvas — `TripRouteMap`):**
   - Chiếu tọa độ GPS thực tế (`places.latitude`, `places.longitude`) lên hệ tọa độ 2D có hiệu chỉnh hệ số vĩ độ $\cos(\text{centerLat})$ để giữ tỷ lệ hình học chính xác.
   - Vẽ các điểm dừng (pin phân màu theo loại `HOTEL`, `RESTAURANT`, `ATTRACTION`), đường nối từng chặng theo thứ tự trong ngày, lọc theo từng ngày hoặc toàn chuyến đi, và bảng KPI (số điểm có tọa độ, số chặng, tổng quãng đường, tổng thời gian dự kiến).
2. **Thuật toán ước tính khoảng cách đường bộ & thời gian di chuyển (`estimateRoadLeg`):**
   - Tính khoảng cách đường chim bay bằng công thức **Haversine** (`haversineKm`), nhân hệ số đường bộ `1.28×` (`roadKm = straightKm * 1.28`), và ước lượng thời gian theo 3 dải tốc độ (`20 km/h` nếu < 1,5 km; `28 km/h` nếu < 25 km; `45 km/h` nếu ≥ 25 km).
3. **Google Maps Embed `<iframe>` & Deep Links chuẩn URL:**
   - Nhúng bản đồ trực quan qua `https://maps.google.com/maps?q=...&z=...&hl=vi&output=embed` trong `ServiceMiniMapCard` (sidebar chi tiết dịch vụ), `ServiceLocationCard` (bản đồ lớn kèm danh sách 5 địa điểm lân cận sắp theo khoảng cách thực từ API `/api/places?destinationId=...`) và tùy chọn bật/tắt bản đồ nhúng trong `TripRouteMap`.
   - Liên kết mở trực tiếp Google Maps Place (`maps/search/?api=1`) và Chỉ đường đa điểm (`maps/dir/?api=1&origin=...&destination=...&waypoints=...&travelmode=driving`, tối đa 9 waypoints trung gian).

### 7. Đánh giá (Review) & Danh sách yêu thích (Wishlist / Favorites)
Triển khai tại [engagement.service.ts](../src/services/engagement.service.ts), [service-reviews.tsx](../src/components/service-reviews.tsx) và [account-menu.tsx](../src/components/account-menu.tsx):
- **Đánh giá (`place_reviews`):**
  - Mỗi người dùng được viết **1 đánh giá duy nhất cho mỗi địa điểm** (`@@unique([place_id, user_id])`), có thể cập nhật (upsert) hoặc tự xóa.
  - Chấm điểm 1–5 sao, nhận xét 5–2000 ký tự. Tự động đối chiếu (hoặc cho người dùng chọn) đơn đặt dịch vụ ở trạng thái `CONFIRMED`/`COMPLETED` tại đúng địa điểm đó để gắn huy hiệu **`Đã đặt qua TripMate` (`verified_booking = true`)**.
  - Hiển thị điểm trung bình TripMate, biểu đồ phân bố theo từng mức sao (1–5 sao), bộ lọc kết hợp theo số sao, theo tiêu chí nội dung tự trích xuất bằng Regex (`Vị trí đẹp`, `Đáng giá tiền`, `Dịch vụ tốt`) và bộ lọc chỉ xem đánh giá đã xác thực booking.
  - Tính năng tổng hợp điểm đánh giá hàng loạt `getPlaceReviewStatsMap` bằng `groupBy` để gắn điểm đánh giá lên thẻ dịch vụ (`PlaceCard`) ở trang tìm kiếm.
- **Danh sách yêu thích (`user_favorites`):**
  - Bật/tắt yêu thích (`POST /api/favorites`) trực tiếp trên thẻ dịch vụ, header trang chi tiết và mục đánh giá với cơ chế **Optimistic UI Update** trong `SessionProvider` (tự rollback nếu lỗi hoặc hết phiên).
  - Xem và quản lý danh sách địa điểm đã lưu trong tab "Địa điểm yêu thích" của Account Hub (`GET /api/favorites`).

### 8. Hệ thống quản trị (Admin Dashboard — `/admin`)
Triển khai tại [admin-console.tsx](../src/components/admin/admin-console.tsx), [admin-places.tsx](../src/components/admin/admin-places.tsx), [admin-resources.tsx](../src/components/admin/admin-resources.tsx), [admin-bookings.tsx](../src/components/admin/admin-bookings.tsx), [admin-reviews.tsx](../src/components/admin/admin-reviews.tsx) và [admin.service.ts](../src/services/admin.service.ts), gồm **8 tab vận hành**:
1. **Tổng quan (`dashboard`):** Thống kê tổng tài khoản (`users.count`), tổng đơn đặt (`bookings.count`), phân bố số lượng và tổng tiền theo từng trạng thái booking (`bookings.groupBy(["status"])`), tổng hợp giao dịch thanh toán theo trạng thái và tiền tệ (`payments.groupBy(["status", "currency"])`), các phím tắt điều hướng nhanh.
2. **Booking & Thanh toán (`bookings`):** Xem danh sách toàn bộ booking phân trang, chuyển trạng thái booking (`PENDING -> CONFIRMED/CANCELLED`, `CONFIRMED -> CANCELLED/COMPLETED` kèm ghi chú bắt buộc lưu vào `booking_status_history`), ghi nhận thanh toán/hoàn tiền thủ công (`PAID` bắt buộc mã reference, `FAILED`, `REFUNDED` cho các đơn không có online payment attempt).
3. **Địa điểm (`places`):** CRUD đầy đủ bảng `places` kết hợp tự động tạo/cập nhật bảng chi tiết tương ứng (`hotel_details`, `restaurant_details`, `attraction_details`), tìm kiếm/lọc theo loại, lấy metadata `destinations` và `attraction_categories`. Chặn xóa nếu địa điểm đã có phòng/bàn/vé/booking/trip_items liên kết.
4. **Khách sạn · Phòng & Giá (`hotels`):** CRUD `room_types`, cấu hình (Upsert/List/Delete) giá phòng từng đêm (`room_rates`) và tồn phòng từng ngày (`room_inventory`, chặn giảm `total_rooms < reserved_rooms` và chặn xóa dòng đã có phòng giữ).
5. **Nhà hàng · Bàn & Lịch (`restaurants`):** CRUD `restaurant_tables` (chặn giảm sức chứa/ngưng bàn khi đang có reservation `ACTIVE`) và Upsert/List/Delete lịch hoạt động theo thứ `restaurant_schedules` (chặn sửa/xóa lịch gây xung đột reservation `ACTIVE`).
6. **Điểm tham quan · Vé (`attractions`):** CRUD `ticket_types` và Upsert/List/Delete tồn vé từng ngày `ticket_inventory` (chặn giảm `total_quantity < reserved_quantity`).
7. **Đánh giá & Yêu thích (`reviews`):** Thống kê tổng đánh giá, số hiển thị/ẩn, số đã xác thực booking, tổng lượt yêu thích; lọc theo trạng thái/loại địa điểm/từ khóa; kiểm duyệt ẩn/hiện (`VISIBLE`/`HIDDEN`) hoặc xóa vĩnh viễn đánh giá.
8. **Tài khoản (`users`):** Xem danh sách người dùng phân trang và bật/tắt trạng thái `ACTIVE`/`DISABLED` (khi tắt sẽ thu hồi ngay mọi session của user đó; chặn thao tác trên tài khoản `ADMIN`).

---

# PHẦN 2: KIẾN TRÚC HỆ THỐNG, TECH STACK & CƠ SỞ DỮ LIỆU

## 2.1. Danh sách Dependencies & Phiên bản thực tế (`package.json`)

Trích xuất nguyên bản từ [package.json](../package.json) (môi trường chạy ghi nhận trong [README.md](../README.md): Node.js `22.22.2`, npm `10.9.7`, MySQL `8.4.13`):

### Dependencies (Production)
| Thư viện | Phiên bản thực tế | Vai trò kỹ thuật trong dự án |
| --- | --- | --- |
| `next` | `^16.4.6` | Full-stack React Framework (App Router, Route Handlers, `cacheComponents`, Turbopack) |
| `react` | `19.3.0` | Thư viện xây dựng giao diện người dùng |
| `react-dom` | `19.3.0` | DOM renderer cho React 19 |
| `@prisma/client` | `^7.10.1` | Prisma ORM Client sinh tự động (output tại `src/generated/prisma`) |
| `@prisma/adapter-mariadb` | `^7.10.1` | Driver adapter kết nối MySQL/MariaDB cho Prisma 7 với connection pool (`connectionLimit: 5`) |
| `@node-rs/argon2` | `2.2.2` | Băm và xác minh mật khẩu chuẩn Argon2 (binding Rust hiệu năng cao) |
| `iron-session` | `9.0.1` | Mã hóa/giải mã cookie phiên (`sealData`/`unsealData`) cho session và OAuth state |
| `zod` | `4.6.7` | Kiểm định kiểu dữ liệu đầu vào nghiêm ngặt (`z.strictObject`) cho API, query và payload |
| `lucide-react` | `^1.66.0` | Bộ biểu tượng SVG chuẩn hóa qua wrapper `src/components/ui/icon.tsx` |
| `dotenv` | `^18.0.9` | Nạp biến môi trường từ `.env` cho Prisma CLI và scripts |

### DevDependencies (Development & Build)
| Thư viện | Phiên bản thực tế | Vai trò kỹ thuật |
| --- | --- | --- |
| `prisma` | `^7.10.1` | Prisma CLI (`validate`, `generate`, `migrate`) |
| `typescript` | `^5` | Kiểm tra kiểu tĩnh (`strict: true`, target `ES2017`) |
| `tailwindcss` | `^4` | CSS Framework v4 |
| `@tailwindcss/turbopack` | `^4` | Loader tích hợp Tailwind CSS v4 cho Next.js Turbopack |
| `eslint` | `^9` | Kiểm tra quy tắc mã nguồn tĩnh |
| `eslint-config-next` | `^16.4.6` | Bộ quy tắc ESLint chính thức của Next.js 16 |
| `tsx` | `4.21.0` | Thực thi trực tiếp file TypeScript (`seed-business.ts`, `create-admin.ts`) |
| `@types/node`, `@types/react`, `@types/react-dom` | `^20`, `^19`, `^19` | Khai báo kiểu TypeScript |

*(Ngoài ra, [layout.tsx](../src/app/layout.tsx) nạp font `Inter` qua `next/font/google` hỗ trợ `vietnamese` và stylesheet Font Awesome `6.5.2` qua CDN cho các icon thương hiệu OAuth Google/Facebook/Apple.)*

---

## 2.2. Cây thư mục dự án (tối đa 3 cấp) & Vai trò từng thư mục

```text
tripmate-web/
├── config/                     # Mẫu cấu hình môi trường an toàn cho hệ thống
│   └── payments.env.example    # Mẫu cấu hình biến môi trường payment (server-only)
├── docs/                       # Tài liệu đặc tả, báo cáo kiểm thử, quy tắc nghiệp vụ (API, ERD, PAYMENTS...)
├── prisma/                     # Định nghĩa CSDL, lịch sử migration SQL và script seed dữ liệu demo
│   ├── migrations/             # 4 thư mục migration SQL tuần tự + migration_lock.toml
│   ├── schema.prisma           # Lược đồ Prisma ORM (42 models, 11 enums)
│   └── seed-business.ts        # Script seed dữ liệu giá/tồn/bàn/vé minh họa an toàn (idempotent)
├── public/                     # Tài nguyên tĩnh (ảnh điểm đến, logo, ảnh fallback demo)
│   └── images/                 # Thư mục con: demo/, logo/, travel/
├── scripts/                    # Công cụ CLI vận hành DB, tạo Admin và bộ test tự động (14 scripts)
├── src/                        # Mã nguồn chính của ứng dụng Next.js Full-stack
│   ├── app/                    # Next.js App Router: trang giao diện & REST API Route Handlers
│   │   ├── admin/              # Trang quản trị /admin (Server Component kiểm tra quyền ADMIN)
│   │   ├── api/                # 74 file route.ts (103 HTTP handlers) chia theo domain: admin, auth, bookings, payments, places, hotels, restaurants, attractions, trips, favorites, users, destinations
│   │   └── services/           # Trang chi tiết & đặt dịch vụ động /services/[service]/[id]
│   ├── components/             # Toàn bộ React Client/Server Components giao diện
│   │   ├── admin/              # 5 module UI bảng điều khiển quản trị (console, places, resources, bookings, reviews)
│   │   └── ui/                 # Component cơ sở (icon.tsx chuẩn hóa Lucide)
│   ├── generated/              # Mã sinh tự động bởi Prisma CLI (gitignore)
│   │   └── prisma/             # Prisma Client & kiểu dữ liệu các model
│   ├── lib/                    # Tiện ích cốt lõi, xác thực, validation, adapter thanh toán, hiển thị
│   │   ├── api/                # Wrapper endpoint(), chuẩn hóa JSON/lỗi, phân trang, tách lớp handler theo nhóm API
│   │   ├── auth/               # Session cookie + Argon2 + rate limit (session.ts) và OAuth 2.0 (oauth.ts)
│   │   ├── payments/           # Facade PaymentProvider (provider.ts) và Internal Adapter (internal-provider.ts)
│   │   └── validations/        # Schema Zod kiểm định input: business, planner, admin, engagement
│   └── services/               # Tầng Business Logic & Transaction MySQL (13 file *.service.ts / helper)
├── next.config.ts              # Cấu hình Next.js 16 (cacheComponents, partialPrefetching, Turbopack)
├── prisma.config.ts            # Cấu hình Prisma 7 (đường dẫn schema, migrations, seed, datasource URL)
├── package.json                # Dependencies và npm scripts (dev, build, lint, db:*, test:*)
└── tsconfig.json               # Cấu hình TypeScript (path alias @/* -> ./src/*)
```

---

## 2.3. Lược đồ Cơ sở Dữ liệu (`prisma/schema.prisma`) & Quan hệ ERD

### A. Nội dung nguyên văn file `prisma/schema.prisma`

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "mysql"
}

model amenities {
  id              Int               @id @default(autoincrement())
  code            String            @unique(map: "uq_amenities_1")
  name            String            @unique(map: "uq_amenities_2") @db.VarChar(255)
  place_amenities place_amenities[]
}

model attraction_categories {
  id                 Int                  @id @default(autoincrement())
  code               String               @unique(map: "uq_attraction_categories_1") @db.VarChar(50)
  name               String               @db.VarChar(255)
  attraction_details attraction_details[]
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model attraction_details {
  ticket_types          ticket_types[]
  place_id              Int                   @id
  kind                  String                @db.VarChar(20)
  category_id           Int
  original_category     String?               @db.VarChar(100)
  ticket_price          Decimal?              @db.Decimal(14, 2)
  currency              String?               @db.Char(3)
  price_is_demo         Boolean
  wikidata_id           String?               @db.VarChar(30)
  places                places                @relation(fields: [place_id, kind], references: [id, kind], onDelete: NoAction, onUpdate: NoAction, map: "fk_attraction_details_1")
  attraction_categories attraction_categories @relation(fields: [category_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_attraction_details_2")

  @@index([place_id, kind], map: "fk_attraction_details_1")
  @@index([category_id], map: "fk_attraction_details_2")
  @@unique([place_id, kind])
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model data_quality_issues {
  id         Int    @id @default(autoincrement())
  place_id   Int
  field_path String @db.VarChar(255)
  code       String @db.VarChar(80)
  severity   String @db.VarChar(10)
  message    String @db.Text
  raw_value  Json?
  places     places @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_data_quality_issues_1")

  @@index([code], map: "ix_data_quality_issues_1")
  @@index([place_id, severity], map: "ix_data_quality_issues_2")
}

model data_sources {
  id          Int      @id @default(autoincrement())
  code        String   @unique(map: "uq_data_sources_1") @db.VarChar(50)
  name        String   @db.VarChar(255)
  base_url    String   @db.Text
  attribution String?  @db.Text
  places      places[]
}

model destinations {
  trips  trips[]
  id     Int      @id @default(autoincrement())
  name   String   @db.VarChar(255)
  slug   String   @unique(map: "uq_destinations_1")
  places places[]
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model hotel_details {
  place_id         Int          @id
  kind             String       @db.VarChar(20)
  star_rating      Int?
  check_in_time    DateTime?    @db.Time(0)
  check_out_time   DateTime?    @db.Time(0)
  total_room_count Int?
  floor_count      Int?
  places           places       @relation(fields: [place_id, kind], references: [id, kind], onDelete: NoAction, onUpdate: NoAction, map: "fk_hotel_details_1")
  room_types       room_types[]

  @@index([place_id, kind], map: "fk_hotel_details_1")
  @@unique([place_id, kind])
}

model place_amenities {
  place_id   Int
  amenity_id Int
  places     places    @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_amenities_1")
  amenities  amenities @relation(fields: [amenity_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_amenities_2")

  @@id([place_id, amenity_id])
  @@index([amenity_id], map: "fk_place_amenities_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model place_contacts {
  id            Int    @id @default(autoincrement())
  place_id      Int
  contact_type  String @db.VarChar(10)
  value         String @db.VarChar(254)
  display_value String @db.VarChar(254)
  places        places @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_contacts_1")

  @@unique([place_id, contact_type, value], map: "uq_place_contacts_1")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model place_images {
  id           Int     @id @default(autoincrement())
  place_id     Int
  url          String  @db.Text
  url_hash     String  @db.Char(64)
  storage_type String  @db.VarChar(10)
  is_default   Boolean
  sort_order   Int
  places       places  @relation(fields: [place_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_place_images_1")

  @@unique([place_id, url_hash], map: "uq_place_images_1")
  @@unique([place_id, sort_order], map: "uq_place_images_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model places {
  booking_items            booking_items[]
  trip_items               trip_items[]
  user_favorites           user_favorites[]
  place_reviews            place_reviews[]
  id                       Int                   @id @default(autoincrement())
  source_id                Int
  external_id              String                @db.VarChar(128)
  kind                     String                @db.VarChar(20)
  destination_id           Int?
  destination_origin       String                @db.VarChar(30)
  name                     String                @db.VarChar(255)
  slug                     String                @unique(map: "uq_places_1")
  description              String?               @db.Text
  description_origin       String                @db.VarChar(20)
  description_is_generated Boolean
  address_full             String?               @db.Text
  address_is_fallback      Boolean
  city_raw                 String?               @db.VarChar(255)
  province_raw             String?               @db.VarChar(255)
  district_raw             String?               @db.VarChar(255)
  latitude                 Decimal?              @db.Decimal(10, 7)
  longitude                Decimal?              @db.Decimal(10, 7)
  website                  String?               @db.Text
  opening_hours            String?               @db.Text
  opening_hours_format     String?               @db.VarChar(20)
  opening_hours_origin     String                @db.VarChar(20)
  opening_hours_is_demo    Boolean
  source_rating            Decimal?              @db.Decimal(5, 2)
  source_rating_scale      Decimal?              @db.Decimal(5, 2)
  source_review_count      Int?
  source_url               String                @db.Text
  crawled_at               DateTime
  attraction_details       attraction_details?
  data_quality_issues      data_quality_issues[]
  hotel_details            hotel_details?
  place_amenities          place_amenities[]
  place_contacts           place_contacts[]
  place_images             place_images[]
  data_sources             data_sources          @relation(fields: [source_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_places_1")
  destinations             destinations?         @relation(fields: [destination_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_places_2")
  restaurant_details       restaurant_details?

  @@unique([source_id, kind, external_id], map: "uq_places_2")
  @@unique([id, kind], map: "uq_places_3")
  @@index([destination_id], map: "fk_places_2")
  @@index([kind, destination_id], map: "ix_places_1")
  @@index([name], map: "ix_places_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model restaurant_details {
  tables                  restaurant_tables[]
  schedules               restaurant_schedules[]
  place_id                Int      @id
  kind                    String   @db.VarChar(20)
  cuisine_text            String?  @db.VarChar(255)
  average_cost_per_person Decimal? @db.Decimal(14, 2)
  currency                String?  @db.Char(3)
  places                  places   @relation(fields: [place_id, kind], references: [id, kind], onDelete: NoAction, onUpdate: NoAction, map: "fk_restaurant_details_1")

  @@index([place_id, kind], map: "fk_restaurant_details_1")
  @@unique([place_id, kind])
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model room_images {
  id           Int        @id @default(autoincrement())
  room_type_id Int
  url          String     @db.Text
  url_hash     String     @db.Char(64)
  storage_type String     @db.VarChar(10)
  is_default   Boolean
  sort_order   Int
  room_types   room_types @relation(fields: [room_type_id], references: [id], onDelete: NoAction, onUpdate: NoAction, map: "fk_room_images_1")

  @@unique([room_type_id, url_hash], map: "uq_room_images_1")
  @@unique([room_type_id, sort_order], map: "uq_room_images_2")
}

/// This table contains check constraints and requires additional setup for migrations. Visit https://pris.ly/d/check-constraints for more info.
model room_types {
  inventory       room_inventory[]
  rates           room_rates[]
  booking_items   booking_items[]
  id              Int           @id @default(autoincrement())
  hotel_id        Int
  external_id     String?       @db.VarChar(128)
  name            String        @db.VarChar(255)
  slug            String        @unique(map: "uq_room_types_1")
  area_m2         Decimal?      @db.Decimal(10, 2)
  max_adults      Int?
  max_children    Int?
  bed_type        String?       @db.VarChar(255)
  view            String?       @db.VarChar(255)
  reference_price Decimal?      @db.Decimal(14, 2)
  currency        String?       @db.Char(3)
  price_is_demo   Boolean
  room_images     room_images[]
  hotel_details   hotel_details @relation(fields: [hotel_id], references: [place_id], onDelete: NoAction, onUpdate: NoAction, map: "fk_room_types_1")

  @@unique([hotel_id, name], map: "uq_room_types_2")
}

enum UserRole {
  USER
  ADMIN
}
enum UserStatus {
  ACTIVE
  DISABLED
}
enum BookingStatus {
  PENDING
  CONFIRMED
  CANCELLED
  COMPLETED
}
enum ServiceType {
  HOTEL
  RESTAURANT
  ATTRACTION
}
enum ResourceStatus {
  ACTIVE
  INACTIVE
}
enum ReservationStatus {
  ACTIVE
  CANCELLED
  COMPLETED
}
enum PaymentStatus {
  PENDING
  PAID
  FAILED
  REFUNDED
}
enum PaymentMethod {
  PAY_AT_SERVICE
  INTERNAL
}
enum TripRole {
  OWNER
  EDITOR
  VIEWER
}
enum TripStatus {
  DRAFT
  PLANNED
  COMPLETED
}
enum ReviewStatus {
  VISIBLE
  HIDDEN
}

model users {
  id               Int        @id @default(autoincrement())
  email            String     @unique @db.VarChar(254)
  password_hash    String     @db.VarChar(255)
  full_name        String     @db.VarChar(120)
  display_name     String?    @db.VarChar(80)
  phone            String?    @db.VarChar(30)
  avatar_url       String?    @db.VarChar(2048)
  date_of_birth    DateTime?  @db.Date
  nationality      String?    @db.VarChar(80)
  gender           String?    @db.VarChar(30)
  address          String?    @db.VarChar(255)
  passport_number  String?    @db.VarChar(40)
  passport_country String?    @db.VarChar(80)
  passport_expiry  DateTime?  @db.Date
  role             UserRole   @default(USER)
  status           UserStatus @default(ACTIVE)
  created_at       DateTime   @default(now()) @db.DateTime(3)
  updated_at       DateTime   @updatedAt @db.DateTime(3)
  sessions         user_sessions[]
  bookings         bookings[]
  booking_history  booking_status_history[]
  payment_history  payment_status_history[]
  owned_trips      trips[]
  memberships      trip_members[]
  favorites        user_favorites[]
  reviews          place_reviews[]
  oauth_accounts   user_oauth_accounts[]
  @@index([role, status])
}

model user_favorites {
  user_id    Int
  place_id   Int
  created_at DateTime @default(now()) @db.DateTime(3)
  user       users    @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_user_favorites_user")
  place      places   @relation(fields: [place_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_user_favorites_place")
  @@id([user_id, place_id])
  @@index([place_id], map: "ix_user_favorites_place")
}

model place_reviews {
  id               String       @id @db.VarChar(36)
  place_id         Int
  user_id          Int
  booking_id       Int?
  rating           Int
  comment          String       @db.Text
  verified_booking Boolean      @default(false)
  status           ReviewStatus @default(VISIBLE)
  created_at       DateTime     @default(now()) @db.DateTime(3)
  updated_at       DateTime     @updatedAt @db.DateTime(3)
  place            places       @relation(fields: [place_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_place_reviews_place")
  user             users        @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_place_reviews_user")
  booking          bookings?    @relation(fields: [booking_id], references: [id], onDelete: SetNull, onUpdate: NoAction, map: "fk_place_reviews_booking")
  @@unique([place_id, user_id], map: "uq_place_reviews_user_place")
  @@index([place_id, status, created_at], map: "ix_place_reviews_place_status")
  @@index([user_id], map: "ix_place_reviews_user")
  @@index([booking_id], map: "ix_place_reviews_booking")
}

model user_oauth_accounts {
  id                  Int      @id @default(autoincrement())
  user_id             Int
  provider            String   @db.VarChar(20)
  provider_account_id String   @db.VarChar(191)
  email               String?  @db.VarChar(254)
  created_at          DateTime @default(now()) @db.DateTime(3)
  updated_at          DateTime @updatedAt @db.DateTime(3)
  user                users    @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction, map: "fk_oauth_user")
  @@unique([provider, provider_account_id], map: "uq_oauth_provider_account")
  @@index([user_id], map: "ix_oauth_user")
}

model user_sessions {
  id         Int      @id @default(autoincrement())
  user_id    Int
  token_hash String   @unique @db.Char(64)
  expires_at DateTime @db.DateTime(3)
  created_at DateTime @default(now()) @db.DateTime(3)
  user       users    @relation(fields: [user_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  @@index([user_id])
  @@index([expires_at])
}

model auth_rate_limits {
  key        String   @id @db.Char(64)
  attempts   Int
  expires_at DateTime @db.DateTime(3)
  @@index([expires_at])
}

model room_inventory {
  id             Int        @id @default(autoincrement())
  room_type_id   Int
  inventory_date DateTime   @db.Date
  total_rooms    Int
  reserved_rooms Int        @default(0)
  updated_at     DateTime   @updatedAt @db.DateTime(3)
  room           room_types @relation(fields: [room_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([room_type_id, inventory_date])
}

model room_rates {
  id           Int        @id @default(autoincrement())
  room_type_id Int
  rate_date    DateTime   @db.Date
  price        Decimal    @db.Decimal(14, 2)
  currency     String     @default("VND") @db.Char(3)
  created_at   DateTime   @default(now()) @db.DateTime(3)
  updated_at   DateTime   @updatedAt @db.DateTime(3)
  room         room_types @relation(fields: [room_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([room_type_id, rate_date])
}

model restaurant_tables {
  id            Int                  @id @default(autoincrement())
  restaurant_id Int
  table_code    String               @db.VarChar(50)
  capacity      Int
  status        ResourceStatus       @default(ACTIVE)
  created_at    DateTime             @default(now()) @db.DateTime(3)
  updated_at    DateTime             @updatedAt @db.DateTime(3)
  restaurant    restaurant_details   @relation(fields: [restaurant_id], references: [place_id], onDelete: Restrict, onUpdate: NoAction)
  reservations  restaurant_reservations[]
  @@unique([restaurant_id, table_code])
  @@index([restaurant_id, status, capacity])
}

// One explicit local-time window per weekday. Overnight windows are unsupported.
model restaurant_schedules {
  id            Int                @id @default(autoincrement())
  restaurant_id Int
  weekday       Int
  open_minute   Int
  close_minute  Int
  max_duration  Int                @default(120)
  updated_at    DateTime           @updatedAt @db.DateTime(3)
  restaurant    restaurant_details @relation(fields: [restaurant_id], references: [place_id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([restaurant_id, weekday])
}

model ticket_types {
  id            Int                @id @default(autoincrement())
  attraction_id Int
  name          String             @db.VarChar(120)
  description   String?            @db.Text
  price         Decimal            @db.Decimal(14, 2)
  currency      String             @default("VND") @db.Char(3)
  status        ResourceStatus     @default(ACTIVE)
  created_at    DateTime           @default(now()) @db.DateTime(3)
  updated_at    DateTime           @updatedAt @db.DateTime(3)
  attraction    attraction_details @relation(fields: [attraction_id], references: [place_id], onDelete: Restrict, onUpdate: NoAction)
  inventory     ticket_inventory[]
  booking_items booking_items[]
  @@unique([attraction_id, name])
  @@index([attraction_id, status])
}

model ticket_inventory {
  id                Int          @id @default(autoincrement())
  ticket_type_id    Int
  inventory_date    DateTime     @db.Date
  total_quantity   Int
  reserved_quantity Int          @default(0)
  updated_at        DateTime     @updatedAt @db.DateTime(3)
  ticket            ticket_types @relation(fields: [ticket_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@unique([ticket_type_id, inventory_date])
}

model bookings {
  id              Int           @id @default(autoincrement())
  booking_code    String        @unique @db.VarChar(40)
  user_id         Int
  idempotency_key String        @db.VarChar(100)
  request_hash    String        @db.Char(64)
  status          BookingStatus @default(PENDING)
  total_amount    Decimal       @db.Decimal(14, 2)
  currency        String        @default("VND") @db.Char(3)
  contact_name    String        @db.VarChar(120)
  contact_email   String        @db.VarChar(254)
  contact_phone   String        @db.VarChar(30)
  created_at      DateTime      @default(now()) @db.DateTime(3)
  updated_at      DateTime      @updatedAt @db.DateTime(3)
  user            users         @relation(fields: [user_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  items           booking_items[]
  history         booking_status_history[]
  payments        payments[]
  trip_links      trip_bookings[]
  reviews         place_reviews[]
  @@unique([user_id, idempotency_key])
  @@index([user_id, created_at])
  @@index([status, created_at])
}

model booking_items {
  id               Int         @id @default(autoincrement())
  booking_id       Int
  place_id         Int
  room_type_id     Int?
  ticket_type_id   Int?
  service_type     ServiceType
  service_name     String      @db.VarChar(255)
  option_name      String?     @db.VarChar(255)
  start_date       DateTime    @db.Date
  end_date         DateTime    @db.Date
  quantity         Int
  unit_price       Decimal     @db.Decimal(14, 2)
  subtotal         Decimal     @db.Decimal(14, 2)
  pricing_snapshot Json
  booking          bookings    @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  place            places      @relation(fields: [place_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  room             room_types? @relation(fields: [room_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  ticket           ticket_types? @relation(fields: [ticket_type_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  reservation      restaurant_reservations?
  @@index([booking_id])
  @@index([place_id])
  @@index([room_type_id])
  @@index([ticket_type_id])
}

model restaurant_reservations {
  id               Int                @id @default(autoincrement())
  booking_item_id  Int                @unique
  table_id         Int
  reservation_date DateTime           @db.Date
  start_minute     Int
  end_minute       Int
  guest_count      Int
  status           ReservationStatus  @default(ACTIVE)
  item             booking_items      @relation(fields: [booking_item_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  table            restaurant_tables  @relation(fields: [table_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([table_id, reservation_date, status, start_minute, end_minute])
}

model booking_status_history {
  id         Int            @id @default(autoincrement())
  booking_id Int
  old_status BookingStatus?
  new_status BookingStatus
  changed_by Int
  note       String?        @db.VarChar(500)
  created_at DateTime       @default(now()) @db.DateTime(3)
  booking    bookings       @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  actor      users          @relation(fields: [changed_by], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([booking_id, created_at])
  @@index([changed_by])
}

// One full-amount payment per booking; retries reuse it. Partial payments unsupported.
model payments {
  id                    Int           @id @default(autoincrement())
  booking_id            Int           @unique
  amount                Decimal       @db.Decimal(14, 2)
  currency              String        @db.Char(3)
  payment_method        PaymentMethod
  status                PaymentStatus @default(PENDING)
  transaction_reference String?       @unique @db.VarChar(100)
  paid_at               DateTime?     @db.DateTime(3)
  created_at            DateTime      @default(now()) @db.DateTime(3)
  updated_at            DateTime      @updatedAt @db.DateTime(3)
  booking               bookings      @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  history               payment_status_history[]
  attempts              payment_attempts[]
  provider_sessions     payment_provider_sessions[]
  events                payment_events[]
  refunds               payment_refunds[]
  flow_history          payment_flow_history[]
}

model payment_status_history {
  id         Int            @id @default(autoincrement())
  payment_id Int
  old_status PaymentStatus?
  new_status PaymentStatus
  changed_by Int
  note       String         @db.VarChar(500)
  created_at DateTime       @default(now()) @db.DateTime(3)
  payment    payments       @relation(fields: [payment_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  actor      users          @relation(fields: [changed_by], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([payment_id, created_at])
  @@index([changed_by])
}

model trips {
  id               Int        @id @default(autoincrement())
  owner_id         Int
  title            String     @db.VarChar(150)
  description      String?    @db.Text
  destination_id   Int?
  start_date       DateTime   @db.Date
  end_date         DateTime   @db.Date
  estimated_budget Decimal    @default(0) @db.Decimal(14, 2)
  currency         String     @default("VND") @db.Char(3)
  status           TripStatus @default(DRAFT)
  created_at       DateTime   @default(now()) @db.DateTime(3)
  updated_at       DateTime   @updatedAt @db.DateTime(3)
  owner            users      @relation(fields: [owner_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  destination      destinations? @relation(fields: [destination_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  members          trip_members[]
  days             trip_days[]
  bookings         trip_bookings[]
  @@index([owner_id, created_at])
  @@index([destination_id])
}

model trip_members {
  trip_id   Int
  user_id   Int
  role      TripRole
  joined_at DateTime @default(now()) @db.DateTime(3)
  trip      trips    @relation(fields: [trip_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  user      users    @relation(fields: [user_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@id([trip_id, user_id])
  @@index([user_id])
}

model trip_days {
  id         Int      @id @default(autoincrement())
  trip_id    Int
  day_number Int
  trip_date  DateTime @db.Date
  note       String?  @db.Text
  trip       trips    @relation(fields: [trip_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  items      trip_items[]
  @@unique([trip_id, day_number])
  @@unique([trip_id, trip_date])
}

model trip_items {
  id             Int      @id @default(autoincrement())
  trip_day_id    Int
  place_id       Int?
  title          String   @db.VarChar(150)
  note           String?  @db.Text
  start_minute   Int?
  end_minute     Int?
  sort_order     Int
  estimated_cost Decimal  @default(0) @db.Decimal(14, 2)
  actual_cost    Decimal? @db.Decimal(14, 2)
  created_at     DateTime @default(now()) @db.DateTime(3)
  updated_at     DateTime @updatedAt @db.DateTime(3)
  day            trip_days @relation(fields: [trip_day_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  place          places?  @relation(fields: [place_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@index([trip_day_id, sort_order, id])
  @@index([place_id])
}

model trip_bookings {
  trip_id    Int
  booking_id Int
  trip       trips    @relation(fields: [trip_id], references: [id], onDelete: Cascade, onUpdate: NoAction)
  booking    bookings @relation(fields: [booking_id], references: [id], onDelete: Restrict, onUpdate: NoAction)
  @@id([trip_id, booking_id])
  @@index([booking_id])
}


model payment_attempts {
  id String @id @db.Char(36)
  payment_id Int
  request_key String @db.VarChar(100)
  reference String @unique @db.VarChar(100)
  provider String @db.VarChar(30)
  status String @default("AWAITING_CONFIRMATION") @db.VarChar(30)
  amount Decimal @db.Decimal(14, 2)
  currency String @db.Char(3)
  expires_at DateTime @db.DateTime(3)
  transaction_reference String? @unique @db.VarChar(100)
  paid_at DateTime? @db.DateTime(3)
  created_at DateTime @default(now()) @db.DateTime(3)
  updated_at DateTime @updatedAt @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@unique([payment_id,request_key])
  @@index([payment_id,created_at])
}
model payment_provider_sessions {
  operation_id String @id @db.Char(36)
  payment_id Int
  kind String @db.VarChar(20)
  status String @db.VarChar(30)
  amount Decimal @db.Decimal(14, 2)
  currency String @db.Char(3)
  reference String @unique @db.VarChar(100)
  original_reference String? @db.VarChar(100)
  expires_at DateTime? @db.DateTime(3)
  transaction_reference String? @unique @db.VarChar(100)
  scenario String @default("SUCCESS") @db.VarChar(30)
  polls_remaining Int @default(0)
  version Int @default(0)
  created_at DateTime @default(now()) @db.DateTime(3)
  updated_at DateTime @updatedAt @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@index([payment_id])
}
model payment_events {
  id String @id @db.VarChar(100)
  payment_id Int
  operation_id String @db.Char(36)
  kind String @db.VarChar(20)
  payload Json
  created_at DateTime @default(now()) @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@index([payment_id])
}
model payment_refunds {
  id String @id @db.Char(36)
  payment_id Int @unique
  request_key String @db.VarChar(100)
  reference String @unique @db.VarChar(100)
  original_reference String @db.VarChar(100)
  transaction_reference String? @unique @db.VarChar(100)
  amount Decimal @db.Decimal(14, 2)
  currency String @db.Char(3)
  status String @default("PENDING") @db.VarChar(30)
  retry_count Int @default(0)
  created_at DateTime @default(now()) @db.DateTime(3)
  updated_at DateTime @updatedAt @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
}
model payment_flow_history {
  id Int @id @default(autoincrement())
  payment_id Int
  operation_id String @db.Char(36)
  kind String @db.VarChar(20)
  status String @db.VarChar(30)
  source String @db.VarChar(30)
  created_at DateTime @default(now()) @db.DateTime(3)
  payment payments @relation(fields:[payment_id], references:[id], onDelete:Restrict,onUpdate:NoAction)
  @@index([payment_id,created_at])
}
```

### B. Tổng hợp Mối quan hệ giữa các Model chính (hỗ trợ vẽ sơ đồ ERD — tổng 42 bảng)

1. **Nhóm Danh mục Địa điểm (Catalog — kế thừa Supertype/Subtype):**
   - `places` **1–0..1** `hotel_details`, `restaurant_details`, `attraction_details` thông qua khóa ngoại ghép `(place_id, kind) -> (id, kind)` nhằm đảm bảo toàn vẹn kiểu ở mức CSDL (một địa điểm `HOTEL` không thể có dòng trong `restaurant_details`).
   - `destinations` **1–n** `places`; `data_sources` **1–n** `places`; `attraction_categories` **1–n** `attraction_details`.
   - `places` **1–n** `place_images`, `place_contacts`, `data_quality_issues`.
   - `places` **n–n** `amenities` (thông qua bảng trung gian `place_amenities` với PK ghép `(place_id, amenity_id)`).
2. **Nhóm Tài nguyên & Tồn kho dịch vụ (Inventory & Pricing):**
   - `hotel_details` **1–n** `room_types`; `room_types` **1–n** `room_images`, `room_rates` (unique theo `room_type_id, rate_date`), `room_inventory` (unique theo `room_type_id, inventory_date`).
   - `restaurant_details` **1–n** `restaurant_tables` (unique `restaurant_id, table_code`), `restaurant_schedules` (unique `restaurant_id, weekday`).
   - `attraction_details` **1–n** `ticket_types` (unique `attraction_id, name`); `ticket_types` **1–n** `ticket_inventory` (unique `ticket_type_id, inventory_date`).
3. **Nhóm Người dùng, Xác thực & Tương tác (Users, Auth & Engagement):**
   - `users` **1–n** `user_sessions`, `user_oauth_accounts`. (`auth_rate_limits` là bảng độc lập theo khóa băm SHA-256).
   - `users` **n–n** `places` cho yêu thích (qua bảng trung gian `user_favorites`, PK ghép `(user_id, place_id)`).
   - `users` **1–n** `place_reviews` và `places` **1–n** `place_reviews` (ràng buộc `@@unique([place_id, user_id])`: mỗi user chỉ có tối đa 1 review/place); `bookings` **1–n** `place_reviews` (nullable `booking_id`, `onDelete: SetNull`).
4. **Nhóm Đặt dịch vụ (Booking):**
   - `users` **1–n** `bookings` (ràng buộc `@@unique([user_id, idempotency_key])`), `booking_status_history` (vai trò `actor`).
   - `bookings` **1–n** `booking_items`, `booking_status_history`.
   - `booking_items` **n–1** `places`, **n–0..1** `room_types`, **n–0..1** `ticket_types`, và **1–0..1** `restaurant_reservations` (`booking_item_id` unique).
   - `restaurant_tables` **1–n** `restaurant_reservations`.
5. **Nhóm Thanh toán & Hoàn tiền (Payment Flow):**
   - `bookings` **1–0..1** `payments` (`booking_id` có ràng buộc `@unique` ở mức DB: một booking chỉ có tối đa một khoản thanh toán tổng).
   - `payments` **1–n** `payment_status_history`, `payment_attempts`, `payment_provider_sessions`, `payment_events`, `payment_flow_history`.
   - `payments` **1–0..1** `payment_refunds` (`payment_id` `@unique`: mỗi payment chỉ có tối đa một yêu cầu hoàn tiền toàn phần).
6. **Nhóm Lập kế hoạch chuyến đi (Trip Planner):**
   - `users` **1–n** `trips` (`owner_id`); `destinations` **1–n** `trips`.
   - `trips` **n–n** `users` (qua `trip_members` với PK ghép `(trip_id, user_id)` và thuộc tính `role: TripRole`).
   - `trips` **1–n** `trip_days` (unique `trip_id, day_number` và `trip_id, trip_date`); `trip_days` **1–n** `trip_items`; `places` **1–n** `trip_items` (nullable `place_id`).
   - `trips` **n–n** `bookings` (qua bảng trung gian `trip_bookings`, PK ghép `(trip_id, booking_id)`).

---

## 2.4. Danh sách toàn bộ API Endpoints (74 Route Files / 103 HTTP Handlers)

> **Ghi chú:** Dự án **không sử dụng Next.js Server Actions (`"use server"`)**; toàn bộ giao tiếp client–server thực hiện qua Next.js App Router Route Handlers. Ký hiệu `[CSRF]` nghĩa là bắt buộc header `Origin = APP_ORIGIN` và `X-TripMate-CSRF: 1`.

### A. Xác thực & Hồ sơ người dùng (Auth & Profile)
| Phương thức HTTP | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `POST` | `/api/auth/email` (`src/app/api/auth/email/route.ts`) | Kiểm tra email đã đăng ký chưa (`{ exists: boolean }`), có rate limit | Public `[CSRF]` |
| `POST` | `/api/auth/register` (`src/app/api/auth/register/route.ts`) | Đăng ký tài khoản `USER` mới, băm mật khẩu Argon2 | Public `[CSRF]` |
| `POST` | `/api/auth/login` (`src/app/api/auth/login/route.ts`) | Đăng nhập email/mật khẩu, tạo `user_sessions` & set cookie mã hóa | Public `[CSRF]` |
| `POST` | `/api/auth/logout` (`src/app/api/auth/logout/route.ts`) | Xóa session trong DB và hủy cookie phiên | Public `[CSRF]` |
| `GET` | `/api/auth/me` (`src/app/api/auth/me/route.ts`) | Lấy thông tin người dùng hiện tại từ session cookie | User (`USER`/`ADMIN`) |
| `GET` | `/api/auth/oauth/providers` (`src/app/api/auth/oauth/providers/route.ts`) | Kiểm tra trạng thái cấu hình OAuth (Google, Apple, Facebook) | Public |
| `GET` | `/api/auth/oauth/[provider]` (`src/app/api/auth/oauth/[provider]/route.ts`) | Khởi tạo luồng OAuth 2.0, set cookie `state`/`nonce` và redirect 302 | Public |
| `GET` | `/api/auth/oauth/[provider]/callback` (`src/app/api/auth/oauth/[provider]/callback/route.ts`) | Nhận callback OAuth Google/Facebook, đổi token, tạo/liên kết user & session | Public |
| `POST` | `/api/auth/oauth/[provider]/callback` (`src/app/api/auth/oauth/[provider]/callback/route.ts`) | Nhận callback `form_post` từ Apple Sign In, xác minh JWKS `id_token` | Public |
| `GET` | `/api/users/me` (`src/app/api/users/me/route.ts`) | Lấy hồ sơ chi tiết của người dùng hiện tại | User (`USER`/`ADMIN`) |
| `PATCH` | `/api/users/me` (`src/app/api/users/me/route.ts`) | Cập nhật hồ sơ cá nhân (tên, SĐT, avatar, ngày sinh, hộ chiếu...) | User (`USER`/`ADMIN`) `[CSRF]` |

### B. Danh mục dịch vụ, Điểm đến & Kiểm tra còn chỗ (Catalog & Availability)
| Phương thức HTTP | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/destinations` (`src/app/api/destinations/route.ts`) | Lấy danh sách điểm đến có địa điểm theo loại `service` (`hotels`/`restaurants`/`attractions`) | Public |
| `GET` | `/api/places` (`src/app/api/places/route.ts`) | Danh sách địa điểm tổng hợp có lọc (`search`, `kind`, `city`, `region`, `destinationId`) & phân trang | Public |
| `GET` | `/api/places/[id]` (`src/app/api/places/[id]/route.ts`) | Chi tiết đầy đủ một địa điểm (ảnh, tiện ích, liên hệ, thông tin theo loại) | Public |
| `GET` | `/api/hotels` (`src/app/api/hotels/route.ts`) | Danh sách khách sạn có lọc thêm theo `stars` (1–5 sao) & giá tham khảo thấp nhất | Public |
| `GET` | `/api/hotels/[id]` (`src/app/api/hotels/[id]/route.ts`) | Chi tiết khách sạn kèm danh sách loại phòng & ảnh phòng | Public |
| `GET` | `/api/hotels/[id]/rooms` (`src/app/api/hotels/[id]/rooms/route.ts`) | Danh sách loại phòng (`room_types`) và ảnh phòng của khách sạn | Public |
| `GET` | `/api/hotels/[id]/availability` (`src/app/api/hotels/[id]/availability/route.ts`) | Kiểm tra phòng trống, sức chứa, tính giá từng đêm + giảm 5% thành viên + `quoteToken` | Public (ưu đãi 5% nếu đã đăng nhập) |
| `GET` | `/api/room-types/[id]/rates` (`src/app/api/room-types/[id]/rates/route.ts`) | Tra cứu bảng giá theo ngày (`room_rates`) của một loại phòng | Public |
| `GET` | `/api/restaurants` (`src/app/api/restaurants/route.ts`) | Danh sách nhà hàng có lọc & phân trang | Public |
| `GET` | `/api/restaurants/[id]` (`src/app/api/restaurants/[id]/route.ts`) | Chi tiết nhà hàng kèm thông tin ẩm thực, chi phí trung bình | Public |
| `GET` | `/api/restaurants/[id]/availability` (`src/app/api/restaurants/[id]/availability/route.ts`) | Kiểm tra bàn trống theo ngày, khung giờ (`startTime`–`endTime`), số khách & lịch phục vụ | Public |
| `GET` | `/api/attractions` (`src/app/api/attractions/route.ts`) | Danh sách điểm tham quan có lọc thêm theo `categoryId` & phân trang | Public |
| `GET` | `/api/attractions/[id]` (`src/app/api/attractions/[id]/route.ts`) | Chi tiết điểm tham quan kèm danh mục | Public |
| `GET` | `/api/attractions/[id]/tickets` (`src/app/api/attractions/[id]/tickets/route.ts`) | Danh sách loại vé đang mở bán (`ACTIVE`) của điểm tham quan | Public |
| `GET` | `/api/attractions/[id]/availability` (`src/app/api/attractions/[id]/availability/route.ts`) | Kiểm tra tồn vé theo ngày/số lượng, tính giá + giảm 5% thành viên + `quoteToken` | Public (ưu đãi 5% nếu đã đăng nhập) |

### C. Đánh giá & Danh sách yêu thích (Engagement)
| Phương thức HTTP | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/places/[id]/reviews` (`src/app/api/places/[id]/reviews/route.ts`) | Lấy tổng hợp điểm, phân bố sao, danh sách review `VISIBLE`, số lượt thích; nếu đăng nhập trả thêm `myReview`, `isFavorited`, `eligibleBookings` | Public (mở rộng nếu đã đăng nhập) |
| `POST` | `/api/places/[id]/reviews` (`src/app/api/places/[id]/reviews/route.ts`) | Tạo mới hoặc cập nhật đánh giá của bản thân (tự đối chiếu `verified_booking`) | User `[CSRF]` |
| `DELETE` | `/api/places/[id]/reviews` (`src/app/api/places/[id]/reviews/route.ts`) | Xóa đánh giá của chính người dùng tại địa điểm | User `[CSRF]` |
| `GET` | `/api/favorites` (`src/app/api/favorites/route.ts`) | Lấy danh sách địa điểm yêu thích của người dùng hiện tại | User |
| `POST` | `/api/favorites` (`src/app/api/favorites/route.ts`) | Bật/tắt (toggle) trạng thái yêu thích một địa điểm | User `[CSRF]` |

### D. Đặt dịch vụ, Thanh toán & Hoàn tiền (Bookings & Payments)
| Phương thức HTTP | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/bookings` (`src/app/api/bookings/route.ts`) | Danh sách đơn đặt của người dùng hiện tại (phân trang, kèm chính sách hủy) | User |
| `POST` | `/api/bookings` (`src/app/api/bookings/route.ts`) | Tạo đơn đặt mới (hỗ trợ 1–10 items hỗn hợp), khóa & giữ tồn kho, đối chiếu `quoteToken` & `Idempotency-Key` | User `[CSRF]` + `Idempotency-Key` |
| `GET` | `/api/bookings/[id]` (`src/app/api/bookings/[id]/route.ts`) | Chi tiết đơn đặt, items, lịch sử trạng thái, thanh toán & metadata hạn hủy | User (Chủ đơn) hoặc Admin |
| `PATCH` | `/api/bookings/[id]/cancel` (`src/app/api/bookings/[id]/cancel/route.ts`) | Hủy đơn hợp lệ trước hạn, hoàn tồn kho nguyên tử và tự khởi tạo hoàn tiền nếu đã `PAID` | User (Chủ đơn) hoặc Admin `[CSRF]` |
| `GET` | `/api/bookings/[id]/payments` (`src/app/api/bookings/[id]/payments/route.ts`) | Xem bản ghi thanh toán tổng và lịch sử `payment_status_history` | User (Chủ đơn) hoặc Admin |
| `POST` | `/api/bookings/[id]/payments` (`src/app/api/bookings/[id]/payments/route.ts`) | Khởi tạo yêu cầu thanh toán (`PAY_AT_SERVICE` hoặc `INTERNAL`) hoặc thử lại từ `FAILED` | User (Chủ đơn) hoặc Admin `[CSRF]` |
| `GET` | `/api/bookings/[id]/checkout` (`src/app/api/bookings/[id]/checkout/route.ts`) | Đồng bộ trạng thái provider, lấy trạng thái checkout, attempts, refund, số tiền đã trả/còn thiếu | User (Chỉ chủ đơn) |
| `POST` | `/api/bookings/[id]/checkout` (`src/app/api/bookings/[id]/checkout/route.ts`) | Khởi tạo hoặc tái sử dụng phiên thanh toán trực tuyến (`method: "ONLINE"`) | User (Chỉ chủ đơn) `[CSRF]` + `Idempotency-Key` |
| `POST` | `/api/bookings/[id]/refunds/retry` (`src/app/api/bookings/[id]/refunds/retry/route.ts`) | Thử lại yêu cầu hoàn tiền đang ở trạng thái `FAILED` trên cùng bản ghi refund gốc | User (Chỉ chủ đơn) `[CSRF]` + `Idempotency-Key` |
| `GET` | `/api/payments/[id]` (`src/app/api/payments/[id]/route.ts`) | Tra cứu trạng thái một `payment_attempt` (UUID) kèm đồng bộ provider | User (Chủ đơn) |
| `POST` | `/api/payments/[id]/confirm` (`src/app/api/payments/[id]/confirm/route.ts`) | Xác nhận thanh toán phiên attempt, xác minh chữ ký HMAC sự kiện & cập nhật `PAID`/`CONFIRMED` | User (Chủ đơn) `[CSRF]` |
| `POST` | `/api/payments/[id]/cancel` (`src/app/api/payments/[id]/cancel/route.ts`) | Hủy phiên thanh toán đang mở (`AWAITING_CONFIRMATION`/`PROCESSING`), không hủy booking | User (Chủ đơn) `[CSRF]` |
| `POST` | `/api/payments/[id]/reconcile` (`src/app/api/payments/[id]/reconcile/route.ts`) | Đối chiếu lại kết quả giao dịch với provider (xử lý trạng thái `PROCESSING` / `late success`) | User (Chủ đơn) `[CSRF]` |

### E. Lập kế hoạch chuyến đi & AI Planner (Trips)
| Phương thức HTTP | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/trips/suggestions` (`src/app/api/trips/suggestions/route.ts`) | Lấy danh sách điểm đến khả dụng cho Trip Planner Wizard | Public |
| `POST` | `/api/trips/suggestions` (`src/app/api/trips/suggestions/route.ts`) | Sinh gợi ý lịch trình 1–14 ngày bằng Gemini AI hoặc TripMate AI Engine (tối ưu tọa độ) | Public `[CSRF]` |
| `POST` | `/api/trips/chat` (`src/app/api/trips/chat/route.ts`) | Trợ lý hội thoại AI đa lượt trích xuất ngữ cảnh (`ChatMemory`) & tạo lịch trình theo ngày | Public `[CSRF]` |
| `GET` | `/api/trips` (`src/app/api/trips/route.ts`) | Danh sách chuyến đi mà người dùng là thành viên (phân trang) | User |
| `POST` | `/api/trips` (`src/app/api/trips/route.ts`) | Tạo chuyến đi thủ công (1–90 ngày) HOẶC lưu nguyên tử lịch trình AI (1–14 ngày, idempotent theo `requestId`) | User `[CSRF]` |
| `GET` | `/api/trips/[id]` (`src/app/api/trips/[id]/route.ts`) | Chi tiết chuyến đi: ngày, hoạt động (kèm tọa độ GPS), thành viên, booking liên kết | Trip Member (`OWNER`/`EDITOR`/`VIEWER`) |
| `PATCH` | `/api/trips/[id]` (`src/app/api/trips/[id]/route.ts`) | Cập nhật tiêu đề, mô tả, điểm đến, khoảng ngày (tự dịch `day_number`), ngân sách, trạng thái | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `DELETE` | `/api/trips/[id]` (`src/app/api/trips/[id]/route.ts`) | Xóa chuyến đi (cascade xóa ngày, hoạt động, thành viên, liên kết) | Trip `OWNER` `[CSRF]` |
| `POST` | `/api/trips/[id]/days` (`src/app/api/trips/[id]/days/route.ts`) | Thêm một ngày mới hợp lệ trong khoảng ngày của chuyến đi | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `PATCH` | `/api/trips/[id]/days/[dayId]` (`src/app/api/trips/[id]/days/[dayId]/route.ts`) | Cập nhật ghi chú (`note`) của một ngày trong lịch trình | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `DELETE` | `/api/trips/[id]/days/[dayId]` (`src/app/api/trips/[id]/days/[dayId]/route.ts`) | Xóa một ngày cùng các hoạt động thuộc ngày đó | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `POST` | `/api/trips/[id]/days/[dayId]/items` (`src/app/api/trips/[id]/days/[dayId]/items/route.ts`) | Thêm hoạt động mới vào ngày (tối đa 500 mục/ngày) | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `PATCH` | `/api/trips/[id]/items/[itemId]` (`src/app/api/trips/[id]/items/[itemId]/route.ts`) | Sửa hoạt động (địa điểm, tên, ghi chú, giờ, chi phí dự kiến/thực tế, thứ tự) | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `DELETE` | `/api/trips/[id]/items/[itemId]` (`src/app/api/trips/[id]/items/[itemId]/route.ts`) | Xóa một hoạt động khỏi ngày | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `PATCH` | `/api/trips/[id]/items/reorder` (`src/app/api/trips/[id]/items/reorder/route.ts`) | Sắp xếp lại toàn bộ thứ tự hoạt động trong một ngày (kiểm tra đủ & không trùng ID) | Trip `OWNER` / `EDITOR` `[CSRF]` |
| `GET` | `/api/trips/[id]/members` (`src/app/api/trips/[id]/members/route.ts`) | Xem danh sách thành viên và vai trò của chuyến đi | Trip Member (`OWNER`/`EDITOR`/`VIEWER`) |
| `POST` | `/api/trips/[id]/members` (`src/app/api/trips/[id]/members/route.ts`) | Thêm hoặc cập nhật vai trò thành viên (`EDITOR`/`VIEWER`) bằng `userId` hoặc `email` | Trip `OWNER` `[CSRF]` |
| `DELETE` | `/api/trips/[id]/members/[userId]` (`src/app/api/trips/[id]/members/[userId]/route.ts`) | Xóa thành viên khỏi chuyến đi (không xóa được `OWNER`) | Trip `OWNER` `[CSRF]` |
| `GET` | `/api/trips/[id]/budget` (`src/app/api/trips/[id]/budget/route.ts`) | Tính tổng ngân sách, dự toán, thực chi, số mục thiếu thực chi, cảnh báo vượt ngân sách & tổng booking liên kết | Trip Member (`OWNER`/`EDITOR`/`VIEWER`) |
| `POST` | `/api/trips/[id]/bookings` (`src/app/api/trips/[id]/bookings/route.ts`) | Liên kết booking của chính mình (chưa hủy, đúng ngày & tiền tệ) vào chuyến đi | Trip `OWNER` / `EDITOR` + Chủ booking `[CSRF]` |
| `DELETE` | `/api/trips/[id]/bookings/[bookingId]` (`src/app/api/trips/[id]/bookings/[bookingId]/route.ts`) | Gỡ liên kết booking khỏi chuyến đi | Trip `OWNER` / `EDITOR` + Chủ booking `[CSRF]` |

### F. Quản trị hệ thống (Admin Operations — tất cả yêu cầu `ADMIN`)
| Phương thức HTTP | Đường dẫn / File | Mô tả chức năng | Yêu cầu quyền |
| --- | --- | --- | --- |
| `GET` | `/api/admin/dashboard` (`src/app/api/admin/dashboard/route.ts`) | Thống kê tổng user, tổng booking, gom nhóm booking theo status, gom nhóm payment theo status & currency | Admin |
| `GET` | `/api/admin/users` (`src/app/api/admin/users/route.ts`) | Danh sách toàn bộ người dùng (phân trang) | Admin |
| `PATCH` | `/api/admin/users/[id]` (`src/app/api/admin/users/[id]/route.ts`) | Bật/tắt trạng thái `ACTIVE`/`DISABLED` tài khoản `USER` (xóa session nếu khóa) | Admin `[CSRF]` |
| `GET` | `/api/admin/bookings` (`src/app/api/admin/bookings/route.ts`) | Danh sách toàn bộ đơn đặt dịch vụ trên hệ thống (phân trang) | Admin |
| `PATCH` | `/api/admin/bookings/[id]/status` (`src/app/api/admin/bookings/[id]/status/route.ts`) | Chuyển trạng thái booking (`CONFIRMED`/`CANCELLED`/`COMPLETED`) kèm ghi chú | Admin `[CSRF]` |
| `PATCH` | `/api/admin/bookings/[id]/payments/status` (`src/app/api/admin/bookings/[id]/payments/status/route.ts`) | Ghi nhận trạng thái thanh toán thủ công (`PAID`/`FAILED`/`REFUNDED`) kèm reference & note | Admin `[CSRF]` |
| `GET` | `/api/admin/places/meta` (`src/app/api/admin/places/meta/route.ts`) | Lấy danh mục `destinations` và `attraction_categories` phục vụ form CRUD địa điểm | Admin |
| `GET` | `/api/admin/places` (`src/app/api/admin/places/route.ts`) | Danh sách địa điểm quản trị có lọc `kind`, `search` & phân trang | Admin |
| `POST` | `/api/admin/places` (`src/app/api/admin/places/route.ts`) | Tạo địa điểm mới kèm bảng detail tương ứng (`hotel`/`restaurant`/`attraction_details`) | Admin `[CSRF]` |
| `PATCH` | `/api/admin/places/[id]` (`src/app/api/admin/places/[id]/route.ts`) | Cập nhật thông tin địa điểm và bảng chi tiết (không cho đổi `kind`) | Admin `[CSRF]` |
| `DELETE` | `/api/admin/places/[id]` (`src/app/api/admin/places/[id]/route.ts`) | Xóa địa điểm nếu chưa có tài nguyên/booking/trip liên kết | Admin `[CSRF]` |
| `GET` | `/api/admin/room-types` (`src/app/api/admin/room-types/route.ts`) | Danh sách loại phòng (lọc theo `parentId` = `hotelId`) | Admin |
| `POST` | `/api/admin/room-types` (`src/app/api/admin/room-types/route.ts`) | Tạo loại phòng mới cho khách sạn | Admin `[CSRF]` |
| `PATCH` | `/api/admin/room-types/[id]` (`src/app/api/admin/room-types/[id]/route.ts`) | Cập nhật thông tin loại phòng | Admin `[CSRF]` |
| `DELETE` | `/api/admin/room-types/[id]` (`src/app/api/admin/room-types/[id]/route.ts`) | Xóa loại phòng (chặn nếu đã có giá/tồn/booking) | Admin `[CSRF]` |
| `GET` | `/api/admin/room-rates` (`src/app/api/admin/room-rates/route.ts`) | Danh sách giá phòng theo ngày (lọc theo `parentId` = `roomTypeId`) | Admin |
| `PUT` | `/api/admin/room-rates` (`src/app/api/admin/room-rates/route.ts`) | Thêm hoặc cập nhật (upsert) giá một đêm của loại phòng | Admin `[CSRF]` |
| `DELETE` | `/api/admin/room-rates/[id]` (`src/app/api/admin/room-rates/[id]/route.ts`) | Xóa dòng giá phòng theo ngày | Admin `[CSRF]` |
| `GET` | `/api/admin/room-inventory` (`src/app/api/admin/room-inventory/route.ts`) | Danh sách tồn phòng theo ngày (lọc theo `parentId` = `roomTypeId`) | Admin |
| `PUT` | `/api/admin/room-inventory` (`src/app/api/admin/room-inventory/route.ts`) | Upsert `total_rooms` theo ngày (chặn nhỏ hơn `reserved_rooms`) | Admin `[CSRF]` |
| `DELETE` | `/api/admin/room-inventory/[id]` (`src/app/api/admin/room-inventory/[id]/route.ts`) | Xóa dòng tồn phòng (chặn nếu `reserved_rooms > 0`) | Admin `[CSRF]` |
| `GET` | `/api/admin/restaurant-tables` (`src/app/api/admin/restaurant-tables/route.ts`) | Danh sách bàn nhà hàng (lọc theo `parentId` = `restaurantId`) | Admin |
| `POST` | `/api/admin/restaurant-tables` (`src/app/api/admin/restaurant-tables/route.ts`) | Tạo bàn mới cho nhà hàng | Admin `[CSRF]` |
| `PATCH` | `/api/admin/restaurant-tables/[id]` (`src/app/api/admin/restaurant-tables/[id]/route.ts`) | Sửa mã bàn/sức chứa/trạng thái (bảo vệ reservation `ACTIVE`) | Admin `[CSRF]` |
| `DELETE` | `/api/admin/restaurant-tables/[id]` (`src/app/api/admin/restaurant-tables/[id]/route.ts`) | Xóa bàn (chặn nếu bàn có lịch sử đặt) | Admin `[CSRF]` |
| `GET` | `/api/admin/restaurant-schedules` (`src/app/api/admin/restaurant-schedules/route.ts`) | Danh sách lịch mở cửa theo thứ của nhà hàng | Admin |
| `PUT` | `/api/admin/restaurant-schedules` (`src/app/api/admin/restaurant-schedules/route.ts`) | Upsert lịch theo thứ `0–6` (chặn xung đột reservation `ACTIVE`) | Admin `[CSRF]` |
| `DELETE` | `/api/admin/restaurant-schedules/[id]` (`src/app/api/admin/restaurant-schedules/[id]/route.ts`) | Xóa lịch theo thứ (chặn nếu có reservation `ACTIVE`) | Admin `[CSRF]` |
| `GET` | `/api/admin/ticket-types` (`src/app/api/admin/ticket-types/route.ts`) | Danh sách loại vé điểm tham quan (lọc theo `parentId` = `attractionId`) | Admin |
| `POST` | `/api/admin/ticket-types` (`src/app/api/admin/ticket-types/route.ts`) | Tạo loại vé mới cho điểm tham quan | Admin `[CSRF]` |
| `PATCH` | `/api/admin/ticket-types/[id]` (`src/app/api/admin/ticket-types/[id]/route.ts`) | Cập nhật giá/mô tả/trạng thái loại vé | Admin `[CSRF]` |
| `DELETE` | `/api/admin/ticket-types/[id]` (`src/app/api/admin/ticket-types/[id]/route.ts`) | Xóa loại vé (chặn nếu đã có tồn kho hoặc lịch sử booking) | Admin `[CSRF]` |
| `GET` | `/api/admin/ticket-inventory` (`src/app/api/admin/ticket-inventory/route.ts`) | Danh sách tồn vé theo ngày (lọc theo `parentId` = `ticketTypeId`) | Admin |
| `PUT` | `/api/admin/ticket-inventory` (`src/app/api/admin/ticket-inventory/route.ts`) | Upsert `total_quantity` theo ngày (chặn nhỏ hơn `reserved_quantity`) | Admin `[CSRF]` |
| `DELETE` | `/api/admin/ticket-inventory/[id]` (`src/app/api/admin/ticket-inventory/[id]/route.ts`) | Xóa dòng tồn vé (chặn nếu `reserved_quantity > 0`) | Admin `[CSRF]` |
| `GET` | `/api/admin/reviews` (`src/app/api/admin/reviews/route.ts`) | Danh sách toàn bộ đánh giá + KPI kiểm duyệt, lọc theo `status`, `kind`, `search` | Admin |
| `PATCH` | `/api/admin/reviews/[id]` (`src/app/api/admin/reviews/[id]/route.ts`) | Ẩn hoặc hiển thị đánh giá (`VISIBLE` / `HIDDEN`) | Admin `[CSRF]` |
| `DELETE` | `/api/admin/reviews/[id]` (`src/app/api/admin/reviews/[id]/route.ts`) | Xóa vĩnh viễn đánh giá vi phạm | Admin `[CSRF]` |

---

# PHẦN 3: TỔNG HỢP KỸ THUẬT & CÁC VẤN ĐỀ ĐÃ XỬ LÝ

## 3.1. Các Luồng nghiệp vụ phức tạp nhất đã triển khai (dữ liệu vẽ Sequence & Activity Diagram)

### Luồng 1: Tạo Booking nguyên tử, chống Overbooking, chống đổi giá & Idempotency
- **File xử lý chính:** [booking.service.ts](../src/services/booking.service.ts), [inventory.service.ts](../src/services/inventory.service.ts), [member-discount.ts](../src/lib/member-discount.ts), [transaction.ts](../src/services/transaction.ts)
- **Trình tự xử lý kỹ thuật:**
  1. Kiểm tra `Idempotency-Key` (8–100 ký tự), băm SHA-256 toàn bộ body đã validate thành `request_hash`.
  2. Mở interactive transaction (`isolationLevel: "ReadCommitted"`, timeout 20s, tự retry tối đa 2 lần khi gặp deadlock Prisma `P2034`).
  3. **Tuần tự hóa theo user:** `SELECT id FROM users WHERE id = ? FOR UPDATE` -> kiểm tra tài khoản `ACTIVE`.
  4. **Kiểm tra Idempotency:** Tìm `(user_id, idempotency_key)` trong `bookings`. Nếu đã có và trùng `request_hash` -> trả lại đơn cũ (không trừ tồn lần 2); nếu khác `request_hash` -> ném `409 CONFLICT`.
  5. **Sắp xếp khóa chống Deadlock:** Sort mảng `items` theo khóa chuẩn hóa `serviceType:placeId:resourceId` trước khi khóa từng tài nguyên.
  6. **Giữ tồn kho & Tính tiền chính xác không sai số dấu phẩy động:**
     - **Khách sạn:** Khóa `room_types ... FOR UPDATE` -> kiểm tra sức chứa (`adults <= max_adults * quantity`, `children <= max_children * quantity`) -> cộng giá từng đêm trong khoảng `[checkIn, checkOut)` bằng `Prisma.Decimal` -> áp dụng giảm 5% thành viên bằng số nguyên lớn `BigInt` làm tròn half-up (`applyMemberDiscountDecimalString`) -> đối chiếu `expectedQuote` (SHA-256 của từng đêm giá) -> chạy `UPDATE room_inventory SET reserved_rooms = reserved_rooms + qty WHERE ... AND total_rooms - reserved_rooms >= qty` (bắt buộc ảnh hưởng đúng 1 dòng/đêm).
     - **Điểm tham quan:** Khóa `ticket_types ... FOR UPDATE` -> tính giá vé × số lượng + giảm 5% thành viên -> đối chiếu `expectedQuote` -> `UPDATE ticket_inventory` có điều kiện `total_quantity - reserved_quantity >= qty`.
     - **Nhà hàng:** Khóa `restaurant_details ... FOR UPDATE` rồi khóa `restaurant_tables ... FOR UPDATE` -> kiểm tra khung giờ thuộc `restaurant_schedules` -> đếm reservation `ACTIVE` trùng giờ (`start_minute < end AND end_minute > start`) -> tạo dòng `restaurant_reservations`, ghi `subtotal = 0` (`NO_PREPAYMENT`).
  7. Đối chiếu `expectedTotal` (nếu lệch ném `409 PRICE_CHANGED` và rollback toàn bộ), cập nhật `bookings.total_amount`, ghi `booking_status_history` (`PENDING`) và trả về kèm metadata hạn hủy (`withBookingPolicy`).

### Luồng 2: Thanh toán trực tuyến, Xác minh HMAC, Hủy đơn & Hàng đợi Hoàn tiền Outbox
- **File xử lý chính:** [payment-flow.service.ts](../src/services/payment-flow.service.ts), [internal-provider.ts](../src/lib/payments/internal-provider.ts), [refund-outbox.ts](../src/services/refund-outbox.ts), [booking-policy.ts](../src/lib/booking-policy.ts)
- **Trình tự xử lý kỹ thuật:**
  1. **Khởi tạo Checkout (`startCheckout`):** Đồng bộ trạng thái các phiên đang mở -> khóa `bookings ... FOR UPDATE` -> tái sử dụng `payment_attempts` nếu trùng `request_key` hoặc đang có phiên `active` -> tạo dòng `payment_attempts` với hạn 900s -> **kết thúc DB transaction trước khi gọi provider** (`provider.createSession`), tránh giữ lock MySQL khi gọi mạng.
  2. **Xác nhận / Đối chiếu (`attemptAction` -> `applyPaymentEvent`):**
     - Provider ký payload sự kiện chuẩn hóa bằng HMAC-SHA256 (`PAYMENT_EVENT_SECRET`).
     - Server xác minh chữ ký bằng `timingSafeEqual`, kiểm tra khớp `bookingId`, `paymentId`, `operationId`, `reference`, `amount`, `currency`, chống replay qua khóa chính `payment_events.id` (`${operationId}:${version}`).
     - Áp dụng quy tắc **Success is final**: sự kiện thất bại/hủy đến muộn không bao giờ hạ trạng thái `SUCCEEDED`.
     - Khi `PAYMENT` đạt `SUCCEEDED`: chuyển `payments.status = PAID`, tự động chuyển booking `PENDING -> CONFIRMED`. **Trường hợp biên (Late Success):** nếu booking đã bị `CANCELLED` trước đó, hệ thống không khôi phục booking mà gọi ngay `enqueueRefund(tx, payment.id)`.
  3. **Hủy đơn & Hoàn tiền bền vững (`cancelAndRefund`):**
     - Tính mốc hủy theo giờ Việt Nam UTC+7: `serviceInstant(date, minute) = date.getTime() + (minute - 420) * 60000`.
     - Trong **cùng một transaction khóa `bookings`**: hoàn trả `reserved_rooms`/`reserved_quantity` hoặc hủy `restaurant_reservations`, cập nhật `bookings.status = CANCELLED`, và nếu `payment.status === "PAID"` (có attempt online `SUCCEEDED`) thì ghi bản ghi `payment_refunds` (`status = PENDING`) ngay trong transaction đó (Transactional Outbox Pattern).
     - Sau khi commit xong mới gọi `syncBooking` để thực thi lệnh hoàn tiền sang provider (nếu provider lỗi mạng, việc hủy đơn và trả tồn kho không bị rollback; yêu cầu hoàn tiền vẫn bền vững trong MySQL để tự đồng bộ hoặc cho khách bấm thử lại).

### Luồng 3: AI Lập lịch trình (Gemini 2.5 Flash + Fallback Engine) & Lưu nguyên tử
- **File xử lý chính:** [planner.service.ts](../src/services/planner.service.ts), [planner-chat.service.ts](../src/services/planner-chat.service.ts), [trip.service.ts](../src/services/trip.service.ts)
- **Trình tự xử lý kỹ thuật:**
  1. Tải song song tối đa 40 `HOTEL`, 40 `RESTAURANT`, 40 `ATTRACTION` thuộc điểm đến từ MySQL (tránh một loại chiếm hết pool), chấm điểm phù hợp theo từ khóa tiếng Việt không dấu (`foldVietnamese`) và ngân sách.
  2. Nếu có `GEMINI_API_KEY`, gửi danh sách ứng viên rút gọn lên `generativelanguage.googleapis.com/v1beta/models/${model}:generateContent` với ép kiểu `responseMimeType: "application/json"`, timeout 12–14s.
  3. **Hậu kiểm chống ảo giác (Anti-Hallucination Validation):** Mọi `placeId` AI trả về đều được lọc chặt qua `placeById.get(pid)` (loại bỏ ID bịa đặt, loại trùng ID toàn chuyến, giới hạn tối đa 5 mục/ngày, kiểm tra Regex giờ `HH:mm` với `endTime > startTime`).
  4. **Fallback thông minh (`TRIPMATE_AI`):** Nếu chưa cấu hình Gemini key hoặc API timeout/lỗi, tự động chạy bộ máy quy tắc nội bộ kết hợp thuật toán **Nearest-Neighbor trên khoảng cách Haversine (`orderStopsByCoordinates`)** để gom điểm gần nhau trong cùng ngày, chèn bữa trưa/tối và nhận phòng ngày đầu.
  5. **Tính chi phí & Lưu nguyên tử (`createPlannedTrip`):** Chi phí chỉ tính từ giá vé `ACTIVE` hoặc chi phí ăn uống/người cấu hình sẵn; lưu toàn bộ `trips`, `trip_members (OWNER)`, `trip_days`, `trip_items` trong 1 transaction. Chống lưu trùng khi double-click/retry bằng dòng biên nhận `[TripMate-request:<uuid>:<sha256>]` đặt ở đầu `trips.description` (và được hàm `preserveReceipt` bảo toàn khi user sửa mô tả).

### Luồng 4: Tính Ngân sách chuyến đi & Trực quan hóa Lộ trình GPS
- **File xử lý chính:** [trip.service.ts](../src/services/trip.service.ts), [trip-route-map.tsx](../src/components/trip-route-map.tsx), [trip-display.ts](../src/lib/trip-display.ts)
- **Trình tự xử lý:** Aggregate tổng `estimated_cost`, `actual_cost` trên bảng `trip_items` bằng MySQL `DECIMAL(14,2)`, tách riêng tổng `bookings` liên kết (loại trừ đơn `CANCELLED`) để không đếm trùng. Phía client chiếu tập tọa độ các `trip_items` có GPS lên hệ trục 2D có hiệu chỉnh $\cos(\text{lat})$, tính từng chặng Haversine × `1.28` và tạo URL Google Maps Directions đa điểm (`waypoints`).

---

## 3.2. Các Lỗi kỹ thuật / Bài toán khó đã gặp và Cách mã nguồn hiện tại giải quyết (Mục 4.3.5)

1. **Bài toán Race Condition, Deadlock & Overbooking khi nhiều người đặt cùng một phòng/vé/bàn:**
   - *Vấn đề:* Nhiều request `POST /api/bookings` đồng thời có thể cùng đọc thấy còn 1 phòng/vé trống rồi cùng ghi đè gây âm tồn kho, hoặc khóa các tài nguyên theo thứ tự khác nhau gây Deadlock MySQL (`P2034`).
   - *Giải pháp trong code:* Trong [booking.service.ts](../src/services/booking.service.ts) và [inventory.service.ts](../src/services/inventory.service.ts), hệ thống sắp xếp các item theo thứ tự khóa tất định (`serviceType:placeId:resourceId`) trước khi dùng khóa bi quan `SELECT ... FOR UPDATE`, kết hợp câu lệnh `UPDATE ... WHERE total - reserved >= quantity` ở tầng MySQL và ràng buộc `CHECK` trong DDL migration. Tầng [transaction.ts](../src/services/transaction.ts) tự động retry tối đa 2 lần nếu gặp mã lỗi xung đột ghi `P2034`.

2. **Bài toán tìm kiếm không phân biệt hoa/thường trên cột MySQL dùng collation `utf8mb4_bin`:**
   - *Vấn đề:* Dữ liệu 14 bảng V1 gốc sử dụng collation nhị phân `utf8mb4_bin`, khiến bộ lọc `contains` mặc định của Prisma phân biệt chữ hoa/thường và không tìm ra kết quả khi người dùng gõ `"pho"` thay vì `"Phở"`/`"Pho"`.
   - *Giải pháp trong code:* Trong [place.service.ts](../src/services/place.service.ts) (`listPlaces`) và [admin.service.ts](../src/services/admin.service.ts) (`listPlacesAdmin`), hệ thống chạy truy vấn SQL tham số hóa `LOCATE(LOWER(${keyword}), LOWER(p.name)) > 0` trong cùng transaction `RepeatableRead` để lấy tập `id` khớp, sau đó vẫn để Prisma thực hiện `skip`/`take`/`count` trực tiếp tại MySQL (không phân trang bằng JavaScript).

3. **Bài toán sai số số thực (Floating-point), đổi giá trong lúc đặt & sai lệch múi giờ Việt Nam (`UTC+07:00`):**
   - *Vấn đề:* Phép toán `Number` của JavaScript gây sai số làm tròn khi tính tiền VND và giảm giá 5%; khách có thể đặt theo giá cũ ngay lúc Admin vừa đổi bảng giá một đêm; so sánh hạn hủy dễ sai lệch nếu server chạy múi giờ UTC trong khi ngày lưu là `MySQL DATE`.
   - *Giải pháp trong code:* Toàn bộ tiền tệ dùng `DECIMAL(14,2)` / `Prisma.Decimal` và trả dạng chuỗi JSON ([response.ts](../src/lib/api/response.ts)); phép giảm giá 5% thành viên trong [member-discount.ts](../src/lib/member-discount.ts) tính bằng số nguyên `BigInt` (`(cents * 95n + 50n) / 100n`) đồng nhất giữa server và client. Chống đổi giá bằng `quoteToken` SHA-256 chụp giá từng đêm (phát hiện cả trường hợp 2 đêm tăng/giảm bù nhau khiến tổng không đổi). Chuyển đổi mốc thời gian Việt Nam chuẩn xác qua `serviceInstant(date, minute)` (`date.getTime() + (minute - 420) * 60000`) trong [booking-policy.ts](../src/lib/booking-policy.ts) và `Intl.DateTimeFormat(..., { timeZone: "Asia/Ho_Chi_Minh" })`.

4. **Bài toán xung đột Unique Key khi dời ngày chuyến đi & xung đột Next.js 16 `cacheComponents`:**
   - *Vấn đề:* (a) Khi đổi `start_date` của chuyến đi, cập nhật lại `day_number` của từng `trip_days` gây lỗi trùng khóa duy nhất `@@unique([trip_id, day_number])` giữa chừng vòng lặp. (b) Khi bật `cacheComponents: true` trong Next.js 16, việc render ngày hiện tại hoặc đọc DB động lúc prerender gây lỗi build/hydration.
   - *Giải pháp trong code:* (a) Trong [trip.service.ts](../src/services/trip.service.ts) (`updateTrip`), trước khi gán lại `day_number` mới, hệ thống dịch tạm toàn bộ `day_number` lên `+100000` (`updateMany`) rồi mới cập nhật giá trị thực. (b) Mọi Route Handler và Server Component động (`AdminGate`) đều gọi `await connection()` từ `next/server` để báo Next.js không prerender tĩnh; `SessionProvider` trì hoãn gọi `/api/auth/me` qua `setTimeout(..., 0)` sau khi Suspense hydrate xong.

5. **Bài toán mất cookie `SameSite=Lax` khi Apple Sign In gửi cross-site `form_post`, và nghẽn kết nối MySQL khi kiểm tra availability hàng loạt:**
   - *Vấn đề:* (a) Apple Sign In trả callback bằng HTTP `POST` cross-site (`response_mode=form_post`), trên `localhost` HTTP trình duyệt chặn cookie `SameSite=Lax` khiến không xác minh được `state`. (b) Trang kết quả tìm kiếm hiển thị nhiều địa điểm cùng lúc, nếu gọi đồng loạt `availability` cho tất cả thẻ sẽ làm cạn `connectionLimit: 5` của pool MariaDB.
   - *Giải pháp trong code:* (a) Trong [oauth.ts](../src/lib/auth/oauth.ts), riêng với Apple, toàn bộ payload `{ state, nonce, mode, returnTo }` được mã hóa trực tiếp bằng `iron-session` vào chính tham số `state` của URL ủy quyền để tự xác minh mật mã khi nhận POST mà không phụ thuộc cookie trên localhost. (b) Hook `useAvailability` ([availability.tsx](../src/components/availability.tsx)) triển khai hàng đợi worker giới hạn tối đa **2 request đồng thời** kèm `AbortController` hủy request thừa khi người dùng đổi bộ lọc.

*(Ngoài ra còn xử lý triệt để vấn đề bảo toàn index FK MySQL trong migration `202611020002_preserve_detail_indexes` vì MySQL có thể tự gỡ index FK khi thêm unique index tương đương cho Prisma, và chuẩn hóa đối tượng `eventSchema.parse` trong `applyPaymentEvent` vì MySQL JSON tự sắp xếp lại thứ tự key khi lưu.)*

---

## 3.3. Biến môi trường & Cấu hình Build / Deploy thực tế (Mục 4.4 Triển khai hệ thống)

### A. Danh sách Biến môi trường cần thiết (đã che toàn bộ giá trị bảo mật)

> **Lưu ý:** Trong mã nguồn hiện tại không có file `.env.example` ở gốc mà có file mẫu riêng [config/payments.env.example](../config/payments.env.example). Tổng hợp dưới đây liệt kê **100% các biến môi trường** được mã nguồn và cấu hình `.env` / `.env.local` thực tế sử dụng (tất cả đều là biến phía server, không dùng `NEXT_PUBLIC_`):

```dotenv
# === 1. Kết nối Cơ sở dữ liệu MySQL (File .env) ===
# Dùng cho Prisma CLI (prisma.config.ts)
DATABASE_URL="mysql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DATABASE_NAME>"
# Dùng cho Runtime (@prisma/adapter-mariadb trong src/lib/prisma.ts)
DATABASE_HOST="127.0.0.1"
DATABASE_PORT="3306"
DATABASE_USER="<DB_USER>"
DATABASE_PASSWORD="<DB_PASSWORD>"
DATABASE_NAME="tripmate"

# === 2. Bảo mật Phiên & Chống CSRF (File .env.local) ===
# Chuỗi bí mật >= 32 ký tự cho iron-session (tạo bằng crypto.randomBytes(48).toString('base64url'))
SESSION_SECRET="<SECRET_MIN_32_CHARS>"
# Origin chính xác của ứng dụng để kiểm tra CSRF & tạo OAuth Callback URL
APP_ORIGIN="http://localhost:3100" # Production: "https://<domain>"

# === 3. Cấu hình Thanh toán (Server-only — theo config/payments.env.example) ===
# disabled | development (PAYMENT_MODE=live hiện bị từ chối với internal adapter)
PAYMENT_MODE="development"
PAYMENT_PROVIDER="internal"
# Bắt buộc = "true" nếu chạy production build (next start) với internal adapter để demo/kiểm thử
ALLOW_INTERNAL_PAYMENT_PROVIDER="true"
# Thời hạn phiên thanh toán tính bằng giây (60..3600, mặc định 900 = 15 phút)
PAYMENT_SESSION_SECONDS="900"
# Secret riêng >= 32 ký tự để ký/xác minh HMAC-SHA256 sự kiện thanh toán
PAYMENT_EVENT_SECRET="<PAYMENT_SECRET_MIN_32_CHARS>"

# === 4. Trợ lý AI Lịch trình (Tùy chọn — nếu bỏ trống sẽ tự fallback sang TripMate AI Engine) ===
GEMINI_API_KEY="<GOOGLE_GEMINI_API_KEY>"
GEMINI_MODEL="gemini-2.5-flash"

# === 5. Đăng nhập OAuth 2.0 (Tùy chọn theo từng nhà cung cấp) ===
GOOGLE_CLIENT_ID="<GOOGLE_OAUTH_CLIENT_ID>"
GOOGLE_CLIENT_SECRET="<GOOGLE_OAUTH_CLIENT_SECRET>"
# GOOGLE_REDIRECT_URI (tùy chọn ghi đè, mặc định: ${APP_ORIGIN}/api/auth/oauth/google/callback)

FACEBOOK_CLIENT_ID="<FACEBOOK_APP_ID>"
FACEBOOK_CLIENT_SECRET="<FACEBOOK_APP_SECRET>"
# FACEBOOK_REDIRECT_URI (tùy chọn ghi đè)

APPLE_CLIENT_ID="<APPLE_SERVICES_ID>"
APPLE_TEAM_ID="<APPLE_TEAM_ID>"
APPLE_KEY_ID="<APPLE_KEY_ID>"
APPLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
APPLE_CLIENT_SECRET="<OPTIONAL_PREGENERATED_JWT>"
# APPLE_REDIRECT_URI (tùy chọn ghi đè)
```

### B. Cấu hình Build, Migration & Quy trình Triển khai thực tế

- **Cấu hình Next.js ([next.config.ts](../next.config.ts)):**
  - Kích hoạt `cacheComponents: true` và `partialPrefetching: true`.
  - Sử dụng **Turbopack** với loader `@tailwindcss/turbopack` cho tệp `*.css`.
- **Cấu hình Prisma 7 ([prisma.config.ts](../prisma.config.ts) & [prisma.ts](../src/lib/prisma.ts)):**
  - Client sinh ra tại `src/generated/prisma` (bắt buộc chạy `npx prisma generate` sau mỗi lần checkout vì thư mục này được gitignore).
  - Runtime dùng singleton `PrismaClient` qua `@prisma/adapter-mariadb` với `connectionLimit: 5`.
- **Chuỗi 4 Migration SQL chính thức trong `prisma/migrations/`:**
  1. `0_v1_baseline`: Lược đồ 14 bảng V1 catalog + ràng buộc `CHECK`/FK gốc.
  2. `202611020001_phase2_business`: Bổ sung các bảng nghiệp vụ (Auth, Inventory, Booking, Payment, Trip Planner) và 3 unique index cho quan hệ Prisma.
  3. `202611020002_preserve_detail_indexes`: Bảo toàn 3 index khóa ngoại trên bảng detail MySQL.
  4. `202611050001_payment_flow`: Bổ sung 5 bảng luồng thanh toán và hoàn tiền bền vững.
- **Quy trình Build & Triển khai chuẩn (Production Server trên Windows/Linux với Node.js 22+ & MySQL 8.4+):**
  ```powershell
  # 1. Cài đặt dependencies chính xác theo lockfile
  npm ci

  # 2. Kiểm tra schema, áp dụng migration và sinh Prisma Client
  npx prisma validate
  npx prisma migrate deploy
  npx prisma generate

  # 3. (Tùy chọn cho môi trường demo đồ án) Seed dữ liệu giá/tồn/bàn/vé minh họa & tạo tài khoản Admin
  npm run db:seed:demo
  npm run admin:create

  # 4. Kiểm tra kiểu tĩnh, lint và build bản production
  npx tsc --noEmit
  npm run lint
  npm run build

  # 5. Khởi chạy Production Server (sau reverse proxy HTTPS như Nginx/Caddy khi deploy thật)
  npm run start -- --port 3100
  ```
- **Lưu ý triển khai Production thực tế:**
  - Khi chạy `NODE_ENV=production`, cookie session tự chuyển sang tiền tố `__Host-tripmate_session` kèm cờ `Secure`, do đó bắt buộc triển khai sau **HTTPS / Reverse Proxy** và đặt `APP_ORIGIN=https://<ten-mien>`.
  - Bộ kiểm thử tự động tích hợp sẵn trong `package.json` chạy trên CSDL MySQL tách biệt (`tripmate_test_<timestamp>` tạo bằng `npm run db:test:prepare`) gồm: `test:api` (112 ca catalog), `test:business` (92 nhóm nghiệp vụ & concurrency), `test:booking`, `test:payment`, `test:homepage`, `test:migrations`, `test:disconnect`.
