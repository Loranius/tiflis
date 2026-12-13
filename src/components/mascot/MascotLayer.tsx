import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { Khinkali } from './Khinkali';
import { ACT_MS, moodForBeat, nextActDelay, pickAct, reactionFor, type Act, type Beat } from './acting';
import { dozeLine, dropLine, pickupLine, tapLine, type Line, type Mood } from './lines';
import { clampPosition, isAtRest, isGliding, releaseVelocity, stepGlide, stepPendulum, type Glide, type Pendulum } from './physics';
import { useMascotReactions } from './reactions';
import { useDayOff } from '../../hooks/useDayOff';
import { startTour } from './MascotTour';
import './mascot.css';

/* ─── Speaking from anywhere ─── */

const listeners = new Set<(line: Line) => void>();

/** Queue a line for Хінкалик. No-op while the layer is not mounted. */
export function say(line: Line): void {
  listeners.forEach((listener) => listener(line));
}

/* ─── Hidden state (per device) ─── */

const HIDDEN_KEY = 'tiflis.mascot.hidden';
const HIDDEN_EVENT = 'tiflis:mascot-hidden';
let hiddenFallback = false; // used when storage is blocked

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return hiddenFallback;
  }
}

export function setMascotHidden(hidden: boolean): void {
  hiddenFallback = hidden;
  try {
    if (hidden) localStorage.setItem(HIDDEN_KEY, '1');
    else localStorage.removeItem(HIDDEN_KEY);
  } catch {
    /* blocked storage: the choice lasts for this session */
  }
  window.dispatchEvent(new CustomEvent(HIDDEN_EVENT));
}

