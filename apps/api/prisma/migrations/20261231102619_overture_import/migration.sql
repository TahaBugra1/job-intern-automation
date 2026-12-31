-- Both or neither, so that nothing is left behind when one of them fails.
BEGIN;

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'sample';

-- CreateTable
CREATE TABLE "SourceImport" (
    "source" TEXT NOT NULL,
    "records" JSONB NOT NULL,

    CONSTRAINT "SourceImport_pkey" PRIMARY KEY ("source")
);

COMMIT;
