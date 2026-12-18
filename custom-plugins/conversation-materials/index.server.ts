import type { PluginServerContext } from "@getpaseo/plugin/server";
import { addRpc, listRpc, previewRpc } from "./shared/contracts";
import { addMaterial, listMaterials, refreshAgent } from "./server/indexer";
import { indexDirectory, previewMaterial, readIndex } from "./server/store";

export default function contribute(server: PluginServerContext) {
  server.handle(listRpc, ({ agentId, refresh }, context) =>
    listMaterials(agentId, Boolean(refresh), context),
  );
  server.handle(addRpc, ({ agentId, category, target }, context) =>
    addMaterial(agentId, category, target, context),
  );
  server.handle(previewRpc, async ({ agentId, id }) => {
    const index = await readIndex(indexDirectory(agentId));
    const item =
      index.manual.find((row) => row.id === id) ?? index.items.find((row) => row.id === id);
    if (!item) throw new Error("Material is not recorded in this conversation.");
    return previewMaterial(item);
  });
  server.addHook("agent.turn.after", async ({ agent }, context) => {
    try {
      await refreshAgent(agent.id, context, true);
    } catch (error) {
      console.warn("[conversation-materials] Index refresh failed", String(error));
    }
  });
  return () => {};
}
