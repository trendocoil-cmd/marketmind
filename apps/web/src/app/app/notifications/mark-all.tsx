"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { markNotificationsRead } from "../actions";

export function MarkAllRead({ label }: { label: string }) {
  const [pending, start] = useTransition();
  return <Button variant="secondary" size="sm" loading={pending} onClick={() => start(async () => { await markNotificationsRead({}); })}>{label}</Button>;
}
