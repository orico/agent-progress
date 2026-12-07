/** What the events say about waiting: who is held, and how long work actually ran. */
import { Event, HoldSource } from './events';

interface Hold { source: HoldSource; reason: string }
export interface Pause { hold?: Hold; paused: boolean; background: number }

const START: Pause = { paused: false, background: 0 };

function step(state: Pause, event: Event): Pause {
  switch (event.kind) {
    case 'hold':
      return { ...state, hold: { source: event.source, reason: event.reason }, paused: true };
    case 'start':
    case 'done':
    case 'count':
      return { ...state, hold: undefined, paused: false };
    case 'signal':
      if (event.signal === 'prompt') return { ...START };
      if (event.signal === 'session_end') return { ...state, paused: true, background: 0 };
      if (event.signal === 'turn_end') {
        const background = event.background ?? 0;
        const hold = state.hold?.source === 'agent' ? state.hold : undefined;
        return { hold, background, paused: Boolean(hold) || background === 0 };
      }
      // A finished tool call closes a dialog, but is no answer to the agent's own question.
      return state.hold?.source === 'agent' ? state : { ...state, hold: undefined, paused: false };
    default:
      return state;
  }
}

export const pauseState = (events: Event[]): Pause => events.reduce(step, START);

/** Milliseconds between `from` and `to` during which nothing was waiting on anyone. */
export function activeMs(events: Event[], from: number, to: number): number {
  let state = START;
  let at = from;
  let total = 0;
  for (const event of events) {
    if (event.t > to) break;
    if (event.t > at) {
      if (!state.paused) total += event.t - at;
      at = event.t;
    }
    state = step(state, event);
  }
  return state.paused ? total : total + Math.max(to - at, 0);
}
