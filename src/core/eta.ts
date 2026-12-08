/**
 * When the work should finish, from the pace of the items counted and nothing else.
 * Time spent on uncounted steps says nothing about how long the others will take.
 */
import { measuredSteps, Plan, Step } from './plan';

/** `atLeast`: other work is left that nothing measures. */
export interface Eta { at: number; basis: 'items' | 'atLeast' }

/** A pace measured over less time than this swings too much to show. */
const MIN_MEASURED_MS = 60_000;

/** Finish time of a step that counts items, or undefined until its pace can be measured. */
export function stepEta(step: Step, now: number): number | undefined {
  const c = step.count;
  if (!c || step.status === 'done') return undefined;
  const gained = c.done - c.first;
  const took = c.last - c.since;
  if (gained <= 0 || took < MIN_MEASURED_MS) return undefined;
  return Math.max(c.last + ((c.total - c.done) * took) / gained, now);
}

/** The whole finishes no sooner than its slowest counted step. */
export function planEta(plan: Plan, now: number): Eta | undefined {
  const left = measuredSteps(plan.steps).filter((s) => s.status !== 'done');
  const measured = left.flatMap((s) => stepEta(s, now) ?? []);
  if (!measured.length) return undefined;
  return { at: Math.max(...measured), basis: measured.length === left.length ? 'items' : 'atLeast' };
}
