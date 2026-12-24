// Ghost robot: a see-through robot that wears the part. Only to look at: no clicks, no export, no effect on the part.
// The box at the bottom right of the 3D view swaps it for another robot with the same flange.
import * as THREE from "three";
import cfg from "../../data/robots.json";
import { sameFlange } from "./flangeGroups.js";

export function initGhost({ scene, view, cam, orbit, list, flanges, get, pick }) {
  const group = new THREE.Group(); group.userData.twoState = true; scene.add(group);
  const row = list.add({ name: "Robot (shadow)", object: group, deletable: false });
  const cache = new Map(); let shown = null, back = null, tab = "A";
  const bar = document.createElement("div"); bar.className = "robotbar"; view.append(bar);

  async function load(id) {
    const [{ GLTFLoader }, { toCreasedNormals }] = await Promise.all([import("three/examples/jsm/loaders/GLTFLoader.js"), import("three/examples/jsm/utils/BufferGeometryUtils.js")]);
    const gltf = await new GLTFLoader().loadAsync(cfg.shadows[id]), out = new THREE.Group(); gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const src = o.geometry.getAttribute("position"), p = new Float32Array(src.count * 3), v = new THREE.Vector3(); // whole numbers in the file → mm
      for (let i = 0; i < src.count; i++) v.fromBufferAttribute(src, i).applyMatrix4(o.matrixWorld).toArray(p, i * 3);
      const g0 = new THREE.BufferGeometry(); g0.setAttribute("position", new THREE.BufferAttribute(p, 3)); g0.setIndex(o.geometry.index); const g = toCreasedNormals(g0, 0.6);
      const depth = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false })); depth.renderOrder = 1; // hides the inner surfaces, so the shadow is one even layer
      const skin = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xb9c6d8, roughness: 0.8, transparent: true, opacity: 0.5 })); skin.renderOrder = 2;
      out.add(depth, skin);
    });
    return out;
  }
  const wake = () => document.dispatchEvent(new Event("startbuilt")); // draws the view again
  function zoom() { // whole robot ↔ back to the part
    if (back) { cam.position.copy(back.p); orbit.target.copy(back.t); back = null; }
    else if (group.children.length) { back = { p: cam.position.clone(), t: orbit.target.clone() }; fit(); }
    orbit.update(); drawBar();
  }
  function fit() { // the whole robot in the view, seen from the same side
    const s = new THREE.Box3().setFromObject(group).getBoundingSphere(new THREE.Sphere()), dir = cam.position.clone().sub(orbit.target).normalize(), half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * Math.min(1, cam.aspect));
    orbit.target.copy(s.center); cam.position.copy(s.center).addScaledVector(dir, (s.radius / Math.sin(half)) * 1.05); orbit.update();
  }
  function drawBar() {
    const f = get(), same = sameFlange(flanges, f), has = !!cfg.shadows[f.id]; bar.replaceChildren();
    bar.style.display = tab === "A" && (has || same.length > 1) ? "" : "none";
    const add = (tag, txt) => { const e = document.createElement(tag); e.textContent = txt; bar.append(e); return e; };
    if (same.length > 1) {
      const s = document.createElement("select"); same.forEach((x) => s.add(new Option(x.model, x.id))); s.value = f.id;
      s.onchange = () => pick(same.find((x) => x.id === s.value));
      add("label", "Robots with the same flange").append(s);
    }
    if (has) add("button", back ? "Back to the part" : "Show whole robot").onclick = zoom; else add("small", "No robot shadow yet");
  }
  async function refresh() {
    const id = get().id; if (id === shown) return; shown = id;
    if (back && !cfg.shadows[id]) zoom();
    group.clear(); drawBar(); wake(); if (!cfg.shadows[id]) return;
    if (!cache.has(id)) cache.set(id, load(id));
    try { const m = await cache.get(id); if (shown === id) { group.clear(); group.add(m); if (back) fit(); wake(); } }
    catch (e) { cache.delete(id); console.warn("Robot shadow not loaded", e); }
  }
  document.addEventListener("stage", (e) => { tab = e.detail; drawBar(); });
  return { refresh, row };
}
