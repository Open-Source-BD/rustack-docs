# Playground Workbench Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `/[lang]/playground/` into a full-viewport learning workbench (examples rail, lesson bar, SQL beside SeaORM, results with messages, schema rail) that auto-runs read-only examples and works on mobile.

**Architecture:** Pure logic (mutation detection, navigation, auto-run rule, error location, panel-pref script) lives in `lib/playground/workbench.ts` with node:test unit tests. The 630-line `components/playground/playground.tsx` is first split into focused files with no behaviour change, then rebuilt layout-first (desktop), behaviour (auto-run, lesson path, messages), editor error marks, and finally mobile. A puppeteer-core script checks the built page in headless Chrome at four viewports.

**Tech Stack:** Next.js 16.5 static export, React 19, CodeMirror 6, PGlite (self-hosted `/pglite`), Expressive (Material 3) components + Tailwind v4, Phosphor icons, node:test, puppeteer-core (new devDependency, uses the local Chrome).

**Spec:** `docs/superpowers/specs/2026-12-06-playground-workbench-design.md`

## Global Constraints

- Branch `feat/playground-workbench`. Never commit to `main`. Do not commit `yarn.lock` changes (`git checkout -- yarn.lock` after `npm` commands) or the untracked `CLAUDE.md`.
- Read `node_modules/next/dist/docs/` before writing Next code (AGENTS.md).
- Every new UI string goes into `lib/i18n.ts` `pg` section in English **and** Bangla.
- Expressive tokens/components only (`components/expressive/*`); no new UI library. Phosphor icons.
- Share links keep working exactly: `#example=<id>`, `#sql=<base64url>`, `#empty=1`; `<PlaygroundLink>` and ```` ```sql playground ```` links unchanged.
- Never auto-run an example with `mutates: true`, a `#sql=` link, or anything while `#empty=1`.
- Desktop ≥1024px: page never scrolls; workbench height `calc(100dvh - 4rem)` under the unchanged 64px `Header`. SQL|SeaORM side by side at ≥1280px, tabs at 1024–1279px. Schema rail starts collapsed below 1280px.
- Mobile <1024px: no element wider than the viewport at 375px.
- localStorage keys: `rustack.playground.visited` (JSON array of ids), `rustack.playground.panels` (JSON `{ "examples": "open"|"closed", "schema": "open"|"closed" }`). `<html>` attributes `data-pg-examples` / `data-pg-schema` (values `open`|`closed`), set before first paint.
- Prev/Next keys: `[` and `]`, only when focus is not in the editor or any input/textarea/select/contenteditable.
- Gates per task: `npm run lint`, `npm run typecheck`, `npm test`; plus `npm run verify:playground` when examples or the verify script change. Final: `make check`, `npm run build`, `npm run verify:seo`, `npm run check:playground-ui`.
- SEO must not regress: page metadata, canonical, hreflang, OG image and sitemap entry stay as they are.

## Review Focus

1. A learner selects a `writes` example right after page load while the DB is still booting: it must load the SQL but never run once the DB becomes ready (pending auto-run must respect `mutates`). Pinned by `shouldAutoRun` tests (Task 1) and UI check (Task 7).
2. Rapid Prev/Next while a query is running: the last selected example's result wins; a stale result never shows under a newer example. Pinned by a UI check in Task 7 (press `]` three times quickly, results title matches the current example).
3. An error position in the second statement of a multi-statement script: underline lands on the right line. Pinned by `errorLocation` tests (Task 1) and Task 4.
4. Stored panel prefs that are malformed JSON or old values: page renders with defaults, no crash. Pinned by `panelPrefsScript` tests (Task 1).
5. Typing `[` or `]` inside the SQL editor (array syntax, `ARRAY[1,2]`): must insert the character, not navigate. Pinned by UI check in Task 7.

---

### Task 1: Pure workbench logic, `mutates` flag, verify check

