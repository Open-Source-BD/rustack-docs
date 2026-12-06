import type { Metadata } from "next";

import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Rustack Docs",
  robots: { index: false },
  verification: { google: site.googleSiteVerification },
};

/**
 * Static export has no server-side redirects, so `/` picks a language in the
 * browser: Bangla for Bangla-preferring browsers, English otherwise.
 * The links below work without JavaScript.
 */
const script = `location.replace((navigator.languages||[navigator.language]).some(function(l){return /^bn/i.test(l)})?"/bn/":"/en/")`;

export default function RootPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-on-surface">
      <script dangerouslySetInnerHTML={{ __html: script }} />
      <noscript>
        <meta httpEquiv="refresh" content="0; url=/en/" />
      </noscript>
      {/* Plain <a>: /en and /bn use a different root layout, so this is a full navigation anyway. */}
      <p className="flex gap-4 text-title-medium">
        {/* eslint-disable @next/next/no-html-link-for-pages */}
        <a className="text-primary underline" href="/en/" hrefLang="en">English</a>
        <a className="text-primary underline" href="/bn/" hrefLang="bn" lang="bn">বাংলা</a>
        {/* eslint-enable @next/next/no-html-link-for-pages */}
      </p>
    </main>
  );
}
