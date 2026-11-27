-- CreateTable
CREATE TABLE "Series" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "visualStyle" TEXT NOT NULL DEFAULT 'CULINARY_MACRO_ASMR',
    "genre" TEXT DEFAULT 'Culinary & Cooking ASMR',
    "tone" TEXT DEFAULT 'Satisfying, Crisp & Hypnotic',
    "dialogueMode" TEXT NOT NULL DEFAULT 'PURE_ASMR_FOLEY',
    "aspectRatio" TEXT NOT NULL DEFAULT 'PORTRAIT_9_16',
    "targetRuntime" INTEGER NOT NULL DEFAULT 20,
    "storyLanguage" TEXT NOT NULL DEFAULT 'en',
    "defaultStudioEnvironment" TEXT,
    "defaultChefWardrobe" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Series_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProjectChatMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "actionsTaken" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProjectChatMessage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DirectorThread" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'STUDIO',
    "seriesId" TEXT,
    "projectId" TEXT,
    "title" TEXT NOT NULL DEFAULT 'Studio Planning',
    "memorySummary" TEXT,
    "pinnedDecisions" TEXT NOT NULL DEFAULT '[]',
    "summarizedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DirectorThread_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DirectorThread_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "DirectorThread_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DirectorMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "threadId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "actionsTaken" TEXT,
    "proposedEpisodePlan" TEXT,
    "proposalStatus" TEXT,
    "createdEpisodeJson" TEXT,
    "attachmentsJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DirectorMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "DirectorThread" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "seriesId" TEXT,
    "episodeNumber" INTEGER,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "currentStage" TEXT NOT NULL DEFAULT 'BRIEF',
    "sourceIdea" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "genre" TEXT,
    "tone" TEXT,
    "visualStyle" TEXT NOT NULL DEFAULT 'PHOTOREALISTIC_CINEMATIC',
    "dialogueMode" TEXT NOT NULL DEFAULT 'DIALOGUE',
    "targetRuntime" INTEGER NOT NULL DEFAULT 360,
    "aspectRatio" TEXT NOT NULL DEFAULT 'LANDSCAPE_16_9',
    "audience" TEXT,
    "storyLanguage" TEXT NOT NULL DEFAULT 'en',
    "studioEnvironment" TEXT,
    "chefWardrobeOverride" TEXT,
    CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Project_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Project" ("aspectRatio", "audience", "createdAt", "currentStage", "description", "dialogueMode", "genre", "id", "ownerId", "sourceIdea", "status", "storyLanguage", "targetRuntime", "title", "tone", "updatedAt", "visualStyle") SELECT "aspectRatio", "audience", "createdAt", "currentStage", "description", "dialogueMode", "genre", "id", "ownerId", "sourceIdea", "status", "storyLanguage", "targetRuntime", "title", "tone", "updatedAt", "visualStyle" FROM "Project";
DROP TABLE "Project";
ALTER TABLE "new_Project" RENAME TO "Project";
CREATE INDEX "Project_ownerId_idx" ON "Project"("ownerId");
CREATE INDEX "Project_seriesId_idx" ON "Project"("seriesId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Series_ownerId_idx" ON "Series"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Series_ownerId_slug_key" ON "Series"("ownerId", "slug");

-- CreateIndex
CREATE INDEX "ProjectChatMessage_projectId_idx" ON "ProjectChatMessage"("projectId");

-- CreateIndex
CREATE INDEX "DirectorThread_ownerId_scope_updatedAt_idx" ON "DirectorThread"("ownerId", "scope", "updatedAt");

-- CreateIndex
CREATE INDEX "DirectorThread_projectId_idx" ON "DirectorThread"("projectId");

-- CreateIndex
CREATE INDEX "DirectorThread_seriesId_idx" ON "DirectorThread"("seriesId");

-- CreateIndex
CREATE INDEX "DirectorMessage_threadId_createdAt_idx" ON "DirectorMessage"("threadId", "createdAt");
