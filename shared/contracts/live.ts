import { defineSubscription, type SubscriptionEvent, type SubscriptionInput } from "@getpaseo/plugin";
import { z } from "zod";

const identifier = z.string().max(128).regex(/^(?!mul_)[a-zA-Z0-9_-]+$/);

export const transportScope = z.strictObject({
  serverId: identifier,
  workspaceId: identifier,
  userId: identifier,
});

export const multicaEvents = defineSubscription({
  name: "multica.events",
  input: transportScope.extend({ connectionVersion: z.string().min(1).max(64).optional(), taskId: identifier.optional() }),
  event: z.strictObject({
    type: z.enum(["connected", "offline", "invalidate"]),
    resource: z.enum([
      "issues", "issue-statuses", "issue-views", "issue-view-preferences", "issue-workflows",
      "inbox", "agents", "tasks", "runtimes", "chat", "projects", "labels", "properties",
      "docs", "doc-folders", "autopilots", "squads", "skills", "workspaces", "invitations",
      "pins", "me", "issue-wakeups", "integrations",
    ]).optional(),
    id: identifier.optional(),
  }),
});

export type LiveInput = SubscriptionInput<typeof multicaEvents>;
export type LiveEvent = SubscriptionEvent<typeof multicaEvents>;
