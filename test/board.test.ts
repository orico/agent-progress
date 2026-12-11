import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { numberSteps, parseCommand } from '../src/commands';
import { buildCard, Card, readBoard, Shelf, shelfOf } from '../src/core/board';
import { KEEP_DEFAULTS, keepFrom } from '../src/core/keep';
import { Event } from '../src/core/events';
import { planEta, stepEta } from '../src/core/eta';
import { LiveSession } from '../src/core/liveSessions';
import { buildPlan, flatten, fraction, planFraction, statusOf } from '../src/core/plan';
import { appendEvent, readEvents } from '../src/core/store';
import { hookEvent } from '../src/hook';
import { boardHtml, clock } from '../src/view/html';

const MIN = 60_000;
const cmd = (minute: number, ...args: string[]) => parseCommand(args, minute * MIN);
const hook = (minute: number, hook_event_name: string, extra = {}) =>
  hookEvent({ hook_event_name, ...extra }, 'claude-vscode', minute * MIN)!;
const live = (status: LiveSession['status']): LiveSession =>
  ({ sessionId: 's', cwd: '/x/demo', name: 'demo-1', entrypoint: 'claude-vscode', status, statusAt: 0 });
const plan = cmd(0, 'plan', 'Job', 'Prepare', 'Ideas', '> first', '> second');
const state = (events: Event[], session?: LiveSession) => buildCard('s', events, session, 60 * MIN)!.state;
const on = (shelf: Shelf, card: Card) => ({ ...card, shelf });

describe('plan and percent', () => {
  it('numbers stages and subtasks', () => {
    expect(numberSteps(['A', '> a1', '> a2', 'B']).map((s) => s.id)).toEqual(['1', '1.1', '1.2', '2']);
  });

  it('weighs every task equally and counts items', () => {
    const built = buildPlan([plan, cmd(1, 'done', '1'), cmd(2, 'count', '2.1', '5', '10')])!;
    expect(planFraction(built)).toBeCloseTo((1 + 0.5 + 0) / 3);
  });

  it('marks a stage done once its subtasks are', () => {
    const events = [plan, cmd(1, 'done', '2.1'), cmd(2, 'done', '2.2')];
    expect(buildCard('s', events, live('busy'), 3 * MIN)!.steps[1].status).toBe('done');
  });

  it('keeps finished steps when the plan changes', () => {
    const events = [plan, cmd(1, 'done', '1'), cmd(2, 'plan', 'Job', 'New first', 'Prepare')];
    expect(buildPlan(events)!.steps.map((s) => s.status)).toEqual(['waiting', 'done']);
  });
});

describe('finish time', () => {
  const items = [cmd(0, 'plan', 'Job', 'Items'), cmd(0, 'count', '1', '0', '100'), cmd(10, 'count', '1', '25', '100')];

  it('follows the measured item pace', () => {
    expect(stepEta(buildPlan(items)!.steps[0], 10 * MIN)).toBe(40 * MIN);
    expect(planEta(buildPlan(items)!, 10 * MIN)).toEqual({ at: 40 * MIN, basis: 'items' });
  });

  it('assumes nothing about items done before the first report', () => {
    const late = [cmd(0, 'plan', 'Job', 'Items'), cmd(5, 'start', '1'), cmd(6, 'count', '1', '98', '280')];
    expect(planEta(buildPlan(late)!, 6 * MIN)).toBeUndefined();
    expect(planEta(buildPlan([...late, cmd(16, 'count', '1', '108', '280')])!, 16 * MIN)!.at).toBe(188 * MIN);
  });

  it('measures afresh when the total changes', () => {
    const next = [...items, cmd(11, 'count', '1', '5', '500')];
    expect(planEta(buildPlan(next)!, 11 * MIN)).toBeUndefined();
  });

  it('says "at least" when other work is not counted', () => {
    const more = [cmd(0, 'plan', 'Job', 'Items', 'Later'), ...items.slice(1)];
    expect(planEta(buildPlan(more)!, 10 * MIN)).toEqual({ at: 40 * MIN, basis: 'atLeast' });
  });

  it('gives none for steps that count nothing, however long they take', () => {
    expect(planEta(buildPlan([plan, cmd(600, 'done', '1')])!, 600 * MIN)).toBeUndefined();
  });

  it('shows no percent for a running step that counts nothing', () => {
    const card = buildCard('s', [plan, cmd(1, 'start', '1')], live('busy'), 4 * MIN)!;
    expect(boardHtml([on('going', card)], 4 * MIN)).toContain('<td>…</td><td>3m</td>');
  });
});

