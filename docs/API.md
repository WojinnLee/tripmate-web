# TripMate Backend API

Phần danh mục V1 gồm tám endpoint GET chỉ đọc MySQL. Phase 2 bổ sung Authentication, Inventory, Booking, Payment, Trip Planner và Admin ở phần sau. ID địa điểm trong URL là places.id (hotel_details.place_id, restaurant_details.place_id, attraction_details.place_id cùng tham chiếu ID này). Các route danh mục không ghi dữ liệu.

## Quy ước chung

- Thành công: HTTP 200, success=true, message="Success", data. Danh sách có pagination={page,limit,total,totalPages}. total là số bản ghi sau toàn bộ bộ lọc; totalPages=Math.ceil(total/limit), bằng 0 nếu total=0. Trang vượt cuối trả data=[] và giữ total.
- Lỗi 400: success=false, message tiếng Việt, error.code="INVALID_INPUT". Lỗi 404: error.code="NOT_FOUND". Lỗi 500: error.code="INTERNAL_ERROR"; không trả stack trace hoặc thông tin kết nối.
- Các bộ lọc kết hợp theo AND; region tìm trong city_raw, province_raw, district_raw hoặc destinations.name theo OR.
- page mặc định 1; limit mặc định 10, tối đa 100. Giá trị phải là chuỗi chữ số biểu diễn số nguyên dương. limit=1000 bị từ chối, không âm thầm cắt xuống 100. ID tối đa 2147483647; offset cũng không vượt giới hạn này.
- Chuỗi search/city/region được trim; chuỗi rỗng không lọc; tối đa 255 ký tự. Tham số lạ hoặc lặp bị từ chối với 400.
- Kết quả luôn tăng dần theo places.id. Ảnh ưu tiên is_default giảm dần, sort_order rồi id tăng dần. Danh sách có place_images chứa tối đa một ảnh; thumbnail là URL ảnh đó hoặc null. Chi tiết trả tất cả ảnh.
- Decimal (tọa độ, giá, diện tích, rating) là chuỗi JSON để giữ độ chính xác; BigInt là chuỗi; DateTime là ISO 8601; null giữ nguyên, quan hệ nhiều không có dữ liệu là []. TIME của MySQL như check_in_time được Prisma biểu diễn bằng DateTime; client đọc phần giờ UTC, không suy diễn ngày lưu trú.
- Các cờ price_is_demo, opening_hours_is_demo, description_is_generated, address_is_fallback và nguồn dữ liệu giữ nguyên. reference_price là giá tham khảo, không phải giá đặt phòng hay số phòng còn trống. Không có menu, tồn phòng hoặc giá tự tạo.
- Schema không có Prisma enum: kind là String. API chấp nhận HOTEL, RESTAURANT, ATTRACTION và kiểm tra phân biệt hoa thường đối với giá trị kind.

## Query parameters danh sách

| Tham số   | Kiểu / mặc định   | Áp dụng | Ý nghĩa |
|---|---|---|---|
| page      | integer / 1       | Tất cả  | Trang hiện tại |
| limit     | integer 1–100 / 10| Tất cả  | Số bản ghi mỗi trang |
| search    | string            | Tất cả  | Tên chứa chuỗi, không phân biệt hoa thường |
| city      | string            | Tất cả  | city_raw chứa chuỗi |
| region    | string            | Tất cả  | Thành phố/tỉnh/quận hoặc tên destination chứa chuỗi |
| destinationId | positive integer | Tất cả | destination_id chính xác |
| kind      | HOTEL / RESTAURANT / ATTRACTION | /api/places | Lọc loại địa điểm |
| stars     | integer 1–5       | /api/hotels | hotel_details.star_rating chính xác |
| categoryId | positive integer | /api/attractions | attraction_details.category_id chính xác |

Endpoint chuyên loại tự cố định kind; gửi kind để ghi đè sẽ trả 400. Chi tiết không có query parameter; sử dụng path id.

## Cấu trúc data

Mỗi bản ghi giữ tên snake_case và toàn bộ scalar của places: id, source_id, external_id, kind, destination_id, destination_origin, name, slug, description, description_origin, description_is_generated, address_full, address_is_fallback, city_raw, province_raw, district_raw, latitude, longitude, website, opening_hours, opening_hours_format, opening_hours_origin, opening_hours_is_demo, source_rating, source_rating_scale, source_review_count, source_url, crawled_at.

Danh sách bổ sung destinations, place_images, thumbnail. Danh sách khách sạn có hotel_details; nhà hàng có restaurant_details; điểm tham quan có attraction_details kèm attraction_categories.

Chi tiết bổ sung destinations, data_sources, place_images, place_contacts, place_amenities (kèm amenities), hotel_details (kèm room_types và room_images), restaurant_details, attraction_details (kèm attraction_categories). Quan hệ một không tồn tại là null. Không xuất data_quality_issues nội bộ.

| Quan hệ | Nội dung chính |
|---|---|
| destinations | id, name, slug |
| data_sources | id, code, name, base_url, attribution |
| place_images / room_images | id, khóa ngoại, url, url_hash, storage_type, is_default, sort_order |
| place_contacts | id, place_id, contact_type, value, display_value |
| place_amenities | place_id, amenity_id, amenities={id,code,name} |
| hotel_details | place_id, kind, star_rating, check_in_time, check_out_time, total_room_count, floor_count |
| room_types | id, hotel_id, external_id, name, slug, area_m2, max_adults, max_children, bed_type, view, reference_price, currency, price_is_demo, room_images |
| restaurant_details | place_id, kind, cuisine_text, average_cost_per_person, currency |
| attraction_details | place_id, kind, category_id, original_category, ticket_price, currency, price_is_demo, wikidata_id, attraction_categories |
| attraction_categories | id, code, name |

## Các endpoint

Các ví dụ thành công sau lấy từ MySQL local khi kiểm thử, chỉ hiển thị một số trường để tài liệu dễ đọc; response thực tế chứa các trường và quan hệ đã mô tả ở trên. ID, số lượng và dữ liệu có thể đổi khi database được cập nhật.

### GET /api/places

Danh sách địa điểm. Query parameters: page, limit, search, city, region, destinationId, kind.

