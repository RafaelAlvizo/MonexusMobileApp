import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  connectAuthEmulator,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  connectFirestoreEmulator,
} from 'firebase/firestore';
import {
  getDatabase,
  ref,
  onValue,
  query as rtQuery,
  limitToLast,
  orderByChild,
  connectDatabaseEmulator,
} from 'firebase/database';
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'firebase/functions';
import { events, mobileEvent } from './model.mjs';
import { pushOwner } from './device-binding.mjs';
import { installedPhone, serverKeyBytes, subscribeFromTap } from './phone-alerts.mjs';

const env = import.meta.env;
const project = env.VITE_FIREBASE_PROJECT_ID;
export const configured = Boolean(
  project &&
  env.VITE_FIREBASE_API_KEY &&
  env.VITE_FIREBASE_APP_ID &&
  env.VITE_FIREBASE_MESSAGING_SENDER_ID,
);
const app =
  configured &&
  initializeApp({
    projectId: project,
    apiKey: env.VITE_FIREBASE_API_KEY,
    appId: env.VITE_FIREBASE_APP_ID,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    authDomain: project + '.firebaseapp.com',
    databaseURL:
      env.VITE_FIREBASE_DATABASE_URL || 'https://' + project + '-default-rtdb.firebaseio.com',
  });
const auth = app && getAuth(app);
const db = app && getFirestore(app);
const fn = app && getFunctions(app, 'us-central1');
const local = import.meta.env.DEV && env.VITE_USE_EMULATORS === '1' && project === 'demo-monexus';
if (local) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectDatabaseEmulator(getDatabase(app), '127.0.0.1', 9000);
  connectFunctionsEmulator(fn, '127.0.0.1', 5001);
}
const command = async (action, p = {}) =>
  (await httpsCallable(fn, 'workspace')({ action, p })).data;
const rows = (q, update, fail) =>
  onSnapshot(q, (snap) => update(snap.docs.map((d) => ({ ...d.data(), id: d.id }))), fail);

export function watchLogin(change) {
  return auth ? onAuthStateChanged(auth, change) : (change(null), () => {});
}
export async function login(email, password) {
  if (!configured)
    throw Error(
      'Workspace sign-in needs the Firebase web configuration. The app preview is available below.',
    );
  await signInWithEmailAndPassword(auth, email.trim(), password);
}
export function watchMember(uid, update, fail) {
  return onSnapshot(
    doc(db, 'members', uid),
    (snap) => update(snap.exists() ? { ...snap.data(), id: uid } : null),
    fail,
  );
}
export const signout = () => signOut(auth);
const subscriptionKey = 'monexus-mobile:push';
const deviceKey = subscriptionKey + ':id';
const deviceCall = async (data) =>
  (await httpsCallable(fn, 'mobileDevice', { timeout: 15000 })(data)).data;

export function pushEnabled(uid) {
  return (
    installedPhone() &&
    localStorage.getItem(subscriptionKey) === uid &&
    Boolean(localStorage.getItem(deviceKey)) &&
    globalThis.Notification?.permission === 'granted'
  );
}

export async function preparePush() {
  if (!installedPhone())
    throw Error('Open Monexus from your phone’s Home Screen to enable alerts.');
  if (!window.isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window))
    throw Error(
      'This installation needs a browser with Web Push support. On iPhone, use iOS 16.4 or later.',
    );
  if (globalThis.Notification?.permission === 'denied')
    throw Error('Allow notifications for Monexus in your phone settings, then reopen the app.');
  const [{ publicKey }, registered] = await Promise.all([
    deviceCall({ action: 'publicKey' }),
    navigator.serviceWorker.register('./sw.js'),
  ]);
  const deadline = AbortSignal.timeout(15000);
  const registration = registered.active
    ? registered
    : await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) =>
          deadline.addEventListener(
            'abort',
            () => reject(Error('Monexus is still updating. Reopen it and try again.')),
            { once: true },
          ),
        ),
      ]);
  const key = serverKeyBytes(publicKey);
  const previous = await registration.pushManager.getSubscription();
  const previousKey = previous?.options?.applicationServerKey;
  if (previousKey && !new Uint8Array(previousKey).every((byte, i) => key[i] === byte)) {
    await previous.unsubscribe();
    return { registration, key, current: null };
  }
  return { registration, key, current: previous };
}

let lastChange = Promise.resolve();
function serialize(change) {
  const next = lastChange.then(change);
  lastChange = next.catch(() => {});
  return next;
}
async function rememberPhone(uid, subscription) {
  if (auth.currentUser?.uid !== uid) throw Error('Sign in again to enable phone alerts.');
  const { id } = await deviceCall({
    action: 'register',
    subscription: subscription.toJSON(),
    previousId: localStorage.getItem(deviceKey),
  });
  if (auth.currentUser?.uid !== uid) {
    await deviceCall({ action: 'unsubscribe', id }).catch(() => {});
    return;
  }
  await pushOwner(uid);
  localStorage.setItem(subscriptionKey, uid);
  localStorage.setItem(deviceKey, id);
  const legacy = localStorage.getItem(subscriptionKey + ':token');
  if (legacy) {
    localStorage.removeItem(subscriptionKey + ':token');
    deviceCall({ token: legacy, enabled: false }).catch(() => {});
  }
}

