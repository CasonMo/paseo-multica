import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const OFFICIAL_BASE_URL = "https://api.multica.ai";
export const OFFICIAL_WEB_URL = "https://multica.ai";

export const serverViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  baseUrl: z.string(),
  workspaceId: z.string().nullable(),
  workspaceSlug: z.string().nullable(),
  tokenConfigured: z.boolean(),
  tokenMasked: z.string(),
  isOfficial: z.boolean(),
  updatedAt: z.string(),
});
export type ServerView = z.infer<typeof serverViewSchema>;

export const uiDensitySchema = z.enum(["default", "compact", "dense"]);
export type UiDensity = z.infer<typeof uiDensitySchema>;

export const connectionsViewSchema = z.object({
  activeServerId: z.string().nullable(),
  servers: z.array(serverViewSchema),
  allowInternal: z.boolean(),
  coCreateDismissed: z.boolean(),
  hideUnassigned: z.boolean(),
  hideCardProject: z.boolean(),
  hideNewButton: z.boolean(),
  issuePopup: z.boolean(),
  priorityDots: z.boolean(),
  mcpAuthorAsAgent: z.boolean(),
  hideMcpAvatar: z.boolean(),
  uiDensity: uiDensitySchema,
  titleLines: z.number().int().min(0).max(20),
  storePath: z.string(),
});
export type ConnectionsView = z.infer<typeof connectionsViewSchema>;

export const saveConnectionInput = z.object({
  id: z.string().optional(),
  name: z.string(),
  baseUrl: z.string(),
  token: z.string().optional(),
  workspaceId: z.string().nullable().optional(),
});
export type SaveConnectionInput = z.infer<typeof saveConnectionInput>;

export const connectionTestInput = z.object({
  baseUrl: z.string().optional(),
  token: z.string().optional(),
  id: z.string().optional(),
  workspaceId: z.string().optional(),
});

export const remoteUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  avatar_url: z.string().nullable().optional(),
});
export type RemoteUser = z.infer<typeof remoteUserSchema>;

export const remoteWorkspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  issue_prefix: z.string().optional(),
  description: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
});
export type RemoteWorkspace = z.infer<typeof remoteWorkspaceSchema>;

export const connectionTestOutput = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  user: remoteUserSchema.nullable().optional(),
  workspaces: z.array(remoteWorkspaceSchema).optional(),
});
export type ConnectionTestOutput = z.infer<typeof connectionTestOutput>;

const jsonValue: z.ZodType<unknown> = z.unknown();

export const apiRequestInput = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string(),
  query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  body: jsonValue.optional(),
  serverId: z.string().optional(),
  workspaceId: z.string().nullable().optional(),
  allowInternal: z.boolean().optional(),
});

export const apiRequestOutput = z.object({
  ok: z.boolean(),
  status: z.number(),
  data: jsonValue.optional(),
  error: z.string().optional(),
  code: z.string().optional(),
  durationMs: z.number(),
});
export type ApiRequestOutput = z.infer<typeof apiRequestOutput>;

export const remoteAttachmentSchema = z.object({
  id: z.string(),
  filename: z.string(),
  url: z.string().nullable().optional(),
  downloadUrl: z.string().nullable().optional(),
  markdownUrl: z.string().nullable().optional(),
});
export type RemoteAttachment = z.infer<typeof remoteAttachmentSchema>;

export const attachmentUploadRpc = defineRpc({
  name: "multica.upload_attachment",
  input: z.object({
    filename: z.string().min(1).max(255),
    contentType: z.string().min(1).max(200),
    dataBase64: z.string().min(1).max(14_000_000),
    serverId: z.string().optional(),
    workspaceId: z.string().nullable().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    status: z.number(),
    attachment: remoteAttachmentSchema.nullable().optional(),
    error: z.string().optional(),
    code: z.string().optional(),
  }),
});

