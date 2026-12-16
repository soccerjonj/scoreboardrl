import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepAppUpdated } from "./appUpdate";

const update = vi.fn(async () => {});
let sw: EventTarget & { controller: unknown; getRegistration: () => Promise<{ update: typeof update }> };
const visibility = (state: string) => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  vi.useFakeTimers();
  update.mockClear();
  sw = Object.assign(new EventTarget(), { controller: {} as unknown, getRegistration: async () => ({ update }) });
  Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
  window.history.pushState({}, "", "/dashboard");
});
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

it("looks for a new version when the app is reopened, and loads it", async () => {
  const reload = vi.fn();
  keepAppUpdated(reload);
  vi.advanceTimersByTime(60_000);
  visibility("visible");
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  sw.dispatchEvent(new Event("controllerchange"));
  expect(reload).toHaveBeenCalledTimes(1);
});

it("never interrupts logging a game", () => {
  const reload = vi.fn();
  keepAppUpdated(reload);
  window.history.pushState({}, "", "/log-game");
  sw.dispatchEvent(new Event("controllerchange"));
  visibility("hidden");
  expect(reload).not.toHaveBeenCalled();
  window.history.pushState({}, "", "/dashboard");
  visibility("visible");
  expect(reload).toHaveBeenCalled();
});

it("doesn't reload on the first visit", () => {
  sw.controller = null;
  const reload = vi.fn();
  keepAppUpdated(reload);
  sw.dispatchEvent(new Event("controllerchange"));
  expect(reload).not.toHaveBeenCalled();
});