export function useMascotHidden(): boolean {
  const [hidden, setHidden] = useState(readHidden);
  useEffect(() => {
    const sync = () => setHidden(readHidden());
    window.addEventListener(HIDDEN_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(HIDDEN_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return hidden;
}

/* ─── Where he stands (per device) ─── */

/* v2 (owner, December 2026): he no longer walks, so places saved by his old
   strolls are dropped and everyone starts bottom-right; only a drag moves him. */
const POSITION_KEY = 'tiflis.mascot.position.v2';
const SIZE = { width: 56, height: 60 };
/** The knot tip in the 56×60 drawing: this is where the finger holds him. */
const KNOT = { x: 28, y: 4 };
type Position = { left: number; top: number };

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** Saved as fractions of the viewport so it survives rotation and resizes. */
function readPosition(): Position | null {
  try {
    const raw = localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { fx?: unknown; fy?: unknown };
    if (typeof saved.fx !== 'number' || typeof saved.fy !== 'number') return null;
    const vp = viewport();
    return clampPosition({ left: saved.fx * vp.width, top: saved.fy * vp.height }, SIZE, vp);
  } catch {
    return null;
  }
}

function savePosition(position: Position | null) {
  try {
    if (!position) localStorage.removeItem(POSITION_KEY);
    else {
      const vp = viewport();
      localStorage.setItem(POSITION_KEY, JSON.stringify({ fx: position.left / vp.width, fy: position.top / vp.height }));
    }
  } catch {
    /* blocked storage: the place lasts for this session */
  }
}

/* ─── The layer ─── */

const BUBBLE_MS = 6000;
/** Scrolls this soon after a line appears are layout settling, not the person. */
const SCROLL_GRACE_MS = 250;

/** The page itself scrolled (the document, or an element that holds the whole app shell). */
function isPageScroll(target: EventTarget | null): boolean {
  if (!target || target === document || target === document.documentElement || target === document.body) return true;
  if (!(target instanceof Element)) return false;
  const shell = document.querySelector('.app-shell');
  return Boolean(shell && target !== shell && target.contains(shell));
}
/** Lines older than this are dropped instead of played late; at most this many wait. */
const STALE_MS = 60_000;
const QUEUE_MAX = 2;
const LONG_PRESS_MS = 550;
const DRAG_START_PX = 6;
const HELD_DAMPING = 3;
const RELEASED_DAMPING = 1.2;
const FIELD = 'input, textarea, select, [contenteditable="true"]';

/**
 * Step out of the way: a visible modal dialog is open (ModalRuntime marks
 * <body data-dialog-open>, visibility-checked), the schedule brush bar is up
 * (it sits where he stands), or a form field has focus.
 */
function shouldStepAway(): boolean {
  if (document.body.hasAttribute('data-dialog-open')) return true;
  if (document.querySelector('[role="alertdialog"][aria-modal="true"]')) return true; // the day-off barrier
  if (document.body.hasAttribute('data-tour-open')) return true; // he is busy guiding (MascotTour)
  if (document.querySelector('.sv3-brush')) return true;
  const active = document.activeElement;
  return Boolean(active && active instanceof HTMLElement && active.matches(FIELD));
}

/**
 * Хінкалик lives above the bottom navigation, bottom-right, or wherever the
 * person dragged him; he never walks on his own (owner, December 2026). He
 * idles in place (hops, sways, claps, dozes), talks in a bubble
 * (one line at a time, 6 s, until tapped, until a press anywhere else or a page scroll), steps away while a dialog is open
 * or a field is focused. Drag him by the knot to move him: his body swings like
 * a pendulum against the hand and keeps swaying a few seconds after he is set
 * down. A long press (or Shift+Enter) opens his menu: put back, hide.
 * Under «reduce motion» he stands still, moves without swinging, and talks.
 */
export function MascotLayer({ tourOffered = false }: { tourOffered?: boolean }) {
  const hidden = useMascotHidden();
  const reduce = useReducedMotion() ?? false;
  const [position, setPosition] = useState<Position | null>(readPosition);
  const [facing, setFacing] = useState<'left' | 'right'>('left');
  const [away, setAway] = useState(false);
  const awayRef = useRef(false);
  awayRef.current = away;
  const [dragging, setDragging] = useState(false);
  const [bubble, setBubble] = useState<{ line: Line; id: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [queueTick, setQueueTick] = useState(0);
  const queue = useRef<{ line: Line; at: number }[]>([]);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const busyRef = useRef(false);
  const positionRef = useRef(position);
  positionRef.current = position;
  const lineId = useRef(0);
  const pressTimer = useRef(0);
  const suppressClick = useRef(false);
  const press = useRef<{ x: number; y: number; id: number } | null>(null);
  const draggingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hitRef = useRef<HTMLButtonElement>(null);
  const swingRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Pendulum: angle/velocity plus the hand's last x and smoothed velocity.
  const swing = useRef<Pendulum>({ angle: 0, velocity: 0 });
  const hand = useRef({ x: 0, lastX: 0, velocity: 0, lastTime: 0 });
  const frame = useRef(0);
  // Thrown: the slide in progress, and the last pointer samples of the drag.
  const glide = useRef<Glide | null>(null);
  const samples = useRef<Array<{ x: number; y: number; t: number }>>([]);

  // A day off or leave: he talks about rest, not about the shift (task 0005).
  const dayOff = useDayOff();
  const restRef = useRef(dayOff.kind);
  restRef.current = dayOff.kind;
  useMascotReactions(say, !hidden, () => busyRef.current, dayOff.kind, dayOff.ready);

  // Lines from anywhere join the queue.
  useEffect(() => {
    const listener = (line: Line) => {
      if (hiddenRef.current) return; // hidden: nothing is saved up for later
      queue.current.push({ line, at: Date.now() });
      if (queue.current.length > QUEUE_MAX) queue.current.splice(0, queue.current.length - QUEUE_MAX);
      setQueueTick((tick) => tick + 1);
    };
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);

  // Show the next line when nothing is being said and he is on screen.
  useEffect(() => {
    if (bubble || away || hidden) return;
    const now = Date.now();
    queue.current = queue.current.filter((item) => now - item.at < STALE_MS);
    const next = queue.current.shift();
    if (!next) return;
    lineId.current += 1;
    setBubble({ line: next.line, id: lineId.current });
  }, [bubble, away, hidden, queueTick]);

  useEffect(() => {
    if (!bubble) return;
    const timer = window.setTimeout(() => setBubble(null), BUBBLE_MS);
    return () => window.clearTimeout(timer);
  }, [bubble]);

  // The person scrolls the page: the bubble goes at once, so it never lies over
  // what they are reading (owner, 2026-12-13). Only the page scroller counts
  // (the window, or any element that holds the whole shell), not a table or a
  // chip row scrolling sideways inside it; a tap on him still makes him talk.
  useEffect(() => {
    if (!bubble) return;
    const shownAt = performance.now();
    const onScroll = (event: Event) => {
      if (performance.now() - shownAt < SCROLL_GRACE_MS) return;
      if (isPageScroll(event.target)) setBubble(null);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [bubble]);

  // Step away for dialogs, the schedule brush and focused fields.
  useEffect(() => {
    let raf = 0;
    const check = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => setAway(shouldStepAway()));
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-dialog-open', 'data-tour-open'] });
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', check);
    window.visualViewport?.addEventListener('resize', check);
    // Phones do not always report a focused field that disappears (a saved
    // form), so while he is away he also looks again every second.
    const poll = window.setInterval(() => { if (awayRef.current) check(); }, 1000);
    check();
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearInterval(poll);
      observer.disconnect();
      document.removeEventListener('focusin', check);
      document.removeEventListener('focusout', check);
      window.visualViewport?.removeEventListener('resize', check);
    };
  }, []);

  // A line that was showing when he stepped away is dropped (not replayed and
  // not announced); lines said while he is away wait in the queue for his return.
  useEffect(() => {
    if (away && bubble) setBubble(null);
  }, [away, bubble]);

  // The bubble never stands in the way: touches and clicks pass through it
  // (pointer-events: none), and any press outside him puts it away. A press on
  // him is his own business (onClick: the bubble goes, or he talks).
  useEffect(() => {
    if (!bubble) return;
    const onDown = (event: PointerEvent) => {
      if (!hitRef.current?.contains(event.target as Node)) setBubble(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [bubble]);

  /* ─── Acting: every 7–16 s of quiet he does something, then holds still ─── */

  const [beat, setBeat] = useState<Beat | null>(null);
  // Profile view (the reference sheet's side drawing) for looking around.
  const [profile, setProfile] = useState(false);
  const actTimers = useRef<number[]>([]);
  const acting = useRef(false);
  const lastAct = useRef<Act | null>(null);

  const later = useCallback((fn: () => void, ms: number) => {
    actTimers.current.push(window.setTimeout(fn, ms));
  }, []);

  /** Stop whatever he is doing and stand at home. */
  const stopActing = useCallback(() => {
    actTimers.current.forEach((timer) => window.clearTimeout(timer));
    actTimers.current = [];
    acting.current = false;
    setBeat(null);
    setProfile(false);
    setFacing('left');
  }, []);

  const canAct = useCallback(
    () => !reduce && !hiddenRef.current && !document.hidden && !draggingRef.current && !glide.current,
    [reduce],
  );

  const playBeat = useCallback((next: Beat, then?: () => void) => {
    acting.current = true;
    setBeat(next);
    later(() => {
      setBeat(null);
      acting.current = false;
      then?.();
    }, ACT_MS[next]);
  }, [later]);

  const play = useCallback((act: Act) => {
    lastAct.current = act;
    if (act === 'look') {
      acting.current = true;
      setProfile(true);
      setFacing('right');
      later(() => setFacing('left'), 800);
      later(() => setFacing('right'), 1500);
      later(() => { setFacing('left'); setProfile(false); acting.current = false; }, 2300);
      return;
    }
    if (act === 'doze' && Math.random() < 0.4) say(dozeLine(Math.random));
    playBeat(act);
  }, [later, playBeat]);

  // The director: wait, act, wait…
  useEffect(() => {
    if (reduce || hidden) return;
    let timer = 0;
    const plan = () => {
      timer = window.setTimeout(() => {
        if (!acting.current && !away && !menuOpen && canAct()) play(pickAct(lastAct.current, Math.random));
        plan();
      }, nextActDelay(Math.random));
    };
    plan();
    return () => window.clearTimeout(timer);
  }, [reduce, hidden, away, menuOpen, canAct, play]);

  // Stepping away, hiding or a menu stops the act; he waits at home.
  useEffect(() => {
    if (away || hidden || menuOpen) stopActing();
  }, [away, hidden, menuOpen, stopActing]);
  useEffect(() => () => actTimers.current.forEach((timer) => window.clearTimeout(timer)), []);

  // A happy line gets claps or a double hop; a smug one a sway.
  useEffect(() => {
    if (!bubble || acting.current || !canAct()) return;
    const reaction = reactionFor(bubble.line.mood, Math.random);
    if (reaction) playBeat(reaction);
  }, [bubble, canAct, playBeat]);

  // Keep him on screen when the viewport changes.
  useEffect(() => {
    const onResize = () => {
      setPosition(readPosition());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Close the little menu on any outside press; focus its first item when it opens.
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [menuOpen]);

  /* ─── The swing ─── */

  const applySwing = useCallback(() => {
    const node = swingRef.current;
    if (node) node.style.transform = swing.current.angle ? `rotate(${swing.current.angle}rad)` : '';
  }, []);

  const runSwing = useCallback(() => {
    if (reduce || frame.current) return;
    hand.current.lastTime = performance.now();
    hand.current.lastX = hand.current.x;
    hand.current.velocity = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - hand.current.lastTime) / 1000));
      hand.current.lastTime = now;
      // Smoothed hand velocity; its change per frame is the pull on the knot.
      const rawVelocity = (hand.current.x - hand.current.lastX) / dt;
      hand.current.lastX = hand.current.x;
      const velocity = hand.current.velocity + (rawVelocity - hand.current.velocity) * 0.35;
      let accel = draggingRef.current ? Math.max(-40_000, Math.min(40_000, (velocity - hand.current.velocity) / dt)) : 0;
      hand.current.velocity = draggingRef.current ? velocity : 0;
      // Thrown: slide, bounce off the edges; the knot's change of speed swings the body.
      if (glide.current && !draggingRef.current) {
        const before = glide.current;
        const { state } = stepGlide(before, dt, SIZE, viewport());
        accel = Math.max(-40_000, Math.min(40_000, (state.vx - before.vx) / dt));
        const placed = { left: Math.round(state.left), top: Math.round(state.top) };
        positionRef.current = placed;
        setPosition(placed);
        if (isGliding(state)) {
          glide.current = state;
        } else {
          glide.current = null;
          savePosition(placed);
          if (Math.random() < 0.5) say(dropLine(Math.random));
        }
      }
      swing.current = stepPendulum(swing.current, accel, dt, draggingRef.current ? HELD_DAMPING : RELEASED_DAMPING);
      applySwing();
      if (!draggingRef.current && !glide.current && isAtRest(swing.current)) {
        swing.current = { angle: 0, velocity: 0 };
        applySwing();
        frame.current = 0;
        return;
      }
      frame.current = window.requestAnimationFrame(tick);
    };
    frame.current = window.requestAnimationFrame(tick);
  }, [reduce, applySwing]);

  useEffect(() => () => window.cancelAnimationFrame(frame.current), []);

  /* ─── Press, drag, tap ─── */

  const moveTo = useCallback((clientX: number, clientY: number) => {
    hand.current.x = clientX;
    const next = clampPosition({ left: clientX - KNOT.x, top: clientY - KNOT.y }, SIZE, viewport());
    positionRef.current = next;
    setPosition(next);
  }, []);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (glide.current) {
      // Caught mid-slide: he stops where the finger met him.
      glide.current = null;
      savePosition(positionRef.current);
    }
    press.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    suppressClick.current = false;
    window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      if (draggingRef.current) return;
      suppressClick.current = true;
      setMenuOpen(true);
    }, LONG_PRESS_MS);
  }, []);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    if (!draggingRef.current) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG_START_PX) return;
      // Picked up: he now hangs by his knot from the finger.
      window.clearTimeout(pressTimer.current);
      draggingRef.current = true;
      suppressClick.current = true;
      setDragging(true);
      setMenuOpen(false);
      stopActing();
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already gone: keep dragging without capture */ }
      hand.current.x = event.clientX;
      samples.current = [];
      if (Math.random() < 0.5) say(pickupLine(Math.random));
      runSwing();
    }
    moveTo(event.clientX, event.clientY);
    samples.current.push({ x: event.clientX, y: event.clientY, t: performance.now() });
    if (samples.current.length > 12) samples.current.shift();
  }, [moveTo, runSwing, stopActing]);

  const endPress = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    window.clearTimeout(pressTimer.current);
    const start = press.current;
    press.current = null;
    if (!start || !draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* not captured */ }
    const placed = positionRef.current ? clampPosition(positionRef.current, SIZE, viewport()) : null;
    positionRef.current = placed;
    setPosition(placed);
    // Let go mid-flick: he slides on like a billiard ball (the swing loop moves him).
    const throwSpeed = reduce || !placed ? null : releaseVelocity(samples.current);
    samples.current = [];
    if (throwSpeed && placed) {
      glide.current = { left: placed.left, top: placed.top, vx: throwSpeed.vx, vy: throwSpeed.vy };
      runSwing();
      return;
    }
    savePosition(placed);
    if (Math.random() < 0.5) say(dropLine(Math.random));
  }, [reduce, runSwing]);

  const onClick = useCallback(() => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (bubble) {
      setBubble(null);
      return;
    }
    say(tapLine(Math.random, restRef.current));
  }, [bubble]);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && (event.key === 'Enter' || event.key === 'F10'))) {
      event.preventDefault();
      setMenuOpen(true);
    }
  }, []);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    hitRef.current?.focus();
  }, []);

  busyRef.current = away || dragging || Boolean(glide.current) || Boolean(bubble) || queue.current.length > 0;

  /* At home (his own place, never moved by the person): on a phone he stands
     at the end of the bottom bar, which ends before him, and the page keeps a
     bottom reserve for him and his small bubble above him; on a computer he
     stands bottom-right with the same reserve under the page (owner,
     2026-12-13). <html data-mascot-dock> lets the bar and the page make room. */
  const docked = position === null;
  useEffect(() => {
    const root = document.documentElement;
    if (docked && !hidden) root.setAttribute('data-mascot-dock', '');
    else root.removeAttribute('data-mascot-dock');
    return () => root.removeAttribute('data-mascot-dock');
  }, [docked, hidden]);

  // Bubble and menu open toward the roomy side of the screen.
  const [side, setSide] = useState({ left: false, below: false });
  useLayoutEffect(() => {
    if (!position) {
      setSide({ left: false, below: false });
      return;
    }
    const vp = viewport();
    setSide({ left: position.left < vp.width / 2 - SIZE.width / 2, below: position.top < 150 });
  }, [position]);

  if (hidden) return null;

  const mood: Mood = dragging && !bubble ? 'surprised' : bubble?.line.mood ?? moodForBeat(beat) ?? 'neutral';
  const sideClass = `${side.left ? ' is-left' : ''}${side.below ? ' is-below' : ''}`;

  return (
    <m.div
      ref={rootRef}
      className={`mk-layer${dragging ? ' is-dragging' : ''}${docked ? ' is-docked' : ''}`}
      style={position ? { left: position.left, top: position.top, right: 'auto', bottom: 'auto' } : undefined}
      initial={false}
      animate={{ transform: away ? 'translateY(160%)' : 'translateY(0%)', opacity: away ? 0 : 1 }}
      transition={{ duration: reduce ? 0 : 0.22, ease: [0.23, 1, 0.32, 1] }}
      aria-hidden={away || undefined}
    >
      <div className="mk-walker">
        {/* Small, right above him; gone the moment he steps away. Not a control:
            touches go through it to the page (a tap on him puts it away). */}
        {bubble && !away ? (
          <div key={bubble.id} className={`mk-bubble is-${bubble.line.mood}${sideClass}`} aria-hidden="true">
            {/* At most four lines, so it always fits the page's bottom reserve; the full line is announced below. */}
            <span className="mk-bubble-text">{bubble.line.text}</span>
          </div>
        ) : null}
        <div className="mk-live" aria-live="polite">{bubble && !away ? bubble.line.text : ''}</div>

        {menuOpen ? (
          <div
            ref={menuRef}
            className={`mk-menu${sideClass}`}
            role="menu"
            aria-label="Хінкалик"
            onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); closeMenu(); } }}
          >
            {position ? (
              <button type="button" role="menuitem" onClick={() => { setPosition(null); savePosition(null); closeMenu(); }}>
                Повернути на місце
              </button>
            ) : null}
            {tourOffered ? (
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); startTour(); }}>
                Екскурсія ще раз
              </button>
            ) : null}
            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setMascotHidden(true); }}>
              Сховати хінкалика
            </button>
          </div>
        ) : null}

        <button
          ref={hitRef}
          type="button"
          className="mk-hit"
          aria-label="Хінкалик. Натисни — він щось скаже. Перетягни, щоб поставити деінде. Утримуй або Shift+Enter — меню."
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPress}
          onPointerCancel={endPress}
          onContextMenu={(event) => { event.preventDefault(); window.clearTimeout(pressTimer.current); suppressClick.current = true; setMenuOpen(true); }}
          onKeyDown={onKeyDown}
          onClick={onClick}
        >
          <div ref={swingRef} className="mk-swing">
            <Khinkali mood={mood} walking={false} facing={facing} still={reduce} act={dragging ? null : beat} view={profile && !dragging ? 'side' : 'front'} />
          </div>
        </button>
      </div>
    </m.div>
  );
}
