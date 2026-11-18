# Quy tắc Booking và thanh toán

## Giá và chính sách

Backend chỉ hỗ trợ VND trong Phase 2. Tiền dùng Prisma Decimal/MySQL DECIMAL(14,2), nhận chuỗi tối đa hai chữ số thập phân và trả chuỗi JSON. Không dùng phép cộng số thực JavaScript cho tiền.

- Khách sạn: `unit_price` của item là tổng giá một phòng cho toàn bộ kỳ lưu trú. `subtotal = unit_price × quantity`. Khoảng `[checkIn, checkOut)` tính cả ngày nhận phòng, không tính ngày trả phòng; tối đa 31 đêm. Mỗi đêm phải có room_rates và room_inventory. `pricing_snapshot` lưu ngày, giá và tiền tệ của từng đêm.
- Sức chứa khách sạn dùng hai cột hiện có `max_adults`, `max_children` cho mỗi phòng: số người lớn/trẻ em không vượt giới hạn tương ứng nhân số phòng. Không tự đặt độ tuổi hoặc chính sách đổi suất trẻ em. Giao diện mới gửi cả adults/children tại availability và tạo booking; thiếu giới hạn liên quan thì chặn với MISSING_CAPACITY, vượt giới hạn trả CAPACITY_EXCEEDED. API cũ bỏ cả hai trường vẫn tương thích nhưng kết quả không xác nhận sức chứa. Snapshot yêu cầu có số khách là object chứa nights, adults, children, rooms và hai giới hạn; yêu cầu cũ tiếp tục lưu mảng nights.
- Vé: `subtotal = ticket_types.price × quantity`. Loại vé phải ACTIVE, thuộc đúng attraction và có tồn theo ngày. `attraction_details.ticket_price` chỉ là tham khảo V1.
- Nhà hàng: đặt một bàn cụ thể, `quantity=1`, giá giữ bàn bằng 0 theo chính sách **NO_PREPAYMENT được thiết kế rõ ràng**. Đây không phải chuyển giá ăn uống null thành 0. Tiền ăn do nhà hàng thu riêng, chưa nằm trong booking. `guest_count` lưu ở reservation. Không tạo payment cho đơn tổng 0.
- Tất cả tên dịch vụ/loại phòng/vé và giá giao dịch là snapshot. Admin sửa bảng giá/loại vé không thay đổi booking/payment lịch sử. Client gửi unitPrice, subtotal, totalAmount hay status trong yêu cầu đặt sẽ bị strict validation từ chối.

Seed demo có giá/số lượng cố định được lưu trong database. Đây là dữ liệu cấu hình minh họa cho đồ án, không phải giá hay cam kết tồn kho nhà cung cấp; xem [DATABASE.md](DATABASE.md).

Availability trả quoteToken SHA-256 theo lựa chọn, ngày/số lượng, tiền tệ và giá từng đêm (phòng)/đơn giá (vé)/chính sách NO_PREPAYMENT (bàn). Giao diện gửi lại dưới `items[].expectedQuote` và `expectedTotal` cấp booking. Đây chỉ là điều kiện xác nhận; server luôn tự tính số tiền bằng Decimal. Nếu khác báo giá vừa xem, ném PRICE_CHANGED trong cùng transaction để rollback đơn và mọi giữ tồn. Phát hiện cả việc hai giá ngày đổi ngược chiều nhưng tổng không đổi. Client phải tải giá mới, hiển thị và yêu cầu xác nhận lại; không tự retry theo giá mới. Các trường optional để giữ client cũ tương thích, không thay thế giá nguồn. Idempotency hash bao gồm các điều kiện đã gửi; retry sau mất mạng phải giữ nguyên toàn bộ body và key.

Thiếu giá ngày (MISSING_RATE), thiếu dòng tồn (MISSING_INVENTORY), tồn không đủ (INSUFFICIENT_INVENTORY), thiếu lịch bàn (MISSING_SCHEDULE), không có phòng/bàn/vé cấu hình (mảng rỗng) là các trạng thái khác nhau. Giá tham khảo/chi phí ăn uống không dùng làm giá bán hoặc tiền cọc. Đợt triển khai giao diện booking không tự chạy SQL giá/tồn tùy chọn, không seed thêm vào database chính.

## Giữ tồn kho và chống overbooking