Ví dụ request: `GET /api/places?page=1&limit=1`. HTTP: 200, 400, 500. Response:

```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "id": 1,
      "kind": "HOTEL",
      "name": "Melia Vinpearl Hotel Huế",
      "latitude": null,
      "longitude": null,
      "thumbnail": "https://owa.bestprice.vn/images/hotels/430_242/melia-vinpearl-hotel-hue-6355749e1a321.jpg"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 1,
    "total": 250,
    "totalPages": 250
  }
}
```

### GET /api/places/:id

Chi tiết địa điểm. Path id: số nguyên dương của places; không có query parameters. Bao gồm chi tiết theo các quan hệ hiện có.

Ví dụ request: `GET /api/places/1`. HTTP: 200, 400, 404, 500. Response rút gọn:

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": 1,
    "kind": "HOTEL",
    "name": "Melia Vinpearl Hotel Huế",
    "description": null,
    "address_full": "50A, đường Hùng Vương, TP.Huế, tỉnh Thừa Thiên Huế.",
    "latitude": null,
    "longitude": null,
    "opening_hours": null,
    "opening_hours_is_demo": false,
    "place_images": [
      {
        "id": 1,
        "place_id": 1,
        "url": "https://owa.bestprice.vn/images/hotels/430_242/melia-vinpearl-hotel-hue-6355749e1a321.jpg",
        "url_hash": "b9edf9f87d19d0d16bebd98c6091d95659105b29b334eae8d929e726069bbbe5",
        "storage_type": "REMOTE",
        "is_default": false,
        "sort_order": 0
      }
    ],
    "hotel_details": {
      "place_id": 1,
      "star_rating": 5
    },
    "restaurant_details": null,
    "attraction_details": null
  }
}
```

### GET /api/hotels

Danh sách khách sạn. Query parameters: page, limit, search, city, region, destinationId, stars.

Ví dụ request: `GET /api/hotels?page=1&limit=1`. HTTP: 200, 400, 500. Response:

```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "id": 1,
      "kind": "HOTEL",
      "name": "Melia Vinpearl Hotel Huế",
      "latitude": null,
      "longitude": null,
      "thumbnail": "https://owa.bestprice.vn/images/hotels/430_242/melia-vinpearl-hotel-hue-6355749e1a321.jpg"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 1,
    "total": 50,
    "totalPages": 50
  }
}
```

### GET /api/hotels/:id

Chi tiết khách sạn. Path id: số nguyên dương của places; không có query parameters. ID của loại địa điểm khác trả 404.

Ví dụ request: `GET /api/hotels/1`. HTTP: 200, 400, 404, 500. Response rút gọn:

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": 1,
    "kind": "HOTEL",
    "name": "Melia Vinpearl Hotel Huế",
    "description": null,
    "address_full": "50A, đường Hùng Vương, TP.Huế, tỉnh Thừa Thiên Huế.",
    "latitude": null,
    "longitude": null,
    "opening_hours": null,
    "opening_hours_is_demo": false,
    "place_images": [
      {
        "id": 1,
        "place_id": 1,
        "url": "https://owa.bestprice.vn/images/hotels/430_242/melia-vinpearl-hotel-hue-6355749e1a321.jpg",
        "url_hash": "b9edf9f87d19d0d16bebd98c6091d95659105b29b334eae8d929e726069bbbe5",
        "storage_type": "REMOTE",
        "is_default": false,
        "sort_order": 0
      }
    ],
    "hotel_details": {
      "place_id": 1,
      "kind": "HOTEL",
      "star_rating": 5,
      "check_in_time": "1970-01-01T14:00:00.000Z",
      "check_out_time": "1970-01-01T12:00:00.000Z",
      "total_room_count": null,
      "floor_count": null,
      "room_types": [
        {
          "id": 1,
          "hotel_id": 1,
          "external_id": null,
          "name": "Deluxe Room",
          "slug": "deluxe-room-1",
          "area_m2": "35",
          "max_adults": 2,
          "max_children": 1,
          "bed_type": "1 giường lớn",
          "view": "Hướng thành phố",
          "reference_price": null,
          "currency": "VND",
          "price_is_demo": false,
          "room_images": [
            {
              "id": 1,
              "room_type_id": 1,
              "url": "https://owa.bestprice.vn/images/hotels/large/melia-vinpearl-hotel-hue-635574b91bd12-450x252.jpg",
              "url_hash": "4cb4ee38cf578ea1d00bb038adf80063a0549f74b5241bbe7376c12bef1d96eb",
              "storage_type": "REMOTE",
              "is_default": false,
              "sort_order": 0
            }
          ]
        }
      ]
    },
    "place_amenities": [
      {
        "place_id": 1,
        "amenity_id": 1,
        "amenities": {
          "id": 1,
          "code": "be-boi-trong-nha",
          "name": "Bể bơi trong nhà"
        }
      }
    ]
  }
}
```

### GET /api/restaurants

Danh sách nhà hàng. Query parameters: page, limit, search, city, region, destinationId.

Ví dụ request: `GET /api/restaurants?page=1&limit=1`. HTTP: 200, 400, 500. Response:

```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "id": 51,
      "kind": "RESTAURANT",
      "name": "Quán Hồi Xưa",
      "latitude": null,
      "longitude": null,
      "thumbnail": "https://csdl.vietnamtourism.gov.vn/uploads/logo/01_3/2026/nhahang/LamDong/quan-hoi-xua-1.jpg"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 1,
    "total": 100,
    "totalPages": 100
  }
}
```

### GET /api/restaurants/:id

Chi tiết nhà hàng. Path id: số nguyên dương của places; không có query parameters. ID của loại địa điểm khác trả 404.

