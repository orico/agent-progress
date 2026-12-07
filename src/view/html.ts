/** Draws the cards. Knows nothing about where they came from. */
import { Card, Row } from '../core/board';

const QUIET_MS = 15 * 60_000;
const SAME_ETA_MS = 2 * 60_000;
const MARK: Record<Row['status'], string> = { done: '✔', running: '▶', waiting: '·' };

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const percent = (share: number) => `${Math.floor(share * 100)}%`;

export function clock(at: number, now: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date(now).toDateString()
    ? time
    : `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
}

export const ago = (ms: number) => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`;
};

function etaLine(card: Card, now: number): string {
  if (card.state !== 'active') return '';
  if (!card.eta) return card.steps.length ? 'finish time: not enough measured yet' : '';
  const rough = card.eta.basis === 'overall' ? ' (rough)' : '';
  const moved = card.etaBefore === undefined ? 0 : card.eta.at - card.etaBefore;
  const drift = Math.abs(moved) < SAME_ETA_MS ? '' :
    ` · moved ${Math.round(Math.abs(moved) / 60_000)} min ${moved > 0 ? 'later' : 'sooner'} in the last 15 min`;
  return `finishes about ${clock(card.eta.at, now)}${rough}${drift}`;
}

function rowHtml(row: Row, now: number, depth: number): string {
  const count = row.count ? ` ${row.count.done} of ${row.count.total}` : '';
  const eta = row.eta && row.status === 'running' ? ` · about ${clock(row.eta, now)}` : '';
  const value = row.status === 'waiting' ? 'waiting' : percent(row.share);
  // Subtasks of a finished or untouched stage are folded away.
  const children = row.status === 'done' ? [] : row.children;
  return `<li class="${row.status}" style="padding-left:${depth}em"><span>${MARK[row.status]} ${escape(row.name)}</span>` +
    `<span class="value">${count} ${value}${eta}</span></li>` +
    children.map((c) => rowHtml(c, now, depth + 1)).join('');
}

function cardHtml(card: Card, now: number): string {
  const quiet = card.state === 'active' && now - card.lastNews > QUIET_MS;
  const notes = [
    card.reason,
    etaLine(card, now),
    card.finishedRecently ? `${card.finishedRecently} step(s) finished in the last 15 min` : '',
    quiet ? '⚠ quiet for over 15 min' : '',
  ].filter(Boolean) as string[];
  const bar = card.share === undefined
    ? '<div class="note">no plan reported, so no percent</div>'
    : `<progress max="1" value="${card.share}"></progress><span class="share">${percent(card.share)}</span>`;
  return `<section class="${card.state}"><header><b>${card.state.toUpperCase()}</b><span>${escape(card.project)}</span></header>` +
    `<h3>${escape(card.title)}</h3>${bar}` +
    notes.map((n) => `<div class="note">${escape(n)}</div>`).join('') +
    `<ul>${card.steps.map((s) => rowHtml(s, now, 0)).join('')}</ul>` +
    `<footer>last news ${ago(now - card.lastNews)}</footer></section>`;
}

export function boardHtml(cards: Card[], now: number): string {
  return cards.length ? cards.map((c) => cardHtml(c, now)).join('') : '<p>No sessions to show.</p>';
}

const STYLE = `
body{padding:0 8px;font-family:var(--vscode-font-family);color:var(--vscode-foreground)}
section{border:1px solid var(--vscode-widget-border,#8884);border-left:4px solid var(--c);border-radius:4px;padding:8px;margin:8px 0}
.active{--c:var(--vscode-charts-green)} .holding{--c:var(--vscode-charts-yellow)}
.stopped{--c:var(--vscode-charts-red)} .finished{--c:var(--vscode-charts-blue)}
header{display:flex;justify-content:space-between;gap:8px;font-size:.85em} header b{color:var(--c)}
h3{margin:4px 0;font-size:1em;overflow-wrap:anywhere}
progress{width:calc(100% - 3.5em);height:8px} .share{margin-left:.5em}
ul{list-style:none;padding:0;margin:6px 0 0}
li{display:flex;flex-wrap:wrap;justify-content:space-between;column-gap:8px} li.waiting{opacity:.6} .value{white-space:nowrap;margin-left:auto}
.note,footer{font-size:.85em;opacity:.8} footer{margin-top:4px}`;

export function pageHtml(body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">` +
    `<style>${STYLE}</style></head><body>${body}</body></html>`;
}
