import { basename } from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { extractMaterials, makeMaterial, mergeMaterials } from "./extract";
import { saveInlineDiagrams } from "./diagrams";
import {
  indexDirectory,
  readIndex,
  savedAssets,
  snapshotOutput,
  writeIndex,
  type StoredIndex,
} from "./store";
import type { Category, Material } from "../shared/contracts";

type AgentRef = ReturnType<PluginHandlerContext["paseo"]["agents"]["ref"]>;
type Page = Awaited<ReturnType<AgentRef["timeline"]["refetch"]>>;
const PAGE_SIZE = 200;
const EXTRACTOR_VERSION = 3;
const queues = new Map<string, Promise<unknown>>();

function serialize<T>(agentId: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(agentId) ?? Promise.resolve())
    .catch(() => undefined)
    .then(work);
  queues.set(agentId, next);
  const release = () => {
    if (queues.get(agentId) === next) queues.delete(agentId);
  };
  void next.then(release, release);
  return next;
}

function assertPage(page: Page) {
  if (page.error) throw new Error(page.error);
  if (page.projection !== "projected" || page.gap)
    throw new Error("Conversation history is unavailable; refresh to retry.");
}

async function agentDirectory(ref: AgentRef, page?: Page) {
  const cwd = page?.agent?.cwd ?? ref.cwd ?? (await ref.refresh())?.agent.cwd;
  if (!cwd) throw new Error("The conversation directory is unavailable.");
  return cwd;
}

async function collectPage(index: Map<string, Material>, directory: string, cwd: string, page: Page) {
  for (const entry of page.entries) {
    mergeMaterials(index, extractMaterials(cwd, entry));
    mergeMaterials(index, await saveInlineDiagrams(directory, cwd, entry));
  }
}

async function rebuild(ref: AgentRef, directory: string, cwd: string, tail: Page) {
  const index = new Map<string, Material>();
  const retirements: NonNullable<Page["retirements"]> = [];
  let page = tail;
  for (;;) {
    assertPage(page);
    if (page.epoch !== tail.epoch || page.staleCursor || page.reset)
      throw new Error("Conversation history changed during indexing.");
    retirements.push(...(page.retirements ?? []));
    await collectPage(index, directory, cwd, page);
    if (!page.hasOlder) break;
    if (!page.startCursor) throw new Error("Older history has no cursor.");
    const cursor = page.startCursor;
    page = await ref.timeline.refetch({
      direction: "before",
      cursor,
      limit: PAGE_SIZE,
      projection: "projected",
    });
    if (page.hasOlder && page.startCursor?.seq === cursor.seq)
      throw new Error("History pagination did not advance.");
  }
  for (const [id, material] of index) {
    if (
      material.seq !== null &&
      retirements.some(
        (r) => material.seq! >= r.retireFromSeq && material.seq! < r.seq
      )
    )
      index.delete(id);
  }
  return index;
}

async function incremental(
  ref: AgentRef,
  directory: string,
  cwd: string,
  tail: Page,
  previous: StoredIndex
) {
  if (
    previous.extractorVersion !== EXTRACTOR_VERSION ||
    !previous.cursor ||
    previous.epoch !== tail.epoch ||
    tail.reset ||
    tail.retirements?.length
  )
    return null;
  const index = new Map(
    previous.items
      .filter((item) => item.origin !== "asset")
      .map((item) => [item.id, item])
  );
  let cursor = previous.cursor;
  for (;;) {
    const page = await ref.timeline.refetch({
      direction: "after",
      cursor,
      limit: PAGE_SIZE,
      projection: "projected",
    });
    if (
      page.reset ||
      page.staleCursor ||
      page.gap ||
      page.epoch !== tail.epoch ||
      page.retirements?.length
    )
      return null;
    assertPage(page);
    await collectPage(index, directory, cwd, page);
    if (!page.hasNewer) break;
    if (!page.endCursor || page.endCursor.seq === cursor.seq)
      throw new Error("History pagination did not advance.");
    cursor = page.endCursor;
  }
  await collectPage(index, directory, cwd, tail);
  return index;
}

