import type { LiveInput } from "../../shared/contracts/live";
import { probeConnection } from "./http";
import { resolveServer } from "../connections/store";

export async function verifyScope(
  input: LiveInput & { connectionVersion?: string },
  lookup = resolveServer,
  probe = probeConnection,
) {
  const server = await lookup(input.serverId).catch(() => null);
  if (!server?.token || server.id !== input.serverId || server.workspaceId !== input.workspaceId ||
      (input.connectionVersion !== undefined && input.connectionVersion !== server.updatedAt)) return null;
  const url = new URL(server.baseUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;

  const current = async () => {
    const latest = await lookup(input.serverId).catch(() => null);
    return latest?.id === server.id && latest.updatedAt === server.updatedAt &&
      latest.workspaceId === server.workspaceId && latest.baseUrl === server.baseUrl && latest.token === server.token;
  };
  const result = await probe(server);
  if (!result.ok) throw new Error("err.connect_failed");
  if (result.user?.id !== input.userId || !result.workspaces?.some(item => item.id === input.workspaceId)) return null;
  return await current() ? { server, current } : null;
}
