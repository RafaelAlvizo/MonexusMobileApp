import { isGithubUpdate, localDay } from './model.mjs';

export function previewWorkspace() {
  const now = Date.now(),
    minute = 60000;
  const me = { id: 'preview-self', name: 'Alex', role: 'member', active: true };
  const people = [
    me,
    { id: 'maya', name: 'Maya Chen' },
    { id: 'sam', name: 'Sam Rivera' },
    { id: 'jo', name: 'Jo Ellis' },
  ];
  const channels = [
    { id: 'studio', name: 'design-studio', kind: 'text' },
    { id: 'team', name: 'team-updates', kind: 'announcement' },
    { id: 'mobile', name: 'mobile', kind: 'text' },
    { id: 'dm-maya', kind: 'direct', name: 'Direct message', users: { [me.id]: true, maya: true } },
  ].map((x) => ({ ...x, permissions: { post: x.id === 'team' ? 'admin' : 'member' } }));
  const meeting = {
    id: 'studio-sync',
    title: 'Design studio sync',
    start: now + 32 * minute,
    end: now + 62 * minute,
    created: now - 47 * minute,
    host: 'jo',
    invited: people.map((p) => p.id),
    instant: false,
  };
  const meetings = [
    meeting,
    {
      ...meeting,
      id: 'planning',
      title: 'Weekly planning',
      start: now + 86400000,
      end: now + 88200000,
      host: me.id,
    },
  ];
  const direct = 'The new handoff notes are ready for a look.';
  const posts = {
    'dm-maya': [
      {
        id: 'msg-01',
        by: 'maya',
        at: now - 45 * minute,
        body: 'Morning! I pulled the latest changes into the handoff.',
      },
      { id: 'msg-02', by: 'maya', at: now - 4 * minute, body: direct },
    ],
    studio: [
      {
        id: 'msg-03',
        by: 'sam',
        at: now - 19 * minute,
        body: 'Could you take a look at the updated navigation, Alex?',
      },
    ],
    team: [
      {
        id: 'msg-04',
        by: 'jo',
        at: now - 86000000,
        body: 'Our next planning session is on the calendar.',
      },
    ],
  };
  let inbox = [
    {
      id: 'n1',
      type: 'direct_message',
      title: 'Maya Chen',
      body: direct,
      channel: 'dm-maya',
      at: now - 4 * minute,
    },
    {
      id: 'n2',
      type: 'pr_merged',
      title: 'Mobile navigation updates',
      body: 'studio / mobile · Pull request #48',
      at: now - 12 * minute,
    },
    {
      id: 'n3',
      type: 'mention',
      title: 'Sam in #design-studio',
      body: posts.studio[0].body,
      at: now - 19 * minute,
      channel: 'studio',
    },
    {
      id: 'n4',
      type: 'announcement',
      title: 'Team updates',
      body: posts.team[0].body,
      at: now - 86000000,
      channel: 'team',
      read: true,
    },
  ];
  const notes = [
    {
      id: 'handoff',
      owner: me.id,
      rev: 1,
      shared: ['maya'],
      title: 'Mobile handoff',
      project: 'Design studio',
      at: now,
      body: 'Navigation\n\nKeep the inbox one tap away from every main screen. Long conversations should open at the newest message.\n\nNext review\n\nWalk through the calendar export on both phones.',
    },
    {
      id: 'sync',
      owner: 'jo',
      rev: 1,
      shared: [me.id],
      title: 'Studio sync notes',
      project: 'Meetings',
      at: now - 86400000,
      body: 'Review current work, share blockers and agree on the next handoff.',
    },
  ];
  const docs = [
    { id: 'guide', kind: 'folder', name: 'Team guides', folder: '' },
    {
      id: 'handbook',
      kind: 'file',
      name: 'Studio handbook.txt',
      file: 'handbook',
      folder: 'guide',
      ready: true,
    },
  ];
  const drive = [
    {
      id: 'brief',
      kind: 'file',
      name: 'Project brief.txt',
      file: 'brief',
      ready: true,
      folder: '',
    },
  ];
  const report = {
    id: me.id,
    author: me.id,
    name: me.name,
    day: localDay(now),
    at: now,
    body: 'Reviewed the new navigation and finished the mobile handoff.',
  };
  let categories = {};
  const listeners = new Map();
  const watch = (key, get, cb) => {
    const notify = () => cb(get());
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(notify);
    notify();
    return () => listeners.get(key)?.delete(notify);
  };
  const update = (key) => listeners.get(key)?.forEach((fn) => fn());
  let activity = [
    { id: 'dm-maya', latest: String(now - 4 * minute) + '_msg-02', unread: true },
    { id: 'studio', latest: String(now - 19 * minute) + '_msg-03', unread: true },
  ];
  return {
    demo: true,
    me,
    inbox: (n, cb) => watch('inbox', () => inbox.filter(isGithubUpdate).slice(0, n), cb),
    notice: async (id) => inbox.find((n) => n.id === id && isGithubUpdate(n)),
    alertCategories: (cb) => watch('categories', () => categories, cb),
    async setAlertCategory(category, enabled) {
      categories = { ...categories, [category]: enabled };
      update('categories');
    },
    meetings: (cb) => watch('meetings', () => meetings, cb),
    members: (cb) => watch('members', () => people, cb),
    activity: (cb) => watch('activity', () => activity, cb),
    messages: (id, n, cb) => watch('chat:' + id, () => (posts[id] || []).slice(-n), cb),
    file: async () =>
      new Blob(['Monexus preview workspace\n\nA sample team document.'], { type: 'text/plain' }),
    async command(action, p = {}) {
      switch (action) {
        case 'inbox.read':
          inbox = inbox.map((n) => (n.id === p.id ? { ...n, read: true } : n));
          update('inbox');
          return true;
        case 'channel.list':
          return [...channels];
        case 'channel.direct': {
          const existing = channels.find((c) => c.kind === 'direct' && c.users[p.target]);
          if (existing) return existing;
          const channel = {
            id: 'dm-' + p.target,
            name: 'Direct message',
            kind: 'direct',
            users: { [me.id]: true, [p.target]: true },
            permissions: { post: 'member' },
          };
          channels.push(channel);
          return channel;
        }
        case 'channel.read':
          activity = activity.map((a) => (a.id === p.channel ? { ...a, unread: false } : a));
          update('activity');
          return true;
        case 'channel.post': {
          const list = (posts[p.channel] ||= []);
          if (!list.some((m) => m.id === p.id))
            list.push({ id: p.id, by: me.id, at: Date.now(), body: p.body });
          update('chat:' + p.channel);
          return p.id;
        }
        case 'notes.list':
          return { items: [...notes], next: null };
        case 'notes.save': {
          const index = notes.findIndex((n) => n.id === p.id);
          const current = notes[index];
          if (current?.owner !== me.id) throw Error('Only the owner can edit this note.');
          if (current.rev !== p.rev) throw Error('This note changed. Refresh before saving.');
          const saved = {
            ...current,
            title: p.title.trim() || 'Untitled note',
            body: p.body,
            rich: p.rich,
            rev: current.rev + 1,
            at: Date.now(),
          };
          notes[index] = saved;
          return saved;
        }
        case 'library.list':
          return {
            items: (p.area === 'docs' ? docs : drive).filter((item) => item.folder === p.folder),
            next: null,
          };
        case 'eod.status':
          return { today: localDay(now) };
        case 'eod.day':
          return { items: p.day === report.day ? [report] : [], next: null };
        default:
          throw Error('This action is unavailable in the preview.');
      }
    },
  };
}
