# DANH SÁCH TEST CASE KIỂM THỬ TỔNG THỂ TRIPMATE

Tổng số test case: **116** (phân bổ trên 10 nhóm chức năng A–J).

---

## Nhóm A: Tài khoản và xác thực (14 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-A01 | Đăng ký tài khoản bằng email hợp lệ | `POST /api/auth/register` với email mới, password 8–12 ký tự, fullName | Trả 201, tạo user role `USER`, không trả `password_hash`, không tự set session |
| TC-A02 | Kiểm tra email đã tồn tại & chuẩn hóa | Đăng ký trùng email, chữ hoa, khoảng trắng hai đầu | Trả 409 `CONFLICT`, không tạo trùng user |
| TC-A03 | Đăng nhập đúng mật khẩu | `POST /api/auth/login` với email/password đúng | Trả 200, set cookie `HttpOnly`, `SameSite=Lax`, lưu `token_hash` SHA-256 trong `user_sessions` |
| TC-A04 | Đăng nhập sai mật khẩu / email không tồn tại | `POST /api/auth/login` sai password hoặc email lạ | Trả 401 với thông báo lỗi chung giống nhau (tránh user enumeration) |
| TC-A05 | Đăng xuất & hủy session | `POST /api/auth/logout` rồi dùng lại cookie cũ gọi `/api/auth/me` | Trả 200 khi logout, xóa DB session; gọi lại `/api/auth/me` trả 401 |
| TC-A06 | Duy trì session khi tải lại trang | Đăng nhập trên trình duyệt và reload trang `/` | Trạng thái đăng nhập và tên người dùng vẫn hiển thị sau khi reload |
| TC-A07 | Truy cập trang/API yêu cầu đăng nhập khi chưa login | Gọi `/api/auth/me`, `/api/bookings`, `/api/trips`, `/admin` khi ẩn danh | API trả 401; trang `/admin` hiển thị màn hình yêu cầu đăng nhập Admin |
| TC-A08 | Phân quyền User và Admin & chặn truy cập Admin | Dùng session `USER` truy cập `/admin` và `/api/admin/*` | `/admin` hiển thị từ chối quyền; `/api/admin/*` trả 403 |
| TC-A09 | Chỉnh sửa tên và số điện thoại hồ sơ | `PATCH /api/users/me` với `fullName`, `phone` hợp lệ; thử gửi `role: "ADMIN"` | Cập nhật thành công 200; gửi `role` bị từ chối 400 (chống mass assignment) |
| TC-A10 | Đổi mật khẩu | Gọi `POST /api/auth/change-password` và thao tác tại Tài khoản → Cài đặt & Bảo mật (đúng mật khẩu, sai mật khẩu hiện tại, mật khẩu yếu, xác nhận lệch, trùng mật khẩu cũ, chưa login, sửa tài khoản khác, thu hồi session cũ, rate limit, OAuth-only) | Trả 200 khi hợp lệ, hash Argon2id, cập nhật `password_changed_at`, xoay vòng session hiện tại và hủy session cũ, chặn 400/401/403/429 đúng quy tắc, không trả `password_hash` |
| TC-A11 | Quên mật khẩu / Khôi phục mật khẩu | Nhấn "Quên mật khẩu?" → gửi `POST /api/auth/forgot-password` → mở `/reset-password?token=...` → `POST /api/auth/reset-password/verify` → `POST /api/auth/reset-password` (email hợp lệ/không tồn tại, token đúng/sai/hết hạn/đã dùng, race, rate limit, lỗi SMTP, OAuth-only) | Gửi email SMTP thực tế chứa link TripMate, lưu SHA-256 `token_hash` (15–30 phút, 1 lần), thông báo chung chống user enumeration, thu hồi token cũ & session cũ sau reset, hướng dẫn OAuth-only không tạo token |
| TC-A12 | Cấu hình & khởi tạo OAuth Google / Facebook | `GET /api/auth/oauth/providers`, `/api/auth/oauth/google`, `/api/auth/oauth/facebook` | Trả `configured: true` cho Google & Facebook, redirect 302 kèm state cookie; E2E login bên thứ 3 là `BLOCKED` |
| TC-A13 | Xử lý OAuth Apple chưa cấu hình | `GET /api/auth/oauth/apple` khi thiếu env Apple | Trả 503 `OAUTH_NOT_CONFIGURED` với thông báo đang phát triển (`BLOCKED` cấu hình live) |
| TC-A14 | Kiểm tra lỗi OAuth callback & chống XSS/Open Redirect | Callback thiếu/sai `state`, `error=access_denied`, `error_description=<script>...`, `returnTo=//evil.com` | Từ chối `state` sai, escape HTML chống XSS, sanitize `returnTo` về `/` |

