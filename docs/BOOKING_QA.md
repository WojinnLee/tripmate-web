# Kiểm tra đặt dịch vụ và quản lý đơn — 05/11/2026

## Phạm vi đã chạy

`scripts/test-booking-flow.mjs` chạy production server riêng trên cổng 3116, dùng database test đã được cấu hình qua `scripts/with-test-db.mjs`. Script kiểm tra `DATABASE()` thực tế, tên `tripmate_test_<timestamp>` và từ chối cổng đang có tiến trình khác trước khi gửi các yêu cầu ghi.

Không chạy `02_booking_demo_optional.sql`, không gọi bulk seed, không tạo database mới, không ghi fixture vào database đang dùng. Fixture chỉ gồm một loại phòng, một bàn/lịch, một loại vé với vài ngày giá/tồn và hai tài khoản trong database test. Các đơn, tài khoản test và tài nguyên mới đã được dọn sau kiểm tra; số dòng/hash của 14 bảng catalog được đối chiếu trước/sau và khớp.

## Kết quả thực tế

Lệnh đã chạy:

```powershell
$env:BOOKING_BROWSER = '1'
node scripts/test-booking-flow.mjs
```

Kết quả lần cuối trên build hoàn thiện: **90 kiểm tra PASS**, `completed: true`, tiến trình thoát 0. Server test đã dừng. Kết quả máy đọc ở `.local/booking-flow-results.json`; 27 ảnh giao diện ở `.local/booking-flow/`; log riêng ở `.local/booking-flow-server.log`.

15 nhóm API tập trung vào:

- Giá nhiều đêm khác nhau dùng Decimal, nhân đúng số phòng, không tính ngày trả phòng.
- Giới hạn người lớn/trẻ em theo từng phòng nhân số phòng; thiếu thông tin sức chứa hoặc vượt giới hạn phải chặn đặt.
- Thiếu giá từng ngày hoặc thiếu tồn phải chặn đặt.
- `expectedTotal` khác tổng server trả `409 PRICE_CHANGED` và rollback đơn/tồn.
- `expectedQuote` phát hiện giá từng đêm thay đổi ngay cả khi tổng kỳ lưu trú không đổi.
- Hai request cùng idempotency key chỉ tạo một đơn và giữ tồn một lần.
- Người khác không thể đọc hoặc hủy đơn; danh sách chỉ trả đơn của chính tài khoản.
- Snapshot giá không đổi khi bảng giá đổi; hủy hai lần chỉ giải phóng một lần.
- Hai người tranh phòng cuối cùng: một request 201, một request 409.
- Nhà hàng kiểm tra sức chứa, giờ hoạt động, thời lượng, lịch bán và khung giờ chồng nhau; đặt một bàn không thu trước tiền ăn.
- Vé yêu cầu loại ACTIVE, tồn theo ngày và số lượng đủ; dùng giá loại vé đã cấu hình.
- Item sau thất bại rollback cả tồn item trước và đơn vừa tạo.
- Client không tự đặt `totalAmount`/`status`; tạo đơn yêu cầu đăng nhập.

75 kiểm tra browser chạy Chrome thực ở **1440×900, 768×1024 và 390×844**, cho cả khách sạn, nhà hàng, vé tham quan:

- Mở chi tiết dịch vụ, kiểm tra còn chỗ, chọn fixture, nhập liên hệ và xác nhận.
- Đăng nhập trong luồng đặt giữ nguyên lựa chọn và thông tin liên hệ.
- Thay giá sau khi đã xem báo giá buộc kiểm tra lại, chọn lại và xác nhận lại.
- Mô phỏng mất response sau khi server đã tạo đơn: retry giữ nguyên body/key, chuyển đến đúng đơn cũ.
- Mô phỏng retry nhận 401 trước khi gửi tới server sau khi response ban đầu bị mất: đăng nhập lại cùng tài khoản và thử lại vẫn giữ nguyên body/key, không tạo đơn mới.
- Chọn một lựa chọn đưa focus vào tóm tắt đặt dịch vụ; trên mobile cuộn tới tóm tắt để người dùng tiếp tục nhập thông tin.
- Chi tiết đơn có thông tin liên hệ, điều kiện/hạn hủy và trạng thái; danh sách có liên kết chi tiết.
- Hộp xác nhận hủy cho phép giữ lại đơn; xác nhận hủy cập nhật chi tiết và ẩn thao tác hủy.
- Sau khi hủy thành công, focus trở về tiêu đề chính của trang thay vì nút đã bị xóa hoặc skip link. Bài kiểm tra này bắt được race giữa đóng dialog và render trạng thái; đã sửa bằng đóng dialog sau render CANCELLED và xác minh lại đủ ba dịch vụ/ba chiều rộng.
- Thiếu tồn theo ngày hiển thị chưa mở bán và không có nút chọn cho tài nguyên đó.
- Không tràn ngang, không có lỗi JavaScript trong các luồng đã chạy.

`node --check scripts/test-booking-flow.mjs` và ESLint riêng file này đã chạy và PASS. Lint, TypeScript và build toàn phần do luồng triển khai chính kiểm tra riêng.

## Giới hạn kiểm tra

Đợt này không chạy lại toàn bộ test hệ thống, không load test nhiều máy, không kiểm thử cổng thanh toán/Admin/bản đồ/AI. Fixture có cấu hình giá/tồn rõ ràng chỉ phục vụ chứng minh luồng trên test database, không chứng minh mọi địa điểm trong database đang dùng đã có thể nhận booking.

Taste inspector đã được luồng triển khai chính chạy với `--app` trên production nhưng probe của skill lỗi `p.children is not iterable`. **Inspector không PASS**; đây là lỗi công cụ kiểm tra, không phải exception của ứng dụng. Browser thực và ảnh ở các chiều rộng được dùng để kiểm tra độc lập bố cục, overflow, focus, thao tác và JavaScript.

Người dùng vẫn có thể thấy “Chưa mở bán” hoặc “Chưa có lịch đặt” trên database đang dùng khi chưa có cấu hình giá/tồn/bàn/lịch. Chức năng xử lý đúng trạng thái thiếu dữ liệu; không tự lấp dữ liệu bằng giá tham khảo hoặc giá 0.

Body/key của yêu cầu chưa xác định kết quả được giữ trong state của trang hiện tại, không lưu vào `sessionStorage`. Retry ngay trên trang đó an toàn với cùng tài khoản, kể cả khi cần đăng nhập lại. Sau khi refresh hoặc rời trang, nên kiểm tra “Đơn của tôi” trước khi bắt đầu yêu cầu đặt mới; bộ kiểm tra không khẳng định khôi phục idempotency key qua refresh.

## Chạy lại

Cần build ứng dụng hiện tại trước và có `.local/test-database.json` hợp lệ cùng quyền truy cập database test:

```powershell
npm run build
$env:BOOKING_BROWSER = '1'
npm run test:booking
```

Để chỉ chạy 15 nhóm API, bỏ biến `BOOKING_BROWSER`. Không chạy nhiều bộ test ghi trên cùng test database đồng thời. Các ảnh và kết quả `.local` được gitignore, không đưa thông tin đăng nhập vào báo cáo.
