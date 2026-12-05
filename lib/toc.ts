import GithubSlugger from "github-slugger";

export interface TocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

/**
 * Build "On this page" from the MDX source on the server, using the same
 * slugger as rehype-slug, so the TOC renders without JavaScript and without
 * layout shift. Custom ids (`## Title \{#custom-id}`) are respected.
 */
export function extractToc(source: string): TocItem[] {
  const slugger = new GithubSlugger();
  const items: TocItem[] = [];
  let inFence = false;
  for (const line of source.split("\n")) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const m = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    let raw = m[2]!;
    const custom = /\s*\\?\{#([\w-]+)\}\s*$/.exec(raw);
    if (custom) raw = raw.slice(0, custom.index);
    const text = raw
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links
      .replace(/[*`]/g, "") // emphasis and code marks (underscores are kept, as rehype-slug does)
      .trim();
    const slug = slugger.slug(text); // keep the slugger's duplicate counter in sync
    items.push({ id: custom ? custom[1]! : slug, text, level: m[1]!.length as 2 | 3 });
  }
  return items;
}