---

## Nhóm B: Tìm kiếm và khám phá dịch vụ (14 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-B01 | Tìm kiếm khách sạn | `GET /api/hotels` và UI tab Khách sạn | Trả đúng danh sách `HOTEL`, khớp số lượng DB |
| TC-B02 | Tìm kiếm nhà hàng | `GET /api/restaurants` và UI tab Nhà hàng | Trả đúng danh sách `RESTAURANT`, khớp số lượng DB |
| TC-B03 | Tìm kiếm địa điểm tham quan | `GET /api/attractions` và UI tab Điểm tham quan | Trả đúng danh sách `ATTRACTION`, khớp số lượng DB |
| TC-B04 | Tìm kiếm theo tên và địa điểm (không phân biệt hoa/thường) | `search`, `city`, `region`, `destinationId` | Khớp đúng bản ghi MySQL theo substring không phân biệt hoa/thường |
| TC-B05 | Lọc theo danh mục (`kind`, `categoryId`) | `GET /api/places?kind=...`, `GET /api/attractions?categoryId=...` | Lọc chính xác theo loại dịch vụ và danh mục điểm tham quan |
| TC-B06 | Lọc theo số sao khách sạn | `GET /api/hotels?stars=1..5` và kiểm tra tham số sai (`stars=0,6,abc`) | Trả đúng số lượng khách sạn theo sao; tham số sai trả 400 |
| TC-B07 | Phân trang kết quả | `page=1,2`, `limit=3,4`, vượt trang cuối, tham số phân trang sai | Dữ liệu khớp SQL `ORDER BY id LIMIT/OFFSET`, trang vượt trả `[]`, tham số sai trả 400 |
| TC-B08 | Sắp xếp kết quả tìm kiếm | `GET /api/{places,hotels,restaurants,attractions}?sort=...` và dropdown "Sắp xếp theo" trên UI (`recommended`, `price_asc`, `price_desc`, `rating_desc`, `name_asc`, `newest`) kết hợp keyword, filter, pagination, null price, unrated, sort sai | Backend sắp xếp đúng cho cả 3 loại dịch vụ, hỗ trợ collation tiếng Việt `utf8mb4_vi_0900_ai_ci`, Bayesian damping cho đánh giá, giá null xếp cuối, đổi sort giữ filter & về trang 1, sort sai trả 400 |
| TC-B09 | Dropdown gợi ý tìm kiếm điểm đến | Tương tác ô điểm đến trên thanh tìm kiếm trình duyệt | Hiển thị danh sách tỉnh/thành từ `/api/destinations`, lọc không dấu tiếng Việt |
| TC-B10 | Trang chi tiết dịch vụ (Khách sạn/Nhà hàng/Điểm tham quan) | Mở `/services/hotels/[id]`, `/services/restaurants/[id]`, `/services/attractions/[id]` | Hiển thị đầy đủ gallery ảnh, địa chỉ, mô tả, giá/tiện ích, bản đồ, đánh giá |
| TC-B11 | Trường hợp không có kết quả tìm kiếm | Tìm từ khóa `TRIPMATE_NO_MATCH_9702` trên API & UI | API trả `data: [], total: 0`; UI hiển thị empty-state và nút Xóa bộ lọc |
| TC-B12 | Trường hợp ID/tham số không hợp lệ hoặc không tồn tại | `/api/places/abc`, `/api/places/0`, `/api/places/2147483647`, sai loại dịch vụ | Trả 400 cho ID sai định dạng, 404 cho ID không tồn tại hoặc sai kind |
| TC-B13 | Kiểm tra tọa độ & thông tin địa điểm | Kiểm tra `latitude`, `longitude`, link bản đồ trên API & UI chi tiết | Tọa độ hợp lệ trong phạm vi Việt Nam, hiển thị bản đồ và nút chỉ đường |
| TC-B14 | Kiểm tra chất lượng dữ liệu tổng thể trong DB chính | Audit 250 địa điểm, ảnh, giá, mô tả, giờ mở cửa, bảng `data_quality_issues` | Ghi nhận trung thực tỷ lệ dữ liệu fallback/demo/thiếu star_rating hoặc tồn kho |

