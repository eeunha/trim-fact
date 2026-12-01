-- CreateTable
CREATE TABLE `BriefingArticle` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `briefingDate` VARCHAR(10) NOT NULL,
    `pressName` VARCHAR(50) NOT NULL,
    `originalTitle` VARCHAR(500) NOT NULL,
    `factTitle` VARCHAR(500) NOT NULL,
    `factSummary` TEXT NOT NULL,
    `removedWords` TEXT NOT NULL,
    `originalUrl` VARCHAR(700) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `BriefingArticle_originalUrl_key`(`originalUrl`),
    INDEX `BriefingArticle_briefingDate_idx`(`briefingDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

