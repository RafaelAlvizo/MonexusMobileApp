import { githubEvents } from './notification-content.mjs';

export const phoneCategories = {
  github: 'GitHub updates',
  messages: 'Chats and mentions',
  meetings: 'Scheduled meeting invitations',
  calls: 'Incoming calls',
};

const messageTypes = new Set(['direct_message', 'channel_message', 'announcement', 'mention']);

export function noticeKind(notice) {
  if (!notice || notice.board || notice.ticket || notice.read) return null;
  if (notice.channel && messageTypes.has(notice.type)) return 'messages';
  if (!notice.channel && Object.hasOwn(githubEvents, notice.type)) return 'github';
  return null;
}

export function canReadChannel(channel, person) {
  if (!person.active || !channel) return false;
  const included = channel.users?.[person.id] === true;
  if (channel.kind === 'direct') return included;
  return included || channel.everyone === true || ['admin', 'owner'].includes(person.role);
}

export function allowsPush(type, prefs = {}, defaults = {}, overrides = {}, categories = {}) {
  const category = type === 'meeting_call' ? 'calls' : type === 'meeting_reminder' ? 'meetings'
    : messageTypes.has(type) ? 'messages' : Object.hasOwn(githubEvents, type) ? 'github' : null;
  if (categories[category] === false) return false;
  if (prefs.banners === false || ['Do Not Disturb', 'Offline'].includes(prefs.presence))
    return false;
  return (
    (overrides[type]?.banner ?? defaults[type]?.banner ?? true) &&
    (prefs.events?.[type]?.banner ?? true)
  );
}
