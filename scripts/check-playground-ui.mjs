#!/usr/bin/env node
// Usage: npm run build && node scripts/check-playground-ui.mjs
// Serves out/ on :4000 and runs layout/behaviour checks of /en/playground/ in headless Chrome.
// Prints PASS <name> / FAIL <name>: reason / INFO <name>: note; exits 1 on any FAIL.
// Chrome: CHROME_PATH, else the default macOS or Linux location.
// PG_UI_SCREENSHOTS=<dir> also saves a screenshot per desktop viewport.
// Add a check by appending { name, viewport, run(page, ctx) } to CHECKS; throw to fail, return a string for INFO.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4000;
const ORIGIN = `http://localhost:${PORT}`;
const URL_ = `${ORIGIN}/en/playground/`;
const PANELS_KEY = "rustack.playground.panels";
const SHOTS = process.env.PG_UI_SCREENSHOTS;

const CHROME =
  process.env.CHROME_PATH ??
  ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((p) => existsSync(p));

/* ---------------------------------------------------------------- helpers */

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

/** Waits until the in-browser database is ready (Run is enabled). */
async function waitReady(page) {
  await page.waitForFunction(
    () => {
      const run = document.querySelector('main button[aria-keyshortcuts~="Control+Enter"]');
      return run && !run.disabled;
    },
    { timeout: 60_000 },
  );
}

async function open(page, { hash = "" } = {}) {
  await page.goto(`${URL_}${hash}`, { waitUntil: "load" });
  await waitReady(page);
}

const noPageScroll = async (page) => {
  await open(page);
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement.scrollHeight, inner: innerHeight }));
  assert(scroll <= inner, `scrollHeight ${scroll} > innerHeight ${inner}`);
};

async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // Let the Run button finish its enabled colour transition.
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const RUN = 'main button[aria-keyshortcuts~="Control+Enter"]';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64url = (text) => Buffer.from(text).toString("base64url");

/** "n/total" from the lesson bar. */
const lessonProgress = (page) =>
  page.evaluate(() => [...document.querySelectorAll("main span")].map((s) => s.textContent.trim()).find((t) => /^\d+\/\d+/.test(t))?.replace(/\s*·$/, ""));

const hasResultsTable = (page) => page.evaluate(() => !!document.querySelector("[data-pg-output] table"));
const statusText = (page) => page.evaluate(() => document.querySelector('main [role="status"]')?.textContent ?? "");
const outputText = (page) => page.evaluate(() => document.querySelector("[data-pg-output]")?.textContent ?? "");

/* ----------------------------------------------------------------- checks */

