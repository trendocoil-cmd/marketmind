import assert from "node:assert/strict";
import { test } from "node:test";
import { choosePhotos } from "./content/photo-choice";

const p = (id: string, use = "hero") => ({ id, tags: ["view:photo", `use:${use}`] });
const lib = [p("shop", "reference"), p("ribs"), p("kebab"), p("ribs2")]; // img1..img4

test("the empty shop is never the subject, only a reference for the place", () => {
  const c = choosePhotos(lib, ["img1", "img2"], new Map())!;
  assert.equal(c.hero.id, "ribs");
  assert.deepEqual(c.support.map((m) => m.id), ["shop"]);
  assert.equal(c.spare?.id, "ribs");
  assert.notEqual(choosePhotos(lib, ["img1"], new Map())!.hero.id, "shop");
});

test("an old ad is only a source when no real photo shows the subject, and is never published again", () => {
  const ad = { id: "ad", tags: ["view:mockup", "past-post"] };
  const c = choosePhotos([...lib, ad], ["img5"], new Map())!;
  assert.equal(c.hero.id, "ad");
  assert.notEqual(c.spare?.id, "ad");
  assert.equal(choosePhotos([...lib, ad], ["img5", "img2"], new Map())!.hero.id, "ribs");
});

test("two posts on the same subject get different photos when there are two", () => {
  assert.equal(choosePhotos(lib, ["img2", "img4"], new Map([["ribs", 1]]))!.hero.id, "ribs2");
});

test("the subject wins over an unused photo, but a raw photo is never repeated", () => {
  const c = choosePhotos(lib, ["img2"], new Map([["ribs", 1]]))!;
  assert.equal(c.hero.id, "ribs");
  assert.equal(c.spare?.id, "kebab");
});

test("a new picture avoids the photo shown now; only reference photos means nothing to publish raw", () => {
  assert.notEqual(choosePhotos(lib, [], new Map(), new Set(["ribs"]))!.hero.id, "ribs");
  const only = choosePhotos([p("shop", "reference")], ["img1"], new Map())!;
  assert.equal(only.hero.id, "shop");
  assert.equal(only.spare, null);
  assert.equal(choosePhotos([], ["img1"], new Map()), null);
});
