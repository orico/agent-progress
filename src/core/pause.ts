/** What the events say about waiting: who is held, and what still runs. */
import { Event, HoldSource, isTypedPrompt } from './events';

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
      if (isTypedPrompt(event)) return { ...START };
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
