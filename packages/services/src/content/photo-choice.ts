import type { MediaFile } from "@marketmind/db";

/**
 * Which of the owner's photos a post is built on. Pure rules, no AI and no database:
 *  - a "reference" photo (the empty shop, the building, a dark or messy shot) only teaches the AI what the place
 *    looks like; it is never published as it is,
 *  - the photo must show what the post is about, so the copywriter's choices come first,
 *  - among those, and whenever a raw photo is published, the one other posts use least is taken.
 */
type Photo = Pick<MediaFile, "id" | "tags">;

export const isReference = (m: Pick<MediaFile, "tags">) => m.tags.includes("use:reference");

/** An ad or post the business already published (marked in memory by the pool): a source for a new design, never shown again. */
export const PAST_POST = "past-post";
export const isPastPost = (m: Pick<MediaFile, "tags">) => m.tags.includes(PAST_POST);

/** Photos fit to be shown as they are; when there are only reference photos, those. */
export function postable<T extends Photo>(images: T[]): T[] {
  const good = images.filter((m) => !isReference(m) && !isPastPost(m));
  return good.length ? good : images;
}

export interface PhotoChoice<T> {
  /** The photo the picture is designed from. */
  hero: T;
  /** Extra photos the designer looks at (the place, more products). */
  support: T[];
  /** Real photo to publish when no designed picture can be made: good enough to show, and not in another post if possible. */
  spare: T | null;
}

export function choosePhotos<T extends Photo>(images: T[], refs: string[], used: Map<string, number>, avoid: Set<string> = new Set()): PhotoChoice<T> | null {
  if (!images.length) return null;
  const wanted = [...new Set(refs.map((r) => images[Number(/^img(\d+)$/.exec(r.trim())?.[1]) - 1]).filter((m): m is T => !!m))];
  const times = (m: T) => (used.get(m.id) ?? 0) + (avoid.has(m.id) ? 1000 : 0);
  const leastUsed = (list: T[]) => list.reduce<T | null>((best, m) => (best && times(best) <= times(m) ? best : m), null);
  const pool = postable(images);
  // Showing what the post is about comes first; among the photos that do, the one least seen elsewhere.
  const hero = leastUsed(wanted.filter((m) => pool.includes(m))) ?? leastUsed(wanted.filter(isPastPost)) ?? leastUsed(pool)!;
  const real = pool.filter((m) => !isReference(m) && !isPastPost(m));
  const spare = real.includes(hero) && times(hero) === 0 ? hero : leastUsed(real);
  return { hero, support: wanted.filter((m) => m.id !== hero.id).slice(0, 2), spare };
}
