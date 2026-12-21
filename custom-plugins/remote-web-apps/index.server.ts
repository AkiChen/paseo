import type { PluginServerContext } from "@getpaseo/plugin/server";
import { consoleLink, dashboardRequest, openDashboard, setStorage } from "./shared/contracts";
import { proxyDashboard, readStorage, resolveConsoleLink, updateStorage } from "./server/dashboard";

export default function contribute(server: PluginServerContext) {
  server.handle(openDashboard, async () => {
    const response = await proxyDashboard({ path: "/", method: "GET" });
    if (response.status !== 200 || !response.contentType.includes("text/html"))
      throw new Error("训练指标网页暂不可用");
    return { title: "训练指标对比", html: response.body, storage: await readStorage() };
  });
  server.handle(dashboardRequest, proxyDashboard);
  server.handle(consoleLink, ({ jobId }) => resolveConsoleLink(jobId));
  server.handle(setStorage, async (input) => {
    await updateStorage(input);
    return { ok: true };
  });
  return () => {};
}