describe('finish time across changed plans', () => {
  it('shows the change only against the same work', () => {
    const events = [cmd(0, 'plan', 'Job', 'A'), cmd(0, 'count', '1', '0', '100'), cmd(10, 'count', '1', '10', '100')];
    const card = (more: Event[], minute: number) => buildCard('s', [...events, ...more], live('busy'), minute * MIN)!;
    expect(card([cmd(30, 'count', '1', '20', '100')], 30).etaBefore).toBeDefined();
    expect(card([cmd(30, 'plan', 'Job', 'A', 'B')], 31).etaBefore).toBeUndefined();
  });
});

describe('state', () => {
  it('is active while busy and finished once the plan is done', () => {
    expect(state([plan], live('busy'))).toBe('active');
    expect(state([plan, cmd(1, 'finish')], live('idle'))).toBe('finished');
  });

  it('holds at a dialog until the tool completes', () => {
    const asked = [plan, hook(1, 'PreToolUse', { tool_name: 'AskUserQuestion' })];
    expect(state(asked, live('busy'))).toBe('holding');
    expect(state([...asked, hook(2, 'PostToolUse')], live('busy'))).toBe('active');
  });

  it("keeps the agent's own hold until you reply", () => {
    const held = [plan, cmd(1, 'hold', 'approve it'), hook(1, 'PostToolUse'), hook(2, 'Stop')];
    expect(state(held, live('idle'))).toBe('holding');
    expect(state([...held, hook(3, 'UserPromptSubmit')], live('busy'))).toBe('active');
  });

  it('is active while a background job runs after the turn', () => {
    expect(state([plan, hook(1, 'Stop', { background_tasks: [{}] })], live('idle'))).toBe('active');
    expect(state([plan, hook(1, 'Stop')], live('idle'))).toBe('holding');
  });

  it('is stopped when the session closed with work left', () => {
    expect(state([plan])).toBe('stopped');
    expect(state([plan, cmd(1, 'finish')])).toBe('finished');
  });

  it('stays finished when a background job or another agent wakes the session', () => {
    const finished = [plan, cmd(1, 'finish'), hook(2, 'Stop')];
    for (const prompt of ['<task-notification><task-id>b1</task-id>', '<agent-message from="x">hi']) {
      const woken = [...finished, hook(3, 'UserPromptSubmit', { prompt }), hook(4, 'Stop')];
      expect(state(woken, live('idle'))).toBe('finished');
    }
  });

  it('wakes a finished plan only when you type a prompt', () => {
    const asked = [plan, cmd(1, 'finish'), hook(2, 'UserPromptSubmit', { prompt: 'one more thing' }), hook(3, 'Stop')];
    expect(state(asked, live('idle'))).toBe('holding');
  });

  it("keeps the agent's hold through an automatic wake-up", () => {
    const held = [plan, cmd(1, 'hold', 'approve it'), hook(2, 'Stop'),
      hook(3, 'UserPromptSubmit', { prompt: '<task-notification>done' }), hook(4, 'Stop')];
    expect(state(held, live('idle'))).toBe('holding');
  });
});

