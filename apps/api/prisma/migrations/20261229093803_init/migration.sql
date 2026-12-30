-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "identifierScheme" TEXT,
    "identifierValue" TEXT,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Office" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT,
    "officeKey" TEXT NOT NULL,

    CONSTRAINT "Office_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceRecord" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalRecordId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "identifierScheme" TEXT,
    "identifierValue" TEXT,
    "raw" JSONB NOT NULL,

    CONSTRAINT "SourceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceRecordIdentityConflict" (
    "id" TEXT NOT NULL,
    "sourceRecordPk" TEXT NOT NULL,
    "incomingScheme" TEXT NOT NULL,
    "incomingValue" TEXT NOT NULL,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceRecordIdentityConflict_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cities" TEXT[],
    "sectors" TEXT[],
    "conditions" JSONB NOT NULL,
    "resultLimit" INTEGER NOT NULL DEFAULT 25,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignResult" (
    "campaignId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "matchReasons" JSONB NOT NULL,
    "unknownConditions" JSONB NOT NULL,
    "verificationRequired" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignResult_pkey" PRIMARY KEY ("campaignId","companyId")
);

-- CreateTable
CREATE TABLE "ShortlistItem" (
    "campaignId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,

    CONSTRAINT "ShortlistItem_pkey" PRIMARY KEY ("campaignId","companyId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Company_identifierScheme_identifierValue_key" ON "Company"("identifierScheme", "identifierValue");

-- CreateIndex
CREATE UNIQUE INDEX "Office_companyId_officeKey_key" ON "Office"("companyId", "officeKey");

-- CreateIndex
CREATE UNIQUE INDEX "SourceRecord_source_externalRecordId_key" ON "SourceRecord"("source", "externalRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "SourceRecordIdentityConflict_sourceRecordPk_incomingScheme__key" ON "SourceRecordIdentityConflict"("sourceRecordPk", "incomingScheme", "incomingValue");

-- AddForeignKey
ALTER TABLE "Office" ADD CONSTRAINT "Office_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceRecord" ADD CONSTRAINT "SourceRecord_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceRecordIdentityConflict" ADD CONSTRAINT "SourceRecordIdentityConflict_sourceRecordPk_fkey" FOREIGN KEY ("sourceRecordPk") REFERENCES "SourceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignResult" ADD CONSTRAINT "CampaignResult_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignResult" ADD CONSTRAINT "CampaignResult_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShortlistItem" ADD CONSTRAINT "ShortlistItem_campaignId_companyId_fkey" FOREIGN KEY ("campaignId", "companyId") REFERENCES "CampaignResult"("campaignId", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;