Ví dụ request: `GET /api/restaurants/51`. HTTP: 200, 400, 404, 500. Response rút gọn:

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": 51,
    "kind": "RESTAURANT",
    "name": "Quán Hồi Xưa",
    "description": "Ấm cúng, ngon miệng, là những từ dành để nói về quán cơm này. Một",
    "address_full": "02 Hà Huy Tâp, Xuân Hương - Đà Lạt, Lâm Đồng",
    "latitude": null,
    "longitude": null,
    "opening_hours": "00:00-00:00",
    "opening_hours_is_demo": false,
    "place_images": [
      {
        "id": 1001,
        "place_id": 51,
        "url": "https://csdl.vietnamtourism.gov.vn/uploads/logo/01_3/2026/nhahang/LamDong/quan-hoi-xua-1.jpg",
        "url_hash": "580e25f3f46481db8af8b085c5229e3283ac95fb9cbd6e84d51f0cd4b3af3b6e",
        "storage_type": "REMOTE",
        "is_default": false,
        "sort_order": 0
      }
    ],
    "restaurant_details": {
      "place_id": 51,
      "kind": "RESTAURANT",
      "cuisine_text": null,
      "average_cost_per_person": null,
      "currency": null
    },
    "place_contacts": [
      {
        "id": 1,
        "place_id": 51,
        "contact_type": "PHONE",
        "value": "+84911220485",
        "display_value": "0911 220 485"
      }
    ]
  }
}
```

### GET /api/attractions

Danh sách điểm tham quan. Query parameters: page, limit, search, city, region, destinationId, categoryId.

Ví dụ request: `GET /api/attractions?page=1&limit=1`. HTTP: 200, 400, 500. Response:

```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "id": 151,
      "kind": "ATTRACTION",
      "name": "Tượng Mẹ Nhu",
      "latitude": "16.0652606",
      "longitude": "108.1833538",
      "thumbnail": "/images/attractions/default-attraction.jpg"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 1,
    "total": 100,
    "totalPages": 100
  }
}
```

### GET /api/attractions/:id

Chi tiết điểm tham quan. Path id: số nguyên dương của places; không có query parameters. ID của loại địa điểm khác trả 404.

Ví dụ request: `GET /api/attractions/151`. HTTP: 200, 400, 404, 500. Response rút gọn:

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": 151,
    "kind": "ATTRACTION",
    "name": "Tượng Mẹ Nhu",
    "description": "Tượng Mẹ Nhu là địa điểm lịch sử hoặc tưởng niệm tại Đà Nẵng. Du khách có thể cân nhắc địa điểm này trong lịch trình khám phá khu vực và kết hợp các điểm dừng lân cận.",
    "address_full": "Đà Nẵng, Việt Nam",
    "latitude": "16.0652606",
    "longitude": "108.1833538",
    "opening_hours": "08:00-17:00",
    "opening_hours_is_demo": true,
    "place_images": [
      {
        "id": 1093,
        "place_id": 151,
        "url": "/images/attractions/default-attraction.jpg",
        "url_hash": "6f6c6f61e73e7b39e4be8b5c4841dc950531f9d30c9d52cf01c69b5b408ed620",
        "storage_type": "LOCAL",
        "is_default": true,
        "sort_order": 0
      }
    ],
    "attraction_details": {
      "place_id": 151,
      "kind": "ATTRACTION",
      "category_id": 1,
      "original_category": "monument",
      "ticket_price": "40000",
      "currency": "VND",
      "price_is_demo": true,
      "wikidata_id": null,
      "attraction_categories": {
        "id": 1,
        "code": "HISTORICAL_SITE",
        "name": "Di tích và tưởng niệm"
      }
    }
  }
}
```

## Ví dụ lỗi

`GET /api/places/abc` hoặc `GET /api/hotels?page=0`: HTTP 400, error.code=INVALID_INPUT.

`GET /api/places/2147483647` khi ID không tồn tại: HTTP 404:

```json
{"success":false,"message":"Không tìm thấy địa điểm","error":{"code":"NOT_FOUND"}}
```

Khi database không truy cập được: HTTP 500:

```json
{"success":false,"message":"Không thể lấy dữ liệu. Vui lòng thử lại sau.","error":{"code":"INTERNAL_ERROR"}}
```

## Tìm kiếm với collation hiện có

Các cột tên/khu vực hiện dùng utf8mb4_bin. MySQL connector không hỗ trợ mode=insensitive. Service dùng Prisma.sql với tham số ràng buộc, LOWER và LOCATE để lấy ID khớp chuỗi; sau đó dùng Prisma findMany(skip,take), count và cùng where trong transaction RepeatableRead. Không tải toàn bộ bản ghi rồi phân trang JavaScript; không đổi collation/schema. Ký tự %, _ và dấu nháy được coi là ký tự tìm kiếm thông thường. Tìm kiếm không phân biệt hoa thường nhưng không cam kết bỏ dấu tiếng Việt.

Cách tìm ID này phù hợp bộ dữ liệu 250 địa điểm hiện tại; tập ID khớp được giữ trong bộ nhớ. Nếu dữ liệu tăng lớn, nên tối ưu collation/chỉ mục hoặc truy vấn SQL phân trang trong một giai đoạn được phê duyệt riêng.

## Kiểm thử

