import { LiveSession } from './liveSessions';
import { Pause } from './pause';
import { Plan, planFraction } from './plan';

export type State = 'holding' | 'active' | 'stopped' | 'finished';
export interface Verdict { state: State; reason?: string }

export interface Facts {
  live?: LiveSession;
  plan?: Plan;
  pause: Pause;
  declaredFinished: boolean;
}

export function judge({ live, plan, pause, declaredFinished }: Facts): Verdict {
  const complete = declaredFinished || (plan !== undefined && planFraction(plan) >= 1);
  const unfinished = plan !== undefined && !complete;
  if (!live) {
    return unfinished ? { state: 'stopped', reason: 'session closed before the plan was done' } : { state: 'finished' };
  }
  if (live.status === 'waiting') return { state: 'holding', reason: live.waitingFor ?? 'waiting for you' };
  if (pause.hold) return { state: 'holding', reason: pause.hold.reason };
  if (live.status === 'busy' || live.status === 'shell') return { state: 'active' };
  if (pause.background > 0) return { state: 'active', reason: 'a background job is running' };
  return unfinished ? { state: 'holding', reason: 'turn ended, plan not done' } : { state: 'finished' };
}
