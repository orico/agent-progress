/** Parses the words an agent types into progress events. */
import { parseDuration, splitEstimate } from './core/duration';
import { Event, PlanStep } from './core/events';

export const USAGE = `progress plan "Title" "Stage ~20m" "> Subtask ~5m" "Stage ~1h" ...   (> marks a subtask of the step before it; >> one level deeper;
                                 ~20m at the end: how long you expect the step to take, in s, m, h or d)
progress start <step>            progress done <step>     (<step>: its number, or its name)
progress count <step> <done> <total>
progress estimate <step> <time>  (change a step's expected time, such as 20m or 1.5h)
progress hold "what you need"    progress finish
Add --session <id> outside a Claude Code session.`;

/**
 * Numbers the steps. Each leading ">" nests a step one level under the step above it, so a task can sit
 * under the one that must finish before it starts: "A", "> a1", ">> a1x" give 1, 1.1, 1.1.1.
 */
export function numberSteps(names: string[]): PlanStep[] {
  const path: number[] = [];
  return names.map((raw) => {
    const marks = (raw.match(/^>+/) ?? [''])[0].length;
    const depth = Math.min(marks, path.length);
    path.length = depth + 1;
    path[depth] = (path[depth] ?? 0) + 1;
    return { id: path.join('.'), ...splitEstimate(raw.replace(/^>+\s*/, '')) };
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
    case 'estimate': {
      const ms = parseDuration(rest[1] ?? '');
      need(rest.length === 2 && ms !== undefined);
      return { t, kind: 'estimate', step: rest[0], ms: ms! };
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
