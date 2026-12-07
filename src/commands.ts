/** Parses the words an agent types into progress events. */
import { Event, PlanStep } from './core/events';

export const USAGE = `progress plan "Title" "Stage" "> Subtask" "Stage" ...   (> marks a subtask of the stage before it)
progress start <step>            progress done <step>
progress count <step> <done> <total>
progress hold "what you need"    progress finish
Add --session <id> outside a Claude Code session.`;

export function numberSteps(names: string[]): PlanStep[] {
  let stage = 0;
  let sub = 0;
  return names.map((raw) => {
    const isSub = raw.startsWith('>') && stage > 0;
    if (isSub) sub += 1;
    else {
      stage += 1;
      sub = 0;
    }
    return { id: isSub ? `${stage}.${sub}` : `${stage}`, name: raw.replace(/^>\s*/, '') };
  });
}

export function parseCommand(args: string[], t: number): Event {
  const [command, ...rest] = args;
  const need = (ok: boolean) => {
    if (!ok) throw new Error(USAGE);
  };
  switch (command) {
    case 'plan':
      need(rest.length >= 2);
      return { t, kind: 'plan', title: rest[0], steps: numberSteps(rest.slice(1)) };
    case 'start':
    case 'done':
      need(rest.length === 1);
      return { t, kind: command, step: rest[0] };
    case 'count': {
      const [step, done, total] = [rest[0], Number(rest[1]), Number(rest[2])];
      need(rest.length === 3 && done >= 0 && total > 0);
      return { t, kind: 'count', step, done, total };
    }
    case 'hold':
      need(rest.length === 1);
      return { t, kind: 'hold', source: 'agent', reason: rest[0] };
    case 'finish':
      return { t, kind: 'finish' };
    default:
      throw new Error(USAGE);
  }
}
