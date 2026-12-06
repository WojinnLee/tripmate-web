# BÁO CÁO KIỂM THỬ GIAO DIỆN & RESPONSIVE (UI & RESPONSIVE REPORT)

**Công cụ kiểm tra:** Trình duyệt Google Chrome (headless) điều khiển trực tiếp qua Chrome DevTools Protocol (`cdp.mjs`) trên production build `next start`  
**Kích thước viewport kiểm thử (giả lập):**
- **Desktop:** `1440 × 900`
- **Tablet:** `768 × 1024`
- **Mobile:** `390 × 844`

> **Lưu ý trung thực:** Tất cả bài kiểm thử responsive được thực hiện trên viewport giả lập của trình duyệt Chromium/Chrome trên Windows, không kiểm thử trên thiết bị phần cứng điện thoại/máy tính bảng vật lý.

---

## 1. Bảng đo đạc kỹ thuật theo từng màn hình & viewport

| Màn hình | Viewport | `scrollWidth` / `innerWidth` | Tràn ngang (`overflow`) | Tổng ảnh / Ảnh vỡ | Header & Footer | Lỗi Console | Kết quả |
|---|---|---:|---:|---:|---|---|---|
| Trang chủ (`/`) | `1440×900` | 1440 / 1440 | **0 px** | 42 / **0** | Đầy đủ | **0** | **PASS** |
| Trang chủ (`/`) | `768×1024` | 768 / 768 | **0 px** | 42 / **0** | Đầy đủ | **0** | **PASS** |
| Trang chủ (`/`) | `390×844` | 390 / 390 | **0 px** | 42 / **0** | Đầy đủ | **0** | **PASS** |
| Kết quả tìm kiếm (`#catalog`) | `1440×900` | 1440 / 1440 | **0 px** | 43 / **0** | Đầy đủ | **0** | **PASS** |
| Kết quả tìm kiếm (`#catalog`) | `768×1024` | 768 / 768 | **0 px** | 43 / **0** | Đầy đủ | **0** | **PASS** |
| Kết quả tìm kiếm (`#catalog`) | `390×844` | 390 / 390 | **0 px** | 43 / **0** | Đầy đủ | **0** | **PASS** |
| Chi tiết Khách sạn (`/services/hotels/1`) | `1440×900` | 1440 / 1440 | **0 px** | 15 / **0** | Đầy đủ | **0** | **PASS** |
| Chi tiết Khách sạn (`/services/hotels/1`) | `768×1024` | 768 / 768 | **0 px** | 15 / **0** | Đầy đủ | **0** | **PASS** |
| Chi tiết Khách sạn (`/services/hotels/1`) | `390×844` | 390 / 390 | **0 px** | 15 / **0** | Đầy đủ | **0** | **PASS** |
| Chi tiết Nhà hàng (`/services/restaurants/51`) | `1440×900` | 1440 / 1440 | **0 px** | 11 / **0** | Đầy đủ | **0** | **PASS** |
| Chi tiết Điểm tham quan (`/services/attractions/151`) | `1440×900` | 1440 / 1440 | **0 px** | 7 / **0** | Đầy đủ | **0** | **PASS** |
| Admin Console (`/admin`) | `1440×900` | 1440 / 1440 | **0 px** | 2 / **0** | Đầy đủ | **0** | **PASS** |
| Admin Console (`/admin`) | `768×1024` | 768 / 768 | **0 px** | 2 / **0** | Đầy đủ | **0** | **PASS** |
| Admin Console (`/admin`) | `390×844` | 390 / 390 | **0 px** | 2 / **0** | Đầy đủ | **0** | **PASS** |

---

## 2. Kiểm thử tương tác E2E trên trình duyệt