**Files:**
- Create: `lib/playground/workbench.ts`
- Modify: `lib/playground/examples.ts` (add `mutates?: boolean` to `Example`; set `mutates: true` on `insert`, `update-views`, `upsert`, `unique-violation`, `transaction`, `cascade`, `explain-index`)
- Modify: `scripts/verify-playground.mts` (fail when `sqlMutates(ex.sql) && !ex.mutates`, and when `ex.mutates && !sqlMutates(ex.sql)`)
- Test: `tests/playground-workbench.test.mts`

**Interfaces:**
- Produces (all exported from `lib/playground/workbench.ts`, no React, no DOM):
  - `sqlMutates(sql: string): boolean`: true if, after removing `--` line comments, `/* */` comments and single-quoted string literals, the SQL contains a word-boundary, case-insensitive `INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE|GRANT|REVOKE|COPY`.
  - `neighbors(ids: readonly string[], id: string): { index: number; prev?: string; next?: string }`: `index` is 0-based, `-1` when not found (then prev/next undefined).
  - `shouldAutoRun(input: { mutates?: boolean; fromSqlLink: boolean; emptyDb: boolean }): boolean`
  - `errorLocation(sql: string, position: number | string | undefined): { line: number; column: number; from: number; to: number } | null`: `position` is PostgreSQL's 1-based character offset into the whole submitted string (PGlite gives it as a string). `from` = offset−1; `to` = end of the identifier/word starting at `from` (at least `from+1`, at most `sql.length`). `null` when missing, NaN, <1 or > `sql.length`.
  - `type PanelState = "open" | "closed"`, `PANELS_KEY = "rustack.playground.panels"`, `VISITED_KEY = "rustack.playground.visited"`.
  - `parsePanels(raw: string | null): { examples?: PanelState; schema?: PanelState }`: ignores malformed JSON and unknown values.
  - `panelPrefsScript(): string`: source of a self-contained IIFE that reads `PANELS_KEY` from localStorage inside `try/catch`, and for each valid stored value sets `document.documentElement.dataset.pgExamples` / `dataset.pgSchema`. Must not reference anything outside itself.

- [ ] **Step 1: Write the failing tests** in `tests/playground-workbench.test.mts` (node:test + `node:assert/strict`, import from `../lib/playground/workbench.ts`):

```ts
test("sqlMutates detects writes and ignores comments/strings", () => {
  assert.equal(sqlMutates("SELECT * FROM users;"), false);
  assert.equal(sqlMutates("insert into tags(name) values ('x')"), true);
  assert.equal(sqlMutates("SELECT 'DELETE me' AS t; -- UPDATE later"), false);
  assert.equal(sqlMutates("/* DROP */ SELECT updated_at FROM posts"), false);
  assert.equal(sqlMutates("EXPLAIN SELECT 1; CREATE INDEX i ON posts(title);"), true);
});
test("every example's mutates flag matches its SQL", () => {
  for (const e of examples) assert.equal(!!e.mutates, sqlMutates(e.sql), e.id);
});
test("neighbors", () => {
  assert.deepEqual(neighbors(["a", "b", "c"], "a"), { index: 0, prev: undefined, next: "b" });
  assert.deepEqual(neighbors(["a", "b", "c"], "c"), { index: 2, prev: "b", next: undefined });
  assert.deepEqual(neighbors(["a"], "z"), { index: -1, prev: undefined, next: undefined });
});
test("shouldAutoRun", () => {
  assert.equal(shouldAutoRun({ fromSqlLink: false, emptyDb: false }), true);
  assert.equal(shouldAutoRun({ mutates: true, fromSqlLink: false, emptyDb: false }), false);
  assert.equal(shouldAutoRun({ fromSqlLink: true, emptyDb: false }), false);
  assert.equal(shouldAutoRun({ fromSqlLink: false, emptyDb: true }), false);
});
test("errorLocation maps a position in the second statement", () => {
  const sql = "SELECT 1;\nSELECT nme FROM users;";
  assert.deepEqual(errorLocation(sql, "18"), { line: 2, column: 8, from: 17, to: 20 });
  assert.equal(errorLocation(sql, undefined), null);
  assert.equal(errorLocation(sql, "0"), null);
  assert.equal(errorLocation(sql, "999"), null);
  assert.equal(errorLocation(sql, "abc"), null);
});
test("parsePanels tolerates junk", () => {
  assert.deepEqual(parsePanels(null), {});
  assert.deepEqual(parsePanels("{not json"), {});
  assert.deepEqual(parsePanels('{"examples":"closed","schema":"wide"}'), { examples: "closed" });
});
test("panelPrefsScript is self-contained and survives bad storage", () => {
  const set: Record<string, string> = {};
  const fake = { document: { documentElement: { dataset: set } }, localStorage: { getItem: () => '{"schema":"open"}' } };
  new Function("document", "localStorage", panelPrefsScript())(fake.document, fake.localStorage);
  assert.deepEqual(set, { pgSchema: "open" });
  assert.doesNotThrow(() => new Function("document", "localStorage", panelPrefsScript())(fake.document, { getItem() { throw new Error("blocked"); } }));
});
```

