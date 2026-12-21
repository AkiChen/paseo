import { request } from "node:http";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { requestInput, storageInput, storageSchema } from "../shared/contracts";

// The service is deliberately pinned to a daemon-local address. The page cannot choose a host.
const origin = "http://127.0.0.1:8765";
const paths = new Map([
  ["/", "GET"],
  ["/gpu.json", "GET"],
  ["/data.json", "POST"],
  ["/runs", "POST"],
  ["/runs/archive", "POST"],
  ["/runs/alias", "POST"],
]);
const maxBytes = 24 * 1024 * 1024;

export function resolveConsoleLink(jobId: string): Promise<{ url: string }> {
  const target = new URL("/runs/console", origin);
  target.searchParams.set("job_id", jobId);
  return new Promise((resolve, reject) => {
    const req = request(target, { timeout: 10_000 }, (res) => {
      res.resume();
      try {
        const url = new URL(res.headers.location ?? "");
        if (
          res.statusCode !== 302 ||
          url.protocol !== "https:" ||
          url.hostname !== "pai.console.aliyun.com"
        ) {
          throw new Error("Unexpected dashboard console link");
        }
        resolve({ url: url.toString() });
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("Console link request timed out")));
    req.end();
  });
}

export function proxyDashboard(input: z.infer<typeof requestInput>) {
  const target = new URL(input.path, origin);
  if (
    !input.path.startsWith("/") ||
    target.origin !== origin ||
    paths.get(target.pathname) !== input.method
  ) {
    throw new Error("Unsupported dashboard request");
  }
  return new Promise<{ status: number; body: string; contentType: string }>((resolve, reject) => {
    const body = input.method === "POST" ? (input.body ?? "{}") : undefined;
    const req = request(
      target,
      {
        method: input.method,
        headers:
          body === undefined
            ? {}
            : { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
        timeout: 45_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > maxBytes) {
            req.destroy(new Error("Dashboard response exceeds 24 MB"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 502,
            body: Buffer.concat(chunks).toString("utf8"),
            contentType: res.headers["content-type"] ?? "text/plain",
          }),
        );
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("Dashboard request timed out")));
    req.end(body);
  });
}

const dir = join(
  process.env.PASEO_HOME ?? join(homedir(), ".paseo"),
  "plugin-data",
  "remote-web-apps",
);
const storageFile = join(dir, "training-dashboard.json");
let writes = Promise.resolve();
const initialStorage = {
  "moravla.dashboard.pinned-metrics": JSON.stringify([
    "training:eta_step_time",
    "gpu:gpu_ofu_percent",
    "training:action_dit_loss",
    "training:val/loss",
  ]),
};

export async function readStorage() {
  try {
    return storageSchema.parse(JSON.parse(await readFile(storageFile, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return initialStorage;
    throw error;
  }
}

export function updateStorage(input: z.infer<typeof storageInput>) {
  const next = writes.then(async () => {
    const values = new Map(Object.entries(await readStorage()));
    if (input.value === null) values.delete(input.key);
    else values.set(input.key, input.value);
    const json = JSON.stringify(Object.fromEntries(values));
    if (Buffer.byteLength(json) > 512_000) throw new Error("Dashboard storage exceeds limit");
    await mkdir(dir, { recursive: true });
    const temporary = join(dir, randomUUID() + ".tmp");
    await writeFile(temporary, json, { mode: 0o600 });
    await rename(temporary, storageFile);
  });
  writes = next.catch(() => {});
  return next;
}
