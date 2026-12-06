"use client";

import * as React from "react";
import { autocompletion, closeBrackets } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { PostgreSQL, sql, type SQLNamespace } from "@codemirror/lang-sql";
import { bracketMatching, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExt,
} from "@codemirror/view";
import { editorTheme as theme, highlight } from "./editor-theme";

export interface SqlEditorHandle {
  /** Inserts at the cursor and focuses; at the end of the SQL if the editor hasn't been focused since it was loaded. */
  insert: (text: string) => void;
  focus: () => void;
  /** Underlines a range (an error position); null clears it. Any edit clears it too. */
  markError: (range: { from: number; to: number } | null) => void;
}

const setErrorMark = StateEffect.define<{ from: number; to: number } | null>();
const errorMark = Decoration.mark({ class: "cm-pg-error" });
const errorField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    if (tr.docChanged) return Decoration.none;
    for (const e of tr.effects) {
      if (!e.is(setErrorMark)) continue;
      const r = e.value;
      return r && r.from < r.to && r.to <= tr.state.doc.length ? Decoration.set([errorMark.range(r.from, r.to)]) : Decoration.none;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface Props {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  schema: SQLNamespace;
  label: string;
  placeholder?: string;
}

/** CodeMirror 6 with the PostgreSQL dialect and schema-aware autocomplete. */
export const SqlEditor = React.forwardRef<SqlEditorHandle, Props>(function SqlEditor(
  { value, onChange, onRun, schema, label, placeholder },
  ref,
) {
  const host = React.useRef<HTMLDivElement>(null);
  const view = React.useRef<EditorView | null>(null);
  const language = React.useRef(new Compartment());
  // Focused since the current SQL was loaded? Until then the cursor is just the default (the start).
  const touched = React.useRef(false);
  // Keep the latest callbacks without re-creating the editor.
  const callbacks = React.useRef({ onChange, onRun });
  React.useEffect(() => {
    callbacks.current = { onChange, onRun };
  });

  React.useEffect(() => {
    if (!host.current) return;
    const runKey = { key: "Mod-Enter", run: () => (callbacks.current.onRun(), true) };
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          history(),
          drawSelection(),
          bracketMatching(),
          closeBrackets(),
          autocompletion(),
          keymap.of([runKey, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          language.current.of(sql({ dialect: PostgreSQL, schema, upperCaseKeywords: true })),
          syntaxHighlighting(highlight),
          theme,
          errorField,
          placeholder ? placeholderExt(placeholder) : [],
          EditorView.contentAttributes.of({ "aria-label": label }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) callbacks.current.onChange(u.state.doc.toString());
            if (u.focusChanged && u.view.hasFocus) touched.current = true;
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
    // The editor is created once; value/schema updates are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // External value changes (choosing an example, shared links).
  React.useEffect(() => {
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === value) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    touched.current = editor.hasFocus;
  }, [value]);

  // Schema arrives after the database starts: refresh autocomplete.
  React.useEffect(() => {
    view.current?.dispatch({
      effects: language.current.reconfigure(sql({ dialect: PostgreSQL, schema, upperCaseKeywords: true })),
    });
  }, [schema]);

  React.useImperativeHandle(ref, () => ({
    insert(text) {
      const editor = view.current;
      if (!editor) return;
      let { from, to } = editor.state.selection.main;
      if (!touched.current) {
        from = to = editor.state.doc.length;
        // Keep it apart from the SQL before it.
        if (from > 0 && !/\s/.test(editor.state.sliceDoc(from - 1, from))) text = ` ${text}`;
      }
      editor.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
      editor.focus();
    },
    focus() {
      view.current?.focus();
    },
    markError(range) {
      view.current?.dispatch({ effects: setErrorMark.of(range) });
    },
  }));

  return <div ref={host} className="h-full min-h-56 overflow-hidden lg:min-h-0 [&_.cm-editor]:h-full" />;
});