- [ ] **Step 2: Run** `npm test` and expect FAIL (module not found).
- [ ] **Step 3: Implement** `lib/playground/workbench.ts` per Interfaces; add the `mutates` field and flags in `examples.ts`; add the two-way check to `scripts/verify-playground.mts` (increment `fails`, print `FLAG <id>`).
- [ ] **Step 4: Run** `npm test` (all pass, including the existing 13) and `npm run verify:playground` (ends `fails: 0`), `npm run lint`, `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(playground): workbench logic and mutates flag`.

---

### Task 2: Split `playground.tsx` with no behaviour change

**Files:**
- Modify: `components/playground/playground.tsx` (keeps `Playground`, state, DB boot, hash handling)
- Create: `components/playground/db.ts` (`createDatabase`, `readSchema`, `SCHEMA_SQL`, types `PgDb`, `PgResult`, `DbState`, `RunState`)
- Create: `components/playground/example-list.tsx` (`ExampleList`)
- Create: `components/playground/results.tsx` (`Results`, `ResultBlock`, `DbStatus`, `formatCell`, `MAX_ROWS`, `NUMERIC_TYPES`)
- Create: `components/playground/schema-panel.tsx` (`SchemaPanel({ schema, onInsert, dict })`, the current `<aside>` body)

**Interfaces:**
- Produces: the files above with the same exports/props the current inline functions have. `SchemaPanel` props: `{ schema: Record<string, { name: string; type: string }[]>; onInsert: (text: string) => void; dict: Dict }`.

- [ ] **Step 1:** Move code verbatim into the new files; `playground.tsx` imports them. No markup, class or logic changes.
- [ ] **Step 2: Verify** `npm run lint`, `npm run typecheck`, `npm run build`; then `npm start` and open `/en/playground/#example=posts-with-author`: run works, results render, Copy link works, schema click inserts (manual or quick puppeteer).
- [ ] **Step 3: Commit** `refactor(playground): split component into files`.

---

### Task 3: Desktop workbench layout and collapsible rails

**Files:**
- Modify: `components/playground/playground.tsx` (layout)
- Create: `components/playground/lesson-bar.tsx` (`LessonBar`)
- Create: `components/playground/toolbar.tsx` (`Toolbar`)
- Create: `components/playground/use-panels.ts` (`usePanels()`)
- Modify: `components/playground/schema-panel.tsx`, `components/playground/example-list.tsx`
- Modify: `app/[lang]/playground/page.tsx` (render `<script dangerouslySetInnerHTML={{ __html: panelPrefsScript() }} />` before `<Playground>`)
- Modify: `lib/i18n.ts` (en + bn: `prev`, `next`, `progress` = `"{n}/{total}"`, `collapseExamples`, `expandExamples`, `collapseSchema`, `expandSchema`, `messages`, `mutatesNote` = "This example changes data, so press Run", `dbChanged` = "Database changed", `runShortcut` used for the platform hint)