describe('board', () => {
  const keep = { finishedMs: 30 * MIN, stoppedMs: 60 * MIN, archivedMs: 90 * MIN };

  it('moves a finished session from Finished to Archive, then off the board', () => {
    const card = buildCard('s', [], live('idle'), 0)!;
    expect([30, 31, 90, 91].map((m) => shelfOf(card, keep, m * MIN))).toEqual(['finished', 'archive', 'archive', undefined]);
  });

  it('keeps a stopped session under Going until its keep time ends', () => {
    const card = buildCard('s', [plan], undefined, 0)!;
    expect([60, 61].map((m) => shelfOf(card, keep, m * MIN))).toEqual(['going', undefined]);
  });

  it('archives for the default time when an older extension gives no archive time', () => {
    const card = buildCard('s', [], live('idle'), 0)!;
    const days = KEEP_DEFAULTS.keepArchivedDays * 24 * 60 * MIN;
    expect(shelfOf(card, { finishedMs: 0, stoppedMs: 0 }, days)).toBe('archive');
    expect(shelfOf(card, { finishedMs: 0, stoppedMs: 0 }, days + 1)).toBeUndefined();
  });

  it('keeps finished sessions 5 hours, and the settings list the same defaults', () => {
    expect(keepFrom((_name, fallback) => fallback).finishedMs).toBe(5 * 60 * MIN);
    const settings = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'))
      .contributes.configuration.properties;
    for (const [name, value] of Object.entries(KEEP_DEFAULTS)) expect(settings[`agentProgress.${name}`].default).toBe(value);
  });

  it('hides scripted one-off calls that report no plan', () => {
    expect(buildCard('s', [], { ...live('busy'), entrypoint: 'sdk-cli' }, 0)).toBeUndefined();
  });

  it('leaves out a closed session in which nothing was asked', () => {
    expect(buildCard('s', [hook(0, 'SessionEnd')], undefined, 0)).toBeUndefined();
    expect(buildCard('s', [hook(0, 'UserPromptSubmit', { prompt: '<task-notification>' })], undefined, 0)).toBeUndefined();
  });

  it('titles a card by the last prompt you typed, not by a wake-up', () => {
    const events = [hook(0, 'UserPromptSubmit', { prompt: 'fix it' }), hook(1, 'UserPromptSubmit', { prompt: '<task-notification>' })];
    expect(buildCard('s', events, live('idle'), 1 * MIN)!.title).toBe('fix it');
  });

  it('draws three tabs that switch without a script, Going checked first', () => {
    const done = on('finished', buildCard('done', [plan, cmd(1, 'finish')], live('idle'), 2 * MIN)!);
    const old = on('archive', buildCard('old', [plan, cmd(1, 'finish')], live('idle'), 2 * MIN)!);
    const going = on('going', buildCard('going', [plan], live('busy'), 2 * MIN)!);
    const html = boardHtml([going, done, old], 2 * MIN);
    expect(html).toContain('<input type="radio" name="tab" class="tab" id="tab-going" value="going" checked>');
    expect(html).toContain('<label for="tab-going">Going · 1</label><label for="tab-finished">Finished · 1</label><label for="tab-archive">Archive · 1</label>');
    const panel = (key: string) => html.match(new RegExp(`<div class="panel" data-panel="${key}">(.*?)</div>(?=<div class="panel"|$)`))![1];
    expect(panel('going')).toContain('<details class="card active" data-key="going:going" open');
    expect(panel('finished')).toMatch(/^<details class="card finished" data-key="finished:done"[^>]*><summary>.*<\/summary><table>/);
    expect(panel('archive')).toMatch(/^<details class="card finished" data-key="finished:old" title/);
    expect(boardHtml([going], 2 * MIN)).toContain('Nothing archived.');
  });

  it('shows each panel only when its tab is checked', async () => {
    const { pageHtml } = await import('../src/view/html');
    for (const key of ['going', 'finished', 'archive']) {
      expect(pageHtml('')).toContain(`#tab-${key}:checked~.panel[data-panel="${key}"]{display:block}`);
    }
  });

  it('escapes text before drawing it', () => {
    const card = buildCard('s', [cmd(0, 'plan', '<img>', 'A')], live('busy'), 0)!;
    expect(boardHtml([on('going', card)], 0)).not.toContain('<img>');
  });
});

describe('logs on disk', () => {
  afterEach(() => {
    delete process.env.AGENT_PROGRESS_HOME;
    delete process.env.CLAUDE_CONFIG_DIR;
  });

  it('reads sessions from both sources and skips a half-written line', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'progress-'));
    process.env.AGENT_PROGRESS_HOME = home;
    process.env.CLAUDE_CONFIG_DIR = home;
    appendEvent('closed', parseCommand(['plan', 'Job', 'A'], Date.now()));
    fs.appendFileSync(path.join(home, 'events', 'closed.jsonl'), '{"t":');
    fs.mkdirSync(path.join(home, 'sessions'));
    fs.writeFileSync(path.join(home, 'sessions', '1.json'),
      JSON.stringify({ pid: process.pid, sessionId: 'open', cwd: '/x/demo', status: 'busy', statusUpdatedAt: Date.now() }));
    expect(readEvents('closed')).toHaveLength(1);
    expect(readBoard({ finishedMs: MIN, stoppedMs: MIN, archivedMs: MIN }, Date.now()).map((c) => [c.id, c.state]))
      .toEqual([['open', 'active'], ['closed', 'stopped']]);
  });

  it('refuses a session id that is a path', () => {
    expect(() => appendEvent('../x', cmd(0, 'finish'))).toThrow();
  });
});

describe('steps nested under the step they wait for', () => {
  it('numbers any depth', () => {
    expect(numberSteps(['A', '> a1', '>> a1x', '>>> a1xy', '> a2', 'B']).map((s) => s.id)).toEqual([
      '1', '1.1', '1.1.1', '1.1.1.1', '1.2', '2',
    ]);
  });
  it('lets a step with its own count be measured by it, not by the steps under it', () => {
    const t = 1_000_000;
    const events = [
      parseCommand(['plan', 'T', 'L6h', '> L6i'], t),
      parseCommand(['count', '1', '300', '900'], t + 1),
    ];
    const plan = buildPlan(events);
    expect(plan && fraction(plan.steps[0])).toBeCloseTo(1 / 3);
  });
});

