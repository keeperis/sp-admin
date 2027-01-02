import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { adminAppViewport } from './admin-app';

test('mobile fields in pages, portals and rich text keep a 16px floor and allow pinch zoom', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  const mobile = css.match(/@media [^{]*\(pointer: coarse\)[^{]*\{([^}]+)\}/)?.[1];
  assert.ok(mobile);
  for (const selector of ['input', 'textarea', 'select', '[contenteditable]']) {
    assert.ok(mobile.includes(selector), `Missing mobile rule for ${selector}`);
  }
  assert.match(mobile, /font-size:\s*max\(16px,\s*1rem,/);
  assert.notEqual(adminAppViewport.userScalable, false);
  assert.equal(adminAppViewport.maximumScale, undefined);
});
