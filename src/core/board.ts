/** Everything the side bar shows, computed from the logs and the open sessions. */
import * as path from 'path';
import { Event, isTypedPrompt } from './events';
import { Eta, planEta } from './eta';
import { LiveSession, readLiveSessions } from './liveSessions';
import { pauseState } from './pause';
import { buildPlan, fraction, leaves, Plan, planFraction, statusOf, Step } from './plan';
import { archivedMs, Keep } from './keep';
import { Projection, Schedule, schedule, Total } from './schedule';
import { judge, State } from './state';
import { loggedSessions, readEvents } from './store';

export interface Row {
  name: string;
  status: Step['status'];
  share: number;
  count?: { done: number; total: number };
  /** When the step should end: measured, or from the agent's estimate. */
  end?: Projection;
  estimateMs?: number;
  startedAt?: number;
  children: Row[];
}
export interface Card {
  id: string;
  project: string;
  title: string;
  state: State;
  reason?: string;
  share?: number;
  eta?: Eta;
  etaBefore?: number;
  lastNews: number;
  steps: Row[];
  /** When the whole plan should end; only for work still on the go. */
  total?: Total;
}
/** Which tab a session is drawn in. */
export type Shelf = 'going' | 'finished' | 'archive';
export type ShelvedCard = Card & { shelf: Shelf };

export const COMPARE_MS = 15 * 60_000;
const ONE_SHOT_ENTRYPOINT = 'sdk-cli';
const TITLE_LENGTH = 70;
const ORDER: State[] = ['holding', 'active', 'stopped', 'finished'];

const row = (step: Step, times: Schedule): Row => ({
  name: step.name,
  status: statusOf(step),
  share: fraction(step),
  count: step.count && { done: step.count.done, total: step.count.total },
  end: times.of(step),
  estimateMs: step.estimateMs,
  startedAt: step.startedAt,
  children: step.children.map((c) => row(c, times)),
});

/** Work that is going or waiting for the person; a closed or finished session has no end ahead. */
const ON_THE_GO: State[] = ['active', 'holding'];

const sameWork = (a: Plan, b: Plan) =>
  a.title === b.title && leaves(a.steps).map((s) => s.name).join('\n') === leaves(b.steps).map((s) => s.name).join('\n');

/**
 * The finish time given at `then`, for the change shown beside today's. None when it was for other
 * work or reached another way: the difference would say nothing about this work running late.
 */
function etaBefore(events: Event[], plan: Plan, eta: Eta, then: number): number | undefined {
  const known = events.filter((e) => e.t <= then);
  const old = buildPlan(known);
  if (!old || !sameWork(old, plan)) return undefined;
  const given = planEta(old, then);
  return given?.basis === eta.basis ? given.at : undefined;
}

export function buildCard(id: string, events: Event[], live: LiveSession | undefined, now: number): Card | undefined {
  const signals = events.flatMap((e) => (e.kind === 'signal' ? [e] : []));
  const plan = buildPlan(events);
  const entrypoint = live?.entrypoint ?? signals.find((s) => s.entrypoint)?.entrypoint;
  // Scripted one-off model calls are not work anyone watches, unless they report a plan.
  if (!plan && entrypoint === ONE_SHOT_ENTRYPOINT) return undefined;

  const lastPrompt = [...signals].reverse().find(isTypedPrompt)?.prompt;
  // A session that was opened and closed without anything asked of it is nothing to show.
  if (!plan && !lastPrompt && !live) return undefined;
  const declaredFinished = events.reduce((done, e) => {
    if (e.kind === 'finish') return true;
    return e.kind === 'plan' || isTypedPrompt(e) ? false : done;
  }, false);
  const { state, reason } = judge({ live, plan, pause: pauseState(events), declaredFinished });
  const cwd = live?.cwd || signals.find((s) => s.cwd)?.cwd || '';
  const running = state === 'active';
  const eta = running && plan ? planEta(plan, now) : undefined;
  const times = plan && schedule(plan, now);

  return {
    id,
    project: path.basename(cwd) || 'unknown folder',
    title: (plan?.title ?? lastPrompt ?? live?.name ?? id).slice(0, TITLE_LENGTH),
    state,
    reason,
    share: state === 'finished' ? 1 : plan && planFraction(plan),
    eta,
    etaBefore: plan && eta && etaBefore(events, plan, eta, now - COMPARE_MS),
    lastNews: Math.max(live?.statusAt ?? 0, events.at(-1)?.t ?? 0),
    steps: plan && times ? plan.steps.map((s) => row(s, times)) : [],
    total: ON_THE_GO.includes(state) ? times?.total : undefined,
  };
}

/**
 * The tab a session belongs in, or none once it has been quiet too long; its log stays on disk.
 * Finished sessions move from Finished to Archive, stopped ones leave Going.
 */
export function shelfOf(card: Card, keep: Keep, now: number): Shelf | undefined {
  const age = now - card.lastNews;
  if (card.state === 'stopped') return age <= keep.stoppedMs ? 'going' : undefined;
  if (card.state !== 'finished') return 'going';
  if (age <= keep.finishedMs) return 'finished';
  return age <= archivedMs(keep) ? 'archive' : undefined;
}

export function readBoard(keep: Keep, now: number): ShelvedCard[] {
  const live = new Map(readLiveSessions().map((s) => [s.sessionId, s]));
  const oldest = now - Math.max(keep.finishedMs, keep.stoppedMs, archivedMs(keep));
  const ids = new Set([...live.keys(), ...loggedSessions(oldest)]);
  return [...ids]
    .flatMap((id) => buildCard(id, readEvents(id), live.get(id), now) ?? [])
    .flatMap((card) => {
      const shelf = shelfOf(card, keep, now);
      return shelf ? [{ ...card, shelf }] : [];
    })
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.lastNews - a.lastNews);
}
