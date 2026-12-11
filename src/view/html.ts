/** Draws the cards. Knows nothing about where they came from. */
import { createHash } from 'crypto';
import { Card, Row, Shelf, ShelvedCard } from '../core/board';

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

/** The card's title line and status line, shared by cards in both tabs. */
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
const finishedCardHtml = (card: Card, now: number) =>
  `<details class="${card.state}" data-key="${escape(card.id)}" title="${escape(card.title)}">` +
  `<summary>${headHtml(card, now)}</summary>${stepsHtml(card, now)}</details>`;

/** The tabs, in order; the first is shown until another is picked. */
const TABS: Array<{ key: Shelf; label: string; empty: string; draw: (card: Card, now: number) => string }> = [
  { key: 'going', label: 'Going', empty: 'Nothing running.', draw: cardHtml },
  { key: 'finished', label: 'Finished', empty: 'Nothing finished lately.', draw: finishedCardHtml },
  { key: 'archive', label: 'Archive', empty: 'Nothing archived.', draw: finishedCardHtml },
];
const tabId = (key: Shelf) => `tab-${key}`;

/**
 * Each tab is a hidden radio button and a label that clicks it; the page's style shows the panel
 * of the checked one. So tabs switch with no script at all.
 */
export function boardHtml(cards: ShelvedCard[], now: number): string {
  if (!cards.length) return '<p>No sessions.</p>';
  const groups = TABS.map((tab) => ({ ...tab, cards: cards.filter((c) => c.shelf === tab.key) }));
  const radios = groups.map((g, i) =>
    `<input type="radio" name="tab" class="tab" id="${tabId(g.key)}" value="${g.key}"${i === 0 ? ' checked' : ''}>`).join('');
  const labels = groups.map((g) => `<label for="${tabId(g.key)}">${g.label} · ${g.cards.length}</label>`).join('');
  const panels = groups.map((g) => `<div class="panel" data-panel="${g.key}">` +
    (g.cards.length ? g.cards.map((c) => g.draw(c, now)).join('') : `<p>${g.empty}</p>`) + `</div>`).join('');
  return `${radios}<nav class="tabs">${labels}</nav>${panels}`;
}

/**
 * The page is written again whenever it changes, which would go back to the first tab and fold
 * every finished card shut. This keeps both in the panel's own saved state and puts them back.
 */
const KEEP_CHOICES = `(() => {
  if (typeof acquireVsCodeApi !== 'function') return;
  const vscode = acquireVsCodeApi();
  const saved = vscode.getState() || {};
  const open = new Set(saved.open || []);
  let tab = saved.tab;
  const save = () => vscode.setState({ tab, open: [...open] });
  for (const radio of document.querySelectorAll('input.tab')) {
    if (radio.value === tab) radio.checked = true;
    radio.addEventListener('change', () => { tab = radio.value; save(); });
  }
  for (const card of document.querySelectorAll('details[data-key]')) {
    card.open = open.has(card.dataset.key);
    card.addEventListener('toggle', () => {
      if (card.open) open.add(card.dataset.key); else open.delete(card.dataset.key);
      save();
    });
  }
})();`;
const KEEP_CHOICES_HASH = createHash('sha256').update(KEEP_CHOICES).digest('base64');

/** Shows the checked tab's panel and marks its label. */
const TAB_STYLE = TABS.map(({ key }) =>
  `#${tabId(key)}:checked~.panel[data-panel="${key}"]{display:block}` +
  `#${tabId(key)}:checked~nav label[for="${tabId(key)}"]{opacity:1;border-bottom-color:var(--vscode-focusBorder)}`).join('\n');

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
details.finished{border-left:3px solid var(--c);padding:0 0 0 5px;margin:0 0 8px}
nav.tabs{display:flex;gap:2px;margin:0 0 8px;border-bottom:1px solid var(--vscode-widget-border,#8883)}
input.tab{display:none}
nav.tabs label{flex:1;padding:3px 0;text-align:center;border-bottom:2px solid transparent;font-weight:600;opacity:.6;cursor:pointer;user-select:none}
nav.tabs label:hover{opacity:.85}
.panel{display:none}
${TAB_STYLE}
.count{display:none} @media (min-width:${COUNT_COLUMN_MIN_PX}px){.count{display:table-cell}}`;

export function pageHtml(body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${KEEP_CHOICES_HASH}'">` +
    `<style>${STYLE}</style></head><body>${body}<script>${KEEP_CHOICES}</script></body></html>`;
}
