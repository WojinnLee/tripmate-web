# Kiểm tra thanh toán TripMate — 05/11/2026

## Kết quả đã chạy

Lệnh kiểm tra trên production build hiện tại:

```powershell
$env:PAYMENT_BROWSER = '1'
npm run test:payment
```

Kết quả: **32 kiểm tra PASS**, gồm **16 nhóm API** và **16 kiểm tra Chrome thực** ở 1440×900, 768×1024 và 390×844. Tiến trình thoát 0; `.local/payment-flow-results.json` có `completed:true`, `failed:0`, database test, migration SHA-256 và thời gian hoàn tất. Không chạy bộ kiểm tra toàn hệ thống trong đợt này. Lượt xác nhận cuối hoàn tất lúc **21:22:06 ngày 05/11/2026 (giờ Việt Nam)**.

Server kiểm tra dùng cổng 3118 và database test đã cấu hình qua `scripts/with-test-db.mjs`; từ chối cổng bị chiếm trước khi gửi yêu cầu ghi. Script đối chiếu `DATABASE()` thực tế với `TEST_DATABASE_NAME`, yêu cầu tên `tripmate_test_<timestamp>` và không ghi vào database đang dùng. Fixture chỉ gồm một loại vé/tồn, một bàn/lịch cùng hai tài khoản test. Sau kiểm tra, các attempt/provider event/refund/payment/booking và fixture được dọn theo đúng ID/tài khoản mới; hash/số dòng 14 bảng catalog khớp trước/sau. Server test đã dừng.

## Nhóm nghiệp vụ API

1. Chặn cấu hình live + provider nội bộ, thiếu secret, kích hoạt ngầm nội bộ trong production và mode tắt.
2. Nhà hàng không yêu cầu trả trước không tạo payment hoặc provider session bằng 0.
3. Sáu request cùng key và sáu request key mới đồng thời đều trả cùng một attempt/provider session; refresh/retry không tạo thêm booking hoặc giữ tồn lần hai. Tái sử dụng session giữ nguyên snapshot và timestamp của phiên, không tạo cùng event ID với payload thay đổi.
4. Thành công lưu một khoản thu/biên nhận, số tiền snapshot chính xác và chuyển booking PENDING sang CONFIRMED; replay POST cùng key sau thành công trả phiên gốc.
5. Người khác không thể đọc checkout/attempt, xác nhận, hủy hoặc tra cứu giao dịch; không session bị từ chối.
6. Sửa URL `success=true/status=paid` hoặc gửi amount/status từ khách không biến đơn thành đã trả.
7. Lần thử thất bại giữ booking còn hiệu lực và cho tạo lần mới.
8. Hủy phiên không hủy booking; lần mới vẫn liên kết cùng booking.
9. Phiên hết hạn không giải phóng tồn booking; có thể tạo phiên mới.
10. Kết quả chậm lưu PROCESSING phía server; tra cứu lại mới hoàn tất, không mở phiên thứ hai khi kết quả còn chưa rõ.
11. Từ chối chữ ký giả, sự kiện ký đúng nhưng sai amount/currency/booking/reference/operation ID.
12. Event lặp dùng payload đã lưu; callback thất bại cũ không hạ khoản đã thành công.
13. Hủy sau khi trả tạo đúng một refund toàn bộ; hủy lặp chỉ giải phóng tồn một lần.
14. Thành công đến muộn sau hủy không phục hồi booking hoặc giữ tồn lại; chuyển sang hoàn tiền.
15. Refund thất bại giữ booking CANCELLED; retry đồng thời giữ cùng yêu cầu gốc và không hoàn vượt tiền đã thu. Khách không thể tự đặt số tiền hoàn hoặc retry đơn khác.
16. Cạnh tranh giữa xác nhận thanh toán và hủy booking: booking cuối cùng vẫn CANCELLED, tồn giải phóng một lần; nếu đã thu thì hoàn theo quy trình riêng, không khôi phục dịch vụ.

