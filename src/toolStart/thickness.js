// Plate thickness per robot (no DOM). Some makers ask for a clamping length: material between the screw head and the flange, given as a multiple of the screw size.
import ts from "../../data/toolStart.json" with { type: "json" };

export function clampLength(g) { // mm, or null when the maker's document does not say
  const h = g?.threadedHoles; return h?.clampLengthFactor ? h.clampLengthFactor * parseFloat(h.thread.slice(1)) : null;
}
export const defaultThickness = (g) => clampLength(g) ?? ts.thickness.default;
export const recommendedThickness = (g) => { const c = clampLength(g); return c ? [c, ts.thickness.max] : ts.thickness.recommendedRange; };
