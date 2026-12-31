import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEXTS } from '../src/i18n.js';
import { ColorBackend } from '../src/modes/color.js';
import { TextureBackend } from '../src/modes/texture.js';

test('modes, tools and the status line of each mode have a text', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  for (const [, m] of /MODES = \[(.*)\]/.exec(app)[1].matchAll(/'(\w+)'/g)) assert.ok(TEXTS.en[`mode.${m}`] && TEXTS.en[`mode.${m}.tip`], m);
  for (const [, tool] of app.matchAll(/setTool\('(\w+)'\)/g)) assert.ok(TEXTS.en[`hint.${tool}`], tool);
  const color = new ColorBackend(); color.pal = { count: 3 };
  for (const b of [color, new TextureBackend(() => {})]) assert.ok(b.stats()[0] in TEXTS.en);
});
