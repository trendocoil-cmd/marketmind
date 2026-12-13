"use client";

import { STATUS_COLORS, type ContentStatus } from "@marketmind/core";
import { Badge } from "@/components/ui/primitives";
import { useI18n } from "@/i18n/client";

export function StatusBadge({ status }: { status: ContentStatus }) {
  const { dict } = useI18n();
  return (
    <Badge tone={STATUS_COLORS[status] as never}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {dict.status[status]}
    </Badge>
  );
}
