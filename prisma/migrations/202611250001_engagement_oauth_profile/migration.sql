-- AlterTable
ALTER TABLE `users`
    ADD COLUMN `display_name` VARCHAR(80) NULL,
    ADD COLUMN `date_of_birth` DATE NULL,
    ADD COLUMN `nationality` VARCHAR(80) NULL,
    ADD COLUMN `gender` VARCHAR(30) NULL,
    ADD COLUMN `address` VARCHAR(255) NULL,
    ADD COLUMN `passport_number` VARCHAR(40) NULL,
    ADD COLUMN `passport_country` VARCHAR(80) NULL,
    ADD COLUMN `passport_expiry` DATE NULL;

-- CreateTable
CREATE TABLE `user_favorites` (
    `user_id` INTEGER NOT NULL,
    `place_id` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ix_user_favorites_place`(`place_id`),
    PRIMARY KEY (`user_id`, `place_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `place_reviews` (
    `id` VARCHAR(36) NOT NULL,
    `place_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `booking_id` INTEGER NULL,
    `rating` INTEGER NOT NULL,
    `comment` TEXT NOT NULL,
    `verified_booking` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('VISIBLE', 'HIDDEN') NOT NULL DEFAULT 'VISIBLE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ix_place_reviews_place_status`(`place_id`, `status`, `created_at`),
    INDEX `ix_place_reviews_user`(`user_id`),
    INDEX `ix_place_reviews_booking`(`booking_id`),
    UNIQUE INDEX `uq_place_reviews_user_place`(`place_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_oauth_accounts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `provider` VARCHAR(20) NOT NULL,
    `provider_account_id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(254) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ix_oauth_user`(`user_id`),
    UNIQUE INDEX `uq_oauth_provider_account`(`provider`, `provider_account_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_favorites` ADD CONSTRAINT `fk_user_favorites_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_favorites` ADD CONSTRAINT `fk_user_favorites_place` FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `place_reviews` ADD CONSTRAINT `fk_place_reviews_place` FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `place_reviews` ADD CONSTRAINT `fk_place_reviews_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `place_reviews` ADD CONSTRAINT `fk_place_reviews_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_oauth_accounts` ADD CONSTRAINT `fk_oauth_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
