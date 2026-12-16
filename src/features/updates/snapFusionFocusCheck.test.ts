import { expect, it, vi } from "vitest";
import {
  checkUpdatesOnFocus,
  SNAP_UPDATE_INTERVAL_MS,
  FOCUS_UPDATE_CHECK_MIN_GAP_MS,
} from "./snapFusionFocusCheck";
import { createUpdates } from "./updates";

it("checks on focus and visibility, at most once a minute, until stopped", () => {
  let clock = 0;
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  const check = vi.fn();
  const stop = checkUpdatesOnFocus(check, win, doc, () => clock);

  win.dispatchEvent(new Event("focus"));
  expect(check).not.toHaveBeenCalled(); // the startup check just ran

  clock += FOCUS_UPDATE_CHECK_MIN_GAP_MS;
  win.dispatchEvent(new Event("focus"));
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(check).toHaveBeenCalledOnce();

  clock += FOCUS_UPDATE_CHECK_MIN_GAP_MS;
  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(check).toHaveBeenCalledOnce();
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(check).toHaveBeenCalledTimes(2);

  stop();
  clock += FOCUS_UPDATE_CHECK_MIN_GAP_MS;
  win.dispatchEvent(new Event("focus"));
  expect(check).toHaveBeenCalledTimes(2);
});

it("checks again after five minutes and stops when the app closes", async () => {
  vi.useFakeTimers();
  const check = vi.fn(async () => null);
  const updates = createUpdates(
    { desktop: true, check, relaunch: vi.fn() },
    undefined,
    SNAP_UPDATE_INTERVAL_MS,
  );
  try {
    await vi.advanceTimersByTimeAsync(299_999);
    expect(check).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(2);
    updates.dispose();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(check).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
