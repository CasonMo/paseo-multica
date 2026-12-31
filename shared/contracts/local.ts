import { defineRpc, type RpcInput, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";
import { transportScope } from "./live";

const local = transportScope.extend({
  connectionVersion: z.string().min(1).max(64),
  optIn: z.literal(true),
});
const change = z.enum(["start", "stop", "restart", "enable", "disable"]);
const size = z.string().max(24).regex(/^\d+(?:\.\d)? (?:B|[KMGTPE]iB)$/);
const count = z.int().min(0).max(50);

const definition = {
  name: "multica.local_runtime",
  permissions: ["daemon.manage"] as const,
  input: z.union([
    local.extend({ action: z.enum(["status", "disk", "logs"]) }),
    local.extend({ action: change, confirmed: z.literal(true) }),
  ]),
  output: z.discriminatedUnion("ok", [
    z.strictObject({
      ok: z.literal(false),
      reason: z.enum(["permission", "scope", "unavailable", "profile", "busy", "failed"]),
    }),
    z.strictObject({
      ok: z.literal(true),
      version: z.string().regex(/^v?\d{1,5}\.\d{1,5}\.\d{1,5}$/),
      status: z.enum(["running", "starting", "stopped"]),
      autostart: z.enum(["enabled", "disabled", "unavailable"]),
      updatesDisabled: z.boolean(),
      disk: z.strictObject({ total: size, artifacts: size }).optional(),
      logs: z.strictObject({ lines: count, warnings: count, errors: count }).optional(),
    }),
  ]),
};

export const localRuntimeRpc = defineRpc(definition);
export type LocalInput = RpcInput<typeof localRuntimeRpc>;
export type LocalResult = RpcOutput<typeof localRuntimeRpc>;
export type LocalChange = z.infer<typeof change>;
