import "server-only";
import { prisma, type Business, type BusinessProfile } from "@marketmind/db";
import { withUrls } from "@marketmind/services/media";
import type { AssetItem, AudienceDefaults, BusinessDefaults } from "@/app/onboarding/steps";
import { productsToText } from "./text";

/** Form defaults shared by the onboarding wizard and Settings → Business / Brand Brain. */
export function businessDefaults(b: Business | null, p: BusinessProfile | null): BusinessDefaults {
  return {
    name: b?.name, category: b?.category ?? undefined, description: b?.description ?? undefined, city: b?.city ?? undefined,
    address: b?.address ?? undefined, serviceArea: b?.serviceArea ?? undefined, phone: b?.phone ?? undefined, whatsapp: b?.whatsapp ?? undefined,
    website: b?.website ?? undefined, languages: b?.languages, contentLanguage: p?.contentLanguage ?? b?.languages[0], products: productsToText(p?.products), usp: p?.uniqueSellingPoints.join("\n"),
  };
}

export function audienceDefaults(p: BusinessProfile | null): AudienceDefaults {
  return {
    audienceDescription: p?.audienceDescription?.split("\nNeeds / pains:")[0] ?? undefined, ageMin: p?.audienceAgeMin, ageMax: p?.audienceAgeMax, gender: p?.audienceGender,
    audienceType: p?.audienceType, regions: p?.audienceRegions.join(", "), interests: p?.audienceInterests.join(", "), pains: p?.customerTypes.join("\n"),
  };
}

export function goalsDefaults(p: BusinessProfile | null) {
  return { goals: p?.marketingGoals ?? [], offers: Array.isArray(p?.currentOffers) ? (p.currentOffers as { title?: string }[]).map((o) => o.title).filter(Boolean).join("\n") : "" };
}

export function brandDefaults(p: BusinessProfile | null) {
  return {
    styles: p?.brandStyles ?? [], customStyle: p?.customStyle ?? undefined, tone: p?.toneOfVoice ?? undefined, colors: p?.brandColors ?? [],
    doNotSay: p?.doNotSay.join("\n"), ctas: p?.preferredCtas.join("\n"), hashtags: p?.preferredHashtags.map((h) => `#${h}`).join(" "),
    holidays: p?.holidayCommunities ?? [],
  };
}

export async function assetItems(businessId: string): Promise<AssetItem[]> {
  const assets = await prisma.brandAsset.findMany({ where: { businessId }, include: { media: true }, orderBy: { createdAt: "asc" } });
  const media = await withUrls(assets.map((a) => a.media));
  return assets.map((a, i) => ({ id: a.media.id, kind: a.media.kind, fileName: a.media.fileName, url: media[i]!.url, thumbUrl: media[i]!.thumbUrl, assetId: a.id, type: a.type }));
}
