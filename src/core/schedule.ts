/**
 * When each step that is left should end, and so the whole plan. A step's measured pace comes
 * first; a step nothing measures yet uses the agent's estimate. Steps run one after another, in
 * plan order, so a waiting step starts when the steps before it end. A stage with an estimate and
 * no times under it is timed as one piece.
 */
import { stepEta } from './eta';
import { flatten, Plan, statusOf, Step } from './plan';

/** `items`: from the measured pace of counted items. `estimate`: from the agent's expected time. */
export type Basis = 'items' | 'estimate';
export interface Projection { end: number; basis: Basis }
/** `unknown`: some steps left have neither a measured pace nor an estimate, so the end is a lower bound. */
export interface Total extends Projection { unknown: boolean }
export interface Schedule { of(step: Step): Projection | undefined; total?: Total }

/** A step's own measured end, or its estimated one counted from its start, or from `cursor` if not started. */
function project(step: Step, cursor: number, now: number): Projection | undefined {
  const measured = stepEta(step, now);
  if (measured !== undefined) return { end: measured, basis: 'items' };
  if (step.estimateMs === undefined) return undefined;
  const started = flatten([step]).flatMap((s) => (s.startedAt === undefined ? [] : [s.startedAt]));
  const start = statusOf(step) === 'running' && started.length ? Math.min(...started) : cursor;
  // A step past its estimate is still going, so it ends no sooner than now.
  return { end: Math.max(start + step.estimateMs, now), basis: 'estimate' };
}

/** A stage is timed by its own estimate when nothing under it has a time of its own. */
const timedBelow = (step: Step) =>
  step.children.length > 0 && flatten(step.children).some((c) => c.estimateMs !== undefined || c.count !== undefined);

/** A stage ends when the last step under it ends; any estimate in it makes its end an estimate. */
function latest(projections: Projection[]): Projection | undefined {
  if (!projections.length) return undefined;
  return {
    end: Math.max(...projections.map((p) => p.end)),
    basis: projections.some((p) => p.basis === 'estimate') ? 'estimate' : 'items',
  };
}

export function schedule(plan: Plan, now: number): Schedule {
  const ends = new Map<Step, Projection>();
  let cursor = now;
  let unknown = false;
  const walk = (step: Step) => {
    if (statusOf(step) === 'done') return;
    if (timedBelow(step)) return step.children.forEach(walk);
    const projection = project(step, cursor, now);
    if (!projection) {
      unknown = true;
      return;
    }
    ends.set(step, projection);
    cursor = Math.max(cursor, projection.end);
  };
  plan.steps.forEach(walk);
  const of = (step: Step): Projection | undefined =>
    ends.get(step) ?? latest(step.children.flatMap((c) => of(c) ?? []));
  const all = latest([...ends.values()]);
  return { of, total: all && { ...all, unknown } };
}
