# Database TripMate Phase 2

Ngày xác minh: 02/11/2026 (Asia/Saigon). MySQL 8.4.13, Prisma 7.10.1.

Có **14 bảng V1 + 20 bảng nghiệp vụ = 34 bảng ứng dụng**; `_prisma_migrations` là bảng quản lý migration, không tính vào 34 bảng.

14 bảng V1 được giữ nguyên dữ liệu, PK và FK. Chỉ thêm ba unique index ghép dư thừa theo yêu cầu quan hệ 1–1 của Prisma; `place_id` đã là PK nên không tăng hạn chế dữ liệu. Migration thứ ba bảo toàn index FK có tên rõ ràng vì MySQL có thể tự bỏ index ngầm khi có unique tương đương.

## Quy ước và ràng buộc

- ID là INT; các FK mới dùng ON UPDATE NO ACTION. FK tới dữ liệu giao dịch/catalog dùng RESTRICT; xóa session theo user và dữ liệu planner theo trip dùng CASCADE. Không xóa booking/payment/history qua API.
- Tiền dùng DECIMAL(14,2), API biểu diễn bằng chuỗi, chỉ hỗ trợ VND trong giai đoạn này. Không suy diễn giá null thành 0.
- DATE là ngày lịch; DATETIME(3) lưu UTC. Giờ đặt bàn/hoạt động lưu số phút 0–1440 theo Asia/Ho_Chi_Minh. Thứ 0=Chủ nhật.
- CHECK trong SQL migration chặn giá/tồn kho/chi phí âm, reserved > total, thời gian sai và tổ hợp loại booking item sai. Prisma không biểu diễn CHECK; không thay migration bằng db push.
- Các kiểm tra liên bảng như room thuộc hotel, ticket thuộc attraction, sức chứa, khoảng thời gian bàn, ngày nằm trong trip và quyền thành viên được thực hiện trong service transaction.
- Booking và payment lưu snapshot bất biến; sửa giá danh mục không viết lại lịch sử. Tồn đã dùng trong booking COMPLETED vẫn được tính reserved, vì không được bán lại sức chứa của ngày đã qua.

## Các bảng và cột

### `amenities`

Danh mục tiện nghi V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| code | `String` | UNIQUE |
| name | `String` / `VarChar(255)` | UNIQUE |


### `attraction_categories`

Nhóm điểm tham quan V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| code | `String` / `VarChar(50)` | UNIQUE |
| name | `String` / `VarChar(255)` |  |


### `attraction_details`

Chi tiết điểm tham quan V1; giá tham khảo không dùng làm giá giao dịch

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| place_id | `Int` | PK, FK |
| kind | `String` / `VarChar(20)` | FK |
| category_id | `Int` | FK |
| original_category | `String?` / `VarChar(100)` | NULL |
| ticket_price | `Decimal?` / `Decimal(14, 2)` | NULL |
| currency | `String?` / `Char(3)` | NULL |
| price_is_demo | `Boolean` |  |
| wikidata_id | `String?` / `VarChar(30)` | NULL |

Khóa/chỉ mục ghép:

- `@@index([place_id, kind], map: "fk_attraction_details_1")`
- `@@index([category_id], map: "fk_attraction_details_2")`
- `@@unique([place_id, kind])`

- FK `(place_id, kind)` → `places(id, kind)`; DELETE NoAction, UPDATE NoAction.
- FK `(category_id)` → `attraction_categories(id)`; DELETE NoAction, UPDATE NoAction.

### `data_quality_issues`

Vấn đề chất lượng dữ liệu crawl V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| place_id | `Int` | FK |
| field_path | `String` / `VarChar(255)` |  |
| code | `String` / `VarChar(80)` |  |
| severity | `String` / `VarChar(10)` |  |
| message | `String` / `Text` |  |
| raw_value | `Json?` | NULL |

Khóa/chỉ mục ghép:

- `@@index([code], map: "ix_data_quality_issues_1")`
- `@@index([place_id, severity], map: "ix_data_quality_issues_2")`

- FK `(place_id)` → `places(id)`; DELETE NoAction, UPDATE NoAction.

### `data_sources`

Nguồn dữ liệu V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| code | `String` / `VarChar(50)` | UNIQUE |
| name | `String` / `VarChar(255)` |  |
| base_url | `String` / `Text` |  |
| attribution | `String?` / `Text` | NULL |


