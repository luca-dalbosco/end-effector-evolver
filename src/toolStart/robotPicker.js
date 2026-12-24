// The Robot field (tab 1): one row; click it to search, open a group, measure a flange or add a custom one.
import cfg from "../../data/robots.json";
import { groups, search, measured } from "./flangeGroups.js";
const el = (tag, cls = "", txt = "") => Object.assign(document.createElement(tag), { className: cls, textContent: txt });

export function initRobotPicker({ host, flanges, ready, get, pick, addCustom }) {
  let open = false, measure = false; const opened = new Set();
  const row = el("div", "row"), head = el("button", "rp-head"), box = el("div", "rp-box"), q = el("input"), ms = el("div", "rp-ms"), list = el("div", "rp-list"), note = el("div", "rec");
  row.innerHTML = "<label>Robot</label>"; q.placeholder = "Search model, e.g. KR 4"; q.setAttribute("aria-label", "Search robot model"); note.setAttribute("aria-live", "polite");
  const num = (label, v) => { const l = el("label", "", label), i = Object.assign(el("input"), { type: "number", min: 0, value: v }); i.oninput = draw; l.append(i); ms.append(l); return i; };
  const n = num("Threaded holes", ""), d = num("Hole circle (mm)", ""), hint = el("div", "rec", "Do not count the pin hole." + (flanges.some((f) => f.geometry.shaft) ? " Bare shaft (SCARA): type 0 holes and the shaft diameter." : "")); ms.append(hint);
  const bm = el("button", "rp-item"), ba = el("button", "rp-item", "+ Add custom flange…");
  box.append(q, ms, list, note, bm, ba); row.append(head, box); host.append(row);

  const show = (v) => { open = v; if (v) { q.value = ""; measure = false; } draw(); if (v) q.focus(); };
  const choose = (f) => { show(false); if (f !== get()) pick(f); head.focus(); };
  const item = (txt, f, cls = "") => { const b = el("button", `rp-item ${cls}${f === get() ? " on" : ""}`, txt + (ready(f) ? "" : " (data needed)")); b.disabled = !ready(f); b.onclick = () => choose(f); list.append(b); };
  function draw() {
    const f = get(); head.textContent = `${f.brand} ${f.model} ${open ? "▴" : "▾"}`; head.setAttribute("aria-expanded", open);
    box.style.display = open ? "" : "none"; if (!open) return;
    q.style.display = measure ? "none" : ""; ms.style.display = measure ? "" : "none"; bm.textContent = measure ? "← Back to the full list" : "Not sure? Measure your flange…";
    list.replaceChildren(); note.textContent = "";
    if (measure || q.value.trim()) {
      const typed = !measure || (n.value !== "" && +d.value > 0), hit = !typed ? [] : measure ? measured(flanges, +n.value, +d.value, cfg.measureToleranceMm) : search(flanges, q.value);
      hit.forEach((x) => item(`${x.brand} ${x.model}`, x));
      note.textContent = !typed ? "Fill both numbers." : hit.length ? (measure && hit.length > 1 ? "These all match. Pick your exact model." : "") : "No robot found. You can add your flange below.";
      return;
    }
    for (const b of groups(flanges)) {
      list.append(el("div", "rp-brand", b.brand));
      for (const g of b.groups) {
        if (g.items.length === 1) { item(g.items[0].model, g.items[0]); continue; }
        const key = g.items[0].id, isOpen = opened.has(key), h = el("button", "rp-item" + (g.items.includes(f) ? " on" : ""), `${g.name}  (${g.items.length} models, same flange) ${isOpen ? "▴" : "▾"}`);
        h.setAttribute("aria-expanded", isOpen); h.onclick = () => { isOpen ? opened.delete(key) : opened.add(key); draw(); }; list.append(h);
        if (isOpen) g.items.forEach((x) => item(x.model, x, "rp-sub"));
      }
    }
  }
  head.onclick = () => show(!open);
  q.oninput = draw; q.onkeydown = (e) => { if (e.key === "Enter") list.querySelector(".rp-item:not(:disabled)")?.click(); };
  box.onkeydown = (e) => { if (e.key === "Escape") { show(false); head.focus(); } };
  bm.onclick = () => { measure = !measure; draw(); }; ba.onclick = () => { show(false); addCustom(); };
  return draw;
}