describe('a step named by its name', () => {
  it('is found when the plan is renumbered', () => {
    const t = 1_000_000;
    const plan = buildPlan([
      parseCommand(['plan', 'T', 'A', '> L6h', 'B'], t),
      parseCommand(['count', 'L6h', '10', '90'], t + 1),
      parseCommand(['plan', 'T', 'A', '> x', '>> L6h'], t + 2),
      parseCommand(['count', 'L6h', '30', '90'], t + 3),
    ]);
    expect(plan && plan.steps[0].children[0].children[0].count?.done).toBe(30);
  });
});

describe('a finished step with unfinished steps under it', () => {
  it('is not complete until they are', () => {
    const t = 1_000_000;
    const plan = buildPlan([
      parseCommand(['plan', 'T', 'L6', '> Haiku', '>> L6i'], t),
      parseCommand(['done', 'Haiku'], t + 1),
      parseCommand(['count', 'L6i', '1', '2'], t + 2),
    ]);
    expect(plan && fraction(plan.steps[0])).toBeCloseTo(0.75);
    expect(plan && statusOf(plan.steps[0])).toBe('running');
  });
});

describe('every task weighs the same', () => {
  it('however deep it sits', () => {
    const t = 1_000_000;
    const plan = buildPlan([
      parseCommand(['plan', 'T', 'Stage', '> built', '>> trial', '>>> searches', '>>>> L3', '>>>>> L4'], t),
      parseCommand(['done', 'built'], t + 1),
      parseCommand(['done', 'trial'], t + 2),
    ]);
    expect(plan && fraction(plan.steps[0])).toBeCloseTo(2 / 5);
    expect(plan && planFraction(plan)).toBeCloseTo(2 / 5);
  });
});

describe('row colours', () => {
  it('shows finished rows in green and only waiting rows dimmed', async () => {
    const { pageHtml } = await import('../src/view/html');
    const html = pageHtml('');
    expect(html).toContain('tr.waiting{opacity:.55}');
    expect(html).toContain('tr.done td{color:');
    expect(html).not.toContain('tr.waiting,tr.done{opacity');
  });
});


describe('tabs and folded cards', () => {
  it('lets only its own script run, the one that keeps the chosen tab and open cards', async () => {
    const { createHash } = await import('crypto');
    const { pageHtml } = await import('../src/view/html');
    const html = pageHtml('');
    const script = html.match(/<script>([\s\S]*)<\/script>/)![1];
    const hash = createHash('sha256').update(script).digest('base64');
    expect(html).toContain(`script-src 'sha256-${hash}'`);
    expect(script).toContain('setState');
  });
});

