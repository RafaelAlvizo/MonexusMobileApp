import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { noticeKind, allowsPush } from './policy.mjs';

initializeApp();
const db = getFirestore();
const opts = { region: 'us-central1', maxInstances: 10 };
const devices = db.collection('mobilePushDevices');
const member = (uid) => db.collection('members').doc(uid);

export const mobileDevice = onCall(opts, async (request) => {
  const uid = request.auth?.uid;
  if (!uid || !request.auth.token.email_verified)
    throw new HttpsError('unauthenticated', 'Sign in with a verified account.');
  const { token, enabled } = request.data || {};
  if (
    typeof enabled !== 'boolean' ||
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_:\-\.]{32,4096}$/.test(token)
  )
    throw new HttpsError('invalid-argument', 'Invalid device registration.');
  const key = createHash('sha256').update(token).digest('hex');
  const ref = devices.doc(key);
  await db.runTransaction(async (tx) => {
    const [person, old] = await Promise.all([tx.get(member(uid)), tx.get(ref)]);
    if (!enabled) {
      if (old.data()?.uid === uid) tx.delete(ref);
      return;
    }
    if (person.data()?.active !== true)
      throw new HttpsError('permission-denied', 'Workspace approval required.');
    tx.set(ref, { token, uid, updated: FieldValue.serverTimestamp() });
  });
  return { enabled };
});

async function deliver(uid, type, data, expires) {
  const user = member(uid);
  const [person, prefs, devicesForUser, defaults, override] = await Promise.all([
    user.get(),
    user.collection('private').doc('settings').get(),
    devices.where('uid', '==', uid).get(),
    db.doc('config/delivery').get(),
    user.collection('private').doc('policy').get(),
  ]);
  if (!person.data()?.active || !allowsPush(type, prefs.data(), defaults.data(), override.data()))
    return;
  for (let start = 0; start < devicesForUser.size; start += 500) {
    const ttl = Math.floor((expires - Date.now()) / 1000);
    if (ttl <= 0) return;
    const batch = devicesForUser.docs.slice(start, start + 500);
    const result = await getMessaging().sendEachForMulticast({
      tokens: batch.map((d) => d.get('token')),
      data: { ...data, recipient: uid },
      webpush: { headers: { TTL: String(ttl), Urgency: data.kind === 'call' ? 'high' : 'normal' } },
    });
    let transientFailure = false;
    await Promise.all(
      result.responses.map(async (response, index) => {
        if (response.success) return;
        if (
          [
            'messaging/registration-token-not-registered',
            'messaging/invalid-registration-token',
          ].includes(response.error?.code)
        ) {
          // A concurrent login can replace ownership while a multicast is in flight.
          const previous = batch[index];
          await db.runTransaction(async (tx) => {
            const latest = await tx.get(previous.ref);
            if (latest.updateTime?.isEqual(previous.updateTime)) tx.delete(previous.ref);
          });
        } else transientFailure = true;
      }),
    );
    if (transientFailure) throw Error('Mobile push delivery requires a retry.');
  }
}

export const mobileInboxPush = onDocumentCreated(
  { ...opts, document: 'members/{uid}/inbox/{id}', retry: true },
  async (event) => {
    const notice = (await event.data.ref.get()).data();
    const kind = noticeKind(notice);
    if (!kind || notice.at + 3600000 <= Date.now()) return;
    await deliver(
      event.params.uid,
      notice.type,
      {
        kind,
        target: notice.channel || event.params.id,
        tag: 'inbox-' + event.params.id,
      },
      notice.at + 3600000,
    );
  },
);

export const mobileCallPush = onDocumentCreated(
  { ...opts, document: 'meetings/{id}', retry: true },
  async (event) => {
    const room = (await event.data.ref.get()).data();
    if (!room?.instant || room.ended || !Array.isArray(room.invited)) return;
    const expires = Math.min(room.end, room.start + 60000);
    if (expires <= Date.now()) return;
    const recipients = [...new Set(room.invited)].filter((uid) => uid !== room.host);
    const data = { kind: 'call', target: event.params.id, tag: 'call-' + event.params.id };
    for (let i = 0; i < recipients.length; i += 12)
      await Promise.all(
        recipients.slice(i, i + 12).map((uid) => deliver(uid, 'call', data, expires)),
      );
  },
);
