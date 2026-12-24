// Triangles, voxelization, hull, meshes, keep-outs, loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { triDist2, meshBand, samplePoints } from "../src/geom/tri.js";
import { voxelizeSolid, solidCentroid, nodalLoads } from "../src/geom/voxelize.js";
import { convexHull } from "../src/geom/hull.js";
import { exposed } from "../src/geom/mesh.js";
import { slotDist, keepOutDist, keepOutMask, avoidMask, overhangs } from "../src/geom/keepout.js";
import { loadVector } from "../src/geom/load.js";

const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// closed box from (x0,y0,z0) to (x1,y1,z1), outward normals, 12 triangles
function box(x0, y0, z0, x1, y1, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return Float32Array.from(f.flatMap((t) => t.flatMap((i) => v[i])));
}

test("triDist2 matches dense sampling of the triangle", () => {
  const t = [0, 0, 0, 4, 0, 0, 1, 3, 0], r = rnd(11);
  for (let k = 0; k < 40; k++) {
    const p = [r() * 8 - 2, r() * 8 - 2, r() * 4 - 2]; let best = Infinity;
    for (let i = 0; i <= 200; i++) for (let j = 0; j <= 200 - i; j++) {
      const s = i / 200, u = j / 200, x = 4 * s + u, y = 3 * u;
      best = Math.min(best, (p[0] - x) ** 2 + (p[1] - y) ** 2 + p[2] ** 2);
    }
    const d = triDist2(p[0], p[1], p[2], t, 0);
    assert.ok(d <= best + 1e-9 && best - d < 0.05, `point ${p}: ${d} vs ${best}`);
  }
});

test("meshBand: exact distance near the mesh, BIG far away", () => {
  const tris = box(0, 0, 0, 10, 10, 10), h = 1, org = [-5, -5, -5], n = 20, d = meshBand(tris, n, n, n, org, h, 2);
  const at = (x, y, z) => d[Math.floor((x - org[0]) / h) + n * (Math.floor((y - org[1]) / h) + n * Math.floor((z - org[2]) / h))];
  assert.ok(Math.abs(at(-1.5, 5.5, 5.5) - 1.5) < 1e-5);
  assert.ok(at(-4.5, 5.5, 5.5) > 1e8);
});

test("samplePoints: dense, just outside the faces, and only within the radius", () => {
  const p = samplePoints(box(-5, -5, 0, 5, 5, 10), 1, null), out = (x, y, z) => Math.max(Math.abs(x) - 5, Math.abs(y) - 5, -z, z - 10);
  assert.ok(p.length / 3 > 6 * 100, `${p.length / 3} points`);
  for (let i = 0; i < p.length; i += 3) assert.ok(Math.abs(out(p[i], p[i + 1], p[i + 2]) - 0.3) < 1e-6, "0.3 of a cell outside");
  const near = samplePoints(box(-5, -5, 0, 5, 5, 10), 1, 3); assert.ok(near.length > 0);
  for (let i = 0; i < near.length; i += 3) assert.ok(Math.hypot(near[i], near[i + 1]) <= 3 + 1e-6);
});

test("voxelizeSolid fills a box with the right number of cells", () => {
  const n = 20, m = voxelizeSolid(box(2, 2, 2, 12, 8, 6), n, n, n, [0, 0, 0], 1);
  assert.equal(m.reduce((a, v) => a + v, 0), 10 * 6 * 4);
});

test("solidCentroid of a box is its centre", () => {
  const c = solidCentroid(box(2, 2, 2, 12, 8, 6));
  [7, 5, 4].forEach((v, a) => assert.ok(Math.abs(c[a] - v) < 1e-5));
});

test("nodalLoads: forces add up to F (scaled to 1) and the moment about the nodes is right", () => {
  const pos = [], r = rnd(5); for (let i = 0; i < 30; i++) pos.push(r() * 10, r() * 10, 0);
  const F = [0, -30, 0], P = [5, 5, 40], out = nodalLoads(Float64Array.from(pos), F, P), n = pos.length / 3, fm = 30;
  const sum = [0, 0, 0], c = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { sum[a] += out[3 * i + a]; c[a] += pos[3 * i + a] / n; }
  F.forEach((v, a) => assert.ok(Math.abs(sum[a] - v / fm) < 1e-9));
  const M = [0, 0, 0];
  for (let i = 0; i < n; i++) { const rr = [0, 1, 2].map((a) => pos[3 * i + a] - c[a]), f = [0, 1, 2].map((a) => out[3 * i + a]); M[0] += rr[1] * f[2] - rr[2] * f[1]; M[1] += rr[2] * f[0] - rr[0] * f[2]; M[2] += rr[0] * f[1] - rr[1] * f[0]; }
  const d = P.map((v, a) => v - c[a]), Mx = [d[1] * F[2] - d[2] * F[1], d[2] * F[0] - d[0] * F[2], d[0] * F[1] - d[1] * F[0]].map((v) => v / fm);
  // the nodes lie in one plane, so the moment about the plane normal axis and the in-plane ones are all carried
  Mx.forEach((v, a) => assert.ok(Math.abs(M[a] - v) < 1e-6, `moment ${a}: ${M[a]} vs ${v}`));
});

