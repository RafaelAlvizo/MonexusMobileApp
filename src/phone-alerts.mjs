// iPadOS can identify itself as a Mac when Safari requests desktop sites.
export function installedPhone(browser = navigator, media = matchMedia) {
  const installed = browser.standalone === true || media('(display-mode: standalone)').matches;
  const mobile =
    browser.userAgentData?.mobile ||
    /Android|iPhone|iPad|iPod/i.test(browser.userAgent) ||
    (browser.platform === 'MacIntel' && browser.maxTouchPoints > 1);
  return Boolean(installed && mobile);
}

export function serverKeyBytes(value) {
  if (typeof value !== 'string' || !/^[\w-]{87}$/.test(value))
    throw Error('Monexus could not load its phone alert settings.');
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='), (c) =>
    c.charCodeAt(0),
  );
  if (bytes[0] !== 4 || bytes.length !== 65)
    throw Error('Monexus returned an invalid phone alert configuration.');
  return bytes;
}

export function subscribeFromTap(prepared) {
  if (!installedPhone())
    throw Error('Open Monexus from your phone’s Home Screen to enable alerts.');
  if (!prepared) throw Error('Wait for phone alert settings to load, then try again.');
  // Safari requires the subscription request to run directly in the tap handler.
  return prepared.registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: prepared.key,
  });
}
