/** Pure helpers: resolve the public site URL and whether search engines may index it. */
export type SiteEnv = Partial<
  Record<"NEXT_PUBLIC_SITE_URL" | "VERCEL_PROJECT_PRODUCTION_URL" | "VERCEL_ENV", string>
>;

export type SiteUrlSource = "explicit" | "vercel" | "fallback";

function normalize(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  return withScheme.replace(/\/+$/, "");
}

export function resolveSiteUrl(env: SiteEnv): { url: string; source: SiteUrlSource } {
  const explicit = normalize(env.NEXT_PUBLIC_SITE_URL);
  if (explicit) return { url: explicit, source: "explicit" };
  const vercel = normalize(env.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercel) return { url: vercel, source: "vercel" };
  return { url: "http://localhost:3000", source: "fallback" };
}

export function isIndexable(env: SiteEnv): boolean {
  const { source } = resolveSiteUrl(env);
  if (source === "fallback") return false;
  if (source === "vercel" && env.VERCEL_ENV !== undefined && env.VERCEL_ENV !== "production") return false;
  return true;
}
