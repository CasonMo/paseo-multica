export const events = ["assignments", "status_changes", "comments", "squad_handoffs", "chat_replies", "mentions", "reactions", "updates", "agent_activity", "new_issues", "system_notifications", "others_issues"] as const;
export const archive = ["auto_archive_completed", "auto_archive_on_agent_trigger", "auto_archive_on_comment", "auto_archive_on_status", "auto_archive_on_assignee", "auto_archive_on_priority", "auto_archive_on_project", "auto_archive_on_dates", "auto_archive_on_labels"] as const;
const groups = [...events, ...archive];

export function changedPreferences(current: Record<string, unknown>, draft: Record<string, string>) {
  const changes: Record<string, string> = {};
  for (const key of groups) {
    const value = draft[key];
    if (value !== current[key] && (value === "all" || value === (key === "others_issues" ? "key_updates" : "muted"))) {
      changes[key] = value;
    }
  }
  return changes;
}
