import React, { useEffect, useState } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  GitMerge,
  GitPullRequest,
  ListFilter,
  Check,
  CircleDot,
  GitCommitHorizontal,
} from 'lucide-react';
import { dayLabel, meetingStatus, timeOf } from './model.mjs';
import { githubEvents } from '../functions/notification-content.mjs';
import { Row, Empty, ErrorBox, Header, Loading, Sheet, Tile, go, useStream } from './ui.jsx';

const icons = {
  pr_merged: GitMerge,
  push: GitCommitHorizontal,
};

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
export default function Inbox({ api, routeId, notify, openSettings, rooms, now }) {
  const [count, setCount] = useState(50),
    [unreadOnly, setUnreadOnly] = useState(false);
  const [options, setOptions] = useState(false),
    [detail, setDetail] = useState(null),
    [busy, setBusy] = useState(false);
  const stream = useStream((cb, fail) => api.inbox(count, cb, fail), [api, count]);
  const scheduled = rooms.filter((room) => !room.instant && meetingStatus(room, now) === 'Scheduled')
    .sort((a, b) => a.start - b.start);
  const next = scheduled[0];
  const records = stream.items;
  const unread = records.filter((row) => !row.read).length;
  const visible = unreadOnly ? records.filter((row) => !row.read) : records;
  async function read(item) {
    if (item.read) return;
    await api.command('inbox.read', { id: item.id });
  }
  function open(item) {
    read(item).catch((e) => notify(e.message));
    setDetail(item);
  }
  useEffect(() => {
    if (!routeId || !/^[\w-]{1,250}$/.test(routeId)) return;
    let active = true;
    api
      .notice(routeId)
      .then((item) => {
        if (!active) return;
        if (item) {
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
      for (let i = 0; i < items.length; i += 12)
        await Promise.all(items.slice(i, i + 12).map(read));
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
      {next && (
        <section className="day-group">
          <div className="section-label">
            <h2>Scheduled meetings ({scheduled.length})</h2>
            <span className="rule" />
            <button className="text-btn" onClick={() => go('meetings')}>View all</button>
          </div>
          <Row icon={CalendarClock} tone="apricot" title={next.title}
            sub={dayLabel(next.start) + ' · ' + timeOf(next.start)}
            click={() => go('meetings/' + next.id)} />
        </section>
      )}
      <section className="summary">
        <div className="summary-copy">
          <span className="summary-label">
            <span className="pulse-dot" /> GitHub updates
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
      {unreadOnly && (
        <button className="text-btn" onClick={() => setUnreadOnly(false)}>
          <CircleDot size={14} /> Unread only · Clear
        </button>
      )}
      <ErrorBox error={stream.error} retry={stream.retry} />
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
                <Tile icon={icons[n.type] || GitPullRequest} tone="violet" />
                <span className="notice-text">
                  <span className="notice-meta">{githubEvents[n.type]}</span>
                  <strong>{n.title}</strong>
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
          title={unreadOnly ? 'You’re all caught up' : 'No GitHub updates yet'}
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
          title={githubEvents[detail.type]}
          close={() => {
            setDetail(null);
            if (routeId) go('inbox');
          }}
        >
          <div className="detail">
            <Tile icon={icons[detail.type] || GitPullRequest} tone="violet" />
            <h3>{detail.title}</h3>
            <small>{new Date(detail.at).toLocaleString()}</small>
            <p>{detail.body}</p>
          </div>
        </Sheet>
      )}
    </>
  );
}
