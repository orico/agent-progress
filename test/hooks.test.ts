import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain script without type declarations
import { addHooks } from '../scripts/hooks.mjs';

describe('install', () => {
  const mine = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'other' }] }] }, theme: 'dark' };

  it('adds hooks and keeps what was there', () => {
    const { settings, added } = addHooks(mine, '/bin/node', '/c/progress.js');
    expect(added).toBe(7);
    expect(settings.theme).toBe('dark');
    expect(settings.hooks.Stop).toHaveLength(2);
    expect(mine.hooks.Stop).toHaveLength(1);
  });

  it('adds nothing the second time', () => {
    const once = addHooks({}, '/bin/node', '/c/progress.js').settings;
    expect(addHooks(once, '/bin/node', '/c/progress.js').added).toBe(0);
  });
});
