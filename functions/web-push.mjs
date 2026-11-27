import { createECDH, ECDH } from 'node:crypto';

function approvedEndpoint(url) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash)
    return false;
  const host = url.hostname;
  if (host === 'fcm.googleapis.com') return /^\/(?:fcm\/send|wp)\/[\w:-]+$/.test(url.pathname);
  return (
    (host === 'web.push.apple.com' ||
      host.endsWith('.push.apple.com') ||
      host === 'updates.push.services.mozilla.com' ||
      host.endsWith('.notify.windows.com')) &&
    url.pathname.length > 1
  );
}

export function phoneSubscription(input) {
  if (typeof input?.endpoint !== 'string' || input.endpoint.length > 4096) return null;
  try {
    const url = new URL(input.endpoint);
    const { p256dh, auth } = input.keys || {};
    if (
      !approvedEndpoint(url) ||
      !/^[A-Za-z0-9_-]{87}=?$/.test(p256dh) ||
      !/^[A-Za-z0-9_-]{22}(?:==)?$/.test(auth)
    )
      return null;
    const point = Buffer.from(p256dh, 'base64url');
    if (point[0] !== 4 || point.length !== 65 || Buffer.from(auth, 'base64url').length !== 16)
      return null;
    ECDH.convertKey(point, 'prime256v1');
    return { endpoint: url.href, keys: { p256dh, auth } };
  } catch {
    return null;
  }
}

export function publicKeyFor(privateKey) {
  const key = createECDH('prime256v1');
  key.setPrivateKey(Buffer.from(privateKey.trim(), 'base64url'));
  return key.getPublicKey().toString('base64url');
}

export async function sendPhone(subscription, data, ttl, privateKey) {
  const valid = phoneSubscription(subscription);
  if (!valid) return false;
  const { default: webpush } = await import('web-push');
  try {
    await webpush.sendNotification(valid, JSON.stringify({ data }), {
      TTL: ttl,
      urgency: data.kind === 'call' ? 'high' : 'normal',
      timeout: 8000,
      vapidDetails: {
        subject: 'https://monexus-mobile-app.vercel.app/',
        publicKey: publicKeyFor(privateKey),
        privateKey: privateKey.trim(),
      },
    });
    return true;
  } catch (error) {
    if ([404, 410].includes(error.statusCode)) return false;
    // Provider exceptions can include the subscription URL and authorization header.
    throw Error('Push provider delivery failed (' + (Number(error.statusCode) || 'network') + ').');
  }
}