Tạo booking chạy trong interactive transaction, isolation ReadCommitted, timeout 20 giây. Service thử lại tối đa hai lần nếu Prisma báo P2034 (deadlock/write conflict); lỗi khác được trả về và transaction rollback.

1. Khóa row users của chủ đơn bằng `SELECT ... FOR UPDATE` để tuần tự hóa các yêu cầu đặt của một tài khoản.
2. Tra unique `(user_id, idempotency_key)`. Cùng key/cùng payload trả lại đơn trước đó; cùng key/payload khác trả 409. Key bắt buộc từ header Idempotency-Key, dài 8–100 ký tự chữ, số, `_`, `-`. Payload đã validate được hash SHA-256. Không tạo đơn hoặc giữ tồn thêm khi retry.
3. Tạo booking PENDING trong transaction, sắp xếp các item theo tài nguyên trước khi giữ.
4. Khách sạn: khóa row room_types. Kiểm tra room.hotel_id đúng place, toàn bộ giá/tồn theo ngày. UPDATE chỉ tăng reserved nếu `total_rooms - reserved_rooms >= quantity`; phải cập nhật đúng một row mỗi đêm.
5. Vé: khóa row ticket_types. Kiểm tra attraction, trạng thái, tiền tệ, ngày và giá. UPDATE có điều kiện tương tự room_inventory.
6. Nhà hàng: khóa row restaurant_details, sau đó row bàn; mọi thao tác booking, hủy và cấu hình bàn/lịch dùng cùng khóa nhà hàng. Đếm reservation ACTIVE có `start < requestedEnd AND end > requestedStart` rồi tạo reservation trong transaction. Hai khoảng sát nhau được phép, hai khoảng chồng nhau bị từ chối.
7. Ghi item, reservation, tổng tiền Decimal và lịch sử PENDING. Bất kỳ item nào thất bại thì rollback toàn bộ booking và mọi số lượng đã giữ trước đó.

API availability là thông tin tại thời điểm đọc, không giữ chỗ. POST /api/bookings luôn kiểm tra lại trong transaction; có thể trả 409 nếu một người khác vừa đặt.

`available = total - reserved`. Admin chỉ chỉnh total; không nhận reserved từ client và không giảm total dưới reserved. Tồn âm hoặc reserved vượt total còn bị MySQL CHECK chặn. Không xóa row tồn đã giữ. Booking COMPLETED vẫn giữ số lượng đã tiêu thụ cho ngày đó.

## Lịch nhà hàng và ngày giờ

Ngày nhận chuỗi YYYY-MM-DD tồn tại thực tế, năm 2000–2100. Ngày lưu MySQL DATE. Giờ gửi HH:mm, lưu số phút theo Asia/Ho_Chi_Minh; không chuyển ngày dịch vụ theo timezone máy client. Không đặt ngày quá khứ hoặc bàn có giờ bắt đầu đã qua.

Restaurant_schedules là lịch cấu hình nghiệp vụ riêng, mỗi thứ có một khoảng mở–đóng (0=Chủ nhật) và thời lượng tối đa. Thiếu lịch nghĩa là chưa mở đặt bàn vào thứ đó. Không suy diễn từ opening_hours dạng văn bản crawl. Chưa hỗ trợ khoảng qua nửa đêm hoặc nhiều ca một ngày. Admin không thu hẹp/xóa lịch làm ảnh hưởng reservation ACTIVE, không giảm sức chứa/ngưng bàn đang có reservation ACTIVE. Có thể tăng sức chứa bàn.

## Trạng thái và hủy

| Hiện tại | Trạng thái tiếp theo | Người thực hiện |
|---|---|---|
| PENDING | CONFIRMED | ADMIN |
| PENDING | CANCELLED | Chủ đơn hoặc ADMIN |
| CONFIRMED | CANCELLED | Chủ đơn hoặc ADMIN |
| CONFIRMED | COMPLETED | ADMIN, sau khi mọi dịch vụ kết thúc và đã thu đủ nếu đơn > 0 |
| CANCELLED / COMPLETED | Không có | Trạng thái kết thúc |

Hủy chỉ trước ngày bắt đầu khách sạn/vé (00:00 giờ Việt Nam), hoặc trước giờ đặt bàn. Với nhiều dịch vụ, phải trước thời điểm bắt đầu sớm nhất. Không hỗ trợ hủy từng item. Quy tắc này được áp dụng cho cả Admin, tránh hoàn tồn của dịch vụ đã sử dụng.