async function scan(
  agentId: string,
  context: PluginHandlerContext,
  capture: boolean
) {
  const directory = indexDirectory(agentId);
  const previous = await readIndex(directory);
  const ref = context.paseo.agents.ref(agentId);
  const tail = await ref.timeline.refetch({
    direction: "tail",
    limit: PAGE_SIZE,
    projection: "projected",
  });
  assertPage(tail);
  const cwd = await agentDirectory(ref, tail);
  const index =
    (await incremental(ref, directory, cwd, tail, previous)) ??
    (await rebuild(ref, directory, cwd, tail));
  const previousRows = new Map(previous.items.map((item) => [item.id, item]));
  for (const [id, item] of index) {
    const old = previousRows.get(id);
    if (old?.snapshot && old.seq === item.seq && previous.epoch === tail.epoch)
      index.set(id, { ...item, snapshot: old.snapshot });
  }
  if (capture) {
    const tailSequences = new Set(tail.entries.map((entry) => entry.seqStart));
    const recentWrites = [...index.values()]
      .filter(
        (item) =>
          item.origin === "write" &&
          item.seq !== null &&
          tailSequences.has(item.seq)
      )
      .sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0))
      .slice(0, 16);
    for (const item of recentWrites) {
      if (!item.snapshot)
        index.set(item.id, await snapshotOutput(directory, cwd, item));
    }
  }
  for (const asset of await savedAssets(agentId)) {
    const material = makeMaterial(
      cwd,
      asset.sourcePath,
      "output",
      "asset",
      null,
      asset.createdAt,
      asset.title
    );
    if (material) {
      const old = index.get(material.id);
      index.set(material.id, {
        ...material,
        seq: old?.seq ?? null,
        snapshot: asset.snapshot ?? old?.snapshot,
      });
    }
  }
  const result: StoredIndex = {
    epoch: tail.epoch,
    extractorVersion: EXTRACTOR_VERSION,
    cursor: tail.endCursor,
    items: [...index.values()],
    manual: previous.manual,
    updatedAt: new Date().toISOString(),
  };
  await writeIndex(directory, result);
  return result;
}

export function refreshAgent(
  agentId: string,
  context: PluginHandlerContext,
  capture = false
) {
  return serialize(agentId, () => scan(agentId, context, capture));
}

export function listMaterials(
  agentId: string,
  refresh: boolean,
  context: PluginHandlerContext
) {
  return serialize(agentId, async () => {
    const directory = indexDirectory(agentId);
    let index = await readIndex(directory);
    if (
      refresh ||
      index.extractorVersion !== EXTRACTOR_VERSION ||
      !index.updatedAt ||
      Date.now() - Date.parse(index.updatedAt) > 30_000
    ) {
      index = await scan(agentId, context, false);
    }
    const combined = new Map(index.items.map((item) => [item.id, item]));
    for (const item of index.manual) combined.set(item.id, item);
    const outputTargets = new Set(
      [...combined.values()]
        .filter((item) => item.category === "output")
        .map((item) => item.target)
    );
    const references = new Map(
      [...combined.values()]
        .filter(
          (item) => item.category === "source" && item.origin === "reference"
        )
        .map((item) => [item.target, item])
    );
    return {
      items: [...combined.values()]
        .filter(
          (item) =>
            item.category !== "source" ||
            item.origin !== "reference" ||
            !outputTargets.has(item.target)
        )
        .map((item) => {
          const reference = references.get(item.target);
          if (
            item.category === "output" &&
            item.origin === "write" &&
            reference &&
            item.title === basename(item.target.replaceAll("\\", "/"))
          ) {
            return { ...item, title: reference.title };
          }
          return item;
        })
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
      updatedAt: index.updatedAt,
    };
  });
}

export function addMaterial(
  agentId: string,
  category: Category,
  target: string,
  context: PluginHandlerContext
) {
  return serialize(agentId, async () => {
    const directory = indexDirectory(agentId);
    const cwd = await agentDirectory(context.paseo.agents.ref(agentId));
    const item = makeMaterial(
      cwd,
      target,
      category,
      "manual",
      null,
      new Date().toISOString()
    );
    if (!item) throw new Error("Enter a file path or an HTTP(S) URL.");
    const material = await snapshotOutput(directory, cwd, item);
    const index = await readIndex(directory);
    index.manual = [
      ...index.manual.filter((item) => item.id !== material.id),
      material,
    ];
    await writeIndex(directory, index);
    return material;
  });
}
