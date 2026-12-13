import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initialsOf } from '../src/lib/initials.ts';

/* Variant A of the redesign (task 0003): the shared tokens and shell. */

const design = readFileSync('DESIGN.md', 'utf8').toLowerCase();
const theme = readFileSync('src/theme/tiflis-theme.css', 'utf8');
const shell = readFileSync('src/theme/shell-a.css', 'utf8');
const main = readFileSync('src/main.tsx', 'utf8');

function hexes(css: string): string[] {
  const clean = css.replace(/url\("data:[^"]*"\)/g, '');
  return [...new Set([...clean.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)].map((m) => m[0].toLowerCase()))];
}

function rgbas(css: string): string[] {
  return [...new Set([...css.matchAll(/rgba\(([^)]*)\)/g)].map((m) => m[1].replace(/\s+/g, '')))];
}

test('theme and shell use only colours named in DESIGN.md', () => {
  for (const hex of [...hexes(theme), ...hexes(shell)]) {
    assert.ok(design.includes(hex), `${hex} is not in DESIGN.md`);
  }
});

test('translucent colours are DESIGN.md tokens or its documented ground/surface/scrim mixes', () => {
  const allowed = new Set([
    '244,238,226,0.08', '244,238,226,0.16', // line, line-strong
    '209,180,107,0.12', '209,180,107,0.07', // gold-tint, gold-wash
    '229,139,128,0.14', '159,180,232,0.14', // down-tint, bar-tint
    '22,21,20,0.88', // top bar: ground at 88%
    '32,31,30,0.96', // mobile nav: surface at 96%
    '8,8,7,0.62', // scrim
    '209,180,107,0.6', // corner ticks
    '0,0,0,0.35', // segment thumb shadow
  ]);
  for (const value of [...rgbas(theme), ...rgbas(shell)]) {
    const [r, g, b, a] = value.split(',');
    const key = `${r},${g},${b},${Number(a)}`;
    const normalised = [...allowed].map((entry) => {
      const parts = entry.split(',');
      return `${parts[0]},${parts[1]},${parts[2]},${Number(parts[3])}`;
    });
    assert.ok(normalised.includes(key), `rgba(${value}) is not a DESIGN.md colour`);
  }
});

test('tokens match DESIGN.md values', () => {
  const tokens: Record<string, string> = {
    '--t-ground': '#161514', '--t-surface': '#201F1E', '--t-surface-2': '#2B2A29', '--t-surface-3': '#353432',
    '--t-text': '#F4F0E8', '--t-text-2': '#ADA79C', '--t-text-3': '#A09A90', '--t-gold': '#D1B46B',
    '--t-gold-press': '#BFA25A', '--t-on-gold': '#1A1918', '--t-up': '#7DC593', '--t-down': '#E58B80',
    '--t-radius-s': '10px', '--t-radius-m': '14px', '--t-radius-l': '20px', '--t-radius-dialog': '22px',
    '--t-space-xs': '4px', '--t-space-sm': '8px', '--t-space-md': '12px', '--t-space-card': '14px',
    '--t-space-lg': '16px', '--t-space-xl': '20px',
  };
  for (const [name, value] of Object.entries(tokens)) {
    assert.match(theme, new RegExp(`${name}:\\s*${value};`, 'i'), `${name} should be ${value}`);
  }
});

test('legacy names no longer carry old-portal colours', () => {
  for (const name of ['--gold-bright', '--wine', '--wine-soft', '--action-success', '--shadow', '--shadow-sm']) {
    assert.match(theme, new RegExp(`${name}:\\s*(var\\(--t-[a-z0-9-]+\\)|none);`), `${name} is bridged`);
  }
});

test('the variant A shell layer loads after every other stylesheet', () => {
  const imports = [...main.matchAll(/^import '\.\/([^']+\.css)';$/gm)].map((m) => m[1]);
  assert.equal(imports.at(-1), 'theme/shell-a.css');
});

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('text on every surface reads at 4.5:1 or more', () => {
  const grounds = ['#161514', '#201F1E', '#2B2A29', '#353432'];
  for (const text of ['#F4F0E8', '#ADA79C', '#D1B46B']) {
    for (const ground of grounds) {
      assert.ok(contrast(text, ground) >= 4.5, `${text} on ${ground}: ${contrast(text, ground).toFixed(2)}`);
    }
  }
  // Quiet Stone (text-3) is for metadata on ground, surface and brand charcoal only:
  // on raised charcoal it drops to 4.45:1, so the shell never puts it there.
  for (const ground of grounds.slice(0, 3)) {
    assert.ok(contrast('#A09A90', ground) >= 4.5, `text-3 on ${ground}`);
  }
  assert.ok(contrast('#A09A90', '#353432') < 4.5, 'keeps the note above honest');
  assert.ok(contrast('#1A1918', '#D1B46B') >= 4.5, 'ink on gold');
});

