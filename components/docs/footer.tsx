import { t } from "@/lib/i18n";
import { site, type Locale } from "@/lib/site";
import { Logo } from "./logo";

export function Footer({ locale }: { locale: Locale }) {
  const v = site.versions;
  return (
    <footer className="border-t border-outline-variant/60 bg-surface-container-lowest">
      <div className="mx-auto flex max-w-[96rem] flex-col gap-4 px-6 py-10 text-body-medium text-on-surface-variant sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Logo className="size-6" />
          <p>{t(locale).footer}</p>
        </div>
        <p className="font-mono text-label-medium">
          Rust {v.rust} · Axum {v.axum} · SeaORM {v.seaOrm} · PostgreSQL {v.postgres}
        </p>
      </div>
    </footer>
  );
}
