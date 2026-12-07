import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { numberSteps, parseCommand } from '../src/commands';
import { buildCard, isShown, readBoard } from '../src/core/board';
import { Event } from '../src/core/events';
import { planEta, stepEta } from '../src/core/eta';
import { LiveSession } from '../src/core/liveSessions';
import { activeMs } from '../src/core/pause';
import { buildPlan, planFraction } from '../src/core/plan';
import { appendEvent, readEvents } from '../src/core/store';
import { hookEvent } from '../src/hook';
import { boardHtml } from '../src/view/html';

const MIN = 60_000;
const cmd = (minute: number, ...args: string[]) => parseCommand(args, minute * MIN);
const hook = (minute: number, hook_event_name: string, extra = {}) =>
  hookEvent({ hook_event_name, ...extra }, 'claude-vscode', minute * MIN)!;
const live = (status: LiveSession['status']): LiveSession =>
  ({ sessionId: 's', cwd: '/x/demo', name: 'demo-1', entrypoint: 'claude-vscode', status, statusAt: 0 });
const plan = cmd(0, 'plan', 'Job', 'Prepare', 'Ideas', '> first', '> second');
const state = (events: Event[], session?: LiveSession) => buildCard('s', events, session, 60 * MIN)!.state;

describe('plan and percent', () => {
  it('numbers stages and subtasks', () => {
    expect(numberSteps(['A', '> a1', '> a2', 'B']).map((s) => s.id)).toEqual(['1', '1.1', '1.2', '2']);
  });

  it('weighs stages equally and counts items', () => {
    const built = buildPlan([plan, cmd(1, 'done', '1'), cmd(2, 'count', '2.1', '5', '10')])!;
    expect(planFraction(built)).toBeCloseTo(0.5 + 0.5 * 0.25);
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
  const events = [cmd(0, 'plan', 'Job', 'Items'), cmd(0, 'start', '1'), cmd(10, 'count', '1', '25', '100')];

  it('follows the measured item pace', () => {
    expect(stepEta(buildPlan(events)!.steps[0], 10 * MIN)).toBe(40 * MIN);
    expect(planEta(buildPlan(events)!, events, 10 * MIN)).toEqual({ at: 40 * MIN, basis: 'items' });
  });

  it('never finishes before its slowest counted step', () => {
    const slow = [cmd(0, 'plan', 'Job', 'Done', 'Items', 'Later'), cmd(1, 'done', '1'), cmd(1, 'start', '2'),
      cmd(11, 'count', '2', '1', '100')];
    expect(planEta(buildPlan(slow)!, slow, 11 * MIN)).toEqual({ at: 1001 * MIN, basis: 'atLeast' });
  });

  it('gives none before anything is measured', () => {
    expect(planEta(buildPlan([plan])!, [plan], 5 * MIN)).toBeUndefined();
  });

  it('leaves waiting time out of the working time', () => {
    const paused = [plan, hook(5, 'PermissionRequest', { tool_name: 'Bash' }), hook(25, 'PostToolUse')];
    expect(activeMs(paused, 0, 30 * MIN)).toBe(10 * MIN);
  });
});

describe('finish time across changed plans', () => {
  const card = (events: Event[], minute: number) => buildCard('s', events, live('busy'), minute * MIN)!;

  it('starts the clock again for work under a new title', () => {
    const built = buildPlan([plan, cmd(1, 'done', '1'), cmd(500, 'plan', 'Other job', 'Run', 'Save')])!;
    expect(built.startedAt).toBe(500 * MIN);
    expect(buildPlan([plan, cmd(500, 'plan', 'Job', 'Prepare', 'Ideas')])!.startedAt).toBe(0);
  });

  it('shows the change only against the same work reached the same way', () => {
    const events = [cmd(0, 'plan', 'Job', 'A', 'B'), cmd(0, 'start', '1'), cmd(0, 'start', '2'),
      cmd(10, 'count', '1', '10', '100'), cmd(10, 'count', '2', '20', '100')];
    const same = card([...events, cmd(30, 'count', '1', '20', '100')], 30);
    expect(same.etaBefore).toBeDefined();
    const changed = card([...events, cmd(30, 'plan', 'Job', 'A', 'B', 'C')], 31);
    expect(changed.etaBefore).toBeUndefined();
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
    expect(state([])).toBe('finished');
  });
});

describe('board', () => {
  const keep = { finishedMs: 30 * MIN, stoppedMs: 60 * MIN };

  it('clears finished sessions after the keep time', () => {
    const card = buildCard('s', [], live('idle'), 0)!;
    expect(isShown(card, keep, 30 * MIN)).toBe(true);
    expect(isShown(card, keep, 31 * MIN)).toBe(false);
  });

  it('hides scripted one-off calls that report no plan', () => {
    expect(buildCard('s', [], { ...live('busy'), entrypoint: 'sdk-cli' }, 0)).toBeUndefined();
  });

  it('escapes text before drawing it', () => {
    const card = buildCard('s', [cmd(0, 'plan', '<img>', 'A')], live('busy'), 0)!;
    expect(boardHtml([card], 0)).not.toContain('<img>');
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
    expect(readBoard({ finishedMs: MIN, stoppedMs: MIN }, Date.now()).map((c) => [c.id, c.state]))
      .toEqual([['open', 'active'], ['closed', 'stopped']]);
  });

  it('refuses a session id that is a path', () => {
    expect(() => appendEvent('../x', cmd(0, 'finish'))).toThrow();
  });
});
