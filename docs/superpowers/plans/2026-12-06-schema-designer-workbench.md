# Schema Designer Workbench Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the schema designer into a full-height workbench (Tables rail · canvas · Inspector rail, resizable code drawer, mobile tabs) with readable table cards, a compact Inspector and smooth motion, without changing what it can do.

**Architecture:** Restyle and re-lay-out `components/schema-designer/*` (split `designer.tsx` into focused files as it is reshaped). Pure helpers (drawer height clamp, panel prefs parse) live in `lib/schema-designer/workbench.ts` with node:test tests. A new puppeteer script `scripts/check-schema-designer-ui.mjs` (pattern: `scripts/check-playground-ui.mjs`) guards layout and behaviour.

**Tech Stack:** Next.js 16.5 static export, React 19, `@xyflow/react`, Tailwind v4 + Expressive tokens, Phosphor icons, puppeteer-core, node:test.

**Spec:** `docs/superpowers/specs/2026-12-06-schema-designer-workbench-design.md`

## Global Constraints

- Branch `feat/schema-designer-workbench`. Never commit `yarn.lock` (`git checkout -- yarn.lock` after npm) or the modified `CLAUDE.md`.
- Expressive tokens only, never raw hex; light mode must work. Every new string in `lib/i18n.ts` `sd`, en and bn.
- No change to the model, generators, templates, validation, undo history, localStorage key/format, import/export, playground link.
- Rails: Tables 264px open / 56px closed; Inspector 320px open / 56px closed; 260ms `cubic-bezier(.2,0,0,1)`; content fade 180ms; closed content inert; toggles centred in the 56px rail; no animation on first load; state applied before first paint.
- Drawer: clamp 160px…60% of the workbench, default 40%, collapsed 48px; separator with arrow keys ±24px, Home/End; height/collapse animate 200ms except while dragging; stored in localStorage.
- Table cards: body `surface-container-low`, header `surface-container-high`, 13px mono rows 32px tall.
- Motion only via `motion-safe:`.
- Gates per task: `npm run lint`, `npm run typecheck`, `npm test`, `npm run verify:schema-designer`, `npm run build`, `npm run check:schema-designer-ui` (and `npm run check:playground-ui` stays 55/55 if shared code was touched). Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Saved schemas from before this change still load (same localStorage key and format). Pinned in Task 1.
2. Keyboard: every toolbar/menu/drawer/rail action reachable and labelled; Delete/Backspace on the canvas still deletes only canvas selections, never while typing in the Inspector. Pinned in Tasks 1 and 3.
3. No table clipped after load, Auto layout or a rail toggle at 1280×720 and 1440×900. Pinned in Task 2.
4. Reduced motion: rails, drawer, column expand are instant. Pinned in Tasks 1 and 3.
5. Light theme legible (card body vs canvas contrast, chips). Pinned in Task 2.

---

### Task 1: Workbench shell, header bar, rails, code drawer, mobile tabs

