import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const categorySchema = z.enum(["output", "source"]);
export type Category = z.infer<typeof categorySchema>;
export const originSchema = z.enum([
  "user",
  "read",
  "search",
  "write",
  "reference",
  "manual",
  "asset",
  "diagram",
]);
export const materialSchema = z.object({
  id: z.string(),
  category: categorySchema,
  origin: originSchema,
  targetKind: z.enum(["file", "web"]),
  target: z.string(),
  title: z.string(),
  seq: z.number().nullable(),
  timestamp: z.string(),
  snapshot: z.string().optional(),
});
export type Material = z.infer<typeof materialSchema>;

const agentInput = z.object({ agentId: z.string().min(1).max(512) });
export const listRpc = defineRpc({
  name: "materials.list",
  input: agentInput.extend({ refresh: z.boolean().optional() }),
  output: z.object({ items: z.array(materialSchema), updatedAt: z.string() }),
});
export const addRpc = defineRpc({
  name: "materials.add",
  input: agentInput.extend({ category: categorySchema, target: z.string().min(1).max(8192) }),
  output: materialSchema,
});
export const previewRpc = defineRpc({
  name: "materials.preview",
  input: agentInput.extend({ id: z.string() }),
  output: z.object({
    text: z.string().optional(),
    markdown: z.string().optional(),
    dataUri: z.string().optional(),
    message: z.string().optional(),
  }),
});
