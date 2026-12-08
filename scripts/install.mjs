// Installs the command, the hooks, the board file and the side-bar extension. Safe to run again.
// The extension is reinstalled only when its own code changed, because that needs a window reload;
// the board file, which holds what the side bar shows, is picked up within seconds without one.
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { addHooks } from './hooks.mjs';

const claude = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
const home = process.env.AGENT_PROGRESS_HOME ?? path.join(claude, 'progress');
const command = path.join(home, 'progress.js');
const settingsPath = path.join(claude, 'settings.json');
const installedMark = path.join(home, 'extension-installed.sha256');
const CURSOR_ON_MAC = '/Applications/Cursor.app/Contents/Resources/app/bin/cursor';
const editor = process.env.EDITOR_CLI ?? (fs.existsSync(CURSOR_ON_MAC) ? CURSOR_ON_MAC : 'code');
/** What the installed extension is made of; the board file is left out on purpose. */
const EXTENSION_PARTS = ['package.json', 'dist/extension.js'];

/** Copies by writing a temporary twin and renaming it, so a reader never sees half a file. */
function copyWhole(from, to) {
  const temporary = `${to}.${process.pid}.tmp`;
  fs.copyFileSync(from, temporary);
  fs.renameSync(temporary, to);
}

const fingerprint = (files) => {
  const hash = createHash('sha256');
  for (const file of files) hash.update(fs.readFileSync(file));
  return hash.digest('hex');
};

fs.mkdirSync(home, { recursive: true });
copyWhole('dist/progress.js', command);
copyWhole('dist/board.js', path.join(home, 'board.js'));

const before = fs.existsSync(settingsPath) ? fs.readFileSync(settingsPath, 'utf8') : undefined;
const { settings, added } = addHooks(JSON.parse(before ?? '{}'), process.execPath, command);
if (added) {
  if (before !== undefined) fs.writeFileSync(path.join(home, `settings.before-${Date.now()}.json`), before);
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
}
console.log(`command: ${command}\nhooks added: ${added}\nboard file updated: the side bar shows it within seconds`);

const extension = fingerprint(EXTENSION_PARTS);
const installed = fs.existsSync(installedMark) ? fs.readFileSync(installedMark, 'utf8').trim() : '';
if (extension === installed) {
  console.log('extension unchanged: not reinstalled, no window reload needed');
} else {
  execFileSync(editor, ['--install-extension', 'agent-progress.vsix', '--force'], { stdio: 'inherit' });
  fs.writeFileSync(installedMark, `${extension}\n`);
  console.log('extension changed and reinstalled: reload the window once, when no agent is working');
}