### `destinations`

Khu vực/điểm đến V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| name | `String` / `VarChar(255)` |  |
| slug | `String` | UNIQUE |


### `hotel_details`

Chi tiết khách sạn V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| place_id | `Int` | PK, FK |
| kind | `String` / `VarChar(20)` | FK |
| star_rating | `Int?` | NULL |
| check_in_time | `DateTime?` / `Time(0)` | NULL |
| check_out_time | `DateTime?` / `Time(0)` | NULL |
| total_room_count | `Int?` | NULL |
| floor_count | `Int?` | NULL |

Khóa/chỉ mục ghép:

- `@@index([place_id, kind], map: "fk_hotel_details_1")`
- `@@unique([place_id, kind])`

- FK `(place_id, kind)` → `places(id, kind)`; DELETE NoAction, UPDATE NoAction.

### `place_amenities`

Liên kết N–N địa điểm và tiện nghi V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| place_id | `Int` | PK, FK |
| amenity_id | `Int` | PK, FK |

Khóa/chỉ mục ghép:

- `@@id([place_id, amenity_id])`
- `@@index([amenity_id], map: "fk_place_amenities_2")`

- FK `(place_id)` → `places(id)`; DELETE NoAction, UPDATE NoAction.
- FK `(amenity_id)` → `amenities(id)`; DELETE NoAction, UPDATE NoAction.

### `place_contacts`

Thông tin liên hệ V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| place_id | `Int` | FK |
| contact_type | `String` / `VarChar(10)` |  |
| value | `String` / `VarChar(254)` |  |
| display_value | `String` / `VarChar(254)` |  |

Khóa/chỉ mục ghép:

- `@@unique([place_id, contact_type, value], map: "uq_place_contacts_1")`

- FK `(place_id)` → `places(id)`; DELETE NoAction, UPDATE NoAction.

### `place_images`

Ảnh địa điểm V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| place_id | `Int` | FK |
| url | `String` / `Text` |  |
| url_hash | `String` / `Char(64)` |  |
| storage_type | `String` / `VarChar(10)` |  |
| is_default | `Boolean` |  |
| sort_order | `Int` |  |

Khóa/chỉ mục ghép:

- `@@unique([place_id, url_hash], map: "uq_place_images_1")`
- `@@unique([place_id, sort_order], map: "uq_place_images_2")`

- FK `(place_id)` → `places(id)`; DELETE NoAction, UPDATE NoAction.

### `places`

250 địa điểm gốc V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| source_id | `Int` | FK |
| external_id | `String` / `VarChar(128)` |  |
| kind | `String` / `VarChar(20)` |  |
| destination_id | `Int?` | FK, NULL |
| destination_origin | `String` / `VarChar(30)` |  |
| name | `String` / `VarChar(255)` |  |
| slug | `String` | UNIQUE |
| description | `String?` / `Text` | NULL |
| description_origin | `String` / `VarChar(20)` |  |
| description_is_generated | `Boolean` |  |
| address_full | `String?` / `Text` | NULL |
| address_is_fallback | `Boolean` |  |
| city_raw | `String?` / `VarChar(255)` | NULL |
| province_raw | `String?` / `VarChar(255)` | NULL |
| district_raw | `String?` / `VarChar(255)` | NULL |
| latitude | `Decimal?` / `Decimal(10, 7)` | NULL |
| longitude | `Decimal?` / `Decimal(10, 7)` | NULL |
| website | `String?` / `Text` | NULL |
| opening_hours | `String?` / `Text` | NULL |
| opening_hours_format | `String?` / `VarChar(20)` | NULL |
| opening_hours_origin | `String` / `VarChar(20)` |  |
| opening_hours_is_demo | `Boolean` |  |
| source_rating | `Decimal?` / `Decimal(5, 2)` | NULL |
| source_rating_scale | `Decimal?` / `Decimal(5, 2)` | NULL |
| source_review_count | `Int?` | NULL |
| source_url | `String` / `Text` |  |
| crawled_at | `DateTime` |  |

Khóa/chỉ mục ghép:

- `@@unique([source_id, kind, external_id], map: "uq_places_2")`
- `@@unique([id, kind], map: "uq_places_3")`
- `@@index([destination_id], map: "fk_places_2")`
- `@@index([kind, destination_id], map: "ix_places_1")`
- `@@index([name], map: "ix_places_2")`

