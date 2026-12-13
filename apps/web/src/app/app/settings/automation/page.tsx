import { getEntitlements } from "@marketmind/services/entitlements";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { AutomationForm } from "./form";

export const metadata: Metadata = { title: "Automation" };

export default async function AutomationPage() {
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("settings.manage")) redirect("/app/settings/notifications");
  const s = await getMessages("settings", await getLocale());
  const ent = await getEntitlements(ctx.business.id);
  const b = ctx.business;
  return (
    <AutomationForm
      t={s.automation}
      save={s.save}
      saved={s.saved}
      whatsappAllowed={(ent.limits["feature.whatsapp_approval"] ?? 0) > 0 || b.whatsappApprovals}
      timezones={Intl.supportedValuesOf("timeZone")}
      d={{
        approvalMode: b.approvalMode, requireOwnerApproval: b.requireOwnerApproval, allowTeamApproval: b.allowTeamApproval, autoGenerateMonthly: b.autoGenerateMonthly,
        autoSchedule: b.autoSchedule, autoAnalyze: b.autoAnalyze, autoNextMonthPlan: b.autoNextMonthPlan, autoNotifyApproval: b.autoNotifyApproval,
        whatsappApprovals: b.whatsappApprovals, defaultPostTime: b.defaultPostTime, timezone: b.timezone,
      }}
    />
  );
}