const CHECKS = [
  {
    name: "1440x900: no page scroll",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await noPageScroll(page);
      await shot(page, "playground-1440x900");
    },
  },
  {
    name: "1280x720: no page scroll",
    viewport: { width: 1280, height: 720 },
    async run(page) {
      await noPageScroll(page);
      await shot(page, "playground-1280x720");
    },
  },
  {
    name: "1440x900: SQL and SeaORM panes both visible",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const panes = await page.evaluate(() =>
        ["pg-sql-pane", "pg-seaorm-pane"].map((id) => {
          const r = document.getElementById(id)?.getBoundingClientRect();
          return { id, w: r?.width ?? 0, h: r?.height ?? 0, bottom: r?.bottom ?? 0 };
        }),
      );
      for (const p of panes) assert(p.w > 200 && p.h > 100 && p.bottom <= 900, `${p.id} not visible (${JSON.stringify(p)})`);
    },
  },
  {
    name: "1280x720: results area at least 200px tall",
    viewport: { width: 1280, height: 720 },
    async run(page) {
      await open(page);
      const h = await page.evaluate(() => document.querySelector("[data-pg-output]")?.getBoundingClientRect().height ?? 0);
      assert(h >= 200, `results area is ${h.toFixed(0)}px`);
    },
  },
  {
    name: "stored schema closed: rail collapsed on first paint, CLS < 0.1",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument(
        (key) => {
          localStorage.setItem(key, JSON.stringify({ schema: "closed" }));
          window.__cls = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
          }).observe({ type: "layout-shift", buffered: true });
          // Width of the schema panel as first laid out, before any app script runs.
          document.addEventListener("DOMContentLoaded", () => {
            window.__firstSchemaWidth = document.querySelector('aside[aria-labelledby="schema-title"]')?.getBoundingClientRect().width;
          });
        },
        PANELS_KEY,
      );
      await page.goto(URL_, { waitUntil: "domcontentloaded" });
      await shot(page, "playground-schema-closed-first-paint");
      await waitReady(page);
      await new Promise((r) => setTimeout(r, 500));
      const { first, now, cls } = await page.evaluate(() => ({
        first: window.__firstSchemaWidth,
        now: document.querySelector('aside[aria-labelledby="schema-title"]')?.getBoundingClientRect().width,
        cls: window.__cls,
      }));
      assert(typeof first === "number" && first <= 49, `schema width on first layout was ${first}`);
      assert(now <= 49, `schema width after hydration is ${now}`);
      assert(cls < 0.1, `CLS ${cls.toFixed(3)}`);
    },
  },
  {
    name: "1440x900: Run renders a results table",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.click('main button[aria-keyshortcuts~="Control+Enter"]');
      await page.waitForSelector("[data-pg-output] table", { timeout: 15_000 });
    },
  },
  {
    name: "1440x900: clicking a schema column inserts it into the editor",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.waitForSelector("#pg-schema-list li button");
      const name = await page.evaluate(() => {
        const text = document.querySelector("#pg-sql-pane .cm-content")?.textContent ?? "";
        const buttons = [...document.querySelectorAll("#pg-schema-list li button")];
        const target = buttons.find((b) => !text.includes(b.querySelector("span")?.textContent ?? ""));
        if (!target) return null;
        target.click();
        return target.querySelector("span").textContent;
      });
      assert(name, "no schema column absent from the editor to try");
      await page.waitForFunction((n) => document.querySelector("#pg-sql-pane .cm-content")?.textContent.includes(n), { timeout: 5_000 }, name);
    },
  },
  {
    name: "1440x900: Copy link updates location.hash",
    viewport: { width: 1440, height: 900 },
    async run(page, ctx) {
      await ctx.overridePermissions(ORIGIN, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
      await open(page);
      await page.evaluate(() => history.replaceState(null, "", location.pathname));
      const share = await page.waitForSelector("::-p-xpath(//main//button[normalize-space()='Copy link'])");
      await share.click();
      await page.waitForFunction(() => /^#(example|sql)=/.test(location.hash), { timeout: 5_000 });
    },
  },
  {
    name: "1440x900: first example auto-runs (table and rows/time status, no click)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.waitForSelector("[data-pg-output] table", { timeout: 15_000 });
      const status = await statusText(page);
      assert(/\d+ rows · [\d.]+ ms/.test(status), `status line is "${status}"`);
      await shot(page, "playground-1440x900-autorun");
    },
  },
  {
    name: "#example=insert: waits for Run and shows the mutates note",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=insert" });
      await sleep(2_000);
      assert(!(await hasResultsTable(page)), "a results table appeared without Run");
      const text = await outputText(page);
      assert(text.includes("This example changes data, so press Run"), `results area says "${text.slice(0, 80)}"`);
    },
  },
  {
    name: "#example=insert set before the database is ready: no auto-run",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.goto(URL_, { waitUntil: "domcontentloaded" });
      // After hydration (the first example's visited mark appears), since Next resets the URL while hydrating.
      await page.waitForSelector("#pg-examples-list li button span[aria-hidden] svg", { timeout: 15_000 });
      const early = await page.evaluate((sel) => {
        location.hash = "#example=insert";
        return !!document.querySelector(sel)?.disabled;
      }, RUN);
      assert(early, "the database was already ready; the race was not exercised");
      await waitReady(page);
      await sleep(2_000);
      const current = await page.evaluate(() => document.querySelector('#pg-examples-list button[aria-current="true"]')?.textContent);
      assert(current === "Insert and return the row", `selected example is ${current}`);
      assert(!(await hasResultsTable(page)), "insert (or the first example) ran and rendered a table");
    },
  },
  {
    name: "] / [ on the page move through examples; ] in the editor types",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const total = await page.evaluate(() => document.querySelectorAll("#pg-examples-list li button").length);
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press("]");
      let progress = await lessonProgress(page);
      assert(progress === `2/${total}`, `after ] the lesson bar shows ${progress}, expected 2/${total}`);
      await page.keyboard.press("[");
      progress = await lessonProgress(page);
      assert(progress === `1/${total}`, `after [ the lesson bar shows ${progress}`);
      await page.click("#pg-sql-pane .cm-content");
      await page.keyboard.press("]");
      progress = await lessonProgress(page);
      assert(progress === `1/${total}`, `] in the editor navigated (${progress})`);
    },
  },
  {
    name: "visited examples keep their check mark after reload",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press("]");
      await sleep(300);
      await page.reload({ waitUntil: "load" });
      await waitReady(page);
      const marks = await page.evaluate(() => [...document.querySelectorAll("#pg-examples-list li button")].map((b) => !!b.querySelector("span[aria-hidden] svg")));
      assert(marks[0] && marks[1], `first two marks: ${marks.slice(0, 2)}`);
      assert(!marks[2], "third example is marked without being visited");
    },
  },
  {
    name: "category groups fold; the current example's group stays open",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const result = await page.evaluate(() => {
        const headers = [...document.querySelectorAll("#pg-examples-list h2 button")];
        const current = headers[0];
        const other = headers[1];
        current.click();
        other.click();
        return new Promise((r) =>
          requestAnimationFrame(() =>
            r({
              current: current.getAttribute("aria-expanded"),
              other: other.getAttribute("aria-expanded"),
              otherHidden: document.getElementById(other.getAttribute("aria-controls")).hidden,
            }),
          ),
        );
      });
      assert(result.current === "true", "the current example's group folded");
      assert(result.other === "false" && result.otherHidden, `other group: ${JSON.stringify(result)}`);
    },
  },
  {
    name: "Run insert shows the Database changed chip; its Reset clears it",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=insert" });
      await page.click(RUN);
      await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent.includes("Database changed"), { timeout: 10_000 });
      await page.click('main [role="status"] button');
      await page.waitForFunction(() => !document.querySelector('main [role="status"]')?.textContent.includes("Database changed"), { timeout: 10_000 });
      await waitReady(page);
    },
  },
  {
    name: "an error switches to Messages with one alert",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: `#sql=${b64url("SELEC 1;")}` });
      await page.click(RUN);
      await page.waitForSelector('[data-pg-output] [role="alert"]', { timeout: 10_000 });
      const { tab, alerts, status } = await page.evaluate(() => ({
        tab: document.querySelector('[data-pg-output] [role="tab"][aria-selected="true"]')?.textContent,
        alerts: document.querySelectorAll('[role="alert"]').length,
        status: document.querySelector('main [role="status"]')?.textContent ?? "",
      }));
      assert(tab === "Messages", `selected tab is ${tab}`);
      assert(alerts === 1, `${alerts} alerts`);
      assert(status.includes("Error"), `status line is "${status}"`);
    },
  },
  {
    name: "an error in the second statement is underlined and located in Messages",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: `#sql=${b64url("SELECT 1;\nSELECT nme FROM users;")}` });
      await page.click(RUN);
      await page.waitForSelector('[data-pg-output] [role="alert"]', { timeout: 10_000 });
      const { mark, text } = await page.evaluate(() => ({
        mark: [...document.querySelectorAll("#pg-sql-pane .cm-pg-error")].map((e) => e.textContent).join(""),
        text: document.querySelector('[data-pg-output] [role="alert"]')?.textContent ?? "",
      }));
      assert(mark === "nme", `underlined text is "${mark}"`);
      assert(text.includes("line 2, column 8"), `Messages say "${text}"`);
      await shot(page, "playground-error-underline");
      await page.click("#pg-sql-pane .cm-content");
      await page.keyboard.type("x");
      const left = await page.evaluate(() => document.querySelectorAll("#pg-sql-pane .cm-pg-error").length);
      assert(left === 0, `${left} underline(s) left after typing`);
    },
  },
  {
    name: "Reset is enabled after the database fails to load",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.setRequestInterception(true);
      page.on("request", (req) => (req.url().includes("/pglite/") ? req.abort() : req.continue()));
      await page.goto(URL_, { waitUntil: "load" });
      await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent.includes("Couldn't start"), { timeout: 30_000 });
      const disabled = await page.evaluate(() => [...document.querySelectorAll("main button")].find((b) => b.textContent.trim() === "Reset database")?.disabled);
      assert(disabled === false, `Reset disabled: ${disabled}`);
    },
  },
  {
    name: "one platform shortcut text on Run and in the idle hint",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: `#sql=${b64url("SELECT 1;")}` });
      const { kbd, hint } = await page.evaluate((sel) => ({
        kbd: document.querySelector(`${sel} kbd`)?.textContent ?? "",
        hint: document.querySelector("[data-pg-output] [role=tabpanel]")?.textContent ?? "",
      }), RUN);
      const key = kbd.split(" ")[0];
      assert(key === "⌘" || key === "Ctrl", `Run shows "${kbd}"`);
      assert(hint.includes(`${key} + Enter`), `idle hint "${hint}" doesn't use ${key}`);
    },
  },
  {
    name: "#empty=1 then Use the sample data: the example auto-runs on the new database",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#empty=1" });
      await sleep(1_000);
      assert(!(await hasResultsTable(page)), "the empty database auto-ran");
      const link = await page.waitForSelector("::-p-xpath(//main//a[normalize-space()='Use the sample blog data instead'])");
      await link.click();
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 30_000 });
    },
  },
  {
    name: "after an error, ] shows the next result in Results",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: `#sql=${b64url("SELEC 1;")}` });
      await page.click(RUN);
      await page.waitForSelector('[data-pg-output] [role="alert"]', { timeout: 10_000 });
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press("]");
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      const tab = await page.evaluate(() => document.querySelector('[data-pg-output] [role="tab"][aria-selected="true"]')?.textContent);
      assert(tab === "Results", `selected tab is ${tab}`);
    },
  },
  {
    name: "status line says 1 row (singular)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: `#sql=${b64url("SELECT 1 AS one;")}` });
      await page.click(RUN);
      await page.waitForSelector("[data-pg-output] table", { timeout: 10_000 });
      const parts = await page.evaluate(() => [...document.querySelectorAll('main [role="status"] > span')].map((e) => e.textContent));
      assert(parts.some((t) => /^1 row · [\d.]+ ms$/.test(t)), `status parts are ${JSON.stringify(parts)}`);
    },
  },
  {
    name: "Alt+] navigates (AltGr layouts); Ctrl+] does not",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const total = await page.evaluate(() => document.querySelectorAll("#pg-examples-list li button").length);
      const press = (init) => page.evaluate((i) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "]", bubbles: true, ...i })), init);
      await press({ ctrlKey: true });
      let progress = await lessonProgress(page);
      assert(progress === `1/${total}`, `Ctrl+] moved to ${progress}`);
      await press({ altKey: true });
      progress = await lessonProgress(page);
      assert(progress === `2/${total}`, `Alt+] shows ${progress}`);
    },
  },
  {
    name: "375x812: horizontal overflow (mobile is Task 6)",
    viewport: { width: 375, height: 812 },
    info: true,
    async run(page) {
      await open(page);
      const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      return sw <= iw ? `scrollWidth ${sw} <= innerWidth ${iw}` : `scrollWidth ${sw} > innerWidth ${iw} (known, not a failure yet)`;
    },
  },
];