Chạy các lệnh trong README và `npm run test:api` với server đang mở tại API_BASE_URL (mặc định http://localhost:3100). Script dùng SELECT để đối chiếu API với MySQL, không thêm/sửa/xóa fixture. Nếu không có bản ghi cho một ca nullable thì in NOT RUN; lỗi kết nối/assertion trả exit code 1. Xem TESTING.md cho kết quả lần kiểm tra này.

## Phase 2 — Quy ước chung

Input JSON dùng camelCase; scalar database trong response dùng snake_case. Ngày gửi YYYY-MM-DD; response DATE/DATETIME là ISO UTC; giờ input HH:mm được lưu dưới dạng start_minute/end_minute theo giờ Việt Nam. Decimal được trả chuỗi. Tất cả ID dương, tối đa 2147483647. Giá/chi phí input là chuỗi số không âm tối đa hai chữ số thập phân, tối đa 12 chữ số phần nguyên. Chỉ hỗ trợ VND. Body tối đa 64 KiB, Content-Type application/json, strict validation từ chối trường lạ. Tham số query lặp bị từ chối trên các route có query.

Thành công 200 hoặc 201: `{ "success": true, "message": "Success", "data": ... }`. Danh sách bookings, trips và admin thêm pagination như V1 (page=1, limit=10, limit tối đa 100). Availability/rooms/rates/tickets là mảng hữu hạn theo tài nguyên, không phân trang. Các response Phase 2 có Cache-Control private, no-store.

| HTTP | error.code | Ý nghĩa |
|---|---|---|
| 400 | INVALID_INPUT | Body/query/date/ID sai, JSON lỗi, thiếu Idempotency-Key |
| 401 | UNAUTHENTICATED / INVALID_CREDENTIALS | Thiếu/hết hạn session hoặc sai email/mật khẩu |
| 403 | FORBIDDEN / CSRF_REJECTED | Không có quyền hoặc yêu cầu mutation không cùng origin |
| 404 | NOT_FOUND | Không tồn tại tài nguyên/quan hệ |
| 409 | CONFLICT | Thiếu tồn/giá, trùng bàn/email/reference, trạng thái không hợp lệ, vi phạm quan hệ |
| 409 | PRICE_CHANGED | Báo giá đã thay đổi; tải lại availability, xem và xác nhận giá mới trước khi đặt |
| 429 | RATE_LIMITED | Vượt bộ đếm chống brute-force |
| 500 | INTERNAL_ERROR | Lỗi hệ thống/kết nối; không lộ secret hoặc stack |

Mọi POST/PUT/PATCH/DELETE Phase 2, kể cả login/register/logout, yêu cầu `Origin` bằng APP_ORIGIN và header `X-TripMate-CSRF: 1`. Fetch cross-site bị từ chối; không bật CORS cho origin ngoài. Frontend cùng origin gửi cookie (HttpOnly, SameSite=Lax, Secure trên production). API client PowerShell cũng phải gửi hai header này. Session có hạn 7 ngày, bị thu hồi tại logout hoặc khi Admin vô hiệu hóa user. Cookie chỉ chứa dữ liệu seal bởi iron-session, database chỉ lưu hash của token.

Ký hiệu quyền: **Public** không cần session; **User** phải đăng nhập ACTIVE; **Chủ đơn/Admin** chỉ chủ booking hoặc ADMIN; **Trip member** cần OWNER/EDITOR/VIEWER theo thao tác; **Admin** chỉ ADMIN. Admin không tự được quyền với trip riêng.

### Authentication và hồ sơ

| Method | URL | Input | Quyền / response |
|---|---|---|---|
| POST | /api/auth/register | email, password, fullName | Public; 201 user, role mặc định USER; không tự đăng nhập |
| POST | /api/auth/login | email, password | Public; 200 user và Set-Cookie |
| POST | /api/auth/logout | Không cần body | Public + CSRF; 200 loggedOut=true; thu hồi session nếu có |
| GET | /api/auth/me | Không | User; 200 hồ sơ an toàn |
| PATCH | /api/users/me | Một hoặc nhiều fullName, phone, avatarUrl | User; 200 hồ sơ cập nhật |

Email hợp lệ tối đa 254 ký tự, trim/lowercase, unique. Đăng ký password 12–128 ký tự; fullName 1–120 ký tự. Login sai email/password cùng thông báo. Đăng ký không nhận role/status. Phone nullable, 6–30 ký tự số/khoảng trắng/+/()-; avatarUrl nullable, HTTPS, tối đa 2048. Không cập nhật email/password/role qua profile. Không trả password_hash hoặc token_hash.

Rate limit MySQL: login 10 yêu cầu/email/15 phút, trần tổng 300/15 phút; register 5/email/15 phút, trần tổng 100/15 phút. Bộ đếm fixed window dùng hash identity, áp dụng cả yêu cầu đúng lẫn sai; trả 429 khi vượt. Không tin X-Forwarded-For chưa xác thực. Triển khai công khai có thể bổ sung hạn mức IP ở reverse proxy.

```json
{"email":"traveler@example.com","password":"<mật khẩu riêng ít nhất 12 ký tự>","fullName":"Người dùng TripMate"}
```

Đăng ký 201 trả `data={id,email,full_name,phone,avatar_url,role,status,created_at,updated_at}`. Email đã tồn tại trả 409. Các API xác thực còn có thể trả 400/403/429/500; me/profile thêm 401.

### Availability, phòng và vé

| Method | URL | Query bắt buộc / tùy chọn | Quyền |
|---|---|---|---|
| GET | /api/hotels/:id/availability | checkIn, checkOut; quantity mặc định 1, tối đa 100; adults (1–1000) và children (0–1000) tùy chọn, phải gửi cùng nhau | Public |
| GET | /api/hotels/:id/rooms | Không | Public |
| GET | /api/room-types/:id/rates | checkIn, checkOut; quantity tùy chọn, không đổi danh sách giá | Public |
| GET | /api/restaurants/:id/availability | date, startTime, endTime, guestCount (1–1000) | Public |
| GET | /api/attractions/:id/tickets | Không | Public |
| GET | /api/attractions/:id/availability | date; quantity mặc định 1, tối đa 1000; ticketTypeId tùy chọn | Public |

Availability không giữ chỗ. Hotel trả mỗi loại phòng gồm roomTypeId, name, maxAdults, maxChildren (sức chứa một phòng, có thể null), availableRooms (số phòng tối thiểu còn trống trong toàn khoảng, null khi thiếu dòng tồn), quoteToken, available, reason, unitPrice (toàn kỳ/một phòng), totalAmount, currency, nights và inventory mỗi ngày. Thiếu giá trả MISSING_RATE và tiền null; thiếu dòng tồn trả MISSING_INVENTORY; tồn đã cấu hình nhưng không đủ trả INSUFFICIENT_INVENTORY. Thiếu cấu hình đồng nghĩa chưa thể đặt, không tự sinh giá/tồn.

Khi gửi adults/children, server kiểm tra riêng `adults <= max_adults × quantity` và `children <= max_children × quantity`. Thiếu giới hạn người lớn hoặc thiếu giới hạn trẻ em khi có trẻ em trả MISSING_CAPACITY; vượt giới hạn trả CAPACITY_EXCEEDED. Không quy định/suy diễn tuổi trẻ em hoặc chuyển trẻ em thành suất người lớn. Client cũ không gửi cả hai trường vẫn theo hợp đồng cũ chỉ kiểm tra phòng/giá/tồn, không được diễn giải kết quả đó là đã xác nhận sức chứa.

Restaurant trả table, available, reason, schedule, paymentPolicy=NO_PREPAYMENT, totalAmount="0.00", currency="VND" và quoteToken. Không có lịch trả MISSING_SCHEDULE, ngoài khoảng hoặc quá thời lượng trả OUTSIDE_SCHEDULE, vượt sức chứa trả CAPACITY_EXCEEDED, trùng lịch bàn trả TIME_CONFLICT. Mảng rỗng nghĩa là chưa cấu hình bàn; không hỗ trợ ghép nhiều bàn.

Ticket trả ticketType, available, reason, quoteToken, availableQuantity, totalAmount, currency; ticket list chỉ có ACTIVE. Thiếu tồn ngày trả MISSING_INVENTORY; không đủ vé trả INSUFFICIENT_INVENTORY; không hỗ trợ tiền tệ trả UNSUPPORTED_CURRENCY. Mảng rỗng nghĩa là chưa có loại vé ACTIVE. Chỉ phản ánh tồn và giá cấu hình trong MySQL. ID sai loại/không tồn tại trả 404; query sai trả 400; khoảng giờ xung đột logic có thể trả 409; lỗi database 500.

Ví dụ: `GET /api/hotels/1/availability?checkIn=2026-11-09&checkOut=2026-11-11&quantity=1`:

```json
{"success":true,"message":"Success","data":[{"roomTypeId":1,"name":"Deluxe Room","available":true,"reason":null,"unitPrice":"2000000","totalAmount":"2000000","currency":"VND","nights":[{"date":"2026-11-09","price":"1000000"},{"date":"2026-11-10","price":"1000000"}],"inventory":[{"date":"2026-11-09","total":2,"reserved":0,"available":2},{"date":"2026-11-10","total":2,"reserved":0,"available":2}]}]}
```

ID/ngày ví dụ dựa trên seed tại lần kiểm tra; đọc output seed và chọn ngày tương lai khi chạy lại.

### Booking

| Method | URL | Input/query | Quyền / kết quả |
|---|---|---|---|
| POST | /api/bookings | contactName, contactEmail, contactPhone, items; expectedTotal tùy chọn; header Idempotency-Key | User; 201 booking đã giữ tồn kho |
| GET | /api/bookings | page, limit | User; 200 chỉ đơn của chính mình, kể cả nếu người gọi là ADMIN |
| GET | /api/bookings/:id | Không | Chủ đơn/Admin; 200 gồm items, reservation, history, payments |
| PATCH | /api/bookings/:id/cancel | Không cần body | Chủ đơn/Admin; 200 CANCELLED và hoàn tồn một lần |

Một booking có 1–10 item, có thể trộn dịch vụ. contactName tối đa 120, contactEmail hợp lệ, contactPhone đúng định dạng. Các dạng item:

```json
{
  "contactName":"Nguyễn Văn A",
  "contactEmail":"traveler@example.com",
  "contactPhone":"0901234567",
  "items":[
    {"serviceType":"HOTEL","placeId":1,"roomTypeId":1,"checkIn":"2026-11-09","checkOut":"2026-11-11","quantity":1},
    {"serviceType":"RESTAURANT","placeId":51,"tableId":1,"date":"2026-11-09","startTime":"12:00","endTime":"13:00","guestCount":2},
    {"serviceType":"ATTRACTION","placeId":151,"ticketTypeId":1,"date":"2026-11-10","quantity":2}
  ]
}
```

Gửi header `Idempotency-Key: booking-example-0001`. Backend tính tổng 2.200.000 VND với seed mẫu này; trả dữ liệu booking, không tin đơn giá frontend. HOTEL quantity 1–100; vé 1–1000; bàn một reservation có guestCount 1–1000 và không vượt capacity. Tất cả room/ticket/table phải thuộc đúng place. Hotel tối đa 31 đêm; ngày quá khứ bị từ chối. Cùng key khác nội dung trả 409; cùng key cùng nội dung trả lại booking cũ với 201. Lưu key phía frontend cho đến khi biết kết quả.

Giao diện mới gửi `expectedTotal` là chuỗi tiền ở cấp booking và `expectedQuote` là `quoteToken` của lựa chọn tương ứng trên từng item. Các trường này chỉ là điều kiện xác nhận báo giá, không được dùng làm giá giao dịch. Token SHA-256 64 ký tự hex được tính từ lựa chọn, ngày/số lượng, tiền tệ và từng giá ngày đã sắp thứ tự; không cần và không đóng vai trò chứng thực quyền. Server đọc/tính giá lại dưới khóa tài nguyên. Nếu token hoặc tổng khác, trả 409 PRICE_CHANGED và rollback toàn bộ booking/chi tiết/giữ tồn; thay đổi giá các đêm bù trừ nhau vẫn được phát hiện. Không tự tạo đơn mới theo giá mới. Sau khi xem lại báo giá, người dùng phải xác nhận lại. Các trường tùy chọn giữ tương thích cho API cũ; giao diện mới luôn gửi chúng. Vẫn từ chối các trường unitPrice/subtotal/totalAmount/status do client tự đặt.

HOTEL item có thêm adults/children tùy chọn nhưng phải gửi cả hai; cùng validation sức chứa như availability. Với yêu cầu có số khách, `pricing_snapshot` lưu `{nights:[{date,price,currency}],adults,children,rooms,maxAdults,maxChildren}` để giữ thông tin lựa chọn lúc đặt. Yêu cầu cũ không có số khách tiếp tục lưu mảng giá từng đêm. Các màn hình phải đọc được cả hai dạng snapshot.

Mọi kết quả create/detail/list/cancel bổ sung `cancellation={canCancel,deadline,reason,policy,holdPolicy}` do server tính. deadline là ISO UTC của mốc bắt đầu sớm nhất theo giờ Việt Nam, dùng hiển thị với timeZone Asia/Ho_Chi_Minh; không lấy giờ check-in tham khảo từ crawler để kéo dài hạn hủy. reason là null khi được hủy, chuỗi giải thích khi không được hủy. Dữ liệu danh sách gồm reservation trong từng item để phản ánh đúng giờ bàn. canCancel chỉ phản ánh thời điểm đọc; PATCH vẫn kiểm tra lại trong transaction. holdPolicy giải thích PENDING đang giữ chỗ và chưa có tự hết hạn.

Hủy chỉ trước ngày bắt đầu hotel/ticket hoặc giờ bàn. Retry đơn đã hủy trả trạng thái hiện tại; COMPLETED không hủy được. Response giữ lịch sử, không xóa dữ liệu. Booking APIs dùng 400/401/403/404/409/500 như bảng mã lỗi. Xem [BOOKING_RULES.md](BOOKING_RULES.md) về khóa và transaction.

### Payment

| Method | URL | Input | Quyền / kết quả |
|---|---|---|---|
| GET | /api/bookings/:id/payments | Không | Chủ đơn/Admin; 200 mảng payment + history |
| POST | /api/bookings/:id/payments | method = PAY_AT_SERVICE hoặc INTERNAL | Chủ đơn/Admin; 201 payment PENDING với số tiền từ booking |
| PATCH | /api/admin/bookings/:id/payments/status | status, note; reference bắt buộc khi PAID | Admin; 200 payment đã ghi nhận |

POST body: `{"method":"PAY_AT_SERVICE"}`. Không nhận amount/status/reference từ khách; đơn tổng 0 không cần payment. Gửi lại cùng phương thức trả payment hiện tại; phương thức khác trả 409; FAILED được thử lại thành PENDING nếu booking còn hợp lệ.

Admin nhận status PAID/FAILED/REFUNDED, note 1–500 ký tự, reference 3–100 ký tự (unique). PAID cần booking CONFIRMED và bằng tổng tiền; REFUNDED cần booking CANCELLED + payment PAID. Ví dụ `{"status":"PAID","reference":"CASH-RECEIPT-0001","note":"Đã kiểm tra phiếu thu thực tế"}`. Client USER gọi Admin endpoint trả 403. Lỗi input 400, session 401, thiếu đơn 404, trạng thái/trùng giao dịch 409. Các endpoint này là hợp đồng ghi nhận thủ công cũ; payment đã có online attempt bị chặn đổi trạng thái trực tiếp bằng Admin. Adapter nội bộ mới được mô tả dưới đây và chưa kết nối mạng thanh toán thật.

### Payment flow — 05/11/2026

Mọi endpoint dưới yêu cầu session của **chính chủ booking**, kể cả khi tài khoản có role ADMIN. Mutation dùng Origin hợp lệ và X-TripMate-CSRF:1. Không có endpoint công khai nhận trạng thái PAID hoặc kịch bản kiểm thử. ID payment trong URL là UUID của **attempt**, không phải ID integer của payment tổng.

| Method | URL | Input / kết quả |
| --- | --- | --- |
| GET | /api/bookings/:id/checkout | 200 booking + payment tổng, methods, canPay, noPrepayment, latestAttempt, attempts, refund, history và số tiền |
| POST | /api/bookings/:id/checkout | Strict `{"method":"ONLINE"}`, Idempotency-Key; 201 attempt mới hoặc phiên hiện có |
| GET | /api/payments/:id | 200 `{attempt,checkout}` từ server, có đối chiếu lại kết quả |
| POST | /api/payments/:id/confirm | Body `{}`; xác nhận ý định thanh toán qua provider, trả `{attempt,checkout}` |
| POST | /api/payments/:id/cancel | Body `{}`; yêu cầu hủy phiên, không hủy booking; trả `{attempt,checkout}` |
| POST | /api/payments/:id/reconcile | Body `{}`; tra cứu/đối chiếu lại, trả `{attempt,checkout}` |
| POST | /api/bookings/:id/refunds/retry | Body `{}`, Idempotency-Key; thử lại refund FAILED, trả checkout; amount do server xác định |

Idempotency-Key dài 8–100 ký tự chữ/số/_/-. Checkout không nhận amount/currency/status từ khách. Server tự đọc tổng booking snapshot và dùng Decimal; một payment tổng có nhiều attempts nhưng một khoản thu thành công. Bấm lặp, refresh hoặc gửi key mới khi phiên còn đang chờ vẫn dùng phiên hiện tại. Phiên thất bại/hủy/hết hạn có thể thay bằng attempt mới; retry cùng key trả attempt cũ.

Checkout trả `paidAmount`, `outstandingAmount`, `refundEligibleAmount` là chuỗi Decimal; `noPrepayment` dành riêng đơn tổng 0; `methods` chỉ chứa lựa chọn có implementation/config hợp lệ, hiện tại `{id:"ONLINE",label:"Thanh toán trực tuyến"}`. `canPay=false` và `unavailableReason` giải thích khi provider bị tắt, đơn đã đóng, đã trả hoặc chọn phương thức cũ không tương thích. Không thêm thuế/phí/tiền cọc/giảm giá chưa có trong booking.

Attempt view gồm `id,bookingId,paymentId,reference,status,amount,currency,expiresAt,createdAt,updatedAt,transactionReference,paidAt,checkoutUrl,canConfirm,canCancel`. `checkoutUrl` hiện là `/payments/:UUID` trong TripMate; provider thật sau này có thể trả URL chuyển hướng phù hợp. `transactionReference/paidAt` chỉ có sau xác minh thành công. Query URL không quyết định kết quả. History trả trạng thái và thời gian; nguồn/truy vết kỹ thuật lưu trong payment_flow_history ở server.

Refund view gồm `id,status,amount,currency,reference,createdAt,updatedAt,canRetry`. Hủy booking PAID trong hạn giữ nguyên CANCELLED, hoàn tồn một lần và tạo request hoàn 100% cùng transaction. Payment chỉ chuyển REFUNDED sau kết quả provider được xác minh; FAILED refund giữ payment PAID và cho thử lại. Luồng lookup/checkout tiếp tục tra cứu các thao tác đang xử lý. Muốn xử lý độc lập khi không có khách mở trang cần worker/đối soát vận hành trước khi tích hợp tiền thật.

HTTP: input không hợp lệ 400, chưa đăng nhập 401, không phải chủ đơn 403, thiếu booking/attempt 404, không hợp lệ để thanh toán/hủy/hoàn hoặc xung đột 409, provider chưa cấu hình 503. Lỗi kết nối không đồng nghĩa đã thanh toán thất bại: tra cứu attempt trước khi tạo mới.

Năm bảng bổ sung, bảng chuyển trạng thái, chữ ký, biến môi trường, công cụ kịch bản test riêng và hướng dẫn thay provider ở [PAYMENTS.md](PAYMENTS.md). Chưa kết nối cổng thu tiền thật. Không thu dữ liệu thẻ/OTP/ngân hàng và không phát hành hóa đơn VAT; UI cung cấp biên nhận/xác nhận thanh toán.

### Trip Planner

| Method | URL | Input/query | Quyền |
|---|---|---|---|
| POST | /api/trips | title, startDate, endDate; description, destinationId, estimatedBudget, currency, status tùy chọn | User; 201, tự tạo ngày + OWNER |
| GET | /api/trips | page, limit | User; danh sách mình là thành viên |
| GET | /api/trips/:id | Không | Trip member |
| PATCH | /api/trips/:id | Ít nhất một trường như khi tạo | OWNER/EDITOR |
| DELETE | /api/trips/:id | Không | OWNER |
| POST | /api/trips/:id/days | date; note tùy chọn | OWNER/EDITOR; 201 |
| PATCH | /api/trips/:id/days/:dayId | note (string hoặc null) | OWNER/EDITOR |
| DELETE | /api/trips/:id/days/:dayId | Không | OWNER/EDITOR |
| POST | /api/trips/:id/days/:dayId/items | title; placeId, note, startTime, endTime, sortOrder, estimatedCost, actualCost tùy chọn | OWNER/EDITOR; 201 |
| PATCH | /api/trips/:id/items/:itemId | Ít nhất một trường của item | OWNER/EDITOR |
| DELETE | /api/trips/:id/items/:itemId | Không | OWNER/EDITOR |
| PATCH | /api/trips/:id/items/reorder | dayId, itemIds | OWNER/EDITOR |
| GET | /api/trips/:id/members | Không | Trip member |
| POST | /api/trips/:id/members | userId, role=EDITOR/VIEWER | OWNER; 201; upsert để đổi vai trò |
| DELETE | /api/trips/:id/members/:userId | Không | OWNER; không xóa OWNER |
| GET | /api/trips/:id/budget | Không | Trip member |
| POST | /api/trips/:id/bookings | bookingId | OWNER/EDITOR, chỉ booking của bản thân; 201 |
| DELETE | /api/trips/:id/bookings/:bookingId | Không | OWNER/EDITOR, chỉ booking của bản thân |

title 1–150 ký tự, note/description tối đa 5000. Trip gồm 1–90 ngày; estimatedBudget mặc định "0", status DRAFT (hoặc PLANNED/COMPLETED), currency VND. Tạo ngày phải trong khoảng trip và không trùng. PATCH ngày chỉ sửa note. Item có thể không có placeId; nếu gửi phải tồn tại places. estimatedCost mặc định "0"; actualCost nullable, giờ nullable theo cặp; sortOrder nguyên không âm. Tối đa 500 hoạt động/ngày. Reorder cần đúng toàn bộ ID của ngày, không trùng/thiếu/thuộc ngày khác. PATCH không reset trường không gửi.

Xóa trip cascade ngày, hoạt động, thành viên và link; không xóa booking/catalog. EDITOR không quản lý thành viên/xóa trip; VIEWER không ghi dữ liệu. Không tự đổi OWNER. User không là thành viên nhận 403, ID không tồn tại 404, ngày/quan hệ xung đột 409, schema input sai 400, thiếu session 401.

Ví dụ tạo: `{"title":"Huế 3 ngày","startDate":"2026-11-09","endDate":"2026-11-11","estimatedBudget":"5000000"}`. Thêm hoạt động: `{"placeId":151,"title":"Tham quan","startTime":"09:00","endTime":"11:00","estimatedCost":"200000","note":"Mang theo vé"}`. Reorder: `{"dayId":1,"itemIds":[3,1,2]}`.

Budget trả currency, budget, estimatedCost, actualCost, missingActualCosts, remainingBudget, overBudget, linkedBookingAmount, linkedBookingAmountIncludedInEstimatedCost=false. Giá trị lấy từ MySQL, không sinh ngẫu nhiên; tiền booking liên kết báo riêng để tránh tính trùng với activity cost. Link yêu cầu đơn chưa hủy, cùng tiền tệ và thời gian phù hợp trip.

### Admin

Tất cả các route sau yêu cầu ADMIN ACTIVE và session. Mutation còn yêu cầu CSRF như trên. Lỗi chuẩn 400/401/403/404/409/500; route tạo trả 201, đọc/sửa/xóa trả 200.

| Method | URL | Input/query và kết quả |
|---|---|---|
| GET | /api/admin/dashboard | Tổng users/bookings, nhóm booking theo status, payment theo status/currency từ MySQL |
| GET | /api/admin/users | page, limit; hồ sơ an toàn, không hash |
| PATCH | /api/admin/users/:id | status=ACTIVE/DISABLED; không đổi ADMIN, không tự khóa mình; DISABLED thu hồi sessions |
| GET | /api/admin/bookings | page, limit; tất cả đơn |
| PATCH | /api/admin/bookings/:id/status | status=CONFIRMED/CANCELLED/COMPLETED, note 1–500 |
| PATCH | /api/admin/bookings/:id/payments/status | Quy trình thu/hoàn tiền nêu trên |

CRUD tài nguyên:

| Collection | GET filter | Tạo/cập nhật | DELETE |
|---|---|---|---|
| /api/admin/room-rates | parentId=roomTypeId | PUT collection: roomTypeId, date, price, currency?; upsert theo phòng/ngày | /:id |
| /api/admin/room-inventory | parentId=roomTypeId | PUT collection: roomTypeId, date, totalRooms; upsert theo phòng/ngày | /:id, chỉ reserved=0 |
| /api/admin/restaurant-tables | parentId=restaurantId | POST collection: restaurantId, tableCode, capacity, status?; PATCH /:id với đủ trường | /:id, chưa có lịch sử reservation |
| /api/admin/restaurant-schedules | parentId=restaurantId | PUT collection: restaurantId, weekday, openMinute, closeMinute, maxDuration | /:id, không ảnh hưởng reservation ACTIVE |
| /api/admin/ticket-types | parentId=attractionId | POST collection: attractionId, name, description?, price, currency?, status?; PATCH /:id với đủ trường | /:id, chưa có inventory/booking |
| /api/admin/ticket-inventory | parentId=ticketTypeId | PUT collection: ticketTypeId, date, totalQuantity | /:id, chỉ reserved=0 |

GET mọi collection nhận page/limit; parentId tùy chọn. PUT định danh bằng cặp resource/date (schedule theo weekday) để tạo/sửa idempotent. POST table/ticket trùng natural key trả bản ghi cũ, không ghi đè; muốn sửa dùng PATCH /:id. TableCode 1–50, ticketName 1–120, capacity 1–1000, totalRooms/totalQuantity 0–1.000.000, ACTIVE/INACTIVE. Weekday 0–6, openMinute 0–1439, closeMinute 1–1440, open < close, maxDuration 1–1440. Currency mặc định VND. Total không thấp hơn reserved; không nhận reserved từ client. Không chuyển bàn/loại vé sang địa điểm khác.

Ví dụ cấu hình phòng: `PUT /api/admin/room-rates` body `{"roomTypeId":1,"date":"2026-11-09","price":"1000000","currency":"VND"}`; tiếp theo `PUT /api/admin/room-inventory` body `{"roomTypeId":1,"date":"2026-11-09","totalRooms":2}`. Availability chỉ khả dụng khi mọi đêm đủ cả hai bản ghi. Tồn/giá vé tương tự theo ticketTypeId. Không sửa trực tiếp booking_items hoặc payment.amount qua Admin API.

## Homepage V3 — 2026-11-03

### GET /api/users/me

Bổ sung GET bên cạnh PATCH, dùng cùng `meGet` và session/authorization của `/api/auth/me`. Không trả password/token. Không thay đổi PATCH whitelist.

### GET /api/trips/suggestions

Public, chỉ đọc: trả tối đa 100 destinations có places, gồm `{id,name}`, sắp xếp theo tên. Không ghi database. Danh sách thực tế hiện nhỏ hơn giới hạn.

### POST /api/trips/suggestions

Public nhưng vẫn bắt buộc Origin và `X-TripMate-CSRF: 1`. Strict JSON:

- `destinationId`: ID thật.
- `startDate`, `endDate`: ngày Việt Nam, không quá khứ, 1–14 ngày bao gồm hai đầu.
- `interests`: tối đa 6 giá trị: Ẩm thực, Biển, Thiên nhiên, Văn hóa, Lịch sử, Nghỉ dưỡng.
- `style`: Thư giãn / Cân bằng / Năng động.
- `group`: Một mình / Cặp đôi / Gia đình / Bạn bè.
- `adults` 1–100, `children` 0–100 (số nguyên).
- `budget`: chuỗi tiền VND theo money schema; `requirements` tối đa 1000 và `description` tối đa 2000 ký tự.

Trả `{source:"TRIPMATE",destination,days,warnings,totalKnownCost,missingPrices}`. Mỗi item có `placeId,title,note,startTime,endTime,estimatedCost`; giá chưa biết là null. Query tối đa 40 địa điểm mỗi loại (120 tổng), không N+1. Khớp sở thích bằng tên/code danh mục có thật; nhịp đi quyết định 1/2/3 điểm tham quan/ngày; bổ sung nhà hàng và một khách sạn ngày đầu khi phù hợp. Không lặp places. Hạn chế dữ liệu được trả trong warnings.

Ước tính vé lấy từ `ticket_types` ACTIVE/VND, chọn giá nhỏ nhất đã cấu hình, nhân số người và ghi rõ giả định mọi người cùng loại vé. Đây không phải xác nhận loại vé phù hợp, tồn kho hoặc giá giao dịch. Giá có thể là cấu hình demo đồ án. Ưu tiên trong nhóm cùng độ phù hợp sở thích những vé có dự toán trong phần ngân sách hoạt động. Phòng/ăn uống/di chuyển chưa có dự toán tự động; không sử dụng giá crawler làm giá booking. Người dùng có thể bổ sung dự toán riêng.

### POST /api/trips — mở rộng tương thích

Body cũ vẫn được hỗ trợ. Body lịch trình mới gồm các trường trip cũ, `destinationId` bắt buộc, `requestId` UUID và `itinerary`:

```json
{
  "requestId": "UUID tạo một lần cho lần lưu",
  "title": "Chuyến đi Huế",
  "destinationId": 1,
  "startDate": "2027-01-01",
  "endDate": "2027-01-01",
  "estimatedBudget": "4000000",
  "itinerary": [{
    "date": "2027-01-01",
    "items": [{
      "placeId": 1,
      "title": "Hoạt động do người dùng xác nhận",
      "note": "Ghi chú",
      "startTime": "09:00",
      "endTime": "11:00",
      "estimatedCost": null
    }]
  }]
}
```

ID trong ví dụ chỉ minh họa cấu trúc, phải thuộc destination thật khi gọi. Strict validation: đủ ngày và đúng thứ tự, tối đa 14 ngày × 5 hoạt động, ít nhất một hoạt động, giờ kết thúc sau bắt đầu, tiền hợp lệ, mọi place tồn tại và thuộc destination. Lưu DRAFT, membership OWNER, ngày và hoạt động trong một transaction; không tạo booking/giữ tồn.

Idempotency không đổi schema: khóa row user, tìm receipt theo owner trong dòng đầu description (`[TripMate-request:UUID:SHA256]`). Cùng request/body trả trip cũ; cùng request khác body trả 409. PATCH description bảo toàn receipt. Client khóa chỉnh sửa nếu kết quả lưu chưa xác định và dùng lại đúng body/requestId khi thử lại. Receipt tồn tại cùng trip; xóa trip cũng xóa receipt. Không dùng lại requestId cho chuyến đi mới.

`trip_items.estimated_cost` hiện không nullable. Với giá thiếu, lưu 0 kèm ghi chú rõ **chưa có dự toán**, không gọi là miễn phí. Giao diện wizard giữ null và báo số mục chưa có giá; tổng là phần đã có dự toán, chưa phải tổng đầy đủ chuyến đi. API budget cũ vẫn cộng giá trị cột; đọc kèm ghi chú khi sử dụng với lịch trình này.
