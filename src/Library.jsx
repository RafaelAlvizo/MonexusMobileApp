import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  NotebookPen,
  Folder,
  FolderOpen,
  FileText,
  ClipboardList,
  Link2,
  HardDrive,
  FileDown,
  Download,
} from 'lucide-react';
import {
  Header,
  Empty,
  Row,
  Sheet,
  Tile,
  ErrorBox,
  Loading,
  PageEnd,
  go,
  usePaged,
} from './ui.jsx';
import { dateOf, safeUrl, saveBlob } from './model.mjs';
import NoteEditor from './NoteEditor.jsx';

const areas = [
  ['notes', NotebookPen, 'Notes', 'Personal and shared notes', 'green'],
  ['docs', BookOpen, 'Documentation', 'Guides and reference material', 'blue'],
  ['drive', HardDrive, 'Drive', 'Workspace files and folders', 'violet'],
  ['eod', ClipboardList, 'EOD', 'End-of-day reports', 'apricot'],
];
export function Library() {
  return (
    <>
      <Header title="Workspace" sub="Your notes, files and daily reports" />
      <div className="notice-list">
        {areas.map(([id, icon, title, sub, tone]) => (
          <Row key={id} icon={icon} title={title} sub={sub} tone={tone} click={() => go(id)} />
        ))}
      </div>
    </>
  );
}
export function Notes({ api, notify }) {
  const page = usePaged(api, 'notes.list', {}),
    [note, select] = useState(null),
    [editing, setEditing] = useState(false);
  return (
    <>
      <Header title="Notes" back={() => go('library')} />
      <div className="notice-list">
        {page.items.map((n) => (
          <Row
            key={n.id}
            icon={NotebookPen}
            title={n.title || 'Untitled note'}
            sub={(n.project ? n.project + ' · ' : '') + dateOf(n.at)}
            click={() => select(n)}
          />
        ))}
      </div>
      <PageEnd page={page} />
      {!page.items.length && !page.loading && !page.error && (
        <Empty
          icon={NotebookPen}
          title="No notes yet"
          text="Your personal notes and notes shared with you appear here."
        />
      )}
      {note && editing ? (
        <NoteEditor
          api={api}
          note={note}
          close={() => setEditing(false)}
          saved={(updated) => {
            page.replaceItem(updated);
            select(updated);
            setEditing(false);
            notify('Note saved.');
          }}
        />
      ) : (
        note && (
          <Sheet title={note.title} close={() => select(null)}>
            <div className="detail">
              <small>
                {note.project} {note.project && '·'} {dateOf(note.at)}
              </small>
              <p>{note.body || 'This note is empty.'}</p>
              {note.owner === api.me.id && (
                <button className="primary" onClick={() => setEditing(true)}>
                  Edit note
                </button>
              )}
            </div>
          </Sheet>
        )
      )}
    </>
  );
}
export function Files({ api, area, notify }) {
  const [folders, setFolders] = useState([]),
    [file, select] = useState(null),
    [busy, setBusy] = useState(false);
  const download = useRef(null);
  const folder = folders.at(-1);
  const page = usePaged(api, 'library.list', { area, folder: folder?.id || '' });
  useEffect(() => () => download.current?.abort(), []);
  const label = area === 'docs' ? 'Documentation' : 'Drive';
  function close() {
    download.current?.abort();
    select(null);
    setBusy(false);
  }
  async function save() {
    const controller = new AbortController();
    download.current = controller;
    setBusy(true);
    try {
      const blob = await api.file(file.file, controller.signal);
      if (!controller.signal.aborted) saveBlob(blob, file.name);
    } catch (e) {
      if (!controller.signal.aborted) notify(e.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <>
      <Header
        title={folder?.name || label}
        sub={folder ? [label, ...folders.slice(0, -1).map((f) => f.name)].join(' / ') : undefined}
        back={() => (folders.length ? setFolders((f) => f.slice(0, -1)) : go('library'))}
      />
      <div className="notice-list">
        {page.items.map((f) => (
          <Row
            key={f.id}
            icon={f.kind === 'folder' ? Folder : f.kind === 'link' ? Link2 : FileText}
            tone={f.kind === 'folder' ? 'apricot' : 'blue'}
            title={f.name}
            sub={
              f.category ||
              (f.kind === 'folder' ? 'Folder' : f.kind === 'link' ? 'Document link' : 'File')
            }
            click={() => (f.kind === 'folder' ? setFolders((old) => [...old, f]) : select(f))}
          />
        ))}
      </div>
      <PageEnd page={page} />
      {!page.items.length && !page.loading && !page.error && (
        <Empty icon={FolderOpen} title="This folder is empty" />
      )}
      {file && (
        <Sheet title={file.name} close={close}>
          <div className="detail">
            <Tile icon={file.kind === 'link' ? Link2 : FileDown} tone="blue" />
            {file.description && <p>{file.description}</p>}
            {file.kind === 'link' ? (
              safeUrl(file.url) ? (
                <a className="primary" target="_blank" rel="noreferrer" href={safeUrl(file.url)}>
                  Open document
                </a>
              ) : (
                <p>Link unavailable.</p>
              )
            ) : (
              <button className="primary" disabled={busy || !file.file} onClick={save}>
                <Download size={17} />
                {busy ? 'Downloading…' : 'Download file'}
              </button>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
function Reports({ api, day }) {
  const page = usePaged(api, 'eod.day', { day });
  return (
    <>
      <div className="reports">
        {page.items.map((r) => (
          <article className="report" key={r.id}>
            <div>
              <Tile icon={ClipboardList} tone="apricot" />
              <div>
                <strong>{r.name}</strong>
                <small>{new Date(r.at).toLocaleString()}</small>
              </div>
            </div>
            <p>{r.body}</p>
          </article>
        ))}
      </div>
      <PageEnd page={page} />
      {!page.items.length && !page.loading && !page.error && (
        <Empty icon={ClipboardList} title="No reports for this day" />
      )}
    </>
  );
}
export function Eod({ api, initial }) {
  const [status, setStatus] = useState(null),
    [error, setError] = useState(null),
    [rev, refresh] = useState(0),
    [day, setDay] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initial) ? initial : '');
  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .command('eod.status')
      .then((s) => {
        if (alive) {
          setStatus(s);
          setDay((d) => (d && d <= s.today ? d : s.today));
        }
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [api, rev]);
  return (
    <>
      <Header title="EOD reports" back={() => go('library')} />
      <ErrorBox error={error} retry={() => refresh((n) => n + 1)} />
      {!status && !error && <Loading />}
      {status && (
        <>
          <label className="field">
            Report date
            <input
              type="date"
              value={day}
              max={status.today}
              onChange={(e) =>
                e.target.value && e.target.value <= status.today && setDay(e.target.value)
              }
            />
          </label>
          <Reports api={api} day={day} />
        </>
      )}
    </>
  );
}
