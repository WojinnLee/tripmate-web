-- Additive Phase 2. The three redundant detail unique indexes satisfy Prisma 1:1 compound relations; place_id is already a primary key.
-- CreateTable
CREATE TABLE `users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(254) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `full_name` VARCHAR(120) NOT NULL,
    `phone` VARCHAR(30) NULL,
    `avatar_url` VARCHAR(2048) NULL,
    `role` ENUM('USER', 'ADMIN') NOT NULL DEFAULT 'USER',
    `status` ENUM('ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    INDEX `users_role_status_idx`(`role`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `user_sessions_token_hash_key`(`token_hash`),
    INDEX `user_sessions_user_id_idx`(`user_id`),
    INDEX `user_sessions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_rate_limits` (
    `key` CHAR(64) NOT NULL,
    `attempts` INTEGER NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `auth_rate_limits_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`key`),
    CONSTRAINT `ck_auth_rate_limits` CHECK (attempts > 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `room_inventory` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `room_type_id` INTEGER NOT NULL,
    `inventory_date` DATE NOT NULL,
    `total_rooms` INTEGER NOT NULL,
    `reserved_rooms` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `room_inventory_room_type_id_inventory_date_key`(`room_type_id`, `inventory_date`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_room_inventory` CHECK (total_rooms >= 0 AND reserved_rooms >= 0 AND reserved_rooms <= total_rooms)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `room_rates` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `room_type_id` INTEGER NOT NULL,
    `rate_date` DATE NOT NULL,
    `price` DECIMAL(14, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'VND',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `room_rates_room_type_id_rate_date_key`(`room_type_id`, `rate_date`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_room_rates` CHECK (price >= 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `restaurant_tables` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `restaurant_id` INTEGER NOT NULL,
    `table_code` VARCHAR(50) NOT NULL,
    `capacity` INTEGER NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `restaurant_tables_restaurant_id_status_capacity_idx`(`restaurant_id`, `status`, `capacity`),
    UNIQUE INDEX `restaurant_tables_restaurant_id_table_code_key`(`restaurant_id`, `table_code`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_restaurant_tables` CHECK (capacity BETWEEN 1 AND 1000)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `restaurant_schedules` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `restaurant_id` INTEGER NOT NULL,
    `weekday` INTEGER NOT NULL,
    `open_minute` INTEGER NOT NULL,
    `close_minute` INTEGER NOT NULL,
    `max_duration` INTEGER NOT NULL DEFAULT 120,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `restaurant_schedules_restaurant_id_weekday_key`(`restaurant_id`, `weekday`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_restaurant_schedules` CHECK (weekday BETWEEN 0 AND 6 AND open_minute >= 0 AND close_minute <= 1440 AND open_minute < close_minute AND max_duration BETWEEN 1 AND 1440)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ticket_types` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `attraction_id` INTEGER NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` TEXT NULL,
    `price` DECIMAL(14, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'VND',
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ticket_types_attraction_id_status_idx`(`attraction_id`, `status`),
    UNIQUE INDEX `ticket_types_attraction_id_name_key`(`attraction_id`, `name`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_ticket_types` CHECK (price >= 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ticket_inventory` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ticket_type_id` INTEGER NOT NULL,
    `inventory_date` DATE NOT NULL,
    `total_quantity` INTEGER NOT NULL,
    `reserved_quantity` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ticket_inventory_ticket_type_id_inventory_date_key`(`ticket_type_id`, `inventory_date`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_ticket_inventory` CHECK (total_quantity >= 0 AND reserved_quantity >= 0 AND reserved_quantity <= total_quantity)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bookings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `booking_code` VARCHAR(40) NOT NULL,
    `user_id` INTEGER NOT NULL,
    `idempotency_key` VARCHAR(100) NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED') NOT NULL DEFAULT 'PENDING',
    `total_amount` DECIMAL(14, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'VND',
    `contact_name` VARCHAR(120) NOT NULL,
    `contact_email` VARCHAR(254) NOT NULL,
    `contact_phone` VARCHAR(30) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `bookings_booking_code_key`(`booking_code`),
    INDEX `bookings_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `bookings_status_created_at_idx`(`status`, `created_at`),
    UNIQUE INDEX `bookings_user_id_idempotency_key_key`(`user_id`, `idempotency_key`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_bookings` CHECK (total_amount >= 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `booking_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `booking_id` INTEGER NOT NULL,
    `place_id` INTEGER NOT NULL,
    `room_type_id` INTEGER NULL,
    `ticket_type_id` INTEGER NULL,
    `service_type` ENUM('HOTEL', 'RESTAURANT', 'ATTRACTION') NOT NULL,
    `service_name` VARCHAR(255) NOT NULL,
    `option_name` VARCHAR(255) NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `quantity` INTEGER NOT NULL,
    `unit_price` DECIMAL(14, 2) NOT NULL,
    `subtotal` DECIMAL(14, 2) NOT NULL,
    `pricing_snapshot` JSON NOT NULL,

    INDEX `booking_items_booking_id_idx`(`booking_id`),
    INDEX `booking_items_place_id_idx`(`place_id`),
    INDEX `booking_items_room_type_id_idx`(`room_type_id`),
    INDEX `booking_items_ticket_type_id_idx`(`ticket_type_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_booking_items` CHECK (quantity > 0 AND unit_price >= 0 AND subtotal >= 0 AND end_date >= start_date AND ((service_type = 'HOTEL' AND room_type_id IS NOT NULL AND ticket_type_id IS NULL AND end_date > start_date) OR (service_type = 'ATTRACTION' AND ticket_type_id IS NOT NULL AND room_type_id IS NULL AND end_date = start_date) OR (service_type = 'RESTAURANT' AND room_type_id IS NULL AND ticket_type_id IS NULL AND end_date = start_date)))
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `restaurant_reservations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `booking_item_id` INTEGER NOT NULL,
    `table_id` INTEGER NOT NULL,
    `reservation_date` DATE NOT NULL,
    `start_minute` INTEGER NOT NULL,
    `end_minute` INTEGER NOT NULL,
    `guest_count` INTEGER NOT NULL,
    `status` ENUM('ACTIVE', 'CANCELLED', 'COMPLETED') NOT NULL DEFAULT 'ACTIVE',

    UNIQUE INDEX `restaurant_reservations_booking_item_id_key`(`booking_item_id`),
    INDEX `restaurant_reservations_table_id_reservation_date_status_sta_idx`(`table_id`, `reservation_date`, `status`, `start_minute`, `end_minute`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_restaurant_reservations` CHECK (guest_count > 0 AND start_minute >= 0 AND end_minute <= 1440 AND start_minute < end_minute)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `booking_status_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `booking_id` INTEGER NOT NULL,
    `old_status` ENUM('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED') NULL,
    `new_status` ENUM('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED') NOT NULL,
    `changed_by` INTEGER NOT NULL,
    `note` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `booking_status_history_booking_id_created_at_idx`(`booking_id`, `created_at`),
    INDEX `booking_status_history_changed_by_idx`(`changed_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `booking_id` INTEGER NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `payment_method` ENUM('PAY_AT_SERVICE', 'INTERNAL') NOT NULL,
    `status` ENUM('PENDING', 'PAID', 'FAILED', 'REFUNDED') NOT NULL DEFAULT 'PENDING',
    `transaction_reference` VARCHAR(100) NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payments_booking_id_key`(`booking_id`),
    UNIQUE INDEX `payments_transaction_reference_key`(`transaction_reference`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_payments` CHECK (amount >= 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_status_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `payment_id` INTEGER NOT NULL,
    `old_status` ENUM('PENDING', 'PAID', 'FAILED', 'REFUNDED') NULL,
    `new_status` ENUM('PENDING', 'PAID', 'FAILED', 'REFUNDED') NOT NULL,
    `changed_by` INTEGER NOT NULL,
    `note` VARCHAR(500) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payment_status_history_payment_id_created_at_idx`(`payment_id`, `created_at`),
    INDEX `payment_status_history_changed_by_idx`(`changed_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trips` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `owner_id` INTEGER NOT NULL,
    `title` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `destination_id` INTEGER NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `estimated_budget` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `currency` CHAR(3) NOT NULL DEFAULT 'VND',
    `status` ENUM('DRAFT', 'PLANNED', 'COMPLETED') NOT NULL DEFAULT 'DRAFT',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `trips_owner_id_created_at_idx`(`owner_id`, `created_at`),
    INDEX `trips_destination_id_idx`(`destination_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_trips` CHECK (end_date >= start_date AND estimated_budget >= 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_members` (
    `trip_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `role` ENUM('OWNER', 'EDITOR', 'VIEWER') NOT NULL,
    `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `trip_members_user_id_idx`(`user_id`),
    PRIMARY KEY (`trip_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_days` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `trip_id` INTEGER NOT NULL,
    `day_number` INTEGER NOT NULL,
    `trip_date` DATE NOT NULL,
    `note` TEXT NULL,

    UNIQUE INDEX `trip_days_trip_id_day_number_key`(`trip_id`, `day_number`),
    UNIQUE INDEX `trip_days_trip_id_trip_date_key`(`trip_id`, `trip_date`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_trip_days` CHECK (day_number > 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `trip_day_id` INTEGER NOT NULL,
    `place_id` INTEGER NULL,
    `title` VARCHAR(150) NOT NULL,
    `note` TEXT NULL,
    `start_minute` INTEGER NULL,
    `end_minute` INTEGER NULL,
    `sort_order` INTEGER NOT NULL,
    `estimated_cost` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `actual_cost` DECIMAL(14, 2) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `trip_items_trip_day_id_sort_order_id_idx`(`trip_day_id`, `sort_order`, `id`),
    INDEX `trip_items_place_id_idx`(`place_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ck_trip_items` CHECK (sort_order >= 0 AND estimated_cost >= 0 AND (actual_cost IS NULL OR actual_cost >= 0) AND ((start_minute IS NULL AND end_minute IS NULL) OR (start_minute IS NOT NULL AND end_minute IS NOT NULL AND start_minute >= 0 AND end_minute <= 1440 AND start_minute < end_minute)))
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_bookings` (
    `trip_id` INTEGER NOT NULL,
    `booking_id` INTEGER NOT NULL,

    INDEX `trip_bookings_booking_id_idx`(`booking_id`),
    PRIMARY KEY (`trip_id`, `booking_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `attraction_details_place_id_kind_key` ON `attraction_details`(`place_id`, `kind`);

-- CreateIndex
CREATE UNIQUE INDEX `hotel_details_place_id_kind_key` ON `hotel_details`(`place_id`, `kind`);

-- CreateIndex
CREATE UNIQUE INDEX `restaurant_details_place_id_kind_key` ON `restaurant_details`(`place_id`, `kind`);

-- AddForeignKey
ALTER TABLE `user_sessions` ADD CONSTRAINT `user_sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `room_inventory` ADD CONSTRAINT `room_inventory_room_type_id_fkey` FOREIGN KEY (`room_type_id`) REFERENCES `room_types`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `room_rates` ADD CONSTRAINT `room_rates_room_type_id_fkey` FOREIGN KEY (`room_type_id`) REFERENCES `room_types`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `restaurant_tables` ADD CONSTRAINT `restaurant_tables_restaurant_id_fkey` FOREIGN KEY (`restaurant_id`) REFERENCES `restaurant_details`(`place_id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `restaurant_schedules` ADD CONSTRAINT `restaurant_schedules_restaurant_id_fkey` FOREIGN KEY (`restaurant_id`) REFERENCES `restaurant_details`(`place_id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `ticket_types` ADD CONSTRAINT `ticket_types_attraction_id_fkey` FOREIGN KEY (`attraction_id`) REFERENCES `attraction_details`(`place_id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `ticket_inventory` ADD CONSTRAINT `ticket_inventory_ticket_type_id_fkey` FOREIGN KEY (`ticket_type_id`) REFERENCES `ticket_types`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `booking_items` ADD CONSTRAINT `booking_items_booking_id_fkey` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `booking_items` ADD CONSTRAINT `booking_items_place_id_fkey` FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `booking_items` ADD CONSTRAINT `booking_items_room_type_id_fkey` FOREIGN KEY (`room_type_id`) REFERENCES `room_types`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `booking_items` ADD CONSTRAINT `booking_items_ticket_type_id_fkey` FOREIGN KEY (`ticket_type_id`) REFERENCES `ticket_types`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `restaurant_reservations` ADD CONSTRAINT `restaurant_reservations_booking_item_id_fkey` FOREIGN KEY (`booking_item_id`) REFERENCES `booking_items`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `restaurant_reservations` ADD CONSTRAINT `restaurant_reservations_table_id_fkey` FOREIGN KEY (`table_id`) REFERENCES `restaurant_tables`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `booking_status_history` ADD CONSTRAINT `booking_status_history_booking_id_fkey` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `booking_status_history` ADD CONSTRAINT `booking_status_history_changed_by_fkey` FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_booking_id_fkey` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payment_status_history` ADD CONSTRAINT `payment_status_history_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payment_status_history` ADD CONSTRAINT `payment_status_history_changed_by_fkey` FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `trips_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `trips_destination_id_fkey` FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trip_members` ADD CONSTRAINT `trip_members_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trip_members` ADD CONSTRAINT `trip_members_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trip_days` ADD CONSTRAINT `trip_days_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trip_items` ADD CONSTRAINT `trip_items_trip_day_id_fkey` FOREIGN KEY (`trip_day_id`) REFERENCES `trip_days`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trip_items` ADD CONSTRAINT `trip_items_place_id_fkey` FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trip_bookings` ADD CONSTRAINT `trip_bookings_trip_id_fkey` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `trip_bookings` ADD CONSTRAINT `trip_bookings_booking_id_fkey` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
