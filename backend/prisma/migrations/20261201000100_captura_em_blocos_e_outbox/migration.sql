-- CreateTable
CREATE TABLE "AudioBlock" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "captureSessionId" TEXT NOT NULL,
    "sessionStartedAt" TIMESTAMP(3) NOT NULL,
    "sequence" INTEGER NOT NULL,
    "startOffsetMs" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "encrypted" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'armazenado',
    "transcriptText" TEXT,
    "transcriptModel" TEXT,
    "segmentId" TEXT,
    "appendedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "deleteAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AudioBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "singletonKey" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AudioBlock_storagePath_key" ON "AudioBlock"("storagePath");

-- CreateIndex
CREATE INDEX "AudioBlock_consultationId_status_idx" ON "AudioBlock"("consultationId", "status");

-- CreateIndex
CREATE INDEX "AudioBlock_consultationId_appendedAt_idx" ON "AudioBlock"("consultationId", "appendedAt");

-- CreateIndex
CREATE INDEX "AudioBlock_deleteAt_idx" ON "AudioBlock"("deleteAt");

-- CreateIndex
CREATE UNIQUE INDEX "AudioBlock_consultationId_captureSessionId_sequence_key" ON "AudioBlock"("consultationId", "captureSessionId", "sequence");

-- CreateIndex
CREATE INDEX "OutboxEvent_publishedAt_createdAt_idx" ON "OutboxEvent"("publishedAt", "createdAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_aggregateId_createdAt_idx" ON "OutboxEvent"("aggregateId", "createdAt");

-- AddForeignKey
ALTER TABLE "AudioBlock" ADD CONSTRAINT "AudioBlock_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

