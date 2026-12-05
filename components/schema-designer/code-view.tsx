"use client";

import * as React from "react";
import { rust } from "@codemirror/lang-rust";
import { PostgreSQL, sql } from "@codemirror/lang-sql";
import { json } from "@codemirror/lang-json";
import { syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";

import { editorTheme, highlight } from "@/components/playground/editor-theme";

export type CodeLanguage = "sql" | "rust" | "json";

function languageFor(lang: CodeLanguage) {
  if (lang === "rust") return rust();
  if (lang === "json") return json();
  return sql({ dialect: PostgreSQL });
}

/** Read-only CodeMirror view: selectable and keyboard-scrollable, updated in place. */
export function CodeView({ code, language, label }: { code: string; language: CodeLanguage; label: string }) {
  const host = React.useRef<HTMLDivElement>(null);
  const view = React.useRef<EditorView | null>(null);
  const lang = React.useRef(new Compartment());

  React.useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: "",
        extensions: [
          lineNumbers(),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          lang.current.of(languageFor("sql")),
          syntaxHighlighting(highlight),
          editorTheme,
          EditorView.contentAttributes.of({ "aria-label": label, tabindex: "0" }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
  }, [label]);

  React.useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: code },
      effects: lang.current.reconfigure(languageFor(language)),
    });
  }, [code, language]);

  return <div ref={host} className="h-full overflow-hidden [&_.cm-editor]:h-full" />;
}
