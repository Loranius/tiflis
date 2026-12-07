/** The portal's own (retired) service worker, as opposed to any other on the origin. */
export function isPortalWorker(registration: ServiceWorkerRegistration): boolean {
  const scriptUrl = registration.active?.scriptURL
    || registration.waiting?.scriptURL
    || registration.installing?.scriptURL
    || '';
  if (!scriptUrl) return false;

  const expected = new URL('./sw.js', document.baseURI).href;
  return scriptUrl === expected || new URL(scriptUrl).pathname.endsWith('/tiflis/sw.js');
}
