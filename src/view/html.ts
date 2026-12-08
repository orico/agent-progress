/** Draws the cards. Knows nothing about where they came from. */
import { Card, Row } from '../core/board';

const QUIET_MS = 15 * 60_000;
const SAME_ETA_MS = 2 * 60_000;
const ETA_PREFIX = { items: '', atLeast: '≥' };
const ETA_MEANING = {
  items: 'from the pace of the items counted',
  atLeast: 'no sooner than the slowest counted step',
};

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const percent = (share: number) => `${Math.floor(share * 100)}%`;

/** 24-hour time, with the day only when it is not today. */
export function clock(at: number, now: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date(now).toDateString()
    ? time
    : `${date.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}

const minutes = (ms: number) => Math.round(ms / 60_000);

function etaHtml(card: Card, now: number): string {
  if (!card.eta) return '';
  const moved = card.etaBefore === undefined ? 0 : card.eta.at - card.etaBefore;
  const drift = Math.abs(moved) < SAME_ETA_MS ? '' : ` ${moved > 0 ? '+' : '−'}${minutes(Math.abs(moved))}m`;
  return `<span title="Finish time, ${ETA_MEANING[card.eta.basis]}. +/− is the change over 15 minutes.">` +
    `${ETA_PREFIX[card.eta.basis]}${clock(card.eta.at, now)}${drift}</span>`;
}

/**
 * Percent and finish time where items are counted. A running step that counts nothing
 * shows how long it has run instead: any percent for it would be made up.
 */
function progressCells(row: Row, now: number): [string, string] {
  if (row.status === 'done') return ['✓', ''];
  if (row.status === 'waiting') return ['', ''];
  const measured = row.count !== undefined || row.children.length > 0 && row.share > 0;
  if (measured) return [percent(row.share), row.eta ? clock(row.eta, now) : ''];
  const running = row.startedAt === undefined || row.children.length ? '' : `${minutes(now - row.startedAt)}m`;
  return ['…', running];
}

/** Each level of nesting moves a row this far right: a task sits under the one it waits for. */
const INDENT_PX = 8;

const allDone = (rows: Row[]): boolean => rows.every((r) => r.status === 'done' && allDone(r.children));

function rowHtml(row: Row, now: number, depth: number): string {
  const count = row.count ? `${row.count.done}/${row.count.total}` : '';
  const [value, time] = progressCells(row, now);
  // The steps under a finished step are folded away once they are all finished too.
  const children = row.status === 'done' && allDone(row.children) ? [] : row.children;
  const indent = depth ? ` style="padding-left:${depth * INDENT_PX}px"` : '';
  return `<tr class="${row.status}" title="${escape(`${row.name} ${count}`.trim())}">` +
    `<td class="name${depth ? ' sub' : ''}"${indent}><div>${escape(row.name)}</div></td>` +
    `<td class="count">${count}</td><td>${value}</td><td>${time}</td></tr>` +
    children.map((c) => rowHtml(c, now, depth + 1)).join('');
}

function cardHtml(card: Card, now: number): string {
  const quiet = card.state === 'active' && now - card.lastNews > QUIET_MS;
  const status = [
    `<b>${card.state}</b>`,
    etaHtml(card, now),
    quiet ? `quiet ${minutes(now - card.lastNews)}m` : '',
    escape(card.project),
  ].filter(Boolean).join(' · ');
  const share = card.share === undefined ? '' : percent(card.share);
  const bar = card.share === undefined || card.state === 'finished' ? '' : `<progress max="1" value="${card.share}"></progress>`;
  const reason = card.state === 'holding' && card.reason ? `<div class="reason">${escape(card.reason)}</div>` : '';
  const rows = card.state === 'finished' ? '' : card.steps.map((s) => rowHtml(s, now, 0)).join('');
  return `<section class="${card.state}" title="${escape(card.title)}">` +
    `<header><h3>${escape(card.title)}</h3><span>${share}</span></header>` +
    `<div class="status">${status}</div>${reason}${bar}` +
    (rows ? `<table>${rows}</table>` : '') + `</section>`;
}

export function boardHtml(cards: Card[], now: number): string {
  return cards.length ? cards.map((c) => cardHtml(c, now)).join('') : '<p>No sessions.</p>';
}

/** Below this width the item counts move to the row's tooltip. */
const COUNT_COLUMN_MIN_PX = 260;

const STYLE = `
body{padding:0 4px;font-family:var(--vscode-font-family);font-size:12px;line-height:1.3;color:var(--vscode-foreground)}
section{border-left:3px solid var(--c);padding:0 0 0 5px;margin:0 0 10px}
.active{--c:var(--vscode-charts-green)} .holding{--c:var(--vscode-charts-yellow)}
.stopped{--c:var(--vscode-charts-red)} .finished{--c:var(--vscode-charts-blue)}
header{display:flex;justify-content:space-between;gap:6px;font-weight:600}
h3{margin:0;font-size:1em;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.status{font-size:11px;opacity:.85} .status b{color:var(--c)}
.reason{color:var(--c)}
progress{display:block;width:100%;height:3px;margin:3px 0}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td{padding:1px 0 1px 5px;text-align:right;white-space:nowrap;vertical-align:top;border-top:1px solid var(--vscode-widget-border,#8883)}
td.name{padding-left:0;text-align:left;white-space:normal;width:100%;overflow-wrap:anywhere}
td.sub{padding-left:8px}
td.name div{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
tr.waiting{opacity:.55}
tr.done td{color:var(--vscode-testing-iconPassed,#3fb950)}
.count{display:none} @media (min-width:${COUNT_COLUMN_MIN_PX}px){.count{display:table-cell}}`;

export function pageHtml(body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">` +
    `<style>${STYLE}</style></head><body>${body}</body></html>`;
}
