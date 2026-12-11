/** Lengths of time as people write them: 45s, 20m, 1.5h, 2d. */
const UNIT_MS = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
const DURATION = /^(\d+(?:\.\d+)?)([smhd])$/;
/** An estimate written at the end of a step's name: "Train the models ~20m". */
const TRAILING_ESTIMATE = /\s+~(\d+(?:\.\d+)?[smhd])$/;

export function parseDuration(text: string): number | undefined {
  const match = DURATION.exec(text.trim());
  return match ? Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS] : undefined;
}

/** Takes an estimate off the end of a step's name, if one is there. */
export function splitEstimate(text: string): { name: string; estimateMs?: number } {
  const match = TRAILING_ESTIMATE.exec(text);
  if (!match) return { name: text };
  return { name: text.slice(0, match.index), estimateMs: parseDuration(match[1]) };
}

/** The two largest units that matter: "45s", "20m", "1h 20m", "2d 3h". */
export function formatDuration(ms: number): string {
  if (ms < UNIT_MS.m) return `${Math.max(0, Math.round(ms / UNIT_MS.s))}s`;
  const minutes = Math.round(ms / UNIT_MS.m);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}
