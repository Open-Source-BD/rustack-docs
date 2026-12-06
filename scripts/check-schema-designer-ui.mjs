#!/usr/bin/env node
// Usage: npm run build && node scripts/check-schema-designer-ui.mjs
// Serves out/ on :4000 and runs layout/behaviour checks of /en/schema-designer/ in headless Chrome.
// Prints PASS <name> / FAIL <name>: reason; exits 1 on any FAIL.
// Chrome: CHROME_PATH, else the default macOS or Linux location.
// SD_UI_SCREENSHOTS=<dir> also saves screenshots (sd-1440x900.png, sd-1280x720.png, sd-375x812-*.png, ...).
// Add a check by appending { name, viewport, run(page, ctx) } to CHECKS; throw to fail.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4000;
const ORIGIN = `http://localhost:${PORT}`;
const URL_ = `${ORIGIN}/en/schema-designer/`;
const PANELS_KEY = "rustack.schemaDesigner.panels";
const SCHEMA_KEY = "rustack-schema-designer:v1";
const SHOTS = process.env.SD_UI_SCREENSHOTS;

const CHROME =
  process.env.CHROME_PATH ??
  ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((p) => existsSync(p));

/* ---------------------------------------------------------------- helpers */

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Opens the designer (English unless `lang` is given) and waits until React Flow has measured its table cards. */
async function open(page, lang = "en") {
  await page.goto(`${ORIGIN}/${lang}/schema-designer/`, { waitUntil: "load" });
  await page.waitForSelector("#sd-canvas .react-flow__node-table", { visible: true, timeout: 30_000 });
}

