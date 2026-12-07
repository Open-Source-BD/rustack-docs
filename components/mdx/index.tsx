import * as React from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  PlayIcon,
  BookOpenIcon,
  CheckCircleIcon,
  LightbulbIcon,
  WarningIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react/ssr";

import { Alert } from "@/components/expressive/alert";
import { Card, CardHeader, CardTitle } from "@/components/expressive/card";
import { CodeBlock, CodeTabs } from "@/components/expressive/code-block";
import { LevelBadge } from "@/components/docs/level-badge";
import { highlight, parseMeta } from "@/lib/highlight";
import { findExample } from "@/lib/playground/examples";
import { t } from "@/lib/i18n";
import type { Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";

/* ------------------------------------------------------------------ helpers */

type CodeProps = { className?: string; children?: React.ReactNode; "data-meta"?: string };

/** Pull language, source and meta out of MDX's <pre><code class="language-x"> tree. */
function readCode(preChildren: React.ReactNode) {
  const code = React.Children.only(preChildren) as React.ReactElement<CodeProps>;
  const language = /language-([\w-]+)/.exec(code.props.className ?? "")?.[1] ?? "text";
  const source = String(code.props.children ?? "").replace(/\n$/, "");
  return { language, source, meta: parseMeta(code.props["data-meta"]) };
}

/** Rewrite `/docs/foo` links written in MDX to the current locale. */
function localizeHref(href: string, locale: Locale) {
  if (href.startsWith("/docs") || href.startsWith("/playground")) {
    const [path, hash] = href.split("#");
    const withSlash = path.endsWith("/") ? path : `${path}/`;
    return `/${locale}${withSlash}${hash ? `#${hash}` : ""}`;
  }
  return href;
}

/* --------------------------------------------------------------- components */

function makePre(locale: Locale) {
  const labels = { copy: t(locale).copy, copied: t(locale).copied };
  return async function Pre({ children }: { children?: React.ReactNode }) {
    const { language, source, meta } = readCode(children);
    const html = await highlight(source, language, meta.highlight);
    const block = (
      <CodeBlock
        className={cn("bg-surface-container-lowest ring-1 ring-outline-variant", meta.playground ? "mt-6" : "my-6")}
        code={source}
        html={html}
        title={meta.title}
        language={language === "text" ? undefined : language}
        lineNumbers={meta.lineNumbers}
        labels={labels}
      />
    );
    if (!meta.playground) return block;
    // ```sql playground → "Try it" link that opens this exact SQL in the playground.
    return (
      <>
        {block}
        <TryLink href={`/${locale}/playground/#sql=${Buffer.from(source).toString("base64url")}`} label={t(locale).pg.tryIt} />
      </>
    );
  };
}

/**
 * Tabs of code blocks, e.g. the same request with cURL and HTTPie.
 * Each fenced block's `title="..."` becomes its tab label.
 */
function makeCodeGroup(locale: Locale) {
  const labels = { copy: t(locale).copy, copied: t(locale).copied };
  return async function CodeGroup({ children, sync }: { children?: React.ReactNode; sync?: string }) {
    const blocks = React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<{
      children?: React.ReactNode;
    }>[];
    const items = await Promise.all(
      blocks.map(async (block, i) => {
        const { language, source, meta } = readCode(block.props.children);
        const label = meta.title ?? language;
        return {
          value: label.toLowerCase().replace(/\W+/g, "-") || String(i),
          label,
          language,
          code: source,
          html: await highlight(source, language, meta.highlight),
        };
      }),
    );
    return <CodeTabs className="my-6 bg-surface-container-lowest ring-1 ring-outline-variant" items={items} syncKey={sync} aria-label="Code examples" labels={labels} />;
  };
}

function slugText(children: React.ReactNode): string {
  if (typeof children === "string") return children;
  if (Array.isArray(children)) return children.map(slugText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(children)) return slugText(children.props.children);
  return "";
}

function Heading({ as: Tag, id, children }: { as: "h2" | "h3" | "h4"; id?: string; children?: React.ReactNode }) {
  const styles = {
    h2: "mt-14 mb-4 border-t border-outline-variant/60 pt-6 text-headline-small font-semibold text-on-surface",
    h3: "mt-10 mb-3 text-title-large font-semibold text-on-surface",
    h4: "mt-8 mb-2 text-title-medium font-semibold text-on-surface",
  };
  return (
    <Tag id={id} tabIndex={-1} className={cn("group scroll-mt-24 outline-none", styles[Tag])}>
      {children}
      {id && (
        <a
          href={`#${id}`}
          aria-label={`Link to “${slugText(children)}”`}
          className="focus-ring ms-2 inline-block rounded-shape-extra-small text-outline opacity-0 transition-opacity spring-effects-fast group-hover:opacity-100 focus-visible:opacity-100"
        >
          #
        </a>
      )}
    </Tag>
  );
}

const calloutMap = {
  note: { type: "info", icon: <BookOpenIcon weight="duotone" /> },
  tip: { type: "success", icon: <LightbulbIcon weight="duotone" /> },
  success: { type: "success", icon: <CheckCircleIcon weight="duotone" /> },
  warning: { type: "warning", icon: <WarningIcon weight="duotone" /> },
  danger: { type: "error", icon: <WarningOctagonIcon weight="duotone" /> },
} as const;

/** Info boxes. `role="note"`: static page content shouldn't be announced like a live alert. */
export function Callout({
  type = "note",
  title,
  children,
}: {
  type?: keyof typeof calloutMap;
  title?: string;
  children?: React.ReactNode;
}) {
  const conf = calloutMap[type] ?? calloutMap.note;
  return (
    <Alert
      type={conf.type}
      icon={conf.icon}
      title={title}
      role="note"
      className={cn(
        "my-6 [&_.opacity-90]:opacity-100 [&_p]:my-1",
        // Text inside a callout takes the callout's on-container color, so contrast holds in both themes.
        "[&_:is(p,li,ul,ol,strong,a)]:text-inherit [&_a]:decoration-current [&_ul]:marker:text-inherit",
        "[&_:not(pre)>code]:bg-transparent [&_:not(pre)>code]:text-inherit [&_:not(pre)>code]:ring-1 [&_:not(pre)>code]:ring-current/30",
      )}
    >
      {children}
    </Alert>
  );
}

/** Numbered, connected steps for procedures. Each `###` inside a Step is its title. */
export function Steps({ children }: { children?: React.ReactNode }) {
  return <div className="steps my-8 ms-4 border-s border-outline-variant ps-8 [counter-reset:step]">{children}</div>;
}

export function Step({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="relative pb-8 [counter-increment:step] last:pb-0">
      <span
        aria-hidden="true"
        className="absolute -start-12.5 top-0 flex size-9 items-center justify-center rounded-shape-full bg-primary-container text-label-large text-on-primary-container before:content-[counter(step)]"
      />
      <p className="mb-2 text-title-medium font-semibold text-on-surface">{title}</p>
      <div className="[&>*:first-child]:mt-0">{children}</div>
    </div>
  );
}

function makeLinkCards(locale: Locale) {
  function LinkCard({ href, title, children }: { href: string; title: string; children?: React.ReactNode }) {
    const url = localizeHref(href, locale);
    return (
      <Card variant="outlined" interactive render={<Link href={url} />} className="h-full">
        <CardHeader className="gap-1 pb-4">
          <CardTitle className="flex items-center justify-between gap-2 text-title-medium">
            {title}
            <ArrowRightIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
          </CardTitle>
          {children && (
            <div className="text-body-medium text-on-surface-variant [&_p]:m-0 [&_p]:text-body-medium">{children}</div>
          )}
        </CardHeader>
      </Card>
    );
  }
  return LinkCard;
}

export function Cards({ children }: { children?: React.ReactNode }) {
  return <div className="my-6 grid gap-3 sm:grid-cols-2">{children}</div>;
}

/** Compare two approaches side by side, e.g. "Prisma" vs "SeaORM". */
export function Compare({ children }: { children?: React.ReactNode }) {
  return <div className="my-6 grid gap-3 md:grid-cols-2 [&>*]:min-w-0">{children}</div>;
}

export function Kbd({ children }: { children?: React.ReactNode }) {
  return (
    <kbd className="rounded-shape-extra-small border border-outline-variant bg-surface-container px-1.5 py-0.5 font-mono text-label-medium">
      {children}
    </kbd>
  );
}

/** Wide tables scroll inside a labelled, focusable region instead of the page. */
function Table({ children }: { children?: React.ReactNode }) {
  return (
    <div role="region" aria-label="Table" tabIndex={0} className="focus-ring my-6 overflow-x-auto rounded-shape-large border border-outline-variant">
      <table className="w-full border-collapse text-start text-body-medium">{children}</table>
    </div>
  );
}

/* ------------------------------------------------------------- playground */

function TryLink({ href, label, detail }: { href: string; label: string; detail?: string }) {
  return (
    <p className="mt-2 mb-6">
      <Link
        href={href}
        className="state-layer focus-ring inline-flex items-center gap-2 rounded-pill bg-secondary-container px-4 py-2 text-label-large text-on-secondary-container [--ex-control-height:2.5rem]"
      >
        <PlayIcon aria-hidden="true" weight="fill" className="size-4" />
        <span>
          {label}
          {detail && <span className="font-normal opacity-90">: {detail}</span>}
        </span>
      </Link>
    </p>
  );
}

/** `<PlaygroundLink example="posts-with-tags" />` opens a curated playground example. */
function makePlaygroundLink(locale: Locale) {
  return function PlaygroundLink({ example }: { example: string }) {
    const ex = findExample(example);
    if (!ex) throw new Error(`Unknown playground example: ${example}`);
    return <TryLink href={`/${locale}/playground/#example=${ex.id}`} label={t(locale).pg.tryIt} detail={ex.title[locale]} />;
  };
}

/* ------------------------------------------------------------------ mapping */

export function mdxComponents(locale: Locale) {
  return {
    h2: (p: { id?: string; children?: React.ReactNode }) => <Heading as="h2" {...p} />,
    h3: (p: { id?: string; children?: React.ReactNode }) => <Heading as="h3" {...p} />,
    h4: (p: { id?: string; children?: React.ReactNode }) => <Heading as="h4" {...p} />,
    p: (p: React.ComponentProps<"p">) => <p className="my-4 text-body-large text-on-surface-variant" {...p} />,
    ul: (p: React.ComponentProps<"ul">) => (
      <ul className="my-4 list-disc space-y-2 ps-6 text-body-large text-on-surface-variant marker:text-primary" {...p} />
    ),
    ol: (p: React.ComponentProps<"ol">) => (
      <ol className="my-4 list-decimal space-y-2 ps-6 text-body-large text-on-surface-variant marker:text-primary" {...p} />
    ),
    li: ({ className, ...p }: React.ComponentProps<"li">) => (
      <li className={cn("ps-1 [&>p]:my-1", className?.includes("task-list-item") && "relative -ms-6 list-none ps-7")} {...p} />
    ),
    strong: (p: React.ComponentProps<"strong">) => <strong className="font-semibold text-on-surface" {...p} />,
    blockquote: (p: React.ComponentProps<"blockquote">) => (
      <blockquote className="my-6 border-s-4 border-primary ps-4 text-body-large italic text-on-surface-variant" {...p} />
    ),
    hr: () => <hr className="my-10 border-outline-variant" />,
    a: ({ href = "", ...p }: React.ComponentProps<"a">) => {
      const cls =
        "focus-ring rounded-shape-extra-small font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary";
      if (href.startsWith("http")) return <a href={href} className={cls} rel="noreferrer" {...p} />;
      return <Link href={localizeHref(href, locale)} className={cls} {...p} />;
    },
    code: (p: React.ComponentProps<"code">) => (
      <code
        className="rounded-shape-extra-small bg-surface-container-high px-1.5 py-0.5 font-mono text-[0.875em] text-on-surface"
        {...p}
      />
    ),
    pre: makePre(locale),
    table: Table,
    thead: (p: React.ComponentProps<"thead">) => <thead className="bg-surface-container text-label-large text-on-surface" {...p} />,
    th: (p: React.ComponentProps<"th">) => <th scope="col" className="px-4 py-3 text-start font-semibold" {...p} />,
    td: (p: React.ComponentProps<"td">) => (
      <td className="border-t border-outline-variant px-4 py-3 align-top text-on-surface-variant" {...p} />
    ),
    input: ({ type, checked }: React.ComponentProps<"input">) =>
      type === "checkbox" ? (
        <span
          aria-hidden="true"
          className={cn(
            "absolute start-0 top-[0.4em] inline-flex size-4 items-center justify-center rounded-shape-extra-small border-2 text-[10px] leading-none",
            checked ? "border-primary bg-primary text-on-primary" : "border-outline",
          )}
        >
          {checked ? "✓" : ""}
        </span>
      ) : null,
    Callout,
    Steps,
    Step,
    Cards,
    LinkCard: makeLinkCards(locale),
    CodeGroup: makeCodeGroup(locale),
    PlaygroundLink: makePlaygroundLink(locale),
    Compare,
    Kbd,
    LevelBadge: (p: { level: "beginner" | "intermediate" | "advanced" }) => <LevelBadge locale={locale} {...p} />,
  };
}
