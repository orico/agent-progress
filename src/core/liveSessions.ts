/** The only place that knows the layout of Claude Code's session files (not a documented format). */
import * as fs from 'fs';
import * as path from 'path';
import { sessionsDir } from './paths';

export interface LiveSession {
  sessionId: string;
  cwd: string;
  name: string;
  entrypoint: string;
  status: 'busy' | 'shell' | 'idle' | 'waiting';
  waitingFor?: string;
  statusAt: number;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function readLiveSessions(): LiveSession[] {
  let names: string[];
  try {
    names = fs.readdirSync(sessionsDir()).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(sessionsDir(), name), 'utf8'));
      if (!raw.sessionId || !isAlive(raw.pid)) return [];
      return [{
        sessionId: raw.sessionId,
        cwd: raw.cwd ?? '',
        name: raw.name ?? '',
        entrypoint: raw.entrypoint ?? '',
        status: raw.status ?? 'idle',
        waitingFor: raw.waitingFor,
        statusAt: raw.statusUpdatedAt ?? raw.startedAt ?? 0,
      }];
    } catch {
      return [];
    }
  });
}