**Interfaces:**
- Consumes: `panelPrefsScript`, `parsePanels`, `PANELS_KEY`, `PanelState`, `neighbors` from Task 1.
- Produces:
  - `usePanels(): { examples: PanelState | undefined; schema: PanelState | undefined; toggle(panel: "examples" | "schema"): void }`: reads `<html>` data attributes after hydration (`useSyncExternalStore`, server snapshot `undefined`), `toggle` writes the attribute and `PANELS_KEY`. `undefined` means "use the CSS default".
  - `LessonBar({ index, total, title, description, prev, next, onNavigate, dict })` where `onNavigate(id: string)`.
  - `Toolbar({ onRun, onReset, onShare, running, ready, status: React.ReactNode, isMacLike, dict })`.
- Layout rules (CSS only, so first paint is final):
  - Root: `lg:grid lg:h-[calc(100dvh-4rem)] lg:overflow-hidden`, columns `[examples] minmax(0,1fr) [schema]`. Examples column `16rem`, collapsed `3rem` rail; schema column `15rem`, collapsed `3rem`. Collapsed state comes from `[[data-pg-examples=closed]_&]` / `[[data-pg-schema=closed]_&]` variants; schema default closed below `xl` unless `data-pg-schema=open`, open at `xl` unless `closed`.
  - Centre column: flex column; lesson bar; code row `basis-[40%]` with SQL and SeaORM side by side at `xl` (two panes, SeaORM pane scrolls), and the existing `Tabs` between `lg` and `xl`; toolbar; results area takes the rest (`min-h-0 flex-1`), with Expressive `Tabs` **Results** | **Messages**.
  - Remove the page `h1`/lead paragraph block from the visible workbench but keep an `h1` (visually hidden: `sr-only`) with `d.title` for the document outline/SEO.
  - Rail collapse buttons: `IconButton` with `aria-expanded`, `aria-controls`, labels from i18n.
- Messages tab content for now: per statement `command` and `affectedRows`, and the error (message/detail/hint) moved from `Results`. Results tab keeps tables.

- [ ] **Step 1:** Build the layout and rails; wire `LessonBar` (Prev/Next buttons call `choose`), `Toolbar`, Results|Messages tabs. Keep existing run/reset/share logic.
- [ ] **Step 2: Verify** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm start`; in headless Chrome at 1440×900 and 1280×720: `document.scrollingElement.scrollHeight <= innerHeight`, SQL and SeaORM both visible at 1440, results area height ≥ 200px at 1280×720; set `localStorage['rustack.playground.panels']='{"schema":"closed"}'`, reload: schema rail collapsed in the first screenshot (no layout shift; CLS from `PerformanceObserver('layout-shift')` < 0.1).
- [ ] **Step 3: Commit** `feat(playground): full-viewport workbench layout`.

---

### Task 4: Learning behaviour: auto-run, path, visited, status, progress

**Files:**
- Modify: `components/playground/playground.tsx`, `components/playground/db.ts`, `components/playground/example-list.tsx`, `components/playground/toolbar.tsx`, `components/playground/results.tsx`
- Create: `components/playground/use-visited.ts`
- Modify: `lib/i18n.ts` (en + bn: `stageEngine` = "Downloading PostgreSQL (about 3 MB)…", `stageSeed` = "Creating the sample tables…", `rowsTime` = "{rows} rows · {ms} ms", `failed` = "Error")

**Interfaces:**
- Consumes: `shouldAutoRun`, `neighbors`, `VISITED_KEY` (Task 1); `LessonBar`, `Toolbar` (Task 3).
- Produces:
  - `createDatabase(seed: string, onStage?: (stage: "engine" | "seed") => void): Promise<PgDb>`; `DbState` loading variant becomes `{ status: "loading"; stage: "engine" | "seed" }`.
  - `useVisited(): { visited: ReadonlySet<string>; markVisited(id: string): void }` (post-hydration; ✓ icon slot has fixed width in `ExampleList` so nothing shifts).
  - `ExampleList` gains `visited: ReadonlySet<string>` and collapsible category groups (button header with `aria-expanded`; the group holding the current example is always open).
- Behaviour (exact):
  - `choose(id)` and hash `#example=`: set example + SQL, `markVisited(id)`, set `pendingRun = shouldAutoRun({ mutates, fromSqlLink: false, emptyDb })`. With no hash the first example is selected the same way.
  - `#sql=`: `pendingRun = false`. `#empty=1`: never auto-run.
  - An effect runs the query when `pendingRun && db ready && !running`, then clears `pendingRun`.
  - Run results carry the example id/SQL they were started for (`runToken` counter); a result whose token is not the latest is dropped (Review Focus 2).
  - `mutates` example selected: show `mutatesNote` in the results area instead of the idle hint.
  - After any successful run of SQL where `sqlMutates(sql)` is true, set `dbChanged = true`; status shows a chip `dbChanged · Reset` (Reset button inside the chip); `reset()` clears it and, if `shouldAutoRun` for the current example, re-runs.
  - Status line (`aria-live="polite"`): loading → stage text; ok → `rowsTime` using the last statement that returned rows (or affected rows); error → `failed`. On error, switch the results tabs to Messages.
  - `[` / `]` keydown on `window`: ignore when `event.target` is inside `.cm-editor`, an input, textarea, select or contenteditable, or any modifier key is pressed; otherwise navigate prev/next.
