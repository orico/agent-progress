/** One line of a session's progress log. Times are milliseconds since 1970. */
export type Event = { t: number } & (
  | { kind: 'plan'; title: string; steps: PlanStep[] }
  | { kind: 'start' | 'done'; step: string }
  | { kind: 'count'; step: string; done: number; total: number }
  | { kind: 'hold'; source: HoldSource; reason: string }
  | { kind: 'finish' }
  | { kind: 'signal'; signal: Signal; cwd?: string; entrypoint?: string; prompt?: string; background?: number }
);

/** `agent`: the agent said it needs you. `dialog`: a permission box or question is open. */
export type HoldSource = 'agent' | 'dialog';
export type Signal = 'prompt' | 'tool' | 'turn_end' | 'session_end';
export interface PlanStep { id: string; name: string }
