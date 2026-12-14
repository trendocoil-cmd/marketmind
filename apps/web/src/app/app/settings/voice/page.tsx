import { PRESENTER_OPTIONS, resolveSpeaker, VOICE_OPTIONS } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { SpeakerForm } from "./form";

export const metadata: Metadata = { title: "Voice & presenter" };

export default async function VoiceSettingsPage() {
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("brand.edit")) redirect("/app/settings/notifications");
  const locale = await getLocale();
  const s = await getMessages("settings", locale);
  const b = ctx.business;
  // Previews play in the language the Reels will actually be spoken in, not the UI language.
  const profile = await prisma.businessProfile.findUnique({ where: { businessId: b.id }, select: { contentLanguage: true } });
  const female = resolveSpeaker({ ...b, speakerGender: "female" });
  const male = resolveSpeaker({ ...b, speakerGender: "male" });
  return (
    <SpeakerForm
      t={s.voice}
      save={s.save}
      saved={s.saved}
      previewLang={profile?.contentLanguage ?? b.languages[0] ?? locale}
      voices={VOICE_OPTIONS}
      presenters={PRESENTER_OPTIONS}
      d={{
        speakerGender: b.speakerGender === "male" ? "male" : "female",
        voiceFemaleId: female.voiceId!, voiceMaleId: male.voiceId!,
        presenterFemaleId: female.presenterId!, presenterMaleId: male.presenterId!,
      }}
    />
  );
}
