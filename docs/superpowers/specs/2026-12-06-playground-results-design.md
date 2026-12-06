# Playground results panel: design

Date: 2026-12-06 · Mock approved by the user: https://claude.ai/artifact/JpibkLPSxNPULX26MQUpRV
(after a first mock, a statement-by-statement log, was rejected as "one of the worst designs").

## Intent

The results panel is where a learner checks what their SQL did. Today it fails them in four ways (seen on
"Offset pagination"): with two queries only "Statement 1" is visible and the second (the total, half the lesson)
is hidden below; the status pill says "1 row" (the last query) while the table says "5 rows"; a bordered table
sits inside the bordered panel, leaving room for about two rows; and columns spread across the full width.
Also, PGlite's `affectedRows` is cumulative across a run, so Messages says `COMMIT · 2 rows affected`.

Keep the current look of the page. Change only the output panel and the status pill text.

## Goals

1. **One tab per result.** The output panel's tab row: `Result 1 · 5 rows`, `Result 2 · 1 row`, …, then
   `Messages`. Only statements that return rows (or an EXPLAIN plan) get a tab; with one result the tab reads
   `Result · 5 rows`. Statements without rows (BEGIN, UPDATE, CREATE, …) appear only in Messages.
   After a run the first result tab is selected; with no result tabs, Messages; on error, Messages (as today).
   Before any run the tab row shows `Results` (idle hint, as today) and `Messages`.
2. **Query line.** Above each result: the statement that produced it, comments removed and whitespace
   collapsed, one line, muted mono, ellipsis; full text in `title`. Shown only when the statements of the SQL
   can be matched one-to-one with PGlite's results; otherwise omitted.
3. **Edge-to-edge grid.** No inner border or card: the table fills the panel; sticky header on
   `surface-container`; each column header shows the name and, muted and smaller, the PostgreSQL type
   (`int4`, `varchar`, `timestamptz`, …; unknown type ids show no type). Columns take their natural width; a
   trailing filler column carries the header background to the right edge. Numbers right-aligned, NULL muted
   italic, long text truncated with `title` (as today). Rows 38px, a hairline between rows, hover tint.
   The 500-row cap and its note stay.
4. **Single value.** A result of exactly one row and one column shows as a stat: the column name and type
   (small, muted) over the value in large mono.
5. **EXPLAIN plans** keep today's preformatted rendering, inside their result tab.
6. **Messages in plain words, correct counts.** One line per statement, in order: number, command, and
   `Returned 5 rows` / `Inserted 1 row` / `Updated 2 rows` / `Deleted 1 row` / nothing extra for other
   commands. Per-statement affected rows = this statement's cumulative `affectedRows` minus the previous
   statement's (PGlite reports a running total), for INSERT / UPDATE / DELETE / MERGE only. The error card,
   location, detail, hint and the local-changes note stay as today.
7. **Status pill.** One result: `5 rows · 14.9 ms` (today's format). Several results:
   `2 results · 14.9 ms`. No results: the last write's own affected rows (`1 row · 3 ms`), else `0 rows`.
8. **Copy as CSV.** An icon button at the end of the tab row (aria-label "Copy rows as CSV") copies the
   selected result: header row of column names, RFC 4180 quoting, NULL as an empty field, all rows (not only the
   500 shown). Hidden on Messages and before a run. Same copied feedback as the code cards.
9. en and bn strings for every new label; motion only via `motion-safe:`; Expressive tokens only.

## Non-goals

No change to the editor, examples, lesson bar, layout proportions, schema rail, mobile tabs, or database
behaviour. No sorting, filtering, column resizing, pagination or charts.

## Anti-goals

A result the learner cannot reach; counts that disagree between pill, tabs and Messages; a regression in
`check:playground-ui` or `verify:playground`; keyboard users unable to switch result tabs.

## Approaches

- **Tabs per result (chosen, approved in the mock):** each result gets the whole panel; the tab row shows
  at a glance how many results there are and their sizes.
- Stacked results with headings (first mock): showed everything in order but read as a log and made each
  table small. Rejected by the user.
- One combined table with a statement picker dropdown: hides the count of results behind a control.

## Left to the builder

Statement splitting (strings, `$tag$` quotes and comments must not split; it may share the scanner with
`sqlMutates`); the type-id → name table; file split between `results.tsx` and a new pure module
(`lib/playground/output.ts`, with node:test tests); exact class lists.
