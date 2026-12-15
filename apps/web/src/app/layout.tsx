import type { Metadata, Viewport } from "next";
import { Rubik } from "next/font/google";
import { brand } from "@marketmind/core";
import { dirOf } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/server";
import { I18nProvider } from "@/i18n/client";
import { RegisterServiceWorker } from "@/components/pwa/register-sw";
import "./globals.css";

// Rubik covers Hebrew, Arabic and Latin with one consistent look.
const rubik = Rubik({ subsets: ["latin", "hebrew", "arabic"], variable: "--font-rubik", display: "swap" });

export const metadata: Metadata = {
  title: { default: `${brand.name} — Your AI Marketing Team`, template: `%s · ${brand.name}` },
  description: "AI that runs your business's social media marketing — from idea to published post.",
  metadataBase: new URL(brand.appUrl),
  applicationName: brand.shortName,
  // iPhone: opened from the home screen it runs full-screen like an app (and may receive notifications).
  appleWebApp: { capable: true, title: brand.shortName, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  const dict = await getDictionary(locale);
  return (
    <html
      lang={locale}
      dir={dirOf(locale)}
      className={rubik.variable}
      style={{ "--brand": brand.colors.primary, "--brand-accent": brand.colors.accent } as React.CSSProperties}
    >
      <body className="min-h-dvh">
        <I18nProvider locale={locale} dict={dict}>
          {children}
        </I18nProvider>
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
