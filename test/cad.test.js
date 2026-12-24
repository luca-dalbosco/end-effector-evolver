// Robot side (src/toolStart/cad.js), built with the real geometry kernel for every flange and fit mode.
// Screw and dowel positions are worked out here again from data/flanges.json, not read back from the generator.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// the kernel's wasm loader is written for a browser or CommonJS: give it require and __dirname
const require = createRequire(import.meta.url), wasm = require.resolve("replicad-opencascadejs/wasm");
globalThis.require = require; globalThis.__dirname = fileURLToPath(new URL(".", import.meta.resolve("replicad-opencascadejs/wasm")));
const { initKernel, buildToolStart, DEFAULT_SETTINGS } = await import("../src/toolStart/cad.js");
const { defaultThickness } = await import("../src/toolStart/thickness.js");
const { draw, makeCylinder, measureVolume, getOC } = await import("replicad");
await initKernel({ wasmBinary: readFileSync(wasm) });

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const flanges = load("flanges.json").flanges.filter((f) => f.status !== "needs data" && f.geometry.threadedHoles), tol = DEFAULT_SETTINGS.tolerances, t = DEFAULT_SETTINGS.thickness;
const bar = (d, z0, z1, x = 0, y = 0) => makeCylinder(d / 2, z1 - z0, [x, y, z0], [0, 0, 1]);
const shared = (shape, tool) => { const x = shape.intersect(tool), v = measureVolume(x); x.delete(); tool.delete(); return v; }; // volume inside a test bar
const spots = (g, angles) => angles.map((a) => [(g.pitchCircleDiameter / 2) * Math.cos((a * Math.PI) / 180), (g.pitchCircleDiameter / 2) * Math.sin((a * Math.PI) / 180)]);
const screws = (g) => spots(g, g.threadedHoles.anglesDeg ?? Array.from({ length: g.threadedHoles.count }, (_, i) => g.threadedHoles.startAngleDeg + i * g.threadedHoles.spacingDeg));
const dowels = (g) => (g.locatingPin ? spots(g, g.locatingPin.anglesDeg ?? [g.locatingPin.angleDeg ?? 0]) : []);
const modes = (g) => ["plate", g.raisedSpigot && "plate-collar", g.centreHole?.depth > 0 && "plate-spigot", g.raisedSpigot && g.centreHole?.depth > 0 && "plate-spigot-collar"].filter(Boolean);
function solids(shape) {
  const OC = getOC(), ex = new OC.TopExp_Explorer(shape.wrapped, OC.TopAbs_ShapeEnum.TopAbs_SOLID, OC.TopAbs_ShapeEnum.TopAbs_SHAPE);
  let n = 0; for (; ex.More(); ex.Next()) n++; ex.delete(); return n;
}
const build = (f, s) => { const r = buildToolStart(f, s); assert.ok(r.ok, `${f.id} ${JSON.stringify(s)}: ${r.errors.join(" ")}`); return r; };

// made up for this test: all real flanges are symmetric, so only an uneven one shows a mirrored pattern
const uneven = { id: "test-uneven", geometry: { pitchCircleDiameter: 60, outerDiameter: 80, threadedHoles: { anglesDeg: [10, 80, 200], thread: "M5" }, locatingPin: { diameter: 5, depth: 5, anglesDeg: [130] } } };

test("robot side: every screw and dowel passes, in every flange and fit mode", () => {
  for (const f of [...flanges, uneven]) for (const fitMode of modes(f.geometry)) {
    const g = f.geometry, { shape } = build(f, { fitMode, sacrificialLayer: false }), at = `${f.id} ${fitMode}`;
    assert.equal(solids(shape), 1, `${at}: one solid`);
    const M = parseFloat(g.threadedHoles.thread.slice(1));
    for (const [list, d, gap, what] of [[screws(g), M, tol.screwHole, "screw"], [dowels(g), g.locatingPin?.diameter, tol.dowelHole, "dowel"]])
      for (const [x, y] of list) {
        assert.ok(shared(shape, bar(d + gap, -30, t + 1, x, y)) < 1e-6, `${at}: ${what} at ${x.toFixed(2)}, ${y.toFixed(2)} is blocked`);
        assert.ok(shared(shape, bar(d + 2 * gap + 0.4, 0, t, x, y)) > 0.1, `${at}: ${what} hole at ${x.toFixed(2)}, ${y.toFixed(2)} is too big`);
      }
    shape.delete();
  }
});

test("robot side: a plain plate has the right volume, so no hole is missing or extra", () => {
  for (const f of flanges) {
    const g = f.geometry, { shape, dims } = build(f, { fitMode: "plate" }), area = (d) => (Math.PI * d * d) / 4;
    const want = t * (area(dims.plateOuter) - area(g.centreHole?.diameter ?? 0) - screws(g).length * area(parseFloat(g.threadedHoles.thread.slice(1)) + 2 * tol.screwHole) - dowels(g).length * area((g.locatingPin?.diameter ?? 0) + 2 * tol.dowelHole));
    const got = measureVolume(shape); shape.delete();
    assert.ok(Math.abs(got - want) < 1e-3 * want, `${f.id}: ${got.toFixed(1)} mm³ instead of ${want.toFixed(1)}`);
  }
});

