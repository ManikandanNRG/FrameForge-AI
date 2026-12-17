-- CreateTable
CREATE TABLE "StudioNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "channelTag" TEXT NOT NULL DEFAULT 'CinemaSceneSketch',
    "category" TEXT NOT NULL DEFAULT 'Content Idea',
    "content" TEXT NOT NULL,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "isDone" BOOLEAN NOT NULL DEFAULT false,
    "presetKey" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudioNote_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "StudioNote_ownerId_isPinned_sortOrder_idx" ON "StudioNote"("ownerId", "isPinned", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "StudioNote_ownerId_presetKey_key" ON "StudioNote"("ownerId", "presetKey");
