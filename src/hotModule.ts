/** Loads a CommonJS file, and loads it afresh whenever the file on disk changes. */
import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';

/**
 * Returns a function that gives the file's current exports. A file whose exports fail `accept`
 * is refused with an error, so a caller never runs code built for another version.
 */
export function hotLoader<T>(file: string, accept: (exports: unknown) => exports is T): () => T {
  const absolute = path.resolve(file);
  const load = createRequire(absolute);
  let loaded: { mtimeMs: number; size: number; exports: T } | undefined;
  return () => {
    const { mtimeMs, size } = fs.statSync(absolute);
    if (loaded && loaded.mtimeMs === mtimeMs && loaded.size === size) return loaded.exports;
    // Node keys its cache by the real path, which differs from `absolute` behind a symlink.
    delete load.cache[load.resolve(absolute)];
    const exports: unknown = load(absolute);
    if (!accept(exports)) throw new Error(`${absolute} was built for another version of this extension`);
    loaded = { mtimeMs, size, exports };
    return exports;
  };
}

/** The exports of the first source that loads; the last error when none does. */
export function firstLoadable<T>(sources: Array<() => T>): T {
  let lastError: unknown = new Error('No source to load from');
  for (const source of sources) {
    try {
      return source();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
