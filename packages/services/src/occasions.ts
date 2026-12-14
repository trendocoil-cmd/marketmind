import type { Locale } from "@marketmind/db";

/**
 * Holidays and marketing occasions the AI plans around.
 *
 * Every occasion belongs to a community. A business celebrates "general" occasions plus the communities its
 * audience belongs to (BusinessProfile.holidayCommunities, inferred by the AI and editable by the owner),
 * so a bakery in Deir al-Asad greets for Eid al-Fitr and Christmas, and one in Tel Aviv for Rosh Hashanah.
 *
 * - greeting: the business posts a holiday greeting ("חג שמח" / "عيد مبارك") on the day, or on the eve
 *   for holidays that begin at sundown (Jewish holidays).
 * - commercial: worth a campaign in the `leadDays` before it.
 * - solemn: memorial / fast days: nothing promotional is published that day.
 *
 * Fixed-date events are computed; lunar and Hebrew-calendar dates come from a dated table (Islamic dates are
 * astronomical estimates: moon sighting may move them by a day). Extend the table yearly.
 */
export type Community = "general" | "jewish" | "muslim" | "christian" | "druze";
export const COMMUNITIES: Exclude<Community, "general">[] = ["jewish", "muslim", "christian", "druze"];

export interface Occasion {
  key: string;
  date: string; // YYYY-MM-DD (the holiday itself; eve = the day before)
  name: Record<Locale, string>;
  regions: string[];
  community: Community;
  /** Days before the date to start a campaign (commercial occasions). */
  leadDays: number;
  commercial: boolean;
  greeting: boolean;
  eve?: boolean;
  solemn?: boolean;
}

const N = (he: string, en: string, ar: string) => ({ he, en, ar });
type Base = Omit<Occasion, "date">;
const o = (key: string, name: Record<Locale, string>, community: Community, opts: Partial<Omit<Base, "key" | "name" | "community">> = {}): Base => ({
  key, name, community, regions: opts.regions ?? ["*"], leadDays: opts.leadDays ?? 7, commercial: opts.commercial ?? true, greeting: opts.greeting ?? true, eve: opts.eve, solemn: opts.solemn,
});

const FIXED: (Base & { md: string })[] = [
  { md: "01-01", ...o("new_year", N("ראש השנה האזרחית", "New Year", "رأس السنة الميلادية"), "general", { leadDays: 10 }) },
  { md: "02-14", ...o("valentines", N("יום האהבה (ולנטיין)", "Valentine's Day", "عيد الحب"), "general", { leadDays: 10, greeting: false }) },
  { md: "03-08", ...o("womens_day", N("יום האישה הבינלאומי", "International Women's Day", "يوم المرأة العالمي"), "general", { leadDays: 5 }) },
  { md: "03-21", ...o("mothers_day_arab", N("יום האם", "Mother's Day", "عيد الأم"), "general", { regions: ["IL", "PS", "JO", "EG", "LB", "SA", "AE"], leadDays: 10 }) },
  { md: "04-25", ...o("nabi_shuayb", N("חג הנביא שועייב", "Nabi Shu'ayb Festival", "زيارة النبي شعيب"), "druze", { regions: ["IL"], leadDays: 5, commercial: false }) },
  { md: "05-01", ...o("labour_day", N("יום הפועלים", "Labour Day", "عيد العمال"), "general", { leadDays: 3, commercial: false, greeting: false }) },
  { md: "10-31", ...o("halloween", N("הלואין", "Halloween", "الهالوين"), "general", { regions: ["US", "GB", "CA"], greeting: false }) },
  { md: "11-11", ...o("singles_day", N("יום הרווקים (11.11)", "Singles' Day (11.11)", "يوم العزاب 11.11"), "general", { leadDays: 5, greeting: false }) },
  { md: "12-25", ...o("christmas", N("חג המולד", "Christmas", "عيد الميلاد المجيد"), "christian", { leadDays: 14, eve: true }) },
  { md: "12-31", ...o("nye", N("סילבסטר", "New Year's Eve", "ليلة رأس السنة"), "general", { leadDays: 7, greeting: false }) },
];

const J = (key: string, name: Record<Locale, string>, opts: Partial<Base> = {}) => o(key, name, "jewish", { regions: ["IL"], eve: true, ...opts });
const M = (key: string, name: Record<Locale, string>, opts: Partial<Base> = {}) => o(key, name, "muslim", opts);
const C = (key: string, name: Record<Locale, string>, opts: Partial<Base> = {}) => o(key, name, "christian", opts);
const at = (date: string, b: Base): Occasion => ({ ...b, date });

