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
export const pushReady = Boolean(env.VITE_FIREBASE_VAPID_KEY);
const subscriptionKey = 'monexus-mobile:push';
export function pushEnabled(uid) {
  return (
    localStorage.getItem(subscriptionKey) === uid &&
    globalThis.Notification?.permission === 'granted'
  );
}

let lastPushChange = Promise.resolve();
export function setPush(uid, enabled) {
  // Request permission during the tap, then serialize changes to this installation.
  const ask =
    enabled &&
    pushReady &&
    import.meta.env.PROD &&
    globalThis.Notification?.permission === 'default'
      ? Notification.requestPermission()
      : Promise.resolve(globalThis.Notification?.permission);
  const change = lastPushChange.then(() => changePush(uid, enabled, ask));
  lastPushChange = change.catch(() => {});
  return change;
}
async function changePush(uid, enabled, permission) {
  if (!enabled && localStorage.getItem(subscriptionKey) !== uid) return;
  if (enabled) {
    if (
      !('Notification' in window) ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    )
      throw Error('Install Monexus on your Home Screen and open it there to enable phone alerts.');
    if (!pushReady || !import.meta.env.PROD)
      throw Error('Phone alerts need a deployed build with the workspace web push key.');
    if ((await permission) !== 'granted')
      throw Error('Allow notifications for Monexus in your phone settings.');
    if (auth.currentUser?.uid !== uid) throw Error('Sign in again to enable phone alerts.');
  }
  if (!enabled) {
    // Clear the worker binding first so sign-out also takes effect offline.
    await pushOwner(null);
    const oldToken = localStorage.getItem(subscriptionKey + ':token');
    localStorage.removeItem(subscriptionKey);
    localStorage.removeItem(subscriptionKey + ':token');
    const revoke = async () => {
      const { getMessaging, deleteToken } = await import('firebase/messaging');
      await deleteToken(getMessaging(app));
    };
    const remove = httpsCallable(fn, 'mobileDevice', { timeout: 4000 })({
      token: oldToken,
      enabled: false,
    });
    const closeShown = async () => {
      const registration = await navigator.serviceWorker?.getRegistration();
      for (const notification of (await registration?.getNotifications?.()) || [])
        notification.close();
    };
    await Promise.race([
      Promise.allSettled([remove, revoke(), closeShown()]),
      new Promise((resolve) => setTimeout(resolve, 4500)),
    ]);
    return;
  }
  const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) throw Error('This browser does not support phone alerts.');
  const messaging = getMessaging(app);
  const registration = await navigator.serviceWorker.getRegistration(
    new URL('./', document.baseURI),
  );
  if (!registration) throw Error('The app is still installing. Reopen it and try again.');
  await navigator.serviceWorker.ready;
  const token = await getToken(messaging, {
    vapidKey: env.VITE_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  });
  await httpsCallable(fn, 'mobileDevice')({ token, enabled: true });
  await pushOwner(uid);
  const oldToken = localStorage.getItem(subscriptionKey + ':token');
  if (oldToken && token !== oldToken)
    httpsCallable(fn, 'mobileDevice')({ token: oldToken, enabled: false }).catch(() => {});
  localStorage.setItem(subscriptionKey, uid);
  localStorage.setItem(subscriptionKey + ':token', token);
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