---

## Nhóm C: Đặt dịch vụ và quản lý đơn hàng (16 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-C01 | Đặt phòng khách sạn thành công | Chọn phòng, check-in/check-out hợp lệ, số phòng, thông tin liên hệ | Tạo booking `PENDING`, trừ `reserved_rooms`, tạo `booking_status_history` |
| TC-C02 | Đặt bàn nhà hàng thành công | Chọn ngày, khung giờ trong lịch mở cửa, số khách phù hợp bàn | Tạo booking + `restaurant_reservations` ACTIVE, kiểm tra trùng khung giờ |
| TC-C03 | Đặt vé tham quan thành công | Chọn loại vé, ngày tham quan, số lượng trong tồn kho | Tạo booking, tăng `reserved_quantity` trong `ticket_inventory` |
| TC-C04 | Kiểm tra ngày không hợp lệ (quá khứ / checkOut <= checkIn) | Đặt ngày quá khứ hoặc checkOut <= checkIn hoặc giờ kết thúc <= bắt đầu | Từ chối với HTTP 400 và thông báo rõ ràng |
| TC-C05 | Kiểm tra tình trạng còn chỗ theo từng ngày | Kiểm tra `/availability` khi hết phòng/vé hoặc thiếu ngày liên tiếp | Hiển thị hết chỗ/không khả dụng, chặn tạo booking |
| TC-C06 | Kiểm tra sức chứa phòng, bàn, vé | Vượt `max_adults`/`max_children` phòng hoặc vượt `capacity` bàn | Trả 400/409, không cho đặt vượt sức chứa |
| TC-C07 | Tính giá chính xác (bao gồm giá theo đêm & giảm giá thành viên) | Phòng 2 đêm khác giá lẻ thập phân (`.25` + `.75`), vé thập phân | Tổng tiền `Decimal` chính xác tuyệt đối, áp dụng đúng chính sách giảm giá thành viên |
| TC-C08 | Kiểm tra thông tin người đặt (validation liên hệ) | Thiếu tên/email sai định dạng/SĐT sai hoặc gửi trường lạ | Trả 400 `INVALID_INPUT` |
| TC-C09 | Đăng nhập giữa quá trình đặt không mất lựa chọn | Chọn dịch vụ & thông số đặt khi chưa login -> mở modal đăng nhập -> quay lại | Lựa chọn ngày/số lượng/phòng được bảo toàn sau khi đăng nhập (kiểm tra trên browser) |
| TC-C10 | Hiển thị danh sách & chi tiết đơn hàng của người dùng | `GET /api/bookings`, `GET /api/bookings/[id]` và UI mục Đơn đặt | Hiển thị đúng mã đơn, dịch vụ, thời gian, tổng tiền, chính sách hủy |
| TC-C11 | Lịch sử trạng thái đơn hàng | Xem `booking.history` khi tạo mới -> xác nhận/thanh toán -> hủy | Ghi nhận đầy đủ chuỗi chuyển trạng thái và người thực hiện |
| TC-C12 | Hủy đơn theo điều kiện nghiệp vụ | Hủy đơn còn hạn -> thành công và nhả tồn kho; hủy đơn đã quá hạn/đã hủy | Nhả `reserved_rooms`/`reserved_quantity`/`reservation`; từ chối khi không đủ điều kiện hủy |
| TC-C13 | Xác nhận lại khi giá thay đổi | Thay đổi giá phòng giữa lúc xem và lúc bấm đặt (`expectedTotal`) | Server trả 409 kèm giá mới, UI yêu cầu xác nhận lại giá mới trước khi đặt |
| TC-C14 | Chống race condition khi 2 request đồng thời tranh 1 tồn kho | Gửi song song 2 `POST /api/bookings` cho 1 phòng/vé/bàn cuối cùng | Chỉ 1 request thành công (201), request còn lại thất bại (409), tồn kho không âm/vượt mức |
| TC-C15 | Chống tạo đơn trùng với cùng `Idempotency-Key` | Gửi lặp lại cùng `Idempotency-Key` (cùng payload và khác payload) | Cùng payload trả lại booking cũ không tạo trùng; khác payload trả 409 |
| TC-C16 | Transaction & Rollback khi xảy ra lỗi giữa chừng | Booking nhiều item trong đó item sau hết chỗ hoặc lỗi | Toàn bộ transaction rollback, item trước không bị giữ tồn kho ảo |

