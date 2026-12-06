# Hệ thống Thiết kế Giao diện (Design System) — TripMate

Tài liệu quy định bảng màu, kiểu chữ, lưới bố cục, quy ước biểu tượng và tiêu chuẩn trợ năng áp dụng thống nhất trên toàn bộ giao diện TripMate (`src/app/globals.css` và `src/components/ui/icon.tsx`).

## 1. Định hướng thiết kế

- **Ngôn ngữ & Tiền tệ:** Tiếng Việt, đơn vị tiền tệ mặc định là `VND` (không suy diễn giá 0 đồng cho dữ liệu thiếu cấu hình giá).
- **Trải nghiệm lấy tìm kiếm làm trung tâm:** Tách bạch giữa tra cứu danh mục (Catalog) và kiểm tra tồn kho theo ngày/số lượng thực tế (Availability) trước khi đặt chỗ.
- **Tối giản chuyển động trang trí:** Chỉ phản hồi màu sắc khi hover/focus, tôn trọng thiết lập `prefers-reduced-motion` của hệ điều hành.

## 2. Design Tokens cố định

Nguồn chân lý CSS: `src/app/globals.css`.

| Vai trò | Giá trị |
|---|---|
| Màu chủ đạo (`Primary`) | `#3264FF` |
| Màu nhấn khi hover / liên kết nhỏ | `#244ED6` |
| Nền trang (`Background`) | `#F5F7FA` |
| Bề mặt thẻ / hộp thoại (`Surface`) | `#FFFFFF` |
| Nền xanh nhạt (`Soft Blue`) | `#EDF2FF` |
| Chữ chính (`Text`) | `#172B4D` |
| Chữ phụ (`Secondary Text`) | `#52627A` |
| Viền mảnh (`Border`) | `#DEE5EF` |
| Viền ô nhập liệu (`Control Border`) | `#8795AA` |
| Cảnh báo lỗi (`Error`) | `#B42318` |
| Lớp phủ ảnh (`Photo Scrim`) | `rgba(9, 25, 47, 0.34)` / `rgba(9, 25, 47, 0.8)` |
| Phông chữ | `Inter` (hỗ trợ tiếng Việt, tự host qua `next/font`) |
| Độ đậm chữ | `400` nội dung; `500` nút/input; `600` nhãn; `700` tiêu đề; `800` thương hiệu |
| Cỡ chữ tiêu chuẩn | `12`, `14`, `16`, `18`, `24`, `32`, `44px` |
| Khoảng cách (`Spacing`) | `4`, `8`, `12`, `16`, `24`, `32`, `48`, `64px` |
| Bo góc (`Radius`) | `6px` ô điều khiển; `12px` bề mặt thẻ/modal; `999px` nhãn lọc (pill) |
| Chiều rộng nội dung tối đa | `1200px` (lề ngang `32px` trên desktop/tablet, `20px` trên mobile) |
| Điểm gãy bố cục (`Breakpoints`) | `1100px` (tablet); `640px` (mobile) |

## 3. Quy chuẩn Biểu tượng (Icon System)

Component dùng chung: `src/components/ui/icon.tsx` (dựa trên `lucide-react`, `strokeWidth=2`, màu `currentColor`).

- **Ánh xạ theo chức năng nghiệp vụ:**
  - Khách sạn / Lưu trú: `BedDouble`
  - Nhà hàng / Ẩm thực: `Utensils`
  - Điểm tham quan / Địa chỉ: `MapPin`
  - Khám phá: `Compass`
  - Lịch trình di chuyển: `Route`
  - Ngày đi / Lịch đặt: `CalendarDays`
  - Ngân sách: `Wallet`
  - Đặt chỗ / Vé: `Ticket`
  - Yêu thích: `Heart`
  - Thành viên chuyến đi: `Users`
  - Trò chuyện lập kế hoạch: `MessageCircle`
- **Kích thước:** `18px` cho nút bấm và điều khiển nội dòng; `22px` cho thanh điều hướng và menu tài khoản; `16px` cho dấu điều hướng phụ.
- Không dùng emoji thay cho icon chức năng; giữ nguyên màu gốc đối với logo thương hiệu và biểu tượng đăng nhập mạng xã hội (Google, Facebook, Apple).

## 4. Thành phần giao diện & Trợ năng (Accessibility)

- **Vùng chạm tối thiểu:** Mọi nút điều khiển và phần tử chỉ có icon đảm bảo kích thước tối thiểu `44×44px`.
- **Nhãn & Trạng thái:** Ô nhập liệu luôn có nhãn hiển thị rõ ràng (`<label>`); nút chỉ chứa icon bắt buộc có `aria-label` mô tả hành động; các icon trang trí đặt `aria-hidden="true"`.
- **Điều hướng bàn phím:** Viền focus rõ nét (`3px` màu chủ đạo, `offset 3px`), sử dụng thẻ ngữ nghĩa (`<main>`, `<header>`, `<nav>`, `<dialog>`).
- **Xử lý trạng thái bất đồng bộ:** Mọi danh sách và biểu mẫu đều thể hiện rõ 4 trạng thái: Đang tải (`Loading`), Trống (`Empty`), Lỗi kèm nút thử lại (`Error/Retry`), và Thành công; hủy request cũ (`AbortController`) khi người dùng đổi bộ lọc liên tiếp.
