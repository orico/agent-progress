import * as fs from 'fs';
import * as path from 'path';
import { Event } from './events';
import { eventsDir } from './paths';

const SAFE_ID = /^[\w-]+$/;
const SUFFIX = '.jsonl';

const logPath = (sessionId: string) => {
  if (!SAFE_ID.test(sessionId)) throw new Error(`Not a session id: ${sessionId}`);
  return path.join(eventsDir(), sessionId + SUFFIX);
};

export function appendEvent(sessionId: string, event: Event): void {
  fs.mkdirSync(eventsDir(), { recursive: true });
  fs.appendFileSync(logPath(sessionId), JSON.stringify(event) + '\n');
}

/** Reads a log, skipping a line that is only half written. */
export function readEvents(sessionId: string): Event[] {
  let text: string;
  try {
    text = fs.readFileSync(logPath(sessionId), 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((line) => {
    try {
      return line ? [JSON.parse(line) as Event] : [];
    } catch {
      return [];
    }
  });
}

/** Ids of sessions whose log changed after `since`. */
export function loggedSessions(since: number): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(eventsDir());
  } catch {
    return [];
  }
  return names
    .filter((n) => n.endsWith(SUFFIX) && fs.statSync(path.join(eventsDir(), n)).mtimeMs >= since)
    .map((n) => n.slice(0, -SUFFIX.length));
}