- FK `(source_id)` → `data_sources(id)`; DELETE NoAction, UPDATE NoAction.
- FK `(destination_id)` → `destinations(id)`; DELETE NoAction, UPDATE NoAction.

### `restaurant_details`

Chi tiết nhà hàng V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| place_id | `Int` | PK, FK |
| kind | `String` / `VarChar(20)` | FK |
| cuisine_text | `String?` / `VarChar(255)` | NULL |
| average_cost_per_person | `Decimal?` / `Decimal(14, 2)` | NULL |
| currency | `String?` / `Char(3)` | NULL |

Khóa/chỉ mục ghép:

- `@@index([place_id, kind], map: "fk_restaurant_details_1")`
- `@@unique([place_id, kind])`

- FK `(place_id, kind)` → `places(id, kind)`; DELETE NoAction, UPDATE NoAction.

### `room_images`

Ảnh loại phòng V1

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| room_type_id | `Int` | FK |
| url | `String` / `Text` |  |
| url_hash | `String` / `Char(64)` |  |
| storage_type | `String` / `VarChar(10)` |  |
| is_default | `Boolean` |  |
| sort_order | `Int` |  |

Khóa/chỉ mục ghép:

- `@@unique([room_type_id, url_hash], map: "uq_room_images_1")`
- `@@unique([room_type_id, sort_order], map: "uq_room_images_2")`

- FK `(room_type_id)` → `room_types(id)`; DELETE NoAction, UPDATE NoAction.

### `room_types`

Loại phòng V1 được tái sử dụng

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| hotel_id | `Int` | FK |
| external_id | `String?` / `VarChar(128)` | NULL |
| name | `String` / `VarChar(255)` |  |
| slug | `String` | UNIQUE |
| area_m2 | `Decimal?` / `Decimal(10, 2)` | NULL |
| max_adults | `Int?` | NULL |
| max_children | `Int?` | NULL |
| bed_type | `String?` / `VarChar(255)` | NULL |
| view | `String?` / `VarChar(255)` | NULL |
| reference_price | `Decimal?` / `Decimal(14, 2)` | NULL |
| currency | `String?` / `Char(3)` | NULL |
| price_is_demo | `Boolean` |  |

Khóa/chỉ mục ghép:

- `@@unique([hotel_id, name], map: "uq_room_types_2")`

- FK `(hotel_id)` → `hotel_details(place_id)`; DELETE NoAction, UPDATE NoAction.

### `users`

Tài khoản USER/ADMIN, email chuẩn hóa, mật khẩu Argon2id

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| email | `String` / `VarChar(254)` | UNIQUE |
| password_hash | `String` / `VarChar(255)` |  |
| full_name | `String` / `VarChar(120)` |  |
| phone | `String?` / `VarChar(30)` | NULL |
| avatar_url | `String?` / `VarChar(2048)` | NULL |
| role | `UserRole` | default USER |
| status | `UserStatus` | default ACTIVE |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@index([role, status])`


### `user_sessions`

Session MySQL có thời hạn, chỉ lưu SHA-256 token

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| user_id | `Int` | FK |
| token_hash | `String` / `Char(64)` | UNIQUE |
| expires_at | `DateTime` / `DateTime(3)` |  |
| created_at | `DateTime` / `DateTime(3)` | default now() |

Khóa/chỉ mục ghép:

- `@@index([user_id])`
- `@@index([expires_at])`

- FK `(user_id)` → `users(id)`; DELETE Cascade, UPDATE NoAction.

### `auth_rate_limits`

Bộ đếm chống brute-force theo cửa sổ thời gian lưu MySQL

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| key | `String` / `Char(64)` | PK |
| attempts | `Int` |  |
| expires_at | `DateTime` / `DateTime(3)` |  |

Khóa/chỉ mục ghép:

- `@@index([expires_at])`


### `room_inventory`

Tổng phòng và số đã giữ theo loại phòng/ngày

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| room_type_id | `Int` | FK |
| inventory_date | `DateTime` / `Date` |  |
| total_rooms | `Int` |  |
| reserved_rooms | `Int` | default 0 |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@unique([room_type_id, inventory_date])`

