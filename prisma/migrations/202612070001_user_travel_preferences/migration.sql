-- CreateTable
CREATE TABLE `user_travel_preferences` (
    `user_id` INTEGER NOT NULL,
    `preferred_interests` JSON NOT NULL,
    `travel_style` VARCHAR(30) NOT NULL DEFAULT 'Cân bằng',
    `default_group` VARCHAR(30) NOT NULL DEFAULT 'Cặp đôi',
    `budget_tier` VARCHAR(20) NOT NULL DEFAULT 'MODERATE',
    `dislikes` JSON NOT NULL,
    `preferred_destination_ids` JSON NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_travel_preferences` ADD CONSTRAINT `fk_user_travel_preferences_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
