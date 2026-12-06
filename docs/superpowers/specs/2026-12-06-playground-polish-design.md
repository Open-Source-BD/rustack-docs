# Playground workbench polish: design

Date: 2026-12-06 · Branch `feat/playground-workbench` · Approved by the user from the mock
https://claude.ai/artifact/L6TuBFZQVqfA3kMKE3Pk2s (artboards "Desktop workbench" and "Mobile · Results tab").

## Intent

The workbench works but looks unfinished: uneven spacing, mismatched code panes, a pure-black editor, a loose
toolbar, and side rails that snap. Make it look deliberate and calm, matching the mock, without changing behaviour.

## Goals (from the approved mock)

1. **Lesson bar:** position as a small tonal badge (`7 / 25`, `secondary-container` / `on-secondary-container`)
   before the title; description under it; Previous as an outlined pill, Next as a tonal pill; a 3px progress bar
   under the bar (`surface-container-highest` track, `primary` fill, width = (index+1)/total, animated).
2. **Code panes:** SQL and SeaORM are identical cards (16px radius, `outline-variant`-ish 1px border,
   `surface-container-low` background, not black): a 40px header row (name in semibold, short muted label —
   "editable" / "Rust · read-only" — copy icon button on the right). The SeaORM note moves into an ⓘ with a
   tooltip/title. Both cards share one height; the code area scrolls; nothing clipped. Below xl the existing
   SQL|SeaORM tabs keep the same card look.
3. **Editor theme:** the CodeMirror background, gutter and active line use the card background
   (`surface-container-low`), not `surface-container-lowest` (#000).
4. **Toolbar:** Run (filled, shortcut chip inside), Reset and Share as text buttons, 8px apart; one status pill on
   the right merging the DB status and the run summary (dot + "10 rows · 5.4 ms · PostgreSQL 19"; loading stage;
   "Error"; the "Database changed · Reset" chip stays as its own chip next to it).
5. **Output:** one framed panel (16px radius, 1px border) directly under the toolbar (14px gap) with the
   Results/Messages tabs as its header row; table header `surface-container`.
6. **Rhythm:** centre column padding 18px top / 24px sides / 20px bottom, 14px between its blocks.
7. **Examples rail:** 272px open / 56px closed; rows 34–36px, 10px radius, ✓ in a 14px slot aligned to the
   first text line (`items-start`), current row `secondary-container`; group header 12.5px semibold muted with a
   caret that rotates.
8. **Schema rail:** 264px open / 56px closed; table cards 12px radius on `surface-container-low`; column types
   shortened (integer→int4, bigint→int8, smallint→int2, character varying→varchar, timestamp with time
   zone→timestamptz, timestamp without time zone→timestamp, boolean→bool, double precision→float8), full name in
   `title`.
9. **Motion:** rails animate width over 260ms `cubic-bezier(.2,0,0,1)`; their contents fade (180ms) and are not
   focusable while closed; example groups expand/collapse with a height animation (~200ms); the progress bar
   animates width. All motion off under `prefers-reduced-motion`.
10. **Mobile:** lesson block as in the mock (‹, badge + title, ›, ☰; description; progress bar); Code / Results ·
    N / Schema as a segmented control (pill track `surface-container-low`, selected `secondary-container`);
    bottom bar: Run, icon-only Reset and Share (with labels), status pill.

## Non-goals

No behaviour changes (auto-run, keys, share links, tokens, hash handling stay). No new libraries. Light mode keeps
working: use Expressive tokens (`bg-surface-container-low`, `text-on-secondary-container`, …), never the mock's
hex values.

## Anti-goals

Layout shift on first paint (panel state still from the pre-paint script; CLS < 0.1); any of the 41 UI checks
failing; a regressed light theme; motion that ignores reduced-motion.

## Approaches

- **A. Polish in place (chosen):** restyle the existing components with Expressive tokens and CSS transitions.
- **B. Rebuild the workbench shell:** not needed; the structure is right, only the styling isn't.

## Left to the builder

Exact class lists, how the rail width transition is done (animate `grid-template-columns` or rail widths), the
group height animation technique (`grid-template-rows: 0fr→1fr` is fine), icon choices from Phosphor.
