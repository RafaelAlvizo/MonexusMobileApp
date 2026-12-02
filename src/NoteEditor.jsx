import React, { useLayoutEffect, useRef, useState } from 'react';
import { ErrorBox, Sheet } from './ui.jsx';

// Keep the formatting and screenshot references supported by the desktop note editor.
const noteTags = new Set('B STRONG I EM U MARK BR DIV P UL OL LI FONT SPAN'.split(' '));
function noteFragment(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  function copy(nodes, parent) {
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        parent.append(node.data);
        continue;
      }
      if (
        node.nodeType !== Node.ELEMENT_NODE ||
        ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(node.tagName)
      )
        continue;
      if (node.tagName === 'IMG' && /^f_[a-f0-9-]{36}$/i.test(node.dataset.noteImage || '')) {
        const image = document.createElement('img');
        image.alt = 'Screenshot';
        image.dataset.noteImage = node.dataset.noteImage;
        image.dataset.noteMime = /^image\/(png|jpeg|webp|gif|bmp|avif)$/i.test(
          node.dataset.noteMime,
        )
          ? node.dataset.noteMime
          : 'image/png';
        image.width = Math.max(40, Math.min(4096, parseInt(node.getAttribute('width'), 10) || 480));
        parent.append(image);
        continue;
      }
      if (!noteTags.has(node.tagName)) {
        copy(node.childNodes, parent);
        continue;
      }
      const element = document.createElement(node.tagName);
      if (node.tagName === 'FONT') {
        if (['Arial', 'Georgia', 'Verdana', 'Courier New'].includes(node.face))
          element.face = node.face;
        if (/^[1-7]$/.test(node.size)) element.size = node.size;
      }
      const color = node.style.backgroundColor;
      if (/^(#[0-9a-f]{3,8}|rgb\([0-9, ]+\)|yellow)$/i.test(color))
        element.style.backgroundColor = color;
      copy(node.childNodes, element);
      parent.append(element);
    }
  }
  const result = document.createDocumentFragment();
  copy(template.content.childNodes, result);
  return result;
}

export default function NoteEditor({ api, note, saved, close }) {
  const [title, setTitle] = useState(note.title || ''),
    [body, setBody] = useState(note.body || ''),
    [richEdited, setRichEdited] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  const editor = useRef(null);
  useLayoutEffect(() => {
    if (editor.current) editor.current.replaceChildren(noteFragment(note.rich));
  }, [note]);
  const dirty = title !== (note.title || '') || body !== (note.body || '') || richEdited;
  async function save(e) {
    e.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setError(null);
    try {
      let changes = { body };
      if (richEdited) {
        const clean = document.createElement('div');
        clean.append(noteFragment(editor.current.innerHTML));
        const text = editor.current.innerText.replaceAll('\u00a0', ' ');
        changes = {
          rich: clean.innerHTML,
          body: text.trim() || !clean.querySelector('img') ? text : '[Screenshot]',
        };
      }
      saved(await api.command('notes.save', { ...note, title, ...changes }));
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }
  function leave() {
    if (!busy && (!dirty || window.confirm('Discard your unsaved note changes?'))) close();
  }
  return (
    <Sheet title="Edit note" close={leave}>
      <form onSubmit={save}>
        <label className="field">
          Title
          <input
            maxLength={160}
            value={title}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="field">
          <label id="note-body-label" htmlFor="note-body">
            Note
          </label>
          {note.rich ? (
            <div
              id="note-body"
              ref={editor}
              className="note-body"
              role="textbox"
              aria-labelledby="note-body-label"
              aria-multiline="true"
              contentEditable={!busy}
              onInput={() => setRichEdited(true)}
              onDrop={(e) => e.preventDefault()}
              onPaste={(e) => {
                e.preventDefault();
                document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
              }}
            />
          ) : (
            <textarea
              id="note-body"
              className="note-body"
              rows={8}
              maxLength={100000}
              value={body}
              disabled={busy}
              onChange={(e) => setBody(e.target.value)}
            />
          )}
        </div>
        <ErrorBox error={error} />
        <button className="primary" disabled={busy || !dirty}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </form>
    </Sheet>
  );
}