- FK `(room_type_id)` → `room_types(id)`; DELETE Restrict, UPDATE NoAction.

### `room_rates`

Giá cấu hình theo loại phòng/ngày, Decimal(14,2)

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| room_type_id | `Int` | FK |
| rate_date | `DateTime` / `Date` |  |
| price | `Decimal` / `Decimal(14, 2)` |  |
| currency | `String` / `Char(3)` | default "VND" |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@unique([room_type_id, rate_date])`

- FK `(room_type_id)` → `room_types(id)`; DELETE Restrict, UPDATE NoAction.

### `restaurant_tables`

Bàn, sức chứa và trạng thái hoạt động

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| restaurant_id | `Int` | FK |
| table_code | `String` / `VarChar(50)` |  |
| capacity | `Int` |  |
| status | `ResourceStatus` | default ACTIVE |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@unique([restaurant_id, table_code])`
- `@@index([restaurant_id, status, capacity])`

- FK `(restaurant_id)` → `restaurant_details(place_id)`; DELETE Restrict, UPDATE NoAction.

### `restaurant_schedules`

Một khung giờ theo thứ trong tuần, phút theo giờ Việt Nam

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| restaurant_id | `Int` | FK |
| weekday | `Int` |  |
| open_minute | `Int` |  |
| close_minute | `Int` |  |
| max_duration | `Int` | default 120 |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@unique([restaurant_id, weekday])`

- FK `(restaurant_id)` → `restaurant_details(place_id)`; DELETE Restrict, UPDATE NoAction.

### `ticket_types`

Loại vé, giá cấu hình và trạng thái bán

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| attraction_id | `Int` | FK |
| name | `String` / `VarChar(120)` |  |
| description | `String?` / `Text` | NULL |
| price | `Decimal` / `Decimal(14, 2)` |  |
| currency | `String` / `Char(3)` | default "VND" |
| status | `ResourceStatus` | default ACTIVE |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@unique([attraction_id, name])`
- `@@index([attraction_id, status])`

- FK `(attraction_id)` → `attraction_details(place_id)`; DELETE Restrict, UPDATE NoAction.

### `ticket_inventory`

Tổng vé và số đã giữ theo loại vé/ngày

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| ticket_type_id | `Int` | FK |
| inventory_date | `DateTime` / `Date` |  |
| total_quantity | `Int` |  |
| reserved_quantity | `Int` | default 0 |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@unique([ticket_type_id, inventory_date])`

- FK `(ticket_type_id)` → `ticket_types(id)`; DELETE Restrict, UPDATE NoAction.

### `bookings`

Đơn nhiều dịch vụ, tổng tiền do server tính, khóa chống gửi lặp

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| booking_code | `String` / `VarChar(40)` | UNIQUE |
| user_id | `Int` | FK |
| idempotency_key | `String` / `VarChar(100)` |  |
| request_hash | `String` / `Char(64)` |  |
| status | `BookingStatus` | default PENDING |
| total_amount | `Decimal` / `Decimal(14, 2)` |  |
| currency | `String` / `Char(3)` | default "VND" |
| contact_name | `String` / `VarChar(120)` |  |
| contact_email | `String` / `VarChar(254)` |  |
| contact_phone | `String` / `VarChar(30)` |  |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@unique([user_id, idempotency_key])`
- `@@index([user_id, created_at])`
- `@@index([status, created_at])`

- FK `(user_id)` → `users(id)`; DELETE Restrict, UPDATE NoAction.

### `booking_items`

Dịch vụ giao dịch và snapshot tên/giá lúc đặt

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| booking_id | `Int` | FK |
| place_id | `Int` | FK |
| room_type_id | `Int?` | FK, NULL |
| ticket_type_id | `Int?` | FK, NULL |
| service_type | `ServiceType` |  |
| service_name | `String` / `VarChar(255)` |  |
| option_name | `String?` / `VarChar(255)` | NULL |
| start_date | `DateTime` / `Date` |  |
| end_date | `DateTime` / `Date` |  |
| quantity | `Int` |  |
| unit_price | `Decimal` / `Decimal(14, 2)` |  |
| subtotal | `Decimal` / `Decimal(14, 2)` |  |
| pricing_snapshot | `Json` |  |

Khóa/chỉ mục ghép:

