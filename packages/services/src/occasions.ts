import type { Locale } from "@marketmind/db";

/**
 * Marketing occasions the AI plans campaigns around. Fixed-date events are computed;
 * lunar/Hebrew-calendar events use a dated table (extend yearly or swap for a holiday API later).
 * `regions` limits suggestions to businesses whose country matches ("*" = everyone).
 */
export interface Occasion {
  key: string;
  date: string; // YYYY-MM-DD
  name: Record<Locale, string>;
  regions: string[];
  /** Days before the date to start the campaign. */
  leadDays: number;
  commercial: boolean;
}

const N = (he: string, en: string, ar: string) => ({ he, en, ar });

const fixed = (md: string, key: string, name: Record<Locale, string>, regions: string[], leadDays: number, commercial = true) => ({ md, key, name, regions, leadDays, commercial });

const FIXED_EVENTS = [
  fixed("01-01", "new_year", N("ראש השנה האזרחית", "New Year", "رأس السنة الميلادية"), ["*"], 10),
  fixed("02-14", "valentines", N("יום האהבה (ולנטיין)", "Valentine's Day", "عيد الحب"), ["*"], 10),
  fixed("03-08", "womens_day", N("יום האישה הבינלאומי", "International Women's Day", "يوم المرأة العالمي"), ["*"], 5),
  fixed("05-01", "labour_day", N("יום הפועלים", "Labour Day", "عيد العمال"), ["*"], 3, false),
  fixed("10-31", "halloween", N("הלואין", "Halloween", "الهالوين"), ["US", "GB", "CA"], 7),
  fixed("11-11", "singles_day", N("יום הרווקים (11.11)", "Singles' Day (11.11)", "يوم العزاب 11.11"), ["*"], 5),
  fixed("12-24", "christmas_eve", N("ערב חג המולד", "Christmas Eve", "ليلة عيد الميلاد"), ["*"], 3),
  fixed("12-25", "christmas", N("חג המולד", "Christmas", "عيد الميلاد المجيد"), ["*"], 14),
  fixed("12-31", "nye", N("סילבסטר", "New Year's Eve", "ليلة رأس السنة"), ["*"], 7),
];

