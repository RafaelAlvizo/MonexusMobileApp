import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { phoneSubscription, publicKeyFor } from '../functions/web-push.mjs';
import { installedPhone, serverKeyBytes, subscribeFromTap } from '../src/phone-alerts.mjs';

test('opt-in is available only in an installed mobile app, including iPad desktop mode', () => {
  const phone = { userAgent: 'Android', platform: 'Linux', maxTouchPoints: 5 };
  const desktop = { userAgent: 'Linux Chrome', platform: 'Linux', maxTouchPoints: 0 };
  const iPad = {
    userAgent: 'Macintosh',
    standalone: true,
    platform: 'MacIntel',
    maxTouchPoints: 5,
  };
  assert.equal(
    installedPhone(phone, () => ({ matches: true })),
    true,
  );
  assert.equal(
    installedPhone(phone, () => ({ matches: false })),
    false,
  );
  assert.equal(
    installedPhone(desktop, () => ({ matches: true })),
    false,
  );
  assert.equal(
    installedPhone(iPad, () => ({ matches: false })),
    true,
  );
});

test('the phone subscribes during the user gesture using the public half of the server key', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const media = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userAgent: 'iPhone', standalone: true },
    });
    Object.defineProperty(globalThis, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: true }),
    });
    const signer = createECDH('prime256v1');
    signer.generateKeys();
    const key = serverKeyBytes(publicKeyFor(signer.getPrivateKey().toString('base64url')));
    assert.deepEqual(Buffer.from(key), signer.getPublicKey());
    let called = false;
    const subscription = subscribeFromTap({
      key,
      registration: {
        pushManager: {
          subscribe(options) {
            called = true;
            assert.equal(options.applicationServerKey, key);
            assert.equal(options.userVisibleOnly, true);
            return Promise.resolve('phone');
          },
        },
      },
    });
    assert.equal(called, true);
    assert.equal(await subscription, 'phone');
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
    if (media) Object.defineProperty(globalThis, 'matchMedia', media);
    else delete globalThis.matchMedia;
  }
});

test('registration accepts valid mobile provider subscriptions and rejects other destinations', () => {
  const key = createECDH('prime256v1');
  key.generateKeys();
  const keys = {
    p256dh: key.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
  for (const endpoint of [
    'https://web.push.apple.com/a',
    'https://fcm.googleapis.com/fcm/send/a:b',
    'https://updates.push.services.mozilla.com/wpush/v2/a',
  ]) {
    assert.deepEqual(phoneSubscription({ endpoint, keys }), { endpoint, keys });
  }
  for (const endpoint of [
    'https://example.org/send/x',
    'https://web.push.apple.com.example.org/x',
    'http://web.push.apple.com/x',
    'https://fcm.googleapis.com/other',
    'https://web.push.apple.com:8080/send',
  ]) {
    assert.equal(phoneSubscription({ endpoint, keys }), null);
  }
  assert.equal(
    phoneSubscription({ endpoint: 'https://web.push.apple.com/a', keys: { ...keys, auth: 'bad' } }),
    null,
  );
});