const HANUKKAH = J("hanukkah", N("חנוכה", "Hanukkah", "عيد الأنوار (حانوكا)"), { leadDays: 10 });
const TU_BISHVAT = J("tu_bishvat", N("ט״ו בשבט", "Tu BiShvat", "طو بشباط"), { leadDays: 5, commercial: false, eve: false });
const PURIM = J("purim", N("פורים", "Purim", "عيد المساخر"), { leadDays: 10 });
const PASSOVER = J("passover", N("פסח", "Passover", "عيد الفصح اليهودي"), { leadDays: 21 });
const HOLOCAUST_DAY = J("yom_hashoah", N("יום הזיכרון לשואה ולגבורה", "Holocaust Remembrance Day", "يوم ذكرى المحرقة"), { solemn: true, greeting: false, commercial: false });
const MEMORIAL_DAY = J("yom_hazikaron", N("יום הזיכרון לחללי מערכות ישראל", "Israeli Memorial Day", "يوم الذكرى"), { solemn: true, greeting: false, commercial: false });
const INDEPENDENCE = J("independence_day_il", N("יום העצמאות", "Israeli Independence Day", "يوم الاستقلال"), { leadDays: 5 });
const LAG_BAOMER = J("lag_baomer", N("ל״ג בעומר", "Lag BaOmer", "لاغ بعومر"), { commercial: false, greeting: false });
const SHAVUOT = J("shavuot", N("שבועות", "Shavuot", "عيد الأسابيع"));
const ROSH_HASHANA = J("rosh_hashana", N("ראש השנה", "Rosh Hashanah", "رأس السنة العبرية"), { leadDays: 21 });
const YOM_KIPPUR = J("yom_kippur", N("יום כיפור", "Yom Kippur", "يوم الغفران"), { solemn: true, commercial: false });
const SUKKOT = J("sukkot", N("סוכות", "Sukkot", "عيد العرش"));

const RAMADAN = M("ramadan", N("תחילת הרמדאן", "Start of Ramadan", "بداية شهر رمضان"), { leadDays: 10 });
const EID_FITR = M("eid_al_fitr", N("עיד אל-פיטר", "Eid al-Fitr", "عيد الفطر"), { leadDays: 14 });
const EID_ADHA = { ...M("eid_al_adha", N("עיד אל-אדחא", "Eid al-Adha", "عيد الأضحى"), { leadDays: 10 }) };
const HIJRI_NEW_YEAR = M("hijri_new_year", N("ראש השנה ההג׳רית", "Islamic New Year", "رأس السنة الهجرية"), { commercial: false });
const MAWLID = M("mawlid", N("יום הולדת הנביא (מולד)", "Mawlid an-Nabi", "المولد النبوي الشريف"), { commercial: false });
const EASTER = C("easter", N("חג הפסחא", "Easter", "عيد الفصح المجيد"), { leadDays: 10 });
const EASTER_ORTHODOX = C("easter_orthodox", N("חג הפסחא (אורתודוקסי)", "Orthodox Easter", "عيد الفصح المجيد (الشرقي)"), { leadDays: 10 });

