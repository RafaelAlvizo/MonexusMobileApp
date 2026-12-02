import React, { useEffect, useRef, useState } from 'react';
import {
  Hash,
  MessageCircle,
  Megaphone,
  Search,
  SquarePen,
  Send,
  LockKeyhole,
  Paperclip,
  ChevronRight,
} from 'lucide-react';
import { Header, Sheet, Tile, Person, Empty, ErrorBox, Loading, useStream, go } from './ui.jsx';
import { dayLabel, safeUrl, timeOf, saveBlob } from './model.mjs';
import { messagePreview } from '../functions/notification-content.mjs';

function LatestMessage({ api, channelId }) {
  const { items, loading, error } = useStream(
    (cb, fail) => api.messages(channelId, 1, cb, fail),
    [api, channelId],
  );
  if (loading) return null;
  return (
    <small className="chat-preview">
      {error ? 'Preview unavailable' : items.length ? messagePreview(items[0]) : 'No messages yet'}
    </small>
  );
}

export function Chats({ api, channels, channelState, people, activity, refresh, notify }) {
  const [filter, setFilter] = useState('All'),
    [search, setSearch] = useState(''),
    [compose, setCompose] = useState(false),
    [busy, setBusy] = useState(false);
  const visible = channels.filter(
    (c) =>
      (filter === 'All' || (filter === 'Direct' ? c.kind === 'direct' : c.kind !== 'direct')) &&
      c.display.toLowerCase().includes(search.toLowerCase()),
  );
  const ordered = [...visible].sort(
    (a, b) =>
      (activity[b.id]?.latest || '').localeCompare(activity[a.id]?.latest || '') ||
      a.display.localeCompare(b.display),
  );
  async function start(target) {
    setBusy(true);
    try {
      const ch = await api.command('channel.direct', { target });
      refresh(ch);
      setCompose(false);
      go('chats/' + ch.id);
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header title="Chats" sub="Channels and direct messages">
        <button
          className="icon-btn"
          aria-label="New direct message"
          onClick={() => setCompose(true)}
        >
          <SquarePen size={20} />
        </button>
      </Header>
      <div className="search">
        <Search size={18} />
        <input
          type="search"
          aria-label="Search conversations"
          placeholder="Search conversations"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="filter-scroll">
        {['All', 'Channels', 'Direct'].map((f) => (
          <button
            key={f}
            className={'chip ' + (filter === f ? 'active' : '')}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {f}
          </button>
        ))}
      </div>
      <ErrorBox error={channelState.error} retry={channelState.retry} />
      {channelState.loading && <Loading />}
      <div className="notice-list">
        {ordered.map((c) => (
          <button className="list-row" key={c.id} onClick={() => go('chats/' + c.id)}>
            {c.kind === 'direct' ? (
              <Person name={c.display} />
            ) : (
              <Tile
                icon={c.kind === 'announcement' ? Megaphone : Hash}
                tone={c.kind === 'announcement' ? 'apricot' : 'green'}
              />
            )}
            <span className="row-body">
              <strong>{c.display}</strong>
              <LatestMessage api={api} channelId={c.id} />
            </span>
            {activity[c.id]?.unread ? (
              <i className="unread-dot" aria-label="Unread messages" />
            ) : (
              <ChevronRight size={17} />
            )}
          </button>
        ))}
      </div>
      {!ordered.length && !channelState.loading && !channelState.error && (
        <Empty
          icon={MessageCircle}
          title="No matching conversations"
          text="Start a direct message or try another search."
        />
      )}
      {compose && (
        <Sheet title="New direct message" close={() => setCompose(false)}>
          {people
            .filter((p) => p.id !== api.me.id)
            .map((p) => (
              <button className="list-row" key={p.id} disabled={busy} onClick={() => start(p.id)}>
                <Person name={p.name} />
                <strong>{p.name}</strong>
              </button>
            ))}
          {people.length <= 1 && <Empty title="No available teammates" />}
        </Sheet>
      )}
    </>
  );
}

function Attachments({ api, channel, id, notify }) {
  const [files, setFiles] = useState(null),
    [busy, setBusy] = useState(false);
  async function open(file) {
    setBusy(true);
    try {
      if (file) saveBlob(await api.file(file.id), file.name);
      else
        setFiles(
          (
            await api.command('file.list', {
              scope: { kind: 'channel', container: channel, item: id },
            })
          ).items,
        );
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      {files ? (
        files.length ? (
          files.map((f) => (
            <button className="text-btn" key={f.id} disabled={busy} onClick={() => open(f)}>
              <Paperclip size={14} />
              {f.name}
            </button>
          ))
        ) : (
          <small>Attachment unavailable</small>
        )
      ) : (
        <button className="text-btn" disabled={busy} onClick={() => open()}>
          <Paperclip size={14} />
          View attachments
        </button>
      )}
    </div>
  );
}
export function Thread({ api, channel, people, notify }) {
  const [count, setCount] = useState(50),
    [draft, setDraft] = useState(''),
    [sending, setSending] = useState(false);
  const retry = useRef(null),
    list = useRef(null),
    follow = useRef(true),
    lastRead = useRef('');
  const stream = useStream(
    (cb, fail) => api.messages(channel.id, count, cb, fail),
    [api, channel.id, count],
  );
  const latest = stream.items.at(-1)?.id;
  useEffect(() => {
    function readLatest() {
      if (latest && latest !== lastRead.current && !document.hidden && follow.current) {
        lastRead.current = latest;
        api.command('channel.read', { channel: channel.id, id: latest }).catch((e) => {
          lastRead.current = '';
          notify(e.message);
        });
      }
    }
    if (latest && follow.current && list.current)
      list.current.scrollTop = list.current.scrollHeight;
    readLatest();
    const el = list.current;
    el?.addEventListener('scroll', readLatest);
    document.addEventListener('visibilitychange', readLatest);
    return () => {
      el?.removeEventListener('scroll', readLatest);
      document.removeEventListener('visibilitychange', readLatest);
    };
  }, [latest, api, channel.id]);
  async function send(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    const post =
      retry.current?.body === body ? retry.current : { body, id: 'msg_' + crypto.randomUUID() };
    retry.current = post;
    setSending(true);
    follow.current = true;
    try {
      await api.command('channel.post', { channel: channel.id, ...post });
      setDraft((v) => (v.trim() === body ? '' : v));
      retry.current = null;
    } catch (err) {
      notify(err.message);
    } finally {
      setSending(false);
    }
  }
  const perm = channel.permissions?.post;
  const canPost =
    perm === 'member' || (perm === 'admin' && ['owner', 'admin'].includes(api.me.role));
  return (
    <section className="thread">
      <Header
        title={channel.display}
        sub={channel.kind === 'direct' ? 'Direct message' : 'Channel conversation'}
        back={() => go('chats')}
      />
      <div
        ref={list}
        className="messages"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70;
        }}
      >
        {stream.items.length >= count && (
          <button
            className="secondary more"
            onClick={() => {
              follow.current = false;
              setCount((n) => n + 50);
            }}
          >
            Earlier messages
          </button>
        )}
        <ErrorBox error={stream.error} retry={stream.retry} />
        {stream.loading && <Loading />}
        {stream.items.map((m, i, all) => {
          const own = m.by === api.me.id,
            person = people.find((p) => p.id === m.by)?.name || 'Member';
          const day = dayLabel(m.at);
          return (
            <React.Fragment key={m.id}>
              {(i === 0 || day !== dayLabel(all[i - 1].at)) && (
                <div className="chat-day">{day}</div>
              )}
              <article className={'bubble-wrap ' + (own ? 'mine' : '')}>
                {!own && <Person name={person} />}
                <div>
                  <small>
                    {own ? 'You' : person} · {timeOf(m.at)}
                  </small>
                  <div className="bubble">
                    {m.deleted ? (
                      <em>Message deleted</em>
                    ) : (
                      <>
                        {m.reply && <em>Reply in thread</em>}
                        {m.body}
                        {m.poll?.options?.map((option) => (
                          <div key={option}>· {option}</div>
                        ))}
                        {m.links?.map(
                          (url) =>
                            safeUrl(url) && (
                              <a key={url} target="_blank" rel="noreferrer" href={safeUrl(url)}>
                                {url}
                              </a>
                            ),
                        )}
                        {m.hasMedia && (
                          <Attachments api={api} channel={channel.id} id={m.id} notify={notify} />
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            </React.Fragment>
          );
        })}
        {!stream.loading && !stream.error && !stream.items.length && (
          <Empty icon={MessageCircle} title="No messages yet" text="Start the conversation here." />
        )}
      </div>
      {canPost ? (
        <form className="composer" onSubmit={send}>
          <textarea
            aria-label="Message"
            placeholder="Write a message…"
            rows={1}
            maxLength={8000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button aria-label="Send message" disabled={!draft.trim() || sending}>
            <Send size={19} />
          </button>
        </form>
      ) : (
        <div className="read-only">
          <LockKeyhole size={15} /> This channel is read-only.
        </div>
      )}
    </section>
  );
}