- [ ] **Step 1:** Implement the above.
- [ ] **Step 2: Verify** lint, typecheck, `npm test`, build, `npm start`; headless Chrome: load `/en/playground/` → results table appears without clicking (first example); `#example=insert` → after DB ready, no result table and `mutatesNote` visible; press `]` (focus on body) → lesson bar shows `2/31`; reload → first two examples show ✓; run `insert` with Run → "Database changed" chip; Reset → chip gone.
- [ ] **Step 3: Commit** `feat(playground): auto-run, lesson path and status`.

---

### Task 5: Error underline in the SQL editor

**Files:**
- Modify: `components/playground/sql-editor.tsx`, `components/playground/playground.tsx`, `components/playground/results.tsx`, `components/playground/db.ts` (`RunState` error variant gains `position?: string`)
- Modify: `lib/i18n.ts` (en + bn: `atLine` = "line {line}, column {column}")

**Interfaces:**
- Consumes: `errorLocation` (Task 1).
- Produces: `SqlEditorHandle.markError(range: { from: number; to: number } | null): void`, implemented with a CodeMirror `StateField` of `Decoration.mark({ class: "cm-pg-error" })` (wavy underline in `--color-error` via `editorTheme` or a theme extension); the field clears itself on any doc change.
- [ ] **Step 1:** Spike first: in the browser console of the built page, run `SELECT 1;\nSELECT nme FROM users;` and confirm the thrown error has `position` relative to the whole script. Record the result in the commit message. If it is not whole-script-relative or missing, skip the underline (Messages shows text only) and say so in the report.
- [ ] **Step 2:** Implement `markError`; on error call it with `errorLocation(sql, err.position)`; Messages shows `atLine`.
- [ ] **Step 3: Verify** lint, typecheck, build; headless Chrome: run the script above → an element `.cm-pg-error` exists with text `nme`, Messages shows "line 2, column 8"; type a character → `.cm-pg-error` gone.
- [ ] **Step 4: Commit** `feat(playground): underline the error position`.

---

### Task 6: Mobile and tablet layout (<1024px)

