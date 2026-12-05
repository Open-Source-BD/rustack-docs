import type { Heading, Root, Text } from "mdast";
import { visit } from "unist-util-visit";

/**
 * Custom heading ids: `## পারফরম্যান্স {#performance}`.
 * Translated pages keep the English anchor, so links like
 * `/docs/postgres/performance#connection-pooling` work in every language.
 * rehype-slug leaves headings that already have an id alone.
 */
export function remarkHeadingId() {
  return (tree: Root) => {
    visit(tree, "heading", (node: Heading) => {
      const last = node.children.at(-1);
      if (!last || last.type !== "text") return;
      const match = /\s*\{#([\w-]+)\}\s*$/.exec((last as Text).value);
      if (!match) return;
      (last as Text).value = (last as Text).value.slice(0, match.index);
      node.data = node.data ?? {};
      node.data.hProperties = { ...(node.data.hProperties ?? {}), id: match[1] };
    });
  };
}
