/**
 * Feature message namespaces, loaded on demand by server components (`getMessages(ns)`).
 * Client components receive the slice they need as props.
 */
export const NAMESPACES = {
  landing: () => import("./landing"),
  auth: () => import("./auth"),
  onboarding: () => import("./onboarding"),
  app: () => import("./app"),
  content: () => import("./content"),
  growth: () => import("./growth"),
  settings: () => import("./settings"),
  admin: () => import("./admin"),
  legal: () => import("./legal"),
};

export type Namespace = keyof typeof NAMESPACES;
export type Messages<N extends Namespace> = Awaited<ReturnType<(typeof NAMESPACES)[N]>>["default"]["he"];
