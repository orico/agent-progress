// Adds this tool's hooks to Claude Code's settings, leaving everything else as it was.
const EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'SessionEnd'];
const MATCHERS = { PreToolUse: 'AskUserQuestion|ExitPlanMode' };
/** These must be written before the process can exit, so they are not run in the background. */
const BLOCKING = ['Stop', 'SessionEnd'];

export function addHooks(settings, node, command) {
  const next = structuredClone(settings);
  next.hooks ??= {};
  let added = 0;
  for (const event of EVENTS) {
    const groups = (next.hooks[event] ??= []);
    if (groups.some((g) => g.hooks?.some((h) => h.command?.includes(command)))) continue;
    const hook = { type: 'command', command: `"${node}" "${command}" hook`, timeout: 10 };
    if (!BLOCKING.includes(event)) hook.async = true;
    groups.push({ ...(MATCHERS[event] && { matcher: MATCHERS[event] }), hooks: [hook] });
    added += 1;
  }
  return { settings: next, added };
}