---

## Nhóm D: Thanh toán (12 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-D01 | Hiển thị thông tin đơn hàng & tổng tiền trước thanh toán | `GET /api/bookings/[id]/checkout` và UI Drawer thanh toán | Hiển thị đúng mã đơn, tên dịch vụ, số tiền cần thanh toán và phương thức |
| TC-D02 | Khởi tạo phiên thanh toán & thanh toán thành công | `POST /api/bookings/[id]/checkout` -> `POST /api/payments/[id]/confirm` | `payment.status = PAID`, `booking.status = CONFIRMED`, ghi `transaction_reference`, `paid_at` |
| TC-D03 | Thanh toán thất bại | Kịch bản `FAILURE` trên `payment_provider_sessions` và reconcile | `attempt.status = FAILED`, `payment.status = FAILED`, booking giữ trạng thái cho phép thử lại |
| TC-D04 | Người dùng hủy thanh toán | `POST /api/payments/[id]/cancel` | `attempt.status = CANCELLED`, trả về kết quả hủy an toàn |
| TC-D05 | Ghi nhận giao dịch & lịch sử sự kiện thanh toán | Kiểm tra `payment_attempts`, `payment_events`, `payment_flow_history`, `payment_status_history` | Đầy đủ bản ghi lịch sử chuyển trạng thái và chữ ký HMAC event hợp lệ |
| TC-D06 | Chống tạo giao dịch trùng khi nhấn thanh toán nhiều lần | Gửi cùng `Idempotency-Key` hoặc gọi đồng thời checkout cho cùng booking | Tái sử dụng hoặc chặn tạo bản ghi trùng lặp, không thu tiền 2 lần |
| TC-D07 | Không cho thanh toán đơn không hợp lệ / đã bị hủy / tổng 0đ | Thanh toán đơn `CANCELLED`, đơn đã `PAID`, hoặc đơn nhà hàng 0đ (`noPrepayment`) | Trả 400/409 từ chối khởi tạo thanh toán |
| TC-D08 | Xử lý phiên thanh toán hết hạn / timeout & reconcile | Phiên hết `expires_at` hoặc cần polling trạng thái (`PROCESSING`) | Reconcile chuyển `EXPIRED` khi quá hạn hoặc cập nhật đúng trạng thái cuối |
| TC-D09 | Xử lý khi tải lại trang trong lúc thanh toán | F5 trình duyệt khi đang có phiên thanh toán chờ xác nhận | Khôi phục trạng thái checkout từ server, không mất giao dịch đang chờ |
| TC-D10 | Hoàn tiền khi hủy đơn đã thanh toán & retry refund | Hủy booking đã `PAID` -> kiểm tra `payment_refunds` -> retry khi thất bại | Tạo bản ghi refund bền vững; khi refund thành công cập nhật `payment.status = REFUNDED` |
| TC-D11 | Kiểm tra tính nhất quán giữa đơn hàng và giao dịch | Đối chiếu `bookings.total_amount`, `payments.amount`, `status` sau mọi kịch bản | Không sai lệch số tiền hoặc trạng thái chéo giữa `bookings` và `payments` |
| TC-D12 | Kiểm tra nhãn giao diện thanh toán không chứa chữ "demo"/"mô phỏng" | Quét mã nguồn & kiểm tra trực quan UI thanh toán trên trình duyệt | Không hiển thị từ "demo", "mô phỏng", "giả lập" trên giao diện thanh toán |

