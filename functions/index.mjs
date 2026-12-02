import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getDatabaseWithUrl } from 'firebase-admin/database';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { phoneSubscription, publicKeyFor, sendPhone } from './web-push.mjs';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { phoneCategories, noticeKind, allowsPush, canReadChannel } from './policy.mjs';
import { callAlert, githubAlert, messageAlert } from './notification-content.mjs';

const app = initializeApp();
const db = getFirestore();
const signingKey = defineSecret('MONEXUS_MOBILE_PUSH_SIGNING_KEY');
const opts = { region: 'us-central1', maxInstances: 10, secrets: [signingKey] };
const devices = db.collection('mobilePushDevices');
const member = (uid) => db.collection('members').doc(uid);

export const mobileDevice = onCall(opts, async (request) => {
  const { action, subscription, id, previousId, token, enabled } = request.data || {};
  if (action === 'publicKey') return { publicKey: publicKeyFor(signingKey.value()) };
  const uid = request.auth?.uid;
  if (!uid || !request.auth.token.email_verified)
    throw new HttpsError('unauthenticated', 'Sign in with a verified account.');

  if (action === 'setCategory') {
    const { category, enabled } = request.data;
    if (!Object.hasOwn(phoneCategories, category) || typeof enabled !== 'boolean')
      throw new HttpsError('invalid-argument', 'Choose a valid alert category.');
    const person = member(uid);
    await db.runTransaction(async (tx) => {
      if ((await tx.get(person)).get('active') !== true)
        throw new HttpsError('permission-denied', 'Workspace approval required.');
      tx.set(person.collection('private').doc('mobileAlerts'), { [category]: enabled }, { merge: true });
    });
    return { enabled };
  }

  // Older clients can still remove an FCM registration when signing out.
  if (enabled === false && typeof token === 'string' && token.length <= 4096) {
    await removeOwned(devices.doc(deviceId(token)), uid);
    return { enabled: false };
  }
  if (action === 'unsubscribe' && validId(id)) {
    await removeOwned(devices.doc(id), uid);
    return { enabled: false };
  }
  if (action === 'test' && validId(id)) {
    const device = devices.doc(id);
    const sub = await db.runTransaction(async (tx) => {
      const [person, saved] = await Promise.all([tx.get(member(uid)), tx.get(device)]);
      if (!person.get('active') || saved.get('uid') !== uid || !saved.get('subscription'))
        throw new HttpsError('permission-denied', 'Enable alerts on this phone first.');
      if ((saved.get('lastTest') || 0) + 30000 > Date.now())
        throw new HttpsError('resource-exhausted', 'Wait 30 seconds before testing again.');
      tx.update(device, { lastTest: Date.now() });
      return saved.get('subscription');
    });
    if (
      !(await sendPhone(
        sub,
        {
          kind: 'test',
          recipient: uid,
          tag: 'monexus-phone-test',
          target: '',
          title: 'Monexus phone alerts are working',
          body: 'This phone can receive your selected alerts.',
        },
        60,
        signingKey.value(),
      ))
    ) {
      await removeOwned(device, uid);
      throw new HttpsError(
        'failed-precondition',
        'This subscription expired. Turn phone alerts off and on again.',
      );
    }
    return { sent: true };
  }

  const sub = action === 'register' && phoneSubscription(subscription);
  if (!sub) throw new HttpsError('invalid-argument', 'Invalid mobile push subscription.');
  const key = deviceId(sub.endpoint);
  const ref = devices.doc(key);
  await db.runTransaction(async (tx) => {
    const oldRef = validId(previousId) && previousId !== key ? devices.doc(previousId) : null;
    const [person, old] = await Promise.all([tx.get(member(uid)), oldRef && tx.get(oldRef)]);
    if (person.get('active') !== true)
      throw new HttpsError('permission-denied', 'Workspace approval required.');
    if (old?.get('uid') === uid) tx.delete(oldRef);
    tx.set(ref, { uid, subscription: sub, updated: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { id: key, enabled: true };
});

const deviceId = (value) => createHash('sha256').update(value).digest('hex');
const validId = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
async function removeOwned(ref, uid) {
  await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (doc.get('uid') === uid) tx.delete(ref);
  });
}

async function deliver(uid, type, expires, buildAlert) {
  const user = member(uid);
  const [person, prefs, devicesForUser, defaults, override, categories] = await Promise.all([
    user.get(),
    user.collection('private').doc('settings').get(),
    devices.where('uid', '==', uid).get(),
    db.doc('config/delivery').get(),
    user.collection('private').doc('policy').get(),
    user.collection('private').doc('mobileAlerts').get(),
  ]);
  if (!person.data()?.active || !allowsPush(type, prefs.data(), defaults.data(), override.data(), categories.data()))
    return;
  if (devicesForUser.empty || expires <= Date.now()) return;
  const data = await buildAlert({ ...person.data(), id: uid });
  if (!data) return;
  for (let start = 0; start < devicesForUser.size; start += 12) {
    const ttl = Math.floor((expires - Date.now()) / 1000);
    if (ttl <= 0) return;
    await Promise.all(
      devicesForUser.docs.slice(start, start + 12).map(async (device) => {
        const subscription = device.get('subscription');
        if (!subscription) return;
        if (await sendPhone(subscription, { ...data, recipient: uid }, ttl, signingKey.value()))
          return;
        await db.runTransaction(async (tx) => {
          const latest = await tx.get(device.ref);
          if (latest.updateTime?.isEqual(device.updateTime)) tx.delete(device.ref);
        });
      }),
    );
  }
}

async function chatDetails(notice, person) {
  const url =
    app.options.databaseURL ||
    'https://' +
      (app.options.projectId || process.env.GCLOUD_PROJECT) +
      '-default-rtdb.firebaseio.com';
  const rt = getDatabaseWithUrl(url);
  const channel = (await rt.ref('channelAccess/' + notice.channel).get()).val();
  if (!canReadChannel(channel, person) || !notice.message) return null;
  const post = (await rt.ref('messages/' + notice.channel + '/' + notice.message).get()).val();
  if (!post) return null;
  const sender = post.by && (await member(post.by).get()).get('name');
  return messageAlert(channel, post, sender, notice.type);
}

export const mobileInboxPush = onDocumentCreated(
  { ...opts, document: 'members/{uid}/inbox/{id}', retry: true },
  async (event) => {
    const notice = (await event.data.ref.get()).data();
    const kind = noticeKind(notice);
    if (!kind || notice.at + 3600000 <= Date.now()) return;
    await deliver(event.params.uid, notice.type, notice.at + 3600000, async (person) => {
      const details = kind === 'messages' ? await chatDetails(notice, person) : githubAlert(notice);
      return (
        details && {
          ...details,
          kind,
          target: notice.channel || event.params.id,
          tag: 'inbox-' + event.params.id,
        }
      );
    });
  },
);

export const mobileCallPush = onDocumentCreated(
  { ...opts, document: 'meetings/{id}', retry: true },
  async (event) => {
    const room = (await event.data.ref.get()).data();
    if (!room || room.cancelled || room.ended || !Array.isArray(room.invited)) return;
    const expires = room.instant
      ? Math.min(room.end ?? Infinity, room.start + 60000)
      : Math.min(room.start, room.created + 3600000);
    if (expires <= Date.now()) return;
    const recipients = [...new Set(room.invited)].filter(
      (uid) => uid !== room.host && !room.removed?.includes(uid),
    );
    const hostName = room.host && (await member(room.host).get()).get('name');
    const data = {
      ...(room.instant ? callAlert(room, hostName) : {
        title: room.title, body: (hostName || 'A teammate') + ' invited you to a scheduled meeting.',
      }),
      kind: room.instant ? 'call' : 'meeting',
      target: event.params.id,
      tag: (room.instant ? 'call-' : 'meeting-') + event.params.id,
    };
    for (let i = 0; i < recipients.length; i += 12)
      await Promise.all(
        recipients.slice(i, i + 12).map((uid) => deliver(uid, room.instant ? 'meeting_call' : 'meeting_reminder', expires, () => data)),
      );
  },
);
