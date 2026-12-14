-- AlterTable
ALTER TABLE "BusinessProfile" ADD COLUMN     "competitorReport" JSONB,
ADD COLUMN     "competitorsAt" TIMESTAMP(3),
ADD COLUMN     "instagramAudit" JSONB,
ADD COLUMN     "instagramAuditAt" TIMESTAMP(3);