---

## Nhóm E: AI Travel Planner – Gemini (14 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-E01 | Tạo gợi ý lịch trình (`/api/trips/suggestions`) | Nhập điểm đến, số ngày, ngân sách, sở thích hợp lệ | Trả 200 kèm lịch trình từng ngày hợp lệ |
| TC-E02 | Chat với AI đa lượt (`/api/trips/chat`) | Hội thoại nhiều lượt bổ sung điểm đến, số ngày, ngân sách, sở thích | Trả `reply`, `memory`, `itinerary` (khi đủ thông tin) đúng chuẩn |
| TC-E03 | Kiểm tra dữ liệu đầu vào không hợp lệ | Ngày <= 0 / quá dài, ngân sách âm, ký tự quá dài, JSON lỗi | Trả 400 `INVALID_INPUT` |
| TC-E04 | Kiểm tra cấu trúc JSON phản hồi & Schema Validation | Kiểm tra mọi trường response của `suggestions` và `chat` | Đúng schema Zod, không trả HTML hay lỗi thô |
| TC-E05 | Xác thực `placeId` có tồn tại trong DB & đúng điểm đến | Kiểm tra mọi item có `placeId` trả về từ AI/Fallback | 100% `placeId` tồn tại trong bảng `places` |
| TC-E06 | Kiểm tra giá sử dụng từ DB | So sánh `estimatedCostVnd` với `room_types`/`ticket_types`/`restaurant_details` | Giá được chuẩn hóa từ DB thay vì số liệu bịa từ LLM |
| TC-E07 | Kiểm tra lịch trình không bị trùng khung giờ | Kiểm tra `startMinute` / `endMinute` các hoạt động trong cùng 1 ngày | Không có hai hoạt động chồng lấn thời gian trong cùng ngày |
| TC-E08 | Lưu lịch trình AI & đọc lại từ DB | Lưu lịch trình qua `POST /api/trips` và đọc lại `GET /api/trips/[id]` | Dữ liệu ngày, hoạt động, chi phí lưu khớp 100% |
| TC-E09 | Kiểm tra quyền sở hữu lịch trình | User B đọc/sửa/xóa lịch trình của User A | Trả 403/404 |
| TC-E10 | Kiểm tra `requestId` & idempotency khi lưu chuyến đi AI | Gửi trùng `requestId` khi tạo chuyến đi từ gợi ý AI | Không tạo hai chuyến đi trùng lặp |
| TC-E11 | Kiểm thử gọi Gemini API thật | Gọi `/api/trips/suggestions` & `/api/trips/chat` với `GEMINI_API_KEY` thật | Ghi nhận kết quả thực tế (thành công `source: GEMINI` hoặc fallback nếu quota/mạng) |
| TC-E12 | Kiểm thử fallback khi thiếu hoặc sai `GEMINI_API_KEY` | Khởi động server không có key hoặc key sai -> gọi AI | Không crash 500; fallback mượt về `TRIPMATE_AI` kèm thông báo phù hợp |
| TC-E13 | Kiểm thử xử lý lỗi Gemini bằng local protocol mock | Mock server trả timeout, 429 quota, JSON rỗng, JSON sai cú pháp, lỗi 500 | Đều bắt lỗi an toàn, fallback về `TRIPMATE_AI`, không rò rỉ key mock |
| TC-E14 | Kiểm tra giao diện trình duyệt khi AI hoạt động / fallback | Tương tác AI Wizard & AI Chat trên browser, lưu chuyến đi | Hiển thị timeline rõ ràng, trạng thái loading/fallback/lỗi dễ hiểu |

