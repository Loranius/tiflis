import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* Task 0006: Каса and Графік in variant A (prototype 0001, #a-cash / #a-schedule). */

// Git on Windows may check files out with CRLF; the checks expect LF.
const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const design = read('DESIGN.md').toLowerCase();
const theme = read('src/theme/tiflis-theme.css');
const cashCss = read('src/pages/cash-v3.css');
const schedCss = read('src/pages/schedule-v3.css');
const cashTsx = read('src/pages/CashPage.tsx');
const schedTsx = read('src/pages/SchedulePage.tsx');

function withoutDataUrls(css: string): string {
  return css.replace(/url\("data:[^"]*"\)/g, '');
}

/** Body of every rule whose selector list contains `selector` exactly. */
function rules(css: string, selector: string): string[] {
  const out: string[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(re)) {
    const selectors = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (selectors.includes(selector)) out.push(m[2]);
  }
  return out;
}

for (const [name, css] of [['cash-v3.css', cashCss], ['schedule-v3.css', schedCss]] as const) {
  test(`${name}: colours come from tokens, no hex literals`, () => {
    const hexes = [...withoutDataUrls(css).matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
    assert.deepEqual(hexes, [], `hex literals left: ${hexes.join(', ')}`);
  });

  test(`${name}: no rgba() outside the documented segment-thumb shadow`, () => {
    const values = [...css.matchAll(/rgba\(([^)]*)\)/g)].map((m) => m[1].replace(/\s+/g, ''));
    for (const value of values) assert.equal(value, '0,0,0,0.35', `rgba(${value}) is not a token`);
  });

  test(`${name}: no token fallbacks hiding literal colours`, () => {
    assert.doesNotMatch(css, /var\(--t-[\w-]+,\s*rgba?\(/);
  });
}

test('chart bar colours are tokens named in DESIGN.md', () => {
  assert.match(theme, /--t-chart-bar:\s*#5A5751;/i);
  assert.match(theme, /--t-chart-bar-hover:\s*#6E6A63;/i);
  assert.ok(design.includes('#5a5751') && design.includes('#6e6a63'));
  assert.match(cashCss, /var\(--t-chart-bar\)/);
  assert.match(cashCss, /var\(--t-chart-bar-hover\)/);
});

test('primary hover uses --t-gold-hover', () => {
  assert.match(cashCss, /var\(--t-gold-hover\)/);
});

test('Каса: tiles are Середня, Найкраща, Місце as in #a-cash', () => {
  const stats = cashTsx.slice(cashTsx.indexOf('className="cv3-stats"'));
  const block = stats.slice(0, stats.indexOf('</div>\n\n'));
  const labels = [...block.matchAll(/<span>([^<{]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(labels, ['Середня', 'Найкраща', 'Місце']);
});

test('Каса: payout note carries the period cash and tips, apart from the payout', () => {
  assert.match(cashTsx, /Каса за період/);
  assert.match(cashTsx, /рахуються окремо від виплати/);
});

test('Каса: month row sits on its own line under the tabs, with the year', () => {
  const bar = cashTsx.indexOf('className="cv3-bar"');
  const month = cashTsx.indexOf('className="cv3-month"');
  const barEnd = cashTsx.indexOf('</div>', cashTsx.indexOf('className="cv3-tabs"'));
  assert.ok(bar > 0 && month > barEnd, 'month switcher follows the tab row');
  assert.match(cashTsx, /\{MONTHS\[monthIndex\]\} \{monthDate\.getFullYear\(\)\}/);
});

test('Каса ≥1024px: the left column is its own stack, so records do not stretch its gaps', () => {
  assert.match(cashTsx, /className="cv3-side"/);
  const side = cashTsx.indexOf('className="cv3-side"');
  const records = cashTsx.indexOf('className="cv3-card cv3-records"');
  for (const part of ['className="cv3-payout', 'className="cv3-stats"', 'className="cv3-card cv3-chart-card"']) {
    const at = cashTsx.indexOf(part);
    assert.ok(at > side && at < records, `${part} sits inside .cv3-side`);
  }
  assert.doesNotMatch(cashCss, /'payout records'/, 'no spanning grid areas that spread the left column');
  const wide = cashCss.slice(cashCss.indexOf('@media (min-width: 1024px)'));
  assert.match(wide, /\.cv3-overview \.cv3-side\s*\{[^}]*align-self:\s*start/);
});

test('Графік: month row first, then Команда / Мій графік as a full-width segmented control', () => {
  const month = schedTsx.indexOf('className="sv3-month"');
  const scope = schedTsx.indexOf('className="sv3-seg sv3-scope"');
  assert.ok(month > 0 && scope > month);
  assert.match(schedTsx, /role="radiogroup" aria-label="Режим графіка"/);
  assert.match(schedTsx, /\{MONTHS\[monthIndex\]\} \{monthDate\.getFullYear\(\)\}/);
});

test('Графік: text-3 never sits on surface-3 (4.45:1)', () => {
  const chipOn = rules(schedCss, '.sv3-chips button.is-on span').join('');
  assert.match(chipOn, /color:\s*var\(--t-text-2\)/);
  const offCode = rules(schedCss, '.sv3-code.tone-off').join('');
  assert.match(offCode, /color:\s*var\(--t-text-2\)/);
  const hover = rules(schedCss, '.sv3-cell:not(:disabled):hover').join('');
  assert.doesNotMatch(hover, /surface-3/);
});

test('Графік: leave codes on raised panels use the light down text (≥4.5:1)', () => {
  assert.match(schedCss, /\.sv3-brush-codes \.sv3-code\.tone-leave[^{]*\{[^}]*color:\s*var\(--t-down-text\)/);
  assert.match(schedCss, /\.sv3-picker-grid \.sv3-code\.tone-leave[^{]*\{[^}]*color:\s*var\(--t-down-text\)/);
});

test('Каса: only the ₴ sign is halved, the payout number keeps the display size', () => {
  assert.doesNotMatch(cashCss.replace(/\/\*[\s\S]*?\*\//g, ''), /\.cv3-payout-sum span\s*\{/);
  assert.match(cashCss, /\.cv3-payout-sum > span:last-child\s*\{[^}]*font-size:\s*0\.5em/);
});

test('Каса: calendar days outside the half are not faded below 4.5:1 with opacity', () => {
  const out = rules(cashCss, '.cv3-cal-day.is-out').join('');
  assert.doesNotMatch(out, /opacity/);
});
