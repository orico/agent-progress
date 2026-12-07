/** Everything the side bar shows, computed from the logs and the open sessions. */
import * as path from 'path';
import { Event } from './events';
import { Eta, planEta, stepEta } from './eta';
import { LiveSession, readLiveSessions } from './liveSessions';
import { pauseState } from './pause';
import { buildPlan, fraction, leaves, Plan, planFraction, statusOf, Step } from './plan';
import { judge, State } from './state';
import { loggedSessions, readEvents } from './store';

export interface Row { name: string; status: Step['status']; share: number; count?: { done: number; total: number }; eta?: number; children: Row[] }
export interface Card {
  id: string;
  project: string;
  title: string;
  state: State;
  reason?: string;
  share?: number;
  eta?: Eta;
  etaBefore?: number;
  finishedRecently: number;
  lastNews: number;
  steps: Row[];
}
export interface Keep { finishedMs: number; stoppedMs: number }

export const COMPARE_MS = 15 * 60_000;
const ONE_SHOT_ENTRYPOINT = 'sdk-cli';
const TITLE_LENGTH = 70;
const ORDER: State[] = ['holding', 'active', 'stopped', 'finished'];

const row = (step: Step, now: number): Row => ({
  name: step.name,
  status: statusOf(step),
  share: fraction(step),
  count: step.count && { done: step.count.done, total: step.count.total },
  eta: stepEta(step, now),
  children: step.children.map((c) => row(c, now)),
});

function etaAt(events: Event[], now: number): Eta | undefined {
  const known = events.filter((e) => e.t <= now);
  const plan = buildPlan(known);
  return plan && planEta(plan, known, now);
}

const recentlyDone = (plan: Plan, now: number) =>
  leaves(plan.steps).filter((s) => s.doneAt !== undefined && now - s.doneAt <= COMPARE_MS).length;

export function buildCard(id: string, events: Event[], live: LiveSession | undefined, now: number): Card | undefined {
  const signals = events.flatMap((e) => (e.kind === 'signal' ? [e] : []));
  const plan = buildPlan(events);
  const entrypoint = live?.entrypoint ?? signals.find((s) => s.entrypoint)?.entrypoint;
  // Scripted one-off model calls are not work anyone watches, unless they report a plan.
  if (!plan && entrypoint === ONE_SHOT_ENTRYPOINT) return undefined;

  const lastPrompt = [...signals].reverse().find((s) => s.prompt)?.prompt;
  const declaredFinished = events.reduce((done, e) => {
    if (e.kind === 'finish') return true;
    return e.kind === 'plan' || (e.kind === 'signal' && e.signal === 'prompt') ? false : done;
  }, false);
  const { state, reason } = judge({ live, plan, pause: pauseState(events), declaredFinished });
  const cwd = live?.cwd || signals.find((s) => s.cwd)?.cwd || '';
  const running = state === 'active';

  return {
    id,
    project: path.basename(cwd) || 'unknown folder',
    title: (plan?.title ?? lastPrompt ?? live?.name ?? id).slice(0, TITLE_LENGTH),
    state,
    reason,
    share: state === 'finished' ? 1 : plan && planFraction(plan),
    eta: running && plan ? planEta(plan, events, now) : undefined,
    etaBefore: running ? etaAt(events, now - COMPARE_MS)?.at : undefined,
    finishedRecently: plan ? recentlyDone(plan, now) : 0,
    lastNews: Math.max(live?.statusAt ?? 0, events.at(-1)?.t ?? 0),
    steps: plan ? plan.steps.map((s) => row(s, now)) : [],
  };
}

/** Finished and stopped sessions leave the board after a while; their logs stay on disk. */
export function isShown(card: Card, keep: Keep, now: number): boolean {
  if (card.state === 'finished') return now - card.lastNews <= keep.finishedMs;
  if (card.state === 'stopped') return now - card.lastNews <= keep.stoppedMs;
  return true;
}

export function readBoard(keep: Keep, now: number): Card[] {
  const live = new Map(readLiveSessions().map((s) => [s.sessionId, s]));
  const ids = new Set([...live.keys(), ...loggedSessions(now - Math.max(keep.finishedMs, keep.stoppedMs))]);
  return [...ids]
    .flatMap((id) => buildCard(id, readEvents(id), live.get(id), now) ?? [])
    .filter((card) => isShown(card, keep, now))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.lastNews - a.lastNews);
}
