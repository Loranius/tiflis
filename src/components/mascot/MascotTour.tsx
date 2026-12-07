import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAuth } from '../../auth/AuthProvider';
import { accessiblePages, isTrainee } from '../../lib/acl';
import { Khinkali } from './Khinkali';
import { tourDoneKey, tourSteps, type TourStep } from './tour';

/** Запустити екскурсію з будь-якого місця (меню Хінкалика). */
export const TOUR_START_EVENT = 'tiflis:tour-start';
export function startTour(): void {
  window.dispatchEvent(new CustomEvent(TOUR_START_EVENT));
}

const START_DELAY_MS = 1200;
const FIND_TIMEOUT_MS = 2500;
const PAD = 6;

function isDone(userId: string): boolean {
  try {
    return localStorage.getItem(tourDoneKey(userId)) === '1';
  } catch {
    return false;
  }
}

function markDone(userId: string): void {
  try {
    localStorage.setItem(tourDoneKey(userId), '1');
  } catch {
    /* blocked storage: the tour may come again next session */
  }
}

function visible(selector: string): HTMLElement | null {
  for (const node of document.querySelectorAll<HTMLElement>(selector)) {
    const box = node.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden') return node;
  }
  return null;
}

function findTarget(step: TourStep): HTMLElement | null {
  for (const selector of step.target || []) {
    const node = visible(selector);
    if (node) return node;
  }
  return null;
}

type Box = { top: number; left: number; width: number; height: number };

/**
 * Екскурсія порталом для стажера. Перший вхід стажера — стартує сама; потім —
 * з меню Хінкалика. Кожен крок: перейти на сторінку, за потреби натиснути
 * перемикач, знайти елемент і підсвітити його, а Хінкалик пояснює в картці.
 * Поки йде екскурсія, звичайний Хінкалик у кутку відходить (data-tour-open).
 */
