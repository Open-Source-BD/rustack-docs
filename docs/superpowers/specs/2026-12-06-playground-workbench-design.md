# Playground workbench: design

Date: 2026-12-06 · Approach: **B** (full-screen workbench), chosen by the user.

## Intent

The query playground (`/en/playground/`, `/bn/playground/`) should feel like the Prisma Playground: a tool you
learn in, not a docs page with a tool inside. The user asked for that feel and handed the details to us, to be
decided from a learner's point of view. The learner wants to see how SQL maps to SeaORM 2.0 on a real
PostgreSQL (PGlite) database, example by example.

## Learner needs (what success looks like)

1. Picking an example shows its result immediately; no empty results box.
2. SQL and SeaORM are visible side by side on desktop.
3. Each example says what it teaches, and Prev/Next walks the 31 examples as a path; visited ones are marked.
4. Editor, results and schema fit in one screen on a laptop (1280×720 and up) without page scrolling.
5. Errors are readable and point at the mistake.
6. Mobile (375px+) fits the screen with no horizontal scrolling.
7. The ~10 MB database load shows progress instead of a dead page.

## Goals

- Rebuild the playground UI as a full-viewport workbench (layout below), reusing the existing data
  (`lib/playground/examples.ts`, `seed.ts`), PGlite loading, share-link hash format, CodeMirror SQL editor,
  build-time Shiki highlighting of SeaORM, and the Expressive design system.
- Fix the current mobile overflow and the inconsistent shortcut hint (show ⌘ on Apple platforms, Ctrl elsewhere).

## Non-goals

- Running Rust/SeaORM in the browser (SeaORM stays read-only, highlighted at build time).
- Lesson mode with challenges and answer checking (approach C), a query-plan tab, query history, resizable panes,
  editing the SeaORM side.
- Reducing PGlite's 10 MB size (separate performance follow-up already recorded in `perf-baseline.md`).
- Changing the docs pages, the schema designer, or the site header used elsewhere.

## Anti-goals

- Breaking existing share links (`#example=<id>`, `#sql=<base64url>`, `#empty=1`) or `<PlaygroundLink>` /
  ```` ```sql playground ```` links from docs.
- Auto-running something that changes data without the learner asking.
- A layout that only works on large screens, or new layout shift / slower first paint.
- Losing keyboard access or screen-reader labels the current page has.
- Regressing the SEO work: page keeps its metadata, canonical, hreflang, OG image, and stays in the sitemap.

## Constraints

- Next.js 16.5 static export; read `node_modules/next/dist/docs/` before Next code (AGENTS.md).
- Bilingual: every new UI string goes into `lib/i18n.ts` (`pg` section) in English and Bangla.
- Expressive tokens/components only; no new UI library. Phosphor icons (`/ssr` where server-rendered).
- `npm run verify:playground`, `make check`, `npm run build`, `npm run verify:seo` stay green.
- Branch `feat/playground-workbench`.

## Approaches considered

- **A. Polish the current page**: keep the docs header and 3-column layout, add auto-run, side-by-side, Prev/Next,
  mobile fix. Smallest change, but stays a docs page, so it misses the Prisma feel.
- **B. Full-screen workbench (chosen)**: an app-style page that fills the viewport; covers all seven needs.
- **C. Lesson mode**: B plus a challenge per example with answer checking. Best for learning but needs 31
  written and tested challenges; possible later on top of B.

## Design

### Layout (desktop, ≥1024px)

```
┌ slim header: logo · Playground · search · language · theme ───────────────────────┐
│ Examples (≈16rem, │ 3/31 · Find one by primary key          ◀ Prev  Next ▶ │ Schema │
│ collapsible)      │ what this example teaches (description, 1–2 lines)      │ (≈15rem,│
│ ▾ Basics          │ ┌ SQL (editable) ────────────┬ SeaORM 2.0 (read-only) ┐ │ collap- │
│   ✓ List all users│ │                            │                        │ │ sible) │
│   ● Find one …    │ └────────────────────────────┴────────────────────────┘ │ users  │
│ ▸ Relations       │ ▶ Run (⌘↵)  Reset db  Share     ✓ 12 rows · 3.1 ms       │ posts  │
│ ▸ Aggregates …    │ ┌ Results │ Messages ──────────────────────────────────┐ │ …      │
│                   │ │ table                                              │ │        │
│                   │ └────────────────────────────────────────────────────┘ │        │
└───────────────────┴─────────────────────────────────────────────────────────┴────────┘
```

- The page fills `100dvh`; only panels scroll (example list, code panes, results, schema). No page scroll on
  desktop.
- Header: the existing `Header` stays as is (64px; consistent site navigation, search, language, theme); the
  workbench is `calc(100dvh - 4rem)`. No new header variant.
- Code row: SQL editor (CodeMirror, existing) and SeaORM (existing highlighted HTML) split 50/50 at ≥1280px;
  between 1024–1279px they become tabs (SQL | SeaORM) to keep the editor usable. Height ≈ 40% of the
  workbench, results get the rest.
- Examples panel and schema panel each collapse to a thin rail (button with icon + accessible label); state
  persists in `localStorage`. Below 1280px the schema panel starts collapsed. Defaults come from CSS media
  queries; a stored choice is applied before first paint by a tiny inline script that sets
  `data-pg-examples` / `data-pg-schema` on `<html>`, which the CSS reads. No post-hydration panel shift.
  Visited ✓ marks fill in after hydration inside a fixed-width slot, so they cause no shift.
- Example list: categories as collapsible groups; current example highlighted; visited examples show a ✓
  (stored in `localStorage` key `rustack.playground.visited`, array of ids). Clicking a group title toggles it.
- Lesson bar: "N/31 · title", the example's `description`, Prev/Next buttons, also the `[` and `]` keys when focus
  is not in the editor or any text field (Alt+arrows is browser Back and word-jump in the editor). Prev/Next
  follow `examples` order across categories.
- Toolbar: Run (primary, with platform-correct shortcut hint), Reset database, Share (copies link; existing
  behaviour), and a status line: loading progress → ready → "12 rows · 3.1 ms" / "error".
- Results area tabs: **Results** (table, existing `ResultBlock` per statement, sticky header, horizontal
  scroll inside the table only, NULL styling kept) and **Messages** (statement count, rows affected per
  statement, notices/errors with detail and hint). Errors also switch to Messages automatically.
- Error position: when PGlite's error exposes `position` (1-based offset into the submitted script), underline
  from there to the end of that token in the SQL editor and show "line X, column Y" in Messages. Verify first
  with a multi-statement script whose second statement fails; if `position` is missing or out of range, show the
  Messages text only, without an underline.
- Schema panel: existing table/column list; clicking a table or column name inserts it at the editor cursor
  (end of the SQL if the editor has never been focused). If the SQL editor is hidden (SeaORM tab, mobile Schema
  tab), the click switches to the SQL view first, then inserts and focuses. An insert counts as an edit.

### Behaviour

- **Auto-run:** selecting an example (list, Prev/Next, `#example=` link, or the first example when there is no
  hash) loads its SQL and runs it once the database is ready, **except** examples marked `mutates: true`, which
  load but wait for Run and show a one-line note "This example changes data, so press Run". `#sql=` share links
  and `#empty=1` also wait for Run (code from a link is never auto-executed; an empty database has no tables).
