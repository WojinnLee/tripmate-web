# Kiểm tra Backend bằng PowerShell

Các lệnh dưới dùng **dev server** để cookie hoạt động qua HTTP local. Production dùng HTTPS. Đây là ví dụ thao tác nghiệp vụ thật: nếu trỏ database chính, chúng tạo đơn/chuyến đi thật trong database đó. Để kiểm thử tự động có fixture, dùng `npm run test:business` trên database test riêng theo README.

## Chuẩn bị

Terminal 1:

```powershell
Set-Location D:\Projects\TripMate\tripmate-web
npm run dev -- --port 3100
```

Terminal 2, cùng thư mục:

```powershell
$base = 'http://localhost:3100'
$headers = @{ Origin = $base; 'X-TripMate-CSRF' = '1' }
function Send-TripMateJson($path, $method, $payload, $session, $extraHeaders = @{}) {
  $requestHeaders = @{} + $headers + $extraHeaders
  $options = @{ Uri = "$base$path"; Method = $method; Headers = $requestHeaders; ContentType = 'application/json' }
  if ($null -ne $session) { $options.WebSession = $session }
  if ($null -ne $payload) { $options.Body = ConvertTo-Json -InputObject $payload -Depth 15 -Compress }
  Invoke-RestMethod @options
}

# Đọc ID/ngày từ seed cấu hình demo; bỏ qua lệnh này nếu dùng cấu hình Admin riêng
$demo = npx tsx prisma/seed-business.ts --demo | ConvertFrom-Json
$start = $demo.startDate
$checkout = ([datetime]::ParseExact($start, 'yyyy-MM-dd', $null)).AddDays(2).ToString('yyyy-MM-dd')
```

## Authentication và hồ sơ

Chọn email mới; mật khẩu tối thiểu 12 ký tự. Register không tự đăng nhập.

```powershell
$email = Read-Host 'Email tài khoản USER mới'
$securePassword = Read-Host 'Mật khẩu USER' -AsSecureString
$userPassword = [System.Net.NetworkCredential]::new('', $securePassword).Password
$registration = Send-TripMateJson '/api/auth/register' 'POST' @{ email=$email; password=$userPassword; fullName='Người dùng TripMate' } $null
$loginBody = @{ email=$email; password=$userPassword } | ConvertTo-Json
Invoke-RestMethod "$base/api/auth/login" -Method Post -Headers $headers -ContentType 'application/json' -Body $loginBody -SessionVariable userSession
Remove-Variable userPassword, loginBody
Invoke-RestMethod "$base/api/auth/me" -WebSession $userSession
Send-TripMateJson '/api/users/me' 'PATCH' @{ fullName='Tên cập nhật'; phone='0901234567' } $userSession
```

Gửi email trùng phải 409; mật khẩu sai 401; chưa đăng nhập gọi /api/bookings phải 401; USER gọi /api/admin/dashboard phải 403. Bỏ Origin hoặc X-TripMate-CSRF trong mutation phải 403. Không nhận role=ADMIN từ register.

## Đặt khách sạn, bàn và vé

```powershell
Invoke-RestMethod "$base/api/hotels/$($demo.hotelId)/availability?checkIn=$start&checkOut=$checkout&quantity=1"
Invoke-RestMethod "$base/api/hotels/$($demo.hotelId)/rooms"
Invoke-RestMethod "$base/api/room-types/$($demo.roomTypeId)/rates?checkIn=$start&checkOut=$checkout"
$contact = @{ contactName='Người dùng TripMate'; contactEmail=$email; contactPhone='0901234567' }
$hotelRequest = @{} + $contact + @{ items=@(@{ serviceType='HOTEL'; placeId=$demo.hotelId; roomTypeId=$demo.roomTypeId; checkIn=$start; checkOut=$checkout; quantity=1 }) }
$hotelKey = [guid]::NewGuid().ToString()
$hotelBooking = Send-TripMateJson '/api/bookings' 'POST' $hotelRequest $userSession @{ 'Idempotency-Key'=$hotelKey }
# Retry cùng nội dung/key phải trả đúng cùng booking ID, không giữ thêm phòng
Send-TripMateJson '/api/bookings' 'POST' $hotelRequest $userSession @{ 'Idempotency-Key'=$hotelKey }

Invoke-RestMethod "$base/api/restaurants/$($demo.restaurantId)/availability?date=$start&startTime=12:00&endTime=13:00&guestCount=2"
$tableRequest = @{} + $contact + @{ items=@(@{ serviceType='RESTAURANT'; placeId=$demo.restaurantId; tableId=$demo.tableId; date=$start; startTime='12:00'; endTime='13:00'; guestCount=2 }) }
$tableBooking = Send-TripMateJson '/api/bookings' 'POST' $tableRequest $userSession @{ 'Idempotency-Key'=[guid]::NewGuid().ToString() }

Invoke-RestMethod "$base/api/attractions/$($demo.attractionId)/tickets"
Invoke-RestMethod "$base/api/attractions/$($demo.attractionId)/availability?date=$start&quantity=2"
$ticketRequest = @{} + $contact + @{ items=@(@{ serviceType='ATTRACTION'; placeId=$demo.attractionId; ticketTypeId=$demo.ticketTypeId; date=$start; quantity=2 }) }
$ticketBooking = Send-TripMateJson '/api/bookings' 'POST' $ticketRequest $userSession @{ 'Idempotency-Key'=[guid]::NewGuid().ToString() }

Invoke-RestMethod "$base/api/bookings?limit=10" -WebSession $userSession
Invoke-RestMethod "$base/api/bookings/$($hotelBooking.data.id)" -WebSession $userSession
```

