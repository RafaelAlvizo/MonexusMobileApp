import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { calendarFile, safeUrl, mobileEvent, meetingNotices } from '../src/model.mjs';
import { noticeKind, allowsPush } from '../functions/policy.mjs';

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
test('workspace events exclude board mentions and unknown sources', () => {
  assert.equal(mobileEvent({ type: 'mention', channel: 'team' }), true);
  for (const row of [
    { type: 'mention', board: 'b' },
    { type: 'assignment' },
    { type: 'constructor' },
  ])
    assert.equal(mobileEvent(row), false);
  const list = meetingNotices(
    [
      { id: 'self', host: 'a' },
      { id: 'other', host: 'b', instant: true },
    ],
    'a',
    ['other'],
  );
  assert.equal(list.length, 1);
  assert.equal(list[0].read, true);
  assert.equal(list[0].type, 'call');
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
test('worker binds alerts to the current account, conceals content and opens scoped destinations', async () => {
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
    body: 'Private text',
    recipient: 'me',
  };
  const push = (data) => dispatch('push', { data: { json: () => ({ data }) } });
  await push({ ...payload, recipient: 'old-user' });
  assert.equal(shown.length, 0);
  await push(payload);
  assert.equal(shown[0][0], 'New Monexus message');
  assert.ok(!JSON.stringify(shown).includes('Private text'));
  await dispatch('notificationclick', { notification: { close() {}, data: shown[0][1].data } });
  assert.equal(opened[0], root + '#/chats/dm_test');
  await dispatch('notificationclick', {
    notification: { close() {}, data: { kind: 'call', target: 'https://elsewhere.test' } },
  });
  assert.equal(opened[1], root + '#/inbox');
});
