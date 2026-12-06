#!/usr/bin/env node
// Usage: npm run build && node scripts/check-playground-ui.mjs
// Serves out/ on :4000 and runs layout/behaviour checks of /en/playground/ in headless Chrome.
// Prints PASS <name> / FAIL <name>: reason / INFO <name>: note; exits 1 on any FAIL.
// Chrome: CHROME_PATH, else the default macOS or Linux location.
// PG_UI_SCREENSHOTS=<dir> also saves screenshots (desktop viewports; small screens: Code, Results, sheet).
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

/** In the page: any CSS colour (rgb, oklch, ...) to [r, g, b] 0–255, via a 1px canvas. */
const COLOR_HELPERS = `
  window.__rgb = (css) => {
    const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    c.fillStyle = css;
    c.fillRect(0, 0, 1, 1);
    return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  window.__luminance = (css) => {
    const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = window.__rgb(css).map(lin);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
`;

/* ----------------------------------------------------- small screens (<lg) */

const SMALL = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
];

/** A tab of the small-screen Code | Results | Schema row (its list is labelled with the page title). */
const mobileTabSel = (label) => `::-p-xpath(//main//*[@role='tablist'][@aria-label='Query Playground']/*[@role='tab'][starts-with(normalize-space(), '${label}')])`;
const selectedMobileTab = (page) =>
  page.evaluate(() => document.querySelector('main [role="tablist"][aria-label="Query Playground"] [role="tab"][aria-selected="true"]')?.textContent.trim());
const isVisible = (page, sel) => page.evaluate((s) => !!document.querySelector(s)?.checkVisibility(), sel);
const editorText = (page) => page.evaluate(() => [...document.querySelectorAll("#pg-sql-pane .cm-line")].map((l) => l.textContent).join("\n"));
const noSideScroll = async (page, where) => {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
  assert(sw <= iw, `${where}: scrollWidth ${sw} > innerWidth ${iw}`);
};

function smallChecks(viewport) {
  const size = `${viewport.width}x${viewport.height}`;
  return [
    {
      name: `${size}: no horizontal page scroll on any tab`,
      viewport,
      async run(page) {
        await open(page);
        await noSideScroll(page, "Code");
        await shot(page, `playground-${size}-code`);
        await page.click(mobileTabSel("Results"));
        await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
        await noSideScroll(page, "Results");
        await shot(page, `playground-${size}-results`);
        await page.click(mobileTabSel("Schema"));
        await page.waitForSelector("#pg-schema-list li button", { visible: true });
        await noSideScroll(page, "Schema");
      },
    },
    {
      name: `${size}: the sheet picks Most used tags; Code shows its SQL, Results counts its rows`,
      viewport,
      async run(page) {
        await open(page);
        await page.click('main button[aria-label="All examples"]');
        const pick = await page.waitForSelector("::-p-xpath(//*[@role='dialog']//li/button[normalize-space()='Most used tags'])", { visible: true });
        await shot(page, `playground-${size}-sheet`);
        await pick.click();
        await page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5_000 });
        assert((await selectedMobileTab(page)) === "Code", `selected tab is ${await selectedMobileTab(page)}`);
        assert(await isVisible(page, "#pg-sql-pane .cm-content"), "the SQL editor is hidden");
        const text = await editorText(page);
        assert(text.startsWith("SELECT t.name, count(*) AS posts"), `editor holds "${text.slice(0, 40)}"`);
        // The auto-run's row count lands on the Results tab label.
        await page.waitForFunction(
          () => /^Results · \d+\s+\d+ rows?$/.test(document.querySelector('main [role="tablist"][aria-label="Query Playground"] [aria-controls="pg-output"]')?.textContent.trim() ?? ""),
          { timeout: 10_000 },
        );
        await noSideScroll(page, "after the sheet");
      },
    },
    {
      name: `${size}: Run switches to Results`,
      viewport,
      async run(page) {
        await open(page, { hash: "#example=insert" });
        assert((await selectedMobileTab(page)) === "Code", "not on Code before Run");
        await page.click(RUN);
        const tab = await selectedMobileTab(page);
        assert(tab?.startsWith("Results"), `selected tab is ${tab}`);
        await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      },
    },
    {
      name: `${size}: Mod-Enter in the editor shows Results and focus lands in the output, not <body>`,
      viewport,
      async run(page) {
        await open(page, { hash: "#example=insert" });
        await page.click("#pg-sql-pane .cm-content");
        const mod = (await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform))) ? "Meta" : "Control";
        await page.keyboard.down(mod);
        await page.keyboard.press("Enter");
        await page.keyboard.up(mod);
        await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
        const where = await page.evaluate(() => {
          const a = document.activeElement;
          return a === document.body ? "body" : a?.closest("[data-pg-output]") ? "output" : (a?.tagName ?? "none");
        });
        assert(where === "output", `focus is on ${where}`);
      },
    },
    {
      name: `${size}: Schema tab, click users: Code tab, users at the end of the SQL, editor focused`,
      viewport,
      async run(page) {
        await open(page, { hash: `#sql=${b64url("SELECT 1;")}` });
        await page.click(mobileTabSel("Schema"));
        const users = await page.waitForSelector("::-p-xpath(//aside//button[normalize-space()='users'])", { visible: true });
        await users.click();
        assert((await selectedMobileTab(page)) === "Code", `selected tab is ${await selectedMobileTab(page)}`);
        const text = await editorText(page);
        assert(text === "SELECT 1; users", `editor holds "${text}"`);
        const focused = await page.evaluate(() => !!document.activeElement?.closest("#pg-sql-pane .cm-editor"));
        assert(focused, "the editor does not have focus");
      },
    },
  ];
}

