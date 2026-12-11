/** Draws the cards. Knows nothing about where they came from. */
import { createHash } from 'crypto';
import { Card, Row, Shelf, ShelvedCard } from '../core/board';
import { formatDuration } from '../core/duration';
import { Machine } from '../core/machine';
import { Projection, Total } from '../core/schedule';

const QUIET_MS = 15 * 60_000;
const SAME_ETA_MS = 2 * 60_000;
/** Marks an end that comes from the agent's estimate rather than a measured pace. */
const ESTIMATE_MARK = '~';
/** Marks an end that is only a lower bound: some work left has no time at all. */
const LOWER_BOUND_MARK = '≥';
const ETA_PREFIX = { items: '', atLeast: LOWER_BOUND_MARK };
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
const estimated = (text: string) => ESTIMATE_MARK + text;
const endText = (end: Projection, now: number) => (end.basis === 'estimate' ? estimated(clock(end.end, now)) : clock(end.end, now));

/** The value and time cells of a step: percent or expected length, then when it should end. */
function progressCells(row: Row, now: number): [string, string] {
  if (row.status === 'done') return ['✓', ''];
  const end = row.end ? endText(row.end, now) : '';
  if (row.status === 'waiting') return [row.estimateMs === undefined ? '' : estimated(formatDuration(row.estimateMs)), end];
  const measured = row.count !== undefined || row.children.length > 0 && row.share > 0;
  if (measured) return [percent(row.share), end];
  const running = row.startedAt === undefined || row.children.length ? '' : `${minutes(now - row.startedAt)}m`;
  return row.end ? [running || '…', end] : ['…', running];
}

const TOTAL_MEANING = 'Time left and finish time of the whole plan: ~ uses the agent\'s estimates, ≥ means some steps have no time yet.';

/** The last line of a card's table: how long the rest of the plan takes and when it ends. */
function totalHtml(total: Total, now: number): string {
  const mark = (total.unknown ? LOWER_BOUND_MARK : '') + (total.basis === 'estimate' ? ESTIMATE_MARK : '');
  return `<tr class="total" title="${escape(TOTAL_MEANING)}"><td class="name"><div>Total</div></td><td class="count"></td>` +
    `<td>${mark}${formatDuration(total.end - now)}</td><td>${mark}${clock(total.end, now)}</td></tr>`;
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
  const rows = card.steps.map((s) => rowHtml(s, now, 0)).join('') + (card.total ? totalHtml(card.total, now) : '');
  return rows ? `<table>${rows}</table>` : '';
};

/** The step being worked on: the deepest running step, or none. */
function currentStep(rows: Row[]): Row | undefined {
  const running = rows.find((r) => r.status === 'running');
  return running && (currentStep(running.children) ?? running);
}

/**
 * One session, folded or open. Its title line is the summary that a click folds and opens. Folded,
 * it keeps the title, the progress bar, the step being worked on with its count, percent and
 * finish time, and the Total line; open, it shows everything.
 * `key` names the card in the remembered open or folded state; `open` is how it starts.
 */
function foldableHtml(card: Card, now: number, key: string, open: boolean): string {
  const bar = card.share === undefined || card.state === 'finished' ? '' : `<progress max="1" value="${card.share}"></progress>`;
  const reason = card.state === 'holding' && card.reason ? `<div class="reason">${escape(card.reason)}</div>` : '';
  const current = card.state === 'finished' ? undefined : currentStep(card.steps);
  const folded = (current ? rowHtml({ ...current, children: [] }, now, 0) : '') + (card.total ? totalHtml(card.total, now) : '');
  const currentLine = folded ? `<table class="current">${folded}</table>` : '';
  return `<details class="card ${card.state}" data-key="${escape(key)}"${open ? ' open' : ''} title="${escape(card.title)}">` +
    `<summary>${headHtml(card, now)}${reason}${bar}${currentLine}</summary>${stepsHtml(card, now)}</details>`;
}

/** A session still on the go (holding, active or stopped): starts open. */
const cardHtml = (card: Card, now: number) => foldableHtml(card, now, `going:${card.id}`, true);

