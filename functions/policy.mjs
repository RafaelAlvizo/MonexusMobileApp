const messageTypes = new Set(['direct_message', 'channel_message', 'announcement', 'mention']);
const gitTypes = new Set(['pr_opened', 'pr_ready', 'pr_merged', 'pr_closed', 'push']);

export function noticeKind(notice) {
  if (!notice || notice.board || notice.ticket || notice.read) return null;
  if (notice.channel && messageTypes.has(notice.type)) return 'messages';
  if (gitTypes.has(notice.type)) return 'github';
  return null;
}

export function allowsPush(type, prefs = {}, defaults = {}, overrides = {}) {
  if (prefs.banners === false || ['Do Not Disturb', 'Offline'].includes(prefs.presence))
    return false;
  return (
    (overrides[type]?.banner ?? defaults[type]?.banner ?? true) &&
    (prefs.events?.[type]?.banner ?? true)
  );
}
