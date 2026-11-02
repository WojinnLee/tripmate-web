# ERD TripMate

Sơ đồ sinh từ các model và quan hệ trong `prisma/schema.prisma`. `|o` ở phía cha thể hiện FK nullable. Các bảng nối place_amenities, trip_members và trip_bookings biểu diễn quan hệ N–N.

```mermaid
erDiagram
    direction TB
    amenities {
        Int id PK
        String code UK
        String name UK
    }
    attraction_categories {
        Int id PK
        String code UK
    }
    attraction_details {
        Int place_id PK,FK
        String kind FK
        Int category_id FK
    }
    data_quality_issues {
        Int id PK
        Int place_id FK
    }
    data_sources {
        Int id PK
        String code UK
    }
    destinations {
        Int id PK
        String slug UK
    }
    hotel_details {
        Int place_id PK,FK
        String kind FK
    }
    place_amenities {
        Int place_id PK,FK
        Int amenity_id PK,FK
    }
    place_contacts {
        Int id PK
        Int place_id FK
    }
    place_images {
        Int id PK
        Int place_id FK
        Int sort_order
    }
    places {
        Int id PK
        Int source_id FK
        String kind
        Int destination_id FK
        String slug UK
    }
    restaurant_details {
        Int place_id PK,FK
        String kind FK
    }
    room_images {
        Int id PK
        Int room_type_id FK
        Int sort_order
    }
    room_types {
        Int id PK
        Int hotel_id FK
        String slug UK
    }
    users {
        Int id PK
        String email UK
        UserRole role
        UserStatus status
    }
    user_sessions {
        Int id PK
        Int user_id FK
        String token_hash UK
    }
    auth_rate_limits {
        String key PK
    }
    room_inventory {
        Int id PK
        Int room_type_id FK
        DateTime inventory_date
        Int total_rooms
        Int reserved_rooms
    }
    room_rates {
        Int id PK
        Int room_type_id FK
        DateTime rate_date
        Decimal price
    }
    restaurant_tables {
        Int id PK
        Int restaurant_id FK
        ResourceStatus status
    }
    restaurant_schedules {
        Int id PK
        Int restaurant_id FK
    }
    ticket_types {
        Int id PK
        Int attraction_id FK
        Decimal price
        ResourceStatus status
    }
    ticket_inventory {
        Int id PK
        Int ticket_type_id FK
        DateTime inventory_date
        Int total_quantity
        Int reserved_quantity
    }
    bookings {
        Int id PK
        String booking_code UK
        Int user_id FK
        BookingStatus status
        Decimal total_amount
    }
    booking_items {
        Int id PK
        Int booking_id FK
        Int place_id FK
        Int room_type_id FK
        Int ticket_type_id FK
        DateTime start_date
        DateTime end_date
        Decimal subtotal
    }
    restaurant_reservations {
        Int id PK
        Int booking_item_id FK,UK
        Int table_id FK
        Int start_minute
        Int end_minute
        ReservationStatus status
    }
    booking_status_history {
        Int id PK
        Int booking_id FK
        Int changed_by FK
    }
    payments {
        Int id PK
        Int booking_id FK,UK
        Decimal amount
        PaymentStatus status
        String transaction_reference UK
    }
    payment_status_history {
        Int id PK
        Int payment_id FK
        Int changed_by FK
    }
    trips {
        Int id PK
        Int owner_id FK
        Int destination_id FK
        DateTime start_date
        DateTime end_date
        Decimal estimated_budget
        TripStatus status
    }
    trip_members {
        Int trip_id PK,FK
        Int user_id PK,FK
        TripRole role
    }
    trip_days {
        Int id PK
        Int trip_id FK
    }
    trip_items {
        Int id PK
        Int trip_day_id FK
        Int place_id FK
        Int start_minute
        Int end_minute
        Int sort_order
        Decimal estimated_cost
    }
    trip_bookings {
        Int trip_id PK,FK
        Int booking_id PK,FK
    }
    places ||--o| attraction_details : "place_id, kind"
    attraction_categories ||--o{ attraction_details : "category_id"
    places ||--o{ data_quality_issues : "place_id"
    places ||--o| hotel_details : "place_id, kind"
    places ||--o{ place_amenities : "place_id"
    amenities ||--o{ place_amenities : "amenity_id"
    places ||--o{ place_contacts : "place_id"
    places ||--o{ place_images : "place_id"
    data_sources ||--o{ places : "source_id"
    destinations |o--o{ places : "destination_id"
    places ||--o| restaurant_details : "place_id, kind"
    room_types ||--o{ room_images : "room_type_id"
    hotel_details ||--o{ room_types : "hotel_id"
    users ||--o{ user_sessions : "user_id"
    room_types ||--o{ room_inventory : "room_type_id"
    room_types ||--o{ room_rates : "room_type_id"
    restaurant_details ||--o{ restaurant_tables : "restaurant_id"
    restaurant_details ||--o{ restaurant_schedules : "restaurant_id"
    attraction_details ||--o{ ticket_types : "attraction_id"
    ticket_types ||--o{ ticket_inventory : "ticket_type_id"
    users ||--o{ bookings : "user_id"
    bookings ||--o{ booking_items : "booking_id"
    places ||--o{ booking_items : "place_id"
    room_types |o--o{ booking_items : "room_type_id"
    ticket_types |o--o{ booking_items : "ticket_type_id"
    booking_items ||--o| restaurant_reservations : "booking_item_id"
    restaurant_tables ||--o{ restaurant_reservations : "table_id"
    bookings ||--o{ booking_status_history : "booking_id"
    users ||--o{ booking_status_history : "changed_by"
    bookings ||--o| payments : "booking_id"
    payments ||--o{ payment_status_history : "payment_id"
    users ||--o{ payment_status_history : "changed_by"
    users ||--o{ trips : "owner_id"
    destinations |o--o{ trips : "destination_id"
    trips ||--o{ trip_members : "trip_id"
    users ||--o{ trip_members : "user_id"
    trips ||--o{ trip_days : "trip_id"
    trip_days ||--o{ trip_items : "trip_day_id"
    places |o--o{ trip_items : "place_id"
    trips ||--o{ trip_bookings : "trip_id"
    bookings ||--o{ trip_bookings : "booking_id"
```

Các cột hiển thị tập trung vào PK/FK/unique và nghiệp vụ; bảng mô tả cột đầy đủ, kiểu MySQL, nullability và quy tắc xóa/cập nhật ở [DATABASE.md](DATABASE.md). CHECK không thay thế kiểm tra liên bảng trong transaction.
