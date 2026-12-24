// Robot groups and search (no DOM). Two robots share a group only when every flange number is identical.
const text = (o) => Array.isArray(o) ? `[${o.map(text)}]` : o && typeof o === "object" ? `{${Object.keys(o).sort().map((k) => `${k}:${text(o[k])}`)}}` : JSON.stringify(o);
export const flangeKey = (f) => (f.custom ? f.id : text({ b: f.brand, g: f.geometry, w: f.warning ?? null, c: f.clamp ?? null })); // custom flanges stay alone
export const sameFlange = (flanges, f) => flanges.filter((x) => flangeKey(x) === flangeKey(f));

export function groupName(items) {
  const m = items.map((f) => f.model); if (m.length < 2) return m[0];
  let n = m[0].length; while (!m.every((x) => x.startsWith(m[0].slice(0, n)))) n--;
  let p = m[0].slice(0, n); if (m.some((x) => /^[a-z0-9]/i.test(x.slice(n)))) p = p.replace(/[a-z0-9]+$/i, ""); // never cut inside a word: "R-2000iB/1" → "R-2000iB"
  p = p.replace(/[\s/_-]+$/, ""); return p.length > 2 ? p : m.join(" / "); // "Nova 5" + "Nova 2" → "Nova"; "KR" alone says too little
}
export function groups(flanges) { // [{ brand, groups: [{ name, items }] }]
  const by = new Map();
  for (const f of flanges) { const g = by.get(f.brand) ?? by.set(f.brand, new Map()).get(f.brand), k = flangeKey(f); (g.get(k) ?? g.set(k, []).get(k)).push(f); }
  return [...by].map(([brand, g]) => ({ brand, groups: [...g.values()].map((items) => ({ name: groupName(items), items })) }));
}
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function search(flanges, q) { // "kr4", "KR 4" and "fanuc 165" all work
  const all = (f) => plain(f.brand + f.model), hit = flanges.filter((f) => all(f).includes(plain(q)));
  return hit.length ? hit : flanges.filter((f) => q.trim().split(/\s+/).every((w) => all(f).includes(plain(w))));
}
const holes = (g) => g.threadedHoles?.anglesDeg?.length ?? g.threadedHoles?.count;
export const measured = (flanges, count, mm, tol) => flanges.filter(({ geometry: g }) => (count ? holes(g) === count && Math.abs(g.pitchCircleDiameter - mm) <= tol : g.shaft && Math.abs(g.shaft.diameter - mm) <= tol));
