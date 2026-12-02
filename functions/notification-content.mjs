export const githubEvents = {
  pr_opened: 'Pull request opened',
  pr_ready: 'Ready for review',
  pr_merged: 'Pull request merged',
  pr_closed: 'Pull request closed',
  push: 'Repository push',
};

function excerpt(value, limit) {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  const chars = Array.from(text);
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : text;
}

export function messagePreview(post) {
  if (post.deleted) return 'Message deleted';
  return (
    excerpt(post.body, 180) ||
    (post.hasMedia && 'Sent an attachment') ||
    excerpt(post.links?.[0], 180) ||
    (post.poll ? 'Sent a poll' : 'Sent a message')
  );
}

export function messageAlert(channel, post, sender, type) {
  const name = excerpt(sender, 58) || 'Workspace member';
  const room = excerpt(channel.name, 52).replace(/^#+/, '') || 'channel';
  const title =
    channel.kind === 'direct'
      ? name + ' · Direct message'
      : type === 'mention'
        ? name + ' mentioned you in #' + room
        : name + ' in #' + room;
  return { title, body: messagePreview(post) };
}

export function githubAlert(notice) {
  const action = githubEvents[notice.type];
  const subject = excerpt(notice.title, 100);
  return {
    title: subject ? action + ' · ' + subject : action,
    body: excerpt(notice.body, 180) || 'Open this GitHub update in Monexus.',
  };
}

export function callAlert(room, hostName) {
  return {
    title: (excerpt(hostName, 58) || 'A workspace member') + ' is calling',
    body: excerpt(room.title, 120) || 'Incoming workspace call',
  };
}