---

## Nhóm F: Lịch trình và quản lý chuyến đi (10 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-F01 | Tạo chuyến đi thủ công | `POST /api/trips` với tiêu đề, điểm đến, `startDate`, `endDate`, ngân sách | Trả 201, tự động sinh đúng số ngày `trip_days` |
| TC-F02 | Chỉnh sửa thông tin chuyến đi | `PATCH /api/trips/[id]` đổi tiêu đề, trạng thái (`PLANNED`), ngân sách | Trả 200, cập nhật đúng DB |
| TC-F03 | Xóa chuyến đi | `DELETE /api/trips/[id]` với tài khoản `OWNER` (và thử bằng `EDITOR` -> từ chối) | `OWNER` xóa thành công 200; `EDITOR` bị từ chối 403 |
| TC-F04 | Thêm và xóa địa điểm trong ngày | `POST /api/trips/[id]/days/[dayId]/items`, `DELETE .../items/[itemId]` | Thêm/xóa item thành công, gắn đúng `place_id` và chi phí |
| TC-F05 | Sắp xếp thứ tự lịch trình | `PATCH /api/trips/[id]/items/reorder` | Thứ tự `sort_order` cập nhật chính xác và giữ nguyên sau reload |
| TC-F06 | Kiểm tra tính tổng chi phí / ngân sách chuyến đi | `GET /api/trips/[id]/budget` với nhiều item + booking liên kết | Tính chính xác tổng chi phí dự kiến, thực tế và chênh lệch ngân sách |
| TC-F07 | Liên kết & hủy liên kết booking vào chuyến đi | `POST/DELETE /api/trips/[id]/bookings` | Liên kết được booking của chủ chuyến đi, từ chối booking người khác |
| TC-F08 | Kiểm tra phân quyền thành viên chuyến đi (`OWNER`/`EDITOR`/`VIEWER`) | Mời thành viên với vai trò khác nhau và kiểm tra quyền sửa/xem/xóa | `VIEWER` chỉ xem, `EDITOR` sửa được lịch trình nhưng không xóa trip, người ngoài 403 |
| TC-F09 | Đồng bộ dữ liệu lịch trình giữa Frontend, API và DB | Thao tác trên UI tài khoản -> tải lại trang -> đối chiếu DB | Dữ liệu UI khớp 100% với API và MySQL |
| TC-F10 | Tích hợp bản đồ tuyến đường (`TripRouteMap`) | Mở chuyến đi có địa điểm gắn tọa độ trên UI | Hiển thị bản đồ SVG tuyến điểm, ước tính khoảng cách/thời gian di chuyển và nút mở Google Maps |

---

## Nhóm G: Trang cá nhân và chức năng người dùng (8 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-G01 | Xem trang hồ sơ cá nhân | Mở drawer/panel Tài khoản khi đã đăng nhập | Hiển thị email, họ tên, SĐT, thông tin hồ sơ |
| TC-G02 | Chỉnh sửa thông tin cá nhân trên UI & lưu | Sửa họ tên, SĐT, ngày sinh/quốc tịch trên UI -> lưu -> reload | Lưu thành công vào DB, giữ nguyên sau reload |
| TC-G03 | Cập nhật ảnh đại diện (`avatarUrl`) | Gửi `avatarUrl` hợp lệ và thử URL không hợp lệ (`javascript:...`) | Lưu URL hợp lệ; chặn scheme nguy hiểm |
| TC-G04 | Xem danh sách đơn hàng cá nhân | Mở tab Đơn đặt của tôi trên UI | Hiển thị đầy đủ đơn đặt, trạng thái đơn và thanh toán |
| TC-G05 | Xem danh sách chuyến đi cá nhân | Mở tab Chuyến đi của tôi trên UI | Hiển thị các chuyến đi đã tạo hoặc lưu từ AI Planner |
| TC-G06 | Danh sách yêu thích (Thêm / Bỏ / Xem) | Bấm Yêu thích trên trang dịch vụ -> kiểm tra tab Yêu thích -> bỏ yêu thích | `POST /api/favorites` toggle chính xác, đồng bộ badge và danh sách |
| TC-G07 | Đánh giá và nhận xét địa điểm | Gửi đánh giá `1..5` sao kèm nội dung trên trang chi tiết dịch vụ | Tạo/cập nhật review trong `place_reviews`, tính lại điểm trung bình |
| TC-G08 | Trạng thái rỗng khi người dùng chưa có dữ liệu | Đăng nhập user mới tinh mở Đơn đặt, Chuyến đi, Yêu thích | Hiển thị empty-state thân thiện, không lỗi JS hay màn hình trắng |

