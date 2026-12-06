import { getDoc } from "@/lib/content";
import { t } from "@/lib/i18n";
import { docHref, nav } from "@/lib/nav";
import { absoluteUrl } from "@/lib/seo";
import { site, type Locale } from "@/lib/site";

export const dynamic = "force-static";

const headings: Record<Locale, string> = { en: "English", bn: "বাংলা" };

function section(locale: Locale): string[] {
  const out = [`## ${headings[locale]}`, ""];
  for (const s of nav) {
    const lines = s.items.flatMap((item) => {
      const doc = getDoc(locale, item.slug);
      if (!doc) return [];
      const desc = doc.frontmatter.description?.replace(/\s+/g, " ").trim();
      return [`- [${doc.frontmatter.title}](${absoluteUrl(docHref(locale, item.slug))})${desc ? `: ${desc}` : ""}`];
    });
    if (lines.length) out.push(`### ${s.title[locale]}`, "", ...lines, "");
  }
  return out;
}

export function GET() {
  const body = [`# ${site.name}`, "", `> ${t("en").footer}`, "", ...section("en"), ...section("bn")].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