/* ------------------------------------------------------------------- main */

assert(CHROME, "Chrome not found; set CHROME_PATH");
assert(existsSync(join(ROOT, "out/en/playground/index.html")), "out/ has no playground; run npm run build first");

const portBusy = await new Promise((res) => {
  const c = net.connect(PORT, "127.0.0.1");
  c.on("connect", () => {
    c.destroy();
    res(true);
  });
  c.on("error", () => res(false));
});
if (portBusy) {
  console.error(`Port ${PORT} is already in use; stop the other server and retry.`);
  process.exit(1);
}
const server = spawn("npx", ["serve", "out", "-l", String(PORT)], { cwd: ROOT, stdio: "ignore", detached: true });
const killServer = () => {
  try {
    process.kill(-server.pid, "SIGKILL");
  } catch {}
};
process.on("exit", killServer);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(1));

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${ORIGIN}/en/`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("serve did not start");
}

let failed = 0;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  await waitForServer();
  for (const check of CHECKS) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport(check.viewport);
    try {
      const note = await check.run(page, ctx);
      console.log(check.info ? `INFO ${check.name}: ${note}` : `PASS ${check.name}`);
    } catch (e) {
      if (check.info) {
        console.log(`INFO ${check.name}: could not measure (${e.message})`);
      } else {
        failed++;
        console.log(`FAIL ${check.name}: ${e.message}`);
      }
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
