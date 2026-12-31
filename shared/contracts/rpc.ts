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
  allowInternal: z.boolean(),
  updatedAt: z.string(),
});
export type ServerView = z.infer<typeof serverViewSchema>;

export const connectionsViewSchema = z.object({
  activeServerId: z.string().nullable(),
  servers: z.array(serverViewSchema),
  allowInternal: z.boolean(),
  coCreateDismissed: z.boolean(),
  storePath: z.string(),
});
export type ConnectionsView = z.infer<typeof connectionsViewSchema>;

export const saveConnectionInput = z.object({
  connectionVersion: z.string().min(1).max(64).optional(),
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

export const sessionScope = z.object({
  serverId: z.string().min(1).max(256),
  workspaceId: z.string().min(1).max(256),
  userId: z.string().min(1).max(256),
  connectionVersion: z.string().min(1).max(64),
});
export type SessionScope = z.infer<typeof sessionScope>;

const requestScope = {
  ...sessionScope.partial().shape,
  workspaceId: sessionScope.shape.workspaceId.nullable().optional(),
};

export const capabilitiesRpc = defineRpc({
  name: "workbench.capabilities",
  input: z.object(requestScope),
  output: z.object({
    available: z.boolean(),
    version: z.string().nullable(),
    features: z.record(z.string(), z.boolean()),
  }),
});

export const docCollaborationRpc = defineRpc({
  name: "workbench.doc_collaboration",
  input: sessionScope.extend({ docId: z.string().regex(/^[\w-]{1,128}$/), confirmed: z.literal(true) }),
  output: z.enum(["enabled", "disabled", "too_large", "denied", "unavailable", "unknown"]),
});

export const apiRequestInput = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string().min(1).max(2000),
  query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  body: jsonValue.optional(),
  ...requestScope,
}).refine(input => input.method === "GET" || sessionScope.safeParse(input).success, "err.scope");

export const apiRequestOutput = z.object({
  ok: z.boolean(),
  status: z.number(),
  data: jsonValue.optional(),
  error: z.string().optional(),
  code: z.string().optional(),
  durationMs: z.number(),
  nextCursor: z.string().max(4096).optional(),
  commentsTruncated: z.boolean().optional(),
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
    ...sessionScope.shape,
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
  input: z.object({ serverId: z.string(), workspaceId: z.string().nullable(), connectionVersion: requestScope.connectionVersion }),
  output: connectionsViewSchema,
});

export const preferencesSaveRpc = defineRpc({
  name: "connections.preferences",
  input: z.object({
    serverId: requestScope.serverId,
    connectionVersion: requestScope.connectionVersion,
    allowInternal: z.boolean().optional(),
    coCreateDismissed: z.boolean().optional(),
  }),
  output: connectionsViewSchema,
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

export const issueCommentCountsRpc = defineRpc({
  name: "workbench.issue_comment_counts",
  input: sessionScope.extend({ issueIds: z.array(z.string().regex(/^[\w-]{1,256}$/)).min(1).max(4) }),
  output: z.record(z.string(), z.number().int().nonnegative()),
});

export const issueInsightsRpc = defineRpc({
  name: "workbench.issue_insights",
  input: z.object({ ...requestScope, issueId: z.string().regex(/^[\w-]{1,256}$/) }),
  output: z.object({
    runs: z.array(z.record(z.string(), z.unknown())),
    usage: z.record(z.string(), z.unknown()),
    timeline: z.array(z.record(z.string(), z.unknown())),
    comments: z.array(z.record(z.string(), z.unknown())),
    commentTotal: z.number().int().nonnegative().nullable(),
    error: z.string().nullable(),
  }),
});

export const taskLogRpc = defineRpc({
  name: "workbench.task_log",
  input: z.object({ ...requestScope, taskId: z.string().regex(/^[\w-]{1,256}$/) }),
  output: z.object({
    messages: z.array(z.record(z.string(), z.unknown())),
    error: z.string().nullable(),
  }),
});