export const connectionsListRpc = defineRpc({
  name: "connections.list",
  input: z.object({}),
  output: connectionsViewSchema,
});

export const connectionsSaveRpc = defineRpc({
  name: "connections.save",
  input: saveConnectionInput,
  output: connectionsViewSchema,
});

export const connectionsRemoveRpc = defineRpc({
  name: "connections.remove",
  input: z.object({ id: z.string() }),
  output: connectionsViewSchema,
});

export const connectionsActivateRpc = defineRpc({
  name: "connections.activate",
  input: z.object({ id: z.string() }),
  output: connectionsViewSchema,
});

export const connectionsTestRpc = defineRpc({
  name: "connections.test",
  input: connectionTestInput,
  output: connectionTestOutput,
});

export const workspaceSelectRpc = defineRpc({
  name: "connections.select_workspace",
  input: z.object({ serverId: z.string(), workspaceId: z.string().nullable() }),
  output: connectionsViewSchema,
});

export const preferencesSaveRpc = defineRpc({
  name: "connections.preferences",
  input: z.object({
    allowInternal: z.boolean().optional(),
    coCreateDismissed: z.boolean().optional(),
    hideUnassigned: z.boolean().optional(),
    hideCardProject: z.boolean().optional(),
    hideNewButton: z.boolean().optional(),
    issuePopup: z.boolean().optional(),
    priorityDots: z.boolean().optional(),
    mcpAuthorAsAgent: z.boolean().optional(),
    hideMcpAvatar: z.boolean().optional(),
    uiDensity: uiDensitySchema.optional(),
    titleLines: z.number().int().min(0).max(20).optional(),
  }),
  output: connectionsViewSchema,
});

export const issueCommentCountsRpc = defineRpc({
  name: "workbench.issue_comment_counts",
  input: z.object({
    issueIds: z.array(z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/)).max(200),
    serverId: z.string().optional(),
    workspaceId: z.string().optional(),
  }),
  output: z.object({ counts: z.record(z.string(), z.number().int().nonnegative()) }),
});

export const bootstrapRpc = defineRpc({
  name: "workbench.bootstrap",
  input: z.object({ serverId: z.string().optional() }),
  output: z.object({
    server: serverViewSchema.nullable(),
    user: remoteUserSchema.nullable(),
    workspaces: z.array(remoteWorkspaceSchema),
    error: z.string().nullable(),
    fetchedAt: z.string(),
  }),
});

export const apiRequestRpc = defineRpc({
  name: "multica.request",
  input: apiRequestInput,
  output: apiRequestOutput,
});

export const inboxBadgeRpc = defineRpc({
  name: "workbench.inbox_badge",
  input: z.object({}),
  output: z.object({
    count: z.number(),
    serverId: z.string().nullable(),
    workspaceId: z.string().nullable(),
    error: z.string().nullable(),
    fetchedAt: z.string(),
  }),
});

export const issueInsightsRpc = defineRpc({
  name: "workbench.issue_insights",
  input: z.object({
    issueId: z.string(),
    serverId: z.string().optional(),
    workspaceId: z.string().optional(),
  }),
  output: z.object({
    runs: z.array(z.record(z.string(), z.unknown())),
    usage: z.record(z.string(), z.unknown()),
    timeline: z.array(z.record(z.string(), z.unknown())),
    comments: z.array(z.record(z.string(), z.unknown())),
    failed: z.object({
      runs: z.boolean(),
      usage: z.boolean(),
      timeline: z.boolean(),
      comments: z.boolean(),
    }),
    error: z.string().nullable(),
  }),
});

export const taskLogRpc = defineRpc({
  name: "workbench.task_log",
  input: z.object({
    taskId: z.string(),
    serverId: z.string().optional(),
    workspaceId: z.string().optional(),
  }),
  output: z.object({
    messages: z.array(z.record(z.string(), z.unknown())),
    error: z.string().nullable(),
  }),
});
