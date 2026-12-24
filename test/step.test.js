// STEP import and export through the real geometry worker (src/worker.js), message by message as the app does it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

// what Vite does for the app: "…/wasm?url" gives the file's address, and JSON files load without extra words
const require = createRequire(import.meta.url), wasm = require.resolve("replicad-opencascadejs/wasm");
registerHooks({
  resolve: (id, ctx, next) => (id.endsWith("/wasm?url") ? { url: "wasm:url", shortCircuit: true } : next(id, ctx)),
  load: (url, ctx, next) => (url === "wasm:url" ? { format: "module", source: `export default ${JSON.stringify(wasm)}`, shortCircuit: true }
    : url.endsWith(".json") ? { format: "module", source: `export default ${readFileSync(new URL(url), "utf8")}`, shortCircuit: true } : next(url, ctx)),
});
globalThis.require = require; globalThis.__dirname = fileURLToPath(new URL(".", import.meta.resolve("replicad-opencascadejs/wasm")));
let answer = null; globalThis.postMessage = (m) => answer(m); globalThis.onmessage = null;
await import("../src/worker.js");
let rid = 0;
const ask = (type, m = {}) => new Promise((r) => { answer = r; globalThis.onmessage({ data: { type, rid: ++rid, ...m } }); });

const flange = JSON.parse(readFileSync(new URL("../data/flanges.json", import.meta.url), "utf8")).flanges.find((f) => f.id === "kuka-kr4-r600");
const pose = { pos: [0, 0, 0], rot: [0, 0, 0] }, scene = (format, items) => ask("exportScene", { format, tol: 0.05, ang: 0.2, base: "test", items });
function size(p) { const lo = [Infinity, Infinity, Infinity], hi = lo.map((v) => -v); for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); } return { lo, hi }; }
function volume({ p, i }) { let v = 0; for (let t = 0; t < i.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((x) => p[3 * i[t + k] + x])); v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return v; }
const near = (got, want, tol, what) => got.forEach((g, k) => assert.ok(Math.abs(g - want[k]) < tol, `${what}: ${got} instead of ${want}`));

test("STEP: a placed and scaled part comes back with the same size, place and volume", async () => {
  assert.ok((await ask("primitive", { sid: "cube", kind: "cube", size: 20, name: "Cube" })).ok);
  const out = await scene("step", [{ src: "part", sid: "cube", name: "Cube", kind: "cube", size: 20, pos: [10, -5, 50], rot: [0, 0, Math.PI / 2], scale: [1, 2, 0.5] }]); // stretched along its own Y, then turned: long along X
  assert.ok(out.ok, out.error); assert.equal(out.file, "test.step");
  assert.match(new TextDecoder().decode(out.data), /^ISO-10303-21;[\s\S]*\.MILLI\.[\s\S]*END-ISO-10303-21;\s*$/, "a complete STEP file in mm");
  const back = await ask("import", { sid: "back", name: "back.step", data: out.data }); assert.ok(back.ok, back.error);
  const { lo, hi } = size(back.mesh.p); near(lo, [-10, -15, 45], 1e-3, "low corner"); near(hi, [30, 5, 55], 1e-3, "high corner");
  assert.ok(Math.abs(volume(back.mesh) - 40 * 20 * 10) < 1, `volume ${volume(back.mesh)}`);
  assert.equal(back.fg.length, 6, "six faces to pick");
});

test("STEP: the robot side keeps its size and volume, holes included", async () => {
  const a = await ask("build", { flange, settings: { fitMode: "plate-spigot-collar" } }); assert.ok(a.ok, a.errors?.join(" "));
  const out = await scene("step", [{ src: "start", name: "Robot side" }]); assert.ok(out.ok, out.error);
  const b = await ask("import", { sid: "start", name: "s", data: out.data }); assert.ok(b.ok, b.error);
  near(size(b.mesh.p).lo, size(a.mesh.p).lo, 0.05, "low corner"); near(size(b.mesh.p).hi, size(a.mesh.p).hi, 0.05, "high corner");
  assert.ok(Math.abs(volume(b.mesh) / volume(a.mesh) - 1) < 0.01, `${volume(b.mesh)} vs ${volume(a.mesh)}`);
});

test("export: several parts in one file, in all three formats", async () => {
  const items = [{ src: "start", name: "Robot side" }, { src: "part", sid: "cube", name: "Cube", kind: "cube", size: 20, ...pose }];
  for (const [format, file] of [["step", "test.step"], ["3mf", "test.3mf"], ["stl", "test_stl.zip"]]) { const r = await scene(format, items); assert.ok(r.ok, r.error); assert.equal(r.file, file); assert.equal(r.info.objects, 2); assert.ok(r.data.byteLength > 1000); }
});

test("STEP: what cannot be written gives a clear message, and the engine keeps working", async () => {
  const mesh = await scene("step", [{ src: "mesh", name: "Connector", p: new Float32Array(9), i: Uint32Array.of(0, 1, 2) }]); assert.equal(mesh.ok, false); assert.match(mesh.error, /connector is a mesh/);
  const part = { src: "part", sid: "back", name: "Part", ...pose, scale: [1, 2, 1] }, step = await scene("step", [part]); assert.equal(step.ok, false); assert.match(step.error, /stretched unevenly/);
  assert.ok((await scene("stl", [part])).ok, "the same part works as STL");
  assert.equal((await scene("step", [{ src: "part", sid: "gone", name: "Gone", ...pose }])).ok, false);
  assert.equal((await ask("import", { sid: "bad", name: "bad.step", data: new TextEncoder().encode("this is not a STEP file").buffer })).ok, false, "a broken file is refused");
  assert.ok((await ask("primitive", { sid: "again", kind: "sphere", size: 10, name: "S" })).ok);
});
