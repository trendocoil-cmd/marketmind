/**
 * Feature message namespaces keep he / en / ar side by side. Hebrew is the source shape;
 * `Widen` forces en + ar to provide exactly the same keys (compile error if one is missing).
 */
export type Widen<T> = T extends string ? string : T extends readonly (infer U)[] ? Widen<U>[] : { [K in keyof T]: Widen<T[K]> };

export function defineMessages<const T>(m: { he: T; en: Widen<T>; ar: Widen<T> }) {
  return m as unknown as { he: Widen<T>; en: Widen<T>; ar: Widen<T> };
}

/** Replace {name} placeholders. */
export function fmt(template: string, vars: Record<string, string | number | undefined | null>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}