1. **Tìm kiếm & Trạng thái rỗng (`[UI-SEARCH-EMPTY]`):** Hiển thị đầy đủ thông báo *"Chưa tìm thấy địa điểm"* và nút *"Xóa bộ lọc"*.
2. **Đăng nhập giữa quá trình đặt dịch vụ (`[UI-BOOKING-LOGIN-PRESERVE]`):** Khi người dùng đang chọn ngày `checkIn`/`checkOut` trên trang chi tiết khách sạn và bấm đăng nhập qua modal, sau khi đăng nhập thành công toàn bộ query ngày/số phòng vẫn được bảo toàn.
3. **Luồng thanh toán trên giao diện (`[UI-PAYMENT-FLOW]`):**
   - Kiểm tra câu chữ trong `.pop-payment-card`: **Không xuất hiện** bất kỳ nhãn `"demo"`, `"mô phỏng"`, `"giả lập"` nào.
   - Bấm *"Thanh toán trực tuyến ngay"* -> tạo phiên chờ xác nhận -> tải lại trang (`goto`) và mở lại đơn -> phiên thanh toán đang chờ vẫn được giữ nguyên -> bấm *"Xác nhận thanh toán"* -> hiển thị hộp biên nhận `.pop-receipt-box` với mã giao dịch `TP-...`.
4. **AI Travel Planner (`test:ai` `[AI-UI-GEMINI-1440]`, `[AI-UI-1440/768/390]` & `test:homepage`):**
   - Cả 2 chế độ Chat AI và Wizard 4 bước đều hoạt động tốt trên Desktop (`1440×900`), Tablet (`768×1024`) và Mobile (`390×844`); lưu lịch trình và đọc lại từ tài khoản thành công.
5. **Tài khoản, Trạng thái rỗng & Chuyến đi (`[UI-EMPTY-STATE]`, `[UI-TRIP-MAP]`):**
   - Tài khoản mới chưa có đơn hàng hiển thị empty state rõ ràng (*"Bạn chưa có đơn đặt dịch vụ nào"*).
   - Chi tiết chuyến đi hiển thị dải KPI ngân sách, lịch trình từng ngày, và liên kết mở bản đồ Google Maps (`google.com/maps`). *(Ghi nhận `BUG-003` mức LOW: component `TripRouteMap` đã viết nhưng chưa được gắn vào modal chi tiết chuyến đi).*
6. **Admin Console (`/admin`):**
   - Người dùng `USER` truy cập `/admin` bị chặn bởi `AdminGate` với màn hình *"Không có quyền truy cập"*.
   - Tài khoản `ADMIN` truy cập đầy đủ các tab Tổng quan, Booking & Thanh toán, Địa điểm, Tài khoản trên cả 3 kích thước màn hình.

---

## 3. Danh sách ảnh chụp màn hình minh chứng (27 PNG files)

Thư mục lưu trữ: [docs/testing/screenshots/](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/)

### Trang chủ, Tìm kiếm & AI Planner
- [homepage-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/homepage-1440x900.png)
- [homepage-768x1024.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/homepage-768x1024.png)
- [homepage-390x844.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/homepage-390x844.png)
- [search-hotels-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/search-hotels-1440x900.png)
- [search-hotels-768x1024.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/search-hotels-768x1024.png)
- [search-hotels-390x844.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/search-hotels-390x844.png)
- [search-empty-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/search-empty-1440x900.png)
- [ai-planner-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/ai-planner-1440x900.png)
- [ai-planner-390x844.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/ai-planner-390x844.png)

### Chi tiết dịch vụ
- [service-hotel-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/service-hotel-1440x900.png)
- [service-hotel-768x1024.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/service-hotel-768x1024.png)
- [service-hotel-390x844.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/service-hotel-390x844.png)
- [service-restaurant-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/service-restaurant-1440x900.png)
- [service-attraction-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/service-attraction-1440x900.png)

### Đặt dịch vụ, Thanh toán, Chuyến đi & Hồ sơ
- [account-bookings-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/account-bookings-1440x900.png)
- [payment-checkout-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/payment-checkout-1440x900.png)
- [payment-receipt-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/payment-receipt-1440x900.png)
- [trip-detail-map-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/trip-detail-map-1440x900.png)
- [account-profile-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/account-profile-1440x900.png)
- [account-empty-bookings-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/account-empty-bookings-1440x900.png)

### Admin Console
- [admin-denied-user-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/admin-denied-user-1440x900.png)
- [admin-dashboard-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/admin-dashboard-1440x900.png)
- [admin-dashboard-768x1024.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/admin-dashboard-768x1024.png)
- [admin-dashboard-390x844.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/admin-dashboard-390x844.png)
- [admin-bookings-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/admin-bookings-1440x900.png)
- [admin-places-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/admin-places-1440x900.png)
- [admin-users-1440x900.png](file:///d:/Projects/TripMate/tripmate-web/docs/testing/screenshots/admin-users-1440x900.png)
