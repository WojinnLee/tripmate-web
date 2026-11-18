-- CreateTable
CREATE TABLE `payment_attempts` (
    `id` CHAR(36) NOT NULL,
    `payment_id` INTEGER NOT NULL,
    `request_key` VARCHAR(100) NOT NULL,
    `reference` VARCHAR(100) NOT NULL,
    `provider` VARCHAR(30) NOT NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'AWAITING_CONFIRMATION',
    `amount` DECIMAL(14, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `transaction_reference` VARCHAR(100) NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_attempts_reference_key`(`reference`),
    UNIQUE INDEX `payment_attempts_transaction_reference_key`(`transaction_reference`),
    INDEX `payment_attempts_payment_id_created_at_idx`(`payment_id`, `created_at`),
    UNIQUE INDEX `payment_attempts_payment_id_request_key_key`(`payment_id`, `request_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_provider_sessions` (
    `operation_id` CHAR(36) NOT NULL,
    `payment_id` INTEGER NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `status` VARCHAR(30) NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `reference` VARCHAR(100) NOT NULL,
    `original_reference` VARCHAR(100) NULL,
    `expires_at` DATETIME(3) NULL,
    `transaction_reference` VARCHAR(100) NULL,
    `scenario` VARCHAR(30) NOT NULL DEFAULT 'SUCCESS',
    `polls_remaining` INTEGER NOT NULL DEFAULT 0,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_provider_sessions_reference_key`(`reference`),
    UNIQUE INDEX `payment_provider_sessions_transaction_reference_key`(`transaction_reference`),
    INDEX `payment_provider_sessions_payment_id_idx`(`payment_id`),
    PRIMARY KEY (`operation_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_events` (
    `id` VARCHAR(100) NOT NULL,
    `payment_id` INTEGER NOT NULL,
    `operation_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `payload` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payment_events_payment_id_idx`(`payment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_refunds` (
    `id` CHAR(36) NOT NULL,
    `payment_id` INTEGER NOT NULL,
    `request_key` VARCHAR(100) NOT NULL,
    `reference` VARCHAR(100) NOT NULL,
    `original_reference` VARCHAR(100) NOT NULL,
    `transaction_reference` VARCHAR(100) NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `status` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    `retry_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_refunds_payment_id_key`(`payment_id`),
    UNIQUE INDEX `payment_refunds_reference_key`(`reference`),
    UNIQUE INDEX `payment_refunds_transaction_reference_key`(`transaction_reference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_flow_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `payment_id` INTEGER NOT NULL,
    `operation_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `status` VARCHAR(30) NOT NULL,
    `source` VARCHAR(30) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payment_flow_history_payment_id_created_at_idx`(`payment_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `payment_attempts` ADD CONSTRAINT `payment_attempts_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payment_provider_sessions` ADD CONSTRAINT `payment_provider_sessions_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payment_events` ADD CONSTRAINT `payment_events_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payment_refunds` ADD CONSTRAINT `payment_refunds_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `payment_flow_history` ADD CONSTRAINT `payment_flow_history_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
