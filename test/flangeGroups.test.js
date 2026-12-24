import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { groups, groupName, sameFlange, search, measured, flangeKey } from "../src/toolStart/flangeGroups.js";
const fl = JSON.parse(fs.readFileSync(new URL("../data/flanges.json", import.meta.url), "utf8")).flanges, by = (id) => fl.find((f) => f.id === id), names = (a) => a.map((f) => f.model).sort();
test("only identical flanges share a group", () => {
  const multi = groups(fl).flatMap((b) => b.groups).filter((g) => g.items.length > 1);
  for (const g of multi) for (const f of g.items) assert.deepEqual(f.geometry, g.items[0].geometry);
  assert.deepEqual(multi.map((g) => g.name).sort(), ["Nova", "R-2000iB"]);
  assert.equal(groupName([{ model: "KR 6" }, { model: "KR 12" }]), "KR 6 / KR 12"); // a very short shared start is no name
  assert.notEqual(flangeKey(by("kuka-kr4-r600")), flangeKey(by("kuka-kr3-d1200")));
});
test("every robot is listed once and can be found by its exact model", () => {
  assert.equal(groups(fl).flatMap((b) => b.groups.flatMap((g) => g.items)).length, fl.length);
  for (const f of fl) assert.ok(search(fl, f.model).includes(f), f.model);
  assert.deepEqual(names(search(fl, "fanuc 165")), ["R-2000iB/165F", "R-2000iB/165R"]);
});
test("measure: 4 holes on 50 mm, and a bare 20 mm shaft", () => {
  assert.deepEqual(names(measured(fl, 4, 50, 1)), ["Nova 2", "Nova 5", "UR3e"]);
  const shaft = { id: "s", brand: "X", model: "Shaft robot", geometry: { shaft: { diameter: 20 } } }; // no shaft robot in the data yet
  assert.deepEqual(measured([...fl, shaft], 0, 20, 1).filter((f) => f.id === "s"), [shaft]);
});
test("a custom flange, or one with a different warning, never joins a group", () => { assert.equal(sameFlange([...fl, { ...by("ur3e"), id: "w", warning: "low load" }], by("ur3e")).length, 1); const c = { ...by("ur3e"), id: "custom-1", custom: true }; assert.equal(sameFlange([...fl, c], c).length, 1); });
test("every robot shadow belongs to a known robot and its file exists", () => {
  const { shadows } = JSON.parse(fs.readFileSync(new URL("../data/robots.json", import.meta.url), "utf8"));
  for (const [id, file] of Object.entries(shadows)) { assert.ok(by(id), id); assert.ok(fs.existsSync(new URL("../public/" + file, import.meta.url)), file); }
});
