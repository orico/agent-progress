/** When the work should finish, from the pace measured so far. */
import { Event } from './events';
import { activeMs } from './pause';
import { leaves, Plan, planFraction, Step } from './plan';

export interface Eta { at: number; basis: 'items' | 'overall' | 'atLeast' }

const MIN_MEASURED_MS = 60_000;

/** Finish time of a step that counts items, or undefined until its pace can be measured. */
export function stepEta(step: Step, now: number): number | undefined {
  const c = step.count;
  if (!c || step.status === 'done') return undefined;
  const gained = c.done - c.first;
  const took = c.last - c.since;
  if (gained <= 0 || took <= 0) return undefined;
  return Math.max(c.last + ((c.total - c.done) * took) / gained, now);
}

/**
 * Uses the item pace when all the work left counts items. Otherwise scales the
 * working time so far by the share left, which is rough: stages differ in size.
 * The whole can never finish before its slowest counted step.
 */
export function planEta(plan: Plan, events: Event[], now: number): Eta | undefined {
  const left = leaves(plan.steps).filter((s) => s.status !== 'done');
  const measured = left.flatMap((s) => stepEta(s, now) ?? []);
  const slowest = measured.length ? Math.max(...measured) : undefined;
  if (slowest !== undefined && measured.length === left.length) return { at: slowest, basis: 'items' };

  const share = planFraction(plan);
  const worked = activeMs(events, plan.startedAt, now);
  const scaled = share > 0 && share < 1 && worked >= MIN_MEASURED_MS ? now + (worked * (1 - share)) / share : undefined;
  if (slowest !== undefined && slowest >= (scaled ?? 0)) return { at: slowest, basis: 'atLeast' };
  return scaled === undefined ? undefined : { at: scaled, basis: 'overall' };
}
