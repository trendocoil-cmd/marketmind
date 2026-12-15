/**
 * Curated voices (ElevenLabs, eleven_v3 — speak he/ar/en) and AI presenters (HeyGen Avatar 6 portrait looks)
 * a business can choose from. The first of each gender is the default. Previews are static files under
 * apps/web/public/previews, generated once by scripts/generate-previews — playing them costs nothing.
 */
export type SpeakerGender = "female" | "male";

/** `lang`: a native voice for that content language (its accent/dialect); voices without it are the multilingual set. */
export interface VoiceOption { id: string; name: string; gender: SpeakerGender; lang?: string }
export interface PresenterOption { id: string; name: string; gender: SpeakerGender }

export const VOICE_OPTIONS: readonly VoiceOption[] = [
  { id: "s0T0DT6EAPeX57MQpn3I", name: "Danit", gender: "female" },
  { id: "DwEX1bYIaaaG9Hn19vOi", name: "Maya", gender: "female" },
  { id: "nuuc5IxOF8nXjwigOQWK", name: "Shani", gender: "female" },
  { id: "ZiofZHcEBTn5sRySe5h8", name: "Nimrod", gender: "male" },
  // Arabic: local Levantine / Palestinian speakers (ElevenLabs voice library). The multilingual voices read
  // Arabic with an Egyptian-sounding accent, which is wrong for a business in Israel / the Levant.
  { id: "a1KZUXKFVFDOb33I1uqr", name: "Salma", gender: "female", lang: "ar" },
  { id: "zAHOVUiYXuxggpSljiCQ", name: "Laloosh", gender: "female", lang: "ar" },
  { id: "drMurExmkWVIH5nW8snR", name: "Khaled", gender: "male", lang: "ar" },
  { id: "8sSDN08XkFeN2zqNwCZk", name: "Odai", gender: "male", lang: "ar" },
];

/** The voices offered for content in `lang`: its native voices when there are some, the multilingual set otherwise. */
export function voicesFor(lang?: string | null): readonly VoiceOption[] {
  const native = VOICE_OPTIONS.filter((v) => v.lang && v.lang === lang);
  return native.length ? native : VOICE_OPTIONS.filter((v) => !v.lang);
}

export const PRESENTER_OPTIONS: readonly PresenterOption[] = [
  { id: "e692d852ad954ab1921abe69f5b0969e", name: "Mabel", gender: "female" },
  { id: "e743e1875f3846b5bc858eb02cb4fb57", name: "Reem", gender: "female" },
  { id: "f38ecd53efa64ba28106d4e6067dc395", name: "Gareth", gender: "male" },
  { id: "0820f36ea67d4c1c8b2351107340ee3d", name: "Landon", gender: "male" },
];

export interface SpeakerSettings {
  speakerGender?: string | null;
  voiceFemaleId?: string | null;
  voiceMaleId?: string | null;
  presenterFemaleId?: string | null;
  presenterMaleId?: string | null;
}

function pick<T extends { id: string; gender: SpeakerGender }>(list: readonly T[], gender: SpeakerGender, chosen?: string | null): T | undefined {
  const own = list.filter((o) => o.gender === gender);
  return own.find((o) => o.id === chosen) ?? own[0];
}

/**
 * The voice + presenter a business's Reels use, for content in `lang`. Unknown/stale ids (or a voice from
 * another language's set) fall back to the default of that gender for that language.
 */
export function resolveSpeaker(s: SpeakerSettings, lang?: string | null): { gender: SpeakerGender; voiceId?: string; presenterId?: string } {
  const gender: SpeakerGender = s.speakerGender === "male" ? "male" : "female";
  return {
    gender,
    voiceId: pick(voicesFor(lang), gender, gender === "male" ? s.voiceMaleId : s.voiceFemaleId)?.id,
    presenterId: pick(PRESENTER_OPTIONS, gender, gender === "male" ? s.presenterMaleId : s.presenterFemaleId)?.id,
  };
}
