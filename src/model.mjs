export const events = {
  direct_message: ['messages', 'Direct message'],
  channel_message: ['messages', 'Channel message'],
  mention: ['messages', 'Mention'],
  announcement: ['messages', 'Announcement'],
  pr_opened: ['github', 'Pull request opened'],
  pr_ready: ['github', 'Ready for review'],
  pr_merged: ['github', 'Pull request merged'],
  pr_closed: ['github', 'Pull request closed'],
  push: ['github', 'Repository push'],
  meeting: ['calls', 'Meeting invitation'],
  call: ['calls', 'Incoming call'],
  eod_report: ['reports', 'End-of-day report'],
};

export function mobileEvent(row) {
  return Object.hasOwn(events, row.type) && !row.board && !row.ticket;
}

export function meetingNotices(rooms, uid, readIds) {
  return rooms
    .filter((m) => m.host !== uid)
    .map((m) => ({
      id: 'meeting-' + m.id,
      meeting: m.id,
      type: m.instant ? 'call' : 'meeting',
      title: m.title,
      body: m.instant ? 'Call invitation' : 'You were invited to a scheduled meeting.',
      at: m.created || m.start,
      read: readIds.includes(m.id),
    }));
}

export function localDay(value) {
  const date = new Date(value);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export const timeOf = (value) =>
  new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const dateOf = (value) =>
  new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const initials = (name) =>
  (name || 'Monexus')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

export function dayLabel(value, now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (localDay(value) === localDay(now)) return 'Today';
  if (localDay(value) === localDay(yesterday)) return 'Yesterday';
  return new Date(value).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function safeUrl(value) {
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol)) return url.href;
  } catch {
    /* A resource may have been removed. */
  }
  return '';
}

export function calendarFile(meeting) {
  const escape = (value) =>
    String(value)
      .replaceAll('\\', '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replaceAll(',', '\\,')
      .replaceAll(';', '\\;');
  const stamp = (value) =>
    new Date(value)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const rows = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Monexus//Mobile//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + escape(meeting.id) + '@monexus',
    'DTSTAMP:' + stamp(meeting.created || meeting.start),
    'DTSTART:' + stamp(meeting.start),
    'DTEND:' + stamp(meeting.end),
    'SUMMARY:' + escape(meeting.title),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const encoder = new TextEncoder();
  return (
    rows
      .map((row) => {
        let line = '',
          length = 0;
        for (const char of row) {
          const size = encoder.encode(char).length;
          if (length + size > 75) {
            line += '\r\n ';
            length = 1;
          }
          line += char;
          length += size;
        }
        return line;
      })
      .join('\r\n') + '\r\n'
  );
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