Kiểm tra sự kiện gọi core phía server qua subprocess TypeScript với cùng cấu hình database test và secret riêng. Không tạo endpoint công khai để đánh dấu PAID và không bỏ qua đường xác minh chữ ký. Các kịch bản failure/delay/refund failure chỉ được điều khiển bằng environment test hợp lệ hoặc trạng thái provider trong test DB. Kiểm tra cạnh tranh đã bắt được race lúc tạo session; bản cuối khóa payment tổng trước khi kiểm tra/tạo phiên, giữ dữ liệu phiên bất biến khi dùng lại và đã qua trường hợp 12 request trên cùng khoản phải thu.

## Giao diện đã kiểm tra

- Checkout yêu cầu đăng nhập hoặc tiếp tục session hiện có, giữ đúng booking; nội dung thanh toán dùng nhãn nghiệp vụ, không có chữ demo/mô phỏng/đồ án hoặc bộ chọn kịch bản.
- Chọn trực tuyến → xác nhận TripMate → kết quả server → biên nhận có đúng số tiền, tiền tệ, mã giao dịch; không có trường thẻ/CVV/OTP.
- Refresh/mở URL đã sửa status giữ nguyên khoản đã thu và số attempt; không xuất hiện nút thu lần nữa trên kết quả thành công.
- Hủy booking hiển thị khoản dự kiến hoàn trước xác nhận; refund lỗi có thể thử lại, booking vẫn đã hủy và kết quả cuối là REFUNDED.
- Hủy riêng giao dịch tại desktop không hủy booking.
- Không tràn ngang và không có JavaScript exception trong những luồng đã chạy ở ba kích thước.

Ảnh checkout, xác nhận, biên nhận và hoàn tiền ở `.local/payment-flow/`; kết quả/log ở `.local/payment-flow-results.json` và `.local/payment-flow-server.log`, đều gitignore. UI thất bại/hết hạn/chậm được bao phủ về trạng thái API; chưa có kiểm tra browser riêng cho mọi trạng thái terminal này. Người dùng có thể dùng CLI/test riêng để rà thủ công sau.

## Migration, cú pháp và giới hạn

`node --check` và ESLint cho migration runner, developer CLI và test API đã chạy PASS. Production build/TypeScript và lint ứng dụng được luồng triển khai chính kiểm tra; không suy luận rằng chỉ test API đã chứng minh build qua.

`migrate-payments.mjs --plan` đã xác minh SQL/diff chỉ thêm năm bảng, ba migration trước giữ đúng checksum và 34 bảng ứng dụng đang có không bị sửa. `--test-apply` đã được luồng triển khai chính áp dụng/đối chiếu trên database test trước bộ kiểm tra này. Bằng chứng ở `.local/payment-test-migration.json`. Việc áp dụng database ứng dụng phải theo runner sau backup mới và kết quả này; không chạy `02_booking_demo_optional.sql`, bulk seed, reset hoặc sửa migration cũ.

Chưa kiểm thử hoặc tích hợp cổng nhận tiền thật, chuyển/hoàn tiền ngân hàng, đối soát nền không phụ thuộc khách mở trang, load test nhiều máy và toàn bộ tổ hợp dữ liệu dịch vụ. Provider nội bộ **không tạo giao dịch tiền thật**. Bản build production với mode development chỉ là kiểm tra cấu hình/ứng dụng, không xác nhận đủ điều kiện vận hành tiền thật.

Giá/tồn còn thiếu trong database đang dùng vẫn có thể chặn tạo booking trước bước thanh toán; bộ test dùng fixture tối thiểu có đủ cấu hình trên test DB, không tự mở bán các địa điểm chưa sẵn sàng.

## Chạy lại

```powershell
node scripts/migrate-payments.mjs --test-apply
npx prisma generate
npm run build
$env:PAYMENT_BROWSER = '1'
npm run test:payment
```

Bỏ `PAYMENT_BROWSER` để chỉ chạy 16 nhóm API. Không chạy đồng thời nhiều test ghi trên cùng database/cổng. Xem [PAYMENTS.md](PAYMENTS.md) cho cấu hình, developer scenario CLI, bảng trạng thái và các yêu cầu còn thiếu trước khi nhận tiền thật.
