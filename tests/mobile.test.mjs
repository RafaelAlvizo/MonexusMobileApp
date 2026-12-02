import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { calendarFile, localDay, meetingOnDay, meetingStatus, safeUrl, isGithubUpdate } from '../src/model.mjs';
import { noticeKind, allowsPush, canReadChannel } from '../functions/policy.mjs';
import {
  githubEvents,
  messagePreview,
  messageAlert,
  githubAlert,
  callAlert,
} from '../functions/notification-content.mjs';
import { previewWorkspace } from '../src/preview.mjs';

test('calendar exports retain stable IDs, exact instants and escaped UTF-8 text', () => {
  const room = {
    id: 'meet_1',
    start: Date.UTC(2026, 7, 1, 14),
    end: Date.UTC(2026, 7, 1, 15),
    title: 'Planning, A; B\\C\n' + 'é'.repeat(70),
  };
  const file = calendarFile(room);
  const unfolded = file.replaceAll('\r\n ', '');
  assert.match(file, /UID:meet_1@monexus\r\n/);
  assert.match(file, /DTSTART:20260801T140000Z\r\nDTEND:20260801T150000Z/);
  assert.ok(unfolded.includes('SUMMARY:Planning\\, A\\; B\\\\C\\n' + 'é'.repeat(70)));
  assert.ok(file.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(file.endsWith('END:VCALENDAR\r\n'));
});
test('desktop meetings without a time limit appear on their start day and stay active until ended', () => {
  const start = new Date(2026, 11, 3, 9).getTime();
  const room = { id: 'weekly', start, end: null, title: 'Weekly review', ended: false };
  assert.equal(meetingStatus(room, start - 1), 'Scheduled');
  assert.equal(meetingStatus(room, start), 'In progress');
  assert.equal(meetingOnDay(room, localDay(start)), true);
  assert.equal(meetingOnDay(room, localDay(new Date(2026, 11, 4))), false);
  assert.equal(meetingStatus({ ...room, ended: true }, start), 'Ended');
  assert.equal(meetingStatus({ ...room, end: start + 1000 }, start + 1000), 'Ended');
  assert.equal(meetingStatus({ ...room, cancelled: true }, start - 1), 'Cancelled');
  assert.doesNotMatch(calendarFile(room), /DTEND/);
});

test('each mobile alert category can be muted independently while desktop policy still applies', () => {
  const events = { github: 'pr_opened', messages: 'mention', calls: 'meeting_call', meetings: 'meeting_reminder' };
  for (const muted of Object.keys(events)) {
    for (const [category, type] of Object.entries(events)) {
      assert.equal(allowsPush(type, {}, {}, {}, { [muted]: false }), muted !== category);
      assert.equal(allowsPush(type, {}, { [type]: { banner: false } }, {}, { [category]: true }), false);
    }
  }
});

test('only GitHub updates enter the inbox and its detail routes', async () => {
  for (const type of Object.keys(githubEvents)) assert.equal(isGithubUpdate({ type }), true);
  for (const row of [
    { type: 'mention', channel: 'team' },
    { type: 'push', board: 'b' },
    ...['direct_message', 'channel_message', 'announcement', 'call', 'meeting', 'eod_report'].map(
      (type) => ({ type }),
    ),
    { type: 'constructor' },
  ])
    assert.equal(isGithubUpdate(row), false);
  const api = previewWorkspace();
  let visible;
  const off = api.inbox(1, (items) => {
    visible = items;
  });
  assert.equal(visible[0].type, 'pr_merged');
  await api.command('inbox.read', { id: visible[0].id });
  assert.equal(visible[0].read, true);
  assert.equal(await api.notice('n1'), undefined);
  off();
});
test('editing a note preserves its sharing and rejects stale or view-only writes', async () => {
  const api = previewWorkspace();
  const {
    items: [owned, shared],
  } = await api.command('notes.list');
  const saved = await api.command('notes.save', { ...owned, body: 'Updated handoff' });
  assert.equal((await api.command('notes.list')).items[0].body, 'Updated handoff');
  assert.deepEqual(saved.shared, owned.shared);
  assert.equal(saved.project, owned.project);
  assert.equal(saved.rev, owned.rev + 1);
  await assert.rejects(api.command('notes.save', owned), /changed/);
  await assert.rejects(api.command('notes.save', shared), /owner/);
});
test('previews handle different message contents and fit on the phone', () => {
  assert.equal(messagePreview({ body: 'Hello\nthere' }), 'Hello there');
  assert.equal(messagePreview({ body: 'Old text', deleted: true }), 'Message deleted');
  assert.equal(messagePreview({ hasMedia: true }), 'Sent an attachment');
  assert.equal(messagePreview({ links: ['https://example.org'] }), 'https://example.org');
  const preview = messagePreview({ body: '📱'.repeat(5000) });
  assert.equal([...preview].length, 180);
  assert.ok(preview.endsWith('…'));
});
test('detailed pushes check current channel access, including direct membership for admins', () => {
  const member = { active: true, id: 'me', role: 'member' };
  const dm = { kind: 'direct', users: { me: true } };
  assert.equal(canReadChannel(dm, member), true);
  assert.equal(canReadChannel(dm, { ...member, id: 'other', role: 'admin' }), false);
  assert.equal(canReadChannel({ kind: 'text' }, member), false);
  assert.equal(canReadChannel({ everyone: true }, member), true);
  assert.equal(canReadChannel(dm, { ...member, active: false }), false);
  assert.equal(canReadChannel(null, member), false);
});
test('push respects eligible desktop events, personal preferences and member overrides', () => {
  assert.equal(noticeKind({ type: 'direct_message', channel: 'dm' }), 'messages');
  assert.equal(noticeKind({ type: 'pr_ready' }), 'github');
  assert.equal(noticeKind({ type: 'mention', board: 'private' }), null);
  assert.equal(noticeKind({ type: 'push', read: true }), null);
  assert.equal(noticeKind({ type: 'eod_report' }), null);
  assert.equal(allowsPush('push', {}, { push: { banner: false } }), false);
  assert.equal(
    allowsPush('push', {}, { push: { banner: false } }, { push: { banner: true } }),
    true,
  );
  assert.equal(allowsPush('push', { events: { push: { banner: false } } }), false);
  assert.equal(allowsPush('call', { presence: 'Do Not Disturb' }), false);
  assert.equal(allowsPush('call', { presence: 'Offline' }), false);
});
test('document links allow only HTTP and HTTPS', () => {
  assert.equal(safeUrl('https://example.org/guide'), 'https://example.org/guide');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('file:///private'), '');
});
test('worker shows event details only for the bound account and opens the associated route', async () => {
  const worker = await readFile(new URL('../worker.js', import.meta.url), 'utf8');
  const handlers = {},
    shown = [],
    opened = [];
  const root = 'https://example.test/MonexusMobileApp/';
  const self = {
    registration: { scope: root, showNotification: (...args) => shown.push(args) },
    clients: { matchAll: async () => [], openWindow: (url) => opened.push(url) },
    addEventListener: (name, handler) => {
      handlers[name] = handler;
    },
  };
  vm.runInNewContext(worker, { self, URL, __SHELL_FILES__: [], pushOwner: async () => 'me' });
  async function dispatch(type, extra) {
    let completion;
    handlers[type]({
      ...extra,
      waitUntil: (p) => {
        completion = p;
      },
    });
    await completion;
  }
  const payload = {
    kind: 'messages',
    target: 'dm_test',
    tag: 'msg1',
    ...messageAlert({ kind: 'direct' }, { body: 'See you at noon' }, 'Maya', 'direct_message'),
    recipient: 'me',
  };
  const push = (data) => dispatch('push', { data: { json: () => ({ data }) } });
  await push({ ...payload, recipient: 'old-user' });
  assert.equal(shown.length, 0);
  await push(payload);
  assert.equal(shown[0][0], 'Maya · Direct message');
  assert.equal(shown[0][1].body, 'See you at noon');
  await dispatch('notificationclick', { notification: { close() {}, data: shown[0][1].data } });
  assert.equal(opened[0], root + '#/chats/dm_test');
  await dispatch('notificationclick', {
    notification: { close() {}, data: { kind: 'call', target: 'https://elsewhere.test' } },
  });
  assert.equal(opened[1], root + '#/inbox');
  for (const [kind, details, title, body, route] of [
    [
      'messages',
      messageAlert({ name: 'studio' }, { body: 'Review my draft?' }, 'Sam', 'mention'),
      'Sam mentioned you in #studio',
      'Review my draft?',
      'chats',
    ],
    [
      'github',
      githubAlert({ type: 'pr_opened', title: 'studio/mobile #48', body: 'New navigation' }),
      'Pull request opened · studio/mobile #48',
      'New navigation',
      'inbox',
    ],
    ['meeting', { title: 'Weekly sync', body: 'Meeting invitation' }, 'Weekly sync', 'Meeting invitation', 'meetings'],
    [
      'call',
      callAlert({ title: 'Design review' }, 'Jo'),
      'Jo is calling',
      'Design review',
      'meetings',
    ],
  ]) {
    await push({ ...payload, ...details, kind });
    const [heading, options] = shown.at(-1);
    assert.equal(heading, title);
    assert.equal(options.body, body);
    await dispatch('notificationclick', { notification: { close() {}, data: options.data } });
    assert.equal(opened.at(-1), root + '#/' + route + '/dm_test');
  }
  await push({ kind: 'messages', target: 'dm_test', recipient: 'me' });
  assert.equal(shown.at(-1)[0], 'New Monexus message');
});
