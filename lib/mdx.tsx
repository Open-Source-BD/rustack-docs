import "server-only";

import { evaluate } from "@mdx-js/mdx";
import * as runtime from "react/jsx-runtime";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";

import { mdxComponents } from "@/components/mdx";
import { remarkCodeMeta } from "./remark-code-meta";
import { remarkHeadingId } from "./remark-heading-id";
import type { Locale } from "./site";

/** Compile and render an MDX string on the server (at build time for static export). */
export async function renderMdx(source: string, locale: Locale) {
  const { default: Content } = await evaluate(source, {
    ...runtime,
    remarkPlugins: [remarkGfm, remarkCodeMeta, remarkHeadingId],
    rehypePlugins: [rehypeSlug],
  });
  return <Content components={mdxComponents(locale)} />;
}