const DATED: Occasion[] = [
  // Black Friday / Cyber Monday
  { key: "black_friday", date: "2026-11-27", name: N("בלאק פריידי", "Black Friday", "الجمعة السوداء"), regions: ["*"], leadDays: 14, commercial: true },
  { key: "cyber_monday", date: "2026-11-30", name: N("סייבר מאנדיי", "Cyber Monday", "الإثنين الإلكتروني"), regions: ["*"], leadDays: 3, commercial: true },
  { key: "black_friday", date: "2027-11-26", name: N("בלאק פריידי", "Black Friday", "الجمعة السوداء"), regions: ["*"], leadDays: 14, commercial: true },
  { key: "cyber_monday", date: "2027-11-29", name: N("סייבר מאנדיי", "Cyber Monday", "الإثنين الإلكتروني"), regions: ["*"], leadDays: 3, commercial: true },
  // Jewish holidays (first day)
  { key: "hanukkah", date: "2026-12-05", name: N("חנוכה", "Hanukkah", "عيد الأنوار (حانوكا)"), regions: ["IL"], leadDays: 10, commercial: true },
  { key: "tu_bishvat", date: "2027-01-23", name: N("ט״ו בשבט", "Tu BiShvat", "طو بشباط"), regions: ["IL"], leadDays: 5, commercial: false },
  { key: "purim", date: "2027-03-23", name: N("פורים", "Purim", "عيد المساخر"), regions: ["IL"], leadDays: 10, commercial: true },
  { key: "passover", date: "2027-04-22", name: N("פסח", "Passover", "عيد الفصح اليهودي"), regions: ["IL"], leadDays: 21, commercial: true },
  { key: "independence_day_il", date: "2027-05-12", name: N("יום העצמאות", "Israeli Independence Day", "يوم الاستقلال"), regions: ["IL"], leadDays: 5, commercial: true },
  { key: "shavuot", date: "2027-06-11", name: N("שבועות", "Shavuot", "عيد الأسابيع"), regions: ["IL"], leadDays: 7, commercial: true },
  { key: "rosh_hashana", date: "2027-10-02", name: N("ראש השנה", "Rosh Hashanah", "رأس السنة العبرية"), regions: ["IL"], leadDays: 21, commercial: true },
  { key: "sukkot", date: "2027-10-16", name: N("סוכות", "Sukkot", "عيد العرش"), regions: ["IL"], leadDays: 7, commercial: true },
  { key: "hanukkah", date: "2027-12-25", name: N("חנוכה", "Hanukkah", "عيد الأنوار (حانوكا)"), regions: ["IL"], leadDays: 10, commercial: true },
  // Muslim holidays (approximate — moon sighting may shift by a day)
  { key: "ramadan", date: "2027-02-08", name: N("רמדאן", "Ramadan", "رمضان"), regions: ["*"], leadDays: 10, commercial: true },
  { key: "eid_al_fitr", date: "2027-03-10", name: N("עיד אל-פיטר", "Eid al-Fitr", "عيد الفطر"), regions: ["*"], leadDays: 14, commercial: true },
  { key: "eid_al_adha", date: "2027-05-16", name: N("עיד אל-אדחא", "Eid al-Adha", "عيد الأضحى"), regions: ["*"], leadDays: 10, commercial: true },
  { key: "ramadan", date: "2028-01-28", name: N("רמדאן", "Ramadan", "رمضان"), regions: ["*"], leadDays: 10, commercial: true },
  // Seasonal
  { key: "mothers_day", date: "2027-05-09", name: N("יום האם", "Mother's Day", "عيد الأم"), regions: ["US", "CA"], leadDays: 10, commercial: true },
  { key: "mothers_day_arab", date: "2027-03-21", name: N("יום האם", "Mother's Day", "عيد الأم"), regions: ["*"], leadDays: 10, commercial: true },
  { key: "back_to_school", date: "2027-09-01", name: N("חזרה ללימודים", "Back to School", "العودة إلى المدارس"), regions: ["*"], leadDays: 14, commercial: true },
  { key: "summer_sale", date: "2027-07-01", name: N("מבצעי קיץ", "Summer Sale", "تخفيضات الصيف"), regions: ["*"], leadDays: 7, commercial: true },
];


export function occasionsBetween(from: Date, to: Date, country = "IL", importantDates: { label: string; date: string; recurring?: boolean }[] = []): Occasion[] {
  const out: Occasion[] = [];
  const inRange = (d: string) => {
    const t = new Date(`${d}T12:00:00Z`).getTime();
    return t >= from.getTime() && t <= to.getTime();
  };
  for (let y = from.getUTCFullYear(); y <= to.getUTCFullYear(); y++) {
    for (const f of FIXED_EVENTS) {
      const date = `${y}-${f.md}`;
      if (inRange(date)) out.push({ key: f.key, date, name: f.name, regions: f.regions, leadDays: f.leadDays, commercial: f.commercial });
    }
    for (const d of importantDates) {
      const md = d.date.slice(5, 10);
      const date = d.recurring ? `${y}-${md}` : d.date.slice(0, 10);
      if (inRange(date)) out.push({ key: `custom_${md}`, date, name: { he: d.label, en: d.label, ar: d.label }, regions: ["*"], leadDays: 7, commercial: true });
    }
  }
  for (const d of DATED) if (inRange(d.date)) out.push(d);
  return out
    .filter((o) => o.regions.includes("*") || o.regions.includes(country.toUpperCase()))
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((o, i, arr) => arr.findIndex((x) => x.key === o.key && x.date === o.date) === i);
}
