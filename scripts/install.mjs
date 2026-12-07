// Installs the command, the hooks and the side-bar extension. Safe to run again.
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const claude = path.join(os.homedir(), '.claude');
const command = path.join(claude, 'progress', 'progress.js');
const settingsPath = path.join(claude, 'settings.json');
const EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'SessionEnd'];
const MATCHERS = { PreToolUse: 'AskUserQuestion|ExitPlanMode' };
const EDITOR = process.env.EDITOR_CLI ?? '/Applications/Cursor.app/Contents/Resources/app/bin/cursor';

fs.mkdirSync(path.dirname(command), { recursive: true });
fs.copyFileSync('dist/progress.js', command);

const hookCommand = `"${process.execPath}" "${command}" hook`;
const before = fs.readFileSync(settingsPath, 'utf8');
const settings = JSON.parse(before);
settings.hooks ??= {};
let added = 0;
for (const event of EVENTS) {
  const groups = (settings.hooks[event] ??= []);
  if (groups.some((g) => g.hooks?.some((h) => h.command?.includes(command)))) continue;
  const hook = { type: 'command', command: hookCommand, timeout: 10 };
  // The turn-end events must be written before the process can exit.
  if (!['Stop', 'SessionEnd'].includes(event)) hook.async = true;
  groups.push({ ...(MATCHERS[event] && { matcher: MATCHERS[event] }), hooks: [hook] });
  added += 1;
}
if (added) {
  fs.writeFileSync(path.join(claude, 'progress', `settings.before-${Date.now()}.json`), before);
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
}
console.log(`command: ${command}\nhooks added: ${added}`);
execFileSync(EDITOR, ['--install-extension', 'agent-progress.vsix', '--force'], { stdio: 'inherit' });
