# Thanh toán TripMate

## Phạm vi và môi trường

Triển khai này cung cấp quy trình thanh toán/biên nhận/hoàn tiền bằng provider nội bộ có dữ liệu bền vững trong MySQL. **Chưa kết nối mạng thanh toán thật, chưa thu hoặc chuyển tiền thật.** Nội dung này thuộc tài liệu kỹ thuật và cấu hình; giao diện khách hàng dùng nhãn nghiệp vụ thông thường, không có bộ chọn kịch bản kiểm thử, không giả thương hiệu ngân hàng và không nhận số thẻ, CVV, mật khẩu ngân hàng hoặc OTP.

Ứng dụng tiếp tục dùng Next.js App Router 16.4.4, React 19.3, Prisma 7.10.1, MySQL và các bảng `bookings`, `payments`, `payment_status_history` hiện có. Một payment là khoản phải thu tổng của booking; những lần thử và hoàn tiền được quản lý riêng, không tạo booking mới hoặc giữ tồn lần thứ hai.

## Cấu hình server

Xem mẫu an toàn [payments.env.example](../config/payments.env.example). Những biến này không được có tiền tố `NEXT_PUBLIC_`:

| Biến | Ý nghĩa |
| --- | --- |
| `PAYMENT_MODE` | Mặc định tắt; `development` bật provider nội bộ; `live` yêu cầu provider nhận tiền thật được triển khai |
| `PAYMENT_PROVIDER` | `internal` cho adapter nội bộ hiện tại |
| `ALLOW_INTERNAL_PAYMENT_PROVIDER` | Phải bằng `true` để cho phép adapter nội bộ khi chạy build `NODE_ENV=production` trong môi trường phát triển |
| `PAYMENT_EVENT_SECRET` | Secret server riêng, ít nhất 32 ký tự, dùng ký/xác minh thông báo; không in ra log hoặc đưa vào Git |
| `PAYMENT_SESSION_SECONDS` | Thời hạn phiên thanh toán, mặc định 900 giây (15 phút); nhận số nguyên 60–3600 giây |

`PAYMENT_MODE=live` cùng provider nội bộ phải bị từ chối. Chạy `next start` để kiểm tra bản production với `PAYMENT_MODE=development` và cờ cho phép rõ ràng **không biến hệ thống thành cổng thu tiền thật**. Không dùng chung signing secret giữa môi trường.

Ví dụ tạo biến local một lần mà không in secret, chỉ bổ sung những biến payment còn thiếu trong `.env.local`:

```powershell
node --input-type=module -e "import {randomBytes} from 'node:crypto'; import {readFileSync,appendFileSync} from 'node:fs'; const p='.env.local'; let s=''; try{s=readFileSync(p,'utf8')}catch{}; const v={PAYMENT_MODE:'development',PAYMENT_PROVIDER:'internal',ALLOW_INTERNAL_PAYMENT_PROVIDER:'true',PAYMENT_EVENT_SECRET:randomBytes(48).toString('base64url'),PAYMENT_SESSION_SECONDS:'900'}; const added=Object.entries(v).filter(([k])=>!new RegExp('^'+k+'=', 'm').test(s)).map(([k,x])=>k+'='+x); if(added.length)appendFileSync(p,'\n'+added.join('\n')+'\n');"
```

Lệnh giữ nguyên những biến đã có. Rà soát giá trị cấu hình riêng nếu một biến hiện đã tắt; không đưa `.env.local` lên Git. Khi tắt provider hoặc cấu hình sai, server trả trạng thái không khả dụng thay vì ghi nhận giao dịch thành công.

## Dữ liệu bền vững và migration

Migration bổ sung `202611050001_payment_flow` tạo năm bảng, không sửa dữ liệu catalog/booking/payment cũ:

| Bảng | Trách nhiệm |
| --- | --- |
| `payment_attempts` | Mỗi lần thử, snapshot khoản phải thu, trạng thái và liên kết phiên |
| `payment_provider_sessions` | Trạng thái xử lý bền vững của adapter nội bộ, gồm thu tiền và hoàn tiền |
| `payment_events` | Sự kiện đã xác minh, mã sự kiện duy nhất và bằng chứng đối chiếu |
| `payment_refunds` | Yêu cầu hoàn tiền liên kết giao dịch gốc, số tiền server xác định và kết quả |
| `payment_flow_history` | Lịch sử trạng thái, nguồn thay đổi và thông tin truy vết |

Schema bổ sung quan hệ Prisma vào payment hiện có. Không sửa migration đã áp dụng, không dùng reset/db push, không gọi seed và không chạy `02_booking_demo_optional.sql`.

