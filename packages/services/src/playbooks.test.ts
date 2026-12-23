import assert from "node:assert/strict";
import { test } from "node:test";
import { detectVertical, gridLook, playbookContext } from "./agents/playbooks";

test("creative direction: the vertical comes from the business's own words before its category", () => {
  assert.equal(detectVertical({ name: "מרכז הבשר חאתם", category: "retail", description: "רשת אטליזים בגליל" }), "butcher_food_shop");
  assert.equal(detectVertical({ name: "כהן ושות'", category: "services", description: "משרד עורכי דין לדיני עבודה ונדל\"ן" }), "law_firm");
  assert.equal(detectVertical({ name: "مطعم الريف", category: "other", description: "مطعم شرقي في الناصرة" }), "restaurant");
  assert.equal(detectVertical({ name: "Booki", category: "services", description: "מערכת לזימון תורים לעסקים" }), "software_app");
  assert.equal(detectVertical({ name: "Studio", category: "beauty", description: "" }), "beauty_salon");
  // "מאפשר" (enables) is not a bakery; "בית ספר" is not a barber.
  assert.equal(detectVertical({ name: "X", category: "education", description: "בית ספר שמאפשר לימוד" }), "education");
});

test("creative direction: grid look falls back to the vertical and the context names the rhythm", () => {
  const biz = { name: "מרכז הבשר", category: "retail", description: "אטליז" };
  const look = gridLook(biz, null);
  assert.equal(look.treatment, "rich");
  assert.equal(look.rhythm.length, 3);
  assert.match(playbookContext(biz, null), /CREATIVE DIRECTION/);
  assert.match(playbookContext(biz, { broken: true }), /butcher|meat/i);
});

test("Gemini TTS: only the lines are sent (a direction in the prompt gets read aloud)", async () => {
  const { geminiTtsPrompt } = await import("./ai/adapters");
  assert.equal(geminiTtsPrompt("سطر أول\nسطر تاني", "Speak '48 Arabic."), "سطر أول\nسطر تاني");
});
