/**
 * How busy the computer is: processor, memory, disk, graphics chip and heat. Reading memory, the
 * graphics chip and heat needs a short command each; they run in the background, so a redraw
 * never waits and shows the last reading. Anything the computer does not report is left out.
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';

/** Percents from 0 to 100. `heat`: macOS's heat warning level, 0 when the Mac is not slowing itself to cool. */
export interface Machine { cpu?: number; memory?: number; disk?: number; gpu?: number; heat?: number }

/** A reading older than this is taken again. */
const READ_EVERY_MS = 5_000;
/** The macOS volume that holds the person's files; `/` is a small read-only system volume. */
const DATA_VOLUMES = ['/System/Volumes/Data', '/'];

/** Apple's own figure: "System-wide memory free percentage: 65%". */
export function parseMemory(text: string): number | undefined {
  const free = /free percentage:\s*(\d+)%/.exec(text);
  return free ? 100 - Number(free[1]) : undefined;
}

/** The graphics chip's busy share, from `ioreg`: "Device Utilization %"=10. */
export function parseGpu(text: string): number | undefined {
  const busy = /"Device Utilization %"\s*=\s*(\d+)/.exec(text);
  return busy ? Number(busy[1]) : undefined;
}

/** From `pmset -g therm`: no warning recorded is 0; otherwise the level it reports. */
export function parseHeat(text: string): number | undefined {
  if (/No thermal warning level has been recorded/i.test(text)) return 0;
  const level = /thermal warning level\D*(\d+)/i.exec(text);
  return level ? Number(level[1]) : undefined;
}

const COMMANDS: Array<{ field: 'memory' | 'gpu' | 'heat'; file: string; args: string[]; parse: (text: string) => number | undefined }> = [
  { field: 'memory', file: 'memory_pressure', args: ['-Q'], parse: parseMemory },
  { field: 'gpu', file: 'ioreg', args: ['-r', '-d', '1', '-c', 'IOAccelerator'], parse: parseGpu },
  { field: 'heat', file: 'pmset', args: ['-g', 'therm'], parse: parseHeat },
];

/** Busy share of all processor cores since the last sample. */
type CpuSample = { busy: number; all: number };
const cpuSample = (): CpuSample => os.cpus().reduce((sum, { times }) => {
  const all = times.user + times.nice + times.sys + times.idle + times.irq;
  return { busy: sum.busy + all - times.idle, all: sum.all + all };
}, { busy: 0, all: 0 });

function diskUsed(): number | undefined {
  for (const volume of DATA_VOLUMES) {
    try {
      const { blocks, bavail } = fs.statfsSync(volume);
      return blocks ? Math.round(100 * (1 - bavail / blocks)) : undefined;
    } catch {
      // Not on this computer; try the next one.
    }
  }
  return undefined;
}

const last: Machine = {};
let lastRead = 0;
let lastCpu: CpuSample | undefined;

function readInBackground(): void {
  for (const { field, file, args, parse } of COMMANDS) {
    execFile(file, args, { timeout: READ_EVERY_MS }, (error, stdout) => {
      last[field] = error ? undefined : parse(stdout);
    });
  }
}

/** The latest reading; starts a new one when the last is older than `READ_EVERY_MS`. */
export function readMachine(now: number): Machine {
  if (now - lastRead >= READ_EVERY_MS) {
    lastRead = now;
    const sample = cpuSample();
    if (lastCpu && sample.all > lastCpu.all) last.cpu = Math.round((100 * (sample.busy - lastCpu.busy)) / (sample.all - lastCpu.all));
    lastCpu = sample;
    last.disk = diskUsed();
    readInBackground();
  }
  return { ...last };
}
