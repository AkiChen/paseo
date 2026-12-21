import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const storageSchema = z.record(z.string().max(1024), z.string().max(65536));
export const openDashboard = defineRpc({
  name: "dashboard.open",
  input: z.object({}),
  output: z.object({ title: z.string(), html: z.string(), storage: storageSchema }),
});
export const requestInput = z.object({
  path: z.string().max(8192),
  method: z.enum(["GET", "POST"]),
  body: z.string().max(512_000).optional(),
});
export const dashboardRequest = defineRpc({
  name: "dashboard.request",
  input: requestInput,
  output: z.object({ status: z.number().int(), body: z.string(), contentType: z.string() }),
});
export const storageInput = z.object({
  key: z.string().max(1024),
  value: z.string().max(65536).nullable(),
});
export const setStorage = defineRpc({
  name: "dashboard.storage",
  input: storageInput,
  output: z.object({ ok: z.boolean() }),
});
export const consoleLink = defineRpc({
  name: "dashboard.console-link",
  input: z.object({ jobId: z.string().regex(/^dlc[a-z0-9]{8,40}$/) }),
  output: z.object({ url: z.string().url() }),
});

