import { cn } from "@/lib/expressive/utils";

/** Original mark: a gear-cog "R" on a rounded tile. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <path
        d="M11 23V9h6.2a4.3 4.3 0 0 1 1.3 8.4L22 23h-3.3l-3.2-5.3H14V23zm3-8.1h3a1.6 1.6 0 1 0 0-3.2h-3z"
        className="fill-on-primary"
      />
      <circle cx="24.5" cy="8.5" r="2.5" className="fill-tertiary-container" />
    </svg>
  );
}
