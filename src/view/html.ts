/** Draws the cards. Knows nothing about where they came from. */
import { createHash } from 'crypto';
import { Card, Row } from '../core/board';

const QUIET_MS = 15 * 60_000;
const SAME_ETA_MS = 2 * 60_000;
/** The remembered name of the folded section holding finished sessions. */
const ARCHIVE_KEY = 'archive';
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

/** The card's title line and status line, shared by open and archived cards. */
function headHtml(card: Card, now: number): string {
  const quiet = card.state === 'active' && now - card.lastNews > QUIET_MS;
  const status = [
    `<b>${card.state}</b>`,
    etaHtml(card, now),
    quiet ? `quiet ${minutes(now - card.lastNews)}m` : '',
    escape(card.project),
  ].filter(Boolean).join(' · ');
  const share = card.share === undefined ? '' : percent(card.share);
  return `<header><h3>${escape(card.title)}</h3><span>${share}</span></header><div class="status">${status}</div>`;
}

const stepsHtml = (card: Card, now: number) => {
  const rows = card.steps.map((s) => rowHtml(s, now, 0)).join('');
  return rows ? `<table>${rows}</table>` : '';
};

/** A session still on the go: holding, active or stopped. */
function cardHtml(card: Card, now: number): string {
  const bar = card.share === undefined ? '' : `<progress max="1" value="${card.share}"></progress>`;
  const reason = card.state === 'holding' && card.reason ? `<div class="reason">${escape(card.reason)}</div>` : '';
  return `<section class="${card.state}" title="${escape(card.title)}">` +
    headHtml(card, now) + reason + bar + stepsHtml(card, now) + `</section>`;
}

/** A finished session: folded to its title, opens to show its steps. */
const archivedHtml = (card: Card, now: number) =>
  `<details class="${card.state}" data-key="${escape(card.id)}" title="${escape(card.title)}">` +
  `<summary>${headHtml(card, now)}</summary>${stepsHtml(card, now)}</details>`;

/** Every finished session in one folded section at the top, so the rest of the board is work still going. */
function archiveHtml(finished: Card[], now: number): string {
  if (!finished.length) return '';
  return `<details class="archive" data-key="${ARCHIVE_KEY}"><summary>Archive · ${finished.length} finished</summary>` +
    finished.map((c) => archivedHtml(c, now)).join('') + `</details>`;
}

export function boardHtml(cards: Card[], now: number): string {
  if (!cards.length) return '<p>No sessions.</p>';
  const going = cards.filter((c) => c.state !== 'finished');
  return archiveHtml(cards.filter((c) => c.state === 'finished'), now) +
    (going.length ? going.map((c) => cardHtml(c, now)).join('') : '<p>Nothing running.</p>');
}

/**
 * The page is written again whenever it changes, which would fold every section shut. This
 * remembers which ones the person opened, in the panel's own saved state, and opens them again.
 */
const REMEMBER_OPEN = `(() => {
  if (typeof acquireVsCodeApi !== 'function') return;
  const vscode = acquireVsCodeApi();
  const open = new Set((vscode.getState() || {}).open || []);
  for (const section of document.querySelectorAll('details[data-key]')) {
    section.open = open.has(section.dataset.key);
    section.addEventListener('toggle', () => {
      if (section.open) open.add(section.dataset.key); else open.delete(section.dataset.key);
      vscode.setState({ open: [...open] });
    });
  }
})();`;
const REMEMBER_OPEN_HASH = createHash('sha256').update(REMEMBER_OPEN).digest('base64');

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
summary{cursor:pointer;list-style:none} summary::-webkit-details-marker{display:none}
details.archive{margin:0 0 10px;padding-bottom:4px;border-bottom:1px solid var(--vscode-widget-border,#8883)}
details.archive>summary{font-weight:600;opacity:.85}
details.archive>summary::before{content:'▸ '} details.archive[open]>summary::before{content:'▾ '}
details.finished{border-left:3px solid var(--c);padding:0 0 0 5px;margin:6px 0 0}
.count{display:none} @media (min-width:${COUNT_COLUMN_MIN_PX}px){.count{display:table-cell}}`;

export function pageHtml(body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${REMEMBER_OPEN_HASH}'">` +
    `<style>${STYLE}</style></head><body>${body}<script>${REMEMBER_OPEN}</script></body></html>`;
}
