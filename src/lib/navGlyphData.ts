/*
 * The bottom bar's own icon family (Графік, Каса, Головна, Меню, Ще), drawn
 * with the icon-design skill after the owner's reference bar: Lucide's 24 grid,
 * round caps and joins and currentColor, but softer corners, and a filled form
 * for the active tab (as the reference fills its active home).
 *
 * Each glyph is plain data, so the same drawing feeds the bar (NavGlyph.tsx)
 * and the SVG exports the icon-design audit reads.
 */

export type NavGlyphKey = 'schedule' | 'cash' | 'today' | 'menu' | 'more';

type Part =
  /** A line drawing: stroked in both states. */
  | { kind: 'line'; d: string }
  /** The glyph's body: stroked when idle, filled (and stroked) when active. */
  | { kind: 'body'; d: string }
  /** A hole in the filled body (even-odd); idle it is drawn as a small solid dot or ring. */
  | { kind: 'hole'; d: string; idle: 'dot' | 'ring' }
  /** Always solid. */
  | { kind: 'dot'; d: string };

function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
}

function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

export const NAV_GLYPHS: Record<NavGlyphKey, Part[]> = {
  // A calendar sheet with two rings and a week of days.
  schedule: [
    { kind: 'body', d: roundRect(3.5, 5, 17, 15.5, 4.5) },
    { kind: 'line', d: 'M8 3v3.5M16 3v3.5' },
    { kind: 'hole', d: circle(8, 12.25, 1.1), idle: 'dot' },
    { kind: 'hole', d: circle(12, 12.25, 1.1), idle: 'dot' },
    { kind: 'hole', d: circle(16, 12.25, 1.1), idle: 'dot' },
    { kind: 'hole', d: circle(8, 16.25, 1.1), idle: 'dot' },
    { kind: 'hole', d: circle(12, 16.25, 1.1), idle: 'dot' },
  ],
  // A banknote: a soft card with the coin in its middle.
  cash: [
    { kind: 'body', d: roundRect(2.5, 6, 19, 12, 4) },
    { kind: 'hole', d: circle(12, 12, 2.6), idle: 'ring' },
    { kind: 'hole', d: circle(6.5, 12, 1.1), idle: 'dot' },
    { kind: 'hole', d: circle(17.5, 12, 1.1), idle: 'dot' },
  ],
  // A house whose door is a notch in the walls.
  today: [
    { kind: 'body', d: 'M4 10.6L12 3.8L20 10.6V18.4A2.1 2.1 0 0 1 17.9 20.5H14.6V16.6A2.6 2.6 0 0 0 9.4 16.6V20.5H6.1A2.1 2.1 0 0 1 4 18.4Z' },
  ],
  // A bowl of soup with its steam: the restaurant's menu.
  menu: [
    { kind: 'body', d: 'M3.5 11.5H20.5A8.5 8.5 0 0 1 3.5 11.5Z' },
    { kind: 'line', d: 'M8 8.5c-.9-.9-.9-1.6 0-2.5s.9-1.6 0-2.5M12 8.5c-.9-.9-.9-1.6 0-2.5s.9-1.6 0-2.5M16 8.5c-.9-.9-.9-1.6 0-2.5s.9-1.6 0-2.5' },
  ],
  more: [
    { kind: 'dot', d: circle(5, 12, 1.8) },
    { kind: 'dot', d: circle(12, 12, 1.8) },
    { kind: 'dot', d: circle(19, 12, 1.8) },
  ],
};

/** The inner markup of one glyph as SVG elements (shared by the bar and the exports). */
export function glyphElements(key: NavGlyphKey, filled: boolean): { d: string; fill: boolean; stroke: boolean; evenOdd?: boolean }[] {
  const parts = NAV_GLYPHS[key];
  const holes = parts.filter((part) => part.kind === 'hole').map((part) => part.d).join('');
  const out: { d: string; fill: boolean; stroke: boolean; evenOdd?: boolean }[] = [];
  for (const part of parts) {
    if (part.kind === 'line') out.push({ d: part.d, fill: false, stroke: true });
    else if (part.kind === 'dot') out.push({ d: part.d, fill: true, stroke: false });
    else if (part.kind === 'body') {
      if (filled) {
        // Fill with the holes cut out, unstroked so the holes keep their size;
        // the outline alone is stroked on top for the same round corners as idle.
        out.push({ d: part.d + holes, fill: true, stroke: false, evenOdd: true });
        out.push({ d: part.d, fill: false, stroke: true });
      } else {
        out.push({ d: part.d, fill: false, stroke: true });
      }
    } else if (!filled) {
      out.push(part.idle === 'dot' ? { d: part.d, fill: true, stroke: false } : { d: part.d, fill: false, stroke: true });
    }
  }
  return out;
}
