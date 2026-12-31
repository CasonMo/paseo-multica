import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  apiRequestRpc,
  attachmentUploadRpc,
  bootstrapRpc,
  capabilitiesRpc,
  connectionsActivateRpc,
  connectionsListRpc,
  connectionsRemoveRpc,
  connectionsSaveRpc,
  connectionsTestRpc,
  docCollaborationRpc,
  inboxBadgeRpc,
  issueCommentCountsRpc,
  issueInsightsRpc,
  preferencesSaveRpc,
  taskLogRpc,
  workspaceSelectRpc,
} from "./shared/contracts/rpc";
import { multicaEvents } from "./shared/contracts/live";
import { localRuntimeRpc } from "./shared/contracts/local";
import { createHandlers } from "./server/handlers/rpc";
import { createLocalRuntime } from "./server/transport/cli";
import { createRealtime } from "./server/transport/realtime";

export default function contribute(server: PluginServerContext) {
  const handlers = createHandlers();
  const realtime = createRealtime();
  server.handle(connectionsListRpc, handlers.list);
  server.handle(connectionsSaveRpc, handlers.save);
  server.handle(connectionsRemoveRpc, handlers.remove);
  server.handle(connectionsActivateRpc, handlers.activate);
  server.handle(connectionsTestRpc, handlers.test);
  server.handle(workspaceSelectRpc, handlers.selectWorkspace);
  server.handle(preferencesSaveRpc, handlers.preferences);
  server.handle(bootstrapRpc, handlers.bootstrap);
  server.handle(capabilitiesRpc, handlers.capabilities);
  server.handle(docCollaborationRpc, handlers.docCollaboration);
  server.handle(apiRequestRpc, handlers.request);
  server.handle(attachmentUploadRpc, handlers.uploadAttachment);
  server.handle(inboxBadgeRpc, handlers.inboxBadge);
  server.handle(issueCommentCountsRpc, handlers.issueCommentCounts);
  server.handle(issueInsightsRpc, handlers.issueInsights);
  server.handle(taskLogRpc, handlers.taskLog);
  server.handle(multicaEvents, realtime.subscribe);
  server.handle(localRuntimeRpc, createLocalRuntime());
  return realtime.dispose;
}
