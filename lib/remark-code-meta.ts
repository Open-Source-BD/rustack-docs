import type { Root } from "mdast";
import { visit } from "unist-util-visit";

/**
 * Keep a fenced block's meta string (```rust title="src/main.rs" {3-5})
 * as a `data-meta` attribute on <code>, so our <pre> component can read it.
 */
export function remarkCodeMeta() {
  return (tree: Root) => {
    visit(tree, "code", (node) => {
      if (!node.meta) return;
      node.data = node.data ?? {};
      node.data.hProperties = { ...(node.data.hProperties ?? {}), "data-meta": node.meta };
    });
  };
}
