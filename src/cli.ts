import * as fs from 'fs';
import { parseCommand } from './commands';
import { buildPlan, flatten } from './core/plan';
import { appendEvent, readEvents } from './core/store';
import { hookEvent, HookInput } from './hook';

/** A hook must never get in a session's way, so it swallows its own errors. */
function runHook(): void {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8')) as HookInput;
    const event = hookEvent(input, process.env.CLAUDE_CODE_ENTRYPOINT, Date.now());
    if (event && input.session_id) appendEvent(input.session_id, event);
  } catch (error) {
    process.stderr.write(`agent-progress hook: ${(error as Error).message}\n`);
  }
}

function runCommand(args: string[]): void {
  const flag = args.indexOf('--session');
  const sessionId = flag >= 0 ? args.splice(flag, 2)[1] : process.env.CLAUDE_CODE_SESSION_ID;
  if (!sessionId) throw new Error('No session id: pass --session <id>.');
  const event = parseCommand(args, Date.now());
  if (event.kind === 'start' || event.kind === 'done' || event.kind === 'count') {
    const plan = buildPlan([...readEvents(sessionId), event]);
    const known = plan ? flatten(plan.steps).flatMap((s) => [s.id, s.name]) : [];
    if (!known.includes(event.step)) throw new Error(`No step "${event.step}" in this session's plan.`);
  }
  appendEvent(sessionId, event);
  if (event.kind === 'plan') for (const s of event.steps) console.log(`${s.id}  ${s.name}`);
}

const args = process.argv.slice(2);
if (args[0] === 'hook') runHook();
else {
  try {
    runCommand(args);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