test("robot side: the spigot fits in the centre hole and the collar goes around the raised spigot", () => {
  for (const f of flanges) for (const fitMode of modes(f.geometry).slice(1)) {
    const g = f.geometry, { shape } = build(f, { fitMode, wallKeys: false, sacrificialLayer: false }), at = `${f.id} ${fitMode}`, sp = fitMode.includes("spigot"), co = fitMode.endsWith("collar");
    const low = shape.boundingBox.bounds[0][2], below = shared(shape, bar(1000, -100, 0)), inHole = sp ? shared(shape, bar(g.centreHole.diameter, -100, 0)) : 0;
    assert.ok(low < 0 && -low <= Math.min(sp ? g.centreHole.depth : Infinity, g.raisedSpigot?.height ?? Infinity) + 1e-6, `${at}: reaches ${-low} mm into the robot`);
    const inRaised = co ? shared(shape, bar(g.raisedSpigot.diameter, -100, 0)) : 0; // only the spigot may be inside the raised spigot's circle
    if (co) assert.ok(Math.abs(inRaised - inHole) < 1e-3, `${at}: the collar cuts into the raised spigot`);
    else assert.ok(Math.abs(below - inHole) < 1e-3, `${at}: something sticks out around the spigot`);
    if (co) assert.ok(below - inRaised > 1, `${at}: no collar`);
    shape.delete();
  }
});

test("robot side: the sacrificial layer closes the holes for one layer only", () => {
  for (const f of flanges.filter((x) => x.geometry.raisedSpigot)) {
    const g = f.geometry, h = DEFAULT_SETTINGS.layerHeight, { shape } = build(f, { fitMode: "plate-collar", sacrificialLayer: true }), M = parseFloat(g.threadedHoles.thread.slice(1));
    for (const [x, y] of screws(g)) {
      assert.ok(Math.abs(shared(shape, bar(M, 0, h, x, y)) - (Math.PI * M * M * h) / 4) < 1e-3, `${f.id}: open first layer`);
      assert.ok(shared(shape, bar(M, h + 1e-3, t + 1, x, y)) < 1e-6, `${f.id}: blocked above the first layer`);
    }
    shape.delete();
  }
});

test("robot side: impossible settings give a clear error, not a part", () => {
  const f = flanges.find((x) => x.id === "kuka-kr4-r600"), bare = flanges.find((x) => !x.geometry.centreHole);
  for (const [fl, s] of [[f, { thickness: 0 }], [f, { fitMode: "plate", dowelMode: "printedPin" }], [bare, { fitMode: "plate-spigot" }], [bare, { fitMode: "plate-collar" }]]) {
    const r = buildToolStart(fl, s); assert.equal(r.ok, false, JSON.stringify(s)); assert.ok(r.errors.length && !r.shape);
  }
});

test("robot side: thickness starts at the maker's clamping length, builds in every fit mode, and a thinner plate warns", () => {
  const want = { "kuka-kr4-r600": 7.5, "kuka-lbr-iisy-iso": 9, "kuka-kr60-3": 12 };
  for (const f of flanges) {
    const thickness = defaultThickness(f.geometry); assert.equal(thickness, want[f.id] ?? t, f.id);
    if (!want[f.id]) continue;
    for (const fitMode of modes(f.geometry)) { const r = build(f, { fitMode, thickness }); assert.ok(!r.warnings.some((w) => /under the screw head/.test(w))); r.shape.delete(); }
    for (const s of [{ thickness: t }, { thickness, headSeat: "counterbore" }]) { const r = build(f, { fitMode: "plate", ...s }); assert.ok(r.warnings.some((w) => /under the screw head/.test(w)), `${f.id}: no warning`); r.shape.delete(); }
  }
});

test("robot side: a flat-head screw (ISO 10642) sits flush in the countersink", () => {
  const dk = { M3: 6.72, M5: 11.2, M6: 13.44, M8: 17.92, M10: 22.4 }; // theoretical head diameter, 90 degree cone
  for (const f of flanges) {
    const g = f.geometry, D = dk[g.threadedHoles.thread], T = 12, { shape } = build(f, { fitMode: "plate", headSeat: "countersink", thickness: T });
    const M = parseFloat(g.threadedHoles.thread.slice(1)), k = (D - M) / 2;
    for (const [x, y] of screws(g)) {
      const head = draw([0, T - k]).lineTo([M / 2, T - k]).lineTo([D / 2, T]).lineTo([0, T]).close().sketchOnPlane("XZ").revolve().translate([x, y, 0]);
      assert.ok(shared(shape, head) < 1e-6, `${f.id}: the head does not go in`);
    }
    shape.delete();
  }
  const thin = buildToolStart(flanges.find((f) => f.geometry.threadedHoles.thread === "M6"), { fitMode: "plate", headSeat: "countersink", thickness: 3 });
  assert.equal(thin.ok, false); assert.match(thin.errors.join(" "), /at least 5 mm/);
});

test("robot side: plate and wall thickness are separate", () => {
  const f = flanges.find((x) => x.id === "kuka-kr4-r600"), g = f.geometry, both = { fitMode: "plate-spigot-collar", wallKeys: false };
  for (const [thickness, wallThickness] of [[7.5, 3], [3, 5]]) {
    const { shape, dims } = build(f, { ...both, thickness, wallThickness });
    assert.ok(Math.abs(shape.boundingBox.bounds[1][2] - thickness) < 1e-6, "plate height");
    assert.ok(Math.abs(dims.bore - (g.centreHole.diameter - 2 * tol.spigot - 2 * wallThickness)) < 1e-9); assert.ok(Math.abs(dims.collarOuter - (g.raisedSpigot.diameter + 2 * tol.collar + 2 * wallThickness)) < 1e-9);
    assert.ok(shared(shape, bar(dims.bore - 0.01, -30, 30)) < 1e-6 && shared(shape, bar(dims.bore + 0.4, -30, 0)) > 0.1, "bore in the part itself"); shape.delete();
  }
  assert.match(buildToolStart(f, { ...both, wallThickness: 10 }).errors.join(" "), /Wall thickness too large/);
  assert.ok(buildToolStart(f, { fitMode: "plate", wallThickness: 0 }).ok, "a plate has no wall");
});
