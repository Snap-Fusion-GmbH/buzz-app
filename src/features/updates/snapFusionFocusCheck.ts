/**
 * Snap Fusion: check the update feed when the window regains focus, so a
 * published release shows its Update button right away. Throttled so that
 * switching windows does not hammer the feed. Kept in its own file to keep
 * the patch to upstream's updates.ts at two lines.
 */
export const FOCUS_UPDATE_CHECK_MIN_GAP_MS = 60 * 1000;

export function checkUpdatesOnFocus(
  check: () => unknown,
  target:
    | Pick<Window, "addEventListener" | "removeEventListener">
    | undefined = typeof window === "undefined" ? undefined : window,
  doc:
    | Pick<
        Document,
        "addEventListener" | "removeEventListener" | "visibilityState"
      >
    | undefined = typeof document === "undefined" ? undefined : document,
  now: () => number = Date.now,
): () => void {
  if (!target || !doc) return () => {};
  let last = now();
  const onFocus = () => {
    if (now() - last < FOCUS_UPDATE_CHECK_MIN_GAP_MS) return;
    last = now();
    void check();
  };
  const onVisible = () => {
    if (doc.visibilityState === "visible") onFocus();
  };
  target.addEventListener("focus", onFocus);
  doc.addEventListener("visibilitychange", onVisible);
  return () => {
    target.removeEventListener("focus", onFocus);
    doc.removeEventListener("visibilitychange", onVisible);
  };
}
