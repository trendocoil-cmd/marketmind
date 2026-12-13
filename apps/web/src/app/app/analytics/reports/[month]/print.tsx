"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function PrintButton({ label, icon }: { label: string; icon: ReactNode }) {
  return <Button size="sm" variant="secondary" onClick={() => window.print()}>{icon} {label}</Button>;
}
