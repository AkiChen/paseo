import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, isAbsolute, join, relative } from "node:path";
import { z } from "zod";
import { materialSchema, type Material } from "../shared/contracts";

const cursorSchema = z.object({ epoch: z.string(), seq: z.number() });
export const indexSchema = z.object({
  epoch: z.string().optional(),
  extractorVersion: z.number().int().optional(),
  cursor: cursorSchema.nullable(),
  updatedAt: z.string(),
  items: z.array(materialSchema),
  manual: z.array(materialSchema),
});
export type StoredIndex = z.infer<typeof indexSchema>;
const home = process.env.PASEO_HOME ?? join(homedir(), ".paseo");
export const materialsRoot = join(home, "plugin-data", "conversation-materials");
export const assetsRoot = join(home, "plugin-data", "assets");
export const emptyIndex = (): StoredIndex => ({
  cursor: null,
  updatedAt: "",
  items: [],
  manual: [],
});
const MAX_PREVIEW = 8 * 1024 * 1024;
const snapshotExtensions = new Set([
  ".md",
  ".txt",
  ".csv",
  ".tsv",
  ".html",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".docx",
  ".xlsx",
  ".pptx",
]);
const images: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};
const markdownExtensions = new Set([".md", ".markdown", ".mdown", ".mkd"]);
const textExtensions = new Set([
  ...markdownExtensions,
  ".txt",
  ".csv",
  ".tsv",
  ".html",
  ".json",
  ".yaml",
  ".yml",
  ".xml",
  ".svg",
  ".py",
  ".ts",
  ".tsx",
  ".js",
  ".log",
  ".sh",
  ".toml",
]);

export function indexDirectory(agentId: string, root = materialsRoot) {
  return join(root, createHash("sha256").update(agentId).digest("hex"));
}

export async function readIndex(directory: string): Promise<StoredIndex> {
  try {
    return indexSchema.parse(JSON.parse(await readFile(join(directory, "index.json"), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyIndex();
    throw error;
  }
}

// Assets uses serialized, atomic index writes. Keep the same durability for each conversation.
export async function writeIndex(directory: string, index: StoredIndex) {
  await mkdir(directory, { recursive: true });
  const temp = join(directory, `index.${randomUUID()}.tmp`);
  await writeFile(temp, JSON.stringify(index, null, 2), { mode: 0o600 });
  await rename(temp, join(directory, "index.json"));
}

function inside(base: string, candidate: string) {
  const rel = relative(base, candidate);
  return (
    rel !== ".." &&
    !rel.startsWith(".." + (process.platform === "win32" ? "\\" : "/")) &&
    !isAbsolute(rel)
  );
}

async function boundedRead(path: string, max: number) {
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > max) return null;
    const buffer = Buffer.alloc(max + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const read = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (read.bytesRead === 0) break;
      offset += read.bytesRead;
    }
    return offset > max ? null : buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

// A content-addressed copy makes small deliverables independent of later edits, as in Assets.
export async function snapshotOutput(directory: string, cwd: string, material: Material) {
  if (material.targetKind !== "file" || material.category !== "output") return material;
  const ext = extname(material.target).toLowerCase();
  if (!snapshotExtensions.has(ext)) return material;
  try {
    const source = await realpath(material.target);
    if (!inside(await realpath(cwd), source)) return material;
    const data = await boundedRead(source, MAX_PREVIEW);
    if (!data) return material;
    const snapshots = join(directory, "snapshots");
    const file = join(snapshots, createHash("sha256").update(data).digest("hex") + ext);
    await mkdir(snapshots, { recursive: true });
    await writeFile(file, data, { flag: "wx", mode: 0o600 }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      },
    );
    return { ...material, snapshot: file };
  } catch {
    return material;
  }
}

export async function previewMaterial(material: Material) {
  if (material.targetKind !== "file") return { message: "Open the web source in your browser." };
  const path = material.snapshot ?? material.target;
  try {
    const ext = extname(path).toLowerCase();
    const mime = images[ext];
    if (!mime && !textExtensions.has(ext))
      return { message: "Open the file in the workspace to preview it." };
    const data = await boundedRead(path, mime ? MAX_PREVIEW : 256 * 1024);
    if (!data) return { message: "File is too large for the compact preview." };
    if (
      material.origin === "diagram" ||
      markdownExtensions.has(extname(material.target).toLowerCase())
    )
      return { markdown: data.toString("utf8") };
    return mime
      ? { dataUri: `data:${mime};base64,${data.toString("base64")}` }
      : { text: data.toString("utf8") };
  } catch {
    return { message: "The file is no longer available on this daemon." };
  }
}

const assetsSchema = z.object({
  artifacts: z.array(
    z.object({
      title: z.string(),
      versions: z.array(
        z.object({
          agentId: z.string(),
          path: z.string(),
          sourcePath: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
  ),
});

export async function savedAssets(agentId: string) {
  try {
    const { artifacts } = assetsSchema.parse(
      JSON.parse(await readFile(join(assetsRoot, "index.json"), "utf8")),
    );
    const root = await realpath(assetsRoot);
    const result: {
      title: string;
      sourcePath: string;
      createdAt: string;
      snapshot?: string;
    }[] = [];
    for (const artifact of artifacts) {
      for (const version of artifact.versions) {
        if (version.agentId !== agentId) continue;
        let snapshot: string | undefined;
        try {
          const file = await realpath(version.path);
          if (inside(root, file) && (await stat(file)).isFile()) snapshot = file;
        } catch {
          /* Keep the source reference when the snapshot has been removed. */
        }
        result.push({
          title: artifact.title,
          sourcePath: version.sourcePath,
          createdAt: version.createdAt,
          snapshot,
        });
      }
    }
    return result;
  } catch {
    return [];
  }
}
