"use client";

import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useFormStatus } from "react-dom";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Button, type ButtonProps } from "./button";
import { Input, Label } from "./primitives";
import { cn } from "@/lib/cn";

export type FormState = { ok: true; message?: string; data?: unknown } | { ok: false; error: string; fieldErrors?: Record<string, string> } | null;

export function Field({ label, name, error, hint, className, children, ...props }: { label: ReactNode; name: string; error?: string; hint?: ReactNode; children?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = props.id ?? `f-${name}`;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children ?? <Input id={id} name={name} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined} {...props} />}
      {error ? (
        <p id={`${id}-err`} className="text-xs font-medium text-danger">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function SubmitButton({ children, ...props }: ButtonProps) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" loading={pending} {...props}>
      {children}
    </Button>
  );
}

export function FormAlert({ state, success }: { state: FormState; success?: string }) {
  if (!state) return null;
  if (state.ok) {
    const msg = state.message ?? success;
    if (!msg) return null;
    return (
      <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> {msg}
      </div>
    );
  }
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800">
      <AlertCircle className="mt-0.5 size-4 shrink-0" /> {state.error}
    </div>
  );
}

export const fieldError = (state: FormState, name: string) => (state && !state.ok ? state.fieldErrors?.[name] : undefined);
