import { PageHeader } from "@/components/ui/page";
import { getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { SettingsTabs } from "./tabs";

export default async function SettingsLayout({ children }: LayoutProps<"/app/settings">) {
  const ctx = await requireBusiness();
  const t = await getMessages("settings", await getLocale());
  const p = ctx.permissions;
  const tabs = [
    { href: "/app/settings", label: t.tabs.business, show: p.includes("brand.edit") },
    { href: "/app/settings/brand", label: t.tabs.brand, show: p.includes("brand.edit") },
    { href: "/app/settings/voice", label: t.tabs.voice, show: p.includes("brand.edit") },
    { href: "/app/settings/automation", label: t.tabs.automation, show: p.includes("settings.manage") },
    { href: "/app/settings/notifications", label: t.tabs.notifications, show: true },
    { href: "/app/settings/team", label: t.tabs.team, show: true },
    { href: "/app/settings/account", label: t.tabs.account, show: true },
    { href: "/app/settings/privacy", label: t.tabs.privacy, show: true },
  ].filter((x) => x.show);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t.title} />
      <SettingsTabs tabs={tabs} />
      <div className="mt-6 flex flex-col gap-6">{children}</div>
    </div>
  );
}