**Files:**
- Create: `lib/schema-designer/workbench.ts`, `tests/schema-designer-workbench.test.mts`, `scripts/check-schema-designer-ui.mjs`, and component files as the split needs (e.g. `components/schema-designer/toolbar.tsx`, `code-drawer.tsx`, `tables-rail.tsx`)
- Modify: `components/schema-designer/designer.tsx`, `designer-loader.tsx`, `app/[lang]/schema-designer/page.tsx` (pre-paint prefs script, like the playground's `panelPrefsScript`), `lib/i18n.ts`, `package.json` (`"check:schema-designer-ui": "node scripts/check-schema-designer-ui.mjs"`)

**Interfaces:**
- Produces: `clampDrawer(height: number, workbench: number): number` (min 160, max 0.6×workbench); `SD_PANELS_KEY = "rustack.schemaDesigner.panels"`; `parseSdPanels(raw: string | null): { tables?: "open"|"closed"; inspector?: "open"|"closed"; drawer?: number; drawerCollapsed?: boolean }`; `sdPanelPrefsScript: string`.

- [ ] **Step 1: Failing tests** in `tests/schema-designer-workbench.test.mts`:
```ts
test("clampDrawer", () => {
  assert.equal(clampDrawer(100, 800), 160);
  assert.equal(clampDrawer(300, 800), 300);
  assert.equal(clampDrawer(700, 800), 480);
});
test("parseSdPanels ignores junk", () => {
  assert.deepEqual(parseSdPanels(null), {});
  assert.deepEqual(parseSdPanels("{bad"), {});
  assert.deepEqual(parseSdPanels('{"tables":"closed","inspector":"x","drawer":320,"drawerCollapsed":true}'), { tables: "closed", drawer: 320, drawerCollapsed: true });
});
```
Run `npm test` → FAIL; implement; → PASS.
- [ ] **Step 2:** Shell per spec goals 1–3 and 8 (lg grid with CSS vars for rail widths set pre-paint; header bar; Templates menu; More menu; drawer with separator). Left rail lists tables + templates (goal 6; clicking centres the node with `fitView({ nodes:[{id}], duration: 300, maxZoom: 1 })`). Inspector rail hosts the existing `<Inspector>` unchanged (Task 3 restyles it).
- [ ] **Step 3: Checks** in the new script (serve `out/` on :4000 like the playground script): no page scroll at 1440×900 and 1280×720; canvas height ≥ 50% of viewport at 1440×900 with drawer default; rails toggle to 56px and back, animate (mid-width sample), are instant under reduced motion, closed content not tabbable, toggles centred; stored closed state → 56px at load with no transition; drawer separator: ArrowUp grows by 24, Home/End clamp, collapse to 48px, height persists across reload; a schema saved under the existing localStorage key before load still renders its tables; Templates menu loads a template (table count changes); Import/Export reachable via More; 375×812: Diagram/Tables/Code tabs switch panels, no sideways scroll.
- [ ] **Step 4: Verify** gates; screenshots 1440×900, 1280×720, 375×812 to `/private/tmp/claude-501/s/594794889087/scratchpad/sd-*.png`.
- [ ] **Step 5: Commit** `feat(schema-designer): workbench shell, rails and code drawer`.

---

### Task 2: Canvas and table cards

**Files:** Modify `components/schema-designer/table-node.tsx`, `app/globals.css` (`.sd-flow` block), canvas props in the designer files, `scripts/check-schema-designer-ui.mjs`.

- [ ] **Step 1:** Table cards and edges per spec goal 5; canvas per goal 4 (fitView padding 0.2; re-fit with `duration: 300` after Auto layout and after rail toggles — wait for the rail transition end; minimap/controls styling; handles visible on hover/selected/connecting).
- [ ] **Step 2: Checks:** at 1440×900 and 1280×720 after load, after Auto layout and after closing both rails, every `.react-flow__node` rect is inside the canvas rect; table row height 32±1px and font-size 13px; selected node has a non-none box-shadow/outline ring; light mode: card body vs canvas background luminance differ by ≥ 0.04 and header text contrast ≥ 4.5:1.
- [ ] **Step 3: Verify** gates; screenshots.
- [ ] **Step 4: Commit** `style(schema-designer): readable table cards and canvas`.

---

### Task 3: Inspector

**Files:** Modify `components/schema-designer/inspector.tsx` (split column row/editor into `column-editor.tsx` if it grows), `lib/i18n.ts`, `scripts/check-schema-designer-ui.mjs`.

- [ ] **Step 1:** Per spec goal 7: field style on `surface-container-low`, 40px controls; columns as compact rows, one expanded at a time (animated `grid-template-rows`, collapsed part `inert`); new column auto-expands and focuses its name; selection change cross-fades; issues as tonal chips selecting their table.
- [ ] **Step 2: Checks:** selecting a table shows compact rows (each ≤ 44px) and none expanded; clicking a row expands it (height grows, inputs focusable) and collapses the previous; reduced motion: expanded immediately; typing Backspace in a column name input does not delete the selected table; computed background of Inspector inputs is not `rgb(0, 0, 0)`; issue chip click selects the table.
- [ ] **Step 3: Verify** gates plus `npm run verify:seo` (40/40); screenshots incl. light mode and 375×812 Tables tab.
- [ ] **Step 4: Commit** `style(schema-designer): compact inspector with expandable columns`.
