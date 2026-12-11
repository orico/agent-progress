/** One line of a session's progress log. Times are milliseconds since 1970. */
export type Event = { t: number } & (
  | { kind: 'plan'; title: string; steps: PlanStep[] }
  | { kind: 'start' | 'done'; step: string }
  | { kind: 'count'; step: string; done: number; total: number }
  | { kind: 'estimate'; step: string; ms: number }
  | { kind: 'hold'; source: HoldSource; reason: string }
  | { kind: 'finish' }
  | { kind: 'signal'; signal: Signal; cwd?: string; entrypoint?: string; prompt?: string; background?: number }
);

/** `agent`: the agent said it needs you. `dialog`: a permission box or question is open. */
export type HoldSource = 'agent' | 'dialog';
export type Signal = 'prompt' | 'tool' | 'turn_end' | 'session_end';
/** `estimateMs`: how long the agent expects the step to take, for steps nothing measures yet. */
export interface PlanStep { id: string; name: string; estimateMs?: number }

/** Events that name one step of the plan. */
export const namesStep = (event: Event): event is Extract<Event, { step: string }> => 'step' in event;

/**
 * Claude Code delivers some wake-ups through the prompt hook although nobody typed them: a background
 * job finishing, or a message from another agent. They mean the agent is working again, not that
 * the person asked for something new, so they must not undo a finish or clear a hold.
 */
const AUTOMATIC_PROMPTS = ['<task-notification', '<agent-message'];

/** A prompt the person typed. */
export const isTypedPrompt = (event: Event): boolean =>
  event.kind === 'signal' && event.signal === 'prompt' &&
  !AUTOMATIC_PROMPTS.some((start) => event.prompt?.trimStart().startsWith(start));
