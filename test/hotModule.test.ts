import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { BOARD_CONTRACT, isBoardModule } from '../src/boardModule';
import { renderPage } from '../src/boardFile';
import { firstLoadable, hotLoader } from '../src/hotModule';

const tempFile = (name: string) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-progress-hot-'));
  return path.join(folder, name);
};
const boardSource = (page: string, contract = BOARD_CONTRACT) =>
  `exports.contract = ${contract}; exports.renderPage = () => ${JSON.stringify(page)};`;

afterEach(() => {
  delete process.env.AGENT_PROGRESS_HOME;
});

describe('hot loading the board file', () => {
  it('loads the new copy once the file changes, without restarting', () => {
    const file = tempFile('board.js');
    fs.writeFileSync(file, boardSource('first'));
    const load = hotLoader(file, isBoardModule);
    expect(load().renderPage({ finishedMs: 0, stoppedMs: 0 }, 0)).toBe('first');
    fs.writeFileSync(file, boardSource('second, longer'));
    expect(load().renderPage({ finishedMs: 0, stoppedMs: 0 }, 0)).toBe('second, longer');
  });

  it('keeps the loaded copy while the file is unchanged', () => {
    const file = tempFile('board.js');
    fs.writeFileSync(file, boardSource('same'));
    const load = hotLoader(file, isBoardModule);
    expect(load()).toBe(load());
  });

  it('refuses a board file built for another version', () => {
    const file = tempFile('board.js');
    fs.writeFileSync(file, boardSource('old', BOARD_CONTRACT + 1));
    expect(() => hotLoader(file, isBoardModule)()).toThrow(/another version/);
  });

  it('falls back to the next source when the first is missing or refused', () => {
    const good = tempFile('board.js');
    fs.writeFileSync(good, boardSource('packed copy'));
    const sources = [hotLoader(tempFile('missing.js'), isBoardModule), hotLoader(good, isBoardModule)];
    expect(firstLoadable(sources).renderPage({ finishedMs: 0, stoppedMs: 0 }, 0)).toBe('packed copy');
  });

  it('gives the last error when no source loads', () => {
    expect(() => firstLoadable([hotLoader(tempFile('missing.js'), isBoardModule)])).toThrow(/ENOENT/);
  });
});

describe('the board file', () => {
  it('meets the contract and draws a page from the progress folder', () => {
    process.env.AGENT_PROGRESS_HOME = path.dirname(tempFile('x'));
    expect(isBoardModule({ contract: BOARD_CONTRACT, renderPage })).toBe(true);
    expect(renderPage({ finishedMs: 1, stoppedMs: 1 }, Date.now())).toMatch(/^<!DOCTYPE html>.*<body>/s);
  });
});
