-- All or nothing, so that nothing is left behind when one of them fails.
BEGIN;

-- CreateEnum
CREATE TYPE "Decision" AS ENUM ('suitable', 'unsuitable', 'undecided');

-- CreateTable
CREATE TABLE "Assessment" (
    "campaignId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "decision" "Decision" NOT NULL,
    "evidenceUrl" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Assessment_pkey" PRIMARY KEY ("campaignId","companyId")
);

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_campaignId_companyId_fkey" FOREIGN KEY ("campaignId", "companyId") REFERENCES "CampaignResult"("campaignId", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
