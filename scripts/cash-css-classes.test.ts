import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The cash page tab strip is `.cv3-bar`. A progress bar once reused that
// name, and its 4px/overflow rule squashed the «Огляд / Топ каси» tabs.
test('cash tab strip class is declared once and not reused by components', () => {
  const css = readFileSync(new URL('../src/pages/cash-v3.css', import.meta.url), 'utf8');
  assert.equal(css.match(/^\.cv3-bar \{/gm)?.length, 1);
  const top = readFileSync(new URL('../src/components/CashTopList.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(top, /["\s]cv3-bar["\s]/);
});
