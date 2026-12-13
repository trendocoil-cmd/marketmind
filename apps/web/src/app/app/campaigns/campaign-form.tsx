"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form";
import { Input, Label, Textarea } from "@/components/ui/primitives";
import type { Messages } from "@/i18n/messages";
import { createCampaignAction } from "../content-actions";

export function CampaignForm({ t, defaults, open: initialOpen }: { t: Messages<"content">["campaigns"]; defaults: { name?: string; occasionKey?: string; startDate: string; endDate: string }; open: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <Button variant="gradient" onClick={() => setOpen(true)}><Plus className="size-4" />{t.new}</Button>;
  return (
    <form
      className="flex flex-col gap-4 rounded-3xl border border-border bg-surface p-5 shadow-soft sm:p-6"
      action={(fd) => start(async () => {
        setError(null);
        const s = (k: string) => (fd.get(k) as string | null)?.trim() || undefined;
        const r = await createCampaignAction({
          name: s("name") ?? "", goal: s("goal"), offer: s("offer"), products: s("products"), startDate: s("startDate") ?? "", endDate: s("endDate") ?? "",
          occasionKey: defaults.occasionKey, posts: Number(s("posts") ?? 3), reels: Number(s("reels") ?? 1), stories: Number(s("stories") ?? 0),
        });
        if (!r.ok) setError(r.error);
        else { setOpen(false); router.push("/app/campaigns"); router.refresh(); }
      })}
    >
      <h2 className="text-lg font-semibold">{t.new}</h2>
      {error && <FormAlert state={{ ok: false, error }} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-name">{t.form.name}</Label><Input id="c-name" name="name" defaultValue={defaults.name} required maxLength={120} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-offer">{t.form.offer}</Label><Input id="c-offer" name="offer" maxLength={300} /></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-goal">{t.form.goal}</Label><Input id="c-goal" name="goal" maxLength={300} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-products">{t.form.products}</Label><Textarea id="c-products" name="products" rows={1} className="min-h-11" /></div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-start">{t.form.start}</Label><Input id="c-start" type="date" name="startDate" defaultValue={defaults.startDate} required /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-end">{t.form.end}</Label><Input id="c-end" type="date" name="endDate" defaultValue={defaults.endDate} required /></div>
      </div>
      <div className="grid grid-cols-3 gap-4">
        {(["posts", "reels", "stories"] as const).map((k) => (
          <div key={k} className="flex flex-col gap-1.5"><Label htmlFor={`c-${k}`}>{t.form[k]}</Label><Input id={`c-${k}`} type="number" min={0} max={30} name={k} defaultValue={k === "posts" ? 3 : k === "reels" ? 1 : 0} /></div>
        ))}
      </div>
      <Button type="submit" variant="gradient" loading={pending} className="self-start">{t.form.submit}</Button>
    </form>
  );
}