Giá hotel lấy từng đêm từ room_rates, vé từ ticket_types. Nhà hàng không thu tiền giữ bàn theo NO_PREPAYMENT; không coi đây là tổng chi phí ăn uống. Hết tồn/thiếu giá/trùng bàn trả 409, không trả thành công giả.

## Payment và Admin

Tạo Admin bằng CLI an toàn trong README, rồi đăng nhập với email/mật khẩu riêng:

```powershell
$adminEmail = Read-Host 'Email Admin đã tạo bằng CLI'
$adminSecure = Read-Host 'Mật khẩu Admin' -AsSecureString
$adminLogin = @{ email=$adminEmail; password=[System.Net.NetworkCredential]::new('', $adminSecure).Password } | ConvertTo-Json
Invoke-RestMethod "$base/api/auth/login" -Method Post -Headers $headers -ContentType 'application/json' -Body $adminLogin -SessionVariable adminSession
Remove-Variable adminLogin

Send-TripMateJson "/api/bookings/$($ticketBooking.data.id)/payments" 'POST' @{ method='PAY_AT_SERVICE' } $userSession
# Kết quả phải PENDING, chưa phải đã thu tiền
Send-TripMateJson "/api/admin/bookings/$($ticketBooking.data.id)/status" 'PATCH' @{ status='CONFIRMED'; note='Đã kiểm tra và chấp nhận đơn' } $adminSession
# Chỉ chạy bước PAID sau khi thực sự có phiếu thu; nhập mã phiếu duy nhất
$receipt = Read-Host 'Mã phiếu thu thực tế'
Send-TripMateJson "/api/admin/bookings/$($ticketBooking.data.id)/payments/status" 'PATCH' @{ status='PAID'; reference=$receipt; note='Đã đối chiếu phiếu thu' } $adminSession
Invoke-RestMethod "$base/api/bookings/$($ticketBooking.data.id)/payments" -WebSession $userSession

Invoke-RestMethod "$base/api/admin/dashboard" -WebSession $adminSession
Invoke-RestMethod "$base/api/admin/users?limit=10" -WebSession $adminSession
Invoke-RestMethod "$base/api/admin/bookings?limit=10" -WebSession $adminSession
Invoke-RestMethod "$base/api/admin/room-rates?parentId=$($demo.roomTypeId)&limit=100" -WebSession $adminSession
```

Cấu hình ví dụ qua Admin (thực hiện trên ngày/tài nguyên phù hợp):

```powershell
Send-TripMateJson '/api/admin/room-rates' 'PUT' @{ roomTypeId=$demo.roomTypeId; date=$start; price='1000000'; currency='VND' } $adminSession
Send-TripMateJson '/api/admin/room-inventory' 'PUT' @{ roomTypeId=$demo.roomTypeId; date=$start; totalRooms=2 } $adminSession
Send-TripMateJson '/api/admin/ticket-inventory' 'PUT' @{ ticketTypeId=$demo.ticketTypeId; date=$start; totalQuantity=10 } $adminSession
```

PUT tổng tồn thấp hơn số đã giữ bị từ chối. CRUD bàn, lịch và loại vé theo [API.md](API.md). Không sửa trực tiếp các snapshot hoặc amount lịch sử.

## Trip Planner

```powershell
$trip = Send-TripMateJson '/api/trips' 'POST' @{ title='Chuyến đi Huế'; startDate=$start; endDate=$checkout; estimatedBudget='5000000' } $userSession
$tripId = $trip.data.id
$dayId = $trip.data.days[0].id
$activity = Send-TripMateJson "/api/trips/$tripId/days/$dayId/items" 'POST' @{ title='Tham quan'; placeId=$demo.attractionId; startTime='09:00'; endTime='11:00'; estimatedCost='200000'; note='Mang theo vé' } $userSession
Send-TripMateJson "/api/trips/$tripId/items/$($activity.data.id)" 'PATCH' @{ note='Cập nhật ghi chú' } $userSession
Send-TripMateJson "/api/trips/$tripId/items/reorder" 'PATCH' @{ dayId=$dayId; itemIds=@($activity.data.id) } $userSession
Send-TripMateJson "/api/trips/$tripId/bookings" 'POST' @{ bookingId=$hotelBooking.data.id } $userSession
Invoke-RestMethod "$base/api/trips/$tripId" -WebSession $userSession
Invoke-RestMethod "$base/api/trips/$tripId/budget" -WebSession $userSession
# Thay ID bằng một USER đã tồn tại để kiểm tra EDITOR/VIEWER
# Send-TripMateJson "/api/trips/$tripId/members" 'POST' @{ userId=2; role='VIEWER' } $userSession
```

Trip tạo sẵn các ngày. Có thể xóa/thêm lại ngày trong khoảng; PATCH ngày sửa note. VIEWER không được sửa; EDITOR không quản lý thành viên hoặc xóa trip. Budget cộng chi phí MySQL, linkedBookingAmount báo riêng, không tự cộng hai lần.

## Hủy và logout

```powershell
Send-TripMateJson "/api/bookings/$($hotelBooking.data.id)/cancel" 'PATCH' $null $userSession
Send-TripMateJson "/api/bookings/$($tableBooking.data.id)/cancel" 'PATCH' $null $userSession
# Gửi lại hủy phải trả đơn đã CANCELLED, không hoàn tồn hai lần
Send-TripMateJson "/api/bookings/$($tableBooking.data.id)/cancel" 'PATCH' $null $userSession
Send-TripMateJson '/api/auth/logout' 'POST' $null $userSession
```

Booking đã PAID chỉ ghi REFUNDED sau khi hủy hợp lệ và Admin thực sự hoàn tiền; cần note qua endpoint thanh toán Admin. Hệ thống không tự chuyển tiền. Sau logout gọi /api/auth/me với cookie cũ phải 401.
