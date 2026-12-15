"use client";

import type { PresenterOption, SpeakerGender, VoiceOption } from "@marketmind/core";
import { m } from "framer-motion";
import { Check, Play } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { MotionRoot } from "@/components/motion/motion";
import { FormAlert, SubmitButton, type FormState } from "@/components/ui/form";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { cn } from "@/lib/cn";
import { saveSpeakerAction } from "../actions";

type T = Messages<"settings">["voice"];
type D = { speakerGender: SpeakerGender; voiceFemaleId: string; voiceMaleId: string; presenterFemaleId: string; presenterMaleId: string };

const voiceSrc = (id: string, lang: Locale) => `/previews/voices/${encodeURIComponent(id.replace(":", "-"))}-${lang}.mp3`;
const presenterSrc = (id: string, ext: "mp4" | "jpg") => `/previews/presenters/${id}.${ext}`;

export function SpeakerForm(props: { t: T; d: D; save: string; saved: string; previewLang: Locale; voices: readonly VoiceOption[]; presenters: readonly PresenterOption[] }) {
  return (
    <MotionRoot>
      <Form {...props} />
    </MotionRoot>
  );
}

function Form({ t, d, save, saved, previewLang, voices, presenters }: Parameters<typeof SpeakerForm>[0]) {
  const [state, action] = useActionState(saveSpeakerAction, null);
  // One preview plays at a time, across voices and presenters. Previews are static files: playing costs nothing.
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => {
    audio.current?.pause();
  }, []);

  const toggleVoice = (id: string) => {
    if (playing === id) {
      audio.current?.pause();
      setPlaying(null);
      return;
    }
    audio.current?.pause();
    const a = new Audio(voiceSrc(id, previewLang));
    a.onended = () => setPlaying((p) => (p === id ? null : p));
    a.onerror = () => setPlaying((p) => (p === id ? null : p));
    audio.current = a;
    setPlaying(id);
    void a.play().catch(() => setPlaying(null));
  };

  const togglePresenter = (id: string) => {
    audio.current?.pause();
    setPlaying((p) => (p === id ? null : id));
  };

  const group = (gender: SpeakerGender) => ({
    voices: voices.filter((v) => v.gender === gender),
    presenters: presenters.filter((p) => p.gender === gender),
  });

  return (
    <form action={action} className="flex flex-col gap-6 rounded-3xl border border-border bg-surface p-6 shadow-soft">
      <div>
        <h2 className="text-lg font-semibold">{t.title}</h2>
        <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
      </div>
      <FormAlert state={state as FormState} success={saved} />

      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t.whoSpeaks}</legend>
        <div className="inline-flex rounded-xl border border-border p-1">
          {(["female", "male"] as const).map((g) => (
            <label key={g} className="cursor-pointer rounded-lg px-4 py-2 text-sm font-medium text-muted transition has-[:checked]:bg-brand has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/40">
              <input type="radio" name="speakerGender" value={g} defaultChecked={d.speakerGender === g} className="sr-only" />
              {t.gender[g]}
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">{t.whoSpeaksHint}</p>
      </fieldset>

      {(["female", "male"] as const).map((g) => {
        const { voices: vs, presenters: ps } = group(g);
        const voiceName = g === "female" ? "voiceFemaleId" : "voiceMaleId";
        const presenterName = g === "female" ? "presenterFemaleId" : "presenterMaleId";
        return (
          <section key={g} className="flex flex-col gap-4 border-t border-border pt-6">
            <h3 className="font-semibold">{t.sectionTitle[g]}</h3>

            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t.voice}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {vs.map((v) => (
                  <label key={v.id} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border p-3 transition has-[:checked]:border-brand has-[:checked]:bg-brand-50/50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/40">
                    <input type="radio" name={voiceName} value={v.id} defaultChecked={d[voiceName] === v.id} className="peer sr-only" />
                    <PlayButton playing={playing === v.id} label={`${t.play} ${v.name}`} stopLabel={t.stop} onClick={() => toggleVoice(v.id)} />
                    <span className="flex-1 text-sm font-medium">{v.name}</span>
                    <Check aria-hidden className="size-4 text-brand opacity-0 transition peer-checked:opacity-100" />
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t.presenter}</legend>
              <div className="flex flex-wrap gap-3">
                {ps.map((p) => (
                  <label key={p.id} className="group relative w-36 cursor-pointer overflow-hidden rounded-2xl border-2 border-transparent transition has-[:checked]:border-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/40">
                    <input type="radio" name={presenterName} value={p.id} defaultChecked={d[presenterName] === p.id} className="peer sr-only" />
                    <div className="relative aspect-[9/16] bg-border/40">
                      {playing === p.id ? (
                        <video
                          src={presenterSrc(p.id, "mp4")}
                          poster={presenterSrc(p.id, "jpg")}
                          autoPlay
                          playsInline
                          onEnded={() => setPlaying(null)}
                          onError={() => setPlaying(null)}
                          className="absolute inset-0 size-full object-cover"
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element -- tiny static poster, no optimisation needed
                        <img src={presenterSrc(p.id, "jpg")} alt="" loading="lazy" decoding="async" width={144} height={256} className="absolute inset-0 size-full object-cover" />
                      )}
                      <div className="absolute bottom-2 start-2">
                        <PlayButton playing={playing === p.id} label={`${t.play} ${p.name}`} stopLabel={t.stop} onClick={() => togglePresenter(p.id)} />
                      </div>
                    </div>
                    <span className="flex items-center justify-between px-3 py-2 text-sm font-medium">
                      {p.name}
                      <Check aria-hidden className="size-4 text-brand opacity-0 transition group-has-[:checked]:opacity-100" />
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>
        );
      })}

      <p className="text-xs text-muted">{t.note}</p>
      <div className="flex justify-end border-t border-border pt-5"><SubmitButton>{save}</SubmitButton></div>
    </form>
  );
}

function PlayButton({ playing, label, stopLabel, onClick }: { playing: boolean; label: string; stopLabel: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        // Inside a <label>: don't let the click also select the option.
        e.preventDefault();
        onClick();
      }}
      aria-label={playing ? stopLabel : label}
      aria-pressed={playing}
      className={cn("grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface shadow-soft transition hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40", playing && "border-brand text-brand")}
    >
      {playing ? <Bars /> : <Play aria-hidden className="size-4 translate-x-px rtl:-scale-x-100" />}
    </button>
  );
}

/** Small equaliser shown while a preview plays (still when the OS asks for reduced motion). */
function Bars() {
  return (
    <span aria-hidden className="relative flex h-4 items-end gap-0.5">
      {[0, 1, 2].map((i) => (
        <m.span
          key={i}
          className="w-1 rounded-full bg-current"
          initial={{ height: 6 }}
          animate={{ height: [6, 14, 8, 12, 6] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
        />
      ))}
    </span>
  );
}