const DATED: Occasion[] = [
  // Commercial (general)
  at("2026-11-27", o("black_friday", N("בלאק פריידי", "Black Friday", "الجمعة السوداء"), "general", { leadDays: 14, greeting: false })),
  at("2027-11-26", o("black_friday", N("בלאק פריידי", "Black Friday", "الجمعة السوداء"), "general", { leadDays: 14, greeting: false })),
  at("2027-11-29", o("cyber_monday", N("סייבר מאנדיי", "Cyber Monday", "الإثنين الإلكتروني"), "general", { leadDays: 3, greeting: false })),
  at("2027-05-09", o("mothers_day", N("יום האם", "Mother's Day", "عيد الأم"), "general", { regions: ["US", "CA"], leadDays: 10 })),
  at("2027-09-01", o("back_to_school", N("חזרה ללימודים", "Back to School", "العودة إلى المدارس"), "general", { leadDays: 14, greeting: false })),
  at("2028-09-01", o("back_to_school", N("חזרה ללימודים", "Back to School", "العودة إلى المدارس"), "general", { leadDays: 14, greeting: false })),
  // Jewish (first day; greeting goes out on the eve)
  at("2026-12-05", HANUKKAH),
  at("2027-01-23", TU_BISHVAT), at("2027-03-23", PURIM), at("2027-04-22", PASSOVER), at("2027-05-04", HOLOCAUST_DAY),
  at("2027-05-11", MEMORIAL_DAY), at("2027-05-12", INDEPENDENCE), at("2027-05-25", LAG_BAOMER), at("2027-06-11", SHAVUOT),
  at("2027-10-02", ROSH_HASHANA), at("2027-10-11", YOM_KIPPUR), at("2027-10-16", SUKKOT), at("2027-12-25", HANUKKAH),
  at("2028-02-12", TU_BISHVAT), at("2028-03-12", PURIM), at("2028-04-11", PASSOVER), at("2028-05-31", SHAVUOT),
  at("2028-09-21", ROSH_HASHANA), at("2028-09-30", YOM_KIPPUR), at("2028-10-05", SUKKOT), at("2028-12-13", HANUKKAH),
  // Muslim (estimates)
  at("2027-02-08", RAMADAN), at("2027-03-10", EID_FITR), at("2027-05-16", EID_ADHA), at("2027-06-06", HIJRI_NEW_YEAR), at("2027-08-15", MAWLID),
  at("2028-01-28", RAMADAN), at("2028-02-26", EID_FITR), at("2028-05-05", EID_ADHA), at("2028-05-25", HIJRI_NEW_YEAR), at("2028-08-03", MAWLID),
  // Druze also celebrate Eid al-Adha
  at("2027-05-16", { ...EID_ADHA, key: "eid_al_adha_druze", community: "druze" }), at("2028-05-05", { ...EID_ADHA, key: "eid_al_adha_druze", community: "druze" }),
  // Christian
  at("2027-03-28", EASTER), at("2027-05-02", EASTER_ORTHODOX), at("2028-04-16", EASTER),
];

/** Communities a business celebrates when the owner/AI hasn't said: a sensible default from the content language. */
export function defaultCommunities(contentLanguage: Locale): Exclude<Community, "general">[] {
  return contentLanguage === "he" ? ["jewish"] : contentLanguage === "ar" ? ["muslim", "christian"] : [];
}

/**
 * Occasions between two dates for a country.
 * `communities` limits religious holidays to the ones the business celebrates (general ones always apply);
 * omit it to get everything (e.g. an admin view).
 */
export function occasionsBetween(
  from: Date, to: Date, country = "IL",
  importantDates: { label: string; date: string; recurring?: boolean }[] = [],
  communities?: string[],
): Occasion[] {
  const out: Occasion[] = [];
  const inRange = (d: string) => {
    const t = new Date(`${d}T12:00:00Z`).getTime();
    return t >= from.getTime() && t <= to.getTime();
  };
  for (let y = from.getUTCFullYear(); y <= to.getUTCFullYear(); y++) {
    for (const f of FIXED) {
      const date = `${y}-${f.md}`;
      if (inRange(date)) {
        const { md: _md, ...rest } = f;
        out.push({ ...rest, date });
      }
    }
    for (const d of importantDates) {
      const md = d.date.slice(5, 10);
      const date = d.recurring ? `${y}-${md}` : d.date.slice(0, 10);
      if (inRange(date)) out.push({ key: `custom_${md}`, date, name: { he: d.label, en: d.label, ar: d.label }, regions: ["*"], community: "general", leadDays: 7, commercial: true, greeting: true });
    }
  }
  for (const d of DATED) if (inRange(d.date)) out.push(d);
  return out
    .filter((x) => x.regions.includes("*") || x.regions.includes(country.toUpperCase()))
    .filter((x) => !communities || x.community === "general" || communities.includes(x.community))
    .sort((a, b) => a.date.localeCompare(b.date))
    // One entry per holiday and day (Eid al-Adha is both Muslim and Druze).
    .filter((x, i, arr) => arr.findIndex((y) => y.name.en === x.name.en && y.date === x.date) === i);
}

/** The occasions THIS business marks: its country, its own important dates and the communities it celebrates. */
export function occasionsForBusiness(
  from: Date, to: Date,
  b: { country: string | null; languages: Locale[] },
  p: { importantDates?: unknown; holidayCommunities?: string[]; contentLanguage?: Locale } | null | undefined,
): Occasion[] {
  const communities = p?.holidayCommunities?.length ? p.holidayCommunities : defaultCommunities(p?.contentLanguage ?? b.languages[0] ?? "he");
  return occasionsBetween(from, to, b.country ?? "IL", (p?.importantDates as { label: string; date: string; recurring?: boolean }[] | null) ?? [], communities);
}