`src/lib/booking-policy.ts` tập trung phép đổi MySQL DATE + phút giờ Việt Nam sang instant UTC và tính metadata `cancellation` cho create/detail/list/cancel. canCancel yêu cầu trạng thái PENDING/CONFIRMED và thời điểm hiện tại trước deadline. Server dùng cùng quy tắc khi hủy dưới khóa booking; UI hiển thị metadata và hộp xác nhận, không tự mở rộng quyền hủy. Deadline không phải thời điểm tự hết hạn giữ chỗ.

Hủy khóa row bookings trước khi đọc trạng thái. Đơn đã CANCELLED trả lại kết quả hiện tại. Lần đầu hủy hợp lệ giảm reserved của từng đêm/phần vé theo số lượng đã lưu và đổi reservation sang CANCELLED. UPDATE giảm có điều kiện reserved >= quantity; dữ liệu bất nhất trả 409 để kiểm tra, không tự sửa số lượng. Ghi booking_status_history trong cùng transaction. Hai yêu cầu hủy đồng thời không hoàn tồn hai lần.

CONFIRMED → COMPLETED không hoàn tồn. Khách sạn kết thúc từ 00:00 ngày trả phòng; vé kết thúc hết ngày tham quan; bàn kết thúc ở end_minute. Các mốc dùng quy tắc hệ thống này, chưa mô phỏng check-out thực tế tại quầy.

PENDING hiện giữ tồn đến khi bị hủy/hoàn tất; chưa có tự động hết hạn giữ chỗ. Admin cần xử lý các đơn chờ. Đây là quyết định đơn giản cho Phase 2, không được diễn giải là bộ giữ chỗ có thời hạn cho payment gateway.

## Thanh toán và hoàn tiền

Một booking có tối đa một `payments` ghi nhận toàn bộ khoản phải thu (unique booking_id), số tiền/currency từ snapshot booking. Migration `202611050001_payment_flow` thêm các lần thử, phiên provider, sự kiện xác minh, yêu cầu hoàn và lịch sử; không tạo một hệ thống booking/payment tổng song song. Xem [PAYMENTS.md](PAYMENTS.md) cho cấu hình và ranh giới vận hành.

Luồng khách hàng dùng `ONLINE` qua provider adapter, lưu trong payment_method `INTERNAL` để tương thích enum hiện có. Chỉ hiển thị phương thức thật sự được cấu hình. Các endpoint PAY_AT_SERVICE/Admin cũ dành cho việc ghi nhận thủ công vẫn được giữ; Admin không được đổi trực tiếp trạng thái của khoản thanh toán đã có provider attempt. Provider nội bộ không nối mạng thanh toán thật hoặc chuyển tiền thật.

| Đối tượng | Hiện tại | Tiếp theo / điều kiện |
| --- | --- | --- |
| Attempt | AWAITING_CONFIRMATION | PROCESSING / SUCCEEDED / FAILED sau xác nhận; CANCELLED khi khách quay lại; EXPIRED khi hết hạn phiên |
| Attempt | PROCESSING | SUCCEEDED / FAILED theo kết quả xác minh, hoặc CANCELLED nếu provider hủy được |
| Attempt | FAILED / CANCELLED / EXPIRED | Kết thúc lần thử; có thể tạo lần mới khi booking còn hợp lệ; kết quả thu thành công đến muộn vẫn phải được đối chiếu |
| Attempt | SUCCEEDED | Trạng thái thành công không bị callback cũ hạ xuống thất bại/hủy |
| Payment tổng | PENDING / FAILED | PAID khi nhận và xác minh kết quả thành công đúng khoản phải thu |
| Payment tổng | PAID | REFUNDED chỉ sau xác minh provider hoàn thành hoàn tiền |
| Refund | PENDING | PROCESSING / SUCCEEDED / FAILED |
| Refund | FAILED | Thử lại cùng yêu cầu gốc; không nhân đôi khoản hoàn |
| Refund | SUCCEEDED | Kết thúc, không hoàn lần thứ hai |

Create payment attempt kiểm tra chủ sở hữu, booking PENDING/CONFIRMED, tổng > 0 và provider hợp lệ. Khóa booking rồi tạo/tái sử dụng attempt theo idempotency key; phiên đang hợp lệ được dùng lại ngay cả khi khách refresh hoặc gửi key khác. Khởi tạo thành công chưa ghi nhận PAID. Không giữ transaction database trong khi chờ người dùng/provider.

