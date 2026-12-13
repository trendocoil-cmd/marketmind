import { LogOut } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { getDictionary } from "@/i18n/server";
import { logoutAction } from "../(auth)/actions";

export default async function OnboardingLayout({ children }: LayoutProps<"/onboarding">) {
  const dict = await getDictionary();
  return (
    <div className="min-h-dvh bg-[radial-gradient(1200px_circle_at_50%_-20%,color-mix(in_oklab,var(--brand)_10%,transparent),transparent)]">
      <header className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
        <Link href="/"><Logo /></Link>
        <div className="flex items-center gap-4">
          <LanguageSwitcher />
          <form action={logoutAction}>
            <button className="flex items-center gap-1.5 text-sm text-muted hover:text-foreground"><LogOut className="size-4" />{dict.common.logout}</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-20 pt-4 sm:px-6">{children}</main>
    </div>
  );
}
