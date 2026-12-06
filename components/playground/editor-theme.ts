import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

/**
 * Editor colors come from the Expressive role tokens, so they follow light/dark automatically. The background
 * is the code card's (`surface-container-low`), so the editor sits in its card without a second surface.
 */
export const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--ex-color-surface-container-low)",
    color: "var(--ex-color-on-surface)",
    fontSize: "14px",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6" },
  ".cm-content": { padding: "12px 0", caretColor: "var(--ex-color-primary)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--ex-color-primary)", borderLeftWidth: "2px" },
  "&.cm-focused": { outline: "none" },
  ".cm-gutters": {
    backgroundColor: "var(--ex-color-surface-container-low)",
    color: "var(--ex-color-on-surface-variant)",
    border: "none",
  },
  // Translucent, so the selection layer drawn under the text still shows on the active line.
  ".cm-activeLine": { backgroundColor: "color-mix(in oklab, var(--ex-color-surface-container-highest) 55%, transparent)" },
  ".cm-activeLineGutter": {
    backgroundColor: "color-mix(in oklab, var(--ex-color-surface-container-highest) 55%, transparent)",
    color: "var(--ex-color-on-surface)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--ex-color-primary-container) !important",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--ex-color-surface-container-high)",
    color: "var(--ex-color-on-surface)",
    border: "1px solid var(--ex-color-outline-variant)",
    borderRadius: "var(--ex-shape-corner-small)",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    backgroundColor: "var(--ex-color-secondary-container)",
    color: "var(--ex-color-on-secondary-container)",
  },
  ".cm-pg-error": {
    textDecoration: "underline wavy var(--ex-color-error)",
    textDecorationThickness: "1.5px",
    textUnderlineOffset: "3px",
  },
  ".cm-placeholder": { color: "var(--ex-color-on-surface-variant)" },
});

export const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--ex-color-primary)", fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: "var(--ex-color-tertiary)" },
  { tag: [t.number, t.bool, t.null], color: "var(--ex-color-secondary)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--ex-color-on-surface-variant)", fontStyle: "italic" },
  { tag: [t.typeName, t.standard(t.name)], color: "var(--ex-color-tertiary)" },
  { tag: [t.function(t.variableName), t.special(t.name)], color: "var(--ex-color-secondary)" },
]);