export function MascotTour() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const reduce = useReducedMotion() ?? false;
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [ready, setReady] = useState(false);
  const direction = useRef<1 | -1>(1);
  const targetRef = useRef<HTMLElement | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const trainee = Boolean(user && isTrainee(user));
  const steps = useMemo(
    () => (user ? tourSteps(accessiblePages(user), user.displayName) : []),
    [user],
  );
  const step = open ? steps[index] : undefined;

  // Перший вхід стажера: стартуємо самі.
  useEffect(() => {
    if (!user || !trainee || isDone(user.id)) return;
    const timer = window.setTimeout(() => { setIndex(0); setOpen(true); }, START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [user, trainee]);

  // Повтор з меню Хінкалика.
  useEffect(() => {
    const onStart = () => { direction.current = 1; setIndex(0); setOpen(true); };
    window.addEventListener(TOUR_START_EVENT, onStart);
    return () => window.removeEventListener(TOUR_START_EVENT, onStart);
  }, []);

  // Звичайний Хінкалик відходить, поки йде екскурсія.
  useEffect(() => {
    if (!open) return;
    document.body.setAttribute('data-tour-open', '');
    return () => document.body.removeAttribute('data-tour-open');
  }, [open]);

  const finish = useCallback((then?: () => void) => {
    if (user) markDone(user.id);
    setOpen(false);
    setBox(null);
    targetRef.current = null;
    then?.();
  }, [user]);

  const go = useCallback((delta: 1 | -1) => {
    direction.current = delta;
    setIndex((current) => Math.max(0, Math.min(steps.length - 1, current + delta)));
  }, [steps.length]);

  // Крок: перейти, натиснути, знайти ціль (або пропустити необов'язковий).
  useEffect(() => {
    if (!step) return;
    setReady(false);
    setBox(null);
    targetRef.current = null;
    if (pathname !== step.route) {
      navigate(step.route);
      return; // ефект повториться на новій сторінці
    }
    let cancelled = false;
    let pressed = false;
    const started = performance.now();
    let frame = 0;
    const look = () => {
      if (cancelled) return;
      if (step.press && !pressed) {
        const button = visible(step.press);
        if (button) {
          pressed = true;
          if (button.getAttribute('aria-checked') !== 'true') button.click();
        }
      }
      const waiting = performance.now() - started < FIND_TIMEOUT_MS;
      const target = step.target ? findTarget(step) : null;
      if (step.target && !target && waiting) {
        frame = window.requestAnimationFrame(look);
        return;
      }
      if (step.target && !target && step.optional) {
        // Немає на екрані (наприклад, сьогодні ніхто не працює) — далі в тому ж напрямку.
        const next = index + direction.current;
        if (next >= 0 && next < steps.length) setIndex(next);
        else setReady(true);
        return;
      }
      if (target) {
        targetRef.current = target;
        target.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      }
      setReady(true);
    };
    // Дати сторінці (lazy) і перемикачу відмалюватися.
    const timer = window.setTimeout(() => { frame = window.requestAnimationFrame(look); }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); window.cancelAnimationFrame(frame); };
  }, [step, index, steps.length, pathname, navigate, reduce]);

  // Підсвітка слідкує за ціллю (прокрутка, поворот екрана, плавний скрол).
  useLayoutEffect(() => {
    if (!open || !ready) return;
    let frame = 0;
    const measure = () => {
      const target = targetRef.current;
      if (!target || !target.isConnected) { setBox(null); return; }
      const rect = target.getBoundingClientRect();
      setBox((current) => {
        const next = { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 };
        return current && current.top === next.top && current.left === next.left && current.width === next.width && current.height === next.height ? current : next;
      });
    };
    const loop = () => { measure(); frame = window.requestAnimationFrame(loop); };
    loop();
    return () => window.cancelAnimationFrame(frame);
  }, [open, ready, index]);

  useEffect(() => {
    if (open && ready) nextRef.current?.focus({ preventScroll: true });
  }, [open, ready, index]);

  // Клавіатура: стрілки — кроки, Escape — закрити.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); finish(); }
      else if (event.key === 'ArrowRight') go(1);
      else if (event.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, finish, go]);

  if (!open || !step || !user) return null;

  const last = index === steps.length - 1;
  const hasTraining = accessiblePages(user).includes('training');
  // Картка — на протилежному від підсвітки боці екрана.
  const cardAtTop = Boolean(box && box.top + box.height / 2 > window.innerHeight / 2);
  const onLast = () => finish(() => {
    if (hasTraining) {
      navigate('/training');
      window.setTimeout(() => visible('[data-tour="training-course"]')?.click(), 300);
    }
  });

  return createPortal(
    <div className={`mt-tour${reduce ? ' is-still' : ''}`}>
      {/* Клік повз картку нічого не робить: екскурсія веде сама. */}
      <div className="mt-block" aria-hidden="true" />
      {box ? (
        <div className="mt-spot" aria-hidden="true" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} />
      ) : (
        <div className="mt-dim" aria-hidden="true" />
      )}

      <section
        className={`mt-card${box ? (cardAtTop ? ' is-top' : ' is-bottom') : ' is-center'}${ready ? '' : ' is-waiting'}`}
        role="dialog"
        aria-labelledby="mt-title"
        aria-describedby="mt-text"
      >
        <button type="button" className="mt-close" onClick={() => finish()} aria-label="Закрити екскурсію">
          <X size={18} aria-hidden="true" />
        </button>
        <div className="mt-head">
          <div className="mt-face" aria-hidden="true">
            <Khinkali key={step.id} mood={step.mood} walking={false} facing="left" still={reduce} act={step.mood === 'happy' || step.mood === 'love' ? 'hop' : null} />
          </div>
          <div className="mt-copy" aria-live="polite">
            <h2 id="mt-title">{step.title}</h2>
            <p id="mt-text">{step.text}</p>
          </div>
        </div>
        <div className="mt-foot">
          <span className="mt-count" aria-label={`Крок ${index + 1} з ${steps.length}`}>
            {steps.map((entry, at) => <i key={entry.id} className={at === index ? 'is-on' : at < index ? 'is-past' : ''} />)}
          </span>
          {index > 0 ? (
            <button type="button" className="mt-back" onClick={() => go(-1)} aria-label="Назад">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="mt-skip" onClick={() => finish()}>Пропустити</button>
          )}
          <button ref={nextRef} type="button" className="mt-next" onClick={last ? onLast : () => go(1)} disabled={!ready}>
            {last ? (hasTraining ? 'До першого уроку' : 'Готово') : index === 0 ? 'Поїхали' : 'Далі'}
            {last ? null : <ChevronRight size={17} aria-hidden="true" />}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
