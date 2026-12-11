/** How long sessions stay on the board, in one place for the settings, the extension and the board. */
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The settings' default values, in the units the settings use. */
export const KEEP_DEFAULTS = { keepFinishedHours: 5, keepStoppedHours: 24, keepArchivedDays: 7 };
export type KeepSetting = keyof typeof KEEP_DEFAULTS;

/**
 * `finishedMs`: a finished session stays in the Finished tab this long, then moves to Archive.
 * `archivedMs`: it leaves Archive this long after its last news. `stoppedMs`: a stopped session
 * leaves the board this long after its last news. Every age counts from the session's last news.
 */
export interface Keep { finishedMs: number; stoppedMs: number; archivedMs?: number }

/** Reads the settings through `get`, which returns a setting's value or the default it is given. */
export const keepFrom = (get: (name: KeepSetting, fallback: number) => number): Keep => ({
  finishedMs: get('keepFinishedHours', KEEP_DEFAULTS.keepFinishedHours) * HOUR_MS,
  stoppedMs: get('keepStoppedHours', KEEP_DEFAULTS.keepStoppedHours) * HOUR_MS,
  archivedMs: get('keepArchivedDays', KEEP_DEFAULTS.keepArchivedDays) * DAY_MS,
});

/** An extension older than the Archive tab passes no `archivedMs`. */
export const archivedMs = (keep: Keep) => keep.archivedMs ?? KEEP_DEFAULTS.keepArchivedDays * DAY_MS;
