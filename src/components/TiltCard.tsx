import type { ComponentProps, PointerEvent, ReactNode } from 'react';
import { m, useMotionTemplate, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { tilt } from '../lib/fluid';

const FOLLOW = { stiffness: 260, damping: 26, mass: 0.6 };
const MAX_LEAN = 6;

/**
 * A record plaque that leans toward the finger or pointer while a glare
 * follows it, like a collector card in the light. Scrolling wins: when the
 * browser takes the touch for a scroll, the plaque returns flat.
 */
export function TiltCard({ children, className = '', ...rest }: Omit<ComponentProps<typeof m.article>, 'children'> & { children: ReactNode }) {
  const reduce = useReducedMotion();
  const rotateX = useSpring(0, FOLLOW);
  const rotateY = useSpring(0, FOLLOW);
  const light = useSpring(0, FOLLOW);
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(0);
  const background = useMotionTemplate`radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255, 244, 214, 0.2), rgba(209, 180, 107, 0.07) 34%, transparent 62%)`;

  const follow = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - box.left) / box.width;
    const py = (event.clientY - box.top) / box.height;
    const lean = tilt(px, py, MAX_LEAN);
    rotateX.set(lean.x);
    rotateY.set(lean.y);
    glareX.set(px * 100);
    glareY.set(py * 100);
    light.set(1);
  };
  const flat = () => {
    rotateX.set(0);
    rotateY.set(0);
    light.set(0);
  };

  if (reduce) return <m.article className={className} {...rest}>{children}</m.article>;
  return (
    <m.article
      {...rest}
      className={`${className} tm-tilt`}
      style={{ rotateX, rotateY, transformPerspective: 800 }}
      onPointerDown={follow}
      onPointerMove={follow}
      onPointerUp={(event: PointerEvent) => { if (event.pointerType !== 'mouse') flat(); }}
      onPointerLeave={flat}
      onPointerCancel={flat}
    >
      {children}
      <m.span className="tm-glare" aria-hidden="true" style={{ background, opacity: light }} />
    </m.article>
  );
}
