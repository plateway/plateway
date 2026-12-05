/**
 * Keeps an installed copy of the app up to date. A new version is fetched in the background; this
 * loads it as soon as it is ready, and looks for one each time the app comes back to the front.
 */
export function keepUpToDate() {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // The first install also takes control of the page. That is not an update.
  let controlled = !!sw.controller;
  let stale = false;
  let timer: number | undefined;

  const reloadWhenIdle = () => {
    if (!stale) return;
    // Do not throw away a form or a sheet being checked. Try again once it is closed.
    if (document.querySelector('dialog[open]')) {
      timer ??= window.setInterval(reloadWhenIdle, 3000);
      return;
    }
    window.clearInterval(timer);
    window.location.reload();
  };

  sw.addEventListener('controllerchange', () => {
    if (!controlled) {
      controlled = true;
      return;
    }
    stale = true;
    reloadWhenIdle();
  });

  const check = () => {
    reloadWhenIdle();
    sw.getRegistration()
      .then((r) => r?.update())
      .catch(() => {});
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  window.addEventListener('pageshow', check);
}
