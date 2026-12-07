/** Translates what Claude Code tells a hook into a progress event. */
import { Event } from './core/events';

const ASKING_TOOLS = ['AskUserQuestion', 'ExitPlanMode'];
const PROMPT_LENGTH = 200;

export interface HookInput {
  session_id?: string;
  hook_event_name?: string;
  cwd?: string;
  tool_name?: string;
  prompt?: string;
  background_tasks?: unknown[];
}

export function hookEvent(input: HookInput, entrypoint: string | undefined, t: number): Event | undefined {
  const base = { t, kind: 'signal' as const, cwd: input.cwd, entrypoint };
  const dialog = (reason: string): Event => ({ t, kind: 'hold', source: 'dialog', reason });
  switch (input.hook_event_name) {
    case 'UserPromptSubmit':
      return { ...base, signal: 'prompt', prompt: input.prompt?.replace(/\s+/g, ' ').slice(0, PROMPT_LENGTH) };
    case 'PreToolUse':
      return ASKING_TOOLS.includes(input.tool_name ?? '') ? dialog('waiting for your answer') : undefined;
    case 'PermissionRequest':
      return dialog(ASKING_TOOLS.includes(input.tool_name ?? '') ? 'waiting for your answer' : `waiting for permission: ${input.tool_name}`);
    case 'PostToolUse':
    case 'PostToolUseFailure':
      return { ...base, signal: 'tool' };
    case 'Stop':
      return { ...base, signal: 'turn_end', background: input.background_tasks?.length ?? 0 };
    case 'SessionEnd':
      return { ...base, signal: 'session_end' };
    default:
      return undefined;
  }
}
