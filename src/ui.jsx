import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, CircleAlert, Inbox, X, LoaderCircle } from 'lucide-react';
import { initials } from './model.mjs';

export function useRoute() {
  const current = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [route, set] = useState(current);
  useEffect(() => {
    const change = () => {
      set(current());
      window.scrollTo(0, 0);
    };
    const notification = (event) => {
      if (event.data?.type === 'open-mobile-route') go(event.data.page);
    };
    window.addEventListener('hashchange', change);
    navigator.serviceWorker?.addEventListener('message', notification);
    return () => {
      window.removeEventListener('hashchange', change);
      navigator.serviceWorker?.removeEventListener('message', notification);
    };
  }, []);
  return route;
}
export function go(path) {
  location.hash = '/' + path;
}
export function Brand({ small = false }) {
  return (
    <span className={'brand' + (small ? ' small' : '')}>
      <img src="./icon-192.png" alt="" />
      Monexus<span className="brand-dot">.</span>
    </span>
  );
}
export function Header({ title, sub, back, children }) {
  return (
    <header className="page-head">
      {back && (
        <button className="back" onClick={back}>
          <ArrowLeft size={17} /> Back
        </button>
      )}
      <div className="head-line">
        <div>
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        {children}
      </div>
    </header>
  );
}
export function Tile({ icon: Icon, tone = 'green', children }) {
  return (
    <span className={'tile ' + tone}>{Icon ? <Icon size={21} strokeWidth={1.8} /> : children}</span>
  );
}
export function Person({ name }) {
  return <span className="person">{initials(name)}</span>;
}
export function Row({ icon, tone, title, sub, click, children }) {
  return (
    <button className="list-row" onClick={click}>
      <Tile icon={icon} tone={tone} />
      <span className="row-body">
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
      </span>
      {children || <ChevronRight size={17} />}
    </button>
  );
}
export function Empty({ icon: Icon = Inbox, title, text }) {
  return (
    <div className="empty">
      <span>
        <Icon size={25} />
      </span>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
    </div>
  );
}
export function ErrorBox({ error, retry }) {
  if (!error) return null;
  return (
    <div className="error" role="alert">
      <CircleAlert size={17} />
      <span>{error.message || String(error)}</span>
      {retry && <button onClick={retry}>Retry</button>}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <LoaderCircle size={18} /> Loading…
    </div>
  );
}
export function Sheet({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="sheet">
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
export function useStream(subscribe, deps) {
  const [value, set] = useState({ items: [], loading: true }),
    [rev, bump] = useState(0);
  useEffect(() => {
    let active = true;
    set({ items: [], loading: true });
    const off = subscribe(
      (items) => active && set({ items, loading: false }),
      (error) => active && set({ items: [], error, loading: false }),
    );
    return () => {
      active = false;
      off?.();
    };
  }, [...deps, rev]);
  return { ...value, retry: () => bump((n) => n + 1) };
}
export function usePaged(api, action, params) {
  const [data, set] = useState({ items: [], loading: true });
  const [request, setRequest] = useState({ cursor: null, serial: 0 });
  const key = JSON.stringify(params);
  useEffect(() => {
    let active = true;
    const cursor = request.key === key ? request.cursor : null;
    set((old) => ({ items: cursor ? old.items : [], loading: true }));
    (async () => {
      let page,
        next = cursor;
      do {
        page = await api.command(action, { ...params, cursor: next });
        next = page.next;
      } while (active && !page.items.length && next);
      if (active)
        set((old) => ({
          items: [...(cursor ? old.items : []), ...page.items],
          next: page.next,
          loading: false,
        }));
    })().catch((error) => active && set((old) => ({ ...old, error, loading: false })));
    return () => {
      active = false;
    };
  }, [api, action, key, request]);
  return {
    ...data,
    replaceItem: (item) =>
      set((old) => ({
        ...old,
        items: old.items.map((row) => (row.id === item.id ? item : row)),
      })),
    more: () => setRequest((old) => ({ cursor: data.next, key, serial: old.serial + 1 })),
    retry: () => setRequest((old) => ({ ...old, serial: old.serial + 1 })),
  };
}
export function PageEnd({ page }) {
  return (
    <>
      <ErrorBox error={page.error} retry={page.retry} />
      {page.loading ? (
        <Loading />
      ) : page.next ? (
        <button className="secondary more" onClick={page.more}>
          Load more
        </button>
      ) : null}
    </>
  );
}
