import { Modal } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { Text, View } from "react-native";
import { asRecord, usePagedQuery, useQuery, type ApiFn } from "../../data/api";
import { Btn, Select, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import type { Audience } from "./logic";

export function useJob<Result extends { id: string; status: string }>(path: string) {
  const { api, toast } = useWorkbench();
  const [job, setJob] = useState<Result | null>(null);
  const pending = Boolean(job && ["pending", "scheduled", "running"].includes(job.status));
  const query = useQuery<Result>(api, pending ? path + "/" + job?.id : null);
  const update = useCallback((data: unknown) => {
    const row = asRecord(data);
    if (typeof row.id !== "string" || !/^[\w-]+$/.test(row.id) || typeof row.status !== "string") {
      toast.error(t("TeamOps.loadFailed"));
      return;
    }
    setJob(row as Result);
  }, [toast]);
  useEffect(() => {
    if (query.data && query.data.id === job?.id) setJob(query.data);
  }, [query.data, job?.id]);
  useEffect(() => {
    if (!pending || query.error || query.data?.id !== job?.id) return;
    const timer = setTimeout(query.refresh, 3000);
    return () => clearTimeout(timer);
  }, [pending, job?.id, query.data, query.error, query.lastUpdated, query.refresh]);
  return { job, pending, update, error: query.error, refresh: query.refresh };
}

const jobLabels: Record<string, string> = {
  pending: "TeamOps.pending", scheduled: "TeamOps.scheduled", running: "AgentDetail.10",
  queued: "TeamOps.scheduled", dispatched: "TeamOps.dispatched", deferred: "TeamOps.pending",
  succeeded: "AgentDetail.6", completed: "AgentDetail.6", failed: "AgentDetail.7",
  cancelled: "AgentDetail.9", timeout: "TeamOps.timeout", expired: "TeamOps.timeout", conflict: "TeamOps.conflict",
};

export function jobLabel(status: string) {
  return t(jobLabels[status] ?? "AgentDetail.57");
}

export function useTeamWrite() {
  const { api, toast } = useWorkbench();
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const pending = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  async function write(input: Parameters<ApiFn>[0], done: (data: unknown) => void) {
    if (!active.current || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await api(input);
      if (!active.current) return;
      if (result.ok) done(result.data);
      else if (result.status === 409) toast.error(t("TeamOps.conflict"));
      else if (result.status === 403) toast.error(t("TeamOps.forbidden"));
      else toast.error(t("TeamOps.failed", { a: result.status }));
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }
  return { busy, write };
}

export function Confirm({ message, onPress, ...button }: Omit<ComponentProps<typeof Btn>, "onPress"> & {
  label: string;
  message: string;
  onPress(): void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const { ui, label, disabled, busy, tone } = button;
  return (
    <>
      <Btn {...button} onPress={() => setOpen(true)} />
      {open ? (
        <Modal title={label} open onOpenChange={next => !pending && setOpen(next)}>
          <Modal.Content>
            <Text style={ui.s.body}>{message}</Text>
            <View style={[ui.s.row, { marginTop: 12, justifyContent: "flex-end", gap: 8 }]}>
              <Btn ui={ui} label={t("AgentDetail.40")} disabled={pending} onPress={() => setOpen(false)} />
              <Btn ui={ui} label={t("TeamOps.confirm")} tone={tone ?? "primary"} disabled={disabled} busy={busy || pending}
                onPress={async () => {
                  if (pending || disabled || busy) return;
                  setPending(true);
                  try {
                    await onPress();
                  } finally {
                    setPending(false);
                    setOpen(false);
                  }
                }} />
            </View>
          </Modal.Content>
        </Modal>
      ) : null}
    </>
  );
}

export type Member = { user_id: string; name: string; role: string };

export function useMembers(enabled = true) {
  const { api, workspaceId, user, scopeKey } = useWorkbench();
  const query = usePagedQuery<Member>(api, enabled && workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { pageSize: 100, autoExhaust: true }, scopeKey, "members");
  const members = query.items.filter(member => member?.user_id && member.role !== "guest");
  const role = members.find(member => member.user_id === user?.id)?.role;
  const isAdmin = role === "owner" || role === "admin";
  return {
    members,
    canManage: (owner?: string | null) => Boolean(user?.id && (owner === user.id || isAdmin)),
    error: query.error,
    refresh: query.refresh,
  };
}

export function AccessPicker({ ui, members, audience, change, selected, select, owner, skill }: {
  ui: Ui;
  members: Member[];
  audience: Audience;
  change(value: Audience): void;
  selected: string[];
  select(ids: string[]): void;
  owner?: string | null;
  skill?: boolean;
}) {
  const available = members.filter(member => member.user_id !== owner && !selected.includes(member.user_id));
  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.s.label}>{skill ? t("TeamOps.visibility") : t("AgentDetail.104")}</Text>
      <Select<Audience> ui={ui} value={audience} onChange={change} searchable={false} options={[
        ...(!skill ? [{ value: "private" as const, label: t("AgentDetail.106") }] : []),
        { value: "workspace", label: t("Nav.47") },
        { value: "members", label: t("TeamOps.members") },
      ]} />
      {audience === "members" ? (
        <>
          <Select ui={ui} value={null} placeholder={t("SquadDetail.5")} onChange={id => select([...selected, id])}
            options={available.map(member => ({ value: member.user_id, label: member.name || t("Execution.11") }))} />
          <View style={[ui.s.row, { gap: 5, flexWrap: "wrap" }]}>
            {selected.map(id => (
              <Btn key={id} ui={ui} icon="X" label={members.find(member => member.user_id === id)?.name || t("Execution.11")}
                onPress={() => select(selected.filter(current => current !== id))} />
            ))}
          </View>
          {selected.length === 0 ? <Text style={ui.s.tiny}>{skill ? t("TeamOps.creatorOnly") : t("TeamOps.chooseMember")}</Text> : null}
        </>
      ) : null}
    </View>
  );
}
