import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { ApiFn } from "../../data/api";
import { Btn, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";

interface Action {
  request: Parameters<ApiFn>[0];
  confirm?: { label: string; message: string };
  success?: string;
  done?(data: unknown): void;
}

export function useAction(ui: Ui) {
  const { api, toast } = useWorkbench();
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const execute = async (action: Action) => {
    if (busy) return;
    setBusy(true);
    const result = await api(action.request);
    if (!mounted.current) return;
    setBusy(false);
    setPending(null);
    if (!result.ok) return toast.error(result.error ?? t("Automation.13"));
    if (action.success) toast.show(action.success, { variant: "success" });
    action.done?.(result.data);
  };
  const run = (action: Action) => {
    if (busy || pending) return;
    if (action.confirm) setPending(action);
    else void execute(action);
  };
  const dialog = pending?.confirm ? (
    <Modal open title={pending.confirm.label}
      icon={<Icon name="TriangleAlert" size={16} color={ui.c.danger} />}
      onOpenChange={open => { if (!open && !busy) setPending(null); }}>
      <Modal.Content>
        <View style={ui.s.gap12}>
          <Text style={ui.s.body}>{pending.confirm.message}</Text>
          <View style={[ui.s.row, ui.s.gap8, { justifyContent: "flex-end", flexWrap: "wrap" }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={() => setPending(null)} />
            <Btn ui={ui} label={pending.confirm.label} tone="danger" busy={busy} onPress={() => void execute(pending)} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  ) : null;
  return { busy, run, dialog };
}
