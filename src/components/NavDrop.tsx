import { useEffect, useRef } from 'react';
import { animate, m, useMotionValue, useReducedMotion } from 'motion/react';
import { dropClip } from '../lib/fluid';

/** The edge that leads runs ahead; the one that trails catches up. */
const LEAD = { type: 'spring', duration: 0.26, bounce: 0.06 } as const;
const TRAIL = { type: 'spring', duration: 0.54, bounce: 0.14 } as const;

/**
 * The gold wash under the active tab. It flows from tab to tab like a drop:
 * one gold layer covers the bar and is clipped to the drop, whose two edges
 * ride separate springs. Over Home it is gone: the gold disc takes its place.
 */
export function NavDrop({ slot }: { slot: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const left = useMotionValue(0);
  const right = useMotionValue(0);
  const opacity = useMotionValue(0);
  const placed = useRef(false);

  useEffect(() => {
    const layer = ref.current;
    const bar = layer?.parentElement;
    if (!layer || !bar) return;
    let running: { stop: () => void }[] = [];
    let tab = { width: 0, height: 0, top: 0, tall: 0, rest: 0 };
    const draw = () => { layer.style.clipPath = dropClip({ ...tab, left: left.get(), right: right.get() }); };
    const offLeft = left.on('change', draw);
    const offRight = right.on('change', draw);

    const place = (flow: boolean) => {
      running.forEach((run) => run.stop());
      running = [];
      const home = slot === 'home';
      const target = bar.querySelector(home ? '.mobile-nav-home-icon' : `.mobile-slot-${slot}`);
      const frame = layer.getBoundingClientRect();
      const rect = target?.getBoundingClientRect();
      // The bar is hidden on desktop: wait until it has a size.
      if (!rect?.width || !frame.width) {
        placed.current = false;
        opacity.set(0);
        return;
      }
      const from = rect.left - frame.left;
      const to = from + rect.width;
      tab = { width: frame.width, height: frame.height, top: rect.top - frame.top, tall: rect.height, rest: rect.width };
      if (!flow || !placed.current || reduce) {
        left.set(from);
        right.set(to);
        draw();
        opacity.set(home ? 0 : 1);
      } else {
        const forward = from > left.get();
        running = [
          animate(left, from, forward ? TRAIL : LEAD),
          animate(right, to, forward ? LEAD : TRAIL),
          animate(opacity, home ? 0 : 1, { duration: home ? 0.16 : 0.08, delay: home ? 0.18 : 0 }),
        ];
      }
      placed.current = true;
    };

    place(true);
    // Rotation, resize, the mascot taking his end of the bar: snap, never fly.
    // The first callback counts too: the bar may already differ from what was measured.
    const observer = new ResizeObserver(() => {
      if (Math.abs(layer.getBoundingClientRect().width - tab.width) > 0.5) place(false);
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      offLeft();
      offRight();
      running.forEach((run) => run.stop());
    };
  }, [slot, reduce, left, right, opacity]);

  return <m.span ref={ref} className="tm-nav-drop" aria-hidden="true" style={{ opacity }} />;
}