test('initialsOf takes up to two initials, upper case', () => {
  assert.equal(initialsOf('Олена Демо'), 'ОД');
  assert.equal(initialsOf('андрій'), 'А');
  assert.equal(initialsOf('  Марія   Сергіївна Коваль '), 'МС');
  assert.equal(initialsOf('«Ігор» Т.'), 'ІТ');
  assert.equal(initialsOf(''), '?');
});

test('initialsOf drops apostrophes inside a name instead of splitting the word', () => {
  assert.equal(initialsOf("Дар'я Коваль"), 'ДК');
  assert.equal(initialsOf('В’ячеслав Ющенко'), 'ВЮ');
  assert.equal(initialsOf('Марʼяна Бойко'), 'МБ');
});

test('initialsOf keeps surrogate pairs whole', () => {
  assert.equal(initialsOf('𝓐нна 😀ля'), '𝓐😀');
});

/* Rework 0003-a: review notes from the art director and the code reviewer. */

function rule(css: string, selector: string): string {
  const at = css.indexOf(selector);
  assert.ok(at >= 0, `${selector} is styled`);
  return css.slice(at, css.indexOf('}', at));
}

test('the focus ring skips programmatic focus targets', () => {
  assert.match(shell, /\[tabindex\]:not\(\[tabindex="-1"\]\)\)?:focus-visible/);
});

test('approving a request is a secondary action, gold stays one per screen', () => {
  const primary = shell.slice(shell.indexOf('/* Primary:'), shell.indexOf('/* Secondary:'));
  assert.doesNotMatch(primary, /is-approve/);
  assert.doesNotMatch(shell, /:root \.is-approve/);
  assert.match(rule(shell, '.registration-actions-v4 .is-approve'), /var\(--t-surface-2\)/);
  assert.match(theme, /--action-success:\s*var\(--t-surface-2\);/);
});