---

## Nhóm H: Quản trị viên – Admin (10 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-H01 | Bảo vệ đăng nhập & phân quyền Admin | Truy cập `/admin` khi chưa login, khi là `USER`, và khi là `ADMIN` | Chỉ `ADMIN` vào được `AdminConsole`; ẩn danh/USER bị chặn |
| TC-H02 | Dashboard & Thống kê Admin | `GET /api/admin/dashboard` và tab Tổng quan trên `/admin` | Hiển thị đúng tổng user, tổng booking, thống kê theo trạng thái và doanh thu |
| TC-H03 | Quản lý người dùng & bật/tắt trạng thái | `GET /api/admin/users`, `PATCH /api/admin/users/[id]` disable user -> user thử login | User bị disable không thể đăng nhập (401); bật lại hoạt động bình thường |
| TC-H04 | Quản lý địa điểm (Khách sạn/Nhà hàng/Tham quan) | `POST/PATCH/DELETE /api/admin/places` + kiểm tra validation | Thêm, sửa, xóa thành công trên DB test; từ chối dữ liệu thiếu/sai |
| TC-H05 | Quản lý loại phòng, giá đêm & tồn phòng khách sạn | `POST/PATCH/DELETE` trên `room-types`, `room-rates`, `room-inventory` | Dữ liệu cập nhật chính xác và phản ánh ngay ra API availability |
| TC-H06 | Quản lý bàn & lịch phục vụ nhà hàng | `POST/PATCH/DELETE` trên `restaurant-tables`, `restaurant-schedules` | Tạo/sửa bàn và lịch theo thứ hợp lệ; chặn giờ đóng <= giờ mở |
| TC-H07 | Quản lý loại vé & tồn vé điểm tham quan | `POST/PATCH/DELETE` trên `ticket-types`, `ticket-inventory` | Tạo/sửa vé và tồn kho hợp lệ; chặn giá/tồn kho âm |
| TC-H08 | Quản lý đơn hàng & thanh toán thủ công | `GET /api/admin/bookings`, cập nhật status đơn & status thanh toán | Chuyển trạng thái hợp lệ, ghi history; chặn chuyển trạng thái sai nghiệp vụ |
| TC-H09 | Kiểm duyệt đánh giá (Ẩn/Hiện review) | `GET /api/admin/reviews`, `PATCH /api/admin/reviews/[id]` đổi `VISIBLE`/`HIDDEN` | Review `HIDDEN` không còn hiển thị với người dùng thường |
| TC-H10 | Chặn User thường gọi trực tiếp toàn bộ API `/api/admin/*` | Dùng cookie `USER` gọi lần lượt tất cả endpoint `/api/admin/*` | 100% endpoint trả HTTP 403 `FORBIDDEN` |

---

