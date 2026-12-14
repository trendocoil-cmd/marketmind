import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { MotionRoot } from "@/components/motion/motion";
import { sessionToken } from "@/lib/session";

export default async function MarketingLayout({ children }: LayoutProps<"/">) {
  // Cookie presence is enough to pick "Dashboard" vs "Login" in the header.
  const signedIn = Boolean(await sessionToken());
  return (
    <MotionRoot>
    <div className="flex min-h-dvh flex-col">
      <SiteHeader signedIn={signedIn} />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
    </MotionRoot>
  );
}
