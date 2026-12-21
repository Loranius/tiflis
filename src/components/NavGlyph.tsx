import { glyphElements, type NavGlyphKey } from '../lib/navGlyphData';

/** One bottom-bar glyph; `filled` is the active tab's form. */
export function NavGlyph({ name, size = 22, strokeWidth = 1.9, filled = false }: { name: NavGlyphKey; size?: number; strokeWidth?: number; filled?: boolean }) {
  return (
    <svg
      className={`nav-glyph${filled ? ' is-filled' : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {glyphElements(name, filled).map((element, index) => (
        <path
          key={index}
          d={element.d}
          fill={element.fill ? 'currentColor' : 'none'}
          stroke={element.stroke ? 'currentColor' : 'none'}
          fillRule={element.evenOdd ? 'evenodd' : undefined}
        />
      ))}
    </svg>
  );
}
