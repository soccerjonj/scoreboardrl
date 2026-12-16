/**
 * Keeps long-open apps current. An app on the home screen can stay open for days,
 * and coming back to it doesn't load anything, so it would keep running the
 * version it started with. Each time it's reopened we look for a new version and
 * reload into it, unless that would interrupt something.
 */
export function keepAppUpdated(reload: () => void = () => window.location.reload()): void {
  const sw = navigator.serviceWorker;
  if (!sw) return;

  let installed = !!sw.controller;
  let outdated = false;
  let openedAt = Date.now();

  const busy = () =>
    window.location.pathname === "/log-game" ||
    !!document.querySelector('[role="dialog"], [role="alertdialog"]') ||
    !!document.activeElement?.matches("input, textarea, select, [contenteditable]");
  const reloadIfReady = () => { if (outdated && !busy()) reload(); };

  sw.addEventListener("controllerchange", () => {
    // The very first install isn't an update.
    if (!installed) { installed = true; return; }
    outdated = true;
    // Only right after opening; otherwise wait until they next leave or return.
    if (Date.now() - openedAt < 10_000) reloadIfReady();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      openedAt = Date.now();
      if (!outdated) void sw.getRegistration().then((r) => r?.update()).catch(() => { /* offline */ });
    }
    reloadIfReady();
  });
}
