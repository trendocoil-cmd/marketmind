import { prisma } from "@marketmind/db";
import { EMAIL_BY_DEFAULT } from "@marketmind/services/notifications";
import type { Metadata } from "next";
import { getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import type { PrefType } from "../actions";
import { PrefsForm } from "./form";
import { PushCard } from "./push-card";
import { pushPublicKey } from "@marketmind/services/push";

export const metadata: Metadata = { title: "Notifications" };

const TYPES: PrefType[] = ["APPROVAL_REQUIRED", "CONTENT_READY", "CONTENT_SCHEDULED", "CONTENT_PUBLISHED", "PUBLISH_FAILED", "MONTHLY_REPORT_READY", "NEW_INSIGHT", "SOCIAL_DISCONNECTED", "CREDITS_LOW", "PAYMENT_FAILED", "SUBSCRIPTION_EXPIRING"];

export default async function NotificationSettingsPage() {
  const ctx = await requireBusiness();
  const s = await getMessages("settings", await getLocale());
  const prefs = await prisma.notificationPreference.findMany({ where: { businessId: ctx.business.id, userId: ctx.user.id } });
  const on = TYPES.flatMap((type) =>
    (["PUSH", "EMAIL", "WHATSAPP"] as const)
      .filter((ch) => prefs.find((p) => p.type === type && p.channel === ch)?.enabled ?? (ch === "PUSH" || (ch === "EMAIL" && EMAIL_BY_DEFAULT.has(type))))
      .map((ch) => `${type}:${ch}`),
  );
  return (
    <div className="flex flex-col gap-6">
      <PushCard t={s.notifications.push} publicKey={pushPublicKey()} />
      <PrefsForm t={s.notifications} save={s.save} saved={s.saved} types={TYPES} on={on} hasPhone={!!ctx.user.phone} />
    </div>
  );
}