/* ----------------------------------------------------------------- checks */

const EXAMPLES_RAIL = 'nav[aria-label="Examples"]';
const SCHEMA_RAIL = 'aside[aria-labelledby="schema-title"]';
const railWidth = (page, sel = EXAMPLES_RAIL) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().width, sel);
const toggleExamples = (page) => page.click(`${EXAMPLES_RAIL} button[aria-controls="pg-examples-list"]`);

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
    name: "1440x900: SQL and SeaORM cards share top and height; the SeaORM code scrolls to its end",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=posts-with-tags" });
      const r = await page.evaluate(() => {
        const [sql, orm] = ["pg-sql-pane", "pg-seaorm-pane"].map((id) => document.getElementById(id).getBoundingClientRect());
        const body = document.querySelector("#pg-seaorm-pane [data-pg-card-body]");
        body.scrollTop = body.scrollHeight;
        const pre = body.querySelector("pre").getBoundingClientRect();
        const box = body.getBoundingClientRect();
        return {
          sql: { top: sql.top, h: sql.height },
          orm: { top: orm.top, h: orm.height },
          overflow: getComputedStyle(body).overflowY,
          reached: body.scrollTop + body.clientHeight >= body.scrollHeight - 1,
          preBottom: pre.bottom,
          boxBottom: box.bottom,
        };
      });
      assert(Math.abs(r.sql.top - r.orm.top) <= 1, `card tops ${r.sql.top} / ${r.orm.top}`);
      assert(Math.abs(r.sql.h - r.orm.h) <= 1, `card heights ${r.sql.h} / ${r.orm.h}`);
      assert(r.overflow === "auto", `SeaORM body overflow-y is ${r.overflow}`);
      assert(r.reached && r.preBottom <= r.boxBottom + 1, `SeaORM code end not reachable (${JSON.stringify(r)})`);
    },
  },
  {
    name: "1440x900: the editor background is the card surface, not black",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      for (const scheme of ["light", "dark"]) {
        await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
        await open(page);
        const bg = await page.evaluate(() => getComputedStyle(document.querySelector("#pg-sql-pane .cm-editor")).backgroundColor);
        assert(bg !== "rgb(0, 0, 0)" && bg !== "rgba(0, 0, 0, 0)", `${scheme}: editor background is ${bg}`);
      }
    },
  },
  {
    name: "1440x900: the status pill shows rows after the auto-run",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.waitForSelector("[data-pg-output] table", { timeout: 15_000 });
      const text = await page.evaluate(() => document.querySelector('main [role="status"] [data-pg-status-pill]')?.textContent ?? "");
      assert(/\d+ rows/.test(text), `status pill says "${text}"`);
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
      assert(typeof first === "number" && first <= 57, `schema width on first layout was ${first}`);
      assert(now <= 57, `schema width after hydration is ${now}`);
      assert(cls < 0.1, `CLS ${cls.toFixed(3)}`);
    },
  },
  {
    name: "1440x900: Run renders a results table (only after Run, on a non-auto-run example)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=insert" });
      assert(!(await hasResultsTable(page)), "a results table showed before Run");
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
      const current = await page.evaluate(() => document.querySelector('#pg-examples-list button[aria-current="true"] .flex-1')?.textContent);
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
        const group = document.getElementById(other.getAttribute("aria-controls"));
        // The fold animates (200ms); measure once it has settled.
        return new Promise((r) =>
          setTimeout(
            () =>
              r({
                current: current.getAttribute("aria-expanded"),
                other: other.getAttribute("aria-expanded"),
                otherHidden: group.inert,
                otherHeight: group.getBoundingClientRect().height,
                // Its rows' padding box would still paint 12px unless the folded list is invisible.
                otherPaints: getComputedStyle(group.querySelector("ul")).visibility !== "hidden",
              }),
            400,
          ),
        );
      });
      assert(result.current === "true", "the current example's group folded");
      assert(result.other === "false" && result.otherHidden && result.otherHeight === 0 && !result.otherPaints, `other group: ${JSON.stringify(result)}`);
    },
  },
  {
    name: "1440x900: the examples rail slides (width between 56 and 272 mid-way), then settles",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      assert(Math.round(await railWidth(page)) === 272, `open width ${await railWidth(page)}`);
      await toggleExamples(page);
      await sleep(100);
      const mid = await railWidth(page);
      assert(mid > 56 && mid < 272, `width 100ms after closing is ${mid}`);
      await sleep(400);
      assert(Math.round(await railWidth(page)) === 56, `closed width ${await railWidth(page)}`);
      await shot(page, "playground-rails-examples-closed");
      await toggleExamples(page);
      await sleep(100);
      const back = await railWidth(page);
      assert(back > 56 && back < 272, `width 100ms after opening is ${back}`);
    },
  },
  {
    name: "1440x900: with reduced motion the rail width is final at once",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await toggleExamples(page);
      const w = await page.evaluate(
        (sel) => new Promise((r) => requestAnimationFrame(() => r(document.querySelector(sel).getBoundingClientRect().width))),
        EXAMPLES_RAIL,
      );
      assert(Math.round(w) === 56, `width right after closing is ${w}`);
    },
  },
  {
    name: "closed examples rail: Tab never focuses anything inside it but its toggle",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument((key) => localStorage.setItem(key, JSON.stringify({ examples: "closed" })), PANELS_KEY);
      await open(page);
      await page.waitForSelector("#pg-examples-list[inert]");
      await page.evaluate(() => {
        document.activeElement?.blur();
        window.scrollTo(0, 0);
      });
      let toggleSeen = false;
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Tab");
        const where = await page.evaluate((sel) => {
          const a = document.activeElement;
          if (!a?.closest(sel)) return a?.closest(".cm-editor") ? "editor" : "outside";
          return a.getAttribute("aria-controls") === "pg-examples-list" ? "toggle" : `inside: ${a.outerHTML.slice(0, 80)}`;
        }, EXAMPLES_RAIL);
        if (where === "toggle") toggleSeen = true;
        assert(where === "toggle" || where === "outside" || where === "editor", `Tab ${i + 1} focused ${where}`);
        if (where === "editor") break;
      }
      assert(toggleSeen, "the rail's toggle was never focused");
    },
  },
  {
    name: "stored examples closed: 56px rail at DOMContentLoaded, no width transition on load",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument(
        (key, sel) => {
          localStorage.setItem(key, JSON.stringify({ examples: "closed" }));
          document.addEventListener("DOMContentLoaded", () => {
            window.__firstExamplesWidth = document.querySelector(sel)?.getBoundingClientRect().width;
          });
          window.addEventListener("load", () =>
            setTimeout(() => {
              window.__examplesWidth50 = document.querySelector(sel)?.getBoundingClientRect().width;
            }, 50),
          );
        },
        PANELS_KEY,
        EXAMPLES_RAIL,
      );
      await page.goto(URL_, { waitUntil: "load" });
      await page.waitForFunction(() => typeof window.__examplesWidth50 === "number");
      const { first, at50, transitions } = await page.evaluate(() => ({
        first: window.__firstExamplesWidth,
        at50: window.__examplesWidth50,
        transitions: document.getAnimations().filter((a) => a.transitionProperty === "grid-template-columns").length,
      }));
      assert(Math.round(first) === 56, `width at DOMContentLoaded is ${first}`);
      assert(Math.round(at50) === 56, `width 50ms after load is ${at50}`);
      assert(transitions === 0, `${transitions} grid transitions ran on load`);
    },
  },
  {
    name: "1440x900: both rails open without sideways overflow",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.waitForSelector("#pg-schema-list li button");
      await shot(page, "playground-rails-open");
      const over = await page.evaluate((sels) => {
        const out = [];
        for (const sel of sels)
          for (const el of document.querySelectorAll(sel))
            if (el.scrollWidth > el.clientWidth) out.push(`${sel}: ${el.scrollWidth} > ${el.clientWidth}`);
        return out;
      }, [EXAMPLES_RAIL, SCHEMA_RAIL, "#pg-examples-list", "#pg-schema-list", "#pg-schema-list button", "#pg-examples-list button"]);
      assert(over.length === 0, over.join("; "));
    },
  },
  {
    name: "1440x700: schema cards keep their full height; the list scrolls instead",
    viewport: { width: 1440, height: 700 },
    async run(page) {
      await open(page);
      await page.waitForSelector("#pg-schema-list li button");
      const { squashed, scrolls } = await page.evaluate(() => {
        const list = document.getElementById("pg-schema-list");
        const squashed = [...list.children]
          .filter((card) => card.scrollHeight > card.clientHeight + 1)
          .map((card) => `${card.querySelector("button").textContent}: ${card.clientHeight} < ${card.scrollHeight}`);
        return { squashed, scrolls: list.scrollHeight > list.clientHeight };
      });
      assert(squashed.length === 0, `squashed cards: ${squashed.join("; ")}`);
      assert(scrolls, "the schema list should overflow and scroll at 700px tall");
    },
  },
  {
    name: "1440x900: both rails closed: 56px, toggles inside and centred; light mode (screenshot)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument((key) => localStorage.setItem(key, JSON.stringify({ examples: "closed", schema: "closed" })), PANELS_KEY);
      await open(page);
      for (const sel of [EXAMPLES_RAIL, SCHEMA_RAIL]) {
        const w = await railWidth(page, sel);
        assert(Math.round(w) === 56, `${sel} is ${w}px`);
      }
      const centred = await page.evaluate((sels) =>
        sels.map((sel) => {
          const rail = document.querySelector(sel).getBoundingClientRect();
          const t = document.querySelector(`${sel} button[aria-controls]`).getBoundingClientRect();
          return { sel, inside: t.left >= rail.left && t.right <= rail.right, offset: t.left + t.width / 2 - (rail.left + rail.width / 2) };
        }),
      [EXAMPLES_RAIL, SCHEMA_RAIL]);
      for (const c of centred) assert(c.inside && Math.abs(c.offset) <= 2, `${c.sel} toggle: ${JSON.stringify(c)}`);
      await shot(page, "playground-rails-closed");
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
      await page.evaluateOnNewDocument((key) => localStorage.setItem(key, "{}"), PANELS_KEY);
      await open(page);
      await shot(page, "playground-rails-light");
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
    name: "1440 and 1366, both rails open: the toolbar keeps the Database changed chip on one row",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument((key) => localStorage.setItem(key, JSON.stringify({ examples: "open", schema: "open" })), PANELS_KEY);
      for (const width of [1440, 1366]) {
        await page.setViewport({ width, height: 900 });
        // A fresh load each time (a goto to the same #hash URL would not reload), so the database starts unchanged.
        if (width === 1440) await open(page, { hash: "#example=insert" });
        else {
          await page.reload({ waitUntil: "load" });
          await waitReady(page);
        }
        await page.click(RUN);
        await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent.includes("Database changed"), { timeout: 10_000 });
        const h = await page.evaluate(() => document.querySelector('main [role="status"]').parentElement.getBoundingClientRect().height);
        assert(h <= 44, `${width}px: toolbar is ${h}px tall (wrapped)`);
      }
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
      assert(tab?.startsWith("Result"), `selected tab is ${tab}`);
    },
  },
  {
    name: "status line says 1 row (singular)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: `#sql=${b64url("SELECT 1 AS one;")}` });
      await page.click(RUN);
      // One value shows as a stat, not a table; wait for its result tab.
      await page.waitForFunction(() => document.querySelector('[data-pg-output] [role="tab"][aria-selected="true"]')?.textContent.startsWith("Result"), { timeout: 10_000 });
      // The run summary is one span inside the status pill.
      const parts = await page.evaluate(() => [...document.querySelectorAll('main [role="status"] span')].map((e) => e.textContent));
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
    name: "1100x800: a schema click while SeaORM shows switches to SQL and focuses the editor",
    viewport: { width: 1100, height: 800 },
    async run(page) {
      await page.evaluateOnNewDocument((key) => localStorage.setItem(key, JSON.stringify({ schema: "open" })), PANELS_KEY);
      await open(page);
      await page.click("::-p-xpath(//main//*[@role='tab'][normalize-space()='SeaORM (Rust)'])");
      await page.waitForSelector("#pg-sql-pane", { hidden: true });
      await page.click("#pg-schema-list li button");
      const { tab, focused } = await page.evaluate(() => ({
        tab: document.querySelector('[role="tab"][aria-controls="pg-sql-pane"]')?.getAttribute("aria-selected"),
        focused: !!document.activeElement?.closest("#pg-sql-pane .cm-editor"),
      }));
      assert(tab === "true", "the SQL tab is not selected");
      assert(focused, `focus is on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))}`);
    },
  },
  {
    name: "three quick ] presses land on example 4 and its own results",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const total = await page.evaluate(() => document.querySelectorAll("#pg-examples-list li button").length);
      await page.evaluate(() => document.activeElement?.blur());
      for (let i = 0; i < 3; i++) await page.keyboard.press("]");
      const progress = await lessonProgress(page);
      assert(progress === `4/${total}`, `lesson bar shows ${progress}, expected 4/${total}`);
      // Example 4 ("search") selects id, title; the earlier examples' results have other columns.
      await page.waitForFunction(
        () => [...document.querySelectorAll("[data-pg-output] table thead th:not([aria-hidden])")].map((th) => th.firstChild?.textContent.trim()).join(",") === "id,title",
        { timeout: 15_000 },
      );
      await sleep(1_500);
      const heads = await page.evaluate(() => [...document.querySelectorAll("[data-pg-output] table thead th:not([aria-hidden])")].map((th) => th.firstChild?.textContent.trim()).join(","));
      assert(heads === "id,title", `results columns settled on "${heads}", not example 4's`);
    },
  },
  {
    name: "typing ARRAY[1,2] in the editor keeps the lesson bar index",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const before = await lessonProgress(page);
      await page.click("#pg-sql-pane .cm-content");
      await page.keyboard.type("ARRAY[1,2]");
      const text = await editorText(page);
      assert(text.includes("ARRAY[1,2]"), `editor holds "${text}"`);
      const after = await lessonProgress(page);
      assert(after === before, `lesson bar changed from ${before} to ${after}`);
    },
  },
  {
    name: "#sql= link of SELECT 1 loads the SQL and does not run it",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: `#sql=${b64url("SELECT 1")}` });
      await sleep(2_000);
      const text = await editorText(page);
      assert(text.trim() === "SELECT 1", `editor holds "${text}"`);
      assert(!(await hasResultsTable(page)), "a results table appeared without Run");
    },
  },
  {
    name: "Copy link after a schema click shares #sql=, not #example=",
    viewport: { width: 1440, height: 900 },
    async run(page, ctx) {
      await ctx.overridePermissions(ORIGIN, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
      await open(page);
      await page.waitForSelector("#pg-schema-list li button");
      const name = await page.evaluate(() => {
        const text = document.querySelector("#pg-sql-pane .cm-content")?.textContent ?? "";
        const target = [...document.querySelectorAll("#pg-schema-list li button")].find((b) => !text.includes(b.querySelector("span")?.textContent ?? ""));
        target?.click();
        return target?.querySelector("span")?.textContent;
      });
      assert(name, "no schema column absent from the editor to try");
      await page.waitForFunction((n) => document.querySelector("#pg-sql-pane .cm-content")?.textContent.includes(n), { timeout: 5_000 }, name);
      await page.evaluate(() => history.replaceState(null, "", location.pathname));
      const share = await page.waitForSelector("::-p-xpath(//main//button[normalize-space()='Copy link'])");
      await share.click();
      await page.waitForFunction(() => /^#(example|sql)=/.test(location.hash), { timeout: 5_000 });
      const hash = await page.evaluate(() => location.hash);
      assert(hash.startsWith("#sql="), `hash is ${hash.slice(0, 30)}`);
    },
  },
  {
    name: "/bn/playground/ shows the Bangla lesson bar",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.goto(`${ORIGIN}/bn/playground/`, { waitUntil: "load" });
      await waitReady(page);
      const r = await page.evaluate(() => ({
        title: [...document.querySelectorAll("main p span.truncate")].map((e) => e.textContent).join("|"),
        labels: [...document.querySelectorAll("main [aria-label]")].map((e) => e.getAttribute("aria-label")),
        lang: document.documentElement.lang,
      }));
      assert(r.lang === "bn", `html lang is ${r.lang}`);
      assert(r.title.includes("সব ইউজারের তালিকা"), `lesson title is "${r.title}"`);
      assert(r.labels.includes("পরের"), `no পরের button among ${JSON.stringify(r.labels.slice(0, 12))}`);
    },
  },
  ...SMALL.flatMap(smallChecks),
  {
    name: "375x812: bottom bar: Run, Reset and Copy link are at least 44px tall; Reset and Copy link are labelled",
    viewport: { width: 375, height: 812 },
    async run(page) {
      await open(page);
      const buttons = await page.evaluate(() =>
        [...document.querySelector('main [role="status"]').parentElement.querySelectorAll(":scope > button")].map((b) => {
          const r = b.getBoundingClientRect();
          return { name: b.getAttribute("aria-label") ?? b.textContent.trim(), w: r.width, h: r.height };
        }),
      );
      assert(buttons.length === 3, `${buttons.length} buttons in the bar`);
      for (const b of buttons) assert(b.h >= 44 && b.w >= 44, `${b.name}: ${b.w.toFixed(0)}x${b.h.toFixed(0)}`);
      for (const name of ["Reset database", "Copy link"]) assert(buttons.some((b) => b.name === name), `no button labelled ${name}`);
    },
  },
  {
    name: "375x812: Code | Results | Schema is a segmented control: 36px tabs, one selected, on a pill track",
    viewport: { width: 375, height: 812 },
    async run(page) {
      await open(page);
      const r = await page.evaluate(() => {
        const list = document.querySelector('main [role="tablist"][aria-label="Query Playground"]');
        const tabs = [...list.querySelectorAll('[role="tab"]')];
        const sel = tabs.find((t) => t.getAttribute("aria-selected") === "true");
        return {
          heights: tabs.map((t) => Math.round(t.getBoundingClientRect().height)),
          selected: tabs.filter((t) => t.getAttribute("aria-selected") === "true").length,
          trackBg: getComputedStyle(list).backgroundColor,
          selBg: getComputedStyle(sel).backgroundColor,
          otherBg: getComputedStyle(tabs.find((t) => t !== sel)).backgroundColor,
        };
      });
      assert(r.heights.every((h) => h === 36), `tab heights ${r.heights}`);
      assert(r.selected === 1, `${r.selected} tabs selected`);
      assert(r.trackBg !== "rgba(0, 0, 0, 0)", "the track has no background");
      assert(r.selBg !== r.otherBg && r.selBg !== "rgba(0, 0, 0, 0)", `selected ${r.selBg}, other ${r.otherBg}`);
      // Arrow keys still move between the tabs.
      await page.focus('main [role="tablist"][aria-label="Query Playground"] [role="tab"][aria-selected="true"]');
      await page.keyboard.press("ArrowRight");
      const focused = await page.evaluate(() => document.activeElement?.textContent.trim());
      assert(focused?.startsWith("Results"), `ArrowRight focused ${focused}`);
    },
  },
  {
    name: "1440x900 light: code card background is light; the lesson badge has 4.5:1 contrast",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
      await page.evaluateOnNewDocument(COLOR_HELPERS);
      await open(page);
      await shot(page, "playground-1440x900-light");
      const r = await page.evaluate(() => {
        const card = getComputedStyle(document.querySelector("#pg-sql-pane"));
        const badge = getComputedStyle(document.querySelector("[data-pg-lesson-badge]"));
        const [a, b] = [window.__luminance(badge.color), window.__luminance(badge.backgroundColor)];
        return { card: window.__luminance(card.backgroundColor), contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
      });
      assert(r.card > 0.5, `card luminance ${r.card.toFixed(3)}`);
      assert(r.contrast >= 4.5, `badge contrast ${r.contrast.toFixed(2)}:1`);
    },
  },
  {
    name: "375x812: Results tab shows the database loading stage",
    viewport: { width: 375, height: 812 },
    async run(page) {
      // Hold PGlite back so the stage is still showing.
      await page.setRequestInterception(true);
      page.on("request", (req) => (req.url().includes("/pglite/") ? sleep(4_000).then(() => req.continue()) : req.continue()));
      await page.goto(URL_, { waitUntil: "domcontentloaded" });
      // Hydrated once the first example's visited mark appears (the desktop list is in the DOM, hidden).
      await page.waitForSelector("#pg-examples-list li button span[aria-hidden] svg", { timeout: 15_000 });
      await page.click(mobileTabSel("Results"));
      await page.waitForFunction(() => document.querySelector("[data-pg-output]")?.textContent.includes("Downloading PostgreSQL"), { timeout: 3_000 });
      assert(await isVisible(page, "[data-pg-output]"), "the results panel is hidden");
    },
  },
  {
    name: "375x812: the sticky toolbar covers nothing when scrolled to the end",
    viewport: { width: 375, height: 812 },
    async run(page) {
      await open(page, { hash: "#example=posts-with-tags" });
      await page.click(RUN);
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      const r = await page.evaluate(() => {
        scrollTo(0, document.scrollingElement.scrollHeight);
        const bar = document.querySelector('main [role="status"]').parentElement.getBoundingClientRect();
        const out = document.querySelector("[data-pg-output]").getBoundingClientRect();
        return { barTop: bar.top, barBottom: bar.bottom, outBottom: out.bottom, inner: innerHeight };
      });
      assert(Math.abs(r.barBottom - r.inner) < 1, `toolbar bottom ${r.barBottom} != innerHeight ${r.inner}`);
      assert(r.outBottom <= r.barTop + 0.5, `results end at ${r.outBottom}, under the toolbar at ${r.barTop}`);
    },
  },
  ...[
    { width: 1024, height: 768 },
    { width: 1180, height: 820 },
    { width: 1280, height: 720 },
    { width: 1440, height: 700 },
  ].map((viewport) => ({
    name: `${viewport.width}x${viewport.height}: the SQL editor fits its card and scrolls to the last line`,
    viewport,
    async run(page) {
      await open(page, { hash: "#example=users-with-posts" });
      const r = await page.evaluate(async () => {
        const scroller = document.querySelector(".cm-scroller");
        const card = scroller.closest("[data-pg-card]").getBoundingClientRect();
        const box = scroller.getBoundingClientRect();
        scroller.scrollTop = scroller.scrollHeight;
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        const lines = document.querySelectorAll(".cm-content .cm-line");
        const last = lines[lines.length - 1].getBoundingClientRect();
        return { cardBottom: card.bottom, boxBottom: box.bottom, lastBottom: last.bottom };
      });
      assert(r.boxBottom <= r.cardBottom + 0.5, `editor ends at ${r.boxBottom}, below its card at ${r.cardBottom} (clipped)`);
      assert(r.lastBottom <= r.cardBottom + 0.5, `last line ends at ${r.lastBottom} after scrolling, below the card at ${r.cardBottom}`);
    },
  })),
  {
    name: "pagination: two result tabs, typed columns, the total as a value, pill counts results",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=pagination" });
      await page.waitForFunction(() => document.querySelector('[data-pg-output] [role="tab"]')?.textContent.startsWith("Result 1"), { timeout: 10_000 });
      const r = await page.evaluate(() => ({
        tabs: [...document.querySelectorAll('[data-pg-output] [role="tab"]')].map((t) => t.textContent.trim()),
        selected: document.querySelector('[data-pg-output] [role="tab"][aria-selected="true"]')?.textContent.trim(),
        heads: [...document.querySelectorAll("[data-pg-output] th")].map((th) => th.textContent),
        pill: document.querySelector('main [role="status"]')?.textContent.trim() ?? "",
      }));
      assert(/^Result 1\s*5 rows$/.test(r.tabs[0] ?? ""), `tab 1 is "${r.tabs[0]}"`);
      assert(/^Result 2\s*1 row$/.test(r.tabs[1] ?? ""), `tab 2 is "${r.tabs[1]}"`);
      assert(r.tabs[2] === "Messages", `tab 3 is "${r.tabs[2]}"`);
      assert(r.selected?.startsWith("Result 1"), `selected is "${r.selected}"`);
      assert(r.heads.some((h) => h.includes("int4")) && r.heads.some((h) => h.includes("timestamptz")), `headers ${r.heads.join(" | ")}`);
      assert(r.pill.startsWith("2 results"), `pill is "${r.pill}"`);
      await shot(page, "playground-results-tabs");
      await page.click("::-p-xpath(//*[@data-pg-output]//*[@role='tab'][starts-with(normalize-space(), 'Result 2')])");
      await page.waitForFunction(() => !document.querySelector("[data-pg-output] table"), { timeout: 5_000 });
      const text = await outputText(page);
      assert(text.includes("21") && text.includes("total"), `Result 2 shows "${text.slice(0, 200)}"`);
      await shot(page, "playground-results-value");
    },
  },
  {
    name: "pagination: the query line names the statement",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=pagination" });
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      const line = await page.evaluate(() => document.querySelector("[data-pg-query]")?.textContent ?? "");
      assert(line === "SELECT id, title, created_at FROM posts WHERE published ORDER BY created_at DESC LIMIT 5 OFFSET 5;", `query line is "${line}"`);
    },
  },
  {
    name: "transaction: no tabs for writes; Messages counts each statement on its own",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=transaction" });
      await page.click(RUN);
      await page.waitForFunction(() => document.querySelector('[data-pg-output] [role="tab"]')?.textContent.startsWith("Result"), { timeout: 10_000 });
      const tabs = await page.evaluate(() => [...document.querySelectorAll('[data-pg-output] [role="tab"]')].map((t) => t.textContent.trim()));
      assert(tabs.length === 2 && tabs[0].startsWith("Result") && tabs[1] === "Messages", `tabs: ${tabs.join(" | ")}`);
      await page.click("::-p-xpath(//*[@data-pg-output]//*[@role='tab'][normalize-space()='Messages'])");
      const lines = await page.evaluate(() => [...document.querySelectorAll("[data-pg-output] [data-pg-statement]")].map((li) => li.textContent.replace(/\s+/g, " ").trim()));
      assert(lines.some((l) => l.includes("UPDATE") && l.includes("Updated 1 row")), `lines: ${lines.join(" | ")}`);
      assert(lines.some((l) => l.includes("DELETE") && l.includes("Deleted 1 row")), `lines: ${lines.join(" | ")}`);
      const commit = lines.find((l) => l.includes("COMMIT")) ?? "";
      assert(commit && !/row/.test(commit), `COMMIT line is "${commit}"`);
    },
  },
  {
    name: "the result table fills the panel with no inner border",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=pagination" });
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      const r = await page.evaluate(() => {
        const table = document.querySelector("[data-pg-output] table");
        const panel = table.closest('[role="tabpanel"]');
        return { border: getComputedStyle(table.parentElement).borderTopWidth, table: table.getBoundingClientRect().width, panel: panel.clientWidth };
      });
      assert(r.border === "0px", `table wrapper border ${r.border}`);
      assert(r.table >= r.panel - 2, `table ${r.table}px in a ${r.panel}px panel`);
    },
  },
  {
    name: "Copy rows as CSV copies the selected result",
    viewport: { width: 1440, height: 900 },
    async run(page, ctx) {
      await ctx.overridePermissions(ORIGIN, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
      await open(page, { hash: "#example=pagination" });
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      await page.click('[data-pg-output] button[aria-label="Copy rows as CSV"]');
      await sleep(300);
      const csv = await page.evaluate(() => navigator.clipboard.readText());
      assert(csv.startsWith("id,title,created_at\r\n18,"), `clipboard starts "${csv.slice(0, 40)}"`);
    },
  },
  {
    name: "re-running resets the selection to the first result",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=pagination" });
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      await page.click("::-p-xpath(//*[@data-pg-output]//*[@role='tab'][starts-with(normalize-space(), 'Result 2')])");
      await page.click(RUN);
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      const sel = await page.evaluate(() => document.querySelector('[data-pg-output] [role="tab"][aria-selected="true"]')?.textContent.trim());
      assert(sel?.startsWith("Result 1"), `selected is "${sel}"`);
    },
  },
  {
    name: "arrow keys move between result tabs",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=pagination" });
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      await page.focus('[data-pg-output] [role="tab"][aria-selected="true"]');
      await page.keyboard.press("ArrowRight");
      const focused = await page.evaluate(() => document.activeElement?.textContent.trim());
      assert(focused?.startsWith("Result 2"), `focused "${focused}"`);
    },
  },
  {
    name: "Reset database while Result 2 is selected leaves a tab and its panel showing",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page, { hash: "#example=pagination" });
      await page.waitForSelector("[data-pg-output] table", { visible: true, timeout: 10_000 });
      await page.click("::-p-xpath(//*[@data-pg-output]//*[@role='tab'][starts-with(normalize-space(), 'Result 2')])");
      await page.click("::-p-xpath(//main//button[normalize-space()='Reset database'])");
      await sleep(300);
      const r = await page.evaluate(() => ({
        selected: document.querySelector('[data-pg-output] [role="tab"][aria-selected="true"]')?.textContent.trim(),
        panel: [...document.querySelectorAll('[data-pg-output] [role="tabpanel"]')].some((p) => p.checkVisibility()),
      }));
      assert(r.selected && r.panel, `selected tab "${r.selected}", a panel visible: ${r.panel}`);
    },
  },
  {
    name: "small screens: the Results tab counts what the pill counts",
    viewport: { width: 375, height: 812 },
    async run(page) {
      await open(page, { hash: "#example=pagination" });
      await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent.includes("results"), { timeout: 10_000 });
      const label = await page.evaluate(
        () => document.querySelector('main [role="tablist"][aria-label="Query Playground"] [aria-controls="pg-output"]')?.textContent ?? "",
      );
      assert(label.includes("· 2") && label.includes("2 results"), `Results tab reads "${label}"`);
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
let passed = 0;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  await waitForServer();
  for (const check of CHECKS) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport(check.viewport);
    try {
      const note = await check.run(page, ctx);
      if (!check.info) passed++;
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
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
