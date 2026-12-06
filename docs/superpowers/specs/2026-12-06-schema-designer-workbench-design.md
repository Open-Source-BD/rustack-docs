# Schema designer workbench: design

Date: 2026-12-06 · Branch `feat/schema-designer-workbench` · Approach A chosen by Claude; the user said
"just implement the design what you choosed" (no mock round).

## Intent

The schema designer (`/[lang]/schema-designer/`) works, but a learner fights the layout: the canvas is ~320px tall
between a tall header and a half-height code panel, tables are clipped at the edges, table cards use 10–11px
text on pure black, the toolbar is noisy, the Inspector is a long wall of bordered cards with black inputs, nothing
animates, and on a phone the diagram is microscopic. Make it a calm, roomy workbench that matches the playground,
so the two tools feel like one product, without changing what the designer can do.

## Goals

1. **Workbench shell (lg+):** fills `calc(100dvh - 4rem - 1px)` with no page scroll. Columns: left rail
   **Tables** (264px open / 56px closed) · canvas (fluid) · right rail **Inspector** (320px open / 56px closed;
   open by default only from `xl`, like the playground's schema rail; below `xl` selecting a table or relation
   opens it for the visit without storing it, and a rail the user closed stays closed).
   Rails slide like the playground (260ms `cubic-bezier(.2,0,0,1)`, content fade 180ms, closed content inert,
   toggles centred in the 56px rail, no animation on first load, state stored in localStorage and applied before
   first paint).
2. **Compact header bar** (one row, ~56px) over the canvas: title + "Saved in this browser" badge left; the long
   lead sentence moves into the empty-canvas hint / an ⓘ title. Toolbar: **Add table** (filled) · **Templates**
   (a menu button listing templates, replacing the bare "Start from —" select) · **Auto layout** · undo/redo as
   one grouped pair · an overflow "More" menu holding Import JSON / Export JSON.
3. **Code drawer:** generated code sits in a bottom drawer over the canvas column: header row = tabs (PostgreSQL /
   SeaORM migration / SeaORM entities / JSON) + actions (file picker, Copy, Download, Run in playground) + a
   collapse chevron. Height is draggable via a handle (`role="separator"`, `aria-orientation="horizontal"`,
   arrow keys ±24px, Home/End = min/max), clamped 160px…60% of the workbench, default 40%, stored in
   localStorage. Collapsed = just the header row (48px, plus 8px below it and the 1px border). Height and collapse animate (200ms) except while dragging.
4. **Canvas:** fit view with 0.2 padding so no table is clipped; re-fit (animated 300ms) after Auto layout and
   after a rail toggles; minimap bottom-right in a rounded `surface-container` card; zoom controls as a vertical
   pill group bottom-left; dot grid on `surface-container-lowest`-ish background (token); attribution kept
   (license) but quiet.
5. **Table cards:** `surface-container-low` body, `surface-container-high` header with the table name in
   `title-small` mono and a column-count chip; 13px mono rows 32px tall; type right-aligned in
   `on-surface-variant`; PK key / FK link icons in a 16px slot; handles 10px, visible on card hover/selection and
   while connecting; selected card gets a `primary` 2px ring with a 150ms transition; error card `error` border.
   Edge labels ("N : 1") use `surface-container-high` pill background, 11px mono.
6. **Left rail "Tables":** list of tables (name + column count, current one `secondary-container`), a "+ Add
   table" row, and a **Templates** section (the three templates as rows with one-line descriptions if available).
   Clicking a table selects it and centres it on the canvas (animated).
7. **Inspector:** fields on `surface-container-low` (not black), 40px controls, 8px radius. Columns are compact
   rows (drag-free: name, type chip, PK/FK/null badges, ▸) — one expands at a time with a `grid-template-rows`
   0fr→1fr animation (200ms) to show name/type/flags/default/references/move/delete. Selection change cross-fades
   the Inspector content (150ms opacity). Issues ("Checks") render as tonal chips (error/warning) that select
   their table on click.
8. **Mobile (< lg):** header bar wraps; segmented control **Diagram · Tables · Code** (like the playground's),
   Inspector opens as the Tables tab's detail; the canvas fills the remaining height; tables readable (fit with
   min zoom 0.5 and horizontal pan).
9. **Motion** only via `motion-safe:`; everything instant under `prefers-reduced-motion`.

## Non-goals

No change to the model, generators, templates, validation, undo history, localStorage schema format, import/
export format, or the playground link. No new dependencies (React Flow `@xyflow/react` already present; menus via
the vendored Expressive components if one exists, else a small accessible disclosure).

## Anti-goals

Layout shift on load; losing work (localStorage key unchanged); `verify:schema-designer` failing; a regressed
light theme; motion that ignores reduced-motion; keyboard users unable to reach any action (every toolbar/menu/
drawer/rail control focusable with visible focus and labels in en + bn).

## Approaches

- **A. Workbench like the playground (chosen):** biggest gain (canvas gets the room), consistent with the playground.
- B. Polish in place: cheaper but the canvas stays cramped.
- C. Separate Design → Code steps: loses live SQL feedback, the main learning value.

## Left to the builder

Exact class lists; whether rails share code with the playground's rail helpers (reuse where clean, don't
refactor the playground); menu implementation; how the drawer height is stored (CSS variable on the workbench).
