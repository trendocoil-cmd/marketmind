import { PRESENTER_OPTIONS, resolveSpeaker, VOICE_OPTIONS } from "@marketmind/core";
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
  const female = resolveSpeaker({ ...b, speakerGender: "female" });
  const male = resolveSpeaker({ ...b, speakerGender: "male" });
  return (
    <SpeakerForm
      t={s.voice}
      save={s.save}
      saved={s.saved}
      previewLang={locale}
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
