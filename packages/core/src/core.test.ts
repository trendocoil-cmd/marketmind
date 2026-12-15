import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
const { encrypt, decrypt, sha256 } = await import("./crypto");
const { canTransition, assertTransition } = await import("./content-status");
const { isWithinLimit, UNLIMITED } = await import("./billing/plans");
const { resolveChain, withFallback } = await import("./providers/ai/registry");

test("encrypt/decrypt roundtrip and tamper detection", () => {
  const c = encrypt("ig-access-token-123");
  assert.notEqual(c, "ig-access-token-123");
  assert.equal(decrypt(c), "ig-access-token-123");
  const parts = c.split(".");
  parts[3] = parts[3]!.slice(0, -2) + (parts[3]!.endsWith("A") ? "BB" : "AA");
  assert.throws(() => decrypt(parts.join(".")));
  assert.equal(sha256("a").length, 64);
});

test("content cannot be published without approval", () => {
  assert.equal(canTransition("WAITING_APPROVAL", "PUBLISHING"), false);
  assert.equal(canTransition("DRAFT", "SCHEDULED"), false);
  assert.equal(canTransition("APPROVED", "SCHEDULED"), true);
  assert.throws(() => assertTransition("DRAFT", "PUBLISHED"));
});

test("plan limits", () => {
  assert.equal(isWithinLimit(6, 5), true);
  assert.equal(isWithinLimit(6, 6), false);
  assert.equal(isWithinLimit(UNLIMITED, 999), true);
  assert.equal(isWithinLimit(undefined, 0), false);
});

test("AI fallback moves to the next provider", async () => {
  const chain = resolveChain("TEXT", [{ id: "x", key: "mock" }]);
  const failing = { ...chain[0]!, provider: { ...chain[0]!.provider, key: "broken", generate: async () => { throw new Error("boom"); } } };
  const { value, used } = await withFallback("TEXT", [failing, ...chain], (p) => p.generate({ messages: [{ role: "user", content: "hi" }] }));
  assert.equal(used.provider.key, "mock");
  assert.match(value.text, /hi/);
});

test("resolveSpeaker: defaults, valid picks, and stale or cross-gender ids fall back", async () => {
  const { resolveSpeaker, VOICE_OPTIONS, PRESENTER_OPTIONS } = await import("./config/voices");
  const defF = resolveSpeaker({});
  assert.equal(defF.gender, "female");
  assert.equal(defF.voiceId, VOICE_OPTIONS.find((v) => v.gender === "female")!.id);
  assert.equal(defF.presenterId, PRESENTER_OPTIONS.find((p) => p.gender === "female")!.id);

  const shani = VOICE_OPTIONS.find((v) => v.name === "Shani")!.id;
  const landon = PRESENTER_OPTIONS.find((p) => p.name === "Landon")!.id;
  assert.equal(resolveSpeaker({ voiceFemaleId: shani }).voiceId, shani);
  assert.equal(resolveSpeaker({ speakerGender: "male", presenterMaleId: landon }).presenterId, landon);

  // A male presenter stored in the female slot (or a removed id) never leaks through.
  assert.notEqual(resolveSpeaker({ presenterFemaleId: landon }).presenterId, landon);
  assert.equal(resolveSpeaker({ voiceFemaleId: "gone" }).voiceId, defF.voiceId);
  assert.equal(resolveSpeaker({ speakerGender: "robot" }).gender, "female");
});

test("resolveSpeaker: Arabic content uses native Arabic voices, other languages the multilingual set", async () => {
  const { resolveSpeaker, voicesFor, VOICE_OPTIONS } = await import("./config/voices");
  const maya = VOICE_OPTIONS.find((v) => v.name === "Maya")!.id;
  const ar = resolveSpeaker({ voiceFemaleId: maya }, "ar").voiceId!;
  assert.equal(VOICE_OPTIONS.find((v) => v.id === ar)!.lang, "ar");
  assert.equal(resolveSpeaker({ voiceFemaleId: maya }, "he").voiceId, maya);
  const khaled = VOICE_OPTIONS.find((v) => v.name === "Charon")!.id;
  assert.equal(resolveSpeaker({ speakerGender: "male", voiceMaleId: khaled }, "ar").voiceId, khaled);
  assert.notEqual(resolveSpeaker({ speakerGender: "male", voiceMaleId: khaled }, "he").voiceId, khaled);
  assert.ok(voicesFor("ar").every((v) => v.lang === "ar"));
  assert.ok(voicesFor("en").every((v) => !v.lang));
});
