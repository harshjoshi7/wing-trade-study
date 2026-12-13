// Phone-size interaction check for the browser explorer (390 x 844 CSS px).
// With the control panel open, every panel button must receive a tap at its centre
// (nothing, e.g. the design-space chart, may sit on top of it).
//
// Needs playwright-core and an installed Edge or Chrome; it is not a project dependency.
//   node tests/js/check_phone_layout.mjs [path-to-playwright-core]
// Default path: %USERPROFILE%/.local/playwright/node_modules/playwright-core.
// Exits 0 on pass, 1 on failure, 77 if playwright-core is not available (skip).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web");
const pwPath = process.argv[2] || path.join(process.env.USERPROFILE || process.env.HOME || "", ".local/playwright/node_modules/playwright-core");
let chromium;
try { ({ chromium } = createRequire(import.meta.url)(pwPath)); }
catch { console.log("SKIP: playwright-core not found at " + pwPath); process.exit(77); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };
const server = createServer(async (req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html";
  const file = path.join(WEB, rel);
  if (!file.startsWith(WEB)) { res.writeHead(403).end(); return; }
  try { res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" }).end(await readFile(file)); }
  catch { res.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(r => server.once("listening", r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

let browser, fail = 0;
for (const channel of ["msedge", "chrome"]) { try { browser = await chromium.launch({ channel }); break; } catch {} }
if (!browser) { console.log("SKIP: no Edge or Chrome to launch"); server.close(); process.exit(77); }
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(url); await page.waitForTimeout(3000);
  if (await page.evaluate(() => document.body.classList.contains("collapsed"))) await page.click("#panelToggle");   // the panel button (was #collapse before the UI redesign)
  await page.waitForTimeout(400);
  const blocked = await page.evaluate(() => [...document.querySelectorAll("#panel button")].filter(btn => {
    btn.scrollIntoView({ block: "end" });
    const r = btn.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !(hit && (hit === btn || btn.contains(hit)));
  }).map(b => b.id || b.textContent.trim()));
  const ok = blocked.length === 0 && errors.length === 0;
  console.log(`${ok ? "PASS" : "FAIL"} phone 390x844: panel buttons blocked: ${JSON.stringify(blocked)}; page errors: ${errors.length}`);
  if (!ok) fail++;
  await page.click("#resetCond");                       // a real tap must also go through
  console.log("PASS phone 390x844: 'Reset to study case' accepts a tap");
} catch (e) { console.log("FAIL " + e.message); fail++; }
await browser.close(); server.close();
process.exit(fail ? 1 : 0);
