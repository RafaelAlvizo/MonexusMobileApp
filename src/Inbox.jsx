import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronRight,
  GitMerge,
  GitPullRequest,
  Github,
  Hash,
  AtSign,
  MessageCircle,
  Megaphone,
  PhoneIncoming,
  CalendarDays,
  FileText,
  ListFilter,
  Check,
  CircleDot,
  GitCommitHorizontal,
} from 'lucide-react';
import { dayLabel, timeOf, events, mobileEvent, meetingNotices } from './model.mjs';
import { Empty, ErrorBox, Header, Loading, Sheet, Tile, go, useStream } from './ui.jsx';

const icons = {
  direct_message: MessageCircle,
  mention: AtSign,
  announcement: Megaphone,
  channel_message: Hash,
  call: PhoneIncoming,
  meeting: CalendarDays,
  eod_report: FileText,
  pr_merged: GitMerge,
  push: GitCommitHorizontal,
};
const tones = { messages: 'green', github: 'violet', calls: 'apricot', reports: 'blue' };
const filters = [
  ['All activity', 'all'],
  ['Messages', 'messages'],
  ['GitHub', 'github'],
  ['Calls', 'calls'],
  ['EOD', 'reports'],
];

export function SignalArt() {
  return (
    <div className="signal-art" aria-hidden="true">
      <i className="ring r1" />
      <i className="ring r2" />
      <i className="ring r3" />
      <i className="ring r4" />
      <b className="spark s1" />
      <b className="spark s2" />
      <span className="bell-core">
        <Bell size={28} strokeWidth={1.65} />
      </span>
    </div>
  );
}
function inboxTitle(item, channels) {
  if (item.title !== 'Channel activity') return item.title;
  const name = channels.find((c) => c.id === item.channel)?.display;
  return name || events[item.type][1];
}
export default function Inbox({ api, rooms, channels, routeId, notify, roomState, openSettings }) {
  const [count, setCount] = useState(50),
    [filter, setFilter] = useState('all'),
    [unreadOnly, setUnreadOnly] = useState(false);
  const [options, setOptions] = useState(false),
    [detail, setDetail] = useState(null),
    [busy, setBusy] = useState(false);
  const readKey = 'monexus-mobile:meeting-read:' + api.me.id;
  const [seen, setSeen] = useState(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(readKey));
      return Array.isArray(ids) && !api.demo ? ids : [];
    } catch {
      return [];
    }
  });
  const stream = useStream((cb, fail) => api.inbox(count, cb, fail), [api, count]);
  const records = useMemo(
    () =>
      [...stream.items.filter(mobileEvent), ...meetingNotices(rooms, api.me.id, seen)].sort(
        (a, b) => b.at - a.at,
      ),
    [stream.items, rooms, seen, api],
  );
  const unread = records.filter((row) => !row.read).length;
  const visible = records.filter(
    (row) => (!unreadOnly || !row.read) && (filter === 'all' || events[row.type][0] === filter),
  );
  function readMeetings(ids) {
    setSeen((old) => {
      const next = [...new Set([...old, ...ids])];
      if (!api.demo) localStorage.setItem(readKey, JSON.stringify(next));
      return next;
    });
  }
  async function read(item) {
    if (item.read) return;
    if (item.meeting) readMeetings([item.meeting]);
    else await api.command('inbox.read', { id: item.id });
  }
  function open(item) {
    read(item).catch((e) => notify(e.message));
    if (item.meeting) go('meetings/' + item.meeting);
    else if (item.channel) go('chats/' + item.channel);
    else if (item.eodDay) go('eod/' + item.eodDay);
    else setDetail(item);
  }
  useEffect(() => {
    if (!routeId || !/^[\w-]{1,250}$/.test(routeId)) return;
    let active = true;
    api
      .notice(routeId)
      .then((item) => {
        if (!active) return;
        if (item && mobileEvent(item)) {
          setDetail(item);
          if (!item.read)
            api.command('inbox.read', { id: routeId }).catch((e) => notify(e.message));
        } else notify('This notification is unavailable.');
      })
      .catch((e) => active && notify(e.message));
    return () => {
      active = false;
    };
  }, [api, routeId]);
  async function markVisible() {
    setBusy(true);
    try {
      const items = visible.filter((x) => !x.read);
      readMeetings(items.filter((x) => x.meeting).map((x) => x.meeting));
      for (let i = 0; i < items.length; i += 12)
        await Promise.all(
          items
            .slice(i, i + 12)
            .filter((x) => !x.meeting)
            .map(read),
        );
      setOptions(false);
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  const groups = Map.groupBy
    ? Map.groupBy(visible, (n) => dayLabel(n.at))
    : visible.reduce((map, n) => {
        const day = dayLabel(n.at);
        if (!map.has(day)) map.set(day, []);
        map.get(day).push(n);
        return map;
      }, new Map());
  return (
    <>
      <Header
        title="Inbox"
        sub={new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
      >
        <button className="icon-btn" aria-label="Inbox options" onClick={() => setOptions(true)}>
          <ListFilter size={20} />
        </button>
      </Header>
      <section className="summary">
        <div className="summary-copy">
          <span className="summary-label">
            <span className="pulse-dot" /> Activity overview
          </span>
          <h2>
            {stream.loading && !records.length ? (
              'Checking inbox'
            ) : unread ? (
              <>
                {unread}
                {stream.items.length >= count ? '+' : ''} unread
              </>
            ) : (
              'All caught up'
            )}
          </h2>
          <button onClick={() => setUnreadOnly(!unreadOnly)}>
            {unreadOnly ? 'Show all activity' : 'Review unread'}
            <ChevronRight size={15} />
          </button>
        </div>
        <SignalArt />
      </section>
      <div className="filter-scroll" aria-label="Notification category">
        {filters.map(([label, value]) => (
          <button
            className={'chip ' + (filter === value ? 'active' : '')}
            key={value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {value === 'github' && <Github size={14} />} {label}
          </button>
        ))}
      </div>
      {unreadOnly && (
        <button className="text-btn" onClick={() => setUnreadOnly(false)}>
          <CircleDot size={14} /> Unread only · Clear
        </button>
      )}
      <ErrorBox error={stream.error} retry={stream.retry} />
      <ErrorBox error={roomState.error} retry={roomState.retry} />
      {stream.loading && <Loading />}
      {[...groups].map(([label, items]) => (
        <section className="day-group" key={label}>
          <div className="section-label">
            <h2>{label}</h2>
            <span className="rule" />
          </div>
          <div className="notice-list">
            {items.map((n) => (
              <button
                key={n.id}
                className={'notice ' + (!n.read ? 'unread' : '')}
                onClick={() => open(n)}
              >
                <Tile icon={icons[n.type] || GitPullRequest} tone={tones[events[n.type][0]]} />
                <span className="notice-text">
                  <span className="notice-meta">{events[n.type][1]}</span>
                  <strong>{inboxTitle(n, channels)}</strong>
                  <span className="notice-body">{n.body}</span>
                </span>
                <span className="notice-end">
                  <time>{timeOf(n.at)}</time>
                  {!n.read && <i aria-label="Unread" />}
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {!visible.length && !stream.loading && !stream.error && (
        <Empty
          icon={CheckCheck}
          title={unreadOnly ? 'You’re all caught up' : 'No activity here yet'}
          text={
            unreadOnly
              ? 'New unread activity will appear here.'
              : 'Your workspace updates appear here.'
          }
        />
      )}
      {stream.items.length >= count && (
        <button className="secondary more" onClick={() => setCount((c) => c + 50)}>
          Load earlier activity
        </button>
      )}
      {options && (
        <Sheet title="Inbox options" close={() => setOptions(false)}>
          <button
            className="sheet-action"
            onClick={() => {
              setOptions(false);
              openSettings();
            }}
          >
            <Bell /> Phone alerts
          </button>
          <button
            className="sheet-action"
            onClick={() => {
              setUnreadOnly(!unreadOnly);
              setOptions(false);
            }}
          >
            <CircleDot /> Show unread only {unreadOnly && <Check />}
          </button>
          <button
            className="sheet-action"
            disabled={busy || !visible.some((x) => !x.read)}
            onClick={markVisible}
          >
            <CheckCheck /> Mark displayed activity as read
          </button>
        </Sheet>
      )}
      {detail && (
        <Sheet
          title={events[detail.type][1]}
          close={() => {
            setDetail(null);
            if (routeId) go('inbox');
          }}
        >
          <div className="detail">
            <Tile
              icon={icons[detail.type] || GitPullRequest}
              tone={tones[events[detail.type][0]]}
            />
            <h3>{detail.title}</h3>
            <small>{new Date(detail.at).toLocaleString()}</small>
            <p>{detail.body}</p>
          </div>
        </Sheet>
      )}
    </>
  );
}