describe('estimates', () => {
  const planned = cmd(0, 'plan', 'Job', 'Prepare ~10m', 'Train ~1h', '> fold one', 'Write up');

  it('reads an estimate off the end of a step name, and changes it later', async () => {
    const { formatDuration } = await import('../src/core/duration');
    expect(numberSteps(['Train ~1.5h', 'No time', 'Price ~5 m'])).toEqual([
      { id: '1', name: 'Train', estimateMs: 90 * MIN }, { id: '2', name: 'No time' }, { id: '3', name: 'Price ~5 m' }]);
    expect(buildPlan([planned, cmd(1, 'estimate', '1', '25m')])!.steps[0].estimateMs).toBe(25 * MIN);
    expect(() => cmd(1, 'estimate', '1', 'soon')).toThrow();
    expect([45_000, 20 * MIN, 80 * MIN, 27 * 60 * MIN].map(formatDuration)).toEqual(['45s', '20m', '1h 20m', '1d 3h']);
  });

  it('lines waiting steps up one after another from their estimates', async () => {
    const { schedule } = await import('../src/core/schedule');
    const built = buildPlan([planned, cmd(0, 'estimate', '2.1', '30m'), cmd(0, 'estimate', '3', '5m')])!;
    const times = schedule(built, 0);
    expect(flatten(built.steps).map((s) => times.of(s)?.end)).toEqual([10, 40, 40, 45].map((m) => m * MIN));
    expect(times.total).toEqual({ end: 45 * MIN, basis: 'estimate', unknown: false });
  });

  it('prefers the measured pace and counts a running step from its start', async () => {
    const { schedule } = await import('../src/core/schedule');
    const events = [planned, cmd(0, 'count', '1', '0', '100'), cmd(10, 'count', '1', '50', '100')];
    const built = buildPlan(events)!;
    expect(schedule(built, 10 * MIN).of(built.steps[0])).toEqual({ end: 20 * MIN, basis: 'items' });
    const started = buildPlan([planned, cmd(0, 'start', '1')])!;
    expect(schedule(started, 4 * MIN).of(started.steps[0])!.end).toBe(10 * MIN);
    expect(schedule(started, 15 * MIN).of(started.steps[0])!.end).toBe(15 * MIN);
  });

  it('times a stage as one piece when nothing under it has a time', async () => {
    const { schedule } = await import('../src/core/schedule');
    const built = buildPlan([planned, cmd(0, 'estimate', '3', '5m')])!;
    const times = schedule(built, 0);
    expect(flatten(built.steps).map((s) => times.of(s)?.end)).toEqual([10, 70, undefined, 75].map((m) => m && m * MIN));
  });

  it('calls the total a lower bound while a step left has no time', async () => {
    const { schedule } = await import('../src/core/schedule');
    expect(schedule(buildPlan([planned])!, 0).total).toEqual({ end: 70 * MIN, basis: 'estimate', unknown: true });
    expect(schedule(buildPlan([plan])!, 0).total).toBeUndefined();
  });

  it('draws estimated times with ~ and a total line, for a holding card too', () => {
    const card = buildCard('s', [planned, cmd(0, 'estimate', '3', '5m'), hook(0, 'Stop')], live('idle'), 0)!;
    expect(card.state).toBe('holding');
    const html = boardHtml([on('going', card)], 0);
    expect(html).toContain('<td>~10m</td><td>~00:10</td>'.replace('00:10', clock(10 * MIN, 0)));
    expect(html).toMatch(/<tr class="total"[^>]*><td class="name"><div>Total<\/div><\/td><td class="count"><\/td><td>~1h 15m<\/td>/);
  });

  it('folds a card in Going to its title, bar, the step being worked on with its times, and the total', () => {
    const events = [planned, cmd(0, 'done', '1'), cmd(0, 'count', '2.1', '0', '10'), cmd(2, 'count', '2.1', '4', '10')];
    const html = boardHtml([on('going', buildCard('s', events, live('busy'), 2 * MIN)!)], 2 * MIN);
    const folded = html.match(/<progress[^>]*><\/progress><table class="current">(.*?)<\/table><\/summary>/)![1];
    expect(folded).toContain('<div>fold one</div></td><td class="count">4/10</td><td>40%</td>');
    expect(folded).toContain(`<td>${clock(5 * MIN, 2 * MIN)}</td></tr><tr class="total"`);
  });

  it('draws no total for a finished or closed session', () => {
    expect(buildCard('s', [planned, cmd(1, 'finish')], live('idle'), 2 * MIN)!.total).toBeUndefined();
    expect(buildCard('s', [planned], undefined, 2 * MIN)!.total).toBeUndefined();
  });
});

describe('machine row', () => {
  it('reads memory, graphics chip and heat from what macOS prints', async () => {
    const { parseMemory, parseGpu, parseHeat } = await import('../src/core/machine');
    expect(parseMemory('System-wide memory free percentage: 65%')).toBe(35);
    expect(parseGpu('"PerformanceStatistics" = {"Tiler Utilization %"=4,"Device Utilization %"=10}')).toBe(10);
    expect(parseHeat('Note: No thermal warning level has been recorded')).toBe(0);
    expect(parseHeat('Thermal warning level set to 2.')).toBe(2);
    expect([parseMemory(''), parseGpu(''), parseHeat('')]).toEqual([undefined, undefined, undefined]);
  });

  it('draws each reading in the board colours and leaves out missing ones', async () => {
    const { machineHtml } = await import('../src/view/html');
    const html = machineHtml({ cpu: 20, memory: 75, disk: 95, heat: 0 });
    expect(html).toContain('<div class="cell active"');
    expect(html).toContain('<div class="cell holding"');
    expect(html).toContain('<div class="cell stopped"');
    expect(html).toContain('<b>ok</b>');
    expect(html).not.toContain('GPU');
    expect(machineHtml({})).toBe('');
  });

  it('reads this computer without waiting on a command', async () => {
    const { readMachine } = await import('../src/core/machine');
    const started = Date.now();
    const machine = readMachine(started);
    expect(Date.now() - started).toBeLessThan(1_000);
    if (machine.disk !== undefined) expect(machine.disk).toBeGreaterThanOrEqual(0);
  });
});
