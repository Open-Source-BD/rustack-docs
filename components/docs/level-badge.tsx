import { t } from "@/lib/i18n";
import type { Level, Locale } from "@/lib/site";
import { cn } from "@/lib/expressive/utils";

/** Color-paired level chips. The text carries the meaning; color only reinforces it. */
const styles: Record<Level, string> = {
  beginner: "bg-tertiary-container text-on-tertiary-container",
  intermediate: "bg-secondary-container text-on-secondary-container",
  advanced: "bg-primary-container text-on-primary-container",
};

const bars: Record<Level, number> = { beginner: 1, intermediate: 2, advanced: 3 };

export function LevelBadge({ level, locale, className }: { level: Level; locale: Locale; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-label-medium [--ex-control-height:1.75rem]",
        styles[level],
        className,
      )}
    >
      {/* Signal strength bars: a non-color cue for the level */}
      <span aria-hidden="true" className="flex items-end gap-0.5">
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={cn("w-0.5 rounded-shape-full bg-current", n <= bars[level] ? "opacity-100" : "opacity-30")}
            style={{ height: `${4 + n * 2}px` }}
          />
        ))}
      </span>
      {t(locale).levels[level]}
    </span>
  );
}
