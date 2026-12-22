import type { z } from "zod";
import type { dashboardRequest, requestInput } from "../shared/contracts";

type Request = z.infer<typeof requestInput>;
type Result = z.infer<typeof dashboardRequest.output>;
export type CachedResult = Result & { cachedAt?: number };

interface RunSnapshot {
  label: string;
  revision?: string;
  rows?: unknown[];
  [key: string]: unknown;
}

interface TrainingSnapshot {
  runs: RunSnapshot[];
  [key: string]: unknown;
}

const maxBodyCharacters = 8_000_000;
const maxAgeMs = 24 * 60 * 60 * 1000;

function parseTrainingSnapshot(body: string): TrainingSnapshot | null {
  try {
    const value = JSON.parse(body) as TrainingSnapshot;
    if (!Array.isArray(value?.runs)) return null;
    if (!value.runs.every((run) => run && typeof run.label === "string")) return null;
    return value;
  } catch {
    return null;
  }
}

export function createDashboardCache() {
  let training: CachedResult | undefined;
  let trainingValid = false;
  let gpu: { path: string; result: CachedResult } | undefined;
  let generation = 0;
  let sequence = 0;
  let trainingSequence = 0;
  let gpuSequence = 0;

  function fresh(result: CachedResult | undefined) {
    return result?.cachedAt && Date.now() - result.cachedAt <= maxAgeMs ? result : undefined;
  }

  return {
    get(input: Request): CachedResult | undefined {
      if (input.method === "POST" && input.path === "/data.json")
        return trainingValid ? fresh(training) : undefined;
      if (input.method === "GET" && input.path === gpu?.path) return fresh(gpu.result);
      return undefined;
    },
    start() {
      return { generation, sequence: ++sequence };
    },
    record(input: Request, result: Result, started: { generation: number; sequence: number }) {
      if (result.status < 200 || result.status >= 300) return;
      if (input.method === "POST" && input.path !== "/data.json") {
        // The old catalog may no longer be correct after adding, archiving or renaming a run.
        generation++;
        // Keep the old curve rows for merging a subsequent incremental response.
        trainingValid = false;
        gpu = undefined;
        return;
      }
      if (started.generation !== generation || result.body.length > maxBodyCharacters) return;
      const cachedAt = Date.now();
      if (input.method === "POST" && input.path === "/data.json") {
        if (started.sequence < trainingSequence) return;
        const snapshot = parseTrainingSnapshot(result.body);
        if (!snapshot) return;
        // An incremental response omits rows when the revision matches. Keep the previously
        // downloaded rows only for that same revision; a new revision must supply its own rows.
        const previous = parseTrainingSnapshot(training?.body ?? "");
        const byLabel = new Map(previous?.runs.map((run) => [run.label, run]));
        const runs = snapshot.runs.map((run) => {
          const prior = byLabel.get(run.label);
          if (!run.rows?.length && run.revision && prior?.revision === run.revision && prior.rows) {
            return { ...run, rows: prior.rows };
          }
          return run;
        });
        const body = JSON.stringify({ ...snapshot, runs });
        trainingSequence = started.sequence;
        training = body.length <= maxBodyCharacters ? { ...result, body, cachedAt } : undefined;
        trainingValid = Boolean(training);
      } else if (input.method === "GET" && input.path.startsWith("/gpu.json?")) {
        if (started.sequence < gpuSequence) return;
        gpuSequence = started.sequence;
        gpu = { path: input.path, result: { ...result, cachedAt } };
      }
    },
  };
}

// The plugin instance survives navigating between screens. Explicit host keys also prevent
// any reuse across daemon installations. This cache is local to the current client process.
const caches = new Map<string, ReturnType<typeof createDashboardCache>>();

export function dashboardCacheForHost(hostId: string) {
  let cache = caches.get(hostId);
  if (!cache) {
    cache = createDashboardCache();
    caches.set(hostId, cache);
  }
  return cache;
}