async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await sleep(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** Stores panel prefs before any page script runs. */
const storePanels = (page, prefs) => page.evaluateOnNewDocument((key, value) => localStorage.setItem(key, value), PANELS_KEY, JSON.stringify(prefs));

const TABLES_RAIL = 'nav[aria-labelledby="sd-tables-title"]';
const INSPECTOR_RAIL = 'aside[aria-labelledby="sd-inspector"]';
const TOGGLE = { [TABLES_RAIL]: 'button[aria-controls="sd-tables-list"]', [INSPECTOR_RAIL]: 'button[aria-controls="sd-inspector-body"]' };
const HANDLE = '[role="separator"][aria-orientation="horizontal"]';
const DRAWER = "section[data-sd-drawer]";
/** The collapsed drawer: 1px border + the 48px header row + 8px below it. */
const COLLAPSED = 57;
const CHEVRON = `${DRAWER} button[aria-controls="sd-output-body"]`;

/**
 * Nothing on the page has been scrolled that should not be: the window, the document, #main, the workbench grid,
 * the canvas column and the canvas/drawer box. Returns a list of problems.
 */
const scrollProblems = (page) =>
  page.evaluate(() => {
    const out = [];
    if (scrollY !== 0) out.push(`scrollY ${scrollY}`);
    if (document.documentElement.scrollHeight > innerHeight) out.push(`document scrollHeight ${document.documentElement.scrollHeight} > ${innerHeight}`);
    const canvas = document.getElementById("sd-canvas");
    const named = {
      main: document.getElementById("main"),
      grid: canvas?.closest(".max-w-\\[120rem\\]"),
      "canvas column": canvas?.parentElement?.parentElement,
      "canvas+drawer box": canvas?.parentElement,
    };
    for (const [name, el] of Object.entries(named)) {
      if (!el) out.push(`${name} not found`);
      else if (el.scrollTop !== 0 || el.scrollLeft !== 0) out.push(`${name} scrollTop ${el.scrollTop} scrollLeft ${el.scrollLeft}`);
    }
    return out;
  });
const assertNoScroll = async (page, step) => {
  const bad = await scrollProblems(page);
  assert(!bad.length, `after ${step}: ${bad.join("; ")}`);
};

const width = (page, sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().width, sel);
const height = (page, sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().height, sel);
const toggle = (page, rail) => page.click(`${rail} ${TOGGLE[rail]}`);
const nodeCount = (page) => page.evaluate(() => document.querySelectorAll("#sd-canvas .react-flow__node-table").length);
/** Height of the box holding the canvas and the drawer (what the drawer's limits are a share of). */
const workbench = (page) => page.evaluate((s) => document.querySelector(s).parentElement.getBoundingClientRect().height, DRAWER);

const noPageScroll = async (page) => {
  const r = await page.evaluate(() => ({
    sh: document.scrollingElement.scrollHeight,
    ih: innerHeight,
    sw: document.documentElement.scrollWidth,
    iw: innerWidth,
  }));
  assert(r.sh <= r.ih, `scrollHeight ${r.sh} > innerHeight ${r.ih}`);
  assert(r.sw <= r.iw, `scrollWidth ${r.sw} > innerWidth ${r.iw}`);
};

/** A tab of the small-screen Diagram | Tables | Code control. */
const mobileTab = (label) => `::-p-xpath(//*[@role='tablist'][@aria-label='Schema Designer']/*[@role='tab'][normalize-space()='${label}'])`;
const visible = (page, sel) => page.evaluate((s) => !!document.querySelector(s)?.checkVisibility(), sel);

/** Table cards not inside the canvas with at least `margin` px to spare (the fit padding), as "name: rect" strings. */
const cardsOutsideCanvas = (page, margin = 8) =>
  page.evaluate((m) => {
    const c = document.getElementById("sd-canvas").getBoundingClientRect();
    return [...document.querySelectorAll("#sd-canvas .react-flow__node")]
      .map((n) => ({ name: n.querySelector("[data-sd-table-name]")?.textContent ?? n.dataset.id, r: n.getBoundingClientRect() }))
      .filter(({ r }) => r.left < c.left + m || r.top < c.top + m || r.right > c.right - m || r.bottom > c.bottom - m)
      .map(({ name, r }) => `${name}: ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)} (canvas ${Math.round(c.left)},${Math.round(c.top)}-${Math.round(c.right)},${Math.round(c.bottom)})`);
  }, margin);

/**
 * In the page: resolves CSS colours to sRGB through a 1px canvas, and gives WCAG relative luminance and contrast.
 * Installed as window.__sdColor.
 */
const installColorHelpers = (page) =>
  page.evaluate(() => {
    const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    const rgb = (css) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const lum = (css) => {
      const [r, g, b] = rgb(css).map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    window.__sdColor = { rgb, lum, contrast };
  });

const INSPECTOR_BODY = "#sd-inspector-body";
const COLUMN_ROWS = `${INSPECTOR_BODY} li[data-sd-column]`;

/** Selects a table by clicking its row in the Tables rail. */
const selectInRail = async (page, name) => {
  await page.click(`::-p-xpath(//*[@id='sd-tables-list']//li/button[starts-with(normalize-space(), '${name}')])`);
  await page.waitForFunction((n) => document.querySelector("#sd-inspector-body input")?.value === n, { timeout: 5_000 }, name);
};

/** Heights of the Inspector's column rows and which are expanded. */
const columnRows = (page) =>
  page.$$eval(COLUMN_ROWS, (rows) => rows.map((li) => ({ h: li.getBoundingClientRect().height, expanded: li.hasAttribute("data-expanded") })));

/** A schema with a table that has no primary key (an error) and a camelCase name (a warning). */
const SCHEMA_WITH_ISSUES = {
  version: 1,
  tables: [
    { id: "t_a", name: "authors", x: 0, y: 0, columns: [{ id: "c_a_id", name: "id", type: "integer", pk: true, identity: true, nullable: false, unique: false, default: "" }] },
    { id: "t_b", name: "BookList", x: 400, y: 0, columns: [{ id: "c_b_title", name: "title", type: "text", pk: false, identity: false, nullable: false, unique: false, default: "" }] },
  ],
  relations: [],
};

const autoLayout = (page) => page.click('[role="toolbar"] button[aria-label="Auto layout"]');

/* ----------------------------------------------------------------- checks */

function railChecks(rail, name, open_) {
  return [
    {
      name: `1440x900: the ${name} rail slides (width between 56 and ${open_} mid-way), then settles; and back`,
      viewport: { width: 1440, height: 900 },
      async run(page) {
        await open(page);
        assert(Math.round(await width(page, rail)) === open_, `open width ${await width(page, rail)}`);
        await toggle(page, rail);
        await sleep(100);
        const mid = await width(page, rail);
        assert(mid > 56 && mid < open_, `width 100ms after closing is ${mid}`);
        await sleep(400);
        assert(Math.round(await width(page, rail)) === 56, `closed width ${await width(page, rail)}`);
        await toggle(page, rail);
        await sleep(100);
        const back = await width(page, rail);
        assert(back > 56 && back < open_, `width 100ms after opening is ${back}`);
        await sleep(400);
        assert(Math.round(await width(page, rail)) === open_, `reopened width ${await width(page, rail)}`);
      },
    },
    {
      name: `1440x900: with reduced motion the ${name} rail width is final at once`,
      viewport: { width: 1440, height: 900 },
      async run(page) {
        await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        await open(page);
        await toggle(page, rail);
        const w = await page.evaluate((s) => new Promise((r) => requestAnimationFrame(() => r(document.querySelector(s).getBoundingClientRect().width))), rail);
        assert(Math.round(w) === 56, `width right after closing is ${w}`);
      },
    },
  ];
}

const CHECKS = [
  ...[
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ].map((viewport) => ({
    name: `${viewport.width}x${viewport.height}: no page scroll (either way), header bar on one row`,
    viewport,
    async run(page) {
      await open(page);
      await shot(page, `sd-${viewport.width}x${viewport.height}`);
      await noPageScroll(page);
      const bar = await page.evaluate(() => document.querySelector("h1").closest("div.border-b").getBoundingClientRect().height);
      assert(bar <= 60, `header bar is ${bar}px tall (wrapped?)`);
    },
  })),
  {
    name: "1440x900: canvas is at least half the viewport tall with the default drawer",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const h = await height(page, "#sd-canvas");
      assert(h >= 450, `canvas is ${h}px tall`);
    },
  },
  ...railChecks(TABLES_RAIL, "Tables", 264),
  ...railChecks(INSPECTOR_RAIL, "Inspector", 320),
  {
    name: "both rails closed: nothing inside them but their toggles is tabbable",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await storePanels(page, { tables: "closed", inspector: "closed" });
      await open(page);
      await page.waitForSelector("#sd-tables-list[inert]");
      await page.waitForSelector("#sd-inspector-body[inert]");
      await page.evaluate(() => document.activeElement?.blur());
      const seen = new Set();
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press("Tab");
        const where = await page.evaluate((rails) => {
          const a = document.activeElement;
          for (const [sel, toggleSel] of rails) {
            const rail = a?.closest(sel);
            if (rail) return a.matches(toggleSel) ? `toggle ${sel}` : `inside ${sel}: ${a.outerHTML.slice(0, 80)}`;
          }
          return "outside";
        }, Object.entries(TOGGLE));
        assert(!where.startsWith("inside"), `Tab ${i + 1} focused ${where}`);
        seen.add(where);
      }
      assert(seen.has(`toggle ${TABLES_RAIL}`) && seen.has(`toggle ${INSPECTOR_RAIL}`), `toggles focused: ${[...seen].join(", ")}`);
    },
  },
  {
    name: "both rails closed: 56px with their toggles inside and centred",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await storePanels(page, { tables: "closed", inspector: "closed" });
      await open(page);
      for (const rail of [TABLES_RAIL, INSPECTOR_RAIL]) {
        const c = await page.evaluate(
          (s, t) => {
            const r = document.querySelector(s).getBoundingClientRect();
            const b = document.querySelector(`${s} ${t}`).getBoundingClientRect();
            return { w: r.width, inside: b.left >= r.left && b.right <= r.right, offset: b.left + b.width / 2 - (r.left + r.width / 2) };
          },
          rail,
          TOGGLE[rail],
        );
        assert(Math.round(c.w) === 56 && c.inside && Math.abs(c.offset) <= 2, `${rail}: ${JSON.stringify(c)}`);
      }
      await shot(page, "sd-1440x900-rails-closed");
    },
  },
  {
    name: "stored rails closed: 56px at DOMContentLoaded, no width transition on load",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await storePanels(page, { tables: "closed", inspector: "closed" });
      await page.evaluateOnNewDocument((sel) => {
        // The designer renders on the client, so watch for the rail, then sample it at once and 50ms later.
        new MutationObserver((_, obs) => {
          const rail = document.querySelector(sel);
          if (!rail) return;
          obs.disconnect();
          window.__first = rail.getBoundingClientRect().width;
          window.__transitions = document.getAnimations().filter((a) => a.transitionProperty === "grid-template-columns").length;
          setTimeout(() => (window.__at50 = rail.getBoundingClientRect().width), 50);
        }).observe(document, { childList: true, subtree: true });
      }, TABLES_RAIL);
      await page.goto(URL_, { waitUntil: "load" });
      await page.waitForFunction(() => typeof window.__at50 === "number", { timeout: 30_000 });
      const r = await page.evaluate(() => ({
        first: window.__first,
        at50: window.__at50,
        transitions: window.__transitions + document.getAnimations().filter((a) => a.transitionProperty === "grid-template-columns").length,
      }));
      assert(Math.round(r.first) === 56 && Math.round(r.at50) === 56, `widths ${r.first}, ${r.at50}`);
      assert(r.transitions === 0, `${r.transitions} grid transitions ran on load`);
    },
  },
  {
    name: "drawer handle: ArrowUp grows by 24, Home/End clamp to 160 / 60%, height persists across reload",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      const wb = await workbench(page);
      const start = await height(page, DRAWER);
      assert(Math.abs(start - wb * 0.4) <= 1, `default drawer ${start}, 40% of ${wb} is ${wb * 0.4}`);
      await page.focus(HANDLE);
      await page.keyboard.press("ArrowUp");
      const up = await height(page, DRAWER);
      assert(Math.abs(up - (Math.round(start) + 24)) <= 1, `after ArrowUp ${up}, expected ${Math.round(start) + 24}`);
      const now = await page.$eval(HANDLE, (h) => Number(h.getAttribute("aria-valuenow")));
      assert(Math.abs(now - up) <= 1, `aria-valuenow ${now} vs height ${up}`);
      await page.keyboard.press("Home");
      assert(Math.round(await height(page, DRAWER)) === 160, `after Home ${await height(page, DRAWER)}`);
      await page.keyboard.press("End");
      const max = Math.round(wb * 0.6);
      assert(Math.abs((await height(page, DRAWER)) - max) <= 1, `after End ${await height(page, DRAWER)}, expected ${max}`);
      await page.keyboard.press("ArrowDown");
      const chosen = await height(page, DRAWER);
      await open(page);
      const after = await height(page, DRAWER);
      assert(Math.abs(after - chosen) <= 1, `after reload ${after}, before ${chosen}`);
    },
  },
  {
    name: "drawer: dragging the handle resizes it",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const before = await height(page, DRAWER);
      const box = await (await page.$(HANDLE)).boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y - 60, { steps: 6 });
      await page.mouse.up();
      const after = await height(page, DRAWER);
      assert(Math.abs(after - (before + 60)) <= 3, `before ${before}, after ${after}`);
    },
  },
  {
    name: "drawer: collapse to its header row (57px: border, 48px row, 8px below; body not tabbable), state persists, expand again",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.click(`${DRAWER} button[aria-controls="sd-output-body"]`);
      await sleep(350);
      assert(Math.round(await height(page, DRAWER)) === COLLAPSED, `collapsed height ${await height(page, DRAWER)}`);
      assert(await page.$eval("#sd-output-body", (b) => b.inert), "collapsed body is not inert");
      await open(page);
      assert(Math.round(await height(page, DRAWER)) === COLLAPSED, `collapsed after reload ${await height(page, DRAWER)}`);
      await page.click(`${DRAWER} button[aria-controls="sd-output-body"]`);
      await sleep(350);
      assert((await height(page, DRAWER)) > 160, `expanded height ${await height(page, DRAWER)}`);
    },
  },
  {
    name: "a schema saved under the existing key before load still renders its tables",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      const schema = {
        version: 1,
        tables: [
          { id: "t_a", name: "authors", x: 0, y: 0, columns: [{ id: "c_a_id", name: "id", type: "integer", pk: true, identity: true, nullable: false, unique: false, default: "" }] },
          { id: "t_b", name: "books", x: 400, y: 0, columns: [{ id: "c_b_id", name: "id", type: "integer", pk: true, identity: true, nullable: false, unique: false, default: "" }] },
        ],
        relations: [],
      };
      await page.evaluateOnNewDocument((key, value) => localStorage.setItem(key, value), SCHEMA_KEY, JSON.stringify(schema));
      await open(page);
      const names = await page.evaluate(() => [...document.querySelectorAll('#sd-tables-list button[aria-current], #sd-tables-list li button')].map((b) => b.textContent));
      assert((await nodeCount(page)) === 2, `${await nodeCount(page)} table cards`);
      assert(names.some((n) => n.startsWith("authors")) && names.some((n) => n.startsWith("books")), `rail lists ${names.join(", ")}`);
    },
  },
  {
    name: "clicking a table in the rail selects it and centres it on the canvas",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      const button = await page.$("::-p-xpath(//*[@id='sd-tables-list']//li/button[starts-with(normalize-space(), 'tags')])");
      await button.click();
      await sleep(200);
      const r = await page.evaluate(() => {
        const node = document.querySelector('#sd-canvas .react-flow__node-table.selected');
        const c = document.getElementById("sd-canvas").getBoundingClientRect();
        const n = node?.getBoundingClientRect();
        return {
          name: node?.textContent,
          current: document.querySelector("#sd-tables-list button[aria-current=true]")?.textContent,
          dx: n ? n.left + n.width / 2 - (c.left + c.width / 2) : NaN,
          dy: n ? n.top + n.height / 2 - (c.top + c.height / 2) : NaN,
        };
      });
      assert(r.name?.includes("tags") && r.current?.startsWith("tags"), `selected ${r.name}, current ${r.current}`);
      assert(Math.abs(r.dx) < 8 && Math.abs(r.dy) < 8, `node centre is off by ${r.dx}, ${r.dy}`);
    },
  },
  {
    name: "Templates menu loads a template (table count changes)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const before = await nodeCount(page);
      page.on("dialog", (d) => void d.accept());
      await page.click("::-p-xpath(//*[@role='toolbar']//button[normalize-space()='Templates'])");
      const item = await page.waitForSelector("::-p-xpath(//*[@role='menuitem'][contains(., 'E-commerce')])", { visible: true });
      await shot(page, "sd-1440x900-templates-menu");
      await item.click();
      await page.waitForFunction((n) => document.querySelectorAll("#sd-canvas .react-flow__node-table").length !== n, { timeout: 5_000 }, before);
    },
  },
  {
    name: "More menu holds Import JSON (opens a file picker) and Export JSON",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await page.click('[role="toolbar"] button[aria-label="More actions"]');
      await page.waitForSelector("::-p-xpath(//*[@role='menuitem'][normalize-space()='Export JSON'])", { visible: true });
      const importItem = await page.waitForSelector("::-p-xpath(//*[@role='menuitem'][normalize-space()='Import JSON'])", { visible: true });
      const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 5_000 }), importItem.click()]);
      assert(chooser, "no file chooser");
      await chooser.cancel();
    },
  },
  {
    name: "1440x900 light mode: light canvas, cards stand off it (luminance >= 0.04), header text contrast >= 4.5",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
      await open(page);
      await installColorHelpers(page);
      const r = await page.evaluate(() => {
        const { lum, contrast } = window.__sdColor;
        const bg = (el) => getComputedStyle(el).backgroundColor;
        const card = document.querySelector("#sd-canvas .react-flow__node-table > div");
        const header = card.firstElementChild;
        const name = header.querySelector("[data-sd-table-name]");
        const canvas = bg(document.querySelector("#sd-canvas .react-flow__background"));
        return {
          page: lum(bg(document.body)),
          canvas: lum(canvas),
          card: lum(bg(card)),
          header: contrast(getComputedStyle(name).color, bg(header)),
          row: contrast(getComputedStyle(card.querySelector("li")).color, bg(card)),
        };
      });
      assert(r.page > 0.8 && r.canvas > 0.8, `not light: page luminance ${r.page.toFixed(3)}, canvas ${r.canvas.toFixed(3)}`);
      assert(Math.abs(r.canvas - r.card) >= 0.04, `card ${r.card.toFixed(3)} vs canvas ${r.canvas.toFixed(3)} luminance`);
      assert(r.header >= 4.5, `header text contrast ${r.header.toFixed(2)}`);
      assert(r.row >= 4.5, `row text contrast ${r.row.toFixed(2)}`);
      await shot(page, "sd2-1440x900-light");
    },
  },
  ...[
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ].map((viewport) => ({
    name: `${viewport.width}x${viewport.height}: every table card is inside the canvas after load, Auto layout and closing both rails`,
    viewport,
    async run(page) {
      await open(page);
      await sleep(300);
      let out = await cardsOutsideCanvas(page);
      assert(!out.length, `after load: ${out.join("; ")}`);
      await shot(page, `sd2-${viewport.width}x${viewport.height}`);
      await autoLayout(page);
      await sleep(700);
      out = await cardsOutsideCanvas(page);
      assert(!out.length, `after Auto layout: ${out.join("; ")}`);
      // Both rails at once: the canvas widens; the diagram re-fits after the slide (the viewport transform moves).
      const viewportTransform = () => page.$eval("#sd-canvas .react-flow__viewport", (v) => v.style.transform);
      const fitted = await viewportTransform();
      await toggle(page, TABLES_RAIL);
      await toggle(page, INSPECTOR_RAIL);
      await sleep(1000);
      out = await cardsOutsideCanvas(page);
      assert(!out.length, `after closing both rails: ${out.join("; ")}`);
      assert((await viewportTransform()) !== fitted, `no re-fit after the rails closed (transform still ${fitted})`);
      // The re-fit used the extra room: the cards span most of the canvas width or height.
      const fill = await page.evaluate(() => {
        const c = document.getElementById("sd-canvas").getBoundingClientRect();
        const rs = [...document.querySelectorAll("#sd-canvas .react-flow__node")].map((n) => n.getBoundingClientRect());
        const w = Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left));
        const h = Math.max(...rs.map((r) => r.bottom)) - Math.min(...rs.map((r) => r.top));
        return Math.max(w / c.width, h / c.height);
      });
      assert(fill > 0.5, `after closing both rails the diagram fills only ${Math.round(fill * 100)}% of the canvas (no re-fit?)`);
      await shot(page, `sd2-${viewport.width}x${viewport.height}-rails-closed`);
    },
  })),
  {
    name: "table cards: rows 32px with 13px text; handles hidden until hover",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const rows = await page.evaluate(() =>
        [...document.querySelectorAll("#sd-canvas .react-flow__node-table li")].map((li) => ({ h: li.offsetHeight, f: getComputedStyle(li).fontSize })),
      );
      assert(rows.length > 0, "no rows");
      const bad = rows.filter((r) => Math.abs(r.h - 32) > 1 || r.f !== "13px");
      assert(!bad.length, `rows off spec: ${JSON.stringify(bad.slice(0, 3))}`);
      const opacity = () => page.evaluate(() => getComputedStyle(document.querySelector("#sd-canvas .react-flow__node-table .sd-handle")).opacity);
      assert((await opacity()) === "0", `handle opacity before hover ${await opacity()}`);
      await page.hover("#sd-canvas .react-flow__node-table");
      await sleep(250);
      assert((await opacity()) === "1", `handle opacity on hover ${await opacity()}`);
    },
  },
  {
    name: "a selected table card has a 2px primary ring (and its handles show)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const before = await page.$eval("#sd-canvas .react-flow__node-table > div", (c) => getComputedStyle(c).boxShadow);
      await page.click("::-p-xpath(//*[@id='sd-tables-list']//li/button[starts-with(normalize-space(), 'posts')])");
      await sleep(400);
      await page.mouse.move(5, 5);
      const r = await page.evaluate(() => {
        const card = document.querySelector("#sd-canvas .react-flow__node-table.selected > div");
        if (!card) return null;
        const s = getComputedStyle(card);
        const probe = document.createElement("span");
        probe.style.color = "var(--ex-color-primary)";
        card.append(probe);
        const primary = getComputedStyle(probe).color;
        probe.remove();
        return { shadow: s.boxShadow, primary, handle: getComputedStyle(card.querySelector(".sd-handle")).opacity };
      });
      assert(r, "no selected card");
      const ring = r.shadow !== "none" && r.shadow.includes("0px 0px 0px 2px") && r.shadow.includes(r.primary);
      assert(ring, `selected box-shadow ${r.shadow} (primary ${r.primary}), before ${before}`);
      assert(r.handle === "1", `selected card handle opacity ${r.handle}`);
      await shot(page, "sd2-1440x900-selected");
    },
  },
  ...["en", "bn"].map((lang) => ({
    name: `1280x720 (${lang}): with both rails open the drawer's last tab is fully visible`,
    viewport: { width: 1280, height: 720 },
    async run(page) {
      await open(page, lang);
      const r = await page.evaluate((drawer) => {
        const section = document.querySelector(drawer);
        const list = section.querySelector('[role="tablist"]');
        const tabs = list.querySelectorAll('[role="tab"]');
        const last = tabs[tabs.length - 1].getBoundingClientRect();
        // The visible box is the tab list's scroll area clipped by the drawer.
        const clip = list.getBoundingClientRect();
        const box = section.getBoundingClientRect();
        return {
          label: tabs[tabs.length - 1].textContent,
          inside: last.left >= Math.max(clip.left, box.left) - 0.5 && last.right <= Math.min(clip.right, box.right) + 0.5,
          scrolled: list.scrollLeft,
          last: [Math.round(last.left), Math.round(last.right)],
          clip: [Math.round(clip.left), Math.round(clip.right)],
          overflow: list.scrollWidth - list.clientWidth,
        };
      }, DRAWER);
      assert(r.inside && r.overflow <= 0, `last tab "${r.label}" at ${r.last} in ${r.clip} (overflow ${r.overflow}px, scrollLeft ${r.scrolled})`);
    },
  })),
  {
    name: "an import error shows as a status chip and clears on the next schema change",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      const file = join(mkdtempSync(join(tmpdir(), "sd-ui-")), "not-a-schema.json");
      writeFileSync(file, JSON.stringify({ hello: "world" }));
      await open(page);
      await page.click('[role="toolbar"] button[aria-label="More actions"]');
      const importItem = await page.waitForSelector("::-p-xpath(//*[@role='menuitem'][normalize-space()='Import JSON'])", { visible: true });
      const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 5_000 }), importItem.click()]);
      await chooser.accept([file]);
      const chip = '[role="status"][aria-live="polite"]';
      await page.waitForFunction((s) => document.querySelector(s)?.textContent.trim().length > 0, { timeout: 5_000 }, chip);
      const shown = await page.$eval(chip, (el) => ({ text: el.textContent, srOnly: el.classList.contains("sr-only") }));
      assert(!shown.srOnly && shown.text.includes("isn't a schema"), `chip ${JSON.stringify(shown)}`);
      await page.click('[role="toolbar"] button[aria-label="Add table"]');
      await page.waitForFunction((s) => document.querySelector(s)?.textContent.trim() === "", { timeout: 2_000 }, chip);
      assert(await page.$(chip), "the status region was removed (it must stay to announce the next error)");
    },
  },
  {
    name: "375x812: Diagram / Tables / Code tabs switch panels, no sideways scroll",
    viewport: { width: 375, height: 812, isMobile: true, hasTouch: true },
    async run(page) {
      await open(page);
      await noPageScroll(page);
      const bar = await height(page, '[role="toolbar"]');
      assert(bar <= 44, `toolbar is ${bar}px tall (wrapped?)`);
      assert(await visible(page, "#sd-canvas"), "canvas hidden on Diagram");
      assert(!(await visible(page, "#sd-code")), "code shown on Diagram");
      const canvas = await height(page, "#sd-canvas");
      assert(canvas >= 812 * 0.5, `canvas is only ${canvas}px tall`);
      await shot(page, "sd-375x812-diagram");
      await shot(page, "sd2-375x812-diagram");
      await page.click(mobileTab("Tables"));
      await page.waitForSelector("#sd-tables-panel", { visible: true });
      assert(!(await visible(page, "#sd-canvas")), "canvas shown on Tables");
      await noPageScroll(page);
      await shot(page, "sd-375x812-tables");
      await page.click(mobileTab("Code"));
      await page.waitForSelector("#sd-code .cm-content", { visible: true });
      assert(!(await visible(page, "#sd-tables-panel")), "tables shown on Code");
      await noPageScroll(page);
      await shot(page, "sd-375x812-code");
      await page.click(mobileTab("Diagram"));
      await page.waitForSelector("#sd-canvas .react-flow__node-table", { visible: true });
      await noPageScroll(page);
    },
  },
  /* ----------------------------------------------------------- inspector */
  {
    name: "Inspector, nothing selected: a short empty state with the hint and the Checks, no second tables list",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const r = await page.evaluate((body) => {
        const el = document.querySelector(body);
        const tableNames = [...document.querySelectorAll("#sd-canvas [data-sd-table-name]")].map((n) => n.textContent);
        return {
          text: el.textContent,
          tableButtons: [...el.querySelectorAll("button")].filter((b) => tableNames.some((n) => b.textContent.trim().startsWith(n))).length,
          checks: !!el.querySelector("#sd-issues"),
        };
      }, INSPECTOR_BODY);
      assert(r.text.includes("Nothing selected") && r.text.includes("Tables list"), `empty state text: ${r.text.slice(0, 120)}`);
      assert(r.text.includes("Drag from the dot"), "no connect hint");
      assert(r.checks, "no Checks section");
      assert(r.tableButtons === 0, `${r.tableButtons} table buttons repeat the Tables rail`);
      await shot(page, "sd3-1440x900-empty");
    },
  },
  {
    name: "Inspector: selecting a table shows compact column rows (<= 44px), none expanded; content cross-fades in",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await selectInRail(page, "posts");
      const rows = await columnRows(page);
      assert(rows.length >= 3, `${rows.length} column rows`);
      const tall = rows.filter((r) => r.h > 44);
      assert(!tall.length, `rows taller than 44px: ${JSON.stringify(tall)}`);
      assert(!rows.some((r) => r.expanded), "a row is expanded on selection");
      const anim = await page.$eval(`${INSPECTOR_BODY} [data-sd-inspector-content]`, (el) => getComputedStyle(el).animationName);
      assert(anim === "sd-fade-in", `inspector content animation ${anim}`);
      // Collapsed editors are out of the focus order.
      const inert = await page.$$eval(COLUMN_ROWS, (rows) => rows.every((li) => li.querySelector("[id^='sd-col-']:not([id^='sd-col-name'])").inert));
      assert(inert, "a collapsed column editor is not inert");
    },
  },
  {
    name: "Inspector: clicking a column row expands it (animated; inputs focusable) and collapses the previous one",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      await selectInRail(page, "posts");
      const rows = await page.$$(`${COLUMN_ROWS} > button`);
      const before = (await columnRows(page))[1].h;
      await rows[1].click();
      await sleep(70);
      const mid = (await columnRows(page))[1].h;
      await sleep(350);
      let now = await columnRows(page);
      assert(now[1].expanded && now[1].h > before + 100, `row 2 after click: ${JSON.stringify(now[1])}, before ${before}`);
      assert(mid > before && mid < now[1].h, `no height animation: ${before} -> ${mid} (70ms) -> ${now[1].h}`);
      const focused = await page.evaluate((sel) => {
        const input = document.querySelectorAll(sel)[1].querySelector("input");
        input.focus();
        return document.activeElement === input && !input.closest("[inert]");
      }, COLUMN_ROWS);
      assert(focused, "the expanded row's name input can't take focus");
      await rows[2].click();
      await sleep(350);
      now = await columnRows(page);
      assert(now[2].expanded && !now[1].expanded, `after clicking row 3: ${JSON.stringify(now.slice(0, 4))}`);
      assert(now[1].h <= 44, `row 2 did not collapse (${now[1].h}px)`);
      await shot(page, "sd3-1440x900-column-expanded");
    },
  },
  {
    name: "Inspector with reduced motion: a column row is expanded on the next frame",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await selectInRail(page, "posts");
      const h = await page.evaluate(
        (sel) =>
          new Promise((resolve) => {
            const li = document.querySelectorAll(sel)[1];
            li.querySelector("button").click();
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(li.getBoundingClientRect().height)));
          }),
        COLUMN_ROWS,
      );
      assert(h > 150, `row height right after expanding ${h}`);
    },
  },
  {
    name: "Inspector: Add column opens the new column and focuses its name",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await selectInRail(page, "tags");
      const count = (await columnRows(page)).length;
      await page.click(`::-p-xpath(//*[@id='sd-inspector-body']//button[normalize-space()='Add column'])`);
      await sleep(150);
      const rows = await columnRows(page);
      const active = await page.evaluate(() => ({ id: document.activeElement?.id, value: document.activeElement?.value }));
      assert(rows.length === count + 1 && rows.at(-1).expanded, `rows ${JSON.stringify(rows)}`);
      assert(active.id?.startsWith("sd-col-name-") && active.value === `column_${count + 1}`, `focus on ${JSON.stringify(active)}`);
    },
  },
  {
    name: "Inspector: Backspace / Delete in a column field or on a row never delete the selected table",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      const before = await nodeCount(page);
      await selectInRail(page, "posts");
      const row = (await page.$$(`${COLUMN_ROWS} > button`))[1];
      await row.click();
      const input = await page.$(`${COLUMN_ROWS}[data-expanded] input`);
      const original = await input.evaluate((i) => i.value);
      await input.click();
      await page.keyboard.press("End");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Delete");
      await sleep(150);
      const typed = await input.evaluate((i) => i.value);
      assert(typed === original.slice(0, -2), `input value ${typed} (was ${original})`);
      // Focus on the row button itself (not a text field), then the delete keys again.
      await row.focus();
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Delete");
      await sleep(150);
      assert((await nodeCount(page)) === before, `${await nodeCount(page)} table cards, was ${before}`);
      const selected = await page.$eval("#sd-canvas .react-flow__node-table.selected [data-sd-table-name]", (n) => n.textContent).catch(() => null);
      assert(selected === "posts", `selected card ${selected}`);
    },
  },
  {
    name: "dark mode: Inspector fields are not black; the canvas is not black and cards stand off it",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
      await open(page);
      await selectInRail(page, "posts");
      await (await page.$$(`${COLUMN_ROWS} > button`))[0].click();
      await sleep(350);
      await installColorHelpers(page);
      const r = await page.evaluate((body) => {
        const { lum, rgb } = window.__sdColor;
        const bg = (el) => getComputedStyle(el).backgroundColor;
        const canvas = bg(document.querySelector("#sd-canvas .react-flow__background"));
        return {
          dark: lum(bg(document.body)) < 0.1,
          fields: [...document.querySelectorAll(`${body} input:not([type=checkbox]), ${body} select`)].map((f) => rgb(bg(f)).join(",")),
          canvas: rgb(canvas).join(","),
          canvasLum: lum(canvas),
          cardLum: lum(bg(document.querySelector("#sd-canvas .react-flow__node-table > div"))),
        };
      }, INSPECTOR_BODY);
      assert(r.dark, "the page is not in dark mode");
      assert(r.fields.length > 3 && !r.fields.includes("0,0,0"), `field backgrounds ${[...new Set(r.fields)].join(" | ")}`);
      assert(r.canvas !== "0,0,0", "the canvas is pure black");
      assert(r.cardLum - r.canvasLum >= 0.002, `card luminance ${r.cardLum.toFixed(4)} vs canvas ${r.canvasLum.toFixed(4)}`);
      await shot(page, "sd3-1440x900-dark");
    },
  },
  {
    name: "light mode: a selected table's Inspector with a column open",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
      await open(page);
      await selectInRail(page, "users");
      await (await page.$$(`${COLUMN_ROWS} > button`))[1].click();
      await sleep(350);
      await installColorHelpers(page);
      const r = await page.evaluate((body) => {
        const { lum, contrast } = window.__sdColor;
        const input = document.querySelector(`${body} li[data-expanded] input`);
        const s = getComputedStyle(input);
        return { lum: lum(s.backgroundColor), text: contrast(s.color, s.backgroundColor) };
      }, INSPECTOR_BODY);
      assert(r.lum > 0.7 && r.text >= 4.5, `light field luminance ${r.lum.toFixed(3)}, text contrast ${r.text.toFixed(2)}`);
      await shot(page, "sd3-1440x900-light");
    },
  },
  {
    name: "Checks: an issue chip selects its table",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument((key, value) => localStorage.setItem(key, value), SCHEMA_KEY, JSON.stringify(SCHEMA_WITH_ISSUES));
      await open(page);
      const chips = await page.$$(`${INSPECTOR_BODY} button[data-sd-issue]`);
      assert(chips.length >= 2, `${chips.length} issue chips`);
      const bg = await chips[0].evaluate((c) => getComputedStyle(c).backgroundColor);
      assert(bg !== "rgba(0, 0, 0, 0)", "the chip has no tonal background");
      await chips[0].click();
      await page.waitForFunction(() => document.querySelector("#sd-inspector-body input")?.value === "BookList", { timeout: 3_000 });
      const selected = await page.$eval("#sd-canvas .react-flow__node-table.selected [data-sd-table-name]", (n) => n.textContent).catch(() => null);
      assert(selected === "BookList", `selected card ${selected}`);
    },
  },
  /* ------------------------------------------------------------- toolbar */
  {
    name: "the info button opens the lead on click; Escape closes it and focus returns",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await open(page);
      const info = 'button[aria-label="About the schema designer"]';
      await page.click(info);
      const pop = await page.waitForSelector("[data-sd-about]", { visible: true, timeout: 3_000 });
      const text = await pop.evaluate((p) => p.textContent);
      assert(text.includes("drag a column onto the column it references"), `popover text ${text}`);
      assert((await page.$eval(info, (b) => b.getAttribute("aria-expanded"))) === "true", "trigger not aria-expanded");
      await page.keyboard.press("Escape");
      await page.waitForSelector("[data-sd-about]", { hidden: true, timeout: 3_000 });
      assert(await page.$eval(info, (b) => document.activeElement === b), "focus did not return to the info button");
    },
  },
  {
    name: "375x812: tapping the info button shows the lead",
    viewport: { width: 375, height: 812, isMobile: true, hasTouch: true },
    async run(page) {
      await open(page);
      await page.tap('button[aria-label="About the schema designer"]');
      const pop = await page.waitForSelector("[data-sd-about]", { visible: true, timeout: 3_000 });
      const box = await pop.boundingBox();
      assert(box.x >= 0 && box.x + box.width <= 375, `popover at ${box.x}..${box.x + box.width}`);
    },
  },
  {
    name: "menus by keyboard: Templates opens with Enter, Escape returns focus; a More item runs with Enter",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument(() => {
        window.__downloads = [];
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          if (this.download) return void window.__downloads.push(this.download);
          return click.call(this);
        };
      });
      await open(page);
      const templatesSel = "::-p-xpath(//*[@role='toolbar']//button[normalize-space()='Templates'])";
      await (await page.$(templatesSel)).focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector("[role='menu']", { visible: true, timeout: 3_000 });
      await page.keyboard.press("ArrowDown");
      await sleep(50);
      const inMenu = await page.evaluate(() => !!document.activeElement?.closest("[role='menu']"));
      assert(inMenu, "focus is not in the menu after ArrowDown");
      await page.keyboard.press("Escape");
      await page.waitForSelector("[role='menu']", { hidden: true, timeout: 3_000 });
      const back = await page.evaluate(() => document.activeElement?.textContent?.trim());
      assert(back === "Templates", `focus after Escape is on "${back}"`);

      await page.focus('[role="toolbar"] button[aria-label="More actions"]');
      await page.keyboard.press("Enter");
      await page.waitForSelector("[role='menu']", { visible: true, timeout: 3_000 });
      for (let i = 0; i < 4; i++) {
        const label = await page.evaluate(() => document.activeElement?.textContent?.trim());
        if (label === "Export JSON") break;
        await page.keyboard.press("ArrowDown");
        await sleep(50);
      }
      assert((await page.evaluate(() => document.activeElement?.textContent?.trim())) === "Export JSON", "could not reach Export JSON");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => window.__downloads.length > 0, { timeout: 3_000 });
      const files = await page.evaluate(() => window.__downloads);
      assert(files[0] === "schema.json", `downloaded ${files.join(", ")}`);
    },
  },
  /* -------------------------------------------------------------- canvas */
  {
    name: "1440x900 with reduced motion: closing both rails re-fits; every card is inside the canvas",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await sleep(200);
      await toggle(page, TABLES_RAIL);
      await toggle(page, INSPECTOR_RAIL);
      await sleep(300);
      const out = await cardsOutsideCanvas(page);
      assert(!out.length, `after closing both rails: ${out.join("; ")}`);
      const fill = await page.evaluate(() => {
        const c = document.getElementById("sd-canvas").getBoundingClientRect();
        const rs = [...document.querySelectorAll("#sd-canvas .react-flow__node")].map((n) => n.getBoundingClientRect());
        return (Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left))) / c.width;
      });
      assert(fill > 0.6, `the diagram spans only ${Math.round(fill * 100)}% of the wider canvas (fitted to the old width?)`);
    },
  },
  {
    name: "375x812: the leftmost table card starts inside the canvas (a clamped fit aligns to the left)",
    viewport: { width: 375, height: 812, isMobile: true, hasTouch: true },
    async run(page) {
      await open(page);
      await sleep(400);
      const r = await page.evaluate(() => {
        const c = document.getElementById("sd-canvas").getBoundingClientRect();
        const rs = [...document.querySelectorAll("#sd-canvas .react-flow__node")].map((n) => n.getBoundingClientRect());
        return { canvas: c.left, left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), canvasTop: c.top };
      });
      assert(r.left >= r.canvas + 4, `leftmost card at ${r.left}, canvas starts at ${r.canvas}`);
      assert(r.top >= r.canvasTop, `topmost card at ${r.top}, canvas top ${r.canvasTop}`);
      await shot(page, "sd3-375x812-diagram");
      // Back from another tab the same fit applies.
      await page.click(mobileTab("Code"));
      await page.click(mobileTab("Diagram"));
      await sleep(400);
      const left = await page.evaluate(() => Math.min(...[...document.querySelectorAll("#sd-canvas .react-flow__node")].map((n) => n.getBoundingClientRect().left)));
      assert(left >= r.canvas + 4, `after switching tabs the leftmost card is at ${left}`);
    },
  },
  {
    name: "375x812: tabs control mounted panels (role=tabpanel, aria-labelledby the tab)",
    viewport: { width: 375, height: 812, isMobile: true, hasTouch: true },
    async run(page) {
      await open(page);
      const r = await page.evaluate(() =>
        [...document.querySelectorAll("[role='tablist'][aria-label='Schema Designer'] [role='tab']")].map((tab) => {
          const panel = document.getElementById(tab.getAttribute("aria-controls"));
          return {
            tab: tab.textContent.trim(),
            panel: !!panel,
            role: panel?.getAttribute("role"),
            labelled: panel?.getAttribute("aria-labelledby") === tab.id && !!tab.id,
            shown: !!panel?.checkVisibility(),
            selected: tab.getAttribute("aria-selected") === "true",
          };
        }),
      );
      assert(r.length === 3, `${r.length} tabs`);
      const bad = r.filter((t) => !t.panel || t.role !== "tabpanel" || !t.labelled || t.shown !== t.selected);
      assert(!bad.length, JSON.stringify(bad));
      await page.click(mobileTab("Tables"));
      await page.waitForSelector("#sd-tables-panel", { visible: true });
      await shot(page, "sd3-375x812-tables");
    },
  },

  /* ------------------------------------------------- final review fixes */
  ...[
    { width: 1024, height: 768 },
    { width: 1180, height: 820 },
  ].flatMap((viewport) =>
    ["en", "bn"].map((lang) => ({
      name: `${viewport.width}x${viewport.height} (${lang}) default: Inspector rail 56px, header bar one row, no table clipped, last drawer tab visible, minimap only on a wide canvas`,
      viewport,
      async run(page) {
        await open(page, lang);
        await sleep(500);
        if (viewport.width === 1024) await shot(page, `sdfix-1024x768-${lang}`);
        assert(Math.round(await width(page, INSPECTOR_RAIL)) === 56, `Inspector rail ${await width(page, INSPECTOR_RAIL)}px`);
        assert(await page.$eval(INSPECTOR_BODY, (b) => b.inert), "closed Inspector body is not inert");
        assert((await page.$eval(`${INSPECTOR_RAIL} ${TOGGLE[INSPECTOR_RAIL]}`, (b) => b.getAttribute("aria-expanded"))) === "false", "Inspector toggle not aria-expanded=false");
        const bar = await page.evaluate(() => document.querySelector("h1").closest("div.border-b").getBoundingClientRect().height);
        assert(bar <= 60, `header bar is ${bar}px tall`);
        const out = await cardsOutsideCanvas(page, 0);
        assert(!out.length, `clipped: ${out.join("; ")}`);
        const tabs = await page.evaluate((drawer) => {
          const list = document.querySelector(`${drawer} [role="tablist"]`);
          const all = list.querySelectorAll('[role="tab"]');
          const last = all[all.length - 1].getBoundingClientRect();
          const clip = list.getBoundingClientRect();
          return { overflow: list.scrollWidth - list.clientWidth, inside: last.right <= clip.right + 0.5 && last.left >= clip.left - 0.5 };
        }, DRAWER);
        assert(tabs.overflow <= 0 && tabs.inside, `drawer tabs overflow ${tabs.overflow}px`);
        const mm = await page.evaluate(() => ({
          canvas: document.getElementById("sd-canvas").getBoundingClientRect().width,
          shown: !!document.querySelector("#sd-canvas .react-flow__minimap")?.checkVisibility(),
        }));
        assert(mm.shown === mm.canvas >= 672, `minimap shown=${mm.shown} on a ${mm.canvas}px canvas`);
        // Vertical only: at 1024px the shared site header (outside the designer) is 18px too wide on every page.
        await assertNoScroll(page, "load");
      },
    })),
  ),
  {
    name: "1024x768: both rails open (stored) leave a narrow canvas: no minimap",
    viewport: { width: 1024, height: 768 },
    async run(page) {
      await storePanels(page, { inspector: "open" });
      await open(page);
      assert(Math.round(await width(page, INSPECTOR_RAIL)) === 320, `stored-open Inspector ${await width(page, INSPECTOR_RAIL)}px`);
      assert(!(await visible(page, "#sd-canvas .react-flow__minimap")), "minimap shown on a 440px canvas");
    },
  },
  {
    name: "1024x768: selecting a table (rail or canvas) opens the default-closed Inspector for this visit, not stored",
    viewport: { width: 1024, height: 768 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await page.click(`::-p-xpath(//*[@id='sd-tables-list']//li/button[starts-with(normalize-space(), 'posts')])`);
      await page.waitForFunction(() => document.querySelector("#sd-inspector-body input")?.value === "posts", { timeout: 5_000 });
      await sleep(300);
      assert(Math.round(await width(page, INSPECTOR_RAIL)) === 320, `Inspector ${await width(page, INSPECTOR_RAIL)}px after selecting`);
      assert(!(await page.$eval(INSPECTOR_BODY, (b) => b.inert)), "Inspector body still inert");
      const stored = await page.evaluate((k) => localStorage.getItem(k), PANELS_KEY);
      assert(!stored || !JSON.parse(stored).inspector, `reveal was stored: ${stored}`);
      const out = await cardsOutsideCanvas(page, 0);
      assert(!out.some((o) => o.startsWith("posts:")), `selected table clipped: ${out.join("; ")}`);
      // A reload is roomy again; a canvas click opens it too.
      await open(page);
      assert(Math.round(await width(page, INSPECTOR_RAIL)) === 56, "Inspector open after reload");
      await page.click("::-p-xpath(//*[@id='sd-canvas']//*[@data-sd-table-name][normalize-space()='users'])");
      await sleep(300);
      assert(Math.round(await width(page, INSPECTOR_RAIL)) === 320, `Inspector ${await width(page, INSPECTOR_RAIL)}px after a canvas click`);
      // Closed by the user: stays closed on the next selection.
      await toggle(page, INSPECTOR_RAIL);
      await sleep(300);
      await page.click(`::-p-xpath(//*[@id='sd-tables-list']//li/button[starts-with(normalize-space(), 'posts')])`);
      await sleep(300);
      assert(Math.round(await width(page, INSPECTOR_RAIL)) === 56, "a user-closed Inspector reopened");
    },
  },
  {
    name: "delete keys outside the canvas: Backspace / Delete on a focused rail row, drawer tab or toolbar button delete nothing",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      const before = await nodeCount(page);
      await selectInRail(page, "posts");
      const targets = [
        `::-p-xpath(//*[@id='sd-tables-list']//li/button[starts-with(normalize-space(), 'posts')])`,
        `${TABLES_RAIL} ${TOGGLE[TABLES_RAIL]}`,
        `${DRAWER} [role="tab"]`,
        CHEVRON,
        '[role="toolbar"] button[aria-label="Auto layout"]',
      ];
      for (const sel of targets) {
        await page.$eval(sel, (el) => el.focus());
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Delete");
        await sleep(100);
        assert((await nodeCount(page)) === before, `${sel}: ${await nodeCount(page)} table cards, was ${before}`);
      }
      const selected = await page.$eval("#sd-canvas .react-flow__node-table.selected [data-sd-table-name]", (n) => n.textContent).catch(() => null);
      assert(selected === "posts", `selected card ${selected}`);
      // On the canvas the keys still delete.
      await page.$eval("#sd-canvas .react-flow__node-table.selected", (n) => n.focus());
      await page.keyboard.press("Backspace");
      await page.waitForFunction((n) => document.querySelectorAll("#sd-canvas .react-flow__node-table").length === n - 1, { timeout: 3_000 }, before);
    },
  },
  {
    name: "375x812: Backspace on a focused Tables row deletes nothing",
    viewport: { width: 375, height: 812, isMobile: true, hasTouch: true },
    async run(page) {
      await open(page);
      const before = await nodeCount(page);
      await page.click(mobileTab("Tables"));
      const row = await page.waitForSelector(`::-p-xpath(//*[@id='sd-tables-panel']//li/button[starts-with(normalize-space(), 'posts')])`, { visible: true });
      await row.click();
      await row.focus();
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Delete");
      await sleep(150);
      assert((await nodeCount(page)) === before, `${await nodeCount(page)} table cards, was ${before}`);
    },
  },
  ...[false, true].map((reduced) => ({
    name: `drawer: collapsing and expanding re-fit the canvas${reduced ? " (reduced motion)" : ""}`,
    viewport: { width: 1440, height: 900 },
    async run(page) {
      if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await sleep(300);
      const transform = () => page.$eval("#sd-canvas .react-flow__viewport", (v) => v.style.transform);
      const t0 = await transform();
      await page.click(CHEVRON);
      await sleep(900);
      const t1 = await transform();
      assert(t1 !== t0, `no re-fit after collapsing (${t0})`);
      const out = await cardsOutsideCanvas(page);
      assert(!out.length, `after collapsing: ${out.join("; ")}`);
      if (!reduced) await shot(page, "sdfix-1440x900-drawer-collapsed");
      await page.click(CHEVRON);
      await sleep(900);
      assert((await transform()) !== t1, "no re-fit after expanding");
      assert(!(await cardsOutsideCanvas(page)).length, "a card is outside the canvas after expanding");
    },
  })),
  {
    name: "drawer collapsed: choosing a tab by keyboard (ArrowRight, Enter) changes the tab and reopens the drawer",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await page.click(CHEVRON);
      await sleep(200);
      assert(Math.round(await height(page, DRAWER)) === COLLAPSED, "not collapsed");
      await page.$eval(`${DRAWER} [role="tab"][aria-selected="true"]`, (t) => t.focus());
      // Base UI tabs move focus with the arrows and activate with Enter / Space (no click event).
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await sleep(300);
      const sel = await page.$eval(`${DRAWER} [role="tab"][aria-selected="true"]`, (t) => t.textContent);
      assert(sel === "SeaORM migration", `selected tab ${sel}`);
      assert((await height(page, DRAWER)) > 160, `drawer ${await height(page, DRAWER)}px after the arrow key`);
    },
  },
  ...[
    { width: 1288, height: 594 },
    { width: 1440, height: 900 },
  ].map((viewport) => ({
    name: `${viewport.width}x${viewport.height}: drawer spacing: a gap under the tabs and room under the code, open; nothing clipped collapsed or mid-fold`,
    viewport,
    async run(page) {
      await open(page);
      const spacing = () =>
        page.evaluate((drawer) => {
          const section = document.querySelector(drawer);
          const list = section.querySelector('[role="tablist"]').getBoundingClientRect();
          const panel = section.querySelector("[data-sd-code-panel]").getBoundingClientRect();
          const row = section.querySelector('[role="tablist"]').closest("div.h-12").getBoundingClientRect();
          const chevron = section.querySelector('button[aria-controls="sd-output-body"]').getBoundingClientRect();
          const box = section.getBoundingClientRect();
          return {
            gap: panel.top - list.bottom,
            bottom: box.bottom - panel.bottom,
            rowInside: row.bottom <= box.bottom + 0.5 && chevron.bottom <= box.bottom + 0.5,
            overflow: section.scrollHeight - section.clientHeight,
          };
        }, DRAWER);
      const open_ = await spacing();
      assert(open_.gap >= 8, `code panel starts ${open_.gap}px under the tabs`);
      assert(open_.bottom >= 12, `code panel ends ${open_.bottom}px above the drawer bottom`);
      if (viewport.width === 1288) await shot(page, "sdfix-drawer-open");
      await page.click(CHEVRON);
      for (let i = 0; i < 6; i++) {
        await sleep(35);
        const mid = await spacing();
        assert(mid.rowInside, `frame ${i}: header row or chevron below the drawer`);
        if (i === 2 && viewport.width === 1288 && SHOTS) await page.screenshot({ path: join(SHOTS, "sdfix-drawer-mid.png") });
      }
      await sleep(400);
      const closed = await spacing();
      assert(closed.rowInside && closed.overflow <= 0, `collapsed: row inside ${closed.rowInside}, overflow ${closed.overflow}px`);
      if (viewport.width === 1288) await shot(page, "sdfix-drawer-collapsed");
    },
  })),
  {
    name: "375x812: picking a table in the Tables tab scrolls the Inspector into view",
    viewport: { width: 375, height: 812, isMobile: true, hasTouch: true },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await open(page);
      await page.click(mobileTab("Tables"));
      const row = await page.waitForSelector(`::-p-xpath(//*[@id='sd-tables-panel']//li/button[starts-with(normalize-space(), 'posts')])`, { visible: true });
      await row.click();
      await sleep(400);
      const r = await page.evaluate(() => {
        const panel = document.getElementById("sd-tables-panel").getBoundingClientRect();
        const h = document.getElementById("sd-inspector").getBoundingClientRect();
        return { top: h.top - panel.top, panel: panel.height, scrollY };
      });
      assert(r.top >= -1 && r.top < r.panel / 2, `Inspector heading at ${r.top}px in a ${r.panel}px panel`);
      assert(r.scrollY === 0, `window scrolled ${r.scrollY}`);
    },
  },
  {
    name: "Checks: an issue chip centres its table on the canvas (like a Tables row)",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.evaluateOnNewDocument((key, value) => localStorage.setItem(key, value), SCHEMA_KEY, JSON.stringify(SCHEMA_WITH_ISSUES));
      await open(page);
      const chip = await page.$(`${INSPECTOR_BODY} button[data-sd-issue]`);
      await chip.click();
      await page.waitForFunction(() => document.querySelector("#sd-inspector-body input")?.value === "BookList", { timeout: 3_000 });
      await sleep(400);
      const d = await page.evaluate(() => {
        const c = document.getElementById("sd-canvas").getBoundingClientRect();
        const n = [...document.querySelectorAll("#sd-canvas .react-flow__node")].find((x) => x.querySelector("[data-sd-table-name]")?.textContent === "BookList").getBoundingClientRect();
        return Math.hypot(n.left + n.width / 2 - (c.left + c.width / 2), n.top + n.height / 2 - (c.top + c.height / 2));
      });
      assert(d < 30, `BookList is ${Math.round(d)}px from the canvas centre`);
    },
  },
  {
    name: "bn: counts use Bangla digits; issue levels and PK/FK icons are labelled from i18n; the info button has no title",
    viewport: { width: 1440, height: 900 },
    async run(page) {
      await page.evaluateOnNewDocument((key, value) => localStorage.setItem(key, value), SCHEMA_KEY, JSON.stringify(SCHEMA_WITH_ISSUES));
      await open(page, "bn");
      const r = await page.evaluate(() => ({
        counts: [...document.querySelectorAll("#sd-tables-list section li .text-body-small")].map((e) => e.textContent),
        issue: document.querySelector("#sd-inspector-body button[data-sd-issue] .sr-only")?.textContent,
        pk: document.querySelector("#sd-canvas .react-flow__node svg[aria-label]")?.getAttribute("aria-label"),
        englishIcon: !!document.querySelector('svg[aria-label="error"], svg[aria-label="warning"], svg[aria-label="primary key"], svg[aria-label="foreign key"]'),
        infoTitle: document.querySelector('button[aria-label="স্কিমা ডিজাইনার সম্পর্কে"]')?.getAttribute("title"),
      }));
      assert(r.counts.length === 3 && r.counts.every((c) => !/[0-9]/.test(c)), `template counts ${JSON.stringify(r.counts)}`);
      assert(r.issue?.startsWith("ত্রুটি") || r.issue?.startsWith("সতর্কতা"), `issue level ${r.issue}`);
      assert(r.pk === "Primary key", `PK icon label ${r.pk}`);
      assert(!r.englishIcon, "a hard-coded English icon label");
      assert(r.infoTitle === null, `info button title ${r.infoTitle}`);
    },
  },
  ...[
    { width: 1205, height: 608 },
    { width: 1288, height: 594 },
    { width: 1440, height: 900 },
  ].map((viewport) => ({
    name: `${viewport.width}x${viewport.height}: nothing scrolls the page or the workbench (drawer, template, select, expand, add column, popups, Tab x20, resize)`,
    viewport,
    async run(page) {
      page.on("dialog", (d) => void d.accept());
      await open(page);
      await assertNoScroll(page, "load");
      // Collapse the drawer, sampling mid-fold.
      await page.click(CHEVRON);
      for (let i = 0; i < 5; i++) {
        await sleep(40);
        await assertNoScroll(page, `collapse frame ${i}`);
      }
      await sleep(400);
      await assertNoScroll(page, "collapse");
      await page.click("::-p-xpath(//*[@role='toolbar']//button[normalize-space()='Templates'])");
      const item = await page.waitForSelector("::-p-xpath(//*[@role='menuitem'][contains(., 'E-commerce')])", { visible: true });
      await item.click();
      await page.waitForSelector("::-p-xpath(//*[@id='sd-canvas']//*[@data-sd-table-name][normalize-space()='customers'])");
      await sleep(500);
      await assertNoScroll(page, "E-commerce");
      await page.click("::-p-xpath(//*[@id='sd-canvas']//*[@data-sd-table-name][normalize-space()='customers'])");
      await page.waitForFunction(() => document.querySelector("#sd-inspector-body input")?.value === "customers", { timeout: 5_000 });
      await sleep(400);
      await assertNoScroll(page, "select customers");
      await (await page.$$(`${COLUMN_ROWS} > button`))[0].click();
      for (let i = 0; i < 4; i++) {
        await sleep(50);
        await assertNoScroll(page, `expand frame ${i}`);
      }
      await sleep(300);
      await assertNoScroll(page, "expand a column");
      await page.click(`::-p-xpath(//*[@id='sd-inspector-body']//button[normalize-space()='Add column'])`);
      await sleep(500);
      await assertNoScroll(page, "Add column");
      await page.click('button[aria-label="About the schema designer"]');
      await page.waitForSelector("[data-sd-about]", { visible: true });
      await assertNoScroll(page, "info open");
      await page.keyboard.press("Escape");
      await sleep(200);
      await assertNoScroll(page, "info closed");
      await page.click("::-p-xpath(//*[@role='toolbar']//button[normalize-space()='Templates'])");
      await page.waitForSelector("[role='menu']", { visible: true });
      await assertNoScroll(page, "Templates open");
      await page.keyboard.press("Escape");
      await sleep(200);
      await assertNoScroll(page, "Templates closed");
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press("Tab");
        await sleep(30);
        await assertNoScroll(page, `Tab ${i + 1}`);
      }
      // Click, then Tab to the chevron; expand (sampling mid-way); resize the drawer to its max; collapse again.
      await page.$eval(CHEVRON, (b) => b.focus());
      await assertNoScroll(page, "focus the chevron");
      await page.keyboard.press("Enter");
      for (let i = 0; i < 5; i++) {
        await sleep(40);
        await assertNoScroll(page, `expand drawer frame ${i}`);
      }
      await sleep(400);
      await assertNoScroll(page, "expand drawer");
      await page.focus(HANDLE);
      await page.keyboard.press("End");
      await sleep(400);
      await assertNoScroll(page, "drawer resized to max");
      await page.click(CHEVRON);
      await sleep(450);
      await assertNoScroll(page, "click the chevron");
      await page.$eval(`${DRAWER} [role="tab"]`, (t) => t.focus());
      await page.keyboard.press("Tab");
      await sleep(400);
      await assertNoScroll(page, "Tab through the drawer");
      if (viewport.width === 1440) await shot(page, "sdfix-1440x900-sequence");
    },
  })),
];

/* ------------------------------------------------------------------- main */

assert(CHROME, "Chrome not found; set CHROME_PATH");
assert(existsSync(join(ROOT, "out/en/schema-designer/index.html")), "out/ has no schema designer; run npm run build first");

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
    await sleep(500);
  }
  throw new Error("serve did not start");
}

let failed = 0;
let passed = 0;
const only = process.argv[2];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  await waitForServer();
  for (const check of CHECKS) {
    if (only && !check.name.includes(only)) continue;
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport(check.viewport);
    try {
      await check.run(page, ctx);
      passed++;
      console.log(`PASS ${check.name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${check.name}: ${e.message}`);
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
