-- CreateTable
CREATE TABLE `users` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `userAgent` VARCHAR(512) NULL,
    `ipAddress` VARCHAR(64) NULL,

    INDEX `sessions_userId_idx`(`userId`),
    INDEX `sessions_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organisations` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `nameAr` VARCHAR(255) NULL,
    `trn` VARCHAR(15) NULL,
    `legalId` VARCHAR(64) NULL,
    `legalIdType` VARCHAR(8) NULL,
    `addressLine1` VARCHAR(255) NOT NULL,
    `addressLine2` VARCHAR(255) NULL,
    `city` VARCHAR(128) NOT NULL,
    `countrySubdivision` VARCHAR(128) NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `organisations_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customers` (
    `id` VARCHAR(191) NOT NULL,
    `organisationId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `nameAr` VARCHAR(255) NULL,
    `trn` VARCHAR(15) NULL,
    `addressLine1` VARCHAR(255) NOT NULL,
    `addressLine2` VARCHAR(255) NULL,
    `city` VARCHAR(128) NOT NULL,
    `countrySubdivision` VARCHAR(128) NOT NULL,
    `countryCode` CHAR(2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `customers_organisationId_idx`(`organisationId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoices` (
    `id` VARCHAR(191) NOT NULL,
    `organisationId` VARCHAR(191) NOT NULL,
    `customerId` VARCHAR(191) NULL,
    `status` ENUM('draft', 'issued', 'void') NOT NULL DEFAULT 'draft',
    `invoiceNumber` VARCHAR(64) NULL,
    `invoiceTypeCode` VARCHAR(3) NOT NULL DEFAULT '380',
    `issueDate` DATE NOT NULL,
    `supplyDate` DATE NOT NULL,
    `paymentDueDate` DATE NULL,
    `simplified` BOOLEAN NOT NULL DEFAULT false,
    `currencyCode` CHAR(3) NOT NULL DEFAULT 'AED',
    `exchangeRateToAed` DECIMAL(18, 6) NULL,
    `reverseCharge` BOOLEAN NOT NULL DEFAULT false,
    `reverseChargeNote` TEXT NULL,
    `paymentMeansCode` VARCHAR(4) NOT NULL DEFAULT '30',
    `paymentTerms` TEXT NULL,
    `notes` TEXT NULL,
    `flagFreeTradeZone` BOOLEAN NOT NULL DEFAULT false,
    `flagDeemedSupply` BOOLEAN NOT NULL DEFAULT false,
    `flagMarginScheme` BOOLEAN NOT NULL DEFAULT false,
    `flagSummaryInvoice` BOOLEAN NOT NULL DEFAULT false,
    `flagContinuousSupply` BOOLEAN NOT NULL DEFAULT false,
    `flagDisclosedAgentBilling` BOOLEAN NOT NULL DEFAULT false,
    `flagECommerce` BOOLEAN NOT NULL DEFAULT false,
    `flagExports` BOOLEAN NOT NULL DEFAULT false,
    `taxExclusiveFils` BIGINT NOT NULL DEFAULT 0,
    `taxTotalFils` BIGINT NOT NULL DEFAULT 0,
    `taxInclusiveFils` BIGINT NOT NULL DEFAULT 0,
    `amountDueFils` BIGINT NOT NULL DEFAULT 0,
    `aedTaxTotalFils` BIGINT NULL,
    `aedTaxInclusiveFils` BIGINT NULL,
    `issuedAt` DATETIME(3) NULL,
    `issuedSnapshot` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `invoices_organisationId_status_idx`(`organisationId`, `status`),
    INDEX `invoices_organisationId_issueDate_idx`(`organisationId`, `issueDate`),
    INDEX `invoices_customerId_idx`(`customerId`),
    UNIQUE INDEX `invoices_organisationId_invoiceNumber_key`(`organisationId`, `invoiceNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_lines` (
    `id` VARCHAR(191) NOT NULL,
    `invoiceId` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `lineId` VARCHAR(32) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `nameAr` VARCHAR(255) NULL,
    `description` TEXT NULL,
    `descriptionAr` TEXT NULL,
    `quantity` DECIMAL(18, 4) NOT NULL,
    `unitCode` VARCHAR(8) NOT NULL DEFAULT 'C62',
    `unitPriceScaled` BIGINT NOT NULL,
    `discountFils` BIGINT NOT NULL DEFAULT 0,
    `taxCategoryCode` VARCHAR(1) NOT NULL DEFAULT 'S',
    `taxRatePercent` DECIMAL(5, 2) NOT NULL DEFAULT 5,
    `netFils` BIGINT NOT NULL DEFAULT 0,

    INDEX `invoice_lines_invoiceId_idx`(`invoiceId`),
    UNIQUE INDEX `invoice_lines_invoiceId_position_key`(`invoiceId`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `number_sequences` (
    `id` VARCHAR(191) NOT NULL,
    `organisationId` VARCHAR(191) NOT NULL,
    `prefix` VARCHAR(32) NOT NULL,
    `nextValue` BIGINT NOT NULL DEFAULT 1,
    `padding` INTEGER NOT NULL DEFAULT 4,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `number_sequences_organisationId_prefix_key`(`organisationId`, `prefix`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `organisations` ADD CONSTRAINT `organisations_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customers` ADD CONSTRAINT `customers_organisationId_fkey` FOREIGN KEY (`organisationId`) REFERENCES `organisations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_organisationId_fkey` FOREIGN KEY (`organisationId`) REFERENCES `organisations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_invoiceId_fkey` FOREIGN KEY (`invoiceId`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `number_sequences` ADD CONSTRAINT `number_sequences_organisationId_fkey` FOREIGN KEY (`organisationId`) REFERENCES `organisations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

