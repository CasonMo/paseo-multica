import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import { asRecord } from "../../../data/api";
import { Btn, Field, IconBtn, Tag, type Ui } from "../../../ui/bits";
import { useWorkbench } from "../../../app/context";
import { t } from "../../../i18n/i18n";
import { MarkdownWithHtml } from "../../../ui/MarkdownWithHtml";
import { answerBody, canInvoke, isIssueComment, questionState, type Candidate, type DetailComment, type Question } from "./detail";
import { draftKey, readDraft, updateDraft, useDraft } from "./drafts";
import { useIssueLinkPress } from "./useIssueLinkPress";

type ConfirmDoc = {
  addEventListener(type: string, fn: (event: { key?: string; preventDefault(): void }) => void): void;
  removeEventListener(type: string, fn: (event: { key?: string; preventDefault(): void }) => void): void;
};

type QuestionProps = {
  ui: Ui;
  item: DetailComment;
  issueId: string;
  question: Question;
  agent?: Candidate;
  canManage: boolean;
  onRefresh(): void;
};

export function QuestionCard(props: QuestionProps) {
  const { ui, item } = props;
  const openIssueLink = useIssueLinkPress();
  if (!isIssueComment(item, props.issueId) || item.deleted_at) return null;
  const state = questionState(item);
  if (state === "open") return <OpenQuestion {...props} />;
  return (
    <View style={{ gap: 6, alignItems: "flex-start" }}>
      <Tag ui={ui} label={state === "dismissed" ? t("Detail.dismissed") : t("Detail.answered")} tone={state === "dismissed" ? "muted" : "success"} />
      <MarkdownWithHtml ui={ui} onLinkPress={openIssueLink}>{item.content || props.question.questions.map((entry) => entry.title).join("\n\n")}</MarkdownWithHtml>
    </View>
  );
}