- `@@index([booking_id])`
- `@@index([place_id])`
- `@@index([room_type_id])`
- `@@index([ticket_type_id])`

- FK `(booking_id)` → `bookings(id)`; DELETE Restrict, UPDATE NoAction.
- FK `(place_id)` → `places(id)`; DELETE Restrict, UPDATE NoAction.
- FK `(room_type_id)` → `room_types(id)`; DELETE Restrict, UPDATE NoAction.
- FK `(ticket_type_id)` → `ticket_types(id)`; DELETE Restrict, UPDATE NoAction.

### `restaurant_reservations`

Khoảng giữ bàn của một booking item

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| booking_item_id | `Int` | FK, UNIQUE |
| table_id | `Int` | FK |
| reservation_date | `DateTime` / `Date` |  |
| start_minute | `Int` |  |
| end_minute | `Int` |  |
| guest_count | `Int` |  |
| status | `ReservationStatus` | default ACTIVE |

Khóa/chỉ mục ghép:

- `@@index([table_id, reservation_date, status, start_minute, end_minute])`

- FK `(booking_item_id)` → `booking_items(id)`; DELETE Restrict, UPDATE NoAction.
- FK `(table_id)` → `restaurant_tables(id)`; DELETE Restrict, UPDATE NoAction.

### `booking_status_history`

Lịch sử chuyển trạng thái đơn, actor và ghi chú

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| booking_id | `Int` | FK |
| old_status | `BookingStatus?` | NULL |
| new_status | `BookingStatus` |  |
| changed_by | `Int` | FK |
| note | `String?` / `VarChar(500)` | NULL |
| created_at | `DateTime` / `DateTime(3)` | default now() |

Khóa/chỉ mục ghép:

- `@@index([booking_id, created_at])`
- `@@index([changed_by])`

- FK `(booking_id)` → `bookings(id)`; DELETE Restrict, UPDATE NoAction.
- FK `(changed_by)` → `users(id)`; DELETE Restrict, UPDATE NoAction.

### `payments`

Một thanh toán toàn bộ số tiền cho mỗi booking

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| booking_id | `Int` | FK, UNIQUE |
| amount | `Decimal` / `Decimal(14, 2)` |  |
| currency | `String` / `Char(3)` |  |
| payment_method | `PaymentMethod` |  |
| status | `PaymentStatus` | default PENDING |
| transaction_reference | `String?` / `VarChar(100)` | UNIQUE, NULL |
| paid_at | `DateTime?` / `DateTime(3)` | NULL |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

- FK `(booking_id)` → `bookings(id)`; DELETE Restrict, UPDATE NoAction.

### `payment_status_history`

Lịch sử xác nhận thu/hoàn tiền có actor

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| payment_id | `Int` | FK |
| old_status | `PaymentStatus?` | NULL |
| new_status | `PaymentStatus` |  |
| changed_by | `Int` | FK |
| note | `String` / `VarChar(500)` |  |
| created_at | `DateTime` / `DateTime(3)` | default now() |

Khóa/chỉ mục ghép:

- `@@index([payment_id, created_at])`
- `@@index([changed_by])`

- FK `(payment_id)` → `payments(id)`; DELETE Restrict, UPDATE NoAction.
- FK `(changed_by)` → `users(id)`; DELETE Restrict, UPDATE NoAction.

### `trips`

