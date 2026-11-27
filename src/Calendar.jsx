import React, { useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  PhoneIncoming,
  Users,
  Video,
} from 'lucide-react';
import { Header, Empty, ErrorBox, Loading, Row, Sheet, Tile, go } from './ui.jsx';
import { calendarFile, dateOf, dayLabel, localDay, saveBlob, timeOf } from './model.mjs';

function status(m, now) {
  return m.ended || m.end <= now ? 'Ended' : m.start <= now ? 'In progress' : 'Scheduled';
}
function AddCalendar({ meeting, close }) {
  const compact = (time) =>
    new Date(time)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const google = new URL('https://calendar.google.com/calendar/render');
  google.search = new URLSearchParams({
    action: 'TEMPLATE',
    text: meeting.title,
    dates: compact(meeting.start) + '/' + compact(meeting.end),
  });
  return (
    <Sheet title="Add to calendar" close={close}>
      <p className="muted">Save “{meeting.title}” in your calendar.</p>
      <button
        className="sheet-action"
        onClick={() => {
          saveBlob(
            new Blob([calendarFile(meeting)], { type: 'text/calendar;charset=utf-8' }),
            'monexus-meeting.ics',
          );
          close();
        }}
      >
        <Download /> Open calendar file (.ics)
      </button>
      <a className="sheet-action" href={google.href} target="_blank" rel="noreferrer">
        <CalendarDays /> Open in Google Calendar
      </a>
    </Sheet>
  );
}
export default function Calendar({ rooms, roomState, roomId, people, section, now }) {
  const [day, setDay] = useState(() => localDay(Date.now()));
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [past, setPast] = useState(false),
    [exporting, setExporting] = useState(false);
  const agenda = section === 'meetings';
  const selected = rooms.find((m) => m.id === roomId);
  if (roomId)
    return (
      <>
        <Header title="Meeting details" back={() => go('meetings')} />
        <ErrorBox error={roomState.error} retry={roomState.retry} />
        {roomState.loading ? (
          <Loading />
        ) : !selected ? (
          <Empty
            icon={CalendarDays}
            title="Meeting unavailable"
            text="This invitation may have changed."
          />
        ) : (
          <div className="meeting-card">
            <Tile icon={selected.instant ? PhoneIncoming : Video} />
            <p className="kicker">{status(selected, now)}</p>
            <h2>{selected.title}</h2>
            <p>
              <CalendarDays />
              {new Date(selected.start).toLocaleDateString(undefined, { dateStyle: 'full' })}
            </p>
            <p>
              <Clock3 />
              {timeOf(selected.start)} – {timeOf(selected.end)} ·{' '}
              {Math.round((selected.end - selected.start) / 60000)} min
            </p>
            <p>
              <Users /> {selected.invited?.length || 1} invited · Hosted by{' '}
              {people.find((p) => p.id === selected.host)?.name || 'a teammate'}
            </p>
            {!selected.instant && (
              <button className="primary" onClick={() => setExporting(true)}>
                <CalendarPlus size={18} />
                Add to calendar
              </button>
            )}
            {selected.instant && <p className="muted">Open Monexus Desktop to join the call.</p>}
            {exporting && <AddCalendar meeting={selected} close={() => setExporting(false)} />}
          </div>
        )}
      </>
    );
  const inDay = (m, key) => localDay(m.start) <= key && localDay(m.end - 1) >= key;
  const filtered = rooms
    .filter((m) =>
      agenda ? (past ? status(m, now) === 'Ended' : status(m, now) !== 'Ended') : inDay(m, day),
    )
    .sort((a, b) => (past && agenda ? b.start - a.start : a.start - b.start));
  const offset = (month.getDay() + 6) % 7,
    days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  function moveMonth(step) {
    const next = new Date(month.getFullYear(), month.getMonth() + step, 1);
    setMonth(next);
    setDay(localDay(next));
  }
  return (
    <>
      <Header title={agenda ? 'Meetings' : 'Calendar'} sub="Your workspace schedule" />
      <div className="segmented">
        {[
          ['Calendar', 'calendar'],
          ['Meetings', 'meetings'],
        ].map(([label, path]) => (
          <button
            key={path}
            aria-pressed={section === path}
            className={section === path ? 'selected' : ''}
            onClick={() => go(path)}
          >
            {label}
          </button>
        ))}
      </div>
      {!agenda && (
        <div className="month">
          <div className="month-head">
            <h2>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
            <div>
              <button
                className="icon-btn"
                aria-label="Previous month"
                onClick={() => moveMonth(-1)}
              >
                <ChevronLeft />
              </button>
              <button className="icon-btn" aria-label="Next month" onClick={() => moveMonth(1)}>
                <ChevronRight />
              </button>
            </div>
          </div>
          <div className="month-grid">
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((x) => (
              <small key={x}>{x}</small>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <i key={'blank' + i} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const key = localDay(new Date(month.getFullYear(), month.getMonth(), i + 1)),
                has = rooms.some((m) => inDay(m, key));
              return (
                <button
                  key={key}
                  aria-label={key + (has ? ', meetings scheduled' : '')}
                  aria-pressed={day === key}
                  className={
                    (day === key ? 'selected ' : '') + (key === localDay(now) ? 'current' : '')
                  }
                  onClick={() => setDay(key)}
                >
                  {i + 1}
                  {has && <i />}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {agenda && (
        <div className="filter-scroll">
          {['Upcoming', 'Past'].map((label, i) => (
            <button
              key={label}
              className={'chip ' + (past === Boolean(i) ? 'active' : '')}
              onClick={() => setPast(Boolean(i))}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="section-label">
        <h2>
          {agenda
            ? past
              ? 'Past meetings'
              : 'Upcoming meetings'
            : dayLabel(new Date(day + 'T12:00:00'))}
        </h2>
        <span className="rule" />
      </div>
      <ErrorBox error={roomState.error} retry={roomState.retry} />
      {roomState.loading && <Loading />}
      <div className="notice-list">
        {filtered.map((m) => (
          <Row
            key={m.id}
            icon={m.instant ? PhoneIncoming : CalendarClock}
            tone="apricot"
            title={m.title}
            sub={dateOf(m.start) + ' · ' + timeOf(m.start) + ' · ' + status(m, now)}
            click={() => go('meetings/' + m.id)}
          />
        ))}
      </div>
      {!roomState.loading && !roomState.error && !filtered.length && (
        <Empty
          icon={CalendarDays}
          title="No meetings scheduled"
          text={
            agenda
              ? 'Your meeting invitations appear here.'
              : 'Your calendar is clear for this day.'
          }
        />
      )}
    </>
  );
}
