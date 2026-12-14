import assert from "node:assert/strict";
import { test } from "node:test";
import { occasionsBetween, occasionsForBusiness } from "./occasions";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

test("each business marks its own community's holidays plus general ones", () => {
  const dec = [d("2026-12-01"), d("2027-01-02")] as const;
  const arab = occasionsForBusiness(...dec, { country: "IL", languages: ["ar"] }, { holidayCommunities: ["muslim", "christian"] }).map((o) => o.key);
  assert.ok(arab.includes("christmas") && arab.includes("new_year") && !arab.includes("hanukkah"));
  const jewish = occasionsForBusiness(...dec, { country: "IL", languages: ["he"] }, { holidayCommunities: [] }).map((o) => o.key);
  assert.ok(jewish.includes("hanukkah") && jewish.includes("new_year") && !jewish.includes("christmas"), "default from Hebrew content language");
});

test("solemn days are flagged and Eid al-Adha is not doubled for Muslim + Druze", () => {
  const oct = occasionsBetween(d("2027-10-01"), d("2027-10-20"), "IL", [], ["jewish"]);
  assert.equal(oct.find((o) => o.key === "yom_kippur")?.solemn, true);
  const may = occasionsBetween(d("2027-05-10"), d("2027-05-20"), "IL", [], ["muslim", "druze"]).filter((o) => o.name.en === "Eid al-Adha");
  assert.equal(may.length, 1);
});