function OpenQuestion({ ui, item, issueId, question, agent, canManage, onRefresh }: QuestionProps) {
  const { api, scopeKey, user, toast } = useWorkbench();
  const openIssueLink = useIssueLinkPress();
  const key = draftKey(scopeKey, issueId, `question:${item.id}`);
  const draft = useDraft(key);
  const { choices = {}, annotations = [], sending } = draft;
  const [confirm, setConfirm] = useState(false);
  const [closed, setClosed] = useState<"answered" | "dismissed" | null>(null);
  const confirmRef = useRef<View | null>(null);
  const permitted = canManage && Boolean(user?.id) && (!agent || canInvoke(agent, user?.id));
  const canAnswer = permitted && !agent?.archived_at && agent?.runtime_bound !== false && agent?.runtime_id !== "";
  const body = answerBody(question, choices, draft.text, annotations);
  useEffect(() => {
    if (!confirm) return;
    const host = confirmRef.current as unknown as { querySelector?: (selector: string) => { focus?(): void } | null } | null;
    host?.querySelector?.('[role="button"]')?.focus?.();
    const doc = (globalThis as { document?: ConfirmDoc }).document;
    if (!doc) return;
    const onKey = (event: { key?: string; preventDefault(): void }) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setConfirm(false);
      }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [confirm]);

  const submit = async (dismiss: boolean) => {
    if (!isIssueComment(item, issueId) || item.deleted_at || questionState(item) !== "open") return;
    if (closed || readDraft(key).sending || !permitted || (dismiss ? !confirm : !body || !canAnswer)) return;
    updateDraft(key, { sending: true });
    const result = await api({
      method: "POST",
      path: `/api/comments/${item.id}/${dismiss ? "question-dismiss" : "question-answer"}`,
      ...(!dismiss && body ? { body } : {}),
    });
    setConfirm(false);
    const response = asRecord(result.data);
    if (result.ok) {
      updateDraft(key, null);
      setClosed(dismiss ? "dismissed" : "answered");
      if (!dismiss && response.agent_started === false) toast.show(t("Detail.noStart"));
      else toast.show(dismiss ? t("Detail.dismissed") : t("Detail.answered"), { variant: "success" });
    } else {
      updateDraft(key, { sending: false });
      if (result.status === 409) {
        const latest = questionState(asRecord(response.question));
        if (latest !== "open") setClosed(latest);
        onRefresh();
      }
      toast.error(result.error ?? t("Chat.2"));
    }
  };

  if (closed) return <Text style={ui.s.muted}>{closed === "dismissed" ? t("Detail.dismissed") : t("Detail.answered")}</Text>;
  return (
    <View style={[ui.s.panel, { padding: 12, gap: 12, borderColor: ui.c.brand }]}>
      <Text style={ui.s.sectionHead}>{t("Detail.question")}</Text>
      {question.text ? <MarkdownWithHtml ui={ui} onLinkPress={openIssueLink}>{question.text}</MarkdownWithHtml> : null}
      {question.questions.map((entry) => {
        const multiple = entry.type === "multiple";
        const choice = Object.hasOwn(choices, entry.id) ? choices[entry.id] : { option_ids: [] };
        const choose = (option_ids: string[], other?: string) =>
          updateDraft(key, { choices: { ...choices, [entry.id]: { option_ids, other } } });
        return (
          <View key={entry.id} role={multiple ? "group" : "radiogroup"} aria-label={entry.title} style={{ gap: 6 }}>
            <Text style={ui.s.body}>{entry.title} · {multiple ? t("Detail.multiple") : t("Detail.single")}</Text>
            {entry.description ? <Text style={ui.s.muted}>{entry.description}</Text> : null}
            {entry.options.map((option) => {
              const selected = choice.option_ids.includes(option.id);
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole={multiple ? "checkbox" : "radio"}
                  accessibilityState={{ checked: selected, disabled: !canAnswer || sending }}
                  aria-checked={selected}
                  accessibilityLabel={option.label}
                  disabled={!canAnswer || sending}
                  onPress={() => choose(
                    selected ? choice.option_ids.filter((id) => id !== option.id) :
                      multiple ? [...choice.option_ids, option.id] : [option.id],
                    multiple ? choice.other : undefined,
                  )}
                  style={({ pressed }) => [ui.s.row, { gap: 8, padding: 8, minHeight: ui.compact ? 44 : undefined,
                    borderRadius: 6, backgroundColor: selected ? `${ui.c.brand}18` : ui.c.fill }, pressed && ui.s.pressed]}
                >
                  <Icon name={selected ? "CheckCircle2" : multiple ? "Square" : "Circle"} color={selected ? ui.c.brand : ui.c.muted} size={15} />
                  <View style={{ flex: 1 }}>
                    <Text style={ui.s.body}>{option.label}{option.recommended ? t("Detail.recommended") : ""}</Text>
                    {option.description ? <Text style={ui.s.tiny}>{option.description}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
            {canAnswer && entry.allow_other ? (
              <Field ui={ui} placeholder={t("Detail.other")} value={choice.other ?? ""} maxLength={2000}
                onChangeText={(other) => choose(!multiple && other.trim() ? [] : choice.option_ids, other)} />
            ) : null}
          </View>
        );
      })}
      {canAnswer ? (
        <>
          {annotations.map((annotation, index) => (
            <View key={index} style={{ gap: 4 }}>
              <View style={[ui.s.row, { justifyContent: "space-between" }]}>
                <Text style={ui.s.label}>{t("Detail.quote")}</Text>
                <IconBtn ui={ui} icon="X" label={t("Detail.removeQuote")} onPress={() => updateDraft(key, { annotations: annotations.filter((entry) => entry !== annotation) })} />
              </View>
              <Field ui={ui} value={annotation.quote} multiline maxLength={4000} placeholder={t("Detail.excerpt")}
                onChangeText={(quote) => updateDraft(key, { annotations: annotations.map((item) => item === annotation ? { ...item, quote } : item) })} />
              <Field ui={ui} value={annotation.note} placeholder={t("Detail.annotation")}
                onChangeText={(note) => updateDraft(key, { annotations: annotations.map((item) => item === annotation ? { ...item, note } : item) })} />
            </View>
          ))}
          <Field ui={ui} value={draft.text} maxLength={2000} placeholder={t("Detail.note")} onChangeText={(text) => updateDraft(key, { text })} />
          <Text style={ui.s.tiny}>{t("Detail.answerHint")}</Text>
        </>
      ) : <Text style={ui.s.muted}>{t("Detail.cannotAnswer")}</Text>}
      {confirm ? <Text accessibilityRole="alert" style={[ui.s.body, { color: ui.c.danger }]}>{t("Detail.dismissHint")}</Text> : null}
      <View ref={confirmRef} style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
        {confirm ? (
          <>
            <Btn ui={ui} label={t("AgentDetail.40")} disabled={sending} onPress={() => setConfirm(false)} />
            <Btn ui={ui} label={t("Detail.dismiss")} tone="danger" busy={sending} onPress={() => void submit(true)} />
          </>
        ) : (
          <>
            {canAnswer ? (
              <>
                <Btn ui={ui} label={t("Detail.answer")} tone="primary" disabled={!body} busy={sending} onPress={() => void submit(false)} />
                <Btn ui={ui} label={t("Detail.addQuote")} icon="Quote" disabled={sending || annotations.length >= 20}
                  onPress={() => updateDraft(key, { annotations: [...annotations, { quote: "", note: "" }] })} />
              </>
            ) : null}
            {permitted ? <Btn ui={ui} label={t("Detail.dismiss")} disabled={sending} onPress={() => setConfirm(true)} /> : null}
          </>
        )}
      </View>
    </View>
  );
}