## Nhóm I: UI/UX và Responsive (6 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-I01 | Kiểm tra giao diện Desktop (`1440×900`) | Mở Trang chủ, Tìm kiếm, Chi tiết, Booking/Thanh toán, AI Planner, Tài khoản, Admin | Không tràn ngang, layout cân đối, ảnh tải 100%, không lỗi console |
| TC-I02 | Kiểm tra giao diện Tablet (`768×1024`) | Kiểm tra toàn bộ màn hình chính ở viewport `768×1024` | Không tràn ngang, grid/sidebar co giãn hợp lý, nút bấm không bị che |
| TC-I03 | Kiểm tra giao diện Mobile (`390×844`) | Kiểm tra toàn bộ màn hình chính ở viewport `390×844` | Không tràn ngang (`scrollWidth <= innerWidth`), nội dung đầy đủ, đọc rõ |
| TC-I04 | Kiểm tra Header, Navigation, Footer & Modal | Kiểm tra đóng/mở menu tài khoản, modal auth, modal chi tiết/thanh toán, footer links | Đóng/mở được mọi modal, không bị che khuất hoặc kẹt scroll |
| TC-I05 | Kiểm tra hình ảnh, trạng thái Loading, Empty & Error | Kiểm tra `naturalWidth > 0`, skeleton loading kết thúc, thông báo lỗi rõ ràng | Không có ảnh vỡ (`naturalWidth === 0`), không loading treo vô tận |
| TC-I06 | Kiểm tra Admin Console responsive trên Desktop/Tablet/Mobile | Mở `/admin` và chuyển các tab trên 3 viewport | Bảng/form thao tác được, không lỗi console hoặc vỡ khung nghiêm trọng |

---

## Nhóm J: API, Kỹ thuật và Bảo mật (12 test cases)

| ID | Tên Test Case | Điều kiện / Dữ liệu kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| TC-J01 | Kiểm tra TypeScript (`tsc --noEmit`) | Chạy `npx tsc --noEmit` trên `tripmate-web` | Thoát mã 0, không lỗi kiểu dữ liệu |
| TC-J02 | Kiểm tra ESLint (`npm run lint`) | Chạy `npm run lint` | Thoát mã 0, không lỗi lint |
| TC-J03 | Kiểm tra Prisma Schema & Migrations | `npx prisma validate` và `npm run test:migrations` | Schema hợp lệ, migration chạy sạch trên DB mới và giữ toàn vẹn V1 |
| TC-J04 | Kiểm tra Production Build (`next build`) | Chạy `npm run build` | Build thành công hoàn toàn không lỗi |
| TC-J05 | Kiểm tra bảo mật dependency (`npm audit`) | Chạy `npm audit --omit=dev` | Ghi nhận trung thực các lỗ hổng (nếu có) và mức độ ảnh hưởng |
| TC-J06 | Chuẩn HTTP status code, JSON envelope & input validation | Kiểm tra malformed JSON, sai kiểu dữ liệu, strictObject | Luôn trả JSON `{ success, message, error? }`, không trả 500 cho lỗi input |
| TC-J07 | Chống SQL Injection trên tham số tìm kiếm & đăng nhập | Gửi `' OR '1'='1`, `'; DROP TABLE places;--`, UNION payloads | Không gây lỗi SQL 500, không trả dữ liệu trái phép |
| TC-J08 | Chống XSS ở dữ liệu nhập liệu & hiển thị | Gửi `<script>alert(1)</script>`, `<img src=x onerror=...>` vào profile, trip, review, OAuth | Không thực thi script trong trình duyệt (React auto-escape + callback HTML escape) |
| TC-J09 | Chống CSRF trên các API ghi dữ liệu | Gọi `POST/PATCH/DELETE` thiếu `X-TripMate-CSRF` hoặc sai `Origin` | Trả 403 `CSRF_FAILED` |
| TC-J10 | Chống IDOR trên đơn hàng, thanh toán, chuyến đi | User B truy cập/sửa/hủy booking, payment, trip của User A | Trả 403/404, không lộ dữ liệu của User A |
| TC-J11 | Kiểm tra Rate Limiting trên Auth & AI endpoints | Gửi liên tiếp vượt ngưỡng request đăng nhập | Kích hoạt HTTP 429 `RATE_LIMITED` |
| TC-J12 | Chống rò rỉ secret & chống thao túng giá/trạng thái thanh toán | Quét HTML/JS bundle tìm secret; gửi `totalAmount` giả mạo hoặc tự sửa status thanh toán | 0 secret lộ ra client; server tự tính giá DB và từ chối sửa status trái phép |
