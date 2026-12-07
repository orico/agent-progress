import * as os from 'os';
import * as path from 'path';

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');

/** Where this tool keeps its own files. */
export const progressHome = () => process.env.AGENT_PROGRESS_HOME ?? path.join(claudeHome(), 'progress');
export const eventsDir = () => path.join(progressHome(), 'events');
/** Claude Code's own one-file-per-running-session folder. */
export const sessionsDir = () => path.join(claudeHome(), 'sessions');