/** A finished session: starts folded to its title, opens to show its steps. */
const finishedCardHtml = (card: Card, now: number) => foldableHtml(card, now, `finished:${card.id}`, false);

/** At or above these percents a reading turns yellow, then red, in the board's own colours. */
const BUSY_PERCENT = 70;
const FULL_PERCENT = 90;
const level = (percent: number) => (percent >= FULL_PERCENT ? 'stopped' : percent >= BUSY_PERCENT ? 'holding' : 'active');

const MACHINE_CELLS: Array<{ field: keyof Machine; label: string; meaning: string }> = [
  { field: 'cpu', label: 'CPU', meaning: 'Processor: share of all cores busy over the last 5 seconds' },
  { field: 'memory', label: 'RAM', meaning: 'Memory in use, from macOS\'s free-memory figure' },
  { field: 'disk', label: 'Disk', meaning: 'Space used on the disk that holds your files' },
  { field: 'gpu', label: 'GPU', meaning: 'Graphics chip: share of time busy' },
  { field: 'heat', label: 'Heat', meaning: 'macOS heat warning level: ok, or a level once the Mac slows itself to cool. Degrees need administrator rights.' },
];

const cellText = (field: keyof Machine, value: number) => (field === 'heat' ? (value === 0 ? 'ok' : `level ${value}`) : `${value}%`);
const cellLevel = (field: keyof Machine, value: number) => (field === 'heat' ? (value === 0 ? 'active' : 'stopped') : level(value));

/** One row above the tabs: how busy the computer is. Readings the computer does not give are left out. */
export function machineHtml(machine: Machine): string {
  const cells = MACHINE_CELLS.flatMap(({ field, label, meaning }) => {
    const value = machine[field];
    if (value === undefined) return [];
    const bar = field === 'heat' ? '' : `<progress max="100" value="${value}"></progress>`;
    return [`<div class="cell ${cellLevel(field, value)}" title="${escape(meaning)}"><span>${label}</span><b>${cellText(field, value)}</b>${bar}</div>`];
  });
  return cells.length ? `<div class="machine">${cells.join('')}</div>` : '';
}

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
 * The page is written again whenever it changes, which would go back to the first tab and undo
 * every card folded or opened by hand. This keeps both in the panel's own saved state.
 */
const KEEP_CHOICES = `(() => {
  if (typeof acquireVsCodeApi !== 'function') return;
  const vscode = acquireVsCodeApi();
  const saved = vscode.getState() || {};
  const folds = saved.folds || {};
  let tab = saved.tab;
  const save = () => vscode.setState({ tab, folds });
  for (const radio of document.querySelectorAll('input.tab')) {
    if (radio.value === tab) radio.checked = true;
    radio.addEventListener('change', () => { tab = radio.value; save(); });
  }
  for (const card of document.querySelectorAll('details[data-key]')) {
    const key = card.dataset.key;
    if (key in folds) card.open = folds[key];
    card.addEventListener('toggle', () => { folds[key] = card.open; save(); });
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
details.card{border-left:3px solid var(--c);padding:0 0 0 5px;margin:0 0 10px}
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
div.machine{display:flex;gap:6px;margin:4px 0 6px}
div.machine .cell{flex:1;min-width:0;text-align:center;font-size:11px}
div.machine .cell span{display:block;opacity:.7} div.machine .cell b{color:var(--c)}
div.machine progress{height:2px;margin:2px 0 0;accent-color:var(--c)}
tr.total td{font-weight:600;border-top:2px solid var(--vscode-widget-border,#8883)}
summary{cursor:pointer;list-style:none} summary::-webkit-details-marker{display:none}
details.card:not([open]) .status,details.card:not([open]) .reason{display:none}
table.current{display:none} details.card:not([open]) table.current{display:table}
table.current tr:not(.total) td{font-weight:600}
body.vscode-dark table.current tr:not(.total) td,body.vscode-high-contrast table.current tr:not(.total) td{color:#fff}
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
