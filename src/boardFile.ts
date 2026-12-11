/** Entry of the separately built board file: reads the sessions and draws the whole page. */
import { BOARD_CONTRACT, BoardModule } from './boardModule';
import { readBoard } from './core/board';
import { Keep } from './core/keep';
import { boardHtml, pageHtml } from './view/html';

export const contract: BoardModule['contract'] = BOARD_CONTRACT;

export function renderPage(keep: Keep, now: number): string {
  try {
    return pageHtml(boardHtml(readBoard(keep, now), now));
  } catch (error) {
    return pageHtml(`<p>Could not read progress: ${String(error).replace(/</g, '&lt;')}</p>`);
  }
}
