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
export interface Plan { title: string; startedAt: number; steps: Step[] }

const flatten = (steps: Step[]): Step[] => steps.flatMap((s) => [s, ...flatten(s.children)]);
export const leaves = (steps: Step[]): Step[] => flatten(steps).filter((s) => s.children.length === 0);

/** A new plan keeps what was already recorded for steps with the same name. */
function buildSteps(wanted: PlanStep[], previous: Step[]): Step[] {
  const known = new Map(flatten(previous).map((s) => [s.name, s]));
  const roots: Step[] = [];
  for (const { id, name } of wanted) {
    const old = known.get(name);
    const step: Step = { status: 'waiting', ...old, id, name, children: [] };
    const parent = id.includes('.') ? roots.find((r) => r.id === id.split('.')[0]) : undefined;
    (parent ? parent.children : roots).push(step);
  }
  return roots;
}

export function buildPlan(events: Event[]): Plan | undefined {
  let plan: Plan | undefined;
  const find = (id: string) => plan && flatten(plan.steps).find((s) => s.id === id);
  for (const event of events) {
    if (event.kind === 'plan') {
      plan = {
        title: event.title,
        // A new title is new work: its clock starts now, not at the session's first plan.
        startedAt: plan?.title === event.title ? plan.startedAt : event.t,
        steps: buildSteps(event.steps, plan?.steps ?? []),
      };
      continue;
    }
    if (event.kind !== 'start' && event.kind !== 'done' && event.kind !== 'count') continue;
    const step = find(event.step);
    if (!step) continue;
    step.startedAt ??= event.t;
    if (event.kind === 'count') {
      const { done, total } = event;
      step.count = {
        done, total, last: event.t,
        since: step.count?.since ?? (step.startedAt < event.t ? step.startedAt : event.t),
        first: step.count?.first ?? (step.startedAt < event.t ? 0 : done),
      };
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

/** Share done, 0 to 1. Stages weigh the same, and so do the subtasks inside a stage. */
export function fraction(step: Step): number {
  if (step.status === 'done') return 1;
  if (step.children.length) return mean(step.children.map(fraction));
  return step.count && step.count.total > 0 ? Math.min(step.count.done / step.count.total, 1) : 0;
}

export const planFraction = (plan: Plan) => (plan.steps.length ? mean(plan.steps.map(fraction)) : 0);
