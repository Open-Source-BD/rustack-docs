# Playground Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the playground workbench to match the approved mock (tidy spacing, matching code cards, warm editor, compact toolbar with one status pill, framed output, animated rails, mobile segmented tabs) without changing behaviour.

**Architecture:** Styling-only changes to the existing components in `components/playground/`, plus one pure helper (`shortPgType`) with unit tests. Motion is CSS transitions gated by `motion-safe:`/`prefers-reduced-motion`. New UI checks go into `scripts/check-playground-ui.mjs`.

**Tech Stack:** Next.js 16.5 static export, React 19, Tailwind v4 with Expressive (Material 3) tokens/utilities, CodeMirror 6, Phosphor icons, puppeteer-core checks, node:test.

**Spec:** `docs/superpowers/specs/2026-12-06-playground-polish-design.md` (approved mock: https://claude.ai/artifact/L6TuBFZQVqfA3kMKE3Pk2s)

## Global Constraints

- Branch `feat/playground-workbench`. Don't commit `yarn.lock` (`git checkout -- yarn.lock` after npm) or the modified `CLAUDE.md`.
- Expressive tokens/utilities only (`bg-surface-container-low`, `text-on-secondary-container`, `rounded-shape-large`, …); never the mock's hex values; light mode must keep working.
- No behaviour changes: auto-run, `[`/`]`, share links (`#example=`, `#sql=`, `#empty=1`), run tokens, panel prefs script all unchanged.
- Rails: examples 272px open / 56px closed; schema 264px open / 56px closed; width transition 260ms `cubic-bezier(.2,0,0,1)`; content fade 180ms; group expand ~200ms; all motion off under `prefers-reduced-motion`.
- Code cards: 16px radius, 1px border, `surface-container-low` background, 40px header row; SeaORM note in an ⓘ with `title`; one shared height; nothing clipped.
- Centre column padding 18px top / 24px sides / 20px bottom; 14px between blocks.
- Every new string in `lib/i18n.ts` `pg`, en and bn.
- Gates per task: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run check:playground-ui` (all existing 41 checks still pass, plus the task's new ones). Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Light theme (`prefers-color-scheme: light`): cards, pills, badge and progress bar stay legible (no dark-only colours). Pinned by a light-mode check in Task 3.
2. Reduced motion: rails change width instantly. Pinned in Task 2.
3. A closed rail's links/buttons (other than its expand button) must not be reachable by Tab. Pinned in Task 2.
4. First load with a stored closed panel must not animate open→closed (visible motion + layout shift). Pinned in Task 2.
5. Long names (example titles, `password_hash` + type) never overflow a rail horizontally at 272/264px. Pinned in Task 2.

---

### Task 1: Centre column polish

**Files:**
- Modify: `components/playground/lesson-bar.tsx`, `components/playground/playground.tsx` (code row, spacing, output panel), `components/playground/toolbar.tsx`, `components/playground/results.tsx` (`DbStatus` → status pill content, table header), `components/playground/editor-theme.ts`
- Modify: `lib/i18n.ts` (en + bn: `editable` = "editable", `rustReadOnly` = "Rust · read-only", `seaormInfo` label for the ⓘ button reusing `seaormNote` as its text)
- Modify: `scripts/check-playground-ui.mjs`

**Interfaces:**
- Produces: `LessonBar` gains prop `progress: number` (0–1) rendered as the 3px bar; `Toolbar` keeps its props but renders one status pill (`status` node) on the right.

- [ ] **Step 1:** Lesson bar: position badge (`bg-secondary-container text-on-secondary-container`, 8px radius) before the title; Previous outlined pill, Next tonal pill; 3px progress bar (`bg-surface-container-highest` track, `bg-primary` fill, `motion-safe:transition-[width]`).
- [ ] **Step 2:** Code cards: one shared `CodeCard` layout (local component in `playground.tsx` or a new `components/playground/code-card.tsx`) with header row (title, muted label, actions slot) used by SQL and SeaORM at xl and in the lg–xl tabs; SeaORM note moves into an ⓘ (`IconButton` or `title`-bearing icon with `aria-label`). Editor theme background/gutter/active line → `var(--ex-color-surface-container-low)` family tokens.
- [ ] **Step 3:** Toolbar + status pill: 8px gaps; one pill = dot + DB state / run summary; "Database changed" chip stays beside it. Output: framed panel (16px radius, 1px border) 14px under the toolbar, tabs as its header row. Centre padding/gaps per Global Constraints.
- [ ] **Step 4: Checks** (append to the script): at 1440×900 the SQL and SeaORM card tops and heights are equal (±1px) and the SeaORM code's `scrollHeight` content is reachable (card body `overflow:auto`); computed editor background is not `rgb(0, 0, 0)`; the status pill contains "rows" after auto-run.
- [ ] **Step 5: Verify** gates; screenshot 1440×900 and 1280×720 to `/private/tmp/claude-501/s/594794889087/scratchpad/polish-*.png`.
- [ ] **Step 6: Commit** `style(playground): polish centre column`.

---

### Task 2: Rails polish and motion

**Files:**
- Modify: `lib/playground/workbench.ts` (+ `shortPgType`), `tests/playground-workbench.test.mts`
- Modify: `components/playground/example-list.tsx`, `components/playground/schema-panel.tsx`, `components/playground/playground.tsx` (grid columns / rail widths), `app/globals.css` only if a keyframe/utility is needed
- Modify: `scripts/check-playground-ui.mjs`

**Interfaces:**
- Produces: `shortPgType(type: string): string` in `lib/playground/workbench.ts`.

- [ ] **Step 1: Failing test** in `tests/playground-workbench.test.mts`:

```ts
test("shortPgType", () => {
  assert.equal(shortPgType("integer"), "int4");
  assert.equal(shortPgType("bigint"), "int8");
  assert.equal(shortPgType("smallint"), "int2");
  assert.equal(shortPgType("character varying"), "varchar");
  assert.equal(shortPgType("timestamp with time zone"), "timestamptz");
  assert.equal(shortPgType("timestamp without time zone"), "timestamp");
  assert.equal(shortPgType("boolean"), "bool");
  assert.equal(shortPgType("double precision"), "float8");
  assert.equal(shortPgType("text"), "text");
  assert.equal(shortPgType("USER-DEFINED"), "USER-DEFINED");
});
```
Run `npm test` → FAIL; implement; run → PASS.
- [ ] **Step 2:** Rails: widths 272/56 and 264/56 via the existing `--pg-examples`/`--pg-schema` variables; animate with `motion-safe:transition-[grid-template-columns]` (or rail `width`) 260ms `cubic-bezier(.2,0,0,1)`; contents fade 180ms; closed rail content gets `inert` (expand button stays outside it). Suppress the transition on first paint (e.g. enable it only after hydration via a `data-pg-animate` attribute set in an effect) so a stored closed state never animates.
- [ ] **Step 3:** Examples list rows 34–36px, 10px radius, ✓ slot 14px `items-start`, current row `bg-secondary-container`; groups expand/collapse with `grid-template-rows: 0fr↔1fr` 200ms (`motion-safe:`). Schema cards 12px radius on `surface-container-low`, types via `shortPgType` with full name in `title`, name/type `truncate` so nothing overflows.
- [ ] **Step 4: Checks:** (a) toggling the examples rail: width sampled ~100ms after click is strictly between 56 and 272; (b) with `prefers-reduced-motion: reduce` emulated, width is final immediately; (c) closed examples rail: Tab from the page start never focuses an element inside the rail other than its toggle; (d) stored `{"examples":"closed"}`: rail is 56px at DOMContentLoaded and no width transition runs on load (sample at 50ms after load equals 56); (e) at 1440 both rails have `scrollWidth <= clientWidth`.
- [ ] **Step 5: Verify** gates; screenshots open/closed.
- [ ] **Step 6: Commit** `style(playground): rails polish and motion`.

---

### Task 3: Mobile polish and light-mode check

**Files:**
- Modify: `components/playground/lesson-bar.tsx` (mobile layout), `components/playground/playground.tsx` (segmented Code/Results/Schema), `components/playground/toolbar.tsx` (mobile bottom bar)
- Modify: `scripts/check-playground-ui.mjs`

- [ ] **Step 1:** Mobile lesson block (‹, badge + title truncating, ›, ☰; description; progress bar) per the mock's Mobile artboard; Code / Results · N / Schema as a segmented control (track `bg-surface-container-low`, selected `bg-secondary-container text-on-secondary-container`, 36px items, still the Expressive/Base UI Tabs semantics); bottom bar: Run, icon-only Reset and Share with `aria-label`s, status pill. Touch targets ≥ 44px in the bottom bar.
- [ ] **Step 2: Checks:** existing mobile checks stay green; new: at 375×812 bottom-bar buttons are ≥ 44px tall; light mode (`emulateMediaFeatures([{name:"prefers-color-scheme",value:"light"}])`) at 1440×900: code-card background luminance > 0.5 and the badge text/background contrast ≥ 4.5:1.
- [ ] **Step 3: Verify** gates plus `npm run verify:seo` (40/40); screenshots 375×812 (Code, Results), 768×1024, and 1440×900 light.
- [ ] **Step 4: Commit** `style(playground): mobile polish`.