**Files:**
- Modify: `components/playground/playground.tsx`, `components/playground/lesson-bar.tsx`, `components/playground/toolbar.tsx`, `components/playground/schema-panel.tsx`
- Create: `components/playground/example-sheet.tsx` (`ExampleSheet`, a bottom/side sheet built on `components/expressive/dialog.tsx`, listing `ExampleList`; loaded with the same pattern as `components/docs/use-lazy-dialog.ts` if it pulls in Dialog code not already on the page)
- Modify: `lib/i18n.ts` (en + bn: `code` = "Code", `openExamples` = "All examples")

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: below `lg`: lesson bar (Prev, `n/31 title`, Next, ☰ opens `ExampleSheet`), description, Expressive `Tabs` **Code | Results | Schema** (`mobileTab` state), sticky bottom `Toolbar`. Code tab: SQL editor with a small SQL/SeaORM switch. Results tab label shows the row count of the last run. Choosing from the sheet closes it and shows Code. Pressing Run switches to Results. Results tab shows the loading stage. Schema click (any viewport) when the SQL editor is hidden switches to the SQL view (mobile: Code tab + SQL; 1024–1279: SQL tab), then inserts and focuses; this is an edit (share uses `#sql=`). If the editor has never been focused, insert at the end of the SQL (`SqlEditorHandle.insert` gains this: track a `touched` flag set on focus).
- Remove the old native `<select>` picker.
- [ ] **Step 1:** Implement.
- [ ] **Step 2: Verify** lint, typecheck, build; headless Chrome at 375×812 and 768×1024: `document.documentElement.scrollWidth <= innerWidth`; open sheet, pick "Most used tags" → sheet closes, Code tab shows its SQL, Results tab label has a count; Run switches to Results; Schema tab → click `users` → Code tab active and editor contains `users`.
- [ ] **Step 3: Commit** `feat(playground): mobile workbench`.

---

### Task 7: UI check script, final verification, docs

**Files:**
- Create: `scripts/check-playground-ui.mjs`
- Modify: `package.json` (devDependency `puppeteer-core` pinned to the current exact version; script `"check:playground-ui": "node scripts/check-playground-ui.mjs"`)
- Modify: `docs/superpowers/specs/perf-baseline.md` (append a "Playground workbench" row)
- Modify: `README.md` (playground section: one paragraph on the workbench, `[`/`]`, auto-run rule)

**Interfaces:**
- `check-playground-ui.mjs` serves `out/` itself (same approach as `scripts/measure-perf.mjs`, port 4000 guard), launches Chrome from `CHROME_PATH` or the default macOS/Linux path, and asserts, printing `PASS`/`FAIL` per check and exiting non-zero on any FAIL:
  1. 1440×900, 1280×720, 768×1024, 375×812: no horizontal page scroll; at ≥1024 also no vertical page scroll.
  2. `/en/playground/`: a results table appears without interaction within 30 s.
  3. `#example=insert`: after DB ready + 2 s, no results table; `mutatesNote` text visible.
  4. `]` three times quickly from body: lesson bar shows `4/31` and the results caption belongs to example 4 (Review Focus 2).
  5. Focus editor, type `ARRAY[1,2]`: editor text contains it; lesson bar index unchanged (Review Focus 5).
  6. Visited ✓ for viewed examples survives reload.
  7. `#sql=` link of `SELECT 1` loads SQL and does not run; `#empty=1` shows the empty-DB banner and does not run.
  8. Error underline check from Task 5 (skip with note if Task 5 recorded no `position`).
  9. Stored `{"schema":"closed"}` → collapsed on first screenshot, CLS < 0.1.
  10. `/bn/playground/` renders with Bangla lesson bar strings.
- [ ] **Step 1:** Write the script; `npm install -D puppeteer-core@<exact>`; `git checkout -- yarn.lock`.
- [ ] **Step 2: Run** `npm run build && npm run check:playground-ui` → all PASS.
- [ ] **Step 3: Run** `make check`, `npm run verify:seo` (40/40), and `npm run measure:perf -- --label playground-workbench --with-playground`: playground CLS < 0.1 and TBT not above the recorded final (~3.8 s); record numbers.
- [ ] **Step 4: Commit** `test(playground): headless UI checks; docs`.
