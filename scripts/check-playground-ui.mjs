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
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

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
