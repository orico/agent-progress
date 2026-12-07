// Installs the command, the hooks and the side-bar extension. Safe to run again.
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { addHooks } from './hooks.mjs';

const claude = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
const command = path.join(claude, 'progress', 'progress.js');
const settingsPath = path.join(claude, 'settings.json');
const CURSOR_ON_MAC = '/Applications/Cursor.app/Contents/Resources/app/bin/cursor';
const editor = process.env.EDITOR_CLI ?? (fs.existsSync(CURSOR_ON_MAC) ? CURSOR_ON_MAC : 'code');

fs.mkdirSync(path.dirname(command), { recursive: true });
fs.copyFileSync('dist/progress.js', command);

const before = fs.existsSync(settingsPath) ? fs.readFileSync(settingsPath, 'utf8') : undefined;
const { settings, added } = addHooks(JSON.parse(before ?? '{}'), process.execPath, command);
if (added) {
  if (before !== undefined) fs.writeFileSync(path.join(claude, 'progress', `settings.before-${Date.now()}.json`), before);
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
}
console.log(`command: ${command}\nhooks added: ${added}`);
execFileSync(editor, ['--install-extension', 'agent-progress.vsix', '--force'], { stdio: 'inherit' });
