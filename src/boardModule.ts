/**
 * What the extension and the separately built board file agree on. The board file holds all the
 * code that changes often, so a new copy is picked up without reloading the editor window.
 */
import type { Keep } from './core/board';

/** Raise this whenever `renderPage` changes shape; an older extension then keeps its own copy. */
export const BOARD_CONTRACT = 1;
export const BOARD_FILE = 'board.js';

export interface BoardModule {
  contract: number;
  renderPage(keep: Keep, now: number): string;
}

export const isBoardModule = (exports: unknown): exports is BoardModule =>
  typeof exports === 'object' && exports !== null &&
  (exports as BoardModule).contract === BOARD_CONTRACT &&
  typeof (exports as BoardModule).renderPage === 'function';
