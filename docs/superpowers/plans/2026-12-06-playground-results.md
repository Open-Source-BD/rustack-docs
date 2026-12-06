# Playground Results Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the playground's Results/Messages panel with one tab per result, an edge-to-edge typed grid, single-value stats, correct per-statement counts and Copy as CSV.

**Architecture:** All interpretation of PGlite results (statement split, per-statement outcomes, pill count, type names, CSV) goes in a new pure module `lib/playground/output.ts` with node:test tests. `components/playground/results.tsx` renders from it; `playground.tsx` owns the selected output tab.

**Tech Stack:** Next.js 16.5 static export, React 19, PGlite, Base UI tabs (vendored Expressive `Tabs`), Tailwind v4 + Expressive tokens, node:test, puppeteer-core.

**Spec:** `docs/superpowers/specs/2026-12-06-playground-results-design.md` (mock: https://claude.ai/artifact/JpibkLPSxNPULX26MQUpRV)

## Global Constraints

- Branch `feat/playground-results`. Never commit `yarn.lock` (`git checkout -- yarn.lock` after npm).
- Expressive tokens only, no raw hex; motion only via `motion-safe:`; every new string in `lib/i18n.ts` `pg`, en and bn (bn keeps "row" in English, like `rowsTime: "{rows}টি row · {ms} ms"`).
- Change only the output panel and the status pill text; no change to editor, examples, layout proportions, schema rail, mobile Code/Results/Schema tabs, database behaviour.
- Per-statement affected rows = cumulative `affectedRows` minus the previous result's (PGlite reports a running total; first result: minus 0), shown only for INSERT, UPDATE, DELETE, MERGE.
- Gates: `npm run lint`, `npm run typecheck`, `npm test`, `npm run verify:playground`, `npm run build`, `npm run check:playground-ui`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. SQL where statements and results do not line up (a `;` inside a string, `$$` body, comment-only tail): the query line is omitted, never wrong. Pinned in Task 1.
2. A run with only writes (transaction example): no result tab, Messages selected, pill shows the last write's own count. Pinned in Tasks 1 and 2.
3. Re-running or switching example while a later result tab (`Result 2`) is selected: the selection resets to the first result, never points at a tab that no longer exists. Pinned in Task 2.
4. CSV of values containing commas, quotes, newlines and NULL. Pinned in Task 1.
5. Keyboard: result tabs reachable with arrow keys and Copy as CSV labelled. Pinned in Task 2.

---

### Task 1: Pure output logic

**Files:**
- Create: `lib/playground/output.ts`, `tests/playground-output.test.mts`

**Interfaces:**
- Consumes: `PgResult` from `components/playground/db.ts` (import the type only).
- Produces:
  - `splitStatements(sql: string): string[]` — each statement with comments removed, whitespace collapsed to single spaces, trimmed, without its terminating `;`; empty pieces dropped. `;` inside strings (`'..'`, `E'..'`), `$tag$..$tag$` and comments does not split.
  - `type Outcome = { index: number; command: string; kind: "rows" | "value" | "plan" | "none"; rows: number; affected?: number; result: PgResult }` (`index` 1-based; `kind`: `plan` if the only field is `QUERY PLAN`, `value` if exactly 1 field and 1 row, `rows` if it has fields, else `none`; `command` = `result.command ?? "OK"`).
  - `outcomes(results: PgResult[]): Outcome[]`
  - `pillCount(list: Outcome[]): { kind: "results"; n: number } | { kind: "rows"; n: number }` — more than one non-`none` outcome → results; exactly one → its rows; none → the last outcome with `affected`, else 0.
  - `pgTypeName(oid: number): string | undefined` — 16 bool, 20 int8, 21 int2, 23 int4, 25 text, 114 json, 700 float4, 701 float8, 1042 bpchar, 1043 varchar, 1082 date, 1114 timestamp, 1184 timestamptz, 1700 numeric, 2950 uuid, 3802 jsonb.
  - `formatValue(value: unknown): string | null` — null/undefined → null; Date → ISO with `T`→space and `.000Z`→`Z`; bigint → string; object → JSON; else `String`. (Moved from `formatCell` in `results.tsx`.)
  - `toCsv(fields: { name: string }[], rows: unknown[][]): string` — RFC 4180, lines joined with `\r\n`, a field quoted when it contains `,` `"` `\r` or `\n` (quotes doubled), NULL → empty field.

- [ ] **Step 1: Failing tests** in `tests/playground-output.test.mts`:

```ts
test("splitStatements", () => {
  assert.deepEqual(splitStatements("-- page\nSELECT 1;\n\n-- total\nSELECT  count(*)\nFROM posts;"), ["SELECT 1", "SELECT count(*) FROM posts"]);
  assert.deepEqual(splitStatements("SELECT ';' AS a; SELECT $$x;y$$; /* ; */ SELECT 3"), ["SELECT ';' AS a", "SELECT $$x;y$$", "SELECT 3"]);
  assert.deepEqual(splitStatements("SELECT 1; -- done"), ["SELECT 1"]);
});
test("outcomes: per-statement affected rows from PGlite's running total", () => {
  const r = (command, affectedRows, fields = [], rows = []) => ({ command, affectedRows, fields, rows });
  const list = outcomes([r("BEGIN", 3), r("UPDATE", 4), r("DELETE", 6), r("COMMIT", 6), r("SELECT", 6, [{ name: "n", dataTypeID: 20 }], [[3]])]);
  assert.deepEqual(list.map((o) => [o.index, o.command, o.kind, o.affected]), [[1, "BEGIN", "none", undefined], [2, "UPDATE", "none", 1], [3, "DELETE", "none", 2], [4, "COMMIT", "none", undefined], [5, "SELECT", "value", undefined]]);
});
test("outcomes: kinds", () => { /* fields+2 rows → rows; 1 field 1 row → value; QUERY PLAN → plan; 0 rows with fields → rows */ });
test("pillCount", () => {
  // two SELECTs → { kind: "results", n: 2 }; one SELECT of 5 rows → { kind: "rows", n: 5 };
  // only BEGIN/UPDATE(affected 1)/COMMIT → { kind: "rows", n: 1 }; only CREATE → { kind: "rows", n: 0 }
});
test("pgTypeName", () => { assert.equal(pgTypeName(23), "int4"); assert.equal(pgTypeName(1184), "timestamptz"); assert.equal(pgTypeName(99999), undefined); });
test("toCsv", () => {
  assert.equal(toCsv([{ name: "id" }, { name: "title" }], [[1, 'a, "b"'], [2, null], [3, "x\ny"]]), 'id,title\r\n1,"a, ""b"""\r\n2,\r\n3,"x\ny"');
});
```
Fill the two commented tests with real asserts for exactly the cases named.

- [ ] **Step 2:** `npm test` → FAIL (module missing).
- [ ] **Step 3:** Implement `lib/playground/output.ts`. The splitter scans in source order with the same token kinds as `IGNORED_RE` in `lib/playground/workbench.ts` (strings and dollar quotes are kept in the text, comments are dropped).
- [ ] **Step 4:** `npm test` → PASS; `npm run lint && npm run typecheck`.
- [ ] **Step 5: Commit** `feat(playground): result outcomes, statement split and CSV helpers`.

---

### Task 2: Output panel and status pill

**Files:**
- Modify: `components/playground/results.tsx`, `components/playground/playground.tsx` (output section ~585-620, run summary ~349-356, `outputTab` state at 99/121/233), `lib/i18n.ts` (`pg`, en and bn), `scripts/check-playground-ui.mjs`

**Interfaces:**
- Consumes: Task 1's exports.
- Produces: output tab values `"results"` (idle placeholder), `"r1"`, `"r2"`, … (by result position among non-`none` outcomes), `"messages"`.

- [ ] **Step 1: Failing checks** in `scripts/check-playground-ui.mjs` (1440x900 unless noted):
  - `pagination: two result tabs and the total as a value` — `#example=pagination`: tab labels `Result 1` + `5 rows`, `Result 2` + `1 row`, `Messages`; `Result 1` selected; its panel has a `table` whose header cells include `int4` and `timestamptz`; clicking `Result 2` shows the text `21` and no `table`; status pill text starts `2 results`.
  - `pagination: query line names the statement` — Result 1 panel shows `SELECT id, title, created_at FROM posts WHERE published ORDER BY created_at DESC LIMIT 5 OFFSET 5;`.
  - `transaction: no result tabs for writes; Messages counts each statement` — `#example=transaction`, Run: exactly one result tab; Messages lists `Updated 1 row`, `Deleted 1 row`, and no line for COMMIT mentions rows.
  - `the table fills the panel without an inner border` — Result 1's table wrapper has computed `border-top-width` `0px` and table width ≥ panel width − 2.
  - `Copy as CSV copies the selected result` — grant clipboard permissions on the context; click the button labelled `Copy rows as CSV`; clipboard starts `id,title,created_at\r\n18,`.
  - `re-run resets to the first result` — select `Result 2`, press Run: `Result 1` selected.
  - `arrow keys move between result tabs` — focus `Result 1`, ArrowRight: focus on `Result 2`.
  - Update the existing `after an error, ] shows the next result in Results` check: expect the selected tab to start `Result`.
  Build and run: these FAIL.
- [ ] **Step 2: Strings** (`pg`), en / bn:
  - `result: "Result"` / `"ফলাফল"`; `resultN: "Result {n}"` / `"ফলাফল {n}"`
  - `resultsTime: "{n} results · {ms} ms"` / `"{n}টি ফলাফল · {ms} ms"`
  - `copyCsv: "Copy rows as CSV"` / `"row গুলো CSV হিসেবে কপি করুন"`
  - `returned: "Returned {n} rows"`, `returnedOne: "Returned 1 row"` / `"{n}টি row এসেছে"`, `"1টি row এসেছে"`
  - `inserted` `"Inserted {n} rows"`/`"Inserted 1 row"`, `updated` …, `deleted` … (same pattern) / `"{n}টি row যোগ হয়েছে"`, `"{n}টি row বদলেছে"`, `"{n}টি row মুছে গেছে"` (One forms with `1টি`).
- [ ] **Step 3: Panel.** In `playground.tsx` compute `const list = run.kind === "ok" ? outcomes(run.results) : []` and the result outcomes (`kind !== "none"`). Tab row: idle → `Results` + `Messages` (today); ok → one `Tab` per result outcome (`resultN`, or `result` when there is one) with a count badge (`{n} rows` / `1 row`, plans: no badge), then `Messages`; Copy as CSV `IconButton` (copied state like `CodeCard`'s CopyButton) at the end of the row, only on a result tab. After each run (line ~233) and on example change (~121): `r1` if any result outcome, else `messages`; error → `messages`. Status pill: `pillCount` → `resultsTime` or `rowsTime`/`rowsTimeOne`.
- [ ] **Step 4: Result view** in `results.tsx`, `ResultView({ outcome, sql, dict })` per spec goals 2–5: query line (`splitStatements(runSql)[outcome.index - 1] + ";"` only when `splitStatements(runSql).length === list.length`; `runSql` = the SQL that was run, captured with the run); grid edge to edge (no border/radius on the wrapper; sticky header `bg-surface-container`; header name + `pgTypeName` in `text-label-small text-on-surface-variant`; trailing `w-full` filler column; rows `h-[38px]` with `border-b border-outline-variant/40`, hover `bg-surface-container-low`; cells use `formatValue`, NULL muted italic, numbers right-aligned; 500-row cap note kept); `value` kind as the stat (name + type over the value in `font-mono text-display-small`); `plan` kind as today's `<pre>`; empty result keeps `noRows`. Remove the per-table `max-h-[60vh]` (the tab panel scrolls).
- [ ] **Step 5: Messages** per spec goal 6 from `outcomes`: `{index} {command}` + `returned`/`inserted`/`updated`/`deleted` (One forms for 1), nothing extra for other commands; error card and note unchanged.
- [ ] **Step 6: Verify** all gates; `PG_UI_SCREENSHOTS=/private/tmp/claude-501/s/594794889087/scratchpad/pgres npm run check:playground-ui` and look at pagination, transaction, explain-index and an error, light and dark.
- [ ] **Step 7: Commit** `feat(playground): result tabs, typed grid and Copy as CSV`. Update the README playground paragraph (one sentence on result tabs) in the same commit.
