import type { MetadataRoute } from "next";
import { brand } from "@marketmind/core";

/** Installable app (PWA): owners add MarketMind to their home screen and get notifications from it. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: brand.shortName,
    short_name: brand.shortName,
    description: "AI marketing team for small businesses",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    dir: "rtl",
    lang: "he",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
