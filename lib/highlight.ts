import "server-only";

import { createHighlighter, type Highlighter } from "shiki";

const LANGS = ["rust", "toml", "bash", "shell", "sql", "json", "yaml", "dockerfile", "nginx", "ini", "http", "text", "tsx", "diff"];

let highlighter: Promise<Highlighter> | undefined;

function getHighlighter() {
  highlighter ??= createHighlighter({ themes: ["github-light-default", "github-dark-default"], langs: LANGS });
  return highlighter;
}

const ALIASES: Record<string, string> = { sh: "bash", console: "bash", env: "ini", rs: "rust", conf: "nginx", txt: "text" };

/** Parse `title="..."` and `{1,3-5}` from a code fence meta string. */
export function parseMeta(meta = "") {
  const title = /title="([^"]+)"/.exec(meta)?.[1];
  const range = /\{([\d,\s-]+)\}/.exec(meta)?.[1];
  const highlight = new Set<number>();
  range?.split(",").forEach((part) => {
    const [a, b] = part.trim().split("-").map(Number);
    if (!a) return;
    for (let n = a; n <= (b ?? a); n++) highlight.add(n);
  });
  return { title, highlight, lineNumbers: /\bshowLineNumbers\b/.test(meta), playground: /\bplayground\b/.test(meta) };
}

/**
 * Highlight with both themes at once; CSS picks the right one for the
 * current color scheme, so there is no flash when the theme changes.
 */
export async function highlight(code: string, lang: string, highlightLines: Set<number> = new Set()) {
  const hl = await getHighlighter();
  const resolved = ALIASES[lang] ?? lang;
  const language = hl.getLoadedLanguages().includes(resolved) ? resolved : "text";
  return hl.codeToHtml(code, {
    lang: language,
    themes: { light: "github-light-default", dark: "github-dark-default" },
    defaultColor: false,
    transformers: [
      {
        line(node, line) {
          if (highlightLines.has(line)) this.addClassToHast(node, "highlighted");
        },
      },
    ],
  });
}