test('primary buttons lighten to the gold-hover token (#DCC07A) on hover', () => {
  assert.match(theme, /--t-gold-hover:\s*#DCC07A;/i);
  assert.match(shell, /\.admin-primary-v2:hover[^{]*\{[^}]*var\(--t-gold-hover\)/);
  assert.doesNotMatch(shell, /#DCC07A/i);
});

test('duty action labels never break inside a word', () => {
  const labels = rule(shell, ':root :is(.duty-planner-actions-v1, .duty-planner-date-v1, .duty-planner-bottom-actions-v2) button');
  assert.match(labels, /word-break:\s*normal/);
  assert.match(labels, /hyphens:\s*none/);
});

test('duty action labels may wrap between words, so 320 px never scrolls sideways', () => {
  const labels = rule(shell, ':root :is(.duty-planner-actions-v1, .duty-planner-date-v1, .duty-planner-bottom-actions-v2) button');
  assert.doesNotMatch(labels, /white-space:\s*nowrap/);
});

test('the toolbar save is a plain secondary, gold stays with the send', () => {
  assert.doesNotMatch(shell, /\.duty-planner-actions-v1 button\.is-save\s*\{[^}]*--t-gold/);
});

test('the today jump is a plain secondary button, not a selected state', () => {
  assert.doesNotMatch(shell, /\.duty-planner-date-v1 button\.is-accent\s*,/);
});

test('date labels are quiet sentence-case captions', () => {
  const label = rule(shell, '.duty-planner-date-v1 label span');
  assert.match(label, /font-size:\s*13px/);
  assert.match(label, /var\(--t-text-2\)/);
  assert.match(label, /text-transform:\s*none/);
});

test('Prata is gone: no web font request, no Prata rules in the brand block', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.doesNotMatch(html, /Prata|fonts\.googleapis|fonts\.gstatic/);
  assert.doesNotMatch(readFileSync('src/styles.css', 'utf8'), /Prata/);
  const boundary = readFileSync('src/components/RootErrorBoundary.tsx', 'utf8');
  assert.doesNotMatch(boundary, /Prata|#f4d98e/i);
});

test('the phone top-bar avatar reuses .avatar instead of copying it', () => {
  const shellTsx = readFileSync('src/components/AppShell.tsx', 'utf8');
  assert.match(shellTsx, /className="avatar topbar-avatar"/);
  const topbarAvatar = rule(shell, 'body .app-shell .topbar .topbar-avatar');
  assert.doesNotMatch(topbarAvatar, /box-shadow|background|color:/);
});

/* Rework 0003-a, round 3. */

const scale = new Set(['10px', '14px', '20px', '22px', '12px', '9px', '999px', '50%']);

test('the error screen uses only DESIGN.md colours and a Primary button', () => {
  const boundary = readFileSync('src/components/RootErrorBoundary.tsx', 'utf8');
  for (const hex of hexes(boundary)) assert.ok(design.includes(hex), `${hex} is not in DESIGN.md`);
  assert.doesNotMatch(boundary, /gradient|uppercase|letterSpacing:\s*'\.1/);
  for (const m of boundary.matchAll(/borderRadius:\s*(\d+)/g)) assert.ok(scale.has(`${m[1]}px`), `radius ${m[1]}`);
  const button = boundary.slice(boundary.indexOf('<button'));
  assert.match(button, /background:\s*'#D1B46B'/i);
  assert.match(button, /color:\s*'#1A1918'/i);
});

test('the boot screen uses DESIGN.md text, hairlines and radii', () => {
  const html = readFileSync('index.html', 'utf8');
  const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  for (const hex of hexes(style)) assert.ok(design.includes(hex), `${hex} is not in DESIGN.md`);
  for (const value of rgbas(style)) {
    const a = Number(value.split(',')[3]);
    if (value.startsWith('244,238,226')) assert.ok(a === 0.08 || a === 0.16, `line rgba(${value})`);
  }
  for (const m of style.matchAll(/border-radius:\s*([0-9.]+(?:px|%))/g)) assert.ok(scale.has(m[1]), `radius ${m[1]}`);
});

test('the bottom bar floats 22px above the edge, as in the prototype, and the mascot clears it', () => {
  const nav = rule(shell, 'body .app-shell .mobile-nav.legacy-mobile-nav {');
  assert.match(nav, /bottom:\s*calc\(22px \+ env\(safe-area-inset-bottom\)\)/);
  const mascot = rule(shell, 'body .mk-layer');
  const lift = Number(/bottom:\s*calc\((\d+)px/.exec(mascot)?.[1]);
  assert.ok(lift >= 22 + 64 + 8, `mascot sits ${lift}px up`);
});

test('the tap that opens «Ще» cannot log out', async () => {
  const { isOpeningTap, SHEET_TAP_GUARD_MS } = await import('../src/lib/tapGuard.ts');
  assert.ok(SHEET_TAP_GUARD_MS >= 550, 'covers the sheet entrance');
  assert.equal(isOpeningTap(null, 1000), false);
  assert.equal(isOpeningTap(1000, 1000 + 120), true);
  assert.equal(isOpeningTap(1000, 1000 + SHEET_TAP_GUARD_MS - 1), true);
  assert.equal(isOpeningTap(1000, 1000 + SHEET_TAP_GUARD_MS), false);
  const shellTsx = readFileSync('src/components/AppShell.tsx', 'utf8');
  const logout = shellTsx.slice(shellTsx.indexOf('className="mobile-more-logout"'));
  assert.match(logout.slice(0, 200), /onClick=\{logoutFromSheet\}/);
  assert.match(shellTsx, /isOpeningTap\(moreOpenedAt\.current, performance\.now\(\)\)/);
});

/* Rework 0003-a, round 4. */

test('primary buttons press without a scale under «reduce motion»', () => {
  const reduce = shell.slice(shell.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(reduce.length > 0, 'shell has a reduce-motion block');
  assert.match(reduce, /\.admin-primary-v2:active[^{]*\{[^}]*transform:\s*none/);
});

test('a double tap on the bottom bar or «Ще» never selects a label', () => {
  const noSelect = rule(shell, 'body .mobile-more-sheet :is(button, a)');
  assert.match(noSelect, /user-select:\s*none/);
  assert.match(shell, /\.legacy-mobile-nav \.mobile-nav-item[^{]*\{[^}]*user-select:\s*none/);
  assert.match(shell, /\.mobile-more-sheet ::selection\s*\{[^}]*var\(--t-gold-tint\)/);
});

test('no dead Prata font-family is left in admin and duty planner styles', () => {
  assert.doesNotMatch(readFileSync('src/pages/admin.css', 'utf8'), /Prata/);
  assert.doesNotMatch(readFileSync('src/components/duty-planner.css', 'utf8'), /Prata/);
});

test('the boot screen speaks in Golos Text at 19px with a 20px logo tile', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.match(html, /#boot-recovery\{[^}]*font-family:"Golos Text",system-ui/);
  assert.match(html, /#boot-recovery strong\{font-size:19px;font-weight:700/);
  assert.doesNotMatch(html, /border-radius:21px/);
});
