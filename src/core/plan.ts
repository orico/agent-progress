/** Turns a session's events into its stages, subtasks and percent done. */
import { Event, namesStep, PlanStep } from './events';

export interface Count { done: number; total: number; since: number; first: number; last: number }
export interface Step {
  id: string;
  name: string;
  status: 'waiting' | 'running' | 'done';
  startedAt?: number;
  doneAt?: number;
  count?: Count;
  /** How long the agent expects the step to take. */
  estimateMs?: number;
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
  for (const { id, name, estimateMs } of wanted) {
    const old = known.get(name);
    const step: Step = { status: 'waiting', ...old, id, name, children: [], estimateMs: estimateMs ?? old?.estimateMs };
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
    if (!namesStep(event)) continue;
    const step = find(event.step);
    if (!step) continue;
    if (event.kind === 'estimate') {
      step.estimateMs = event.ms;
      continue;
    }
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

/** The state of a step and everything waiting under it: done only when all of it is done. */
function subtreeStatus(step: Step): Step['status'] {
  const below = step.children.map(subtreeStatus);
  const own = step.status;
  if ((own === 'done' || (own === 'waiting' && below.length > 0)) && below.every((s) => s === 'done')) return 'done';
  return own !== 'waiting' || below.some((s) => s !== 'waiting') ? 'running' : 'waiting';
}

/** A step's own mark; a stage with no mark of its own takes the state of everything under it. */
export function statusOf(step: Step): Step['status'] {
  if (step.status !== 'waiting' || !step.children.length) return step.status;
  return subtreeStatus(step);
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** A step's own share, when it has one: 1 when done, else its count's share. */
function ownShare(step: Step): number | undefined {
  if (step.status === 'done') return 1;
  return step.count && step.count.total > 0 ? Math.min(step.count.done / step.count.total, 1) : undefined;
}

/** Share done of a step and every step under it, each task weighing the same however deep it sits. */
function tasksOf(step: Step): Step[] {
  // A top step with nothing of its own is a stage, a heading; every step under it is a task, waiting ones too.
  const own = ownShare(step) !== undefined || !step.children.length ? [step] : [];
  return [...own, ...flatten(step.children)];
}

function subtreeShare(step: Step): number {
  const tasks = tasksOf(step);
  return tasks.length ? mean(tasks.map((s) => ownShare(s) ?? 0)) : 0;
}

/**
 * Share done, 0 to 1, shown on a step's row: its own work when it has a count or is finished, so a running task
 * keeps its own percent; otherwise (a stage) the share of everything under it, steps waiting under a finished
 * one included, so a stage is not complete while anything under it is unfinished.
 */
export function fraction(step: Step): number {
  return ownShare(step) ?? (step.children.length ? subtreeShare(step) : 0);
}

export const planFraction = (plan: Plan) => {
  const tasks = plan.steps.flatMap(tasksOf);
  return tasks.length ? mean(tasks.map((s) => ownShare(s) ?? 0)) : 0;
};