export async function syncPush(uid) {
  if (!pushEnabled(uid)) return;
  const prepared = await preparePush();
  if (!prepared.current) {
    localStorage.removeItem(deviceKey);
    return;
  }
  await serialize(async () => {
    if (pushEnabled(uid)) await rememberPhone(uid, prepared.current);
  });
}

export async function setPush(uid, enabled, prepared) {
  if (enabled) {
    let sub;
    try {
      sub = await subscribeFromTap(prepared);
    } catch (e) {
      if (e.name === 'NotAllowedError')
        throw Error('Allow Monexus notifications in your phone settings and try again.');
      throw e;
    }
    await serialize(() => rememberPhone(uid, sub));
    return;
  }
  await serialize(async () => {
    if (localStorage.getItem(subscriptionKey) !== uid) return;
    await pushOwner(null);
    const id = localStorage.getItem(deviceKey),
      legacy = localStorage.getItem(subscriptionKey + ':token');
    for (const key of [subscriptionKey, deviceKey, subscriptionKey + ':token'])
      localStorage.removeItem(key);
    const release = async () => {
      const registration = await navigator.serviceWorker?.getRegistration();
      const sub = await registration?.pushManager?.getSubscription();
      await sub?.unsubscribe();
      for (const n of (await registration?.getNotifications?.()) || []) n.close();
    };
    await Promise.race([
      Promise.allSettled([
        id && deviceCall({ action: 'unsubscribe', id }),
        legacy && deviceCall({ token: legacy, enabled: false }),
        release(),
      ]),
      new Promise((resolve) => setTimeout(resolve, 4500)),
    ]);
  });
}

export async function testPush(uid) {
  if (!pushEnabled(uid)) throw Error('Enable phone alerts first.');
  await deviceCall({ action: 'test', id: localStorage.getItem(deviceKey) });
}

export function liveWorkspace(me) {
  const uid = me.id;
  return {
    me,
    demo: false,
    command,
    inbox(n, cb, fail) {
      let revision = 0,
        active = true;
      // The desktop callable resolves message previews under current channel access.
      async function refresh() {
        const version = ++revision;
        const items = [];
        let cursor = null;
        try {
          do {
            const page = await command('inbox.list', { cursor });
            if (!active || version !== revision) return;
            items.push(...page.items.filter(mobileEvent));
            cursor = page.next;
          } while (items.length < n && cursor);
          cb(items.slice(0, n));
        } catch (error) {
          if (active && version === revision) fail(error);
        }
      }
      const off = onSnapshot(
        query(collection(db, 'members', uid, 'inbox'), orderBy('at', 'desc'), limit(n)),
        refresh,
        (error) => {
          ++revision;
          fail(error);
        },
      );
      const wake = () => {
        if (!document.hidden) refresh();
      };
      document.addEventListener('visibilitychange', wake);
      return () => {
        active = false;
        off();
        document.removeEventListener('visibilitychange', wake);
      };
    },
    async notice(id) {
      const notice = (await getDoc(doc(db, 'members', uid, 'inbox', id))).data();
      return notice && mobileEvent(notice) && events[notice.type][0] === 'github' ? notice : null;
    },
    meetings: (cb, fail) =>
      rows(query(collection(db, 'meetings'), where('invited', 'array-contains', uid)), cb, fail),
    members: (cb, fail) =>
      rows(
        query(collection(db, 'members'), where('active', '==', true)),
        (list) => cb(list.map(({ id, name }) => ({ id, name }))),
        fail,
      ),
    activity: (cb, fail) => rows(collection(db, 'members', uid, 'conversationActivity'), cb, fail),
    messages(channel, count, cb, fail) {
      return onValue(
        rtQuery(
          ref(getDatabase(app), 'messages/' + channel),
          orderByChild('at'),
          limitToLast(count),
        ),
        (snap) => {
          const list = [];
          snap.forEach((child) => {
            list.push({ ...child.val(), id: child.key });
          });
          cb(list);
        },
        fail,
      );
    },
    async file(id, signal) {
      const chunks = [];
      let offset = 0,
        total;
      do {
        if (auth.currentUser?.uid !== uid) throw Error('Sign in again to download this file.');
        const url = new URL(
          local
            ? 'http://127.0.0.1:5001/demo-monexus/us-central1/fileDownload'
            : 'https://us-central1-' + project + '.cloudfunctions.net/fileDownload',
        );
        url.search = new URLSearchParams({ id, offset });
        const response = await fetch(url, {
          headers: { Authorization: 'Bearer ' + (await auth.currentUser.getIdToken()) },
          cache: 'no-store',
          signal,
        });
        if (!response.ok) throw Error('This file is unavailable or your access has changed.');
        const blob = await response.blob();
        chunks.push(blob);
        if (response.status !== 206 && offset === 0) break;
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
          response.headers.get('Content-Range') || '',
        );
        if (
          !range ||
          !blob.size ||
          +range[1] !== offset ||
          +range[2] !== offset + blob.size - 1 ||
          (total && total !== +range[3])
        )
          throw Error('Incomplete file download.');
        total = +range[3];
        offset += blob.size;
      } while (offset < total);
      return new Blob(chunks, { type: 'application/octet-stream' });
    },
  };
}
