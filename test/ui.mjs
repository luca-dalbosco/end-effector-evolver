// Buttons and panels, clicked in the real app in a hidden Chrome (or Edge). Run: npm run test:ui
// Needs Chrome or Edge on the computer (CHROME=path for another place). Nothing to install: it talks to the browser directly.
// Not part of "npm test" (the name has no .test): it needs a browser and takes longer. Not covered: clicks on faces in the 3D view.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const chrome = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
const dir = mkdtempSync(join(tmpdir(), "eee-ui-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let vite, proc, ws, id = 0; const open = new Map(), problems = [];
const cdp = (method, params = {}) => new Promise((ok, bad) => { open.set(++id, { ok, bad, method }); ws.send(JSON.stringify({ id, method, params })); });

before(async () => {
  assert.ok(chrome, "Chrome or Edge not found. Set CHROME to its path.");
  vite = await createServer({ server: { port: 0, host: "127.0.0.1" }, logLevel: "error" }); await vite.listen();
  proc = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(dir, "profile")}`, "--no-first-run", "--window-size=1400,1000", "--enable-unsafe-swiftshader", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const port = await new Promise((ok, bad) => { let s = ""; proc.stderr.on("data", (d) => { s += d; const m = s.match(/ws:\/\/[^:]+:(\d+)\//); if (m) ok(m[1]); }); proc.on("exit", () => bad(new Error("The browser closed: " + s))); });
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data), w = open.get(m.id);
    if (w) { open.delete(m.id); m.error ? w.bad(new Error(`${w.method}: ${m.error.message}`)) : w.ok(m.result); }
    if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("DOM.enable");
  await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: 'localStorage.setItem("welcomeHide", "1")' }); // no welcome pop-up
  await cdp("Page.navigate", { url: vite.resolvedUrls.local[0] });
  await until(() => status(), "Ready", 60000);
});
after(async () => { ws?.close(); if (proc && proc.exitCode === null) { const gone = new Promise((r) => proc.once("exit", r)); proc.kill(); await gone; } await vite?.close(); await wait(300); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows may still hold a file of the temporary profile */ } });

const js = async (code) => { const r = await cdp("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const q = JSON.stringify, text = (sel) => js(`document.querySelector(${q(sel)})?.innerText ?? null`), status = () => text("#status");
async function until(get, want, ms = 20000) { let v; for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { v = await get(); if (want instanceof RegExp ? want.test(v ?? "") : v === want) return v; } assert.fail(`waited for ${want}, got ${q(v)}`); }
// the visible element with this text (or aria-label); fails when something else covers it, as it would for a person
async function click(sel, label) {
  const at = await js(`(() => { const e = [...document.querySelectorAll(${q(sel)})].find((x) => x.offsetParent && !x.disabled && (${q(label ?? null)} === null || [x.innerText, x.title, x.ariaLabel].some((t) => t?.trim().startsWith(${q(label ?? "")}))));
    if (!e) return "missing"; e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2, top = document.elementFromPoint(x, y); return top && (e.contains(top) || top.contains(e)) ? { x, y } : "covered by " + top?.outerHTML.slice(0, 80); })()`);
  assert.equal(typeof at, "object", `${sel} "${label ?? ""}": ${at}`);
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
}
const type = (t) => cdp("Input.insertText", { text: t });
const key = async (k, code, modifiers = 0) => { for (const t of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type: t, key: k, code: "Key" + k.toUpperCase(), windowsVirtualKeyCode: code, modifiers }); };
const row = (label) => `[...document.querySelectorAll(".row")].find((r) => r.offsetParent && r.querySelector("label")?.innerText.trim().startsWith(${q(label)}))`;
const get = (label) => js(`${row(label)}?.querySelector("select, input")?.value ?? null`);
const set = (label, v) => js(`(() => { const e = ${row(label)}.querySelector("select, input[type=number]"); e.value = ${q(String(v))}; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const built = async () => { await wait(400); await until(status, /^(Ready|Cannot build)/); };
const saved = (end) => until(() => readdirSync(dir).find((f) => f.endsWith(end)) ?? "", new RegExp(end.replace(".", "\\.") + "$"));

test("robot search and the same-flange menu change the robot", async () => {
  await click(".rp-head"); await type("nova 2"); await wait(150); await click(".rp-item", "Dobot Nova 2"); await built();
  assert.match(await text(".rp-head"), /^Dobot Nova 2/);
  await js(`(() => { const s = document.querySelector(".robotbar select"); s.value = "dobot-nova-5"; s.dispatchEvent(new Event("change")); })()`); await built();
  assert.match(await text(".rp-head"), /^Dobot Nova 5/);
  await click(".rp-head"); await type("no such robot"); await wait(150); assert.match(await text(".rp-box"), /No robot found/); await click(".rp-head");
});

test("fit mode: only what the flange allows; undo and redo bring settings back", async () => {
  await click(".rp-head"); await type("kr 3 d1200"); await wait(150); await click(".rp-item", "KUKA KR 3"); await built();
  assert.deepEqual(await js(`[...${row("Fit mode")}.querySelectorAll("option")].filter((o) => !o.disabled).map((o) => o.value)`), ["plate"]);
  await click(".rp-head"); await type("kr 4"); await wait(150); await click(".rp-item", "KUKA KR 4"); await built();
  assert.equal(await js(`${row("Plate thickness")}.querySelector("input[type=number]").value`), "7.5", "KUKA asks for 1.5 x M5");
  await set("Fit mode", "plate-spigot"); await built(); assert.equal(await get("Fit mode"), "plate-spigot"); assert.match(await status(), /^Ready/);
  await js("document.activeElement?.blur()"); await key("z", 90, 2); await built(); assert.equal(await get("Fit mode"), "plate");
  await key("y", 89, 2); await built(); assert.equal(await get("Fit mode"), "plate-spigot");
});

test("robot side: the STEP button saves a file", async () => {
  await click("#exportA button", "STEP"); const f = await saved(".step");
  assert.equal(f, "robot_side_kuka-kr4-r600.step"); assert.match(readFileSync(join(dir, f), "utf8").slice(0, 20), /^ISO-10303-21;/);
});

test("tool tab: add a primitive, import a STEP file, refuse a wrong file", async () => {
  await click("#steps span", "2"); await click("button", "Add primitive"); await until(() => js(`[...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("Objects")).innerText`), /\(5\)/);
  const choose = async (file) => { const { root } = await cdp("DOM.getDocument"), { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[type=file][accept=".step,.stp"]' }); await cdp("DOM.setFileInputFiles", { files: [file], nodeId }); await click("button", "Add STEP"); };
  await choose(join(dir, "robot_side_kuka-kr4-r600.step")); await until(() => js(`[...document.querySelectorAll("button")].find((b) => b.innerText.startsWith("Objects")).innerText`), /\(6\)/);
  await choose(join(process.cwd(), "package.json")); await until(() => text("#side"), /does not look like a STEP file/);
});

test("every tab opens, tells what is missing, and Export writes all parts", async () => {
  for (const n of ["3", "4", "1", "5"]) { await click("#steps span", n); await wait(150); assert.equal(await js(`document.querySelector("#steps .on").innerText.trim()[0]`), n); }
  await js(`(() => { const r = document.querySelector('input[name=exScope][value=all]'); r.click(); })()`);
  assert.match(await text("#side"), /In the file \(3\)/); assert.match(await text("#side"), /No connector yet/);
  await click("button", "Export"); await until(() => text("#side"), /✔ end_effector/);
});

test("Advanced mode, light and dark, and Objects open and close", async () => {
  await click("#steps span", "1"); const light = () => js(`document.body.classList.contains("light")`), was = await light();
  await click("button", "Light / dark"); assert.equal(await light(), !was); await click("button", "Light / dark"); assert.equal(await light(), was);
  await click("button", "Objects"); assert.match(await text("#view"), /Robotic flange/); await click("button", "Objects");
});

test("no errors in the browser console during all of this", () => assert.deepEqual(problems, []));
