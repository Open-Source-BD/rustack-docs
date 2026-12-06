import { test } from "node:test";
import assert from "node:assert/strict";
import { alignOverflowingFit, clampDrawer, drawerKeyHeight, parseSdPanels, SD_PANELS_KEY, sdPanelPrefsScript } from "../lib/schema-designer/workbench.ts";

test("clampDrawer", () => {
  assert.equal(clampDrawer(100, 800), 160);
  assert.equal(clampDrawer(300, 800), 300);
  assert.equal(clampDrawer(700, 800), 480);
  // A tiny workbench never yields less than the minimum.
  assert.equal(clampDrawer(300, 200), 160);
  assert.equal(clampDrawer(Number.NaN, 800), 160);
});

test("parseSdPanels ignores junk", () => {
  assert.deepEqual(parseSdPanels(null), {});
  assert.deepEqual(parseSdPanels("{bad"), {});
  assert.deepEqual(parseSdPanels("[1]"), {});
  assert.deepEqual(parseSdPanels('"open"'), {});
  assert.deepEqual(parseSdPanels('{"tables":"closed","inspector":"x","drawer":320,"drawerCollapsed":true}'), {
    tables: "closed",
    drawer: 320,
    drawerCollapsed: true,
  });
  assert.deepEqual(parseSdPanels('{"inspector":"open","drawer":"320","drawerCollapsed":"yes"}'), { inspector: "open" });
  assert.deepEqual(parseSdPanels('{"drawer":-5}'), {});
});

test("drawerKeyHeight: arrows step 24px, Home/End go to min/max, other keys are ignored", () => {
  assert.equal(drawerKeyHeight("ArrowUp", 300, 800), 324);
  assert.equal(drawerKeyHeight("ArrowDown", 300, 800), 276);
  assert.equal(drawerKeyHeight("ArrowDown", 170, 800), 160);
  assert.equal(drawerKeyHeight("ArrowUp", 470, 800), 480);
  assert.equal(drawerKeyHeight("Home", 300, 800), 160);
  assert.equal(drawerKeyHeight("End", 300, 800), 480);
  assert.equal(drawerKeyHeight("Enter", 300, 800), null);
});

test("sdPanelPrefsScript is self-contained and survives bad storage", () => {
  const dataset: Record<string, string> = {};
  const vars: Record<string, string> = {};
  const doc = { documentElement: { dataset, style: { setProperty: (k: string, v: string) => (vars[k] = v) } } };
  const stored = JSON.stringify({ tables: "closed", inspector: "open", drawer: 320, drawerCollapsed: true });
  const keys: string[] = [];
  new Function("document", "localStorage", sdPanelPrefsScript)(doc, { getItem: (k: string) => (keys.push(k), stored) });
  assert.deepEqual(keys, [SD_PANELS_KEY]);
  assert.deepEqual(dataset, { sdTables: "closed", sdInspector: "open", sdDrawer: "collapsed" });
  assert.deepEqual(vars, { "--sd-drawer": "320px" });

  const junk: Record<string, string> = {};
  const junkVars: Record<string, string> = {};
  const junkDoc = { documentElement: { dataset: junk, style: { setProperty: (k: string, v: string) => (junkVars[k] = v) } } };
  new Function("document", "localStorage", sdPanelPrefsScript)(junkDoc, { getItem: () => '{"tables":"wide","drawer":"x"}' });
  assert.deepEqual(junk, {});
  assert.deepEqual(junkVars, {});
  assert.doesNotThrow(() =>
    new Function("document", "localStorage", sdPanelPrefsScript)(doc, {
      getItem() {
        throw new Error("blocked");
      },
    }),
  );
});

test("alignOverflowingFit: a clamped fit starts at the padding; an axis that fits stays centred", () => {
  const canvas = { width: 375, height: 500 };
  // 1200 x 300 at zoom 0.5 = 600 x 150: wider than 375 - 2*30 but not taller than 500 - 2*40.
  const bounds = { x: 100, y: -50, width: 1200, height: 300 };
  const vp = { x: -125, y: 200, zoom: 0.5 };
  assert.deepEqual(alignOverflowingFit(vp, bounds, canvas, 0.08), { x: 30 - 50, y: 200, zoom: 0.5 });
  // Everything fits: unchanged.
  const small = { x: 0, y: 0, width: 400, height: 300 };
  assert.deepEqual(alignOverflowingFit(vp, small, canvas, 0.08), vp);
  // Taller than the canvas too: both axes move.
  const tall = { x: 0, y: 20, width: 1200, height: 1200 };
  assert.deepEqual(alignOverflowingFit(vp, tall, canvas, 0.08), { x: 30, y: 40 - 10, zoom: 0.5 });
});