Các lệnh an toàn từ thư mục dự án:

```powershell
node scripts/migrate-payments.mjs --plan
node scripts/migrate-payments.mjs --test-apply
npx prisma generate
npm run build
npm run test:payment
npm run db:backup
node scripts/migrate-payments.mjs --apply
```

`--plan` chỉ đọc schema/dữ liệu và ghi báo cáo local. `--test-apply` chỉ dùng database test đã cấu hình trong `.local/test-database.json`, kiểm tra tên và `DATABASE()` thực tế; không tạo database hoặc fixture. `--apply` trên database ứng dụng chỉ chạy sau khi có backup mới khớp toàn bộ hash dữ liệu hiện tại, bằng chứng áp dụng migration test không drift và bộ kiểm tra payment đã qua trên cùng database test/migration hash. Mỗi mode kiểm tra CLI/runtime cùng server, checksum ba migration đã áp dụng và SQL chỉ thêm năm bảng đã rà soát. Mọi bảng ứng dụng đã tồn tại được đối chiếu số dòng/SHA-256 trước/sau.

Backup cũ trước `01_fill_demo.sql` không còn khớp dữ liệu hiện tại: tạo backup mới, không đổi dữ liệu để ép khớp. Các backup, bằng chứng và snapshot ở `backups/` và `.local/` được gitignore. Nếu migration đã áp dụng một phần hoặc có drift, runner dừng để kiểm tra; không tự rewrite lịch sử hoặc đánh dấu thành công giả.

## Ranh giới provider

Provider adapter có hợp đồng tạo phiên, xác nhận/tra cứu kết quả, hủy phiên, tạo/tra cứu hoàn tiền, ký và xác minh thông báo. Giao diện chỉ gửi ý định thao tác và đọc kết quả server; không gửi trạng thái `PAID`, số tiền hoặc kịch bản thành công. Provider có thể trả URL chuyển hướng để thay adapter thật sau này mà không đổi booking và màn hình kết quả.

Điểm chọn adapter là `src/lib/payments/provider.ts`; orchestration trong `src/services/payment-flow.service.ts` phụ thuộc facade này và gọi `PaymentProvider.verifyNotification` của adapter đã chọn. Cài đặt lưu trạng thái/HMAC hiện tại ở `src/lib/payments/internal-provider.ts`. Thêm cổng thật bằng cách triển khai cùng interface, đăng ký tại facade và bổ sung cấu hình/xác minh chính thức; không gắn callback của cổng vào component khách hàng hoặc đổi snapshot booking.

Thông báo chứa event ID, provider/session reference, payment/booking reference, mã giao dịch, số tiền, tiền tệ, trạng thái và thời điểm. Server kiểm tra HMAC bằng secret riêng, liên kết tới phiên đã lưu và số tiền/currency snapshot, sau đó xử lý sự kiện trong transaction dưới khóa booking. Event ID được xử lý một lần; kết quả cũ không hạ trạng thái đã thành công. Tra cứu provider đi qua cùng đường xác minh/áp dụng sự kiện để khôi phục khi thông báo bị mất.

Không giữ transaction MySQL trong khi chờ người dùng hoặc chờ provider. Các bước tạo thao tác, gọi provider và đối chiếu được tách; reference/idempotency bền vững cho phép tiếp tục khi mất response. Không cần Redis/queue/HTTP gọi vòng lại ứng dụng cho provider nội bộ. Tra cứu định kỳ trên giao diện có giới hạn, được dọn khi rời trang; hết lượt tự tra cứu vẫn có nút tra cứu lại.

## Trạng thái và các chính sách

Booking, khoản phải thu tổng, từng lần thử và refund là những trạng thái khác nhau. Chi tiết transition và endpoint được cập nhật theo hợp đồng triển khai trong [API.md](API.md). Một booking không được ghi nhận thành công hai lần cho cùng khoản phải thu; nhiều lần thất bại vẫn chỉ liên kết booking gốc.

Thời hạn payment session mặc định 15 phút khác thời hạn giữ booking. Chính sách booking hiện có tiếp tục áp dụng: PENDING đã giữ tồn và chưa tự hết hạn. Payment hết hạn/thất bại/hủy không tự hủy booking hoặc giải phóng tồn. Thành công chỉ xác nhận booking còn hợp lệ; không tăng reserved lần nữa.