Chuyến đi riêng tư, chủ sở hữu, khoảng ngày và ngân sách

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| owner_id | `Int` | FK |
| title | `String` / `VarChar(150)` |  |
| description | `String?` / `Text` | NULL |
| destination_id | `Int?` | FK, NULL |
| start_date | `DateTime` / `Date` |  |
| end_date | `DateTime` / `Date` |  |
| estimated_budget | `Decimal` / `Decimal(14, 2)` | default 0 |
| currency | `String` / `Char(3)` | default "VND" |
| status | `TripStatus` | default DRAFT |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@index([owner_id, created_at])`
- `@@index([destination_id])`

- FK `(owner_id)` → `users(id)`; DELETE Restrict, UPDATE NoAction.
- FK `(destination_id)` → `destinations(id)`; DELETE Restrict, UPDATE NoAction.

### `trip_members`

Liên kết N–N tài khoản/chuyến đi, OWNER/EDITOR/VIEWER

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| trip_id | `Int` | PK, FK |
| user_id | `Int` | PK, FK |
| role | `TripRole` |  |
| joined_at | `DateTime` / `DateTime(3)` | default now() |

Khóa/chỉ mục ghép:

- `@@id([trip_id, user_id])`
- `@@index([user_id])`

- FK `(trip_id)` → `trips(id)`; DELETE Cascade, UPDATE NoAction.
- FK `(user_id)` → `users(id)`; DELETE Restrict, UPDATE NoAction.

### `trip_days`

Ngày lịch trong khoảng chuyến đi; day_number theo ngày bắt đầu

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| trip_id | `Int` | FK |
| day_number | `Int` |  |
| trip_date | `DateTime` / `Date` |  |
| note | `String?` / `Text` | NULL |

Khóa/chỉ mục ghép:

- `@@unique([trip_id, day_number])`
- `@@unique([trip_id, trip_date])`

- FK `(trip_id)` → `trips(id)`; DELETE Cascade, UPDATE NoAction.

### `trip_items`

Hoạt động tùy chỉnh hoặc địa điểm V1, chi phí và thứ tự

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| id | `Int` | PK, default autoincrement() |
| trip_day_id | `Int` | FK |
| place_id | `Int?` | FK, NULL |
| title | `String` / `VarChar(150)` |  |
| note | `String?` / `Text` | NULL |
| start_minute | `Int?` | NULL |
| end_minute | `Int?` | NULL |
| sort_order | `Int` |  |
| estimated_cost | `Decimal` / `Decimal(14, 2)` | default 0 |
| actual_cost | `Decimal?` / `Decimal(14, 2)` | NULL |
| created_at | `DateTime` / `DateTime(3)` | default now() |
| updated_at | `DateTime` / `DateTime(3)` | Prisma @updatedAt |

Khóa/chỉ mục ghép:

- `@@index([trip_day_id, sort_order, id])`
- `@@index([place_id])`

- FK `(trip_day_id)` → `trip_days(id)`; DELETE Cascade, UPDATE NoAction.
- FK `(place_id)` → `places(id)`; DELETE Restrict, UPDATE NoAction.

### `trip_bookings`

Liên kết N–N chuyến đi và booking của thành viên

| Cột | Kiểu Prisma / MySQL | Ràng buộc |
|---|---|---|
| trip_id | `Int` | PK, FK |
| booking_id | `Int` | PK, FK |

Khóa/chỉ mục ghép:

- `@@id([trip_id, booking_id])`
- `@@index([booking_id])`

- FK `(trip_id)` → `trips(id)`; DELETE Cascade, UPDATE NoAction.
- FK `(booking_id)` → `bookings(id)`; DELETE Restrict, UPDATE NoAction.

## Migration và backup

- `0_v1_baseline`: DDL MySQL thực tế, gồm CHECK và ba FK ghép; trên database đã có V1 chỉ đánh dấu applied, không chạy lại CREATE.
- `202611020001_phase2_business`: thêm 20 bảng, FK, CHECK và ba unique index.
- `202611020002_preserve_detail_indexes`: chỉ tạo lại ba index FK nếu MySQL đã tự bỏ; giữ nguyên FK và dữ liệu.
- Cả ba migration đã được ghi nhận trên database chính `tripmate` và database test. Prisma diff sau cùng không có khác biệt.
- Backup toàn bộ nằm trong `backups/` (gitignore); metadata/checksum tại `.local/backup.json`. Bản sao đã được khôi phục vào MySQL test và so hash nội dung.
- So sánh SHA-256 từng bảng và số dòng trước/sau: 14 bảng V1 khớp hoàn toàn, places vẫn 250 (50/100/100).

## Dữ liệu cấu hình đồ án

Seed `--demo` tạo 30 ngày cho room_type đầu tiên (1.000.000 VND/đêm, tổng 2 phòng), một bàn DEMO-B01 sức chứa 4, lịch 09:00–22:00 tối đa 120 phút, một loại vé người lớn giá 100.000 VND/tổng 10 vé mỗi ngày. Đây là **dữ liệu nghiệp vụ minh họa được thiết lập cho đồ án**, không phải báo giá hoặc tồn kho nhà cung cấp. Seed không sửa giá crawl, không thay đổi 250 places, không tạo Admin, chạy lại không ghi đè cấu hình Admin.
