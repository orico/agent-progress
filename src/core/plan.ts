/** Turns a session's events into its stages, subtasks and percent done. */
import { Event, PlanStep } from './events';

export interface Count { done: number; total: number; since: number; first: number; last: number }
export interface Step {
  id: string;
  name: string;
  status: 'waiting' | 'running' | 'done';
  startedAt?: number;
  doneAt?: number;
  count?: Count;
  children: Step[];
}
export interface Plan { title: string; steps: Step[] }

export const flatten = (steps: Step[]): Step[] => steps.flatMap((s) => [s, ...flatten(s.children)]);
export const leaves = (steps: Step[]): Step[] => flatten(steps).filter((s) => s.children.length === 0);
/** The steps that measure work of their own: those that count items, and those with no steps under them. */
export const measuredSteps = (steps: Step[]): Step[] => flatten(steps).filter((s) => s.count !== undefined || s.children.length === 0);

/** A new plan keeps what was already recorded for steps with the same name. */
function buildSteps(wanted: PlanStep[], previous: Step[]): Step[] {
  const known = new Map(flatten(previous).map((s) => [s.name, s]));
  const roots: Step[] = [];
  const byId = new Map<string, Step>();
  for (const { id, name } of wanted) {
    const old = known.get(name);
    const step: Step = { status: 'waiting', ...old, id, name, children: [] };
    const parent = byId.get(id.split('.').slice(0, -1).join('.'));
    (parent ? parent.children : roots).push(step);
    byId.set(id, step);
  }
  return roots;
}

export function buildPlan(events: Event[]): Plan | undefined {
  let plan: Plan | undefined;
  // A step is named by its number, or by its name, which stays the same when the plan is renumbered.
  const find = (key: string) =>
    plan && (flatten(plan.steps).find((s) => s.id === key) ?? flatten(plan.steps).find((s) => s.name === key));
  for (const event of events) {
    if (event.kind === 'plan') {
      plan = { title: event.title, steps: buildSteps(event.steps, plan?.steps ?? []) };
      continue;
    }
    if (event.kind !== 'start' && event.kind !== 'done' && event.kind !== 'count') continue;
    const step = find(event.step);
    if (!step) continue;
    step.startedAt ??= event.t;
    if (event.kind === 'count') {
      const { done, total } = event;
      const old = step.count;
      // The pace is measured between reports. A new total, or fewer done, is a new run of items.
      const same = old !== undefined && old.total === total && done >= old.done;
      step.count = { done, total, last: event.t, since: same ? old.since : event.t, first: same ? old.first : done };
    }
    const complete = event.kind === 'done' || (event.kind === 'count' && event.done >= event.total);
    step.status = complete ? 'done' : 'running';
    step.doneAt = complete ? event.t : undefined;
  }
  return plan;
}

/** A stage's own mark, or else what its subtasks add up to. */
export function statusOf(step: Step): Step['status'] {
  if (step.status !== 'waiting' || !step.children.length) return step.status;
  const children = step.children.map(statusOf);
  if (children.every((s) => s === 'done')) return 'done';
  return children.some((s) => s !== 'waiting') ? 'running' : 'waiting';
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/**
 * Share done, 0 to 1. A step that counts its own items is measured by them, even when the steps that wait for
 * it hang under it; a step without a count is the average of the steps under it.
 */
export function fraction(step: Step): number {
  if (step.status === 'done') return 1;
  if (step.count && step.count.total > 0) return Math.min(step.count.done / step.count.total, 1);
  if (step.children.length) return mean(step.children.map(fraction));
  return 0;
}

export const planFraction = (plan: Plan) => (plan.steps.length ? mean(plan.steps.map(fraction)) : 0);