- **`mutates` flag:** new optional field on `Example`. Set on every `writes` example and on `explain-index`
  (it inserts 20,000 rows and creates an index). `verify:playground` fails if an example's SQL contains
  INSERT/UPDATE/DELETE/CREATE/DROP/ALTER/TRUNCATE and it lacks `mutates: true`.
- **Data drift:** after any `mutates` example runs, the status line shows a "Database changed · Reset" chip so
  the learner knows later results may differ; Reset clears it. Selecting an example does not reseed.
- Editing the SQL never auto-runs. The "edited" state is kept as today (share link switches to `#sql=`).
- Database loading: show a progress state in the results area (stage text: downloading engine → creating
  tables → ready) with the existing PGlite load; start loading as soon as the page mounts (as today). Run is
  disabled until ready, and the pending auto-run fires when ready.
- Reset database re-seeds (existing logic; with `#empty=1` it resets to empty, as today) and re-runs the current
  example if it is not `mutates` and the database is not empty.
- **Visited:** an example is marked visited when it is selected (so non-auto-run examples are marked too).

### Mobile and tablet (<1024px)

```
┌ header ───────────────────────┐
│ ◀ 3/31 Find one by id   ▶  ☰  │   ☰ opens the example list as a sheet
│ description                   │
│ [ Code | Results | Schema ]   │   segmented tabs, one panel visible at a time
│ panel content (scrolls)       │
│ ▶ Run   Share   Reset         │   sticky bottom toolbar
└───────────────────────────────┘
```

- The Code tab shows SQL with a small SQL/SeaORM switch. Picking an example from the sheet shows the Code tab;
  its auto-run result lands in the Results tab, whose label shows the row count. Pressing Run switches to
  Results. The Results tab shows the database loading progress.
- No element wider than the viewport; long table cells scroll inside the results table only.

### Accessibility

- Panels are landmarks (`nav` examples, `main` workbench, `aside` schema) with labels; collapse buttons have
  `aria-expanded` and `aria-controls`.
- Results/Messages and mobile tabs use the existing Expressive `Tabs` (keyboard arrows).
- Status line is `aria-live="polite"`; errors use `role="alert"` once.
- All shortcuts have visible hints and don't fire while focus is in a text input other than the SQL editor
  (Run shortcut works inside the editor, as today).

## Verification

- `npm run verify:playground` (all example SQL still runs), `make check`, `npm run build`, `npm run verify:seo`.
- Headless browser checks at 1440×900, 1280×720, 768×1024 and 375×812: no horizontal page scroll; results
  visible without page scrolling at ≥1280×720; auto-run shows rows for a `basics` example; a `writes`
  example does not run until Run; Prev/Next and `Alt+←/→` move through examples; visited ✓ survives reload;
  `#example=`, `#sql=` and `#empty=1` links behave as before; an error query underlines the position.
- Lighthouse on `/en/playground/` with `npm run measure:perf -- --with-playground`: CLS < 0.1, no worse TBT
  than the recorded final (≈3.8 s, dominated by PGlite).

## Calls made after the builder check

Decided by us, from a learner's point of view: the `mutates` flag and its check, data-drift chip, no auto-run for
`#sql=` / `#empty=1`, visited on select, `[` / `]` for Prev/Next, unchanged 64px header, pre-paint inline script
for panel state, error-position fallback, mobile tab flow, and schema-insert behaviour (all above).

## Left to the builder

Exact component split, panel widths within the stated ranges, icons, animation of collapse, how the progress
stages are detected from PGlite's loading, and the exact wording of new strings (both languages).
