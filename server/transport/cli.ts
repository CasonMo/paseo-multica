import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, isAbsolute } from "node:path";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { localRuntimeRpc, type LocalChange, type LocalInput, type LocalResult } from "../../shared/contracts/local";
import { requestMultica } from "./http";
import { verifyScope } from "./scope";

const commands = {
  version: ["version", "--output", "json"],
  config: ["config", "show"],
  profile: ["user", "profile", "get", "--output", "json"],
  status: ["daemon", "status", "--output", "json"],
  autostart: ["daemon", "autostart", "status", "--output", "json"],
  disk: ["daemon", "disk-usage", "--by-workspace"],
  logs: ["daemon", "logs", "--lines", "50"],
  start: ["daemon", "start", "--no-auto-update", "--no-auto-reload"],
  stop: ["daemon", "stop"],
  restart: ["daemon", "restart", "--no-auto-update", "--no-auto-reload"],
  enable: ["daemon", "autostart", "enable"],
  disable: ["daemon", "autostart", "disable"],
} as const;

const execute = promisify(execFile);
async function run(command: keyof typeof commands) {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH?.split(delimiter).filter(isAbsolute).join(delimiter),
  };
  for (const name of ["HOME", "USER", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "SystemRoot", "TEMP", "TMP", "TMPDIR", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const { stdout } = await execute("multica", commands[command], {
    shell: false, windowsHide: true, encoding: "utf8", cwd: homedir(), env,
    timeout: ["start", "restart", "stop"].includes(command) ? 60_000 : 12_000,
    maxBuffer: 256 * 1024,
  });
  return stdout;
}

const caller = z.object({
  account: z.object({ id: z.string().min(1), service: z.literal(false), permissions: z.array(z.string()) }),
  origin: z.object({
    agentId: z.never().optional(), scheduleId: z.never().optional(),
    transport: z.enum(["local_ipc", "direct", "relay", "hub"]).optional(),
  }),
});

function canManage(context: PluginHandlerContext) {
  const auth = caller.safeParse(context);
  return auth.success && auth.data.account.permissions.includes("daemon.manage");
}

function profileConfig(output: string, baseUrl: string, workspaceId: string) {
  const fields = new Map<string, string>();
  for (const line of output.trimEnd().split(/\r?\n/)) {
    const field = /^([\w ]+):\s+(.*)$/.exec(line);
    if (!field || fields.has(field[1])) return null;
    fields.set(field[1], field[2]);
  }
  if (fields.has("Profile") || fields.get("server_url")?.replace(/\/+$/, "") !== baseUrl ||
      fields.get("workspace_id") !== workspaceId) return null;
  return { updatesDisabled: fields.get("disable_auto_update") === "true" };
}

const healthSchema = z.object({
  status: z.enum(["running", "starting", "stopped"]),
  profile: z.literal("").optional(),
  os: z.literal(process.platform === "win32" ? "windows" : process.platform).optional(),
  server_url: z.string().optional(),
  daemon_id: z.string().min(1).optional(),
  workspaces: z.array(z.object({ id: z.string(), runtimes: z.array(z.string()).nullable() })).nullish(),
  launched_by: z.literal("").optional(),
  profile_lock_held: z.literal(false).optional(),
  port_conflict: z.never().optional(),
});

const autostartSchema = z.object({
  profile: z.literal(""),
  enabled: z.boolean(),
  managed: z.boolean().optional(),
  present: z.boolean().optional(),
  mechanism: z.string(),
});

function diskSummary(output: string) {
  if (/^\(no workspaces\)\r?$/m.test(output)) return { total: "0 B", artifacts: "0 B" };
  const totals = /^Total: (\d+(?:\.\d)? (?:B|[KMGTPE]iB)) across \d+ workspace\(s\); (\d+(?:\.\d)? (?:B|[KMGTPE]iB)) reclaimable as artifacts /m.exec(output);
  if (!totals) throw new Error("err.disk");
  return { total: totals[1], artifacts: totals[2] };
}

function logSummary(output: string) {
  const lines = output.split(/\r?\n/).filter(Boolean).slice(-50);
  return {
    lines: lines.length,
    warnings: lines.filter(line => /^(?:[\d:.]+\s+)?WA?RN\b/.test(line)).length,
    errors: lines.filter(line => /^(?:[\d:.]+\s+)?ERR(?:OR)?\b/.test(line)).length,
  };
}

export function createLocalRuntime(invoke = run, verify = verifyScope, request = requestMultica) {
  let busy = false;
  return async (input: LocalInput, context: PluginHandlerContext): Promise<LocalResult> => {
    if (!canManage(context) || !localRuntimeRpc.input.safeParse(input).success ||
        Object.keys(process.env).some(key => /^MULTICA_(?:TASK_|DAEMON_PORT$|PROFILE$)/.test(key))) {
      return { ok: false, reason: "permission" };
    }
    if (busy) return { ok: false, reason: "busy" };
    busy = true;
    let reason: Extract<LocalResult, { ok: false }>["reason"] = "scope";
    try {
      const scope = await verify(input);
      if (!scope) return { ok: false, reason };
      const { server } = scope;
      reason = "unavailable";
      const { version } = z.object({ version: z.string().regex(/^v?\d{1,5}\.\d{1,5}\.\d{1,5}$/) }).parse(JSON.parse(await invoke("version")));
      reason = "profile";
      const config = profileConfig(await invoke("config"), server.baseUrl, input.workspaceId);
      if (!config || JSON.parse(await invoke("profile"))?.id !== input.userId) return { ok: false, reason };

      async function snapshot() {
        const health = healthSchema.parse(JSON.parse(await invoke("status")));
        if (health.status !== "stopped") {
          if (health.profile !== "" || !health.os || health.server_url !== server.baseUrl) return null;
          if (health.status === "running") {
            const ids = health.workspaces?.find(item => item.id === input.workspaceId)?.runtimes;
            if (!ids?.length || !health.daemon_id) return null;
            const runtimes = await request({
              server, method: "GET", path: "/api/runtimes", query: { owner: "me" }, timeoutMs: 8000,
            });
            if (!runtimes.ok || !Array.isArray(runtimes.data) || !runtimes.data.some(item =>
              item?.owner_id === input.userId && item.workspace_id === input.workspaceId &&
              item.daemon_id === health.daemon_id && ids.includes(item.id),
            )) return null;
          }
        }
        const entry = autostartSchema.parse(JSON.parse(await invoke("autostart")));
        const supported = ["launchd", "windows-run-key", "systemd", "xdg-autostart"].includes(entry.mechanism);
        const autostart = !supported || ((entry.present || entry.enabled) && !entry.managed)
          ? "unavailable" : entry.enabled ? "enabled" : "disabled";
        return { status: health.status, autostart } as const;
      }

      let state = await snapshot();
      if (!state || !await scope.current()) return { ok: false, reason };
      const { action } = input;
      if ("confirmed" in input) {
        const allowed: Record<LocalChange, boolean> = {
          start: state.status === "stopped",
          stop: state.status === "running",
          restart: state.status === "running",
          enable: state.autostart === "disabled" && config.updatesDisabled,
          disable: state.autostart === "enabled",
        };
        if (!allowed[input.action] || state.status === "starting") return { ok: false, reason };
        reason = "failed";
        await invoke(input.action);
        state = await snapshot();
        if (!state) return { ok: false, reason };
      }
      reason = "failed";
      const disk = action === "disk" ? diskSummary(await invoke("disk")) : undefined;
      const logs = action === "logs" ? logSummary(await invoke("logs")) : undefined;
      if (!await scope.current()) return { ok: false, reason: "scope" };
      return localRuntimeRpc.output.parse({ ok: true, version, ...state, ...config, disk, logs });
    } catch {
      return { ok: false, reason };
    } finally {
      busy = false;
    }
  };
}
