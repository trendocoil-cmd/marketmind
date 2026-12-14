-- Per-business Reel voice and AI presenter choice.
ALTER TABLE "Business" ADD COLUMN "speakerGender" TEXT NOT NULL DEFAULT 'female';
ALTER TABLE "Business" ADD COLUMN "voiceFemaleId" TEXT;
ALTER TABLE "Business" ADD COLUMN "voiceMaleId" TEXT;
ALTER TABLE "Business" ADD COLUMN "presenterFemaleId" TEXT;
ALTER TABLE "Business" ADD COLUMN "presenterMaleId" TEXT;
