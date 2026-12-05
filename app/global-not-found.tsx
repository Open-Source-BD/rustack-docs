import type { Metadata } from "next";

import "./globals.css";
import { Logo } from "@/components/docs/logo";

export const metadata: Metadata = { title: "404 · Rustack Docs", robots: { index: false } };

/** Shared 404 for both languages (static hosts serve it as /404.html). */
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <head>
        <meta name="color-scheme" content="light dark" />
      </head>
      <body>
        <main className="grid min-h-dvh place-items-center p-6">
          <div className="flex max-w-md flex-col items-center gap-5 text-center">
            <Logo className="size-12" />
            <p className="font-mono text-display-small text-primary">404</p>
            <h1 className="text-headline-small text-on-surface">This page doesn’t exist.</h1>
            <p lang="bn" className="text-body-large text-on-surface-variant">
              এই পেজটি পাওয়া যায়নি।
            </p>
            <p className="flex gap-3 text-label-large">
              {/* eslint-disable @next/next/no-html-link-for-pages */}
              <a className="state-layer focus-ring rounded-pill bg-primary px-5 py-2.5 text-on-primary [--ex-control-height:2.5rem]" href="/en/docs/introduction/">
                Docs (English)
              </a>
              <a lang="bn" className="state-layer focus-ring rounded-pill bg-secondary-container px-5 py-2.5 text-on-secondary-container [--ex-control-height:2.5rem]" href="/bn/docs/introduction/">
                ডকস (বাংলা)
              </a>
              {/* eslint-enable @next/next/no-html-link-for-pages */}
            </p>
          </div>
        </main>
      </body>
    </html>
  );
}
