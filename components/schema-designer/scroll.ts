/**
 * Scrolls one scroller (and nothing above it) so `el` shows: `nearest` moves it the least, `start` puts it at the
 * top. Unlike `scrollIntoView`, the window and overflow-hidden ancestors never move. Smooth only when motion is OK.
 */
export function scrollWithin(el: Element, scroller: Element | null, block: "nearest" | "start" = "nearest") {
  if (!scroller) return;
  const box = scroller.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  let delta = 0;
  if (block === "start") delta = r.top - box.top;
  else if (r.top < box.top) delta = r.top - box.top;
  else if (r.bottom > box.bottom) delta = Math.min(r.bottom - box.bottom, r.top - box.top);
  if (Math.abs(delta) < 1) return;
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollBy({ top: delta, behavior: smooth ? "smooth" : "auto" });
}

/** The Inspector's scroller: the desktop rail's body, or the small-screen Tables panel. */
export const inspectorScroller = (el: Element) => el.closest("#sd-inspector-body, #sd-tables-panel");
