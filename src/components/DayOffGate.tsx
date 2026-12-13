import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Lock } from 'lucide-react';
import { useDayOff } from '../hooks/useDayOff';
import { barrierCopy, type ClosedPage, type DayOffKind } from '../lib/dayOff';
import { pages } from '../lib/acl';
import { say } from './mascot/MascotLayer';
import { Overlay } from './Overlay';
import './day-off.css';

/**
 * A work tab on a day off (Х) or leave (О), task 0005. The page itself — and so
 * every request for its data — mounts only once the tab is open: on a working
 * day, or after «Так, покажи …», which lasts until the end of the day. Until the
 * schedule says what today is, a skeleton waits in its place (at most ~8 s, see
 * useDayOff). Once the tab is open it stays open until the route changes: a new
 * day at midnight or a schedule refresh never swaps an open page (and what was
 * typed into it) for the skeleton or the barrier.
 */
export function DayOffGate({ page, children }: { page: ClosedPage; children: ReactNode }) {
  const { ready, kind, locked, grant } = useDayOff();
  const { pathname } = useLocation();
  const live = !ready ? 'wait' : kind && locked(page) ? 'closed' : 'open';
  const [keptOpen, setKeptOpen] = useState<string | null>(null);
  if (live === 'open' && keptOpen !== pathname) setKeptOpen(pathname);
  const state = keptOpen === pathname ? 'open' : live;
  // After «Так, покажи» the focus goes to the page's title, not to <body>.
  const [granted, setGranted] = useState(false);
  useEffect(() => {
    if (state !== 'open' || !granted) return;
    setGranted(false);
    const raf = window.requestAnimationFrame(focusPageTitle);
    return () => window.cancelAnimationFrame(raf);
  }, [state, granted]);

  if (state === 'open') return <>{children}</>;
  if (state === 'wait') return <div className="route-skeleton" aria-busy="true" aria-label="Завантаження модуля"><div className="route-skeleton-hero" /></div>;
  return <ClosedTab page={page} kind={kind as DayOffKind} onConfirm={() => { setGranted(true); grant(page); }} />;
}

/** The visible page title (the top bar's h1), made focusable for this one move. */
function focusPageTitle() {
  const title = [...document.querySelectorAll<HTMLElement>('.app-shell .topbar h1, .app-shell .page-content h1, .app-shell .page-content h2')]
    .find((node) => node.getClientRects().length > 0);
  if (!title) return;
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
  title.focus({ preventScroll: true });
}

/** A closed tab opens at the top of the page, not where the previous page was scrolled to. */
function scrollPageToTop(from: HTMLElement | null) {
  window.scrollTo({ top: 0, left: 0 });
  for (let node = from?.parentElement ?? null; node; node = node.parentElement) {
    if (node.scrollTop > 0) node.scrollTop = 0;
  }
}

function ClosedTab({ page, kind, onConfirm }: { page: ClosedPage; kind: DayOffKind; onConfirm: () => void }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(true);
  const copy = barrierCopy(kind, page);
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { scrollPageToTop(rootRef.current); }, []);

  // «Ні, відпочиваю» and Esc: always Home. Going back could land on another
  // closed tab and open the barrier again in a loop.
  const rest = () => {
    setAsking(false);
    say({ text: kind === 'leave' ? 'Правильно. Відпустка є відпустка.' : 'Правильно. Відпочивай, я почергую.', mood: 'happy' });
    navigate('/today', { replace: true });
  };

  return (
    <div ref={rootRef} className="dg-closed">
      <span className="dg-ico" aria-hidden="true"><Lock size={24} /></span>
      <h2>{pages[page].title}: {kind === 'leave' ? 'закрито на відпустку' : 'закрито на вихідний'}</h2>
      <p>Відкриємо, якщо дуже треба, але спершу перепитаємо.</p>
      <button type="button" className="dg-ghost" onClick={() => setAsking(true)}>Відкрити все одно</button>
      {asking ? <Barrier title={copy.title} text={copy.text} cancel={copy.cancel} confirm={copy.confirm} onCancel={rest} onConfirm={onConfirm} /> : null}
    </div>
  );
}

function Barrier({ title, text, cancel, confirm, onCancel, onConfirm }: {
  title: string;
  text: string;
  cancel: string;
  confirm: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const safeRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  // The safe answer has the focus. While the barrier is open, keys are heard on
  // the whole document (not only inside the sheet): after a click on its text
  // or anywhere else Esc still closes it and Tab still moves only between the
  // two answers.
  useEffect(() => {
    // Overlay makes the shell inert; it is also hidden from screen readers
    // explicitly, so nothing behind the barrier is read out.
    const shell = document.querySelector<HTMLElement>('.app-shell');
    const hadHidden = shell?.getAttribute('aria-hidden') ?? null;
    if (shell) { shell.inert = true; shell.setAttribute('aria-hidden', 'true'); }
    safeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelRef.current();
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        const order = [safeRef.current, confirmRef.current];
        const index = order.indexOf(document.activeElement as HTMLButtonElement);
        const next = index < 0 ? 0 : (index + (event.shiftKey ? -1 : 1) + order.length) % order.length;
        order[next]?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (!shell) return;
      if (hadHidden === null) shell.removeAttribute('aria-hidden');
      else shell.setAttribute('aria-hidden', hadHidden);
    };
  }, []);

  return (
    <Overlay>
      {/* The scrim comes first: Overlay fades its first child in, and the sheet must
          never be see-through, so the sheet sits in a separate, never-faded layer. */}
      <div className="dg-scrim" aria-hidden="true" />
      <div className="dg-backdrop" onMouseDown={onCancel}>
        <section
          className="dg-sheet"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dg-title"
          aria-describedby="dg-text"
          tabIndex={-1}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="dg-grip" aria-hidden="true" />
          <span className="dg-ico" aria-hidden="true"><Lock size={24} /></span>
          <h2 id="dg-title">{title}</h2>
          <p id="dg-text">{text}</p>
          <button ref={safeRef} type="button" className="dg-safe" onClick={onCancel}>{cancel}</button>
          <button ref={confirmRef} type="button" className="dg-ghost" onClick={onConfirm}>{confirm}</button>
        </section>
      </div>
    </Overlay>
  );
}
