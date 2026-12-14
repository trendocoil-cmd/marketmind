import assert from "node:assert/strict";
import { test } from "node:test";
import type { BusinessProfile } from "@marketmind/db";
import { mergeAutofill, type AutofillResult } from "./agents/autofill";

const ai: AutofillResult = {
  businessDescription: "", services: [], holidayCommunities: ["muslim"],
  brandStyles: ["luxury", "modern", "professional", "bold"], toneOfVoice: "professional", brandColors: ["#203D5D", "not-a-color", "#a57b40"],
  preferredCtas: ["Book a call"], doNotSay: ["Guaranteed results"], preferredHashtags: ["#branding", "web design"],
  audienceDescription: "Small business owners", audienceAgeMin: 5, audienceAgeMax: 200, audienceGender: "all", audienceType: "B2B",
  audienceRegions: ["Galilee"], audienceInterests: ["growth"], customerPains: ["outdated website"], marketingGoals: ["more_leads"],
  uniqueSellingPoints: ["Premium design"], summary: "s", sources: [],
};

test("auto-fill fills empty / untouched fields and never overwrites the owner's answers", () => {
  const owner = {
    brandStyles: [], toneOfVoice: "friendly", brandColors: ["#6D4AFF"], fonts: [], preferredCtas: ["Call us"], doNotSay: [], preferredHashtags: [],
    marketingGoals: [], uniqueSellingPoints: [], audienceDescription: "Parents of toddlers", audienceRegions: [], audienceInterests: [], customerTypes: [],
    audienceAgeMin: 25, audienceAgeMax: 40, audienceGender: "female", audienceType: "B2C",
  } as unknown as BusinessProfile;
  const out = mergeAutofill(owner, ai, { fonts: ["Manrope"] });
  assert.deepEqual(out.brandStyles, ["luxury", "modern", "professional"]); // clamped to 3
  assert.equal(out.toneOfVoice, "professional"); // "friendly" with no styles = untouched default
  assert.deepEqual(out.brandColors, ["#203d5d", "#a57b40"]); // picker default replaced, invalid hex dropped
  assert.deepEqual(out.preferredHashtags, ["branding", "webdesign"]);
  assert.equal(out.preferredCtas, undefined); // owner's CTA kept
  assert.equal(out.audienceDescription, undefined); // owner's audience kept
  assert.equal(out.audienceGender, undefined);
  assert.equal(out.audienceType, undefined);
  assert.equal(out.audienceAgeMin, undefined);
  assert.deepEqual(out.audienceRegions, ["Galilee"]);
  assert.deepEqual(out.fonts, ["Manrope"]);
});

test("auto-fill clamps ages for an untouched audience", () => {
  const out = mergeAutofill(null, ai, { fonts: [] });
  assert.equal(out.audienceAgeMin, 13);
  assert.equal(out.audienceAgeMax, 90);
  assert.equal(out.audienceType, "B2B");
});