test("convexHull: every input point is inside, outside points are not", () => {
  const r = rnd(9), pts = []; for (let i = 0; i < 200; i++) pts.push(r() * 10, r() * 10, r() * 10);
  const pl = convexHull(pts), inside = (x, y, z) => { for (let i = 0; i < pl.length; i += 4) if (pl[i] * x + pl[i + 1] * y + pl[i + 2] * z - pl[i + 3] > 1e-6) return false; return true; };
  for (let i = 0; i < pts.length; i += 3) assert.ok(inside(pts[i], pts[i + 1], pts[i + 2]));
  assert.ok(!inside(20, 5, 5) && !inside(-1, -1, -1));
});

test("exposed: one voxel gives 6 squares", () => {
  const m = exposed(Uint8Array.from([1]), 1, 1, 1, 2, [0, 0, 0]);
  assert.equal(m.i.length / 6, 6);
});

test("slotDist and keepOutDist", () => {
  const b = { x: 10, y: 0, r: 3, len: 5, z0: 5, z1: 10 };
  assert.equal(slotDist(b, 13, 0), 0); // on the slot line
  assert.equal(slotDist(b, 20, 0), 5); // 5 mm past the slot end
  const k = { R: 20, zTop: 5, zMin: 0, robotR: 25, bolts: [b], bed: false };
  assert.ok(keepOutDist(k, 0, 0, 2) < 0, "inside the plate");
  assert.ok(keepOutDist(k, 0, 0, 30) > 0, "above everything");
  assert.ok(keepOutDist(k, 12, 0, 7) < 0, "inside a bolt slot");
  assert.ok(keepOutDist({ ...k, bed: true }, 40, 0, 2) < 0, "below the bed when print-ready");
});

test("avoidMask: a red object is blocked with its margin, a red face only outward", () => {
  const n = 30, at = (m, x, y, z) => m[Math.floor(x) + n * (Math.floor(y) + n * Math.floor(z))], tris = box(10, 10, 10, 20, 20, 20);
  const obj = avoidMask([{ kind: "obj", tris, mm: 3 }], n, n, n, [0, 0, 0], 1);
  assert.equal(at(obj, 15.5, 15.5, 15.5), 1, "inside"); assert.equal(at(obj, 22.5, 15.5, 15.5), 1, "within 3 mm"); assert.equal(at(obj, 25.5, 15.5, 15.5), 0, "beyond the margin");
  const top = Float32Array.of(10, 10, 20, 20, 10, 20, 20, 20, 20, 10, 10, 20, 20, 20, 20, 10, 20, 20), face = avoidMask([{ kind: "face", tris: top, mm: 4 }], n, n, n, [0, 0, 0], 1); // faces up
  assert.equal(at(face, 15.5, 15.5, 22.5), 1, "in front"); assert.equal(at(face, 15.5, 15.5, 18.5), 0, "behind"); assert.equal(at(face, 15.5, 15.5, 26.5), 0, "beyond the margin");
});

test("keepOutMask (Voxel) and keepOutDist (Bridge) block the same cells", () => {
  const n = 30, org = [-15, -15, -10], b = { x: 6, y: 0, r: 2.2, len: 3, z0: 5, z1: 10 };
  for (const bed of [false, true]) {
    const k = { R: 8, zTop: 5, zMin: 0, robotR: 12, bolts: [b], bed }, m = keepOutMask(k, n, n, n, org, 1); let blocked = 0;
    for (let c = 0; c < m.length; c++) {
      const d = keepOutDist(k, org[0] + (c % n) + 0.5, org[1] + (Math.floor(c / n) % n) + 0.5, org[2] + Math.floor(c / (n * n)) + 0.5);
      if (Math.abs(d) > 1e-6) assert.equal(m[c], d < 0 ? 1 : 0, `cell ${c}, distance ${d}`); blocked += m[c];
    }
    assert.ok(blocked > 0 && blocked < m.length);
    assert.equal(m[Math.floor(7 + 15) + n * (15 + n * 17)], 1, "in the bolt slot, above the plate");
  }
});

test("overhangs: a floating cell counts, a supported one does not", () => {
  const nx = 3, ny = 3, nz = 4, N = nx * ny * nz, z0 = new Uint8Array(N), g = { nx, ny, nz, org: [0, 0, 0], h: 1, srcA: z0, srcB: z0 }, k = { zTop: 0, bed: true };
  const m = new Uint8Array(N); m[4] = 1; m[4 + 9] = 1; m[4 + 27] = 1; // column at z 0 and 1, a floating cell at z 3
  assert.equal(overhangs(m, g, k), 1);
  assert.equal(overhangs(m, g, { zTop: 0, bed: false }), null);
});

test("loadVector: weight × acceleration along the direction, plus extra", () => {
  const F = loadVector("-Z", 2, 3, [1, 0, 0]);
  assert.ok(Math.abs(F[2] + 2 * 3 * 9.81) < 1e-9 && F[0] === 1 && F[1] === 0);
});
