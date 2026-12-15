/**
 * Product branding — the ONLY place the product name, domain, logo and colors are defined.
 * Every value can be overridden by environment variables so a rename / white-label needs no code change.
 */
export const brand = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME ?? "MarketMind AI",
  shortName: process.env.NEXT_PUBLIC_BRAND_SHORT_NAME ?? "MarketMind",
  domain: process.env.NEXT_PUBLIC_BRAND_DOMAIN ?? "marketmind.ai",
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  logoUrl: process.env.NEXT_PUBLIC_BRAND_LOGO_URL ?? "/brand/logo.svg",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@marketmind.ai",
  colors: {
    // Used to generate the CSS theme variables (see apps/web/src/app/globals.css)
    primary: process.env.NEXT_PUBLIC_BRAND_PRIMARY ?? "#5B3DF5",
    accent: process.env.NEXT_PUBLIC_BRAND_ACCENT ?? "#FFB020",
  },
  social: {
    instagram: process.env.NEXT_PUBLIC_BRAND_INSTAGRAM ?? "",
    facebook: process.env.NEXT_PUBLIC_BRAND_FACEBOOK ?? "",
    linkedin: process.env.NEXT_PUBLIC_BRAND_LINKEDIN ?? "",
  },
} as const;

export type Brand = typeof brand;
