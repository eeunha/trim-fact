-- CreateTable
CREATE TABLE "BriefingArticle" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "briefingDate" TEXT NOT NULL,
    "pressName" TEXT NOT NULL,
    "originalTitle" TEXT NOT NULL,
    "factTitle" TEXT NOT NULL,
    "factSummary" TEXT NOT NULL,
    "removedWords" TEXT NOT NULL,
    "originalUrl" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "BriefingArticle_originalUrl_key" ON "BriefingArticle"("originalUrl");