Mọi kết quả provider được ký/xác minh bằng secret server, đối chiếu payment/booking/reference/amount/currency và xử lý event ID một lần trong transaction. Khóa booking thống nhất với hủy; tiền dùng Decimal. PAID trên booking PENDING chuyển booking sang CONFIRMED mà không giữ tồn lần nữa. Thất bại/hủy/hết hạn attempt không tự hủy booking hoặc hoàn tồn.

Thời hạn payment session mặc định 900 giây (15 phút), khác thời hạn giữ chỗ booking: PENDING booking vẫn chưa tự hết hạn. Tra cứu lại xử lý kết quả chưa rõ; không lấy query `success=true`/`status=paid` làm bằng chứng. Mở lại URL đã thành công hoặc Back không tạo thêm thu tiền.

Nếu booking đã hủy/giải phóng tồn trước khi kết quả thành công đến, server ghi nhận khoản thu và tạo yêu cầu hoàn 100%, không khôi phục booking hay giữ tồn lại. Với thanh toán online PAID còn điều kiện hủy, transaction hủy cũng lưu refund request cùng lúc hoàn tồn; provider xử lý sau commit. Khách xem dự kiến hoàn trước xác nhận hủy. Booking CANCELLED và refund SUCCEEDED là hai kết quả khác nhau.

Refund chỉ lấy toàn bộ amount của payment gốc, unique payment_id và reference gốc, không nhận số tiền từ khách. Hủy lặp và retry refund không tạo yêu cầu hoàn thứ hai. Nếu provider hoàn thất bại, payment giữ PAID, booking vẫn CANCELLED và không khôi phục tồn; yêu cầu FAILED có thể thử lại an toàn. Không có thanh toán một phần, nhiều đợt hoặc phí phạt mới. Payment thủ công cũ không có provider capture vẫn theo quy trình hoàn thủ công Admin, không tự giả định tiền đã hoàn.

Đơn 0 hoặc nhà hàng NO_PREPAYMENT hiển thị không yêu cầu thanh toán trước; không tạo payment/provider session 0 đồng và không đánh dấu tiền ăn đã trả. Dashboard không cộng PENDING vào khoản đã thu; số liệu provider nội bộ là dữ liệu phát triển, chưa phải đối soát ngân hàng hoặc doanh thu tiền thật.

## Trip Planner

OWNER tạo/quản lý thành viên và xóa trip. EDITOR sửa trip/ngày/hoạt động và liên kết booking của chính mình. VIEWER chỉ đọc. ADMIN không tự có quyền đọc trip riêng nếu không là thành viên. Mọi mutation khóa trip rồi kiểm tra quyền trong transaction, để việc xóa thành viên và sửa chuyến đi được tuần tự hóa.

Trip tối đa 90 ngày, bao gồm hai đầu. Tạo trip tự tạo các ngày và membership OWNER. day_number là số ngày tính từ start_date, có thể có khoảng trống khi người dùng xóa ngày. Không thêm ngày ngoài khoảng, không trùng ngày, không đổi khoảng ngày nếu còn day/booking liên kết không phù hợp. Xóa ngày sẽ xóa hoạt động thuộc ngày đó. PATCH ngày chỉ sửa note; đổi ngày bằng xóa/thêm rõ ràng.

Hoạt động có thể tham chiếu places hoặc là hoạt động tùy chỉnh. Nếu đặt giờ phải có cả bắt đầu/kết thúc hợp lệ. Sắp xếp yêu cầu đúng toàn bộ ID trong một ngày, không thiếu/trùng/thuộc ngày khác. Không suy đoán tọa độ, quãng đường hoặc thời gian di chuyển.

Budget cộng estimated_cost và actual_cost từ trip_items trong MySQL bằng Decimal; báo số hoạt động chưa ghi actual_cost, phần ngân sách còn lại và overBudget. linkedBookingAmount tính riêng từ các booking chưa hủy, không tự cộng vào estimatedCost để tránh đếm hai lần chi phí do người dùng đã nhập. Link booking chỉ nhận đơn của chính thành viên gửi yêu cầu, đúng currency và nằm trong khoảng chuyến đi; trả cho thành viên khác mã/tổng/trạng thái, không lộ thông tin liên hệ của đơn.