Hủy booking vẫn áp dụng hạn cũ theo giờ Việt Nam: trước 00:00 ngày nhận phòng/ngày dùng vé hoặc trước giờ bàn; đơn nhiều dịch vụ dùng mốc sớm nhất. Nếu đã thanh toán online và còn điều kiện hủy, server hủy đơn và hoàn tồn một lần, đồng thời lưu yêu cầu hoàn 100% khoản đã thu; provider xử lý sau transaction. Hủy đơn không đồng nghĩa đã hoàn tiền. Hoàn thất bại không khôi phục booking/tồn; lần thử lại dùng yêu cầu gốc và không hoàn quá khoản đã thu.

Kết quả thành công đến sau hủy không khôi phục đơn hoặc giữ lại tồn. Server ghi nhận giao dịch gốc và chuyển qua hoàn tiền/đối chiếu. Đơn 0 đồng/nhà hàng không yêu cầu trả trước không tạo phiên thu tiền và không ghi nhận đã trả tiền ăn. Không tự thêm thuế, phí, tiền cọc, giảm giá, trả góp hoặc thu/hoàn từng phần.

## Công cụ phát triển và điều khiển kịch bản

`payment-scenario.mjs` chỉ được chạy từ CLI phát triển, từ chối NODE_ENV=production và chỉ kết nối database `tripmate_test_<timestamp>` đã cấu hình. Nó xác minh `DATABASE()` thực tế khác database ứng dụng; không có API HTTP tương ứng, không đọc outcome từ query khách hàng và không sửa payment tổng thành PAID/REFUNDED.

Lấy UUID attempt/refund từ API của server đang chạy trên database test, rồi thay `<UUID>` trong các lệnh sau:

```powershell
node scripts/payment-scenario.mjs <UUID> FAILURE
node scripts/payment-scenario.mjs <UUID> DELAY --polls=100
node scripts/payment-scenario.mjs <UUID> SUCCESS --polls=0
node scripts/payment-scenario.mjs <UUID> SUCCESS --expire
node scripts/payment-scenario.mjs <UUID> SUCCESS --late-success
```

- FAILURE trước khi xác nhận tạo kết quả không thành công. Với refund FAILED, đổi scenario sang SUCCESS rồi dùng API retry bình thường.
- DELAY lưu trạng thái PROCESSING và số lượt tra cứu còn lại; đặt số lớn để kiểm tra trạng thái chưa rõ. SUCCESS với polls=0 cho phép lượt đối chiếu tiếp theo hoàn tất.
- `--expire` đặt hạn phiên/attempt trong quá khứ trên test DB; tra cứu lại qua API để áp dụng quy tắc EXPIRED. Không thay thời hạn giữ booking.
- `--late-success` chỉ dành operation PAYMENT trong test DB: tạo kết quả provider thành công muộn và tăng version, rồi gọi reconcile qua API thường để kiểm tra không khôi phục booking đã hủy và tạo refund.

Các flag chỉ sửa trạng thái provider bền vững trong test DB. Mọi ghi nhận thu/hoàn trong ứng dụng vẫn đi qua ký/xác minh event và transaction nghiệp vụ. Không dùng công cụ này cho dữ liệu đang dùng. Hai biến `INTERNAL_PAYMENT_SCENARIO` và `INTERNAL_REFUND_SCENARIO` hỗ trợ SUCCESS/FAILURE/DELAY khi khởi động server test, chỉ có hiệu lực nếu TEST_DATABASE_NAME trùng DATABASE_NAME và tên database có dạng test được chấp nhận. Môi trường ứng dụng không nhận các cấu hình kịch bản này.

## Thay provider trước khi nhận tiền thật

Chưa đủ điều kiện vận hành tiền thật. Trước khi triển khai adapter thật cần hợp đồng/cấu hình nhà cung cấp, xác minh webhook bằng cơ chế chính thức, khóa và URL theo môi trường, quy trình đối soát/giám sát/retry phía server độc lập với khách mở trang, quy trình xử lý giao dịch bất thường, phân quyền vận hành hoàn tiền, chính sách kinh doanh và bảo vệ dữ liệu phù hợp. Cần kiểm thử sandbox chính thức, failure injection và tải của adapter thật; không suy luận từ việc UI hoạt động hoặc provider nội bộ trả thành công.

Adapter thật phải giữ các nguyên tắc: tiền/currency từ snapshot server, reference duy nhất, không gọi provider trong transaction, sự kiện xác minh/idempotent, một lần ghi nhận khoản thu, hoàn không vượt đã thu, kết quả muộn không khôi phục đơn đã hủy. Không thêm dữ liệu tài chính nhạy cảm vào form TripMate khi chưa có thiết kế tích hợp và phạm vi tuân thủ tương ứng.
