/** Helpers for turning friendly textarea input into structured Brand Brain data. */
export const lines = (s?: string | null) => (s ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 50);
export const list = (s?: string | null) => (s ?? "").split(/[,\n،]/).map((x) => x.trim()).filter(Boolean).slice(0, 50);

/** "Cold brew — 18₪" / "Cold brew - 18" / "Cold brew" → { name, price? } */
export function parseProducts(s?: string | null) {
  return lines(s).map((l) => {
    const [name, ...rest] = l.split(/\s+[—–-]\s+|:\s+/);
    const price = rest.join(" ").trim();
    return price ? { name: name!.trim(), price } : { name: l };
  });
}

export function productsToText(v: unknown): string {
  if (!Array.isArray(v)) return "";
  return v.map((p: { name?: string; price?: string }) => (p.price ? `${p.name} — ${p.price}` : (p.name ?? ""))).filter(Boolean).join("\n");
}
